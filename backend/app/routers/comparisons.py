"""Run a comparison and download its report: /comparisons, /comparisons/{id}/report."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, HTTPException, Response

from app.compare import compare_sheets
from app.pdf_report import build_pdf_report
from app.pdf_utils import highlight
from app.dependencies import get_stored_workbook
from app.excel_utils import SheetNotFoundError, parse_sheet
from app.models import ComparisonResult, RunComparisonRequest, UnmatchedTag
from app.report import build_comparison_report
from app.revision_block import compare_title_blocks, highlight_title_blocks
from app.storage import comparison_store, pdf_runs
from app.tag_detection import AmbiguousTagColumnError, TagColumnNotFoundError

router = APIRouter(tags=["comparisons"])


@router.post("/comparisons", response_model=ComparisonResult)
async def run_comparison(request: RunComparisonRequest) -> ComparisonResult:
    original_stored = get_stored_workbook(request.originalWorkbookId, "Original")
    revised_stored = get_stored_workbook(request.revisedWorkbookId, "Revised")

    try:
        original_sheet = parse_sheet(original_stored.workbook, request.config.originalSheet)
    except SheetNotFoundError as exc:
        raise HTTPException(status_code=400, detail={"message": f"Original sheet: {exc}"}) from exc
    try:
        revised_sheet = parse_sheet(revised_stored.workbook, request.config.revisedSheet)
    except SheetNotFoundError as exc:
        raise HTTPException(status_code=400, detail={"message": f"Revised sheet: {exc}"}) from exc

    if len(original_sheet.rows) == 0:
        raise HTTPException(status_code=400, detail={"message": f'"{request.config.originalSheet}" has no data rows.'})
    if len(revised_sheet.rows) == 0:
        raise HTTPException(status_code=400, detail={"message": f'"{request.config.revisedSheet}" has no data rows.'})

    try:
        is_pdf = bool(original_stored.pdf and revised_stored.pdf)
        if bool(original_stored.pdf) != bool(revised_stored.pdf):
            raise HTTPException(status_code=400, detail={"message": "Upload two PDFs, or two Excel files."})
        config = request.config.model_copy(update={"ignoreCase": True}) if is_pdf else request.config
        if is_pdf:  # a datasheet note that only the output has must still be compared
            for column in revised_sheet.columns:
                if column.startswith("note") and column not in original_sheet.columns:
                    original_sheet.columns.append(column)
                    for row in original_sheet.rows:
                        row.values[column] = ""
        result = compare_sheets(original_sheet, revised_sheet, config)
        if is_pdf:
            _keep_mismatches(result, original_stored.marks, revised_stored.marks)
            result.identicalFiles = original_stored.pdf == revised_stored.pdf
            revisions = [row for row, _, _ in compare_title_blocks(original_stored.pdf, revised_stored.pdf)]
            result.differences = revisions + result.differences
            result.summary.changedCount += len(revisions)
            pdf_runs.put(result.id, (original_stored, revised_stored))
    except AmbiguousTagColumnError as exc:
        raise HTTPException(status_code=422, detail={"message": str(exc), "candidates": exc.candidates}) from exc
    except TagColumnNotFoundError as exc:
        raise HTTPException(status_code=422, detail={"message": str(exc)}) from exc

    comparison_store.put(result.id, result)
    return result


@router.get("/comparisons/{comparison_id}/report")
async def download_report(comparison_id: str) -> Response:
    result = comparison_store.get(comparison_id)
    if result is None:
        raise HTTPException(
            status_code=404,
            detail={"message": "This comparison result is no longer available. Please run the comparison again."},
        )

    report_bytes = build_pdf_report(result) if pdf_runs.get(result.id) else build_comparison_report(result)
    filename = f"comparison-report-{result.runAt[:10]}.xlsx"
    return Response(
        content=report_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _keep_mismatches(result, original_marks, revised_marks) -> None:
    """PDF check shows only wrong values: no missing/extra tags, and a blank input has nothing to check."""
    def unmatched(kind, marks):
        out = []
        for d in result.differences:
            if d.changeType == kind:
                row = d.originalRow or d.revisedRow
                page = next((m[0] for m in marks[row].values() if m), None)
                out.append(UnmatchedTag(tagNumber=d.tagNumber, row=row, page=page))
        return out

    result.onlyInInput = unmatched("removed", original_marks)
    result.onlyInOutput = unmatched("added", revised_marks)
    matched = result.summary.totalTagsCompared - len(result.onlyInInput) - len(result.onlyInOutput)
    kept = [d for d in result.differences if d.changeType == "changed"
            # datasheets (marks carry a label) also report a field left blank in the input
            and (d.originalValue or len(original_marks[d.originalRow].get(d.columnName, ())) > 2
                 # a datasheet note or field that only the output has (newly added)
                 or (d.columnName not in original_marks[d.originalRow]
                     and len(revised_marks[d.revisedRow].get(d.columnName, ())) > 2))
            and d.columnName in revised_marks[d.revisedRow]]
    for d in kept:
        d.originalPage = original_marks[d.originalRow].get(d.columnName, (None,))[0]
        d.revisedPage = revised_marks[d.revisedRow].get(d.columnName, (None,))[0]
    for d in kept:
        mark = original_marks[d.originalRow].get(d.columnName) or revised_marks[d.revisedRow].get(d.columnName, ())
        d.markKey = d.columnName
        if len(mark) > 2:
            d.columnName = mark[2]
        d.originalValue = d.originalValue or "(blank)"
    result.differences = kept
    s = result.summary
    s.changedCount, s.errorCount = len(kept), 0
    s.addedCount, s.removedCount = len(result.onlyInOutput), len(result.onlyInInput)
    s.totalTagsCompared, s.unchangedCount = matched, matched - len({d.tagNumber for d in kept})


@router.get("/comparisons/{comparison_id}/highlighted/{side}")
def download_highlighted(comparison_id: str, side: str, inline: bool = False) -> Response:
    result, files = comparison_store.get(comparison_id), pdf_runs.get(comparison_id)
    if result is None or files is None or side not in ("original", "revised"):
        raise HTTPException(status_code=404, detail={"message": "Please run the comparison again."})
    stored = files[0] if side == "original" else files[1]
    name = "Input_highlighted.pdf" if side == "original" else "Output_highlighted.pdf"
    marked = highlight(stored.pdf, result.differences, stored.marks, side,
                       result.onlyInInput if side == "original" else result.onlyInOutput)
    return Response(
        content=highlight_title_blocks(marked, compare_title_blocks(files[0].pdf, files[1].pdf), side),
        media_type="application/pdf",
        headers={"Content-Disposition": f'{"inline" if inline else "attachment"}; filename="{name}"'},
    )
