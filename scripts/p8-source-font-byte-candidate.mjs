// Explicit local experiment only. Never added to the application Vite config.
// Source files and the reviewed standalone proposal remain immutable on disk.
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
const GLYPH = "lib/trace/record-extract/glyph-ink-observer.ts";
const OBSERVED = "lib/trace/record-extract/observed-read.ts";
const FIXTURE = "tests/fixtures/record-extract/source-font-byte-proposal.mjs";
const HASHES = {
  [GLYPH]: "b6f02ae4d72399123338c3a5b34a1dda9e66eafc9203fc01922775aca0a9fe64",
  [OBSERVED]: "20f18592b3be1d261a2bbf7e9ea61c6513af2b380bb2a0fe37af605997b9a8aa",
  [FIXTURE]: "430e23e7d41257759b6204d49f03e1376c9ddb5c0887fe60c5623b8d48bd30a6",
};
const hash = (s) => createHash("sha256").update(s).digest("hex");
const once = (source, anchor, replacement) => {
  if (source.split(anchor).length !== 2) throw Error("SOURCE_BYTE_CANDIDATE_ANCHOR_MISMATCH");
  return source.replace(anchor, () => replacement);
};
const count = (source, pattern, expected) => {
  if ((source.match(pattern) ?? []).length !== expected)
    throw Error("SOURCE_BYTE_CANDIDATE_ANCHOR_MISMATCH");
};
function runtime(proposal) {
  let code = proposal;
  code = once(code, "  let checks = 0;", "  metrics.factories++;\n  let checks = 0;");
  code = once(
    code,
    "export function equalSourceFontBytes(a, b, accounting) {\n  if (!isClosedSourceAccounting(accounting)) {",
    "export function equalSourceFontBytes(a, b, accounting, closedComparison = false) {\n  if (closedComparison !== true) {\n    markSourceByteCandidateGeneric();",
  );
  code = once(
    code,
    "  accounting.visit();\n  const n = fixedByteLength(b);",
    "  metrics.closedComparisons++;\n  if (!accounting) throw unsupported();\n  metrics.closedByteVisits++;\n  accounting.visit();\n  const n = fixedByteLength(b);",
  );
  code = once(
    code,
    "  for (let first = 0; first < n; first += UNIT) {\n    accounting.visit();",
    "  for (let first = 0; first < n; first += UNIT) {\n    metrics.closedByteVisits++;\n    accounting.visit();",
  );
  return `const metrics = { factories:0, closedComparisons:0, genericComparisons:0, closedByteVisits:0, closedGuards:0, closedGuardGenericComparisons:0, activeClosedGuards:0 };
export function readSourceByteCandidateMetrics() { return { ...metrics }; }
function enterSourceByteCandidateGuard() { metrics.closedGuards++; metrics.activeClosedGuards++; }
function leaveSourceByteCandidateGuard() { metrics.activeClosedGuards--; }
function markSourceByteCandidateGeneric() { metrics.genericComparisons++; if(metrics.activeClosedGuards) metrics.closedGuardGenericComparisons++; }
${code}`;
}
export async function createSourceFontByteCandidate(root, { enabled = true } = {}) {
  // Validate both sources before producing either transformation; no partial
  // best-effort fallback if the product checkout or fixture has drifted.
  const sources = Object.fromEntries(
    await Promise.all(
      Object.keys(HASHES).map(async (name) => {
        const source = await readFile(resolve(root, name), "utf8");
        if (hash(source) !== HASHES[name]) throw Error("SOURCE_BYTE_CANDIDATE_SOURCE_MISMATCH");
        return [name, source];
      }),
    ),
  );
  const runtimeSource = runtime(sources[FIXTURE]);
  count(sources[OBSERVED], /\bsourceChecks\b/gu, 2);
  count(sources[GLYPH], /\bequalBytes\(/gu, 2); // declaration + one call
  count(sources[GLYPH], /\bbind\(/gu, 8); // complete file: seven render-time calls + one guarded call
  count(sources[GLYPH], /requested\.reserve\(256\)/gu, 1);
  let glyph = sources[GLYPH];
  glyph = once(
    glyph,
    "function equalBytes(a: Uint8Array, b: Uint8Array, accounting?: SourceFontAccounting): boolean {",
    "function equalBytes(a: Uint8Array, b: Uint8Array, accounting?: SourceFontAccounting, closedComparison = false): boolean {\n  if (closedComparison) return equalSourceFontBytes(a, b, accounting, true);\n  markSourceByteCandidateGeneric();",
  );
  glyph = once(
    glyph,
    "      accounting?: SourceFontAccounting,\n    ): Binding => {",
    "      accounting?: SourceFontAccounting,\n      closedComparison = false,\n    ): Binding => {",
  );
  glyph = once(
    glyph,
    "equalBytes(data, binding.bytes, accounting)",
    "equalBytes(data, binding.bytes, accounting, closedComparison)",
  );
  glyph = once(
    glyph,
    "              let accounting: SourceFontAccounting | undefined;",
    "              let accounting: SourceFontAccounting | undefined;\n              let closedComparison = false;",
  );
  glyph = once(
    glyph,
    "                checkingSourceFonts = true;",
    "                checkingSourceFonts = true;\n                closedComparison = isClosedSourceAccounting(requested);\n                if (closedComparison) enterSourceByteCandidateGuard();",
  );
  glyph = once(
    glyph,
    "bind(row.reference, resolvePageFont, true, accounting)",
    "bind(row.reference, resolvePageFont, true, accounting, closedComparison)",
  );
  glyph = once(
    glyph,
    "                checkingSourceFonts = false;",
    "                if (closedComparison) leaveSourceByteCandidateGuard();\n                checkingSourceFonts = false;",
  );
  const exposed =
    "createClosedSourceAccounting, isClosedSourceAccounting, equalSourceFontBytes, readSourceByteCandidateMetrics, enterSourceByteCandidateGuard, leaveSourceByteCandidateGuard, markSourceByteCandidateGeneric";
  // Separate lexical scope prevents the reviewed intrinsic names colliding
  // with the product's own captured intrinsics. Exactly one canonical module.
  glyph += `\nconst { ${exposed} } = (() => {\n${runtimeSource.replace(/^export /gmu, "")}\nreturn Object.freeze({ ${exposed} });\n})();\nexport { createClosedSourceAccounting, readSourceByteCandidateMetrics };\n`;
  let observed = once(
    sources[OBSERVED],
    "  createGlyphInkDocument,",
    "  createGlyphInkDocument,\n  createClosedSourceAccounting,",
  );
  observed = once(
    observed,
    '        let sourceChecks = 0;\n        const step = () => {\n          if (++sourceChecks > 8_000_000) throw new Error("PDF_INK_GEOMETRY_LIMIT");\n        };\n        reserveSource(128);\n        const sourceFontAccounting = Object.freeze({ visit: step, reserve: reserveSource });',
    "        reserveSource(512);\n        const sourceFontAccounting = createClosedSourceAccounting(reserveSource);\n        const step = sourceFontAccounting.visit;",
  );
  const prepared = new Map([
    [resolve(root, GLYPH), glyph],
    [resolve(root, OBSERVED), observed],
  ]);
  const applied = new Set();
  return {
    name: "local-source-font-byte-unit8-candidate",
    enforce: "pre",
    runtimeSource,
    configResolved(config) {
      if (enabled && config.server.hmr !== false)
        throw Error("SOURCE_BYTE_CANDIDATE_HMR_NOT_DISABLED");
    },
    assertApplied() {
      if (enabled && applied.size !== 2) throw Error("SOURCE_BYTE_CANDIDATE_INCOMPLETE");
    },
    transform(source, id) {
      if (!enabled) return;
      const bare = id.split("?")[0];
      if (!prepared.has(bare)) return;
      if (id !== bare) throw Error("SOURCE_BYTE_CANDIDATE_MODULE_ID");
      const relative = bare === resolve(root, GLYPH) ? GLYPH : OBSERVED;
      if (hash(source) !== HASHES[relative]) throw Error("SOURCE_BYTE_CANDIDATE_SOURCE_MISMATCH");
      applied.add(bare);
      return { code: prepared.get(bare), map: null };
    },
  };
}
