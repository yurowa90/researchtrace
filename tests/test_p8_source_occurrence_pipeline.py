"""Public synthetic span-owner and page boundary checks; no PDF/student access."""
import importlib.util
import contextlib
import hashlib
import io
import json
import tempfile
import types
from unittest import mock
from pathlib import Path
import sys
import unittest

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS))
spec = importlib.util.spec_from_file_location("occurrence_pipeline", SCRIPTS / "p8_source_occurrence_audit.py")
pipeline = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pipeline)


def cell(text="", rs=1, cs=1):
    return {"text": text, "rowSpan": rs, "colSpan": cs}


def data(cells, page=1):
    return {"pages": [{"pageNumber": 1}], "blocks": [{"type": "table", "pageNumber": page, "table": {"rows": len(cells), "cols": len(cells[0]), "cells": cells}}]}


class PhysicalOwnerContracts(unittest.TestCase):
    def test_horizontal_owner_is_counted_once(self):
        units, stats = pipeline.physical_units(data([[cell("X", cs=2), cell()]]), [1])
        self.assertEqual(units[1], [{"id": "b0-r0-c0", "text": "X"}])
        self.assertEqual(stats["coveredEmptyCells"], 1)

    def test_vertical_owner_is_counted_once(self):
        units, stats = pipeline.physical_units(data([[cell("X", rs=2)], [cell()]]), [1])
        self.assertEqual(len(units[1]), 1)
        self.assertEqual(stats["coveredEmptyCells"], 1)

    def test_nonempty_covered_cell_is_not_silently_ignored(self):
        for text in ["X", "different"]:
            with self.assertRaises(pipeline.SourceAuditError):
                pipeline.physical_units(data([[cell("X", cs=2), cell(text)]]), [1])

    def test_same_text_distinct_owners_are_not_deduplicated(self):
        units, _ = pipeline.physical_units(data([[cell("X"), cell("X")]]), [1])
        self.assertEqual([u["text"] for u in units[1]], ["X", "X"])
        self.assertNotEqual(units[1][0]["id"], units[1][1]["id"])

    def test_span_bounds_and_overlap_refused(self):
        for d in [data([[cell("X", cs=2)]]), data([[cell(), cell("Y", rs=2)], [cell("X", cs=2), cell()]])]:
            with self.assertRaises(pipeline.SourceAuditError):
                pipeline.physical_units(d, [1])

    def test_invalid_grid_and_span_type_refused(self):
        for d in [data([[cell("X", rs=True)]]), data([[cell("X")], []])]:
            with self.assertRaises(pipeline.SourceAuditError):
                pipeline.physical_units(d, [1])

    def test_page_mismatch_refused(self):
        with self.assertRaises(pipeline.SourceAuditError):
            pipeline.physical_units(data([[cell("X")]], page=2), [1])
        d = data([[cell("X")]])
        d["pages"].append({"pageNumber": 1})
        with self.assertRaises(pipeline.SourceAuditError):
            pipeline.physical_units(d, [1])

    def test_non_table_without_string_text_rejected(self):
        for block in [{"type": "list", "pageNumber": 1, "text": ["hidden"]}, {"type": "unknown", "pageNumber": 1, "items": ["hidden"]}]:
            with self.assertRaises(pipeline.SourceAuditError):
                pipeline.physical_units({"pages": [{"pageNumber": 1}], "blocks": [block]}, [1])

    def test_covered_cell_span_metadata_must_be_unit(self):
        for covered in [cell(rs=2), cell(rs=True), cell(cs=0)]:
            with self.assertRaises(pipeline.SourceAuditError):
                pipeline.physical_units(data([[cell("X", cs=2), covered]]), [1])

    def test_page_numbers_must_be_exact_integers(self):
        for value in [True, 1.0]:
            d = data([[cell("X")]], page=value)
            with self.assertRaises(pipeline.SourceAuditError):
                pipeline.physical_units(d, [1])
            d = data([[cell("X")]])
            d["pages"][0]["pageNumber"] = value
            with self.assertRaises(pipeline.SourceAuditError):
                pipeline.physical_units(d, [1])

    def test_normalization_matches_frozen_contract(self):
        self.assertEqual(pipeline.norm("가 \n1.0"), "가1.0")
        self.assertNotEqual(pipeline.norm("1.0"), pipeline.norm("10"))


class SourceFirstContracts(unittest.TestCase):
    def fixture(self, root, count):
        source, ir = root / "source", root / "ir"
        source.mkdir(); ir.mkdir()
        manifest = []
        text = "PUBLIC_SYNTHETIC_SENTINEL"
        digest = lambda b: hashlib.sha256(b).hexdigest()
        for i in range(1, count + 1):
            alias = f"S{i:03}"
            raw = f"public-pdf-{i}".encode()
            (source / (alias + ".pdf")).write_bytes(raw)
            manifest.append({"alias": alias, "sha256": digest(raw), "pages": [{"page": 1, "nontextBlocks": 0, "lines": [{"sha256": digest(text.encode()), "rawSha256": digest(text.encode()), "chars": len(text), "bbox": [0, 0, 10, 10]}]}]})
            (ir / (alias + ".json")).write_text(json.dumps(data([[cell(text)]])))
        mf = root / "manifest.json"
        mf.write_text(json.dumps(manifest))
        class FakePage:
            def get_text(self, mode):
                return {"blocks": [{"type": 0, "lines": [{"spans": [{"text": text}], "bbox": [0, 0, 10, 10]}]}]}
        fake = types.SimpleNamespace(
            TOOLS=types.SimpleNamespace(mupdf_display_errors=lambda _: None, mupdf_display_warnings=lambda _: None),
            open=lambda **kwargs: contextlib.nullcontext([FakePage()]),
        )
        argv = ["audit", "--source-dir", str(source), "--ir-dir", str(ir), "--frozen-manifest", str(mf), "--out-dir", str(root / "output"), "--count", str(count)]
        return source, ir, mf, manifest, fake, argv, text

    def test_last_source_mismatch_prevents_all_ir_reads(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            source, ir, mf, manifest, fake, argv, text = self.fixture(root, 25)
            manifest[-1]["pages"][0]["lines"][0]["chars"] += 1
            mf.write_text(json.dumps(manifest))
            reads, original = [], Path.read_bytes
            def traced(path):
                if path.parent == ir:
                    reads.append(path.name)
                    raise AssertionError("IR read before all source checks")
                return original(path)
            with mock.patch.dict(sys.modules, {"fitz": fake}), mock.patch.object(sys, "argv", argv), mock.patch.object(Path, "read_bytes", traced):
                with self.assertRaisesRegex(pipeline.SourceAuditError, "^SOURCE_BASELINE_LINES$"):
                    pipeline.main()
            self.assertEqual(reads, [])
            self.assertFalse((root / "output" / "aggregate-private.json").exists())

    def test_count_invariant_is_explicit_even_with_optimization(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            source, ir, mf, manifest, fake, argv, text = self.fixture(root, 1)
            malformed = {"counts": {"total": 1, "absent": 0, "capacity_conflict": 0, "unique": 0, "ambiguous": 0, "unknown": 0}, "components": []}
            with mock.patch.dict(sys.modules, {"fitz": fake}), mock.patch.object(sys, "argv", argv), mock.patch.object(pipeline, "audit_page", return_value=malformed), contextlib.redirect_stdout(io.StringIO()):
                with self.assertRaisesRegex(pipeline.SourceAuditError, "^COUNT_INVARIANT$"):
                    pipeline.main()
            self.assertFalse((root / "output" / "aggregate-private.json").exists())

    def test_synthetic_main_has_only_private_metadata_and_safe_stdout(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            source, ir, mf, manifest, fake, argv, text = self.fixture(root, 1)
            output = io.StringIO()
            with mock.patch.dict(sys.modules, {"fitz": fake}), mock.patch.object(sys, "argv", argv), contextlib.redirect_stdout(output):
                pipeline.main()
            aggregate = json.loads((root / "output" / "aggregate-private.json").read_text())
            self.assertEqual(aggregate["counts"]["unique"], 1)
            self.assertEqual(aggregate["counts"]["documents"], 1)
            self.assertFalse(aggregate["semanticApproval"])
            self.assertEqual(aggregate["humanApprovalsAdded"], 0)
            self.assertEqual(aggregate["operationalWrites"], 0)
            self.assertEqual((root / "output").stat().st_mode & 0o777, 0o700)
            for file in (root / "output").iterdir():
                self.assertNotIn(text, file.read_text())
                self.assertEqual(file.stat().st_mode & 0o777, 0o600)
            self.assertNotIn(text, output.getvalue())
            self.assertNotIn(str(root), output.getvalue())


if __name__ == "__main__":
    unittest.main()
