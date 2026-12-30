"""Synthetic original-table mapping tests; no PDF/real-data I/O."""
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("attendance_source", Path(__file__).resolve().parents[1] / "scripts/p8_attendance_source_audit.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def fixture():
    return [["학년", "수업일수", "결석일수", "", "", "지각", "", "", "조퇴", "", "", "결과", "", "", "특기사항"],
            ["", ""] + ["질병", "미인정", "기타"] * 4 + [""],
            ["1", "190"] + ["0"] * 12 + ["SYNTHETIC_NOTE"]]


class SourceMapping(unittest.TestCase):
    def test_empty_and_unsupported_rows_remain_in_source_denominator(self):
        raw = fixture() + [[""] * 15, ["합계"] + [""] * 14]
        candidate = {"rows": [{"row": 2}], "ledger": [
            {"row": 0, "disposition": "header"}, {"row": 1, "disposition": "header"},
            {"row": 2, "disposition": "candidate"}, {"row": 3, "disposition": "empty"},
            {"row": 4, "disposition": "unsupported", "code": "ROW_UNSUPPORTED"}],
            "accounting": {"totalRows": 5, "headerRows": 2, "candidateRows": 1,
                           "emptyRows": 1, "unsupportedRows": 1, "summaryRows": 0}}
        counts = module.audit_partition(candidate, raw)
        self.assertEqual(counts["sourcePartitionRows"], 5)
        self.assertEqual(counts["sourceEmptyRows"], 1)
        self.assertEqual(counts["sourceUnsupportedRows"], 1)
        candidate["rows"] = []
        with self.assertRaisesRegex(ValueError, "^ATT_ROW_DENOMINATOR$"):
            module.audit_partition(candidate, raw)
        candidate["rows"] = [{"row": 2}]
        candidate["ledger"][2]["disposition"] = "empty"
        with self.assertRaisesRegex(ValueError, "^ATT_LEDGER$"):
            module.audit_partition(candidate, raw)

    def test_identity_positions(self):
        raw = fixture()
        grid, rr, cc = module.canonical(raw)
        self.assertEqual(rr, [0, 1, 2])
        self.assertEqual(cc, list(range(15)))
        self.assertEqual(grid, [r[:14] for r in raw])

    def test_exact_title_and_empty_extra_column_keep_physical_coordinates(self):
        raw = fixture()
        raw.insert(0, ["2. 출결상황"] + [""] * 14)
        for row in raw:
            row.insert(4, "")
        grid, rr, cc = module.canonical(raw)
        self.assertEqual(grid, [r[:14] for r in fixture()])
        self.assertEqual(rr, [1, 2, 3])
        self.assertEqual(cc, [c for c in range(16) if c != 4])

    def test_nonempty_extra_column_not_silently_deleted(self):
        raw = fixture()
        for row in raw:
            row.insert(4, "")
        raw[-1][4] = "1"
        with self.assertRaisesRegex(ValueError, "^ATT_EXTRA_COLUMN$"):
            module.canonical(raw)

    def test_body_rows_never_removed(self):
        raw = fixture() + [[""] * 15]
        self.assertEqual(module.canonical(raw)[1], [0, 1, 2, 3])

    def test_notes_column_required_but_body_not_compared(self):
        raw = fixture()
        raw[-1][-1] = "DIFFERENT_SYNTHETIC_NOTE"
        self.assertEqual(module.canonical(raw)[0], module.canonical(fixture())[0])
        raw[0][-1] = ""
        with self.assertRaisesRegex(ValueError, "^ATT_HEADER$"):
            module.canonical(raw)

    def test_ragged_and_reordered_reason_header_rejected(self):
        raw = fixture()
        raw[-1].pop()
        with self.assertRaisesRegex(ValueError, "^ATT_GRID$"):
            module.canonical(raw)
        raw = fixture()
        raw[1][2], raw[1][3] = raw[1][3], raw[1][2]
        with self.assertRaisesRegex(ValueError, "^ATT_HEADER$"):
            module.canonical(raw)


if __name__ == "__main__":
    unittest.main()
