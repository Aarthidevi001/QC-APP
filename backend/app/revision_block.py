"""Compares the revision table in the title block (No. | By | Date | Description) and the "Rev.:" number.

Index / schedule PDFs are compared as one document. Datasheets are compared tag by tag,
because each tag's sheets carry their own revision table."""
import re
import pymupdf
from app.models import DifferenceRow

DATE = re.compile(r"\d{1,2}[-./]\d{1,2}[-./]\d{2,4}$")
TAG = re.compile(r"Tag Number")


def _words(page):
    """(rectangle as seen on screen, text) for every word."""
    return [(pymupdf.Rect(w[:4]) * page.rotation_matrix, w[4]) for w in page.get_text("words")]


def _middle(r):
    return (r.y0 + r.y1) / 2


def _read_page(page):
    words = _words(page)
    revisions, number = [], None
    for date_rect, word in words:  # the header line reads: No.  By  Date ...
        if word != "Date":
            continue
        line = [(r, t) for r, t in words if abs(_middle(r) - _middle(date_rect)) < 4]
        no = next((r for r, t in line if t == "No." and r.x0 < date_rect.x0), None)
        if no is None or not any(t == "By" for _, t in line):
            continue
        after = [r.x0 for r, t in line if t in ("Signed", "Code:") and r.x0 > date_rect.x1]
        limit = min(after, default=date_rect.x1 + 200) - 2
        for r, t in words:
            if not (t.isalnum() and len(t) <= 3 and abs(r.x0 - no.x0) < 15
                    and no.y0 - 130 < _middle(r) < no.y0):
                continue
            row = sorted(((b, s) for b, s in words if abs(_middle(b) - _middle(r)) < 4 and r.x0 - 1 <= b.x0 < limit),
                         key=lambda item: item[0].x0)
            date = next((b for b, s in row if DATE.match(s)), None)
            if date is None:
                continue
            by = " ".join(s for b, s in row if r.x1 < b.x0 < date.x0)
            day = next(s for b, s in row if b == date)
            text = " ".join(s for b, s in row if b.x0 > date.x1)
            box = pymupdf.Rect(row[0][0])
            for b, _ in row:
                box |= b
            revisions.append((t, f"{by} | {day} | {text}", box))
    for r, word in words:  # "Rev.: 1" (the number may be a separate word)
        if not word.startswith("Rev.:"):
            continue
        value, box = word[5:], pymupdf.Rect(r)
        if not value:
            nxt = min(((b, s) for b, s in words if abs(_middle(b) - _middle(r)) < 4 and b.x0 >= r.x1 - 1),
                      key=lambda item: item[0].x0, default=None)
            if nxt and nxt[0].x0 - r.x1 < 40:
                value, box = nxt[1], box | nxt[0]
        if value:
            number = (value, box)
    return revisions, number


def _title_blocks(data):
    """{group: {field: {"values": set, "spots": [(page, rectangle)]}}}"""
    groups = {}
    with pymupdf.open(stream=data, filetype="pdf") as doc:
        pages = [(page.get_text(), page) for page in doc]
        datasheet = bool(pages) and bool(TAG.search(pages[0][0])) and "INSTRUMENT SPECIFICATION" in pages[0][0]
        group = "" if datasheet else "Document"
        for n, (text, page) in enumerate(pages, 1):
            if datasheet:
                tag = re.search(r"\b\d{3}-[A-Z]+\s*-\d+[A-Z]?\b", text)
                if tag and TAG.search(text):
                    group = re.sub(r"\s", "", tag[0])
            revisions, number = _read_page(page)
            found = [(f"Revision {no}", value, box) for no, value, box in revisions]
            if number:
                found.append(("Title block Rev.", number[0], number[1]))
            for field, value, box in found:
                entry = groups.setdefault(group, {}).setdefault(field, {"values": set(), "spots": []})
                entry["values"].add(value)
                entry["spots"].append((n, box))
    return groups


def compare_title_blocks(original, revised):
    """[(DifferenceRow, input spots, output spots)] for revision rows that differ, are new or are missing."""
    a, b = _title_blocks(original), _title_blocks(revised)
    changes = []
    for group in a:
        if group not in b:
            continue  # that tag is already listed as missing
        for field in sorted(set(a[group]) | set(b[group])):
            x, y = a[group].get(field), b[group].get(field)
            norm = lambda e: {" ".join(v.upper().split()) for v in e["values"]} if e else set()
            if norm(x) == norm(y):
                continue
            name = "Revision block" if group == "Document" else group
            row = DifferenceRow(
                id=f"rev-{group}-{field}", tagNumber=name, columnName=field, changeType="changed",
                originalValue=" / ".join(sorted(x["values"])) if x else "(not in input)",
                revisedValue=" / ".join(sorted(y["values"])) if y else "(not in output)",
                originalPage=(x or next(iter(a[group].values())))["spots"][0][0],
                revisedPage=(y or next(iter(b[group].values())))["spots"][0][0],
            )
            changes.append((row, x["spots"] if x else [], y["spots"] if y else []))
    return changes


def highlight_title_blocks(data, changes, side):
    doc = pymupdf.open(stream=data, filetype="pdf")
    for row, input_spots, output_spots in changes:
        for n, box in input_spots if side == "original" else output_spots:
            page = doc[n - 1]
            note = page.add_highlight_annot(box * page.derotation_matrix)
            other = f"Input: {row.originalValue}" if side == "revised" else f"Output: {row.revisedValue}"
            note.set_info(title=f"{row.tagNumber} - {row.columnName}", content=other)
            note.update()
    return doc.tobytes(deflate=True)
