"""Synthetic independent attendance-cell checks; no document inputs."""

import copy
import importlib.util
from pathlib import Path
import unicodedata
import unittest

PATH = Path(__file__).resolve().parents[1] / "scripts" / "p8_attendance_field_audit.py"
SPEC = importlib.util.spec_from_file_location("p8_attendance_field_audit", PATH)
AUDIT = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(AUDIT)
BLOCK = "synthetic-block"
DIRECT = (
    "grade", "schoolDays", "absence.illness", "absence.unexcused", "absence.other",
    "late.illness", "late.unexcused", "late.other", "early.illness", "early.unexcused",
    "early.other", "missed.illness", "missed.unexcused", "missed.other",
)
GROUPS = ("absence", "late", "early", "missed")


def ref(col, row=2):
    return {"blockId": BLOCK, "row": row, "col": col}


def sample():
    top = ["학년", "수업일수", "결석일수", "", "", "지각", "", "", "조퇴", "", "", "결과", "", "", "특기사항"]
    sub = ["", "", "질병", "미인정", "기타", "질병", "미인정", "기타", "질병", "미인정", "기타", "질병", "미인정", "기타", ""]
    values = ["1", "190", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "PRIVATE_SENTINEL"]
    raw = [top, sub, values, ["2", *values[1:]]]
    rects = [[[col * 10, row * 10, (col + 1) * 10, (row + 1) * 10]
              for col in range(15)] for row in range(4)]
    fields = {}
    for col, name in enumerate(DIRECT):
        fields[name] = {"state": "value", "value": int(values[col]), "raw": values[col],
                        "rule": "attendance-grade" if col == 0 else "attendance-count",
                        "inputs": [ref(col)]}
    for index, (name, total) in enumerate(zip(GROUPS, (6, 15, 24, 33))):
        fields[name] = {"state": "value", "value": total, "raw": "",
                        "rule": "attendance-reason-sum",
                        "inputs": [ref(col) for col in range(2 + index * 3, 5 + index * 3)]}
    return {"row": 2, "fields": fields}, raw, rects


def call(data):
    return AUDIT.audit_attendance_row(*data, BLOCK)


def reason(data, token, state, value, redacted=False):
    data[1][2][5] = token
    data[0]["fields"]["late.illness"].update(
        state=state, value=value, raw="" if redacted else token)
    data[0]["fields"]["late"].update(
        state=state, value=None if value is None else value + 11)


class AttendanceFieldContracts(unittest.TestCase):
    def rejected(self, data, code=None):
        with self.assertRaises(ValueError) as caught:
            call(data)
        self.assertRegex(str(caught.exception), r"^ATT_[A-Z_]+$")
        self.assertNotIn(BLOCK, str(caught.exception))
        self.assertNotIn("PRIVATE_SENTINEL", str(caught.exception))
        if code:
            self.assertEqual(str(caught.exception), code)

    def test_all_eighteen_fields_match_without_mutating_input(self):
        data = sample()
        before = copy.deepcopy(data)
        out = call(data)
        self.assertEqual(out["direct_fields_checked"], 14)
        self.assertEqual(out["derived_fields_checked"], 4)
        self.assertEqual(out["value_fields_matched"], 18)
        self.assertEqual(out["unverified_fields"], 0)
        self.assertEqual(out["source_mapping_unverified"], 1)
        self.assertEqual(out["table_completeness_unverified"], 1)
        self.assertTrue(data == before, "INPUT_MUTATED")

    def test_equal_reason_value_does_not_authorize_another_column(self):
        data = sample()
        data[1][2][3] = "1"
        data[0]["fields"]["absence.unexcused"].update(value=1, raw="1")
        data[0]["fields"]["absence"]["value"] = 5
        self.assertEqual(call(data)["value_fields_matched"], 18)
        data[0]["fields"]["absence.illness"]["inputs"] = [ref(3)]
        self.rejected(data, "ATT_REF")

    def test_same_count_vector_cannot_swap_year_rows(self):
        data = sample()
        for field in data[0]["fields"].values():
            for address in field["inputs"]:
                address["row"] = 3
        self.rejected(data, "ATT_REF")
        data = sample()
        data[0]["fields"]["grade"].update(value=2, raw="2")
        self.rejected(data)

    def test_same_values_cannot_reuse_another_block_address(self):
        data = sample()
        for field in data[0]["fields"].values():
            for address in field["inputs"]:
                address["blockId"] = "synthetic-other-block"
        self.rejected(data, "ATT_REF")

    def test_row_and_reference_addresses_require_exact_integers(self):
        for value in (-1, True, 2.0, 0, 1, 4, "2", None):
            with self.subTest(kind=type(value).__name__):
                data = sample()
                data[0]["row"] = value
                self.rejected(data, "ATT_ADDRESS")
        for key, value in (("row", True), ("row", 2.0), ("col", True), ("col", 1.0)):
            data = sample()
            data[0]["fields"]["schoolDays"]["inputs"][0][key] = value
            self.rejected(data, "ATT_REF")

    def test_exact_field_set_and_rules_are_required(self):
        data = sample()
        del data[0]["fields"]["late.other"]
        self.rejected(data, "ATT_FIELDS")
        data = sample()
        data[0]["fields"]["extra"] = copy.deepcopy(data[0]["fields"]["grade"])
        self.rejected(data, "ATT_FIELDS")
        for name in ("grade", "schoolDays", "late"):
            data = sample()
            data[0]["fields"][name]["rule"] = "OTHER_RULE"
            self.rejected(data, "ATT_RULE")

    def test_header_captions_are_independent_and_ordered(self):
        for row, left, right in ((0, 5, 8), (1, 2, 3)):
            data = sample()
            data[1][row][left], data[1][row][right] = data[1][row][right], data[1][row][left]
            self.rejected(data, "ATT_HEADER")
        data = sample()
        data[1][0][2] = unicodedata.normalize("NFD", " 결석\n일수 ")
        self.assertEqual(call(data)["value_fields_matched"], 18)

    def test_matrix_shapes_and_physical_cells_are_required(self):
        data = sample()
        data[1][2].pop()
        self.rejected(data, "ATT_SHAPE")
        data = sample()
        data[2].pop()
        self.rejected(data, "ATT_SHAPE")
        for replacement in (None, [0, 0, 0, 1], [0, 0, 1, float("nan")], [True, 0, 1, 1]):
            data = sample()
            data[2][2][5] = replacement
            self.rejected(data, "ATT_RECT")
        data = sample()
        data[2][2][5] = list(data[2][2][6])
        self.rejected(data, "ATT_RECT")

    def test_source_tokens_preserve_zero_blank_dot_and_invalid_states(self):
        cases = (
            ("0", "value", 0, False), ("", "missing", None, False),
            ("  ", "missing", None, False), (".", "missing", None, False),
            ("·", "invalid", None, False), ("･", "invalid", None, False),
            ("-1", "invalid", None, False), ("401", "invalid", None, False),
            ("1.5", "invalid", None, False), ("1e2", "invalid", None, False),
            ("１", "invalid", None, False), ("1\n2", "invalid", None, True),
        )
        for token, state, value, redacted in cases:
            with self.subTest(state=state):
                data = sample()
                reason(data, token, state, value, redacted)
                out = call(data)
                self.assertEqual(out["value_fields_matched"], 18 if state == "value" else 16)
                self.assertEqual(out["raw_redacted_fields"], int(redacted))
                self.assertEqual(out["source_blank_fields"], int(not token.strip()))
                self.assertEqual(out["source_dot_missing_fields"], int(token == "."))

    def test_grade_dot_and_blank_are_not_inherited_or_zero_filled(self):
        for token, state in ((".", "invalid"), ("", "missing"), ("0", "invalid"), ("4", "invalid")):
            data = sample()
            data[1][2][0] = token
            data[0]["fields"]["grade"].update(state=state, value=None, raw=token)
            self.assertEqual(call(data)["unverified_fields"], 1)
            data[0]["fields"]["grade"]["value"] = 0
            self.rejected(data, "ATT_VALUE")

    def test_partial_sum_has_invalid_before_missing_without_zero_fill(self):
        data = sample()
        for col, name, token, state in (
            (5, "late.illness", "", "missing"),
            (6, "late.unexcused", ".", "missing"),
            (7, "late.other", "·", "invalid"),
        ):
            data[1][2][col] = token
            data[0]["fields"][name].update(state=state, value=None, raw=token)
        data[0]["fields"]["late"].update(state="invalid", value=None)
        self.assertEqual(call(data)["unverified_fields"], 4)
        data[0]["fields"]["late"].update(state="missing", value=None)
        self.rejected(data, "ATT_STATE")

    def test_reported_sum_is_not_clamped_by_count_or_school_day_limits(self):
        data = sample()
        reason(data, "400", "value", 400)
        self.assertEqual(call(data)["value_fields_matched"], 18)
        data = sample()
        data[1][2][1] = "2"
        data[0]["fields"]["schoolDays"].update(value=2, raw="2")
        self.assertEqual(call(data)["value_fields_matched"], 18)

    def test_derived_inputs_cannot_be_reordered_or_changed_to_equal_sum_group(self):
        data = sample()
        data[0]["fields"]["absence"]["inputs"].reverse()
        self.rejected(data, "ATT_REF")
        data = sample()
        for col, name, value in zip((5, 6, 7), ("late.illness", "late.unexcused", "late.other"), (1, 2, 3)):
            data[1][2][col] = str(value)
            data[0]["fields"][name].update(value=value, raw=str(value))
        data[0]["fields"]["late"]["value"] = 6
        self.assertEqual(call(data)["value_fields_matched"], 18)
        data[0]["fields"]["absence"]["inputs"] = [ref(5), ref(6), ref(7)]
        self.rejected(data, "ATT_REF")

    def test_wrong_state_value_raw_and_nonfinite_payloads_are_rejected(self):
        for change, code in (({"state": "missing", "value": None}, "ATT_STATE"),
                             ({"value": True}, "ATT_VALUE"), ({"value": float("nan")}, "ATT_VALUE"),
                             ({"value": 99}, "ATT_VALUE"), ({"raw": " 4 "}, "ATT_RAW")):
            data = sample()
            data[0]["fields"]["late.illness"].update(change)
            self.rejected(data, code)

    def test_redacted_invalid_raw_cannot_be_reported_as_literal_blank(self):
        data = sample()
        reason(data, "01000000000", "invalid", None, redacted=True)
        out = call(data)
        self.assertEqual(out["raw_redacted_fields"], 1)
        self.assertEqual(out["source_blank_fields"], 0)
        data[0]["fields"]["late.illness"]["state"] = "missing"
        data[0]["fields"]["late"]["state"] = "missing"
        self.rejected(data, "ATT_STATE")

    def test_summary_header_and_wholly_empty_rows_are_not_candidates(self):
        for token in ("합계", "학년"):
            data = sample()
            data[1][2][0] = token
            self.rejected(data, "ATT_ROW_KIND")
        data = sample()
        data[1][2][:14] = [""] * 14
        self.rejected(data, "ATT_ROW_KIND")

    def test_notes_and_source_identifiers_are_never_returned(self):
        out = call(sample())
        self.assertTrue(all(type(value) is int for value in out.values()), "COUNTERS_ONLY")
        self.assertNotIn(BLOCK, str(out))
        self.assertNotIn("PRIVATE_SENTINEL", str(out))

    def test_ecmascript_whitespace_is_not_python_general_whitespace(self):
        for token, state, value, redacted in (
            ("\ufeff0\ufeff", "value", 0, False),
            ("\u001c0\u001c", "invalid", None, True),
            ("\u00850\u0085", "invalid", None, True),
        ):
            with self.subTest(state=state):
                data = sample()
                reason(data, token, state, value, redacted)
                self.assertEqual(call(data)["raw_redacted_fields"], int(redacted))
        data = sample()
        data[1][0][0] = "학\u0085년"
        self.rejected(data, "ATT_HEADER")


if __name__ == "__main__":
    unittest.main()
