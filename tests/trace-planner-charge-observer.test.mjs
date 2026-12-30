// Public synthetic tests for observational charge diagnostics. API absence uses
// frozen planner execution; missing numeric observations, not import failures,
// are the behavioral RED. No browser, private input or RSS measurement is used.
import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";
import { createPlannerCompactCandidate } from "../scripts/p8-planner-compact-candidate.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const id = resolve(root, "lib/trace/record-extract/text-composition-plan.ts");
const PIN = "f21324781cb0bfb04a416f78aea99bf7fc481ee028abc7e5d772dec455583771";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const raw = await readFile(id, "utf8");
assert.equal(hash(raw), PIN, "FROZEN_RAW_ORACLE_REQUIRED");
const projection = await createPlannerCompactCandidate({
  root,
  enabled: true,
  preserveSelection: true,
  retirePrefix: true,
  retireValidationOnly: true,
});
projection.configResolved({ server: { hmr: false } });
const validation = projection.transform(raw, id).code;
projection.assertApplied();
const inputSource = { raw, "validation-retirement": validation };
const api = new URL("../scripts/p8-planner-charge-observer.mjs", import.meta.url);
let observerModule;
try {
  await access(api);
  observerModule = await import(api.href);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
const factory = observerModule?.createPlannerChargeObserver;
const init = observerModule?.initPlannerChargeObserver;
const ROLES = Object.freeze({
  PAINTS_ENVELOPE: 0,
  PAINT_OBJECT: 1,
  SOURCE_OBJECT: 2,
  SOURCE_KIND: 3,
  SIGNATURE: 4,
  SUPPORT_PIXELS: 5,
  CLIPPED_PIXELS: 6,
  OPAQUE_PIXELS: 7,
  CLEAR_PIXELS: 8,
  SLOT_OBJECT: 9,
  SLOT_ORIGIN: 10,
  SLOT_ADVANCE: 11,
  SLOT_END_DESCRIPTOR: 12,
  SLOT_END_ARRAY: 13,
  SLOT_TJ_ARRAY: 14,
  SLOT_TJ_OBJECT: 15,
  STATE_OBJECT: 16,
  STATE_FONT_REF: 17,
  STATE_FONT_MATRIX: 18,
  STATE_DEVICE_MATRIX: 19,
  EMPTY_RESULT: 20,
  DENSE_WORKSPACE: 21,
  DENSE_SHARED: 22,
  BAND_WORKSPACE: 23,
  BAND_SHARED: 24,
  PROPAGATION_QUEUE: 25,
  INCLUDED_FLAGS: 26,
  PAIR_RESULT: 27,
  FINAL_RESULT: 28,
});
const H = 12,
  CAPACITY = 64,
  ROW_HEADER = 27,
  STRIDE = 147,
  LENGTH = 9420;
const STARTED = 1,
  COMPLETED = 2,
  CHARGE_FAILED = 4,
  STEP_REFUSED = 8,
  INIT_LIMIT = 16;
async function observed(variant, enabled = true) {
  const input = inputSource[variant];
  if (!factory) return { source: input, plugin: null };
  const plugin = await factory({ root, enabled, variant });
  plugin.configResolved?.({ server: { hmr: false } });
  const result = plugin.transform(input, id);
  if (enabled) {
    assert.equal(typeof result?.code, "string", "PRESENT_OBSERVER_MUST_TRANSFORM");
    plugin.assertApplied();
  }
  return { source: result?.code ?? input, plugin };
}
const layers = {
  raw: await observed("raw"),
  "validation-retirement": await observed("validation-retirement"),
};
function compile(source) {
  const parsed = ts.createSourceFile(id, source, ts.ScriptTarget.Latest, true);
  assert.equal(parsed.parseDiagnostics.length, 0, "PARSE_PREMISE");
  const result = ts.transpileModule(source, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  assert.equal(result.diagnostics.length, 0, "TRANSPILE_PREMISE");
  return new vm.Script(result.outputText);
}
const scripts = Object.fromEntries(
  Object.entries(layers).map(([variant, layer]) => [variant, compile(layer.source)]),
);
const baselineScripts = { raw: compile(raw), "validation-retirement": compile(validation) };
const fixtures = `
const range=(length,start=0)=>Array.from({length},(_,i)=>start+i);
const fields=['support','clipped','opaqueOverwritePixels','fullyClearedPixels'];
function state(){return {fontRef:'F',fontSize:10,fontMatrix:[0.001,0,0,0.001,0,0],deviceTextMatrix:[1,0,0,-1,0,4],hscale:1,charSpacing:0,wordSpacing:0,rise:0,mode:0,fillAlpha:1,strokeAlpha:1};}
function paint(id,ordinal,origin,advance,end,support){return {source:{paintId:id,operatorOrder:12,callOrdinal:ordinal,glyphOrdinal:ordinal,kind:'text-fill'},sourceSlot:{rawIndex:ordinal,glyphWidth:advance*100,origin:[origin,3],advance:[advance,0],end:[end,3],tjBefore:[],state:state()},signature:'same-native-state',support:support.slice(),clipped:support.slice(),opaqueOverwritePixels:[],fullyClearedPixels:[],boundaryContact:false};}
function pair(width=128,height=2,cap=20000){return {policy:'source-faithful',width,height,paints:[paint(41,0,310.12499625,2.8749997499999997,312.999996,[-0,...range(63,1)]),paint(7,1,312.999996,5.7499994999999995,318.7499955,[0,...range(63,64)])],limits:{peakBytes:cap,visits:8000000}};}
function geometry(length=64,typed=false){const list=range(length),copy=values=>typed?new Uint32Array(values):values.slice();return {width:128,height:1,paints:[{source:{paintId:1,operatorOrder:0,callOrdinal:0,glyphOrdinal:null,kind:'geometry-fill'},signature:'',support:copy(list),clipped:copy(list),opaqueOverwritePixels:[],fullyClearedPixels:[],boundaryContact:false}],limits:{peakBytes:128*2**20,visits:8000000}};}
function single(){const input=pair();input.paints.splice(1);return input;}
function prefixPair(){const input=pair(128,2,15000),p=geometry().paints[0];p.source.paintId=100;input.paints.unshift(p);return input;}
function run(input){return exports.planTextCompositions(input);}
function capture(fn){try{return {threw:false,value:fn()};}catch(error){return {threw:true,message:error?.message,typeError:error instanceof TypeError};}}
function frozen(result){return [result,result.stats,result.pairs,result.eligiblePaintIds,...result.pairs,...result.pairs.map(p=>p.pixels)].every(Object.isFrozen);}
function snapshot(){const sink=globalThis.__p8PlannerChargeNumbers;return {numbers:sink instanceof Float64Array?Array.from(sink):null,initFailure:globalThis.__p8PlannerChargeInitFailure??0};}
function report(input){const result=capture(()=>run(input));return {result,frozen:!result.threw&&frozen(result.value),...snapshot()};}
`;
function context(
  variant = "raw",
  { initialize = true, script = scripts[variant], setup = "" } = {},
) {
  const scope = vm.createContext({ exports: {} });
  vm.runInContext(fixtures, scope);
  if (setup) vm.runInContext(setup, scope);
  if (initialize && init) vm.runInContext(`(${init.toString()})();`, scope);
  script.runInContext(scope);
  return scope;
}
function execute(code, variant = "raw", options = {}) {
  const scope = options.scope ?? context(variant, options);
  return structuredClone(vm.runInContext(`(()=>{${code}})()`, scope, { timeout: 10000 }));
}
const limited = { threw: true, message: "PDF_RASTER_LIMIT", typeError: false };
const unverified = { threw: true, message: "PDF_TEXT_COMPOSITION_NOT_VERIFIED", typeError: false };
function sink(report) {
  assert.ok(
    Array.isArray(report.numbers),
    "OBSERVATION_ABSENT: frozen planner executed but numeric charge diagnostics are unavailable",
  );
  assert.equal(report.numbers.length, LENGTH);
  assert.deepEqual(report.numbers.slice(0, 2), [1, CAPACITY]);
  assert.deepEqual(report.numbers.slice(4, 9), [40, 29, ROW_HEADER, 3, STRIDE]);
  assert.equal(report.numbers[11], 1);
  assert.ok(report.numbers.every(Number.isFinite), "NUMERIC_ABI_CONTAINS_NO_NONFINITE_VALUES");
  return report.numbers;
}
function row(report, index = 0) {
  const numbers = sink(report),
    base = H + index * STRIDE;
  assert.ok(index < numbers[2]);
  return numbers.slice(base, base + STRIDE);
}
const bucket = (record, role) => record.slice(ROW_HEADER + 3 * role, ROW_HEADER + 3 * role + 3);
function apiOnly(t) {
  if (!factory || !init) {
    t.skip("API_ABSENT: contract checks pending; behavioral tests still execute frozen inputs");
    return false;
  }
  return true;
}

test("premise: both frozen inputs execute without observer API and keep their exact stats", () => {
  assert.deepEqual(
    execute("return run(geometry()).stats;", "raw", {
      initialize: false,
      script: baselineScripts.raw,
    }),
    { peakBytes: 2874, visits: 392 },
  );
  assert.deepEqual(
    execute("return run(geometry()).stats;", "validation-retirement", {
      initialize: false,
      script: baselineScripts["validation-retirement"],
    }),
    { peakBytes: 2490, visits: 392 },
  );
});
test("contract: public role enum and manifests pin both input variants and invert uniquely", async (t) => {
  if (!apiOnly(t)) return;
  assert.deepEqual(observerModule.CHARGE_ROLES, ROLES);
  for (const variant of Object.keys(inputSource)) {
    const { plugin, source } = await observed(variant);
    assert.equal(plugin.manifest.inputSHA256, hash(inputSource[variant]));
    assert.equal(plugin.manifest.outputSHA256, hash(source));
    assert.equal(plugin.manifest.inverseSHA256, hash(inputSource[variant]));
    let inverse = source;
    for (const { before, after } of [...plugin.manifest.edits].reverse()) {
      assert.equal(inverse.split(after).length, 2);
      inverse = inverse.replace(after, () => before);
    }
    assert.equal(inverse, inputSource[variant]);
    assert.throws(() => plugin.transform(inputSource[variant], id));
  }
  await checkDisabledContract();
  await checkInvalidContract();
});
async function checkDisabledContract() {
  for (const variant of Object.keys(inputSource))
    for (const enabled of [undefined, false]) {
      const plugin = await factory({
        root,
        variant,
        ...(enabled === undefined ? {} : { enabled }),
      });
      assert.equal(plugin.transform(inputSource[variant], id), undefined);
      assert.deepEqual(plugin.manifest.edits, []);
      assert.equal(plugin.manifest.inputSHA256, hash(inputSource[variant]));
      assert.equal(plugin.manifest.outputSHA256, hash(inputSource[variant]));
      assert.equal(plugin.manifest.inverseSHA256, hash(inputSource[variant]));
    }
}
async function checkInvalidContract() {
  const missingRoot = resolve(root, "__synthetic_missing_charge_observer_root__");
  for (const options of [
    { enabled: 1, variant: "raw" },
    { enabled: true, variant: "other" },
    { enabled: true, variant: null },
    { enabled: true, variant: "prefix" },
  ])
    await assert.rejects(factory({ root: missingRoot, ...options }), {
      message: "PLANNER_CHARGE_OBSERVER_PREMISE",
    });
  for (const variant of Object.keys(inputSource)) {
    const plugin = await factory({ root, enabled: true, variant });
    assert.equal(plugin.transform(inputSource[variant], resolve(root, "unrelated.ts")), undefined);
    assert.throws(() => plugin.transform(inputSource[variant], id + "?query"));
    assert.throws(() => plugin.transform(inputSource[variant] + "\ncharge(1);", id));
    assert.throws(() =>
      plugin.transform(inputSource[variant].replace("charge(n * 128)", "charge(1)"), id),
    );
  }
}
test("initializer installs fixed readonly buffer and a repeat cannot replace or clear it", (t) => {
  if (!apiOnly(t)) return;
  const scope = context("raw"),
    result = execute(
      `const before=globalThis.__p8PlannerChargeNumbers;run(geometry());const used=before[2];(${init.toString()})();const d=Object.getOwnPropertyDescriptor(globalThis,'__p8PlannerChargeNumbers');return {same:d.value===before,usedBefore:used,usedAfter:d.value[2],length:d.value.length,writable:d.writable,enumerable:d.enumerable,configurable:d.configurable};`,
      "raw",
      { scope },
    );
  assert.deepEqual(result, {
    same: true,
    usedBefore: 1,
    usedAfter: 1,
    length: LENGTH,
    writable: false,
    enumerable: false,
    configurable: false,
  });
  checkMalformedInitialization();
});
function checkMalformedInitialization() {
  for (const value of ["[]", "new Float64Array(8)", "new Float32Array(9420)"]) {
    const scope = context("raw", {
      setup: `globalThis.__badSink=${value};Object.defineProperty(globalThis,'__p8PlannerChargeNumbers',{value:__badSink,writable:false,configurable:false});`,
    });
    const result = execute(
      "const value=run(geometry());return {stats:value.stats,same:__p8PlannerChargeNumbers===__badSink,failure:__p8PlannerChargeInitFailure};",
      "raw",
      { scope },
    );
    assert.deepEqual(result, { stats: { peakBytes: 2874, visits: 392 }, same: true, failure: 1 });
  }
}

test("both variants: enabled/absent diagnostics preserve all planner semantics", () => {
  for (const variant of Object.keys(inputSource)) {
    for (const input of ["geometry()", "pair(128,2,10900)", "pair()", "prefixPair()"]) {
      const code = `return report(${input});`,
        baseline = execute(code, variant, { initialize: false, script: baselineScripts[variant] }),
        absent = execute(code, variant, { initialize: false }),
        actual = execute(code, variant);
      assert.deepEqual(actual.result, baseline.result);
      assert.deepEqual(absent.result, baseline.result);
      assert.equal(actual.frozen, true);
      assert.equal(absent.numbers, null, "ABSENT_SINK_IS_EXPLICITLY_UNAVAILABLE");
      const record = row(actual);
      assert.equal(record[0], STARTED | COMPLETED);
      assert.equal(record[1], variant === "raw" ? 0 : 1);
      assert.equal(record[5], actual.result.value.stats.peakBytes);
      if (actual.result.value.pairs.length)
        assert.ok(Object.is(actual.result.value.pairs[0].pixels[0], -0));
    }
  }
});
test("nested helpers attribute equal-sized strings and arrays to their explicit roles", () => {
  const code =
    "const input=single();input.paints[0].signature='123456789';input.paints[0].sourceSlot.state.fontRef='abcdefghi';input.paints[0].sourceSlot.tjBefore=[{rawIndex:0,value:0,textDelta:0},{rawIndex:1,value:0,textDelta:0}];return report(input);";
  for (const variant of Object.keys(inputSource)) {
    const baseline = execute(code, variant, {
        initialize: false,
        script: baselineScripts[variant],
      }),
      actual = execute(code, variant);
    assert.deepEqual(actual.result, baseline.result);
    const value = row(actual);
    for (const role of [ROLES.SOURCE_KIND, ROLES.SIGNATURE, ROLES.STATE_FONT_REF])
      assert.deepEqual(bucket(value, role), [1, 1, 18]);
    for (const role of [
      ROLES.SLOT_ORIGIN,
      ROLES.SLOT_ADVANCE,
      ROLES.SLOT_END_ARRAY,
      ROLES.SLOT_TJ_ARRAY,
    ])
      assert.deepEqual(bucket(value, role), [1, 1, 64]);
    assert.deepEqual(bucket(value, ROLES.SLOT_TJ_OBJECT), [2, 2, 256]);
    assert.deepEqual(bucket(value, ROLES.SLOT_OBJECT), [1, 1, 256]);
    assert.deepEqual(bucket(value, ROLES.STATE_OBJECT), [1, 1, 384]);
    assert.deepEqual(bucket(value, ROLES.STATE_FONT_MATRIX), [1, 1, 128]);
    assert.deepEqual(bucket(value, ROLES.STATE_DEVICE_MATRIX), [1, 1, 128]);
  }
  checkPixelCharges();
});
test("explicit fifth role parameter never enables typed input in ordinary slot arrays", () => {
  const changes = [
    "slot.origin=new Uint32Array([0,3]);",
    "slot.advance=new Uint32Array([1,0]);",
    "slot.end=new Uint32Array([1,3]);",
    "slot.tjBefore=new Uint32Array();",
    "slot.state.fontMatrix=new Uint32Array(6);",
    "slot.state.deviceTextMatrix=new Uint32Array(6);",
  ];
  for (const variant of Object.keys(inputSource))
    for (const change of changes) {
      const code = `const input=single(),slot=input.paints[0].sourceSlot;${change}return report(input);`,
        baseline = execute(code, variant, { initialize: false, script: baselineScripts[variant] }),
        actual = execute(code, variant);
      assert.deepEqual(baseline.result, unverified);
      assert.deepEqual(actual.result, baseline.result);
      const value = row(actual);
      assert.equal(
        value[0],
        STARTED,
        "DATA_VALIDATION_REFUSAL_REMAINS_AMBIGUOUS_NOT_A_CHARGE_FAILURE",
      );
    }
});
function checkPixelCharges() {
  for (const variant of Object.keys(inputSource))
    for (const typed of [false, true]) {
      const actual = execute(`return report(geometry(64,${typed}));`, variant),
        value = row(actual);
      const bytes = variant === "raw" ? (typed ? 800 : 1056) : typed ? 640 : 896;
      assert.deepEqual(bucket(value, ROLES.SUPPORT_PIXELS), [1, 1, bytes]);
      assert.deepEqual(bucket(value, ROLES.CLIPPED_PIXELS), [1, 1, bytes]);
      assert.deepEqual(bucket(value, ROLES.OPAQUE_PIXELS), [1, 1, 32]);
      assert.deepEqual(bucket(value, ROLES.CLEAR_PIXELS), [1, 1, 32]);
    }
}
test("completed-paint counts and boundary D/R are separate from current D/R", () => {
  for (const variant of Object.keys(inputSource)) {
    const actual = execute("return report(prefixPair());", variant),
      value = row(actual);
    assert.equal(value[2], 3);
    assert.equal(value[3], 3);
    assert.equal(value[8], variant === "raw" ? -1 : 960);
    assert.equal(value[9], variant === "raw" ? -1 : 1536);
    assert.equal(value[25], variant === "raw" ? -1 : 960);
    assert.equal(value[26], variant === "raw" ? -1 : 1536);
    assert.deepEqual(bucket(value, ROLES.PAINTS_ENVELOPE), [1, 1, 384]);
    assert.equal(value[5], variant === "raw" ? 14321 : 11825);
  }
});
test("raw exact/one-short final charge records the original guard failure", () => {
  const exact = execute("const input=geometry();input.limits.peakBytes=2874;return report(input);");
  assert.deepEqual(exact.result.value.stats, { peakBytes: 2874, visits: 392 });
  assert.equal(row(exact)[0], STARTED | COMPLETED);
  const failed = execute(
    "const input=geometry();input.limits.peakBytes=2873;return report(input);",
  );
  assert.deepEqual(failed.result, limited);
  const value = row(failed);
  assert.equal(value[0], STARTED | CHARGE_FAILED);
  assert.deepEqual(value.slice(10, 25), [
    ROLES.EMPTY_RESULT,
    64,
    0,
    2810,
    2810,
    392,
    2873,
    1,
    1,
    -1,
    -1,
    6,
    2810,
    2810,
    1,
  ]);
  assert.deepEqual(bucket(value, ROLES.EMPTY_RESULT), [1, 0, 0]);
  checkValidationFailure();
  checkMidBFailure();
});
function checkValidationFailure() {
  const exact = execute(
    "const input=geometry();input.limits.peakBytes=2490;return report(input);",
    "validation-retirement",
  );
  assert.deepEqual(exact.result.value.stats, { peakBytes: 2490, visits: 392 });
  const failed = execute(
    "const input=geometry();input.limits.peakBytes=2489;return report(input);",
    "validation-retirement",
  );
  assert.deepEqual(failed.result, limited);
  const value = row(failed);
  assert.equal(value[0], STARTED | CHARGE_FAILED);
  assert.deepEqual(value.slice(10, 25), [
    ROLES.CLEAR_PIXELS,
    32,
    0,
    2458,
    2458,
    263,
    2489,
    1,
    0,
    320,
    0,
    15,
    2458,
    2458,
    1,
  ]);
  assert.deepEqual(value.slice(25, 27), [0, 0]);
  assert.deepEqual(bucket(value, ROLES.CLEAR_PIXELS), [1, 0, 0]);
}
function checkMidBFailure() {
  const actual = execute(
    "const input=pair();input.limits.peakBytes=5700;return report(input);",
    "validation-retirement",
  );
  assert.deepEqual(actual.result, limited);
  const value = row(actual);
  assert.equal(value[0], STARTED | CHARGE_FAILED);
  assert.equal(value[10], ROLES.CLIPPED_PIXELS);
  assert.equal(value[11], 896);
  assert.equal(value[13], 4842);
  assert.equal(value[18], 1);
  assert.deepEqual(value.slice(19, 21), [480, 384]);
  assert.deepEqual(value.slice(25, 27), [320, 384]);
  assert.equal(value[24], 1);
}
test("step-first and initial-limit guards are explicitly marked without a charge failure", () => {
  for (const variant of Object.keys(inputSource)) {
    const stepped = execute(
      "const input=geometry();input.limits.visits=1;return report(input);",
      variant,
    );
    assert.deepEqual(stepped.result, limited);
    const value = row(stepped);
    assert.equal(value[0], STARTED | STEP_REFUSED);
    assert.equal(value[10], -1);
    assert.equal(value[24], 0);
    assert.deepEqual(bucket(value, ROLES.PAINT_OBJECT), [1, 1, 288]);
    assert.deepEqual(bucket(value, ROLES.SOURCE_OBJECT), [1, 1, 192]);
    assert.deepEqual(bucket(value, ROLES.SOURCE_KIND), [0, 0, 0]);
    const initial = execute(
        "const input=geometry();input.limits.visits=0;return report(input);",
        variant,
      ),
      first = row(initial);
    assert.deepEqual(initial.result, limited);
    assert.equal(first[0], STARTED | INIT_LIMIT);
    assert.equal(first[10], -1);
    assert.ok(first.slice(ROW_HEADER).every((number) => number === 0));
  }
});
test("actual guard rethrows the very same Error instance, not a replacement", () => {
  const result = execute(
    "const originalError=Error,sentinel=new originalError('ORIGINAL_GUARD_SENTINEL');globalThis.Error=new Proxy(originalError,{construct(){return sentinel;}});const input=geometry();input.limits.peakBytes=2873;let caught;try{run(input);}catch(error){caught=error;}return {same:caught===sentinel,...snapshot()};",
  );
  assert.equal(result.same, true);
  assert.equal(row(result)[24], 1);
  checkForeignChargeException();
});
function checkForeignChargeException() {
  for (const variant of Object.keys(inputSource)) {
    const result = execute(
      "const sentinel=new Error('FOREIGN_MAX');Math.max=()=>{throw sentinel;};let caught;try{run(geometry());}catch(error){caught=error;}return {same:caught===sentinel,...snapshot()};",
      variant,
    );
    assert.equal(result.same, true);
    const value = row(result);
    assert.equal(value[0], STARTED | CHARGE_FAILED);
    assert.equal(value[10], ROLES.PAINTS_ENVELOPE);
    assert.equal(value[11], 128);
    assert.equal(value[13], 0);
    assert.equal(value[14], 0);
    assert.equal(value[22], 128);
    assert.equal(value[23], 0);
    assert.equal(value[24], 2);
    assert.deepEqual(bucket(value, ROLES.PAINTS_ENVELOPE), [1, 0, 0]);
  }
}
function replaceFirstChargeArgument(source, expression) {
  const tree = ts.createSourceFile(id, source, ts.ScriptTarget.Latest, true),
    matches = [];
  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      node.expression.getText(tree) === "charge" &&
      node.arguments[0]?.getText(tree) === "n * 128"
    )
      matches.push(node.arguments[0]);
    ts.forEachChild(node, visit);
  }
  visit(tree);
  assert.equal(matches.length, 1, "UNIQUE_ORIGINAL_ENVELOPE_ARGUMENT");
  const value = matches[0];
  return source.slice(0, value.getStart(tree)) + expression + source.slice(value.end);
}
test("nonfinite and nonnumeric guard inputs are normalized without coercion or disclosure", () => {
  const cases = [
    ["NaN", 1],
    ["Infinity", 2],
    ["-Infinity", 3],
    [
      "({valueOf(){globalThis.__coercions++;throw Error('coercion');},toString(){globalThis.__coercions++;throw Error('stringification');}})",
      4,
    ],
  ];
  for (const [expression, kind] of cases) {
    const script = compile(replaceFirstChargeArgument(layers.raw.source, expression));
    const actual = execute(
      "globalThis.__coercions=0;const value=report(geometry());return {...value,coercions:__coercions};",
      "raw",
      { script },
    );
    assert.deepEqual(actual.result, limited);
    assert.equal(actual.coercions, 0);
    const value = row(actual);
    assert.equal(value[11], 0);
    assert.equal(value[12], kind);
    assert.equal(value[24], 1);
    assert.deepEqual(bucket(value, ROLES.PAINTS_ENVELOPE), [1, 0, 0]);
  }
  checkArgumentException();
});
function checkArgumentException() {
  const script = compile(
    replaceFirstChargeArgument(layers.raw.source, "(()=>{throw globalThis.__argumentError;})()"),
  );
  const actual = execute(
    "globalThis.__argumentError=new Error('ARGUMENT');let caught;try{run(geometry());}catch(error){caught=error;}return {same:caught===__argumentError,...snapshot()};",
    "raw",
    { script },
  );
  assert.equal(actual.same, true);
  const value = row(actual);
  assert.equal(value[0], STARTED);
  assert.equal(value[10], -1);
  assert.deepEqual(bucket(value, ROLES.PAINTS_ENVELOPE), [0, 0, 0]);
}
test("65th call keeps product output and marks incomplete diagnostic coverage via overflow", () => {
  for (const variant of Object.keys(inputSource)) {
    const actual = execute(
      "const stats=[];for(let i=0;i<65;i++)stats.push(run(geometry()).stats);return {stats,...snapshot()};",
      variant,
    );
    assert.ok(
      actual.stats.every(
        (value) => value.peakBytes === (variant === "raw" ? 2874 : 2490) && value.visits === 392,
      ),
    );
    const numbers = sink(actual);
    assert.equal(numbers[2], 64);
    assert.equal(numbers[3], 1, "NONZERO_OVERFLOW_MAKES_DIAGNOSTIC_COVERAGE_INCOMPLETE");
    assert.equal(numbers[9], 0);
    assert.equal(numbers[10], 0);
    assert.equal(row(actual, 63)[0], STARTED | COMPLETED);
  }
});

test("foreign exception before charge mutation is not an original guard refusal", () => {
  for (const variant of Object.keys(inputSource)) {
    const expression = "(globalThis.__armed=true,n * 128)";
    const code =
      "globalThis.__armed=false;const sentinel=Object.freeze({synthetic:true}),original=Number.isSafeInteger;Number.isSafeInteger=value=>{if(globalThis.__armed)throw sentinel;return original(value);};let caught;try{run(geometry());}catch(error){caught=error;}return {same:caught===sentinel,...snapshot()};";
    const baseline = execute(code, variant, {
      initialize: false,
      script: compile(replaceFirstChargeArgument(inputSource[variant], expression)),
    });
    const actual = execute(code, variant, {
      script: compile(replaceFirstChargeArgument(layers[variant].source, expression)),
    });
    assert.equal(baseline.same, true);
    assert.equal(actual.same, true);
    const value = row(actual);
    assert.equal(value[0], STARTED | CHARGE_FAILED);
    assert.equal(value[10], ROLES.PAINTS_ENVELOPE);
    assert.equal(value[13], 0);
    assert.equal(value[22], 0);
    assert.equal(value[24], 3);
    assert.deepEqual(bucket(value, ROLES.PAINTS_ENVELOPE), [1, 0, 0]);
  }
});
test("a throwing unavailable sink does not change product output or original failure", () => {
  for (const variant of Object.keys(inputSource)) {
    const setup =
      "Object.defineProperty(globalThis,'__p8PlannerChargeWrite',{value(){throw new Error('SYNTHETIC_SINK_FAILURE');},writable:false,configurable:false});";
    for (const code of [
      "return report(geometry());",
      "const x=geometry();x.limits.peakBytes=1;return report(x);",
    ]) {
      const expected = execute(code, variant, {
        initialize: false,
        script: baselineScripts[variant],
      });
      const actual = execute(code, variant, { initialize: false, setup });
      assert.deepEqual(actual.result, expected.result);
      assert.equal(actual.numbers, null, "FAILED_SINK_IS_UNAVAILABLE_NOT_ZERO");
    }
  }
});
test("reentrant calls and caught inner step failure retain separate observation rows", () => {
  for (const variant of Object.keys(inputSource))
    for (const failInner of [false, true]) {
      const code = `const outer=geometry();let once=true;outer.paints=new Proxy(outer.paints,{getPrototypeOf(target){if(once){once=false;const inner=geometry();if(${failInner})inner.limits.visits=1;capture(()=>run(inner));}return Reflect.getPrototypeOf(target);}});return report(outer);`;
      const expected = execute(code, variant, {
        initialize: false,
        script: baselineScripts[variant],
      });
      const actual = execute(code, variant);
      assert.deepEqual(actual.result, expected.result);
      assert.equal(sink(actual)[2], 2);
      const outer = row(actual, 0),
        inner = row(actual, 1);
      assert.equal(outer[0], STARTED | COMPLETED);
      assert.equal(inner[0], STARTED | (failInner ? STEP_REFUSED : COMPLETED));
      assert.deepEqual(bucket(outer, ROLES.PAINTS_ENVELOPE), [1, 1, 128]);
      assert.deepEqual(bucket(inner, ROLES.PAINTS_ENVELOPE), [1, 1, 128]);
      assert.deepEqual(bucket(outer, ROLES.EMPTY_RESULT), [1, 1, 64]);
      if (failInner) assert.deepEqual(bucket(inner, ROLES.EMPTY_RESULT), [0, 0, 0]);
    }
});

test("frozen raw and current inputs have the independently enumerated reservation inventory", () => {
  for (const variant of Object.keys(inputSource)) {
    const tree = ts.createSourceFile(id, inputSource[variant], ts.ScriptTarget.Latest, true);
    const counts = { charge: 0, array: 0, object: 0, string: 0, pixels: 0 };
    function walk(node) {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        Object.hasOwn(counts, node.expression.text)
      )
        counts[node.expression.text]++;
      ts.forEachChild(node, walk);
    }
    walk(tree);
    assert.deepEqual(counts, {
      charge: variant === "raw" ? 14 : 15,
      array: variant === "raw" ? 7 : 6,
      object: 5,
      string: 3,
      pixels: 4,
    });
  }
});
test("an exception constructing the limit Error is foreign, not a constructed guard error", () => {
  for (const variant of Object.keys(inputSource)) {
    const code =
      "const sentinel=Object.freeze({synthetic:'constructor'});globalThis.Error=function(){throw sentinel;};const input=geometry();input.limits.peakBytes=1;let caught;try{run(input);}catch(error){caught=error;}return {same:caught===sentinel,...snapshot()};";
    const baseline = execute(code, variant, {
      initialize: false,
      script: baselineScripts[variant],
    });
    const actual = execute(code, variant);
    assert.equal(baseline.same, true);
    assert.equal(actual.same, true);
    const value = row(actual);
    assert.equal(value[24], 3);
    assert.equal(value[13], value[22]);
    assert.deepEqual(bucket(value, ROLES.PAINTS_ENVELOPE), [1, 0, 0]);
  }
});

// Supplemental assertions added after the observer implementation; not RED-first.
test("successful charge argument expressions are evaluated exactly once", () => {
  for (const variant of Object.keys(inputSource)) {
    const expression = "(++globalThis.__evaluations,n * 128)";
    const code =
      "globalThis.__evaluations=0;const value=report(geometry());return {...value,evaluations:__evaluations};";
    const baseline = execute(code, variant, {
      initialize: false,
      script: compile(replaceFirstChargeArgument(inputSource[variant], expression)),
    });
    const actual = execute(code, variant, {
      script: compile(replaceFirstChargeArgument(layers[variant].source, expression)),
    });
    assert.equal(baseline.evaluations, 1);
    assert.equal(actual.evaluations, 1);
    assert.deepEqual(actual.result, baseline.result);
    assert.deepEqual(bucket(row(actual), ROLES.PAINTS_ENVELOPE), [1, 1, 128]);
  }
});
test("empty and pair return object construction must finish before completed is marked", () => {
  for (const variant of Object.keys(inputSource))
    for (const input of ["geometry()", "pair()"]) {
      const code = `const original=Object.freeze,sentinel={synthetic:'freeze'};Object.freeze=value=>{if(value&&typeof value==='object'&&Object.hasOwn(value,'pairs')&&Object.hasOwn(value,'stats'))throw sentinel;return original(value);};let caught;try{run(${input});}catch(error){caught=error;}return {same:caught===sentinel,...snapshot()};`;
      const baseline = execute(code, variant, {
        initialize: false,
        script: baselineScripts[variant],
      });
      const actual = execute(code, variant);
      assert.equal(baseline.same, true);
      assert.equal(actual.same, true);
      const record = row(actual);
      assert.equal(record[0], STARTED);
      assert.equal(record[10], -1);
      assert.equal(record[24], 0);
    }
});
test("step and init Error construction failures remain unmarked foreign exits", () => {
  for (const variant of Object.keys(inputSource))
    for (const visits of [0, 1]) {
      const code = `const sentinel={synthetic:'step-init-constructor'};globalThis.Error=function(){throw sentinel;};const input=geometry();input.limits.visits=${visits};let caught;try{run(input);}catch(error){caught=error;}return {same:caught===sentinel,...snapshot()};`;
      const baseline = execute(code, variant, {
        initialize: false,
        script: baselineScripts[variant],
      });
      const actual = execute(code, variant);
      assert.equal(baseline.same, true);
      assert.equal(actual.same, true);
      const record = row(actual);
      assert.equal(record[0], STARTED);
      assert.equal(record[10], -1);
      assert.equal(record[24], 0);
    }
});

// RED-first supplemental regression: old implementation passed 20/21; this test alone failed.
test("zero-byte charge foreign exception after resident statement keeps its execution phase", () => {
  for (const variant of Object.keys(inputSource)) {
    const code =
      "const sentinel={synthetic:'zero-byte-max'},original=Math.max;let calls=0;Math.max=(a,b)=>{if(++calls===5)throw sentinel;return original(a,b);};let caught;try{run(geometry(0));}catch(error){caught=error;}return {same:caught===sentinel,calls,...snapshot()};";
    const baseline = execute(code, variant, {
      initialize: false,
      script: baselineScripts[variant],
    });
    const actual = execute(code, variant);
    assert.equal(baseline.same, true);
    assert.equal(actual.same, true);
    assert.equal(actual.calls, 5);
    const value = row(actual);
    assert.equal(value[10], ROLES.SIGNATURE);
    assert.equal(value[11], 0);
    assert.equal(value[13], 634);
    assert.equal(value[22], 634);
    assert.equal(value[24], 2);
    assert.deepEqual(bucket(value, ROLES.SIGNATURE), [1, 0, 0]);
  }
});
