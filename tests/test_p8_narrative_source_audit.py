"""Synthetic address/marker tests. No private fixture access."""
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("source", Path(__file__).resolve().parents[1] / "scripts/p8_narrative_source_audit.py")
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


class AddressTests(unittest.TestCase):
    def setUp(self):
        self.ir = {"blocks": [
            {"type": "heading", "pageNumber": 1, "text": "[1학년]"},
            {"type": "table", "pageNumber": 2, "table": {"cells": [[{"text": "😀 가상 문장"}]]}},
        ]}
        self.ref = {"blockId": "p2-b1", "row": 0, "col": 0, "start": 3, "end": 5}

    def test_utf16_is_not_python_character_offset(self):
        self.assertEqual(audit.resolve_ref(self.ir, self.ref)[-1], "가상")

    def test_wrong_page_same_block_rejected(self):
        with self.assertRaisesRegex(ValueError, "NAR_PAGE"):
            audit.resolve_ref(self.ir, {**self.ref, "blockId": "p1-b1"})

    def test_negative_boolean_and_outside_row(self):
        for row in (-1, True, 1):
            with self.subTest(row=row), self.assertRaisesRegex(ValueError, "NAR_ROW"):
                audit.resolve_ref(self.ir, {**self.ref, "row": row})

    def test_negative_boolean_and_outside_column(self):
        for col in (-1, True, 1):
            with self.subTest(col=col), self.assertRaisesRegex(ValueError, "NAR_COL"):
                audit.resolve_ref(self.ir, {**self.ref, "col": col})

    def test_surrogate_midpoint_rejected(self):
        with self.assertRaisesRegex(ValueError, "NAR_UNICODE_BOUNDARY"):
            audit.resolve_ref(self.ir, {**self.ref, "start": 1})

    def test_partial_range_and_extra_key_rejected(self):
        for ref in ({k: v for k, v in self.ref.items() if k != "end"}, {**self.ref, "sourceRef": "fake"}):
            with self.subTest(ref=ref), self.assertRaisesRegex(ValueError, "NAR_REF_KEYS"):
                audit.resolve_ref(self.ir, ref)

    def test_negative_boolean_reversed_ranges_rejected(self):
        for start, end in ((-1, 5), (True, 5), (3, False), (5, 3), (3, 100)):
            with self.subTest(start=start, end=end), self.assertRaisesRegex(ValueError, "NAR_RANGE"):
                audit.resolve_ref(self.ir, {**self.ref, "start": start, "end": end})

    def test_marker_only_literal_not_title_approval(self):
        f = {"state": "value", "value": 1}
        self.assertTrue(audit.grade_literal(f, "[1학년]"))
        self.assertFalse(audit.grade_literal(f, "[2학년]"))
        self.assertFalse(audit.grade_literal(f, "본문에 [1학년] 인용"))
        with self.assertRaisesRegex(ValueError, "NAR_GRADE"):
            audit.grade_literal({**f, "value": True}, "[1학년]")

    def test_opus_b1_partial_cell_cannot_attest_whole_grade_marker(self):
        ir = {"blocks": [{"type": "table", "pageNumber": 1, "table": {"cells": [[{"text": "[1학년]"}]]}}]}
        field = {"state": "value", "value": 1, "inputs": [{"blockId": "p1-b0", "row": 0, "col": 0, "start": 1, "end": 2}]}
        with self.assertRaisesRegex(ValueError, "NAR_GRADE_INPUT"):
            audit.grade_reference(ir, field)

    def test_grade_marker_uses_product_js_trim(self):
        field = {"state": "value", "value": 1}
        self.assertTrue(audit.grade_literal(field, "\ufeff[1학년]"))
        self.assertFalse(audit.grade_literal(field, "\x1c[1학년]"))
        self.assertFalse(audit.grade_literal(field, "[1 학년]"))

    def test_current_grade_provenance_is_exactly_one_whole_text_block(self):
        field = {"state": "value", "value": 1, "inputs": [{"blockId": "p1-b0"}]}
        self.assertEqual(audit.grade_reference(self.ir, field), {"blockId": "p1-b0"})
        with self.assertRaisesRegex(ValueError, "NAR_GRADE_INPUT"):
            audit.grade_reference(self.ir, {**field, "inputs": field["inputs"] * 2})
        with self.assertRaisesRegex(ValueError, "NAR_GRADE_LITERAL"):
            audit.grade_reference(self.ir, {**field, "value": 2})

    def test_whole_cell_and_heading_addresses(self):
        ref = {k: v for k, v in self.ref.items() if k not in ("start", "end")}
        self.assertEqual(audit.resolve_ref(self.ir, ref)[-1], "😀 가상 문장")
        self.assertEqual(audit.resolve_ref(self.ir, {"blockId": "p1-b0"})[-1], "[1학년]")

    def test_emission_order_and_geometric_order_are_separate(self):
        marker = {"status": "mapped", "page": 1, "segmentRange": {"start": 20, "end": 25}, "spans": [{"bbox": [0, 100, 100, 110]}]}
        body = {"status": "mapped", "page": 1, "segmentRange": {"start": 0, "end": 10}, "spans": [{"bbox": [0, 10, 100, 20]}]}
        result = audit.marker_order(marker, body)
        self.assertEqual(result["state"], "conflict")
        self.assertTrue(result["bodyStrictlyAboveMarkerBoxes"])
        self.assertFalse(result["readingOrderVerified"])
        body["spans"][0]["bbox"] = [0, 200, 100, 210]
        self.assertEqual(audit.marker_order(marker, body)["state"], "conflict")
        self.assertFalse(audit.marker_order(marker, body)["bodyStrictlyAboveMarkerBoxes"])

    def test_prior_page_marker_and_unresolved_location(self):
        marker = {"status": "mapped", "page": 1, "segmentRange": {"start": 20, "end": 25}}
        body = {"status": "mapped", "page": 2, "segmentRange": {"start": 0, "end": 10}}
        self.assertEqual(audit.marker_order(marker, body), {"state": "precedes", "readingOrderVerified": False})
        self.assertEqual(audit.marker_order({"status": "ambiguous"}, body), {"state": "unresolved"})


class StageCountTests(unittest.TestCase):
    def fixture(self, requested):
        context = {"blockKinds": {"p1-b0": "subject"}, "anchorHints": []}
        envelope = {
            "base": {"narratives": [{"segments": [], "bodyState": "missing"}], "ledger": [{"disposition": "partial"}], "coverage": {"state": "partial"}, "issues": []},
            "joint": {"joints": [], "coverage": {"state": "partial", "candidates": 0, "joined": 0, "deferred": 0}, "issues": []},
            "links": {"chains": [], "coverage": {"state": "partial", "requestedLinks": requested, "acceptedLinks": 0, "rejectedLinks": requested}, "issues": [{"code": "LINK_BINDING_MISMATCH" if requested else "LINK_INPUT_NOT_FOUND"}]},
        }
        return envelope, context, {"links": [{}] * requested}

    def test_rejected_links_not_counted_as_no_requests(self):
        rejected = audit.stage_counts(*self.fixture(2))
        absent = audit.stage_counts(*self.fixture(0))
        self.assertEqual(rejected["links.requested"], 2)
        self.assertEqual(rejected["links.rejected"], 2)
        self.assertEqual(absent["links.requested"], 0)
        self.assertEqual(rejected["links.issue.LINK_BINDING_MISMATCH"], 1)
        self.assertEqual(absent["links.issue.LINK_INPUT_NOT_FOUND"], 1)

    def test_empty_body_and_unproduced_scope_remain_in_denominator(self):
        counts = audit.stage_counts(*self.fixture(2))
        self.assertEqual(counts["base.entriesWithoutSegments"], 1)
        self.assertEqual(counts["base.missingBodyEntries"], 1)
        self.assertEqual(counts["base.requestedBlocks"], 1)
        self.assertEqual(counts["base.ledger.partial"], 1)

    def test_link_partition_mismatch_rejected(self):
        envelope, base, links = self.fixture(2)
        envelope["links"]["coverage"]["acceptedLinks"] = 1
        with self.assertRaisesRegex(ValueError, "NAR_LINK_ACCOUNTING"):
            audit.stage_counts(envelope, base, links)


if __name__ == "__main__":
    unittest.main()
