// TEST ONLY: registered-blank diagonal marker geometry; hand-computed device pixels.
import test from "node:test";
import assert from "node:assert/strict";
import { capsulePixelsWithin } from "../lib/trace/record-extract/ink-region.ts";
import { diagonalMarkerConfined } from "../lib/trace/record-extract/diagonal-marker.ts";

const line = (p, q, r = 0.5) => ({ p, q, r });
const black = "#000000";
const border = (p, q, strokeStyle = black) => ({ region: line(p, q), strokeStyle });
const borders = Object.freeze({
  top: border([40, 50], [300, 50]),
  bottom: border([40, 70], [300, 70]),
  left: border([100, 30], [100, 90]),
  right: border([200, 30], [200, 90]),
});
const run = [100, 50, 200, 70];
const totalGlyph = [60.5, 52.5, 95.5, 67.5]; // total-value glyph in the left neighbour
const input = (patch = {}) => ({
  diagonal: { region: line([100, 50], [200, 70]), strokeStyle: black },
  borders,
  glyphs: [totalGlyph],
  ...patch,
});
const diagonal = (p, q, r = 0.5, strokeStyle = black) => ({
  diagonal: { region: line(p, q, r), strokeStyle },
});

test("P8 marker capsule pixels stay inside the closed run span", () => {
  assert.equal(capsulePixelsWithin(line([100, 50], [200, 70]), [run]), true);
  assert.equal(capsulePixelsWithin(line([100, 50], [200, 70], 1.5), [run]), false);
  assert.equal(
    capsulePixelsWithin(line([100, 50], [200, 70], 1.5), [
      run,
      [40, 49.5, 300, 50.5],
      [99.5, 30, 100.5, 90],
    ]),
    false, // pixel (98,48) is in neither band
  );
  assert.equal(capsulePixelsWithin(line([100, 50], [200, 70], 1.5), [[0, 0, 400, 400]]), true);
});

for (const [name, capsule, allowed] of [
  ["zero radius", line([100, 50], [200, 70], 0), [run]],
  ["NaN endpoint", line([NaN, 50], [200, 70]), [run]],
  ["no allowed boxes", line([100, 50], [200, 70]), []],
  ["inverted allowed box", line([100, 50], [200, 70]), [[200, 70, 100, 50]]],
  ["over pixel budget", line([0, 0], [1e5, 1e5]), [[-10, -10, 1e6, 1e6]]],
  ["not an object", null, [run]],
])
  test(`P8 marker capsulePixelsWithin fails closed: ${name}`, () => {
    assert.equal(capsulePixelsWithin(capsule, allowed), false);
  });

for (const [name, patch] of [
  ["corner to corner", {}],
  ["reversed endpoints", diagonal([200, 70], [100, 50])],
  ["anti-diagonal", diagonal([100, 70], [200, 50])],
  ["endpoint inside observed corner junction", diagonal([100.4, 50], [200, 70])],
])
  test(`P8 marker admits ${name}`, () => {
    assert.equal(diagonalMarkerConfined(input(patch)), true);
  });

for (const [name, patch] of [
  ["endpoint outside corner junction", diagonal([100.6, 50], [200, 70])],
  ["partial slash from edge midpoint", diagonal([150, 50], [200, 70])],
  ["extends past the run", diagonal([100, 50], [260, 70])],
  ["axis-aligned", diagonal([100, 50], [200, 50])],
  ["wider than the border footprint", diagonal([100, 50], [200, 70], 1.5)],
  ["white erasing diagonal", diagonal([100, 50], [200, 70], 0.5, "#ffffff")],
  ["glyph strikeout near corner", { glyphs: [totalGlyph, [96, 50.2, 99.4, 60]] }],
  [
    "border colour differs",
    { borders: { ...borders, left: border([100, 30], [100, 90], "#808080") } },
  ],
  ["missing border", { borders: { ...borders, left: null } }],
  ["border does not cover edge", { borders: { ...borders, top: border([120, 50], [300, 50]) } }],
  ["slanted border", { borders: { ...borders, top: border([40, 50], [300, 50.5]) } }],
  ["inverted borders", { borders: { ...borders, left: borders.right, right: borders.left } }],
  ["unlocalized diagonal", { diagonal: { region: null, strokeStyle: black } }],
  ["missing style", { diagonal: { region: line([100, 50], [200, 70]) } }],
])
  test(`P8 marker refuses ${name}`, () => {
    assert.equal(diagonalMarkerConfined(input(patch)), false);
  });

for (const value of [undefined, null, [], {}, { diagonal: null, borders, glyphs: [] }])
  test(`P8 marker refuses malformed ${JSON.stringify(value)}`, () => {
    assert.equal(diagonalMarkerConfined(value), false);
  });
