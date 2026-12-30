// tests/trace-extract-p8-sparse-tile-memory.test.mjs — 가상 산술 선테스트, 렌더러 증거 아님
// 실행: node --import ./tests/register.mjs --test tests/trace-extract-p8-sparse-tile-memory.test.mjs
// override: P8_SPARSE_FROZEN_MODULE=<frozen 원본 절대경로>; 경로를 코드에 박지 않음, SHA 고정, fallback 없음
// [RED] = root(NEW가 아직 원본)에서 실패해야 함. guard = root와 구현 후 모두 통과해야 함.
import test from "node:test";
import assert from "node:assert/strict";
import { isAbsolute } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const frozen =
  process.env.P8_SPARSE_FROZEN_MODULE ??
  fileURLToPath(
    new URL("./fixtures/record-extract/sparse-provenance-before-tile-memory.ts", import.meta.url),
  );
assert.ok(isAbsolute(frozen), "frozen 원본 절대경로 필요");
assert.equal(
  createHash("sha256")
    .update(await readFile(frozen))
    .digest("hex"),
  "704598a6f6d1bb276aeafc942398d252a51d42d0da9e7bdabd8b1e812c4d13d6",
  "frozen original source SHA",
);
const NEW = (
  await import(
    new URL("../lib/trace/record-extract/sparse-pixel-provenance.ts", import.meta.url).href
  )
).createSparsePixelProvenance;
const OLD = (await import(pathToFileURL(frozen).href)).createSparsePixelProvenance;
// Post-collection historical literals remain executed against immutable 03f.
const frozen03URL = new URL(
  "./fixtures/record-extract/sparse-provenance-before-post-collection.ts",
  import.meta.url,
);
assert.equal(
  createHash("sha256")
    .update(await readFile(frozen03URL))
    .digest("hex"),
  "03f62c9da795e0b9409d1f2e67a52a43070049aaf9b2b08b4c24866bd514eebc",
  "frozen 03f source SHA",
);
const F03 = (await import(frozen03URL.href)).createSparsePixelProvenance;
assert.equal(typeof F03, "function");
assert.notEqual(F03, NEW, "historical and live modules must remain distinct");
assert.notEqual(F03, OLD, "03f and 704 historical modules must remain distinct");
assert.notEqual(NEW, OLD, "override가 NEW 자신을 가리키면 차등이 무의미");

const ERROR = "PDF_PIXEL_PROVENANCE_NOT_VERIFIED",
  LIMIT = "PDF_RASTER_LIMIT";
const WH = [255, 255, 255, 255],
  K = [0, 0, 0, 255];
const GEOMETRY = ["x", "y", "width", "height"];
const src = (id, kind = "text-fill") => ({
  paintId: id,
  operatorOrder: id,
  callOrdinal: 0,
  glyphOrdinal: kind.startsWith("text") ? id : null,
  kind,
});
const lim = (peakBytes, over = {}) => ({
  readBytes: 2 ** 30,
  peakBytes,
  memberships: 1e6,
  originVisits: 1e6,
  ...over,
});
const range = (n) => Array.from({ length: n }, (_, i) => i);

// 고정 own-data tile. ink: after가 K인 id, dirty: before가 K(stale)인 id, bad: before 첫 채널 256인 id
function rect({ x, y = 0, w, h = 1, W }, ink = [], { dirty = -1, bad = -1 } = {}) {
  const b = [],
    a = [];
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      const p = (y + r) * W + x + c,
        before = p === dirty ? K : WH;
      b.push(...before);
      a.push(...(ink.includes(p) ? K : before));
      if (p === bad) b[b.length - 4] = 256;
    }
  return {
    x,
    y,
    width: w,
    height: h,
    beforeRGBA: bad >= 0 ? b : new Uint8ClampedArray(b),
    afterRGBA: new Uint8ClampedArray(a),
  };
}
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

function exec(
  factory,
  { width, height = 1, manifest, limits, finishAccounting },
  packets,
  probe,
  finish,
) {
  let s;
  try {
    s = factory({
      width,
      height,
      initialPixel: WH,
      manifest,
      limits,
      ...(finishAccounting ? { finishAccounting } : {}),
    });
    for (const p of packets) s.push(p);
    const r = finish ? finish(s) : s.finish();
    const { peakBytes, ...rest } = r.stats;
    return {
      ok: true,
      peakBytes,
      rest,
      paints: r.paints.map((p) => ({ ...p })),
      origins: probe.map((i) => r.currentOrigins(i)),
    };
  } catch (e) {
    return { ok: false, message: e.message };
  } finally {
    s?.dispose();
  }
}
// 고정 own-data CASES 전용: {...t} 복사는 동적 metadata를 고정해 전제를 없애므로 raw 반례에는 쓰지 않는다.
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
function run(factory, c, peak, { log, limits } = {}) {
  const packets = c
    .packets()
    .map((p) => (log ? { ...p, tiles: p.tiles.map((t) => traced(log, t)) } : p));
  return exec(
    factory,
    { width: c.width, height: c.height, manifest: c.manifest, limits: lim(peak, limits) },
    packets,
    c.probe ?? range(c.width * (c.height ?? 1)),
  );
}
const same = (n, o, name = "") => {
  const { peakBytes: a, ...x } = n,
    { peakBytes: b, ...y } = o;
  assert.deepEqual(x, y, name);
  if (o.ok) assert.ok(a <= b, name + " peak");
};
const geometryGets = (log) => log.filter((e) => GEOMETRY.some((k) => e === "t:" + k));

const T0 = [src(0)],
  st = src(0, "geometry-stroke"),
  S0 = [st],
  gf = src(0, "geometry-fill");
const HI = 2 ** 32 + 5,
  BIG = 2 ** 40;
const row8 = (x, w, ink, o) => rect({ x, w, W: 8 }, ink, o);
const e8 = (packets, manifest = T0) => ({ error: true, width: 8, manifest, packets });
const CASES = {
  heavy: {
    width: 64,
    manifest: T0,
    packets: () => [pkt(src(0), [10], [rect({ x: 0, w: 64, W: 64 }, [10])])],
  },
  migrate: {
    width: 1024,
    manifest: T0,
    packets: () => [pkt(src(0), [], [rect({ x: 0, w: 1024, W: 1024 })])],
  },
  highIds: {
    width: BIG,
    manifest: T0,
    probe: [0, 5, HI],
    packets: () => [
      pkt(
        src(0),
        [0],
        [
          rect({ x: 0, w: 1, W: BIG }, [0]),
          rect({ x: 5, w: 1, W: BIG }),
          rect({ x: HI, w: 1, W: BIG }),
        ],
      ),
    ],
  },
  split: {
    width: 8,
    manifest: T0,
    packets: () => [pkt(src(0), [3], [row8(0, 4, [3]), row8(4, 4)])],
  },
  reversed: {
    width: 8,
    manifest: T0,
    packets: () => [pkt(src(0), [3], [row8(4, 4), row8(0, 4, [3])])],
  },
  rect2d: {
    width: 4,
    height: 2,
    manifest: T0,
    packets: () => [pkt(src(0), [2, 6], [rect({ x: 1, w: 2, h: 2, W: 4 }, [2, 6])])],
  },
  strokeD: {
    width: 8,
    manifest: S0,
    packets: () => [pkt(st, [3], [row8(0, 8, [3, 6])], { actualBackdropChanges: [3, 6] })],
  },
  fillNoop: { width: 8, manifest: [gf], packets: () => [pkt(gf, [3], [row8(0, 8)])] },
  textThenFill: {
    width: 8,
    manifest: [src(0), src(1, "geometry-fill")],
    packets: () => [
      pkt(src(0), [3], [row8(0, 8, [3])]),
      pkt(src(1, "geometry-fill"), [3, 4], [row8(0, 8, [], { dirty: 3 })]),
    ],
  },
  overlapPadding: e8(() => [pkt(src(0), [3], [row8(0, 5, [3]), row8(4, 4)])]),
  duplicatePadding: e8(() => [pkt(src(0), [3], [row8(0, 4, [3]), row8(0, 1)])]),
  duplicateSupport: e8(() => [pkt(src(0), [3], [row8(0, 4, [3]), row8(3, 1, [3])])]),
  changedPadding: e8(() => [pkt(src(0), [3], [row8(0, 8, [3, 6])])]),
  paddingContinuity: e8(() => [pkt(src(0), [3], [row8(0, 8, [3], { dirty: 6 })])]),
  lastPaddingByte: e8(() => [pkt(src(0), [3], [row8(0, 4, [3]), row8(4, 4, [], { bad: 7 })])]),
  lastPaddingStale: e8(() => [pkt(src(0), [3], [row8(0, 4, [3]), row8(4, 4, [], { dirty: 7 })])]),
  uncovered: e8(() => [pkt(src(0), [3], [row8(4, 4)])]),
  strokeMissingD: e8(
    () => [pkt(st, [3], [row8(0, 8, [3, 6])], { actualBackdropChanges: [3] })],
    S0,
  ),
  strokeExtraD: e8(() => [pkt(st, [3], [row8(0, 8, [3])], { actualBackdropChanges: [3, 5] })], S0),
  strokeUncoveredD: e8(
    () => [pkt(st, [3], [row8(0, 4, [3])], { actualBackdropChanges: [3, 6] })],
    S0,
  ),
  negativeX: e8(() => [pkt(src(0), [0], [{ ...row8(0, 1, [0]), x: -1 }])]),
  nanWidth: e8(() => [pkt(src(0), [0], [{ ...row8(0, 1, [0]), width: NaN }])]),
  outOfRange: e8(() => [pkt(src(0), [], [row8(6, 4)])]),
  zeroHeight: e8(() => [pkt(src(0), [0], [{ ...row8(0, 1, [0]), height: 0 }])]),
};

test("[RED] padding-heavy 64px: 03f exact236/235 LIMIT, NEW228/227 LIMIT, 원본1236 필요", () => {
  const c = CASES.heavy;
  assert.deepEqual(run(OLD, c, 1235), { ok: false, message: LIMIT }, "premise");
  const old = run(OLD, c, 1236);
  assert.equal(old.peakBytes, 1236);
  // 68+8+8, p0 Set 8, p1에서 이관 +B(8) 후 -8, U 16 -> 108, +8 +64 +56 = 236
  const historical = run(F03, c, 236);
  assert.equal(historical.ok, true, "03f historical success");
  assert.equal(historical.peakBytes, 236, "03f historical exact peak");
  same(historical, old);
  assert.deepEqual(run(F03, c, 235), { ok: false, message: LIMIT }, "03f historical L-1");
  // NEW rebased: post-collection clipped Set Δ8 removed.
  const n = run(NEW, c, 228);
  assert.equal(n.ok, true);
  assert.equal(n.peakBytes, 228);
  same(n, old);
  assert.deepEqual(run(NEW, c, 227), { ok: false, message: LIMIT });
});
test("[RED] bitset 1회 이관 선청구: 1024px 순수 padding, 신규 exact 324(323 LIMIT), 원본 16516", () => {
  const c = CASES.migrate;
  assert.deepEqual(run(OLD, c, 16515), { ok: false, message: LIMIT }, "premise");
  const old = run(OLD, c, 16516);
  assert.equal(old.peakBytes, 16516);
  // 68 + 8*16(Pm) + B(128) = 324, 이관 후 68+128, +64 = 260
  const n = run(NEW, c, 324);
  assert.equal(n.ok, true);
  assert.equal(n.peakBytes, 324);
  same(n, old);
  assert.deepEqual(run(NEW, c, 323), { ok: false, message: LIMIT });
});
test("[RED] count 2^40·id>=2^32: 거대 bitset 없이 Set 경로, 03f exact244/243 LIMIT, NEW236/235 LIMIT, 원본260", () => {
  const c = CASES.highIds;
  const old = run(OLD, c, 260);
  assert.equal(old.peakBytes, 260);
  assert.deepEqual(run(OLD, c, 259), { ok: false, message: LIMIT }, "premise");
  const historical = run(F03, c, 244);
  assert.equal(historical.ok, true, "03f historical success");
  assert.equal(historical.peakBytes, 244, "03f historical exact peak");
  same(historical, old);
  assert.deepEqual(run(F03, c, 243), { ok: false, message: LIMIT }, "03f historical L-1");
  // NEW rebased: post-collection clipped Set Δ8 removed.
  const n = run(NEW, c, 236);
  assert.equal(n.ok, true);
  assert.equal(n.peakBytes, 236);
  same(n, old);
  assert.deepEqual(run(NEW, c, 235), { ok: false, message: LIMIT });
  const dup = {
    ...c,
    packets: () => [
      pkt(
        src(0),
        [0],
        [
          rect({ x: 0, w: 1, W: BIG }, [0]),
          rect({ x: HI, w: 1, W: BIG }),
          rect({ x: HI, w: 1, W: BIG }),
        ],
      ),
    ],
  };
  for (const f of [OLD, NEW]) assert.deepEqual(run(f, dup, 2 ** 20), { ok: false, message: ERROR });
});
test("guard: 고정 own-data 입력의 결과와 byte read trace는 원본과 같음(geometry [[Get]]만 제외)", () => {
  for (const [name, c] of Object.entries(CASES)) {
    const lo = [],
      ln = [];
    const o = run(OLD, c, 2 ** 20, { log: lo }),
      n = run(NEW, c, 2 ** 20, { log: ln });
    assert.equal(o.ok, !c.error, name);
    if (!o.ok) assert.equal(o.message, ERROR, name);
    same(n, o, name);
    const strip = (log) => log.filter((e) => !GEOMETRY.some((k) => e === "t:" + k));
    assert.deepEqual(strip(ln), strip(lo), name + " trace");
  }
});
test("[RED] 신규는 tile geometry를 [[Get]]으로 읽지 않음(1회 descriptor snapshot)", () => {
  for (const [name, c] of Object.entries(CASES)) {
    const lo = [],
      ln = [];
    run(OLD, c, 2 ** 20, { log: lo });
    run(NEW, c, 2 ** 20, { log: ln });
    assert.ok(geometryGets(lo).length > 0, name + " premise");
    assert.deepEqual(geometryGets(ln), [], name);
  }
});
test("guard: peak sweep - 원본 성공/ERROR는 신규 동일, 원본 LIMIT만 변화 허용", () => {
  for (const [name, c] of Object.entries(CASES))
    for (let L = 0; L <= 1300; L++) {
      const o = run(OLD, c, L),
        n = run(NEW, c, L);
      if (o.ok || o.message === ERROR) same(n, o, name + " " + L);
      else assert.ok(n.ok || n.message === LIMIT || n.message === ERROR, name + " " + L);
    }
});
test("guard: readBytes exact 8A 성공, 8A-1 LIMIT(원본과 같음)", () => {
  for (const f of [OLD, NEW]) {
    assert.equal(run(f, CASES.heavy, 2 ** 20, { limits: { readBytes: 512 } }).rest.readBytes, 512);
    assert.deepEqual(run(f, CASES.heavy, 2 ** 20, { limits: { readBytes: 511 } }), {
      ok: false,
      message: LIMIT,
    });
  }
});
test("[RED] raw accessor·상속 geometry: 신규는 getter 0회 ERROR, 원본은 공개 반례대로 미청구 pixel을 처리", () => {
  const pixels8 = () => {
    const b = { length: 4 },
      a = { length: 4 };
    for (let i = 0; i < 8; i++) {
      b[i] = 255;
      a[i] = i % 4 === 3 ? 255 : 0;
    }
    return [b, a];
  };
  const variants = {
    widthCounterexample: (calls) => {
      const [b, a] = pixels8();
      return {
        x: 0,
        y: 0,
        height: 1,
        get width() {
          calls.n++;
          return calls.n <= 4 ? 1 : 2;
        },
        beforeRGBA: b,
        afterRGBA: a,
      };
    },
    constantHeightAccessor: (calls) => {
      const t = rect({ x: 0, w: 2, W: 2 }, [0, 1]);
      delete t.height;
      Object.defineProperty(t, "height", {
        enumerable: true,
        get() {
          calls.n++;
          return 1;
        },
      });
      return t;
    },
    inherited: () => {
      const { beforeRGBA, afterRGBA } = rect({ x: 0, w: 2, W: 2 }, [0, 1]);
      return Object.assign(Object.create({ x: 0, y: 0, width: 2, height: 1 }), {
        beforeRGBA,
        afterRGBA,
      });
    },
  };
  const c = { width: 2, manifest: T0, limits: lim(2 ** 20, { readBytes: 1000 }) };
  for (const [name, make] of Object.entries(variants)) {
    const co = { n: 0 },
      cn = { n: 0 };
    const o = exec(OLD, c, [pkt(src(0), [0, 1], [make(co)])], [0, 1]);
    const n = exec(NEW, c, [pkt(src(0), [0, 1], [make(cn)])], [0, 1]);
    assert.equal(o.ok, true, name + " premise: 원본은 수락");
    assert.deepEqual(n, { ok: false, message: ERROR }, name);
    assert.equal(cn.n, 0, name + " getter 호출 0");
  }
  const co = { n: 0 };
  const o = exec(
    OLD,
    { ...c, limits: { readBytes: 1000, peakBytes: 308, memberships: 100, originVisits: 100 } },
    [pkt(src(0), [0, 1], [variants.widthCounterexample(co)])],
    [0, 1],
  );
  assert.equal(o.peakBytes, 308, "premise: declared area 1 청구로 2 pixel 처리");
  assert.equal(o.rest.readBytes, 8);
  assert.deepEqual(o.origins, [[0], [0]]);
  assert.ok(co.n > 4);
});
test("[RED] Proxy tile: geometry는 getOwnPropertyDescriptor 4회뿐, get/has/ownKeys/define/freeze trap 없음", () => {
  const make = (log) =>
    new Proxy(rect({ x: 0, w: 2, W: 2 }, [0]), {
      getOwnPropertyDescriptor(t, k) {
        log.push("d:" + String(k));
        return Reflect.getOwnPropertyDescriptor(t, k);
      },
      get(t, k, r) {
        log.push("g:" + String(k));
        return Reflect.get(t, k, r);
      },
      has(t, k) {
        log.push("h:" + String(k));
        return Reflect.has(t, k);
      },
      ownKeys(t) {
        log.push("k");
        return Reflect.ownKeys(t);
      },
      defineProperty(t, k, d) {
        log.push("dp:" + String(k));
        return Reflect.defineProperty(t, k, d);
      },
      preventExtensions(t) {
        log.push("pe");
        return Reflect.preventExtensions(t);
      },
    });
  const c = { width: 2, manifest: T0, limits: lim(2 ** 20) };
  const lo = [],
    ln = [];
  const o = exec(OLD, c, [pkt(src(0), [0], [make(lo)])], [0, 1]);
  const n = exec(NEW, c, [pkt(src(0), [0], [make(ln)])], [0, 1]);
  assert.equal(o.ok, true);
  assert.ok(lo.includes("g:width"), "premise");
  same(n, o);
  assert.deepEqual(
    ln.filter((e) => !e.startsWith("g:")),
    GEOMETRY.map((k) => "d:" + k),
  );
  assert.deepEqual(
    ln.filter((e) => GEOMETRY.some((k) => e === "g:" + k)),
    [],
  );
});
function growingTile(log, total, inked, grow) {
  const t = { x: 0, y: 0, width: 1, height: 1 };
  const bytes = (tag, value) => {
    const o = { length: 4 };
    for (let i = 0; i < total; i++)
      Object.defineProperty(o, i, {
        get() {
          log.push(tag + i);
          if (tag === "b" && i === 0) grow(t);
          return value(i);
        },
      });
    return o;
  };
  t.beforeRGBA = bytes("b", (i) => WH[i % 4]);
  t.afterRGBA = bytes("a", (i) => (inked(Math.floor(i / 4)) ? K : WH)[i % 4]);
  return t;
}
const FIRST = ["b0", "b1", "b2", "b3", "a0", "a1", "a2", "a3"];
test("[RED] byte getter가 geometry를 키워도 신규 처리량은 snapshot area로 bounded", () => {
  {
    const lo = [],
      ln = [],
      c = { width: 2, manifest: T0, limits: lim(2 ** 20) };
    const mk = (log) =>
      growingTile(
        log,
        8,
        () => true,
        (t) => {
          t.width = 2;
        },
      );
    const o = exec(OLD, c, [pkt(src(0), [0, 1], [mk(lo)])], [0, 1]);
    const n = exec(NEW, c, [pkt(src(0), [0, 1], [mk(ln)])], [0, 1]);
    assert.equal(o.ok, true, "premise: 원본은 미청구 pixel 1 처리");
    assert.equal(o.rest.readBytes, 8);
    assert.equal(lo.length, 16);
    assert.deepEqual(n, { ok: false, message: ERROR });
    assert.deepEqual(ln, FIRST);
  }
  {
    const lo = [],
      ln = [],
      c = { width: 2, height: 2, manifest: T0, limits: lim(2 ** 20) };
    const mk = (log) =>
      growingTile(
        log,
        16,
        (slot) => slot === 0,
        (t) => {
          t.width = 2;
          t.height = 2;
        },
      );
    const o = exec(OLD, c, [pkt(src(0), [0], [mk(lo)])], range(4));
    const n = exec(NEW, c, [pkt(src(0), [0], [mk(ln)])], range(4));
    assert.equal(o.ok, true);
    assert.equal(lo.length, 32, "premise: 원본 4 pixel 처리");
    assert.equal(n.ok, true);
    assert.deepEqual(ln, FIRST);
    same(n, o);
  }
});
test("guard: packet.tiles 사용자 iterator는 1회 열리고 tile마다 1회 yield(prescan 없음)", () => {
  const out = [OLD, NEW].map((f) => {
    let opened = 0,
      yielded = 0;
    const p = CASES.split.packets()[0],
      own = [...p.tiles];
    Object.defineProperty(p.tiles, Symbol.iterator, {
      value: function* () {
        opened++;
        for (const t of own) {
          yielded++;
          yield t;
        }
      },
    });
    return {
      r: exec(f, { width: 8, manifest: T0, limits: lim(2 ** 20) }, [p], range(8)),
      opened,
      yielded,
    };
  });
  assert.equal(out[0].r.ok, true);
  same(out[1].r, out[0].r);
  for (const o of out) assert.deepEqual([o.opened, o.yielded], [1, 2]);
});
test("guard: 실패 push는 stream을 poison, dispose는 기존 result getter를 무효화(원본과 같음)", () => {
  for (const f of [OLD, NEW]) {
    const s = f({ width: 8, height: 1, initialPixel: WH, manifest: T0, limits: lim(2 ** 20) });
    assert.throws(() => s.push(CASES.lastPaddingByte.packets()[0]), { message: ERROR });
    assert.throws(() => s.push(CASES.split.packets()[0]), { message: ERROR });
    assert.throws(() => s.finish(), { message: ERROR });
    s.dispose();
    const t = f({ width: 8, height: 1, initialPixel: WH, manifest: T0, limits: lim(2 ** 20) });
    t.push(CASES.split.packets()[0]);
    const r = t.finish();
    assert.equal(r.paints.length, 1);
    t.dispose();
    assert.throws(() => r.paints, { message: ERROR });
    assert.throws(() => r.currentOrigins(0), { message: ERROR });
  }
});
test("[RED] byte getter 안의 dispose는 현재 push도 거부하고 finish 거부를 유지", () => {
  const out = [OLD, NEW].map((f) => {
    const s = f({ width: 2, height: 1, initialPixel: WH, manifest: T0, limits: lim(2 ** 20) });
    const t = rect({ x: 0, w: 2, W: 2 }, [0]),
      raw = t.beforeRGBA,
      b = { length: 8 };
    for (let i = 0; i < 8; i++)
      Object.defineProperty(b, i, {
        get() {
          if (i === 0) s.dispose();
          return raw[i];
        },
      });
    t.beforeRGBA = b;
    const settle = (fn) => {
      try {
        fn();
        return "ok";
      } catch (e) {
        return e.message;
      }
    };
    return { push: settle(() => s.push(pkt(src(0), [0], [t]))), finish: settle(() => s.finish()) };
  });
  assert.deepEqual(out[0], { push: "ok", finish: ERROR });
  assert.deepEqual(out[1], { push: ERROR, finish: ERROR });
});
test("guard: padding tile push 뒤 finish lease retain/release 양·순서·결과가 원본과 같음", () => {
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
      const frame = new Uint8ClampedArray(256).fill(255);
      if (mismatch) frame[255] = 0;
      const r = exec(
        f,
        { width: 64, manifest: T0, limits: lim(200), finishAccounting },
        [pkt(src(0), [], [rect({ x: 0, w: 4, W: 64 })])],
        [0, 63],
        (s) => s.finish({ finalRGBA: frame }),
      );
      return { r, log };
    });
    assert.deepEqual(out[1], out[0], "mismatch=" + mismatch);
    // resident 132 + frame 256 - cap 200 = 188
    assert.deepEqual(out[0].log, [
      ["retain", 188],
      ["release", 188],
    ]);
    assert.equal(out[0].r.ok, !mismatch);
    if (mismatch) assert.equal(out[0].r.message, ERROR);
  }
});
