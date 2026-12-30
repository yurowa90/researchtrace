// Manual producer-contract RED against the CURRENT raw owned(), not a candidate.
// The desired null-prototype/data-property/rejection contract is not implemented.
// No authority registration, source trust, PDF, browser or lifetime claim here.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const raw = await readFile(
  new URL("../lib/trace/record-extract/two-pass-pixel-bridge.ts", import.meta.url),
  "utf8",
);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8",
  "RAW_PRODUCER_PIN",
);
const ast = ts.createSourceFile("bridge.ts", raw, ts.ScriptTarget.Latest, true);
assert.equal(ast.parseDiagnostics.length, 0);
function one(rows) {
  assert.equal(rows.length, 1, "RAW_PRODUCER_AST_DRIFT");
  return rows[0];
}
const functions = ["owned", "reject"].map((name) =>
  one(
    ast.statements.filter((node) => ts.isFunctionDeclaration(node) && node.name?.text === name),
  ).getText(ast),
);
const constants = one(
  ast.statements.filter(
    (node) =>
      ts.isVariableStatement(node) &&
      node.declarationList.declarations.some(
        (entry) => ts.isIdentifier(entry.name) && entry.name.text === "ERROR",
      ),
  ),
);
assert.deepEqual(
  constants.declarationList.declarations.map((entry) => entry.name.getText(ast)),
  ["ERROR", "LIMIT"],
);
const extracted = ts.transpileModule(constants.getText(ast) + "\n" + functions.join("\n"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  reportDiagnostics: true,
});
assert.equal(extracted.diagnostics.length, 0);
function observe(body) {
  // No host Object/Array/functions enter this realm. Only the local input's
  // prototype changes in the inherited-index case; no shared prototype changes.
  return JSON.parse(
    runInNewContext(
      extracted.outputText +
        `\nJSON.stringify((()=>{
    let rawCalls=0;
    const invoke=(...args)=>{rawCalls++;return owned(...args);};
    ${body}
  })());`,
      {},
      { timeout: 1000 },
    ),
  );
}

test("raw control: dense values, independent copies and integer/string key order are preserved", () => {
  const result = observe(`
    const input=Object.create(null);
    for(const [key,value] of [['10',10],['2',2],['01',1],['constructor',3],['toString',4]])
      Object.defineProperty(input,key,{value,enumerable:true});
    input.list=[null,undefined,false,0,'A',{n:7}];
    const copy=invoke(input), descriptor=Object.getOwnPropertyDescriptor(copy,'constructor');
    return {rawCalls,keys:Object.keys(copy),values:[copy['2'],copy['10'],copy['01'],copy.constructor,copy.toString],
      scalars:[copy.list[0]===null,copy.list[1]===undefined,copy.list[2]===false,copy.list[3]===0,copy.list[4]==='A',copy.list[5].n===7],
      separate:copy!==input&&copy.list!==input.list&&copy.list[5]!==input.list[5],
      frozen:[Object.isFrozen(copy),Object.isFrozen(copy.list),Object.isFrozen(copy.list[5])],
      ordinaryPrototype:Object.getPrototypeOf(copy)===Object.prototype,
      ownData:!!descriptor&&Object.hasOwn(descriptor,'value')&&descriptor.enumerable&&!descriptor.writable&&!descriptor.configurable};
  `);
  assert.deepEqual(result, {
    rawCalls: 1,
    keys: ["2", "10", "01", "constructor", "toString", "list"],
    values: [2, 10, 1, 3, 4],
    scalars: Array(6).fill(true),
    separate: true,
    frozen: [true, true, true],
    ordinaryPrototype: true,
    ownData: true,
  });
});

test("desired RED: output objects must have null prototype and own immutable data", (t) => {
  const result = observe(`
    const copy=invoke({value:7,nested:{value:8}});
    const descriptors=[Object.getOwnPropertyDescriptor(copy,'value'),Object.getOwnPropertyDescriptor(copy,'nested'),Object.getOwnPropertyDescriptor(copy.nested,'value')];
    return {rawCalls,values:[copy.value,copy.nested.value],frozen:Object.isFrozen(copy)&&Object.isFrozen(copy.nested),
      ownData:descriptors.every(d=>d&&Object.hasOwn(d,'value')&&d.enumerable&&!d.writable&&!d.configurable),
      nullPrototypes:Object.getPrototypeOf(copy)===null&&Object.getPrototypeOf(copy.nested)===null};
  `);
  assert.equal(result.rawCalls, 1);
  assert.deepEqual(result.values, [7, 8]);
  assert.equal(result.frozen, true);
  assert.equal(result.ownData, true);
  t.diagnostic(JSON.stringify(result));
  assert.equal(
    result.nullPrototypes,
    true,
    "DESIRED_NULL_PROTOTYPE_OUTPUT_RAW_STILL_INHERITS_OBJECT_PROTOTYPE",
  );
});

test("desired RED: own __proto__ input must be rejected rather than converted to prototype", (t) => {
  const result = observe(`
    const input=Object.create(null);
    Object.defineProperty(input,'__proto__',{value:{inherited:7},enumerable:true});
    let copy,rejected=false;
    try{copy=invoke(input);}catch{rejected=true;}
    return {rawCalls,inputOwn:Object.hasOwn(input,'__proto__'),rejected,
      outputOwn:copy?Object.hasOwn(copy,'__proto__'):null,
      prototypeConverted:copy?Object.getPrototypeOf(copy)!==Object.prototype&&copy.inherited===7:false};
  `);
  assert.deepEqual(result, {
    rawCalls: 1,
    inputOwn: true,
    rejected: false,
    outputOwn: false,
    prototypeConverted: true,
  });
  t.diagnostic(JSON.stringify(result));
  assert.equal(
    result.rejected,
    true,
    "DESIRED_OWN_PROTO_REJECTION_RAW_ACCEPTS_AND_CHANGES_PROTOTYPE",
  );
});

test("desired RED: accessor must be rejected with zero getter execution", (t) => {
  const result = observe(`
    let gets=0;const input=Object.create(null);
    Object.defineProperty(input,'value',{enumerable:true,get(){gets++;return 7;}});
    let copy,rejected=false;
    try{copy=invoke(input);}catch{rejected=true;}
    return {rawCalls,gets,rejected,copiedValue:copy?copy.value:null};
  `);
  assert.deepEqual(result, { rawCalls: 1, gets: 1, rejected: false, copiedValue: 7 });
  t.diagnostic(JSON.stringify(result));
  assert.equal(result.gets, 0, "DESIRED_ZERO_GETTER_EXECUTION_RAW_READS_ACCESSOR");
  assert.equal(result.rejected, true, "DESIRED_ACCESSOR_REJECTION");
});

test("desired RED: sparse array with inherited index must be rejected", (t) => {
  const result = observe(`
    const input=new Array(1),localPrototype=Object.create(Array.prototype);
    Object.defineProperty(localPrototype,'0',{value:7,enumerable:true});
    Object.setPrototypeOf(input,localPrototype);
    let copy,rejected=false;
    try{copy=invoke(input);}catch{rejected=true;}
    return {rawCalls,isArray:Array.isArray(input),inputOwn:Object.hasOwn(input,'0'),
      localInherited:input[0],globalPrototypeUntouched:!Object.hasOwn(Array.prototype,'0'),rejected,
      copiedOwn:copy?Object.hasOwn(copy,'0'):null,copiedValue:copy?copy[0]:null};
  `);
  assert.deepEqual(result, {
    rawCalls: 1,
    isArray: true,
    inputOwn: false,
    localInherited: 7,
    globalPrototypeUntouched: true,
    rejected: false,
    copiedOwn: true,
    copiedValue: 7,
  });
  t.diagnostic(JSON.stringify(result));
  assert.equal(
    result.rejected,
    true,
    "DESIRED_INHERITED_INDEX_REJECTION_RAW_COPIES_INHERITED_VALUE",
  );
});

test("raw control: ordinary sparse hole becomes own undefined without an inherited index", () => {
  assert.deepEqual(
    observe(`
    const input=new Array(2);input[1]=4;
    const copy=invoke(input),descriptor=Object.getOwnPropertyDescriptor(copy,'0');
    return {rawCalls,inputHole:!Object.hasOwn(input,'0'),noInheritedIndex:!('0' in input),
      length:copy.length,array:Array.isArray(copy),ordinaryPrototype:Object.getPrototypeOf(copy)===Array.prototype,
      ownUndefined:Object.hasOwn(copy,'0')&&copy[0]===undefined,second:copy[1],frozen:Object.isFrozen(copy),
      immutableData:!!descriptor&&Object.hasOwn(descriptor,'value')&&!descriptor.writable&&!descriptor.configurable};
  `),
    {
      rawCalls: 1,
      inputHole: true,
      noInheritedIndex: true,
      length: 2,
      array: true,
      ordinaryPrototype: true,
      ownUndefined: true,
      second: 4,
      frozen: true,
      immutableData: true,
    },
  );
});

test("raw control: ordinary typed array becomes a separate frozen numeric array", () => {
  assert.deepEqual(
    observe(`
    const input=new Uint8Array([0,65,255]),copy=invoke(input);input[1]=66;
    return {rawCalls,array:Array.isArray(copy),typed:ArrayBuffer.isView(copy),values:[...copy],
      ordinaryPrototype:Object.getPrototypeOf(copy)===Array.prototype,frozen:Object.isFrozen(copy),separate:copy!==input};
  `),
    {
      rawCalls: 1,
      array: true,
      typed: false,
      values: [0, 65, 255],
      ordinaryPrototype: true,
      frozen: true,
      separate: true,
    },
  );
});

test("raw control: small depth-bound resource callback preserves sentinel and undefined", () => {
  for (const undefinedNeedle of [false, true])
    assert.deepEqual(
      observe(`
    let input=0;for(let i=0;i<21;i++)input={child:input};
    const needle=${undefinedNeedle ? "undefined" : "Object.freeze({public:'resource-sentinel'})"};
    let callbacks=0,threw=false,same=false;
    try{invoke(input,()=>{callbacks++;return needle;});}catch(error){threw=true;same=Object.is(error,needle);}
    return {rawCalls,callbacks,threw,same};
  `),
      { rawCalls: 1, callbacks: 1, threw: true, same: true },
    );
});
