"""Pure source split-tail candidates and closed flat-block comparison.

No candidate IR selects a source range. Global original x boundaries establish
physical columns before any canonical empty-axis removal. These checks establish
candidate addresses and literal equality only, never source/semantic approval,
following-block adjacency, pair uniqueness or cross-block ownership.
"""

from collections import Counter
import math
import unicodedata

from p8_grade_range_audit import canonical_grid


_JS_SPACES = "\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"


def _finite(value):
    if type(value) not in (int, float):
        return False
    try:
        return math.isfinite(value)
    except (ValueError, OverflowError):
        return False


def _rectangle(box):
    return (type(box) in (list, tuple) and len(box) == 4
            and all(_finite(value) for value in box)
            and box[0] < box[2] and box[1] < box[3])


def _bounded_text(value, limit):
    if type(value) is not str or len(value) > limit:
        return False
    try:
        return len(value.encode("utf-16-le")) // 2 <= limit
    except UnicodeError:
        return False


def _outer_text(value):
    return unicodedata.normalize("NFC", value).strip(_JS_SPACES)


def _empty(status, reason):
    return {"status": status, "reason": reason, "startRow": None,
            "endRowExclusive": None, "tailRow": None, "textCol": None,
            "blankCol": None, "textRect": None, "blankRect": None,
            "coveredCols": []}


def _is_header(row):
    populated = [text for text in row if text]
    return (len(populated) >= 4 and populated[:3] == ["학기", "교과", "과목"]
            and populated[3] in ("학점", "학점수", "단위수"))


def source_split_tail(cells, rects):
    """Fix a complete source prefix and a final text/explicit-blank owner row.

    Both left/right orders are supported. A split inside a merged header owner
    is allowed when the independent global physical grid proves the addresses.
    Covered horizontal children must be actual None/None; a text owner must
    span multiple original columns. Missing/malformed geometry is unresolved.
    Shape/limit errors raise fixed SPLIT_* codes without source values.
    """
    try:
        grid, rows, _ = canonical_grid(cells)
    except ValueError as error:
        raise ValueError("SPLIT_" + str(error)) from None
    if (type(rects) not in (list, tuple) or len(rects) != len(cells)
            or any(type(boxes) not in (list, tuple) or len(boxes) != len(texts)
                   for texts, boxes in zip(cells, rects))):
        raise ValueError("SPLIT_RECT_SHAPE")
    headers = [rows[index] for index, row in enumerate(grid) if _is_header(row)]
    if not headers:
        return _empty("none", "SPLIT_NO_HEADER")
    if len(headers) != 1:
        return _empty("unresolved", "SPLIT_HEADER_AMBIGUOUS")

    rectangles = Counter()
    physical_rows = []
    for row, (texts, boxes) in enumerate(zip(cells, rects)):
        if all(text is None and box is None for text, box in zip(texts, boxes)):
            continue
        tops = []
        for text, box in zip(texts, boxes):
            if text is None and box is None:
                continue
            if text is None or not _rectangle(box):
                return _empty("unresolved", "SPLIT_SOURCE_GEOMETRY")
            rectangles[tuple(box)] += 1
            tops.append(box[1])
        physical_rows.append((row, min(tops)))
    if (len(physical_rows) < 3 or headers[0] != physical_rows[0][0]
            or not any(headers[0] < row < physical_rows[-1][0] for row in rows)):
        return _empty("none", "SPLIT_HEADER_BODY")
    if any(left[1] >= right[1] for left, right in zip(physical_rows, physical_rows[1:])):
        return _empty("unresolved", "SPLIT_ROW_GEOMETRY")

    width = len(cells[0])
    boundaries = sorted({edge for box in rectangles for edge in (box[0], box[2])})
    if len(boundaries) != width + 1:
        return _empty("unresolved", "SPLIT_COLUMN_GEOMETRY")
    boundary_indices = {value: index for index, value in enumerate(boundaries)}
    owners_by_row = {}
    for row, _ in physical_rows:
        owners = []
        for col, box in enumerate(rects[row]):
            if box is None:
                continue
            end_col = boundary_indices[box[2]]
            if box[0] != boundaries[col] or end_col <= col:
                return _empty("unresolved", "SPLIT_COLUMN_GEOMETRY")
            if any(cells[row][child] is not None or rects[row][child] is not None
                   for child in range(col + 1, end_col)):
                return _empty("unresolved", "SPLIT_COVERED_CELL")
            owners.append((col, end_col, box))
        owners_by_row[row] = owners

    header_row = headers[0]
    header_owners = owners_by_row[header_row]
    top, bottom = header_owners[0][2][1], header_owners[0][2][3]
    if (header_owners[0][0] != 0 or header_owners[-1][1] != width
            or any(left[1] != right[0] for left, right in zip(header_owners, header_owners[1:]))
            or any(box[1] != top or box[3] != bottom or rectangles[tuple(box)] != 1
                   for _, _, box in header_owners)
            or bottom > physical_rows[1][1]):
        return _empty("unresolved", "SPLIT_HEADER_GEOMETRY")

    tail_row = physical_rows[-1][0]
    tail_owners = owners_by_row[tail_row]
    if len(tail_owners) != 2:
        return _empty("none", "SPLIT_NO_TAIL")
    blank = [owner for owner in tail_owners if cells[tail_row][owner[0]] == ""]
    text = [owner for owner in tail_owners
            if _bounded_text(cells[tail_row][owner[0]], 100_000)
            and _outer_text(cells[tail_row][owner[0]])]
    if len(blank) != 1 or len(text) != 1 or text[0][1] - text[0][0] < 2:
        return _empty("none", "SPLIT_TAIL_LITERALS")
    left, right = tail_owners
    text_col, _, text_box = text[0]
    blank_col, _, blank_box = blank[0]
    if (left[0] != 0 or left[1] != right[0] or right[1] != width
            or left[2][1] != right[2][1] or left[2][3] != right[2][3]):
        return _empty("unresolved", "SPLIT_TAIL_GEOMETRY")
    expected = {tuple(text_box), tuple(blank_box)}
    # Row-minimum tops do not rule out an earlier cell lying wholly below the
    # tail. Every other source rectangle must end before or on the tail top.
    if (len(expected) != 2 or any(rectangles[box] != 1 for box in expected)
            or {box for box in rectangles if box[1] < text_box[3] and box[3] > text_box[1]} != expected
            or any(box[3] > text_box[1] for box in rectangles if box not in expected)):
        return _empty("unresolved", "SPLIT_TAIL_OCCUPANCY")
    out = _empty("candidate", None)
    out.update(startRow=0, endRowExclusive=tail_row, tailRow=tail_row,
               textCol=text_col, blankCol=blank_col,
               textRect=list(text_box), blankRect=list(blank_box),
               coveredCols=[col for col in range(width) if col not in (text_col, blank_col)])
    return out


def flat_block_matches(block, page, source_text):
    """Compare whole bounded flat text using only NFC and JS outer trim.

    A closed schema rejects nested/unknown fields even when empty. This does
    not attest PDF identity, physical reading order or source completeness.
    Malformed candidate values return False rather than echoing or raising.
    """
    if (type(block) is not dict or type(page) is not int or page <= 0
            or not _bounded_text(source_text, 100_000)):
        return False
    kind = block.get("type")
    if type(kind) is not str or kind not in ("paragraph", "heading", "list"):
        return False
    allowed = {"type", "text", "pageNumber", "bbox", "style"}
    if kind == "heading":
        allowed.add("level")
        if "level" in block and (type(block["level"]) is not int or not 1 <= block["level"] <= 6):
            return False
    if kind == "list":
        allowed.add("listType")
        if type(block.get("listType")) is not str or block["listType"] not in ("ordered", "unordered"):
            return False
    if (not {"type", "text", "pageNumber"} <= block.keys() or not block.keys() <= allowed
            or type(block["pageNumber"]) is not int or block["pageNumber"] != page
            or not _bounded_text(block["text"], 100_000)):
        return False
    if "bbox" in block:
        box = block["bbox"]
        if (type(box) is not dict or set(box) != {"page", "x", "y", "width", "height"}
                or type(box["page"]) is not int or box["page"] != page
                or any(not _finite(box[key]) for key in ("x", "y", "width", "height"))
                or box["x"] < 0 or box["y"] < 0 or box["width"] <= 0 or box["height"] <= 0):
            return False
    if "style" in block:
        style = block["style"]
        flags = {"bold", "italic", "strike", "underline"}
        if (type(style) is not dict or not style.keys() <= flags | {"fontSize", "fontName"}
                or any(type(style[key]) is not bool for key in flags & style.keys())
                or ("fontSize" in style and (not _finite(style["fontSize"]) or style["fontSize"] <= 0))
                or ("fontName" in style and not _bounded_text(style["fontName"], 200))):
            return False
    return _outer_text(block["text"]) == _outer_text(source_text)
