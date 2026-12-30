"""Pure, source-first grade-range alignment diagnostic. No I/O or approval.

Inputs are physical table rows, not tokens collected from other blocks. None is
an empty covered cell; this module does NOT validate span ownership. NFC and
Unicode whitespace removal are for matrix alignment only, not raw-text or
numeric fidelity. All other characters, row order and cell boundaries survive.

grade_segments returns ranges fixed independently on each side. A structurally
bounded range is not proof of source-table continuity: rows with a subject and
credit-shaped position may still be non-grade content. A separate source/field
validator must establish that. Append an explicit positive integer ``page`` to
each returned segment before matching; never infer page or join separate tables.

match_segments reports local exact matches, not a chosen assignment. Duplicate
source occurrences are retained. Even individually unique matches can reuse one
candidate. Reports contain indices/counts only; intermediate grids contain text
and must remain local. Caps reject the call, never truncate or report success.
"""

import unicodedata

MAX_ROWS = 10_000
MAX_COLS = 256
MAX_CELLS = 500_000
MAX_CHARS = 8_000_000
MAX_SEGMENTS = 4096
MAX_MATCH_LINKS = 65_536
_CREDITS = {"학점", "학점수", "단위수"}
_SUMMARIES = {"이수학점합계", "이수학점수합계", "이수단위합계"}


def _fail(code):
    raise ValueError(code)


def canonical_grid(rows):
    """Return normalized grid and original zero-based row/column maps.

    Reject ragged input before any column operation. Delete only wholly empty
    axes; an empty internal cell never shifts its neighbors to another column.
    """
    if type(rows) not in (list, tuple):
        _fail("ROWS_TYPE")
    if len(rows) > MAX_ROWS:
        _fail("GRID_LIMIT")
    if not rows:
        return [], [], []
    if any(type(row) not in (list, tuple) for row in rows):
        _fail("ROW_TYPE")
    width = len(rows[0])
    if any(len(row) != width for row in rows):
        _fail("RECTANGULAR")
    if width > MAX_COLS or len(rows) * width > MAX_CELLS:
        _fail("GRID_LIMIT")
    grid = []
    chars = 0
    for row in rows:
        normalized = []
        for value in row:
            if value is None:
                value = ""
            if type(value) is not str:
                _fail("CELL_TYPE")
            chars += len(value)
            if chars > MAX_CHARS:
                _fail("GRID_LIMIT")
            normalized.append("".join(unicodedata.normalize("NFC", value).split()))
        grid.append(normalized)
    row_map = [r for r, row in enumerate(grid) if any(row)]
    col_map = [c for c in range(width) if any(grid[r][c] for r in row_map)]
    return [[grid[r][c] for c in col_map] for r in row_map], row_map, col_map


def _header_columns(row):
    populated = [i for i, value in enumerate(row) if value]
    if len(populated) < 4:
        return None
    first = populated[:4]
    if [row[c] for c in first[:3]] == ["학기", "교과", "과목"] and row[first[3]] in _CREDITS:
        return first
    return None


def grade_segments(rows):
    """Enumerate headers first, then close each range without consulting IR.

    End at the first explicit summary (inclusive), next recognized header
    (exclusive), or table end. Summary labels are intentionally a closed set.
    Preserve suspect body rows inside an unresolved range. Rows before headers
    or after a summary are residuals, not silently consumed grade rows.
    """
    grid, original_rows, original_cols = canonical_grid(rows)
    headers = [(i, _header_columns(row)) for i, row in enumerate(grid)]
    headers = [(i, cols) for i, cols in headers if cols is not None]
    if len(headers) > MAX_SEGMENTS:
        _fail("SEGMENT_LIMIT")
    segments = []
    covered = set()
    for hi, (start, cols) in enumerate(headers):
        limit = headers[hi + 1][0] if hi + 1 < len(headers) else len(grid)
        end = limit
        boundary = "next_header" if hi + 1 < len(headers) else "table_end"
        summary_index = None
        for r in range(start + 1, limit):
            if grid[r][cols[0]] in _SUMMARIES:
                end = r + 1
                summary_index = r
                boundary = "summary"
                break
        unresolved = []
        course_rows = 0
        for r in range(start + 1, end):
            row = grid[r]
            if r == summary_index:
                if not row[cols[3]] or any(v for c, v in enumerate(row) if c not in (cols[0], cols[3])):
                    unresolved.append(original_rows[r])
            elif row[cols[2]] and row[cols[3]]:
                # Structural positions only: even '?' remains text, not a number.
                course_rows += 1
            else:
                unresolved.append(original_rows[r])
        sliced, local_rows, local_cols = canonical_grid(grid[start:end])
        row_map = [original_rows[start + r] for r in local_rows]
        col_map = [original_cols[c] for c in local_cols]
        segments.append({
            "header_start": original_rows[start],
            "rows": sliced,
            "row_map": row_map,
            "col_map": col_map,
            "boundary": boundary,
            "range_status": "unresolved" if unresolved or not course_rows else "bounded",
            "unresolved_rows": unresolved,
        })
        covered.update(range(start, end))
    residual = [original_rows[r] for r in range(len(grid)) if r not in covered]
    return {
        "segments": segments,
        "source_header_count": len(headers),
        "canonical_row_count": len(grid),
        "residual_rows": residual,
        "residual_count": len(residual),
    }


def _segment_keys(segments):
    if type(segments) not in (list, tuple) or len(segments) > MAX_SEGMENTS:
        _fail("SEGMENT_LIMIT")
    keys = []
    cell_count = char_count = 0
    for segment in segments:
        if type(segment) is not dict:
            _fail("SEGMENT_TYPE")
        page = segment.get("page")
        if type(page) is not int or page < 1:
            _fail("PAGE")
        status = segment.get("range_status")
        if status not in ("bounded", "unresolved"):
            _fail("RANGE_STATUS")
        raw = segment.get("rows")
        grid, _, _ = canonical_grid(raw)
        if not grid or grid != raw or _header_columns(grid[0]) is None:
            _fail("SEGMENT_GRID")
        # Refuse a summary tail or hidden second header. A caller that already
        # omitted source rows cannot be detected here: freeze original ranges
        # before reading candidates, rather than supplying candidate-led slices.
        checked = grade_segments(grid)
        if len(checked["segments"]) != 1 or checked["residual_count"]:
            _fail("SEGMENT_RANGE")
        owned = checked["segments"][0]
        if owned["rows"] != grid or owned["range_status"] != status:
            _fail("SEGMENT_RANGE")
        cell_count += sum(len(row) for row in grid)
        char_count += sum(len(value) for row in grid for value in row)
        if cell_count > MAX_CELLS or char_count > MAX_CHARS:
            _fail("SEGMENT_LIMIT")
        keys.append((page, tuple(tuple(row) for row in grid)))
    return keys


def _groups(keys):
    groups = {}
    for index, key in enumerate(keys):
        groups.setdefault(key, []).append(index)
    return list(groups.values())


def match_segments(source_segments, candidate_segments):
    """Compare complete same-page matrices without prefix/token matching.

    ``unique`` means one candidate for ONE source segment. candidate_reuse
    includes every exact-match edge, including ambiguous matches, not just
    individually unique ones. one_to_one_exact is structural alignment only;
    caller must additionally account for residuals and independent source scope.
    Under exact equality, reused candidates cannot simultaneously have unique
    and ambiguous source statuses: equal sources have the same candidate set.
    """
    source_keys = _segment_keys(source_segments)
    candidate_keys = _segment_keys(candidate_segments)
    eligible = {}
    unresolved_candidates = []
    for ci, (candidate, key) in enumerate(zip(candidate_segments, candidate_keys)):
        if candidate["range_status"] == "unresolved":
            unresolved_candidates.append(ci)
        else:
            eligible.setdefault(key, []).append(ci)
    counts = {"total": len(source_segments), "unique": 0, "ambiguous": 0, "absent": 0, "unresolved": 0}
    matches = []
    consumers = {}
    links = 0
    for si, (source, key) in enumerate(zip(source_segments, source_keys)):
        candidates = [] if source["range_status"] == "unresolved" else eligible.get(key, [])
        links += len(candidates)
        if links > MAX_MATCH_LINKS:
            _fail("MATCH_LIMIT")
        if source["range_status"] == "unresolved":
            status = "unresolved"
        else:
            status = "absent" if not candidates else "unique" if len(candidates) == 1 else "ambiguous"
        counts[status] += 1
        matches.append({"source_index": si, "status": status, "candidate_indices": list(candidates)})
        for ci in candidates:
            consumers.setdefault(ci, []).append(si)
    reuse = [
        {"candidate_index": ci, "source_indices": indices,
         "source_statuses": [matches[si]["status"] for si in indices]}
        for ci, indices in sorted(consumers.items()) if len(indices) > 1
    ]
    unmatched = [ci for ci in range(len(candidate_segments)) if ci not in consumers]
    return {
        "counts": counts,
        "candidate_total": len(candidate_segments),
        "matches": matches,
        "source_duplicate_groups": [g for g in _groups(source_keys) if len(g) > 1],
        "candidate_duplicate_groups": [g for g in _groups(candidate_keys) if len(g) > 1],
        "candidate_reuse": reuse,
        "unresolved_candidate_indices": unresolved_candidates,
        "unmatched_candidate_indices": unmatched,
        "one_to_one_exact": bool(source_segments) and counts["unique"] == len(source_segments) and not reuse and not unmatched,
        "scope": "same-page-complete-normalized-matrix-only",
        "normalization": "NFC-and-Unicode-whitespace-removal-for-alignment-only",
        "numeric_validated": False,
        "source_continuity_validated": False,
        "semantic_approved": False,
        "selected_assignment_returned": False,
    }
