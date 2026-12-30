"""Synthetic G4 archive intake tests. No private archive or network."""
import hashlib
import io
import json
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import unittest
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

from scripts import p8_class_archive as intake


class ArchiveTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        self.entries = [(f"class/{20100+i} 예시{i}.pdf", f"%PDF-synthetic-{i}".encode())
                        for i in range(1, 26)]
        self.docs = [{"alias": f"S{i:03}", "pdfSha256": hashlib.sha256(data).hexdigest()}
                     for i, (_, data) in enumerate(self.entries, 1)]

    def stage(self, entries=None, alias="S008"):
        stream = io.BytesIO()
        with ZipFile(stream, "w", compression=ZIP_DEFLATED) as z:
            for name, data in entries or self.entries:
                z.writestr(name, data)
        source = stream.getvalue()
        intake.stage(io.BytesIO(source), self.docs, alias, self.root)
        self.assertEqual(source, stream.getvalue())

    def test_by_fingerprint_with_shuffled_rows(self):
        self.docs.reverse()
        self.stage(list(reversed(self.entries)))
        self.assertEqual({p.name for p in self.root.iterdir()},
                         {"S008.pdf", "manifest.json", "pre-pixel-observation-input-digests.json"})
        self.assertEqual((self.root / "S008.pdf").read_bytes(), self.entries[7][1])
        self.assertEqual(json.loads((self.root / "manifest.json").read_text()),
                         [{"alias": "S008", "title": "20108 예시8.pdf"}])
        hashes = json.loads((self.root / "pre-pixel-observation-input-digests.json").read_text())
        self.assertEqual(hashes, [{"alias": "S008", "sha256": self.docs[-8]["pdfSha256"]}])
        self.assertTrue(all(p.stat().st_mode & 0o077 == 0 for p in self.root.iterdir()))

    def test_refuse_before_writing(self):
        link = ZipInfo("20125 예시25.pdf")
        link.external_attr = (stat.S_IFLNK | 0o600) << 16
        name, data = self.entries[-1]
        for tail in [[], [(name, b"%PDF-changed")], [(name, self.entries[0][1])],
                     [("../" + name, data)], [(link, data)], [("class/20101 기타.pdf", data)],
                     [("class/20225 예시.pdf", data)], [(name, data), ("x.txt", b"x")]]:
            with self.assertRaises(ValueError) as err:
                self.stage(self.entries[:-1] + tail)
            self.assertNotIn("예시", str(err.exception))
            self.assertEqual(list(self.root.iterdir()), [])

    def test_invalid_receipt_and_alias(self):
        for key in ("alias", "pdfSha256"):
            docs = self.docs.copy()
            self.docs[-1] = {**docs[-1], key: docs[0][key]}
            with self.assertRaises(ValueError):
                self.stage()
            self.docs = docs
        with self.assertRaises(ValueError):
            self.stage(alias="S026")
        self.assertEqual(list(self.root.iterdir()), [])

    def test_cli_rejects_without_logging_private_paths(self):
        result = subprocess.run(
            [sys.executable, "-B", intake.__file__, "예시.zip", "예시.json", "S008", str(self.root)],
            cwd=self.root, capture_output=True, text=True, check=False,
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stderr.strip(), "CLASS_SOURCE_REFUSED")
        self.assertEqual(result.stdout, "")
        self.assertEqual(list(self.root.iterdir()), [])

    def test_destination_must_be_private_and_empty(self):
        self.root.chmod(0o755)
        with self.assertRaises(ValueError):
            self.stage()
        self.root.chmod(0o700)
        (self.root / "S008.pdf").write_bytes(b"original")
        with self.assertRaises(ValueError):
            self.stage()
        self.assertEqual((self.root / "S008.pdf").read_bytes(), b"original")
