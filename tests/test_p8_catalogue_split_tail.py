"""Public synthetic split-tail contracts; no source or semantic approval.

The planned module is imported directly. API absence is not behavioral RED.
These helpers alone do not prove next-block adjacency, pair uniqueness, or
cross-block ownership; those are separate binder/audit integration contracts.
"""

import copy
import importlib.util
import inspect
from pathlib import Path
import sys
import unittest
import unicodedata


PATH = Path(__file__).resolve().parents[1] / "scripts" / "p8_catalogue_split_tail.py"
if not PATH.exists():
    raise ImportError("API_ABSENT: p8_catalogue_split_tail.py")
sys.path.insert(0, str(PATH.parent))
try:
    SPEC = importlib.util.spec_from_file_location("p8_catalogue_split_tail", PATH)
    SPLIT = importlib.util.module_from_spec(SPEC)
    SPEC.loader.exec_module(SPLIT)
finally:
    sys.path.pop(0)


TEXT = "가상 부속 문구"
HEADER = ["학기", "교과", "과목", "학점", None]


def fixture():
    # Five physical columns: 0, 10, 20, 30, 35, 40. Header col 3 spans 3..4.
    cells = [copy.deepcopy(HEADER),
             ["1", "가상 교과", "가상 과목", "2", None],
             ["2", "다른 교과", "가상 과목", "3", None],
             [TEXT, None, None, None, ""]]
    rects = []
    for row in range(3):
        rects.append([[0, row * 10, 10, (row + 1) * 10],
                      [10, row * 10, 20, (row + 1) * 10],
                      [20, row * 10, 30, (row + 1) * 10],
                      [30, row * 10, 40, (row + 1) * 10], None])
    rects.append([[0, 30, 35, 40], None, None, None, [35, 30, 40, 40]])
    return cells, rects


def flat(kind="paragraph", text=TEXT, page=1):
    result = {"type": kind, "text": text, "pageNumber": page}
    if kind == "list":
        result["listType"] = "unordered"
    return result


class SourceSplitTailContracts(unittest.TestCase):
    def call(self, cells, rects):
        # repr preserves NaN in an immutability check without NaN == NaN traps.
        before = repr((cells, rects))
        result = SPLIT.source_split_tail(cells, rects)
        self.assertEqual(repr((cells, rects)), before, "INPUT_MUTATED")
        self.assertIsInstance(result, dict)
        self.assertIn(result.get("status"), ("candidate", "none", "unresolved"))
        if result.get("reason") is not None:
            self.assertRegex(result["reason"], r"^SPLIT_[A-Z_]+$")
        self.assertNotIn("가상", repr(result))
        self.assertNotIn("PRIVATE_SENTINEL", repr(result))
        return result

    def rejected_geometry(self, cells, rects):
        self.assertIn(self.call(cells, rects)["status"], ("none", "unresolved"))

    def test_prior_row_owner_cannot_hide_wholly_below_tail(self):
        for top in (40, 45):
            for value in ("2", ""):
                cells, rects = fixture()
                cells[2][0] = value
                rects[2][0] = [0, top, 10, top + 10]
                with self.subTest(top=top, blank=(value == "")):
                    out = self.call(cells, rects)
                    self.assertNotEqual(out["status"], "candidate")
                    self.assertIsNone(out["tailRow"])

    def test_body_gap_above_tail_is_still_valid(self):
        cells, rects = fixture()
        for box in rects[2]:
            if box is not None:
                box[3] = 28
        out = self.call(cells, rects)
        self.assertEqual(out["status"], "candidate")
        self.assertEqual(out["tailRow"], 3)

    def test_merged_blank_owner_below_tail_is_rejected(self):
        cells, rects = fixture()
        cells[2][0:2] = ["", None]
        rects[2][0] = [0, 40, 20, 50]
        rects[2][1] = None
        out = self.call(cells, rects)
        self.assertEqual(out["status"], "unresolved")
        self.assertEqual(out["reason"], "SPLIT_TAIL_OCCUPANCY")
        self.assertIsNone(out["tailRow"])

    def test_merged_header_allows_a_tail_split_inside_its_last_owner(self):
        cells, rects = fixture()
        out = self.call(cells, rects)
        self.assertEqual(out["status"], "candidate")
        for key, expected in {"startRow": 0, "endRowExclusive": 3,
                              "tailRow": 3, "textCol": 0, "blankCol": 4}.items():
            self.assertIs(type(out[key]), int)
            self.assertEqual(out[key], expected)
        self.assertEqual(out["textRect"], [0, 30, 35, 40])
        self.assertEqual(out["blankRect"], [35, 30, 40, 40])
        self.assertEqual(out["coveredCols"], [1, 2, 3])
        self.assertEqual(cells[out["tailRow"]][out["blankCol"]], "")

    def test_blank_left_text_right_is_equally_valid(self):
        cells, rects = fixture()
        # Independently expose x=35 in an earlier physical row.
        cells[1][4] = ""
        rects[1][3] = [30, 10, 35, 20]
        rects[1][4] = [35, 10, 40, 20]
        cells[3] = ["", TEXT, None, None, None]
        rects[3] = [[0, 30, 10, 40], [10, 30, 40, 40], None, None, None]
        out = self.call(cells, rects)
        self.assertEqual(out["status"], "candidate")
        self.assertEqual((out["textCol"], out["blankCol"]), (1, 0))
        self.assertEqual(out["textRect"], [10, 30, 40, 40])
        self.assertEqual(out["blankRect"], [0, 30, 10, 40])
        self.assertEqual(out["coveredCols"], [2, 3, 4])

    def test_source_signature_has_no_candidate_or_prefix_length(self):
        params = inspect.signature(SPLIT.source_split_tail).parameters
        self.assertEqual(list(params), ["cells", "rects"])
        cells, rects = fixture()
        expected = self.call(cells, rects)
        for candidate in (cells[:1], cells[:2], cells[:3]):
            with self.subTest(candidate_rows=len(candidate)):
                self.assertEqual(self.call(cells, rects), expected)
                with self.assertRaises(TypeError):
                    SPLIT.source_split_tail(cells, rects, candidate=candidate)

    def test_owner_moved_to_wrong_physical_column_is_not_a_tail(self):
        cells, rects = fixture()
        cells[3] = [None, TEXT, None, None, ""]
        rects[3] = [None, [0, 30, 35, 40], None, None, [35, 30, 40, 40]]
        self.rejected_geometry(cells, rects)

    def test_all_source_owners_need_their_own_column_start(self):
        cells, rects = fixture()
        # The tail itself is valid; an earlier subject owner is misaddressed.
        rects[1][2] = [10, 10, 30, 20]
        self.rejected_geometry(cells, rects)

    def test_all_source_merged_children_must_be_none_in_both_matrices(self):
        for bad_text, bad_box in (("", None), ("PRIVATE_SENTINEL", None),
                                  (None, [35, 10, 40, 20])):
            cells, rects = fixture()
            cells[1][4], rects[1][4] = bad_text, bad_box
            with self.subTest(case="earlier_covered_child"):
                self.rejected_geometry(cells, rects)

    def test_tail_cannot_hide_an_empty_string_or_geometry_in_a_covered_cell(self):
        for bad_text, bad_box in (("", None), ("PRIVATE_SENTINEL", None),
                                  (None, [10, 30, 20, 40])):
            cells, rects = fixture()
            cells[3][1], rects[3][1] = bad_text, bad_box
            with self.subTest(case="tail_covered_child"):
                self.rejected_geometry(cells, rects)

    def test_explicit_blank_owner_cannot_be_replaced_by_covered_none(self):
        for value in (None, " ", "\t"):
            cells, rects = fixture()
            cells[3][4] = value
            self.rejected_geometry(cells, rects)

    def test_text_owner_must_span_multiple_original_columns(self):
        cells, rects = fixture()
        cells[1][4] = ""
        rects[1][3] = [30, 10, 35, 20]
        rects[1][4] = [35, 10, 40, 20]
        cells[3] = [TEXT, "", None, None, None]
        rects[3] = [[0, 30, 10, 40], [10, 30, 40, 40], None, None, None]
        self.rejected_geometry(cells, rects)

    def test_tail_two_nonempty_owners_or_no_text_owner_is_unsupported(self):
        for left, right in ((TEXT, "추가 원문"), ("", "")):
            cells, rects = fixture()
            cells[3][0], cells[3][4] = left, right
            self.rejected_geometry(cells, rects)

    def test_tail_union_has_no_gap_overlap_or_outside_header_width(self):
        for box in ([36, 30, 40, 40], [34, 30, 40, 40],
                    [35, 30, 41, 40], [35, 31, 40, 40], [35, 30, 40, 41]):
            cells, rects = fixture()
            rects[3][4] = box
            with self.subTest(box=box):
                self.rejected_geometry(cells, rects)

    def test_missing_invalid_and_boolean_geometry_never_proves_tail(self):
        bad_boxes = (None, [0, 30, 0, 40], [0, 30, 35, 30],
                     [0, float("nan"), 35, 40], [0, 30, float("inf"), 40],
                     [False, 30, 35, 40])
        for row, col in ((0, 2), (1, 0), (3, 0)):
            for box in bad_boxes:
                cells, rects = fixture()
                rects[row][col] = box
                with self.subTest(row=row, col=col, case="invalid_box"):
                    self.rejected_geometry(cells, rects)

    def test_finite_fractional_coordinates_are_valid(self):
        cells, rects = fixture()
        for boxes in rects:
            for box in boxes:
                if box is not None:
                    box[:] = [value / 2 + 0.25 for value in box]
        self.assertEqual(self.call(cells, rects)["status"], "candidate")

    def test_header_and_tail_owners_must_have_unique_rectangles(self):
        for destination, origin in (((1, 0), (0, 0)), ((1, 0), (3, 0)),
                                    ((3, 4), (3, 0))):
            cells, rects = fixture()
            rects[destination[0]][destination[1]] = list(rects[origin[0]][origin[1]])
            self.rejected_geometry(cells, rects)

    def test_tail_y_band_excludes_other_cells_even_outside_header_width(self):
        for box in ([0, 20, 10, 40], [45, 30, 50, 40]):
            cells, rects = fixture()
            rects[2][0] = box
            self.rejected_geometry(cells, rects)

    def test_source_row_tops_are_strict_and_in_original_order(self):
        for new_top, new_bottom in ((0, 10), (20, 30)):
            cells, rects = fixture()
            for box in rects[1]:
                if box is not None:
                    box[1], box[3] = new_top, new_bottom
            self.rejected_geometry(cells, rects)

    def test_internal_two_owner_row_is_not_a_convenient_prefix_end(self):
        cells, rects = fixture()
        cells[2], cells[3] = cells[3], cells[2]
        rects[2], rects[3] = rects[3], rects[2]
        for row in (2, 3):
            for box in rects[row]:
                if box is not None:
                    box[1], box[3] = row * 10, (row + 1) * 10
        self.rejected_geometry(cells, rects)

    def test_header_is_sole_first_row_and_body_is_nonempty(self):
        cells, rects = fixture()
        cells[1] = copy.deepcopy(HEADER)
        self.rejected_geometry(cells, rects)
        cells, rects = fixture()
        cells[0], cells[1] = cells[1], cells[0]
        self.rejected_geometry(cells, rects)
        cells, rects = fixture()
        self.rejected_geometry([cells[0], cells[3]], [rects[0], rects[3]])
        cells, rects = fixture()
        cells[0][2] = "과목명"
        self.rejected_geometry(cells, rects)

    def test_ambiguous_empty_physical_column_padding_is_not_invented(self):
        cells, rects = fixture()
        cells = [[None, *row] for row in cells]
        rects = [[None, *row] for row in rects]
        self.rejected_geometry(cells, rects)

    def test_extra_global_x_boundary_cannot_be_discarded_for_alignment(self):
        cells, rects = fixture()
        rects[1][0][2] = 9
        self.rejected_geometry(cells, rects)

    def test_header_owners_must_tile_the_independent_width_continuously(self):
        for right_edge in (9, 11):
            cells, rects = fixture()
            rects[0][0][2] = right_edge
            self.rejected_geometry(cells, rects)

    def test_geometry_only_rows_before_header_or_after_tail_are_not_padding(self):
        cells, rects = fixture()
        for boxes in rects:
            for box in boxes:
                if box is not None:
                    box[1] += 10
                    box[3] += 10
        self.rejected_geometry([[None] * 5, *cells],
                               [[[0, 0, 40, 10], None, None, None, None], *rects])
        cells, rects = fixture()
        self.rejected_geometry([*cells, [None] * 5],
                               [*rects, [[0, 40, 40, 50], None, None, None, None]])

    def test_malformed_input_raises_fixed_codes_and_does_not_echo_text(self):
        cells, rects = fixture()
        malformed = ((None, rects), ([HEADER, ["PRIVATE_SENTINEL"]], rects[:2]),
                     ([HEADER, ["1", "교과", 2, "2", None]], rects[:2]),
                     (cells, None), (cells, rects[:-1]),
                     (cells, [[None], *rects[1:]]),
                     ([["PRIVATE_SENTINEL"] * 257], [[None] * 257]))
        for bad_cells, bad_rects in malformed:
            before = repr((bad_cells, bad_rects))
            with self.subTest(case="malformed"):
                with self.assertRaises(ValueError) as caught:
                    SPLIT.source_split_tail(bad_cells, bad_rects)
                self.assertRegex(str(caught.exception), r"^SPLIT_[A-Z_]+$")
                self.assertNotIn("PRIVATE_SENTINEL", str(caught.exception))
                self.assertEqual(repr((bad_cells, bad_rects)), before)


class FlatFollowingBlockContracts(unittest.TestCase):
    def check(self, block, expected, page=1, source_text=TEXT):
        before = repr((block, page, source_text))
        result = SPLIT.flat_block_matches(block, page, source_text)
        self.assertIs(type(result), bool)
        self.assertIs(result, expected)
        self.assertEqual(repr((block, page, source_text)), before, "INPUT_MUTATED")

    def test_all_three_closed_flat_types_accept_entire_text(self):
        for kind in ("paragraph", "heading", "list"):
            self.check(flat(kind), True)
        self.check({**flat("heading"), "level": 3}, True)
        for list_type in ("ordered", "unordered"):
            self.check({**flat("list"), "listType": list_type}, True)

    def test_nfc_and_js_outer_trim_are_the_only_text_normalization(self):
        decomposed = unicodedata.normalize("NFD", TEXT)
        self.check(flat(text="\ufeff\u00a0\t" + decomposed + "\r\n\u3000"), True)
        self.check(flat(), True, source_text="\ufeff" + decomposed + "\u00a0")
        for text in ("가상부속문구", "가상  부속 문구", "가상\n부속 문구",
                     "앞 " + TEXT, TEXT + " 뒤", TEXT[:-1],
                     "\u0085" + TEXT, "\u001c" + TEXT, "\u200b" + TEXT):
            with self.subTest(case="literal_mismatch"):
                self.check(flat(text=text), False)

    def test_unknown_or_nested_keys_are_rejected_even_when_empty(self):
        for kind in ("paragraph", "heading", "list"):
            for key in ("children", "items", "runs", "spans", "footnotes", "footnoteText",
                        "footnoteBlocks", "quote", "indent", "listDepth", "href", "unknown"):
                for value in (None, [], {}, ""):
                    with self.subTest(kind=kind, key=key, value_type=type(value).__name__):
                        self.check({**flat(kind), key: value}, False)

    def test_required_fields_and_candidate_types_are_strict(self):
        for key in ("type", "text", "pageNumber"):
            block = flat()
            del block[key]
            self.check(block, False)
        for block in (None, [], "PRIVATE_SENTINEL", {**flat(), "text": None},
                      {**flat(), "text": True}, {**flat(), "text": 1},
                      flat("table"), flat("Paragraph"), flat(None)):
            self.check(block, False)

    def test_source_and_candidate_text_are_bounded_strings(self):
        for source in (None, True, 1, [], "x" * 100001):
            self.check(flat(), False, source_text=source)
        self.check(flat(text="x" * 100001), False)

    def test_pages_are_equal_positive_exact_integers(self):
        for page in (None, True, 0, -1, 1.0, "1", 2):
            self.check(flat(page=page), False)
        for page in (None, True, 0, -1, 1.0, "1"):
            self.check(flat(), False, page=page)

    def test_bbox_has_exact_shape_same_page_and_finite_nonnegative_position(self):
        good = {"page": 1, "x": 0, "y": 1.25, "width": 40, "height": 10}
        self.check({**flat(), "bbox": good}, True)
        for box in (None, [], {**good, "extra": None},
                    {key: value for key, value in good.items() if key != "page"}):
            self.check({**flat(), "bbox": box}, False)
        for key in good:
            invalid = (True, "1", None, float("nan"), float("inf"))
            if key == "page":
                invalid += (0, -1, 1.0, 2)
            elif key in ("width", "height"):
                invalid += (0, -1)
            else:
                invalid += (-0.5,)
            for value in invalid:
                self.check({**flat(), "bbox": {**good, key: value}}, False)

    def test_style_is_closed_and_all_present_values_are_typed(self):
        self.check({**flat(), "style": {}}, True)
        good = {"bold": True, "italic": False, "strike": False,
                "underline": True, "fontSize": 10.5, "fontName": "가상 글꼴"}
        self.check({**flat(), "style": good}, True)
        self.check({**flat(), "style": {"fontName": "x" * 200}}, True)
        for style in (None, [], {"unknown": None}, {"fontName": "x" * 201},
                      {"fontName": None}, {"fontName": 1}):
            self.check({**flat(), "style": style}, False)
        for key in ("bold", "italic", "strike", "underline"):
            for value in (0, 1, "true", None):
                self.check({**flat(), "style": {key: value}}, False)
        for value in (True, 0, -1, float("nan"), float("inf"), "10", None):
            self.check({**flat(), "style": {"fontSize": value}}, False)

    def test_type_specific_optional_fields_cannot_cross_profiles(self):
        missing_list_type = flat("list")
        del missing_list_type["listType"]
        self.check(missing_list_type, False)
        for value in (True, 0, 7, 1.0, "1", None):
            self.check({**flat("heading"), "level": value}, False)
        for value in (None, True, 1, "ORDERED", "bullet"):
            self.check({**flat("list"), "listType": value}, False)
        for kind in ("paragraph", "list"):
            self.check({**flat(kind), "level": 1}, False)
        for kind in ("paragraph", "heading"):
            self.check({**flat(kind), "listType": "unordered"}, False)


if __name__ == "__main__":
    unittest.main()
