// Public synthetic pretest: push reentry, swallowed nested failure, disposal and finish during push.
// Arithmetic reference only, not renderer evidence. Expected on 704598: all reentry cases RED,
// sequential happy path GREEN. After E1-E6: all GREEN.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createSparsePixelProvenance } from "../lib/trace/record-extract/sparse-pixel-provenance.ts";
const ERROR = "PDF_PIXEL_PROVENANCE_NOT_VERIFIED";
const WH = [255, 255, 255, 255],
  K = [0, 0, 0, 255];
const LIMITS = { readBytes: 10_000, peakBytes: 10_000, memberships: 100, originVisits: 100 };
const src = (id) => ({
  paintId: id,
  operatorOrder: id,
  callOrdinal: 0,
  glyphOrdinal: id,
  kind: "text-fill",
});
const pkt = (id, support, tiles) => ({
  source: src(id),
  support,
  clipped: [...support],
  opaqueOverwritePixels: [],
  fullyClearedPixels: [],
  boundaryContact: false,
  outsidePage: "unknown",
  tiles,
});
const plainTile = (x = 0) => ({
  x,
  y: 0,
  width: 1,
  height: 1,
  beforeRGBA: Uint8ClampedArray.from(WH),
  afterRGBA: Uint8ClampedArray.from(K),
});
function open(width = 4, limits = LIMITS, lease = []) {
  return createSparsePixelProvenance({
    width,
    height: 1,
    initialPixel: WH,
    manifest: [src(0), src(1)],
    limits: { ...limits },
    finishAccounting: {
      retainBytes: (n) => void lease.push(["retain", n]),
      releaseBytes: (n) => void lease.push(["release", n]),
    },
  });
}
const pushAny = (session, packet) => session.push(packet);
function attempt(run) {
  try {
    run();
    return "ok";
  } catch (error) {
    return error.message;
  }
}
// Records every caller-visible read of a packet, including descriptor and key probes.
function counted(packet, reads) {
  return new Proxy(packet, {
    get(target, key, receiver) {
      reads.push(key);
      return Reflect.get(target, key, receiver);
    },
    getOwnPropertyDescriptor(target, key) {
      reads.push(key);
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
    has(target, key) {
      reads.push(key);
      return Reflect.has(target, key);
    },
    ownKeys(target) {
      reads.push("ownKeys");
      return Reflect.ownKeys(target);
    },
  });
}
// Fires once from the first before-byte read; valid bytes either way.
function byteTile(hook) {
  let fired = false;
  const beforeRGBA = {
    length: 4,
    get 0() {
      if (!fired) {
        fired = true;
        hook();
      }
      return 255;
    },
    1: 255,
    2: 255,
    3: 255,
  };
  return { ...plainTile(), beforeRGBA };
}
// Fires once on x through [[Get]] (704598) or getOwnPropertyDescriptor (snapshot design).
function geometryTile(hook) {
  let fired = false;
  const fire = (key) => {
    if (!fired && key === "x") {
      fired = true;
      hook();
    }
  };
  return new Proxy(plainTile(), {
    get(target, key, receiver) {
      fire(key);
      return Reflect.get(target, key, receiver);
    },
    getOwnPropertyDescriptor(target, key) {
      fire(key);
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
}
const swallowedPush = (session, reads, nested) => () =>
  void nested.push(attempt(() => pushAny(session, counted(pkt(0, [], []), reads))));
for (const [name, make] of [
  ["geometry", geometryTile],
  ["byte", byteTile],
])
  test(`nested push from ${name} callout is refused before reads and poisons the outer push`, () => {
    const session = open();
    const reads = [],
      nested = [];
    const tile = make(swallowedPush(session, reads, nested));
    assert.equal(
      attempt(() => pushAny(session, pkt(0, [0], [tile]))),
      ERROR,
    );
    assert.deepEqual(nested, [ERROR]);
    assert.deepEqual(reads, []);
    assert.equal(
      attempt(() => pushAny(session, pkt(1, [], []))),
      ERROR,
    );
    assert.equal(
      attempt(() => session.finish()),
      ERROR,
    );
  });
test("nested push from a membership index getter is refused", () => {
  const session = open();
  const reads = [],
    nested = [];
  const nestedPush = swallowedPush(session, reads, nested);
  const support = [];
  let fired = false;
  Object.defineProperty(support, 0, {
    enumerable: true,
    configurable: true,
    get() {
      if (!fired) {
        fired = true;
        nestedPush();
      }
      return 0;
    },
  });
  const packet = { ...pkt(0, [], [plainTile()]), support, clipped: [0] };
  assert.equal(
    attempt(() => pushAny(session, packet)),
    ERROR,
  );
  assert.deepEqual(nested, [ERROR]);
  assert.deepEqual(reads, []);
  assert.equal(
    attempt(() => session.finish()),
    ERROR,
  );
});
test("second swallowed nested push in one callout is still refused before reads", () => {
  const session = open();
  const reads = [],
    nested = [];
  const nestedPush = swallowedPush(session, reads, nested);
  const tile = byteTile(() => {
    nestedPush();
    nestedPush();
  });
  assert.equal(
    attempt(() => pushAny(session, pkt(0, [0], [tile]))),
    ERROR,
  );
  assert.deepEqual(nested, [ERROR, ERROR]);
  assert.deepEqual(reads, []);
  assert.equal(
    attempt(() => session.finish()),
    ERROR,
  );
});
test("dispose during an active push fails that push, not only finish", () => {
  const session = open();
  const tile = byteTile(() => session.dispose());
  assert.equal(
    attempt(() => pushAny(session, pkt(0, [0], [tile]))),
    ERROR,
  );
  assert.equal(
    attempt(() => session.finish()),
    ERROR,
  );
});
test("finish during an active push exposes no result and fails the push", () => {
  const session = open();
  const nested = [];
  const tile = byteTile(() => void nested.push(attempt(() => session.finish())));
  assert.equal(
    attempt(() => pushAny(session, pkt(0, [0], [tile]))),
    ERROR,
  );
  assert.deepEqual(nested, [ERROR]);
  assert.equal(
    attempt(() => session.finish()),
    ERROR,
  );
});
test("limit after a swallowed nested failure reports the stable refusal", () => {
  const session = open(4, { ...LIMITS, readBytes: 8 });
  const reads = [],
    nested = [];
  const tile = byteTile(swallowedPush(session, reads, nested));
  assert.equal(
    attempt(() => pushAny(session, pkt(0, [0, 1], [tile, plainTile(1)]))),
    ERROR,
  );
  assert.deepEqual(nested, [ERROR]);
  assert.deepEqual(reads, []);
});
test("sequential happy path is unchanged", () => {
  const lease = [];
  const session = open(64, { ...LIMITS, peakBytes: 400 }, lease);
  pushAny(session, pkt(0, [], []));
  pushAny(session, pkt(1, [0], [plainTile()]));
  const frame = new Uint8ClampedArray(64 * 4).fill(255);
  frame.set(K, 0);
  const result = session.finish({ finalRGBA: frame });
  assert.deepEqual(
    result.paints.map((p) => [p.paintId, p.verified]),
    [
      [0, false],
      [1, true],
    ],
  );
  assert.deepEqual(result.currentOrigins(0), [1]);
  assert.deepEqual(
    { ...result.stats },
    {
      readBytes: 264,
      peakBytes: 572,
      memberships: 2,
      currentOriginMemberships: 1,
      originVisits: 0,
      accounting: "observer-working-buffers",
    },
  );
  assert.deepEqual(lease, [
    ["retain", 172],
    ["release", 172],
  ]);
  session.dispose();
});
