"""Pure source-only candidate boundaries; no I/O or semantic approval.

Only proven full-width owners at the two outside edges may become residuals.
The independent original header supplies the width. Each residual's open y-band
must be occupied only by its owner, including geometry outside that width.
Internal rows, repeated subjects and physical addresses survive; no candidate
IR is accepted or used.
"""

from bisect import bisect_left, bisect_right
from collections import Counter
import math

from p8_grade_range_audit import canonical_grid


def _rectangle(box):
    if type(box) not in (list, tuple) or len(box) != 4:
        return False
    for value in box:
        if type(value) not in (int, float):
            return False
        try:
            if not math.isfinite(value):
                return False
        except (ValueError, OverflowError):
            return False
    return box[0] < box[2] and box[1] < box[3]


def _result(status, reason=None):
    return {"status": status, "reason": reason, "startRow": None,
            "endRowExclusive": None, "residualRows": []}


def source_edge_band(cells, rects):
    """Return a candidate after maximal verified outside-owner separation.

    Empty axes use canonical_grid's maps, while geometry checks retain every
    original cell. Empty padding is not a verified residual owner. A candidate
    is a contiguous physical interval starting at the sole recognized header;
    this function does not approve its body, text, values or merge semantics.
    Malformed matrices raise fixed EDGE_* codes without echoing source text.
    """
    try:
        grid, rows, cols = canonical_grid(cells)
    except ValueError as error:
        raise ValueError("EDGE_" + str(error)) from None
    if (type(rects) not in (list, tuple) or len(rects) != len(cells)
            or any(type(boxes) not in (list, tuple) or len(boxes) != len(texts)
                   for texts, boxes in zip(cells, rects))):
        raise ValueError("EDGE_RECT_SHAPE")

    headers = []
    for index, row in enumerate(grid):
        populated = [col for col, text in enumerate(row) if text]
        if (len(populated) >= 4
                and [row[col] for col in populated[:3]] == ["학기", "교과", "과목"]
                and row[populated[3]] in ("학점", "학점수", "단위수")):
            headers.append(index)
    if not headers:
        return _result("none", "EDGE_NO_HEADER")
    if len(headers) != 1:
        return _result("unresolved", "EDGE_HEADER_AMBIGUOUS")

    # Missing positions for source content, or any malformed non-None box, can
    # hide another owner intersecting an edge. None/None covered cells remain
    # allowed; validating position availability is not field-value approval.
    if any((box is not None and not _rectangle(box))
           or (box is None and text is not None and bool(text.strip()))
           for texts, boxes in zip(cells, rects) for text, box in zip(texts, boxes)):
        return _result("unresolved", "EDGE_SOURCE_GEOMETRY")

    rectangles = Counter(tuple(box) for boxes in rects for box in boxes if _rectangle(box))
    boundaries = sorted({edge for box in rectangles for edge in (box[1], box[3])})
    content_rows = set(rows)
    physical_rows = []
    for source_row, boxes in enumerate(rects):
        if source_row not in content_rows and all(box is None for box in boxes):
            continue
        tops = [box[1] for box in boxes if _rectangle(box)]
        if not tops:
            return _result("unresolved", "EDGE_ROW_GEOMETRY")
        physical_rows.append((source_row, min(tops)))
    if any(left[1] >= right[1] for left, right in zip(physical_rows, physical_rows[1:])):
        return _result("unresolved", "EDGE_ROW_GEOMETRY")
    row_tops = dict(physical_rows)
    next_tops = {left[0]: right[1]
                 for left, right in zip(physical_rows, physical_rows[1:])}

    def single_band(source_row, box):
        boundary = bisect_right(boundaries, box[1])
        next_top = next_tops.get(source_row)
        return (box[1] == row_tops[source_row]
                and (next_top is None or box[3] <= next_top)
                and (boundary == len(boundaries) or boundaries[boundary] >= box[3]))

    header_index = headers[0]
    header_row = rows[header_index]
    header_boxes = [rects[header_row][col] for col in cols]
    # Every retained column needs its own original header box. Canonical empty
    # columns cannot conceal extra physical header cells outside that width.
    if (any(not text for text in grid[header_index])
            or any(not _rectangle(box) or rectangles[tuple(box)] != 1 for box in header_boxes)
            or any(box is not None for col, box in enumerate(rects[header_row]) if col not in cols)):
        return _result("unresolved", "EDGE_HEADER_GEOMETRY")
    top, bottom = header_boxes[0][1], header_boxes[0][3]
    if (any(box[1] != top or box[3] != bottom or not single_band(header_row, box)
            for box in header_boxes)
            or any(left[2] > right[0] for left, right in zip(header_boxes, header_boxes[1:]))):
        return _result("unresolved", "EDGE_HEADER_GEOMETRY")
    left_edge, right_edge = header_boxes[0][0], header_boxes[-1][2]
    # Require exclusive occupancy of the removed row band, not just positive
    # area intersection: even boxes outside the header width count. Open y
    # intervals allow boundary contact; sorted endpoints avoid a quadratic scan.
    overlap_tops = sorted(box[1] for box in rectangles)
    overlap_bottoms = sorted(box[3] for box in rectangles)

    def full_width_owner(source_row):
        owners = [col for col, value in enumerate(cells[source_row]) if value is not None]
        if len(owners) != 1 or owners[0] != cols[0]:
            return False
        owner_col = owners[0]
        box = rects[source_row][owner_col]
        return (_rectangle(box) and rectangles[tuple(box)] == 1
                and box[0] == left_edge and box[2] == right_edge
                and all(child is None for col, child in enumerate(rects[source_row]) if col != owner_col)
                and bisect_left(overlap_tops, box[3]) - bisect_right(overlap_bottoms, box[1]) == 1
                and single_band(source_row, box))

    residuals = []
    # A leading row cannot be skipped to reach the header without its own proof.
    for source_row in rows[:header_index]:
        if not full_width_owner(source_row):
            return _result("unresolved", "EDGE_OWNER_GEOMETRY")
        residuals.append(source_row)
    end = len(rows)
    while end > header_index + 1:
        source_row = rows[end - 1]
        if not full_width_owner(source_row):
            if sum(bool(text) for text in grid[end - 1]) == 1:
                return _result("unresolved", "EDGE_OWNER_GEOMETRY")
            break
        residuals.append(source_row)
        end -= 1
    if not residuals:
        return _result("none", "EDGE_NO_EDGES")
    out = _result("candidate")
    out.update(startRow=header_row, endRowExclusive=rows[end - 1] + 1,
               residualRows=sorted(residuals))
    return out
