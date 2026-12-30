import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { createOwnedSourceCandidate } from "../scripts/p8-owned-source-candidate.mjs";
import {
  createOwnedSourceMemoryObserver,
  initOwnedSourceMemoryObserver,
} from "../scripts/p8-owned-source-memory-observer.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const BRIDGE = "lib/trace/record-extract/two-pass-pixel-bridge.ts";
const PLANNER = "lib/trace/record-extract/text-composition-plan.ts";
const BRIDGE_HASHES = [
  "1ae0eb1c6b38cd034af173d76313d751e52a2c111e91362f9eba7079c2d18b38",
  "c3b40b8c510d41e9a87e822a48ad6b412ec6452705b012966c75a135bfcc6455",
];
const PLANNER_HASH = "f21324781cb0bfb04a416f78aea99bf7fc481ee028abc7e5d772dec455583771";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const rawPlanner = await readFile(resolve(root, PLANNER), "utf8");
const observed = await createOwnedSourceMemoryObserver({ root });
const observedPlanner = observed.transform(rawPlanner, resolve(root, PLANNER)).code;

// Independent byte-preservation witness: every complete original line, including
// its newline bytes, must survive in order in the result. No replacement strings
// or inverse implementation from the observer are used to recover those bytes.
function recoverOriginalLines(original, result) {
  const lines = result.split(/(?<=\n)/);
  let cursor = 0;
  return original
    .split(/(?<=\n)/)
    .map((line) => {
      while (cursor < lines.length && lines[cursor] !== line) cursor++;
      assert.ok(cursor < lines.length, "original line was removed or rewritten");
      return lines[cursor++];
    })
    .join("");
}

function realm(code, sink) {
  const context = vm.createContext({
    exports: {},
    ...(sink ? { __p8OwnedSourceMemoryWrite: sink } : {}),
  });
  if (!sink) vm.runInContext(`(${initOwnedSourceMemoryObserver.toString()})()`, context);
  const js = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInContext(js, context);
  return context;
}

function runPlanner(context, input) {
  // Build the synthetic input inside its own realm to preserve plain prototypes.
  return vm.runInContext(
    `(() => {
    try { return { result: exports.planTextCompositions(${JSON.stringify(input)}) }; }
    catch (error) { return { error: error.message }; }
  })()`,
    context,
  );
}

function numericRow(context, row) {
  return Array.from(context.__p8OwnedSourceMemoryNumbers.slice(8 + 12 * row, 20 + 12 * row));
}

function pairInput(peakBytes) {
  return {
    policy: "source-faithful",
    width: 100,
    height: 100,
    paints: [0, 1].map((index) => ({
      source: {
        paintId: index,
        operatorOrder: 0,
        callOrdinal: index,
        glyphOrdinal: index,
        kind: "text-fill",
      },
      signature: "synthetic",
      support: index ? [1, 2] : [0, 1],
      clipped: index ? [1, 2] : [0, 1],
      opaqueOverwritePixels: [],
      fullyClearedPixels: [],
      boundaryContact: false,
      sourceSlot: {
        rawIndex: index,
        glyphWidth: 1,
        origin: [index, 0],
        advance: [1, 0],
        tjBefore: [],
        state: {
          fontRef: "synthetic",
          fontMatrix: [1, 0, 0, 1, 0, 0],
          deviceTextMatrix: [1, 0, 0, 1, 0, 0],
          fontSize: 1,
          hscale: 1,
          charSpacing: 0,
          wordSpacing: 0,
          rise: 0,
          mode: 0,
          fillAlpha: 1,
          strokeAlpha: 1,
        },
      },
    })),
    limits: { peakBytes, visits: 100_000 },
  };
}

for (const enabled of [false, true]) {
  test(`actual candidate enabled=${enabled}: pinned inputs, unique anchors, original bytes and complete application`, async () => {
    const candidate = await createOwnedSourceCandidate({ root, enabled });
    const observer = await createOwnedSourceMemoryObserver({ root, enabled });
    const opposite = await createOwnedSourceMemoryObserver({ root, enabled: !enabled });
    observer.configResolved({ server: { hmr: false } });
    assert.throws(() => observer.configResolved({ server: { hmr: true } }), /PREMISE/);
    assert.throws(() => observer.assertApplied(), /PREMISE/);
    const rawBridge = await readFile(resolve(root, BRIDGE), "utf8");
    const candidateBridge = candidate.transform(rawBridge, resolve(root, BRIDGE)).code;
    assert.equal(hash(candidateBridge), BRIDGE_HASHES[+enabled]);
    assert.throws(() => opposite.transform(candidateBridge, resolve(root, BRIDGE)), /PREMISE/);
    for (const [name, input] of [
      [BRIDGE, candidateBridge],
      [PLANNER, rawPlanner],
    ]) {
      const result = observer.transform(input, resolve(root, name));
      const entry = observer.manifest.evidence.at(-1);
      assert.equal(entry.inputSHA256, name === BRIDGE ? BRIDGE_HASHES[+enabled] : PLANNER_HASH);
      assert.equal(entry.inverseSHA256, hash(input));
      assert.equal(entry.outputSHA256, hash(result.code));
      assert.equal(recoverOriginalLines(input, result.code), input);
      assert.equal(hash(recoverOriginalLines(input, result.code)), entry.inverseSHA256);
      assert.equal(
        ts.createSourceFile(name, result.code, ts.ScriptTarget.Latest, true).parseDiagnostics
          .length,
        0,
      );
      assert.equal(entry.anchors.length, name === BRIDGE ? (enabled ? 5 : 4) : 9);
      for (const { anchor } of entry.anchors) assert.equal(input.split(anchor).length - 1, 1);
      assert.throws(() => observer.transform(input + "\n", resolve(root, name)), /PREMISE/);
      assert.throws(() => observer.transform(input, resolve(root, name) + "?query"), /PREMISE/);
      if (name === BRIDGE) assert.throws(() => observer.assertApplied(), /PREMISE/);
    }
    observer.assertApplied();
    assert.equal(observer.transform("unrelated", resolve(root, "unrelated.ts")), undefined);
  });
}

test("numeric sink: page link, fixed 64-row capacity, invalid events and immutable first failure", () => {
  const context = realm(observedPlanner);
  vm.runInContext(
    `
    const bridge = __p8OwnedSourceMemoryWrite(1, -1);
    __p8OwnedSourceMemoryWrite(2, bridge, 1234);
    __p8OwnedSourceMemoryWrite(3, bridge, 5678);
    __p8OwnedSourceMemoryWrite(4, bridge, 9000, 10000, 11000);
  `,
    context,
  );
  runPlanner(context, {
    width: 1,
    height: 1,
    paints: [],
    limits: { peakBytes: 1000, visits: 1000 },
  });
  assert.deepEqual(
    numericRow(context, 0),
    [1, 1, 1234, 5678, 9000, 10000, 11000, 3, -1, -1, -1, 0],
  );
  assert.deepEqual(numericRow(context, 1), [2, 1, 1000, 0, 64, 1000, 64, 3, -1, -1, -1, 1]);
  vm.runInContext(
    `
    __p8OwnedSourceMemoryWrite(8, 1, 321, 456, 789);
    __p8OwnedSourceMemoryWrite(8, 1, 999, 999, 999);
    __p8OwnedSourceMemoryWrite(2, -1, 1);
    __p8OwnedSourceMemoryWrite(2, 0.5, 1);
    __p8OwnedSourceMemoryWrite(2, 64, 1);
    __p8OwnedSourceMemoryWrite(99, 0, 1);
    __p8OwnedSourceMemoryWrite(2, 0, NaN);
  `,
    context,
  );
  assert.deepEqual(numericRow(context, 1).slice(8, 11), [321, 456, 789]);
  assert.equal(numericRow(context, 1)[7], 7);
  assert.equal(context.__p8OwnedSourceMemoryNumbers[5], 5);
  vm.runInContext(`for(let i = 0; i < 70; i++) __p8OwnedSourceMemoryWrite(1, -1);`, context);
  const numbers = context.__p8OwnedSourceMemoryNumbers;
  assert.equal(numbers.length, 8 + 64 * 12);
  assert.equal(numbers[3], 64);
  assert.equal(numbers[4], 8);
  assert.ok(Array.from(numbers).every(Number.isFinite));
  assert.deepEqual(numericRow(context, 1).slice(8, 11), [321, 456, 789]);
});

test("real planner failures preserve product error and record the first rejected charge", () => {
  const input = { width: 1, height: 1, paints: [{}], limits: { peakBytes: 1, visits: 1000 } };
  const baseline = realm(rawPlanner);
  const context = realm(observedPlanner);
  assert.equal(runPlanner(baseline, input).error, "PDF_RASTER_LIMIT");
  assert.equal(runPlanner(context, input).error, "PDF_RASTER_LIMIT");
  assert.deepEqual(numericRow(context, 0).slice(7, 11), [5, 128, 0, 1]);
});

test("dense and band choices retain original results, and throwing sinks receive scalars only", () => {
  for (const [peakBytes, branch] of [
    [1_000_000, 2],
    [10_000, 3],
  ]) {
    const input = pairInput(peakBytes);
    const baseline = runPlanner(realm(rawPlanner), input);
    assert.ok(baseline.result, "public synthetic planner fixture must succeed");
    assert.ok(baseline.result.pairs.length > 0, "fixture must exercise a real candidate pair");
    const recording = realm(observedPlanner);
    const result = runPlanner(recording, input);
    assert.equal(JSON.stringify(result), JSON.stringify(baseline));
    const row = numericRow(recording, 0);
    assert.equal(row[11], branch);
    assert.equal(row[6], result.result.stats.peakBytes);
    assert.equal(row[3], result.result.stats.visits);
    assert.equal(row[7], 3);
    let calls = 0;
    let scalarOnly = true,
      fixedArity = true;
    const throwing = realm(observedPlanner, (...args) => {
      calls++;
      fixedArity &&= args.length === 6;
      scalarOnly &&= args.every((value) => typeof value === "number");
      throw new Error("synthetic observer failure");
    });
    assert.equal(JSON.stringify(runPlanner(throwing, input)), JSON.stringify(baseline));
    assert.ok(calls > 10, "throwing sink must exercise repeated successful charge observations");
    assert.ok(scalarOnly, "callback must receive numeric scalars only");
    assert.ok(fixedArity, "callback must retain its six-scalar interface");
  }
});

test("throwing sink retains planner rejection and initialization conflict is explicit", () => {
  let calls = 0;
  let scalarOnly = true;
  const throwing = realm(observedPlanner, (...args) => {
    calls++;
    scalarOnly &&= args.every((value) => typeof value === "number");
    throw new Error("synthetic observer failure");
  });
  const input = { width: 1, height: 1, paints: [{}], limits: { peakBytes: 1, visits: 1000 } };
  assert.equal(runPlanner(throwing, input).error, runPlanner(realm(rawPlanner), input).error);
  assert.equal(calls, 2);
  assert.ok(scalarOnly, "failure callbacks must receive numeric scalars only");
  const conflict = vm.createContext({});
  vm.runInContext(
    `Object.defineProperty(globalThis, "__p8OwnedSourceMemoryNumbers", {value: 0});`,
    conflict,
  );
  vm.runInContext(`(${initOwnedSourceMemoryObserver.toString()})()`, conflict);
  assert.equal(conflict.__p8OwnedSourceMemoryInitFailure, 1);
});
