import assert from "node:assert/strict";
import { test } from "node:test";
import { headerPaintEvidence } from "../scripts/p8-ordered-header-evidence.ts";
function fixture(text = true) {
  const data = new Uint8ClampedArray(16 * 16 * 4).fill(255),
    after = data.slice(),
    support = [51, 52];
  for (const pixel of support) {
    if (!text) data.fill(24, pixel * 4, pixel * 4 + 3);
    after.fill(text ? 96 : 180, pixel * 4, pixel * 4 + 3);
  }
  return {
    width: 16,
    height: 16,
    rect: [0, 0, 1, 1],
    text,
    earlier: false,
    beforeMarker: true,
    clipLoss: 0,
    pageBoundaryContact: false,
    support,
    changed: 2,
    tiles: [{ x: 0, y: 0, width: 16, height: 16, beforeRGBA: data, afterRGBA: after }],
    footprint: new Set(),
    boundary: new Set(text ? [] : support),
  };
}
const valid = (f) => headerPaintEvidence(f, () => {});
test("all glyph alpha samples must darken white, all fill changes must be on prior borders", () => {
  assert.equal(valid(fixture()), true);
  assert.equal(valid(fixture(false)), true);
  for (const text of [true, false])
    assert.throws(
      () =>
        headerPaintEvidence(fixture(text), () => {
          throw Error("limit");
        }),
      /limit/,
    );
});
for (const [name, change] of [
  ["foreign prior text", (f) => (f.earlier = true)],
  ["clip", (f) => (f.clipLoss = 1)],
  ["page contact", (f) => (f.pageBoundaryContact = true)],
  ["not opaque", (f) => (f.tiles[0].afterRGBA[207] = 254)],
  ["chromatic", (f) => f.tiles[0].afterRGBA[204]++],
  [
    "missing contribution",
    (f) => f.tiles[0].afterRGBA.set(f.tiles[0].beforeRGBA.slice(204, 208), 204),
  ],
  [
    "unknown changed pixel",
    (f) => {
      f.changed++;
      f.tiles[0].afterRGBA[40] = 1;
    },
  ],
  ["duplicate input", (f) => (f.support[0] = 52)],
  ["unobserved alpha", (f) => (f.support[1] = 256)],
  ["duplicate tile", (f) => f.tiles.push(f.tiles[0])],
  ["missing tile", (f) => (f.tiles = [])],
  ["wrong change count", (f) => (f.changed = 1)],
])
  test(name, () => {
    for (const text of [true, false]) {
      const f = fixture(text);
      change(f);
      assert.equal(valid(f), false);
    }
  });
for (const [name, change] of [
  ["grey background", (f) => f.tiles[0].beforeRGBA.fill(250, 204, 207)],
  ["edge outside cell", (f) => (f.rect[0] = 0.2)],
  ["stroke touches text", (f) => f.boundary.add(51)],
  ["diagonal touches text", (f) => f.footprint.add(52)],
])
  test(name, () => {
    const f = fixture();
    change(f);
    assert.equal(valid(f), false);
  });
test("boundary whitening cannot authorize a later erasure or an interior fill", () => {
  for (const change of [
    (f) => (f.beforeMarker = false),
    (f) => f.boundary.delete(51),
    (f) => f.tiles[0].afterRGBA.fill(10, 204, 207),
  ]) {
    const f = fixture(false);
    change(f);
    assert.equal(valid(f), false);
  }
});
test("no-op fill remains inert without proving a glyph", () => {
  for (const text of [true, false]) {
    const f = fixture(text);
    f.tiles[0].afterRGBA.set(f.tiles[0].beforeRGBA);
    f.changed = 0;
    assert.equal(valid(f), !text);
  }
});
test("split alpha and partial final tiles preserve page coordinates", () => {
  const f = fixture();
  f.width = 18;
  f.support = [57, 58, 70];
  f.changed = 3;
  const a = new Uint8ClampedArray(2 * 16 * 4).fill(255),
    b = a.slice();
  b.fill(30, 24, 27);
  f.tiles.push({ x: 16, y: 0, width: 2, height: 16, beforeRGBA: a, afterRGBA: b });
  assert.ok(valid(f));
  f.boundary.add(70);
  assert.equal(valid(f), false);
});
test("a fill cannot claim unchanged pixels without their native tile", () => {
  const f = fixture(false);
  f.width = 32;
  f.support = [99, 100, 115];
  f.boundary = new Set([99, 100]);
  assert.equal(valid(f), false);
});
