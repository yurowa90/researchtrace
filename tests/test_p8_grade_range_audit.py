"""Synthetic range-contract tests; a missing module is API_ABSENT, not behavior RED."""
import importlib.util
from pathlib import Path
import unittest

MODULE = Path(__file__).resolve().parents[1] / "scripts/p8_grade_range_audit.py"
if not MODULE.exists():
    raise ImportError("API_ABSENT: p8_grade_range_audit.py")
SPEC = importlib.util.spec_from_file_location("p8_grade_range_audit", MODULE)
audit = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(audit)

HEADER = ["학기", "교과", "과목", "학점"]
A = ["1", "수학", "가상A", "2"]
B = ["1", "과학", "가상B", "3"]
SUMMARY = ["이수학점합계", "", "", "5"]


def segments(rows, page=1):
    return [dict(s, page=page) for s in audit.grade_segments(rows)["segments"]]


class GradeRangeAuditTest(unittest.TestCase):
    def test_01_empty_axes_preserve_original_maps_and_covered_none(self):
        grid, row_map, col_map = audit.canonical_grid([
            [None, " ", "\t"], ["", "가 상", "2"], ["", "", ""], [None, "나", "3"]
        ])
        self.assertEqual(grid, [["가상", "2"], ["나", "3"]])
        self.assertEqual(row_map, [1, 3])
        self.assertEqual(col_map, [1, 2])

    def test_02_ragged_long_row_is_rejected_not_zipped_or_truncated(self):
        with self.assertRaisesRegex(ValueError, "RECTANGULAR"):
            audit.canonical_grid([HEADER, A + ["원문꼬리"]])

    def test_03_nontext_cells_rejected_without_reflecting_contents(self):
        with self.assertRaisesRegex(ValueError, "CELL_TYPE"):
            audit.canonical_grid([[{"secret": "CANARY"}]])

    def test_04_last_course_missing_is_not_prefix_success(self):
        report = audit.match_segments(segments([HEADER, A, B]), segments([HEADER, A]))
        self.assertEqual(report["counts"], {"total": 1, "unique": 0, "ambiguous": 0, "absent": 1, "unresolved": 0})
        self.assertEqual(report["matches"][0]["candidate_indices"], [])

    def test_05_candidate_prefix_is_outside_header_range(self):
        extracted = audit.grade_segments([["앞선 본문", "", "", ""], HEADER, A, SUMMARY])
        self.assertEqual(extracted["residual_rows"], [0])
        self.assertEqual(extracted["segments"][0]["header_start"], 1)
        self.assertEqual(extracted["segments"][0]["row_map"], [1, 2, 3])
        report = audit.match_segments(segments([HEADER, A, SUMMARY]), [dict(extracted["segments"][0], page=1)])
        self.assertEqual(report["counts"]["unique"], 1)

    def test_06_one_block_two_headers_are_two_complete_ranges(self):
        result = audit.grade_segments([HEADER, A, HEADER, B, SUMMARY])
        self.assertEqual([s["rows"] for s in result["segments"]], [[HEADER, A], [HEADER, B, SUMMARY]])
        self.assertEqual([s["boundary"] for s in result["segments"]], ["next_header", "summary"])
        self.assertEqual([s["header_start"] for s in result["segments"]], [0, 2])

    def test_07_summary_closes_range_but_following_body_is_residual(self):
        result = audit.grade_segments([HEADER, A, SUMMARY, ["별도 본문", "", "", ""]])
        self.assertEqual(result["segments"][0]["rows"], [HEADER, A, SUMMARY])
        self.assertEqual(result["residual_rows"], [3])
        self.assertEqual(result["residual_count"], 1)

    def test_08_non_grade_tail_without_summary_is_unresolved_not_dropped(self):
        tail = ["성적표 뒤 본문", "", "", ""]
        source = segments([HEADER, A, tail])
        self.assertEqual(source[0]["rows"], [HEADER, A, ["성적표뒤본문", "", "", ""]])
        self.assertEqual(source[0]["unresolved_rows"], [2])
        report = audit.match_segments(source, segments([HEADER, A]))
        self.assertEqual(report["counts"]["unresolved"], 1)
        self.assertEqual(report["counts"]["unique"], 0)

    def test_09_duplicate_candidates_are_ambiguous(self):
        one = segments([HEADER, A])
        report = audit.match_segments(one, one + one)
        self.assertEqual(report["matches"][0]["status"], "ambiguous")
        self.assertEqual(report["matches"][0]["candidate_indices"], [0, 1])
        self.assertEqual(report["candidate_duplicate_groups"], [[0, 1]])

    def test_10_duplicate_sources_cannot_silently_consume_one_candidate(self):
        one = segments([HEADER, A])
        report = audit.match_segments(one + one, one)
        self.assertEqual(report["counts"]["unique"], 2)
        self.assertEqual(report["source_duplicate_groups"], [[0, 1]])
        self.assertEqual(report["candidate_reuse"], [{"candidate_index": 0, "source_indices": [0, 1], "source_statuses": ["unique", "unique"]}])
        self.assertFalse(report["one_to_one_exact"])

    def test_11_duplicate_sources_and_candidates_keep_all_occurrences(self):
        one = segments([HEADER, A])
        report = audit.match_segments(one + one, one + one)
        self.assertEqual(report["counts"]["ambiguous"], 2)
        self.assertEqual([r["source_indices"] for r in report["candidate_reuse"]], [[0, 1], [0, 1]])
        self.assertEqual([r["source_statuses"] for r in report["candidate_reuse"]], [["ambiguous", "ambiguous"], ["ambiguous", "ambiguous"]])

    def test_12_same_numbers_different_rows_or_order_do_not_match(self):
        source = segments([HEADER, A, B, SUMMARY])
        for rows in [[HEADER, B, A, SUMMARY], [HEADER, A, ["1", "과학", "가상C", "3"], SUMMARY]]:
            self.assertEqual(audit.match_segments(source, segments(rows))["counts"]["absent"], 1)

    def test_13_page_and_exact_credit_caption_are_required(self):
        source = segments([HEADER, A])
        self.assertEqual(audit.match_segments(source, segments([HEADER, A], 2))["counts"]["absent"], 1)
        alternate = ["학기", "교과", "과목", "단위수"]
        self.assertEqual(audit.match_segments(source, segments([alternate, A]))["counts"]["absent"], 1)

    def test_14_unresolved_candidate_is_not_positive_and_has_separate_index(self):
        report = audit.match_segments(segments([HEADER, A]), segments([HEADER, A, ["본문", "", "", ""]]))
        self.assertEqual(report["counts"]["absent"], 1)
        self.assertEqual(report["unresolved_candidate_indices"], [0])

    def test_15_no_header_keeps_all_nonempty_rows_as_residual(self):
        result = audit.grade_segments([["본문", "", "", ""], ["", "", "", ""]])
        self.assertEqual(result["segments"], [])
        self.assertEqual(result["residual_rows"], [0])

    def test_16_numeric_values_are_not_interpreted(self):
        rows = [HEADER, ["미확인", "수학", "가상A", "?"], ["이수학점합계", "", "", "999"]]
        report = audit.match_segments(segments(rows), segments(rows))
        self.assertEqual(report["counts"]["unique"], 1)
        self.assertFalse(report["numeric_validated"])
        self.assertFalse(report["semantic_approved"])
        self.assertNotIn("가상A", repr(report))

    def test_17_empty_summary_range_remains_unresolved(self):
        result = audit.grade_segments([HEADER, SUMMARY])
        self.assertEqual(result["segments"][0]["range_status"], "unresolved")

    def test_18_empty_inputs_are_not_vacuous_success(self):
        self.assertEqual(audit.canonical_grid([]), ([], [], []))
        report = audit.match_segments([], [])
        self.assertEqual(report["counts"]["total"], 0)
        self.assertFalse(report["one_to_one_exact"])

    def test_19_page_must_be_explicit_positive_integer(self):
        for page in [None, True, 0, 1.0]:
            with self.assertRaisesRegex(ValueError, "PAGE"):
                audit.match_segments(segments([HEADER, A], page), [])

    def test_20_source_header_count_and_summary_after_tail_are_preserved(self):
        result = audit.grade_segments([HEADER, A, ["본문", "", "", ""], SUMMARY, HEADER, B])
        self.assertEqual(result["source_header_count"], 2)
        self.assertEqual([s["range_status"] for s in result["segments"]], ["unresolved", "bounded"])
        self.assertEqual(result["segments"][0]["rows"][-1], SUMMARY)


if __name__ == "__main__":
    unittest.main()
