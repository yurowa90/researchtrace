// Public synthetic pretests: this file observes the frozen upstream candidate.
// A missing sharing API executes that baseline and fails on missing behavior.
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
const INPUT = "2d00dc8fa6887a27de4712270f759d4614a2a4992b1087f431a574f2fb21ac4b";
const FIXTURE_PIN = "09a0a0bb19d6f5aa23d788ea25a0d69675601b4bcba40a0afd9e3f91cdf8045a";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const raw = await readFile(id, "utf8");
assert.equal(hash(raw), PIN);
const upstream = await createPlannerCompactCandidate({
  root,
  enabled: true,
  preserveSelection: true,
  retirePrefix: true,
  retireValidationOnly: true,
});
upstream.configResolved({ server: { hmr: false } });
const input = upstream.transform(raw, id).code;
upstream.assertApplied();
assert.equal(hash(input), INPUT);
const api = new URL("../scripts/p8-planner-opaque-sharing-candidate.mjs", import.meta.url);
let factory;
try {
  await access(api);
  ({ createPlannerOpaqueSharingCandidate: factory } = await import(api.href));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
let source = input;
if (factory) {
  const plugin = await factory({ root, enabled: true });
  plugin.configResolved({ server: { hmr: false } });
  source = plugin.transform(input, id).code;
  plugin.assertApplied();
}

function locate(code) {
  const tree = ts.createSourceFile(id, code, ts.ScriptTarget.Latest, true),
    loops = [],
    helpers = [],
    reads = [];
  assert.equal(tree.parseDiagnostics.length, 0);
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
  assert.equal(loops.length, 1);
  return {
    tree,
    loop: loops[0],
    helper: helpers[0],
    reads: reads.filter((node) => node.getStart(tree) > loops[0].end),
  };
}
const fieldLengths =
  "[p.support,p.clipped,p.opaqueOverwritePixels,p.fullyClearedPixels].map(v=>v===null?null:v.length)";
const alias = "p.opaqueOverwritePixels!==null&&p.opaqueOverwritePixels===p.support";
function compile(code, forcedRead = -1) {
  const { tree, loop, helper, reads } = locate(code),
    edits = [];
  edits.push({
    at: loop.statement.end - 1,
    text: `
    globalThis.__completed.push({paintId:p.source.paintId,resident,peak,visits,D:typeof compactSavedBytes==='number'?compactSavedBytes:0,R:typeof retiredBytes==='number'?retiredBytes:0,fields:${fieldLengths},alias:${alias}});
    if(globalThis.__repeat!==undefined&&p.source.paintId===globalThis.__target)retirePaint(p,globalThis.__repeat);
  `,
  });
  if (helper && ts.isBlock(helper.body)) {
    edits.push({
      at: helper.body.getStart(tree) + 1,
      text: `
    if(globalThis.__overflow)retiredBytes=Number.MAX_SAFE_INTEGER;
    if(globalThis.__smallResident)resident=1;
    globalThis.__attempts.push({resident,R:retiredBytes,fields:${fieldLengths},alias:${alias}});
    if(globalThis.__tamper){ArrayBuffer.isView=()=>{__tamperCalls++;throw Error('late isView');};Object.defineProperty(nativeF32,Symbol.hasInstance,{value(){__tamperCalls++;throw Error('late instance');},configurable:true});Object.defineProperty(Object.getPrototypeOf(nativeF32.prototype),'length',{get(){__tamperCalls++;throw Error('late length');},configurable:true});}
    try {
  `,
    });
    edits.push({
      at: helper.body.end - 1,
      text: `
    }catch(error){globalThis.__failures.push({resident,R:retiredBytes,fields:${fieldLengths},alias:${alias}});throw error;}
  `,
    });
  }
  if (forcedRead >= 0) {
    assert.ok(reads[forcedRead]);
    const argument = reads[forcedRead].arguments[0];
    edits.push({ at: argument.getStart(tree), end: argument.end, text: "paints[0].clipped" });
  }
  for (const edit of edits.sort((a, b) => b.at - a.at))
    code = code.slice(0, edit.at) + edit.text + code.slice(edit.end ?? edit.at);
  const charge = "    resident += bytes;\n    peak = Math.max(peak, resident);";
  assert.equal(code.split(charge).length, 2);
  code = code.replace(
    charge,
    charge + "\n    globalThis.__charges.push({bytes,resident,peak,visits});",
  );
  code = code.replace(
    /^  const available = [^\n]+;$/m,
    (line) => line + "\n  globalThis.__branches.push({resident,available,visits});",
  );
  const bands = "    const bands = rows ? Math.ceil(rowSpan / rows) : 0;";
  assert.equal(code.split(bands).length, 2);
  code = code.replace(
    bands,
    bands + "\n    globalThis.__rows.push({rows,bands,rowSpan,fixed,tailUpper});",
  );
  const retirement = /\bretiredBytes\s*\+=\s*amount;/g;
  assert.ok([...code.matchAll(retirement)].length <= 1);
  code = code.replace(
    retirement,
    "(retiredBytes += amount,globalThis.__events.push({paintId:p.source.paintId,amount,R:retiredBytes,resident,peak,visits,whole,share:typeof share==='boolean'?share:null}));",
  );
  const result = ts.transpileModule(code, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  assert.equal(result.diagnostics.length, 0);
  return new vm.Script(result.outputText);
}
const rawScript = compile(raw),
  previousScript = compile(input),
  candidateScript = compile(source);
const fixtureFile = await readFile(
  new URL("./trace-planner-prefix-retirement.test.mjs", import.meta.url),
  "utf8",
);
assert.equal(hash(fixtureFile), FIXTURE_PIN, "PUBLIC_FIXTURE_FILE_IS_FROZEN");
const fixtureTree = ts.createSourceFile(
  "fixtures.mjs",
  fixtureFile,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.JS,
);
let baseFixture;
function find(node) {
  if (
    ts.isVariableDeclaration(node) &&
    node.name.getText(fixtureTree) === "fixture" &&
    ts.isNoSubstitutionTemplateLiteral(node.initializer)
  )
    baseFixture = node.initializer.text;
  ts.forEachChild(node, find);
}
find(fixtureTree);
assert.equal(typeof baseFixture, "string");
const fixture =
  baseFixture.slice(0, baseFixture.indexOf("// Input-only accounting.")) +
  `
function single(L=64,typed=false,width=128,height=2){const input=pair(width,height);input.paints.splice(1);for(const key of ['support','clipped','opaqueOverwritePixels'])input.paints[0][key]=typed?new Uint32Array(range(L)):range(L);return input;}
function disjoint(L=64,typed=false,cap=20000){const input=pair(128,1,cap);for(let i=0;i<2;i++)for(const key of ['support','clipped','opaqueOverwritePixels'])input.paints[i][key]=typed?new Uint32Array(range(L,i*L)):range(L,i*L);return input;}
function ledger(input){const area=input.width*input.height,own=L=>area<=2**24&&L>=64?96+4*L:32+8*L;let D=0,R=0,prefix=true,W=0;const events=[];
 for(const p of input.paints){if(p.source.kind.startsWith('text-'))prefix=false;for(const key of fields){const L=p[key].length;if(area<=2**24&&L>=64)D+=4*L-96;}
 const share=!prefix&&p.support.length===p.opaqueOverwritePixels.length;let amount=0;for(const key of(prefix?fields:['clipped','fullyClearedPixels']))amount+=own(p[key].length);if(share){amount+=own(p.opaqueOverwritePixels.length);W+=own(p.opaqueOverwritePixels.length);}R+=amount;events.push({paintId:p.source.paintId,amount,R,whole:prefix,share});}return{D,R,W,events};}
function report(input){const independent=ledger(input),result=capture(()=>exports.planTextCompositions(input));return{independent,result,completed:__completed,events:__events,charges:__charges,branches:__branches,rows:__rows,attempts:__attempts,failures:__failures,frozen:!result.threw&&frozen(result.value)};}
`;
function context(script = candidateScript, flags = {}) {
  const scope = vm.createContext({
    exports: {},
    __completed: [],
    __events: [],
    __charges: [],
    __branches: [],
    __rows: [],
    __attempts: [],
    __failures: [],
    __tamperCalls: 0,
    ...flags,
  });
  vm.runInContext(fixture, scope);
  script.runInContext(scope);
  return scope;
}
function execute(code, script = candidateScript, scope = context(script)) {
  return structuredClone(vm.runInContext(`(()=>{${code}})()`, scope, { timeout: 10000 }));
}
const limited = { threw: true, message: "PDF_RASTER_LIMIT", typeError: false };
const unverified = { threw: true, message: "PDF_TEXT_COMPOSITION_NOT_VERIFIED", typeError: false };
function preserves(actual, previous) {
  assert.equal(previous.result.threw, false);
  assert.equal(actual.result.threw, false);
  assert.deepEqual(actual.result.value.pairs, previous.result.value.pairs);
  assert.deepEqual(actual.result.value.eligiblePaintIds, previous.result.value.eligiblePaintIds);
  assert.equal(actual.result.value.stats.visits, previous.result.value.stats.visits);
  assert.equal(actual.frozen, true);
  assert.deepEqual(actual.rows, previous.rows);
  assert.deepEqual(
    actual.branches.map(({ available, visits }) => ({ available, visits })),
    previous.branches.map(({ available, visits }) => ({ available, visits })),
  );
  assert.ok(actual.result.value.stats.peakBytes <= previous.result.value.stats.peakBytes);
}
function checkLedger(actual, oracle) {
  assert.deepEqual(
    actual.events.map(({ paintId, amount, R, whole, share }) => ({
      paintId,
      amount,
      R,
      whole,
      share,
    })),
    actual.independent.events,
  );
  for (let i = 0; i < actual.completed.length; i++) {
    const value = actual.completed[i];
    assert.equal(value.resident + value.D + value.R, oracle.completed[i].resident);
  }
  if (!actual.result.threw)
    assert.equal(
      actual.result.value.stats.peakBytes,
      Math.max(...actual.charges.map((value) => value.resident)),
    );
}

test("factory composition, disabled pass-through, manifest inverses and transform guards", async (t) => {
  if (!factory) {
    t.skip("API_ABSENT: behavioral tests execute frozen upstream baseline");
    return;
  }
  for (const enabled of [undefined, false]) {
    const plugin = await factory({ root, ...(enabled === undefined ? {} : { enabled }) });
    assert.deepEqual(plugin.manifest, { enabled: false });
    assert.equal(plugin.transform(raw, id), undefined);
    assert.equal(plugin.transform(input, id), undefined);
  }
  await assert.rejects(
    factory({ root: resolve(root, "__synthetic_missing_sharing_root__"), enabled: 1 }),
    { message: "PLANNER_OPAQUE_SHARING_PREMISE" },
  );
  const disabled = await factory({
    root: resolve(root, "__synthetic_missing_sharing_root__"),
    enabled: false,
  });
  assert.deepEqual(disabled.manifest, { enabled: false }, "DISABLED_FACTORY_DOES_NOT_READ_FILES");
  const plugin = await factory({ root, enabled: true });
  assert.throws(() => plugin.configResolved({ server: { hmr: true } }));
  plugin.configResolved({ server: { hmr: false } });
  assert.throws(() => plugin.assertApplied());
  assert.equal(plugin.transform(input, resolve(root, "unrelated.ts")), undefined);
  assert.throws(() => plugin.transform(raw, id));
  assert.throws(() => plugin.transform(input + "\n", id));
  assert.throws(() => plugin.transform(input, id + "?query"));
  const output = plugin.transform(input, id).code;
  plugin.assertApplied();
  assert.throws(() => plugin.transform(input, id));
  assert.equal(plugin.manifest.rawSHA256, PIN);
  assert.equal(plugin.manifest.inputSHA256, INPUT);
  assert.equal(plugin.manifest.outputSHA256, hash(output));
  assert.equal(plugin.manifest.inverseSHA256, INPUT);
  assert.equal(plugin.manifest.composedInverseSHA256, PIN);
  let inverse = output;
  for (const edits of [plugin.manifest.edits, plugin.manifest.upstreamEdits])
    for (const { before, after } of [...edits].reverse()) {
      assert.equal(inverse.split(after).length, 2);
      inverse = inverse.replace(after, () => before);
    }
  assert.equal(inverse, raw);
  assert.equal([...output.matchAll(/\bretiredBytes\s*\+=\s*amount;/g)].length, 1);
  assert.equal(locate(output).reads.length, 9);
});
test("independent size ledger includes empty/ordinary/compact, typed and area cutoffs", () => {
  for (const L of [0, 1, 63, 64, 65])
    for (const typed of [false, true])
      for (const height of [1024, 1025]) {
        const code = `return report(single(${L},${typed},16384,${height}));`,
          old = execute(code, previousScript),
          oracle = execute(code, rawScript),
          actual = execute(code);
        preserves(actual, old);
        const own = 16384 * height <= 2 ** 24 && L >= 64 ? 96 + 4 * L : 32 + 8 * L;
        assert.equal(actual.independent.W, own);
        assert.equal(actual.events[0].amount - old.events[0].amount, own);
        assert.equal(actual.completed[0].alias, true, "OWNED_OPAQUE_MUST_REFERENCE_OWNED_SUPPORT");
        checkLedger(actual, oracle);
      }
});
test("small disjoint fixture has independently pinned dense bytes, visits and sharing reduction", () => {
  for (const [L, typed, oldPeak, newPeak, visits] of [
    [0, false, 5518, 5454, 141],
    [63, false, 10558, 9486, 1525],
    [63, true, 9046, 7974, 1525],
    [64, false, 10062, 9358, 1547],
    [64, true, 8526, 7822, 1547],
  ]) {
    const code = `return report(disjoint(${L},${typed}));`,
      old = execute(code, previousScript),
      actual = execute(code),
      oracle = execute(code, rawScript);
    assert.deepEqual(old.result.value.stats, { peakBytes: oldPeak, visits });
    preserves(actual, old);
    assert.deepEqual(actual.result.value.stats, { peakBytes: newPeak, visits });
    assert.ok(actual.completed.every((value) => value.alias));
    checkLedger(actual, oracle);
  }
});
test("band exact/one-short boundaries are independently computed at their own cap", () => {
  for (const [L, typed, oldCap, cap, visits] of [
    [0, false, 4148, 4084, 142],
    [63, false, 11112, 10040, 1662],
    [63, true, 9600, 8528, 1662],
    [64, false, 10616, 9912, 1686],
    [64, true, 9080, 8376, 1686],
  ]) {
    assert.deepEqual(
      execute(`return report(disjoint(${L},${typed},${oldCap}));`, previousScript).result.value
        .stats,
      { peakBytes: oldCap, visits },
    );
    assert.deepEqual(
      execute(`return report(disjoint(${L},${typed},${oldCap - 1}));`, previousScript).result,
      limited,
    );
    const old = execute(`return report(disjoint(${L},${typed},${cap}));`, previousScript),
      actual = execute(`return report(disjoint(${L},${typed},${cap}));`);
    assert.deepEqual(old.result, limited);
    assert.deepEqual(actual.result.value?.stats, { peakBytes: cap, visits });
    assert.deepEqual(
      actual.rows.map(({ rows }) => rows),
      [L === 0 ? 0 : 1],
    );
    assert.equal(actual.branches[0].available, old.branches[0].available);
    assert.deepEqual(execute(`return report(disjoint(${L},${typed},${cap - 1}));`).result, limited);
  }
});
test("strict subset stays separate; same-length different/invalid pixels refuse before sharing", () => {
  const subset =
    "const input=single();input.paints[0].opaqueOverwritePixels=range(63);return report(input);";
  const old = execute(subset, previousScript),
    actual = execute(subset);
  preserves(actual, old);
  assert.equal(actual.completed[0].alias, false);
  assert.equal(actual.events[0].amount, old.events[0].amount);
  for (const change of [
    "p.opaqueOverwritePixels=range(64,1);",
    "p.opaqueOverwritePixels[5]=4;",
    "p.opaqueOverwritePixels[63]=256;",
    "p.clipped=range(63);",
    "p.opaqueOverwritePixels[5]=NaN;",
    "Object.defineProperty(p.opaqueOverwritePixels,'5',{get(){calls++;return 5;}});",
  ]) {
    const code = `const input=single(),p=input.paints[0];let calls=0;${change}const value=report(input);return {value,calls};`;
    const oracle = execute(code, rawScript),
      value = execute(code);
    assert.deepEqual(oracle.value.result, unverified);
    assert.deepEqual(value.value.result, oracle.value.result);
    assert.equal(value.calls, 0);
    assert.deepEqual(value.value.completed, []);
    assert.deepEqual(value.value.events, []);
  }
});
test("input descriptor reads, caller aliases, typed views and signed-zero storage are unchanged", () => {
  for (const typed of [false, true]) {
    const code = `const input=single(64,${typed}),p=input.paints[0];p.clipped=p.opaqueOverwritePixels=p.support;const original=p.support,proto=Object.getPrototypeOf(original),descriptors=JSON.stringify(Object.getOwnPropertyDescriptors(original));const trace=[];
      if(!${typed})for(const key of ['support','clipped','opaqueOverwritePixels'])p[key]=new Proxy(p[key],{getOwnPropertyDescriptor(target,name){trace.push(key+':'+name);return Reflect.getOwnPropertyDescriptor(target,name);}});
      const value=report(input);return {value,trace,unchanged:Object.getPrototypeOf(original)===proto&&JSON.stringify(Object.getOwnPropertyDescriptors(original))===descriptors,values:Array.from(original)};`;
    const old = execute(code, previousScript),
      actual = execute(code);
    preserves(actual.value, old.value);
    assert.deepEqual(actual.trace, old.trace);
    assert.equal(actual.unchanged, true);
    assert.deepEqual(
      actual.values,
      Array.from({ length: 64 }, (_, i) => i),
    );
    assert.equal(actual.value.completed[0].alias, true);
  }
  for (const reversed of [false, true]) {
    const code = `const input=single(1),p=input.paints[0];p.support=p.clipped=[${reversed ? "0" : "-0"}];p.opaqueOverwritePixels=[${reversed ? "-0" : "0"}];const before=Object.is(p.support[0],-0);const value=report(input);return {value,before,after:Object.is(p.support[0],-0),opaque:Object.is(p.opaqueOverwritePixels[0],-0)};`;
    const actual = execute(code);
    assert.equal(actual.before, !reversed);
    assert.equal(actual.after, !reversed);
    assert.equal(actual.opaque, reversed);
    assert.equal(actual.value.completed[0].alias, true);
  }
});
test("first text shares, prefix whole retirement does not; unsafe and suffix image still share", () => {
  for (const variant of ["fill", "empty", "stroke", "unsafe", "mode1", "boundary"]) {
    const code = `const input=single('${variant}'==='empty'?0:64),p=input.paints[0],g=geometry().paints[0];g.opaqueOverwritePixels=g.support.slice();g.source.paintId=100;
      if('${variant}'==='stroke')p.source.kind='text-stroke';if('${variant}'==='unsafe')p.sourceSlot.advance=[0,0];if('${variant}'==='mode1')p.sourceSlot.state.mode=1;if('${variant}'==='boundary')p.boundaryContact=true;
      const image=geometry(0).paints[0];image.source.kind='image';image.source.paintId=101;input.paints.unshift(g);input.paints.push(image);return report(input);`;
    const old = execute(code, previousScript),
      actual = execute(code),
      oracle = execute(code, rawScript);
    preserves(actual, old);
    assert.equal(actual.completed[0].alias, false);
    assert.equal(actual.events[0].amount, old.events[0].amount);
    assert.equal(actual.completed[1].alias, true);
    assert.equal(actual.completed[2].alias, true);
    checkLedger(actual, oracle);
  }
});
test("dense/band text opaque consumer preserves a separate pair and signed-zero semantics", () => {
  for (const cap of [20000, 9000])
    for (const swapped of [false, true]) {
      const code = `const input=pair(128,2,${cap});input.paints[0].support=input.paints[0].clipped=[1,2];input.paints[1].support=input.paints[1].clipped=[2,3];const c=JSON.parse(JSON.stringify(input.paints[1]));c.source={...c.source,paintId:100,kind:'text-stroke'};c.support=c.clipped=[${swapped ? "0" : "-0"}];c.opaqueOverwritePixels=[${swapped ? "-0" : "0"}];input.paints.push(c);return report(input);`;
      const oracle = execute(code, rawScript),
        old = execute(code, previousScript),
        actual = execute(code);
      preserves(actual, old);
      assert.equal(oracle.result.threw, false);
      assert.deepEqual(actual.result.value.pairs, oracle.result.value.pairs);
      assert.deepEqual(actual.result.value.pairs[0].pixels, [2]);
      assert.equal(oracle.rows.length, cap === 9000 ? 1 : 0, "EXECUTED_RAW_BRANCH_PREMISE");
      assert.equal(actual.completed[2].alias, true);
      checkLedger(actual, oracle);
    }
});
test("failure at B validation preserves A's only retirement and no B share", () => {
  // The first paint fails inside opaque projection itself. These precede the
  // subset/slot/id/final-step failures below and must grant no credit at all.
  for (const [change, lastResident] of [
    ["input.limits.peakBytes=3347;", 2452],
    ["input.limits.visits=264;", 3348],
  ]) {
    const code = `const input=single();${change}return report(input);`,
      old = execute(code, previousScript),
      actual = execute(code),
      oracle = execute(code, rawScript);
    assert.deepEqual(oracle.result, limited);
    assert.deepEqual(old.result, limited);
    assert.deepEqual(actual.result, limited);
    assert.equal(old.charges.at(-1).resident, lastResident, "OPAQUE_PROJECTION_FAILURE_PREMISE");
    assert.deepEqual(actual.charges, old.charges);
    assert.deepEqual(actual.completed, []);
    assert.deepEqual(actual.events, []);
  }
  const good = execute("const input=disjoint();return report(input);", previousScript),
    lastVisit = good.completed[1].visits;
  for (const [change, error] of [
    ["input.paints[1].clipped=range(63,64);", unverified],
    ["input.paints[1].sourceSlot.state.fontRef='';", unverified],
    ["input.paints[1].source.paintId=41;", unverified],
    [`input.limits.visits=${lastVisit - 1};`, limited],
  ]) {
    const code = `const input=disjoint();${change}return report(input);`,
      oracle = execute(code, rawScript),
      actual = execute(code);
    assert.deepEqual(oracle.result, error);
    assert.deepEqual(actual.result, error);
    assert.deepEqual(
      actual.completed.map(({ paintId }) => paintId),
      [41],
    );
    assert.equal(actual.events.length, 1);
    assert.equal(actual.events[0].amount, 736);
    assert.equal(actual.events[0].share, true);
  }
});
test("share and retirement commit atomically, and repeat cannot double-credit an alias", () => {
  for (const [flags, resident, R] of [
    [{ __overflow: true }, 4534, Number.MAX_SAFE_INTEGER],
    [{ __smallResident: true }, 1, 0],
  ]) {
    const actual = execute(
      "return report(single());",
      candidateScript,
      context(candidateScript, flags),
    );
    assert.deepEqual(actual.result, unverified);
    assert.deepEqual(actual.events, []);
    assert.deepEqual(actual.failures, [{ resident, R, fields: [64, 64, 64, 0], alias: false }]);
  }
  for (const whole of [false, true]) {
    const actual = execute(
      "return report(single());",
      candidateScript,
      context(candidateScript, { __repeat: whole, __target: 41 }),
    );
    assert.deepEqual(actual.result, unverified);
    assert.equal(actual.events.length, 1);
    assert.equal(actual.events[0].amount, 736);
    assert.equal(actual.failures[0].alias, true);
    assert.equal(actual.failures[0].R, 736);
  }
});
test("current successes preserve selection across a cap sweep; single-paint peak is historic", () => {
  let successes = 0,
    advances = 0;
  for (const L of [0, 63, 64]) {
    const oldCap = L === 0 ? 4148 : L === 63 ? 11112 : 10616;
    const W = L === 0 ? 64 : L === 63 ? 1072 : 704;
    const caps = new Set([oldCap - W, oldCap - 1, oldCap, oldCap + 1]);
    for (let cap = oldCap - W - 1; cap <= oldCap + 1; cap += 17) caps.add(cap);
    for (const cap of caps) {
      const code = `return report(disjoint(${L},false,${cap}));`,
        old = execute(code, previousScript),
        actual = execute(code);
      if (!old.result.threw) {
        successes++;
        preserves(actual, old);
      } else if (!actual.result.threw) {
        advances++;
        assert.deepEqual(actual.result.value.pairs, []);
        assert.deepEqual(actual.result.value.eligiblePaintIds, []);
        assert.equal(actual.branches[0].available, old.branches[0].available);
      }
    }
  }
  assert.ok(successes >= 3, "OLD_SUCCESS_DOMAIN_IS_NONEMPTY");
  assert.ok(advances >= 3, "NEW_SUCCESS_DOMAIN_ADVANCE_IS_EXERCISED");
  for (const L of [0, 64]) {
    const code = `return report(single(${L}));`,
      old = execute(code, previousScript),
      actual = execute(code);
    preserves(actual, old);
    assert.deepEqual(actual.result.value.stats, old.result.value.stats);
    assert.equal(actual.events[0].amount - old.events[0].amount, L === 0 ? 32 : 352);
  }
});
test("nine guards, late tampering and per-call reset retain existing guarantees", () => {
  assert.equal(locate(source).reads.length, 9);
  for (let index = 0; index < 9; index++) {
    const script = compile(source, index),
      actual = execute(
        `return report(prefixPair('${index < 2 || index === 8 ? "dense" : "band"}'));`,
        script,
      );
    assert.deepEqual(actual.result, unverified);
  }
  const tampered = execute(
    "const value=report(single());return {value,calls:__tamperCalls};",
    candidateScript,
    context(candidateScript, { __tamper: true }),
  );
  assert.equal(tampered.calls, 0);
  assert.equal(tampered.value.events[0].amount, 736);
  const fresh = execute("return exports.planTextCompositions(disjoint());");
  for (const before of [
    "exports.planTextCompositions(single());",
    "const bad=disjoint();bad.paints[1].source.paintId=41;capture(()=>exports.planTextCompositions(bad));",
  ])
    assert.deepEqual(execute(before + "return exports.planTextCompositions(disjoint());"), fresh);
  assert.deepEqual(fresh.stats, { peakBytes: 9358, visits: 1547 });
});
