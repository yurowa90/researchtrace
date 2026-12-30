// Pure binding/accounting test: actual producer/factory/lookup, stub core only.
// No native admission, font guard wrapper, or renderer success is claimed.
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { createOwnedSourceCandidate } from "../scripts/p8-owned-source-candidate.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const glyphPath = "lib/trace/record-extract/glyph-ink-observer.ts";
const readerPath = "lib/trace/record-extract/observed-read.ts";
const glyphRaw = await readFile(resolve(root, glyphPath), "utf8");
const readerRaw = await readFile(resolve(root, readerPath), "utf8");
const hash = (value) => createHash("sha256").update(value).digest("hex");
assert.equal(hash(glyphRaw), "b6f02ae4d72399123338c3a5b34a1dda9e66eafc9203fc01922775aca0a9fe64");
assert.equal(hash(readerRaw), "20f18592b3be1d261a2bbf7e9ea61c6513af2b380bb2a0fe37af605997b9a8aa");
const candidate = await createOwnedSourceCandidate({ root, enabled: true });
const transformed = await candidate.transform(glyphRaw, resolve(root, glyphPath));
assert.equal(typeof transformed?.code, "string");
function parse(source) {
  const ast = ts.createSourceFile("binding.ts", source, ts.ScriptTarget.Latest, true);
  assert.equal(ast.parseDiagnostics.length, 0);
  return ast;
}
function nodes(ast, predicate) {
  const all = [];
  (function walk(node) {
    if (predicate(node)) all.push(node);
    ts.forEachChild(node, walk);
  })(ast);
  return all;
}
function one(values) {
  assert.equal(values.length, 1, "BINDING_AST_UNIQUE");
  return values[0];
}
function variable(ast, name) {
  return one(
    nodes(
      ast,
      (node) =>
        ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name,
    ),
  );
}
function transpile(code) {
  const result = ts.transpileModule(code, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  assert.equal(result.diagnostics.length, 0);
  return result.outputText;
}
const ast = parse(transformed.code),
  readerAST = parse(readerRaw);
const factory = one(
  ast.statements.filter(
    (node) =>
      ts.isFunctionDeclaration(node) &&
      node.name?.text === "createOwnedSourceGlyphCandidateDocument",
  ),
);
const declarations = ast.statements.filter((node) => {
  if (ts.isFunctionDeclaration(node))
    return /^(ownedSource|copyOwnedSourceRoots$|sameOwnedSource$|reject$|createOwnedSourceGlyphCandidateDocument$)/u.test(
      node.name?.text ?? "",
    );
  return (
    ts.isVariableStatement(node) &&
    node.declarationList.declarations.some(
      (decl) => ts.isIdentifier(decl.name) && /^(ownedSource|ERROR$|GLYPHS$)/u.test(decl.name.text),
    )
  );
});
const budget = transpile(
  await readFile(resolve(root, "lib/trace/record-extract/pixel-region-index.ts"), "utf8"),
);
const sourceCount = variable(readerAST, "sourceMetadataBytes").parent.parent.getText(readerAST);
const sourceReserve = variable(readerAST, "reserveSource").parent.parent.getText(readerAST);
const runtime =
  "const pixel=(()=>{const exports={};" +
  budget +
  "\nreturn exports;})();\n" +
  "const {reservePixelRegionRetained}=pixel;\n" +
  transpile(declarations.map((node) => node.getText(ast)).join("\n")) +
  transpile(
    [
      "function createGlyphDocumentCore(document,candidateOnly,lookup){",
      " if(candidateOnly!==true)throw Error('STUB_CORE_MODE');",
      " return {async observePage(input){audit.binding=lookup(input);return {glyphs:[],layoutItems:[],assertSourceFonts(){}};},dispose(){}};}",
      "globalThis.makeSourceBudget=()=>{" +
        sourceCount +
        sourceReserve +
        "return {reserve:reserveSource,used:()=>sourceMetadataBytes};};",
      "globalThis.setup=async()=>{",
      " const budget=pixel.createPixelRegionBudget();let working=0;",
      " const accounting={regionBudget:budget,reserve(n){working+=n;},release(n){working-=n;if(working<0)throw Error('UNDERFLOW');},visit(){}};",
      " const factory=createOwnedSourceGlyphCandidateDocument({});const signal={aborted:false};",
      " const roots={operators:{fnArray:[1],argsArray:[[7]]},OPS:{show:1},viewport:{width:1,height:1,transform:[1,0,0,1,0,0]}};",
      " const page=factory.createSourcePage(roots,accounting,signal);",
      " const input={operators:page.operators,OPS:page.OPS,viewport:page.viewport,signal};",
      " audit.input=input;await page.observeCandidatePage(input);",
      " return {check:(counter)=>audit.binding.assertLive(counter),revoke:()=>page.revoke(),",
      " cleanup(){factory.dispose();pixel.disposePixelRegionBudget(budget);if(working!==0)throw Error('WORKING_LEAK');}};",
      "};",
    ].join("\n"),
  );

async function harness() {
  const audit = { active: false, input: undefined, binding: undefined, events: [] };
  const objectProxy = new Proxy(Object, {
    get(target, key) {
      if (key === "getOwnPropertyDescriptor")
        return (value, name) => {
          if (audit.active && value === audit.input) audit.events.push(["descriptor", name]);
          return Object.getOwnPropertyDescriptor(value, name);
        };
      if (key === "freeze")
        return (value) => {
          if (audit.active && Object.getOwnPropertyDescriptor(value, "retainedBytes"))
            audit.events.push(["stats"]);
          return Object.freeze(value);
        };
      return Reflect.get(target, key);
    },
  });
  const scope = { Object: objectProxy, audit, exports: {} };
  runInNewContext(runtime, scope, { timeout: 5000 });
  const handle = await scope.setup();
  audit.active = true;
  return {
    ...handle,
    audit,
    sourceBudget: scope.makeSourceBudget,
    cleanup() {
      audit.active = false;
      handle.cleanup();
    },
  };
}
function capture(fn) {
  try {
    fn();
    return { threw: false };
  } catch (error) {
    return { threw: true, error };
  }
}
const fields = ["operators", "OPS", "viewport", "signal"];
function tracedCounter(h, reserve = () => {}) {
  return {
    visit() {
      h.audit.events.push(["visit"]);
    },
    reserve(n) {
      h.audit.events.push(["reserve", n]);
      reserve(n);
    },
  };
}

test("control: real producer enrollment and lookup yield a live binding; revoke denies reuse", async () => {
  const h = await harness();
  try {
    assert.doesNotThrow(() => h.check(tracedCounter(h)));
    assert.deepEqual(
      h.audit.events.filter((e) => e[0] === "descriptor").map((e) => e[1]),
      fields,
    );
    h.revoke();
    assert.equal(capture(() => h.check(tracedCounter(h))).threw, true);
  } finally {
    h.cleanup();
  }
});

test("matches creates no per-call four-key array (static allocation premise)", () => {
  const matches = variable(factory, "matches").initializer;
  assert.equal(
    nodes(
      matches,
      (node) =>
        ts.isArrayLiteralExpression(node) &&
        node.elements.length === 4 &&
        node.elements.every((entry, i) => ts.isStringLiteral(entry) && entry.text === fields[i]),
    ).length,
    0,
    "BINDING_FOUR_KEY_ARRAY_ALLOCATION",
  );
});

test("real binding reserves stats64 separately and64 before each of four input descriptors", async () => {
  const h = await harness();
  try {
    h.check(tracedCounter(h));
    assert.deepEqual(h.audit.events, [
      ["reserve", 64],
      ["stats"],
      ...fields.flatMap((key) => [
        ["reserve", 64],
        ["descriptor", key],
      ]),
    ]);
  } finally {
    h.cleanup();
  }
});

test("actual reader source budget short-one refuses before fourth binding descriptor", async () => {
  const h = await harness(),
    budget = h.sourceBudget(),
    cap = 64 * 2 ** 20;
  try {
    // Exactly stats64 + four descriptor64 =320, independent of candidate counts.
    budget.reserve(cap - 319);
    let first;
    const result = capture(() =>
      h.check(
        tracedCounter(h, (n) => {
          try {
            budget.reserve(n);
          } catch (error) {
            first = error;
            throw error;
          }
        }),
      ),
    );
    assert.equal(result.threw, true, "BINDING_SOURCE_SHORT_ONE");
    assert.equal(result.error, first);
    assert.equal(first.message, "PDF_INK_GEOMETRY_LIMIT");
    assert.equal(budget.used(), cap - 63);
    assert.deepEqual(
      h.audit.events.filter((e) => e[0] === "descriptor").map((e) => e[1]),
      fields.slice(0, 3),
    );
  } finally {
    h.cleanup();
  }
});

for (const failure of [undefined, Object.freeze({ syntheticBindingFailure: true })])
  test(
    "binding descriptor reserve preserves " +
      (failure === undefined ? "undefined" : "sentinel") +
      " before allocation",
    async () => {
      const h = await harness();
      try {
        let reserves = 0;
        const result = capture(() =>
          h.check(
            tracedCounter(h, () => {
              if (++reserves === 2) throw failure; // first is stats, second is first descriptor.
            }),
          ),
        );
        assert.equal(result.threw, true, "BINDING_DESCRIPTOR_RESERVE_NOT_CALLED");
        assert.equal(result.error, failure);
        assert.deepEqual(h.audit.events, [["reserve", 64], ["stats"], ["reserve", 64]]);
      } finally {
        h.cleanup();
      }
    },
  );

test("revoke from final descriptor reservation cannot allow a successful stale binding", async () => {
  const h = await harness();
  try {
    let reserves = 0;
    const result = capture(() =>
      h.check(
        tracedCounter(h, () => {
          if (++reserves === 5) h.revoke();
        }),
      ),
    );
    assert.equal(reserves, 5, "BINDING_ALL_DESCRIPTOR_CHARGES");
    assert.equal(result.threw, true, "BINDING_REVOKED_IN_CALLBACK_MUST_REJECT");
    assert.deepEqual(
      h.audit.events.filter((e) => e[0] === "descriptor").map((e) => e[1]),
      fields.slice(0, 3),
      "NO_DESCRIPTOR_WORK_AFTER_REVOKE",
    );
  } finally {
    h.cleanup();
  }
});
