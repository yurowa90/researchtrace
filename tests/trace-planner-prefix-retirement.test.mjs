// Public synthetic pretests. No native, private-document or RSS claim is made.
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
async function project(options = {}) {
  const plugin = await factory({ root, ...options });
  plugin.configResolved({ server: { hmr: false } });
  const source = plugin.transform(raw, id).code;
  plugin.assertApplied();
  return { source, plugin };
}
const dOnly = await project({ enabled: true, preserveSelection: true });
// An ignored retirePrefix flag still loads the real existing candidate. The
// behavioral assertions below must fail, rather than failing on API absence.
const retiring = await project({ enabled: true, preserveSelection: true, retirePrefix: true });

function syntax(source) {
  const tree = ts.createSourceFile(id, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  assert.equal(tree.parseDiagnostics.length, 0, "TRANSFORM_PARSE_PREMISE");
  return tree;
}
function locate(source) {
  const tree = syntax(source),
    loops = [],
    helpers = [],
    reads = [];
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
  };
}
const storedFields = "[p.support,p.clipped,p.opaqueOverwritePixels,p.fullyClearedPixels]";
function compile(source, { forcedRead = -1 } = {}) {
  const { tree, loop, helper, reads } = locate(source),
    edits = [];
  // Completed-paint observations occur after a possible retirement. No claim
  // of resident+D+R equality is made while a compact list is still being copied.
  edits.push({
    position: loop.statement.end - 1,
    text: `
    globalThis.__completed.push({paintId:p.source.paintId,resident,peak,visits,
      D:typeof compactSavedBytes==='number'?compactSavedBytes:0,R:typeof retiredBytes==='number'?retiredBytes:0,
      fields:${storedFields}.map(value=>value===null?null:value.length)});
    if(globalThis.__doubleRetire&&typeof retirePaint==='function'&&p.source.paintId===1)retirePaint(p);
  `,
  });
  if (helper && ts.isBlock(helper.body))
    edits.push({
      position: helper.body.getStart(tree) + 1,
      text: `
    globalThis.__retireArgs.push(p);
    if(globalThis.__unsafeR)retiredBytes=Number.MAX_SAFE_INTEGER;
    globalThis.__attempts.push({resident,R:retiredBytes,fields:${storedFields}.map(value=>value===null?null:value.length)});
    if(globalThis.__tamper){
      ArrayBuffer.isView=()=>{globalThis.__tamperCalls++;throw Error('late isView');};
      Object.defineProperty(nativeF32,Symbol.hasInstance,{value(){globalThis.__tamperCalls++;throw Error('late hasInstance');},configurable:true});
      Object.defineProperty(Object.getPrototypeOf(nativeF32.prototype),'length',{get(){globalThis.__tamperCalls++;throw Error('late length');},configurable:true});
    }
    try {
  `,
    });
  if (helper && ts.isBlock(helper.body))
    edits.push({
      position: helper.body.end - 1,
      text: `
    } catch (error) {
      globalThis.__retireFailures.push({resident,R:retiredBytes,fields:${storedFields}.map(value=>value===null?null:value.length)});
      throw error;
    }
  `,
    });
  if (forcedRead >= 0 && reads[forcedRead]) {
    const argument = reads[forcedRead].arguments[0];
    edits.push({ position: argument.getStart(tree), end: argument.end, text: "paints[0].support" });
  }
  for (const edit of edits.sort((a, b) => b.position - a.position))
    source = source.slice(0, edit.position) + edit.text + source.slice(edit.end ?? edit.position);
  const charge = "    resident += bytes;\n    peak = Math.max(peak, resident);";
  assert.equal(source.split(charge).length, 2, "UNCHANGED_CHARGE_SEAM");
  source = source.replace(
    charge,
    charge + "\n    globalThis.__charges.push({bytes,resident,peak,visits});",
  );
  source = source.replace(
    /^  const available = [^\n]+;$/m,
    (line) => line + "\n  globalThis.__branches.push({resident,available,visits});",
  );
  const bands = "    const bands = rows ? Math.ceil(rowSpan / rows) : 0;";
  assert.equal(source.split(bands).length, 2, "UNCHANGED_ROWS_SEAM");
  source = source.replace(
    bands,
    bands + "\n    globalThis.__rows.push({rows,bands,rowSpan,fixed,tailUpper});",
  );
  const retirement = /\bretiredBytes\s*\+=\s*amount;/g;
  assert.ok([...source.matchAll(retirement)].length <= 1, "AT_MOST_ONE_RETIREMENT_ASSIGNMENT");
  source = source.replace(
    retirement,
    "(retiredBytes += amount, globalThis.__retirements.push({resident,R:retiredBytes,peak,visits}));",
  );
  const result = ts.transpileModule(source, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  assert.equal(result.diagnostics.length, 0, "HARNESS_TRANSPILE_PREMISE");
  return new vm.Script(result.outputText);
}
const rawScript = compile(raw),
  dScript = compile(dOnly.source),
  retireScript = compile(retiring.source);
const fixture = `
const nativeF32=Float32Array;
const fields=['support','clipped','opaqueOverwritePixels','fullyClearedPixels'];
const range=(length,start=0)=>Array.from({length},(_,i)=>start+i);
function state(){return {fontRef:'F',fontSize:10,fontMatrix:[0.001,0,0,0.001,0,0],deviceTextMatrix:[1,0,0,-1,0,4],hscale:1,charSpacing:0,wordSpacing:0,rise:0,mode:0,fillAlpha:1,strokeAlpha:1};}
function paint(id,ordinal,origin,advance,end,support){return {source:{paintId:id,operatorOrder:12,callOrdinal:ordinal,glyphOrdinal:ordinal,kind:'text-fill'},
 sourceSlot:{rawIndex:ordinal,glyphWidth:advance*100,origin:[origin,3],advance:[advance,0],end:[end,3],tjBefore:[],state:state()},
 signature:'same-native-state',support:support.slice(),clipped:support.slice(),opaqueOverwritePixels:[],fullyClearedPixels:[],boundaryContact:false};}
function pair(width=128,height=2,cap=20000){return {policy:'source-faithful',width,height,paints:[
 paint(41,0,310.12499625,2.8749997499999997,312.999996,[-0,...range(63,1)]),
 paint(7,1,312.999996,5.7499994999999995,318.7499955,[0,...range(63,64)])],limits:{peakBytes:cap,visits:8_000_000}};}
function geometry(length=64,typed=false,width=128,height=1){const list=range(length),copy=value=>typed?new Uint32Array(value):value.slice();return {width,height,paints:[{
 source:{paintId:1,operatorOrder:0,callOrdinal:0,glyphOrdinal:null,kind:'geometry-fill'},signature:'',support:copy(list),clipped:copy(list),opaqueOverwritePixels:[],fullyClearedPixels:[],boundaryContact:false}],limits:{peakBytes:128*2**20,visits:8_000_000}};}
function prefixPair(kind='dense',cap){const input=pair(128,kind==='rows'?32:2,cap??(kind==='dense'?15000:kind==='rows'?18000:14000));
 if(kind==='rows')for(const p of input.paints)for(const key of ['support','clipped'])p[key]=p[key].map(pixel=>pixel<32?pixel:pixel+256);
 const g=geometry().paints[0];g.source.paintId=100;input.paints.unshift(g);return input;}
function twoGeometry(){const input=geometry(),b=geometry().paints[0];b.source.paintId=2;input.paints.push(b);return input;}
function capture(fn){try{return {threw:false,value:fn()};}catch(error){return {threw:true,message:error?.message,typeError:error instanceof TypeError};}}
function frozen(value){return [value,value.stats,value.pairs,value.eligiblePaintIds,...value.pairs,...value.pairs.map(p=>p.pixels)].every(Object.isFrozen);}
// Input-only accounting. Borrowed storage is deliberately absent from R.
function expected(input){let D=0,R=0,prefix=true;const retirements=[];for(const p of input.paints){if(p.source.kind.startsWith('text-'))prefix=false;let amount=0;
 for(const key of fields){const L=p[key].length,compact=input.width*input.height<=2**24&&L>=64;if(compact)D+=4*L-96;if(prefix)amount+=compact?96+4*L:32+8*L;}
 if(prefix){R+=amount;retirements.push({paintId:p.source.paintId,amount,R});}}return {D,R,retirements};}
function report(input){const independent=expected(input),result=capture(()=>exports.planTextCompositions(input));return {independent,result,
 completed:__completed,charges:__charges,branches:__branches,rows:__rows,retirements:__retirements,attempts:__attempts,retireFailures:__retireFailures,
 frozen:!result.threw&&frozen(result.value)};}
`;
function context(script = retireScript, flags = {}) {
  const scope = vm.createContext({
    exports: {},
    __completed: [],
    __charges: [],
    __branches: [],
    __rows: [],
    __retirements: [],
    __attempts: [],
    __retireArgs: [],
    __retireFailures: [],
    __tamperCalls: 0,
    ...flags,
  });
  vm.runInContext(fixture, scope);
  script.runInContext(scope);
  return scope;
}
function execute(code, script = retireScript, scope = context(script)) {
  return structuredClone(vm.runInContext(`(()=>{${code}})()`, scope, { timeout: 10000 }));
}
const limited = { threw: true, message: "PDF_RASTER_LIMIT", typeError: false };
const unverified = { threw: true, message: "PDF_TEXT_COMPOSITION_NOT_VERIFIED", typeError: false };
const outcomes = (value) => ({ pairs: value.pairs, eligiblePaintIds: value.eligiblePaintIds });
function preserve(actual, oracle) {
  assert.equal(oracle.result.threw, false, "RAW_SUCCESS_PREMISE");
  assert.equal(actual.result.threw, false, "RAW_SUCCESS_MUST_REMAIN_SUCCESS");
  assert.deepEqual(outcomes(actual.result.value), outcomes(oracle.result.value));
  assert.equal(actual.result.value.stats.visits, oracle.result.value.stats.visits);
  assert.equal(actual.frozen, true);
}
function checkHistory(actual) {
  assert.equal(actual.result.threw, false);
  assert.equal(
    actual.result.value.stats.peakBytes,
    Math.max(...actual.charges.map((event) => event.resident)),
    "PEAK_IS_HISTORIC_MAXIMUM",
  );
  for (const retirement of actual.retirements) {
    const previous = actual.charges.filter((event) => event.visits <= retirement.visits).at(-1);
    assert.equal(retirement.peak, previous.peak, "RETIREMENT_DOES_NOT_LOWER_PEAK");
  }
}

test("contract: retirePrefix omitted/false retain all three existing code and manifest hashes", async () => {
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
  ];
  for (const [options, codeHash, manifestHash] of snapshots)
    for (const flag of [undefined, false]) {
      const { source, plugin } = await project({
        ...options,
        ...(flag === undefined ? {} : { retirePrefix: flag }),
      });
      assert.equal(hash(source), codeHash);
      assert.equal(hash(JSON.stringify(plugin.manifest)), manifestHash);
      assert.equal(Object.hasOwn(plugin.manifest, "retirePrefix"), false);
    }
});
test("contract: illegal flags/combinations reject before file reading", async () => {
  const missingRoot = resolve(root, "__synthetic_missing_retirement_root__");
  for (const options of [
    { enabled: false, preserveSelection: false, retirePrefix: true },
    { enabled: true, preserveSelection: false, retirePrefix: true },
    { enabled: false, preserveSelection: true, retirePrefix: true },
    ...[1, null, "true", {}].map((retirePrefix) => ({
      enabled: true,
      preserveSelection: true,
      retirePrefix,
    })),
  ])
    await assert.rejects(factory({ root: missingRoot, ...options }), {
      message: "PLANNER_COMPACT_CANDIDATE_PREMISE",
    });
});
test("contract: enabled retirement manifest, reversible edits, syntax and single application", async () => {
  const { source, plugin } = await project({
    enabled: true,
    preserveSelection: true,
    retirePrefix: true,
  });
  assert.equal(plugin.manifest.retirePrefix, true);
  assert.equal(plugin.manifest.preserveSelection, true);
  assert.equal(plugin.manifest.rawSHA256, PIN);
  assert.equal(plugin.manifest.outputSHA256, hash(source));
  assert.notEqual(hash(source), hash(dOnly.source));
  let inverse = source;
  for (const { before, after } of [...plugin.manifest.edits].reverse()) {
    assert.equal(inverse.split(after).length, 2, "UNIQUE_INVERSE_EDIT");
    inverse = inverse.replace(after, () => before);
  }
  assert.equal(inverse, raw);
  assert.equal(plugin.manifest.inverseSHA256, PIN);
  syntax(source);
  assert.throws(() => plugin.transform(raw, id));
});
test("stored Paint is nullable and downstream livePixels has nine guarded read sites", () => {
  const { tree, reads } = locate(retiring.source),
    aliases = [];
  function visit(node) {
    if (ts.isTypeAliasDeclaration(node)) aliases.push(node);
    ts.forEachChild(node, visit);
  }
  visit(tree);
  const paint = aliases.find((node) => node.name.text === "Paint");
  assert.ok(paint && ts.isTypeLiteralNode(paint.type));
  for (const field of ["support", "clipped", "opaqueOverwritePixels", "fullyClearedPixels"]) {
    const member = paint.type.members.find((node) => node.name?.getText(tree) === field);
    assert.ok(member?.type?.getText(tree).includes("null"), `STORED_${field}_NULLABLE`);
  }
  assert.ok(
    aliases.some((node) => node.name.text === "LivePaint"),
    "VALIDATION_HAS_LIVE_TYPE",
  );
  assert.equal(reads.length, 9, "ALL_NINE_POST_VALIDATION_READ_SITES_GUARDED");
});
test("independent BigInt bound keeps cumulative D+R within safe integers", () => {
  const bound = 4n * 100000n * (32n + 8n * 32000000n);
  assert.equal(bound, 102400012800000n);
  assert.ok(bound < BigInt(Number.MAX_SAFE_INTEGER));
  assert.ok(bound + 128n * 2n ** 20n < BigInt(Number.MAX_SAFE_INTEGER));
});

test("fixture1: ordinary/compact/typed/empty and area fallback have independent release amounts", () => {
  const cases = [
    ["geometry(64)", 320, 768, 2554, 2490, 392],
    ["geometry(64,true)", 320, 768, 2042, 1978, 392],
    ["geometry(63)", 0, 1136, 2842, 2778, 386],
    ["geometry(0)", 0, 128, 826, 762, 9],
    ["geometry(65)", 328, 776, 2578, 2514, 398],
    ["geometry(64,false,16384,1025)", 0, 1152, 2874, 2810, 392],
  ];
  for (const [input, D, R, oldPeak, peak, visits] of cases) {
    const code = `return report(${input});`,
      actual = execute(code),
      previous = execute(code, dScript),
      oracle = execute(code, rawScript);
    assert.deepEqual(previous.result.value.stats, { peakBytes: oldPeak, visits });
    assert.deepEqual(actual.independent, { D, R, retirements: [{ paintId: 1, amount: R, R }] });
    preserve(actual, oracle);
    assert.deepEqual(actual.result.value.stats, { peakBytes: peak, visits });
    assert.equal(actual.retirements.length, 1);
    assert.equal(actual.retirements[0].R, R);
    assert.deepEqual(actual.completed[0].fields, [null, null, null, null]);
    assert.equal(actual.completed[0].resident + D + R, oracle.completed[0].resident);
    checkHistory(actual);
  }
});
test("historic peak cap is exact before retirement, even when final resident is much smaller", () => {
  for (const [input, cap, visits] of [
    ["geometry(64)", 2490, 392],
    ["geometry(64,true)", 1978, 392],
    ["geometry(63)", 2778, 386],
    ["geometry(0)", 762, 9],
  ]) {
    const exact = execute(
      `const input=${input};input.limits.peakBytes=${cap};return report(input);`,
    );
    assert.deepEqual(exact.result.value?.stats, { peakBytes: cap, visits });
    checkHistory(exact);
    const short = execute(
      `const input=${input};input.limits.peakBytes=${cap - 1};return report(input);`,
    );
    assert.deepEqual(short.result, limited);
    assert.equal(short.retirements.length, 0, "CAP_FAILURE_HAPPENS_BEFORE_RETIREMENT");
  }
});
for (const [kind, rawPeak, oldPeak, newPeak, visits] of [
  ["dense", 14321, 13361, 12593, 1573],
  ["band", 13228, 12268, 11500, 1584],
  ["rows", 13236, 12276, 11508, 1594],
])
  test(`fixture2: prefix+pair ${kind} preserves raw selection with D+R`, () => {
    const code = `return report(prefixPair('${kind}'));`,
      oracle = execute(code, rawScript),
      previous = execute(code, dScript),
      actual = execute(code);
    assert.deepEqual(oracle.result.value.stats, { peakBytes: rawPeak, visits });
    assert.deepEqual(previous.result.value.stats, { peakBytes: oldPeak, visits });
    preserve(actual, oracle);
    assert.deepEqual(actual.result.value.stats, { peakBytes: newPeak, visits });
    assert.equal(actual.independent.D, 960);
    assert.equal(actual.independent.R, 768);
    assert.deepEqual(actual.branches, [
      { resident: 9062, available: oracle.branches[0].available, visits: 1290 },
    ]);
    assert.deepEqual(actual.rows, oracle.rows);
    for (let i = 0; i < actual.completed.length; i++) {
      const value = actual.completed[i];
      assert.equal(
        value.resident + value.D + value.R,
        oracle.completed[i].resident,
        "COMPLETED_PAINT_RAW_EQUIVALENCE",
      );
    }
    assert.ok(Object.is(actual.result.value.pairs[0].pixels[0], -0));
    checkHistory(actual);
  });
test("dense/band exact threshold and the rows threshold retain original decisions", () => {
  // raw prefix+pair resident10790; dense reservation3328 starts at cap14118.
  for (const cap of [14117, 14118, 14321]) {
    const code = `return report(prefixPair('dense',${cap}));`,
      oracle = execute(code, rawScript),
      actual = execute(code);
    if (!oracle.result.threw) preserve(actual, oracle);
    assert.equal(actual.branches[0].available, cap - 10790);
    assert.equal(
      actual.rows.length,
      oracle.rows.length,
      "DENSE_BRANCH_MATCHES_EVEN_IF_RAW_LATER_FAILS",
    );
  }
  const rows = execute("return report(prefixPair('rows')); ");
  assert.deepEqual(rows.rows, [{ rows: 1, bands: 3, rowSpan: 3, fixed: 323, tailUpper: 3443 }]);
  assert.equal(rows.branches[0].available, 7210);
});
test("negative virtual available remains valid after both D and R compensation", () => {
  const setup =
    "const input=pair(1,256,14000);input.paints[0].support=input.paints[0].clipped=range(128);input.paints[1].support=input.paints[1].clipped=range(128,128);const g=geometry().paints[0];g.source.paintId=100;input.paints.unshift(g);";
  const oracle = execute(setup + "return report(input);", rawScript),
    previous = execute(setup + "return report(input);", dScript),
    actual = execute(setup + "return report(input);");
  assert.deepEqual(oracle.result, limited);
  assert.deepEqual(previous.result, limited);
  assert.equal(actual.independent.D, 1984);
  assert.equal(actual.independent.R, 768);
  assert.deepEqual(actual.branches, [{ resident: 12134, available: -886, visits: 2058 }]);
  // The D-only source succeeds at cap15000 with14367/3865 (independent
  // baseline run); retirement removes768 before all later peak charges.
  assert.deepEqual(actual.result.value?.stats, { peakBytes: 13599, visits: 3865 });
  checkHistory(actual);
});
test("first fill/stroke closes prefix permanently, including empty/unsafe/nonzero text", () => {
  for (const variant of ["empty", "unsafe", "stroke", "mode1", "boundary"]) {
    const code = `const input=prefixPair('dense',30000),first=paint(200,4,0,1,1,[]);
      if('${variant}'!=='empty')first.support=first.clipped=[0];
      if('${variant}'==='unsafe')first.sourceSlot.advance=[0,0];
      if('${variant}'==='stroke')first.source.kind='text-stroke';
      if('${variant}'==='mode1')first.sourceSlot.state.mode=1;
      if('${variant}'==='boundary')first.boundaryContact=true;
      const later=geometry().paints[0];later.source.paintId=201;later.source.kind='image';
      const earlierImage=geometry(0).paints[0];earlierImage.source.paintId=101;earlierImage.source.kind='image';
      const earlierStroke=geometry(0).paints[0];earlierStroke.source.paintId=102;earlierStroke.source.kind='geometry-stroke';
      input.paints.splice(1,0,earlierImage,earlierStroke,first,later);return report(input);`;
    const actual = execute(code),
      oracle = execute(code, rawScript);
    preserve(actual, oracle);
    assert.equal(actual.retirements.length, 3);
    assert.equal(actual.retirements.at(-1).R, 1024);
    assert.deepEqual(
      actual.completed.slice(0, 3).map((value) => value.fields),
      Array.from({ length: 3 }, () => [null, null, null, null]),
    );
    assert.ok(
      actual.completed.slice(3).every((value) => value.fields.every((field) => field !== null)),
      "EVERY_PAINT_AFTER_FIRST_TEXT_STAYS_LIVE",
    );
  }
});
test("fixture3: all-prefix consecutive paints retire separately and preserve the prior maximum", () => {
  const oracle = execute("return report(twoGeometry());", rawScript),
    previous = execute("return report(twoGeometry());", dScript),
    actual = execute("return report(twoGeometry());");
  assert.deepEqual(oracle.result.value.stats, { peakBytes: 5684, visits: 784 });
  assert.deepEqual(previous.result.value.stats, { peakBytes: 5044, visits: 784 });
  preserve(actual, oracle);
  assert.deepEqual(actual.result.value.stats, { peakBytes: 4212, visits: 784 });
  assert.deepEqual(
    actual.retirements.map((value) => value.R),
    [768, 1536],
  );
  assert.equal(actual.charges.at(-1).resident, 3508);
  checkHistory(actual);
});
test("failed B gets no credit: malformed/subset/id/boundary/final mode0 step", () => {
  const cases = [
    ["input.paints[1].clipped[63]=62;", unverified],
    ["input.paints[1].clipped=range(64,1);", unverified],
    ["input.paints[1].source.paintId=1;", unverified],
    ["input.paints[1].boundaryContact='bad';", unverified],
    ["input.limits.visits=783;", limited],
  ];
  for (const [change, error] of cases) {
    const code = `const input=twoGeometry();${change}return report(input);`,
      oracle = execute(code, rawScript),
      actual = execute(code);
    assert.deepEqual(oracle.result, error);
    assert.deepEqual(actual.result, error);
    assert.equal(actual.retirements.length, 1);
    assert.equal(actual.retirements[0].R, 768);
    assert.deepEqual(
      actual.completed.map((value) => value.paintId),
      [1],
    );
  }
});
test("caller arrays/views, descriptors, prototypes and identities survive post-planner reread", () => {
  const code = `const input=prefixPair();input.paints[0].support=new Uint32Array(input.paints[0].support);
    const refs=input.paints.map(p=>fields.map(key=>p[key]));
    const snapshot=refs.map(lists=>lists.map(list=>({proto:Object.getPrototypeOf(list),desc:JSON.stringify(Object.getOwnPropertyDescriptors(list)),values:Array.from(list)})));
    const result=report(input);let unchanged=true;const reread=[];
    for(let p=0;p<input.paints.length;p++)for(let f=0;f<4;f++){const list=input.paints[p][fields[f]],before=snapshot[p][f];
      unchanged&&=list===refs[p][f]&&Object.getPrototypeOf(list)===before.proto&&JSON.stringify(Object.getOwnPropertyDescriptors(list))===before.desc&&JSON.stringify(Array.from(list))===JSON.stringify(before.values);
      reread.push(Array.from(list));}
    return {result,unchanged,reread};`;
  const actual = execute(code);
  assert.equal(actual.unchanged, true);
  assert.equal(actual.result.retirements.length, 1);
  assert.deepEqual(
    actual.reread[0],
    Array.from({ length: 64 }, (_, i) => i),
  );
  assert.deepEqual(actual.reread[2], []);
  assert.deepEqual(actual.reread[3], []);
});
test("success and failure cannot leak R, D, prefixOpen or peak across calls", () => {
  const baseline = execute("return exports.planTextCompositions(geometry(0));");
  assert.deepEqual(baseline.stats, { peakBytes: 762, visits: 9 });
  for (const before of [
    "exports.planTextCompositions(prefixPair());",
    "const bad=twoGeometry();bad.paints[1].clipped[63]=62;capture(()=>exports.planTextCompositions(bad));",
  ]) {
    assert.deepEqual(
      execute(before + "return exports.planTextCompositions(geometry(0));"),
      baseline,
    );
  }
});
test("retirement amount validation is atomic before any tombstone or credit", () => {
  const scope = context(retireScript, { __unsafeR: true });
  const value = execute(
    "const result=report(geometry());return {result,args:__retireArgs.map(p=>fields.map(key=>p[key]===null?null:p[key].length))};",
    retireScript,
    scope,
  );
  assert.deepEqual(value.result.result, unverified);
  assert.deepEqual(value.result.retirements, []);
  assert.deepEqual(value.args, [[64, 64, 0, 0]]);
  assert.deepEqual(value.result.attempts, [
    { resident: 2490, R: Number.MAX_SAFE_INTEGER, fields: [64, 64, 0, 0] },
  ]);
  assert.equal(value.result.charges.at(-1).resident, 2490);
  assert.deepEqual(
    value.result.retireFailures,
    [{ resident: 2490, R: Number.MAX_SAFE_INTEGER, fields: [64, 64, 0, 0] }],
    "FAILED_RELEASE_LEAVES_ACTUAL_ACCOUNTING_UNCHANGED",
  );
});
test("double retirement rejects tombstones without a second credit", () => {
  const scope = context(retireScript, { __doubleRetire: true });
  const actual = execute("return report(geometry());", retireScript, scope);
  assert.deepEqual(actual.result, unverified);
  assert.equal(actual.retirements.length, 1);
  assert.equal(actual.retirements[0].R, 768);
  assert.deepEqual(
    actual.attempts.map((value) => value.fields),
    [
      [64, 64, 0, 0],
      [null, null, null, null],
    ],
  );
  assert.equal(actual.attempts[1].resident, 1722);
  assert.equal(actual.attempts[1].R, 768);
});
test("release uses owned length and area despite late global/prototype tampering", () => {
  const scope = context(retireScript, { __tamper: true });
  const actual = execute(
    "const value=report(geometry());return {value,calls:__tamperCalls};",
    retireScript,
    scope,
  );
  assert.deepEqual(actual.value.result.value?.stats, { peakBytes: 2490, visits: 392 });
  assert.equal(actual.calls, 0);
  assert.equal(actual.value.retirements[0]?.R, 768);
});

const readNames = [
  "dense history",
  "dense classification",
  "band range",
  "band bucket",
  "band phase one",
  "band phase two support",
  "band phase two opaque",
  "band phase three",
  "dense pair opaque",
];
const readArguments = [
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
for (let index = 0; index < readNames.length; index++)
  test(`forced retired tombstone at ${readNames[index]} throws composition error`, () => {
    const { tree, reads: sites } = locate(retiring.source);
    assert.ok(sites[index], `GUARDED_READ_SITE_${index}_REQUIRED`);
    assert.equal(
      sites[index].arguments[0].getText(tree),
      readArguments[index],
      "READ_SITE_MEANING_MATCHES_SOURCE_ORDER",
    );
    const script = compile(retiring.source, { forcedRead: index });
    const actual = execute(
      `return report(prefixPair('${index < 2 || index === 8 ? "dense" : "band"}'));`,
      script,
    );
    assert.equal(
      actual.retirements.length,
      1,
      "FORCED_ARGUMENT_IS_AN_ACTUALLY_RETIRED_PREFIX_LIST",
    );
    assert.deepEqual(actual.result, unverified);
  });
