// §9 public pretests. Actual candidate declarations, original snapshot and budget.
// Reused without weakening: producer L5/L16 forbidden leaves/accessors/prototypes,
// depth/buffer/cap cases; comparison L8 key ordering, L17 C1/C6/C2 raw pins,
// inverse/reader/factory; lifecycle C5/C4 + producer siblings cover L14/L15.
// This file adds direct null-leaf, release-fault and unchanged-visit witnesses.
// Native two-pass source-guard execution remains the coordinator's browser gate;
// extracted producer/lifecycle checks alone do not establish native completion.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { createOwnedSourceCandidate } from "../scripts/p8-owned-source-candidate.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const glyph = "lib/trace/record-extract/glyph-ink-observer.ts";
const budgetPath = "lib/trace/record-extract/pixel-region-index.ts";
const hash = (text) => createHash("sha256").update(text).digest("hex");
const raw = await readFile(resolve(root, glyph), "utf8");
const budget = await readFile(resolve(root, budgetPath), "utf8");
assert.equal(hash(raw), "b6f02ae4d72399123338c3a5b34a1dda9e66eafc9203fc01922775aca0a9fe64");
assert.equal(hash(budget), "d3f0f3a2ef98b352389123c1b4de3e789277e7cf2c631c70e8664a2881177f05");
const candidate = await createOwnedSourceCandidate({ root, enabled: true });
const transformed = candidate.transform(raw, resolve(root, glyph));
assert.equal(typeof transformed?.code, "string", "API_PREMISE_ACTUAL_CANDIDATE_REQUIRED");
function parse(source) {
  const ast = ts.createSourceFile(glyph, source, ts.ScriptTarget.Latest, true);
  assert.equal(ast.parseDiagnostics.length, 0, "API_PREMISE_VALID_AST");
  return ast;
}
function transpile(source) {
  const result = ts.transpileModule(source, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  assert.equal(result.diagnostics.length, 0, "API_PREMISE_TRANSPILATION");
  return result.outputText;
}
const ast = parse(transformed.code),
  rawAST = parse(raw);
const selected = ast.statements.filter((node) => {
  if (ts.isFunctionDeclaration(node))
    return /^(ownedSource|copyOwnedSourceRoots$|sameOwnedSource$|reject$)/u.test(
      node.name?.text ?? "",
    );
  return (
    ts.isVariableStatement(node) &&
    node.declarationList.declarations.some(
      (decl) => ts.isIdentifier(decl.name) && /^(ownedSource|ERROR$)/u.test(decl.name.text),
    )
  );
});
for (const name of ["copyOwnedSourceRoots", "sameOwnedSource", "reject"])
  assert.equal(
    selected.filter((node) => ts.isFunctionDeclaration(node) && node.name.text === name).length,
    1,
    "API_PREMISE_UNIQUE_DECLARATION",
  );
const snapshots = rawAST.statements.filter(
  (node) => ts.isFunctionDeclaration(node) && node.name?.text === "snapshot",
);
assert.equal(snapshots.length, 1, "API_PREMISE_RAW_SNAPSHOT");
const runtime = `const pixel=(()=>{const exports={};${transpile(budget)}\nreturn exports;})();
const {reservePixelRegionRetained}=pixel;
${transpile(selected.map((node) => node.getText(ast)).join("\n") + "\n" + snapshots[0].getText(rawAST))}`;
const fixture = () => ({
  operators: { fnArray: [1], argsArray: [[7]] },
  OPS: { show: 1 },
  viewport: { width: 1, height: 1, transform: [1, 0, 0, 1, 0, 0] },
});

// Independent nominal event trace, derived from §2 allocation rules and the
// fixed descriptor nesting order, never from candidate M/peak or candidate AST.
// Every array length descriptor is temporary BEFORE the array's 128-byte charge.
// Each primitive object vector is fully precharged, then returned after freeze.
function nominal(roots, drop = true) {
  let working = 0,
    peak = 0,
    visits = 0;
  const events = [];
  const delta = (bytes, path) => {
    working += bytes;
    peak = Math.max(peak, working);
    events.push({ bytes, path, working });
  };
  const descriptor = (path, body) => {
    delta(64, path + ":descriptor");
    body();
    delta(-64, path + ":descriptor");
  };
  const copy = (value, path) => {
    visits++;
    if (value === null || typeof value !== "object") return;
    const typed = ArrayBuffer.isView(value),
      array = Array.isArray(value) || typed;
    const keys = array
      ? Array.from({ length: value.length }, (_, index) => index)
      : Object.keys(value);
    if (array && !typed) descriptor(path + ":length", () => {});
    delta(array ? 128 : 192, path + ":node");
    for (const key of keys) {
      visits++;
      if (array) delta(8, path + ":" + key);
      descriptor(path + ":" + key, () => {
        if (!array) delta(16, path + ":" + key);
        copy(value[key], path + "." + key);
      });
    }
    visits++;
    if (
      drop &&
      !array &&
      keys.every((key) => value[key] === null || typeof value[key] !== "object")
    )
      delta(-(64 + 8 * keys.length), path + ":leaf");
  };
  delta(64, "template");
  delta(384, "envelope");
  for (const key of ["operators", "OPS", "viewport"]) descriptor(key, () => copy(roots[key], key));
  delta(-64, "template");
  visits++;
  return { M: working, peak, visits, events };
}

function evaluate(body, roots = fixture(), setup = "") {
  const allocations = { keys: 0, descriptor: 0 };
  const objectProxy = new Proxy(Object, {
    get(target, key) {
      if (key === "keys" || key === "getOwnPropertyDescriptor")
        return (...args) => {
          allocations[key === "keys" ? "keys" : "descriptor"]++;
          return Reflect.apply(target[key], target, args);
        };
      return Reflect.get(target, key);
    },
  });
  return JSON.parse(
    runInNewContext(
      runtime +
        `
    JSON.stringify((()=>{
      const roots=${JSON.stringify(roots)},signal={aborted:false};
      const budget=pixel.createPixelRegionBudget();let working=0,peak=0,visits=0;
      const trace=[];
      const accounting={regionBudget:budget,reserve(n){working+=n;peak=Math.max(peak,working);trace.push([n,working]);},
        release(n){working-=n;trace.push([-n,working]);if(working<0)throw Error('UNDERFLOW');},visit(){visits++;}};
      const retained=()=>pixel.getPixelRegionStats(accounting.regionBudget).retainedBytes;
      const capture=(fn)=>{try{return {threw:false,value:fn()};}catch(error){return {threw:true,error};}};
      ${setup}
      ${body}
    })());`,
      { Object: objectProxy, allocations },
      { timeout: 5000 },
    ),
  );
}

test("L1/L11 independent charge trace fixes old peak1896 and new peak1824 before observing candidate", () => {
  const before = nominal(fixture(), false),
    after = nominal(fixture());
  assert.equal(before.M, 384 + 672 + 584);
  assert.equal(before.peak, 64 + 1640 + 3 * 64);
  assert.equal(after.M, 1640 - (64 + 8));
  assert.equal(after.peak, 64 + 1568 + 3 * 64);
  assert.equal(after.visits, 18 + 6 + 9 + 7 + 1);
  assert.equal(after.events.find((event) => event.path === "OPS:leaf").bytes, -72);
  const result = evaluate(`
    const output=copyOwnedSourceRoots(roots,accounting,signal);
    const report={M:output.retainedBytes,working,retained:retained(),peak,visits,
      ops:output.metadata.OPS.children,keys:[...output.metadata.OPS.keys],
      opLength:output.metadata.operators.children.length,
      viewportArray:Array.isArray(output.metadata.viewport.children[2].children),trace:trace.slice()};
    output.revoke();return {...report,after:[working,retained(),output.retainedBytes]};`);
  assert.deepEqual(
    result.trace,
    after.events.map(({ bytes, working }) => [bytes, working]),
    "FINAL_ASSERTION_EXACT_CHARGE_TRACE",
  );
  assert.deepEqual(
    { ...result, trace: undefined },
    {
      M: 1568,
      working: 1568,
      retained: 1568,
      peak: 1824,
      visits: 41,
      ops: null,
      keys: ["show"],
      opLength: 2,
      viewportArray: true,
      after: [0, 0, 0],
      trace: undefined,
    },
  );
});

for (const count of [0, 1, 9])
  test(`L2/L11 primitive object K=${count}: exact D, key order, visits and precharge`, () => {
    const values = [0, "ab", true, null, undefined, -0, false, 7, ""];
    const literals = ["0", "'ab'", "true", "null", "undefined", "-0", "false", "7", "''"];
    const roots = fixture();
    roots.OPS = Object.fromEntries(
      Array.from({ length: count }, (_, index) => ["k" + index, values[index]]),
    );
    const expected = nominal(roots),
      prior = nominal(roots, false);
    assert.equal(prior.M - expected.M, 64 + 8 * count);
    if (count === 9) {
      assert.equal(expected.M, 1632);
      assert.equal(expected.peak, 1888);
      assert.equal(
        Math.max(
          ...expected.events
            .filter((event) => event.path.startsWith("OPS"))
            .map((event) => event.working),
        ),
        1544,
      );
    }
    const result = evaluate(
      `roots.OPS=Object.create(null);${literals
        .slice(0, count)
        .map((value, index) => `roots.OPS.k${index}=${value};`)
        .join("")}
    const output=copyOwnedSourceRoots(roots,accounting,signal);
    const validTree=(node)=>{if(node.children===null)return !Array.isArray(node.source)&&Array.isArray(node.keys);
      return Array.isArray(node.children)&&node.children.every(child=>child===undefined||validTree(child));};
    const report={M:output.retainedBytes,peak,visits,nullLeaf:output.metadata.OPS.children===null,
      keys:[...output.metadata.OPS.keys],frozen:Object.isFrozen(output.metadata.OPS.keys),trace:trace.slice(),
      tree:['operators','OPS','viewport'].every(key=>validTree(output.metadata[key]))};
    output.revoke();return {...report,after:[working,retained()]};`,
      roots,
    );
    assert.equal(result.nullLeaf, true, "FINAL_ASSERTION_PRIMITIVE_CHILD_VECTOR_IS_NULL");
    assert.deepEqual(result.keys, Object.keys(roots.OPS));
    assert.equal(result.frozen, true);
    assert.equal(result.tree, true);
    assert.equal(result.M, expected.M);
    assert.equal(result.peak, expected.peak);
    assert.equal(result.visits, expected.visits);
    assert.deepEqual(
      result.trace,
      expected.events.map(({ bytes, working }) => [bytes, working]),
    );
    assert.deepEqual(result.after, [0, 0]);
  });

for (const [name, setup, OPS] of [
  ["object first", "roots.OPS={a:{},b:1};", { a: {}, b: 1 }],
  ["array middle", "roots.OPS={a:1,b:[2],c:3};", { a: 1, b: [2], c: 3 }],
  [
    "typed last",
    "roots.OPS={a:1,b:2,c:new Uint8Array([1])};",
    { a: 1, b: 2, c: new Uint8Array([1]) },
  ],
  ["empty array only", "roots.OPS={a:[]};", { a: [] }],
])
  test(`L3 composite ${name} retains parent vector and exact child index`, () => {
    const expected = nominal({ ...fixture(), OPS });
    const result = evaluate(`${setup}
    const output=copyOwnedSourceRoots(roots,accounting,signal),node=output.metadata.OPS;
    const keys=Object.keys(roots.OPS),composites=keys.map((key)=>roots.OPS[key]!==null&&typeof roots.OPS[key]==='object');
    const report={M:output.retainedBytes,peak,visits,parentArray:Array.isArray(node.children),length:node.children.length,
      correspondence:keys.map((key,index)=>composites[index]?node.children[index].source===output.roots.OPS[key]:node.children[index]===undefined),
      emptyObjectLeaf:node.children[0]?.keys?.length===0?node.children[0].children===null:null};
    output.revoke();return {...report,after:[working,retained()]};`);
    assert.equal(result.parentArray, true);
    assert.equal(result.length, result.correspondence.length);
    assert.ok(result.correspondence.every(Boolean));
    assert.deepEqual(result.after, [0, 0]);
    if (name === "object first")
      assert.equal(result.emptyObjectLeaf, true, "FINAL_ASSERTION_EMPTY_OBJECT_IS_LEAF");
    assert.equal(result.M, expected.M);
    assert.equal(result.peak, expected.peak);
    assert.equal(result.visits, expected.visits);
  });

for (const [name, setup, OPS] of [
  ["primitive", "roots.OPS=[1,'s',true,null,undefined,-0];", [1, "s", true, null, undefined, -0]],
  ["empty", "roots.OPS=[];", []],
  ["sparse", "roots.OPS=new Array(2);roots.OPS[1]=4;", [, 4]],
  ["typed", "roots.OPS=new Uint8Array([1,2]);", new Uint8Array([1, 2])],
  ["mixed", "roots.OPS=[{},[1],7];", [{}, [1], 7]],
])
  test(`L4/L5 ${name} arrays keep frozen ordinary child vectors`, () => {
    const expected = nominal({ ...fixture(), OPS });
    const result = evaluate(`${setup}
    const output=copyOwnedSourceRoots(roots,accounting,signal),node=output.metadata.OPS;
    const report={M:output.retainedBytes,peak,visits,array:Array.isArray(output.roots.OPS),children:Array.isArray(node.children),
      frozen:Object.isFrozen(node.children),length:node.children.length,expected:roots.OPS.length,
      hole:Object.hasOwn(output.roots.OPS,'0'),negativeZero:roots.OPS.length===6?Object.is(output.roots.OPS[5],-0):true};
    output.revoke();return {...report,after:[working,retained()]};`);
    assert.equal(result.array, true);
    assert.equal(result.children, true);
    assert.equal(result.frozen, true);
    assert.equal(result.length, result.expected);
    assert.equal(result.hole, result.expected > 0);
    assert.equal(result.negativeZero, true);
    assert.deepEqual(result.after, [0, 0]);
    assert.equal(result.M, expected.M);
    assert.equal(result.peak, expected.peak);
    assert.equal(result.visits, expected.visits);
  });

const comparisonSetup = `roots.operators={list:[{x:2,s:'ab'},7],flag:true};
const output=copyOwnedSourceRoots(roots,accounting,signal),source=output.roots.operators,expected=snapshot(source),metadata=output.metadata.operators;
let compared=0,reservations=0;const compareAccounting={visit(){compared++;},reserve(){reservations++;}};
const compare=(expect=expected,node=metadata)=>sameOwnedSource(source,expect,node,compareAccounting);
let rejectMessage;try{reject();}catch(error){rejectMessage=error.message;}
const classify=(fn)=>{const result=capture(fn);if(!result.threw)return result.value===false?'false':result.value===true?'true':'other';
return result.error instanceof TypeError?'TypeError':result.error?.message===rejectMessage?'reject':'other';};`;

test("L6/L7/L8 actual null-leaf path preserves 23 visits, all mismatch prefixes and independent snapshot", () => {
  const result = evaluate(
    comparisonSetup +
      `
    const leafNull=metadata.children[0].children[0].children===null;
    allocations.keys=0;allocations.descriptor=0;
    const successes=[];for(let i=0;i<2;i++){compared=0;successes.push([compare(),compared]);}
    const allocationCounts={...allocations},mismatches=[];
    for(let which=0;which<5;which++){const changed=snapshot(source);
      if(which===0)changed.list.length=1;if(which===1)changed.list[0].x=3;
      if(which===2)changed.list[0].s='ac';if(which===3)changed.list[1]=8;if(which===4)changed.flag=false;
      compared=0;mismatches.push([compare(changed),compared]);}
    const reordered={flag:true,list:expected.list};const order=compare(reordered);
    roots.operators.list[0].s='zz';roots.operators.list[0].x=99;
    const independent=source.list[0].s==='ab'&&expected.list[0].s==='ab'&&expected.list[0].x===2;
    output.revoke();return {leafNull,successes,mismatches,allocationCounts,reservations,order,independent,after:[working,retained()]};`,
  );
  assert.equal(result.leafNull, true, "FINAL_ASSERTION_COMPARISON_REACHES_NEW_NULL_PATH");
  assert.deepEqual(result.successes, [
    [true, 23],
    [true, 23],
  ]);
  assert.deepEqual(result.mismatches, [
    [false, 7],
    [false, 15],
    [false, 19],
    [false, 21],
    [false, 23],
  ]);
  assert.deepEqual(result.allocationCounts, { keys: 0, descriptor: 0 });
  assert.equal(result.reservations, 0);
  assert.equal(result.order, false);
  assert.equal(result.independent, true);
  assert.deepEqual(result.after, [0, 0]);
});

for (const forge of [
  "array null",
  "nonleaf null",
  "leaf undefined",
  "leaf missing keys",
  "cross root",
  "cross page",
  "revoked",
]) {
  test(`L9 ${forge} rejects authority without TypeError success`, () => {
    const result = evaluate(
      comparisonSetup +
        `
      const leaf=metadata.children[0].children[0],arr=metadata.children[0];let outcome,restore=()=>{},other;
      try{
        if(${JSON.stringify(forge)}==='array null'){const saved=arr.children;arr.children=null;restore=()=>arr.children=saved;outcome=classify(()=>sameOwnedSource(source.list,expected.list,arr,compareAccounting));}
        if(${JSON.stringify(forge)}==='nonleaf null'){const saved=metadata.children;metadata.children=null;restore=()=>metadata.children=saved;outcome=classify(()=>compare());}
        if(${JSON.stringify(forge)}==='leaf undefined'){const saved=leaf.children;leaf.children=undefined;restore=()=>leaf.children=saved;outcome=classify(()=>sameOwnedSource(source.list[0],expected.list[0],leaf,compareAccounting));}
        if(${JSON.stringify(forge)}==='leaf missing keys'){const saved=leaf.keys;leaf.keys=undefined;restore=()=>leaf.keys=saved;outcome=classify(()=>sameOwnedSource(source.list[0],expected.list[0],leaf,compareAccounting));}
        if(${JSON.stringify(forge)}==='cross root')outcome=classify(()=>sameOwnedSource(source,expected,output.metadata.OPS,compareAccounting));
        if(${JSON.stringify(forge)}==='cross page'){other=copyOwnedSourceRoots(roots,accounting,signal);outcome=classify(()=>sameOwnedSource(source.list[0],expected.list[0],other.metadata.operators.children[0].children[0],compareAccounting));}
        if(${JSON.stringify(forge)}==='revoked'){output.revoke();outcome=classify(()=>sameOwnedSource(source.list[0],expected.list[0],leaf,compareAccounting));}
      }finally{restore();other?.revoke();output.revoke();}
      return {outcome,after:[working,retained()]};`,
    );
    assert.ok(
      (forge === "nonleaf null" ? ["reject", "false"] : ["reject"]).includes(result.outcome),
      "FINAL_ASSERTION_AUTHORITY_REJECTION_NOT_TYPEERROR: " + result.outcome,
    );
    assert.deepEqual(result.after, [0, 0]);
  });
}

for (const cap of [1568, 1567])
  test(`L10 retained exact cap ${cap} uses original region budget`, () => {
    const result =
      evaluate(`accounting.regionBudget=pixel.createPixelRegionBudget({retainedBytes:${cap}});
    let output;const result=capture(()=>output=copyOwnedSourceRoots(roots,accounting,signal));
    const issued=!!output,M=output?.retainedBytes??0,error=result.error?.message??null;output?.revoke();
    return {issued,M,error,after:[working,retained()]};`);
    assert.deepEqual(result, {
      issued: cap === 1568,
      M: cap === 1568 ? 1568 : 0,
      error: cap === 1568 ? null : "PDF_RASTER_LIMIT",
      after: [0, 0],
    });
  });

for (const failureKind of ["undefined", "sentinel"])
  for (const beforeLedger of [true, false]) {
    test(`L12a early release ${failureKind}, ${beforeLedger ? "before" : "after"} callback ledger`, () => {
      const result =
        evaluate(`const failure=${failureKind === "undefined" ? "undefined" : "Object.freeze({first:true})"};
      const original=accounting.release;let hits=0,issued=false;
      accounting.release=(n)=>{if(n===72){hits++;if(${beforeLedger})throw failure;original(n);throw failure;}return original(n);};
      let output;const result=capture(()=>{output=copyOwnedSourceRoots(roots,accounting,signal);issued=true;});
      output?.revoke();return {threw:result.threw,same:result.error===failure,hits,issued,working,retained:retained()};`);
      assert.deepEqual(result, {
        threw: true,
        same: true,
        hits: 1,
        issued: false,
        working: beforeLedger ? 72 : 0,
        retained: 0,
      });
    });
  }

for (const [placement, bytes] of [
  ["OPS", 72],
  ["nested", 80],
])
  for (const failureKind of ["undefined", "sentinel"]) {
    test(`L12b ${placement} ${failureKind} survives every subsequent descriptor cleanup failure`, () => {
      const result =
        evaluate(`${placement === "nested" ? "roots.operators={list:[{x:2,s:'ab'}],flag:true};" : ""}
      const first=${failureKind === "undefined" ? "undefined" : "Object.freeze({id:1})"};
      const original=accounting.release;let armed=false,failures=0,hits=0,issued=false;
      accounting.release=(n)=>{original(n);if(n===${bytes}){armed=true;hits++;}if(armed){failures++;throw failures===1?first:{id:failures};}};
      let output;const result=capture(()=>{output=copyOwnedSourceRoots(roots,accounting,signal);issued=true;});
      if(output)capture(()=>output.revoke());
      return {threw:result.threw,same:result.error===first,hits,issued,failures,working,retained:retained()};`);
      assert.equal(result.threw, true, "FINAL_ASSERTION_EARLY_RELEASE_REACHED");
      assert.equal(result.same, true, "FINAL_ASSERTION_FIRST_VALUE_SURVIVES_NESTED_FINALLY");
      assert.equal(result.hits, 1);
      assert.equal(result.issued, false);
      assert.ok(result.failures >= (placement === "nested" ? 4 : 2));
      assert.equal(result.working, 0);
      assert.equal(result.retained, 0);
    });
  }

for (const failureKind of ["undefined", "sentinel"])
  test(`L12c reserve ${failureKind} precedes failing descriptor cleanup`, () => {
    const result =
      evaluate(`const first=${failureKind === "undefined" ? "undefined" : "Object.freeze({first:true})"};
    const originalReserve=accounting.reserve,originalRelease=accounting.release;let armed=false,cleanups=0;
    accounting.reserve=(n)=>{if(n===16&&!armed){armed=true;throw first;}originalReserve(n);};
    accounting.release=(n)=>{originalRelease(n);if(armed){cleanups++;throw {cleanup:cleanups};}};
    const result=capture(()=>copyOwnedSourceRoots(roots,accounting,signal));
    return {threw:result.threw,same:result.error===first,cleanups,working,retained:retained()};`);
    assert.equal(result.threw, true);
    assert.equal(result.same, true, "FINAL_ASSERTION_CONSUME_ERROR_IS_FIRST");
    assert.ok(result.cleanups >= 2);
    assert.equal(result.working, 0);
    assert.equal(result.retained, 0);
  });

for (const placement of ["leaf", "template"])
  test(`L13 abort at ${placement} release issues no lease`, () => {
    const result =
      evaluate(`const original=accounting.release;let triggered=0,issued=false,endReleases=0;
    accounting.release=(n)=>{original(n);if(${placement === "leaf" ? "n===72" : "n===64&&visits===40&&++endReleases===2"}){triggered++;signal.aborted=true;}};
    let output;const result=capture(()=>{output=copyOwnedSourceRoots(roots,accounting,signal);issued=true;});output?.revoke();
    return {triggered,issued,rejected:result.threw,working,retained:retained()};`);
    assert.deepEqual(result, {
      triggered: 1,
      issued: false,
      rejected: true,
      working: 0,
      retained: 0,
    });
  });
