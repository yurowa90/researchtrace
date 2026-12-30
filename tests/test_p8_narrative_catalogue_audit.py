"""Synthetic integration of whole-table binding with catalogue references."""
import copy
from pathlib import Path
import sys
import unittest
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from p8_narrative_catalogue_audit import audit_catalogue_refs


def fixture():
    raw = [["학기", "교과", "과목", "학점"], ["1", "가상 교과", "가상 과목", "2"], ["2", "가상 교과", "가상 과목", "3"]]
    rects = [[[c * 20, r * 10, (c + 1) * 20, (r + 1) * 10] for c in range(4)] for r in range(3)]
    block = {"type": "table", "pageNumber": 1, "table": {"cells": [[{"text": t, "rowSpan": 1, "colSpan": 1} for t in row] for row in raw]}}
    def field(row):
        return {"state": "value", "value": "가상 과목", "inputs": [{"blockId": "p1-b9", "row": 1, "col": 0, "start": 0, "end": 5}, {"blockId": "p1-b0", "row": row, "col": 2}]}
    result = {"base": {"narratives": [{"subject": field(1)}, {"subject": field(2)}]}, "joint": {"joints": []}}
    return {"blocks": [block]}, result, [{"page": 1, "tableIndex": 0, "cells": raw, "rects": rects}]


def split_fixture():
    ir, result, source = fixture()
    original = source[0]
    original["cells"] = [row + [None] for row in original["cells"]]
    original["rects"] = [row + [None] for row in original["rects"]]
    original["cells"].append(["가상 부속 문구", None, None, None, ""])
    original["rects"].append([[0, 30, 70, 40], None, None, None, [70, 30, 80, 40]])
    ir["blocks"].append({"type": "list", "pageNumber": 1, "text": "가상 부속 문구",
                         "listType": "unordered"})
    return ir, result, source


class CatalogueAuditTests(unittest.TestCase):
    def test_split_tail_below_band_geometry_never_becomes_a_matched_reference(self):
        for top in (40, 45):
            for value in ("2", ""):
                ir, result, source = split_fixture()
                source[0]["cells"][2][0] = value
                ir["blocks"][0]["table"]["cells"][2][0]["text"] = value
                source[0]["rects"][2][0] = [0, top, 20, top + 10]
                with self.subTest(top=top, blank=(value == "")):
                    counts, details = audit_catalogue_refs(ir, result, source)
                    self.assertEqual(counts["single.matched"], 0)
                    self.assertTrue(all(d["location"] is None and d["tailProof"] is None
                                        for d in details))

    def test_split_tail_accounts_for_the_next_flat_block(self):
        data = split_fixture()
        before = copy.deepcopy(data)
        counts, details = audit_catalogue_refs(*data)
        self.assertEqual(data, before)
        self.assertEqual(counts["single.matched"], 2)
        self.assertEqual(counts["tables.matchKind.split-tail"], 1)
        self.assertEqual([d["location"]["sourceRow"] for d in details], [1, 2])
        for d in details:
            self.assertEqual(d["tailProof"]["followingBlockId"], "p1-b1")
            self.assertEqual(d["tailProof"]["tailRow"], 3)
            self.assertEqual(d["tailProof"]["blankCol"], 4)
            self.assertEqual(d["tailProof"]["textCol"], 0)
            self.assertNotIn("가상 부속 문구", str(d))

    def test_split_tail_does_not_skip_or_flatten_following_content(self):
        variants = []
        for key, value in (("children", []), ("footnoteText", ""), ("items", []),
                           ("spans", []), ("unknown", None)):
            ir, result, source = split_fixture()
            ir["blocks"][1][key] = value
            variants.append((ir, result, source))
        ir, result, source = split_fixture()
        ir["blocks"].insert(1, {"type": "paragraph", "pageNumber": 1, "text": "중간 기록"})
        variants.append((ir, result, source))
        ir, result, source = split_fixture()
        ir["blocks"][1]["pageNumber"] = 2
        variants.append((ir, result, source))
        ir, result, source = split_fixture()
        ir["blocks"].pop()
        variants.append((ir, result, source))
        for index, data in enumerate(variants):
            with self.subTest(case=index):
                counts, _ = audit_catalogue_refs(*data)
                self.assertEqual(counts["single.matched"], 0)

    def test_split_tail_keeps_internal_spaces_and_all_course_rows(self):
        for mode in ("inner-space", "extra-text", "missing-row", "swapped-rows"):
            ir, result, source = split_fixture()
            if mode == "inner-space":
                ir["blocks"][1]["text"] = "가상부속문구"
            elif mode == "extra-text":
                ir["blocks"][1]["text"] += " 추가 기록"
            elif mode == "missing-row":
                ir["blocks"][0]["table"]["cells"].pop()
                result["base"]["narratives"].pop()
            else:
                rows = ir["blocks"][0]["table"]["cells"]
                rows[1], rows[2] = rows[2], rows[1]
            with self.subTest(mode=mode):
                counts, _ = audit_catalogue_refs(ir, result, source)
                self.assertEqual(counts["single.matched"], 0)

    def test_split_tail_duplicate_originals_are_ambiguous(self):
        ir, result, source = split_fixture()
        duplicate = copy.deepcopy(source[0]); duplicate["tableIndex"] = 1
        counts, _ = audit_catalogue_refs(ir, result, source + [duplicate])
        self.assertEqual(counts["single.table-ambiguous"], 2)

    def test_split_source_competition_does_not_depend_on_following_content(self):
        for competitor in ("whole", "edge", "other-tail"):
            for following in ("valid", "missing", "footnote", "different-text"):
                ir, result, source = split_fixture()
                if competitor == "other-tail":
                    other = copy.deepcopy(source[0])
                    other["cells"][-1][0] = "가상 다른 부속 문구"
                else:
                    other = fixture()[2][0]
                    if competitor == "edge":
                        other["cells"].append(["가상 전폭 기록", None, None, None])
                        other["rects"].append([[0, 30, 80, 40], None, None, None])
                other["tableIndex"] = 1
                if following == "missing":
                    ir["blocks"].pop()
                elif following == "footnote":
                    ir["blocks"][1]["footnoteText"] = ""
                elif following == "different-text":
                    ir["blocks"][1]["text"] = "가상 다른 부속 문구"
                for reverse in (False, True):
                    sources = [source[0], other]
                    if reverse:
                        sources.reverse()
                    with self.subTest(competitor=competitor, following=following, reverse=reverse):
                        counts, details = audit_catalogue_refs(ir, result, sources)
                        self.assertEqual(counts["single.table-ambiguous"], 2)
                        self.assertEqual(counts["single.matched"], 0)
                        self.assertTrue(all(d["location"] is None for d in details))

    def test_unique_split_with_missing_following_is_unresolved_not_absent(self):
        ir, result, source = split_fixture()
        ir["blocks"].pop()
        counts, details = audit_catalogue_refs(ir, result, source)
        self.assertEqual(counts["single.table-unresolved"], 2)
        for d in details:
            self.assertIsNone(d["location"])
            self.assertIsNone(d.get("tailProof"))

    def test_duplicate_split_blocks_cannot_reuse_source(self):
        ir, result, source = split_fixture()
        ir["blocks"] += copy.deepcopy(ir["blocks"])
        result["base"]["narratives"][1]["subject"]["inputs"][1]["blockId"] = "p1-b2"
        with self.assertRaisesRegex(ValueError, "CAT_SOURCE_REUSED"):
            audit_catalogue_refs(ir, result, source)

    def test_split_and_whole_blocks_cannot_reuse_one_source_in_either_order(self):
        ir, result, source = split_fixture()
        whole = {"type": "table", "pageNumber": 1,
                 "table": {"cells": [[{"text": value or "", "rowSpan": 1, "colSpan": 1}
                                        for value in row] for row in source[0]["cells"]]}}
        ir["blocks"].append(whole)
        whole_field = copy.deepcopy(result["base"]["narratives"][0])
        whole_field["subject"]["inputs"][1]["blockId"] = "p1-b2"
        for reverse in (False, True):
            candidate = copy.deepcopy(result)
            candidate["base"]["narratives"].append(whole_field)
            if reverse:
                candidate["base"]["narratives"].reverse()
            with self.subTest(reverse=reverse), self.assertRaisesRegex(ValueError, "CAT_SOURCE_REUSED"):
                audit_catalogue_refs(ir, candidate, source)

    def test_edge_band_literal_uses_original_source_row(self):
        ir, result, source = fixture()
        table = source[0]
        table["cells"] = [["가상 제목", None, None, None], *table["cells"],
                          ["가상 뒷말", None, None, None]]
        table["rects"] = [[[c * 20, r * 10, (c + 1) * 20, (r + 1) * 10]
                           for c in range(4)] for r in range(5)]
        for row in (0, 4):
            table["rects"][row] = [[0, row * 10, 80, (row + 1) * 10], None, None, None]
        counts, details = audit_catalogue_refs(ir, result, source)
        self.assertEqual(counts["single.matched"], 2)
        self.assertEqual(counts["tables.matchKind.edge-band"], 1)
        self.assertEqual([d["location"]["sourceRow"] for d in details], [2, 3])

    def test_whole_and_band_in_different_blocks_cannot_reuse_one_source(self):
        ir, result, source = fixture()
        raw = [["가상 제목", None, None, None], *source[0]["cells"],
               ["가상 뒷말", None, None, None]]
        source[0]["cells"] = raw
        source[0]["rects"] = [[[c * 20, r * 10, (c + 1) * 20, (r + 1) * 10]
                                for c in range(4)] for r in range(5)]
        for row in (0, 4):
            source[0]["rects"][row] = [[0, row * 10, 80, (row + 1) * 10], None, None, None]
        whole = copy.deepcopy(ir["blocks"][0])
        whole["table"]["cells"] = [[{"text": text or "", "rowSpan": 1, "colSpan": 1}
                                    for text in row] for row in raw]
        ir["blocks"].append(whole)
        result["base"]["narratives"][0]["subject"]["inputs"][1] = {"blockId": "p1-b1", "row": 2, "col": 2}
        for reverse in (False, True):
            candidate = copy.deepcopy(result)
            if reverse:
                candidate["base"]["narratives"].reverse()
            with self.subTest(bandFirst=reverse), self.assertRaisesRegex(ValueError, "CAT_SOURCE_REUSED"):
                audit_catalogue_refs(ir, candidate, source)

    def test_same_name_different_rows_keeps_exact_addresses(self):
        counts, details = audit_catalogue_refs(*fixture())
        self.assertEqual(counts["single.matched"], 2)
        self.assertEqual([d["location"]["sourceRow"] for d in details], [1, 2])
        self.assertEqual(counts["distinctCatalogueBlocks"], 1)

    def test_equal_text_wrong_column_is_not_subject(self):
        ir, result, source = fixture()
        result["base"]["narratives"][0]["subject"]["inputs"][1]["col"] = 1
        result["base"]["narratives"][0]["subject"]["value"] = "가상 교과"
        counts, _ = audit_catalogue_refs(ir, result, source)
        self.assertEqual(counts["single.subject-address-unresolved"], 1)
        self.assertEqual(counts["single.matched"], 1)

    def test_canonical_space_equivalence_cannot_attest_literal_value(self):
        ir, result, source = fixture()
        source[0]["cells"][1][2] = "가상과목"
        counts, _ = audit_catalogue_refs(ir, result, source)
        self.assertEqual(counts["single.literal-mismatch"], 1)
        self.assertEqual(counts["single.matched"], 1)

    def test_duplicate_full_source_tables_are_not_selected(self):
        ir, result, source = fixture()
        other = copy.deepcopy(source[0]); other["tableIndex"] = 1
        counts, _ = audit_catalogue_refs(ir, result, source + [other])
        self.assertEqual(counts["single.table-ambiguous"], 2)
        self.assertEqual(counts["single.matched"], 0)

    def test_same_source_reused_by_another_ir_block_is_rejected(self):
        ir, result, source = fixture()
        ir["blocks"].append(copy.deepcopy(ir["blocks"][0]))
        result["base"]["narratives"][1]["subject"]["inputs"][1]["blockId"] = "p1-b1"
        with self.assertRaisesRegex(ValueError, "CAT_SOURCE_REUSED"):
            audit_catalogue_refs(ir, result, source)

    def test_missing_last_ir_row_does_not_pass_prefix_match(self):
        ir, result, source = fixture()
        ir["blocks"][0]["table"]["cells"].pop()
        result["base"]["narratives"].pop()
        counts, _ = audit_catalogue_refs(ir, result, source)
        self.assertEqual(counts["single.table-absent"], 1)

    def test_subject_and_credit_merged_together_cannot_pass_ir_span_one(self):
        ir, result, source = fixture()
        for col in (2, 3):
            source[0]["cells"][2][col] = None
            source[0]["rects"][1][col][3] = 30
            source[0]["rects"][2][col] = None
            ir["blocks"][0]["table"]["cells"][2][col]["text"] = ""
        result["base"]["narratives"].pop()
        counts, _ = audit_catalogue_refs(ir, result, source)
        self.assertEqual(counts["single.matched"], 0)
        self.assertEqual(counts["single.table-unresolved"], 1)

    def test_nonvalue_and_joint_references_remain_separate(self):
        ir, result, source = fixture()
        field = result["base"]["narratives"].pop()["subject"]
        result["base"]["narratives"].append({"subject": {"state": "ambiguous", "value": None, "inputs": []}})
        result["joint"]["joints"].append({"subjects": [{"subject": field}]})
        counts, _ = audit_catalogue_refs(ir, result, source)
        self.assertEqual(counts["single.nonvalueFields"], 1)
        self.assertEqual(counts["single.matched"], 1)
        self.assertEqual(counts["joint.matched"], 1)

    def test_subject_spans_require_integer_one(self):
        for key in ("rowSpan", "colSpan"):
            for invalid in (True, 1.0, "1", None, 2):
                ir, result, source = fixture()
                ir["blocks"][0]["table"]["cells"][1][2][key] = invalid
                with self.subTest(key=key, invalid=repr(invalid)):
                    counts, _ = audit_catalogue_refs(ir, result, source)
                    self.assertEqual(counts["single.ir-subject-span-unresolved"], 1)
                    self.assertEqual(counts["single.matched"], 1)

    def test_bad_ref_range_and_unknown_state_are_fixed_error_codes(self):
        for row in (-1, True, 3):
            ir, result, source = fixture()
            result["base"]["narratives"][0]["subject"]["inputs"][1]["row"] = row
            with self.subTest(row=row), self.assertRaisesRegex(ValueError, "CAT_ROW"):
                audit_catalogue_refs(ir, result, source)
        ir, result, source = fixture()
        result["base"]["narratives"][0]["subject"]["state"] = "not-an-enum"
        with self.assertRaisesRegex(ValueError, "CAT_SUBJECT_STATE"):
            audit_catalogue_refs(ir, result, source)


if __name__ == "__main__":
    unittest.main()
