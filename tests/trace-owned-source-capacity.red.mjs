// Manual P1/P3 cost RED, excluded from the default *.test.mjs GREEN suite.
// Public synthetic graph only: no PDF, native/query-frequency or authority proof.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const GLYPHS = 7680,
  COMPARISONS = 8,
  BYTE_CAP = 64n * 2n ** 20n,
  VISIT_CAP = 8_000_000;
const GLYPH_KEYS = Object.freeze([
  "originalCharCode",
  "fontChar",
  "unicode",
  "accent",
  "width",
  "vmetric",
  "operatorListId",
  "isSpace",
  "isInFont",
]);
const FILES = {
  bridge: [
    "two-pass-pixel-bridge.ts",
    "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8",
  ],
  glyph: [
    "glyph-ink-observer.ts",
    "b6f02ae4d72399123338c3a5b34a1dda9e66eafc9203fc01922775aca0a9fe64",
  ],
  reader: ["observed-read.ts", "20f18592b3be1d261a2bbf7e9ea61c6513af2b380bb2a0fe37af605997b9a8aa"],
};
const asts = Object.fromEntries(
  await Promise.all(
    Object.entries(FILES).map(async ([key, [file, pin]]) => {
      const code = await readFile(
        new URL("../lib/trace/record-extract/" + file, import.meta.url),
        "utf8",
      );
      assert.equal(createHash("sha256").update(code).digest("hex"), pin, "RAW_SOURCE_PIN_REQUIRED");
      const ast = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
      assert.equal(ast.parseDiagnostics.length, 0);
      return [key, ast];
    }),
  ),
);
function one(rows) {
  assert.equal(rows.length, 1, "UNIQUE_RAW_AST_ANCHOR_REQUIRED");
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
function declaration(ast, name) {
  return one(
    nodes(
      ast,
      (node) =>
        ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name,
    ),
  );
}
function fn(ast, name) {
  return one(
    ast.statements.filter((node) => ts.isFunctionDeclaration(node) && node.name?.text === name),
  ).getText(ast);
}
function compile(code) {
  const result = ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
    reportDiagnostics: true,
  });
  assert.equal(result.diagnostics.length, 0);
  return result.outputText;
}
const bridgeConstants = declaration(asts.bridge, "ERROR").parent.parent.getText(asts.bridge);
const producerJS = compile(
  bridgeConstants +
    "\n" +
    fn(asts.bridge, "reject") +
    "\n" +
    fn(asts.bridge, "owned") +
    "\nglobalThis.copyOwned=owned;",
);
const sameSource = fn(asts.glyph, "same"),
  snapshotSource = fn(asts.glyph, "snapshot");
const observerJS = compile(`const ${declaration(asts.glyph, "ERROR").getText(asts.glyph)};
${fn(asts.glyph, "reject")}
${snapshotSource}
${sameSource}
globalThis.snapshotOwned=snapshot;
// The extracted same body above is unchanged. This nonthrowing boundary observer
// also sees recursive calls; it supplies aggregate leaf/type counts only.
const originalSame=same;
same=function(source,owned,accounting){globalThis.enterSame(source,owned);return originalSame(source,owned,accounting);};
globalThis.compare=same;`);
const reserveNode = declaration(asts.reader, "reserveSource"),
  bytesNode = declaration(asts.reader, "sourceMetadataBytes"),
  stepNode = one(
    nodes(
      asts.reader,
      (node) =>
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text === "step" &&
        node.initializer?.getText(asts.reader).includes("sourceChecks"),
    ),
  ),
  checksNode = declaration(asts.reader, "sourceChecks");
assert.equal(reserveNode.parent.parent.parent, bytesNode.parent.parent.parent);
assert.equal(stepNode.parent.parent.parent, checksNode.parent.parent.parent);
assert.equal(bytesNode.initializer.getText(asts.reader), "0");
assert.equal(checksNode.initializer.getText(asts.reader), "0");
const budgetJS = compile(`globalThis.makeBudget=()=>{
${bytesNode.parent.parent.getText(asts.reader)}
${reserveNode.parent.parent.getText(asts.reader)}
${checksNode.parent.parent.getText(asts.reader)}
${stepNode.parent.parent.getText(asts.reader)}
return {reserve:reserveSource,visit:step,bytes:()=>sourceMetadataBytes,visits:()=>sourceChecks};};`);

function experiment() {
  const glyphs = Array.from({ length: GLYPHS }, (_, i) => ({
    originalCharCode: 1000 + i,
    fontChar: "A",
    unicode: "A",
    accent: null,
    width: 500,
    vmetric: undefined,
    operatorListId: undefined,
    isSpace: false,
    isInFont: true,
  }));
  assert.equal(new Set(glyphs).size, GLYPHS);
  for (const glyph of glyphs) assert.deepEqual(Object.keys(glyph), GLYPH_KEYS);
  // One synthetic showText-shaped row, no claim of a rendered/admissible page.
  const input = { fnArray: [44], argsArray: [[glyphs]] },
    producer = {};
  runInNewContext(producerJS, producer);
  const source = producer.copyOwned(input);
  const metrics = {
    entries: 0,
    arrays: 0,
    objects: 0,
    stringLeaves: 0,
    numberLeaves: 0,
    booleanLeaves: 0,
    nullLeaves: 0,
    undefinedLeaves: 0,
    keys: 0,
    descriptors: 0,
  };
  let measuring = false;
  const scope = {
    Object: {
      create: Object.create,
      is: Object.is,
      hasOwn: Object.hasOwn,
      keys(value) {
        if (measuring) metrics.keys++;
        return Object.keys(value);
      },
      getOwnPropertyDescriptor(value, key) {
        if (measuring) metrics.descriptors++;
        return Object.getOwnPropertyDescriptor(value, key);
      },
    },
    enterSame(_source, owned) {
      if (!measuring) return;
      metrics.entries++;
      if (owned === null) metrics.nullLeaves++;
      else if (Array.isArray(owned)) metrics.arrays++;
      else if (typeof owned === "object") metrics.objects++;
      else if (typeof owned === "string") metrics.stringLeaves++;
      else if (typeof owned === "number") metrics.numberLeaves++;
      else if (typeof owned === "boolean") metrics.booleanLeaves++;
      else if (owned === undefined) metrics.undefinedLeaves++;
      else assert.fail("UNDECLARED_SYNTHETIC_LEAF");
    },
  };
  runInNewContext(observerJS, scope);
  const owned = scope.snapshotOwned(source),
    budgetScope = {};
  runInNewContext(budgetJS, budgetScope);
  const budget = budgetScope.makeBudget();
  assert.equal(budget.bytes(), 0);
  assert.equal(budget.visits(), 0);
  assert.notEqual(source, input);
  assert.notEqual(owned, source);
  assert.equal(Object.isFrozen(source), true);
  assert.equal(Object.getPrototypeOf(owned), null);
  const sourceGlyphs = source.argsArray[0][0],
    ownedGlyphs = owned.argsArray[0][0];
  assert.equal(new Set(sourceGlyphs).size, GLYPHS);
  assert.equal(new Set(ownedGlyphs).size, GLYPHS);
  for (let i = 0; i < GLYPHS; i++) {
    assert.notEqual(sourceGlyphs[i], glyphs[i]);
    assert.notEqual(ownedGlyphs[i], sourceGlyphs[i]);
    assert.equal(Object.isFrozen(sourceGlyphs[i]), true);
    assert.equal(Object.getPrototypeOf(ownedGlyphs[i]), null);
    assert.deepEqual(Object.keys(sourceGlyphs[i]), GLYPH_KEYS);
    assert.deepEqual(Object.keys(ownedGlyphs[i]), GLYPH_KEYS);
    for (const key of GLYPH_KEYS)
      assert.equal(Object.is(sourceGlyphs[i][key], ownedGlyphs[i][key]), true);
  }
  const perPass = {
    bytes: 336n + 1288n * BigInt(GLYPHS),
    visits: 15n + 40n * BigInt(GLYPHS),
    entries: 6 + 10 * GLYPHS,
    arrays: 4,
    objects: GLYPHS + 1,
    stringLeaves: 2 * GLYPHS,
    numberLeaves: 2 * GLYPHS + 1,
    booleanLeaves: 2 * GLYPHS,
    nullLeaves: GLYPHS,
    undefinedLeaves: 2 * GLYPHS,
    keys: GLYPHS + 1,
    descriptors: 18 * GLYPHS + 4,
  };
  let firstFailure,
    attempted = 0,
    completed = 0,
    reserveAttempts = 0;
  const completedLedger = [];
  const accounting = {
    visit() {
      try {
        budget.visit();
      } catch (error) {
        firstFailure ??= {
          origin: "step",
          error,
          before: budget.visits() - 1,
          after: budget.visits(),
        };
        throw error;
      }
    },
    reserve(bytes) {
      reserveAttempts++;
      const before = budget.bytes();
      try {
        budget.reserve(bytes);
      } catch (error) {
        firstFailure ??= {
          origin: "reserveSource",
          error,
          bytes,
          before,
          after: budget.bytes(),
          visits: budget.visits(),
          comparison: attempted,
        };
        throw error;
      }
    },
  };
  measuring = true;
  let caught;
  for (let pass = 1; pass <= COMPARISONS; pass++) {
    attempted = pass;
    try {
      assert.equal(scope.compare(source, owned, accounting), true);
    } catch (error) {
      caught = error;
      break;
    }
    completed++;
    assert.equal(BigInt(budget.bytes()), perPass.bytes * BigInt(pass));
    assert.equal(BigInt(budget.visits()), perPass.visits * BigInt(pass));
    for (const key of Object.keys(metrics))
      assert.equal(metrics[key], perPass[key] * pass, "EXACT_FULL_PASS_" + key);
    completedLedger.push({ pass, bytes: budget.bytes(), visits: budget.visits() });
  }
  measuring = false;
  return {
    perPass,
    metrics,
    attempted,
    completed,
    reserveAttempts,
    completedLedger,
    bytes: budget.bytes(),
    visits: budget.visits(),
    firstFailure,
    caught,
    allComplete: completed === COMPARISONS,
  };
}
function control(result) {
  const glyphLowerBound = 1288n * BigInt(GLYPHS) * BigInt(COMPARISONS);
  assert.equal(glyphLowerBound, 79_134_720n);
  assert.ok(glyphLowerBound > BYTE_CAP);
  assert.ok(
    result.perPass.visits * BigInt(COMPARISONS) < BigInt(VISIT_CAP),
    "FULL_DECLARED_COMPARISONS_FIT_VISIT_CAP",
  );
  const completeBeforeCap = Number(BYTE_CAP / result.perPass.bytes);
  assert.equal(completeBeforeCap, 6);
  assert.equal(result.completed, completeBeforeCap);
  assert.equal(result.attempted, completeBeforeCap + 1);
  assert.equal(result.firstFailure?.origin, "reserveSource");
  assert.equal(result.firstFailure.comparison, 7);
  assert.equal(result.firstFailure.error, result.caught, "ORIGINAL_FIRST_ERROR_IDENTITY");
  assert.equal(result.caught?.message, "PDF_INK_GEOMETRY_LIMIT");
  assert.equal(result.firstFailure.bytes, 64, "GENUINE_RAW_DESCRIPTOR_RESERVATION");
  assert.equal(
    result.firstFailure.before,
    result.firstFailure.after,
    "FAILED_RESERVATION_DOES_NOT_MUTATE_COUNTER",
  );
  assert.ok(BigInt(result.bytes) <= BYTE_CAP && BigInt(result.bytes + 64) > BYTE_CAP);
  assert.ok(result.visits < VISIT_CAP, "RESERVATION_FAILS_BEFORE_ORIGINAL_VISIT_CAP");
}
function summary(result) {
  return {
    scope: "producer-shaped synthetic graph only; not PDF/native/query evidence",
    constants: {
      glyphs: GLYPHS,
      comparisons: COMPARISONS,
      keys: GLYPH_KEYS,
      byteCap: String(BYTE_CAP),
      visitCap: VISIT_CAP,
    },
    glyphOnlyReservationLowerBound: "79134720",
    fullPassBytes: String(result.perPass.bytes),
    fullPassVisits: String(result.perPass.visits),
    attempted: result.attempted,
    completed: result.completed,
    bytes: result.bytes,
    visits: result.visits,
    metrics: result.metrics,
    completedLedger: result.completedLedger,
    firstFailure: result.firstFailure
      ? {
          origin: result.firstFailure.origin,
          bytes: result.firstFailure.bytes,
          before: result.firstFailure.before,
          after: result.firstFailure.after,
          comparison: result.firstFailure.comparison,
          error: result.firstFailure.error.message,
        }
      : null,
  };
}

test("P1/P3 baseline control: genuine raw source reservation fails on comparison seven before visits cap", (t) => {
  const result = experiment();
  control(result);
  t.diagnostic(JSON.stringify(summary(result)));
});
test("R1-cost-only intended RED: all eight declared graph comparisons must complete", (t) => {
  const result = experiment();
  control(result);
  t.diagnostic(JSON.stringify(summary(result)));
  assert.equal(
    result.allComplete,
    true,
    "INTENDED_RAW_SOURCE_CAPACITY_RED_NOT_NATIVE_OR_FULL_PARSER",
  );
});
