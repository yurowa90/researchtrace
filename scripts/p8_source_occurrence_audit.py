"""Chief-only offline text occurrence diagnostic; never an import approval.

Needs the separately installed, pinned PyMuPDF diagnostic runtime. Read PDFs before
opening any IR. Output contains indices/hashes/counts only in a new private folder.
"""
import argparse
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import re
import unicodedata

from p8_occurrence_audit import audit_page


class SourceAuditError(ValueError):
    pass


def norm(text):
    return re.sub(r"\s+", "", unicodedata.normalize("NFC", text))


def sha(data):
    return hashlib.sha256(data).hexdigest()


def physical_units(ir, expected_pages):
    """Keep physical span owners once; covered nonempty cells are not guessed away."""
    page_numbers = [p["pageNumber"] for p in ir["pages"]]
    if (any(type(p) is not int or p < 1 for p in page_numbers)
            or sorted(page_numbers) != expected_pages):
        raise SourceAuditError("IR_PAGE_SET")
    result = {p: [] for p in expected_pages}
    stats = Counter()
    for bi, block in enumerate(ir["blocks"]):
        page = block["pageNumber"]
        if type(page) is not int or page not in result:
            raise SourceAuditError("IR_BLOCK_PAGE")
        if block["type"] == "table":
            table = block["table"]
            cells = table["cells"]
            if len(cells) != table["rows"] or any(len(row) != table["cols"] for row in cells):
                raise SourceAuditError("IR_GRID_SHAPE")
            owners = {}
            for r, row in enumerate(cells):
                for c, cell in enumerate(row):
                    text = cell["text"]
                    if not isinstance(text, str):
                        raise SourceAuditError("IR_TEXT_TYPE")
                    if (r, c) in owners:
                        if text:
                            raise SourceAuditError("IR_COVERED_NONEMPTY")
                        rs, cs = cell.get("rowSpan", 1), cell.get("colSpan", 1)
                        if type(rs) is not int or type(cs) is not int or rs != 1 or cs != 1:
                            raise SourceAuditError("IR_COVERED_SPAN")
                        stats["coveredEmptyCells"] += 1
                        continue
                    rs, cs = cell.get("rowSpan", 1), cell.get("colSpan", 1)
                    if type(rs) is not int or type(cs) is not int or rs < 1 or cs < 1:
                        raise SourceAuditError("IR_SPAN")
                    if r + rs > len(cells) or c + cs > len(row):
                        raise SourceAuditError("IR_SPAN_BOUNDS")
                    for rr in range(r, r + rs):
                        for cc in range(c, c + cs):
                            if (rr, cc) in owners:
                                raise SourceAuditError("IR_SPAN_OVERLAP")
                            owners[rr, cc] = (r, c)
                    result[page].append({"id": f"b{bi}-r{r}-c{c}", "text": norm(text)})
                    stats["physicalCellOwners"] += 1
        else:
            if not isinstance(block.get("text"), str):
                raise SourceAuditError("IR_TEXT_TYPE")
            result[page].append({"id": f"b{bi}-text", "text": norm(block["text"])})
            stats["nonTableTextUnits"] += 1
    return result, stats


def save(path, value):
    with path.open("x", encoding="utf-8") as file:
        json.dump(value, file, ensure_ascii=False, indent=2)
    path.chmod(0o600)


def main():
    import fitz
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-dir", type=Path, required=True)
    parser.add_argument("--ir-dir", type=Path, required=True)
    parser.add_argument("--frozen-manifest", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--count", type=int, choices=[1, 25], required=True)
    args = parser.parse_args()
    os.umask(0o077)
    args.out_dir.mkdir(parents=True, mode=0o700, exist_ok=False)
    fitz.TOOLS.mupdf_display_errors(False)
    fitz.TOOLS.mupdf_display_warnings(False)
    frozen = json.loads(args.frozen_manifest.read_text())
    if not isinstance(frozen, list) or len({s["alias"] for s in frozen}) != len(frozen):
        raise SourceAuditError("MANIFEST_SHAPE")
    frozen_by_alias = {s["alias"]: s for s in frozen}
    all_sources = []
    # Freeze and compare EVERY requested source before opening any IR.
    for i in range(1, args.count + 1):
        alias = f"S{i:03}"
        path = args.source_dir / (alias + ".pdf")
        raw = path.read_bytes()
        original = frozen_by_alias[alias]
        if sha(raw) != original["sha256"]:
            raise SourceAuditError("SOURCE_BASELINE_HASH")
        pages, observed = [], []
        with fitz.open(stream=raw, filetype="pdf") as pdf:
            for pi, page in enumerate(pdf):
                strings, line_records, nontext = [], [], 0
                for block in page.get_text("dict")["blocks"]:
                    if block.get("type") != 0:
                        nontext += 1
                        continue
                    for line in block.get("lines", []):
                        raw_text = "".join(span["text"] for span in line["spans"])
                        text = norm(raw_text)
                        if not text:
                            continue
                        strings.append({"id": f"l{len(strings)}", "text": text})
                        line_records.append({"sha256": sha(text.encode()), "rawSha256": sha(raw_text.encode()), "chars": len(text), "bbox": list(line["bbox"])})
                pages.append(strings)
                observed.append({"page": pi + 1, "nontextBlocks": nontext, "lines": line_records})
        if observed != original["pages"]:
            raise SourceAuditError("SOURCE_BASELINE_LINES")
        all_sources.append({"alias": alias, "sourceSha256": sha(raw), "pages": pages})
    totals = Counter()
    records = []
    for source in all_sources:
        alias = source["alias"]
        ir_path = args.ir_dir / (alias + ".json")
        raw_ir = ir_path.read_bytes()
        units, grid_stats = physical_units(json.loads(raw_ir), list(range(1, len(source["pages"]) + 1)))
        page_results = []
        for pi, lines in enumerate(source["pages"]):
            result = audit_page(lines, units[pi + 1])
            totals.update(result["counts"])
            totals["pages"] += 1
            page_results.append({"page": pi + 1, "result": result})
        if sha((args.source_dir / (alias + ".pdf")).read_bytes()) != source["sourceSha256"]:
            raise SourceAuditError("SOURCE_CHANGED_DURING_RUN")
        if sha(ir_path.read_bytes()) != sha(raw_ir):
            raise SourceAuditError("IR_CHANGED_DURING_RUN")
        totals.update(grid_stats)
        totals["documents"] += 1
        totals["sourceHashesMatched"] += 1
        totals["irHashesUnchanged"] += 1
        records.append({"alias": alias, "sourceSha256": source["sourceSha256"], "irSha256": sha(raw_ir), "pages": page_results})
        print(json.dumps({"documentsDone": totals["documents"], "sourceLines": totals["total"]}), flush=True)
    if totals["total"] != sum(totals[k] for k in ["absent", "capacity_conflict", "unique", "ambiguous", "unknown"]):
        raise SourceAuditError("COUNT_INVARIANT")
    aggregate = {"counts": dict(totals), "sourceManifestVerified": True, "sourceFirst": True, "normalization": "NFC then whitespace removal; punctuation retained", "indexUnit": "unicode-code-point", "textLayerOnly": True, "selectedAssignmentReturned": False, "semanticApproval": False, "humanApprovalsAdded": 0, "operationalWrites": 0, "interpretation": "Unique means complete unique non-overlapping text-range allocation within a connected component, not original location, semantic attribution or visible ink accuracy. Component-level unique does not prove a full-page allocation exists. Ambiguous and unknown are not missing-data findings. Absent source lines are retained in the denominator."}
    save(args.out_dir / "details-private.json", records)
    save(args.out_dir / "aggregate-private.json", aggregate)
    print(json.dumps(aggregate), flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        # Suppress exception details after parsing; argparse/SystemExit and
        # KeyboardInterrupt are outside this Exception-only privacy boundary.
        print(json.dumps({"status": "FAILED", "errorType": type(error).__name__}), flush=True)
        raise SystemExit(1) from None
