// TEST ONLY: manual path coordinates and literal conservative stroke hazards.
import test from "node:test";
import assert from "node:assert/strict";
import { collectPageStructure } from "../lib/trace/record-extract/pdf-structure.ts";

const OPS = {
  constructPath: 12,
  stroke: 20,
  closeStroke: 21,
  fill: 22,
  fillStroke: 24,
  endPath: 28,
  clip: 29,
  setGState: 31,
};
const viewport = { page: 1, width: 100, height: 100, transform: [1, 0, 0, -1, 0, 100] };
const expectedHazard = { bbox: [0, 0, 1, 1], reason: "diagonal_stroke", order: 0 };
const diagonalAt = (order) => ({ ...expectedHazard, order });
const diagonal = [0, 10, 20, 1, 30, 40];
const diagonalBounds = [10, 20, 30, 40];
const rectangle = [0, 10, 20, 1, 30, 20, 1, 30, 40, 1, 10, 40, 4];
const path = (paint, data, bounds) => [OPS.constructPath, [paint, [data], bounds]];
function collect(...rows) {
  const operators = {
    fnArray: rows.map(([op]) => op),
    argsArray: rows.map(([, args]) => args),
  };
  const before = JSON.stringify(operators);
  const result = collectPageStructure(operators, viewport, OPS);
  assert.equal(JSON.stringify(operators), before);
  return result;
}
const strokeHazards = (result) =>
  result.hazards.filter((hazard) => hazard.reason === "diagonal_stroke");

test("P8 stroke diagonal M10 20 L30 40 emits one literal whole-page hazard", () => {
  const result = collect(path(OPS.stroke, diagonal, diagonalBounds));
  assert.deepEqual(result.hazards, [expectedHazard]);
  assert.deepEqual(result.rules, []);
  assert.deepEqual(result.paints, []);
});

test("P8 stroke mixed horizontal and diagonal retains its independent horizontal rule", () => {
  const result = collect(path(OPS.stroke, [0, 10, 20, 1, 30, 20, 1, 40, 40], [10, 20, 40, 40]));
  assert.deepEqual(result.hazards, [expectedHazard]);
  assert.deepEqual(result.rules, [{ x0: 0.1, y0: 0.8, x1: 0.3, y1: 0.8 }]);
});

for (const explicit of [false, true])
  test(`P8 stroke ${explicit ? "encoded close" : "closeStroke"} includes its final diagonal segment`, () => {
    const encoded = [0, 10, 20, 1, 30, 20, 1, 30, 40, ...(explicit ? [4] : [])];
    const result = collect(path(explicit ? OPS.stroke : OPS.closeStroke, encoded, diagonalBounds));
    assert.deepEqual(result.hazards, [expectedHazard]);
    assert.deepEqual(result.rules, [
      { x0: 0.1, y0: 0.8, x1: 0.3, y1: 0.8 },
      { x0: 0.3, y0: 0.6, x1: 0.3, y1: 0.8 },
    ]);
  });

test("P8 stroke several diagonals and subpaths emit only one hazard for one path", () => {
  const encoded = [0, 10, 20, 1, 30, 40, 1, 50, 60, 0, 70, 20, 1, 80, 40];
  const result = collect(path(OPS.stroke, encoded, [10, 20, 80, 60]));
  assert.deepEqual(result.hazards, [expectedHazard]);
  assert.deepEqual(result.rules, []);
});

test("P8 stroke separate diagonal paths each retain one hazard", () => {
  const result = collect(
    path(OPS.stroke, diagonal, diagonalBounds),
    path(OPS.stroke, [0, 50, 20, 1, 70, 40], [50, 20, 70, 40]),
  );
  assert.deepEqual(result.hazards, [diagonalAt(0), diagonalAt(1)]);
});

test("P8 stroke zero CA cannot create a diagonal hazard or a visible rule", () => {
  const result = collect(
    [OPS.setGState, [[["CA", 0]]]],
    path(OPS.stroke, diagonal, diagonalBounds),
  );
  assert.deepEqual(result.hazards, []);
  assert.deepEqual(result.rules, []);
  assert.deepEqual(result.paints, []);
});

test("P8 stroke fillStroke with ca zero and CA one still has visible diagonal ink", () => {
  const result = collect(
    [
      OPS.setGState,
      [
        [
          ["ca", 0],
          ["CA", 1],
        ],
      ],
    ],
    path(OPS.fillStroke, diagonal, diagonalBounds),
  );
  assert.deepEqual(result.hazards, [diagonalAt(1)]);
  assert.deepEqual(result.paints, []);
  assert.deepEqual(result.rules, []);
});

test("P8 stroke fillStroke with both alpha values zero remains invisible", () => {
  const result = collect(
    [
      OPS.setGState,
      [
        [
          ["ca", 0],
          ["CA", 0],
        ],
      ],
    ],
    path(OPS.fillStroke, diagonal, diagonalBounds),
  );
  assert.deepEqual(result.hazards, []);
  assert.deepEqual(result.rules, []);
  assert.deepEqual(result.paints, []);
});

test("P8 stroke visible fill with CA zero cannot acquire a stroke-only hazard", () => {
  const result = collect(
    [
      OPS.setGState,
      [
        [
          ["ca", 1],
          ["CA", 0],
        ],
      ],
    ],
    path(OPS.fillStroke, diagonal, diagonalBounds),
  );
  assert.deepEqual(strokeHazards(result), []);
  assert.deepEqual(result.rules, []);
  assert.equal(result.paints.length, 1);
  assert.ok(result.hazards.some((hazard) => hazard.reason === "unresolved_fill"));
});

test("P8 stroke exact axis-aligned rectangle retains four literal rules and no new hazard", () => {
  const result = collect(path(OPS.stroke, rectangle, diagonalBounds));
  assert.deepEqual(result.hazards, []);
  assert.deepEqual(result.rules, [
    { x0: 0.1, y0: 0.8, x1: 0.3, y1: 0.8 },
    { x0: 0.3, y0: 0.6, x1: 0.3, y1: 0.8 },
    { x0: 0.1, y0: 0.6, x1: 0.3, y1: 0.6 },
    { x0: 0.1, y0: 0.6, x1: 0.1, y1: 0.8 },
  ]);
});

for (const paint of ["stroke", "closeStroke", "fillStroke", "endPath"])
  test(`P8 stroke documented empty ${paint} sentinel remains hazard-free`, () => {
    const result = collect(path(OPS[paint], null, null));
    assert.deepEqual(result.hazards, []);
    assert.deepEqual(result.rules, []);
    assert.deepEqual(result.paints, []);
  });

test("P8 stroke empty pending clip keeps its existing failure without a diagonal hazard", () => {
  const result = collect([OPS.clip, null], path(OPS.endPath, null, null));
  assert.deepEqual(strokeHazards(result), []);
  assert.deepEqual(result.hazards, [{ bbox: [0, 0, 1, 1], reason: "unsupported_clip_path" }]);
});

test("P8 stroke verified rectangular pending clip remains valid and produces no stroke rule", () => {
  const result = collect([OPS.clip, null], path(OPS.endPath, rectangle, diagonalBounds));
  assert.deepEqual(result.hazards, []);
  assert.deepEqual(result.rules, []);
});

test("P8 stroke diagonal used with pending clip still reports its visible stroke hazard", () => {
  const result = collect([OPS.clip, null], path(OPS.stroke, diagonal, diagonalBounds));
  assert.deepEqual(strokeHazards(result), [diagonalAt(1)]);
  assert.ok(result.hazards.some((hazard) => hazard.reason === "unsupported_clip_path"));
});

test("P8 stroke partly clipped diagonal retains a whole-page hazard despite unknown geometry", () => {
  const clipPath = [0, 0, 0, 1, 25, 0, 1, 25, 100, 1, 0, 100, 4];
  const result = collect(
    [OPS.clip, null],
    path(OPS.endPath, clipPath, [0, 0, 25, 100]),
    path(OPS.stroke, diagonal, diagonalBounds),
  );
  assert.deepEqual(strokeHazards(result), [diagonalAt(2)]);
  assert.ok(result.hazards.some((hazard) => hazard.reason === "unresolved_path"));
  assert.deepEqual(result.rules, []);
});

test("P8 stroke exactly zero dy remains a horizontal rule without a diagonal hazard", () => {
  const result = collect(path(OPS.stroke, [0, 10, 20, 1, 30, 20], [10, 20, 30, 20]));
  assert.deepEqual(result.hazards, []);
  assert.deepEqual(result.rules, [{ x0: 0.1, y0: 0.8, x1: 0.3, y1: 0.8 }]);
});

for (const dy of [1e-8, -1e-8])
  test(`P8 stroke original nonzero dy ${dy} cannot disappear under normalized axis tolerance`, () => {
    // Native number arrays preserve this delta; Float32Array would round it away.
    const y = 20 + dy;
    assert.notEqual(y, 20);
    const result = collect(
      path(OPS.stroke, [0, 10, 20, 1, 30, y], [10, Math.min(20, y), 30, Math.max(20, y)]),
    );
    assert.deepEqual(strokeHazards(result), [expectedHazard]);
  });

test("P8 stroke hazard saturation retains a whole-page failure within the output bound", () => {
  // Independent Astra review counterexample: each malformed localized fill emits
  // two hazards. A later visible path must never disappear behind the hazard cap.
  const rows = Array.from({ length: 100_000 }, () => path(OPS.fill, [99], [1, 1, 2, 2]));
  rows.push(path(OPS.stroke, diagonal, diagonalBounds));
  const result = collect(...rows);
  assert.equal(result.hazards.length, 200_000);
  assert.ok(
    result.hazards.some(
      (hazard) => hazard.reason === "output_limit" && JSON.stringify(hazard.bbox) === "[0,0,1,1]",
    ),
  );
  assert.deepEqual(result.hazards.at(-1), { bbox: [0, 0, 1, 1], reason: "output_limit" });
  assert.deepEqual(result.rules, []);
});

test("P8 stroke hazard exact cap and immediately preceding diagonal preserve their evidence", () => {
  const rows = Array.from({ length: 100_000 }, () => path(OPS.fill, [99], [1, 1, 2, 2]));
  const exact = collect(...rows);
  assert.equal(exact.hazards.length, 200_000);
  assert.ok(exact.hazards.every((hazard) => hazard.reason !== "output_limit"));
  rows.pop();
  rows.push(path(OPS.stroke, diagonal, diagonalBounds));
  const before = collect(...rows);
  assert.equal(before.hazards.length, 199_999);
  assert.deepEqual(before.hazards.at(-1), diagonalAt(99_999));
});

test("P8 stroke saturated PAGE evidence survives repeated truncation and caller mutation", () => {
  const rows = Array.from({ length: 100_000 }, () => path(OPS.fill, [99], [1, 1, 2, 2]));
  // The loop guard and broken-stack cleanup both call hazard() after saturation.
  // Neither may lose PAGE protection or share the module's PAGE array.
  rows.push(path(OPS.stroke, diagonal, diagonalBounds));
  const first = collect(...rows);
  assert.equal(first.hazards.length, 200_000);
  assert.deepEqual(first.hazards.at(-1), { bbox: [0, 0, 1, 1], reason: "output_limit" });
  first.hazards.at(-1).bbox.fill(0);
  const next = collect(...rows);
  assert.deepEqual(next.hazards.at(-1), { bbox: [0, 0, 1, 1], reason: "output_limit" });
  assert.ok(next.hazards.every((hazard) => hazard.bbox.every(Number.isFinite)));
});

test("P8 stroke diagonal hazard records only its source order and stays whole-page", () => {
  const result = collect(
    path(OPS.stroke, [0, 10, 20, 1, 30, 20], [10, 20, 30, 20]),
    path(OPS.stroke, diagonal, diagonalBounds),
    path(OPS.stroke, [0, 50, 20, 1, 70, 40], [50, 20, 70, 40]),
  );
  assert.deepEqual(strokeHazards(result), [diagonalAt(1), diagonalAt(2)]);
});

test("P8 stroke output_limit replacement never carries a localizable order", () => {
  const rows = Array.from({ length: 100_000 }, () => path(OPS.fill, [99], [1, 1, 2, 2]));
  rows.push(path(OPS.stroke, diagonal, diagonalBounds));
  const last = collect(...rows).hazards.at(-1);
  assert.deepEqual(last, { bbox: [0, 0, 1, 1], reason: "output_limit" });
  assert.equal(Object.hasOwn(last, "order"), false);
});
