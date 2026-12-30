"""Offline original-table location audit for narrative catalogue subject inputs."""
import argparse
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import re
import unicodedata

from p8_narrative_catalogue_binding import bind_table_cells, inspect_subject_cell
from p8_narrative_source_audit import _JS_SPACES


def need(condition, code):
    if not condition:
        raise ValueError(code)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def audit_catalogue_refs(ir, envelope, tables):
    """Value+physical row/column only; not grade/semester/subject assignment."""
    counts, details, cache, owned, following_owned = Counter(), [], {}, {}, {}
    fields = [("single", n["subject"]) for n in envelope["base"]["narratives"]]
    fields += [("joint", s["subject"]) for j in envelope["joint"]["joints"] for s in j["subjects"]]
    for category, field in fields:
        need(field["state"] in ("value", "missing", "ambiguous", "not-applicable"), "CAT_SUBJECT_STATE")
        if field["state"] != "value":
            counts[category + ".nonvalueFields"] += 1
            continue
        need(type(field["value"]) is str and type(field["inputs"]) is list and len(field["inputs"]) >= 2, "CAT_FIELD")
        # Input zero is the narrative title, not a source catalogue cell.
        for ref in field["inputs"][1:]:
            need(type(ref) is dict and set(ref) == {"blockId", "row", "col"}, "CAT_REF")
            need(type(ref["blockId"]) is str, "CAT_REF")
            m = re.fullmatch(r"p([1-9][0-9]*)-b(0|[1-9][0-9]*)", ref["blockId"])
            need(m is not None, "CAT_REF")
            page, index = map(int, m.groups())
            need(index < len(ir["blocks"]), "CAT_BLOCK")
            block = ir["blocks"][index]
            need(block["type"] == "table" and type(block["pageNumber"]) is int and block["pageNumber"] == page, "CAT_BLOCK")
            cells = block["table"]["cells"]
            row, col = ref["row"], ref["col"]
            need(type(row) is int and 0 <= row < len(cells), "CAT_ROW")
            need(type(col) is int and 0 <= col < len(cells[row]), "CAT_COL")
            counts[category + ".references"] += 1
            if ref["blockId"] not in cache:
                grid = [[c["text"] for c in r] for r in cells]
                following = ir["blocks"][index + 1] if index + 1 < len(ir["blocks"]) else None
                binding = bind_table_cells(tables, grid, page, following_block=following)
                cache[ref["blockId"]] = binding
                counts["tables." + binding["status"]] += 1
                if binding["status"] == "unique":
                    counts["tables.matchKind." + binding["matchKind"]] += 1
                    counts["tables.residualRows"] += len(binding["residualRows"])
                    key = (page, binding["sourceTableIndex"])
                    need(key not in owned or owned[key] == ref["blockId"], "CAT_SOURCE_REUSED")
                    owned[key] = ref["blockId"]
                    if binding["matchKind"] == "split-tail":
                        # Derive adjacency from the original IR array, never a
                        # caller-supplied block id or a same-page text search.
                        following_id = f"p{page}-b{index + 1}"
                        need(following_id not in following_owned
                             or following_owned[following_id] == ref["blockId"], "CAT_FOLLOWING_REUSED")
                        following_owned[following_id] = ref["blockId"]
                        binding["tailProof"] = {**binding["tailProof"], "followingBlockId": following_id}
                        counts["tables.followingLiteralMatched"] += 1
            binding = cache[ref["blockId"]]
            loc = inspect_subject_cell(binding, row, col)
            if loc is None:
                status = "table-" + binding["status"] if binding["status"] != "unique" else "subject-address-unresolved"
            elif any(type(cells[row][col].get(key)) is not int or cells[row][col][key] != 1
                     for key in ("rowSpan", "colSpan")):
                status = "ir-subject-span-unresolved"
            else:
                source = next(t for t in tables if t["page"] == page and t["tableIndex"] == loc["sourceTableIndex"])
                raw = source["cells"][loc["sourceRow"]][loc["sourceCol"]]
                need(type(raw) is str, "CAT_SOURCE_LITERAL")
                value = unicodedata.normalize("NFC", raw).strip(_JS_SPACES)
                irvalue = unicodedata.normalize("NFC", cells[row][col]["text"]).strip(_JS_SPACES)
                status = "matched" if value == field["value"] == irvalue else "literal-mismatch"
            counts[category + "." + status] += 1
            details.append({"category": category, "input": ref, "status": status, "location": loc,
                            "matchKind": binding["matchKind"], "sourceRowRange": binding["sourceRowRange"],
                            "residualRows": binding["residualRows"], "tailProof": binding["tailProof"]})
    counts["distinctCatalogueBlocks"] = len(cache)
    return counts, details


def main():
    import fitz
    p = argparse.ArgumentParser(description=__doc__)
    for name in ("source-dir", "ir-dir", "capture-dir", "frozen-manifest", "out-dir"):
        p.add_argument("--" + name, required=True, type=Path)
    p.add_argument("--count", type=int, choices=(1, 25), required=True)
    args = p.parse_args()
    os.umask(0o077)
    out = args.out_dir.resolve()
    need(all(not out.is_relative_to(x.resolve()) for x in (args.source_dir, args.ir_dir, args.capture_dir)), "CAT_OUTPUT_IN_INPUT")
    out.mkdir(mode=0o700, parents=True, exist_ok=False)
    fitz.TOOLS.mupdf_display_errors(False)
    fitz.TOOLS.mupdf_display_warnings(False)
    frozen_bytes = args.frozen_manifest.read_bytes()
    frozen_list = json.loads(frozen_bytes)
    frozen = {r["alias"]: r["sha256"] for r in frozen_list}
    need(len(frozen) == len(frozen_list), "CAT_DUPLICATE_SOURCE")
    checked = [(args.frozen_manifest, sha(frozen_bytes))]
    stats, inventory, details = Counter(), {}, []
    # All original physical tables first, independently of any candidate names.
    for i in range(1, args.count + 1):
        alias = f"S{i:03}"
        path = args.source_dir / (alias + ".pdf")
        raw = path.read_bytes()
        need(sha(raw) == frozen[alias], "CAT_SOURCE_HASH")
        tables = []
        with fitz.open(stream=raw, filetype="pdf") as pdf:
            for page_no, page in enumerate(pdf, 1):
                stats["sourcePages"] += 1
                for ti, table in enumerate(page.find_tables().tables):
                    tables.append({"page": page_no, "tableIndex": ti, "cells": table.extract(),
                                   "rects": [list(row.cells) for row in table.rows]})
                    stats["sourceTables"] += 1
        inventory[alias] = tables
        checked.append((path, sha(raw)))
    mp = args.capture_dir / "capture-manifest-private.json"
    manifest_bytes = mp.read_bytes()
    manifest = json.loads(manifest_bytes)
    need(manifest["kind"] == "trace.private-narrative-audit-capture.v1", "CAT_CAPTURE")
    bindings = {d["alias"]: d for d in manifest["documents"]}
    need(len(bindings) == len(manifest["documents"]) and len(bindings) >= args.count, "CAT_BINDINGS")
    root = Path(__file__).resolve().parents[1]
    expected = {"../lib/trace/record-extract/" + x + ".ts" for x in
                ("contracts", "local-semantic", "local-narrative", "local-joint-narratives", "local-narrative-links")}
    need(set(manifest["codeHashes"]) == expected, "CAT_CODE_KEYS")
    checked += [(root / "scripts" / f, h) for f, h in manifest["codeHashes"].items()]
    checked.append((mp, sha(manifest_bytes)))
    checked.append((root / "scripts/p8_capture_narrative_audit.mjs", manifest["captureScriptSha256"]))
    audit_hashes = {}
    for name in ("p8_narrative_catalogue_audit.py", "p8_narrative_catalogue_binding.py", "p8_catalogue_source_edges.py", "p8_catalogue_split_tail.py", "p8_grade_range_audit.py", "p8_narrative_source_audit.py"):
        path = root / "scripts" / name
        audit_hashes[name] = sha(path.read_bytes())
        checked.append((path, audit_hashes[name]))
    for path, digest in checked:
        need(sha(path.read_bytes()) == digest, "CAT_CHANGED")
    for i in range(1, args.count + 1):
        alias = f"S{i:03}"
        binding = bindings[alias]
        path = args.ir_dir / (alias + ".json")
        op = args.capture_dir / (alias + ".json")
        raw, ob = path.read_bytes(), op.read_bytes()
        need(sha(raw) == binding["irSha256"] and sha(ob) == binding["analysisSha256"], "CAT_CAPTURE_BYTES")
        result = json.loads(ob)
        for stage in ("base", "joint", "links"):
            need(result[stage]["identity"] == "unknown" and result[stage]["sourceVerification"] == "unverified", "CAT_VERIFICATION")
            need(all(result[stage].get(k) == v for k, v in binding[stage].items()), "CAT_ENVELOPE")
        counts, locations = audit_catalogue_refs(json.loads(raw), result, inventory[alias])
        stats.update(counts)
        stats["documents"] += 1
        details.append({"alias": alias, "references": locations})
        checked.extend(((path, sha(raw)), (op, sha(ob))))
    for path, digest in checked:
        need(sha(path.read_bytes()) == digest, "CAT_CHANGED")
    report = {"status": "diagnostic-catalogue-location-only", "counts": dict(stats),
              "pymupdf": fitz.VersionBind, "inputsUnchanged": args.count, "operationalWrites": 0,
              "gradeSemesterOwnershipVerified": False, "humanOrPixelApproval": False,
              "bindingsPrivate": {"frozenManifest": sha(frozen_bytes), "captureManifest": sha(manifest_bytes), "auditCode": audit_hashes}}
    for name, value in (("details-private.json", details), ("aggregate-private.json", report)):
        with (out / name).open("x", encoding="utf8") as file:
            json.dump(value, file, ensure_ascii=False, indent=2)
    print(json.dumps({k: v for k, v in report.items() if k != "bindingsPrivate"}))


if __name__ == "__main__":
    main()
