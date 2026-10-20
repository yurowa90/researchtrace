// Synthetic numeric calculator pretests only: no renderer, source authentication,
// or reader authority follows from these caller-supplied packets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSparsePixelProvenance } from "../lib/trace/record-extract/sparse-pixel-provenance.ts";

const W = [255, 255, 255, 255];
const K = [0, 0, 0, 255];
const G = [128, 128, 128, 255];
const limits = {
  readBytes: 1_000_000,
  peakBytes: 1_000_000,
  memberships: 100_000,
  originVisits: 100_000,
};
const refusal = /PDF_PIXEL_PROVENANCE_NOT_VERIFIED/;
function source(paintId, kind = "geometry-stroke") {
  return {
    paintId,
    operatorOrder: paintId,
    callOrdinal: 0,
    glyphOrdinal: kind.startsWith("text") ? paintId : null,
    kind,
  };
}
function packet(src, rows, extra = {}) {
  return {
    source: src,
    support: [0],
    clipped: [0],
    opaqueOverwritePixels: [],
    fullyClearedPixels: [],
    boundaryContact: false,
    outsidePage: "unknown",
    tiles: rows.map(([p, before, after]) => ({
      x: p,
      y: 0,
      width: 1,
      height: 1,
      beforeRGBA: new Uint8ClampedArray(before),
      afterRGBA: new Uint8ClampedArray(after),
    })),
    ...extra,
  };
}
function stream(manifest, override = {}) {
  return createSparsePixelProvenance({
    width: 3,
    height: 1,
    initialPixel: W,
    manifest,
    limits: { ...limits, ...override },
  });
}
function finish(s, pixels) {
  return s.finish({ finalRGBA: new Uint8ClampedArray(pixels.flat()) });
}

test("numeric backdrop changes extend origins/latest without changing alpha assessment", () => {
  const src = source(0);
  const s = stream([src]);
  const p = packet(
    src,
    [
      [0, W, K],
      [1, W, W],
      [2, W, G],
    ],
    {
      support: [0, 1],
      clipped: [0],
      actualBackdropChanges: [0, 2],
    },
  );
  s.push(p);
  const result = finish(s, [K, W, G]);
  assert.equal(result.finalFrameVerified, true);
  assert.deepEqual(
    [0, 1, 2].map((i) => result.currentOrigins(i)),
    [[0], [], [0]],
  );
  assert.equal(result.paints[0].clipLoss, 1);
  assert.equal(result.paints[0].verified, false);
  assert.equal(result.paints[0].outsidePage, "unknown");
  assert.equal(result.paints[0].boundaryContact, false);
  assert.deepEqual(p.support, [0, 1]);
  assert.deepEqual(p.clipped, [0]);
  assert.deepEqual(p.opaqueOverwritePixels, []);
  assert.deepEqual(p.fullyClearedPixels, []);
  s.dispose();
});

test("absent D preserves rejection of changes outside clipped", () => {
  const src = source(0);
  const s = stream([src]);
  assert.throws(
    () =>
      s.push(
        packet(src, [
          [0, W, K],
          [1, W, G],
        ]),
      ),
    refusal,
  );
  s.dispose();
});

test("exact D succeeds when both changed pixels are inside alpha clipped", () => {
  const src = source(0);
  const s = stream([src]);
  s.push(
    packet(
      src,
      [
        [0, W, K],
        [1, W, G],
        [2, W, W],
      ],
      {
        support: [0, 1],
        clipped: [0, 1],
        actualBackdropChanges: [0, 1],
      },
    ),
  );
  const r = finish(s, [K, G, W]);
  assert.equal(r.finalFrameVerified, true);
  assert.deepEqual(
    [0, 1, 2].map((p) => r.currentOrigins(p)),
    [[0], [0], []],
  );
  assert.equal(r.paints[0].clipLoss, 0);
  s.dispose();
});

for (const [name, d] of [
  ["missing first changed pixel inside clipped", [1]],
  ["missing second changed pixel inside clipped", [0]],
  ["extra unchanged pixel", [0, 1, 2]],
  ["empty despite changes", []],
  ["negative", [-1, 0, 1]],
  ["out of range", [0, 1, 3]],
  ["fractional", [0, 0.5, 1]],
  ["NaN", [0, 1, NaN]],
  ["infinite", [0, 1, Infinity]],
  ["duplicate", [0, 1, 1]],
  ["unsorted", [1, 0]],
  ["non-array", { 0: 0, 1: 1, length: 2 }],
]) {
  test(`D must exactly enumerate tile changes: ${name}`, () => {
    const src = source(0);
    const s = stream([src]);
    assert.throws(
      () =>
        s.push(
          packet(
            src,
            [
              [0, W, K],
              [1, W, G],
              [2, W, W],
            ],
            {
              // All actual changes are inside alpha clipped: these refusals
              // must come from D validation, not legacy outside-clipped checks.
              support: [0, 1],
              clipped: [0, 1],
              actualBackdropChanges: d,
            },
          ),
        ),
      refusal,
    );
    s.dispose();
  });
}

test("every D pixel needs a before/after tile", () => {
  const src = source(0);
  const s = stream([src]);
  assert.throws(
    () =>
      s.push(
        packet(src, [[0, W, K]], {
          actualBackdropChanges: [0, 1],
        }),
      ),
    refusal,
  );
  s.dispose();
});

for (const kind of ["text-fill", "text-stroke", "geometry-fill", "image", "clear"]) {
  test(`even empty D is refused on ${kind}`, () => {
    const src = source(0, kind);
    const s = stream([src]);
    assert.throws(
      () =>
        s.push(
          packet(src, [[0, W, W]], {
            actualBackdropChanges: [],
          }),
        ),
      refusal,
    );
    s.dispose();
  });
}

test("extra backdrop change disturbs prior text and retains both origins without overwrite", () => {
  const a = source(0, "text-fill"),
    b = source(1);
  const s = stream([a, b]);
  s.push(packet(a, [[1, W, K]], { support: [1], clipped: [1] }));
  s.push(
    packet(
      b,
      [
        [0, W, G],
        [1, K, W],
      ],
      { actualBackdropChanges: [0, 1] },
    ),
  );
  const r = finish(s, [G, W, W]);
  assert.deepEqual(r.currentOrigins(1), [0, 1]);
  assert.equal(r.paints[0].verified, false);
  assert.equal(r.paints[0].disturbedAt, 1);
  s.dispose();
});

for (const unchanged of [false, true]) {
  test(`future text inherits extra-pixel nontext contamination (unchanged=${unchanged})`, () => {
    const a = source(0),
      b = source(1, "text-fill");
    const s = stream([a, b]);
    s.push(
      packet(
        a,
        [
          [0, W, K],
          [1, W, G],
        ],
        { actualBackdropChanges: [0, 1] },
      ),
    );
    s.push(packet(b, [[1, G, unchanged ? G : K]], { support: [1], clipped: [1] }));
    const r = finish(s, [K, unchanged ? G : K, W]);
    assert.deepEqual(r.currentOrigins(1), [0, 1]);
    assert.equal(r.paints[1].verified, false);
    assert.equal(r.paints[1].occludedSameColor, unchanged ? 1 : 0);
    s.dispose();
  });
}

for (const authority of ["opaqueOverwritePixels", "fullyClearedPixels"]) {
  test(`D does not authorize ${authority} outside alpha clipped`, () => {
    const src = source(0);
    const s = stream([src]);
    assert.throws(
      () =>
        s.push(
          packet(
            src,
            [
              [0, W, K],
              [1, W, G],
            ],
            {
              actualBackdropChanges: [0, 1],
              [authority]: [1],
            },
          ),
        ),
      refusal,
    );
    s.dispose();
  });
}

test("clipped intersection D visits an earlier origin only once", () => {
  const a = source(0, "text-fill"),
    b = source(1);
  const s = stream([a, b], { originVisits: 1 });
  s.push(packet(a, [[0, W, K]]));
  s.push(packet(b, [[0, K, G]], { actualBackdropChanges: [0] }));
  const r = finish(s, [G, W, W]);
  assert.deepEqual(r.currentOrigins(0), [0, 1]);
  assert.equal(r.stats.originVisits, 1);
  assert.equal(r.stats.currentOriginMemberships, 2);
  s.dispose();
});

test("empty D does not turn an unchanged stroke into a background fill no-op", () => {
  const a = source(0),
    b = source(1, "text-fill");
  const s = stream([a, b]);
  s.push(packet(a, [[0, W, W]], { actualBackdropChanges: [] }));
  s.push(packet(b, [[0, W, W]]));
  const r = finish(s, [W, W, W]);
  assert.deepEqual(r.currentOrigins(0), [0, 1]);
  assert.equal(r.paints[1].verified, false);
  assert.equal(r.paints[1].occludedSameColor, 1);
  s.dispose();
});

test("extra-pixel latest is checked before a following paint", () => {
  const a = source(0),
    b = source(1, "text-fill");
  const s = stream([a, b]);
  s.push(
    packet(
      a,
      [
        [0, W, K],
        [1, W, G],
      ],
      { actualBackdropChanges: [0, 1] },
    ),
  );
  assert.throws(
    () =>
      s.push(
        packet(b, [[1, W, K]], {
          support: [1],
          clipped: [1],
        }),
      ),
    refusal,
  );
  assert.throws(() => finish(s, [K, G, W]), refusal);
  s.dispose();
});

test("final frame must include extra-pixel actual changes", () => {
  const src = source(0);
  const s = stream([src]);
  s.push(
    packet(
      src,
      [
        [0, W, K],
        [1, W, G],
      ],
      { actualBackdropChanges: [0, 1] },
    ),
  );
  assert.throws(() => finish(s, [K, W, W]), refusal);
  s.dispose();
});

for (const [name, budget] of [
  ["read bytes", { readBytes: 15 }],
  ["memberships including D", { memberships: 3 }],
]) {
  test(`extra-pixel observation respects low ${name} budget`, () => {
    const src = source(0);
    const s = stream([src], budget);
    assert.throws(
      () =>
        s.push(
          packet(
            src,
            [
              [0, W, K],
              [1, W, G],
            ],
            {
              actualBackdropChanges: [0, 1],
            },
          ),
        ),
      /PDF_RASTER_LIMIT/,
    );
    s.dispose();
  });
}

test("extra-pixel origin traversal respects zero origin-visits budget", () => {
  const a = source(0, "text-fill"),
    b = source(1);
  const s = stream([a, b], { originVisits: 0 });
  s.push(packet(a, [[1, W, K]], { support: [1], clipped: [1] }));
  assert.throws(
    () =>
      s.push(
        packet(
          b,
          [
            [0, W, G],
            [1, K, G],
          ],
          {
            actualBackdropChanges: [0, 1],
          },
        ),
      ),
    /PDF_RASTER_LIMIT/,
  );
  s.dispose();
});

test("later explicit alpha overwrite still removes extra-pixel contamination", () => {
  const a = source(0),
    b = source(1, "text-fill");
  const s = stream([a, b]);
  s.push(
    packet(
      a,
      [
        [0, W, K],
        [1, W, G],
      ],
      { actualBackdropChanges: [0, 1] },
    ),
  );
  s.push(
    packet(b, [[1, G, K]], {
      support: [1],
      clipped: [1],
      opaqueOverwritePixels: [1],
    }),
  );
  const r = finish(s, [K, K, W]);
  assert.deepEqual(r.currentOrigins(1), [1]);
  assert.equal(r.paints[1].verified, true);
  s.dispose();
});

test("later explicit alpha clear still removes extra-pixel origins", () => {
  const a = source(0),
    b = source(1, "clear");
  const s = stream([a, b]);
  const transparent = [0, 0, 0, 0];
  s.push(
    packet(
      a,
      [
        [0, W, K],
        [1, W, G],
      ],
      { actualBackdropChanges: [0, 1] },
    ),
  );
  s.push(
    packet(b, [[1, G, transparent]], {
      support: [1],
      clipped: [1],
      fullyClearedPixels: [1],
    }),
  );
  const r = finish(s, [K, transparent, W]);
  assert.deepEqual(r.currentOrigins(1), []);
  assert.equal(r.paints[1].verified, false);
  s.dispose();
});

test("low peak budget refuses observation after allocating only its manifest", () => {
  const src = source(0);
  const s = stream([src], { peakBytes: 68 });
  assert.throws(
    () =>
      s.push(
        packet(
          src,
          [
            [0, W, K],
            [1, W, G],
          ],
          {
            actualBackdropChanges: [0, 1],
          },
        ),
      ),
    /PDF_RASTER_LIMIT/,
  );
  s.dispose();
});
