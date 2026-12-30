// Independent manual temporal expectations. Synthetic numeric inputs only;
// neither evaluator authenticates native pixels or Unicode visual meaning.
import test from "node:test";
import assert from "node:assert/strict";
import { evaluatePixelProvenance } from "../lib/trace/record-extract/pixel-provenance.ts";
import { createSparsePixelProvenance } from "../lib/trace/record-extract/sparse-pixel-provenance.ts";

const WHITE = [255, 255, 255, 255],
  BLACK = [0, 0, 0, 255];
function check(steps, expectation) {
  const width = 4,
    height = 1;
  const initialRGBA = Array.from({ length: width }, () => WHITE).flat();
  const frame = [...initialRGBA];
  const manifest = steps.map((_, paintId) => ({
    paintId,
    operatorOrder: paintId,
    callOrdinal: 0,
    glyphOrdinal: 0,
    kind: "text-fill",
  }));
  const events = steps.map((pixels, i) => {
    const beforeRGBA = [...frame];
    for (const p of pixels) frame.splice(p * 4, 4, ...BLACK);
    return {
      source: manifest[i],
      support: [...pixels],
      clipped: [...pixels],
      opaqueOverwritePixels: [...pixels],
      fullyClearedPixels: [],
      boundaryContact: false,
      outsidePage: "unknown",
      beforeRGBA,
      afterRGBA: [...frame],
    };
  });
  const sparse = createSparsePixelProvenance({
    width,
    height,
    initialPixel: WHITE,
    manifest,
    limits: { readBytes: 10000, peakBytes: 100000, memberships: 1000, originVisits: 1000 },
  });
  try {
    for (const event of events)
      sparse.push({
        source: event.source,
        support: event.support,
        clipped: event.clipped,
        opaqueOverwritePixels: event.opaqueOverwritePixels,
        fullyClearedPixels: [],
        boundaryContact: false,
        outsidePage: "unknown",
        tiles: [
          {
            x: 0,
            y: 0,
            width,
            height,
            beforeRGBA: new Uint8ClampedArray(event.beforeRGBA),
            afterRGBA: new Uint8ClampedArray(event.afterRGBA),
          },
        ],
      });
    const full = evaluatePixelProvenance({ width, height, initialRGBA, manifest, events });
    const streamed = sparse.finish({ finalRGBA: new Uint8ClampedArray(frame) });
    assert.equal(streamed.finalFrameVerified, true);
    // No evaluator supplies the expected answer for the other evaluator.
    const failures = [];
    for (const [label, result] of [
      ["full", full],
      ["sparse", streamed],
    ]) {
      try {
        expectation(result.paints, label);
      } catch (error) {
        failures.push(label + ": " + error.message);
      }
    }
    assert.deepEqual(
      failures,
      [],
      "each independent manual expectation must hold for both engines",
    );
  } finally {
    sparse.dispose();
  }
}

test("same-colour opaque text B removes text A contribution even when final RGBA is unchanged", () => {
  check([[1], [1]], (rows, label) => {
    assert.equal(rows[0].verified, false, label + ": overwritten A cannot remain verified");
    assert.equal(rows[0].disturbedAt, 1, label + ": opaque replacement records its source paint");
  });
});

test("text on same-colour text is not independently visible merely because both sources are text", () => {
  check([[1], [1]], (rows, label) => {
    assert.equal(
      rows[1].verified,
      false,
      label + ": identical opaque redraw cannot prove a second visible glyph",
    );
    assert.equal(
      rows[1].occludedSameColor,
      1,
      label + ": count the unchanged shared support pixel",
    );
  });
});

test("one same-colour overwritten pixel invalidates A without erasing unrelated text history", () => {
  check([[0, 1], [3], [1]], (rows, label) => {
    assert.equal(rows[0].verified, false, label + ": partial opaque replacement is still loss");
    assert.equal(rows[0].disturbedAt, 2);
    assert.equal(rows[1].verified, true, label + ": disjoint glyph remains verified");
    assert.equal(rows[1].disturbedAt, null);
    assert.equal(rows[1].occludedSameColor, 0);
  });
});

test("disjoint same-colour opaque glyphs remain verified with no synthetic disturbance", () => {
  check([[0], [2]], (rows, label) => {
    for (const row of rows) {
      assert.equal(row.verified, true, label);
      assert.equal(row.disturbedAt, null);
      assert.equal(row.occludedSameColor, 0);
    }
  });
});
