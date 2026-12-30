// Opt-in local B4 candidate; product bytes and source-bbox refusals are unchanged.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import ts from "typescript";

const SOURCE_SHA = "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8";
const anchor = "if (pass === 0) sourceTextPaints = texts;";
const addition = ` else {
                  visitMarker();
                  if (!Array.isArray(texts) || texts.length !== sourceTextPaints.length)
                    reject();
                  for (let i = 0; i < texts.length; i++) {
                    visitMarker();
                    const a = sourceTextPaints[i], b = texts[i];
                    if (!a || !b || a.order !== b.order || a.visible !== b.visible ||
                        !Array.isArray(a.bbox) || !Array.isArray(b.bbox) ||
                        a.bbox.length !== 4 || b.bbox.length !== 4)
                      reject();
                    for (let j = 0; j < 4; j++) {
                      visitMarker();
                      if (!Number.isFinite(a.bbox[j]) || !Number.isFinite(b.bbox[j]) ||
                          !Object.is(a.bbox[j], b.bbox[j]))
                        reject();
                    }
                  }
                }`;
const hash = (value) => createHash("sha256").update(value).digest("hex");
const need = (condition) => {
  if (!condition) throw new Error("MARKER_SOURCE_PROOF_CANDIDATE_PREMISE");
};

export async function createMarkerSourceProofCandidate({ root, enabled = false }) {
  need(typeof enabled === "boolean" && typeof root === "string");
  const id = resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts");
  let source,
    code,
    applied = false;
  if (enabled) {
    source = await readFile(id, "utf8");
    need(hash(source) === SOURCE_SHA && source.split(anchor).length === 2);
    need(!source.includes(addition));
    code = source.replace(anchor, anchor + addition);
    need(code.split(addition).length === 2 && code.replace(addition, "") === source);
    need(
      ts.createSourceFile("bridge.ts", code, ts.ScriptTarget.Latest, true).parseDiagnostics
        .length === 0,
    );
  }
  return {
    name: "local-marker-source-proof-candidate",
    enforce: "pre",
    manifest: Object.freeze({
      bridgeSHA256: SOURCE_SHA,
      pretestCommit: "f9198a702c1eed96cafb9985f9b290bd8eba1921",
    }),
    configResolved(config) {
      need(!enabled || config?.server?.hmr === false);
    },
    transform(value, resolvedId) {
      if (!enabled || resolvedId !== id) return;
      need(value === source && hash(value) === SOURCE_SHA);
      applied = true;
      return { code, map: null };
    },
    assertApplied() {
      need(!enabled || applied);
    },
  };
}
