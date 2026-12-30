#!/usr/bin/env python3
"""Generate public, synthetic operator-bbox probes; never inspect real records.

Requires an already installed PyMuPDF. Run only when generation is authorized:
  /existing/python scripts/generate-marker-bbox-pair-fixtures.py --out-dir /existing/absolute/dir

All five outputs are new files. This script does not install packages, access a
network, search for inputs, or read environment files. Native alpha/registration
verification is separate; these drawing instructions do not certify acceptance.
"""

import argparse
from contextlib import ExitStack
import hashlib
from pathlib import Path
import re
import sys


BASE_RELATIVE = Path(
    "tests/fixtures/record-extract/pdf/synthetic-marker-observation-cell-down.pdf"
)
BASE_SHA256 = "33343b1c366714cbd1e4b1b8e829dde53d8ab5a9e76ec2374583b2069f6e87ff"
PAGE_SIZE = (750.0, 1050.0)
COLOR = (0.07, 0.07, 0.07)
FONT_XREF = 8
FONT_RESOURCE = "F1+0"
EXPECTED_FONT = (8, "ttf", "TrueType", "AAAAAA+NanumGothicCoding", "F1+0", "")
ORIGINAL_CONTENT_XREF = 13
MARKER_P = (180.0, 509.25)  # cell-down [.24,.485] on 750x1050.
MARKER_Q = (390.0, 556.5)  # cell-down [.52,.53], unchanged origin.
MAX_BYTES = 1_000_000
KINDS = ("grouped", "split", "tj", "glyph-only", "marker-only")


class GenerationError(Exception):
    """Fixed public error codes; never include input paths or document text."""


def require(condition, code):
    if not condition:
        raise GenerationError(code)


def filename(kind):
    require(kind in KINDS, "UNKNOWN_SYNTHETIC_BBOX_CASE")
    return f"synthetic-marker-bbox-pair-{kind}.pdf"


def assert_no_links_or_attachments(document):
    require(document.embfile_count() == 0, "PDF_ATTACHMENTS_NOT_ALLOWED")
    for page in document:
        require(not page.get_links(), "PDF_LINKS_NOT_ALLOWED")
        # File-attachment annotations must not bypass the embedded-file check.
        # The frozen public base and these new pages need no annotations.
        require(page.first_annot is None, "PDF_ANNOTATIONS_NOT_ALLOWED")


def check_page_geometry(document):
    for page in document:
        require(
            page.rotation == 0
            and tuple(page.rect) == (0.0, 0.0, *PAGE_SIZE)
            and tuple(page.mediabox) == (0.0, 0.0, *PAGE_SIZE),
            "PUBLIC_BASE_PAGE_GEOMETRY_MISMATCH",
        )


def check_base_font_and_contents(document):
    page = document[1]
    require(page.get_fonts() == [EXPECTED_FONT], "PUBLIC_BASE_FONT_RESOURCE_MISMATCH")
    require(
        document.xref_get_key(FONT_XREF, "FirstChar") == ("int", "0"),
        "PUBLIC_BASE_FONT_FIRST_CHAR_MISMATCH",
    )
    width_type, width_text = document.xref_get_key(FONT_XREF, "Widths")
    require(width_type == "array", "PUBLIC_BASE_FONT_WIDTHS_MISMATCH")
    widths = [float(value) for value in re.findall(r"-?\d+(?:\.\d+)?", width_text)]
    require(
        len(widths) > 50 and [widths[index] for index in (32, 49, 50)] == [500, 500, 500],
        "PUBLIC_BASE_FONT_WIDTHS_MISMATCH",
    )
    require(page.get_contents() == [ORIGINAL_CONTENT_XREF], "PUBLIC_BASE_CONTENTS_MISMATCH")


def glyph_stream(kind):
    # The frozen embedded font has a 500-unit advance for 1, 2 and space.
    # At 10pt, 1 + 117 spaces advances 590pt: the intended second origin is 740.
    # This mathematical coordinate is not a guarantee of native pixel equality.
    # TJ's -58500 adjustment adds 585pt after the first 5pt glyph. The split
    # variant keeps the same BT / initial Tm and changes only the text operators.
    if kind == "grouped":
        body = b"(1" + b" " * 117 + b"2) Tj"
    elif kind in ("split", "glyph-only"):
        body = b"(1) Tj [-58500 (2)] TJ"
    elif kind == "tj":
        body = b"[(1) -58500 (2)] TJ"
    else:
        raise GenerationError("UNKNOWN_SYNTHETIC_BBOX_CASE")
    # Raw PDF uses bottom-left coordinates. Here y=525 is also the top-left
    # baseline on the fixed 1050pt page. Reuse the existing F1+0 resource only.
    prefix = b"q .07 .07 .07 rg BT /" + FONT_RESOURCE.encode("ascii")
    return prefix + b" 10 Tf 0 Tr 1 0 0 1 150 525 Tm " + body + b" ET Q\n"


def insert_probe_stream(document, kind):
    page = document[1]
    require(page.get_contents() == [ORIGINAL_CONTENT_XREF], "PUBLIC_BASE_CONTENTS_MISMATCH")
    new_xref = document.get_new_xref()
    document.update_object(new_xref, "<<>>")
    document.update_stream(new_xref, glyph_stream(kind))
    if kind == "glyph-only":
        contents = f"[{new_xref} 0 R]"
    else:
        contents = f"[{ORIGINAL_CONTENT_XREF} 0 R {new_xref} 0 R]"
    document.xref_set_key(page.xref, "Contents", contents)


def serialize_clean(document, kind, fitz):
    assert_no_links_or_attachments(document)
    document.set_metadata({})
    document.del_xml_metadata()
    document.set_metadata({"title": f"TEST ONLY synthetic marker bbox pair {kind}"})
    # Collect orphaned metadata without sanitizing/recombining content streams.
    data = document.tobytes(garbage=1, deflate=True, no_new_id=True)
    require(0 < len(data) < MAX_BYTES, "SYNTHETIC_PDF_SIZE_LIMIT")
    with fitz.open(stream=data, filetype="pdf") as checked:
        assert_no_links_or_attachments(checked)
        require(not checked.get_xml_metadata(), "OUTPUT_XML_METADATA_NOT_EMPTY")
        metadata = checked.metadata
        require(
            metadata.get("title") == f"TEST ONLY synthetic marker bbox pair {kind}",
            "OUTPUT_TITLE_MISMATCH",
        )
        # 'format' and 'encryption' describe the PDF, rather than user metadata.
        require(
            all(
                not metadata.get(key)
                for key in (
                    "author", "subject", "keywords", "creator", "producer",
                    "creationDate", "modDate", "trapped",
                )
            ),
            "OUTPUT_METADATA_NOT_EMPTY",
        )
    return data


def build_outputs(base_bytes, fitz):
    outputs = {}
    for kind in ("grouped", "split", "tj", "glyph-only"):
        with fitz.open(stream=base_bytes, filetype="pdf") as document:
            require(not document.is_encrypted and not document.needs_pass, "PUBLIC_BASE_ENCRYPTED")
            require(document.page_count == 3, "PUBLIC_BASE_PAGE_COUNT_MISMATCH")
            check_page_geometry(document)
            assert_no_links_or_attachments(document)
            check_base_font_and_contents(document)
            untouched = {
                index: [document.xref_stream(xref) for xref in document[index].get_contents()]
                for index in (0, 2)
            }
            insert_probe_stream(document, kind)
            outputs[kind] = serialize_clean(document, kind, fitz)
            # Glyph-only retains the three-page base and font resources. Only
            # page 2 Contents is replaced; its alpha plane is the oracle target.
            with fitz.open(stream=outputs[kind], filetype="pdf") as checked:
                require(checked.page_count == 3, "OUTPUT_PAGE_COUNT_MISMATCH")
                for index, streams in untouched.items():
                    require(
                        [checked.xref_stream(xref) for xref in checked[index].get_contents()] == streams,
                        "UNTOUCHED_PAGE_CONTENT_MISMATCH",
                    )
    with fitz.open() as document:
        page = document.new_page(width=PAGE_SIZE[0], height=PAGE_SIZE[1])
        page.draw_line(
            MARKER_P, MARKER_Q, color=COLOR, width=0.525,
            lineCap=1, overlay=True,
        )
        outputs["marker-only"] = serialize_clean(document, "marker-only", fitz)
    return outputs


def main():
    parser = argparse.ArgumentParser(prog="generate-marker-bbox-pair-fixtures.py", description=__doc__)
    parser.add_argument("--out-dir", required=True, type=Path, help="Existing absolute output directory")
    args = parser.parse_args()
    require(args.out_dir.is_absolute() and args.out_dir.is_dir(), "EXISTING_ABSOLUTE_OUTPUT_DIRECTORY_REQUIRED")
    output_dir = args.out_dir.resolve(strict=True)
    destinations = {kind: output_dir / filename(kind) for kind in KINDS}
    # lexists semantics include dangling symlinks; exclusive creation below also
    # prevents overwriting a path created between this preflight and the write.
    require(
        all(not path.exists() and not path.is_symlink() for path in destinations.values()),
        "REFUSE_EXISTING_SYNTHETIC_OUTPUT",
    )
    repo = Path(__file__).resolve().parent.parent
    base_path = repo / BASE_RELATIVE
    require(base_path.is_file() and base_path.resolve(strict=True) == base_path, "PUBLIC_BASE_PATH_MISMATCH")
    base_bytes = base_path.read_bytes()
    require(hashlib.sha256(base_bytes).hexdigest() == BASE_SHA256, "PUBLIC_BASE_SHA256_MISMATCH")
    try:
        import fitz  # Existing installation only. No discovery, fallback or install.
    except ImportError as error:
        raise GenerationError("EXISTING_PYMUPDF_REQUIRED") from error
    outputs = build_outputs(base_bytes, fitz)
    # Reserve all five names before writing bytes. No original PDF is opened for
    # writing. A failure may leave newly reserved outputs; never remove any path.
    with ExitStack() as stack:
        handles = {
            kind: stack.enter_context(destinations[kind].open("xb")) for kind in KINDS
        }
        for kind in KINDS:
            handles[kind].write(outputs[kind])
    for kind in KINDS:
        print(filename(kind), len(outputs[kind]))


if __name__ == "__main__":
    try:
        main()
    except GenerationError as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
    except Exception:
        print("SYNTHETIC_BBOX_GENERATION_FAILED", file=sys.stderr)
        sys.exit(1)
