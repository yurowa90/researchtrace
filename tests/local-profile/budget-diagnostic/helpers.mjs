import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
export const root = resolve(
  process.env.P8_REPO_ROOT ?? fileURLToPath(new URL("../../../", import.meta.url)),
);
const req = createRequire(resolve(root, "package.json"));
export const ts = req("typescript");
export const mode = process.env.P8_DIAG_MODE ?? "baseline";
assert.ok(["baseline", "candidate"].includes(mode));
export const names = [
  "__p8DiagSeen",
  "__p8DiagLabel",
  "__p8DiagCap",
  "__p8DiagUsed",
  "__p8DiagRequest",
];
export const initial = [0, 0, -1, -1, -1];
export const files = ["two-pass-pixel-bridge.ts", "native-transform-recipe.ts", "page-support.ts"];
export const sources = {};
const relative = (name) => "lib/trace/record-extract/" + name;
let profile;
if (process.env.P8_PROFILE_PLUGIN) {
  const m = await import(pathToFileURL(resolve(process.env.P8_PROFILE_PLUGIN)).href);
  profile = await m.createLocalCompletionProfile({ root });
}
let diagnostic;
if (mode === "candidate") {
  assert.ok(process.env.P8_DIAG_PLUGIN, "candidate requires P8_DIAG_PLUGIN");
  assert.ok(process.env.P8_PROFILE_PLUGIN, "candidate requires explicit P8_PROFILE_PLUGIN");
  const m = await import(pathToFileURL(resolve(process.env.P8_DIAG_PLUGIN)).href);
  diagnostic = await m.createBudgetDiagnostic({
    root,
    profilePluginPath: resolve(process.env.P8_PROFILE_PLUGIN),
  });
  assert.equal(typeof diagnostic.transformSource, "function");
}
for (const file of files) {
  const disk = readFileSync(resolve(root, relative(file)), "utf8");
  const base = profile ? (await profile.transformSource(relative(file), disk)).code : disk;
  const selected = diagnostic
    ? (await diagnostic.transformSource(relative(file), base)).code
    : base;
  assert.equal(typeof selected, "string");
  sources[file] = { base, selected };
}
export const manifest = () => diagnostic?.getManifest();
export const tree = (s) => ts.createSourceFile("test.ts", s, ts.ScriptTarget.Latest, true);
export function find(node, pred) {
  const a = [];
  function walk(n) {
    if (pred(n)) a.push(n);
    ts.forEachChild(n, walk);
  }
  walk(node);
  return a;
}
export function one(rows, label) {
  assert.equal(rows.length, 1, "unique AST " + label);
  return rows[0];
}
const declared = (node, name) =>
  one(
    find(
      node,
      (n) => ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name,
    ),
    name,
  );
const func = (node, name) =>
  one(
    find(node, (n) => ts.isFunctionDeclaration(n) && n.name?.text === name),
    name,
  );
const property = (node, name) =>
  one(
    node.properties.filter((n) => n.name?.getText() === name),
    name,
  );
export const specs = [
  {
    id: 101,
    file: files[0],
    name: "reserve",
    kind: "arrow",
    cap: "maxPeak",
    used: "resident",
    request: "bytes",
    state: "resident",
  },
  {
    id: 102,
    file: files[0],
    name: "charge",
    kind: "arrow",
    cap: "READ_LIMIT",
    used: "reads",
    request: "bytes",
    state: "reads",
  },
  {
    id: 103,
    file: files[0],
    name: "readAllowance",
    kind: "arrow",
    cap: "READ_LIMIT",
    used: "reads",
    request: "futureBytes",
    state: "reads",
  },
  {
    id: 104,
    file: files[0],
    name: "visitComposition",
    kind: "arrow",
    cap: "COMPOSITION_VISIT_LIMIT",
    used: "compositionVisits",
    request: "1",
    state: "compositionVisits",
    post: true,
  },
  {
    id: 105,
    file: files[0],
    name: "consumeVisits",
    kind: "sharedNative",
    cap: "COMPOSITION_VISIT_LIMIT",
    used: "compositionVisits",
    request: "count",
    state: "compositionVisits",
  },
  {
    id: 106,
    file: files[0],
    name: "consumeVisits",
    kind: "sharedWitness",
    cap: "COMPOSITION_VISIT_LIMIT",
    used: "compositionVisits",
    request: "amount",
    state: "compositionVisits",
  },
  {
    id: 201,
    file: files[1],
    name: "charge",
    kind: "nativeMethod",
    cap: "byteLimit",
    used: "retained",
    request: "bytes",
    state: "retained",
  },
  {
    id: 202,
    file: files[1],
    name: "visit",
    kind: "nativeMethod",
    cap: "visitLimit",
    used: "visits",
    request: "count",
    state: "visits",
  },
  {
    id: 203,
    file: files[1],
    name: "replay-cost-guard",
    kind: "replayGuard",
    cap: "ceiling",
    used: "0",
    request: "cost",
    state: "visits",
  },
  {
    id: 301,
    file: files[2],
    name: "reserve",
    kind: "supportArrow",
    cap: "peakBytes",
    used: "resident",
    request: "bytes",
    state: "resident",
  },
  {
    id: 302,
    file: files[2],
    name: "read",
    kind: "supportReadPrefix",
    cap: "readBytes",
    used: "reads",
    request: "size",
    state: "reads",
  },
  {
    id: 303,
    file: files[2],
    name: "checkPeak",
    kind: "witnessArrow",
    cap: "peakLimit",
    used: "20 * pixels",
    request: "metadata",
    state: "metadata",
  },
  {
    id: 304,
    file: files[2],
    name: "visit",
    kind: "witnessArrow",
    cap: "visitLimit",
    used: "visits",
    request: "amount",
    state: "visits",
  },
  {
    id: 305,
    file: files[2],
    name: "chargeWitnessRead",
    kind: "witnessArrow",
    cap: "effectiveReadLimit",
    used: "reads",
    request: "amount",
    state: "reads",
  },
  {
    id: 306,
    file: files[2],
    name: "accountPeak",
    kind: "witnessArrow",
    cap: "effectivePeakLimit",
    used: "0",
    request: "liveBytes",
    state: "peakBytes",
  },
];
export function locate(s, spec) {
  const t = tree(s);
  let n;
  if (spec.kind === "arrow") n = declared(t, spec.name).initializer;
  if (spec.kind === "sharedNative" || spec.kind === "sharedWitness") {
    n = one(
      find(
        t,
        (x) =>
          ts.isMethodDeclaration(x) &&
          x.name.getText() === "consumeVisits" &&
          (spec.kind === "sharedNative"
            ? x.parameters[0]?.name.getText() === "count"
            : x.parameters[0]?.name.getText() === "amount"),
      ),
      "shared " + spec.id,
    );
  }
  if (spec.kind === "nativeMethod")
    n = property(declared(func(t, "initializeNativeTransforms"), "t").initializer, spec.name);
  if (spec.kind === "replayGuard")
    n = one(
      find(
        func(t, "replayNativeTransform"),
        (x) => ts.isIfStatement(x) && x.expression.getText().includes("cost > ceiling"),
      ),
      "replay cost",
    );
  if (spec.kind === "supportArrow" || spec.kind === "supportReadPrefix")
    n = declared(func(t, "observePageSupportCore"), spec.name).initializer;
  if (spec.kind === "witnessArrow")
    n = declared(func(t, "beginCapturedGroupWitnessObservation"), spec.name).initializer;
  assert.ok(n, "AST located " + spec.id);
  const guards = ts.isIfStatement(n) ? [n] : find(n, (x) => ts.isIfStatement(x));
  const guard = one(
    guards.filter((x) => {
      const text = x.expression.getText();
      if (spec.id === 102) return text === "bytes > READ_LIMIT - reads";
      if (spec.id === 103) return text.includes("remaining < futureBytes");
      if (spec.id === 104) return text.includes("++compositionVisits");
      if (spec.id === 203) return text.includes("cost > ceiling");
      if (spec.id === 302) return text === "size > readBytes - reads";
      if (spec.id === 303) return text.includes("20 * pixels + metadata > peakLimit");
      if (spec.id === 306) return text.includes("liveBytes > effectivePeakLimit");
      return text.includes(spec.request + " > " + spec.cap + " - " + spec.used);
    }),
    "resource guard " + spec.id,
  );
  return { t, n, guard };
}
export const transpile = (s) =>
  ts.transpileModule(s, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
export const tokens = (s) => {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, s);
  const out = [];
  for (let k = scanner.scan(); k !== ts.SyntaxKind.EndOfFileToken; k = scanner.scan())
    out.push([k, scanner.getTokenText()]);
  return out;
};
export function declarations(s) {
  const t = tree(s);
  const found = [];
  for (const statement of t.statements)
    if (ts.isVariableStatement(statement))
      for (const d of statement.declarationList.declarations)
        if (names.includes(d.name.getText())) found.push(d);
  if (!found.length) {
    assert.equal(mode, "baseline", "candidate must have real slots");
    return "let " + names.map((n, i) => n + "=" + initial[i]).join(",") + ";";
  }
  assert.deepEqual(found.map((d) => d.name.getText()).sort(), [...names].sort());
  for (const d of found)
    assert.equal(d.initializer.getText(), String(initial[names.indexOf(d.name.getText())]));
  return found.map((d) => "let " + d.getText() + ";").join("\n");
}
function callable(s, spec) {
  const { n, guard } = locate(s, spec);
  if (spec.kind === "replayGuard") return `(cost,ceiling)=>{${guard.getText()};return 0;}`;
  if (spec.kind === "supportReadPrefix") {
    const prefix = n.body.statements
      .filter((x) => x.end <= guard.end)
      .map((x) => x.getText())
      .join("\n");
    return `(context,tile,erased,onPixel)=>{${prefix};return 0;}`;
  }
  if (ts.isMethodDeclaration(n)) return `({${n.getText()}}).${spec.name}`;
  return n.getText();
}
// This fixture exposes closures, not product objects. Numeric state + mock
// original dependencies isolate guard semantics; it does NOT prove full cleanup.
export function harness(file, selected = false, options = {}) {
  const s = sources[file][selected ? "selected" : "base"];
  const list = specs.filter((x) => x.file === file);
  const defs = list.map((x) => `const f${x.id}=${callable(s, x)};`).join("\n");
  const slots = selected
    ? declarations(s)
    : "let " + names.map((n, i) => n + "=" + initial[i]).join(",") + ";";
  return new Function(
    "o",
    transpile(`${slots}
  let READ_LIMIT=o.cap??10, LOCAL_READ_LIMIT=5, COMPOSITION_VISIT_LIMIT=o.cap??10;
  let maxPeak=o.cap??10, byteLimit=o.cap??10, visitLimit=o.cap??10, readBytes=o.cap??10;
  let peakLimit=o.cap??10, effectiveReadLimit=o.cap??10, effectivePeakLimit=o.cap??10;
  let reads=o.reads??0, compositionVisits=o.compositionVisits??0, resident=o.resident??0;
  let retained=o.retained??0, visits=o.visits??0, peak=0, peakBytes=o.peakBytes??10;
  let metadata=o.metadata??0,pixels=o.pixels??0,measuringPrelude=false,preludePeak=0;
  let witnessVisitDebt=0, hasFailure=false, failure=o.failure, sharedDebt=0;
  const events=[],t={live:true}; const LIMIT='PDF_RASTER_LIMIT';
  const resourceError=()=>{events.push('resourceError');return o.failure;};
  const Error=function(){events.push('newError');return o.failure;};
  const callerReplayErrors={createError:resourceError};
  const check=()=>{events.push('check');if(o.checkFailure)throw o.failure;};
  const consumeVisits=(n)=>{events.push('consumeVisits');if(o.sharedFailure)throw o.failure;sharedDebt+=n;};
  const retainBytes=(n)=>{events.push('retainBytes');if(o.sharedFailure)throw o.failure;sharedDebt+=n;if(o.disposeDuringRetain)t.live=false;};
  const releaseBytes=(n)=>{events.push('releaseBytes');sharedDebt-=n;};
  const reject=()=>{events.push('reject');throw o.failure;};
  const sharedVisit={},sharedRead={};
  const consumeShared=(_fn,n)=>{events.push('consumeShared');if(o.sharedFailure)throw o.failure;sharedDebt+=n;};
  const sharedState=()=>{events.push('sharedState');};
  const visit=()=>{events.push('prefixVisit');};
  ${defs}
  return {functions:{${list.map((x) => x.id + ":f" + x.id)}},
   slots:()=>[${names}],events,
   state:()=>({reads,compositionVisits,resident,retained,visits,peak,peakBytes,metadata,witnessVisitDebt,sharedDebt,live:t.live})};`),
  )(options);
}
export function attempt(fn, args) {
  try {
    return { returned: true, value: fn(...args) };
  } catch (error) {
    return { returned: false, error };
  }
}
export function compare(spec, options, argsFactory) {
  const failure = Object.freeze(new Error("PUBLIC_SENTINEL"));
  const a = harness(spec.file, false, { ...options, failure }),
    b = harness(spec.file, true, { ...options, failure });
  const aa = argsFactory(),
    bb = argsFactory();
  const ra = attempt(a.functions[spec.id], aa.args),
    rb = attempt(b.functions[spec.id], bb.args);
  assert.equal(rb.returned, ra.returned, "same return/throw " + spec.id);
  if (ra.returned) assert.deepEqual(rb.value, ra.value);
  else {
    assert.strictEqual(ra.error, failure);
    assert.strictEqual(rb.error, failure);
  }
  assert.deepEqual(b.state(), a.state(), "same debt/state " + spec.id);
  assert.deepEqual(b.events, a.events, "same original calls " + spec.id);
  assert.deepEqual(bb.counts?.(), aa.counts?.(), "same getter/proxy/coercion counts");
  return { a, b, ra, rb, failure };
}
