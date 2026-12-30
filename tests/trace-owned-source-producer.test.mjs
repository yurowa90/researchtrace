// Private producer tests, fixed before implementation. API_ABSENT is a TODO,
// never a functional RED. Authority/core/browser success is not claimed here.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const glyphPath = "lib/trace/record-extract/glyph-ink-observer.ts";
const apiURL = new URL("../scripts/p8-owned-source-candidate.mjs", import.meta.url);
let available = true;
try {
  await access(apiURL);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  available = false;
}
const transpile = (source) => {
  const result = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    reportDiagnostics: true,
  });
  assert.equal(result.diagnostics.length, 0, "PRODUCER_TEST_TRANSPILE");
  return result.outputText;
};
let runtime;
if (available) {
  const { createOwnedSourceCandidate } = await import(apiURL.href);
  const candidate = await createOwnedSourceCandidate({ root, enabled: true });
  const raw = await readFile(resolve(root, glyphPath), "utf8");
  assert.equal(
    createHash("sha256").update(raw).digest("hex"),
    "b6f02ae4d72399123338c3a5b34a1dda9e66eafc9203fc01922775aca0a9fe64",
  );
  const transformed = candidate.transform(raw, resolve(root, glyphPath));
  assert.equal(typeof transformed?.code, "string", "CANDIDATE_GLYPH_REQUIRED");
  const ast = ts.createSourceFile("glyph.ts", transformed.code, ts.ScriptTarget.Latest, true);
  assert.equal(ast.parseDiagnostics.length, 0);
  // All dependencies are actual candidate declarations, not a handwritten producer.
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
  assert.equal(
    selected.filter(
      (node) => ts.isFunctionDeclaration(node) && node.name.text === "copyOwnedSourceRoots",
    ).length,
    1,
  );
  const budget = transpile(
    await readFile(resolve(root, "lib/trace/record-extract/pixel-region-index.ts"), "utf8"),
  );
  runtime = `const pixel=(()=>{const exports={};${budget}\nreturn exports;})();
  const {reservePixelRegionRetained}=pixel;
  ${transpile(selected.map((node) => node.getText(ast)).join("\n"))}`;
}
function check(name, body, expected) {
  if (!available) {
    test.todo("API_ABSENT: " + name);
    return;
  }
  test(name, () => {
    const value = JSON.parse(
      runInNewContext(
        runtime +
          `\nJSON.stringify((()=>{
      const signal={aborted:false};
      const roots={operators:{fnArray:[1],argsArray:[[7]]},OPS:{show:1},viewport:{width:1,height:1,transform:[1,0,0,1,0,0]}};
      let working=0,peak=0,visits=0,releases=0;
      const budget=pixel.createPixelRegionBudget();
      const accounting={regionBudget:budget,reserve(n){if(!Number.isSafeInteger(n)||n<0)throw Error('BAD_RESERVE');working+=n;peak=Math.max(peak,working);},release(n){working-=n;releases++;if(working<0)throw Error('WORKING_UNDERFLOW');},visit(){visits++;}};
      ${body}
    })());`,
        {},
        { timeout: 5000 },
      ),
    );
    if (typeof expected === "function") expected(value);
    else assert.deepEqual(value, expected);
  });
}

// Independent arithmetic: objects K=2,1,3 => 672; arrays L=1,1,1,6 =>584;
// envelope256 + two headers128 => M0=1640; OPS leaf D=64+8=72 => M1=1568.
// Copy18+keys6+indices9+freeze7+issue1=41 remains unchanged (§2/§9).
check(
  "producer normal own-data roots, independent M/visit formula and idempotent release",
  `
  const output=copyOwnedSourceRoots(roots,accounting,signal);
  output.assertLive();
  const before={M:output.retainedBytes,working,retained:pixel.getPixelRegionStats(budget).retainedBytes,visits,
    distinct:output.roots.operators!==roots.operators&&output.roots.viewport!==roots.viewport,
    nullProto:Object.getPrototypeOf(output.roots.operators)===null&&Object.getPrototypeOf(output.roots.OPS)===null,
    frozen:Object.isFrozen(output.roots.operators)&&Object.isFrozen(output.roots.operators.argsArray[0]),
    keys:Object.keys(output.roots.viewport),value:output.roots.operators.argsArray[0][0]};
  roots.operators.argsArray[0][0]=99;
  const unchanged=output.roots.operators.argsArray[0][0]===7;
  output.revoke();const afterReleases=releases;output.revoke();
  let dead=false;try{output.assertLive();}catch{dead=true;}
  return {before,unchanged,working,retained:pixel.getPixelRegionStats(budget).retainedBytes,M:output.retainedBytes,dead,once:releases===afterReleases};
`,
  {
    before: {
      M: 1568,
      working: 1568,
      retained: 1568,
      visits: 41,
      distinct: true,
      nullProto: true,
      frozen: true,
      keys: ["width", "height", "transform"],
      value: 7,
    },
    unchanged: true,
    working: 0,
    retained: 0,
    M: 0,
    dead: true,
    once: true,
  },
);

for (const [name, setup] of [
  [
    "own __proto__",
    `roots.OPS=Object.create(null);Object.defineProperty(roots.OPS,'__proto__',{value:7,enumerable:true});`,
  ],
  [
    "accessor",
    `Object.defineProperty(roots.OPS,'bad',{get(){calls++;return 7;},enumerable:true});`,
  ],
  [
    "inherited array index",
    `roots.operators.fnArray=new Array(1);const proto=Object.create(Array.prototype);Object.defineProperty(proto,'0',{get(){calls++;return 1;}});Object.setPrototypeOf(roots.operators.fnArray,proto);`,
  ],
  [
    "accessor array index",
    `Object.defineProperty(roots.operators.fnArray,'0',{get(){calls++;return 1;},enumerable:true});`,
  ],
  ["BigInt", `roots.OPS.show=1n;`],
  ["nonfinite number", `roots.OPS.show=NaN;`],
  ["shared buffer", `roots.operators.fnArray=new Uint8Array(new SharedArrayBuffer(1));`],
  [
    "resizable buffer",
    `roots.operators.fnArray=new Uint8Array(new ArrayBuffer(1,{maxByteLength:2}));`,
  ],
  [
    "detached buffer",
    `const buffer=new ArrayBuffer(1);roots.operators.fnArray=new Uint8Array(buffer);buffer.transfer();`,
  ],
])
  check(
    "producer rejects " + name + " before getter execution and returns working",
    `
  let calls=0;${setup}
  let rejected=false,issued=false;try{copyOwnedSourceRoots(roots,accounting,signal);issued=true;}catch{rejected=true;}
  return {rejected,issued,calls,working,retained:pixel.getPixelRegionStats(budget).retainedBytes};
`,
    { rejected: true, issued: false, calls: 0, working: 0, retained: 0 },
  );

check(
  "producer preserves ordinary sparse holes and fixed typed views",
  `
  roots.operators.fnArray=new Array(2);roots.operators.fnArray[1]=4;
  roots.viewport.transform=new Uint8Array([1,0,0,1,0,0]);
  const output=copyOwnedSourceRoots(roots,accounting,signal);
  const array=output.roots.operators.fnArray,transform=output.roots.viewport.transform;
  const result={hole:Object.hasOwn(array,'0')&&array[0]===undefined,length:array.length,second:array[1],typedToArray:Array.isArray(transform)&&!ArrayBuffer.isView(transform),values:[...transform]};
  output.revoke();return {...result,working};
`,
  { hole: true, length: 2, second: 4, typedToArray: true, values: [1, 0, 0, 1, 0, 0], working: 0 },
);

for (const cap of [1568, 1567])
  check(
    "producer retained budget " + cap + " before authority issue",
    `
  accounting.regionBudget=pixel.createPixelRegionBudget({retainedBytes:${cap}});
  let output,error;try{output=copyOwnedSourceRoots(roots,accounting,signal);}catch(e){error=e.message;}
  const issued=!!output,M=output?.retainedBytes??0;
  output?.revoke();
  return {issued,M,error:error??null,working,retained:pixel.getPixelRegionStats(accounting.regionBudget).retainedBytes};
`,
    {
      issued: cap === 1568,
      M: cap === 1568 ? 1568 : 0,
      error: cap === 1568 ? null : "PDF_RASTER_LIMIT",
      working: 0,
      retained: 0,
    },
  );

for (const sentinel of ["new Error('synthetic callback')", "undefined"]) {
  for (const site of ["reserve", "visit"])
    check(
      "producer preserves thrown " + sentinel + " at " + site,
      `
    const failure=${sentinel};let count=0,threw=false,same=false;
    const original=accounting.${site};accounting.${site}=(...args)=>{if(++count===4)throw failure;return original(...args);};
    try{copyOwnedSourceRoots(roots,accounting,signal);}catch(error){threw=true;same=error===failure;}
    return {threw,same,working,retained:pixel.getPixelRegionStats(budget).retainedBytes};
  `,
      { threw: true, same: true, working: 0, retained: 0 },
    );
}

check(
  "producer refuses aborted generation and clears a live page after abort",
  `
  signal.aborted=true;let before=false;try{copyOwnedSourceRoots(roots,accounting,signal);}catch{before=true;}
  const clean=working===0;signal.aborted=false;const output=copyOwnedSourceRoots(roots,accounting,signal);
  signal.aborted=true;let after=false;try{output.assertLive();}catch{after=true;}output.revoke();
  return {before,clean,after,working,retained:pixel.getPixelRegionStats(budget).retainedBytes};
`,
  { before: true, clean: true, after: true, working: 0, retained: 0 },
);

check(
  "producer dead state precedes release error and prevents double release",
  `
  const failure=new Error('release');let failRelease=false;
  accounting.release=(n)=>{working-=n;releases++;if(failRelease)throw failure;};
  const output=copyOwnedSourceRoots(roots,accounting,signal);failRelease=true;
  const prior=releases;let same=false;try{output.revoke();}catch(error){same=error===failure;}
  const released=releases-prior;output.revoke();let dead=false;try{output.assertLive();}catch{dead=true;}
  return {same,released,once:releases-prior===1,dead,working,M:output.retainedBytes,retained:pixel.getPixelRegionStats(budget).retainedBytes};
`,
  { same: true, released: 1, once: true, dead: true, working: 0, M: 0, retained: 0 },
);

check(
  "producer disposal after region budget closure returns working exactly once",
  `
  const output=copyOwnedSourceRoots(roots,accounting,signal);pixel.disposePixelRegionBudget(budget);
  output.revoke();const count=releases;output.revoke();
  return {working,retained:pixel.getPixelRegionStats(budget).retainedBytes,once:count===releases,M:output.retainedBytes};
`,
  { working: 0, retained: 0, once: true, M: 0 },
);

check(
  "producer post-load Object.prototype value/get/set pollution invokes no accessors",
  `
  let calls=0;
  const desc=Object.create(null);desc.get=()=>{calls++;return undefined;};desc.configurable=true;
  for(const key of ['value','get','set'])Object.defineProperty(Object.prototype,key,desc);
  let output;try{output=copyOwnedSourceRoots(roots,accounting,signal);}finally{for(const key of ['value','get','set'])delete Object.prototype[key];}
  const preserved=output.roots.operators.argsArray[0][0]===7;output.revoke();
  return {calls,preserved,working};
`,
  { calls: 0, preserved: true, working: 0 },
);

check(
  "producer sibling pages retain and release separate M charges",
  `
  const a=copyOwnedSourceRoots(roots,accounting,signal),b=copyOwnedSourceRoots(roots,accounting,signal);
  const both=[working,pixel.getPixelRegionStats(budget).retainedBytes];
  a.revoke();b.assertLive();const one=[working,pixel.getPixelRegionStats(budget).retainedBytes];
  b.revoke();return {both,one,working,retained:pixel.getPixelRegionStats(budget).retainedBytes};
`,
  { both: [3136, 3136], one: [1568, 1568], working: 0, retained: 0 },
);

for (const [name, setup] of [
  ["depth21", `let child=7;for(let i=0;i<22;i++)child={child};roots.operators=child;`],
  ["array above observer cap", `roots.operators.fnArray=new Array(200001);`],
  [
    "object above observer cap",
    `roots.OPS=Object.create(null);for(let i=0;i<2049;i++)roots.OPS['k'+i]=i;`,
  ],
])
  check(
    "producer preserves " + name + " refusal",
    `
  ${setup}let refused=false;try{copyOwnedSourceRoots(roots,accounting,signal);}catch{refused=true;}
  return {refused,working,retained:pixel.getPixelRegionStats(budget).retainedBytes};
`,
    { refused: true, working: 0, retained: 0 },
  );

check(
  "producer ignores inherited setters and preserves constructor/toString and integer key order",
  `
  roots.OPS=Object.create(null);
  for(const [key,value] of [['10',10],['2',2],['01',1],['constructor',3],['toString',4],['syntheticField',5]])
    Object.defineProperty(roots.OPS,key,{value,enumerable:true});
  let calls=0;Object.defineProperty(Object.prototype,'syntheticField',{set(){calls++;},configurable:true});
  let output;try{output=copyOwnedSourceRoots(roots,accounting,signal);}finally{delete Object.prototype.syntheticField;}
  const keys=Object.keys(output.roots.OPS),values=keys.map(key=>output.roots.OPS[key]);output.revoke();
  return {calls,keys,values,working};
`,
  {
    calls: 0,
    keys: ["2", "10", "01", "constructor", "toString", "syntheticField"],
    values: [2, 10, 1, 3, 4, 5],
    working: 0,
  },
);

check(
  "producer post-load array index setter cannot intercept output or metadata slots",
  `
  let calls=0;Object.defineProperty(Array.prototype,'0',{set(){calls++;},configurable:true});
  let output;try{output=copyOwnedSourceRoots(roots,accounting,signal);}finally{delete Array.prototype['0'];}
  const preserved=output.roots.operators.fnArray[0]===1&&output.roots.operators.argsArray[0][0]===7;
  output.revoke();return {calls,preserved,working};
`,
  { calls: 0, preserved: true, working: 0 },
);

check(
  "live lease observation charges its fresh stats object before allocation",
  `
  const output=copyOwnedSourceRoots(roots,accounting,signal),charges=[];
  const sourceAccounting={reserve(n){charges.push(n);},visit(){throw Error('UNEXPECTED_VISIT');}};
  output.assertLive(sourceAccounting);output.assertLive(sourceAccounting);
  const before=working;output.revoke();return {charges,before,working};
`,
  { charges: [64, 64], before: 1568, working: 0 },
);

check(
  "lease stats reservation failure preserves undefined and invalidates the page",
  `
  const output=copyOwnedSourceRoots(roots,accounting,signal);
  let attempted=0,threw=false,same=false;
  try{output.assertLive({reserve(n){attempted=n;throw undefined;},visit(){}});}catch(error){threw=true;same=error===undefined;}
  let dead=false;try{output.assertLive();}catch{dead=true;}
  return {attempted,threw,same,dead,working,M:output.retainedBytes,retained:pixel.getPixelRegionStats(budget).retainedBytes};
`,
  { attempted: 64, threw: true, same: true, dead: true, working: 0, M: 0, retained: 0 },
);
