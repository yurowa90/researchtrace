// Independent arithmetic pretests. This module does NOT authenticate PDF/native
// calls. The public browser suite must separately bind source/support/RGBA.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createSparsePixelProvenance } from "../lib/trace/record-extract/sparse-pixel-provenance.ts";

const W = [255, 255, 255, 255],
  K = [0, 0, 0, 255],
  G = [128, 128, 128, 255],
  Z = [0, 0, 0, 0];
const DEFAULT = {
  readBytes: 1_000_000,
  peakBytes: 1_000_000,
  memberships: 100_000,
  originVisits: 100_000,
};
const reject = /PDF_PIXEL_PROVENANCE_NOT_VERIFIED/;
function fixture(steps, width = 4) {
  const frame = Array.from({ length: width }, () => W).flat();
  const manifest = steps.map((s, paintId) => ({
    paintId,
    operatorOrder: paintId,
    callOrdinal: 0,
    glyphOrdinal: (s.kind ?? "text-fill").startsWith("text-") ? paintId : null,
    kind: s.kind ?? "text-fill",
  }));
  const packets = steps.map((s, i) => {
    const support = s.support ?? [1],
      clipped = s.clipped ?? support;
    const before = frame.slice();
    for (const pixel of clipped) frame.splice(pixel * 4, 4, ...(s.color ?? K));
    return {
      source: manifest[i],
      support,
      clipped,
      opaqueOverwritePixels: s.overwrite ?? [],
      fullyClearedPixels: s.cleared ?? [],
      boundaryContact: false,
      outsidePage: "unknown",
      tiles: [{ x: 0, y: 0, width, height: 1, beforeRGBA: before, afterRGBA: frame.slice() }],
    };
  });
  return { width, height: 1, initialPixel: W, manifest, packets, finalRGBA: frame.slice() };
}
function open(f, limits = {}) {
  return createSparsePixelProvenance({
    width: f.width,
    height: f.height,
    initialPixel: f.initialPixel,
    manifest: f.manifest,
    limits: { ...DEFAULT, ...limits },
  });
}
function evaluate(steps, inspect) {
  const f = fixture(steps),
    stream = open(f);
  try {
    for (const packet of f.packets) stream.push(packet);
    const result = stream.finish({ finalRGBA: f.finalRGBA });
    assert.equal(result.finalFrameVerified, true);
    assert.equal(result.paints.length, f.manifest.length, "every original paint remains assessed");
    assert.deepEqual(
      result.paints.map((p) => p.source),
      f.manifest,
    );
    inspect(result, f);
  } finally {
    stream.dispose();
  }
}

test("numeric unchanged fill retains assessment but contributes no contaminating origin before AA text", () => {
  evaluate([{ kind: "geometry-fill", color: W }, { color: G }], (r) => {
    assert.equal(r.paints[0].verified, false, "geometry never becomes verified text");
    assert.equal(r.paints[1].verified, true);
    assert.equal(r.paints[1].occludedSameColor, 0);
    assert.deepEqual(r.currentOrigins(1), [1]);
  });
});
test("numeric prior disjoint text does not prevent a later noop background and future AA text", () => {
  evaluate([{ support: [0] }, { kind: "geometry-fill", color: W }, { color: G }], (r) => {
    assert.equal(r.paints[0].verified, true);
    assert.equal(r.paints[2].verified, true);
    assert.deepEqual(r.currentOrigins(0), [0]);
    assert.deepEqual(r.currentOrigins(1), [2]);
    assert.ok(
      r.stats.originVisits > 0,
      "earlier support history comparison must have a finite charged visit budget",
    );
  });
});
test("numeric repeated certified noops do not accumulate false nontext contamination", () => {
  evaluate(
    [{ kind: "geometry-fill", color: W }, { kind: "geometry-fill", color: W }, { color: G }],
    (r) => {
      assert.equal(r.paints[2].verified, true);
      assert.deepEqual(r.currentOrigins(1), [2]);
    },
  );
});
test("numeric genuine noop alone preserves paint/source and final frame with no origin", () => {
  evaluate([{ kind: "geometry-fill", color: W }], (r) => {
    assert.deepEqual(r.currentOrigins(1), []);
    assert.equal(r.paints[0].clipLoss, 0);
    assert.equal(r.paints[0].outsidePage, "unknown");
  });
});
test("numeric unchanged opaque late fill still removes earlier glyph contribution", () => {
  evaluate([{ color: G }, { kind: "geometry-fill", color: G, overwrite: [1] }], (r) => {
    assert.equal(r.paints[0].verified, false);
    assert.equal(r.paints[0].disturbedAt, 1);
    assert.ok(r.currentOrigins(1).includes(1));
  });
});
test("numeric erase cannot discard text-support history before a later unchanged fill", () => {
  evaluate(
    [
      {},
      { kind: "clear", color: Z, cleared: [1] },
      { kind: "geometry-fill", color: Z },
      { color: G },
    ],
    (r) => {
      assert.equal(r.paints[0].disturbedAt, 1);
      assert.equal(r.paints[3].verified, false);
      assert.ok(
        r.currentOrigins(1).includes(2),
        "historical glyph support prevents noop-origin omission even after clear",
      );
    },
  );
});
test("numeric fully clipped earlier text still belongs to conservative support history", () => {
  evaluate(
    [{ support: [1], clipped: [] }, { kind: "geometry-fill", color: W }, { color: G }],
    (r) => {
      assert.equal(r.paints[0].clipLoss, 1);
      assert.equal(r.paints[2].verified, false);
      assert.ok(r.currentOrigins(1).includes(1));
    },
  );
});
test("numeric same-colour zero-contribution text after noop remains unverified", () => {
  evaluate(
    [
      { kind: "geometry-fill", color: W },
      { color: W, overwrite: [1] },
    ],
    (r) => {
      assert.equal(
        r.paints[1].verified,
        false,
        "omitting a noop origin must not manufacture visible text contribution",
      );
    },
  );
});
test("numeric initial white followed by unchanged white text has no observed contribution", () => {
  evaluate([{ color: W }], (r) => {
    assert.equal(
      r.paints[0].verified,
      false,
      "nonempty support alone cannot prove a visible contribution",
    );
  });
});
test("numeric entirely unchanged text sharing cannot manufacture a second contribution", () => {
  evaluate([{ color: G }, { color: G }], (r) => {
    assert.equal(r.paints[0].verified, true);
    assert.equal(r.paints[0].disturbedAt, null);
    assert.equal(r.paints[1].verified, false);
  });
});
test("numeric partly shared text with actual changed support retains its contribution", () => {
  evaluate(
    [
      { support: [0], color: G },
      { support: [0, 1], color: G },
    ],
    (r) => {
      assert.equal(r.paints[0].verified, true);
      assert.equal(r.paints[1].verified, true);
      assert.equal(r.paints[1].occludedSameColor, 0);
    },
  );
});
for (const kind of ["geometry-stroke", "image"])
  test(`numeric unchanged ${kind} is never the geometry-fill exception`, () => {
    evaluate([{ kind, color: W }, { color: G }], (r) => {
      assert.equal(r.paints[1].verified, false);
      assert.deepEqual(r.currentOrigins(1), [0, 1]);
    });
  });
test("numeric actual changed fill remains contamination despite caller trustedNoop flag", () => {
  const f = fixture([{ kind: "geometry-fill" }, { color: G }]),
    s = open(f);
  try {
    s.push({ ...f.packets[0], trustedNoop: true, intersectsEarlierTextSupport: false });
    s.push(f.packets[1]);
    const r = s.finish({ finalRGBA: f.finalRGBA });
    assert.equal(r.paints[1].verified, false);
    assert.deepEqual(r.currentOrigins(1), [0, 1]);
  } finally {
    s.dispose();
  }
});
test("numeric unchanged fill never deletes an older nontext origin", () => {
  evaluate([{ kind: "geometry-fill" }, { kind: "geometry-fill" }, { color: G }], (r) => {
    assert.equal(r.paints[2].verified, false);
    assert.ok(r.currentOrigins(1).includes(0));
  });
});
test("numeric partial clipping prevents noop-origin exemption", () => {
  evaluate(
    [{ kind: "geometry-fill", support: [1, 2], clipped: [1], color: W }, { color: G }],
    (r) => {
      assert.equal(r.paints[0].clipLoss, 1);
      assert.equal(r.paints[1].verified, false);
      assert.ok(r.currentOrigins(1).includes(0));
    },
  );
});
test("numeric apparent noop cannot bypass any RGBA channel or tile padding validation", () => {
  for (const channel of [0, 1, 2, 3]) {
    const f = fixture([{ kind: "geometry-fill", color: W }]),
      s = open(f);
    try {
      // Pixel 0 is tile padding, outside the declared support/clipped [1].
      f.packets[0].tiles[0].afterRGBA[channel] = 254;
      assert.throws(() => s.push(f.packets[0]), reject);
      assert.throws(() => s.finish({ finalRGBA: f.finalRGBA }), reject);
    } finally {
      s.dispose();
    }
  }
});
test("numeric noop validates source and every support tile before deciding", () => {
  for (const mutate of [
    (p) => {
      p.source = { ...p.source, kind: "image" };
    },
    (p) => {
      p.source = { ...p.source, operatorOrder: 99 };
    },
    (p) => {
      p.source = { ...p.source, glyphOrdinal: 0 };
    },
    (p) => {
      p.tiles = [];
    },
    (p) => {
      p.tiles[0].beforeRGBA[4] = 0;
    },
  ]) {
    const f = fixture([{ kind: "geometry-fill", color: W }]),
      s = open(f);
    try {
      mutate(f.packets[0]);
      assert.throws(() => s.push(f.packets[0]), reject);
    } finally {
      s.dispose();
    }
  }
  assert.throws(() => open(fixture([{ kind: "unknown", color: W }])), reject);
});
test("numeric support-history comparison respects zero origin-visit budget and revokes on failure", () => {
  const f = fixture([{ support: [0] }, { kind: "geometry-fill", color: W }]),
    s = open(f, { originVisits: 0 });
  try {
    assert.throws(() => {
      for (const p of f.packets) s.push(p);
    }, /PDF_RASTER_LIMIT/);
    assert.throws(() => s.finish({ finalRGBA: f.finalRGBA }), reject);
    assert.throws(() => s.push(f.packets[1]), reject);
  } finally {
    s.dispose();
  }
});
test("numeric prefix storage reserves before page-sized allocation or uses bounded sparse storage", () => {
  const width = 8_000_000;
  const f = fixture([{ support: [0] }, { kind: "geometry-fill", support: [1], color: W }]);
  f.width = width;
  // Keep actual packet tiles small: this is a sparse arithmetic stress case,
  // not a native whole-page rendering claim or a final-frame verification.
  const Native = globalThis.Uint8Array;
  let largeAllocations = 0,
    s;
  globalThis.Uint8Array = new Proxy(Native, {
    construct(target, args, newTarget) {
      if (typeof args[0] === "number" && args[0] >= Math.ceil(width / 8)) {
        largeAllocations++;
        throw Error("UNCHARGED_PAGE_PREFIX_ALLOCATION");
      }
      return Reflect.construct(target, args, newTarget);
    },
  });
  try {
    try {
      s = open(f, { peakBytes: 4096 });
      for (const p of f.packets) s.push(p);
      // A genuinely sparse representation may fit; no policy assertion here.
    } catch (error) {
      assert.match(error.message, /^PDF_RASTER_LIMIT$/);
    }
    assert.equal(largeAllocations, 0, "a bitmap exceeding peak budget must not be allocated first");
  } finally {
    globalThis.Uint8Array = Native;
    s?.dispose();
  }
});
test("numeric noop still compares all final RGBA and failure prevents resurrection", () => {
  for (const channel of [0, 1, 2, 3]) {
    const f = fixture([{ kind: "geometry-fill", color: W }]),
      s = open(f);
    try {
      s.push(f.packets[0]);
      f.finalRGBA[channel] = 254;
      assert.throws(() => s.finish({ finalRGBA: f.finalRGBA }), reject);
      f.finalRGBA[channel] = 255;
      assert.throws(() => s.finish({ finalRGBA: f.finalRGBA }), reject);
    } finally {
      s.dispose();
    }
  }
});
test("numeric dispose is the calculator cancellation boundary and revokes saved results", () => {
  const f = fixture([{ kind: "geometry-fill", color: W }]),
    s = open(f);
  s.push(f.packets[0]);
  const result = s.finish({ finalRGBA: f.finalRGBA }),
    paint = result.paints[0];
  s.dispose();
  assert.throws(() => result.finalFrameVerified, reject);
  assert.throws(() => result.currentOrigins(1), reject);
  assert.throws(() => paint.source, reject);
  assert.throws(() => s.push(f.packets[0]), reject);
  assert.throws(() => s.finish({ finalRGBA: f.finalRGBA }), reject);
  const early = open(f);
  early.dispose();
  assert.throws(() => early.push(f.packets[0]), reject);
});
