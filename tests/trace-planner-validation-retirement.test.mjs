// Public, synthetic validation-retirement pretests. Logical bytes are not RSS.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";
import { createPlannerCompactCandidate as factory } from "../scripts/p8-planner-compact-candidate.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const id = resolve(root, "lib/trace/record-extract/text-composition-plan.ts");
const PIN = "f21324781cb0bfb04a416f78aea99bf7fc481ee028abc7e5d772dec455583771";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const raw = await readFile(id, "utf8");
assert.equal(hash(raw), PIN, "FROZEN_RAW_ORACLE_REQUIRED");
const prefixOptions = { enabled: true, preserveSelection: true, retirePrefix: true };
async function project(options) {
  const plugin = await factory({ root, ...options });
  plugin.configResolved({ server: { hmr: false } });
  const source = plugin.transform(raw, id).code;
  plugin.assertApplied();
  return { source, plugin };
}
const previous = await project(prefixOptions);
// Ignoring the new flag still executes the real prefix candidate, so absent
// behavior fails final assertions without an import/API-absence failure.
const candidate = await project({ ...prefixOptions, retireValidationOnly: true });
function parse(source) {
  const tree = ts.createSourceFile(id, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  assert.equal(tree.parseDiagnostics.length, 0);
  return tree;
}
function locate(source) {
  const tree = parse(source),
    loops = [],
    helpers = [],
    reads = [],
    properties = [];
  function visit(node) {
    if (
      ts.isForStatement(node) &&
      ts.isBlock(node.statement) &&
      node.statement.getText(tree).includes("const p = projectPaint(data(raw, String(i)))")
    )
      loops.push(node);
    if (
      ts.isVariableDeclaration(node) &&
      node.name.getText(tree) === "retirePaint" &&
      node.initializer &&
      ts.isArrowFunction(node.initializer)
    )
      helpers.push(node.initializer);
    if (ts.isCallExpression(node) && node.expression.getText(tree) === "livePixels")
      reads.push(node);
    if (ts.isPropertyAccessExpression(node)) properties.push(node);
    ts.forEachChild(node, visit);
  }
  visit(tree);
  assert.equal(loops.length, 1, "UNIQUE_VALIDATION_LOOP");
  const loop = loops[0];
  return {
    tree,
    loop,
    helper: helpers[0],
    reads: reads.filter((node) => node.getStart(tree) > loop.end),
    properties: properties.filter((node) => node.getStart(tree) > loop.end),
  };
}
const fieldValues = "[p.support,p.clipped,p.opaqueOverwritePixels,p.fullyClearedPixels]";
const fieldLengths = `${fieldValues}.map(value=>value===null?null:value.length)`;
function compile(source, { forcedRead = -1 } = {}) {
  const { tree, loop, helper, reads } = locate(source),
    edits = [];
  edits.push({
    position: loop.statement.end - 1,
    text: `
    globalThis.__completed.push({paintId:p.source.paintId,resident,peak,visits,D:typeof compactSavedBytes==='number'?compactSavedBytes:0,R:typeof retiredBytes==='number'?retiredBytes:0,fields:${fieldLengths}});
    if(globalThis.__repeat!==undefined&&p.source.paintId===globalThis.__targetId&&typeof retirePaint==='function')retirePaint(p,globalThis.__repeat);
  `,
  });
  if (helper && ts.isBlock(helper.body)) {
    edits.push({
      position: helper.body.getStart(tree) + 1,
      text: `
    globalThis.__retireArgs.push(p);
    if(globalThis.__overflow)retiredBytes=Number.MAX_SAFE_INTEGER;
    if(globalThis.__smallResident)resident=1;
    globalThis.__attempts.push({paintId:p.source.paintId,whole:typeof whole==='boolean'?whole:null,resident,R:retiredBytes,fields:${fieldLengths}});
    if(globalThis.__tamper){
      ArrayBuffer.isView=()=>{globalThis.__tamperCalls++;throw Error('late isView');};
      Object.defineProperty(nativeF32,Symbol.hasInstance,{value(){globalThis.__tamperCalls++;throw Error('late hasInstance');},configurable:true});
      Object.defineProperty(Object.getPrototypeOf(nativeF32.prototype),'length',{get(){globalThis.__tamperCalls++;throw Error('late typed length');},configurable:true});
      Object.defineProperty(Object.prototype,'length',{get(){globalThis.__tamperCalls++;throw Error('late inherited length');},configurable:true});
    }
    try {
  `,
    });
    edits.push({
      position: helper.body.end - 1,
      text: `
    }catch(error){globalThis.__failures.push({paintId:p.source.paintId,resident,R:retiredBytes,fields:${fieldLengths}});throw error;}
  `,
    });
  }
  if (forcedRead >= 0 && reads[forcedRead]) {
    const argument = reads[forcedRead].arguments[0];
    edits.push({ position: argument.getStart(tree), end: argument.end, text: "paints[1].clipped" });
  }
  for (const edit of edits.sort((a, b) => b.position - a.position))
    source = source.slice(0, edit.position) + edit.text + source.slice(edit.end ?? edit.position);
  const charge = "    resident += bytes;\n    peak = Math.max(peak, resident);";
  assert.equal(source.split(charge).length, 2);
  source = source.replace(
    charge,
    charge + "\n    globalThis.__charges.push({bytes,resident,peak,visits});",
  );
  source = source.replace(
    /^  const available = [^\n]+;$/m,
    (line) => line + "\n  globalThis.__branches.push({resident,available,visits});",
  );
  const bands = "    const bands = rows ? Math.ceil(rowSpan / rows) : 0;";
  assert.equal(source.split(bands).length, 2);
  source = source.replace(
    bands,
    bands + "\n    globalThis.__rows.push({rows,bands,rowSpan,fixed,tailUpper});",
  );
  const retirement = /\bretiredBytes\s*\+=\s*amount;/g;
  assert.ok([...source.matchAll(retirement)].length <= 1);
  source = source.replace(
    retirement,
    "(retiredBytes += amount,globalThis.__retirements.push({paintId:p.source.paintId,amount,R:retiredBytes,resident,peak,visits,whole:typeof whole==='boolean'?whole:null}));",
  );
  const result = ts.transpileModule(source, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  assert.equal(result.diagnostics.length, 0);
  return new vm.Script(result.outputText);
}
const rawScript = compile(raw),
  previousScript = compile(previous.source),
  candidateScript = compile(candidate.source);

// Reuse only the public fixture declarations; do not import or run its tests.
const fixtureSource = await readFile(
  new URL("./trace-planner-prefix-retirement.test.mjs", import.meta.url),
  "utf8",
);
const fixtureTree = ts.createSourceFile(
  "public-fixtures.mjs",
  fixtureSource,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.JS,
);
let baseFixture;
function findFixture(node) {
  if (
    ts.isVariableDeclaration(node) &&
    node.name.getText(fixtureTree) === "fixture" &&
    ts.isNoSubstitutionTemplateLiteral(node.initializer)
  )
    baseFixture = node.initializer.text;
  ts.forEachChild(node, findFixture);
}
findFixture(fixtureTree);
assert.equal(typeof baseFixture, "string", "PUBLIC_FIXTURE_DECLARATION_REQUIRED");
assert.ok(baseFixture.includes("// Input-only accounting."));
const fixtures =
  baseFixture.slice(0, baseFixture.indexOf("// Input-only accounting.")) +
  `
function single(length=64,typed=false,width=128,height=2){const input=pair(width,height);input.paints.splice(1);input.paints[0].support=range(length);input.paints[0].clipped=range(length);if(typed)for(const key of fields)input.paints[0][key]=new Uint32Array(input.paints[0][key]);return input;}
// Independent input ledger: no candidate helper, charged resident, or manifest
// participates in calculating the amounts. Caller aliases are counted by field.
function ledger(input){let D=0,R=0,prefix=true;const events=[];for(const p of input.paints){if(p.source.kind.startsWith('text-'))prefix=false;
 for(const key of fields){const L=p[key].length;if(input.width*input.height<=2**24&&L>=64)D+=4*L-96;}
 let amount=0;for(const key of (prefix?fields:['clipped','fullyClearedPixels'])){const L=p[key].length;amount+=input.width*input.height<=2**24&&L>=64?96+4*L:32+8*L;}
 R+=amount;events.push({paintId:p.source.paintId,amount,R,whole:prefix});}return {D,R,events};}
function report(input){const independent=ledger(input),result=capture(()=>exports.planTextCompositions(input));return {independent,result,completed:__completed,charges:__charges,branches:__branches,rows:__rows,retirements:__retirements,attempts:__attempts,failures:__failures,frozen:!result.threw&&frozen(result.value)};}
`;
function context(script = candidateScript, flags = {}) {
  const scope = vm.createContext({
    exports: {},
    __completed: [],
    __charges: [],
    __branches: [],
    __rows: [],
    __retirements: [],
    __attempts: [],
    __failures: [],
    __retireArgs: [],
    __tamperCalls: 0,
    ...flags,
  });
  vm.runInContext(fixtures, scope);
  script.runInContext(scope);
  return scope;
}
function execute(code, script = candidateScript, scope = context(script)) {
  return structuredClone(vm.runInContext(`(()=>{${code}})()`, scope, { timeout: 10000 }));
}
const limited = { threw: true, message: "PDF_RASTER_LIMIT", typeError: false };
const unverified = { threw: true, message: "PDF_TEXT_COMPOSITION_NOT_VERIFIED", typeError: false };
const outcomes = (value) => ({ pairs: value.pairs, eligiblePaintIds: value.eligiblePaintIds });
function preserves(actual, oracle) {
  assert.equal(oracle.result.threw, false, "RAW_SUCCESS_PREMISE");
  assert.equal(actual.result.threw, false);
  assert.deepEqual(outcomes(actual.result.value), outcomes(oracle.result.value));
  assert.equal(actual.result.value.stats.visits, oracle.result.value.stats.visits);
  assert.equal(actual.frozen, true);
}
function checkLedger(actual, oracle) {
  assert.equal(actual.completed.length, oracle.completed.length, "ALL_COMPLETED_PAINTS_OBSERVED");
  assert.deepEqual(
    actual.retirements.map(({ paintId, amount, R, whole }) => ({ paintId, amount, R, whole })),
    actual.independent.events,
  );
  for (let i = 0; i < actual.completed.length; i++) {
    const event = actual.completed[i];
    assert.equal(
      event.resident + event.D + event.R,
      oracle.completed[i].resident,
      "RAW_EQUIVALENCE_AT_COMPLETED_PAINT_ONLY",
    );
  }
}
function checkPeak(actual) {
  assert.equal(actual.result.threw, false);
  assert.equal(
    actual.result.value.stats.peakBytes,
    Math.max(...actual.charges.map((event) => event.resident)),
  );
  for (const event of actual.retirements) {
    assert.ok(event.resident <= event.peak);
    assert.ok(
      actual.charges.some((charge) => charge.peak === event.peak),
      "EVENT_PEAK_SEEN_IN_CHARGE_TRACE",
    );
  }
}

test("off/default/undefined preserve all four code and manifest snapshots", async () => {
  const snapshots = [
    [{}, PIN, "881b79bf05cdd1d6b5a25c5ac8d43f4f6d84d0bca3a5409abe305ac4d12c17fa"],
    [
      { enabled: true },
      "dc60eb3593aad47cb2e6d0e506157a87d9e35783a0edb014a9ab51c2b4563bb4",
      "218170a38f8174a6fb9f3ce3684bc239ffbefba790f602be0eca96f1844a0ea4",
    ],
    [
      { enabled: true, preserveSelection: true },
      "c7c77311fb42a4f6fdef7ec4e9a5d75f30d0ddd232150121f92d9150c82781cc",
      "6f2a7a0542091c5eba3b0e784868e707f0836c68f6cb8dd5439f5da7ced324e8",
    ],
    [
      prefixOptions,
      "311cf5c1ba7e2e1ccb9699e07fa2104e4ad271cff1f94e0d6f20617c854de006",
      "559ea53e265b132f47df85fa91e843a69bd0007ceac51bd59f81311b1ab94add",
    ],
  ];
  for (const [options, codeHash, manifestHash] of snapshots)
    for (const flag of ["omitted", undefined, false]) {
      const { source, plugin } = await project({
        ...options,
        ...(flag === "omitted" ? {} : { retireValidationOnly: flag }),
      });
      assert.equal(hash(source), codeHash);
      assert.equal(hash(JSON.stringify(plugin.manifest)), manifestHash);
      assert.equal(Object.hasOwn(plugin.manifest, "retireValidationOnly"), false);
    }
});
test("bad flags and each missing prerequisite reject before file access", async () => {
  const missingRoot = resolve(root, "__synthetic_missing_validation_root__");
  for (const options of [
    { ...prefixOptions, enabled: false, retireValidationOnly: true },
    { ...prefixOptions, preserveSelection: false, retireValidationOnly: true },
    { ...prefixOptions, retirePrefix: false, retireValidationOnly: true },
    ...[1, null, "true", {}].map((retireValidationOnly) => ({
      ...prefixOptions,
      retireValidationOnly,
    })),
  ])
    await assert.rejects(factory({ root: missingRoot, ...options }), {
      message: "PLANNER_COMPACT_CANDIDATE_PREMISE",
    });
});
test("new manifest, inverse, syntax, unique assignment and single application", async () => {
  const { source, plugin } = await project({ ...prefixOptions, retireValidationOnly: true });
  assert.equal(plugin.manifest.retireValidationOnly, true);
  assert.equal(plugin.manifest.retirePrefix, true);
  assert.equal(plugin.manifest.outputSHA256, hash(source));
  assert.notEqual(hash(source), hash(previous.source));
  let inverse = source;
  for (const { before, after } of [...plugin.manifest.edits].reverse()) {
    assert.equal(inverse.split(after).length, 2);
    inverse = inverse.replace(after, () => before);
  }
  assert.equal(inverse, raw);
  assert.equal(plugin.manifest.inverseSHA256, PIN);
  assert.equal([...source.matchAll(/\bretiredBytes\s*\+=\s*amount;/g)].length, 1);
  parse(source);
  assert.throws(() => plugin.transform(raw, id));
});
test("nine downstream guards stay identical and no downstream clipped/clear read exists", () => {
  const current = locate(candidate.source),
    baseline = locate(previous.source);
  assert.equal(current.reads.length, 9);
  assert.deepEqual(
    current.reads.map((node) => node.getText(current.tree)),
    baseline.reads.map((node) => node.getText(baseline.tree)),
  );
  assert.deepEqual(
    current.properties.filter((node) => ["clipped", "fullyClearedPixels"].includes(node.name.text)),
    [],
  );
});
test("independent cumulative D+R bound is exact and safely representable", () => {
  const bound = 4n * 100000n * (32n + 8n * 32000000n);
  assert.equal(bound, 102400012800000n);
  assert.ok(bound + 128n * 2n ** 20n < BigInt(Number.MAX_SAFE_INTEGER));
});

test("single text: compact/plain/typed/63/64/65/empty/area-cutoff independent amounts and peaks", () => {
  const cases = [
    ["single(64)", 320, 384, 3734, 3670, 449],
    ["single(64,true)", 320, 384, 3222, 3158, 449],
    ["single(63)", 0, 568, 4022, 3958, 443],
    ["single(65)", 328, 388, 3758, 3694, 455],
    ["single(0)", 0, 64, 2006, 1942, 66],
    ["single(64,false,16384,1025)", 0, 576, 4054, 3990, 449],
  ];
  for (const [input, D, R, oldPeak, newPeak, visits] of cases) {
    const code = `return report(${input});`,
      oracle = execute(code, rawScript),
      old = execute(code, previousScript),
      actual = execute(code);
    assert.deepEqual(old.result.value.stats, { peakBytes: oldPeak, visits });
    assert.equal(actual.independent.D, D);
    assert.equal(actual.independent.R, R);
    preserves(actual, oracle);
    assert.deepEqual(actual.result.value.stats, { peakBytes: newPeak, visits });
    assert.deepEqual(actual.completed[0].fields, [
      input.includes("(0)") ? 0 : input.includes("(63)") ? 63 : input.includes("(65)") ? 65 : 64,
      null,
      0,
      null,
    ]);
    checkLedger(actual, oracle);
    checkPeak(actual);
  }
});
test("no-text whole retirement remains byte-for-byte equal in observable results", () => {
  for (const input of [
    "geometry(0)",
    "geometry(63)",
    "geometry(64)",
    "geometry(65,true)",
    "twoGeometry() ",
  ]) {
    const code = `return report(${input});`,
      old = execute(code, previousScript),
      actual = execute(code);
    assert.deepEqual(actual.result, old.result);
    assert.deepEqual(actual.completed, old.completed);
    assert.deepEqual(
      actual.retirements.map(({ amount, R }) => ({ amount, R })),
      old.retirements.map(({ amount, R }) => ({ amount, R })),
    );
    assert.ok(actual.retirements.every((event) => event.whole === true));
    checkPeak(actual);
  }
});
for (const [kind, input, oldPeak, newPeak, visits] of [
  ["pair dense", "pair()", 10854, 10086, 1176],
  ["pair band", "pair(128,2,10900)", 9744, 8976, 1187],
  ["prefix dense", "prefixPair('dense')", 12593, 11825, 1573],
  ["prefix band", "prefixPair('band')", 11500, 10732, 1584],
  ["prefix rows", "prefixPair('rows')", 11508, 10740, 1594],
])
  test(`${kind}: raw outcomes, visits and selection with independent D+R ledger`, () => {
    const code = `return report(${input});`,
      oracle = execute(code, rawScript),
      old = execute(code, previousScript),
      actual = execute(code);
    assert.deepEqual(old.result.value.stats, { peakBytes: oldPeak, visits });
    preserves(actual, oracle);
    assert.deepEqual(actual.result.value.stats, { peakBytes: newPeak, visits });
    checkLedger(actual, oracle);
    checkPeak(actual);
    assert.equal(actual.independent.D, kind.startsWith("prefix") ? 960 : 640);
    assert.equal(actual.independent.R, kind.startsWith("prefix") ? 1536 : 768);
    assert.equal(actual.branches[0].resident, kind.startsWith("prefix") ? 8294 : 6572);
    assert.equal(actual.branches[0].available, oracle.branches[0].available);
    assert.deepEqual(actual.rows, oracle.rows);
    const text = actual.completed.slice(kind.startsWith("prefix") ? 1 : 0);
    assert.deepEqual(
      text.map((event) => event.fields),
      [
        [64, null, 0, null],
        [64, null, 0, null],
      ],
    );
    assert.ok(Object.is(actual.result.value.pairs[0].pixels[0], -0));
  });
test("unsafe clipped subset and nonempty clear remain unsafe before being retired", () => {
  for (const typed of [false, true])
    for (const change of [
      "input.paints[0].clipped=range(63);",
      "input.paints[0].fullyClearedPixels=[0];",
      "input.paints[0].fullyClearedPixels=range(64);",
    ]) {
      const code = `const input=pair();${change}${typed ? "input.paints[0].clipped=new Uint32Array(input.paints[0].clipped);" : ""}return report(input);`,
        oracle = execute(code, rawScript),
        actual = execute(code);
      preserves(actual, oracle);
      assert.deepEqual(outcomes(actual.result.value), { pairs: [], eligiblePaintIds: [] });
      checkLedger(actual, oracle);
      assert.deepEqual(actual.completed[0].fields, [64, null, 0, null]);
    }
});
test("first text variants close whole retirement; all later geometry/image support and opaque stay live", () => {
  for (const variant of ["empty", "unsafe", "stroke", "mode1", "boundary"]) {
    const code = `const input=prefixPair('dense',30000),first=paint(200,4,0,1,1,[]);
      if('${variant}'!=='empty')first.support=first.clipped=[0];
      if('${variant}'==='unsafe')first.sourceSlot.advance=[0,0];
      if('${variant}'==='stroke')first.source.kind='text-stroke';
      if('${variant}'==='mode1')first.sourceSlot.state.mode=1;
      if('${variant}'==='boundary')first.boundaryContact=true;
      const image=geometry().paints[0];image.source.paintId=201;image.source.kind='image';image.opaqueOverwritePixels=[0];
      const stroke=geometry(0).paints[0];stroke.source.paintId=101;stroke.source.kind='geometry-stroke';
      input.paints.splice(1,0,stroke,first,image);return report(input);`;
    const actual = execute(code),
      oracle = execute(code, rawScript);
    preserves(actual, oracle);
    checkLedger(actual, oracle);
    assert.deepEqual(
      actual.completed.slice(0, 2).map((event) => event.fields),
      [
        [null, null, null, null],
        [null, null, null, null],
      ],
    );
    assert.ok(
      actual.completed
        .slice(2)
        .every(
          (event) =>
            event.fields[0] !== null &&
            event.fields[1] === null &&
            event.fields[2] !== null &&
            event.fields[3] === null,
        ),
    );
    assert.deepEqual(actual.completed.find((event) => event.paintId === 201).fields, [
      64,
      null,
      1,
      null,
    ]);
  }
});
test("suffix geometry masks an adjacent pair: shared ink vs disjoint control in dense and band", () => {
  // Keep A/B adjacent and give both a private pixel. The final geometry is
  // the only difference between the shared-ink failure and disjoint success.
  for (const cap of [20000, 7500])
    for (const geometryPixel of [1, 3]) {
      const code = `const input=pair(128,2,${cap});input.paints[0].support=input.paints[0].clipped=[0,1];input.paints[1].support=input.paints[1].clipped=[1,2];
      const g=geometry(1).paints[0];g.source.paintId=100;g.support=g.clipped=g.fullyClearedPixels=[${geometryPixel}];input.paints.push(g);return report(input);`;
      const oracle = execute(code, rawScript),
        actual = execute(code);
      preserves(actual, oracle);
      assert.equal(oracle.rows.length, cap === 7500 ? 1 : 0, "DENSE_AND_BAND_FIXTURE_PREMISE");
      assert.equal(actual.result.value.pairs.length, geometryPixel === 1 ? 0 : 1);
      assert.deepEqual(actual.completed[2].fields, [1, null, 0, null]);
      checkLedger(actual, oracle);
    }
});
test("text opaque shared-pixel rejection is preserved in dense and band paths", () => {
  for (const cap of [20000, 10900]) {
    const baseline = execute(`return report(pair(128,2,${cap}));`);
    assert.equal(baseline.result.value.pairs.length, 1);
    const code = `const input=pair(128,2,${cap});input.paints[0].opaqueOverwritePixels=[-0];return report(input);`;
    const oracle = execute(code, rawScript),
      actual = execute(code);
    preserves(actual, oracle);
    assert.deepEqual(outcomes(actual.result.value), { pairs: [], eligiblePaintIds: [] });
    assert.deepEqual(actual.completed[0].fields, [64, null, 1, null]);
    checkLedger(actual, oracle);
  }
});
test("exact and one-short caps use branch-invariant single-text history", () => {
  // There is no candidate pair, hence no dense/band branch change at these caps.
  for (const [input, cap, visits] of [
    ["single(64)", 3670, 449],
    ["single(64,true)", 3158, 449],
    ["single(0)", 1942, 66],
  ]) {
    const exact = execute(
      `const input=${input};input.limits.peakBytes=${cap};return report(input);`,
    );
    assert.deepEqual(exact.result.value?.stats, { peakBytes: cap, visits });
    assert.deepEqual(exact.branches, []);
    checkPeak(exact);
    const short = execute(
      `const input=${input};input.limits.peakBytes=${cap - 1};return report(input);`,
    );
    assert.deepEqual(short.result, limited);
    assert.deepEqual(short.retirements, []);
    const old = execute(
      `const input=${input};input.limits.peakBytes=${cap};return report(input);`,
      previousScript,
    );
    assert.deepEqual(old.result, limited, "NEW_SUCCESS_IS_AN_ALLOWED_RESOURCE_DOMAIN_ADVANCE");
  }
});
test("pair peak caps are re-evaluated under their own raw-selected branch", () => {
  //10086 is the high-cap dense peak, but cap10086 selects raw band. It is not
  // an exact-cap assertion. Both10086 and10085 must select the same raw band.
  for (const cap of [10086, 10085, 11307, 11308]) {
    const code = `return report(pair(128,2,${cap}));`,
      oracle = execute(code, rawScript),
      actual = execute(code);
    assert.equal(actual.branches[0].available, cap - 7980);
    assert.equal(actual.rows.length, oracle.rows.length);
    assert.equal(actual.result.threw, false);
    assert.equal(actual.result.value.stats.peakBytes, cap < 11308 ? 8976 : 10086);
    if (!oracle.result.threw) preserves(actual, oracle);
    else {
      assert.deepEqual(oracle.result, limited, "RAW_CAP_FAILURE_IS_NOT_SUCCESS_EQUIVALENCE");
      const sufficientRaw = execute("return report(pair());", rawScript);
      assert.deepEqual(outcomes(actual.result.value), outcomes(sufficientRaw.result.value));
    }
    checkPeak(actual);
  }
});
test("a cap failure during B projection keeps A credit and gives B none", () => {
  //A completed: original projected3990, D320, partial R384 =>3286;
  //n=2 adds128 =>3414. B's clipped reservation reaches5738 > cap5700.
  const value = execute("const input=pair();input.limits.peakBytes=5700;return report(input);");
  assert.deepEqual(value.result, limited);
  assert.deepEqual(
    value.completed.map((event) => event.paintId),
    [41],
  );
  assert.deepEqual(
    value.retirements.map(({ paintId, amount, R }) => ({ paintId, amount, R })),
    [{ paintId: 41, amount: 384, R: 384 }],
  );
});
test("all four repeat whole/partial combinations reject without a second credit", () => {
  for (const firstWhole of [false, true])
    for (const secondWhole of [false, true]) {
      const input = firstWhole ? "geometry()" : "single()",
        target = firstWhole ? 1 : 41;
      const scope = context(candidateScript, { __repeat: secondWhole, __targetId: target });
      const value = execute(`return report(${input});`, candidateScript, scope);
      assert.deepEqual(value.result, unverified);
      assert.equal(value.retirements.length, 1);
      assert.equal(value.retirements[0].whole, firstWhole);
      assert.equal(value.failures.length, 1);
      assert.deepEqual(value.failures[0], {
        paintId: target,
        resident: value.retirements[0].resident,
        R: value.retirements[0].R,
        fields: firstWhole ? [null, null, null, null] : [64, null, 0, null],
      });
    }
});
test("partial R overflow and insufficient resident, plus whole overflow, are atomic", () => {
  for (const [input, flags, target, resident, R] of [
    ["single()", { __overflow: true }, 41, 3670, Number.MAX_SAFE_INTEGER],
    ["single()", { __smallResident: true }, 41, 1, 0],
    ["geometry()", { __overflow: true }, 1, 2490, Number.MAX_SAFE_INTEGER],
  ]) {
    const scope = context(candidateScript, flags),
      value = execute(`return report(${input});`, candidateScript, scope);
    assert.deepEqual(value.result, unverified);
    assert.deepEqual(value.retirements, []);
    assert.deepEqual(value.failures, [{ paintId: target, resident, R, fields: [64, 64, 0, 0] }]);
  }
});
test("failed B has no credit after malformed/subset/id/boundary/final-step failures", () => {
  for (const [change, error] of [
    ["input.paints[1].clipped[63]=125;", unverified],
    ["input.paints[1].clipped=range(64,63);", unverified],
    ["input.paints[1].source.paintId=41;", unverified],
    ["input.paints[1].boundaryContact='bad';", unverified],
    ["input.limits.visits=897;", limited],
  ]) {
    const code = `const input=pair();${change}return report(input);`,
      oracle = execute(code, rawScript),
      actual = execute(code);
    assert.deepEqual(oracle.result, error);
    assert.deepEqual(actual.result, error);
    assert.deepEqual(
      actual.completed.map((event) => event.paintId),
      [41],
    );
    assert.deepEqual(
      actual.retirements.map(({ paintId, amount, R }) => ({ paintId, amount, R })),
      [{ paintId: 41, amount: 384, R: 384 }],
    );
  }
});
test("caller aliases are separate owned copies; caller values/descriptors/prototypes stay intact", () => {
  for (const typed of [false, true]) {
    const code = `const input=prefixPair();for(const p of input.paints){if(${typed})p.support=new Uint32Array(p.support);p.clipped=p.support;const empty=${typed ? "new Uint32Array()" : "[]"};p.opaqueOverwritePixels=p.fullyClearedPixels=empty;}
    const refs=input.paints.map(p=>fields.map(key=>p[key])),snap=refs.map(lists=>lists.map(list=>({proto:Object.getPrototypeOf(list),desc:JSON.stringify(Object.getOwnPropertyDescriptors(list)),values:Array.from(list)})));
    const value=report(input);let unchanged=true;for(let p=0;p<input.paints.length;p++)for(let f=0;f<4;f++){const list=input.paints[p][fields[f]],s=snap[p][f];unchanged&&=list===refs[p][f]&&Object.getPrototypeOf(list)===s.proto&&JSON.stringify(Object.getOwnPropertyDescriptors(list))===s.desc&&JSON.stringify(Array.from(list))===JSON.stringify(s.values);}
    return {value,unchanged};`;
    const oracle = execute(code, rawScript),
      actual = execute(code);
    preserves(actual.value, oracle.value);
    checkLedger(actual.value, oracle.value);
    assert.equal(actual.unchanged, true);
    assert.equal(actual.value.independent.R, 1536);
  }
});
test("successful and failed calls reset R, D, prefixOpen, resident and peak", () => {
  for (const input of ["geometry(0)", "pair()"]) {
    const fresh = execute(`return exports.planTextCompositions(${input});`);
    for (const before of [
      "exports.planTextCompositions(prefixPair());",
      "const bad=pair();bad.paints[1].clipped[63]=125;capture(()=>exports.planTextCompositions(bad));",
    ])
      assert.deepEqual(execute(before + `return exports.planTextCompositions(${input});`), fresh);
  }
  assert.deepEqual(execute("return exports.planTextCompositions(pair()).stats;"), {
    peakBytes: 10086,
    visits: 1176,
  });
});
test("late global/typed/inherited length tampering preserves both retirement paths", () => {
  for (const input of ["single()", "geometry()"]) {
    const scope = context(candidateScript, { __tamper: true }),
      actual = execute(
        `const value=report(${input});return {value,calls:__tamperCalls};`,
        candidateScript,
        scope,
      ),
      reference = execute(`return report(${input});`);
    assert.equal(actual.calls, 0);
    assert.equal(actual.value.result.threw, false);
    assert.deepEqual(actual.value.result, reference.result);
    assert.deepEqual(actual.value.retirements, reference.retirements);
  }
});
test("no-candidate early return still retires validation lists of nonadjacent text", () => {
  const code =
    "const input=pair(),g=geometry(0).paints[0];g.source.paintId=100;input.paints.splice(1,0,g);return report(input);";
  const oracle = execute(code, rawScript),
    actual = execute(code);
  preserves(actual, oracle);
  assert.deepEqual(actual.branches, []);
  assert.deepEqual(outcomes(actual.result.value), { pairs: [], eligiblePaintIds: [] });
  checkLedger(actual, oracle);
  checkPeak(actual);
});
test("negative virtual available remains valid with partial and whole credits", () => {
  const setup =
    "const input=pair(1,256,14000);input.paints[0].support=input.paints[0].clipped=range(128);input.paints[1].support=input.paints[1].clipped=range(128,128);const g=geometry().paints[0];g.source.paintId=100;input.paints.unshift(g);";
  const old = execute(setup + "return report(input);", previousScript),
    actual = execute(setup + "return report(input);");
  assert.deepEqual(old.result.value.stats, { peakBytes: 13599, visits: 3865 });
  assert.equal(actual.independent.D, 1984);
  assert.equal(actual.independent.R, 768 + 2 * (96 + 4 * 128 + 32));
  assert.deepEqual(actual.branches, [{ resident: 10854, available: -886, visits: 2058 }]);
  assert.deepEqual(actual.result.value.stats, { peakBytes: 12319, visits: 3865 });
  assert.deepEqual(outcomes(actual.result.value), outcomes(old.result.value));
  assert.deepEqual(actual.rows, old.rows);
  checkPeak(actual);
});
test("each downstream guard rejects an actually retired validation-only tombstone", () => {
  const names = [
    "p.support",
    "p.support",
    "paint.support",
    "paints[i].support",
    "paint.support",
    "paint.support",
    "paint.opaqueOverwritePixels",
    "paints[i].support",
    "p.opaqueOverwritePixels",
  ];
  const { tree, reads } = locate(candidate.source);
  assert.equal(reads.length, 9);
  for (let index = 0; index < 9; index++) {
    assert.equal(reads[index].arguments[0].getText(tree), names[index]);
    const script = compile(candidate.source, { forcedRead: index }),
      actual = execute(
        `return report(prefixPair('${index < 2 || index === 8 ? "dense" : "band"}'));`,
        script,
      );
    assert.deepEqual(actual.completed[1].fields, [64, null, 0, null]);
    assert.deepEqual(actual.result, unverified);
  }
});
