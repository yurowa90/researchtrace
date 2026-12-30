// tests/trace-extract-p8-sparse-owned-memory.test.mjs - synthetic arithmetic pretests, not renderer evidence
// run: node --import ./tests/register.mjs --test tests/trace-extract-p8-sparse-owned-memory.test.mjs
// exact NEW peaks rebased at P8 post-collection stage; original literals executed against frozen 03f.
// Rebased NEW literals are RED while the live product remains frozen 03f; historical guards stay GREEN.
// Peak constants are manual predictions except 284 (executed public counterexample); root verifies them.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const FROZEN = new URL(
  "./fixtures/record-extract/sparse-provenance-before-owned-memory.ts",
  import.meta.url,
);
assert.equal(
  createHash("sha256")
    .update(await readFile(FROZEN))
    .digest("hex"),
  "8bd1d18a90164b0dd869bac1e4ae911a438d036e2fb6c956fd8fc899af60ef99",
  "frozen 8bd SHA",
);
const OLD = (await import(FROZEN.href)).createSparsePixelProvenance;
const FROZEN03 = new URL(
  "./fixtures/record-extract/sparse-provenance-before-post-collection.ts",
  import.meta.url,
);
assert.equal(
  createHash("sha256")
    .update(await readFile(FROZEN03))
    .digest("hex"),
  "03f62c9da795e0b9409d1f2e67a52a43070049aaf9b2b08b4c24866bd514eebc",
  "frozen 03f SHA",
);
const F03 = (await import(FROZEN03.href)).createSparsePixelProvenance;
const NEW = (
  await import(
    new URL("../lib/trace/record-extract/sparse-pixel-provenance.ts", import.meta.url).href
  )
).createSparsePixelProvenance;
assert.equal(typeof OLD, "function");
assert.equal(typeof F03, "function");
assert.notEqual(F03, OLD, "historical stages require distinct module instances");
assert.notEqual(F03, NEW, "historical and live stages require distinct module instances");
assert.equal(typeof NEW, "function");
assert.notEqual(NEW, OLD, "distinct module instances required");

const ERROR = "PDF_PIXEL_PROVENANCE_NOT_VERIFIED",
  LIMIT = "PDF_RASTER_LIMIT";
const LIM = { ok: false, message: LIMIT };
const WH = [255, 255, 255, 255],
  K = [0, 0, 0, 255],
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
const lim = (peakBytes) => ({ readBytes: 2 ** 30, peakBytes, memberships: 1e6, originVisits: 1e6 });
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
function exec(f, c, peak, { log, finishAccounting, frame = c.frame } = {}) {
  let s;
  try {
    s = f({
      width: c.width,
      height: 1,
      initialPixel: WH,
      manifest: c.manifest,
      limits: lim(peak),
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
  if (c.error) return assert.deepEqual(r, { ok: false, message: ERROR }, name);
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
  fullUnchanged: sem({
    packets: () => [pkt(src(0), [2, 3], [w8(0, 8, {}, K3)])],
    origins: { 2: [0], 3: [0] },
    paints: [{ verified: true, clipLoss: 0 }],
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
    allChanged: true,
    packets: () => [
      pkt(st, [3], [w8(0, 8, {}, { 3: K, 6: K })], { actualBackdropChanges: [3, 6] }),
    ],
    origins: { 3: [0], 6: [0] },
  }),
  changedOnly: sem({
    allChanged: true,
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
  dupUnchangedUFirst: sem({
    error: true,
    packets: () => [pkt(src(0), [2, 3], [w8(2, 1), w8(0, 4, {}, K3)], { clipped: [3] })],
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
    allChanged: true,
    frame: frame8({}),
    packets: () => [pkt(src(0), [3], [w8(0, 8, {}, K3)]), pkt(src(1), [3], [w8(0, 8, K3, {})])],
    origins: { 3: [0, 1] },
    paints: [{ verified: false, disturbedAt: 1 }, { verified: true }],
  }),
  dupHigh: {
    error: true,
    width: BIG,
    manifest: T0,
    probe: [0],
    packets: () => [
      pkt(src(0), [0, HI], [tile(0, 1, at({})), tile(HI, 1, at({})), tile(HI, 1, at({}))]),
    ],
  },
};
const unchangedRun = (k, pad = 0, width = 1024) => ({
  width,
  manifest: T0,
  probe: range(64),
  packets: () => [pkt(src(0), range(k), [tile(0, k + pad, at({}))], { clipped: [] })],
});
const U64 = unchangedRun(64, 0, 64);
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
const COMBINED = { ...unchangedRun(1, 16), probe: [0, 1] };
const HIGH = {
  width: BIG,
  manifest: T0,
  probe: [0, 5, HI],
  packets: () => [pkt(src(0), [0, HI], [tile(0, 1, at({})), tile(HI, 1, at({}))])],
};

test("[RED] U64 unchanged: 8bd 1668, refuses at 27th U reserve(16) under 1000; NEW exact 652", () => {
  const old = exact(OLD, U64, 1668, "8bd premise");
  assert.deepEqual(old.paints, [paint(src(0), { clipLoss: 64 })]);
  assert.deepEqual(old.rest, stats(512, 64));
  assert.ok(old.origins.every((o) => o.length === 0));
  const lo = [];
  assert.deepEqual(exec(OLD, U64, 1000, { log: lo }), LIM, "premise");
  assert.equal(byteReads(lo).length, 26 * 8, "premise: true U admission refusal before 27th bytes");
  const ln = [];
  const n = exec(NEW, U64, 1000, { log: ln });
  assert.equal(n.ok, true, `NEW at 1000: ${n.message}`);
  assert.equal(byteReads(ln).length, 512);
  same(n, old);
  exact(NEW, U64, 652, "NEW");
});
test("[RED] mixed partial clipped [63]: 8bd 1740 refuses at 26th U under 1000; 03f exact 740, NEW 732", () => {
  const old = exact(OLD, MIXED, 1740, "8bd premise");
  assert.deepEqual(old.paints, [paint(src(0), { clipLoss: 63 })]);
  assert.deepEqual(old.rest, stats(512, 65, 1));
  assert.deepEqual(
    old.origins,
    range(64).map((p) => (p === 63 ? [0] : [])),
  );
  const lo = [];
  assert.deepEqual(exec(OLD, MIXED, 1000, { log: lo }), LIM, "premise");
  assert.equal(byteReads(lo).length, 25 * 8, "premise: true U admission refusal");
  const n = exec(NEW, MIXED, 1000);
  assert.equal(n.ok, true, `NEW at 1000: ${n.message}`);
  same(n, old);
  exact(F03, MIXED, 740, "03f historical");
  // NEW rebased: post-collection Δ8 removed; preserve the historical exact boundary above.
  exact(NEW, MIXED, 732, "NEW rebased: post-collection Δ8 removed");
});
test("[RED] full coverage 64, one changed: 8bd 5268, 03f exact 4268, NEW 3756, verified and all origins kept", () => {
  const old = exact(OLD, FULL, 5268, "8bd premise");
  assert.deepEqual(old.paints, [paint(src(0), { verified: true })]);
  assert.deepEqual(old.rest, stats(512, 128, 64));
  assert.ok(old.origins.every((o) => o.length === 1 && o[0] === 0));
  same(exact(F03, FULL, 4268, "03f historical"), old);
  // NEW rebased: post-collection Δ512 removed.
  same(exact(NEW, FULL, 3756, "NEW rebased: post-collection Δ512 removed"), old);
});
test("guard: combined-ledger counterexample, NEW succeeds at 8bd exact 284 (combined ledger would need 332)", () => {
  const old = exact(OLD, COMBINED, 284, "8bd");
  assert.deepEqual(old.paints, [paint(src(0), { clipLoss: 1 })]);
  assert.deepEqual(old.rest, stats(136, 1));
  assert.deepEqual(old.origins, [[], []]);
  same(exec(NEW, COMBINED, 284), old, "combined");
});
test("[RED] separate sameSet below own threshold: combined case NEW exact 276", () => {
  same(exact(NEW, COMBINED, 276, "NEW"), exec(OLD, COMBINED, 284));
});
test("[RED] own sameSet threshold B=128: k=16 Set 388, k=17 migrate 476, k=18 484 (8bd 516/540/564)", () => {
  for (const [k, o, nw] of [
    [16, 516, 388],
    [17, 540, 476],
    [18, 564, 484],
  ]) {
    const c = unchangedRun(k);
    const old = exact(OLD, c, o, "8bd k=" + k);
    assert.deepEqual(old.rest, stats(8 * k, k), "k=" + k);
    same(exact(NEW, c, nw, "NEW k=" + k), old, "k=" + k);
  }
});
test("[RED] both ledgers coexist: 17 unchanged U then 17 padding, NEW exact 588 (8bd 732)", () => {
  const c = unchangedRun(17, 17);
  const old = exact(OLD, c, 732, "8bd");
  assert.deepEqual(old.rest, stats(272, 17));
  same(exact(NEW, c, 588, "NEW"), old);
});
test("[RED] ids >= 2^32 in 2^40 domain stay on Set path: 03f exact 276, NEW 260 (8bd 292)", () => {
  const old = exact(OLD, HIGH, 292, "8bd");
  assert.deepEqual(old.paints, [paint(src(0))]);
  assert.deepEqual(old.origins, [[0], [], [0]]);
  assert.deepEqual(old.rest, stats(16, 4, 2));
  same(exact(F03, HIGH, 276, "03f historical"), old);
  // NEW rebased: post-collection Δ16 removed.
  same(exact(NEW, HIGH, 260, "NEW rebased: post-collection Δ16 removed"), old);
});
test("guard: semantic literals (coverage/D/duplicates/alpha/clear/noop/temporal) hold for 8bd and NEW", () => {
  for (const [name, c] of Object.entries(SEM)) {
    const o = exec(OLD, c, 2 ** 20),
      n = exec(NEW, c, 2 ** 20);
    check(o, c, "8bd " + name);
    check(n, c, "NEW " + name);
    same(exec(F03, c, 2 ** 20), o, "03f historical " + name, c.allChanged);
    same(n, o, name);
  }
});
const TRACE = {
  ...SEM,
  U64,
  MIXED,
  FULL,
  COMBINED,
  COEXIST: unchangedRun(17, 17),
  K17: unchangedRun(17),
  HIGH,
};
test("guard: caller [[Get]] order/count and results equal 8bd on normal inputs", () => {
  for (const [name, c] of Object.entries(TRACE)) {
    const lo = [],
      ln = [];
    const o = exec(OLD, c, 2 ** 20, { log: lo }),
      n = exec(NEW, c, 2 ** 20, { log: ln });
    same(exec(F03, c, 2 ** 20), o, "03f historical " + name, c.allChanged);
    same(n, o, name);
    assert.deepEqual(ln, lo, name + " trace");
  }
});
test("guard: all-changed U keep exact 8bd peak at L and L-1", () => {
  let seen = 0;
  for (const [name, c] of Object.entries(SEM)) {
    if (!c.allChanged) continue;
    seen++;
    const peak = exec(OLD, c, 2 ** 20).peakBytes;
    for (const L of [peak, peak - 1]) same(exec(F03, c, L), exec(OLD, c, L), `${name} ${L}`, true);
  }
  assert.equal(seen, 3);
});
test("guard: NEW all-changed post-collection boundaries preserve frozen 03f meaning and nonincreasing peak", () => {
  let seen = 0;
  for (const [name, c] of Object.entries(SEM)) {
    if (!c.allChanged) continue;
    seen++;
    const historical = exec(F03, c, 2 ** 20);
    assert.equal(historical.ok, true, name + " historical success premise");
    const L = historical.peakBytes;
    same(exec(NEW, c, L), exec(F03, c, L), name + " at historical L");
    const lower = exec(NEW, c, L - 1);
    if (!lower.ok)
      assert.deepEqual(
        lower,
        LIM,
        name + " below historical L must remain LIMIT or preserve result",
      );
    else same(lower, historical, name + " newly accepted historical L-1");
  }
  assert.equal(seen, 3);
});
test("guard: peak sweep 0..1800, 8bd success/ERROR preserved, 8bd LIMIT may change", () => {
  const cases = { ...SEM, U64, MIXED, COMBINED, K17: unchangedRun(17) };
  for (const [name, c] of Object.entries(cases))
    for (let L = 0; L <= 1800; L++) {
      const o = exec(OLD, c, L),
        n = exec(NEW, c, L);
      if (o.ok || o.message === ERROR) same(n, o, `${name} ${L}`);
      else assert.ok(n.ok || n.message === LIMIT || n.message === ERROR, `${name} ${L}`);
    }
});
test("guard: finish lease after unchanged-U + padding push identical (retain/release 3944, peak 4228)", () => {
  for (const mismatch of [false, true]) {
    const out = [OLD, NEW].map((f) => {
      const log = [];
      const finishAccounting = {
        retainBytes(n) {
          log.push(["retain", n]);
        },
        releaseBytes(n) {
          log.push(["release", n]);
        },
      };
      const frame = new Array(4096).fill(255);
      if (mismatch) frame[4095] = 0;
      return { r: exec(f, COMBINED, 284, { finishAccounting, frame }), log };
    });
    assert.deepEqual(out[1], out[0], "mismatch=" + mismatch);
    assert.deepEqual(out[0].log, [
      ["retain", 3944],
      ["release", 3944],
    ]);
    if (mismatch) assert.deepEqual(out[0].r, { ok: false, message: ERROR });
    else {
      assert.equal(out[0].r.peakBytes, 4228);
      assert.equal(out[0].r.finalFrameVerified, true);
    }
  }
});

// Getter-backed white bytes for poison tests; geometry stays own data.
function hooked(w, onByte, onProp) {
  const wrap = (tag) => {
    const o = { length: w * 4 };
    for (let i = 0; i < w * 4; i++)
      Object.defineProperty(o, i, {
        get() {
          onByte(tag, i);
          return 255;
        },
      });
    return o;
  };
  const b = wrap("b"),
    t = { x: 0, y: 0, width: w, height: 1 };
  if (onProp)
    Object.defineProperty(t, "beforeRGBA", {
      enumerable: true,
      get() {
        onProp();
        return b;
      },
    });
  else t.beforeRGBA = b;
  t.afterRGBA = wrap("a");
  return t;
}
// Test-only intrinsic sentinel: after poison, count Uint8Array construction, Set/Map insertion and caller
// byte reads until the outer push returns. resident is internal; these are its only public consequences.
function poisonRun(f, c, mode) {
  const late = { reads: 0, u8: 0, add: 0, set: 0 };
  let armed = false,
    fired = false,
    push = "ok",
    finish = "ok";
  const s = f({ width: 64, height: 1, initialPixel: WH, manifest: T0, limits: lim(2 ** 20) });
  const poison = () => {
    if (fired) return;
    fired = true;
    if (mode === "dispose") s.dispose();
    else {
      try {
        s.push(pkt(src(0), [], []));
      } catch {}
    }
    armed = true;
  };
  const t = hooked(
    c.w,
    (tag, i) => {
      if (armed) late.reads++;
      else if (c.at === "byte" && tag === "b" && i === 0) poison();
    },
    c.at === "prop" ? poison : undefined,
  );
  const U8 = globalThis.Uint8Array,
    add = Set.prototype.add,
    set = Map.prototype.set;
  globalThis.Uint8Array = class extends U8 {
    constructor(...args) {
      if (armed) late.u8++;
      super(...args);
    }
  };
  Set.prototype.add = function (v) {
    if (armed) late.add++;
    return Reflect.apply(add, this, [v]);
  };
  Map.prototype.set = function (k, v) {
    if (armed) late.set++;
    return Reflect.apply(set, this, [k, v]);
  };
  try {
    s.push(pkt(src(0), c.support, [t], { clipped: [] }));
  } catch (e) {
    push = e.message;
  } finally {
    globalThis.Uint8Array = U8;
    Set.prototype.add = add;
    Map.prototype.set = set;
  }
  try {
    s.finish();
  } catch (e) {
    finish = e.message;
  }
  return { fired, push, finish, late };
}
const N1 = {
  paddingMigration: {
    support: [],
    w: 4,
    at: "byte",
    reads: 7,
    old: { reads: 31, u8: 1, add: 1, set: 0 },
  },
  unchangedURefund: {
    support: [0],
    w: 2,
    at: "byte",
    reads: 7,
    old: { reads: 15, u8: 0, add: 1, set: 1 },
  },
  reserveGuard: {
    support: [0],
    w: 2,
    at: "prop",
    reads: 0,
    old: { reads: 16, u8: 0, add: 1, set: 1 },
  },
};
for (const [name, c] of Object.entries(N1))
  test(`[RED] N1 ${name}: after dispose or swallowed nested failure, no allocation/storage/refund/later reads`, () => {
    for (const mode of ["dispose", "nested"]) {
      assert.deepEqual(
        poisonRun(OLD, c, mode),
        { fired: true, push: ERROR, finish: ERROR, late: c.old },
        `8bd premise ${mode}`,
      );
      assert.deepEqual(
        poisonRun(NEW, c, mode),
        {
          fired: true,
          push: ERROR,
          finish: ERROR,
          late: { reads: c.reads, u8: 0, add: 0, set: 0 },
        },
        mode,
      );
    }
  });
