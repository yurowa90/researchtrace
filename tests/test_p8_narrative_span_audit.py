"""Synthetic-only contract tests for the local narrative span diagnostic."""

import importlib.util
from pathlib import Path
import unittest


MODULE_PATH = Path(__file__).resolve().parents[1] / "scripts/p8_narrative_span_audit.py"
SPEC = importlib.util.spec_from_file_location("p8_narrative_span_audit", MODULE_PATH)
AUDIT = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(AUDIT)


class NarrativeSpanTests(unittest.TestCase):
    rectangle = [0, 0, 100, 100]

    def locate(self, raw, cell, start, end, segment, **kwargs):
        lines = kwargs.pop("lines", [{"raw": raw, "bbox": [1, 2, 90, 12]}])
        return AUDIT.locate_span(lines, cell, start, end, segment, kwargs.pop("rectangle", self.rectangle), **kwargs)

    def test_hangul_internal_span(self):
        result = self.locate("가나다라마", "가나다라마", 1, 4, "나다라")
        self.assertEqual(result["status"], "mapped")
        self.assertEqual(result["cellRange"], {"start": 0, "end": 5})
        self.assertEqual(result["segmentRange"], {"start": 1, "end": 4})
        self.assertEqual(result["spans"], [{"lineIndex": 0, "start": 1, "end": 4,
            "coverage": "partial", "bbox": [1, 2, 90, 12], "bboxIsOverApproximation": True}])

    def test_utf16_emoji_before_selection(self):
        result = self.locate("😀가나다", "😀가나다", 3, 5, "나다")
        self.assertEqual(result["segmentRange"], {"start": 2, "end": 4})

    def test_surrogate_middle_is_invalid(self):
        for start, end in [(1, 2), (0, 1), (1, 1)]:
            with self.subTest(start=start, end=end), self.assertRaisesRegex(ValueError, "^invalid_input$"):
                self.locate("😀가", "😀가", start, end, "")

    def test_raw_segment_mismatch_is_invalid(self):
        with self.assertRaisesRegex(ValueError, "^invalid_input$"):
            self.locate("가나다", "가나다", 0, 1, "나")

    def test_crlf_tab_and_explicit_ecmascript_spaces(self):
        result = self.locate("A B C", "A\r\n\tB\ufeffC", 0, 7, "A\r\n\tB\ufeffC")
        self.assertEqual(result["status"], "mapped")
        self.assertEqual(result["segmentRange"], {"start": 0, "end": 3})
        self.assertEqual(result["spans"][0]["coverage"], "full")
        self.assertEqual(AUDIT.norm("\u0085\u180e\u200b"), "\u0085\u180e\u200b")

    def test_whole_nfd_selection(self):
        result = self.locate("café", "cafe\u0301", 0, 5, "cafe\u0301")
        self.assertEqual(result["status"], "mapped")
        self.assertEqual(result["segmentRange"], {"start": 0, "end": 4})

    def test_nfd_split_is_unresolved_before_space_removal(self):
        result = self.locate("é", "e\u0301", 1, 2, "\u0301")
        self.assertEqual(result["status"], "normalization_boundary_unresolved")
        result = self.locate("é", "e \u0301", 2, 3, "\u0301")
        self.assertEqual(result["status"], "not_found")

    def test_hangul_jamo_split_is_unresolved(self):
        result = self.locate("가", "\u1100\u1161", 0, 1, "\u1100")
        self.assertEqual(result["status"], "normalization_boundary_unresolved")

    def test_source_lines_are_not_renormalized_after_concat(self):
        result = self.locate("", "é", 0, 1, "é", lines=[
            {"raw": "e", "bbox": [1, 1, 10, 10]},
            {"raw": "\u0301", "bbox": [1, 11, 10, 20]}])
        self.assertEqual(result["status"], "not_found")

    def test_full_cell_duplicates_remain_ambiguous_despite_bbox(self):
        result = self.locate("", "가나", 0, 1, "가", lines=[
            {"raw": "가나", "bbox": [1, 1, 10, 10]},
            {"raw": "가나", "bbox": [50, 50, 60, 60]}])
        self.assertEqual(result["status"], "ambiguous")
        self.assertEqual(result["matchCount"], 2)
        self.assertNotIn("segmentRange", result)

    def test_overlapping_full_cell_occurrences(self):
        result = self.locate("aaa", "aa", 0, 1, "a")
        self.assertEqual((result["status"], result["matchCount"]), ("ambiguous", 2))

    def test_repeated_short_segment_uses_offset(self):
        result = self.locate("앞가중가뒤", "앞가중가뒤", 3, 4, "가")
        self.assertEqual(result["segmentRange"], {"start": 3, "end": 4})

    def test_cross_line_partial_spans(self):
        result = self.locate("", "앞가나다뒤", 1, 4, "가나다", lines=[
            {"raw": "앞가나", "bbox": [1, 1, 30, 10]},
            {"raw": "다뒤", "bbox": [1, 11, 30, 20]}])
        self.assertEqual([(s["lineIndex"], s["start"], s["end"], s["coverage"])
                          for s in result["spans"]], [(0, 1, 3, "partial"), (1, 0, 1, "partial")])

    def test_empty_span_and_whitespace_span(self):
        self.assertEqual(self.locate("가", "가", 1, 1, "")["status"], "empty_span")
        self.assertEqual(self.locate("가 나", "가 나", 1, 2, " ")["status"], "empty_span")

    def test_not_found_and_unverified_every_status(self):
        result = self.locate("가", "나", 0, 1, "나")
        self.assertEqual(result, {"status": "not_found", "semanticVerification": "unverified", "matchCount": 0,
                                 "bboxDiagnostics": {"inside": 1, "overlap": 0, "outside": 0}})
        mapped = self.locate("가", "가", 0, 1, "가")
        self.assertEqual(mapped["semanticVerification"], "unverified")
        self.assertNotIn("raw", repr(mapped))
        self.assertNotIn("가", repr(mapped))

    def test_limits(self):
        self.assertEqual(self.locate("", "a" * 100001, 0, 0, "")["status"], "limit_unknown")
        self.assertEqual(self.locate("", "a", 0, 1, "a", lines=[{"raw": "", "bbox": [1, 1, 2, 2]}] * 10001)["status"], "limit_unknown")
        self.assertEqual(self.locate("a" * 2000001, "a", 0, 1, "a")["status"], "limit_unknown")
        self.assertEqual(self.locate("", "😀" * 50001, 0, 0, "")["status"], "limit_unknown")

    def test_inclusive_limits_count_all_heavily_overlapping_occurrences(self):
        result = self.locate("a" * 2000000, "a" * 100000, 0, 1, "a")
        self.assertEqual((result["status"], result["matchCount"]), ("ambiguous", 1900001))

    def test_invalid_offset_types_and_ranges(self):
        for start, end in [(False, 1), (0, True), (-1, 1), (1, 0), (0, 4), (0.0, 1)]:
            with self.subTest(start=start, end=end), self.assertRaisesRegex(ValueError, "^invalid_input$"):
                self.locate("가나", "가나", start, end, "가")

    def test_invalid_rectangle_and_bbox(self):
        invalid = [[0, 0, 0, 10], [0, 0, 10, -1], [0, 0, float("nan"), 10],
                   [0, 0, float("inf"), 10], [0, 0, True, 10], [0, 0, 10], "bad"]
        for box in invalid:
            with self.subTest(rectangle=box), self.assertRaisesRegex(ValueError, "^invalid_input$"):
                self.locate("가", "가", 0, 1, "가", rectangle=box)
            with self.subTest(bbox=box), self.assertRaisesRegex(ValueError, "^invalid_input$"):
                self.locate("", "가", 0, 1, "가", lines=[{"raw": "가", "bbox": box}])

    def test_outside_rectangle_is_diagnostic_and_never_selects_match(self):
        result = self.locate("", "가나", 0, 1, "가", rectangle=[0, 0, 10, 10], lines=[
            {"raw": "가", "bbox": [1, 1, 5, 5]},
            {"raw": "나", "bbox": [8, 8, 12, 12]},
            {"raw": "다", "bbox": [20, 20, 25, 25]}])
        self.assertEqual(result["status"], "mapped")
        self.assertEqual(result["bboxDiagnostics"], {"inside": 1, "overlap": 1, "outside": 1})
        result = self.locate("가나가나", "가나", 0, 1, "가", rectangle=[0, 0, 5, 5])
        self.assertEqual(result["status"], "ambiguous")

    def test_invalid_strings_and_structures_are_fixed_value_errors(self):
        for raw in [None, 1, "\ud800"]:
            with self.subTest(raw_type=type(raw).__name__), self.assertRaisesRegex(ValueError, "^invalid_input$"):
                self.locate(raw, "가", 0, 1, "가")
        for lines in [None, {}, [None], [{}]]:
            with self.subTest(lines_type=type(lines).__name__), self.assertRaisesRegex(ValueError, "^invalid_input$"):
                self.locate("", "가", 0, 1, "가", lines=lines)


if __name__ == "__main__":
    unittest.main()
