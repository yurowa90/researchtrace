import test from "node:test";
import assert from "node:assert/strict";
import { createRectClipObserver } from "../lib/trace/record-extract/rect-clip-observer.ts";

// Source-authorizer contracts only; this mock is not native raster evidence.
// Proposed return: existing source fields plus geometry: { segments }.
// Segment coordinates use the fixed viewport, never clamp to the page.
const OPS = { constructPath: 91, stroke: 23, closeStroke: 27, fillStroke: 25 };
function fixture(commands, paint = OPS.stroke) {
  class Path {
    moveTo() {}
    lineTo() {}
    closePath() {}
  }
  const realm = { Path2D: Path };
  const context = {
    getTransform: () => ({ a: 1, b: 0, c: 0, d: -1, e: 0, f: 100 }),
    clip() {},
    save() {},
    restore() {},
  };
  const points = [];
  for (let i = 0; i < commands.length;) {
    const code = commands[i++];
    if (code !== 4) points.push([commands[i++], commands[i++]]);
  }
  const bounds = points.length
    ? [
        Math.min(...points.map((p) => p[0])),
        Math.min(...points.map((p) => p[1])),
        Math.max(...points.map((p) => p[0])),
        Math.max(...points.map((p) => p[1])),
      ]
    : null;
  const source = {
    fnArray: [OPS.constructPath],
    argsArray: [[paint, [commands.length ? [...commands] : null], bounds]],
  };
  const viewport = { width: 100, height: 100, transform: [1, 0, 0, -1, 0, 100] };
  const owner = createRectClipObserver({
    source,
    OPS,
    viewport,
    ownerDocument: { defaultView: realm },
    context,
    supportedGeometry: "source-paths",
    fail() {},
    restorationFailed() {
      assert.fail("restoration failed");
    },
  });
  owner.beforeOperation(0);
  const path = new realm.Path2D();
  for (let i = 0; i < commands.length;) {
    const code = commands[i++];
    if (code === 4) path.closePath();
    else path[code === 0 ? "moveTo" : "lineTo"](commands[i++], commands[i++]);
  }
  return {
    owner,
    path,
    source,
    viewport,
    close() {
      assert.equal(owner.restore(), true);
      assert.equal(realm.Path2D, Path);
    },
  };
}
function segments(result) {
  assert.ok(result.geometry, "SOURCE_SEGMENTS_API_MISSING: verifyGeometryCall.geometry");
  assert.ok(Object.isFrozen(result.geometry));
  assert.ok(Object.isFrozen(result.geometry.segments));
  for (const segment of result.geometry.segments) assert.ok(Object.isFrozen(segment));
  return result.geometry.segments;
}
const segment = (segmentOrdinal, x0, y0, x1, y1) => ({ segmentOrdinal, x0, y0, x1, y1 });
for (const [label, commands, paint, expected] of [
  [
    "explicit Z adds the actual closing edge",
    [0, 10, 10, 1, 90, 10, 1, 90, 90, 4],
    OPS.stroke,
    [
      segment(0, 0.1, 0.9, 0.9, 0.9),
      segment(1, 0.9, 0.9, 0.9, 0.1),
      segment(2, 0.9, 0.1, 0.1, 0.9),
    ],
  ],
  [
    "closeStroke name does not invent Z",
    [0, 10, 10, 1, 90, 10],
    OPS.closeStroke,
    [segment(0, 0.1, 0.9, 0.9, 0.9)],
  ],
  [
    "diagonal and outside-page endpoints remain exact",
    [0, -10, 10, 1, 90, 90],
    OPS.stroke,
    [segment(0, -0.1, 0.9, 0.9, 0.1)],
  ],
  ["M-only stroke has no synthetic segment", [0, 10, 10], OPS.stroke, []],
  ["empty native stroke has no synthetic segment", [], OPS.stroke, []],
])
  test("source segments: " + label, () => {
    const f = fixture(commands, paint);
    try {
      const result = f.owner.verifyGeometryCall("stroke", [f.path]);
      assert.deepEqual(segments(result), expected);
      assert.equal(result.operatorOrder, 0);
      assert.equal(result.callOrdinal, 0);
      assert.equal(result.kind, "geometry-stroke");
      f.owner.finish();
    } finally {
      f.close();
    }
  });
test("source segments: combined paint retains stroke call ID after fill", () => {
  const f = fixture([0, 10, 10, 1, 90, 10, 1, 90, 90, 4], OPS.fillStroke);
  try {
    const fill = f.owner.verifyGeometryCall("fill", [f.path]);
    const stroke = f.owner.verifyGeometryCall("stroke", [f.path]);
    assert.deepEqual(segments(stroke), [
      segment(0, 0.1, 0.9, 0.9, 0.9),
      segment(1, 0.9, 0.9, 0.9, 0.1),
      segment(2, 0.9, 0.1, 0.1, 0.9),
    ]);
    assert.equal(fill.callOrdinal, 0);
    assert.equal(stroke.callOrdinal, 1);
    f.owner.finish();
  } finally {
    f.close();
  }
});

for (const dimension of ["width", "height"])
  test(
    "source segments: post-acquisition " + dimension + " change cannot renormalize geometry",
    () => {
      const f = fixture([0, 10, 10, 1, 90, 10]);
      try {
        f.viewport[dimension] = 200;
        let result;
        try {
          result = f.owner.verifyGeometryCall("stroke", [f.path]);
        } catch (error) {
          // Rejecting a live input mutation is also safe, provided failure latches.
          assert.equal(error.message, "PDF_GLYPH_INK_NOT_VERIFIED");
          assert.throws(() => f.owner.finish(), /PDF_GLYPH_INK_NOT_VERIFIED/);
          return;
        }
        assert.deepEqual(segments(result), [segment(0, 0.1, 0.9, 0.9, 0.9)]);
        f.owner.finish();
      } finally {
        f.close();
      }
    },
  );
test("source segments: a forged path DTO cannot authorize geometry", () => {
  const f = fixture([0, 10, 10, 1, 90, 10]);
  try {
    assert.throws(
      () =>
        f.owner.verifyGeometryCall("stroke", [
          { geometry: { segments: [segment(0, 0.1, 0.9, 0.9, 0.9)] } },
        ]),
      /PDF_GLYPH_INK_NOT_VERIFIED/,
    );
    assert.throws(() => f.owner.finish(), /PDF_GLYPH_INK_NOT_VERIFIED/);
  } finally {
    f.close();
  }
});
test("source segments: owned snapshot cannot conceal subsequent source mutation", () => {
  const f = fixture([0, 10, 10, 1, 90, 10]);
  try {
    const result = f.owner.verifyGeometryCall("stroke", [f.path]);
    const snapshot = segments(result);
    f.source.argsArray[0][1][0][4] = 80;
    assert.deepEqual(snapshot, [segment(0, 0.1, 0.9, 0.9, 0.9)]);
    assert.throws(() => f.owner.finish(), /PDF_GLYPH_INK_NOT_VERIFIED/);
  } finally {
    f.close();
  }
});
