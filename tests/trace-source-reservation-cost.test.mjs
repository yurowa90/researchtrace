// GREEN public cost premises from pinned, unmodified source functions.
// Projection A is arithmetic only: no candidate, parser, native or safety proof.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const GLYPH = "lib/trace/record-extract/glyph-ink-observer.ts";
const READER = "lib/trace/record-extract/observed-read.ts";
const PINS = {
  [GLYPH]: "b6f02ae4d72399123338c3a5b34a1dda9e66eafc9203fc01922775aca0a9fe64",
  [READER]: "20f18592b3be1d261a2bbf7e9ea61c6513af2b380bb2a0fe37af605997b9a8aa",
};
const sources = Object.fromEntries(
  await Promise.all(
    Object.keys(PINS).map(async (path) => [path, await readFile(resolve(ROOT, path), "utf8")]),
  ),
);
const B = 64n * 2n ** 20n;
function one(rows) {
  assert.equal(rows.length, 1, "SOURCE_RESERVATION_COST_AST_ANCHOR_CHANGED");
  return rows[0];
}
function nodes(root, predicate) {
  const found = [];
  (function walk(node) {
    if (predicate(node)) found.push(node);
    ts.forEachChild(node, walk);
  })(root);
  return found;
}
function parse(path, source = sources[path]) {
  if (createHash("sha256").update(source).digest("hex") !== PINS[path])
    throw Error("SOURCE_RESERVATION_COST_SOURCE_DRIFT");
  const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  assert.equal(ast.parseDiagnostics.length, 0);
  return ast;
}
function js(source) {
  const result = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
    reportDiagnostics: true,
  });
  assert.equal(result.diagnostics.length, 0);
  return result.outputText;
}
const glyphAst = parse(GLYPH),
  readerAst = parse(READER);
const sameNode = one(
  glyphAst.statements.filter(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === "same",
  ),
);
const rejectNode = one(
  glyphAst.statements.filter(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === "reject",
  ),
);
const errorNode = one(
  nodes(
    glyphAst,
    (node) =>
      ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === "ERROR",
  ),
);
const sameJS = js(
  `const ${errorNode.getText(glyphAst)};\n${rejectNode.getText(glyphAst)}\n${sameNode.getText(glyphAst)}\nglobalThis.compare = same;`,
);
const reserveNode = one(
  nodes(
    readerAst,
    (node) =>
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "reserveSource",
  ),
);
const bytesNode = one(
  nodes(
    readerAst,
    (node) =>
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "sourceMetadataBytes",
  ),
);
assert.ok(ts.isArrowFunction(reserveNode.initializer));
assert.equal(bytesNode.initializer.getText(readerAst), "0");
assert.equal(
  reserveNode.parent.parent.parent,
  bytesNode.parent.parent.parent,
  "RESERVATION_COUNTER_AND_CLOSURE_HAVE_SAME_LEXICAL_BLOCK",
);
const reserveJS = js(`globalThis.makeDocumentReserve = () => {
  ${bytesNode.parent.parent.getText(readerAst)}
  ${reserveNode.parent.parent.getText(readerAst)}
  return { reserve: reserveSource, count: () => sourceMetadataBytes };
};`);

function makeDocumentReserve() {
  const scope = {};
  runInNewContext(reserveJS, scope);
  return scope.makeDocumentReserve();
}
function compareHarness() {
  const metrics = {
    visits: 0n,
    reserved: 0n,
    keys: 0,
    descriptors: 0,
    firstReserve: null,
    keysAfterReservation: false,
  };
  const scope = {
    Object: {
      is: Object.is,
      hasOwn: Object.hasOwn,
      keys(value) {
        metrics.keys++;
        metrics.keysAfterReservation = metrics.firstReserve !== null;
        return Object.keys(value);
      },
      getOwnPropertyDescriptor(value, key) {
        metrics.descriptors++;
        return Object.getOwnPropertyDescriptor(value, key);
      },
    },
  };
  runInNewContext(sameJS, scope);
  const accounting = {
    visit() {
      metrics.visits++;
    },
    reserve(bytes) {
      assert.ok(Number.isSafeInteger(bytes) && bytes >= 0);
      metrics.reserved += BigInt(bytes);
      metrics.firstReserve ??= bytes;
    },
  };
  return { same: scope.compare, metrics, accounting };
}
function pair(keys, reverseSource = false) {
  const values = new Map(keys.map((key, index) => [key, index + 1]));
  const build = (order) => {
    const result = Object.create(null);
    for (const key of order)
      Object.defineProperty(result, key, {
        value: values.get(key),
        enumerable: true,
        configurable: true,
        writable: true,
      });
    return result;
  };
  return [build(reverseSource ? [...keys].reverse() : keys), build(keys)];
}
function capture(action) {
  try {
    return { threw: false, value: action() };
  } catch (error) {
    return { threw: true, error };
  }
}
function assertLimit(action) {
  const result = capture(action);
  assert.equal(result.threw, true);
  assert.equal(result.error?.constructor.name, "Error");
  assert.equal(result.error.message, "PDF_INK_GEOMETRY_LIMIT");
  return result.error;
}

test("source extraction fails closed on either raw source drift", () => {
  for (const path of [GLYPH, READER])
    assert.throws(() => parse(path, sources[path] + "\n"), {
      message: "SOURCE_RESERVATION_COST_SOURCE_DRIFT",
    });
});

for (const k of [0, 1, 9, 2048])
  test(`raw same plain number properties K=${k}: exact independent cost`, () => {
    const keys = Array.from({ length: k }, (_, index) => `k${index}`);
    const [source, owned] = pair(keys),
      { same, metrics, accounting } = compareHarness();
    assert.equal(Object.getPrototypeOf(source), null);
    assert.equal(Object.getPrototypeOf(owned), null);
    assert.notEqual(source, owned);
    assert.equal(same(source, owned, accounting), true);
    const K = BigInt(k);
    assert.equal(metrics.reserved, 64n + 136n * K);
    assert.equal(metrics.visits, 1n + 4n * K);
    assert.equal(metrics.keys, 1);
    assert.equal(metrics.descriptors, 2 * k);
    assert.equal(metrics.firstReserve, Number(64n + 8n * K));
    assert.equal(metrics.keysAfterReservation, true);
  });

test("same cost survives reversed insertion and special integer/string/null-prototype keys", () => {
  const keys = [
    "9",
    "2",
    "01",
    "-0",
    "__proto__",
    "constructor",
    "toString",
    "",
    "가상",
    "4294967294",
    "4294967295",
  ];
  const [source, owned] = pair(keys, true),
    { same, metrics, accounting } = compareHarness();
  assert.notDeepEqual(Object.keys(source), Object.keys(owned));
  assert.equal(same(source, owned, accounting), true);
  const K = BigInt(keys.length);
  assert.equal(metrics.reserved, 64n + 136n * K);
  assert.equal(metrics.visits, 1n + 4n * K);
  assert.equal(metrics.keys, 1);
  assert.equal(metrics.descriptors, 2 * keys.length);
});

test("raw document reserve reaches exact 64MiB numerically; failed calls do not mutate or poison it", () => {
  const document = makeDocumentReserve();
  for (const [amount, count] of [
    [B - 1n, B - 1n],
    [1n, B],
    [0n, B],
  ]) {
    assert.equal(document.reserve(Number(amount)), undefined);
    assert.equal(BigInt(document.count()), count);
  }
  const first = assertLimit(() => document.reserve(1));
  assert.equal(BigInt(document.count()), B);
  assert.equal(document.reserve(0), undefined);
  const second = assertLimit(() => document.reserve(1));
  assert.notEqual(first, second, "ORIGINAL_ERROR_CREATION_REMAINS_PER_FAILURE");
  assert.equal(BigInt(document.count()), B);
  const retry = makeDocumentReserve();
  assertLimit(() => retry.reserve(Number(B + 1n)));
  assert.equal(retry.count(), 0);
  retry.reserve(1);
  assert.equal(retry.count(), 1);
});

test("raw reserve rejects invalid or over-cap sizes without coercion or metadata mutation", () => {
  let coerced = 0;
  const invalid = [
    -1,
    0.5,
    NaN,
    Infinity,
    -Infinity,
    Number.MAX_SAFE_INTEGER,
    2 ** 53,
    undefined,
    null,
    true,
    "1",
    1n,
    Symbol("public-size"),
    {
      valueOf() {
        coerced++;
        return 1;
      },
    },
  ];
  for (const value of invalid) {
    const document = makeDocumentReserve();
    document.reserve(7);
    assertLimit(() => document.reserve(value));
    assert.equal(document.count(), 7);
    document.reserve(1);
    assert.equal(document.count(), 8);
  }
  assert.equal(coerced, 0);
  const zero = makeDocumentReserve();
  zero.reserve(-0);
  assert.equal(zero.count(), 0);
});

test("repeated raw calls agree with BigInt sums; projection A removes only key-array reservation arithmetically", (t) => {
  const rows = [];
  for (const k of [0, 1, 9, 2048]) {
    const K = BigInt(k),
      rawPerCall = 64n + 136n * K,
      removedPerCall = 64n + 8n * K;
    const [source, owned] = pair(Array.from({ length: k }, (_, i) => `p${i}`));
    const { same, metrics, accounting } = compareHarness();
    for (let repeat = 0; repeat < 8; repeat++) assert.equal(same(source, owned, accounting), true);
    assert.equal(metrics.reserved, 8n * rawPerCall);
    assert.equal(metrics.visits, 8n * (1n + 4n * K));
    for (const q of [0n, 1n, 8n, 37n]) {
      const raw = q * rawPerCall,
        removed = q * removedPerCall;
      const projected = q * (2n * K * 64n);
      assert.equal(raw - removed, projected);
      assert.ok(projected >= 0n && projected <= raw);
    }
    rows.push({
      keys: k,
      declaredRepeats: 8,
      rawBytes: String(8n * rawPerCall),
      arithmeticProjectionABytes: String(8n * 128n * K),
    });
  }
  t.diagnostic(
    JSON.stringify({
      scope:
        "synthetic repetitions, not observed glyph/query frequency; no A implementation or safety/effectiveness claim",
      rows,
    }),
  );
});

test("source getter: accounted path inspects and refuses descriptor; unaccounted path reads once", () => {
  for (const accounted of [true, false]) {
    let gets = 0;
    const source = Object.create(null),
      owned = Object.create(null);
    Object.defineProperty(source, "n", {
      enumerable: true,
      get() {
        gets++;
        return 7;
      },
    });
    owned.n = 7;
    const { same, metrics, accounting } = compareHarness();
    assert.equal(same(source, owned, accounted ? accounting : undefined), !accounted);
    assert.equal(gets, accounted ? 0 : 1);
    assert.equal(metrics.keys, accounted ? 1 : 2);
    assert.equal(metrics.descriptors, accounted ? 1 : 0);
    assert.equal(metrics.visits, accounted ? 3n : 0n);
    assert.equal(metrics.reserved, accounted ? 136n : 0n);
  }
});

test("raw same propagates reserve sentinel and undefined before allocating Object.keys", () => {
  for (const needle of [Object.freeze({ public: "reservation-sentinel" }), undefined]) {
    const [source, owned] = pair(["n"]),
      { same, metrics, accounting } = compareHarness();
    accounting.reserve = () => {
      throw needle;
    };
    const result = capture(() => same(source, owned, accounting));
    assert.equal(result.threw, true);
    assert.equal(Object.is(result.error, needle), true);
    assert.equal(metrics.visits, 2n);
    assert.equal(metrics.keys, 0);
    assert.equal(metrics.descriptors, 0);
  }
});
