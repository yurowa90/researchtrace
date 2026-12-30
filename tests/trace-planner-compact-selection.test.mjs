// Public synthetic selection pretests. The pinned product source is the oracle;
// the existing compact projection and the new opt-in policy are separate runs.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { createPlannerCompactCandidate as factory } from "../scripts/p8-planner-compact-candidate.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const modulePath = "lib/trace/record-extract/text-composition-plan.ts";
const id = resolve(root, modulePath);
const PIN = "f21324781cb0bfb04a416f78aea99bf7fc481ee028abc7e5d772dec455583771";
const LEGACY_CODE = "dc60eb3593aad47cb2e6d0e506157a87d9e35783a0edb014a9ab51c2b4563bb4";
const LEGACY_MANIFEST = "218170a38f8174a6fb9f3ce3684bc239ffbefba790f602be0eca96f1844a0ea4";
const OFF_MANIFEST = "881b79bf05cdd1d6b5a25c5ac8d43f4f6d84d0bca3a5409abe305ac4d12c17fa";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const raw = await readFile(id, "utf8");
assert.equal(hash(raw), PIN, "FROZEN_RAW_ORACLE_REQUIRED");
async function projection(options) {
  const plugin = await factory({ root, ...options });
  plugin.configResolved({ server: { hmr: false } });
  const source = plugin.transform(raw, id).code;
  plugin.assertApplied();
  return { plugin, source };
}
const legacy = await projection({ enabled: true });
const selected = await projection({ enabled: true, preserveSelection: true });

function compile(source) {
  const charge = "    resident += bytes;\n    peak = Math.max(peak, resident);";
  assert.equal(source.split(charge).length, 2, "UNCHANGED_CHARGE_SEAM");
  source = source.replace(charge, charge + "\n    globalThis.__charges.push([bytes,resident]);");
  const available = /^  const available = [^\n]+;$/gm;
  assert.equal([...source.matchAll(available)].length, 1, "UNIQUE_AVAILABLE_OBSERVATION");
  source = source.replace(
    available,
    (line) => line + "\n  globalThis.__branches.push({resident,available,visits});",
  );
  const bands = "    const bands = rows ? Math.ceil(rowSpan / rows) : 0;";
  assert.equal(source.split(bands).length, 2, "UNCHANGED_ROWS_OBSERVATION");
  source = source.replace(
    bands,
    bands + "\n    globalThis.__rows.push({rows,rowSpan,fixed,tailUpper});",
  );
  // Optional observation of the specified scalar assignment, after it executes.
  // Absence remains a behavioral failure in the accumulation test, not an import failure.
  const addition = /\bcompactSavedBytes\s*\+=\s*([^;\n]+);/g;
  const additions = [...source.matchAll(addition)];
  assert.ok(additions.length <= 1, "AT_MOST_ONE_COMPACT_SAVING_ASSIGNMENT");
  if (additions.length)
    source = source.replace(
      addition,
      (_, expression) =>
        `(compactSavedBytes += ${expression}, globalThis.__savings.push(compactSavedBytes));`,
    );
  const result = ts.transpileModule(source, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  assert.equal(result.diagnostics.length, 0, "TRANSPILE_PREMISE");
  return new vm.Script(result.outputText);
}
const rawScript = compile(raw),
  legacyScript = compile(legacy.source),
  selectedScript = compile(selected.source);
const fixtures = `
const nativeF32=Float32Array,define=Object.defineProperty;
const fields=['support','clipped','opaqueOverwritePixels','fullyClearedPixels'];
const range=(length,start=0)=>Array.from({length},(_,index)=>start+index);
function state(){return {fontRef:'F',fontSize:10,fontMatrix:[0.001,0,0,0.001,0,0],deviceTextMatrix:[1,0,0,-1,0,4],hscale:1,charSpacing:0,wordSpacing:0,rise:0,mode:0,fillAlpha:1,strokeAlpha:1};}
function paint(id,ordinal,origin,advance,end,support){return {source:{paintId:id,operatorOrder:12,callOrdinal:ordinal,glyphOrdinal:ordinal,kind:'text-fill'},
 sourceSlot:{rawIndex:ordinal,glyphWidth:advance*100,origin:[origin,3],advance:[advance,0],end:[end,3],tjBefore:[],state:state()},
 signature:'same-native-state',support:support.slice(),clipped:support.slice(),opaqueOverwritePixels:[],fullyClearedPixels:[],boundaryContact:false};}
function pair(width=128,height=2,cap=20000){return {policy:'source-faithful',width,height,paints:[
 paint(41,0,310.12499625,2.8749997499999997,312.999996,[-0,...range(63,1)]),
 paint(7,1,312.999996,5.7499994999999995,318.7499955,[0,...range(63,64)])],limits:{peakBytes:cap,visits:8_000_000}};}
function geometry(length=64,typed=false,width=128,height=1){
 const list=range(length),copy=value=>typed?new Uint32Array(value):value.slice();
 return {width,height,paints:[{source:{paintId:1,operatorOrder:0,callOrdinal:0,glyphOrdinal:null,kind:'geometry-fill'},signature:'',
 support:copy(list),clipped:copy(list),opaqueOverwritePixels:[],fullyClearedPixels:[],boundaryContact:false}],limits:{peakBytes:128*2**20,visits:8_000_000}};
}
function run(input){return exports.planTextCompositions(input);}
function capture(fn){try{return {threw:false,value:fn()};}catch(error){return {threw:true,message:error?.message,typeError:error instanceof TypeError};}}
function frozen(result){return [result,result.pairs,result.eligiblePaintIds,result.stats,...result.pairs,...result.pairs.map(value=>value.pixels)].every(Object.isFrozen);}
function independentD(input){if(input.width*input.height>2**24)return 0;let sum=0;for(const p of input.paints)for(const key of fields){const length=p[key].length;if(length>=64)sum+=4*length-96;}return sum;}
function report(input){const D=independentD(input),branchStart=__branches.length,rowStart=__rows.length,result=capture(()=>run(input));return {D,result,branches:__branches.slice(branchStart),rows:__rows.slice(rowStart),frozen:!result.threw&&frozen(result.value)};}
`;
function context(script, trackAllocations = false) {
  const scope = vm.createContext({
    exports: {},
    __charges: [],
    __branches: [],
    __rows: [],
    __savings: [],
    __vectors: [],
  });
  vm.runInContext(fixtures, scope);
  if (trackAllocations)
    vm.runInContext(
      `globalThis.Float32Array=new Proxy(nativeF32,{construct(target,args){
    __vectors.push({length:args[0],charge:__charges.at(-1)?.slice()});return Reflect.construct(target,args,target);}});`,
      scope,
    );
  script.runInContext(scope);
  return scope;
}
function execute(code, script = selectedScript, scope = context(script)) {
  return structuredClone(vm.runInContext(`(()=>{${code}})()`, scope, { timeout: 10000 }));
}
const limited = { threw: true, message: "PDF_RASTER_LIMIT", typeError: false };
const unverified = { threw: true, message: "PDF_TEXT_COMPOSITION_NOT_VERIFIED", typeError: false };
const outcomes = (value) => ({ pairs: value.pairs, eligiblePaintIds: value.eligiblePaintIds });
function sameSuccess(actual, oracle) {
  assert.equal(oracle.result.threw, false, "RAW_SUCCESS_PREMISE");
  assert.equal(actual.result.threw, false, "RAW_SUCCESS_MUST_BE_PRESERVED");
  assert.deepEqual(outcomes(actual.result.value), outcomes(oracle.result.value));
  assert.equal(actual.frozen, true);
  assert.deepEqual(actual.result.value.stats, {
    peakBytes: oracle.result.value.stats.peakBytes - actual.D,
    visits: oracle.result.value.stats.visits,
  });
}

test("contract: default/false output and manifest retain pre-policy bytes", async () => {
  for (const enabled of [undefined, false, true])
    for (const preserveSelection of [undefined, false]) {
      const options = {
        ...(enabled === undefined ? {} : { enabled }),
        ...(preserveSelection === undefined ? {} : { preserveSelection }),
      };
      const { source, plugin } = await projection(options);
      assert.equal(hash(source), enabled ? LEGACY_CODE : PIN);
      assert.equal(hash(JSON.stringify(plugin.manifest)), enabled ? LEGACY_MANIFEST : OFF_MANIFEST);
      assert.equal(Object.hasOwn(plugin.manifest, "preserveSelection"), false);
    }
});
test("contract: invalid policy options reject before source access", async () => {
  const missingRoot = resolve(root, "__synthetic_missing_selection_root__");
  for (const options of [
    { enabled: false, preserveSelection: true },
    { preserveSelection: true },
    { enabled: true, preserveSelection: 1 },
    { enabled: true, preserveSelection: null },
    { enabled: true, preserveSelection: "true" },
    { enabled: 1, preserveSelection: true },
  ])
    await assert.rejects(factory({ root: missingRoot, ...options }), {
      message: "PLANNER_COMPACT_CANDIDATE_PREMISE",
    });
});
test("contract: selected manifest declares true, hashes and exactly inverts", async () => {
  const { plugin, source } = await projection({ enabled: true, preserveSelection: true });
  assert.equal(plugin.manifest.preserveSelection, true);
  assert.equal(plugin.manifest.enabled, true);
  assert.equal(plugin.manifest.rawSHA256, PIN);
  assert.equal(plugin.manifest.outputSHA256, hash(source));
  assert.notEqual(hash(source), LEGACY_CODE);
  assert.equal(plugin.manifest.inverseSHA256, PIN);
  let inverse = source;
  for (const { before, after } of [...plugin.manifest.edits].reverse()) {
    assert.equal(inverse.split(after).length, 2, "UNIQUE_INVERSE_ANCHOR");
    inverse = inverse.replace(after, () => before);
  }
  assert.equal(inverse, raw);
  assert.equal(Object.isFrozen(plugin.manifest), true);
  assert.throws(() => plugin.transform(raw, id));
});

test("behavior: all 186 original-success caps retain band results, visits and signed zero", () => {
  const code = "return Array.from({length:186},(_,index)=>report(pair(128,2,10668+index)));";
  const oracle = execute(code, rawScript),
    actual = execute(code);
  assert.equal(actual.length, 186);
  for (let i = 0; i < 186; i++) {
    assert.deepEqual(oracle[i].result.value.stats, { peakBytes: 10384, visits: 1187 });
    assert.equal(actual[i].D, 640);
    sameSuccess(actual[i], oracle[i]);
    assert.deepEqual(actual[i].result.value.stats, { peakBytes: 9744, visits: 1187 });
    assert.ok(Object.is(actual[i].result.value.pairs[0].pixels[0], -0));
  }
});
test("behavior: genuine cap10900 uses the original band visit budget", () => {
  const code = "return report(pair(128,2,10900));";
  const oracle = execute(code, rawScript),
    actual = execute(code),
    previous = execute(code, legacyScript);
  assert.deepEqual(oracle.result.value.stats, { peakBytes: 10384, visits: 1187 });
  assert.deepEqual(previous.result.value.stats, { peakBytes: 10854, visits: 1176 });
  sameSuccess(actual, oracle);
  for (const visits of [1176, 1186, 1187]) {
    const value = execute(
      `const input=pair(128,2,10900);input.limits.visits=${visits};return capture(()=>run(input));`,
    );
    if (visits < 1187) assert.deepEqual(value, limited);
    else assert.deepEqual(value.value.stats, { peakBytes: 9744, visits: 1187 });
  }
});
test("behavior: disjoint256x1 keeps original dense selection", () => {
  const code =
    "const input=pair(256,1,11406);input.paints[1].support=input.paints[1].clipped=range(64,64);return report(input);";
  const oracle = execute(code, rawScript),
    actual = execute(code);
  assert.deepEqual(oracle.result.value.stats, { peakBytes: 11406, visits: 1161 });
  sameSuccess(actual, oracle);
  assert.deepEqual(actual.result.value.stats, { peakBytes: 10766, visits: 1161 });
  assert.deepEqual(actual.rows, []);
});
test("behavior: virtual available -76 is allowed while actual cap12000 remains enforced", () => {
  const setup =
    "const input=pair(1,256,12000);input.paints[0].support=input.paints[0].clipped=range(128);input.paints[1].support=input.paints[1].clipped=range(128,128);";
  const oracle = execute(setup + "return report(input);", rawScript),
    actual = execute(setup + "return report(input);");
  assert.deepEqual(oracle.result, limited);
  assert.deepEqual(oracle.branches, []);
  assert.equal(actual.result.threw, false);
  assert.equal(actual.D, 1664);
  assert.deepEqual(actual.branches, [{ resident: 10412, available: -76, visits: 1666 }]);
  assert.deepEqual(actual.result.value.stats, { peakBytes: 11843, visits: 3468 });
  assert.ok(actual.result.value.stats.peakBytes <= 12000);
  assert.deepEqual(
    execute(setup + "input.limits.peakBytes=11842;return capture(()=>run(input));"),
    limited,
  );
});
test("behavior: band row selection uses the original available, not compact resident", () => {
  const code =
    "const input=pair(128,32,14848);for(const p of input.paints)for(const key of ['support','clipped'])p[key]=p[key].map(pixel=>pixel<32?pixel:pixel+256);return report(input);";
  const oracle = execute(code, rawScript),
    actual = execute(code),
    previous = execute(code, legacyScript);
  assert.deepEqual(oracle.result.value.stats, { peakBytes: 10392, visits: 1197 });
  assert.deepEqual(previous.result.value.stats, { peakBytes: 11672, visits: 1195 });
  assert.deepEqual(oracle.rows, [{ rows: 1, rowSpan: 3, fixed: 306, tailUpper: 3362 }]);
  assert.deepEqual(previous.rows, [{ rows: 2, rowSpan: 3, fixed: 306, tailUpper: 3362 }]);
  assert.deepEqual(actual.rows, oracle.rows);
  sameSuccess(actual, oracle);
  assert.deepEqual(actual.result.value.stats, { peakBytes: 9752, visits: 1197 });
});

for (const typed of [false, true])
  for (const length of [63, 64, 65])
    test(`independent saving L${length} ${typed ? "typed" : "plain"}`, () => {
      const code = `return report(geometry(${length},${typed}));`;
      const oracle = execute(code, rawScript),
        actual = execute(code);
      assert.equal(actual.D, length < 64 ? 0 : 2 * (4 * length - 96));
      assert.deepEqual(oracle.result.value.stats, {
        peakBytes: 826 + length * (typed ? 24 : 32),
        visits: 8 + 6 * length,
      });
      sameSuccess(actual, oracle);
    });
for (const [width, height, expectedD] of [
  [4096, 4096, 320],
  [16384, 1025, 0],
])
  test(`area ${width * height} independent D cutoff`, () => {
    const code = `return report(geometry(64,false,${width},${height}));`;
    const oracle = execute(code, rawScript),
      actual = execute(code);
    assert.equal(actual.D, expectedD);
    sameSuccess(actual, oracle);
  });
test("mixed plain/Uint32 lists retain borrowed charges and nonzero independent D", () => {
  const code =
    "const input=pair(128,2,20000);input.paints[0].support=new Uint32Array(input.paints[0].support);input.paints[1].clipped=new Uint32Array(input.paints[1].clipped);return report(input);";
  const oracle = execute(code, rawScript),
    actual = execute(code);
  assert.equal(actual.D, 640);
  assert.deepEqual(oracle.result.value.stats, { peakBytes: 10982, visits: 1176 });
  sameSuccess(actual, oracle);
  assert.equal(oracle.branches[0].resident - actual.branches[0].resident, 640);
  assert.equal(actual.branches[0].available, oracle.branches[0].available);
});
test("actual compact storage is charged before allocation with no D discount", () => {
  const scope = context(selectedScript, true);
  const value = execute(
    "const value=run(geometry());return {value,vectors:__vectors};",
    selectedScript,
    scope,
  );
  assert.deepEqual(
    value.vectors,
    [1530, 2426].map((resident) => ({ length: 64, charge: [896, resident] })),
  );
  assert.deepEqual(value.value.stats, { peakBytes: 2554, visits: 392 });
  const shortScope = context(selectedScript, true);
  const short = execute(
    "const input=geometry();input.limits.peakBytes=1529;return {result:capture(()=>run(input)),vectors:__vectors};",
    selectedScript,
    shortScope,
  );
  assert.deepEqual(short, { result: limited, vectors: [] });
});
test("D is accumulated only after all pixels of a compact list validate", () => {
  const value = execute(
    "const input=pair();input.paints[0].clipped[63]=62;return {result:capture(()=>run(input)),savings:__savings,branches:__branches};",
  );
  assert.deepEqual(value.result, unverified);
  assert.deepEqual(value.branches, []);
  assert.deepEqual(value.savings, [160], "ONLY_COMPLETED_SUPPORT_IS_ACCUMULATED");
  const good = execute("run(pair());return __savings;");
  assert.deepEqual(good, [160, 320, 480, 640]);
});
const malformed = {
  getter: "define(list,'63',{get(){calls++;return 63;},configurable:true});",
  hole: "delete list[63];",
  duplicate: "list[63]=62;",
  negative: "list[0]=-1;",
  fractional: "list[63]=63.5;",
  outside: "list[63]=256;",
};
for (const [name, change] of Object.entries(malformed))
  test(`malformed compact ${name}: unchanged rejection and no getter invocation`, () => {
    const code = `const input=pair();let calls=0;const list=input.paints[0].clipped;${change}return {result:capture(()=>run(input)),calls,branches:__branches};`;
    const oracle = execute(code, rawScript),
      actual = execute(code);
    assert.deepEqual(oracle, { result: unverified, calls: 0, branches: [] });
    assert.deepEqual(actual, oracle);
  });
test("successful and failed earlier calls do not leak D into the next call", () => {
  const fresh = execute("return run(pair(128,2,11494));");
  assert.deepEqual(fresh.stats, { peakBytes: 10854, visits: 1176 });
  for (const before of [
    "run(geometry());",
    "const failed=pair();failed.paints[1].clipped[63]=125;if(!capture(()=>run(failed)).threw)throw Error('FAILED_CALL_PREMISE');",
    "const failed=pair();failed.limits.visits=1175;if(!capture(()=>run(failed)).threw)throw Error('FAILED_CALL_PREMISE');",
  ])
    assert.deepEqual(execute(before + "return run(pair(128,2,11494));"), fresh);
});
test("200 deterministic synthetic raw-oracle cases preserve every raw success", () => {
  const code = `const reports=[];for(let seed=1;seed<=200;seed++){
    const input=pair(128,32,[10668,10900,11494,14848,20000][seed%5]);
    const length=[0,1,63,64,65,96][seed%6],shift=(seed%3)*128;
    input.paints[0].support=input.paints[0].clipped=range(length,shift);
    input.paints[1].support=input.paints[1].clipped=length?[shift,...range(length-1,shift+length)]:[];
    for(let p=0;p<2;p++)for(let f=0;f<4;f++)if((seed+p+f)%3===0)input.paints[p][fields[f]]=new Uint32Array(input.paints[p][fields[f]]);
    reports.push(report(input));
  }return reports;`;
  const oracle = execute(code, rawScript),
    actual = execute(code);
  let successes = 0,
    compactSuccesses = 0,
    bandSuccesses = 0;
  for (let i = 0; i < 200; i++) {
    if (oracle[i].result.threw) continue;
    successes++;
    if (actual[i].D) compactSuccesses++;
    if (oracle[i].rows.length) bandSuccesses++;
    sameSuccess(actual[i], oracle[i]);
    assert.equal(actual[i].branches[0]?.available, oracle[i].branches[0]?.available);
    assert.deepEqual(actual[i].rows, oracle[i].rows);
  }
  assert.ok(successes >= 150, "SUFFICIENT_RAW_SUCCESS_CASES");
  assert.ok(compactSuccesses >= 50, "NONZERO_D_CASES_REQUIRED");
  assert.ok(bandSuccesses >= 50, "BAND_CASES_REQUIRED");
});
