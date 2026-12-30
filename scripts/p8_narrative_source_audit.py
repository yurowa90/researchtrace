"""Chief-only offline narrative address diagnostic; never semantic approval."""
import argparse
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import unicodedata

_JS_SPACES = "\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"


def need(ok, code):
    if not ok:
        raise ValueError(code)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def resolve_ref(ir, ref):
    """Resolve an exact IR address, never Python negative/bool indexing."""
    need(type(ref) is dict and type(ref.get("blockId")) is str, "NAR_REF")
    match = re.fullmatch(r"p([1-9][0-9]*)-b(0|[1-9][0-9]*)", ref["blockId"])
    need(match is not None, "NAR_REF")
    page, index = map(int, match.groups())
    blocks = ir["blocks"]
    need(index < len(blocks), "NAR_BLOCK")
    block = blocks[index]
    need(type(block.get("pageNumber")) is int and block["pageNumber"] == page, "NAR_PAGE")
    keys = set(ref)
    if keys == {"blockId"}:
        need(block.get("type") in ("heading", "paragraph", "list"), "NAR_TEXT_BLOCK")
        text = block.get("text")
    else:
        need(keys in ({"blockId", "row", "col"}, {"blockId", "row", "col", "start", "end"}), "NAR_REF_KEYS")
        need(block.get("type") == "table", "NAR_TABLE")
        cells = block["table"]["cells"]
        row, col = ref["row"], ref["col"]
        need(type(row) is int and 0 <= row < len(cells), "NAR_ROW")
        need(type(col) is int and 0 <= col < len(cells[row]), "NAR_COL")
        text = cells[row][col].get("text")
    need(type(text) is str, "NAR_TEXT")
    length = len(text.encode("utf-16-le")) // 2
    start, end = ref.get("start", 0), ref.get("end", length)
    need(type(start) is int and type(end) is int and 0 <= start <= end <= length, "NAR_RANGE")
    try:
        selected = text.encode("utf-16-le")[start * 2:end * 2].decode("utf-16-le")
    except UnicodeError:
        raise ValueError("NAR_UNICODE_BOUNDARY") from None
    return page, block, text, start, end, selected


def grade_literal(field, marker):
    """Only checks the literal marker, not its title role or governed scope."""
    need(type(field) is dict and field.get("state") == "value"
         and type(field.get("value")) is int and field["value"] in (1, 2, 3), "NAR_GRADE")
    return unicodedata.normalize("NFC", marker).strip(_JS_SPACES) == f'[{field["value"]}학년]'


def grade_reference(ir, field):
    # Current product grade provenance is exactly one whole text-block marker.
    # Never attest a full marker while mapping only a cell/substring reference.
    need(len(field["inputs"]) == 1, "NAR_GRADE_INPUT")
    ref = field["inputs"][0]
    need(type(ref) is dict and set(ref) == {"blockId"}, "NAR_GRADE_INPUT")
    _, _, _, _, _, marker = resolve_ref(ir, ref)
    need(grade_literal(field, marker), "NAR_GRADE_LITERAL")
    return ref


def marker_order(marker, body):
    """Text emission and whole-line boxes are diagnostics, not reading order."""
    if marker["status"] != "mapped" or body["status"] != "mapped":
        return {"state": "unresolved"}
    before = (marker["page"], marker["segmentRange"]["end"]) <= (body["page"], body["segmentRange"]["start"])
    out = {"state": "precedes" if before else "conflict", "readingOrderVerified": False}
    if marker["page"] == body["page"]:
        out["bodyStrictlyAboveMarkerBoxes"] = max(s["bbox"][3] for s in body["spans"]) < min(s["bbox"][1] for s in marker["spans"])
    return out


def stage_counts(envelope, base_context, link_context):
    """Keep requested, rejected and empty outputs visible, without approving them."""
    counts = Counter({"base.requestedBlocks": len(base_context["blockKinds"]),
                      "base.requestedAnchors": len(base_context["anchorHints"]),
                      "links.requested": len(link_context["links"])})
    base, joint, links = (envelope[k] for k in ("base", "joint", "links"))
    for key, result in (("base", base), ("joint", joint), ("links", links)):
        state = result["coverage"]["state"]
        need(state in ("partial", "complete"), "NAR_COVERAGE_STATE")
        counts[key + ".coverage." + state] += 1
        for issue in result["issues"]:
            code = issue.get("code")
            need(type(code) is str and re.fullmatch(r"[A-Z][A-Z0-9_]{0,99}", code), "NAR_ISSUE_CODE")
            counts[key + ".issue." + code] += 1
    for entry in base["narratives"]:
        counts["base.entriesWithoutSegments"] += not entry["segments"]
        counts["base.missingBodyEntries"] += entry["bodyState"] == "missing"
    for ledger in base["ledger"]:
        need(ledger["disposition"] in ("mapped", "partial", "excluded", "unsupported"), "NAR_LEDGER_STATE")
        counts["base.ledger." + ledger["disposition"]] += 1
    coverage = links["coverage"]
    need(all(type(coverage[k]) is int and coverage[k] >= 0 for k in ("requestedLinks", "acceptedLinks", "rejectedLinks")), "NAR_LINK_ACCOUNTING")
    need(coverage["requestedLinks"] == counts["links.requested"]
         and coverage["acceptedLinks"] + coverage["rejectedLinks"] == counts["links.requested"], "NAR_LINK_ACCOUNTING")
    counts["links.accepted"], counts["links.rejected"] = coverage["acceptedLinks"], coverage["rejectedLinks"]
    for key in ("candidates", "joined", "deferred"):
        value = joint["coverage"][key]
        need(type(value) is int and value >= 0, "NAR_JOINT_ACCOUNTING")
        counts["joint.reported." + key] = value
    need(counts["joint.reported.candidates"] == counts["joint.reported.joined"] + counts["joint.reported.deferred"]
         and counts["joint.reported.joined"] == len(joint["joints"]), "NAR_JOINT_ACCOUNTING")
    return counts


def save(path, data):
    with path.open("x", encoding="utf8") as file:
        json.dump(data, file, ensure_ascii=False, indent=2)


def main():
    import fitz
    from p8_narrative_span_audit import locate_span, norm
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
    frozen = {d["alias"]: d for d in json.loads(frozen_bytes)}
    stats, source, details, checked = Counter(), {}, [], []
    # Freeze ALL requested original pages before reading the candidate outputs.
    for i in range(1, args.count + 1):
        alias = f"S{i:03}"
        path = args.source_dir / (alias + ".pdf")
        pdfbytes = path.read_bytes()
        need(sha(pdfbytes) == frozen[alias]["sha256"], "NAR_SOURCE_HASH")
        pages = []
        with fitz.open(stream=pdfbytes, filetype="pdf") as pdf:
            need(len(pdf) == len(frozen[alias]["pages"]), "NAR_PAGE_COUNT")
            for pi, page in enumerate(pdf):
                media, crop, rect = list(page.mediabox), list(page.cropbox), list(page.rect)
                supported = (page.rotation == 0 and crop == media == rect and rect[:2] == [0, 0]
                             and list(page.transformation_matrix) == [1, 0, 0, -1, 0, rect[3]])
                need(supported, "NAR_COORDINATE_PREMISE")
                lines = [{"raw": "".join(s["text"] for s in line["spans"]), "bbox": list(line["bbox"])}
                         for block in page.get_text("dict")["blocks"] if block.get("type") == 0
                         for line in block.get("lines", [])]
                lines = [line for line in lines if norm(line["raw"])]
                old = frozen[alias]["pages"][pi]["lines"]
                need(len(lines) == len(old), "NAR_FROZEN_LINES")
                for line, before in zip(lines, old):
                    need(sha(line["raw"].encode()) == before["rawSha256"] and line["bbox"] == before["bbox"], "NAR_FROZEN_LINE")
                pages.append({"lines": lines, "height": rect[3]})
                stats["sourcePages"] += 1
                stats["sourceStandaloneGradeLiterals"] += sum(bool(re.fullmatch(r"\[[123]학년\]", norm(l["raw"]))) for l in lines)
        source[alias] = pages
        checked.append((path, sha(pdfbytes)))
    manifest_path = args.capture_dir / "capture-manifest-private.json"
    manifest_bytes = manifest_path.read_bytes()
    manifest = json.loads(manifest_bytes)
    need(manifest["kind"] == "trace.private-narrative-audit-capture.v1", "NAR_CAPTURE_KIND")
    bindings = {d["alias"]: d for d in manifest["documents"]}
    need(len(bindings) == len(manifest["documents"]) and len(bindings) >= args.count, "NAR_CAPTURE_COUNT")
    root = Path(__file__).resolve().parents[1]
    expected = {"../lib/trace/record-extract/" + x + ".ts" for x in
                ("local-narrative", "local-joint-narratives", "local-narrative-links", "local-semantic", "contracts")}
    need(set(manifest["codeHashes"]) == expected, "NAR_CODE_KEYS")
    checked.extend((root / "scripts" / p, digest) for p, digest in manifest["codeHashes"].items())
    checked.append((root / "scripts/p8_capture_narrative_audit.mjs", manifest["captureScriptSha256"]))
    checked.extend((root / "scripts" / name, sha((root / "scripts" / name).read_bytes())) for name in
                   ("p8_narrative_source_audit.py", "p8_narrative_span_audit.py"))
    for path, digest in checked:
        need(sha(path.read_bytes()) == digest, "NAR_INPUT_CHANGED")
    for i in range(1, args.count + 1):
        alias = f"S{i:03}"
        irpath, resultpath = args.ir_dir / (alias + ".json"), args.capture_dir / (alias + ".json")
        irbytes, resultbytes = irpath.read_bytes(), resultpath.read_bytes()
        binding = bindings[alias]
        need(sha(irbytes) == binding["irSha256"] and sha(resultbytes) == binding["analysisSha256"], "NAR_CAPTURE_BYTES")
        ir, envelope = json.loads(irbytes), json.loads(resultbytes)
        for suffix, key, folder in (
            (".joint-context-private.json", "narrativeContextFileSha256", args.ir_dir),
            (".joint-scope-private.json", "jointContextFileSha256", args.ir_dir),
            (".joint-frame-link-context-private.json", "linkContextFileSha256", args.ir_dir),
            (".base-context.json", "narrativeContextSha256", args.capture_dir),
            (".joint-context.json", "jointContextSha256", args.capture_dir),
            (".link-context.json", "linkContextSha256", args.capture_dir),
        ):
            path = folder / (alias + suffix)
            need(sha(path.read_bytes()) == binding[key], "NAR_CONTEXT_BYTES")
            checked.append((path, binding[key]))
        for name in ("base", "joint", "links"):
            need(all(envelope[name].get(k) == v for k, v in binding[name].items()), "NAR_ENVELOPE_BINDING")
            need(envelope[name]["identity"] == "unknown" and envelope[name]["sourceVerification"] == "unverified", "NAR_VERIFICATION_STATE")
        stats.update(stage_counts(envelope, json.loads((args.capture_dir / (alias + ".base-context.json")).read_bytes()),
                                  json.loads((args.capture_dir / (alias + ".link-context.json")).read_bytes())))
        pages = source[alias]
        cache = {}

        def location(ref, text=None):
            pg, block, cell, start, end, selected = resolve_ref(ir, ref)
            need(text is None or text == selected, "NAR_SEGMENT_TEXT")
            key = json.dumps(ref, sort_keys=True)
            if key not in cache:
                need(pg <= len(pages), "NAR_PAGE")
                bbox = block.get("bbox")
                need(type(bbox) is dict and set(("x", "y", "width", "height")) <= set(bbox), "NAR_BBOX")
                h = pages[pg - 1]["height"]
                rectangle = [bbox["x"], h - bbox["y"] - bbox["height"], bbox["x"] + bbox["width"], h - bbox["y"]]
                found = locate_span(pages[pg - 1]["lines"], cell, start, end, selected, rectangle)
                cache[key] = {"page": pg, **found}
            return cache[key]

        def account(ref, category, text=None):
            found = location(ref, text)
            stats[category + ".checked"] += 1
            stats[category + "." + found["status"]] += 1
            return found

        for entry in envelope["base"]["narratives"]:
            stats["narratives"] += 1
            segments = [account(s["input"], "body", s["text"]) for s in entry["segments"]]
            gf = entry["grade"]
            gr = grade_reference(ir, gf)
            anchor = account(gr, "gradeMarker")
            for segment in segments:
                order = marker_order(anchor, segment)
                stats["literalMarkerOrder." + order["state"]] += 1
                if order.get("bodyStrictlyAboveMarkerBoxes"):
                    stats["bodyAboveReferencedMarker"] += 1
            sf = entry["subject"]
            stats["subjectState." + sf["state"]] += 1
            for j, ref in enumerate(sf["inputs"]):
                account(ref, "subjectAnchor" if j == 0 else "catalogueSubject")
        for joint in envelope["joint"]["joints"]:
            stats["jointCandidates"] += 1
            account(joint["segment"]["input"], "jointBody", joint["segment"]["text"])
            account(joint["anchor"], "jointAnchor")
            for subject in joint["subjects"]:
                account(subject["title"]["input"], "jointTitle", subject["title"]["text"])
                for ref in subject["subject"]["inputs"][1:]:
                    account(ref, "jointCatalogueSubject")
        for chain in envelope["links"]["chains"]:
            stats["continuationChains"] += 1
            need(chain["members"] == [s["input"] for s in chain["segments"]] and chain["root"] == chain["members"][0], "NAR_CHAIN_MEMBERS")
            locations = [account(s["input"], "continuationSegment", s["text"]) for s in chain["segments"]]
            for left, right in zip(locations, locations[1:]):
                if left["status"] == right["status"] == "mapped":
                    ordered = (left["page"], left["segmentRange"]["end"]) <= (right["page"], right["segmentRange"]["start"])
                    stats["continuationSourceOrder" if ordered else "continuationOrderMismatch"] += 1
                else:
                    stats["continuationOrderUnresolved"] += 1
        stats["uniqueReferences"] += len(cache)
        details.append({"alias": alias, "locations": cache})
        checked.extend(((irpath, sha(irbytes)), (resultpath, sha(resultbytes))))
        stats["documents"] += 1
    for path, digest in checked:
        need(sha(path.read_bytes()) == digest, "NAR_INPUT_CHANGED")
    need(args.frozen_manifest.read_bytes() == frozen_bytes and manifest_path.read_bytes() == manifest_bytes, "NAR_MANIFEST_CHANGED")
    save(args.out_dir / "details-private.json", details)
    report = {"status": "diagnostic-not-semantic-approval", "counts": dict(stats),
              "python": sys.version.split()[0], "pymupdf": fitz.VersionBind,
              "readingOrderVerified": False,
              "gradeTitleRoleVerified": False, "catalogueRowOwnershipVerified": False,
              "continuationMeaningVerified": False, "operationalWrites": 0,
              "sourceAndInputsUnchanged": args.count}
    save(args.out_dir / "aggregate-private.json", report)
    print(json.dumps(report))


if __name__ == "__main__":
    main()
