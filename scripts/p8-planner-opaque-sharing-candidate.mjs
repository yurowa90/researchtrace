// Default-off local sharing of already validated owned opaque/support copies.
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import ts from "typescript";
import { createPlannerCompactCandidate } from "./p8-planner-compact-candidate.mjs";

const MODULE = "lib/trace/record-extract/text-composition-plan.ts";
const RAW = "f21324781cb0bfb04a416f78aea99bf7fc481ee028abc7e5d772dec455583771";
const INPUT = "2d00dc8fa6887a27de4712270f759d4614a2a4992b1087f431a574f2fb21ac4b";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const need = (value) => {
  if (!value) throw Error("PLANNER_OPAQUE_SHARING_PREMISE");
};
const invert = (code, edits) => {
  for (const { before, after } of [...edits].reverse()) {
    need(code.split(after).length === 2);
    code = code.replace(after, () => before);
  }
  return code;
};

export async function createPlannerOpaqueSharingCandidate({ root, enabled = false }) {
  need(typeof root === "string" && typeof enabled === "boolean");
  if (!enabled) {
    return {
      name: "local-planner-opaque-sharing-candidate",
      enforce: "pre",
      manifest: Object.freeze({ enabled: false }),
      transform() {},
      configResolved() {},
      assertApplied() {},
    };
  }
  const id = resolve(root, MODULE),
    raw = await readFile(id, "utf8");
  need(hash(raw) === RAW);
  // This instance only regenerates the pinned upstream. The caller's Vite
  // pipeline must use a separate compact instance before this plugin.
  const upstream = await createPlannerCompactCandidate({
    root,
    enabled: true,
    preserveSelection: true,
    retirePrefix: true,
    retireValidationOnly: true,
  });
  upstream.configResolved({ server: { hmr: false } });
  const input = upstream.transform(raw, id).code;
  upstream.assertApplied();
  need(hash(input) === INPUT && upstream.manifest.rawSHA256 === RAW);
  const upstreamEdits = upstream.manifest.edits;
  need(invert(input, upstreamEdits) === raw);
  const edits = [];
  let code = input,
    applied = false;
  const edit = (before, after) => {
    need(code.split(before).length === 2);
    code = code.replace(before, () => after);
    need(code.split(after).length === 2);
    edits.push(Object.freeze({ before, after }));
  };
  // Equal length implies equal numeric membership only after all original
  // ascending/subset checks. Support keeps its own signed-zero representation.
  // Existing whole-prefix retirement remains separate from suffix sharing.
  edit(
    `    const amount = ownedPixelBytes(clipped) + ownedPixelBytes(clear) +
      (whole ? ownedPixelBytes(livePixels(p.support)) +
        ownedPixelBytes(livePixels(p.opaqueOverwritePixels)) : 0);`,
    `    const share = !whole && livePixels(p.opaqueOverwritePixels).length === livePixels(p.support).length;
    const amount = ownedPixelBytes(clipped) + ownedPixelBytes(clear) +
      (whole ? ownedPixelBytes(livePixels(p.support)) +
        ownedPixelBytes(livePixels(p.opaqueOverwritePixels)) :
        share ? ownedPixelBytes(livePixels(p.opaqueOverwritePixels)) : 0);`,
  );
  // The unchanged single amount guard precedes every mutation and credit.
  edit(
    `    if (whole) {
      p.support = null;
      p.opaqueOverwritePixels = null;
    }`,
    `    if (whole) {
      p.support = null;
      p.opaqueOverwritePixels = null;
    } else if (share) {
      p.opaqueOverwritePixels = p.support;
    }`,
  );
  need(
    ts.createSourceFile(MODULE, code, ts.ScriptTarget.Latest, true).parseDiagnostics.length === 0,
  );
  const inverse = invert(code, edits),
    composedInverse = invert(inverse, upstreamEdits);
  need(inverse === input && composedInverse === raw);
  const manifest = Object.freeze({
    enabled: true,
    module: MODULE,
    rawSHA256: RAW,
    inputSHA256: hash(input),
    outputSHA256: hash(code),
    inverseSHA256: hash(inverse),
    composedInverseSHA256: hash(composedInverse),
    edits: Object.freeze(edits),
    upstreamEdits,
  });
  return {
    name: "local-planner-opaque-sharing-candidate",
    enforce: "pre",
    manifest,
    configResolved(config) {
      need(config?.server?.hmr === false);
    },
    transform(value, requestedId) {
      if (requestedId.split("?")[0] !== id) return;
      need(requestedId === id && !applied && value === input && hash(value) === INPUT);
      applied = true;
      return { code, map: null };
    },
    assertApplied() {
      need(applied);
    },
  };
}
