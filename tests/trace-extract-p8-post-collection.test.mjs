// Root corrected four manual Opus predictions: two-paint manifest adds64 bytes.
// Original response is preserved; all frozen exact premises run independently.
// tests/trace-extract-p8-post-collection.test.mjs - synthetic arithmetic pretests, not renderer evidence
// run: node --import ./tests/register.mjs --test tests/trace-extract-p8-post-collection.test.mjs
// F03 = frozen byte copy of product 03f62c9; NEW = live product. [RED] must fail at root (NEW
// byte-identical to F03); guard tests must pass at root and after implementation.
// Peak/lease/read literals are MANUAL PREDICTIONS, except 652/740/4268/276/388/476/484/588 which
// re-assert historical owned-memory literals on F03. Root verifies every literal on F03 first.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const FROZEN = new URL(
  "./fixtures/record-extract/sparse-provenance-before-post-collection.ts",
  import.meta.url,
);
const PRODUCT = new URL("../lib/trace/record-extract/sparse-pixel-provenance.ts", import.meta.url);
const F03_SHA = "03f62c9da795e0b9409d1f2e67a52a43070049aaf9b2b08b4c24866bd514eebc";
const sha = (b) => createHash("sha256").update(b).digest("hex");
assert.equal(sha(await readFile(FROZEN)), F03_SHA, "frozen 03f fixture is a prerequisite");
const productText = await readFile(PRODUCT, "utf8");
const F03 = (await import(FROZEN.href)).createSparsePixelProvenance;
const NEW = (await import(PRODUCT.href)).createSparsePixelProvenance;

const ERROR = "PDF_PIXEL_PROVENANCE_NOT_VERIFIED",
  LIMIT = "PDF_RASTER_LIMIT";
const LIM = { ok: false, message: LIMIT },
  ERR = { ok: false, message: ERROR };
const WH = [255, 255, 255, 255],
  K = [0, 0, 0, 255],
  RED = [255, 0, 0, 255],
  HALF = [0, 0, 0, 128],
  CLR = [0, 0, 0, 0],
  BAD = [256, 255, 255, 255];
const BIG = 2 ** 40,
  HI = 2 ** 32 + 5;
const range = (n) => Array.from({ length: n }, (_, i) => i);
const src = (id, kind = "text-fill") => ({
  paintId: id,
  operatorOrder: id,
  callOrdinal: 0,
  glyphOrdinal: kind.startsWith("text") ? id : null,
  kind,
});
const st = src(0, "geometry-stroke"),
  gf = src(0, "geometry-fill");
const T0 = [src(0)],
  S0 = [st],
  T01 = [src(0), src(1)];
const lim = (peakBytes, over = {}) => ({
  readBytes: 2 ** 30,
  peakBytes,
  memberships: 1e6,
  originVisits: 1e6,
  ...over,
});
const stats = (readBytes, memberships, currentOriginMemberships = 0, originVisits = 0) => ({
  readBytes,
  memberships,
  currentOriginMemberships,
  originVisits,
  accounting: "observer-working-buffers",
});
const paint = (s, over = {}) => ({
  source: s,
  paintId: s.paintId,
  verified: false,
  clipLoss: 0,
  occludedSameColor: 0,
  disturbedAt: null,
  boundaryContact: false,
  outsidePage: "unknown",
  ...over,
});
const at = (m) => (p) => m[p] ?? WH;
// Plain own-data byte arrays, one row (y=0); colors chosen per pixel id.
function tile(x, w, before, after = before) {
  const b = [],
    a = [];
  for (let p = x; p < x + w; p++) {
    b.push(...before(p));
    a.push(...after(p));
  }
  return { x, y: 0, width: w, height: 1, beforeRGBA: b, afterRGBA: a };
}
const w8 = (x, w, b = {}, a = b) => tile(x, w, at(b), at(a));
const frame8 = (m) => range(8).flatMap((p) => m[p] ?? WH);
const pkt = (s, support, tiles, extra = {}) => ({
  source: s,
  support: [...support],
  clipped: [...support],
  opaqueOverwritePixels: [],
  fullyClearedPixels: [],
  boundaryContact: false,
  outsidePage: "unknown",
  tiles,
  ...extra,
});
// Logs every [[Get]] on tile and byte arrays; own-data fixtures only.
function traced(log, t) {
  const wrap = (o, tag) =>
    new Proxy(o, {
      get(target, key) {
        log.push(tag + ":" + String(key));
        const v = Reflect.get(target, key, target);
        return typeof v === "function" ? v.bind(target) : v;
      },
    });
  return wrap(
    { ...t, beforeRGBA: wrap(t.beforeRGBA, "b"), afterRGBA: wrap(t.afterRGBA, "a") },
    "t",
  );
}
const byteReads = (log) => log.filter((e) => /^[ab]:[0-9]+$/.test(e));
function exec(f, c, peak, { log, finishAccounting, frame = c.frame, limits } = {}) {
  let s;
  try {
    s = f({
      width: c.width,
      height: 1,
      initialPixel: WH,
      manifest: c.manifest,
      limits: limits ?? lim(peak),
      ...(finishAccounting ? { finishAccounting } : {}),
    });
    for (const p of c.packets())
      s.push(log ? { ...p, tiles: p.tiles.map((t) => traced(log, t)) } : p);
    const r = frame ? s.finish({ finalRGBA: frame }) : s.finish();
    const { peakBytes, ...rest } = r.stats;
    return {
      ok: true,
      peakBytes,
      rest,
      finalFrameVerified: r.finalFrameVerified,
      paints: r.paints.map((p) => ({ ...p })),
      origins: (c.probe ?? range(c.width)).map((i) => r.currentOrigins(i)),
    };
  } catch (e) {
    return { ok: false, message: e.message };
  } finally {
    s?.dispose();
  }
}
function same(n, o, name = "", exactPeak = false) {
  const { peakBytes: a, ...x } = n,
    { peakBytes: b, ...y } = o;
  assert.deepEqual(x, y, name);
  if (o.ok) {
    if (exactPeak) assert.equal(a, b, name + " peak");
    else assert.ok(a <= b, `${name} peak ${a} > ${b}`);
  }
}
function exact(f, c, peak, name) {
  const r = exec(f, c, peak);
  assert.equal(r.ok, true, `${name} at ${peak}: ${r.message}`);
  assert.equal(r.peakBytes, peak, name);
  assert.deepEqual(exec(f, c, peak - 1), LIM, `${name} at ${peak - 1}`);
  return r;
}
function check(r, c, name) {
  if (c.error) return assert.deepEqual(r, ERR, name);
  assert.equal(r.ok, true, `${name}: ${r.message}`);
  if (c.frame) assert.equal(r.finalFrameVerified, true, name);
  for (const [p, o] of Object.entries(c.origins ?? {}))
    assert.deepEqual(r.origins[p], o, `${name} origins ${p}`);
  (c.paints ?? []).forEach((e, i) => {
    for (const k of Object.keys(e))
      assert.deepEqual(r.paints[i][k], e[k], `${name} paint${i}.${k}`);
  });
}

const sem = (o) => ({ width: 8, manifest: T0, ...o });
const K3 = { 3: K };
const SEM = {
  partialUnchanged: sem({
    packets: () => [pkt(src(0), [2, 3], [w8(0, 8, {}, K3)], { clipped: [3] })],
    origins: { 2: [], 3: [0] },
    paints: [{ verified: false, clipLoss: 1 }],
  }),
  strokeMixedD: sem({
    manifest: S0,
    packets: () => [
      pkt(st, [2, 3], [w8(0, 8, {}, { 3: K, 6: K })], { actualBackdropChanges: [3, 6] }),
    ],
    origins: { 2: [0], 3: [0], 5: [], 6: [0] },
  }),
  strokeD: sem({
    manifest: S0,
    packets: () => [
      pkt(st, [3], [w8(0, 8, {}, { 3: K, 6: K })], { actualBackdropChanges: [3, 6] }),
    ],
    origins: { 3: [0], 6: [0] },
  }),
  changedOnly: sem({
    frame: frame8(K3),
    packets: () => [pkt(src(0), [3], [w8(0, 8, {}, K3)])],
    origins: { 3: [0] },
    paints: [{ verified: true }],
  }),
  missingTile: sem({ error: true, packets: () => [pkt(src(0), [3], [w8(4, 4)])] }),
  missingDTile: sem({
    error: true,
    manifest: S0,
    packets: () => [pkt(st, [3], [w8(0, 4, {}, K3)], { actualBackdropChanges: [3, 6] })],
  }),
  unchangedD: sem({
    error: true,
    manifest: S0,
    packets: () => [pkt(st, [3], [w8(0, 8, {}, K3)], { actualBackdropChanges: [3, 6] })],
  }),
  unchangedDLaterBad: sem({
    error: true,
    manifest: S0,
    packets: () => [
      pkt(st, [3], [w8(0, 7, {}, K3), w8(7, 1, { 7: BAD }, {})], { actualBackdropChanges: [3, 6] }),
    ],
  }),
  changedOutsideD: sem({
    error: true,
    manifest: S0,
    packets: () => [pkt(st, [3], [w8(0, 8, {}, { 3: K, 6: K })], { actualBackdropChanges: [6] })],
  }),
  dupUnchangedU: sem({
    error: true,
    packets: () => [pkt(src(0), [2, 3], [w8(0, 4, {}, K3), w8(2, 1)], { clipped: [3] })],
  }),
  changedPadding: sem({
    error: true,
    packets: () => [pkt(src(0), [3], [w8(0, 8, {}, { 3: K, 6: K })])],
  }),
  fillNoop: sem({ manifest: [gf], packets: () => [pkt(gf, [3], [w8(0, 8)])], origins: { 3: [] } }),
  textThenFill: sem({
    manifest: [src(0), src(1, "geometry-fill")],
    packets: () => [
      pkt(src(0), [3], [w8(0, 8, {}, K3)]),
      pkt(src(1, "geometry-fill"), [3, 4], [w8(0, 8, K3, K3)]),
    ],
    origins: { 3: [0, 1], 4: [1] },
    paints: [{ verified: true, disturbedAt: null }, { verified: false }],
  }),
  sameColorText: sem({
    manifest: T01,
    frame: frame8(K3),
    packets: () => [pkt(src(0), [3], [w8(0, 8, {}, K3)]), pkt(src(1), [3], [w8(0, 8, K3, K3)])],
    origins: { 3: [0, 1] },
    paints: [
      { verified: true, disturbedAt: null },
      { verified: false, occludedSameColor: 0 },
    ],
  }),
  opaqueSame: sem({
    manifest: T01,
    frame: frame8(K3),
    packets: () => [
      pkt(src(0), [3], [w8(0, 8, {}, K3)]),
      pkt(src(1), [3], [w8(0, 8, K3, K3)], { opaqueOverwritePixels: [3] }),
    ],
    origins: { 3: [0, 1] },
    paints: [
      { verified: false, disturbedAt: 1 },
      { verified: false, occludedSameColor: 1 },
    ],
  }),
  opaqueWrongAlpha: sem({
    error: true,
    manifest: T01,
    packets: () => [
      pkt(src(0), [3], [w8(0, 8, {}, { 3: HALF })]),
      pkt(src(1), [3], [w8(0, 8, { 3: HALF }, { 3: HALF })], { opaqueOverwritePixels: [3] }),
    ],
  }),
  clearSame: sem({
    manifest: [src(0), src(1, "clear")],
    frame: frame8({ 3: CLR }),
    packets: () => [
      pkt(src(0), [3], [w8(0, 8, {}, { 3: CLR })]),
      pkt(src(1, "clear"), [3], [w8(0, 8, { 3: CLR }, { 3: CLR })], { fullyClearedPixels: [3] }),
    ],
    origins: { 3: [] },
    paints: [{ verified: true, disturbedAt: null }, { verified: false }],
  }),
  clearWrongAlpha: sem({
    error: true,
    manifest: [src(0), src(1, "clear")],
    packets: () => [
      pkt(src(0), [3], [w8(0, 8, {}, K3)]),
      pkt(src(1, "clear"), [3], [w8(0, 8, K3, K3)], { fullyClearedPixels: [3] }),
    ],
  }),
  nontextSame: sem({
    manifest: [st, src(1)],
    packets: () => [pkt(st, [3], [w8(0, 8, {}, K3)]), pkt(src(1), [3], [w8(0, 8, K3, K3)])],
    origins: { 3: [0, 1] },
    paints: [
      { verified: false, disturbedAt: null },
      { verified: false, occludedSameColor: 1 },
    ],
  }),
  changedToInitial: sem({
    manifest: T01,
    frame: frame8({}),
    packets: () => [pkt(src(0), [3], [w8(0, 8, {}, K3)]), pkt(src(1), [3], [w8(0, 8, K3, {})])],
    origins: { 3: [0, 1] },
    paints: [{ verified: false, disturbedAt: 1 }, { verified: true }],
  }),
  // Binary membership edges: first/middle/last overwrite ids, gap id 1 not overwritten,
  // unchanged opaque redraw (0,7) and different opaque overwrite removing origin (3).
  edges: sem({
    manifest: T01,
    frame: frame8({ 0: K, 3: RED, 7: K }),
    packets: () => [
      pkt(src(0), [0, 3, 7], [w8(0, 8, {}, { 0: K, 3: K, 7: K })]),
      pkt(src(1), [0, 1, 3, 7], [w8(0, 8, { 0: K, 3: K, 7: K }, { 0: K, 3: RED, 7: K })], {
        opaqueOverwritePixels: [0, 3, 7],
      }),
    ],
    origins: { 0: [0, 1], 1: [1], 3: [1], 7: [0, 1] },
    paints: [
      { verified: false, disturbedAt: 1 },
      { verified: false, occludedSameColor: 2 },
    ],
  }),
};
const unchangedRun = (k, pad = 0, width = 1024) => ({
  width,
  manifest: T0,
  probe: range(64),
  packets: () => [pkt(src(0), range(k), [tile(0, k + pad, at({}))], { clipped: [] })],
});
const U64 = unchangedRun(64, 0, 64);
const COMBINED = { ...unchangedRun(1, 16), probe: [0, 1] };
const MIXED = {
  width: 64,
  manifest: T0,
  packets: () => [pkt(src(0), range(64), [tile(0, 64, at({}), at({ 63: K }))], { clipped: [63] })],
};
const FULL = {
  width: 64,
  manifest: T0,
  packets: () => [pkt(src(0), range(64), [tile(0, 64, at({}), at({ 63: K }))])],
};
const HIGH = {
  width: BIG,
  manifest: T0,
  probe: [0, 5, HI],
  packets: () => [pkt(src(0), [0, HI], [tile(0, 1, at({})), tile(HI, 1, at({}))])],
};
// Unchanged geometry-fill noop: history bitmap 8B, two 512B lists, sameBits 8B, Δ=512.
const G64 = {
  width: 64,
  manifest: [gf],
  probe: range(64),
  packets: () => [pkt(gf, range(64), [tile(0, 64, at({}))])],
};
const G1024 = { ...G64, width: 1024 };
// Unchanged D pixel 64 sits behind the former post-collection reserve (resident 1109 + 512).
const DERR = {
  width: 65,
  manifest: S0,
  error: true,
  probe: [0],
  packets: () => [pkt(st, range(64), [tile(0, 65, at({}))], { actualBackdropChanges: [64] })],
};

test("premise: frozen 03f pinned, distinct module instances", (t) => {
  assert.equal(typeof F03, "function");
  assert.equal(typeof NEW, "function");
  assert.notEqual(NEW, F03, "distinct module instances required");
  t.diagnostic(`frozen=${F03_SHA} product=${sha(productText)}`);
});
test("[RED] G64: F03 1684 refuses at post-collection reserve under 1200 after 512 byte gets; NEW exact 1172", () => {
  const old = exact(F03, G64, 1684, "F03 premise");
  assert.deepEqual(old.paints, [paint(gf)]);
  assert.deepEqual(old.rest, stats(512, 128, 0, 64));
  assert.ok(
    old.origins.every((o) => o.length === 0),
    "noop keeps no origins",
  );
  const lo = [],
    ln = [];
  assert.deepEqual(exec(F03, G64, 1200, { log: lo }), LIM, "premise");
  assert.equal(byteReads(lo).length, 512, "premise: LIMIT after full collection, not admission");
  const n = exec(NEW, G64, 1200, { log: ln });
  assert.equal(n.ok, true, `NEW at 1200: ${n.message}`);
  assert.deepEqual(ln, lo, "identical caller trace");
  same(n, old);
  exact(NEW, G64, 1172, "NEW");
});
test("[RED] DERR: former post-collection LIMIT now reaches the original unchanged-D ERROR, never success", () => {
  assert.deepEqual(exec(F03, DERR, 2 ** 20), ERR, "premise: unlimited F03 refuses unchanged D");
  const lo = [],
    ln = [];
  assert.deepEqual(exec(F03, DERR, 1200, { log: lo }), LIM, "premise");
  assert.equal(byteReads(lo).length, 520, "premise: all 65 pixels read");
  assert.deepEqual(exec(NEW, DERR, 1200, { log: ln }), ERR);
  assert.deepEqual(ln, lo);
  for (const f of [F03, NEW])
    assert.deepEqual(exec(f, DERR, 1140), LIM, "collection peak 1141 unchanged");
});
test("premise: every frozen03f nonempty exact literal is independently reached before candidate RED", () => {
  for (const [name, c, peak] of [
    ["MIXED", MIXED, 740],
    ["FULL", FULL, 4268],
    ["HIGH", HIGH, 276],
    ["strokeD", SEM.strokeD, 317],
    ["changedOnly", SEM.changedOnly, 229],
    ["changedToInitial", SEM.changedToInitial, 373],
    ["opaqueSame", SEM.opaqueSame, 381],
    ["clearSame", SEM.clearSame, 365],
    ["nontextSame", SEM.nontextSame, 365],
  ])
    exact(F03, c, peak, "independent frozen premise " + name);
});
test("[RED] nonempty clipped/overwrite/cleared: F03 exact old peak, NEW exact peak lowered only by removed Δ", () => {
  for (const [name, c, old, nw] of [
    ["MIXED", MIXED, 740, 732],
    ["FULL", FULL, 4268, 3756],
    ["HIGH", HIGH, 276, 260],
    ["strokeD", SEM.strokeD, 317, 309],
    ["changedOnly", SEM.changedOnly, 229, 221],
    ["changedToInitial", SEM.changedToInitial, 373, 365],
    ["opaqueSame", SEM.opaqueSame, 381, 365],
    ["clearSame", SEM.clearSame, 365, 349],
    ["nontextSame", SEM.nontextSame, 365, 357],
  ]) {
    const o = exact(F03, c, old, "F03 " + name);
    same(exact(NEW, c, nw, "NEW " + name), o, name);
  }
});
test("[RED] G1024: F03 1924, NEW 1492 (unchanged-U ledger migration dominates); at cap 1600 NEW leases 2756", () => {
  exact(F03, G1024, 1924, "F03 premise");
  exact(NEW, G1024, 1492, "NEW");
  assert.deepEqual(leased(F03, G1024, 1600), { r: LIM, log: [] }, "premise");
  const n = leased(NEW, G1024, 1600);
  assert.equal(n.r.ok, true, n.r.message);
  assert.equal(n.r.peakBytes, 4356);
  assert.deepEqual(n.r.rest, stats(4608, 128, 0, 64));
  assert.deepEqual(n.log, [
    ["retain", 2756],
    ["release", 2756],
  ]);
});
test("[RED] static: duplicate Sets/reserve gone, checkpoint guard kept, flags cached once outside prior loop", () => {
  const flat = productText.replace(/\s+/g, " ");
  assert.ok(!/clippedSet|overwriteSet|clearedSet/.test(flat), "duplicate Sets removed");
  assert.ok(!flat.includes("reserve((clipped.length"), "duplicate reserve removed");
  assert.ok(
    flat.includes('!sameSeen(p)) reject(); guard("open"); for (const p of backdropChanges)'),
    "old reserve checkpoint keeps its state guard between coverage and D",
  );
  assert.ok(
    flat.includes(
      "backdropInput !== undefined ? !sortedHas(backdropChanges, p) : !sortedHas(clipped, p)",
    ),
  );
  const merge = flat.indexOf("while (clippedAt < clipped.length"),
    loop = flat.indexOf("for (const prior of current)", merge),
    loopEnd = flat.indexOf("if (text(row.source.kind))", loop);
  assert.ok(merge > 0 && loop > merge && loopEnd > loop);
  assert.ok(!/sortedHas|\.has\(/.test(flat.slice(loop, loopEnd)), "no lookup per prior origin");
  for (const [flag, list] of [
    ["isOverwrite", "overwrite"],
    ["isCleared", "cleared"],
  ]) {
    const decl = flat.indexOf(`${flag} = sortedHas(${list}, pixel)`);
    assert.ok(decl > merge && decl < loop, flag + " computed per merge pixel before prior loop");
    assert.equal(flat.split(`sortedHas(${list},`).length - 1, 1, flag + " single lookup site");
  }
});
test("guard: delta0 (clipped/overwrite/cleared empty) keeps exact 03f peak at L and L-1", () => {
  for (const [name, c, p] of [
    ["U64", U64, 652],
    ["COMBINED", COMBINED, 276],
    ["K16", unchangedRun(16), 388],
    ["K17", unchangedRun(17), 476],
    ["K18", unchangedRun(18), 484],
    ["COEXIST", unchangedRun(17, 17), 588],
  ])
    same(exact(NEW, c, p, "NEW " + name), exact(F03, c, p, "F03 " + name), name, true);
});
test("guard: semantic literals (coverage/D/D-only/dup/alpha/opaque/clear/noop/history/edges) for F03 and NEW", () => {
  for (const [name, c] of Object.entries(SEM)) {
    const o = exec(F03, c, 2 ** 20),
      n = exec(NEW, c, 2 ** 20);
    check(o, c, "F03 " + name);
    check(n, c, "NEW " + name);
    same(n, o, name);
  }
});
test("guard: caller [[Get]] order/count equal F03", () => {
  const cases = { ...SEM, G64, G1024, MIXED, FULL, HIGH, DERR, U64, COMBINED };
  for (const [name, c] of Object.entries(cases)) {
    const lo = [],
      ln = [];
    same(exec(NEW, c, 2 ** 20, { log: ln }), exec(F03, c, 2 ** 20, { log: lo }), name);
    assert.deepEqual(ln, lo, name + " trace");
  }
});
// Byte getter mutates caller membership arrays after list() snapshot; results must not move.
function mutating(c, index) {
  return {
    ...c,
    packets: () =>
      c.packets().map((p, i) => {
        if (i !== index) return p;
        const t = p.tiles[0];
        let done = false;
        t.beforeRGBA = new Proxy(t.beforeRGBA, {
          get(o, k, r) {
            if (k === "0" && !done) {
              done = true;
              p.support.length = 0;
              p.clipped.splice(0, p.clipped.length, 5);
              p.opaqueOverwritePixels.length = 0;
              p.fullyClearedPixels.push(1);
              p.actualBackdropChanges?.splice(0);
            }
            return Reflect.get(o, k, r);
          },
        });
        return p;
      }),
  };
}
test("guard: caller mutation of support/clipped/overwrite/cleared/D during bytes keeps captured lists", () => {
  for (const [name, index] of [
    ["edges", 1],
    ["opaqueSame", 1],
    ["clearSame", 1],
    ["strokeMixedD", 0],
  ]) {
    const base = exec(F03, SEM[name], 2 ** 20);
    assert.equal(base.ok, true, name);
    for (const f of [F03, NEW]) same(exec(f, mutating(SEM[name], index), 2 ** 20), base, name);
  }
});
function poisoned(f, mode) {
  const events = [];
  const s = f({ width: 64, height: 1, initialPixel: WH, manifest: [gf], limits: lim(2 ** 20) });
  const t = tile(0, 64, at({}));
  const wrap = (bytes, tag, hook) =>
    new Proxy(bytes, {
      get(o, k, r) {
        if (typeof k === "string" && /^[0-9]+$/.test(k)) {
          events.push(tag + ":" + k);
          hook?.(Number(k));
        }
        return Reflect.get(o, k, r);
      },
    });
  t.beforeRGBA = wrap(t.beforeRGBA, "b", (i) => {
    if (i !== 40) return;
    if (mode === "dispose") s.dispose();
    else
      try {
        s.push(pkt(gf, [], []));
      } catch {}
  });
  t.afterRGBA = wrap(t.afterRGBA, "a");
  const status = (fn) => {
    try {
      fn();
      return "ok";
    } catch (e) {
      return e.message;
    }
  };
  const push = status(() => s.push(pkt(gf, range(64), [t])));
  const finish = status(() => s.finish());
  s.dispose();
  return { push, finish, reads: events.length, last: events.at(-1) };
}
test("guard: poison (dispose / swallowed nested push) in pixel-10 byte getter matches F03 N1 refusal", () => {
  for (const mode of ["dispose", "nested"]) {
    const o = poisoned(F03, mode);
    assert.deepEqual(
      o,
      { push: ERROR, finish: ERROR, reads: 88, last: "a:43" },
      "F03 premise " + mode,
    );
    assert.deepEqual(poisoned(NEW, mode), o, mode);
  }
});
test("guard: readBytes/memberships/originVisits exact and exact-1 identical to F03", () => {
  const cases = {
    G64,
    FULL,
    edges: SEM.edges,
    opaqueSame: SEM.opaqueSame,
    clearSame: SEM.clearSame,
  };
  for (const [name, c] of Object.entries(cases)) {
    const base = exec(F03, c, 2 ** 20).rest;
    for (const key of ["readBytes", "memberships", "originVisits"]) {
      const v = base[key];
      if (!v) continue;
      for (const L of [v, v - 1]) {
        const limits = lim(2 ** 20, { [key]: L });
        const o = exec(F03, c, 0, { limits });
        assert.equal(o.ok, L === v, `${name} ${key} ${L}`);
        same(exec(NEW, c, 0, { limits }), o, `${name} ${key} ${L}`);
      }
    }
  }
});
test("guard: peak sweep 0..1800, F03 success/ERROR preserved, F03 LIMIT becomes only LIMIT or unlimited F03 result", () => {
  const cases = {
    G64,
    MIXED,
    DERR,
    edges: SEM.edges,
    opaqueSame: SEM.opaqueSame,
    clearSame: SEM.clearSame,
    unchangedD: SEM.unchangedD,
    partialUnchanged: SEM.partialUnchanged,
  };
  for (const [name, c] of Object.entries(cases)) {
    const u = exec(F03, c, 2 ** 20);
    for (let L = 0; L <= 1800; L++) {
      const o = exec(F03, c, L),
        n = exec(NEW, c, L);
      if (o.ok || o.message === ERROR) same(n, o, `${name} ${L}`);
      else if (n.ok || n.message !== LIMIT) same(n, u, `${name} ${L} beyond F03 LIMIT`);
      if (n.ok) assert.ok(n.peakBytes <= L, `${name} ${L} cap`);
    }
  }
});
function leased(f, c, peak, mismatch = false) {
  const log = [];
  const finishAccounting = {
    retainBytes(n) {
      log.push(["retain", n]);
    },
    releaseBytes(n) {
      log.push(["release", n]);
    },
  };
  const frame = new Array(c.width * 4).fill(255);
  if (mismatch) frame[frame.length - 1] = 0;
  return { r: exec(f, c, peak, { finishAccounting, frame }), log };
}
test("guard: committed resident and finish lease identical at shared cap (G1024 cap1924 retain/release 2432)", () => {
  for (const mismatch of [false, true]) {
    const o = leased(F03, G1024, 1924, mismatch);
    assert.deepEqual(leased(NEW, G1024, 1924, mismatch), o, "mismatch=" + mismatch);
    assert.deepEqual(o.log, [
      ["retain", 2432],
      ["release", 2432],
    ]);
    if (mismatch) assert.deepEqual(o.r, ERR);
    else {
      assert.equal(o.r.peakBytes, 4356);
      assert.deepEqual(o.r.rest, stats(4608, 128, 0, 64));
      assert.equal(o.r.finalFrameVerified, true);
    }
  }
});
