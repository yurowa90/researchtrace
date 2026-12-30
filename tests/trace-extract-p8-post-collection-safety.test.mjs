// Independent public synthetic pretests against frozen 03f62c9.
// This stage may reduce even all-changed peak by removing duplicate Set debt.
// Earlier owned-stage exact-peak assertions are not edited or silently weakened.
// No actual PDFs, browser, renderer authority, RSS, GC or timeout claims.
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import vm from "node:vm";

const frozenURL = new URL(
  "./fixtures/record-extract/sparse-provenance-before-post-collection.ts",
  import.meta.url,
);
const candidateURL = new URL(
  "../lib/trace/record-extract/sparse-pixel-provenance.ts",
  import.meta.url,
);
const oldCode = await readFile(frozenURL, "utf8"),
  newCode = await readFile(candidateURL, "utf8");
const sha = (v) => createHash("sha256").update(v).digest("hex");
const PIN = "03f62c9da795e0b9409d1f2e67a52a43070049aaf9b2b08b4c24866bd514eebc";
assert.equal(sha(oldCode), PIN, "frozen source prerequisite");
const OLD = (await import(frozenURL.href)).createSparsePixelProvenance;
const NEW = (await import(candidateURL.href)).createSparsePixelProvenance;
assert.equal(typeof OLD, "function");
assert.equal(typeof NEW, "function");
const ts = createRequire(import.meta.url)("typescript");
const ERROR = "PDF_PIXEL_PROVENANCE_NOT_VERIFIED",
  LIMIT = "PDF_RASTER_LIMIT";
const W = [255, 255, 255, 255],
  B = [0, 0, 0, 255],
  R = [255, 0, 0, 255],
  Z = [0, 0, 0, 0];
const range = (n) => Array.from({ length: n }, (_, i) => i);
const src = (id, kind = "text-fill") => ({
  paintId: id,
  operatorOrder: id,
  callOrdinal: 0,
  glyphOrdinal: kind.startsWith("text") ? id : null,
  kind,
});
const tile = (x, b, a = b) => ({
  x,
  y: 0,
  width: b.length,
  height: 1,
  beforeRGBA: b.flat(),
  afterRGBA: a.flat(),
});
const pkt = (source, support, tiles, extra = {}) => ({
  source,
  support: [...support],
  clipped: [...support],
  tiles,
  boundaryContact: false,
  outsidePage: "unknown",
  ...extra,
});
function open(factory, c, cap = 1e6, over = {}, accounting) {
  return factory({
    width: c.width,
    height: 1,
    initialPixel: c.initial ?? W,
    manifest: c.manifest,
    limits: { peakBytes: cap, readBytes: 1e6, memberships: 1e6, originVisits: 1e6, ...over },
    ...(accounting ? { finishAccounting: accounting } : {}),
  });
}
function snapshot(r, probe) {
  return JSON.parse(
    JSON.stringify({
      paints: r.paints,
      origins: probe.map((p) => r.currentOrigins(p)),
      stats: r.stats,
      final: r.finalFrameVerified,
    }),
  );
}
function run(factory, c, { cap = 1e6, limits = {}, final, accounting } = {}) {
  const s = open(factory, c, cap, limits, accounting);
  try {
    for (const p of c.packets()) s.push(p);
    return snapshot(s.finish(final ? { finalRGBA: final } : undefined), c.probe ?? range(c.width));
  } finally {
    s.dispose();
  }
}
function pair(actual, old, maxDelta) {
  const { peakBytes: np, ...ns } = actual.stats,
    { peakBytes: op, ...os } = old.stats;
  assert.deepEqual(
    { ...actual, stats: ns },
    { ...old, stats: os },
    "all nonpeak stats and public meaning preserved",
  );
  assert.ok(np <= op, "logical peak must not increase");
  if (maxDelta !== undefined)
    assert.ok(op - np <= maxDelta, "only duplicate Set debt may be removed");
}
function attempt(fn) {
  try {
    return { ok: true, value: fn() };
  } catch (e) {
    return { ok: false, message: e.message };
  }
}
function bytes(values, tag, trace, hook = () => {}) {
  return new Proxy(
    { length: values.length },
    {
      get(t, k) {
        if (typeof k === "string" && /^\d+$/.test(k)) {
          trace.push(`${tag}:${k}`);
          hook(+k);
          return values[+k];
        }
        return Reflect.get(t, k);
      },
    },
  );
}
const noop64 = {
  width: 64,
  manifest: [src(0, "geometry-fill")],
  packets() {
    return [
      pkt(this.manifest[0], range(64), [
        tile(
          0,
          range(64).map(() => W),
        ),
      ]),
    ];
  },
};
const allChanged = {
  width: 3,
  manifest: [src(0)],
  packets() {
    return [
      pkt(this.manifest[0], [0, 2], [tile(0, [W, W, W], [B, W, R])], {
        opaqueOverwritePixels: [2],
      }),
    ];
  },
};

test("frozen03f source and direct NEW import are prerequisites", (t) => {
  assert.notEqual(NEW, OLD);
  t.diagnostic(`oldSHA=${PIN}; candidateSHA=${sha(newCode)}`);
});

test("capability: post-collection reserve is the actual old cap1200 failure after 512 bytes", () => {
  const trace = [],
    errors = [];
  function RecordedError(message) {
    const e = new Error(message);
    errors.push(e);
    return e;
  }
  RecordedError.prototype = Error.prototype;
  const js = ts.transpileModule(oldCode, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const lines = js.split("\n"),
    needle = "reserve((clipped.length + overwrite.length + cleared.length) * 8);";
  const sites = lines.flatMap((line, i) => (line.includes(needle) ? [i + 1] : []));
  assert.equal(sites.length, 1);
  const context = vm.createContext({ exports: {}, Error: RecordedError });
  vm.runInContext(js, context, { filename: "public-post-collection.js", timeout: 5000 });
  const p = noop64.packets()[0];
  p.tiles[0].beforeRGBA = bytes(p.tiles[0].beforeRGBA, "b", trace);
  p.tiles[0].afterRGBA = bytes(p.tiles[0].afterRGBA, "a", trace);
  const s = open(context.exports.createSparsePixelProvenance, noop64, 1200);
  try {
    assert.throws(() => s.push(p), { message: LIMIT });
  } finally {
    s.dispose();
  }
  assert.equal(trace.length, 512);
  assert.equal(errors[0].message, LIMIT);
  assert.ok(
    errors[0].stack.includes(`public-post-collection.js:${sites[0]}:`),
    "first LIMIT must originate at the selected Set debt reserve call",
  );
  const old = run(OLD, noop64, { cap: 1684 });
  assert.equal(old.stats.peakBytes, 1684);
  assert.throws(() => run(OLD, noop64, { cap: 1683 }), { message: LIMIT });
  assert.deepEqual(
    { ...old.stats, peakBytes: undefined },
    {
      readBytes: 512,
      peakBytes: undefined,
      memberships: 128,
      currentOriginMemberships: 0,
      originVisits: 64,
      accounting: "observer-working-buffers",
    },
  );
  const actual = run(NEW, noop64, { cap: 1200 });
  assert.equal(actual.stats.peakBytes, 1172);
  assert.equal(actual.paints[0].verified, false);
  assert.equal(actual.paints[0].clipLoss, 0);
  assert.ok(actual.origins.every((v) => v.length === 0));
  pair(actual, old, 512);
  assert.throws(() => run(NEW, noop64, { cap: 1171 }), { message: LIMIT });
});

test("capability: all-changed post-collection debt24 reduces old348 to new324", () => {
  const old = run(OLD, allChanged, { cap: 348 });
  assert.equal(old.stats.peakBytes, 348);
  assert.throws(() => run(OLD, allChanged, { cap: 347 }), { message: LIMIT });
  const actual = run(NEW, allChanged, { cap: 324 });
  assert.equal(actual.stats.peakBytes, 324);
  assert.equal(actual.paints[0].verified, true);
  assert.deepEqual(actual.origins, [[0], [], [0]]);
  pair(actual, old, 24);
  assert.throws(() => run(NEW, allChanged, { cap: 323 }), { message: LIMIT });
});

function tree(code) {
  const root = ts.createSourceFile("public.ts", code, ts.ScriptTarget.Latest, true);
  assert.equal(root.parseDiagnostics.length, 0);
  return root;
}
function find(n, p) {
  const out = [];
  function walk(v) {
    if (p(v)) out.push(v);
    ts.forEachChild(v, walk);
  }
  walk(n);
  return out;
}
const oldAST = tree(oldCode),
  newAST = tree(newCode);
function one(nodes, label) {
  assert.equal(nodes.length, 1, label);
  return nodes[0];
}
function push(ast) {
  return one(
    find(ast, (n) => ts.isMethodDeclaration(n) && n.name.getText() === "push"),
    "push method",
  );
}
function merge(ast) {
  return one(
    find(
      push(ast),
      (n) =>
        ts.isWhileStatement(n) && n.expression.getText().includes("clippedAt < clipped.length"),
    ),
    "clipped union merge",
  );
}
const callText = (n) =>
  n.expression.getText() + "(" + n.arguments.map((a) => a.getText()).join(",") + ")";

test("contract: duplicate Sets removed; merge overwrite/clear flags each searched once outside prior-origin loop", () => {
  const oldCalls = find(merge(oldAST), ts.isCallExpression).map(callText);
  assert.equal(oldCalls.filter((v) => v === "overwriteSet.has(pixel)").length, 4);
  assert.equal(oldCalls.filter((v) => v === "clearedSet.has(pixel)").length, 2);
  const duplicateSets = (ast) =>
    find(
      push(ast),
      (n) =>
        ts.isNewExpression(n) &&
        n.expression.getText() === "Set" &&
        ["clipped", "overwrite", "cleared"].includes(n.arguments?.[0]?.getText()),
    );
  assert.equal(duplicateSets(oldAST).length, 3);
  assert.equal(duplicateSets(newAST).length, 0, "the three duplicate structures must not be built");
  const body = merge(newAST),
    calls = find(body, ts.isCallExpression);
  for (const [list, flag] of [
    ["overwrite", "isOverwrite"],
    ["cleared", "isCleared"],
  ]) {
    const call = one(
      calls.filter((n) => callText(n) === `sortedHas(${list},pixel)`),
      `one ${list} search per merged pixel`,
    );
    let p = call.parent;
    while (p && p !== body) {
      assert.ok(
        !ts.isForOfStatement(p) && !ts.isForStatement(p) && !ts.isWhileStatement(p),
        "flag search must stay outside prior-origin iteration",
      );
      p = p.parent;
    }
    const declaration = one(
      find(body, (n) => ts.isVariableDeclaration(n) && n.name.getText() === flag),
      flag,
    );
    assert.equal(declaration.initializer, call);
  }
  assert.equal(
    find(push(newAST), ts.isCallExpression).filter((n) =>
      /^(clippedSet|overwriteSet|clearedSet)\.has\(/.test(callText(n)),
    ).length,
    0,
    "no removed post-collection Set membership lookups",
  );
});

function tokens(code) {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, code);
  const result = [];
  for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan())
    result.push([token, scanner.getTokenText()]);
  return result;
}

test("guard: original list admission, sparse collection, byte pack and N1 reserve retain their operations", () => {
  for (const name of ["packed", "sortedHas"]) {
    const pick = (ast) =>
      one(
        find(ast, (n) => ts.isFunctionDeclaration(n) && n.name?.text === name),
        name,
      ).getText();
    assert.deepEqual(tokens(pick(newAST)), tokens(pick(oldAST)));
  }
  for (const name of ["list", "reserve"]) {
    const pick = (ast) =>
      one(
        find(ast, (n) => ts.isVariableDeclaration(n) && n.name.getText() === name),
        name,
      ).getText();
    assert.deepEqual(tokens(pick(newAST)), tokens(pick(oldAST)));
  }
  const collection = (ast) => {
    const start = one(
      find(push(ast), (n) => ts.isVariableDeclaration(n) && n.name.getText() === "tileBytes"),
      "owned collection",
    ).parent.parent.getStart();
    const end = one(
      find(push(ast), (n) => ts.isForOfStatement(n) && n.expression.getText() === "packet.tiles"),
      "single caller tile traversal",
    ).end;
    return ast.text.slice(start, end);
  };
  assert.ok(collection(oldAST).length > 1000);
  assert.deepEqual(tokens(collection(newAST)), tokens(collection(oldAST)));
});

function semanticCase(name) {
  if (name === "same-opaque" || name === "different-opaque" || name === "nontext") {
    const manifest = [src(0, name === "nontext" ? "geometry-stroke" : "text-fill"), src(1)];
    return {
      width: 1,
      manifest,
      packets: () => [
        pkt(manifest[0], [0], [tile(0, [W], [B])]),
        pkt(
          manifest[1],
          [0],
          [tile(0, [B], name === "different-opaque" ? [R] : [B])],
          name === "nontext" ? {} : { opaqueOverwritePixels: [0] },
        ),
      ],
    };
  }
  if (name === "same-clear" || name === "different-clear") {
    const manifest = [src(0), src(1, "clear")],
      same = name === "same-clear";
    return {
      width: 1,
      initial: same ? Z : W,
      manifest,
      packets: () => [
        pkt(manifest[0], [0], [tile(0, [same ? Z : W], [same ? Z : B])]),
        pkt(manifest[1], [0], [tile(0, [same ? Z : B], [Z])], { fullyClearedPixels: [0] }),
      ],
    };
  }
  if (name === "D-only") {
    const manifest = [src(0, "geometry-stroke")];
    return {
      width: 3,
      manifest,
      packets: () => [
        pkt(manifest[0], [0, 2], [tile(0, [W, W, W], [W, B, R])], {
          clipped: [2],
          actualBackdropChanges: [1, 2],
        }),
      ],
    };
  }
  if (name === "first-last-flags") {
    const manifest = [src(0), src(1), src(2, "clear")];
    return {
      width: 4,
      manifest,
      packets: () => [
        pkt(manifest[0], range(4), [tile(0, [W, W, W, W], [B, B, B, B])]),
        pkt(manifest[1], range(4), [tile(0, [B, B, B, B], [R, B, R, R])], {
          opaqueOverwritePixels: [0, 3],
        }),
        pkt(manifest[2], range(4), [tile(0, [R, B, R, R], [R, Z, R, Z])], {
          fullyClearedPixels: [1, 3],
        }),
      ],
    };
  }
  if (name === "noop-history") {
    const manifest = [src(0), src(1, "geometry-fill"), src(2)];
    return {
      width: 2,
      manifest,
      packets: () => [
        pkt(manifest[0], [0], [tile(0, [W], [B])]),
        pkt(manifest[1], [0, 1], [tile(0, [B, W])]),
        pkt(manifest[2], [0], [tile(0, [B])]),
      ],
    };
  }
  const manifest = [src(0)];
  return {
    width: 1,
    manifest,
    packets: () => [pkt(manifest[0], [0], [tile(0, [W])], { clipped: [] })],
  };
}
for (const name of [
  "same-opaque",
  "different-opaque",
  "nontext",
  "same-clear",
  "different-clear",
  "D-only",
  "first-last-flags",
  "noop-history",
  "empty-lists",
])
  test(`semantic and peak dominance: ${name}`, () => {
    const c = semanticCase(name),
      old = run(OLD, c),
      actual = run(NEW, c);
    const delta = Math.max(
      ...c
        .packets()
        .map(
          (p) =>
            8 *
            (p.clipped.length +
              (p.opaqueOverwritePixels?.length ?? 0) +
              (p.fullyClearedPixels?.length ?? 0)),
        ),
    );
    pair(actual, old, delta);
    if (name === "same-opaque") {
      assert.equal(old.paints[0].verified, false);
      assert.equal(old.paints[0].disturbedAt, 1);
      assert.equal(old.paints[1].occludedSameColor, 1);
      assert.deepEqual(old.origins, [[0, 1]]);
    }
    if (name === "different-opaque") assert.deepEqual(old.origins, [[1]]);
    if (name === "nontext") {
      assert.equal(old.paints[1].verified, false);
      assert.equal(old.paints[1].occludedSameColor, 1);
      assert.deepEqual(old.origins, [[0, 1]]);
    }
    if (name.includes("clear")) {
      assert.deepEqual(old.origins, [[]]);
      assert.equal(old.stats.currentOriginMemberships, 0);
    }
    if (name === "D-only") {
      assert.deepEqual(old.origins, [[], [0], [0]]);
      assert.equal(old.paints[0].clipLoss, 1);
    }
    if (name === "first-last-flags") assert.deepEqual(old.origins, [[1, 2], [], [0, 1, 2], []]);
    if (name === "noop-history") {
      assert.deepEqual(old.origins, [[0, 1, 2], [1]]);
      assert.equal(old.paints[2].verified, false);
    }
    if (name === "empty-lists")
      assert.equal(actual.stats.peakBytes, old.stats.peakBytes, "delta0 cannot save ledger debt");
  });

for (const kind of [
  "opaque-alpha",
  "clear-alpha",
  "clear-kind",
  "overwrite-clear-kind",
  "overwrite-subset",
  "cleared-subset",
  "unsorted-clipped",
  "duplicate-overwrite",
])
  test(`list and alpha refusal preserved: ${kind}`, () => {
    const manifest = [
      src(0, kind.startsWith("clear") || kind === "overwrite-clear-kind" ? "clear" : "text-fill"),
    ];
    const make = () => {
      const p = pkt(manifest[0], [0, 1], [tile(0, [W, W])]);
      if (kind === "opaque-alpha") {
        p.tiles = [tile(0, [W, W], [Z, W])];
        p.opaqueOverwritePixels = [0];
      }
      if (kind === "clear-alpha") p.fullyClearedPixels = [0];
      if (kind === "clear-kind") {
        p.source = src(0);
        p.fullyClearedPixels = [0];
      }
      if (kind === "overwrite-clear-kind") p.opaqueOverwritePixels = [0];
      if (kind === "overwrite-subset") {
        p.clipped = [0];
        p.opaqueOverwritePixels = [1];
      }
      if (kind === "cleared-subset") {
        p.clipped = [0];
        p.fullyClearedPixels = [1];
      }
      if (kind === "unsorted-clipped") p.clipped = [1, 0];
      if (kind === "duplicate-overwrite") p.opaqueOverwritePixels = [0, 0];
      return p;
    };
    const packet = make(),
      c = { width: 2, manifest: [packet.source], packets: make };
    for (const f of [OLD, NEW]) {
      const s = open(f, c);
      try {
        assert.throws(() => s.push(make()), { message: ERROR });
        assert.throws(() => s.finish(), { message: ERROR });
      } finally {
        s.dispose();
      }
    }
  });

for (const mode of [
  "missing-U",
  "unchanged-D",
  "missing-D-change",
  "changed-padding",
  "missing-U-late-LIMIT",
  "unchanged-D-late-invalid",
])
  test(`late validation/byte order preserved: ${mode}`, () => {
    const execute = (f) => {
      const trace = [],
        stroke = mode.includes("D"),
        source = src(0, stroke ? "geometry-stroke" : "text-fill");
      const p = pkt(
        source,
        mode.startsWith("missing-U") ? [0, 1] : [0],
        [
          tile(0, [W], [mode === "missing-D-change" ? B : W]),
          tile(2, [W], [mode === "changed-padding" ? B : W]),
        ],
        {
          clipped: [0],
          ...(stroke ? { actualBackdropChanges: mode === "missing-D-change" ? [] : [0] } : {}),
        },
      );
      if (mode.endsWith("late-invalid")) p.tiles[1].beforeRGBA[3] = 256;
      for (const [j, t] of p.tiles.entries())
        for (const [field, tag] of [
          ["beforeRGBA", "b"],
          ["afterRGBA", "a"],
        ])
          t[field] = bytes(t[field], `${j}${tag}`, trace, (i) => {
            if (mode.endsWith("late-LIMIT") && j === 1 && tag === "b" && i === 3)
              throw new Error(LIMIT);
          });
      const s = open(f, { width: 3, manifest: [source] });
      try {
        return { outcome: attempt(() => s.push(p)), finish: attempt(() => s.finish()), trace };
      } finally {
        s.dispose();
      }
    };
    const old = execute(OLD),
      actual = execute(NEW);
    assert.equal(old.outcome.message, mode.endsWith("late-LIMIT") ? LIMIT : ERROR);
    assert.equal(old.trace.length, mode.includes("late-") ? 12 : 16);
    assert.deepEqual(actual, old);
  });

for (const [debt, exact] of [
  ["readBytes", 512],
  ["memberships", 128],
  ["originVisits", 64],
])
  test(`original ${debt} exact admission and one-short refusal remain`, () => {
    for (const f of [OLD, NEW]) {
      assert.equal(run(f, noop64, { limits: { [debt]: exact } }).stats[debt], exact);
      assert.throws(() => run(f, noop64, { limits: { [debt]: exact - 1 } }), { message: LIMIT });
    }
  });

for (const mode of ["opaque", "clear"])
  test(`caller ${mode} lists mutated by byte getter cannot change private snapshots`, () => {
    const execute = (f) => {
      const c = semanticCase(mode === "opaque" ? "same-opaque" : "same-clear"),
        packets = c.packets(),
        p = packets[1],
        trace = [];
      const rawLists = [p.support, p.clipped, p.opaqueOverwritePixels, p.fullyClearedPixels].filter(
        Boolean,
      );
      const t = p.tiles[0];
      t.beforeRGBA = bytes(t.beforeRGBA, "b", trace, (i) => {
        if (i === 0) for (const list of rawLists) list.splice(0, list.length, 999);
      });
      t.afterRGBA = bytes(t.afterRGBA, "a", trace);
      return {
        result: run(f, { ...c, packets: () => packets }),
        trace,
        lists: rawLists.map((a) => [...a]),
      };
    };
    const old = execute(OLD),
      actual = execute(NEW);
    pair(actual.result, old.result, 16);
    assert.deepEqual({ ...actual, result: null }, { ...old, result: null });
    assert.equal(old.trace.length, 8);
    assert.deepEqual(old.result.origins, mode === "opaque" ? [[0, 1]] : [[]]);
  });

for (const mismatch of [false, true])
  test(`finish lease and permanent commit unchanged, mismatch=${mismatch}`, () => {
    const c = {
      width: 64,
      manifest: [src(0)],
      packets() {
        return [pkt(this.manifest[0], [0], [tile(0, [W], [B])], { opaqueOverwritePixels: [0] })];
      },
    };
    const execute = (f) => {
      const leases = [],
        accounting = {
          retainBytes: (n) => leases.push(["retain", n]),
          releaseBytes: (n) => leases.push(["release", n]),
        };
      const frame = range(64)
        .map(() => W)
        .flat();
      frame.splice(0, 4, ...B);
      if (mismatch) frame[255] = 0;
      return { result: attempt(() => run(f, c, { cap: 250, final: frame, accounting })), leases };
    };
    const old = execute(OLD),
      actual = execute(NEW);
    assert.deepEqual(old.leases, [
      ["retain", 194],
      ["release", 194],
    ]);
    assert.deepEqual(actual.leases, old.leases);
    assert.equal(old.result.ok, !mismatch);
    if (mismatch) assert.deepEqual(actual.result, old.result);
    else pair(actual.result.value, old.result.value, 16);
  });

for (const callout of ["source", "byte", "iterator-exhaustion"])
  test(`N1 state remains poisoned at ${callout}, with no later collection stores`, () => {
    const execute = (code) => {
      const writes = [],
        trace = [];
      let disposed = false;
      const mark = (name) => {
        if (disposed) writes.push(name);
      };
      class ObservedMap extends Map {
        constructor(...a) {
          super(...a);
          mark("newMap");
        }
        set(k, v) {
          mark("Map.set");
          return super.set(k, v);
        }
      }
      class ObservedSet extends Set {
        constructor(...a) {
          super(...a);
          mark("newSet");
        }
        add(v) {
          mark("Set.add");
          return super.add(v);
        }
      }
      class ObservedBytes extends Uint8Array {
        constructor(...a) {
          super(...a);
          mark("newBytes");
        }
      }
      const context = vm.createContext({
        exports: {},
        Map: ObservedMap,
        Set: ObservedSet,
        Uint8Array: ObservedBytes,
      });
      vm.runInContext(
        ts.transpileModule(code, {
          compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
        }).outputText,
        context,
        { timeout: 5000 },
      );
      disposed = true;
      vm.runInContext("new Map().set(0,0);new Set().add(0);new Uint8Array(1)", context);
      assert.deepEqual(writes, ["newMap", "Map.set", "newSet", "Set.add", "newBytes"]);
      writes.length = 0;
      disposed = false;
      const source = src(0),
        s = open(context.exports.createSparsePixelProvenance, { width: 1, manifest: [source] });
      const poison = () => {
        s.dispose();
        disposed = true;
      };
      const p = pkt(source, [0], [tile(0, [W])]);
      p.tiles[0].beforeRGBA = bytes(p.tiles[0].beforeRGBA, "b", trace, (i) => {
        if (callout === "byte" && i === 0) poison();
      });
      p.tiles[0].afterRGBA = bytes(p.tiles[0].afterRGBA, "a", trace);
      if (callout === "source")
        Object.defineProperty(p, "source", {
          get() {
            poison();
            return source;
          },
        });
      if (callout === "iterator-exhaustion") {
        const t = p.tiles[0];
        p.tiles[Symbol.iterator] = function* () {
          yield t;
          poison();
        };
      }
      const result = attempt(() => s.push(p)),
        finish = attempt(() => s.finish());
      s.dispose();
      assert.equal(disposed, true);
      return { result, finish, writes, trace };
    };
    const old = execute(oldCode),
      actual = execute(newCode);
    assert.equal(old.result.message, ERROR);
    assert.equal(old.finish.message, ERROR);
    assert.deepEqual(old.writes, []);
    assert.equal(old.trace.length, callout === "source" ? 0 : 8);
    assert.deepEqual(actual, old);
  });
