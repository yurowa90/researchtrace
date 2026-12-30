// GREEN characterization of why current owned() is NOT a data-shape authority.
// Each hostile prototype case is isolated in a fresh VM. No product patch.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import ts from "typescript";
const source = await readFile(
  new URL("../lib/trace/record-extract/two-pass-pixel-bridge.ts", import.meta.url),
  "utf8",
);
assert.equal(
  createHash("sha256").update(source).digest("hex"),
  "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8",
);
const ast = ts.createSourceFile("bridge.ts", source, ts.ScriptTarget.Latest, true);
const one = (xs) => {
  assert.equal(xs.length, 1, "OWNED_AUTHORITY_PREMISE_DRIFT");
  return xs[0];
};
const declarations = ["owned", "reject"].map((name) =>
  one(ast.statements.filter((n) => ts.isFunctionDeclaration(n) && n.name?.text === name)).getText(
    ast,
  ),
);
const constants = one(
  ast.statements.filter(
    (n) =>
      ts.isVariableStatement(n) &&
      n.declarationList.declarations.some(
        (d) => ts.isIdentifier(d.name) && d.name.text === "ERROR",
      ),
  ),
).getText(ast);
const extracted = ts.transpileModule(constants + "\n" + declarations.join("\n"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  reportDiagnostics: true,
});
assert.equal(extracted.diagnostics.length, 0);
const observe = (body) =>
  JSON.parse(
    runInNewContext(
      extracted.outputText + `\nJSON.stringify((()=>{${body}})());`,
      {},
      { timeout: 1000 },
    ),
  );

test("raw owned freezes ordinary data but keeps Object.prototype", () => {
  assert.deepEqual(
    observe(
      `const copy=owned({a:1, nested:{b:2}, list:[3,4]}); return {frozen:Object.isFrozen(copy), nested:Object.isFrozen(copy.nested), list:Object.isFrozen(copy.list), ordinaryPrototype:Object.getPrototypeOf(copy)===Object.prototype, values:[copy.a,copy.nested.b,...copy.list]};`,
    ),
    { frozen: true, nested: true, list: true, ordinaryPrototype: true, values: [1, 2, 3, 4] },
  );
});
test("own __proto__ object is converted to prototype instead of an own data key", () => {
  assert.deepEqual(
    observe(
      `const input=Object.create(null); Object.defineProperty(input,'__proto__',{value:{inherited:7},enumerable:true}); const copy=owned(input); const enumerated=[];for(const key in copy)enumerated.push(key);return {hasOwn:Object.hasOwn(copy,'__proto__'), ownKeys:Object.keys(copy), inherited:copy.inherited, enumerable:enumerated, frozen:Object.isFrozen(copy), prototypeFrozen:Object.isFrozen(Object.getPrototypeOf(copy))};`,
    ),
    {
      hasOwn: false,
      ownKeys: [],
      inherited: 7,
      enumerable: ["inherited"],
      frozen: true,
      prototypeFrozen: true,
    },
  );
});
test("own __proto__ primitive key disappears even though result is frozen", () => {
  assert.deepEqual(
    observe(
      `const input=Object.create(null);Object.defineProperty(input,'__proto__',{value:7,enumerable:true});const copy=owned(input);return {hasOwn:Object.hasOwn(copy,'__proto__'), keys:Object.keys(copy), ordinaryPrototype:Object.getPrototypeOf(copy)===Object.prototype,frozen:Object.isFrozen(copy)};`,
    ),
    { hasOwn: false, keys: [], ordinaryPrototype: true, frozen: true },
  );
});
test("inherited setter can intercept copied key before freeze; outer host is unaffected", () => {
  assert.equal(Object.hasOwn(Object.prototype, "syntheticOwnedField"), false);
  const observed = observe(
    `const input=Object.create(null);Object.defineProperty(input,'syntheticOwnedField',{value:7,enumerable:true});let intercepted=0;Object.defineProperty(Object.prototype,'syntheticOwnedField',{set(value){if(value===7)intercepted++;},configurable:true});try{const copy=owned(input);return {intercepted,hasOwn:Object.hasOwn(copy,'syntheticOwnedField'),keys:Object.keys(copy),frozen:Object.isFrozen(copy)};}finally{delete Object.prototype.syntheticOwnedField;}`,
  );
  assert.deepEqual(observed, { intercepted: 1, hasOwn: false, keys: [], frozen: true });
  assert.equal(Object.hasOwn(Object.prototype, "syntheticOwnedField"), false);
});
