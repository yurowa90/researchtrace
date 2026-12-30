// Public compact-projection pretests. API absence is reported separately; raw
// executes as the behavioral baseline until the default-off candidate exists.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import vm from "node:vm";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const modulePath = "lib/trace/record-extract/text-composition-plan.ts";
const id = resolve(root, modulePath);
const PIN = "f21324781cb0bfb04a416f78aea99bf7fc481ee028abc7e5d772dec455583771";
const raw = await readFile(id, "utf8");
const hash = (value) => createHash("sha256").update(value).digest("hex");
assert.equal(hash(raw), PIN, "FROZEN_RAW_ORACLE_REQUIRED");
const api = new URL("../scripts/p8-planner-compact-candidate.mjs", import.meta.url);
let factory;
try {
  await access(api);
  ({ createPlannerCompactCandidate: factory } = await import(api.href));
  assert.equal(typeof factory, "function", "PRESENT_API_MUST_EXPORT_FACTORY");
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
let candidateSource = raw;
if (factory) {
  const plugin = await factory({ root, enabled: true });
  plugin.configResolved?.({ server: { hmr: false } });
  candidateSource = plugin.transform(raw, id).code;
  plugin.assertApplied();
}
function compile(source, instrument = false) {
  if (instrument) {
    const anchor = "    resident += bytes;\n    peak = Math.max(peak, resident);";
    assert.equal(source.split(anchor).length, 2, "UNIQUE_UNCHANGED_CHARGE_OBSERVATION_SEAM");
    source = source.replace(anchor, anchor + "\n    globalThis.__charges.push([bytes,resident]);");
  }
  const result = ts.transpileModule(source, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  assert.equal(result.diagnostics.length, 0, "TRANSPILE_PREMISE");
  return new vm.Script(result.outputText);
}
const rawScript = compile(raw),
  candidateScript = compile(candidateSource),
  trackedScript = compile(candidateSource, true);
const fixtureCode = `
const nativeF32=Float32Array,define=Object.defineProperty,create=Object.create;
const descriptor=Object.getOwnPropertyDescriptor,typedProto=Object.getPrototypeOf(Float32Array.prototype);
const bufferGet=descriptor(typedProto,'byteLength').get;
const fields=['support','clipped','opaqueOverwritePixels','fullyClearedPixels'];
const range=(length,start=0)=>Array.from({length},(_,index)=>start+index);
function geometry(length=64,typed=false,width=128,height=1){
 const list=range(length),copy=value=>typed?new Uint32Array(value):value.slice();
 return {width,height,paints:[{source:{paintId:1,operatorOrder:0,callOrdinal:0,glyphOrdinal:null,kind:'geometry-fill'},signature:'',
 support:copy(list),clipped:copy(list),opaqueOverwritePixels:[],fullyClearedPixels:[],boundaryContact:false}],limits:{peakBytes:128*2**20,visits:8_000_000}};
}
function state(){return {fontRef:'F',fontSize:10,fontMatrix:[0.001,0,0,0.001,0,0],deviceTextMatrix:[1,0,0,-1,0,4],hscale:1,charSpacing:0,wordSpacing:0,rise:0,mode:0,fillAlpha:1,strokeAlpha:1};}
function paint(id,ordinal,origin,advance,end,support){return {source:{paintId:id,operatorOrder:12,callOrdinal:ordinal,glyphOrdinal:ordinal,kind:'text-fill'},
 sourceSlot:{rawIndex:ordinal,glyphWidth:advance*100,origin:[origin,3],advance:[advance,0],end:[end,3],tjBefore:[],state:state()},
 signature:'same-native-state',support:support.slice(),clipped:support.slice(),opaqueOverwritePixels:[],fullyClearedPixels:[],boundaryContact:false};}
function pair(width=128,height=2,cap=20000){return {policy:'source-faithful',width,height,paints:[
 paint(41,0,310.12499625,2.8749997499999997,312.999996,[-0,...range(63,1)]),
 paint(7,1,312.999996,5.7499994999999995,318.7499955,[0,...range(63,64)])],limits:{peakBytes:cap,visits:8_000_000}};}
function run(input){return exports.planTextCompositions(input);}
function capture(fn){try{return {threw:false,value:fn()};}catch(error){return {threw:true,message:error?.message,typeError:error instanceof TypeError};}}
function frozen(result){return [result,result.pairs,result.eligiblePaintIds,result.stats,...result.pairs,...result.pairs.map(value=>value.pixels)].every(Object.isFrozen);}
`;
function context(script = candidateScript, tracked = false) {
  const scope = vm.createContext({ exports: {}, __charges: [] });
  vm.runInContext(fixtureCode, scope);
  if (tracked)
    vm.runInContext(
      `
    globalThis.__vectors=[];globalThis.__lengthDefinitions=[];
    globalThis.Float32Array=new Proxy(nativeF32,{construct(target,args){
      const vector=Reflect.construct(target,args,target);__vectors.push({vector,length:args[0],charge:__charges.at(-1)?.slice()});return vector;}});
    Object.defineProperty=(target,key,value)=>{
      if(target instanceof nativeF32&&key==='length')__lengthDefinitions.push({nullPrototype:Object.getPrototypeOf(value)===null,value:value.value});
      return define(target,key,value);};
  `,
      scope,
    );
  script.runInContext(scope);
  return scope;
}
const execute = (code, script = candidateScript, tracked = false) =>
  structuredClone(
    vm.runInContext(`(()=>{${code}})()`, context(script, tracked), { timeout: 5000 }),
  );
const outcomes = (result) => ({ pairs: result.pairs, eligiblePaintIds: result.eligiblePaintIds });
function limit(code, script = candidateScript) {
  const result = execute(`return capture(()=>{${code}});`, script);
  assert.equal(result.threw, true);
  assert.equal(result.typeError, false);
  assert.equal(result.message, "PDF_RASTER_LIMIT");
}

test("premise: frozen raw executes; absent API is not behavioral RED", (t) => {
  t.diagnostic(
    factory
      ? "actual enabled candidate loaded"
      : "API_ABSENT: behavioral tests execute frozen raw baseline; no API failure counted as RED",
  );
  assert.deepEqual(execute("return run(geometry()).stats;", rawScript), {
    peakBytes: 2874,
    visits: 392,
  });
});
test(
  "candidate off/default identity, exact ID/hash, manifest inverse and complete application",
  { skip: !factory && "API_ABSENT: contract verification pending" },
  async () => {
    for (const enabled of [undefined, false, true]) {
      const plugin = await factory({ root, ...(enabled === undefined ? {} : { enabled }) });
      plugin.configResolved?.({ server: { hmr: false } });
      assert.throws(() => plugin.assertApplied());
      assert.throws(() => plugin.transform(raw + "\n", id));
      assert.throws(() => plugin.transform(raw, id + "?query"));
      const result = plugin.transform(raw, id);
      assert.equal(typeof result.code, "string");
      if (!enabled) assert.equal(result.code, raw);
      assert.ok(JSON.stringify(plugin.manifest).includes(PIN), "MANIFEST_PINS_RAW_ORACLE");
      const layers = plugin.manifest.layers ?? [{ edits: plugin.manifest.edits ?? [] }];
      let inverse = result.code;
      for (const layer of [...layers].reverse())
        for (const edit of [...layer.edits].reverse()) {
          assert.equal(inverse.split(edit.after).length, 2, "UNIQUE_INVERSE_ANCHOR");
          inverse = inverse.replace(edit.after, () => edit.before);
        }
      assert.equal(inverse, raw, "EXACT_RAW_BYTE_INVERSE");
      plugin.assertApplied();
      assert.throws(() => plugin.transform(raw, id), "DUPLICATE_APPLICATION_REJECTED");
    }
  },
);

// Nominal scalar/object/header cost is 826. Two nonempty pixel copies cost
// 16L (plain) or 12L (typed) each. Compact retains input borrowed8/4 and charges
// own4 plus128 header: delta=2*(4L-96). Visits=8+6L from the frozen source.
for (const length of [63, 64, 65])
  for (const typed of [false, true]) {
    test(`L${length} ${typed ? "typed" : "plain"}: independent peak, visits and frozen complete result`, () => {
      const oldPeak = 826 + length * (typed ? 24 : 32);
      const newPeak = oldPeak - (length >= 64 ? 2 * (4 * length - 96) : 0);
      const code = `const value=run(geometry(${length},${typed}));return {value,frozen:frozen(value)};`;
      const oracle = execute(code, rawScript),
        actual = execute(code);
      assert.deepEqual(oracle.value.stats, { peakBytes: oldPeak, visits: 8 + 6 * length });
      assert.deepEqual(outcomes(actual.value), outcomes(oracle.value));
      assert.equal(actual.frozen, true);
      assert.deepEqual(
        actual.value.stats,
        { peakBytes: newPeak, visits: 8 + 6 * length },
        "FINAL_ASSERTION_COMPACT_PEAK_FORMULA",
      );
    });
  }
for (const typed of [false, true])
  test(`L64 ${typed ? "typed" : "plain"}: peak and visit exact caps / one short`, () => {
    const oldPeak = typed ? 2362 : 2874,
      peak = typed ? 2042 : 2554;
    assert.equal(
      execute(
        `const input=geometry(64,${typed});input.limits.peakBytes=${oldPeak};return run(input).stats.peakBytes;`,
        rawScript,
      ),
      oldPeak,
    );
    limit(
      `const input=geometry(64,${typed});input.limits.peakBytes=${oldPeak - 1};return run(input);`,
      rawScript,
    );
    const exact = execute(
      `const input=geometry(64,${typed});input.limits={peakBytes:${peak},visits:392};return capture(()=>run(input));`,
    );
    assert.equal(exact.threw, false, "FINAL_ASSERTION_NEW_EXACT_PEAK_CAP");
    assert.deepEqual(exact.value.stats, { peakBytes: peak, visits: 392 });
    limit(
      `const input=geometry(64,${typed});input.limits.peakBytes=${peak - 1};return run(input);`,
    );
    limit(`const input=geometry(64,${typed});input.limits.visits=391;return run(input);`);
  });

for (const [width, height, compact] of [
  [4095, 4097, true],
  [4096, 4096, true],
  [16384, 1025, false],
]) {
  test(`area ${width * height}: compact cutoff is exact`, () => {
    const code = `return run(geometry(64,false,${width},${height}));`;
    const oracle = execute(code, rawScript),
      actual = execute(code);
    assert.deepEqual(oracle.stats, { peakBytes: 2874, visits: 392 });
    assert.deepEqual(outcomes(actual), outcomes(oracle));
    assert.deepEqual(
      actual.stats,
      { peakBytes: compact ? 2554 : 2874, visits: 392 },
      "FINAL_ASSERTION_AREA_CUTOFF",
    );
  });
}
for (const [cap, oldPeak, oldVisits, newPeak, newVisits] of [
  [20000, 11494, 1176, 10854, 1176],
  [10400, 10384, 1187, 9744, 1187],
  [10900, 10384, 1187, 10854, 1176],
])
  test(`shared -0 pair: cap${cap} dense/band/branch-switch retains every result number`, () => {
    const code = `const value=run(pair(128,2,${cap}));return {value,frozen:frozen(value)};`;
    const oracle = execute(code, rawScript),
      actual = execute(code);
    assert.deepEqual(oracle.value.stats, { peakBytes: oldPeak, visits: oldVisits });
    assert.deepEqual(outcomes(actual.value), {
      pairs: [{ earlierPaintId: 41, laterPaintId: 7, pixels: [-0] }],
      eligiblePaintIds: [41, 7],
    });
    assert.ok(Object.is(actual.value.pairs[0].pixels[0], -0));
    assert.equal(actual.frozen, true);
    assert.deepEqual(
      actual.value.stats,
      { peakBytes: newPeak, visits: newVisits },
      "FINAL_ASSERTION_BRANCH_SPECIFIC_PEAK_VISITS",
    );
  });
test("band exact9744 / short9743 and large-area odd pixels preserve precision", () => {
  const exact = execute("return capture(()=>run(pair(128,2,9744))); ");
  assert.equal(exact.threw, false, "FINAL_ASSERTION_COMPACT_BAND_EXACT_CAP");
  assert.deepEqual(exact.value.stats, { peakBytes: 9744, visits: 1187 });
  limit("return run(pair(128,2,9743));");
});
for (const [height, pixel, peak, visits] of [
  [1024, 16777215, 994956, 1703],
  [1025, 16777217, 995600, 1705],
]) {
  test(`large pixel ${pixel}: area threshold and Float32 precision`, () => {
    const code = `const input=pair(16384,${height},1_000_000);
      input.paints[0].support=input.paints[0].clipped=[...range(63),${pixel}];
      input.paints[1].support=input.paints[1].clipped=[...range(63,63),${pixel}];return run(input);`;
    const oracle = execute(code, rawScript),
      actual = execute(code);
    assert.deepEqual(oracle.stats, { peakBytes: height === 1024 ? 995596 : 995600, visits });
    assert.deepEqual(outcomes(actual), outcomes(oracle));
    assert.equal(actual.pairs[0].pixels[0], pixel);
    assert.deepEqual(
      actual.stats,
      { peakBytes: peak, visits },
      "FINAL_ASSERTION_LARGE_AREA_FALLBACK",
    );
  });
}

const malformed = {
  getter: "Object.defineProperty(list,'5',{get(){calls++;return 5;},configurable:true});",
  hole: "delete list[5];",
  duplicate: "list[5]=4;",
  reversed: "[list[5],list[6]]=[list[6],list[5]];",
  negative: "list[0]=-1;",
  area: "list[63]=128;",
  NaN: "list[5]=NaN;",
  fractional: "list[5]=5.5;",
  uintOverflow: "list[63]=2**32;",
  Float32: "list=new Float32Array(list);",
  Uint8: "list=new Uint8Array(list);",
  Int32: "list=new Int32Array(list);",
  DataView: "list=new DataView(new ArrayBuffer(256));",
  subclass: "list=new(class extends Uint32Array{})(list);",
};
for (const field of ["support", "clipped", "opaqueOverwritePixels", "fullyClearedPixels"]) {
  for (const [name, change] of Object.entries(malformed))
    test(`positive-budget ${field}: ${name} rejects before coercion/getter execution`, () => {
      const code = `const input=geometry();for(const field of fields)input.paints[0][field]=range(64);
      let calls=0,list=input.paints[0][${JSON.stringify(field)}];${change}input.paints[0][${JSON.stringify(field)}]=list;
      return {result:capture(()=>run(input)),calls};`;
      for (const script of [rawScript, candidateScript]) {
        const report = execute(code, script);
        assert.deepEqual(report, {
          result: { threw: true, message: "PDF_TEXT_COMPOSITION_NOT_VERIFIED", typeError: false },
          calls: 0,
        });
      }
    });
}
for (const typed of [false, true])
  test(`late descriptor mutation after ${typed ? "typed" : "plain"} copy cannot alter owned results`, () => {
    const baseline = execute(
      `const input=pair();${typed ? "for(const paint of input.paints)for(const key of fields)paint[key]=new Uint32Array(paint[key]);" : ""}return run(input);`,
    );
    const result =
      execute(`const input=pair();${typed ? "for(const paint of input.paints)for(const key of fields)paint[key]=new Uint32Array(paint[key]);" : ""}
    let mutations=0;input.paints[1].source=new Proxy(input.paints[1].source,{getOwnPropertyDescriptor(target,key){
      if(mutations===0){mutations++;input.paints[0].support[5]=127;input.paints[0].clipped[5]=127;}return Reflect.getOwnPropertyDescriptor(target,key);}});
    return {value:run(input),mutations};`);
    assert.equal(result.mutations, 1);
    assert.deepEqual(result.value, baseline);
  });

test("captured Float32/define/create and own length avoid new prototype getter/iterator calls", () => {
  const report =
    execute(`const input=geometry(),savedLength=descriptor(typedProto,'length'),savedIterator=descriptor(nativeF32.prototype,Symbol.iterator);
    const savedDefine=Object.defineProperty,savedCreate=Object.create,savedF32=Float32Array;let calls=0,armed=false;
    input.paints[0]=new Proxy(input.paints[0],{getOwnPropertyDescriptor(target,key){if(key==='support'&&!armed){armed=true;
      define(typedProto,'length',{get(){calls++;throw Error('new typed length');},configurable:true});
      define(nativeF32.prototype,Symbol.iterator,{value(){calls++;throw Error('new Float32 iterator');},configurable:true});
      globalThis.Float32Array=function(){calls++;throw Error('late constructor');};
      Object.defineProperty=function(){calls++;throw Error('late define');};Object.create=function(){calls++;throw Error('late create');};
      for(const key of ['get','set','value'])define(Object.prototype,key,{__proto__:null,get(){calls++;throw Error('inherited descriptor');},configurable:true});}
      const property=Reflect.getOwnPropertyDescriptor(target,key);
      if(property)Object.setPrototypeOf(property,null);return property;}});
    try{return {result:capture(()=>run(input)),calls,armed};}finally{
      for(const key of ['get','set','value'])delete Object.prototype[key];
      Object.defineProperty=savedDefine;Object.create=savedCreate;globalThis.Float32Array=savedF32;define(typedProto,'length',savedLength);
      if(savedIterator)define(nativeF32.prototype,Symbol.iterator,savedIterator);else delete nativeF32.prototype[Symbol.iterator];}`);
  assert.equal(report.armed, true);
  assert.equal(report.calls, 0);
  assert.equal(report.result.threw, false);
  assert.deepEqual(
    report.result.value.stats,
    { peakBytes: 2554, visits: 392 },
    "FINAL_ASSERTION_CAPTURED_INTRINSICS_WITH_REAL_COMPACT",
  );
});
test("compact bounds ignore inherited array index64 on invalid clipped subset", () => {
  const report =
    execute(`const input=geometry(64,false,9,8);input.paints[0].clipped=range(64,1);let calls=0;
    define(Array.prototype,'64',{get(){calls++;return undefined;},configurable:true});
    try{return {result:capture(()=>run(input)),calls};}finally{delete Array.prototype['64'];}`);
  assert.equal(report.calls, 0, "FINAL_ASSERTION_COMPACT_OUT_OF_BOUNDS_NO_ARRAY_PROTOTYPE_GETTER");
  assert.deepEqual(report.result, {
    threw: true,
    message: "PDF_TEXT_COMPOSITION_NOT_VERIFIED",
    typeError: false,
  });
});
test("real compact buffers and null-prototype own length follow charged allocation", () => {
  const report = execute(
    `const value=run(geometry());return {stats:value.stats,vectors:__vectors.map(item=>({
      length:item.length,byteLength:Reflect.apply(bufferGet,item.vector,[]),charge:item.charge,
      ownLength:descriptor(item.vector,'length')})),definitions:__lengthDefinitions};`,
    trackedScript,
    true,
  );
  assert.equal(report.vectors.length, 2, "FINAL_ASSERTION_REAL_FLOAT32_BACKING_REQUIRED");
  assert.deepEqual(
    report.vectors,
    [1530, 2426].map((resident) => ({
      length: 64,
      byteLength: 256,
      charge: [896, resident],
      ownLength: { value: 64, writable: false, enumerable: false, configurable: false },
    })),
  );
  assert.deepEqual(report.definitions, [
    { nullPrototype: true, value: 64 },
    { nullPrototype: true, value: 64 },
  ]);
});
test("charge denial precedes each tracked compact allocation", () => {
  for (const [cap, allocations] of [
    [1529, 0],
    [1530, 1],
    [2425, 1],
    [2426, 2],
  ]) {
    const report = execute(
      `const input=geometry();input.limits.peakBytes=${cap};return {result:capture(()=>run(input)),allocations:__vectors.length};`,
      trackedScript,
      true,
    );
    assert.equal(report.result.message, "PDF_RASTER_LIMIT");
    assert.equal(
      report.allocations,
      allocations,
      "FINAL_ASSERTION_ALLOCATION_ONLY_AFTER_ITS_CHARGE_AT_CAP_" + cap,
    );
  }
});

// Post-RED validation addition from independent Astra code review. Keeps every
// frozen pretest above unchanged and exercises all five modified pixel loops.
test("strict-slot dense compact support and private opaque exercise all five pixel loops", () => {
  const code = `const input={width:8,height:64,policy:'strict-slot',paints:[
      paint(41,0,0,4,4,range(64).flatMap(y=>range(5).map(x=>y*8+x))),
      paint(7,1,4,4,8,range(64).flatMap(y=>range(5,3).map(x=>y*8+x)))],
      limits:{peakBytes:128*2**20,visits:8_000_000}};
    input.paints[0].opaqueOverwritePixels=range(64).map(y=>y*8);
    input.paints[1].opaqueOverwritePixels=range(64).map(y=>y*8+7);
    const result=run(input);return {result,frozen:frozen(result)};`;
  const oracle = execute(code, rawScript),
    actual = execute(code);
  const expected = {
    pairs: [
      {
        earlierPaintId: 41,
        laterPaintId: 7,
        pixels: Array.from({ length: 64 }, (_, y) => [y * 8 + 3, y * 8 + 4]).flat(),
      },
    ],
    eligiblePaintIds: [41, 7],
  };
  assert.deepEqual(outcomes(oracle.result), expected);
  assert.deepEqual(outcomes(actual.result), expected);
  assert.equal(actual.frozen, true);
  assert.equal(actual.result.stats.visits, oracle.result.stats.visits);
  // Four support/clipped copies of 320 and two opaque copies of 64.
  assert.equal(oracle.result.stats.peakBytes - actual.result.stats.peakBytes, 5056);
});

// Known fail-closed regression, NOT an acceptance/success gate. Promotion stays
// blocked until dense tail headroom has its own reviewed repair and pretests.
test("known limitation: cap10700 raw band succeeds but compact dense tail refuses", () => {
  const original = execute("return run(pair(128,2,10700));", rawScript);
  assert.deepEqual(original.stats, { peakBytes: 10384, visits: 1187 });
  assert.deepEqual(outcomes(original), {
    pairs: [{ earlierPaintId: 41, laterPaintId: 7, pixels: [-0] }],
    eligiblePaintIds: [41, 7],
  });
  limit("return run(pair(128,2,10700));");
});
