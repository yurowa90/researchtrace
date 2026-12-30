"""Synthetic capture provenance checks; no student data or PDF dependency."""
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from p8_grade_source_audit import main, sha, verify_capture, verify_code_binding, semantic_block


class CaptureBindingTests(unittest.TestCase):
    def setUp(self):
        self.ir = b'{"blocks":[]}'
        self.ctx = b'{"context":{}}'
        self.envelope = {"parentDataDigest": "synthetic-parent", "contextDigest": "synthetic-context"}
        self.analysis = json.dumps(self.envelope).encode()
        self.binding = {"irSha256": sha(self.ir), "contextSha256": sha(self.ctx),
                        "analysisSha256": sha(self.analysis), **self.envelope}

    def test_matching_bytes(self):
        self.assertEqual(verify_capture(self.binding, self.ir, self.ctx, self.analysis), self.envelope)

    def test_stale_ir_even_if_json_equivalent(self):
        with self.assertRaisesRegex(ValueError, "^CAPTURE_BINDING_IR$"):
            verify_capture(self.binding, self.ir + b' ', self.ctx, self.analysis)

    def test_context_change(self):
        with self.assertRaisesRegex(ValueError, "^CAPTURE_BINDING_CONTEXT$"):
            verify_capture(self.binding, self.ir, self.ctx + b' ', self.analysis)

    def test_analysis_change(self):
        with self.assertRaisesRegex(ValueError, "^CAPTURE_BINDING_ANALYSIS$"):
            verify_capture(self.binding, self.ir, self.ctx, self.analysis + b' ')

    def test_internal_parent_disagreement(self):
        self.binding["parentDataDigest"] = "different-synthetic-parent"
        with self.assertRaisesRegex(ValueError, "^ENVELOPE_BINDING$"):
            verify_capture(self.binding, self.ir, self.ctx, self.analysis)

    def test_internal_context_disagreement(self):
        self.binding["contextDigest"] = "different-synthetic-context"
        with self.assertRaisesRegex(ValueError, "^ENVELOPE_BINDING$"):
            verify_capture(self.binding, self.ir, self.ctx, self.analysis)

    def test_stale_analysis_code_refused(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "scripts").mkdir()
            lib = root / "lib/trace/record-extract"
            lib.mkdir(parents=True)
            hashes = {}
            for name in ("local-semantic.ts", "contracts.ts"):
                (lib / name).write_bytes(b"// synthetic current code")
                hashes["../lib/trace/record-extract/" + name] = sha((lib / name).read_bytes())
            verify_code_binding(hashes, root)
            (lib / "contracts.ts").write_bytes(b"// synthetic changed code")
            with self.assertRaisesRegex(ValueError, "^CODE_BINDING_HASH$"):
                verify_code_binding(hashes, root)

    def test_generated_block_id_binds_page_type_and_global_index(self):
        ir = {"blocks": [{"type": "heading", "pageNumber": 1}, {"type": "table", "pageNumber": 2}]}
        self.assertIs(semantic_block(ir, "p2-b1"), ir["blocks"][1])
        for block_id in ("p1-b1", "p1-b0", "p2-b2", "b1"):
            with self.subTest(block_id=block_id), self.assertRaises(ValueError):
                semantic_block(ir, block_id)

    def test_later_source_failure_happens_before_any_ir_read(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            source, ir, capture = [root / name for name in ("source", "ir", "capture")]
            for folder in (source, ir, capture):
                folder.mkdir()
            records = [{"alias": f"S{i:03}"} for i in range(1, 26)]
            frozen = []
            for item in records:
                data = ("synthetic-" + item["alias"]).encode()
                (source / (item["alias"] + ".pdf")).write_bytes(data)
                frozen.append({**item, "sha256": sha(data)})
            frozen_path = root / "frozen.json"
            frozen_path.write_text(json.dumps(frozen))
            (capture / "capture-manifest-private.json").write_text(json.dumps({
                "kind": "trace.private-grade-audit-capture.v1", "documents": records, "codeHashes": {},
            }))
            reads = []
            original_read = Path.read_bytes

            def read(path):
                if path.parent == ir:
                    reads.append(path.name)
                return original_read(path)

            class EmptyPDF:
                def __enter__(self):
                    return []

                def __exit__(self, *_args):
                    return False

            def open_pdf(*, stream, filetype):
                if stream == b"synthetic-S002":
                    raise ValueError("SYNTHETIC_LATER_SOURCE_FAILURE")
                return EmptyPDF()

            fake_fitz = SimpleNamespace(open=open_pdf, TOOLS=SimpleNamespace(
                mupdf_display_errors=lambda _v: None, mupdf_display_warnings=lambda _v: None))
            args = ["audit", "--source-dir", str(source), "--ir-dir", str(ir),
                    "--capture-dir", str(capture), "--frozen-manifest", str(frozen_path),
                    "--out-dir", str(root / "output"), "--count", "25"]
            with patch.dict(sys.modules, {"fitz": fake_fitz}), patch.object(sys, "argv", args), \
                    patch.object(Path, "read_bytes", read), \
                    patch("p8_grade_source_audit.verify_code_binding"):
                with self.assertRaisesRegex(ValueError, "^SYNTHETIC_LATER_SOURCE_FAILURE$"):
                    main()
            self.assertEqual(reads, [])
            self.assertFalse((root / "output/aggregate-private.json").exists())


if __name__ == "__main__":
    unittest.main()
