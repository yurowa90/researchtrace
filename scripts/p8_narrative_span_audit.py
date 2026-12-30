"""Pure, local diagnostic mapping of a UTF-16 cell span into ordered lines.

This module performs no I/O and returns no source text. Its metadata can still
identify private source locations: callers must keep results private. A mapped
span establishes string correspondence only; semanticVerification is always
unverified. The caller must establish the actual coordinate-system premise.

Offsets returned in cellRange, segmentRange and spans are half-open Python
code-point offsets in normalized, whitespace-stripped source text. Span offsets
are relative to their line. A partial line's bbox covers the ENTIRE source line,
not a measured glyph rectangle. Rectangle is [x0, y0, x1, y1]; its bounds are
diagnostic only and never filter lines or disambiguate text occurrences.

Work limits: 10,000 lines, 100,000 UTF-16 cell units, 100,000 segment code
points, and 2,000,000 raw/normalized source code points. Exceeding a limit
returns limit_unknown without pretending the unexamined input was validated.
Other invalid input raises ValueError('invalid_input') without input values.
"""

import math
import unicodedata


MAX_LINES = 10_000
MAX_CELL_UTF16 = 100_000
MAX_SOURCE_CHARS = 2_000_000

# ECMAScript WhiteSpace and LineTerminator, explicitly enumerated. Python's
# isspace()/split() also strip characters ECMAScript deliberately preserves.
_ECMASCRIPT_SPACES = frozenset(
    "\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680"
    "\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a"
    "\u2028\u2029\u202f\u205f\u3000\ufeff"
)


def _invalid():
    raise ValueError("invalid_input") from None


def _valid_string(value):
    if not isinstance(value, str):
        _invalid()
    try:
        value.encode("utf-16-le", errors="strict")
    except UnicodeError:
        _invalid()


def norm(text):
    """NFC, then remove only the explicitly listed ECMAScript spaces."""
    _valid_string(text)
    return "".join(char for char in unicodedata.normalize("NFC", text)
                   if char not in _ECMASCRIPT_SPACES)


def _box(value):
    if not isinstance(value, (list, tuple)) or len(value) != 4:
        _invalid()
    for coordinate in value:
        if type(coordinate) not in (int, float):
            _invalid()
        try:
            finite = math.isfinite(coordinate)
        except (OverflowError, ValueError):
            _invalid()
        if not finite:
            _invalid()
    if value[2] <= value[0] or value[3] <= value[1]:
        _invalid()
    return list(value)


def _relation(box, rectangle):
    if (rectangle[0] <= box[0] and rectangle[1] <= box[1]
            and box[2] <= rectangle[2] and box[3] <= rectangle[3]):
        return "inside"
    if (max(box[0], rectangle[0]) < min(box[2], rectangle[2])
            and max(box[1], rectangle[1]) < min(box[3], rectangle[3])):
        return "overlap"
    return "outside"


def _occurrences(source, pattern):
    """Count every occurrence, including overlaps, in linear bounded work."""
    failure = [0] * len(pattern)
    matched = 0
    for index in range(1, len(pattern)):
        while matched and pattern[index] != pattern[matched]:
            matched = failure[matched - 1]
        if pattern[index] == pattern[matched]:
            matched += 1
        failure[index] = matched
    count, first, matched = 0, None, 0
    for index, char in enumerate(source):
        while matched and char != pattern[matched]:
            matched = failure[matched - 1]
        if char == pattern[matched]:
            matched += 1
        if matched == len(pattern):
            count += 1
            if first is None:
                first = index - len(pattern) + 1
            matched = failure[matched - 1]
    return count, first


def locate_span(lines, cell, start, end, segment, rectangle):
    """Map a raw UTF-16 cell slice without using coordinates to select text."""
    result = {"status": "limit_unknown", "semanticVerification": "unverified"}
    rectangle = _box(rectangle)
    if not isinstance(lines, (list, tuple)):
        _invalid()
    if not isinstance(cell, str) or not isinstance(segment, str):
        _invalid()
    if type(start) is not int or type(end) is not int or start < 0 or end < start:
        _invalid()
    if (len(lines) > MAX_LINES or len(cell) > MAX_CELL_UTF16
            or len(segment) > MAX_CELL_UTF16):
        return result
    _valid_string(cell)
    _valid_string(segment)
    encoded = cell.encode("utf-16-le", errors="strict")
    if len(encoded) // 2 > MAX_CELL_UTF16:
        return result
    if end > len(encoded) // 2:
        _invalid()
    try:
        prefix = encoded[:start * 2].decode("utf-16-le", errors="strict")
        selected = encoded[start * 2:end * 2].decode("utf-16-le", errors="strict")
        suffix = encoded[end * 2:].decode("utf-16-le", errors="strict")
    except UnicodeError:
        _invalid()
    if selected != segment:
        _invalid()

    source_parts, boxes = [], []
    raw_length = normalized_length = 0
    diagnostics = {"inside": 0, "overlap": 0, "outside": 0}
    for line in lines:
        if not isinstance(line, dict) or "raw" not in line or "bbox" not in line:
            _invalid()
        raw = line["raw"]
        if not isinstance(raw, str):
            _invalid()
        raw_length += len(raw)
        if raw_length > MAX_SOURCE_CHARS:
            return result
        box = _box(line["bbox"])
        text = norm(raw)
        normalized_length += len(text)
        if normalized_length > MAX_SOURCE_CHARS:
            return result
        source_parts.append(text)
        boxes.append(box)
        diagnostics[_relation(box, rectangle)] += 1
    result["bboxDiagnostics"] = diagnostics

    # This check must precede whitespace removal: normalization at a selected
    # boundary cannot be repaired by a later normalized substring search.
    nfc = unicodedata.normalize
    if nfc("NFC", prefix) + nfc("NFC", selected) + nfc("NFC", suffix) != nfc("NFC", cell):
        result["status"] = "normalization_boundary_unresolved"
        return result
    normalized_cell, normalized_segment = norm(cell), norm(selected)
    if not normalized_segment:
        result["status"] = "empty_span"
        return result
    # Each line was normalized separately. Never normalize this concatenation.
    source = "".join(source_parts)
    count, first = _occurrences(source, normalized_cell)
    result["matchCount"] = count
    if count != 1:
        result["status"] = "not_found" if count == 0 else "ambiguous"
        return result

    segment_start = first + len(norm(prefix))
    segment_end = segment_start + len(normalized_segment)
    spans, line_start = [], 0
    for index, (text, box) in enumerate(zip(source_parts, boxes)):
        line_end = line_start + len(text)
        overlap_start = max(line_start, segment_start)
        overlap_end = min(line_end, segment_end)
        if overlap_start < overlap_end:
            full = overlap_start == line_start and overlap_end == line_end
            spans.append({"lineIndex": index, "start": overlap_start - line_start,
                          "end": overlap_end - line_start,
                          "coverage": "full" if full else "partial", "bbox": box,
                          "bboxIsOverApproximation": not full})
        line_start = line_end
    result.update(status="mapped", cellRange={"start": first, "end": first + len(normalized_cell)},
                  segmentRange={"start": segment_start, "end": segment_end}, spans=spans)
    return result
