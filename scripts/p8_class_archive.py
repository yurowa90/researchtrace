"""Stage one approved PDF for P8's private local probe, never extract a whole ZIP."""
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import sys
from unicodedata import normalize
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED

ALIASES = {f"S{i:03}" for i in range(1, 26)}
MAX_MEMBER = 32 * 1024 * 1024


def require(ok):
    if not ok:
        raise ValueError("CLASS_SOURCE_REFUSED")


def stage(source, documents, alias, destination):
    """Use a trusted local receipt. The ZIP must supply neither aliases nor expected hashes."""
    require(destination.resolve() == destination.absolute() and destination.is_dir())
    mode = destination.stat()
    require(mode.st_uid == os.getuid() and not mode.st_mode & 0o077 and not any(destination.iterdir()))
    require(len(documents) == len(ALIASES) and {row["alias"] for row in documents} == ALIASES)
    expected = {row["pdfSha256"]: row["alias"] for row in documents}
    require(len(expected) == len(ALIASES) and alias in ALIASES)
    require(all(re.fullmatch("[0-9a-f]{64}", key) for key in expected))
    selected = None
    placements = set()
    with ZipFile(source) as archive:
        for info in archive.infolist():
            name = normalize("NFC", info.orig_filename)
            path = PurePosixPath(name)
            require(not path.is_absolute() and ".." not in path.parts and "\\" not in name)
            require(name.isprintable() and not info.flag_bits & 1)
            kind = stat.S_IFMT(info.external_attr >> 16)
            if info.is_dir():
                require(kind in (0, stat.S_IFDIR) and info.file_size == 0)
                continue
            require(kind in (0, stat.S_IFREG) and info.compress_type in (ZIP_STORED, ZIP_DEFLATED))
            match = re.fullmatch(r"(201[0-9]{2}) ([^/]+)\.pdf", path.name)
            require(match and match[1] != "20100" and match[1] not in placements)
            placements.add(match[1])
            require(0 < info.file_size <= MAX_MEMBER and expected)
            with archive.open(info) as member:
                data = member.read(MAX_MEMBER + 1)
            require(len(data) == info.file_size and data.startswith(b"%PDF-"))
            digest = hashlib.sha256(data).hexdigest()
            require(digest in expected)
            if expected.pop(digest) == alias:
                selected = (path.name, digest, data)
    require(not expected and selected is not None)

    # The filename is only a local identity hint. The parser still verifies the document.
    title, digest, pdf = selected
    payloads = {
        alias + ".pdf": pdf,
        "manifest.json": json.dumps([dict(alias=alias, title=title)]).encode(),
        "pre-pixel-observation-input-digests.json":
            json.dumps([dict(alias=alias, sha256=digest)]).encode(),
    }
    created = []
    try:
        for filename, payload in payloads.items():
            target = destination / filename
            fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            created.append(target)
            with os.fdopen(fd, "wb") as out:
                out.write(payload)
    except BaseException:
        for item in created:
            item.unlink(missing_ok=True)
        raise


if __name__ == "__main__":
    try:
        archive_file, trusted_receipt, alias, output = sys.argv[1:]
        receipt = json.loads(Path(trusted_receipt).read_bytes())
        with Path(archive_file).open("rb") as stream:
            stage(stream, receipt["documents"], alias, Path(output))
    except Exception:
        # Library errors may contain private filenames. Never log exception text.
        sys.exit("CLASS_SOURCE_REFUSED")
    print("CLASS_SOURCE_VERIFIED")
