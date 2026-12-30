// P8 synthetic geometry pretests: no PDF content or identifying metadata.
import test from "node:test";
import assert from "node:assert/strict";
import { collectPageStructure } from "../lib/trace/record-extract/pdf-structure.ts";

const OPS = {
  save: 1,
  restore: 2,
  transform: 3,
  paintImageXObject: 4,
  paintInlineImageXObject: 5,
  paintImageMaskXObject: 6,
  paintImageXObjectRepeat: 7,
  paintFormXObjectBegin: 8,
  paintFormXObjectEnd: 9,
  beginGroup: 10,
  endGroup: 11,
  constructPath: 12,
  stroke: 20,
  fill: 22,
  endPath: 28,
  clip: 29,
  eoClip: 30,
  setGState: 31,
  beginText: 32,
  endText: 33,
  showText: 34,
};
const viewport = { page: 1, width: 1000, height: 1400, transform: [1, 0, 0, -1, 0, 1400] };
const list = (...rows) => ({
  fnArray: rows.map(([op]) => op),
  argsArray: rows.map(([, args]) => args),
});
const collect = (ops) => collectPageStructure(ops, viewport, OPS);
const close = (actual, expected) =>
  expected.forEach((value, n) => assert.ok(Math.abs(actual[n] - value) < 1e-9));

test("P8 image bounds use saved CTM and viewport top-left coordinates", () => {
  const result = collect(
    list(
      [OPS.save, []],
      [OPS.transform, [100, 0, 0, 60, 800, 1270]],
      [OPS.paintImageXObject, ["synthetic-image", 1, 1]],
      [OPS.restore, []],
    ),
  );
  assert.equal(result.images.length, 1);
  assert.equal(result.images[0].kind, "image");
  close(
    [result.images[0].x, result.images[0].y, result.images[0].width, result.images[0].height],
    [0.8, 0.05, 0.1, 60 / 1400],
  );
});

test("P8 restored image transform never leaks into following rules", () => {
  const path = new Float32Array([0, 30, 1000, 1, 900, 1000]);
  const result = collect(
    list(
      [OPS.save, []],
      [OPS.transform, [100, 0, 0, 60, 800, 1270]],
      [OPS.paintImageXObject, ["synthetic-image", 1, 1]],
      [OPS.restore, []],
      [OPS.constructPath, [OPS.stroke, [path], [30, 1000, 900, 1000]]],
    ),
  );
  assert.ok(
    result.rules.some(
      (rule) =>
        Math.abs(rule.x0 - 0.03) < 1e-9 &&
        Math.abs(rule.x1 - 0.9) < 1e-9 &&
        Math.abs(rule.y0 - 400 / 1400) < 1e-9,
    ),
  );
});

test("P8 pdfjs v6 closed ruled rectangle exposes all four normalized edges", () => {
  const path = new Float32Array([0, 30, 1000, 1, 900, 1000, 1, 900, 950, 1, 30, 950, 4]);
  const result = collect(list([OPS.constructPath, [OPS.stroke, [path], [30, 950, 900, 1000]]]));
  assert.equal(result.rules.length, 4);
  for (const rule of result.rules)
    assert.ok([rule.x0, rule.y0, rule.x1, rule.y1].every(Number.isFinite));
});

test("P8 mask and repeated image operators never acquire normal-photo status", () => {
  const result = collect(
    list(
      [OPS.transform, [100, 0, 0, 60, 800, 1270]],
      [OPS.paintImageMaskXObject, [{}]],
      [OPS.paintImageXObjectRepeat, []],
    ),
  );
  assert.equal(result.images[0].kind, "mask");
  assert.equal(result.images[1].kind, "unresolved");
});

test("P8 image inside an unmodeled group remains unresolved", () => {
  const result = collect(
    list(
      [OPS.beginGroup, [{}]],
      [OPS.transform, [100, 0, 0, 60, 800, 1270]],
      [OPS.paintImageXObject, ["synthetic-image", 1, 1]],
      [OPS.endGroup, []],
    ),
  );
  assert.equal(result.images[0].kind, "unresolved");
});

test("P8 fill paint stays visible to later occlusion verification", () => {
  const path = new Float32Array([0, 30, 1000, 1, 900, 1000, 1, 900, 950, 1, 30, 950, 4]);
  const result = collect(list([OPS.constructPath, [OPS.fill, [path], [30, 950, 900, 1000]]]));
  assert.equal(result.paints.length, 1);
  assert.equal(result.paints[0].order, 0);
  close(result.paints[0].bbox, [0.03, 400 / 1400, 0.87, 50 / 1400]);
});

test("P8 malformed transform is reported and never emitted as trusted geometry", () => {
  const result = collect(
    list(
      [OPS.transform, [NaN, 0, 0, 60, 800, 1270]],
      [OPS.paintImageXObject, ["synthetic-image", 1, 1]],
    ),
  );
  assert.equal(result.images[0].kind, "unresolved");
  assert.ok(result.hazards.length > 0);
});

test("P8 pinned PDF runtime null arguments preserve graphics stack", () => {
  const result = collect(
    list(
      [OPS.save, null],
      [OPS.beginText, null],
      [OPS.endText, null],
      [OPS.transform, [100, 0, 0, 60, 800, 1270]],
      [OPS.paintImageXObject, ["synthetic-image", 1, 1]],
      [OPS.restore, null],
    ),
  );
  assert.equal(result.images[0].kind, "image");
  assert.equal(result.hazards.length, 0);
});

test("P8 verified rectangular pending clip preserves fully contained photo", () => {
  const path = new Float32Array([0, 700, 1200, 1, 950, 1200, 1, 950, 1380, 1, 700, 1380, 4]);
  const result = collect(
    list(
      [OPS.save, null],
      [OPS.clip, null],
      [OPS.constructPath, [OPS.endPath, [path], [700, 1200, 950, 1380]]],
      [OPS.transform, [100, 0, 0, 60, 800, 1270]],
      [OPS.paintImageXObject, ["synthetic-image", 1, 1]],
      [OPS.restore, null],
    ),
  );
  assert.equal(result.images[0].kind, "image");
  assert.equal(result.hazards.length, 0);
});

test("P8 photo partially outside a verified clip remains unresolved", () => {
  const path = new Float32Array([0, 820, 1200, 1, 950, 1200, 1, 950, 1380, 1, 820, 1380, 4]);
  const result = collect(
    list(
      [OPS.save, null],
      [OPS.clip, null],
      [OPS.constructPath, [OPS.endPath, [path], [820, 1200, 950, 1380]]],
      [OPS.transform, [100, 0, 0, 60, 800, 1270]],
      [OPS.paintImageXObject, ["synthetic-image", 1, 1]],
      [OPS.restore, null],
    ),
  );
  assert.equal(result.images[0].kind, "unresolved");
});

test("P8 zero stroke opacity cannot fabricate a visible table boundary", () => {
  const path = new Float32Array([0, 30, 1000, 1, 900, 1000]);
  const result = collect(
    list(
      [OPS.setGState, [[["CA", 0]]]],
      [OPS.constructPath, [OPS.stroke, [path], [30, 1000, 900, 1000]]],
    ),
  );
  assert.equal(result.rules.length, 0);
  assert.equal(result.hazards.length, 0);
});

const emptyReader = {
  length: 1,
  isEmpty: () => true,
  minX: () => 0,
  minY: () => 0,
  maxX: () => 0,
  maxY: () => 0,
};
test("P8 empty painted whitespace has no document-wide hazard", () => {
  const result = collectPageStructure(
    list([OPS.showText, [[{ unicode: " " }, 20, { unicode: "\t" }]]]),
    viewport,
    OPS,
    emptyReader,
  );
  assert.equal(result.hazards.length, 0);
  assert.equal(result.textPaints.length, 0);
});
test("P8 empty painted nonblank glyph remains blocked", () => {
  const result = collectPageStructure(
    list([OPS.showText, [[{ unicode: "가" }]]]),
    viewport,
    OPS,
    emptyReader,
  );
  assert.ok(result.hazards.some((h) => h.reason === "unresolved_text_bbox"));
});

test("P8 documented empty path cannot fabricate rules or opaque paint", () => {
  for (const paint of [OPS.endPath, OPS.stroke, OPS.fill]) {
    const result = collect(list([OPS.constructPath, [paint, [null], null]]));
    assert.equal(result.rules.length, 0);
    assert.equal(result.paints.length, 0);
    assert.equal(result.hazards.length, 0);
  }
});
test("P8 empty clipping path keeps subsequent image unresolved", () => {
  const result = collect(
    list(
      [OPS.clip, null],
      [OPS.constructPath, [OPS.endPath, [null], null]],
      [OPS.transform, [100, 0, 0, 60, 800, 1270]],
      [OPS.paintImageXObject, ["synthetic-image", 1, 1]],
    ),
  );
  assert.ok(result.hazards.length > 0);
  assert.equal(result.images[0].kind, "unresolved");
});
test("P8 inconsistent empty path sentinel remains blocked", () => {
  const result = collect(list([OPS.constructPath, [OPS.stroke, [null], [30, 1000, 900, 1000]]]));
  assert.ok(result.hazards.length > 0);
});
