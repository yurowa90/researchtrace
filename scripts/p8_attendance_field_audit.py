"""Independent, pure checks of one unverified attendance row against source cells.

The caller fixes the PDF source table and its mapping to original IR coordinates
before calling this function. This module does not establish that mapping, source
coverage, identity, approvals, or issue completeness. It neither imports the
product parser nor reads/writes/prints any input. Notes are excluded.
"""

from collections import Counter
import math
import re
import unicodedata


_TOP = (
    "학년", "수업일수", "결석일수", "", "", "지각", "", "", "조퇴", "", "", "결과", "", "", "특기사항",
)
_BOTTOM = (
    "", "", "질병", "미인정", "기타", "질병", "미인정", "기타", "질병", "미인정", "기타", "질병", "미인정", "기타", "",
)
_DIRECT = (
    "grade", "schoolDays", "absence.illness", "absence.unexcused", "absence.other",
    "late.illness", "late.unexcused", "late.other", "early.illness", "early.unexcused",
    "early.other", "missed.illness", "missed.unexcused", "missed.other",
)
_GROUPS = ("absence", "late", "early", "missed")
_FIELD_KEYS = frozenset(("state", "value", "raw", "rule", "inputs"))
_INTEGER = re.compile(r"[0-9]+")
_NUMERIC_SHAPE = re.compile(r"[+-]?[0-9０-９]+(?:\.[0-9０-９]+)?(?:[eE][+-]?[0-9０-９]+)?")
_SHORT_ERROR = re.compile(r"[+-]?[0-9０-９]{1,3}(?:\.[0-9０-９]{1,3})?(?:[eE][+-]?[0-9０-９]{1,3})?")
# ECMAScript WhiteSpace + LineTerminator, including BOM but not C0 separators/NEL.
_JS_SPACE = "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"


def _need(condition, code):
    if not condition:
        raise ValueError(code)


def _nfc(text):
    return unicodedata.normalize("NFC", text)


def _caption(text):
    return "".join(char for char in _nfc(text) if char not in _JS_SPACE)


def _shape(raw, rects):
    _need(type(raw) is list and len(raw) >= 3 and type(rects) is list
          and len(raw) == len(rects), "ATT_SHAPE")
    for texts, boxes in zip(raw, rects):
        _need(type(texts) is list and type(boxes) is list
              and len(texts) == 15 and len(boxes) == 15, "ATT_SHAPE")
        _need(all(text is None or type(text) is str for text in texts), "ATT_SHAPE")
    for row, expected in enumerate((_TOP, _BOTTOM)):
        captions = tuple(_caption(text) if text is not None else "" for text in raw[row])
        _need(captions == expected, "ATT_HEADER")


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


def _refs(field, columns, row, block_id):
    refs = field["inputs"]
    _need(type(refs) is list and len(refs) == len(columns), "ATT_REF")
    for address, column in zip(refs, columns):
        _need(type(address) is dict and set(address) == {"blockId", "row", "col"}, "ATT_REF")
        _need(address["blockId"] == block_id and type(address["row"]) is int
              and type(address["col"]) is int and address["row"] == row
              and address["col"] == column, "ATT_REF")


def _source_field(raw, grade):
    """Derive literal state without repairing digits or using DTO assertions."""
    token = _nfc(raw).strip(_JS_SPACE)
    special = not token or token in (".", "·", "･")
    if len(raw) > 100 or (not special and _NUMERIC_SHAPE.fullmatch(token) is None):
        return "invalid", None, True, not token, False
    if not token or (not grade and token == "."):
        return "missing", None, False, not token, token == "."
    number = int(token) if _INTEGER.fullmatch(token) is not None else None
    minimum, maximum = (1, 3) if grade else (0, 400)
    if number is not None and minimum <= number <= maximum:
        return "value", number, False, False, False
    redacted = not special and _SHORT_ERROR.fullmatch(token) is None
    return "invalid", None, redacted, False, False


def _compare(field, state, value, raw, rule):
    _need(field["rule"] == rule, "ATT_RULE")
    _need(field["state"] == state, "ATT_STATE")
    if state != "value":
        _need(field["value"] is None, "ATT_VALUE")
    else:
        actual = field["value"]
        _need(type(actual) in (int, float), "ATT_VALUE")
        try:
            finite = math.isfinite(actual)
        except (ValueError, OverflowError):
            finite = False
        _need(finite and actual == value, "ATT_VALUE")
    _need(type(field["raw"]) is str and _nfc(field["raw"]) == _nfc(raw), "ATT_RAW")


def _count(result, state, category):
    result[category + "_fields_checked"] += 1
    result[category + "_" + state + "_fields"] += 1
    if state == "value":
        result["value_fields_matched"] += 1
    else:
        result["unverified_fields"] += 1


def audit_attendance_row(row, raw, rects, block_id):
    """Check exactly 14 direct and four derived fields; return fixed counters.

    raw/rects are rectangular 15-column lists at original IR row/column indices.
    Rectangles use xyxy coordinates. The selected body's first 14 cells require
    distinct finite positive rectangles. Header captions are checked separately;
    this does not prove the source ownership of merged headers or table mapping.
    Rejected inputs raise ValueError with a fixed ATT_* code and no input values.
    """
    _shape(raw, rects)
    _need(type(row) is dict, "ATT_SHAPE")
    anchor = row.get("row")
    _need(type(anchor) is int and 2 <= anchor < len(raw), "ATT_ADDRESS")
    _need(type(block_id) is str and bool(block_id), "ATT_REF")
    texts, boxes = raw[anchor][:14], rects[anchor][:14]
    _need(all(type(text) is str for text in texts), "ATT_SHAPE")
    _need(all(_rectangle(box) for box in boxes), "ATT_RECT")
    _need(len({tuple(box) for box in boxes}) == 14, "ATT_RECT")
    _need(any(text.strip(_JS_SPACE) for text in texts)
          and _caption(texts[0]) not in ("합계", "학년"), "ATT_ROW_KIND")
    fields = row.get("fields")
    _need(type(fields) is dict and set(fields) == set(_DIRECT) | set(_GROUPS), "ATT_FIELDS")
    for field in fields.values():
        _need(type(field) is dict and set(field) == _FIELD_KEYS, "ATT_FIELD_SHAPE")
    result = Counter({"rows_checked": 1, "source_mapping_unverified": 1,
                      "table_completeness_unverified": 1,
                      "identity_unverified": 1, "consistency_issue_policy_unverified": 1})
    direct = []
    for column, name in enumerate(_DIRECT):
        field = fields[name]
        _refs(field, [column], anchor, block_id)
        state, value, redacted, blank, dot = _source_field(texts[column], column == 0)
        rule = "attendance-grade" if column == 0 else "attendance-count"
        _compare(field, state, value, "" if redacted else texts[column], rule)
        _count(result, state, "direct")
        result["raw_redacted_fields"] += int(redacted)
        result["source_blank_fields"] += int(blank)
        result["source_dot_missing_fields"] += int(dot)
        direct.append((state, value))
    for index, name in enumerate(_GROUPS):
        columns = list(range(2 + index * 3, 5 + index * 3))
        _refs(fields[name], columns, anchor, block_id)
        parts = [direct[column] for column in columns]
        if any(state == "invalid" for state, _ in parts):
            state, value = "invalid", None
        elif any(state != "value" for state, _ in parts):
            state, value = "missing", None
        else:
            state, value = "value", sum(value for _, value in parts)
        _compare(fields[name], state, value, "", "attendance-reason-sum")
        _count(result, state, "derived")
    return result
