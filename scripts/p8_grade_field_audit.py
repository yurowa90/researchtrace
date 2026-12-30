"""Pure, fail-closed source-cell checks for three public grade header layouts.

The caller supplies physical IR-indexed cells and rectangles, independently of
the semantic fields. This checks returned value attribution, not whether an
unresolved field should have been resolved, grade/scale/NA policy, curriculum,
identity, table completeness, or totals across tables. Nothing is read, written,
printed, or returned from the supplied text/identifiers.

Scope is deliberately conservative: exactly one header-like physical row, and
course anchors strictly before the first closed-set summary label. Tables with
repeated or unknown additional headers are rejected, not declared incomplete.
"""

from collections import Counter
from decimal import Decimal, InvalidOperation
import math
import re
import unicodedata


class GradeFieldAuditError(ValueError):
    """An input or comparison failure; its message is a fixed code only."""


_MAIN = (
    "학기", "교과", "과목", "학점", "원점수/과목평균", "성취도",
    "성취도별분포비율", "석차등급", "수강자수", "비고",
)
_SIMPLE = ("학기", "교과", "과목", "학점", "성취도", "비고")
_COMPLETION = ("학기", "교과", "과목", "학점", "이수여부", "비고")
_SUMMARY_LABELS = frozenset(("이수학점합계", "이수단위합계"))
_REQUIRED = frozenset((
    "semester", "subjectGroup", "subject", "credits", "creditUnit",
    "achievement", "rawScore", "subjectMean", "stdDev", "rank",
    "enrollmentCount", "achievementDistribution",
))
_POLICY = frozenset(("grade", "scale"))
_STATES = frozenset((
    "value", "missing", "invalid", "ambiguous", "not-calculated", "not-applicable",
))
_NUMBER = re.compile(r"[0-9]+(?:\.[0-9]+)?")
_INTEGER = re.compile(r"[0-9]+")
_SCORE = re.compile(
    r"([0-9]+)\s*/\s*([0-9]+(?:\.[0-9]+)?)(?:\s*\(([0-9]+(?:\.[0-9]+)?)\))?"
)
_ACHIEVEMENT = re.compile(r"([A-E]|P)(?:\([0-9]+\))?")
_DISTRIBUTION = re.compile(r"([A-E])\s*\(([0-9]+(?:\.[0-9]+)?)\)")


def _fail(code):
    raise GradeFieldAuditError(code)


def _integer(value):
    return type(value) is int


def _caption(value):
    return "".join(unicodedata.normalize("NFC", value).split())


def _rectangle(value):
    if type(value) not in (list, tuple) or len(value) != 4:
        return False
    for number in value:
        if type(number) not in (int, float):
            return False
        try:
            if not math.isfinite(number):
                return False
        except (ValueError, OverflowError):
            return False
    return value[0] < value[2] and value[1] < value[3]


def _source(header, cells, rects, header_row):
    if (
        type(header) is not list or not header
        or any(type(text) is not str for text in header)
        or type(cells) is not list or type(rects) is not list
        or not _integer(header_row) or not 0 <= header_row < len(cells)
        or len(cells) != len(rects)
    ):
        _fail("SOURCE_SHAPE")
    width = len(header)
    for texts, boxes in zip(cells, rects):
        if (
            type(texts) is not list or type(boxes) is not list
            or len(texts) != width or len(boxes) != width
        ):
            _fail("SOURCE_SHAPE")
        for text, box in zip(texts, boxes):
            if text is None:
                if box is not None:
                    _fail("SOURCE_SHAPE")
            elif type(text) is not str or not _rectangle(box):
                _fail("SOURCE_SHAPE")
    if header != cells[header_row]:
        _fail("HEADER_MISMATCH")
    header_like = []
    for index, texts in enumerate(cells):
        captions = {_caption(text) for text in texts if text is not None}
        if {"학기", "과목"} <= captions:
            header_like.append(index)
    if header_like != [header_row]:
        _fail("MULTIPLE_OR_UNKNOWN_HEADERS")
    captions = [_caption(text) for text in header]
    if len(captions) > 3 and captions[3] in ("학점", "학점수", "단위수"):
        captions[3] = "학점"
    if tuple(captions) == _MAIN:
        return "main2022", captions.index("과목")
    if tuple(captions) == _SIMPLE:
        return "achievement", captions.index("과목")
    if tuple(captions) == _COMPLETION:
        # The public parser exposes this column as fields.achievement as well.
        # Recognizing its address/value does not approve completion/NA policy.
        return "completion2022", captions.index("과목")
    _fail("HEADER_UNSUPPORTED")


def _address(value, block_id, cells):
    if (
        type(value) is not dict or set(value) != {"blockId", "row", "col"}
        or value["blockId"] != block_id
        or not _integer(value["row"]) or not _integer(value["col"])
        or not 0 <= value["row"] < len(cells)
        or not 0 <= value["col"] < len(cells[0])
    ):
        _fail("REF_INVALID")
    return value["row"], value["col"]


def _field_source(field, name, col, anchor, header_row, block_id, cells, rects):
    refs = field["inputs"]
    if len(refs) not in (1, 2):
        _fail("REF_COUNT")
    positions = [_address(value, block_id, cells) for value in refs]
    expected_row = header_row if name == "creditUnit" else anchor
    if any(column != col for _, column in positions):
        _fail("REF_COLUMN")
    if len(positions) == 1:
        if positions[0][0] != expected_row:
            _fail("REF_ROW")
        text = cells[expected_row][col]
        if text is None:
            _fail("REF_EMPTY")
        return text
    if name not in ("semester", "subjectGroup"):
        _fail("ROWSPAN_INVALID")
    owner, child = positions[0][0], positions[1][0]
    if not header_row < owner < child or child != anchor:
        _fail("ROWSPAN_INVALID")
    if cells[owner][col] is None:
        _fail("ROWSPAN_INVALID")
    if any(cells[row][col] is not None for row in range(owner + 1, child + 1)):
        _fail("ROWSPAN_INVALID")
    owner_box, row_box = rects[owner][col], rects[anchor][3]
    if owner_box[1] > row_box[1] or owner_box[3] < row_box[3]:
        _fail("ROWSPAN_INVALID")
    return cells[owner][col]


def _decimal(token, integer=False, minimum=0, maximum=100):
    pattern = _INTEGER if integer else _NUMBER
    if type(token) is not str or pattern.fullmatch(token.strip()) is None:
        _fail("NUMERIC_INVALID")
    try:
        number = Decimal(token.strip())
        if not Decimal(minimum) <= number <= Decimal(maximum):
            _fail("NUMERIC_RANGE")
    except (InvalidOperation, ValueError, OverflowError):
        _fail("NUMERIC_INVALID")
    return number


def _same_number(value, expected):
    if type(value) not in (int, float):
        _fail("VALUE_INVALID")
    try:
        actual = Decimal(str(value))
        if not actual.is_finite() or actual != expected:
            _fail("VALUE_MISMATCH")
    except (InvalidOperation, ValueError, OverflowError):
        _fail("VALUE_INVALID")


def _raw(field, source):
    if field["raw"].strip() != source.strip():
        _fail("RAW_MISMATCH")


def _compare(field, name, source):
    value = field["value"]
    if name in ("subject", "subjectGroup"):
        _raw(field, source)
        if type(value) is not str or value != source.strip() or not value:
            _fail("VALUE_MISMATCH")
    elif name == "creditUnit":
        _raw(field, source)
        if value != ("unit" if _caption(source) == "단위수" else "credit"):
            _fail("VALUE_MISMATCH")
    elif name == "achievement":
        _raw(field, source)
        match = _ACHIEVEMENT.fullmatch(source.strip())
        if match is None or value != match[1]:
            _fail("VALUE_MISMATCH")
    elif name in ("rawScore", "subjectMean", "stdDev"):
        match = _SCORE.fullmatch(source.strip())
        index = {"rawScore": 1, "subjectMean": 2, "stdDev": 3}[name]
        if match is None or match[index] is None:
            _fail("NUMERIC_INVALID")
        # The raw field is a token, not the entire composite source cell.
        _raw(field, match[index])
        _same_number(value, _decimal(match[index], integer=name == "rawScore"))
    elif name == "achievementDistribution":
        _raw(field, source)
        matches = list(_DISTRIBUTION.finditer(source))
        if (
            _DISTRIBUTION.sub("", source).strip()
            or [match[1] for match in matches] != list("ABCDE")
            or type(value) is not dict or set(value) != set("ABCDE")
        ):
            _fail("DISTRIBUTION_INVALID")
        amounts = [_decimal(match[2]) for match in matches]
        if abs(sum(amounts) - Decimal(100)) > Decimal("0.3"):
            _fail("DISTRIBUTION_INVALID")
        for letter, amount in zip("ABCDE", amounts):
            _same_number(value[letter], amount)
    else:
        integer, minimum, maximum = {
            "semester": (True, 1, 2), "credits": (False, 0, 30),
            "rank": (True, 1, 9), "enrollmentCount": (True, 1, 10000),
        }[name]
        _raw(field, source)
        _same_number(value, _decimal(source, integer, minimum, maximum))


def audit_row(row, header, raw_cells, rects, block_id, header_row=0):
    """Return fixed aggregate counters, or raise a fixed-code audit error.

    ``row`` is the existing ``{row, fields}`` semantic DTO. Header, raw_cells,
    and xyxy rects must be independently supplied at original IR indices.
    None denotes a physically covered cell and has a matching None rectangle.
    A successful call is a value-attribution check, not an approval of excluded
    policy or of nonvalue statuses. The function never mutates its inputs.
    """
    if type(block_id) is not str or not block_id:
        _fail("BLOCK_INVALID")
    profile, subject_col = _source(header, raw_cells, rects, header_row)
    if (
        type(row) is not dict or "row" not in row or "fields" not in row
        or not _integer(row["row"]) or type(row["fields"]) is not dict
    ):
        _fail("ROW_INVALID")
    fields = row["fields"]
    if not _REQUIRED <= fields.keys():
        _fail("FIELD_MISSING")
    if not fields.keys() <= _REQUIRED | _POLICY:
        _fail("FIELD_UNSUPPORTED")
    for field in fields.values():
        if (
            type(field) is not dict
            or not {"state", "value", "raw", "inputs"} <= field.keys()
            or type(field["state"]) is not str or field["state"] not in _STATES
            or type(field["raw"]) is not str or type(field["inputs"]) is not list
        ):
            _fail("FIELD_INVALID")
        if field["state"] != "value" and field["value"] is not None:
            _fail("NONVALUE_PAYLOAD")
    credits = fields["credits"]
    if len(credits["inputs"]) != 1:
        _fail("ROW_ANCHOR")
    anchor, credit_col = _address(credits["inputs"][0], block_id, raw_cells)
    if credit_col != 3 or anchor != row["row"] or anchor <= header_row:
        _fail("ROW_ANCHOR")
    if raw_cells[anchor][3] is None:
        _fail("ROW_ANCHOR")
    first_summary = next((
        index for index, texts in enumerate(raw_cells)
        if any(_caption(text) in _SUMMARY_LABELS for text in texts if text is not None)
    ), len(raw_cells))
    subject = raw_cells[anchor][subject_col]
    if anchor >= first_summary or subject is None or not subject.strip():
        _fail("COURSE_ROW_INVALID")
    if credits["state"] != "value":
        _fail("CREDIT_ANCHOR_UNVERIFIED")
    # Prove a physical numeric course anchor independently of its DTO payload.
    _decimal(raw_cells[anchor][3], minimum=0, maximum=30)
    columns = {
        "semester": 0, "subjectGroup": 1, "subject": subject_col,
        "credits": 3, "creditUnit": 3,
        "achievement": 5 if profile == "main2022" else 4,
    }
    if profile == "main2022":
        columns.update(rawScore=4, subjectMean=4, stdDev=4, rank=7,
                       enrollmentCount=8, achievementDistribution=6)
    result = Counter({"rows_checked": 1, "profile_" + profile: 1,
                      "curriculum_policy_unverified": 1, "grade_scale_policy_unverified": 1})
    for name, field in fields.items():
        if name in _POLICY:
            result["policy_excluded_fields"] += 1
            continue
        state = field["state"]
        result["state_" + state] += 1
        if state != "value":
            result["unverified_fields"] += 1
            if state == "not-applicable":
                result["na_policy_unverified"] += 1
            continue
        if name not in columns:
            _fail("FIELD_PROFILE")
        source = _field_source(field, name, columns[name], anchor, header_row,
                               block_id, raw_cells, rects)
        _compare(field, name, source)
        result["value_fields_matched"] += 1
    return result
