#!/usr/bin/env python3
"""Prepare two public H0/B1 source probes; native verification remains separate.

Use an existing Python with PyMuPDF and an existing absolute output directory:
  /existing/python scripts/generate-marker-single-owner-fixtures.py --out-dir /existing/dir

No installation, input discovery, network access or existing-output replacement.
The companion JSON freezes source arithmetic, not product acceptance.
"""

import argparse
from contextlib import ExitStack
import hashlib
import importlib.util
from pathlib import Path
import re
import sys


sys.dont_write_bytecode = True
REPO = Path(__file__).resolve().parent.parent
HELPER_PATH = REPO / "scripts/generate-marker-bbox-pair-fixtures.py"
SPEC = importlib.util.spec_from_file_location("public_marker_bbox_generator", HELPER_PATH)
COMMON = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(COMMON)
GenerationError = COMMON.GenerationError
require = COMMON.require

KINDS = ("full-base", "glyph-only")
MAX_BYTES = 1_000_000
# Explicit Tz is essential: glyph-only replaces the stream that previously
# supplied Tz. Both variants therefore contain exactly the same complete probe.
PROBE = (
    b"q 1 0 0 1 0 0 cm .07 .07 .07 rg BT /F1+0 10 Tf "
    b"42.85714 Tz 0 Tc 0 Tw 0 Ts 0 Tr "
    b"1 0 0 1 170 525 Tm (12) Tj ET Q\n"
)
NUMBER = rb"[+-]?(?:\d+(?:\.\d*)?|\.\d+)"
CM = re.compile(rb"(?<!\S)(" + NUMBER + (rb"\s+" + NUMBER) * 5 + rb")\s+cm(?=\s|$)")


def filename(kind):
    require(kind in KINDS, "UNKNOWN_SINGLE_OWNER_CASE")
    return f"synthetic-marker-single-owner-{kind}.pdf"


def check_source(document):
    require(not document.is_encrypted and not document.needs_pass, "PUBLIC_BASE_ENCRYPTED")
    require(document.page_count == 3, "PUBLIC_BASE_PAGE_COUNT_MISMATCH")
    COMMON.check_page_geometry(document)
    COMMON.assert_no_links_or_attachments(document)
    COMMON.check_base_font_and_contents(document)
    require(
        document.xref_get_key(7, "FontBBox") == ("array", "[0 -200 1000 801]"),
        "PUBLIC_BASE_FONT_BBOX_MISMATCH",
    )
    source = document.xref_stream(COMMON.ORIGINAL_CONTENT_XREF)
    # A bounded assertion on this SHA-pinned public stream, not a PDF parser.
    # The base has no inline images; each literal/hex string is discarded before
    # checking every explicit cm. With only identity cm, q/Q cannot change CTM.
    stripped = re.sub(rb"\((?:\\.|[^()\\])*\)|<[^<>]*>|%[^\r\n]*", b" ", source)
    matrices = CM.findall(stripped)
    require(bool(matrices), "PUBLIC_BASE_CTM_COMMAND_MISSING")
    require(
        all(tuple(map(float, values.split())) == (1, 0, 0, 1, 0, 0) for values in matrices),
        "PUBLIC_BASE_NONIDENTITY_CTM",
    )
    require(
        len(re.findall(rb"(?<!\S)cm(?=\s|$)", stripped)) == len(matrices),
        "PUBLIC_BASE_CTM_COMMAND_SHAPE",
    )
    return source


def font_snapshot(document):
    objects = []
    for xref in (6, 7, 8):
        entries = []
        for key in sorted(document.xref_get_keys(xref)):
            value = document.xref_get_key(xref, key)
            # MuPDF serializes the single-element Filter array as its scalar
            # equivalent and reorders dictionary keys. Preserve every key and
            # typed value; normalize only this observed lossless spelling.
            if xref == 6 and key == "Filter" and value == ("array", "[/FlateDecode]"):
                value = ("name", "/FlateDecode")
            entries.append((key, value))
        objects.append(tuple(entries))
    return (
        tuple(objects),
        document.xref_stream(6),
        document.xref_stream_raw(6),
    )


def clean_bytes(document, kind, fitz):
    COMMON.assert_no_links_or_attachments(document)
    document.set_metadata({})
    document.del_xml_metadata()
    title = f"TEST ONLY synthetic single owner marker {kind}"
    document.set_metadata({"title": title})
    data = document.tobytes(garbage=1, deflate=True, no_new_id=True)
    require(0 < len(data) < MAX_BYTES, "SYNTHETIC_PDF_SIZE_LIMIT")
    with fitz.open(stream=data, filetype="pdf") as checked:
        COMMON.assert_no_links_or_attachments(checked)
        COMMON.check_page_geometry(checked)
        require(not checked.get_xml_metadata(), "OUTPUT_XML_METADATA_NOT_EMPTY")
        require(checked.metadata.get("title") == title, "OUTPUT_TITLE_MISMATCH")
        require(
            all(not checked.metadata.get(key) for key in (
                "author", "subject", "keywords", "creator", "producer",
                "creationDate", "modDate", "trapped",
            )),
            "OUTPUT_METADATA_NOT_EMPTY",
        )
    return data


def build_outputs(base_bytes, fitz):
    outputs = {}
    for kind in KINDS:
        with fitz.open(stream=base_bytes, filetype="pdf") as document:
            original = check_source(document)
            fonts = font_snapshot(document)
            untouched = {
                index: [document.xref_stream(xref) for xref in document[index].get_contents()]
                for index in (0, 2)
            }
            page = document[1]
            new_xref = document.get_new_xref()
            document.update_object(new_xref, "<<>>")
            document.update_stream(new_xref, PROBE)
            members = [COMMON.ORIGINAL_CONTENT_XREF, new_xref] if kind == "full-base" else [new_xref]
            document.xref_set_key(page.xref, "Contents", "[" + " ".join(
                f"{xref} 0 R" for xref in members
            ) + "]")
            outputs[kind] = clean_bytes(document, kind, fitz)
            with fitz.open(stream=outputs[kind], filetype="pdf") as checked:
                require(checked.page_count == 3, "OUTPUT_PAGE_COUNT_MISMATCH")
                require(font_snapshot(checked) == fonts, "OUTPUT_FONT_CHANGED")
                require(checked[1].get_fonts() == [COMMON.EXPECTED_FONT], "OUTPUT_FONT_RESOURCE_CHANGED")
                streams = [checked.xref_stream(xref) for xref in checked[1].get_contents()]
                expected = [original, PROBE] if kind == "full-base" else [PROBE]
                require(streams == expected, "OUTPUT_EXACT_CONTENT_MISMATCH")
                for index, streams in untouched.items():
                    require(
                        [checked.xref_stream(xref) for xref in checked[index].get_contents()] == streams,
                        "UNTOUCHED_PAGE_CONTENT_MISMATCH",
                    )
    return outputs


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out-dir", required=True, type=Path)
    args = parser.parse_args()
    require(args.out_dir.is_absolute() and args.out_dir.is_dir(), "EXISTING_ABSOLUTE_OUTPUT_DIRECTORY_REQUIRED")
    output_dir = args.out_dir.resolve(strict=True)
    destinations = {kind: output_dir / filename(kind) for kind in KINDS}
    require(all(not p.exists() and not p.is_symlink() for p in destinations.values()), "REFUSE_EXISTING_SYNTHETIC_OUTPUT")
    base = REPO / COMMON.BASE_RELATIVE
    require(base.is_file() and base.resolve(strict=True) == base, "PUBLIC_BASE_PATH_MISMATCH")
    base_bytes = base.read_bytes()
    require(hashlib.sha256(base_bytes).hexdigest() == COMMON.BASE_SHA256, "PUBLIC_BASE_SHA256_MISMATCH")
    try:
        import fitz  # Existing installation only; no fallback or discovery.
    except ImportError as error:
        raise GenerationError("EXISTING_PYMUPDF_REQUIRED") from error
    outputs = build_outputs(base_bytes, fitz)
    require(base.read_bytes() == base_bytes, "PUBLIC_BASE_CHANGED_DURING_GENERATION")
    # Reserve both new names before writes; partial failure never deletes paths.
    with ExitStack() as stack:
        handles = {kind: stack.enter_context(destinations[kind].open("xb")) for kind in KINDS}
        for kind in KINDS:
            handles[kind].write(outputs[kind])
    for kind in KINDS:
        print(filename(kind), len(outputs[kind]), hashlib.sha256(outputs[kind]).hexdigest())


if __name__ == "__main__":
    try:
        main()
    except GenerationError as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
    except Exception:
        print("SYNTHETIC_SINGLE_OWNER_GENERATION_FAILED", file=sys.stderr)
        sys.exit(1)
