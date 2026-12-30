// Same public 7680-glyph graph as the committed raw capacity RED. Not a PDF.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import ts from "typescript";
const root = fileURLToPath(new URL("../", import.meta.url));
const candidateURL = new URL("../scripts/p8-owned-source-candidate.mjs", import.meta.url);
let available = true;
try {
  await access(candidateURL);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  available = false;
}
const transpile = (source, module = ts.ModuleKind.None) =>
  ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module },
    reportDiagnostics: true,
  }).outputText;
const parse = (source) => ts.createSourceFile("source.ts", source, ts.ScriptTarget.Latest, true);
function one(items) {
  assert.equal(items.length, 1);
  return items[0];
}
function variable(ast, name, predicate = () => true) {
  const matches = [];
  (function walk(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === name && predicate(node))
      matches.push(node);
    ts.forEachChild(node, walk);
  })(ast);
  return one(matches);
}
if (!available)
  test.todo(
    "API_ABSENT: owned-source actual 7680-glyph comparison eight times within unchanged reader limits",
  );
else
  test(
    "owned-source actual 7680-glyph comparison eight times within unchanged reader limits",
    { timeout: 20000 },
    async () => {
      const { createOwnedSourceCandidate } = await import(candidateURL.href);
      const plugin = await createOwnedSourceCandidate({ root, enabled: true });
      const path = "lib/trace/record-extract/glyph-ink-observer.ts";
      const raw = await readFile(resolve(root, path), "utf8");
      assert.equal(
        createHash("sha256").update(raw).digest("hex"),
        "b6f02ae4d72399123338c3a5b34a1dda9e66eafc9203fc01922775aca0a9fe64",
      );
      const ast = parse(plugin.transform(raw, resolve(root, path)).code);
      const selected = ast.statements.filter((node) =>
        ts.isFunctionDeclaration(node)
          ? /^(ownedSource|copyOwnedSourceRoots$|sameOwnedSource$|snapshot$|reject$)/u.test(
              node.name?.text ?? "",
            )
          : ts.isVariableStatement(node) &&
            node.declarationList.declarations.some(
              (d) => ts.isIdentifier(d.name) && /^(ownedSource|ERROR$)/u.test(d.name.text),
            ),
      );
      const reader = await readFile(
        resolve(root, "lib/trace/record-extract/observed-read.ts"),
        "utf8",
      );
      assert.equal(
        createHash("sha256").update(reader).digest("hex"),
        "20f18592b3be1d261a2bbf7e9ea61c6513af2b380bb2a0fe37af605997b9a8aa",
      );
      const readAST = parse(reader);
      const declarations = ["sourceMetadataBytes", "reserveSource", "sourceChecks"].map((name) =>
        variable(readAST, name).parent.parent.getText(readAST),
      );
      declarations.push(
        variable(readAST, "step", (node) =>
          node.initializer?.getText(readAST).includes("sourceChecks"),
        ).parent.parent.getText(readAST),
      );
      const pixel = transpile(
        await readFile(resolve(root, "lib/trace/record-extract/pixel-region-index.ts"), "utf8"),
        ts.ModuleKind.CommonJS,
      );
      const runtime = `const pixel=(()=>{const exports={};${pixel};return exports;})();const {reservePixelRegionRetained}=pixel;
    ${transpile(selected.map((node) => node.getText(ast)).join("\n"))}
    const makeCounter=()=>{${transpile(declarations.join("\n"))}return{visit:step,reserve:reserveSource,bytes:()=>sourceMetadataBytes,visits:()=>sourceChecks};};`;
      const result = JSON.parse(
        runInNewContext(
          runtime +
            `\nJSON.stringify((()=>{
    const glyphs=Array.from({length:7680},(_,i)=>({originalCharCode:1000+i,fontChar:'A',unicode:'A',accent:null,width:500,vmetric:undefined,operatorListId:undefined,isSpace:false,isInFont:true}));
    const roots={operators:{fnArray:[44],argsArray:[[glyphs]]},OPS:{show:44},viewport:{width:1,height:1,transform:[1,0,0,1,0,0]}};
    const region=pixel.createPixelRegionBudget();let working=0,productionVisits=0,entries=0;
    const output=copyOwnedSourceRoots(roots,{regionBudget:region,reserve(n){working+=n;},release(n){working-=n;},visit(){productionVisits++;}},{aborted:false});
    const source=output.roots.operators,expected=snapshot(source),node=output.metadata.operators,counter=makeCounter();
    const original=sameOwnedSource;sameOwnedSource=function(...args){entries++;return original(...args);};
    const passes=[];for(let i=0;i<8;i++){const before=counter.visits();passes.push([sameOwnedSource(source,expected,node,counter),counter.visits()-before]);}
    const M=output.retainedBytes,bytes=counter.bytes(),visits=counter.visits();output.revoke();
    return {passes,bytes,visits,entries,productionVisits,M,working,retained:pixel.getPixelRegionStats(region).retainedBytes};
  })());`,
          {},
          { timeout: 15000 },
        ),
      );
      assert.deepEqual(
        result.passes,
        Array.from({ length: 8 }, () => [true, 307215]),
      );
      assert.equal(
        result.bytes,
        0,
        "only removed transient key/descriptor reservations; producer M remains separately charged",
      );
      assert.equal(result.visits, 2457720);
      assert.equal(result.entries, 614448);
      assert.ok(result.productionVisits > 7680 && result.productionVisits < 8_000_000);
      assert.ok(result.M > 0 && result.M < 64 * 2 ** 20);
      assert.equal(result.working, 0);
      assert.equal(result.retained, 0);
    },
  );
