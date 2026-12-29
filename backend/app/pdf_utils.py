"""Reads an Instrument Index PDF into the same Workbook shape the Excel flow uses,
remembering each cell's page and position so mismatches can be highlighted."""
import io, re
import pdfplumber, pymupdf
from openpyxl import Workbook

KEY = "Tag Number"  # common name given to the identifier column, whatever the PDF calls it
# A heading containing one of these words followed by number/name/tag identifies the row.
KEY_PATTERN = re.compile(r"^(tag|instrument|cable|jb|junction box)( tag)?( (number|name))?$")
# Different headings that mean the same field. Add new pairs here (written in normalised form).
SAME = {
    "froma": "from a", "tob": "to b",
    "process service description": "service", "instrument service": "service",
    "p and id number": "p and id", "p and id drawing": "p and id",
    "line number name": "line number", "manufactuer": "manufacturer", "io type": "i o type",
}
FALLBACK = {"line number": ("equipment number", "process equipment")}
SHEET = "Instrument Index"
clean = lambda s: " ".join((s or "").split())

def _split_overlaps(words):
    """Long text that spills over a border can touch the next cell's text and be read as one word.
    The next cell's text starts back underneath the spill, so split wherever the position jumps back."""
    out = []
    for w in words:
        start, chars = 0, w["chars"]
        for i in range(1, len(chars) + 1):
            if i == len(chars) or chars[i]["x0"] < chars[i - 1]["x1"] - 1:
                part = chars[start:i]
                out.append({**w, "text": "".join(c["text"] for c in part), "x0": part[0]["x0"]})
                start = i
    return out

def _cells(words, row):
    """Cell texts. A word belongs to the cell it STARTS in, so long text that spills
    over a border is not cut or mixed into the next column."""
    out = []
    for c in row.cells:
        if not c:
            out.append(""); continue
        x0, top, x1, bottom = c
        out.append(clean(" ".join(w["text"] for w in words
                   if x0 - 1 <= w["x0"] < x1 - 1 and top <= (w["top"] + w["bottom"]) / 2 < bottom)))
    return out

def _norm(heading):
    h = re.sub(r"(.)\1{3,}", r"\1", heading)  # fake-bold headings repeat every letter
    h = h.lower().replace("&", " and ")
    h = re.sub(r"\bj\W*b\b", "jb", h)
    h = " ".join(re.sub(r"[^a-z0-9]+", " ", h).split())
    h = re.sub(r"\b(no|num|nos)\b", "number", h)
    return SAME.get(h, h)

def _is_key(h):
    return h == "tag" or (bool(KEY_PATTERN.match(h)) and h not in ("instrument", "cable", "jb", "junction box"))

def _rank(h):
    """Which identifier wins when a table has several: tag, then instrument, cable, junction box."""
    return next(i for i, word in enumerate(("tag", "instrument", "cable", "j")) if h.startswith(word))

def _records(data):
    """One dict per row: {normalised heading: value}. "_key" is the identifier heading."""
    records, last, titles = [], [], {}
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        for n, page in enumerate(pdf.pages, 1):
            page = page.dedupe_chars()
            words = _split_overlaps(page.extract_words(use_text_flow=True, keep_blank_chars=True,
                                                        return_chars=True))  # once per page: much faster
            for table in page.find_tables():
                raw = [clean(c) for c in table.extract()[0]]
                head = [_norm(c) for c in raw]
                key = min((h for h in head if _is_key(h)), key=_rank, default=None)
                wide = (table.bbox[2] - table.bbox[0] > 0.6 * page.width  # skips title block and page frame
                        and sum(bool(h) for h in head) >= 3)
                if not key and not (last and wide):
                    continue
                body = []
                for row in table.rows[1:]:
                    rec = {h: v for h, v in zip(head, _cells(words, row)) if h}
                    if sum(bool(v) for v in rec.values()) < 2:
                        continue
                    rec["_box"] = {h: (n, c) for h, c in zip(head, row.cells) if h and c}
                    body.append(rec)
                for h, r in zip(head, raw):
                    if h: titles.setdefault(h, r)
                if key:
                    for r in body: r["_key"] = key
                    last = [r for r in body if r.get(key)]
                    records += last
                else:  # second half of the same sheet, joined by row order
                    if len(body) != len(last):
                        raise ValueError(f"Page {n}: the two halves of the sheet have different row counts.")
                    for x, y in zip(last, body):
                        box = {**x["_box"], **y.pop("_box")}
                        x.update(y); x["_box"] = box
    if not records:
        raise ValueError("No table with a Tag, Instrument, Cable or JB number/name column was found. "
                         "Scanned PDFs are not supported.")
    return records, titles

def _pid(s):
    m = re.match(r"(.*?)\s*\((\d+) of (\d+)\)", s, re.I)
    return s if not m else m[1] + (f"-{int(m[2]):02d}" if int(m[3]) > 1 else "")

def load_pdf(data):
    """Returns (workbook, marks) where marks[row_number][column] = (page, rectangle)."""
    if _is_datasheet(data):
        return _load_datasheet(data)
    records, titles = _records(data)
    heads = [h for h in titles if not any(h == r["_key"] for r in records)]
    used = {a for alts in FALLBACK.values() for a in alts}
    for main, alts in FALLBACK.items():
        if main not in heads and any(a in heads for a in alts):
            heads.append(main)
    heads = [h for h in heads if h not in used]
    names = [h.title().replace("P And Id", "P&ID").replace("I O", "IO").replace("Jb", "JB") for h in heads]  # same name for both files
    wb = Workbook(); ws = wb.active; ws.title = SHEET; ws.append([KEY] + names); marks = {}
    seen = {}
    for number, rec in enumerate(records, 2):
        tag = re.sub(r"\s", "", rec[rec["_key"]])
        seen[tag] = seen.get(tag, 0) + 1
        values, boxes = [tag if seen[tag] == 1 else f"{tag} (row {seen[tag]})"], {}
        boxes[KEY] = rec["_box"].get(rec["_key"])
        for head, name in zip(heads, names):
            source = head
            if not rec.get(source):
                source = next((a for a in FALLBACK.get(head, ()) if rec.get(a)), head)
            values.append(_pid(rec.get(source, "")))
            if source in rec["_box"]: boxes[name] = rec["_box"][source]
        ws.append(values); marks[number] = boxes
    return wb, marks

def highlight(data, differences, marks, side, unmatched=()):
    """side is 'original' or 'revised'. Each yellow mark's note shows the other file's value."""
    doc = pymupdf.open(stream=data, filetype="pdf")
    for d in differences:
        number = d.originalRow if side == "original" else d.revisedRow
        mark = marks.get(number, {}).get(d.markKey or d.columnName)
        if not mark: continue
        page = doc[mark[0] - 1]
        note = page.add_highlight_annot(pymupdf.Rect(mark[1]) * page.derotation_matrix)
        other = f"Input: {d.originalValue}" if side == "revised" else f"Output: {d.revisedValue or '(blank)'}"
        note.set_info(title=f"{d.tagNumber} - {d.columnName}", content=other); note.update()
    for item in unmatched:  # tags that exist in this file only: marked red
        mark = marks.get(item.row, {}).get(KEY)
        if not mark:
            continue  # datasheets have no tag cell mark
        page = doc[mark[0] - 1]
        note = page.add_highlight_annot(pymupdf.Rect(mark[1]) * page.derotation_matrix)
        note.set_colors(stroke=(1, 0.55, 0.55))
        note.set_info(title=item.tagNumber, content="Missing in output" if side == "original" else "Not in input")
        note.update()
    return doc.tobytes(deflate=True)


# ---- Form-style instrument datasheets: numbered rows of "label | value" ----
def _is_datasheet(data):
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        return any("1" in r and "Tag Number" in r for t in pdf.pages[0].find_tables() for r in t.extract())

def _datasheet(data):
    """One record per tag: {column: (value, page, rectangle, label)}."""
    records = []
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        for n, page in enumerate(pdf.pages, 1):
            page = page.dedupe_chars()
            for table in page.find_tables():
                texts = table.extract()
                first = next((i for i, r in enumerate(texts) if "1" in r and "Tag Number" in r), None)
                if first is None:
                    continue
                cells = lambda i: [(c, clean(t)) for c, t in zip(table.rows[i].cells, texts[i]) if c]
                left = next(c[0] for c, t in cells(first) if re.match(r"\d{3}-", t))  # value column
                right = next((c[0] for i in range(len(texts)) for c, t in cells(i) if t == "Safe Area"),
                             (left + table.bbox[2]) / 2)
                words = page.extract_words(use_text_flow=True, keep_blank_chars=True)
                read = lambda box: clean(" ".join(w["text"] for w in sorted(words, key=lambda w: (round(w["top"] / 4), w["x0"])) if box[0] - 1 <= w["x0"] < box[2] - 1
                                                  and box[1] <= (w["top"] + w["bottom"]) / 2 < box[3]))
                record = {}
                for i in range(len(texts)):
                    row = cells(i)
                    at = next((k for k, (c, t) in enumerate(row) if t.isdigit() and c[0] < left), None)
                    if at is None:
                        continue
                    number, top, bottom = row[at][1], row[at][0][1], row[at][0][3]
                    labels = [t for c, t in row[at + 1:] if t and c[0] < left - 2]
                    values = [c[0] for c, t in row if t and c[0] >= left - 2]
                    if len(labels) == 3 and len(values) == 3:
                        edges = values + [table.bbox[2]]
                    elif len(labels) == 2:
                        edges = [left, right, table.bbox[2]]
                    else:
                        edges, labels = [left, table.bbox[2]], labels[:1]
                    if f"{number}.0" in record:
                        continue
                    for k, label in enumerate(labels):
                        box = (edges[k], top, edges[k + 1], bottom)
                        record[f"{number}.{k}"] = (read(box).lstrip("'"), n, box, f"{number}. {label}")
                note, below = None, False
                for line in page.extract_text_lines():
                    if line["top"] < table.bbox[1] or "INSTRUMENT SPECIFICATION" in line["text"]:
                        if below: break
                        continue
                    text = line["text"].removeprefix("Notes:").strip()
                    start = re.match(r"(\d)\.(?!\d)[: ]*(.*)", text)
                    box = (line["x0"], line["top"], line["x1"], line["bottom"])
                    if start:
                        below, note = True, f"note{start[1]}"
                        record[note] = (start[2], n, box, f"Note {start[1]}")
                    elif below and note and text and text != "Notes:" and line["x0"] > table.bbox[0] + 20:
                        v, pg, b, lab = record[note]
                        record[note] = (f"{v} {text}", pg, (min(b[0], box[0]), b[1], max(b[2], box[2]), box[3]), lab)
                if "1.0" in record:
                    records.append(record)
    return records

def _load_datasheet(data):
    records = _datasheet(data)
    columns = []
    for r in records:
        columns += [c for c in r if c not in columns and c != "1.0"]
    wb = Workbook(); ws = wb.active; ws.title = SHEET; ws.append([KEY] + columns); marks, seen = {}, {}
    for number, r in enumerate(records, 2):
        tag = re.sub(r"\s", "", r["1.0"][0])
        seen[tag] = seen.get(tag, 0) + 1
        ws.append([tag if seen[tag] == 1 else f"{tag} (sheet {seen[tag]})"] + [r.get(c, ("",))[0] for c in columns])
        marks[number] = {c: v[1:] for c, v in r.items() if c != "1.0"}
    return wb, marks
