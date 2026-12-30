"""Independent synthetic source-cell attribution checks; no actual records."""
import copy
import importlib.util
from pathlib import Path
import unittest

MODULE = Path(__file__).resolve().parents[1] / "scripts" / "p8_grade_field_audit.py"
SPEC = importlib.util.spec_from_file_location("p8_grade_field_audit", MODULE)
AUDIT = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(AUDIT)

BLOCK = "synthetic-block"
MAIN = ["학기", "교과", "과목", "학점", "원점수/과목평균", "성취도", "성취도별분포비율", "석차등급", "수강자수", "비고"]
SIMPLE = ["학기", "교과", "과목", "학점", "성취도", "비고"]


def ref(row, col):
    return {"blockId": BLOCK, "row": row, "col": col}


def field(value, raw, row, col, state="value"):
    return {"state": state, "value": value, "raw": raw, "inputs": [ref(row, col)]}


def sample(simple=False, anchor=1):
    header = list(SIMPLE if simple else MAIN)
    values = ["1", "가상 교과", "가상 과목", "2", "A", ""] if simple else [
        "1", "가상 교과", "가상 과목", "2", "85/70.1(2.5)", "A",
        "A(20)B(20)C(20)D(20)E(20)", "3", "120", "",
    ]
    cells = [list(header), *[list(values) for _ in range(3)]]
    rects = [[[c * 10, r * 10, (c + 1) * 10, (r + 1) * 10]
              for c in range(len(header))] for r in range(4)]
    fields = {
        "semester": field(1, "1", anchor, 0),
        "subjectGroup": field("가상 교과", "가상 교과", anchor, 1),
        "subject": field("가상 과목", "가상 과목", anchor, 2),
        "credits": field(2, "2", anchor, 3),
        "creditUnit": field("credit", "학점", 0, 3),
        "achievement": field("A", "A", anchor, 4 if simple else 5),
        "grade": field(1, "[1학년]", 0, 0),
        "scale": field("rank5", "3", anchor, 7),
    }
    more = {
        "rawScore": field(85, "85", anchor, 4),
        "subjectMean": field(70.1, "70.1", anchor, 4),
        "stdDev": field(2.5, "2.5", anchor, 4),
        "rank": field(3, "3", anchor, 7),
        "enrollmentCount": field(120, "120", anchor, 8),
        "achievementDistribution": field(dict.fromkeys("ABCDE", 20), values[6] if not simple else "", anchor, 6),
    }
    if simple:
        more = {name: {"state": "not-applicable", "value": None, "raw": "", "inputs": []} for name in more}
    fields.update(more)
    return {"row": anchor, "fields": fields}, header, cells, rects


def run(data):
    return AUDIT.audit_row(*data, BLOCK)


class GradeFieldContracts(unittest.TestCase):
    def rejected(self, data):
        with self.assertRaises(AUDIT.GradeFieldAuditError) as caught:
            run(data)
        self.assertRegex(str(caught.exception), r"^[A-Z_]+$")
        self.assertNotIn(BLOCK, str(caught.exception))

    def test_main_compound_values_and_header_credit(self):
        data = sample()
        before = copy.deepcopy(data)
        out = run(data)
        self.assertEqual(out["value_fields_matched"], 12)
        self.assertEqual(out["policy_excluded_fields"], 2)
        self.assertEqual(out["profile_main2022"], 1)
        self.assertTrue(data == before, "INPUT_MUTATED")

    def test_simple_profile_separates_unverified_na(self):
        out = run(sample(simple=True))
        self.assertEqual(out["value_fields_matched"], 6)
        self.assertEqual(out["unverified_fields"], 6)
        self.assertEqual(out["na_policy_unverified"], 6)
        self.assertEqual(out["profile_achievement"], 1)

    def test_completion_header_keeps_p_in_achievement_without_na_approval(self):
        data = sample(simple=True)
        data[1][4] = data[2][0][4] = "이수여부"
        data[2][1][4] = "P"
        data[0]["fields"]["achievement"] = field("P", "P", 1, 4)
        before = copy.deepcopy(data)
        out = run(data)
        self.assertEqual(out["profile_completion2022"], 1)
        self.assertEqual(out["profile_achievement"], 0)
        self.assertEqual(out["value_fields_matched"], 6)
        self.assertEqual(out["unverified_fields"], 6)
        self.assertEqual(out["na_policy_unverified"], 6)
        self.assertEqual(out["curriculum_policy_unverified"], 1)
        self.assertTrue(data == before, "INPUT_MUTATED")

    def test_completion_p_cannot_reference_equal_remark_column(self):
        data = sample(simple=True)
        data[1][4] = data[2][0][4] = "이수여부"
        data[2][1][4] = data[2][1][5] = "P"
        data[0]["fields"]["achievement"] = field("P", "P", 1, 5)
        with self.assertRaises(AUDIT.GradeFieldAuditError) as caught:
            run(data)
        self.assertEqual(str(caught.exception), "REF_COLUMN")

    def test_legal_whitespace_between_grammar_tokens(self):
        data = sample()
        data[2][1][4] = " 85\n/\n70.1\n(2.5) "
        data[2][1][6] = "A (20)\nB(20)\nC(20) D(20) E(20)"
        data[0]["fields"]["achievementDistribution"]["raw"] = data[2][1][6]
        self.assertEqual(run(data)["value_fields_matched"], 12)

    def test_rank_cannot_reference_enrollment_column_even_with_equal_value(self):
        data = sample()
        data[2][1][8] = "3"
        data[0]["fields"]["enrollmentCount"] = field(3, "3", 1, 8)
        data[0]["fields"]["rank"]["inputs"] = [ref(1, 8)]
        self.rejected(data)

    def test_score_cannot_reference_identical_neighbor_row(self):
        data = sample()
        data[0]["fields"]["rawScore"]["inputs"] = [ref(2, 4)]
        self.rejected(data)

    def test_all_refs_cannot_shift_the_semantic_row_anchor(self):
        data = sample()
        for value in data[0]["fields"].values():
            if value["inputs"] and value["inputs"][0]["row"] == 1:
                value["inputs"][0]["row"] = 2
        self.rejected(data)

    def test_missing_with_zero_is_rejected(self):
        data = sample()
        data[0]["fields"]["rawScore"].update(state="missing", value=0)
        self.rejected(data)

    def test_policy_exclusion_still_checks_nonvalue_payload(self):
        for name in ("grade", "scale"):
            with self.subTest(field=name):
                data = sample()
                data[0]["fields"][name].update(state="ambiguous", value=0)
                self.rejected(data)

    def test_ascii_numeric_tokens_never_join_internal_spaces(self):
        for token in ("1\n2", "1 2", "１２", "١٢", "1e1", "+2", "2."):
            data = sample()
            data[2][1][3] = token
            data[0]["fields"]["credits"] = field(12, token, 1, 3)
            self.rejected(data)

    def test_external_numeric_whitespace_is_allowed(self):
        data = sample()
        data[2][1][3] = " \n2\t "
        self.assertEqual(run(data)["value_fields_matched"], 12)

    def test_compound_number_tokens_cannot_be_repaired(self):
        for token in ("85/7\n0.1(2.5)", "８５/70.1(2.5)", "85/70 .1(2.5)"):
            data = sample()
            data[2][1][4] = token
            self.rejected(data)

    def test_distribution_digits_cannot_be_joined(self):
        data = sample()
        data[2][1][6] = "A(2\n0)B(20)C(20)D(20)E(20)"
        data[0]["fields"]["achievementDistribution"]["raw"] = data[2][1][6]
        self.rejected(data)

    def test_valid_rowspan_owner_and_child(self):
        for anchor in (2, 3):
            data = sample(anchor=anchor)
            for col, name in ((0, "semester"), (1, "subjectGroup")):
                data[3][1][col][3] = (anchor + 1) * 10
                for row in range(2, anchor + 1):
                    data[2][row][col] = None
                    data[3][row][col] = None
                data[0]["fields"][name]["inputs"] = [ref(1, col), ref(anchor, col)]
            self.assertEqual(run(data)["value_fields_matched"], 12)

    def test_rowspan_intermediate_occupied_cell_breaks_inheritance(self):
        data = sample(anchor=3)
        data[2][3][0], data[3][3][0] = None, None
        data[3][1][0][3] = 40
        data[0]["fields"]["semester"]["inputs"] = [ref(1, 0), ref(3, 0)]
        self.rejected(data)

    def test_rowspan_child_must_equal_anchor(self):
        data = sample(anchor=2)
        data[0]["fields"]["semester"]["inputs"] = [ref(1, 0), ref(3, 0)]
        self.rejected(data)

    def test_rowspan_owner_rectangle_must_cover_child_row(self):
        data = sample(anchor=2)
        data[2][2][0], data[3][2][0] = None, None
        data[0]["fields"]["semester"]["inputs"] = [ref(1, 0), ref(2, 0)]
        self.rejected(data)

    def test_missing_expected_field_is_rejected(self):
        data = sample()
        del data[0]["fields"]["enrollmentCount"]
        self.rejected(data)

    def test_wrong_source_header_is_not_an_oracle(self):
        data = sample()
        data[1][7] = data[2][0][7] = "수강자수"
        self.rejected(data)

    def test_header_argument_must_equal_physical_header(self):
        data = sample()
        data[2][0][3] = "단위수"
        self.rejected(data)

    def test_subject_uses_subject_header_column(self):
        data = sample()
        data[2][1][1] = "가상 과목"
        data[0]["fields"]["subjectGroup"] = field("가상 과목", "가상 과목", 1, 1)
        data[0]["fields"]["subject"]["inputs"] = [ref(1, 1)]
        self.rejected(data)

    def test_credit_unit_is_header_only(self):
        data = sample()
        data[0]["fields"]["creditUnit"]["inputs"] = [ref(1, 3)]
        self.rejected(data)

    def test_unit_alias_does_not_approve_curriculum(self):
        data = sample()
        data[1][3] = data[2][0][3] = "단위수"
        data[0]["fields"]["creditUnit"] = field("unit", "단위수", 0, 3)
        out = run(data)
        self.assertEqual(out["value_fields_matched"], 12)
        self.assertEqual(out["curriculum_policy_unverified"], 1)

    def test_nonvalue_states_are_not_counted_as_matches(self):
        data = sample()
        states = ("missing", "invalid", "ambiguous", "not-calculated", "not-applicable")
        for name, state in zip(("rawScore", "subjectMean", "stdDev", "rank", "enrollmentCount"), states):
            data[0]["fields"][name].update(state=state, value=None)
        out = run(data)
        self.assertEqual(out["value_fields_matched"], 7)
        self.assertEqual(out["unverified_fields"], 5)
        for state in states:
            self.assertEqual(out["state_" + state], 1)

    def test_unsupported_profile_is_explicit(self):
        data = sample()
        data[1][4] = data[2][0][4] = "원점수/과목평균(표준편차)"
        self.rejected(data)

    def test_value_mismatch_and_raw_mismatch_are_rejected(self):
        for key, replacement in (("value", 84), ("raw", "84")):
            data = sample()
            data[0]["fields"]["rawScore"][key] = replacement
            self.rejected(data)

    def test_error_and_counter_never_reflect_raw_or_ids(self):
        data = sample()
        data[0]["fields"]["credits"].update(value="PRIVATE_SENTINEL", raw="PRIVATE_SENTINEL")
        self.rejected(data)
        out = run(sample())
        self.assertNotIn(BLOCK, str(out))
        self.assertNotIn("가상 과목", str(out))

    def test_summary_row_cannot_be_counted_as_a_course(self):
        data = sample()
        for value in data[0]["fields"].values():
            value.update(state="not-applicable", value=None, raw="", inputs=[])
        data[2][1] = ["이수학점합계", "", "", "5", "", "", "", "", "", ""]
        data[0]["fields"]["credits"] = field(5, "5", 1, 3)
        data[0]["fields"]["creditUnit"] = field("credit", "학점", 0, 3)
        self.rejected(data)

    def test_repeated_header_cannot_be_counted_as_a_course(self):
        data = sample()
        for value in data[0]["fields"].values():
            value.update(state="not-applicable", value=None, raw="", inputs=[])
        data[2][1] = list(MAIN)
        data[0]["fields"]["subject"] = field("과목", "과목", 1, 2)
        data[0]["fields"]["credits"] = field(None, "학점", 1, 3, state="missing")
        with self.assertRaises(AUDIT.GradeFieldAuditError) as caught:
            run(data)
        self.assertEqual(str(caught.exception), "MULTIPLE_OR_UNKNOWN_HEADERS")

    def test_body_after_swapped_unknown_header_cannot_use_first_header(self):
        data = sample(anchor=3)
        data[2][2] = list(MAIN)
        data[2][2][7], data[2][2][8] = data[2][2][8], data[2][2][7]
        with self.assertRaises(AUDIT.GradeFieldAuditError) as caught:
            run(data)
        self.assertEqual(str(caught.exception), "MULTIPLE_OR_UNKNOWN_HEADERS")


if __name__ == "__main__":
    unittest.main()
