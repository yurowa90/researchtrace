"""Synthetic full-table binding checks, not source or semantic approval."""

import copy
import importlib.util
from pathlib import Path
import sys
import unittest
from unittest import mock

PATH = Path(__file__).resolve().parents[1] / "scripts" / "p8_narrative_catalogue_binding.py"
sys.path.insert(0, str(PATH.parent))
try:
    SPEC = importlib.util.spec_from_file_location("p8_narrative_catalogue_binding", PATH)
    BIND = importlib.util.module_from_spec(SPEC)
    SPEC.loader.exec_module(BIND)
finally:
    sys.path.pop(0)

HEADER = ["학기", "교과", "과목", "학점"]
ROWS = [HEADER, ["1", "가상 교과", "가상 과목", "2"], ["2", "가상 교과", "가상 과목", "3"]]


def source(cells=None, page=1, index=0):
    cells = copy.deepcopy(ROWS if cells is None else cells)
    rects = [[[col * 10, row * 10, (col + 1) * 10, (row + 1) * 10]
              for col in range(len(cells[0]))] for row in range(len(cells))]
    return {"page": page, "tableIndex": index, "cells": cells, "rects": rects}


def bind(tables=None, ir=None, page=1):
    return BIND.bind_table_cells([source()] if tables is None else tables,
                                 copy.deepcopy(ROWS) if ir is None else ir, page)


def edged_source(index=0, page=1):
    cells = [["가상 제목", None, None, None], *copy.deepcopy(ROWS),
             ["가상 뒤 기록", None, None, None]]
    table = source(cells, page=page, index=index)
    for row in (0, len(cells) - 1):
        table["rects"][row] = [[0, row * 10, 40, (row + 1) * 10], None, None, None]
    return table


def split_source(index=0):
    cells = [row + [None] for row in copy.deepcopy(ROWS)]
    cells.append(["가상 부속 문구", None, None, None, ""])
    table = source(cells, index=index)
    for row in table["rects"][:-1]:
        row[-1] = None
    table["rects"][-1] = [[0, 30, 35, 40], None, None, None, [35, 30, 40, 40]]
    return table


class CatalogueBindingContracts(unittest.TestCase):
    def test_split_tail_rejects_prior_geometry_below_the_final_band(self):
        for top in (40, 45):
            for value in ("2", ""):
                table, ir = split_source(), copy.deepcopy(ROWS)
                table["cells"][2][0] = ir[2][0] = value
                table["rects"][2][0] = [0, top, 10, top + 10]
                with self.subTest(top=top, blank=(value == "")):
                    out = BIND.bind_table_cells([table], ir, 1, following_block={
                        "type": "list", "pageNumber": 1, "listType": "unordered",
                        "text": "가상 부속 문구"})
                    self.assertNotEqual(out["status"], "unique")
                    self.assertIsNone(out["tailProof"])
                    self.assertIsNone(BIND.inspect_subject_cell(out, 2, 2))

    def test_split_tail_optional_argument_preserves_whole_table(self):
        self.assertEqual(bind(), BIND.bind_table_cells([source()], copy.deepcopy(ROWS), 1,
                                                       following_block=None))

    def test_split_tail_source_boundaries_precede_candidate_access(self):
        events, grid = [], copy.deepcopy(ROWS)
        real_split, real_canonical = BIND.source_split_tail, BIND.canonical_grid
        def split(cells, rects):
            events.append("source-split")
            return real_split(cells, rects)
        def canonical(cells):
            events.append("candidate" if cells is grid else "source-grid")
            return real_canonical(cells)
        other = split_source(1)
        other["cells"][-1][0] = "가상 다른 부속 문구"
        with mock.patch.object(BIND, "source_split_tail", split), \
             mock.patch.object(BIND, "canonical_grid", canonical):
            out = BIND.bind_table_cells([split_source(), other], grid, 1,
                following_block={"type": "list", "pageNumber": 1,
                                 "listType": "unordered", "text": "가상 부속 문구"})
        self.assertEqual(events.count("source-split"), 2)
        self.assertNotIn("source-split", events[events.index("candidate"):])
        self.assertEqual(out["status"], "ambiguous")

    def test_edge_band_keeps_original_physical_rows_and_residuals(self):
        table = edged_source()
        before = copy.deepcopy(table)
        out = bind([table])
        self.assertEqual(out["status"], "unique")
        self.assertEqual(out["matchKind"], "edge-band")
        self.assertEqual(out["sourceRowRange"], [1, 4])
        self.assertEqual(out["residualRows"], [0, 4])
        self.assertEqual(out["rowPairs"], [[0, 1], [1, 2], [2, 3]])
        self.assertEqual(BIND.inspect_subject_cell(out, 1, 2)["sourceRow"], 2)
        self.assertEqual(table, before)

    def test_edge_band_never_truncates_missing_or_reordered_course_rows(self):
        for ir in ([HEADER, ROWS[1]], [HEADER, ROWS[2]],
                   [HEADER, ROWS[2], ROWS[1]]):
            with self.subTest(ir=ir):
                self.assertEqual(bind([edged_source()], ir)["status"], "absent")

    def test_whole_table_and_edge_band_are_jointly_ambiguous(self):
        out = bind([source(), edged_source(index=1)])
        self.assertEqual(out["status"], "ambiguous")
        self.assertEqual(out["candidateTableIndices"], [0, 1])

    def test_same_edge_band_on_another_page_is_not_a_candidate(self):
        out = bind([source(), edged_source(index=1, page=2)])
        self.assertEqual(out["status"], "unique")
        self.assertEqual(out["sourceTableIndex"], 0)

    def test_whole_table_remains_selectable_when_a_band_also_exists(self):
        table = edged_source()
        out = bind([table], table["cells"])
        self.assertEqual(out["status"], "unique")
        self.assertEqual(out["matchKind"], "whole-table")
        self.assertEqual(out["residualRows"], [])
        self.assertEqual(BIND.inspect_subject_cell(out, 2, 2)["sourceRow"], 2)

    def test_header_only_band_is_not_subject_body_evidence(self):
        table = source([["가상 제목", None, None, None], HEADER,
                        ["가상 뒷말", None, None, None]])
        for row in (0, 2):
            table["rects"][row] = [[0, row * 10, 40, (row + 1) * 10], None, None, None]
        out = bind([table], [HEADER])
        self.assertEqual(out["status"], "unique")
        self.assertEqual(out["matchKind"], "edge-band")
        self.assertIsNone(BIND.inspect_subject_cell(out, 0, 2))
        self.assertIsNone(BIND.inspect_subject_cell(out, 1, 2))

    def test_internal_full_width_row_cannot_be_a_convenient_end(self):
        table = edged_source()
        table["cells"].insert(3, ["가상 중간 기록", None, None, None])
        table = source(table["cells"])
        for row in (0, 3, 5):
            table["rects"][row] = [[0, row * 10, 40, (row + 1) * 10], None, None, None]
        self.assertEqual(bind([table], [HEADER, ROWS[1]])["status"], "absent")

    def test_residual_geometry_cannot_be_removed_to_approve_subject_span(self):
        table = edged_source()
        # Last subject/credit cross the trailing full-width row.
        for col in (2, 3):
            table["rects"][3][col][3] = 50
        self.assertIn(bind([table])["status"], ("absent", "unresolved"))

    def test_subject_column_owner_cannot_masquerade_as_a_trailing_caption(self):
        table = edged_source()
        table["cells"][-1] = [None, None, "가상 누락 과목", None]
        table["rects"][-1] = [None, None, [0, 40, 40, 50], None]
        self.assertIn(bind([table])["status"], ("absent", "unresolved"))

    def test_non_subject_cell_cannot_overlap_a_removed_edge_owner(self):
        table = edged_source()
        table["rects"][3][0][3] = 50
        self.assertIn(bind([table])["status"], ("absent", "unresolved"))

    def test_outside_header_width_cell_cannot_hide_in_a_residual_row_band(self):
        cases = [(3, 0, [-10, 40, 0, 50]), (3, 3, [40, 30, 50, 50]),
                 (2, 0, [-10, 0, 0, 10]), (2, 3, [40, 0, 50, 30])]
        for row, col, box in cases:
            with self.subTest(row=row, col=col):
                table = edged_source()
                table["rects"][row][col] = box
                self.assertIn(bind([table])["status"], ("absent", "unresolved"))

    def test_empty_leading_row_geometry_cannot_be_ignored_to_select_an_edge_band(self):
        table = source([[None] * 4, ["가상 제목", None, None, None], *ROWS,
                        ["가상 뒤 기록", None, None, None]])
        table["rects"][0] = [[-10, 0, 0, 20], None, None, None]
        for row in (1, len(table["cells"]) - 1):
            table["rects"][row] = [[0, row * 10, 40, (row + 1) * 10], None, None, None]
        out = bind([table])
        self.assertIn(out["status"], ("absent", "unresolved"))
        self.assertIsNone(out["matchKind"])
        self.assertIsNone(BIND.inspect_subject_cell(out, 1, 2))

    def test_leading_multiple_cell_non_owner_cannot_be_cut_to_select_an_edge_band(self):
        table = edged_source()
        table["cells"][0] = ["가상 제목", "가상 제목", None, None]
        table["rects"][0] = [[0, 0, 20, 10], [20, 0, 40, 10], None, None]
        out = bind([table])
        self.assertIn(out["status"], ("absent", "unresolved"))
        self.assertIsNone(out["matchKind"])
        self.assertIsNone(BIND.inspect_subject_cell(out, 1, 2))

    def rejected(self, tables, ir, page=1):
        with self.assertRaises(ValueError) as caught:
            bind(tables, ir, page)
        self.assertRegex(str(caught.exception), r"^BIND_[A-Z_]+$")
        self.assertNotIn("PRIVATE_SENTINEL", str(caught.exception))

    def test_full_table_unique_keeps_identical_subjects_at_distinct_addresses(self):
        tables, ir = [source()], copy.deepcopy(ROWS)
        before = copy.deepcopy((tables, ir))
        out = bind(tables, ir)
        self.assertEqual(out["status"], "unique")
        self.assertEqual(out["sourceTableIndex"], 0)
        self.assertEqual(out["rowPairs"], [[0, 0], [1, 1], [2, 2]])
        self.assertEqual(out["colPairs"], [[0, 0], [1, 1], [2, 2], [3, 3]])
        first = BIND.inspect_subject_cell(out, 1, 2)
        second = BIND.inspect_subject_cell(out, 2, 2)
        self.assertEqual((first["sourceRow"], first["sourceCol"]), (1, 2))
        self.assertEqual((second["sourceRow"], second["sourceCol"]), (2, 2))
        self.assertNotEqual(first["rect"], second["rect"])
        self.assertIsNone(BIND.inspect_subject_cell(out, 1, 1))
        self.assertIsNone(BIND.inspect_subject_cell(out, 0, 2))
        self.assertTrue((tables, ir) == before, "INPUT_MUTATED")
        self.assertNotIn("가상", str(out))

    def test_repeated_short_subject_in_other_table_does_not_match_whole_grid(self):
        other = source(index=1)
        other["cells"][1][3] = "7"
        out = bind([other, source(index=8)])
        self.assertEqual(out["status"], "unique")
        self.assertEqual(out["sourceTableIndex"], 8)

    def test_full_canonical_duplicates_on_same_page_are_ambiguous(self):
        out = bind([source(index=3), source(index=4)])
        self.assertEqual(out["status"], "ambiguous")
        self.assertIsNone(out["sourceTableIndex"])
        self.assertEqual(out["cellLocations"], [])
        self.assertIsNone(BIND.inspect_subject_cell(out, 1, 2))

    def test_other_page_does_not_authorize_same_table(self):
        self.assertEqual(bind([source(page=2)])["status"], "absent")
        out = bind([source(page=2), source(index=9)])
        self.assertEqual(out["sourceTableIndex"], 9)

    def test_candidate_prefix_missing_last_row_and_source_prefix_are_absent(self):
        self.assertEqual(bind(ir=ROWS[:-1])["status"], "absent")
        self.assertEqual(bind([source(ROWS[:-1])])["status"], "absent")
        self.assertEqual(bind(ir=[HEADER, ROWS[2], ROWS[1]])["status"], "absent")

    def test_only_empty_axes_are_removed_and_original_indices_survive(self):
        padded = [[""] * 6]
        padded += [["", *row[:2], "", *row[2:]] for row in ROWS]
        padded += [[None] * 6]
        out = bind([source(padded)])
        self.assertEqual(out["status"], "unique")
        self.assertEqual(out["rowPairs"], [[0, 1], [1, 2], [2, 3]])
        self.assertEqual(out["colPairs"], [[0, 1], [1, 2], [2, 4], [3, 5]])
        location = BIND.inspect_subject_cell(out, 2, 2)
        self.assertEqual((location["sourceRow"], location["sourceCol"]), (3, 4))
        self.assertEqual(location["rect"], [40, 30, 50, 40])

    def test_internal_empty_cells_do_not_shift_neighboring_columns(self):
        cells = copy.deepcopy(ROWS)
        cells[1][1] = ""
        self.assertEqual(bind([source(cells)])["status"], "absent")
        out = bind([source(cells)], cells)
        self.assertEqual(out["status"], "unique")
        self.assertEqual(BIND.inspect_subject_cell(out, 1, 2)["sourceCol"], 2)

    def test_non_subject_merged_cells_are_separate_unresolved_geometry(self):
        cells = copy.deepcopy(ROWS)
        cells[2][0] = cells[2][1] = None
        table = source(cells)
        table["rects"][1][0][3] = table["rects"][1][1][3] = 30
        table["rects"][2][0] = table["rects"][2][1] = None
        out = bind([table], cells)
        self.assertEqual(out["status"], "unique")
        self.assertEqual(out["geometryStatus"], "partial")
        self.assertEqual(len(out["unresolvedCells"]), 2)
        self.assertIsNotNone(BIND.inspect_subject_cell(out, 2, 2))

    def test_missing_or_invalid_subject_rectangle_never_binds(self):
        for box in (None, [20, 10, 20, 20], [20, 10, 30, float("inf")], [True, 10, 30, 20]):
            with self.subTest(case="geometry"):
                table = source()
                table["rects"][1][2] = box
                out = bind([table])
                self.assertEqual(out["status"], "unresolved")
                self.assertIsNone(BIND.inspect_subject_cell(out, 1, 2))

    def test_merged_duplicate_subject_rectangle_does_not_alias_two_rows(self):
        table = source()
        table["rects"][2][2] = list(table["rects"][1][2])
        out = bind([table])
        self.assertEqual(out["status"], "unresolved")
        self.assertIsNone(BIND.inspect_subject_cell(out, 1, 2))
        self.assertIsNone(BIND.inspect_subject_cell(out, 2, 2))

    def test_subject_header_must_be_exact_in_a_catalogue_header(self):
        for caption in ("과목명", "유사과목", "PRIVATE_SENTINEL"):
            cells = copy.deepcopy(ROWS)
            cells[0][2] = caption
            out = bind([source(cells)], cells)
            self.assertEqual(out["status"], "unresolved")
            self.assertEqual(out["subjectHeaders"], [])
            self.assertIsNone(BIND.inspect_subject_cell(out, 1, 2))

    def test_repeated_header_is_reported_without_selecting_one(self):
        cells = [HEADER, ROWS[1], HEADER, ROWS[2]]
        out = bind([source(cells)], cells)
        self.assertEqual(out["status"], "unresolved")
        self.assertEqual(len(out["subjectHeaders"]), 2)
        self.assertIsNone(BIND.inspect_subject_cell(out, 1, 2))

    def test_boolean_negative_and_missing_source_identity_are_rejected(self):
        for page in (True, 0, -1, 1.0, "1", None):
            self.rejected([source()], ROWS, page)
        for key, value in (("page", True), ("page", -1), ("tableIndex", False), ("tableIndex", -1)):
            table = source()
            table[key] = value
            self.rejected([table], ROWS)
        table = source()
        del table["page"]
        self.rejected([table], ROWS)
        self.rejected([source(), source()], ROWS)

    def test_inspector_rejects_boolean_negative_float_and_missing_coordinates(self):
        out = bind()
        for row, col in ((True, 2), (1, True), (-1, 2), (1, -1), (1.0, 2), (None, 2), (1, None), (100, 2)):
            self.assertIsNone(BIND.inspect_subject_cell(out, row, col))

    def test_ragged_source_or_ir_and_mismatched_rectangles_are_rejected(self):
        self.rejected([source()], [HEADER, ["PRIVATE_SENTINEL"]])
        table = source()
        table["cells"][1].pop()
        self.rejected([table], ROWS)
        table = source()
        table["rects"].pop()
        self.rejected([table], ROWS)

    def test_empty_inputs_are_not_vacuous_success(self):
        self.assertEqual(bind([])["status"], "absent")
        self.assertEqual(bind(ir=[])["status"], "absent")
        self.assertEqual(bind([source([["", ""], [None, ""]])], [])["status"], "absent")

    def test_subject_rowspan_or_swapped_row_rectangle_is_unresolved(self):
        cells = copy.deepcopy(ROWS)
        cells[2][2] = None
        table = source(cells)
        table["rects"][1][2][3] = 30
        table["rects"][2][2] = None
        out = bind([table], cells)
        self.assertEqual(out["status"], "unresolved")
        self.assertIsNone(BIND.inspect_subject_cell(out, 1, 2))
        table = source()
        table["rects"][1][2], table["rects"][2][2] = table["rects"][2][2], table["rects"][1][2]
        out = bind([table])
        self.assertEqual(out["status"], "unresolved")
        self.assertIsNone(BIND.inspect_subject_cell(out, 1, 2))

    def test_subject_and_credit_rowspan_cannot_approve_each_other(self):
        cells = [HEADER, ["1", "가상 교과", "가상 과목", "2"],
                 ["2", "다른 교과", None, None]]
        for bad_neighbor in ([0, 20, 10, 30], None, [0, 20, 0, 30],
                             [0, 20, 10, float("nan")]):
            with self.subTest(case="independent_row_boundary"):
                table = source(cells)
                table["rects"][1][2][3] = table["rects"][1][3][3] = 30
                table["rects"][1][0][3] = table["rects"][1][1][3] = 30
                table["rects"][2][2] = table["rects"][2][3] = None
                table["rects"][2][0] = bad_neighbor
                before = copy.deepcopy(table)
                out = bind([table], cells)
                self.assertEqual(out["status"], "unresolved")
                self.assertEqual(out["reason"], "BIND_SUBJECT_GEOMETRY")
                self.assertIsNone(BIND.inspect_subject_cell(out, 1, 2))
                self.assertTrue(any(location["irRow"] == 1 and location["irCol"] == 2
                                    and location["reason"] == "BIND_SUBJECT_ROW_GEOMETRY"
                                    for location in out["unresolvedCells"]))
                self.assertEqual(table, before)

    def test_subject_and_credit_crossing_previous_row_is_unresolved(self):
        cells = [HEADER, ["1", "가상 교과", None, None],
                 ["2", "다른 교과", "가상 과목", "2"]]
        table = source(cells)
        table["rects"][1][2] = table["rects"][1][3] = None
        table["rects"][2][2][1] = table["rects"][2][3][1] = 10
        out = bind([table], cells)
        self.assertEqual(out["status"], "unresolved")
        self.assertIsNone(BIND.inspect_subject_cell(out, 2, 2))

    def test_removed_blank_row_keeps_independent_physical_boundary(self):
        cells = [HEADER, ROWS[1], [None] * 4]
        table = source(cells)
        table["rects"][1][2][3] = table["rects"][1][3][3] = 30
        table["rects"][2][2] = table["rects"][2][3] = None
        out = bind([table], [HEADER, ROWS[1]])
        self.assertEqual(out["rowPairs"], [[0, 0], [1, 1]])
        self.assertEqual(out["status"], "unresolved")
        self.assertIsNone(BIND.inspect_subject_cell(out, 1, 2))

    def test_duplicated_neighbor_box_still_exposes_a_physical_boundary(self):
        cells = [HEADER, ROWS[1], ["2", "다른 교과", None, None]]
        table = source(cells)
        table["rects"][1][2][3] = table["rects"][1][3][3] = 30
        table["rects"][2][2] = table["rects"][2][3] = None
        table["rects"][2][1] = list(table["rects"][2][0])
        out = bind([table], cells)
        self.assertEqual(out["status"], "unresolved")
        self.assertIsNone(BIND.inspect_subject_cell(out, 1, 2))

    def test_normal_row_boundary_allows_merged_and_invalid_non_subject_fields(self):
        cells = copy.deepcopy(ROWS)
        cells[2][0] = cells[2][1] = None
        table = source(cells)
        table["rects"][1][0][3] = 30
        table["rects"][1][1] = [10, 10, 20, float("inf")]
        table["rects"][2][0] = table["rects"][2][1] = None
        out = bind([table], cells)
        self.assertEqual(out["status"], "unique")
        self.assertIsNotNone(BIND.inspect_subject_cell(out, 1, 2))
        self.assertIsNotNone(BIND.inspect_subject_cell(out, 2, 2))

    def test_populated_source_row_without_valid_geometry_cannot_disappear(self):
        cells = [HEADER, ROWS[1], ["2", "다른 교과", None, None]]
        variants = {
            "missing": [None] * 4,
            "zero_height": [[col * 10, 20, (col + 1) * 10, 20] for col in range(4)],
            "nan": [[col * 10, float("nan"), (col + 1) * 10, 30] for col in range(4)],
            "infinite": [[col * 10, 20, (col + 1) * 10, float("inf")] for col in range(4)],
        }
        for name, boxes in variants.items():
            with self.subTest(case=name):
                table = source(cells)
                for box in table["rects"][1]:
                    box[3] = 30
                table["rects"][2] = boxes
                out = bind([table], cells)
                self.assertEqual(out["status"], "unresolved")
                self.assertIsNone(BIND.inspect_subject_cell(out, 1, 2))

    def test_reused_non_subject_band_cannot_hide_a_populated_row(self):
        cells = [HEADER, ROWS[1], ["2", "다른 교과", None, None]]
        table = source(cells)
        for box in table["rects"][1]:
            box[3] = 30
        table["rects"][2] = [[0, 10, 10, 30], [10, 10, 20, 30], None, None]
        out = bind([table], cells)
        self.assertEqual(out["status"], "unresolved")
        self.assertIsNone(BIND.inspect_subject_cell(out, 1, 2))

    def test_source_row_tops_must_increase_in_original_order(self):
        cells = [HEADER, ROWS[1], ["2", "다른 교과", None, None]]
        table = source(cells)
        for box in table["rects"][1]:
            box[3] = 30
        table["rects"][2] = [[0, 5, 10, 9], [10, 5, 20, 9], None, None]
        out = bind([table], cells)
        self.assertEqual(out["status"], "unresolved")
        self.assertIsNone(BIND.inspect_subject_cell(out, 1, 2))

    def test_fully_empty_row_without_geometry_does_not_require_a_row_top(self):
        cells = [HEADER, ROWS[1], [None] * 4, ROWS[2]]
        table = source(cells)
        table["rects"][2] = [None] * 4
        out = bind([table], ROWS)
        self.assertEqual(out["status"], "unique")
        self.assertEqual(out["rowPairs"], [[0, 0], [1, 1], [2, 3]])
        self.assertIsNotNone(BIND.inspect_subject_cell(out, 1, 2))
        self.assertIsNotNone(BIND.inspect_subject_cell(out, 2, 2))

    def test_nonadjacent_row_cannot_return_to_an_earlier_subject_band(self):
        cells = [HEADER, ROWS[1], ["2", "다른 교과", None, None],
                 ["3", "다른 교과", None, None]]
        table = source(cells)
        for box in table["rects"][1]:
            box[3] = 30
        table["rects"][2] = [[0, 30, 10, 40], [10, 30, 20, 40], None, None]
        table["rects"][3] = [[0, 10, 10, 30], [10, 10, 20, 30], None, None]
        out = bind([table], cells)
        self.assertEqual(out["status"], "unresolved")
        self.assertEqual(out["reason"], "BIND_SUBJECT_GEOMETRY")
        self.assertIsNone(BIND.inspect_subject_cell(out, 1, 2))


if __name__ == "__main__":
    unittest.main()
