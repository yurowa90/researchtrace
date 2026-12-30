// Public SV-1..11 pretests for a private B7 veto helper, not native session proof.
// Actual pixel-region-index is used; input channels are synthetic source facts.
// API/helper absence is premise RED. No browser, renderer or admission is mocked.
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import {
  createPixelRegionBudget,
  createPixelRegionIndex,
  disposePixelRegionBudget,
  getPixelRegionStats,
} from "../lib/trace/record-extract/pixel-region-index.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const bridgeId = resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts");
const bridge = await readFile(bridgeId, "utf8");
const hash = (value) => createHash("sha256").update(value).digest("hex");
let api = {},
  present = true;
try {
  await readFile(resolve(root, "scripts/p8-marker-support-candidate.mjs"), "utf8");
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  present = false;
}
if (present) api = await import("../scripts/p8-marker-support-candidate.mjs");
const W = 750,
  H = 1050;
const T0 = [0.24, 0.485, 0.52 - 0.24, 0.53 - 0.485];
const ROW = { order: 17, visible: true, bbox: [0.2265625, 0.4921875, 0.015625, 0.015625] };
const DIMS = { width: W, height: H, viewportWidth: W, viewportHeight: H };
const REJECT = Object.freeze({ kind: "public-helper-reject" });
let activeWorld;

async function helper() {
  assert.equal(
    typeof api.createMarkerSupportCandidate,
    "function",
    "API_ABSENT: createMarkerSupportCandidate",
  );
  assert.equal(hash(bridge), "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8");
  const p = await api.createMarkerSupportCandidate({ root, enabled: true });
  const result = await p.transform(bridge, bridgeId),
    code = typeof result === "string" ? result : result?.code;
  assert.equal(typeof code, "string");
  const file = ts.createSourceFile("b7.ts", code, ts.ScriptTarget.Latest, true);
  assert.equal(file.parseDiagnostics.length, 0);
  const names = ["markerSupportQueryRect", "markerSupportTextFree"],
    found = new Map();
  (function walk(n) {
    if (ts.isFunctionDeclaration(n) && names.includes(n.name?.text)) {
      assert.equal(found.has(n.name.text), false, "UNIQUE_PRIVATE_HELPER");
      assert.equal(
        n.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false,
        false,
      );
      found.set(n.name.text, n);
    }
    ts.forEachChild(n, walk);
  })(file);
  assert.deepEqual([...found.keys()].sort(), [...names].sort(), "HELPER_ABSENT_OR_AMBIGUOUS");
  assert.equal(found.get(names[1]).parameters.length, 7);
  const javascript = ts.transpileModule(names.map((n) => found.get(n).getText(file)).join("\n"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  // The private pure helpers run in their own realm. Instrument the query-array
  // producer and explicit container construction to check scratch ordering. This
  // does not measure all JS heap allocation or authorize any native session.
  const allocation = (label) => {
    assert.ok(activeWorld, "ACTIVE_PUBLIC_WORLD");
    activeWorld.log.push(["allocation", label]);
    assert.ok(activeWorld.paid >= 128, "SCRATCH_CHARGED_BEFORE_CONTAINER_OR_QUERY_ARRAY");
  };
  const context = vm.createContext({ __allocation: allocation });
  vm.runInContext(
    javascript +
      `
    const originalQuery = markerSupportQueryRect;
    markerSupportQueryRect = (...args) => { __allocation("query-array"); return originalQuery(...args); };
    for (const key of ["Array","Set","Map","Uint8Array","Uint32Array","Float64Array"]) {
      const Original = globalThis[key];
      globalThis[key] = new Proxy(Original, { construct(target,args,newTarget) {
        __allocation(key); return Reflect.construct(target,args,newTarget);
      }});
    }
    for (const key of ["map","filter","slice","flat","flatMap"]) {
      const original = Array.prototype[key];
      Array.prototype[key] = function(...args) { __allocation("Array."+key); return Reflect.apply(original,this,args); };
    }
  `,
    context,
    { timeout: 1000 },
  );
  return vm.runInContext("markerSupportTextFree", context, { timeout: 1000 });
}

const at = (x, y, extra = {}) => ({
  kind: "text-fill",
  order: 17,
  support: [[x, y]],
  clipped: [[x, y]],
  ...extra,
});
const queries = (w) => w.log.filter(([kind]) => kind === "query");
function world(extra = [], width = W, height = H) {
  const base = [
    {
      kind: "geometry-stroke",
      order: 3,
      glyphOrdinal: null,
      support: [[200, 509]],
      clipped: [[200, 509]],
    },
    { kind: "text-fill", order: 17, glyphOrdinal: 0, support: [[172, 520]], clipped: [[172, 520]] },
    ...extra,
  ];
  const budget = createPixelRegionBudget();
  const index = createPixelRegionIndex({
    width,
    height,
    budget,
    paints: base.map((p, i) => ({
      paintId: i,
      support: p.support.map(([x, y]) => y * width + x),
      clipped: p.clipped.map(([x, y]) => y * width + x),
    })),
  });
  const w = { budget, index, log: [], paid: 0, hits: [] };
  w.region = {
    visit(rect, channel, callback) {
      w.log.push(["query", channel, Array.from(rect)]);
      index.visit(Array.from(rect), channel, (id) => {
        w.hits.push(id);
        callback(id);
      });
    },
  };
  w.assessments = base.map((p, i) => ({
    paintId: i,
    source: {
      paintId: i,
      kind: p.kind,
      operatorOrder: p.order,
      glyphOrdinal: p.glyphOrdinal,
    },
  }));
  w.env = {
    visit(n = 1) {
      assert.ok(Number.isSafeInteger(n) && n > 0);
      w.log.push(["visit", n]);
    },
    reserve(n) {
      assert.ok(Number.isSafeInteger(n) && n >= 128, "BOUNDED_SCRATCH_PRECHARGE");
      w.log.push(["reserve", n]);
      w.paid += n;
    },
    fontGuard() {
      w.log.push(["font"]);
      assert.ok(w.paid >= 128, "SCRATCH_BEFORE_FONT_GUARD");
    },
    reject() {
      throw REJECT;
    },
  };
  w.done = () => {
    index.dispose();
    disposePixelRegionBudget(budget);
    assert.equal(getPixelRegionStats(budget).retainedBytes, 0);
  };
  return w;
}
function invoke(fn, w, o = {}) {
  const previous = activeWorld;
  activeWorld = w;
  try {
    return fn(
      o.tiles ?? [T0],
      o.dims ?? DIMS,
      o.rows ?? [ROW],
      o.parity ?? true,
      w.region,
      o.assessments ?? w.assessments,
      w.env,
    );
  } finally {
    activeWorld = previous;
  }
}
function run(fn, extra = [], options = {}) {
  const w = world(extra, options.width ?? W, options.height ?? H);
  try {
    return { result: invoke(fn, w, options), log: w.log, queries: queries(w) };
  } finally {
    w.done();
  }
}
function caught(action) {
  try {
    action();
    return { threw: false };
  } catch (error) {
    return { threw: true, error };
  }
}

test("SV-1 H0 geometry inside, glyph outside: scratch then font/query/font", async () => {
  const fn = await helper(),
    value = run(fn);
  assert.equal(value.result, true);
  assert.equal(value.queries.length, 2);
  assert.deepEqual(value.queries.map((q) => q[1]).sort(), ["clipped", "support"]);
  for (const q of value.queries) assert.deepEqual(q[2], [179, 508, 212, 50]);
  const meaningful = value.log.filter(([kind]) => kind !== "visit" && kind !== "allocation");
  assert.equal(meaningful[0][0], "reserve");
  assert.ok(meaningful[0][1] >= 128);
  assert.equal(meaningful[1][0], "font");
  assert.equal(meaningful.at(-1)[0], "font");
  assert.equal(value.log.filter(([kind]) => kind === "font").length, 2);
});

test("SV-2 every declared closed-envelope edge text hit vetoes", async () => {
  const fn = await helper();
  for (const [x, y] of [
    [179, 509],
    [390, 557],
    [180, 508],
  ])
    assert.equal(run(fn, [at(x, y)]).result, false);
});
test("SV-3 just outside each declared envelope edge remains text-free", async () => {
  const fn = await helper();
  for (const [x, y] of [
    [178, 509],
    [391, 557],
    [180, 507],
    [200, 558],
  ])
    assert.equal(run(fn, [at(x, y)]).result, true);
});
test("SV-4 second channel veto survives a synthetic suppressed support callback", async () => {
  // The real index requires clipped ⊆ support. Keep valid pixel input and
  // suppress one support callback only at this injected channel seam. This
  // tests second-channel consumption, not physically clipped-only pixels.
  const fn = await helper(),
    w = world([at(179, 508)]),
    visit = w.region.visit.bind(w.region);
  let suppressed = 0,
    clippedTextHits = 0;
  w.region.visit = (rect, channel, callback) =>
    visit(rect, channel, (id) => {
      if (id === 2 && channel === "support") {
        suppressed++;
        return;
      }
      if (id === 2 && channel === "clipped") clippedTextHits++;
      callback(id);
    });
  try {
    assert.equal(invoke(fn, w), false);
    assert.equal(suppressed, 1, "FIRST_CHANNEL_FAULT_REACHED");
    assert.equal(clippedTextHits, 1, "ACTUAL_SECOND_CHANNEL_TEXT_CALLBACK_REACHED");
    assert.equal(queries(w).length, 2);
  } finally {
    w.done();
  }
});
test("SV-5 second of two tiles is checked on both channels", async () => {
  const fn = await helper();
  const value = run(fn, [at(450, 520)], { tiles: [T0, [0.52, 0.485, 0.12, 0.53 - 0.485]] });
  assert.equal(value.result, false);
  assert.equal(value.queries.length, 4);
  assert.equal(value.log.filter(([kind]) => kind === "reserve").length, 1);
});
test("SV-6 text kind OR source text order OR numeric glyph ordinal all veto", async () => {
  const fn = await helper();
  for (const extra of [
    { kind: "geometry-fill", order: 17, glyphOrdinal: null },
    { kind: "image", order: 17, glyphOrdinal: undefined },
    { kind: "geometry-fill", order: 3, glyphOrdinal: 0 },
    { kind: "geometry-stroke", order: 3, glyphOrdinal: 7 },
    { kind: "text-stroke", order: 3, glyphOrdinal: null },
  ])
    assert.equal(run(fn, [at(200, 520, extra)]).result, false);
  for (const glyphOrdinal of [null, undefined])
    assert.equal(
      run(fn, [at(200, 520, { kind: "geometry-fill", order: 3, glyphOrdinal })]).result,
      true,
    );
});
test("SV-7 whole-page hidden/PAGE or absent parity veto before reserve/query", async () => {
  const fn = await helper();
  for (const options of [
    { rows: [ROW, { order: 40, visible: false, bbox: [0.9, 0.9, 0.01, 0.01] }] },
    { rows: [ROW, { order: 41, visible: true, bbox: [0, 0, 1, 1] }] },
    { rows: [ROW, { order: 42, visible: true, bbox: [-0.01, -0.01, 1.02, 1.02] }] },
    { parity: false },
  ]) {
    const value = run(fn, [], options);
    assert.equal(value.result, false);
    assert.equal(value.queries.length, 0);
    assert.equal(
      value.log.some(([kind]) => kind === "reserve" || kind === "font" || kind === "allocation"),
      false,
    );
  }
});
test("SV-8 viewport/index integer dimensions must agree before any query", async () => {
  const fn = await helper();
  for (const dims of [
    { ...DIMS, viewportWidth: 750.5 },
    { ...DIMS, width: 751 },
    { width: 2829, height: 2829, viewportWidth: 2829, viewportHeight: 2829 },
  ]) {
    const value = run(fn, [], { dims });
    assert.equal(value.result, false);
    assert.equal(value.queries.length, 0);
  }
  const dims = { width: 4000, height: 2000, viewportWidth: 4000, viewportHeight: 2000 };
  const value = run(fn, [], { width: 4000, height: 2000, dims });
  assert.equal(value.result, true);
  assert.equal(value.queries.length, 2);
});
test("SV-9 ordinary text veto returns false without releasing the real index", async () => {
  const fn = await helper(),
    w = world([at(179, 509)]);
  try {
    assert.equal(invoke(fn, w), false);
    assert.doesNotThrow(() => w.index.visit([0, 0, 1, 1], "support", () => {}));
    assert.ok(w.index.stats.retainedBytes > 0);
  } finally {
    w.done();
  }
});
test("SV-10 a genuinely reached target geometry ID must bind both assessment IDs", async () => {
  const fn = await helper();
  for (const mutate of [
    () => [],
    (a) => a.map((row, i) => (i === 0 ? { ...row, paintId: 99 } : row)),
    (a) => a.map((row, i) => (i === 0 ? { ...row, source: { ...row.source, paintId: 99 } } : row)),
  ]) {
    const w = world();
    try {
      const value = caught(() => invoke(fn, w, { assessments: mutate(w.assessments) }));
      assert.equal(value.threw, true);
      assert.equal(value.error, REJECT);
      assert.ok(w.hits.includes(0), "DAMAGED_ID_ZERO_REALLY_REACHED_CALLBACK_INSIDE_TARGET");
      assert.throws(() => w.index.stats);
      assert.equal(getPixelRegionStats(w.budget).retainedBytes, 0);
    } finally {
      w.done();
    }
  }
});
test("SV-11 reserve/font/visit preserve undefined or sentinel identity", async () => {
  const fn = await helper();
  for (const sentinel of [undefined, Object.freeze({ kind: "public-first-error" })])
    for (const [name, nth] of [
      ["reserve", 1],
      ["fontGuard", 1],
      ["fontGuard", 2],
      ["visit", 1],
      ["visit", 5],
    ]) {
      const w = world();
      let seen = 0;
      const original = w.env[name];
      w.env[name] = (...args) => {
        if (++seen === nth) throw sentinel;
        return original(...args);
      };
      try {
        const value = caught(() => invoke(fn, w));
        assert.equal(value.threw, true, `${name}#${nth}`);
        assert.equal(value.error, sentinel);
        if (name === "reserve") {
          assert.equal(queries(w).length, 0);
          assert.equal(
            w.log.some(([kind]) => kind === "font" || kind === "allocation"),
            false,
          );
          assert.doesNotThrow(
            () => w.index.stats,
            "PREQUERY_FAILURE_DOES_NOT_ASSERT_SESSION_REVOKE",
          );
        }
      } finally {
        w.done();
      }
    }
});
test("SV-11 callback visit failure preserves identity and the real index revokes", async () => {
  const fn = await helper();
  for (const sentinel of [undefined, Object.freeze({ kind: "public-callback-error" })]) {
    const w = world(),
      original = w.env.visit;
    let inCallback = false;
    w.region.visit = (rect, channel, callback) => {
      w.log.push(["query", channel, Array.from(rect)]);
      w.index.visit(Array.from(rect), channel, (id) => {
        w.hits.push(id);
        inCallback = true;
        try {
          callback(id);
        } finally {
          inCallback = false;
        }
      });
    };
    w.env.visit = (...args) => {
      if (inCallback) throw sentinel;
      return original(...args);
    };
    try {
      const value = caught(() => invoke(fn, w));
      assert.ok(w.hits.includes(0));
      assert.equal(value.threw, true);
      assert.equal(value.error, sentinel);
      assert.throws(() => w.index.visit([0, 0, 1, 1], "support", () => {}));
      assert.throws(() => w.index.stats);
      assert.equal(getPixelRegionStats(w.budget).retainedBytes, 0);
    } finally {
      w.done();
    }
  }
});
