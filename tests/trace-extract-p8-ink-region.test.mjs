// TEST ONLY: closed device-pixel coverage model; hand-computed integers.
import test from "node:test";
import assert from "node:assert/strict";
import {
  pixelSpan,
  mayShareBoxes,
  mayShareCapsuleBox,
  lineStrokeRegion,
} from "../lib/trace/record-extract/ink-region.ts";

const base = Object.freeze({
  commands: [
    [0, 10, 10],
    [1, 20, 20],
  ],
  transform: [1, 0, 0, 1, 0, 0],
  lineWidth: 2,
  lineCap: "round",
  lineDash: [],
  lineDashOffset: 0,
  globalAlpha: 1,
  globalCompositeOperation: "source-over",
  filter: "none",
  shadowColor: "rgba(0, 0, 0, 0)",
  shadowBlur: 0,
  shadowOffsetX: 0,
  shadowOffsetY: 0,
  strokeStyle: "#000000",
});
const region = (patch = {}) => lineStrokeRegion({ ...base, ...patch });
const glyph = [10.2, 10.2, 15.8, 15.8];

test("P8 ink pixelSpan rounds outward and keeps zero-area touches", () => {
  assert.deepEqual(pixelSpan(glyph), [10, 10, 15, 15]);
  assert.deepEqual(pixelSpan([16, 10, 30, 20]), [15, 9, 30, 20]);
  assert.deepEqual(pixelSpan([16.1, 10, 30, 20]), [16, 9, 30, 20]);
});

for (const [fill, share] of [
  [[17.5, 10, 30, 20], false],
  [[16.1, 10, 30, 20], false], // geometric gap 0.3px, no common pixel
  [[15.9, 10, 30, 20], true], // geometric gap 0.1px, common pixel column 15
  [[16, 10, 30, 20], true], // zero-area touch is conservatively shared
])
  test(`P8 ink fill ${fill} vs glyph shares=${share}`, () => {
    assert.equal(mayShareBoxes(glyph, fill), share);
    assert.equal(mayShareBoxes(fill, glyph), share);
  });

test("P8 ink line region uses observed transform and width only", () => {
  assert.deepEqual(region(), { p: [10, 10], q: [20, 20], r: 1 });
  assert.deepEqual(region({ lineCap: "butt" }), { p: [10, 10], q: [20, 20], r: 1 });
  assert.deepEqual(region({ lineDash: [2, 2], lineDashOffset: -1 }), {
    p: [10, 10],
    q: [20, 20],
    r: 1,
  });
  assert.deepEqual(
    region({
      commands: [
        [0, 5, 5],
        [1, 10, 10],
      ],
      transform: [2, 0, 0, -2, 0, 200],
      lineWidth: 1,
    }),
    { p: [10, 190], q: [20, 180], r: 1 },
  );
  // Pinned PDF.js minimum-width rescale may land a rounding step below one pixel.
  assert.equal(region({ lineWidth: 0.5 }).r, 0.5);
  assert.equal(region({ lineWidth: 1 - 2 ** -40 }).r, 0.5);
});

for (const [name, patch] of [
  ["square cap", { lineCap: "square" }],
  ["non-uniform", { transform: [2, 0, 0, 3, 0, 0] }],
  ["shear", { transform: [1, 0.5, 0, 1, 0, 0] }],
  ["closed", { commands: [[0, 10, 10], [1, 20, 20], [4]] }],
  [
    "two subpaths",
    {
      commands: [
        [0, 10, 10],
        [1, 20, 20],
        [0, 30, 30],
        [1, 40, 40],
      ],
    },
  ],
  [
    "two segments",
    {
      commands: [
        [0, 10, 10],
        [1, 20, 20],
        [1, 30, 10],
      ],
    },
  ],
  [
    "degenerate",
    {
      commands: [
        [0, 10, 10],
        [1, 10, 10],
      ],
    },
  ],
  ["zero width", { lineWidth: 0 }],
  ["NaN width", { lineWidth: NaN }],
  ["partial alpha", { globalAlpha: 0.5 }],
  ["copy", { globalCompositeOperation: "copy" }],
  ["destination-in", { globalCompositeOperation: "destination-in" }],
  ["filter", { filter: "blur(1px)" }],
  ["shadow", { shadowColor: "#000000", shadowOffsetX: 3 }],
  ["pattern", { strokeStyle: {} }],
])
  test(`P8 ink unsupported line stroke ${name} has no local region`, () => {
    assert.equal(region(patch), null);
  });

for (const [box, lineWidth, share] of [
  [[60, 60, 70, 70], 2, false],
  [[14, 14, 16, 16], 2, true],
  [[20.75, 19.95, 20.85, 20.05], 2, true], // round end only
  [[17, 12, 18, 13], 2, false], // pixel-closed distance sqrt(2) > 1
  [[17, 12, 18, 13], 6, true], // centre line outside; thick outline 2.83 <= 3
  [[21.5, 19.5, 22, 20.5], 2.4, true], // geometric gap 0.3, common pixel column 21
  [[22.5, 19.5, 23, 20.5], 2.4, false],
])
  test(`P8 ink capsule w=${lineWidth} vs ${box} shares=${share}`, () => {
    assert.equal(mayShareCapsuleBox(region({ lineWidth }), box), share);
  });

for (const length of [-1, NaN, 1.5, 257])
  test(`P8 ink dash rejects malformed captured length ${length}`, () => {
    const lineDash = new Proxy([], {
      get(target, key, receiver) {
        return key === "length" ? length : Reflect.get(target, key, receiver);
      },
    });
    assert.equal(region({ lineDash }), null);
  });

test("P8 ink dash uses one captured bound despite a changing length getter", () => {
  let lengthReads = 0;
  let entryReads = 0;
  const lineDash = new Proxy([], {
    get(target, key, receiver) {
      if (key === "length") return lengthReads++ === 0 ? 0 : 257;
      if (typeof key === "string" && /^\d+$/u.test(key)) {
        entryReads++;
        return 0;
      }
      return Reflect.get(target, key, receiver);
    },
  });
  assert.notEqual(region({ lineDash }), null);
  assert.equal(lengthReads, 1);
  assert.equal(entryReads, 0);
});
