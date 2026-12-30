// Supplemental verification after the observer implementation. Expected roles
// and bytes come from the frozen planner formulas, not observer-generated code.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";
import { createPlannerCompactCandidate } from "../scripts/p8-planner-compact-candidate.mjs";
import {
  createPlannerChargeObserver,
  initPlannerChargeObserver,
} from "../scripts/p8-planner-charge-observer.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const id = resolve(root, "lib/trace/record-extract/text-composition-plan.ts");
const raw = await readFile(id, "utf8");
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "f21324781cb0bfb04a416f78aea99bf7fc481ee028abc7e5d772dec455583771",
);
const compact = await createPlannerCompactCandidate({
  root,
  enabled: true,
  preserveSelection: true,
  retirePrefix: true,
  retireValidationOnly: true,
});
compact.configResolved({ server: { hmr: false } });
const validation = compact.transform(raw, id).code;
compact.assertApplied();
const sources = { raw, "validation-retirement": validation };
function compile(source) {
  const result = ts.transpileModule(source, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  assert.equal(result.diagnostics.length, 0);
  return new vm.Script(result.outputText);
}
const originalScripts = {},
  observedScripts = {};
for (const [variant, input] of Object.entries(sources)) {
  // Independent baseline instrumentation records actual successful charge
  // values and the original branch boundary, without role labels.
  const charge = "    resident += bytes;\n    peak = Math.max(peak, resident);";
  assert.equal(input.split(charge).length, 2);
  let baseline = input.replace(charge, charge + "\n    globalThis.__charges.push(bytes);");
  const available = /^  const available = [^\n]+;$/gm;
  assert.equal([...baseline.matchAll(available)].length, 1);
  baseline = baseline.replace(
    available,
    (line) => line + "\n  globalThis.__branch={at:__charges.length,resident,available};",
  );
  originalScripts[variant] = compile(baseline);
  const observer = await createPlannerChargeObserver({ root, enabled: true, variant });
  observer.configResolved?.({ server: { hmr: false } });
  observedScripts[variant] = compile(observer.transform(input, id).code);
  observer.assertApplied();
}
const fixture = `
const range=(length,start=0)=>Array.from({length},(_,i)=>start+i);
function state(){return {fontRef:'F',fontSize:10,fontMatrix:[0.001,0,0,0.001,0,0],deviceTextMatrix:[1,0,0,-1,0,4],hscale:1,charSpacing:0,wordSpacing:0,rise:0,mode:0,fillAlpha:1,strokeAlpha:1};}
function paint(id,ordinal,origin,advance,end,support){return {source:{paintId:id,operatorOrder:12,callOrdinal:ordinal,glyphOrdinal:ordinal,kind:'text-fill'},sourceSlot:{rawIndex:ordinal,glyphWidth:advance*100,origin:[origin,3],advance:[advance,0],end:[end,3],tjBefore:[],state:state()},signature:'same-native-state',support:support.slice(),clipped:support.slice(),opaqueOverwritePixels:[],fullyClearedPixels:[],boundaryContact:false};}
function pair(cap){return {policy:'source-faithful',width:128,height:2,paints:[paint(41,0,310.12499625,2.8749997499999997,312.999996,[-0,...range(63,1)]),paint(7,1,312.999996,5.7499994999999995,318.7499955,[0,...range(63,64)])],limits:{peakBytes:cap,visits:8000000}};}
function capture(fn){try{return {threw:false,value:fn()};}catch(error){return {threw:true,message:error?.message,typeError:error instanceof TypeError};}}
`;
function run(variant, cap, observed) {
  const scope = vm.createContext({ exports: {}, __charges: [], __branch: null });
  vm.runInContext(fixture, scope);
  if (observed) vm.runInContext(`(${initPlannerChargeObserver.toString()})();`, scope);
  (observed ? observedScripts : originalScripts)[variant].runInContext(scope);
  return structuredClone(
    vm.runInContext(
      `(()=>{const result=capture(()=>exports.planTextCompositions(pair(${cap})));return {result,branch:__branch,charges:__charges,numbers:globalThis.__p8PlannerChargeNumbers?Array.from(globalThis.__p8PlannerChargeNumbers):null};})()`,
      scope,
    ),
  );
}
function record(report) {
  assert.equal(report.numbers.length, 9420);
  assert.deepEqual(report.numbers.slice(0, 12), [1, 64, 1, 0, 40, 29, 27, 3, 147, 0, 0, 1]);
  return report.numbers.slice(12, 12 + 147);
}
const bucket = (value, role) => value.slice(27 + 3 * role, 27 + 3 * role + 3);

// Independent constants: n=2, area=128*2=256, J=1 shared pixel, P=1 pair.
// Dense workspace=13*area=3328. Band rowSpan=1 and rows=1:
// fixed=17*n+4*(rowSpan+1)+256=298; workspace=fixed+15*128=2218.
// Shared=16J=16; queue=8n=16; included=n=2;
// pair result=64P+8J=72; final result=8n+64=80.
const directRoles = [21, 22, 23, 24, 25, 26, 27, 28];
for (const variant of Object.keys(sources))
  for (const mode of ["dense", "band"])
    test(`${variant} ${mode}: eight direct roles match independent original reservations`, () => {
      const cap = mode === "dense" ? 20000 : 10900;
      const baseline = run(variant, cap, false),
        actual = run(variant, cap, true);
      assert.equal(baseline.result.threw, false);
      assert.deepEqual(actual.result, baseline.result);
      const expectedPeak =
        variant === "raw" ? (mode === "dense" ? 11494 : 10384) : mode === "dense" ? 10086 : 8976;
      assert.deepEqual(actual.result.value.stats, {
        peakBytes: expectedPeak,
        visits: mode === "dense" ? 1176 : 1187,
      });
      assert.ok(Object.is(actual.result.value.pairs[0].pixels[0], -0));
      const expectedBytes =
        mode === "dense" ? [3328, 16, 0, 0, 16, 2, 72, 80] : [0, 0, 2218, 16, 16, 2, 72, 80];
      const expectedSequence =
        mode === "dense" ? [3328, 16, 16, 2, 72, 80] : [2218, 16, 16, 2, 72, 80];
      assert.deepEqual(
        baseline.charges.slice(baseline.branch.at),
        expectedSequence,
        "ORIGINAL_EXECUTED_CHARGE_SEQUENCE_PREMISE",
      );
      const value = record(actual);
      assert.equal(value[0], 3);
      assert.equal(value[1], variant === "raw" ? 0 : 1);
      assert.equal(value[3], 2);
      assert.equal(value[10], -1);
      assert.equal(value[24], 0);
      for (let i = 0; i < directRoles.length; i++) {
        const bytes = expectedBytes[i];
        assert.deepEqual(
          bucket(value, directRoles[i]),
          bytes ? [1, 1, bytes] : [0, 0, 0],
          `DIRECT_ROLE_${directRoles[i]}`,
        );
      }
      assert.equal(
        expectedBytes.reduce((sum, bytes) => sum + bytes, 0),
        expectedPeak - baseline.branch.resident,
      );
    });

test("both variants: first band-workspace refusal has role23/site9 and no later direct charge", () => {
  // cap8000 admits both projections but cannot reserve the first one-row band.
  // Raw-equivalent available=8000-7980=20 in either variant; no clamp is used.
  for (const variant of Object.keys(sources)) {
    const baseline = run(variant, 8000, false),
      actual = run(variant, 8000, true);
    assert.deepEqual(baseline.result, {
      threw: true,
      message: "PDF_RASTER_LIMIT",
      typeError: false,
    });
    assert.deepEqual(actual.result, baseline.result);
    assert.equal(baseline.branch.available, 20);
    assert.deepEqual(baseline.charges.slice(baseline.branch.at), []);
    const value = record(actual),
      resident = variant === "raw" ? 7980 : 6572,
      peak = variant === "raw" ? 7980 : 6956;
    assert.equal(value[0], 5);
    assert.equal(value[10], 23);
    assert.equal(value[11], 2218);
    assert.equal(value[12], 0);
    assert.equal(value[13], resident);
    assert.equal(value[14], peak);
    assert.equal(value[15], 901);
    assert.equal(value[16], 8000);
    assert.equal(value[18], 2);
    assert.equal(value[21], 9);
    assert.equal(value[22], resident);
    assert.equal(value[23], peak);
    assert.equal(value[24], 1);
    for (const role of directRoles)
      assert.deepEqual(bucket(value, role), role === 23 ? [1, 0, 0] : [0, 0, 0]);
  }
});
