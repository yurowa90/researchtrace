"""Chief-only, offline diagnostic; no operational import or source modification.

Run with the pinned private PyMuPDF environment under a network-denying sandbox.
Only aggregates are printed. Private manifests contain hashes/locations, no copied
source text. A fresh output directory and successful completion marker are required.
"""
import argparse
from collections import Counter
from decimal import Decimal
import hashlib
import json
import os
from pathlib import Path
import re
import sys

from p8_grade_field_audit import audit_row, GradeFieldAuditError
from p8_grade_range_audit import canonical_grid, grade_segments, match_segments


def sha(data):
    return hashlib.sha256(data).hexdigest()


def need(condition, code):
    if not condition:
        raise ValueError(code)


def audit_summary_value(field, block_id, raw, rects):
    """Check one literal total at its first physical summary row; no policy sum."""
    need(type(field) is dict and type(raw) is list and len(raw) >= 2
         and type(rects) is list and len(rects) == len(raw), "SUMMARY_SHAPE")
    need(type(raw[0]) is list and len(raw[0]) >= 4, "SUMMARY_SHAPE")
    width = len(raw[0])
    need(all(type(row) is list and len(row) == width for row in raw)
         and all(type(row) is list and len(row) == width for row in rects), "SUMMARY_SHAPE")
    need(field.get("state") == "value", "SUMMARY_STATE")
    refs = field.get("inputs")
    need(type(block_id) is str and bool(block_id) and type(refs) is list
         and len(refs) == 1 and type(refs[0]) is dict
         and refs[0].get("blockId") == block_id, "SUMMARY_REF")
    r, c = refs[0].get("row"), refs[0].get("col")
    # Python bool is an int subtype and negative indices alias another row.
    # Check exact types and both bounds before any address lookup.
    need(type(r) is int and type(c) is int and 0 < r < len(raw)
         and 0 <= c < width, "SUMMARY_ADDRESS")
    need(c == 3 and rects[r][c] is not None, "SUMMARY_COLUMN")
    header = raw[0][c]
    need(type(header) is str and re.sub(r"\s+", "", header)
         in ("학점", "학점수", "단위수"), "SUMMARY_HEADER")
    labels = ("이수학점합계", "이수단위합계")
    label = raw[r][0]
    need(type(label) is str and re.sub(r"\s+", "", label) in labels, "SUMMARY_LABEL")
    first = next(index for index in range(1, len(raw))
                 if type(raw[index][0]) is str
                 and re.sub(r"\s+", "", raw[index][0]) in labels)
    need(r == first, "SUMMARY_NOT_FIRST")
    token = raw[r][c]
    need(type(token) is str and re.fullmatch(r"[0-9]+(?:\.[0-9]+)?", token.strip())
         is not None, "SUMMARY_NUMBER")
    value = field.get("value")
    need(type(value) in (int, float), "SUMMARY_VALUE")
    try:
        number = Decimal(str(value))
    except ValueError:
        raise ValueError("SUMMARY_VALUE") from None
    need(number.is_finite() and Decimal(token.strip()) == number, "SUMMARY_VALUE")
    return Counter({"summaryValuesExact": 1})


def save(path, value):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf8") as file:
        json.dump(value, file, ensure_ascii=False, indent=2)


def verify_capture(binding, irbytes, ctxbytes, analysisbytes):
    for label, data in (("ir", irbytes), ("context", ctxbytes), ("analysis", analysisbytes)):
        need(sha(data) == binding[label + "Sha256"], "CAPTURE_BINDING_" + label.upper())
    envelope = json.loads(analysisbytes)
    need(envelope["parentDataDigest"] == binding["parentDataDigest"] and
         envelope["contextDigest"] == binding["contextDigest"], "ENVELOPE_BINDING")
    return envelope


def verify_code_binding(code_hashes, root=None):
    root = root or Path(__file__).resolve().parents[1]
    paths = ("../lib/trace/record-extract/local-semantic.ts", "../lib/trace/record-extract/contracts.ts")
    need(set(code_hashes) == set(paths), "CODE_BINDING_KEYS")
    for relative in paths:
        need(sha((root / "scripts" / relative).read_bytes()) == code_hashes[relative], "CODE_BINDING_HASH")


def semantic_block(ir, block_id):
    match = re.fullmatch(r"p([0-9]+)-b([0-9]+)", block_id)
    need(match is not None, "BLOCK_ID")
    page, index = map(int, match.groups())
    need(0 <= index < len(ir["blocks"]), "BLOCK_INDEX")
    block = ir["blocks"][index]
    need(block["type"] == "table" and type(block["pageNumber"]) is int
         and block["pageNumber"] == page and page > 0, "BLOCK_IDENTITY")
    return block


def main():
    import fitz
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("source-dir", "ir-dir", "capture-dir", "frozen-manifest", "out-dir"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--count", type=int, choices=(1, 25), required=True)
    args = parser.parse_args()
    os.umask(0o077)
    args.out_dir.mkdir(mode=0o700, parents=True, exist_ok=False)
    fitz.TOOLS.mupdf_display_errors(False)
    fitz.TOOLS.mupdf_display_warnings(False)
    frozen_bytes = args.frozen_manifest.read_bytes()
    frozen = {item["alias"]: item["sha256"] for item in json.loads(frozen_bytes)}
    manifest_path = args.capture_dir / "capture-manifest-private.json"
    manifest_bytes = manifest_path.read_bytes()
    manifest = json.loads(manifest_bytes)
    need(manifest["kind"] == "trace.private-grade-audit-capture.v1", "MANIFEST_KIND")
    capture = {item["alias"]: item for item in manifest["documents"]}
    need(len(capture) == len(manifest["documents"]) and len(capture) in (1, 25)
         and len(capture) >= args.count
         and set(capture) == {f"S{i:03}" for i in range(1, len(capture) + 1)}, "MANIFEST_DOCUMENTS")
    verify_code_binding(manifest["codeHashes"])
    stats = Counter()
    details = []
    inventory = {}
    audit_paths = [Path(__file__).resolve().parent / name for name in
                   ("p8_grade_source_audit.py", "p8_grade_field_audit.py", "p8_grade_range_audit.py")]
    audit_hashes = {path.name: sha(path.read_bytes()) for path in audit_paths}
    # Fix every source document before the first IR read in this audit.
    for i in range(1, args.count + 1):
        alias = f"S{i:03}"
        pdfpath = args.source_dir / (alias + ".pdf")
        pdfbytes = pdfpath.read_bytes()
        need(sha(pdfbytes) == frozen[alias], "SOURCE_HASH")
        # Entire original page/table denominator is fixed before reading this IR.
        source = {}
        source_segments = []
        with fitz.open(stream=pdfbytes, filetype="pdf") as pdf:
            for pg, page in enumerate(pdf, 1):
                stats["sourcePagesVisited"] += 1
                source[pg] = []
                for ti, table in enumerate(page.find_tables().tables):
                    cells = [[value or "" for value in row] for row in table.extract()]
                    rects = [list(row.cells) for row in table.rows]
                    need(len(cells) == len(rects) and all(len(c) == len(r) for c, r in zip(cells, rects)),
                         "SOURCE_RECT_SHAPE")
                    grid, rr, cc = canonical_grid(cells)
                    source[pg].append((cells, rects, grid, rr, cc))
                    parts = grade_segments(cells)
                    stats["sourceAllTableResidualRows"] += len(parts["residual_rows"])
                    if parts["segments"]:
                        stats["sourceGradeTableResidualRows"] += len(parts["residual_rows"])
                    for seg in parts["segments"]:
                        source_segments.append({**seg, "page": pg, "tableIndex": ti})
        need(sha(pdfpath.read_bytes()) == sha(pdfbytes), "SOURCE_CHANGED_DURING_INVENTORY")
        inventory[alias] = (source, source_segments, sha(pdfbytes))
    for i in range(1, args.count + 1):
        alias = f"S{i:03}"
        source, source_segments, source_hash = inventory[alias]
        pdfpath = args.source_dir / (alias + ".pdf")
        need(sha(pdfpath.read_bytes()) == source_hash, "SOURCE_CHANGED_AFTER_INVENTORY")
        irpath = args.ir_dir / (alias + ".json")
        ctxpath = args.ir_dir / (alias + ".joint-context-private.json")
        analysispath = args.capture_dir / (alias + ".json")
        irbytes, ctxbytes, analysisbytes = irpath.read_bytes(), ctxpath.read_bytes(), analysispath.read_bytes()
        binding = capture[alias]
        envelope = verify_capture(binding, irbytes, ctxbytes, analysisbytes)
        ir = json.loads(irbytes)
        candidate_segments = []
        for bi, block in enumerate(ir["blocks"]):
            if block["type"] != "table":
                continue
            cells = [[cell["text"] for cell in row] for row in block["table"]["cells"]]
            parts = grade_segments(cells)
            stats["irAllTableResidualRows"] += len(parts["residual_rows"])
            if parts["segments"]:
                stats["irGradeTableResidualRows"] += len(parts["residual_rows"])
            candidate_segments.extend({**seg, "page": block["pageNumber"], "blockIndex": bi}
                                      for seg in parts["segments"])
        range_report = match_segments(source_segments, candidate_segments)
        stats["documentsOneToOneExact"] += range_report["one_to_one_exact"]
        stats["documentsZeroSourceSegments"] += not source_segments
        for key, value in range_report["counts"].items():
            stats["range." + key] += value
        stats["range.reusedCandidates"] += len(range_report["candidate_reuse"])
        stats["range.unmatchedCandidates"] += len(range_report["unmatched_candidate_indices"])
        details.append({"alias": alias, "ranges": range_report})
        stats["sourceGradeSegments"] += len(source_segments)
        stats["irGradeSegments"] += len(candidate_segments)
        # Location mapping is separate from whole-source segment completeness.
        owned = set()
        for table in envelope["gradeTables"]:
            if table["profile"] == "unsupported":
                stats["unsupportedTables"] += 1
                continue
            block = semantic_block(ir, table["blockId"])
            pg = block["pageNumber"]
            cells = [[cell["text"] for cell in row] for row in block["table"]["cells"]]
            grid, rr, cc = canonical_grid(cells)
            need(bool(grid), "EMPTY_CANDIDATE_GRID")
            hits = []
            for ti, (_scells, _rects, sg, srr, scc) in enumerate(source[pg]):
                for start in range(len(sg) - len(grid) + 1):
                    if sg[start:start + len(grid)] == grid:
                        hits.append((ti, start))
            stats["fieldTablesConsidered"] += 1
            if len(hits) != 1:
                stats["fieldTableRangeUnresolved"] += 1
                continue
            ti, start = hits[0]
            scells, srects, sg, srr, scc = source[pg][ti]
            raw = [[None for _ in row] for row in cells]
            rects = [[None for _ in row] for row in cells]
            for ri, irrow in enumerate(rr):
                source_row = srr[start + ri]
                need((pg, ti, source_row) not in owned, "SHARED_SOURCE_ROW")
                owned.add((pg, ti, source_row))
                for ci, ircol in enumerate(cc):
                    literal = scells[source_row][scc[ci]]
                    box = srects[source_row][scc[ci]]
                    need(box is not None or not literal, "NONEMPTY_CELL_WITHOUT_RECT")
                    raw[irrow][ircol] = literal if box is not None else None
                    rects[irrow][ircol] = srects[source_row][scc[ci]]
            seen_anchors = set()
            for row in table["rows"]:
                if row["row"] in seen_anchors:
                    stats["rejectedRows.DUPLICATE_ANCHOR"] += 1
                    continue
                seen_anchors.add(row["row"])
                try:
                    counts = audit_row(row, raw[0], raw, rects, table["blockId"])
                except GradeFieldAuditError as error:
                    # Validator emits only fixed codes, never source values.
                    stats["rejectedRows." + str(error)] += 1
                else:
                    stats.update(counts)
                    stats["fieldRowsPassed"] += 1
            summary = table.get("summary")
            if summary and summary["credits"]["state"] == "value":
                stats.update(audit_summary_value(summary["credits"], table["blockId"], raw, rects))
        need(sha(pdfpath.read_bytes()) == source_hash, "SOURCE_CHANGED_AFTER_FIELDS")
        for path, before in ((irpath, irbytes), (ctxpath, ctxbytes), (analysispath, analysisbytes)):
            need(sha(path.read_bytes()) == sha(before), "INPUT_CHANGED")
        stats["documents"] += 1
        stats["frozenPDFAndAllInputsUnchanged"] += 1
    need(args.frozen_manifest.read_bytes() == frozen_bytes and manifest_path.read_bytes() == manifest_bytes,
         "MANIFEST_CHANGED")
    verify_code_binding(manifest["codeHashes"])
    for path in audit_paths:
        need(sha(path.read_bytes()) == audit_hashes[path.name], "AUDIT_CODE_CHANGED")
    save(args.out_dir / "details-private.json", details)
    report = {"status": "diagnostic-complete-not-approval", "counts": dict(stats),
              "python": sys.version.split()[0], "pymupdf": fitz.VersionBind,
              "findTablesParameters": "library defaults", "normalPythonMode": not sys.flags.optimize,
              "auditCodeSha256": audit_hashes,
              "fieldsDoNotProveRangeCompleteness": True, "curriculumConfirmed": False,
              "operationalWrites": 0}
    save(args.out_dir / "aggregate-private.json", report)
    print(json.dumps(report))


if __name__ == "__main__":
    main()
