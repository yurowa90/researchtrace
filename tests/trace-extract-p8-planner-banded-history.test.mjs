// 숫자 후보 선정 전용. native/source 권한, 렌더러/CTM/RGBA witness 증명이 아니다.
// [RED]: 현재 원본은 charge(area*13)에서 PDF_RASTER_LIMIT로 실패해야 한다. 나머지는 현행 유지 가드.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { planTextCompositions } from "../lib/trace/record-extract/text-composition-plan.ts";

const ERROR = "PDF_TEXT_COMPOSITION_NOT_VERIFIED";
const LIMIT = "PDF_RASTER_LIMIT";
const BIG = 128 * 2 ** 20;
const SMALL = 2 ** 20;
const FIELDS = ["support", "clipped", "opaqueOverwritePixels", "fullyClearedPixels"];
const state = () => ({
  fontRef: "F",
  fontSize: 10,
  fontMatrix: [0.001, 0, 0, 0.001, 0, 0],
  deviceTextMatrix: [1, 0, 0, -1, 0, 4],
  hscale: 1,
  charSpacing: 0,
  wordSpacing: 0,
  rise: 0,
  mode: 0,
  fillAlpha: 1,
  strokeAlpha: 1,
});
function text(id, ordinal, support, opaque = []) {
  return {
    source: {
      paintId: id,
      operatorOrder: 12,
      callOrdinal: ordinal,
      glyphOrdinal: ordinal,
      kind: "text-fill",
    },
    sourceSlot: {
      rawIndex: ordinal,
      glyphWidth: 100,
      origin: [ordinal, 3],
      advance: [1, 0],
      end: [ordinal + 1, 3],
      tjBefore: [],
      state: state(),
    },
    signature: "same-native-state",
    support: [...support],
    clipped: [...support],
    opaqueOverwritePixels: [...opaque],
    fullyClearedPixels: [],
    boundaryContact: false,
  };
}
function geom(id, support) {
  return {
    source: {
      paintId: id,
      operatorOrder: 2,
      callOrdinal: 0,
      glyphOrdinal: null,
      kind: "geometry-fill",
    },
    signature: "geometry",
    support: [...support],
    clipped: [...support],
    opaqueOverwritePixels: [],
    fullyClearedPixels: [],
    boundaryContact: false,
  };
}
function typedCopy(paints) {
  for (const p of paints) for (const f of FIELDS) p[f] = Uint32Array.from(p[f]);
  return paints;
}
const input = (width, height, paints, peakBytes = BIG, visits = 8_000_000) => ({
  width,
  height,
  policy: "source-faithful",
  paints,
  limits: { peakBytes, visits },
});
const run = (...args) => planTextCompositions(input(...args));
const semantic = (r) => ({
  pairs: r.pairs.map((p) => ({
    earlierPaintId: p.earlierPaintId,
    laterPaintId: p.laterPaintId,
    pixels: [...p.pixels],
  })),
  eligiblePaintIds: [...r.eligiblePaintIds],
});
const NONE = { pairs: [], eligiblePaintIds: [] };
const limitError = (fn) => assert.throws(fn, { message: LIMIT });
const invalidError = (fn) => assert.throws(fn, { message: ERROR });
// 행 y0..y1-1, 열 xs의 픽셀 id (정렬됨). 독립 리터럴 oracle 생성기.
function strip(width, xs, y0, y1) {
  const out = [];
  for (let y = y0; y < y1; y++) for (const x of xs) out.push(y * width + x);
  return out;
}
const W = 1024,
  H = 1024;
const stripPair = (typed = false) => {
  const p = [text(41, 0, strip(W, [0, 1, 2], 0, H)), text(7, 1, strip(W, [2, 3, 4], 0, H))];
  return typed ? typedCopy(p) : p;
};
const STRIP_EXPECTED = {
  pairs: [{ earlierPaintId: 41, laterPaintId: 7, pixels: strip(W, [2], 0, H) }],
  eligiblePaintIds: [41, 7],
};

for (const typed of [false, true]) {
  test(`[RED] 작은 호출자 peak: 모든 band 경계를 가로지르는 pair 동일 산출 (${typed ? "Uint32" : "plain"})`, () => {
    assert.ok(13 * W * H > SMALL, "premise: dense workspace cannot fit");
    assert.deepEqual(semantic(run(W, H, stripPair(typed))), STRIP_EXPECTED);
    const small = run(W, H, stripPair(typed), SMALL);
    assert.deepEqual(semantic(small), STRIP_EXPECTED);
    assert.ok(small.stats.peakBytes <= SMALL && small.stats.visits <= 8_000_000);
  });
}

test("[RED] 4096x4096: 기본 128MiB에서도 13*area 불가, 필요한 행만 처리", () => {
  const W2 = 4096,
    H2 = 4096;
  assert.ok(13 * W2 * H2 > BIG);
  for (const peak of [BIG, 2 * SMALL]) {
    const paints = [
      text(41, 0, strip(W2, [100, 101, 102], 4000, 4010)),
      text(7, 1, strip(W2, [102, 103, 104], 4000, 4010)),
    ];
    const r = run(W2, H2, paints, peak);
    assert.deepEqual(semantic(r), {
      pairs: [{ earlierPaintId: 41, laterPaintId: 7, pixels: strip(W2, [102], 4000, 4010) }],
      eligiblePaintIds: [41, 7],
    });
    assert.ok(r.stats.peakBytes <= 2 * SMALL, "allocates needed rows, not the caller ceiling");
  }
});

test("[RED] 면적 상한 직하 16384x1953는 작은 peak에서 pair, 16384x1954는 ERROR 유지", () => {
  const W3 = 16384;
  const mk = () => [
    text(41, 0, strip(W3, [0, 1, 2], 1940, 1952)),
    text(7, 1, strip(W3, [2, 3, 4], 1940, 1952)),
  ];
  assert.deepEqual(semantic(run(W3, 1953, mk(), 2 * SMALL)), {
    pairs: [{ earlierPaintId: 41, laterPaintId: 7, pixels: strip(W3, [2], 1940, 1952) }],
    eligiblePaintIds: [41, 7],
  });
  invalidError(() => run(W3, 1954, mk(), 2 * SMALL));
});

test("[RED] banded 의미 표: dense 결과와 독립 리터럴 모두 일치", () => {
  const A = () => text(41, 0, strip(W, [0, 1, 2], 0, H)),
    B = () => text(7, 1, strip(W, [2, 3, 4], 0, H));
  const cases = [
    ["prefix nontext는 backdrop", () => [geom(99, strip(W, [2], 0, H)), A(), B()], STRIP_EXPECTED],
    ["later nontext가 shared 1px", () => [A(), B(), geom(99, [(H - 1) * W + 2])], NONE],
    ["사이 nontext는 인접성 파괴", () => [A(), geom(99, [5]), B()], NONE],
    ["세 번째 text가 shared 1px", () => [A(), B(), text(90, 2, [500 * W + 2])], NONE],
    [
      "shared opaque",
      () => {
        const a = A();
        a.opaqueOverwritePixels = [2];
        return [a, B()];
      },
      NONE,
    ],
    [
      "private opaque 허용",
      () => {
        const a = A();
        a.opaqueOverwritePixels = [0];
        return [a, B()];
      },
      STRIP_EXPECTED,
    ],
    [
      "chain 중간 private 없음 전파",
      () => [A(), text(7, 1, strip(W, [2, 4], 0, H)), text(90, 2, strip(W, [4, 5, 6], 0, H))],
      NONE,
    ],
    [
      "glyphOrdinal 비연속",
      () => {
        const b = B();
        b.source.glyphOrdinal = 3;
        return [A(), b];
      },
      NONE,
    ],
  ];
  for (const [name, mk, expected] of cases) {
    assert.deepEqual(semantic(run(W, H, mk())), expected, `dense ${name}`);
    assert.deepEqual(semantic(run(W, H, mk(), SMALL)), expected, `banded ${name}`);
  }
});

test("[RED] band 재사용 시 이전 band history가 같은 local index로 새지 않음", () => {
  const W4 = 64,
    H4 = 256,
    half = 128;
  const mk = () => [
    text(1, 0, strip(W4, [1, 2], 0, half)),
    text(2, 1, strip(W4, [2, 3], 0, half)),
    geom(3, [H4 * W4 - 1]),
    text(4, 10, strip(W4, [1, 2], half, H4)),
    text(5, 11, strip(W4, [2, 3], half, H4)),
  ];
  const expected = {
    pairs: [
      { earlierPaintId: 1, laterPaintId: 2, pixels: strip(W4, [2], 0, half) },
      { earlierPaintId: 4, laterPaintId: 5, pixels: strip(W4, [2], half, H4) },
    ],
    eligiblePaintIds: [1, 2, 4, 5],
  };
  assert.ok(13 * W4 * H4 > 200_000);
  assert.deepEqual(semantic(run(W4, H4, mk())), expected);
  for (const peak of [100_000, 150_000, 200_000])
    assert.deepEqual(semantic(run(W4, H4, mk(), peak)), expected, `peak ${peak}`);
});

function lcg(seed) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}
function randomCase(seed, width, height) {
  const rnd = lcg(seed),
    paints = [];
  let k = 0,
    id = 1;
  const base = Math.floor(rnd() * (height - 56)),
    count = 3 + Math.floor(rnd() * 6);
  for (let j = 0; j < count; j++) {
    const y0 = base + Math.floor(rnd() * 4),
      y1 = y0 + 8 + Math.floor(rnd() * 40);
    if (rnd() < 0.25) {
      const x = Math.floor(rnd() * (width - 2));
      paints.push(
        geom(
          id++,
          strip(width, [x, x + 1], y0, y1).filter(() => rnd() < 0.7),
        ),
      );
    } else {
      const cx = 2 * k + (rnd() < 0.15 ? 1 : 0);
      const xs = rnd() < 0.2 ? [cx, cx + 1, cx + 2, cx + 3] : [cx, cx + 1, cx + 2];
      const support = strip(width, xs, y0, y1).filter(() => rnd() < 0.8);
      paints.push(
        text(
          id++,
          k++,
          support,
          support.filter(() => rnd() < 0.05),
        ),
      );
    }
  }
  return paints;
}
test("[RED] seeded dense-ref 차등: banded pairs/eligiblePaintIds == dense", () => {
  const W5 = 256,
    H5 = 128;
  assert.ok(13 * W5 * H5 > 300_000);
  let nonEmpty = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const dense = semantic(run(W5, H5, randomCase(seed, W5, H5)));
    if (dense.pairs.length) nonEmpty++;
    for (const peak of [160_000, 200_000, 300_000])
      for (const typed of [false, true]) {
        const paints = randomCase(seed, W5, H5);
        assert.deepEqual(
          semantic(run(W5, H5, typed ? typedCopy(paints) : paints, peak)),
          dense,
          `seed ${seed} peak ${peak}`,
        );
      }
  }
  assert.ok(nonEmpty >= 10, "semantic oracle must not be vacuous");
});

test("작은 peak에서도 검증 오류가 LIMIT보다 먼저 (현행 유지 가드)", () => {
  let reads = 0;
  const getter = () => {
    reads++;
    throw Error("CALLER_GETTER_EXECUTED");
  };
  const mutations = [
    (p) => {
      p[1].support.push(W * H);
      p[1].clipped.push(W * H);
    },
    (p) => {
      p[1].support.push(0);
    },
    (p) => {
      p[1].clipped = [...p[1].clipped, W * H - 1];
    },
    (p) => {
      p[0].opaqueOverwritePixels = [3];
    },
    (p) => {
      p[0].support = new Int32Array(p[0].support);
    },
    (p) => {
      p[0].support = new (class extends Uint32Array {})(p[0].support);
    },
    (p) => {
      Object.defineProperty(p[1].support, p[1].support.length - 1, { get: getter });
    },
    (p) => {
      Object.defineProperty(p[1], "clipped", { get: getter });
    },
  ];
  for (const mutate of mutations) {
    const paints = stripPair();
    mutate(paints);
    invalidError(() => run(W, H, paints, SMALL));
  }
  assert.equal(reads, 0);
});

test("[RED] banded에서도 descriptor-only: get/ownKeys/has trap 미호출", () => {
  const trap = () => {
    throw Error("CALLER_TRAP_EXECUTED");
  };
  const watch = (o) => new Proxy(o, { get: trap, ownKeys: trap, has: trap });
  const paints = stripPair().map((p) => {
    for (const f of FIELDS) p[f] = watch(p[f]);
    p.source = watch(p.source);
    return watch(p);
  });
  assert.deepEqual(semantic(run(W, H, paints, SMALL)), STRIP_EXPECTED);
});

test("[RED] banded visits 정확 경계: 보고값 통과, 1 작으면 LIMIT", () => {
  const base = run(W, H, stripPair(), SMALL);
  assert.deepEqual(run(W, H, stripPair(), SMALL, base.stats.visits), base);
  limitError(() => run(W, H, stripPair(), SMALL, base.stats.visits - 1));
});

test("[RED] banded 최소 peak: 단조 성공, 최소 P*는 자기 보고 peak와 같고 P*-1은 LIMIT", () => {
  const attempt = (peak) => {
    try {
      return run(W, H, stripPair(), peak);
    } catch (e) {
      if (e.message !== LIMIT) throw e;
      return null;
    }
  };
  assert.ok(attempt(SMALL));
  let lo = 1,
    hi = SMALL;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (attempt(mid)) hi = mid;
    else lo = mid + 1;
  }
  const minimal = attempt(hi);
  assert.equal(minimal.stats.peakBytes, hi);
  assert.equal(attempt(hi - 1), null);
  for (const peak of [hi + 1, hi + 15 * W, Math.floor((hi + SMALL) / 2), SMALL])
    assert.deepEqual(semantic(attempt(peak)), STRIP_EXPECTED);
});

test("dense 경로 불변: 결과·stats 동일, 기존 비단조 창(peak-1 LIMIT) 고정 (현행 유지 가드)", () => {
  const W6 = 64,
    H6 = 64;
  const mk = () => [
    text(41, 0, strip(W6, [0, 1, 2], 0, 8)),
    text(7, 1, strip(W6, [2, 3, 4], 0, 8)),
  ];
  const big = run(W6, H6, mk());
  assert.deepEqual(run(W6, H6, mk(), big.stats.peakBytes), big);
  limitError(() => run(W6, H6, mk(), big.stats.peakBytes - 1));
});

test("zero/후보없음/한 행 불가/상한 초과 (현행 유지 가드) + 한 행 가능 시 성공 [RED]", () => {
  for (const [peak, visits] of [
    [0, 8_000_000],
    [BIG, 0],
  ]) {
    let reads = 0;
    const paints = stripPair();
    Object.defineProperty(paints[0].support, 0, {
      get() {
        reads++;
        return 0;
      },
    });
    limitError(() => run(W, H, paints, peak, visits));
    assert.equal(reads, 0);
  }
  const lone = run(4096, 4096, [text(41, 0, [5])], SMALL);
  assert.deepEqual(semantic(lone), NONE);
  assert.ok(lone.stats.peakBytes < 4096);
  const wide = () => [text(41, 0, [0, 1, 2]), text(7, 1, [2, 3, 4])];
  limitError(() => run(16384, 8, wide(), 150_000));
  assert.deepEqual(semantic(run(16384, 8, wide(), 600_000)), {
    pairs: [{ earlierPaintId: 41, laterPaintId: 7, pixels: [2] }],
    eligiblePaintIds: [41, 7],
  });
  invalidError(() => run(W, H, stripPair(), BIG + 1));
  invalidError(() => run(W, H, stripPair(), SMALL, 8_000_001));
});

// Chief addition: immutable pre-implementation dense outputs, including stats.
test("frozen pre-implementation dense oracle: 200 seeds, outputs and stats unchanged", async () => {
  const bytes = await readFile(
    new URL("./fixtures/record-extract/planner-banded-dense-oracle.json", import.meta.url),
  );
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    "b62014d5018cb6fb8116a2248ac632913e43eddefbed912832266a7e4d5af06b",
  );
  const oracle = JSON.parse(bytes);
  assert.equal(oracle.rows.length, 200);
  assert.equal(oracle.nonEmpty, 16);
  for (const row of oracle.rows)
    assert.deepEqual(
      run(oracle.width, oracle.height, randomCase(row.seed, oracle.width, oracle.height)),
      row.result,
      "original dense seed " + row.seed,
    );
});
