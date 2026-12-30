// Extracted closure tests, not a native render or a fabricated authority.
// API_ABSENT TODOs are neither behavioral RED nor successful lifetime evidence.
import assert from "node:assert/strict";
import test from "node:test";
import { access, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const glyphPath = "lib/trace/record-extract/glyph-ink-observer.ts";
const bridgePath = "lib/trace/record-extract/two-pass-pixel-bridge.ts";
const api = new URL("../scripts/p8-owned-source-candidate.mjs", import.meta.url);
let available = true;
try {
  await access(api);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  available = false;
}
function nodes(ast, predicate) {
  const found = [];
  (function walk(node) {
    if (predicate(node)) found.push(node);
    ts.forEachChild(node, walk);
  })(ast);
  return found;
}
function one(values) {
  assert.equal(values.length, 1, "LIFECYCLE_UNIQUE_AST_SEAM");
  return values[0];
}
function transpile(source) {
  const result = ts.transpileModule(source, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  assert.equal(result.diagnostics.length, 0);
  return result.outputText;
}
function parse(source) {
  const ast = ts.createSourceFile("lifecycle.ts", source, ts.ScriptTarget.Latest, true);
  assert.equal(ast.parseDiagnostics.length, 0);
  return ast;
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
let runtime;
if (available) {
  const { createOwnedSourceCandidate } = await import(api.href);
  const candidate = await createOwnedSourceCandidate({ root, enabled: true });
  candidate.configResolved?.({ server: { hmr: false } });
  const sources = {};
  for (const [path, pin] of [
    [glyphPath, "b6f02ae4d72399123338c3a5b34a1dda9e66eafc9203fc01922775aca0a9fe64"],
    [bridgePath, "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8"],
  ]) {
    const raw = await readFile(resolve(root, path), "utf8");
    assert.equal(createHash("sha256").update(raw).digest("hex"), pin);
    const transformed = await candidate.transform(raw, resolve(root, path));
    assert.equal(typeof transformed?.code, "string");
    sources[path] = parse(transformed.code);
  }
  const glyph = sources[glyphPath],
    bridge = sources[bridgePath];
  const producer = glyph.statements.filter((node) => {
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
  assert.equal(
    producer.filter(
      (node) => ts.isFunctionDeclaration(node) && node.name.text === "copyOwnedSourceRoots",
    ).length,
    1,
  );
  const owned = variable(bridge, "ownedSourcePage");
  assert.equal(owned.initializer, undefined, "UNISSUED_PAGE_HAS_NO_AUTHORITY");
  const releaseBuffers = variable(bridge, "releaseStrokeBuffers");
  // The bridge also has three for-of bindings named session. Bind only the
  // actual object initializer that owns this page's revoke/budgetLive methods.
  const session = one(
    nodes(
      bridge,
      (node) =>
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text === "session" &&
        node.initializer &&
        ts.isObjectLiteralExpression(node.initializer),
    ),
  );
  assert.ok(ts.isObjectLiteralExpression(session.initializer));
  assert.equal(
    session.initializer.properties.filter(
      (node) => ts.isMethodDeclaration(node) && node.name.getText(bridge) === "revoke",
    ).length,
    1,
  );
  const reserve = one(
    nodes(
      bridge,
      (node) =>
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text === "reserve" &&
        node.initializer?.getText(bridge).includes("maxPeak - resident"),
    ),
  );
  const release = variable(bridge, "release");
  const nowRetained = variable(bridge, "nowRetained");
  const refresh = one(
    nodes(
      bridge,
      (node) =>
        ts.isIfStatement(node) &&
        node.expression.getText(bridge) === "nowRetained > priorRegionRetained",
    ),
  );
  const budget = transpile(
    await readFile(resolve(root, "lib/trace/record-extract/pixel-region-index.ts"), "utf8"),
  );
  // Only unrelated empty observation collections are supplied below. The owned
  // page, its retained lease, index, reserve/release and revoke bodies are real.
  runtime =
    "const pixel=(()=>{const exports={};" +
    budget +
    "\nreturn exports;})();\n" +
    "const {reservePixelRegionRetained,getPixelRegionStats}=pixel;\n" +
    transpile(producer.map((node) => node.getText(glyph)).join("\n")) +
    transpile(
      "\nconst make=(fault)=>{" +
        [
          "let resident=0,peak=0,measuringPrelude=false,preludePeak=0;const maxPeak=128*2**20;",
          "const resourceError=()=>new Error('PDF_RASTER_LIMIT');",
          "const " + reserve.getText(bridge) + ";",
          "const " + release.getText(bridge) + ";",
          "const regionBudget=pixel.createPixelRegionBudget();",
          "const signal={aborted:false,removeEventListener(){}};",
          "const sessions=new Set();",
          "let ownedSourcePage;",
          "const strokeOffLine=new Map(),strokeRetainedLeases=[],markerGroups=new Map(),markerGeometry=new Map(),markerRetainedLeases=[];",
          "let singleFillProofs,singleFillRetained,glyphGroupFlags,glyphGroupRetained,composedFlags,compositionRetained,sourceTextPaints=[];",
          "const closeSingleFillWork=()=>{};",
          "const " + releaseBuffers.getText(bridge) + ";",
          "const roots={operators:{fnArray:[1],argsArray:[[7]]},OPS:{show:1},viewport:{width:1,height:1,transform:[1,0,0,1,0,0]}};",
          "let releases=0,issuedBytes=0;",
          "const accounting={regionBudget,reserve,release(n){if(issuedBytes!==0&&n===issuedBytes)releases++;release(n);},visit(){}};",
          "const page=copyOwnedSourceRoots(roots,accounting,signal);ownedSourcePage=page;",
          // Count actual retained-M returns, separately from temporary 64-byte
          // descriptor/template/lease-stats releases. Working still sees every call.
          "const M=page.retainedBytes,priorRegionRetained=0,ownStrokeRetained=0;issuedBytes=M;",
          "const refresh=()=>{const " +
            nowRetained.getText(bridge) +
            ";" +
            refresh.getText(bridge) +
            "};",
          "const index=pixel.createPixelRegionIndex({width:1,height:1,paints:[],budget:regionBudget});",
          "let disposeCalls=0;const pageRegion=new Proxy({},{get(_target,key){if(key==='dispose')return ()=>{disposeCalls++;if(disposeCalls===1&&fault.enabled)throw fault.value;return index.dispose();};return Reflect.get(index,key);}});",
          "const regionLifetime=reservePixelRegionRetained(regionBudget,0);",
          "const " + session.getText(bridge) + ";sessions.add(session);",
          "const state=()=>{let dead=false;try{page.assertLive();}catch{dead=true;}return {resident,M:page.retainedBytes,dead,releases,owned:ownedSourcePage!==undefined,sessionLive:session.live,retained:getPixelRegionStats(regionBudget).retainedBytes,disposeCalls};};",
          "return {M,state,revoke:()=>session.revoke(),refresh,close:()=>{releaseStrokeBuffers();index.dispose();regionLifetime.dispose();pixel.disposePixelRegionBudget(regionBudget);}};",
        ].join("\n") +
        "};\nglobalThis.makeLifecycle=make;",
    );
}
function check(name, body) {
  if (!available) return test.todo("API_ABSENT: " + name);
  test(name, () => {
    const scope = {};
    runInNewContext(runtime, scope, { timeout: 5000 });
    body(scope.makeLifecycle);
  });
}
const plain = (value) => JSON.parse(JSON.stringify(value));
const capture = (fn) => {
  try {
    fn();
    return { threw: false };
  } catch (error) {
    return { threw: true, error };
  }
};

check("C5 actual refresh excludes owned M and completed-session revoke returns M once", (make) => {
  const h = make({ enabled: false });
  try {
    const initial = plain(h.state());
    // §2/§9: M0=384+672+584=1640; OPS D=64+8=72; M1=1568.
    assert.equal(initial.M, 1568);
    assert.equal(initial.resident, 1568);
    h.refresh();
    const before = plain(h.state());
    // Refresh may account the real index, but must not count M a second time.
    assert.equal(before.resident, before.retained);
    h.revoke();
    const after = plain(h.state());
    assert.equal(after.resident, before.resident - h.M);
    assert.ok(after.resident >= 0);
    assert.equal(after.M, 0);
    assert.equal(after.dead, true);
    assert.equal(after.owned, false);
    assert.equal(after.sessionLive, false);
    assert.equal(after.releases, 1);
    h.revoke();
    assert.equal(h.state().resident, after.resident);
    assert.equal(h.state().releases, 1);
  } finally {
    h.close();
  }
});

for (const value of [undefined, Object.freeze({ syntheticDisposeFailure: true })])
  check(
    "C4 first pageRegion.dispose failure preserves " +
      (value === undefined ? "undefined" : "sentinel") +
      " and closes authority",
    (make) => {
      const h = make({ enabled: true, value });
      try {
        const first = capture(h.revoke),
          after = plain(h.state());
        assert.equal(first.threw, true);
        assert.equal(first.error, value);
        assert.equal(after.sessionLive, false);
        assert.equal(after.dead, true, "AUTHORITY_MUST_BE_DEAD_AFTER_INDEX_DISPOSE_FAILURE");
        assert.equal(after.M, 0);
        assert.equal(after.owned, false);
        assert.equal(after.releases, 1);
        h.revoke();
        assert.equal(h.state().releases, 1);
      } finally {
        h.close();
      }
    },
  );
