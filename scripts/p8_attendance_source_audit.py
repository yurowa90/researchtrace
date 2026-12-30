"""Offline source-first attendance diagnostic. No operational write or source edit."""
import argparse
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import unicodedata


def need(ok, code):
    if not ok:
        raise ValueError(code)


def norm(value):
    need(value is None or type(value) is str, "ATT_CELL_TYPE")
    return re.sub(r"\s+", "", unicodedata.normalize("NFC", value or ""))


def canonical(cells):
    """Drop only one exact section-title row and wholly empty extra columns.

    Return original row/column addresses. Never remove a body row or merge digits
    for field validation; normalized text is used only to locate the whole table.
    """
    need(type(cells) is list and bool(cells) and type(cells[0]) is list, "ATT_GRID")
    width = len(cells[0])
    need(width >= 15 and all(type(row) is list and len(row) == width for row in cells), "ATT_GRID")
    normalized = [[norm(value) for value in row] for row in cells]
    rr = list(range(len(cells)))
    if [value for value in normalized[0] if value] == ["2.출결상황"]:
        rr = rr[1:]
    need(len(rr) >= 2, "ATT_HEADER")
    cc = list(range(width))
    if width > 15:
        empty = [c for c in cc if all(not normalized[r][c] for r in rr)]
        need(len(empty) == width - 15, "ATT_EXTRA_COLUMN")
        cc = [c for c in cc if c not in empty]
    grid = [[normalized[r][c] for c in cc] for r in rr]
    top = ["학년", "수업일수", "결석일수", "", "", "지각", "", "", "조퇴", "", "", "결과", "", "", "특기사항"]
    bottom = ["", ""] + ["질병", "미인정", "기타"] * 4 + [""]
    need(grid[:2] == [top, bottom], "ATT_HEADER")
    # Notes are excluded, but their actual header/column must be present.
    return [row[:14] for row in grid], rr, cc


def sha(data):
    return hashlib.sha256(data).hexdigest()


def audit_partition(candidate, raw):
    """Conserve source body rows, including empty and unsupported ledger entries."""
    expected = []
    counts = Counter({"totalRows": len(raw), "headerRows": 0, "emptyRows": 0,
                      "unsupportedRows": 0, "candidateRows": 0, "summaryRows": 0})
    for r, cells in enumerate(raw):
        disposition = ("header" if r < 2 else "empty" if all(not (v or "").strip() for v in cells[:14])
                       else "unsupported" if norm(cells[0]) in ("합계", "학년") else "candidate")
        expected.append((r, disposition))
        counts[{"header": "headerRows", "empty": "emptyRows", "unsupported": "unsupportedRows",
                "candidate": "candidateRows"}[disposition]] += 1
    counts["summaryRows"] = 0
    ledger, rows = candidate.get("ledger"), candidate.get("rows")
    need(type(ledger) is list and len(ledger) == len(expected) and type(rows) is list, "ATT_ROW_DENOMINATOR")
    for entry, (r, disposition) in zip(ledger, expected):
        need(type(entry) is dict and type(entry.get("row")) is int and entry["row"] == r
             and entry.get("disposition") == disposition, "ATT_LEDGER")
        if disposition == "unsupported":
            need(entry.get("code") == "ROW_UNSUPPORTED", "ATT_LEDGER")
    targets = [r for r, disposition in expected if disposition == "candidate"]
    need(all(type(row) is dict and type(row.get("row")) is int for row in rows)
         and [row["row"] for row in rows] == targets, "ATT_ROW_DENOMINATOR")
    accounting = candidate.get("accounting")
    need(type(accounting) is dict and set(accounting) == set(counts)
         and all(type(accounting[k]) is int and accounting[k] == counts[k] for k in counts), "ATT_ACCOUNTING")
    return Counter({"sourcePartitionRows": len(raw), "sourceEmptyRows": counts["emptyRows"],
                    "sourceUnsupportedRows": counts["unsupportedRows"], "sourceCandidateRows": len(targets)})


def save(path, data):
    with path.open("x", encoding="utf8") as file:
        json.dump(data, file, ensure_ascii=False, indent=2)


def main():
    import fitz
    from p8_attendance_field_audit import audit_attendance_row
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("source-dir", "ir-dir", "capture-dir", "frozen-manifest", "out-dir"):
        parser.add_argument("--" + key, type=Path, required=True)
    parser.add_argument("--count", type=int, choices=(1, 25), required=True)
    args = parser.parse_args()
    os.umask(0o077)
    args.out_dir.mkdir(mode=0o700, parents=True, exist_ok=False)
    fitz.TOOLS.mupdf_display_errors(False)
    fitz.TOOLS.mupdf_display_warnings(False)
    frozen_bytes = args.frozen_manifest.read_bytes()
    frozen = {r["alias"]: r["sha256"] for r in json.loads(frozen_bytes)}
    manifest_path = args.capture_dir / "capture-manifest-private.json"
    manifest_bytes = manifest_path.read_bytes()
    manifest = json.loads(manifest_bytes)
    need(manifest["kind"] == "trace.private-attendance-audit-capture.v1", "ATT_CAPTURE_KIND")
    bindings = {d["alias"]: d for d in manifest["documents"]}
    need(len(bindings) == len(manifest["documents"]) and len(bindings) >= args.count, "ATT_CAPTURE_COUNT")
    root = Path(__file__).resolve().parents[1]
    expected = {"../lib/trace/record-extract/local-attendance.ts", "../lib/trace/record-extract/contracts.ts"}
    need(set(manifest["codeHashes"]) == expected, "ATT_CODE_KEYS")
    checked = [(root / "scripts" / key, value) for key, value in manifest["codeHashes"].items()]
    checked.extend((root / "scripts" / name, sha((root / "scripts" / name).read_bytes()))
                   for name in ("p8_attendance_source_audit.py", "p8_attendance_field_audit.py"))
    for path, digest in checked:
        need(sha(path.read_bytes()) == digest, "ATT_CODE_CHANGED")
    stats, inventory, details = Counter(), {}, []
    # All original source tables are fixed before the first candidate IR is read.
    for i in range(1, args.count + 1):
        alias = f"S{i:03}"
        path = args.source_dir / (alias + ".pdf")
        pdfbytes = path.read_bytes()
        need(sha(pdfbytes) == frozen[alias], "ATT_SOURCE_HASH")
        sources = []
        with fitz.open(stream=pdfbytes, filetype="pdf") as pdf:
            for page_no, page in enumerate(pdf, 1):
                stats["sourcePages"] += 1
                for index, table in enumerate(page.find_tables().tables):
                    raw = table.extract()
                    if not any("학년" in [norm(c) for c in row] and "수업일수" in [norm(c) for c in row] for row in raw):
                        continue
                    stats["sourceAttendanceCandidates"] += 1
                    try:
                        grid, rr, cc = canonical(raw)
                    except ValueError as error:
                        stats["sourceRejected." + str(error)] += 1
                        continue
                    rects = [list(r.cells) for r in table.rows]
                    need(len(raw) == len(rects) and all(len(a) == len(b) for a, b in zip(raw, rects)), "ATT_RECT_SHAPE")
                    sources.append((page_no, index, raw, rects, grid, rr, cc))
                    stats["sourceTables"] += 1
                    stats["sourceBodyRows"] += len(rr) - 2
        need(sha(path.read_bytes()) == frozen[alias], "ATT_SOURCE_CHANGED")
        inventory[alias] = sources
    for i in range(1, args.count + 1):
        alias = f"S{i:03}"
        irpath = args.ir_dir / (alias + ".json")
        ctxpath = args.capture_dir / (alias + ".context.json")
        outpath = args.capture_dir / (alias + ".json")
        irbytes, ctxbytes, outbytes = irpath.read_bytes(), ctxpath.read_bytes(), outpath.read_bytes()
        binding = bindings[alias]
        for key, data in (("ir", irbytes), ("context", ctxbytes), ("analysis", outbytes)):
            need(sha(data) == binding[key + "Sha256"], "ATT_INPUT_BINDING")
        ir, result = json.loads(irbytes), json.loads(outbytes)
        need(result["parentDataDigest"] == binding["parentDataDigest"] and result["contextDigest"] == binding["contextDigest"], "ATT_ENVELOPE_BINDING")
        used = set()
        for candidate in result["attendanceTables"]:
            block_id = candidate["blockId"]
            m = re.fullmatch(r"p([1-9][0-9]*)-b(0|[1-9][0-9]*)", block_id)
            need(m is not None, "ATT_BLOCK")
            pg, bi = map(int, m.groups())
            need(bi < len(ir["blocks"]), "ATT_BLOCK")
            block = ir["blocks"][bi]
            need(block["type"] == "table" and type(block["pageNumber"]) is int and block["pageNumber"] == pg, "ATT_BLOCK")
            cells = block["table"]["cells"]
            irraw = [[c["text"] for c in row] for row in cells]
            grid, rr, cc = canonical(irraw)
            need(rr == list(range(len(cells))) and cc == list(range(15)), "ATT_IR_ADDRESS_SHAPE")
            need(all(c["rowSpan"] == 1 and c["colSpan"] == 1 for row in cells[2:] for c in row), "ATT_BODY_SPAN")
            hits = [n for n, source in enumerate(inventory[alias]) if source[0] == pg and source[4] == grid]
            need(len(hits) == 1, "ATT_TABLE_MATCH")
            hit = hits[0]
            need(hit not in used, "ATT_SOURCE_REUSED")
            used.add(hit)
            _, table_index, source, source_rects, _, sr, sc = inventory[alias][hit]
            raw = [[source[r][c] or "" for c in sc] for r in sr]
            rects = [[source_rects[r][c] for c in sc] for r in sr]
            rows = candidate["rows"]
            stats.update(audit_partition(candidate, raw))
            for row in rows:
                stats.update(audit_attendance_row(row, raw, rects, block_id))
            stats["tablesMatched"] += 1
            details.append({"alias": alias, "page": pg, "table": table_index, "blockIndex": bi,
                            "sourceRows": sr, "sourceColumns": sc, "bodyRows": len(rows)})
        stats["sourceTablesUnmatched"] += len(inventory[alias]) - len(used)
        need(sha((args.source_dir / (alias + ".pdf")).read_bytes()) == frozen[alias], "ATT_SOURCE_CHANGED")
        for path, before in ((irpath, irbytes), (ctxpath, ctxbytes), (outpath, outbytes)):
            need(path.read_bytes() == before, "ATT_INPUT_CHANGED")
        stats["documents"] += 1
        stats["frozenPDFAndInputsUnchanged"] += 1
    for path, digest in checked:
        need(sha(path.read_bytes()) == digest, "ATT_CODE_CHANGED")
    need(args.frozen_manifest.read_bytes() == frozen_bytes and manifest_path.read_bytes() == manifest_bytes, "ATT_MANIFEST_CHANGED")
    save(args.out_dir / "details-private.json", details)
    report = {"status": "diagnostic-not-source-approval", "counts": dict(stats), "python": sys.version.split()[0],
              "pymupdf": fitz.VersionBind, "sourceDetection": "find_tables defaults and exact attendance headers",
              "notesExcluded": True, "pixelAndHumanApproval": False, "operationalWrites": 0,
              "auditHashes": {path.name: digest for path, digest in checked}}
    save(args.out_dir / "aggregate-private.json", report)
    print(json.dumps(report))


if __name__ == "__main__":
    main()
