// Default-off local planner projection. Frozen product source remains untouched.
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import ts from "typescript";

const MODULE = "lib/trace/record-extract/text-composition-plan.ts";
const PIN = "f21324781cb0bfb04a416f78aea99bf7fc481ee028abc7e5d772dec455583771";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const need = (ok) => {
  if (!ok) throw Error("PLANNER_COMPACT_CANDIDATE_PREMISE");
};
const pixelProjection = String.raw`  const pixels = (v: unknown): PixelList => {
    let length: number, borrowed: number;
    if (ArrayBuffer.isView(v)) {
      if (
        Reflect.apply(typedTag, v, []) !== "Uint32Array" ||
        Object.getPrototypeOf(v) !== Uint32Array.prototype
      )
        reject();
      length = integer(Reflect.apply(typedLength, v, []), area);
      borrowed = 4;
    } else {
      if (!Array.isArray(v) || Object.getPrototypeOf(v) !== Array.prototype) reject();
      length = integer(data(v, "length"), area);
      borrowed = 8;
    }
    // All admitted integers and signed zero are exactly representable here.
    // Keep caller-owned storage charged; only the owned copy becomes smaller.
    const compact = area <= 2 ** 24 && length >= 64;
    // Nominal compact envelope: view32 + buffer32 + own length32 + descriptor32.
    // Reserve before either allocation; this is logical accounting, not RSS.
    charge((compact ? 128 : 32) + length * ((compact ? 4 : 8) + borrowed));
    const out: PixelList = compact ? new CompactFloat32(length) : new Array<number>(length);
    if (compact) {
      const descriptor = compactCreate(null);
      descriptor.value = length;
      compactDefine(out, "length", descriptor);
    }
    let last = -1;
    for (let i = 0; i < length; i++) {
      step();
      const pixel = number(data(v, String(i)));
      integer(pixel, area - 1);
      if (pixel <= last) reject();
      last = pixel;
      out[i] = pixel;
    }
    return out;
  };`;

export async function createPlannerCompactCandidate({
  root,
  enabled = false,
  preserveSelection = false,
  retirePrefix = false,
  retireValidationOnly = false,
}) {
  need(
    typeof root === "string" &&
      typeof enabled === "boolean" &&
      typeof preserveSelection === "boolean" &&
      typeof retirePrefix === "boolean" &&
      typeof retireValidationOnly === "boolean",
  );
  need(!preserveSelection || enabled);
  need(!retirePrefix || (enabled && preserveSelection));
  need(!retireValidationOnly || (enabled && preserveSelection && retirePrefix));
  const id = resolve(root, MODULE),
    raw = await readFile(id, "utf8");
  need(hash(raw) === PIN);
  const edits = [];
  let code = raw,
    applied = false;
  const edit = (before, after) => {
    need(code.split(before).length === 2);
    code = code.replace(before, () => after);
    need(code.split(after).length === 2);
    edits.push(Object.freeze({ before, after }));
  };
  if (enabled) {
    edit(
      "type Paint = {",
      `// Captured before caller descriptors can change constructor/descriptor helpers.
const CompactFloat32 = Float32Array, compactCreate = Object.create, compactDefine = Object.defineProperty;
type PixelList = number[] | Float32Array;
type Paint = {`,
    );
    for (const key of ["support", "clipped", "opaqueOverwritePixels", "fullyClearedPixels"])
      edit(`  ${key}: number[];`, `  ${key}: PixelList;`);
    const start = raw.indexOf("  const pixels = (v: unknown)");
    const end = raw.indexOf("  const projectPaint =", start);
    need(start >= 0 && end > start && raw.slice(start, end).endsWith("  };\n"));
    const projection = preserveSelection
      ? pixelProjection.replace(
          "    return out;",
          "    if (compact) compactSavedBytes += 4 * length - 96;\n    return out;",
        )
      : pixelProjection;
    edit(raw.slice(start, end), projection + "\n");
    edit(
      "  const subsets = (support: number[], clipped: number[], opaque: number[], clear: number[]) => {",
      "  const subsets = (support: PixelList, clipped: PixelList, opaque: PixelList, clear: PixelList) => {",
    );
    // Preserve pixel load before the original body step. No typed iterator call.
    edit(
      "    for (const pixel of clipped) {",
      "    for (let pixelIndex = 0; pixelIndex < clipped.length; pixelIndex++) {\n      const pixel = clipped[pixelIndex];",
    );
    edit(
      "      for (const pixel of p.support) {\n        step();\n        const x = pixel % width;",
      "      for (let pixelIndex = 0; pixelIndex < p.support.length; pixelIndex++) {\n        const pixel = p.support[pixelIndex];\n        step();\n        const x = pixel % width;",
    );
    edit(
      "      if (!seenText) continue;\n      for (const pixel of p.support) {",
      "      if (!seenText) continue;\n      for (let pixelIndex = 0; pixelIndex < p.support.length; pixelIndex++) {\n        const pixel = p.support[pixelIndex];",
    );
    edit(
      '      if (!p.source.kind.startsWith("text-")) continue;\n      for (const pixel of p.support) {',
      '      if (!p.source.kind.startsWith("text-")) continue;\n      for (let pixelIndex = 0; pixelIndex < p.support.length; pixelIndex++) {\n        const pixel = p.support[pixelIndex];',
    );
    edit(
      "        for (const pixel of p.opaqueOverwritePixels) {",
      "        for (let pixelIndex = 0; pixelIndex < p.opaqueOverwritePixels.length; pixelIndex++) {\n          const pixel = p.opaqueOverwritePixels[pixelIndex];",
    );
    need(!code.includes("for (const pixel of"));
    if (preserveSelection) {
      // Only selection uses the raw-equivalent resident. Actual reservations
      // and visit limits stay unchanged. Each completed list contributes D;
      // 2D <= its successful charge, hence the per-call scalar is bounded.
      edit("    visits = 0;", "    visits = 0,\n    compactSavedBytes = 0;");
      edit(
        "  const available = peakLimit - resident;",
        "  const available = peakLimit - resident - compactSavedBytes;",
      );
    }
    if (retirePrefix) {
      // R credits only unreachable owned prefix copies, never caller storage.
      // D+R <= 4*n*(32+8*area) < 2^53; D<=resident/2 no longer applies.
      edit(
        "    compactSavedBytes = 0;",
        "    compactSavedBytes = 0,\n    retiredBytes = 0,\n    prefixOpen = true;",
      );
      for (const key of ["support", "clipped", "opaqueOverwritePixels", "fullyClearedPixels"])
        edit(`  ${key}: PixelList;`, `  ${key}: PixelList | null;`);
      edit(
        "};\n/** Numeric",
        `};
type LivePaint = Omit<Paint, "support" | "clipped" | "opaqueOverwritePixels" | "fullyClearedPixels"> & {
  support: PixelList;
  clipped: PixelList;
  opaqueOverwritePixels: PixelList;
  fullyClearedPixels: PixelList;
};
/** Numeric`,
      );
      edit(
        "  const projectPaint = (v: unknown): Paint => {",
        `  const livePixels = (value: PixelList | null): PixelList => {
    if (value === null) reject();
    return value;
  };
  const ownedPixelBytes = (value: PixelList): number => {
    const length = value.length;
    return area <= 2 ** 24 && length >= 64 ? 96 + 4 * length : 32 + 8 * length;
  };
  const retirePaint = (p: Paint) => {
    const support = livePixels(p.support),
      clipped = livePixels(p.clipped),
      opaque = livePixels(p.opaqueOverwritePixels),
      clear = livePixels(p.fullyClearedPixels);
    const amount = ownedPixelBytes(support) + ownedPixelBytes(clipped) +
      ownedPixelBytes(opaque) + ownedPixelBytes(clear);
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > resident ||
        !Number.isSafeInteger(retiredBytes + amount)) reject();
    p.support = null;
    p.clipped = null;
    p.opaqueOverwritePixels = null;
    p.fullyClearedPixels = null;
    resident -= amount;
    retiredBytes += amount;
  };
  const projectPaint = (v: unknown): LivePaint => {`,
      );
      edit("    const p: Paint = {", "    const p: LivePaint = {");
      edit(
        "    previousMode0Fill = mode0Fill;",
        `    previousMode0Fill = mode0Fill;
    if (s.kind.startsWith("text-")) prefixOpen = false;
    if (prefixOpen) retirePaint(p);`,
      );
      edit(
        "  const available = peakLimit - resident - compactSavedBytes;",
        "  const available = peakLimit - resident - compactSavedBytes - retiredBytes;",
      );
      for (const gate of [
        "if (!seenText) continue;",
        'if (!p.source.kind.startsWith("text-")) continue;',
      ])
        edit(
          `      ${gate}\n      for (let pixelIndex = 0; pixelIndex < p.support.length; pixelIndex++) {\n        const pixel = p.support[pixelIndex];`,
          `      ${gate}\n      const support = livePixels(p.support);\n      for (let pixelIndex = 0; pixelIndex < support.length; pixelIndex++) {\n        const pixel = support[pixelIndex];`,
        );
      edit("        support = paint.support;", "        support = livePixels(paint.support);");
      edit(
        "        const support = paints[i].support;",
        "        const support = livePixels(paints[i].support);",
      );
      edit(
        "            support = paint.support,",
        "            support = livePixels(paint.support),",
      );
      edit(
        "          const support = paint.support;",
        "          const support = livePixels(paint.support);",
      );
      edit(
        "          const opaque = paint.opaqueOverwritePixels;",
        "          const opaque = livePixels(paint.opaqueOverwritePixels);",
      );
      edit(
        "            support = paints[i].support;",
        "            support = livePixels(paints[i].support);",
      );
      edit(
        `      for (const p of [a, b])
        for (let pixelIndex = 0; pixelIndex < p.opaqueOverwritePixels.length; pixelIndex++) {
          const pixel = p.opaqueOverwritePixels[pixelIndex];
          step();
          if (counts![pixel] > 1) opaque = true;
        }`,
        `      for (const p of [a, b]) {
        const pixels = livePixels(p.opaqueOverwritePixels);
        for (let pixelIndex = 0; pixelIndex < pixels.length; pixelIndex++) {
          const pixel = pixels[pixelIndex];
          step();
          if (counts![pixel] > 1) opaque = true;
        }
      }`,
      );
    }
  }
  if (retireValidationOnly) {
    // The two validation-only copies have no consumers after the loop tail.
    // Choose one retirement per paint; keep all caller/borrowed bytes charged.
    edit(
      "  const retirePaint = (p: Paint) => {",
      "  const retirePaint = (p: Paint, whole: boolean) => {",
    );
    edit(
      `    const support = livePixels(p.support),
      clipped = livePixels(p.clipped),
      opaque = livePixels(p.opaqueOverwritePixels),
      clear = livePixels(p.fullyClearedPixels);
    const amount = ownedPixelBytes(support) + ownedPixelBytes(clipped) +
      ownedPixelBytes(opaque) + ownedPixelBytes(clear);`,
      `    const clipped = livePixels(p.clipped),
      clear = livePixels(p.fullyClearedPixels);
    const amount = ownedPixelBytes(clipped) + ownedPixelBytes(clear) +
      (whole ? ownedPixelBytes(livePixels(p.support)) +
        ownedPixelBytes(livePixels(p.opaqueOverwritePixels)) : 0);`,
    );
    edit(
      `    p.support = null;
    p.clipped = null;
    p.opaqueOverwritePixels = null;
    p.fullyClearedPixels = null;`,
      `    if (whole) {
      p.support = null;
      p.opaqueOverwritePixels = null;
    }
    p.clipped = null;
    p.fullyClearedPixels = null;`,
    );
    // Remain the final validation-loop statement: p's LivePaint type is stale.
    edit("    if (prefixOpen) retirePaint(p);", "    retirePaint(p, prefixOpen);");
  }
  need(
    ts.createSourceFile(MODULE, code, ts.ScriptTarget.Latest, true).parseDiagnostics.length === 0,
  );
  let inverse = code;
  for (const { before, after } of [...edits].reverse()) {
    need(inverse.split(after).length === 2);
    inverse = inverse.replace(after, () => before);
  }
  need(inverse === raw);
  return {
    name: "local-planner-compact-candidate",
    enforce: "pre",
    manifest: Object.freeze({
      enabled,
      ...(preserveSelection ? { preserveSelection: true } : {}),
      ...(retirePrefix ? { retirePrefix: true } : {}),
      ...(retireValidationOnly ? { retireValidationOnly: true } : {}),
      module: MODULE,
      rawSHA256: PIN,
      outputSHA256: hash(code),
      inverseSHA256: hash(inverse),
      edits: Object.freeze(edits),
    }),
    configResolved(config) {
      need(!enabled || config?.server?.hmr === false);
    },
    transform(input, requestedId) {
      if (requestedId.split("?")[0] !== id) return;
      need(requestedId === id && !applied && input === raw && hash(input) === PIN);
      applied = true;
      return { code, map: null };
    },
    assertApplied() {
      need(applied);
    },
  };
}
