"""Pure same-page catalogue binding; no text search or semantic approval.

The caller freezes original source tables before supplying IR. Canonicalization
is reused only for alignment: literal text, numeric meaning, merged-cell owners,
source completeness and cross-block reuse must be checked independently. Results
contain coordinates/geometry only, never source text. No I/O or mutable cache.
"""

from collections import Counter
from bisect import bisect_right
import math

from p8_grade_range_audit import canonical_grid, MAX_SEGMENTS
from p8_catalogue_source_edges import source_edge_band
from p8_catalogue_split_tail import source_split_tail, flat_block_matches


def _need(condition, code):
    if not condition:
        raise ValueError(code)


def _canonical(cells):
    try:
        return canonical_grid(cells)
    except ValueError as error:
        raise ValueError("BIND_" + str(error)) from None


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


def _empty(page, status):
    return {
        "status": status, "reason": None, "page": page, "sourceTableIndex": None,
        "rowPairs": [], "colPairs": [], "cellLocations": [], "unresolvedCells": [],
        "subjectHeaders": [], "geometryStatus": "partial", "candidateTableIndices": [],
        "matchKind": None, "sourceRowRange": None, "residualRows": [],
        "tailProof": None,
        "sourceCompletenessVerified": False, "mergedOwnershipVerified": False,
        "crossBlockReuseVerified": False, "literalTextVerified": False,
    }


def _headers(grid, ir_rows, ir_cols, source_rows, source_cols):
    result = []
    for index, row in enumerate(grid):
        columns = [col for col, text in enumerate(row) if text]
        if len(columns) < 4:
            continue
        first = columns[:4]
        if ([row[col] for col in first[:3]] == ["학기", "교과", "과목"]
                and row[first[3]] in ("학점", "학점수", "단위수")):
            col = first[2]
            result.append({"irRow": ir_rows[index], "irCol": ir_cols[col],
                           "sourceRow": source_rows[index], "sourceCol": source_cols[col]})
    return result


def bind_table_cells(source_tables, ir_cells, page, following_block=None):
    """Bind one source-fixed matrix, then account for a split tail if required.

    Source entries: {page:int>0, tableIndex:int>=0, cells:2D text/None,
    rects:same-shape 2D xyxy/None}. Only wholly empty axes are removed.
    rowPairs/colPairs retain original zero-based IR/source indices. Non-subject
    missing/invalid geometry is listed separately and never assigned a bbox.
    A unique table requires one recognized subject header and physical unique
    boxes for it and every nonempty subject cell below it. Original rows with
    text or geometry need valid, strictly increasing tops. Other merged fields
    remain unresolved; this is not table-wide geometry or semantic approval.
    """
    _need(type(page) is int and page > 0, "BIND_PAGE")
    _need(type(source_tables) is list, "BIND_SOURCES")
    _need(len(source_tables) <= MAX_SEGMENTS, "BIND_LIMIT")
    variants, identities, variant_keys = [], set(), {}
    for entry in source_tables:
        _need(type(entry) is dict and {"page", "tableIndex", "cells", "rects"} <= entry.keys(),
              "BIND_SOURCE_SHAPE")
        source_page, table_index = entry["page"], entry["tableIndex"]
        _need(type(source_page) is int and source_page > 0
              and type(table_index) is int and table_index >= 0, "BIND_SOURCE_IDENTITY")
        identity = (source_page, table_index)
        _need(identity not in identities, "BIND_SOURCE_IDENTITY")
        identities.add(identity)
        normalized, rows, cols = _canonical(entry["cells"])
        rects = entry["rects"]
        _need(type(rects) is list and len(rects) == len(entry["cells"]), "BIND_RECT_SHAPE")
        _need(all(type(boxes) is list and len(boxes) == len(texts)
                  for boxes, texts in zip(rects, entry["cells"])), "BIND_RECT_SHAPE")
        if source_page != page:
            continue
        options = [(normalized, rows, cols, "whole-table", [0, len(entry["cells"])], [], None)]
        # The source-only boundary contract receives neither IR nor its length.
        edge = source_edge_band(entry["cells"], rects)
        if edge["status"] == "candidate":
            start, end = edge["startRow"], edge["endRowExclusive"]
            band_grid, band_rows, band_cols = _canonical(entry["cells"][start:end])
            options.append((band_grid, [start + row for row in band_rows], band_cols,
                            "edge-band", [start, end], edge["residualRows"], None))
        tail = source_split_tail(entry["cells"], rects)
        if tail["status"] == "candidate":
            start, end = tail["startRow"], tail["endRowExclusive"]
            body_grid, body_rows, body_cols = _canonical(entry["cells"][start:end])
            options.append((body_grid, [start + row for row in body_rows], body_cols,
                            "split-tail", [start, end], [tail["tailRow"]], tail))
        for normalized, rows, cols, kind, row_range, residual, tail in options:
            key = (source_page, table_index, tuple(rows), tuple(cols))
            _need(key not in variant_keys or variant_keys[key] == kind, "BIND_VARIANT_COLLISION")
            if key not in variant_keys:
                variant_keys[key] = kind
                variants.append((entry, rows, cols, normalized, kind, row_range, residual, tail))
    # Compare only after source boundaries are fixed. Whole and band candidates
    # share one uniqueness decision; a successful whole table is not an exit.
    grid, ir_rows, ir_cols = _canonical(ir_cells)
    sources = [option for option in variants if grid and option[3] == grid]
    if len(sources) != 1:
        out = _empty(page, "absent" if not sources else "ambiguous")
        out["candidateTableIndices"] = [option[0]["tableIndex"] for option in sources]
        return out
    entry, source_rows, source_cols, _, kind, row_range, residual, tail = sources[0]
    # A malformed/missing following block must not remove a competing source.
    # Only after source-prefix uniqueness do we examine the candidate tail.
    if tail is not None:
        raw_tail = entry["cells"][tail["tailRow"]][tail["textCol"]]
        if not flat_block_matches(following_block, page, raw_tail):
            out = _empty(page, "unresolved")
            out.update(reason="BIND_SPLIT_FOLLOWING", matchKind=kind,
                       candidateTableIndices=[entry["tableIndex"]])
            return out
    out = _empty(page, "unique")
    out["sourceTableIndex"] = entry["tableIndex"]
    out["candidateTableIndices"] = [entry["tableIndex"]]
    out.update(matchKind=kind, sourceRowRange=row_range, residualRows=list(residual))
    if tail is not None:
        out["tailProof"] = {key: tail[key] for key in ("tailRow", "textCol", "blankCol")}
        out["tailProof"].update(textRect=list(tail["textRect"]), blankRect=list(tail["blankRect"]),
                                coveredCols=list(tail["coveredCols"]))
    out["rowPairs"] = [[ir_row, source_row] for ir_row, source_row in zip(ir_rows, source_rows)]
    out["colPairs"] = [[ir_col, source_col] for ir_col, source_col in zip(ir_cols, source_cols)]
    out["subjectHeaders"] = _headers(grid, ir_rows, ir_cols, source_rows, source_cols)
    rectangles = Counter(tuple(box) for row in entry["rects"] for box in row if _rectangle(box))
    # Preserve physical boundaries even in rows/columns removed by canonicalization.
    row_boundaries = sorted({edge for box in rectangles for edge in (box[1], box[3])})
    physical_rows = []
    for source_row, (texts, boxes) in enumerate(zip(entry["cells"], entry["rects"])):
        if not any(text and text.strip() for text in texts) and all(box is None for box in boxes):
            continue
        tops = [box[1] for box in boxes if _rectangle(box)]
        physical_rows.append((source_row, min(tops) if tops else None))
    row_tops_verified = (
        all(top is not None for _, top in physical_rows)
        and all(left[1] < right[1] for left, right in zip(physical_rows, physical_rows[1:]))
    )
    next_row_tops = {left[0]: right[1]
                     for left, right in zip(physical_rows, physical_rows[1:])}
    for ir_row, source_row in out["rowPairs"]:
        for ir_col, source_col in out["colPairs"]:
            location = {"page": page, "sourceTableIndex": entry["tableIndex"],
                        "irRow": ir_row, "irCol": ir_col,
                        "sourceRow": source_row, "sourceCol": source_col}
            box = entry["rects"][source_row][source_col]
            if not _rectangle(box):
                location["reason"] = "BIND_MISSING_RECT" if box is None else "BIND_INVALID_RECT"
                out["unresolvedCells"].append(location)
            elif rectangles[tuple(box)] != 1:
                location["reason"] = "BIND_DUPLICATE_RECT"
                out["unresolvedCells"].append(location)
            else:
                location["rect"] = list(box)
                out["cellLocations"].append(location)
    out["geometryStatus"] = "partial" if out["unresolvedCells"] else "complete"
    if len(out["subjectHeaders"]) != 1:
        out.update(status="unresolved", reason="BIND_SUBJECT_HEADER", tailProof=None)
        return out
    header = out["subjectHeaders"][0]
    required = {(header["irRow"], header["irCol"])}
    header_index = ir_rows.index(header["irRow"])
    subject_index = ir_cols.index(header["irCol"])
    for index in range(header_index + 1, len(grid)):
        if grid[index][subject_index]:
            required.add((ir_rows[index], header["irCol"]))
    credit_index = [index for index, text in enumerate(grid[header_index]) if text][3]
    retained = []
    for location in out["cellLocations"]:
        coordinate = (location["irRow"], location["irCol"])
        if coordinate in required and location["irRow"] > header["irRow"]:
            row_box = entry["rects"][location["sourceRow"]][source_cols[credit_index]]
            box = location["rect"]
            boundary_index = bisect_right(row_boundaries, box[1])
            next_top = next_row_tops.get(location["sourceRow"])
            # A subject owner spanning another physical credit row cannot prove
            # a single-row address. Credit may share the same erroneous span;
            # independent source edges must not cut through the subject either.
            if (not row_tops_verified
                    or not _rectangle(row_box) or rectangles[tuple(row_box)] != 1
                    or box[1] < row_box[1] or box[3] > row_box[3]
                    or (next_top is not None and box[3] > next_top)
                    or (boundary_index < len(row_boundaries)
                        and row_boundaries[boundary_index] < box[3])):
                unresolved = {key: value for key, value in location.items() if key != "rect"}
                unresolved["reason"] = "BIND_SUBJECT_ROW_GEOMETRY"
                out["unresolvedCells"].append(unresolved)
                continue
        retained.append(location)
    out["cellLocations"] = retained
    out["geometryStatus"] = "partial" if out["unresolvedCells"] else "complete"
    physical = {(loc["irRow"], loc["irCol"]) for loc in out["cellLocations"]}
    if not row_tops_verified or not required <= physical:
        out.update(status="unresolved", reason="BIND_SUBJECT_GEOMETRY")
    if out["status"] != "unique":
        out["tailProof"] = None
    # Empty subject cells may be mapped geometrically but are not value evidence.
    for location in out["cellLocations"]:
        location["isSubjectBody"] = (
            (location["irRow"], location["irCol"]) in required
            and location["irRow"] > header["irRow"]
        )
    return out


def inspect_subject_cell(binding, ir_row, ir_col):
    """Return a copied physical subject location, or None; never infer a column.

    Consumes an in-process bind_table_cells result, not authenticated metadata.
    Non-subject owner/child geometry is deliberately outside this inspector.
    """
    if (type(binding) is not dict or binding.get("status") != "unique"
            or type(ir_row) is not int or type(ir_col) is not int
            or ir_row < 0 or ir_col < 0):
        return None
    headers = binding.get("subjectHeaders")
    if type(headers) is not list or len(headers) != 1:
        return None
    header = headers[0]
    if ir_col != header["irCol"] or ir_row <= header["irRow"]:
        return None
    matches = [location for location in binding.get("cellLocations", [])
               if location["irRow"] == ir_row and location["irCol"] == ir_col
               and location.get("isSubjectBody") is True]
    if len(matches) != 1:
        return None
    return {**matches[0], "rect": list(matches[0]["rect"])}
