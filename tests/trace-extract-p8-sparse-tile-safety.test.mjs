// Public synthetic numeric API tests, not renderer/source authority.
// Run: node --import ./tests/register.mjs --test <this file>
// Optional P8_SPARSE_TEST_MODULE=/absolute/candidate.ts selects an explicit target.
// Optional P8_SPARSE_FROZEN_MODULE=/absolute/frozen.ts must have the fixed SHA.
// Neither explicit path has an import-failure fallback. No scratch prototype.
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";

function targetURL(value, defaultURL) {
  if (value === undefined) return defaultURL;
  assert.ok(isAbsolute(value), "explicit module override must be an absolute file path");
  return pathToFileURL(value);
}
const candidateURL = targetURL(
  process.env.P8_SPARSE_TEST_MODULE,
  new URL("../lib/trace/record-extract/sparse-pixel-provenance.ts", import.meta.url),
);
const frozenURL = targetURL(
  process.env.P8_SPARSE_FROZEN_MODULE,
  new URL("./fixtures/record-extract/sparse-provenance-before-tile-memory.ts", import.meta.url),
);
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const frozenSHA = digest(await readFile(frozenURL));
assert.equal(frozenSHA, "704598a6f6d1bb276aeafc942398d252a51d42d0da9e7bdabd8b1e812c4d13d6");
const candidateSHA = digest(await readFile(candidateURL));
const NEW = (await import(candidateURL.href)).createSparsePixelProvenance;
const OLD = (await import(frozenURL.href)).createSparsePixelProvenance;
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
const ERROR = "PDF_PIXEL_PROVENANCE_NOT_VERIFIED";
const LIMIT = "PDF_RASTER_LIMIT";
const WHITE = [255, 255, 255, 255];
const BLACK = [0, 0, 0, 255];
const GEOMETRY = ["x", "y", "width", "height"];
const src = (paintId) => ({
  paintId,
  operatorOrder: paintId,
  callOrdinal: 0,
  glyphOrdinal: paintId,
  kind: "text-fill",
});
const pkt = (id, support, tiles) => ({
  source: src(id),
  support: [...support],
  clipped: [...support],
  opaqueOverwritePixels: [],
  fullyClearedPixels: [],
  boundaryContact: false,
  outsidePage: "unknown",
  tiles,
});
function open(factory, peakBytes = 1_000_000, count = 1) {
  return factory({
    width: 9,
    height: 1,
    initialPixel: WHITE,
    manifest: Array.from({ length: count }, (_, id) => src(id)),
    limits: { peakBytes, readBytes: 10_000, memberships: 100, originVisits: 100 },
  });
}
function tile(x, width, ink = []) {
  const beforeRGBA = new Uint8ClampedArray(width * 4).fill(255);
  const afterRGBA = beforeRGBA.slice();
  for (const p of ink) {
    assert.ok(p >= x && p < x + width, "fixture ink must be inside the tile");
    afterRGBA.set(BLACK, (p - x) * 4);
  }
  return { x, y: 0, width, height: 1, beforeRGBA, afterRGBA };
}
function capture(result) {
  return {
    paints: result.paints.map((p) => ({ ...p, source: { ...p.source } })),
    origins: Array.from({ length: 9 }, (_, p) => result.currentOrigins(p)),
    stats: { ...result.stats },
  };
}
function run(factory, packet, peak = 1_000_000) {
  const session = open(factory, peak);
  try {
    session.push(packet);
    return capture(session.finish());
  } finally {
    session.dispose();
  }
}
function sameExceptPeak(actual, expected) {
  const { peakBytes: a, ...actualStats } = actual.stats;
  const { peakBytes: b, ...expectedStats } = expected.stats;
  assert.deepEqual({ ...actual, stats: actualStats }, { ...expected, stats: expectedStats });
  assert.ok(a <= b, "candidate logical peak must not exceed the frozen original");
}
function status(fn) {
  try {
    fn();
    return "ok";
  } catch (e) {
    return e.message;
  }
}

test("source provenance for this run", (t) => {
  assert.equal(typeof NEW, "function");
  assert.equal(typeof OLD, "function");
  t.diagnostic(`candidateSHA=${candidateSHA}; frozenSHA=${frozenSHA}`);
});

test("count9 ceil bitset: migration followed by U: 03f exact230/229, NEW222/221 boundary", (t) => {
  const make = () => pkt(0, [8], [tile(0, 9, [8])]);
  const old = run(OLD, make(), 356);
  assert.equal(old.stats.peakBytes, 356, "old=68+16+9*16+8+64+56");
  assert.throws(() => run(OLD, make(), 355), { message: LIMIT });
  // B=ceil(9/8)=2; p0 Set8, p1 migrates, p8 is U16. Final peak:
  // 68+16(list)+2(bits)+16(U)+8(clipped Set)+64(assessment)+56(permanent)=230.
  const historical = run(F03, make(), 230);
  assert.equal(historical.stats.peakBytes, 230, "03f historical exact peak");
  assert.deepEqual(historical.origins[8], [0]);
  assert.equal(historical.paints[0].verified, true);
  assert.equal(historical.stats.readBytes, 72);
  sameExceptPeak(historical, old);
  assert.throws(() => run(F03, make(), 229), { message: LIMIT });
  // NEW rebased: post-collection clipped Set Δ8 removed.
  const actual = run(NEW, make(), 222);
  assert.equal(actual.stats.peakBytes, 222);
  assert.deepEqual(actual.origins[8], [0]);
  assert.equal(actual.paints[0].verified, true);
  assert.equal(actual.stats.readBytes, 72);
  sameExceptPeak(actual, old);
  assert.throws(() => run(NEW, make(), 221), { message: LIMIT });
  t.diagnostic("CAPABILITY RED on704598; unchanged limits, manual old/new accounting");
});

test("count9 padding threshold: one before, two at migration, three after", async (t) => {
  for (const [pixels, oldPeak, newPeak] of [
    [1, 148, 140],
    [2, 164, 134],
    [3, 180, 134],
  ]) {
    await t.test(`${pixels} padding pixels`, () => {
      const make = () => pkt(0, [], [tile(0, pixels)]);
      const old = run(OLD, make(), oldPeak);
      assert.equal(old.stats.peakBytes, oldPeak);
      assert.throws(() => run(OLD, make(), oldPeak - 1), { message: LIMIT });
      // For one pixel:68+8+64=140. At2+, migration transient68+8+2=78,
      // then the final peak is68+2+64=134. Declining peak is intentional.
      const actual = run(NEW, make(), newPeak);
      assert.equal(actual.stats.peakBytes, newPeak);
      assert.equal(actual.stats.readBytes, pixels * 8);
      assert.equal(actual.paints[0].verified, false);
      assert.deepEqual(
        actual.origins,
        Array.from({ length: 9 }, () => []),
      );
      sameExceptPeak(actual, old);
      assert.throws(() => run(NEW, make(), newPeak - 1), { message: LIMIT });
    });
  }
});

test("after migration duplicate padding and later U reject before duplicate byte reads", async (t) => {
  for (const duplicate of [0, 1, 8]) {
    await t.test(`duplicate global pixel ${duplicate}`, () => {
      for (const factory of [OLD, NEW]) {
        let byteReads = 0;
        const bytes = { length: 4 };
        for (let i = 0; i < 4; i++)
          Object.defineProperty(bytes, i, {
            get() {
              byteReads++;
              return 255;
            },
          });
        const duplicateTile = {
          x: duplicate,
          y: 0,
          width: 1,
          height: 1,
          beforeRGBA: bytes,
          afterRGBA: bytes,
        };
        const session = open(factory);
        try {
          assert.throws(() => session.push(pkt(0, [8], [tile(0, 9, [8]), duplicateTile])), {
            message: ERROR,
          });
          assert.equal(byteReads, 0, "duplicate check precedes before/after packed reads");
          assert.throws(() => session.push(pkt(0, [], [])), { message: ERROR });
          assert.throws(() => session.finish(), { message: ERROR });
        } finally {
          session.dispose();
        }
      }
    });
  }
});

test("all four descriptor keys refuse swallowed nested push before packet access", async (t) => {
  for (const key of GEOMETRY) {
    await t.test(key, () => {
      // Frozen original must not call this descriptor-only trap at all.
      const original = open(OLD, 1_000_000, 2);
      const originalKeys = [];
      try {
        const p = new Proxy(tile(0, 1, [0]), {
          getOwnPropertyDescriptor(target, k) {
            originalKeys.push(k);
            return Reflect.getOwnPropertyDescriptor(target, k);
          },
        });
        original.push(pkt(0, [0], [p]));
        assert.deepEqual(originalKeys, []);
        assert.throws(
          () => original.finish(),
          { message: ERROR },
          "manifest1 has not been consumed",
        );
      } finally {
        original.dispose();
      }

      const session = open(NEW, 1_000_000, 2);
      const descriptorKeys = [],
        nested = [],
        reads = [];
      let fired = false;
      const nestedPacket = new Proxy(pkt(0, [], []), {
        get(target, k, receiver) {
          reads.push(["get", k]);
          return Reflect.get(target, k, receiver);
        },
        getOwnPropertyDescriptor(target, k) {
          reads.push(["descriptor", k]);
          return Reflect.getOwnPropertyDescriptor(target, k);
        },
        has(target, k) {
          reads.push(["has", k]);
          return Reflect.has(target, k);
        },
        ownKeys(target) {
          reads.push(["keys"]);
          return Reflect.ownKeys(target);
        },
      });
      const p = new Proxy(tile(0, 1, [0]), {
        getOwnPropertyDescriptor(target, k) {
          descriptorKeys.push(k);
          if (k === key && !fired) {
            fired = true;
            nested.push(status(() => session.push(nestedPacket)));
            nested.push(status(() => session.push(nestedPacket)));
          }
          return Reflect.getOwnPropertyDescriptor(target, k);
        },
      });
      try {
        assert.throws(() => session.push(pkt(0, [0], [p])), { message: ERROR });
        assert.equal(fired, true, "must reach the selected descriptor trap");
        assert.deepEqual(descriptorKeys, GEOMETRY, "one snapshot read of each key; no prescan");
        assert.deepEqual(
          nested,
          [ERROR, ERROR],
          "swallowed nested failure must not clear outer ownership",
        );
        assert.deepEqual(reads, [], "nested packet is refused before any caller read");
        assert.throws(() => session.push(pkt(1, [], [])), { message: ERROR });
        assert.throws(() => session.finish(), { message: ERROR });
      } finally {
        session.dispose();
      }
    });
  }
});

test("descriptor throw preserves open-state error classification and poisons afterwards", async (t) => {
  for (const [thrown, expected] of [
    ["public-descriptor-sentinel", ERROR],
    [LIMIT, LIMIT],
  ]) {
    await t.test(thrown, () => {
      const session = open(NEW);
      const keys = [];
      const p = new Proxy(tile(0, 1, [0]), {
        getOwnPropertyDescriptor(target, key) {
          keys.push(key);
          if (key === "width") throw new Error(thrown);
          return Reflect.getOwnPropertyDescriptor(target, key);
        },
      });
      try {
        assert.throws(() => session.push(pkt(0, [0], [p])), { message: expected });
        assert.deepEqual(keys, ["x", "y", "width"]);
        assert.throws(() => session.push(pkt(0, [], [])), { message: ERROR });
        assert.throws(() => session.finish(), { message: ERROR });
      } finally {
        session.dispose();
      }
    });
  }
});

test("revoked tile Proxy is refused and stream remains poisoned in both versions", () => {
  for (const factory of [OLD, NEW]) {
    const session = open(factory);
    const { proxy, revoke } = Proxy.revocable(tile(0, 1, [0]), {});
    revoke();
    try {
      assert.throws(() => session.push(pkt(0, [0], [proxy])), { message: ERROR });
      assert.throws(() => session.push(pkt(0, [], [])), { message: ERROR });
      assert.throws(() => session.finish(), { message: ERROR });
    } finally {
      session.dispose();
    }
  }
});

test("frozen own-data fields are accepted without caller mutation or borrowed output", () => {
  const outputs = [];
  for (const factory of [OLD, NEW]) {
    const session = open(factory);
    const inputTile = Object.freeze(tile(0, 3, [1]));
    const descriptors = Object.getOwnPropertyDescriptors(inputTile);
    const beforeBytes = [...inputTile.beforeRGBA],
      afterBytes = [...inputTile.afterRGBA];
    try {
      session.push(pkt(0, [1], [inputTile]));
      const result = session.finish();
      const beforeMutation = capture(result);
      assert.equal(beforeMutation.paints[0].verified, true);
      assert.deepEqual(beforeMutation.origins[1], [0]);
      assert.deepEqual(Object.getOwnPropertyDescriptors(inputTile), descriptors);
      assert.deepEqual([...inputTile.beforeRGBA], beforeBytes);
      assert.deepEqual([...inputTile.afterRGBA], afterBytes);
      inputTile.beforeRGBA.fill(17);
      inputTile.afterRGBA.fill(29);
      assert.deepEqual(capture(result), beforeMutation, "result must not borrow caller RGBA");
      outputs.push(beforeMutation);
    } finally {
      session.dispose();
    }
  }
  sameExceptPeak(outputs[1], outputs[0]);
});
