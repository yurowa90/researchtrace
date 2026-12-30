// Observation only. No planner input/result or control-flow substitution.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { createPlannerCompactCandidate } from "../scripts/p8-planner-compact-candidate.mjs";
import {
  createOwnedSourceMemoryObserver,
  initOwnedSourceMemoryObserver,
} from "../scripts/p8-owned-source-memory-observer.mjs";
const root = fileURLToPath(new URL("../", import.meta.url)),
  name = "lib/trace/record-extract/text-composition-plan.ts",
  id = resolve(root, name);
const raw = await readFile(id, "utf8"),
  hash = (value) => createHash("sha256").update(value).digest("hex");
const compact = await createPlannerCompactCandidate({ root, enabled: true });
const candidate = compact.transform(raw, id).code;
compact.assertApplied();
function run(source, cap) {
  const context = vm.createContext({ exports: {} });
  vm.runInContext(`(${initOwnedSourceMemoryObserver.toString()})()`, context);
  vm.runInContext(
    ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText,
    context,
  );
  return structuredClone(
    vm.runInContext(
      `(()=>{const p={source:{paintId:1,operatorOrder:0,callOrdinal:0,glyphOrdinal:null,kind:'geometry-fill'},signature:'',support:Array.from({length:64},(_,i)=>i),clipped:Array.from({length:64},(_,i)=>i),opaqueOverwritePixels:[],fullyClearedPixels:[],boundaryContact:false};let result,error;try{result=exports.planTextCompositions({width:128,height:1,paints:[p],limits:{peakBytes:${cap},visits:8000000}});}catch(e){error=e.message;}return{result,error,numbers:Array.from(__p8OwnedSourceMemoryNumbers)};})()`,
      context,
    ),
  );
}
test("observer explicitly pins raw/compact modes and preserves complete candidate lines", async () => {
  const rawObserver = await createOwnedSourceMemoryObserver({ root, enabled: true });
  const observer = await createOwnedSourceMemoryObserver({
    root,
    enabled: true,
    compactPlanner: true,
  });
  assert.throws(() => rawObserver.transform(candidate, id), /PREMISE/);
  assert.throws(() => observer.transform(raw, id), /PREMISE/);
  assert.throws(() => observer.transform(candidate + "\n", id), /PREMISE/);
  const observed = observer.transform(candidate, id).code;
  const lines = observed.split(/(?<=\n)/);
  let at = 0;
  for (const line of candidate.split(/(?<=\n)/)) {
    while (at < lines.length && lines[at] !== line) at++;
    assert.ok(at < lines.length);
    at++;
  }
  const e = observer.manifest.evidence[0];
  assert.equal(e.inputSHA256, hash(candidate));
  assert.equal(e.inverseSHA256, hash(candidate));
  assert.equal(e.outputSHA256, hash(observed));
  for (const cap of [2554, 2553]) {
    const before = run(candidate, cap),
      after = run(observed, cap);
    assert.deepEqual(
      { result: after.result, error: after.error },
      { result: before.result, error: before.error },
    );
    assert.equal(after.numbers[3], 1); // Failure leaves the last successful-charge visit sample (7+128+128), not final visits.
    assert.equal(after.numbers[11], cap === 2554 ? 392 : 263);
    assert.equal(after.numbers[15], cap === 2554 ? 3 : 5);
    if (cap === 2554) {
      assert.equal(after.numbers[14], 2554);
      assert.deepEqual(after.numbers.slice(16, 19), [-1, -1, -1]);
    } else assert.deepEqual(after.numbers.slice(16, 19), [64, 2490, 2553]);
  }
});
