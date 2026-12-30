"""Synthetic source-only edge contracts; no source or semantic approval.

These tests intentionally import the planned module directly. Until that module
exists, discovery failure means the API is absent, not a behavioral RED result.
Completely empty axes are canonical padding, not verified full-width residuals.
"""

import copy
import importlib.util
import inspect
from pathlib import Path
import sys
import unittest

PATH = Path(__file__).resolve().parents[1] / "scripts" / "p8_catalogue_source_edges.py"
sys.path.insert(0, str(PATH.parent))
try:
    SPEC = importlib.util.spec_from_file_location("p8_catalogue_source_edges", PATH)
    EDGE = importlib.util.module_from_spec(SPEC)
    SPEC.loader.exec_module(EDGE)
finally:
    sys.path.pop(0)

HEADER = ["학기", "교과", "과목", "학점"]
BODY = [["1", "가상 교과", "가상 과목", "2"],
        ["2", "다른 교과", "가상 과목", "3"]]
TITLE = ["가상 제목", None, None, None]
TAIL = ["가상 뒤 서술", None, None, None]


def table(rows=None):
    cells = copy.deepcopy([TITLE, HEADER, *BODY, TAIL] if rows is None else rows)
    rects = []
    for row_index, row in enumerate(cells):
        if row[0] is not None and all(value is None for value in row[1:]):
            boxes = [[0, row_index * 10, 40, (row_index + 1) * 10], None, None, None]
        else:
            boxes = [[col * 10, row_index * 10, (col + 1) * 10, (row_index + 1) * 10]
                     for col in range(4)]
        rects.append(boxes)
    return cells, rects


class CatalogueSourceEdgeContracts(unittest.TestCase):
    def call(self, cells, rects):
        before = copy.deepcopy((cells, rects))
        out = EDGE.source_edge_band(cells, rects)
        self.assertEqual((cells, rects), before, "INPUT_MUTATED")
        self.assertEqual(set(out), {"status", "reason", "startRow", "endRowExclusive", "residualRows"})
        self.assertIn(out["status"], ("candidate", "none", "unresolved"))
        if out["reason"] is not None:
            self.assertIsInstance(out["reason"], str)
            self.assertRegex(out["reason"], r"^EDGE_[A-Z_]+$")
        self.assertEqual(type(out["residualRows"]), list)
        self.assertEqual(out["residualRows"], sorted(set(out["residualRows"])))
        for row in out["residualRows"]:
            self.assertEqual(type(row), int)
            self.assertGreaterEqual(row, 0)
            self.assertLess(row, len(cells))
        if out["status"] != "candidate":
            self.assertIsNone(out["startRow"])
            self.assertIsNone(out["endRowExclusive"])
            self.assertEqual(out["residualRows"], [])
        self.assertNotIn("가상", str(out))
        return out

    def candidate(self, cells, rects, start, end, residual):
        out = self.call(cells, rects)
        self.assertEqual(out["status"], "candidate")
        self.assertEqual(type(out["startRow"]), int)
        self.assertEqual(type(out["endRowExclusive"]), int)
        self.assertEqual((out["startRow"], out["endRowExclusive"]), (start, end))
        self.assertEqual(out["residualRows"], residual)
        return out

    def unresolved(self, cells, rects):
        self.assertEqual(self.call(cells, rects)["status"], "unresolved")

    def test_verified_title_and_tail_leave_the_complete_catalogue(self):
        for credit in ("학점", "학점수", "단위수"):
            with self.subTest(credit=credit):
                cells, rects = table()
                cells[1][3] = credit
                self.candidate(cells, rects, 1, 4, [0, 4])

    def test_all_consecutive_verified_edge_rows_are_separated(self):
        cells, rects = table([TITLE, TITLE, HEADER, *BODY, TAIL, TAIL])
        self.candidate(cells, rects, 2, 5, [0, 1, 5, 6])

    def test_same_phrase_in_multiple_cells_is_not_a_full_width_owner(self):
        cells, rects = table([TITLE, HEADER, *BODY])
        cells[0] = ["가상 제목", "가상 제목", None, None]
        rects[0] = [[0, 0, 20, 10], [20, 0, 40, 10], None, None]
        self.unresolved(cells, rects)

    def test_missing_or_invalid_owner_geometry_cannot_authorize_a_cut(self):
        for box in (None, [0, 0, 40, 0], [0, float("nan"), 40, 10],
                    [0, 0, 40, float("inf")], [False, 0, 40, 10]):
            with self.subTest(case="owner_geometry"):
                cells, rects = table([TITLE, HEADER, *BODY])
                rects[0][0] = box
                self.unresolved(cells, rects)

    def test_duplicate_or_rowspanning_owner_cannot_authorize_a_cut(self):
        cells, rects = table([TITLE, TITLE, HEADER, *BODY])
        rects[1][0] = list(rects[0][0])
        self.unresolved(cells, rects)
        cells, rects = table([TITLE, HEADER, *BODY])
        rects[0][0][3] = 20
        self.unresolved(cells, rects)

    def test_owner_needs_exact_header_width_and_actual_none_children(self):
        for box in ([1, 0, 40, 10], [0, 0, 39, 10], [-1, 0, 40, 10], [0, 0, 41, 10]):
            with self.subTest(case="width"):
                cells, rects = table([TITLE, HEADER, *BODY])
                rects[0][0] = box
                self.unresolved(cells, rects)
        cells, rects = table([TITLE, HEADER, *BODY])
        cells[0][1] = ""
        self.unresolved(cells, rects)
        cells, rects = table([TITLE, HEADER, *BODY])
        rects[0][1] = [10, 0, 20, 10]
        self.unresolved(cells, rects)

    def test_full_width_owner_must_start_at_first_retained_header_column(self):
        cells, rects = table()
        cells[-1] = [None, None, "가상 누락 과목", None]
        rects[-1] = [None, None, [0, 40, 40, 50], None]
        self.unresolved(cells, rects)

    def test_other_row_cannot_overlap_an_edge_owner_with_positive_area(self):
        cells, rects = table()
        rects[3][0][3] = 50
        self.unresolved(cells, rects)

    def test_unknown_non_subject_geometry_cannot_prove_owner_exclusivity(self):
        for box in (None, [0, 30, 10, float("nan")],
                    [0, 30, 10, float("inf")]):
            with self.subTest(case="unknown_other_cell"):
                cells, rects = table()
                rects[3][0] = box
                self.unresolved(cells, rects)

    def test_outside_header_width_cannot_occupy_a_removed_row_band(self):
        cases = [(3, 0, [-10, 40, 0, 50]), (3, 3, [40, 30, 50, 50]),
                 (2, 0, [-10, 0, 0, 10]), (2, 3, [40, 0, 50, 30])]
        for row, col, box in cases:
            with self.subTest(row=row, col=col):
                cells, rects = table()
                rects[row][col] = box
                self.unresolved(cells, rects)

    def test_empty_leading_row_geometry_cannot_occupy_the_caption_band(self):
        cells, rects = table([[None] * 4, TITLE, HEADER, *BODY, TAIL])
        rects[0] = [[-10, 0, 0, 20], None, None, None]
        # Row tops still increase; this must reach the owner-band occupancy check.
        out = self.call(cells, rects)
        self.assertEqual(out["status"], "unresolved")
        self.assertEqual(out["reason"], "EDGE_OWNER_GEOMETRY")

    def test_internal_full_width_row_is_retained_not_used_as_a_prefix_end(self):
        cells, rects = table([TITLE, HEADER, BODY[0], TAIL, BODY[1], TAIL])
        self.candidate(cells, rects, 1, 5, [0, 5])

    def test_source_result_has_no_candidate_ir_subject_or_length_input(self):
        parameters = inspect.signature(EDGE.source_edge_band).parameters
        self.assertEqual(list(parameters), ["cells", "rects"])
        for parameter in parameters.values():
            self.assertNotIn(parameter.kind, (inspect.Parameter.VAR_POSITIONAL,
                                             inspect.Parameter.VAR_KEYWORD))
        cells, rects = table()
        expected = self.candidate(cells, rects, 1, 4, [0, 4])
        for candidate in ([HEADER, BODY[0]], [HEADER, *BODY], [HEADER, BODY[1]]):
            with self.subTest(candidate_rows=len(candidate)):
                self.assertEqual(self.call(cells, rects), expected)
                with self.assertRaises(TypeError):
                    EDGE.source_edge_band(cells, rects, candidate=candidate)

    def test_identical_subjects_keep_both_original_physical_rows(self):
        cells, rects = table()
        out = self.candidate(cells, rects, 1, 4, [0, 4])
        start, end = out["startRow"], out["endRowExclusive"]
        self.assertEqual(cells[start:end], [HEADER, *BODY])
        self.assertEqual([row for row in range(start, end) if cells[row][2] == "가상 과목"], [2, 3])
        self.assertNotEqual(rects[2][2], rects[3][2])

    def test_empty_axes_preserve_original_addresses_without_becoming_residual_owners(self):
        cells, rects = table()
        cells = [[None] * 6, *[[None, *row, None] for row in cells], [None] * 6]
        rects = [[None] * 6, *[[None, *row, None] for row in rects], [None] * 6]
        self.candidate(cells, rects, 2, 5, [1, 5])

    def test_missing_ambiguous_header_or_no_edges_never_selects_a_partial_catalogue(self):
        cells, rects = table([TITLE, BODY[0], TAIL])
        self.assertEqual(self.call(cells, rects)["status"], "none")
        cells, rects = table([HEADER, *BODY])
        self.assertEqual(self.call(cells, rects)["status"], "none")
        for box in (None, [20, 10, 20, 20], [20, 10, 30, float("inf")],
                    [10, 10, 30, 20], [20, 10, 30, 30]):
            with self.subTest(case="header_geometry"):
                cells, rects = table()
                rects[1][2] = box
                self.unresolved(cells, rects)
        cells, rects = table([TITLE, HEADER, BODY[0], HEADER, BODY[1], TAIL])
        self.unresolved(cells, rects)

    def test_malformed_inputs_raise_fixed_edge_codes_without_mutation(self):
        cells, rects = table()
        malformed = [
            (None, rects),
            ([HEADER, ["PRIVATE_SENTINEL"]], rects),
            ([HEADER, ["1", "가상 교과", 2, "2"]], rects[:2]),
            (cells, None),
            (cells, rects[:-1]),
            (cells, [[None], *rects[1:]]),
        ]
        for bad_cells, bad_rects in malformed:
            with self.subTest(case="shape"):
                before = copy.deepcopy((bad_cells, bad_rects))
                with self.assertRaises(ValueError) as caught:
                    EDGE.source_edge_band(bad_cells, bad_rects)
                self.assertRegex(str(caught.exception), r"^EDGE_[A-Z_]+$")
                self.assertNotIn("PRIVATE_SENTINEL", str(caught.exception))
                self.assertEqual((bad_cells, bad_rects), before, "INPUT_MUTATED")


if __name__ == "__main__":
    unittest.main()
