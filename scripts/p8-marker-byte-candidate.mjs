// Opt-in B8 local composer. Product modules and operational defaults stay frozen.
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import ts from "typescript";
import { createSourceFontByteCandidate } from "./p8-source-font-byte-candidate.mjs";
import { createMarkerSupportCandidate } from "./p8-marker-support-candidate.mjs";

const BRIDGE = "lib/trace/record-extract/two-pass-pixel-bridge.ts";
const GLYPH = "lib/trace/record-extract/glyph-ink-observer.ts";
const READER = "lib/trace/record-extract/observed-read.ts";
const PINS = {
  [BRIDGE]: "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8",
  [GLYPH]: "b6f02ae4d72399123338c3a5b34a1dda9e66eafc9203fc01922775aca0a9fe64",
  [READER]: "20f18592b3be1d261a2bbf7e9ea61c6513af2b380bb2a0fe37af605997b9a8aa",
};
const hash = (s) => createHash("sha256").update(s).digest("hex");
const need = (ok) => {
  if (!ok) throw Error("MARKER_BYTE_CANDIDATE_PREMISE");
};
const factory = String.raw`
export function createClosedMarkerAccounting(reserve: (bytes: number) => void, fail: () => unknown) {
  if (typeof reserve !== "function" || typeof fail !== "function")
    throw new TypeError("SOURCE_FONT_MARKER_FUNCTION_REQUIRED");
  let count = 0, failing = false, poisoned = false;
  const accounting = markerFreeze({
    visit(n = 1) {
      if (poisoned) throw new Error("SOURCE_FONT_MARKER_FAIL_RETURNED");
      if (failing) throw new Error("SOURCE_FONT_MARKER_REENTRY");
      if (!markerSafeInteger(n) || n < 0 || n > 8_000_000 - count) {
        failing = true;
        try { fail(); } finally { failing = false; }
        poisoned = true;
        throw new Error("SOURCE_FONT_MARKER_FAIL_RETURNED");
      }
      count += n;
    },
    reserve,
    count: () => count,
  });
  addClosed.call(closed, accounting);
  if (!isClosedSourceAccounting(accounting))
    throw new TypeError("SOURCE_FONT_MARKER_BRAND_REQUIRED");
  return accounting;
}
`;
const rawCounter = `      let groupPool = 0,
        groupTransientPeak = 0,
        markerVisits = 0;
      const visitMarker = (n = 1) => {
        if (!Number.isSafeInteger(n) || n < 0 || n > 8_000_000 - markerVisits)
          throw resourceError();
        markerVisits += n;
      };`;
const counter = `      let groupPool = 0,
        groupTransientPeak = 0;
      let markerCounter: ReturnType<typeof createClosedMarkerAccounting>;
      let markerGuardActive = false, markerGuardFailed = false;
      let markerGuardFirst: unknown;
      const visitMarker = (n = 1) => markerCounter.visit(n);`;
const init = `      // B8 fixed page metadata: resident=0, no native/session resources yet.
      reserve(512);
      markerCounter = createClosedMarkerAccounting(reserve, () => {
        const error = resourceError();
        if (markerGuardActive && !markerGuardFailed) {
          markerGuardFailed = true;
          markerGuardFirst = error;
        }
        throw error;
      });
`;
const guard = `fontGuard: () => {
                            if (markerGuardActive) reject();
                            markerGuardActive = true;
                            try {
                              pixels.assertCurrentSourceFonts(markerCounter);
                              if (markerGuardFailed) throw markerGuardFirst;
                            } catch (error) {
                              if (markerGuardFailed) throw markerGuardFirst;
                              throw error;
                            } finally {
                              markerGuardActive = false;
                              markerGuardFailed = false;
                              markerGuardFirst = undefined;
                            }
                          }, reject`;

export async function createMarkerByteCandidate({ root, enabled = false }) {
  need(typeof root === "string" && typeof enabled === "boolean");
  const ids = new Map(Object.keys(PINS).map((name) => [resolve(root, name), name]));
  const raw = new Map(),
    prepared = new Map(),
    applied = new Set(),
    layers = [];
  let runtimeSource;
  function layer(module, name, edits) {
    const previous = prepared.get(module);
    let code = previous;
    for (const { before, after } of edits) {
      need(before.length > 0 && after.length > 0 && code.split(before).length === 2);
      code = code.replace(before, () => after);
      need(code.split(after).length === 2);
    }
    let restored = code;
    for (const { before, after } of [...edits].reverse()) {
      need(restored.split(after).length === 2);
      restored = restored.replace(after, () => before);
    }
    need(restored === previous);
    layers.push(
      Object.freeze({ module, name, edits: Object.freeze(edits.map((e) => Object.freeze(e))) }),
    );
    prepared.set(module, code);
  }
  if (enabled) {
    for (const [id, name] of ids) {
      const code = await readFile(id, "utf8");
      need(hash(code) === PINS[name]);
      raw.set(name, code);
      prepared.set(name, code);
    }
    const byte = await createSourceFontByteCandidate(root, { enabled: true });
    const b7 = await createMarkerSupportCandidate({ root, enabled: true });
    for (const name of [GLYPH, READER]) {
      const result = await byte.transform(raw.get(name), resolve(root, name));
      need(typeof result?.code === "string");
      layer(name, "source-byte", [{ before: raw.get(name), after: result.code }]);
    }
    byte.assertApplied();
    const bridge = await b7.transform(raw.get(BRIDGE), resolve(root, BRIDGE));
    const reader = await b7.transform(raw.get(READER), resolve(root, READER));
    b7.assertApplied();
    layer(BRIDGE, "marker-support", [{ before: raw.get(BRIDGE), after: bridge.code }]);
    const readerEdits = [
      {
        before: "export type PinnedPdfRuntime =",
        after: b7.manifest.readerInsertions[0] + "export type PinnedPdfRuntime =",
      },
      {
        before: "            if (sourceText) continue;",
        after: b7.manifest.readerInsertions[1] + "            if (sourceText) continue;",
      },
    ];
    layer(READER, "marker-support", readerEdits);
    // Independent opposite-order equality, not merely our own edit reversal.
    let opposite = reader.code;
    const sourceReader = (await byte.transform(raw.get(READER), resolve(root, READER))).code;
    let recovered = prepared.get(READER);
    for (const addition of [...b7.manifest.readerInsertions].reverse()) {
      need(recovered.split(addition).length === 2);
      recovered = recovered.replace(addition, "");
    }
    need(recovered === sourceReader);
    const oldImport = "  createGlyphInkDocument,";
    const newImport = oldImport + "\n  createClosedSourceAccounting,";
    const oldStep =
      '        let sourceChecks = 0;\n        const step = () => {\n          if (++sourceChecks > 8_000_000) throw new Error("PDF_INK_GEOMETRY_LIMIT");\n        };\n        reserveSource(128);\n        const sourceFontAccounting = Object.freeze({ visit: step, reserve: reserveSource });';
    const newStep =
      "        reserveSource(512);\n        const sourceFontAccounting = createClosedSourceAccounting(reserveSource);\n        const step = sourceFontAccounting.visit;";
    for (const [before, after] of [
      [oldImport, newImport],
      [oldStep, newStep],
    ]) {
      need(opposite.split(before).length === 2);
      opposite = opposite.replace(before, () => after);
    }
    need(opposite === prepared.get(READER));

    const runtimeEdits = [
      {
        before: "const closed = new WeakSet();",
        after:
          "const closed = new WeakSet();\nconst addClosed = WeakSet.prototype.add;\nconst markerSafeInteger = Number.isSafeInteger;\nconst markerFreeze = Object.freeze;",
      },
      { before: "  closed.add(accounting);", after: "  addClosed.call(closed, accounting);" },
    ];
    runtimeSource = byte.runtimeSource;
    for (const { before, after } of runtimeEdits) {
      need(runtimeSource.split(before).length === 2);
      runtimeSource = runtimeSource.replace(before, () => after);
    }
    runtimeSource += factory;
    const exposed =
      "createClosedSourceAccounting, isClosedSourceAccounting, equalSourceFontBytes, readSourceByteCandidateMetrics, enterSourceByteCandidateGuard, leaveSourceByteCandidateGuard, markSourceByteCandidateGeneric";
    layer(GLYPH, "marker-byte", [
      ...runtimeEdits,
      {
        before: `const { ${exposed} } = (() => {`,
        after: `const { ${exposed}, createClosedMarkerAccounting } = (() => {`,
      },
      {
        before: `\nreturn Object.freeze({ ${exposed} });`,
        after: `${factory.replace(/^export /gmu, "")}\nreturn Object.freeze({ ${exposed}, createClosedMarkerAccounting });`,
      },
      {
        before: "export { createClosedSourceAccounting, readSourceByteCandidateMetrics };",
        after:
          "export { createClosedSourceAccounting, readSourceByteCandidateMetrics, createClosedMarkerAccounting };",
      },
    ]);
    need(prepared.get(GLYPH).includes(runtimeSource.replace(/^export /gmu, "")));
    need((prepared.get(BRIDGE).match(/\bmarkerVisits\b/gu) ?? []).length === 4);
    layer(BRIDGE, "marker-byte", [
      {
        before: "  createGlyphCandidateDocument,",
        after: "  createGlyphCandidateDocument,\n  createClosedMarkerAccounting,",
      },
      { before: rawCounter, after: counter },
      {
        before: "      const release = (bytes: number) => {",
        after: init + "      const release = (bytes: number) => {",
      },
      {
        before: "minimumVisits > 8_000_000 - markerVisits",
        after: "minimumVisits > 8_000_000 - markerCounter.count()",
      },
      {
        before: "                      const markerAccounting = { visit: visitMarker, reserve };\n",
        after: "                      // B8 uses the same fixed page counter for every guard.\n",
      },
      {
        before: "fontGuard: () => pixels.assertCurrentSourceFonts(markerAccounting), reject",
        after: guard,
      },
    ]);
    need(!/\bmarkerVisits\b/u.test(prepared.get(BRIDGE)));
    need((prepared.get(BRIDGE).match(/createClosedMarkerAccounting\(/gu) ?? []).length === 1);
    for (const [name, code] of prepared) {
      need(!code.includes("__b8Hook"));
      need(
        ts.createSourceFile(name, code, ts.ScriptTarget.Latest, true).parseDiagnostics.length === 0,
      );
      let restored = code;
      for (const l of [...layers].reverse().filter((l) => l.module === name))
        for (const { before, after } of [...l.edits].reverse()) {
          need(restored.split(after).length === 2);
          restored = restored.replace(after, () => before);
        }
      need(restored === raw.get(name));
    }
  }
  return {
    name: "local-marker-byte-candidate",
    enforce: "pre",
    runtimeSource,
    manifest: Object.freeze({
      rawSHA256: Object.freeze({ ...PINS }),
      metadataBytes: 512,
      layers: Object.freeze(layers),
    }),
    configResolved(config) {
      need(!enabled || config?.server?.hmr === false);
    },
    transform(code, id) {
      if (!enabled) return;
      const bare = id.split("?")[0],
        name = ids.get(bare);
      if (!name) return;
      need(id === bare && code === raw.get(name) && hash(code) === PINS[name]);
      applied.add(name);
      return { code: prepared.get(name), map: null };
    },
    assertApplied() {
      need(!enabled || applied.size === 3);
    },
  };
}
