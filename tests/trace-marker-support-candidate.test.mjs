// Public B5 candidate pretests only. Missing API/helper is premise RED, not a
// product behavior RED. Existing RP0/RP4/RP5 tests retain their wider contracts.
// This file neither renders PDFs nor certifies source ownership/marker admission.
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { createHash } from "node:crypto";
import { readFile, mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import {
  createPixelRegionBudget,
  createPixelRegionIndex,
  disposePixelRegionBudget,
  getPixelRegionStats,
} from "../lib/trace/record-extract/pixel-region-index.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const bridgeRelative = "lib/trace/record-extract/two-pass-pixel-bridge.ts";
const readerRelative = "lib/trace/record-extract/observed-read.ts";
const bridgeId = resolve(root, bridgeRelative);
const bridge = await readFile(bridgeId, "utf8");
const reader = await readFile(resolve(root, readerRelative), "utf8");
const bridgeSha = "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8";
const readerSha = "20f18592b3be1d261a2bbf7e9ea61c6513af2b380bb2a0fe37af605997b9a8aa";
const hash = (text) => createHash("sha256").update(text).digest("hex");
const codeOf = (result) => (typeof result === "string" ? result : result?.code);
const candidatePath = resolve(root, "scripts/p8-marker-support-candidate.mjs");
let api = {},
  modulePresent = true;
try {
  await readFile(candidatePath, "utf8");
} catch (error) {
  // Absence alone becomes an explicit failing API assertion below. Other
  // import/runtime errors remain errors and cannot become skips or a fallback.
  if (error.code !== "ENOENT") throw error;
  modulePresent = false;
}
if (modulePresent) api = await import("../scripts/p8-marker-support-candidate.mjs");
function needApi() {
  assert.equal(
    typeof api.createMarkerSupportCandidate,
    "function",
    "API_ABSENT: createMarkerSupportCandidate",
  );
  assert.equal(hash(bridge), bridgeSha, "RAW_BRIDGE_PIN");
  assert.equal(hash(reader), readerSha, "RAW_READER_PIN");
}
async function plugin(options = {}) {
  needApi();
  const result = await api.createMarkerSupportCandidate({ root, ...options });
  assert.equal(result.enforce, "pre");
  assert.equal(typeof result.transform, "function");
  return result;
}
function declarations(code) {
  const file = ts.createSourceFile("candidate-bridge.ts", code, ts.ScriptTarget.Latest, true);
  assert.equal(file.parseDiagnostics.length, 0, "VALID_TRANSFORMED_TYPESCRIPT");
  const matches = [];
  const walk = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === "markerSupportQueryRect")
      matches.push(node);
    ts.forEachChild(node, walk);
  };
  walk(file);
  return { file, matches };
}
async function extracted() {
  assert.equal(declarations(bridge).matches.length, 0, "NO_RAW_HELPER_NAME_COLLISION");
  const p = await plugin({ enabled: true });
  const code = codeOf(await p.transform(bridge, bridgeId));
  assert.equal(typeof code, "string", "ENABLED_BRIDGE_TRANSFORM_REQUIRED");
  const { file, matches } = declarations(code);
  assert.equal(matches.length, 1, "HELPER_ABSENT_OR_AMBIGUOUS: markerSupportQueryRect");
  const fn = matches[0];
  assert.equal(fn.parameters.length, 3, "PRIVATE_HELPER_TILE_WIDTH_HEIGHT");
  assert.equal(fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false, false);
  const javascript = ts.transpileModule(`(${fn.getText(file)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  return vm.runInNewContext(javascript, Object.create(null), { timeout: 1000 });
}

// Exact IEEE-754 dyadic arithmetic; no product arithmetic or returned query is
// used to choose expected contacts. Denominators are positive powers of two.
function dyadic(value) {
  assert.equal(Number.isFinite(value), true);
  const data = new DataView(new ArrayBuffer(8));
  data.setFloat64(0, value, false);
  const bits = data.getBigUint64(0, false),
    exponent = Number((bits >> 52n) & 2047n);
  let n = bits & ((1n << 52n) - 1n);
  if (exponent) n |= 1n << 52n;
  if (bits >> 63n) n = -n;
  const power = exponent ? exponent - 1023 - 52 : -1074;
  return power >= 0 ? { n: n << BigInt(power), d: 1n } : { n, d: 1n << BigInt(-power) };
}
const add = (a, b) => ({ n: a.n * b.d + b.n * a.d, d: a.d * b.d });
const multiply = (a, k) => ({ n: a.n * BigInt(k), d: a.d });
const floor = (a) => {
  assert.ok(a.n >= 0n);
  return a.n / a.d;
};
const ceil = (a) => {
  assert.ok(a.n >= 0n);
  return (a.n + a.d - 1n) / a.d;
};
const abs = (n) => (n < 0n ? -n : n);
function assertErrorBelowOne(rounded, exact) {
  const q = dyadic(rounded);
  const errorNumerator = abs(q.n * exact.d - exact.n * q.d);
  assert.ok(errorNumerator < q.d * exact.d, "SOURCE_ARITHMETIC_ERROR_STRICTLY_BELOW_ONE_PIXEL");
  // For edges in [0,1], scale <=4096, addition and multiplication each need
  // less than epsilon*4096 of outward error. This deliberately loose bound is
  // independent of any candidate result, and itself strictly below one pixel.
  const bound = multiply(dyadic(Number.EPSILON), 8192);
  assert.ok(bound.n < bound.d);
  assert.ok(errorNumerator * bound.d <= bound.n * q.d * exact.d, "DYADIC_ERROR_BOUND");
}
function exactContacts(tile, width, height) {
  const [x, y, w, h] = tile.map(dyadic);
  const left = multiply(x, width),
    top = multiply(y, height);
  const right = multiply(add(x, w), width),
    bottom = multiply(add(y, h), height);
  for (const [rounded, exact] of [
    [tile[0] * width, left],
    [tile[1] * height, top],
    [(tile[0] + tile[2]) * width, right],
    [(tile[1] + tile[3]) * height, bottom],
  ])
    assertErrorBelowOne(rounded, exact);
  return [
    Number(ceil(left) - 1n),
    Number(ceil(top) - 1n),
    Number(floor(right)),
    Number(floor(bottom)),
  ];
}
function adjacent(value, direction) {
  const data = new DataView(new ArrayBuffer(8));
  data.setFloat64(0, value, false);
  data.setBigUint64(0, data.getBigUint64(0, false) + BigInt(direction), false);
  return data.getFloat64(0, false);
}

test("B7 support candidate API absence is premise RED", () => needApi());

test("B5 source pins and exact dyadic oracle are independent of candidate availability", () => {
  assert.equal(hash(bridge), bridgeSha);
  assert.equal(hash(reader), readerSha);
  const exact = multiply(add(dyadic(0.25), dyadic(0.5)), 8);
  assert.equal(floor(exact), 6n);
  assert.equal(ceil(exact), 6n);
  assert.deepEqual(exactContacts([0.24, 0.485, 0.28, 0.045], 750, 1050), [179, 509, 390, 556]);
});

test("B7 default-off and explicit-off leave both changed raw inputs unapplied", async () => {
  for (const options of [{}, { enabled: false }]) {
    const p = await plugin(options);
    assert.equal(codeOf(await p.transform(bridge + "\n", bridgeId)), undefined);
    assert.equal(
      codeOf(await p.transform(reader + "\n", resolve(root, readerRelative))),
      undefined,
    );
  }
});

test("B7 startup checks both raw source pins without touching production files", async () => {
  needApi();
  for (const changed of [null, bridgeRelative, readerRelative]) {
    const temporary = await mkdtemp(resolve(tmpdir(), "public-support-pin-"));
    try {
      await mkdir(resolve(temporary, "lib/trace/record-extract"), { recursive: true });
      await writeFile(
        resolve(temporary, bridgeRelative),
        bridge + (changed === bridgeRelative ? "\n" : ""),
      );
      await writeFile(
        resolve(temporary, readerRelative),
        reader + (changed === readerRelative ? "\n" : ""),
      );
      if (changed === null) {
        const control = await api.createMarkerSupportCandidate({ root: temporary, enabled: true });
        assert.equal(typeof control.transform, "function", "VALID_TWO_SOURCE_TEMP_ROOT_CONTROL");
      } else
        await assert.rejects(() =>
          api.createMarkerSupportCandidate({ root: temporary, enabled: true }),
        );
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }
  assert.equal(await readFile(bridgeId, "utf8"), bridge);
  assert.equal(await readFile(resolve(root, readerRelative), "utf8"), reader);
});

test("B5 private helper is extracted from the enabled transformed canonical bridge", async () => {
  assert.equal(typeof (await extracted()), "function");
  const p = await plugin({ enabled: true });
  await assert.rejects(async () => p.transform(bridge + "\n", bridgeId));
});

test("B5 frozen H0 query matches the predeclared entire conservative alpha envelope", async () => {
  const fn = await extracted(),
    tile = [0.24, 0.485, 0.52 - 0.24, 0.53 - 0.485];
  const before = [...tile],
    q = fn(tile, 750, 1050);
  assert.deepEqual(Array.from(q), [179, 508, 212, 50]);
  assert.deepEqual([q[0], q[1], q[0] + q[2], q[1] + q[3]], [179, 508, 391, 558]);
  assert.deepEqual(tile, before, "INPUT_TILE_UNCHANGED");
});

test("B5 dyadic source oracle covers integer, fractional and adjacent-binary64 contacts", async () => {
  const fn = await extracted();
  let cases = 0;
  for (const [width, height] of [
    [8, 8],
    [17, 31],
    [750, 1050],
    [4096, 1953],
    [1953, 4096],
  ]) {
    for (const x of [0.125, adjacent(0.24, -1), 0.24, adjacent(0.24, 1), 0.5]) {
      for (const y of [0.125, adjacent(0.485, -1), 0.485, adjacent(0.485, 1)]) {
        for (const w of [0.125, adjacent(0.28, -1), 0.28, adjacent(0.28, 1)]) {
          const tile = [x, y, w, 0.125],
            expected = exactContacts(tile, width, height);
          const outside =
            expected[0] < 0 || expected[1] < 0 || expected[2] >= width || expected[3] >= height;
          const q = fn(tile, width, height);
          assert.equal(outside, false, "DECLARED_CASES_HAVE_INTERIOR_CONTACT_DOMAINS");
          assert.notEqual(q, null, "DECLARED_INTERIOR_QUERY_REQUIRED");
          assert.equal(q.length, 4);
          assert.ok(Array.from(q).every(Number.isSafeInteger));
          const got = [q[0], q[1], q[0] + q[2] - 1, q[1] + q[3] - 1];
          assert.ok(
            q[2] > 0 && q[3] > 0 && got[0] >= 0 && got[1] >= 0 && got[2] < width && got[3] < height,
          );
          assert.ok(
            got[0] <= expected[0] &&
              got[1] <= expected[1] &&
              got[2] >= expected[2] &&
              got[3] >= expected[3],
            "ALL_EXACT_CLOSED_CONTACTS_INCLUDED",
          );
          assert.ok(
            expected[0] - got[0] <= 1 &&
              expected[1] - got[1] <= 1 &&
              got[2] - expected[2] <= 1 &&
              got[3] - expected[3] <= 1,
            "FIXED_CONSERVATIVE_EXPANSION_NO_ARBITRARY_REGION",
          );
          cases++;
        }
      }
    }
  }
  assert.equal(cases, 400, "ALL_DECLARED_INTERIOR_QUERIES_ASSESSED");
});

test("B5 invalid domains and outside-page expansion return null without clamping", async () => {
  const fn = await extracted(),
    good = [0.25, 0.25, 0.25, 0.25];
  for (const [width, height] of [
    [0, 8],
    [-1, 8],
    [8.5, 8],
    [8, 7.5],
    [4097, 8],
    [8, 4097],
    [4096, 4096],
    [NaN, 8],
    [8, Infinity],
  ])
    assert.equal(fn(good, width, height), null);
  for (const tile of [
    null,
    [],
    [0.1, 0.1, 0.1],
    [0.1, 0.1, 0.1, 0.1, 0],
    [NaN, 0.1, 0.1, 0.1],
    [0.1, Infinity, 0.1, 0.1],
    [-0.1, 0.1, 0.1, 0.1],
    [0.1, 0.1, 0, 0.1],
    [0.1, 0.1, 0.1, -1],
    [0.9, 0.1, 0.2, 0.1],
    [0.5, 0.1, Number.MIN_VALUE, 0.1],
    [0, 0.25, 0.25, 0.25],
    [0.25, 0, 0.25, 0.25],
    [0.75, 0.25, 0.25, 0.25],
    [0.25, 0.75, 0.25, 0.25],
  ])
    assert.equal(fn(tile, 8, 8), null);
});

test("B5 candidate query feeds the actual index with support/clipped source IDs", async () => {
  const fn = await extracted(),
    q = Array.from(fn([0.24, 0.485, 0.28, 0.045], 750, 1050));
  const pixel = (x, y) => y * 750 + x;
  const budget = createPixelRegionBudget();
  let index;
  try {
    index = createPixelRegionIndex({
      width: 750,
      height: 1050,
      budget,
      paints: [
        { paintId: 7, support: [pixel(179, 509)], clipped: [] },
        { paintId: 8, support: [pixel(390, 556)], clipped: [pixel(390, 556)] },
        { paintId: 9, support: [pixel(180, 508)], clipped: [pixel(180, 508)] },
        { paintId: 10, support: [pixel(178, 509)], clipped: [pixel(178, 509)] },
      ],
    });
    const support = [],
      clipped = [];
    index.visit(q, "support", (id) => support.push(id));
    index.visit(q, "clipped", (id) => clipped.push(id));
    assert.deepEqual(support, [7, 8, 9]);
    assert.deepEqual(clipped, [8, 9]);
    assert.equal(getPixelRegionStats(budget).queries, 2);
  } finally {
    index?.dispose();
    disposePixelRegionBudget(budget);
    assert.equal(getPixelRegionStats(budget).retainedBytes, 0);
  }
});

test("S5 B7 bridge additions recover exact B4 bytes and require a positive parity witness", async () => {
  const p = await plugin({ enabled: true });
  const { createMarkerSourceProofCandidate } =
    await import("../scripts/p8-marker-source-proof-candidate.mjs");
  const b4 = await createMarkerSourceProofCandidate({ root, enabled: true });
  const b4Code = codeOf(await b4.transform(bridge, bridgeId));
  const b7Code = codeOf(await p.transform(bridge, bridgeId));
  const insertions = p.manifest?.bridgeInsertions;
  assert.ok(Array.isArray(insertions) && insertions.length > 0, "EXPLICIT_PURE_BRIDGE_INSERTIONS");
  assert.equal(new Set(insertions).size, insertions.length);
  let recovered = b7Code;
  for (const insertion of [...insertions].reverse()) {
    assert.ok(typeof insertion === "string" && insertion.length > 0);
    assert.equal(recovered.split(insertion).length, 2, "ONE_INSERTION_OCCURRENCE");
    recovered = recovered.replace(insertion, "");
  }
  assert.equal(recovered, b4Code, "REMOVAL_RECOVERS_EXACT_REUSED_B4_BYTES");
  const file = ts.createSourceFile("b7.ts", b7Code, ts.ScriptTarget.Latest, true);
  assert.equal(file.parseDiagnostics.length, 0);
  const nodes = [];
  (function walk(n) {
    nodes.push(n);
    ts.forEachChild(n, walk);
  })(file);
  const named = (n, name) => ts.isIdentifier(n) && n.text === name;
  const declaration = nodes.filter(
    (n) => ts.isVariableDeclaration(n) && named(n.name, "sourceProofParity"),
  );
  assert.equal(declaration.length, 1, "ONE_PAGE_PARITY_BINDING");
  assert.equal(declaration[0].initializer?.kind, ts.SyntaxKind.FalseKeyword);
  const sourceDeclaration = nodes.filter(
    (n) => ts.isVariableDeclaration(n) && named(n.name, "sourceTextPaints"),
  );
  assert.equal(sourceDeclaration.length, 1);
  assert.equal(
    declaration[0].parent.parent.parent,
    sourceDeclaration[0].parent.parent.parent,
    "SAME_PAGE_LEXICAL_BLOCK",
  );
  const assignments = nodes.filter(
    (n) =>
      ts.isBinaryExpression(n) &&
      n.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      named(n.left, "sourceProofParity"),
  );
  const truth = assignments.filter((n) => n.right.kind === ts.SyntaxKind.TrueKeyword);
  const reset = assignments.filter((n) => n.right.kind === ts.SyntaxKind.FalseKeyword);
  assert.equal(truth.length, 1);
  assert.equal(reset.length, 1);
  const enclosing = (n, predicate) => {
    for (let p = n.parent; p; p = p.parent) if (predicate(p)) return p;
  };
  const cleanup = enclosing(
    reset[0],
    (n) => ts.isVariableDeclaration(n) && named(n.name, "releaseStrokeBuffers"),
  );
  assert.ok(cleanup, "RESET_INSIDE_EXISTING_PAGE_CLEANUP");
  const parityGuard = enclosing(
    truth[0],
    (n) =>
      ts.isIfStatement(n) &&
      ts.isBinaryExpression(n.expression) &&
      named(n.expression.left, "pass") &&
      n.expression.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
      n.expression.right.getText(file) === "1",
  );
  assert.ok(parityGuard, "TRUE_ONLY_IN_PASS_ONE");
  const method = enclosing(
    truth[0],
    (n) => ts.isMethodDeclaration(n) && n.name.getText(file) === "getTextPaints",
  );
  assert.ok(method, "PARITY_WITNESS_IN_PROOF_PRODUCER");
  const b4If = nodes.filter(
    (n) =>
      ts.isIfStatement(n) &&
      n.parent === method.body &&
      ts.isBinaryExpression(n.expression) &&
      named(n.expression.left, "pass") &&
      n.expression.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
      n.expression.right.getText(file) === "0",
  );
  assert.equal(b4If.length, 1);
  assert.ok(b4If[0].elseStatement && ts.isBlock(b4If[0].elseStatement));
  const firstLoop = b4If[0].elseStatement.statements.find((n) => ts.isForStatement(n));
  assert.ok(
    firstLoop && truth[0].getStart(file) > firstLoop.end,
    "TRUE_AFTER_COMPLETE_B4_COMPARISON_LOOP",
  );
});
