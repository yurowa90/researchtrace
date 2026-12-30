// Independent source dash-state contract. All text, font bytes and render calls
// are synthetic; the cmap/maxp fixture is not a loadable browser FontFace.
// No PDF/browser, private input, or source-derived paint positions are used.
import test from "node:test";
import assert from "node:assert/strict";
import { collectTextLayouts } from "../lib/trace/record-extract/pdf-text-layout.ts";
import { syntheticInkFont } from "./fixtures/record-extract/synthetic-ink-font.mjs";

const POLICY = "fill-and-stroke";
const LAYOUT_ERROR = "PDF_TEXT_LAYOUT_NOT_VERIFIED";
const OPS = Object.fromEntries(
  [
    "beginText",
    "setFont",
    "setTextMatrix",
    "setTextRenderingMode",
    "showText",
    "setLineWidth",
    "setLineCap",
    "setLineJoin",
    "setMiterLimit",
    "setDash",
    "setGState",
    "save",
    "restore",
    "clip",
    "dependency",
  ].map((name, index) => [name, index + 1]),
);
const VIEW = { width: 100, height: 100, transform: [1, 0, 0, -1, 0, 100] };
const glyph = (extra = {}) => ({
  unicode: "A",
  fontChar: "A",
  width: 500,
  isSpace: false,
  isInFont: true,
  accent: null,
  ...extra,
});
const noDraw = () =>
  glyph({ unicode: " ", fontChar: " ", width: 250, isSpace: true, isInFont: false });
const dash = (array, phase = 0) => [OPS.setDash, [array, phase]];
const gDash = (array, phase = 0) => [OPS.setGState, [[["D", [array, phase]]]]];
const save = () => [OPS.save, null];
const restore = () => [OPS.restore, null];
const textRows = (mode = 1, value = glyph()) => [
  [OPS.beginText, null],
  [OPS.setFont, ["F", 16]],
  [OPS.setTextMatrix, [[1, 0, 0, 1, 20, 20]]],
  [OPS.setTextRenderingMode, [mode]],
  [OPS.showText, [[value]]],
];
function fixture(rows) {
  const source = { fnArray: rows.map(([op]) => op), argsArray: rows.map(([, args]) => args) };
  const font = syntheticInkFont();
  const paints = source.fnArray.flatMap((op, order) =>
    op === OPS.showText ? [{ order, visible: true, bbox: [0, 0, 1, 1] }] : [],
  );
  return { source, font, paints };
}
function capture(rows) {
  const { source, font, paints } = fixture(rows);
  const events = [];
  const items = collectTextLayouts(source, VIEW, OPS, () => font, paints, {
    supportedPaints: POLICY,
    onExpectedGlyph(event) {
      events.push(event);
    },
  });
  return { items, events };
}
const rejectsLayout = (rows) => assert.throws(() => capture(rows), { message: LAYOUT_ERROR });

// Grammar is checked on every assignment, even if reset before a later paint:
// array <=256 entries, finite 0..1e12 elements, finite phase with abs <=1e12.
// Nonempty all-zero patterns are retained, not normalized into solid strokes.
// Only source []/phase 0 may reach a stroke glyph. Fill/no-draw need no solid dash.
const accepted = [
  ["implicit initial solid stroke", textRows(1), ["stroke"]],
  ["implicit initial solid fill-and-stroke", textRows(2), ["fill", "stroke"]],
  ["dash reset before stroke", [dash([3, 2], 1), dash([]), ...textRows(1)], ["stroke"]],
  ["dash reset before fill-and-stroke", [dash([3]), dash([]), ...textRows(2)], ["fill", "stroke"]],
  ["dash and nonzero phase on fill-only", [dash([3, 2], 7), ...textRows(0)], ["fill"]],
  ["all-zero nonempty pattern on fill-only", [dash([0, 0], 5), ...textRows(0)], ["fill"]],
  [
    "all-zero pattern explicitly reset before stroke",
    [dash([0, 0]), dash([]), ...textRows(1)],
    ["stroke"],
  ],
  ["empty pattern nonzero phase on fill-only", [dash([], -2), ...textRows(0)], ["fill"]],
  ["phase reset before stroke", [dash([], 2), dash([], 0), ...textRows(1)], ["stroke"]],
  [
    "q Q restores initial solid dash and phase",
    [save(), dash([3], 7), restore(), ...textRows(1)],
    ["stroke"],
  ],
  [
    "nested q Q restores solid inner state",
    [dash([3]), save(), dash([]), save(), dash([7], 9), restore(), ...textRows(1), restore()],
    ["stroke"],
  ],
  ["gState D reset by setDash", [gDash([3], 1), dash([]), ...textRows(1)], ["stroke"]],
  ["setDash reset by gState D", [dash([3], 1), gDash([]), ...textRows(1)], ["stroke"]],
  ["gState D on fill-only", [gDash([3, 0], -7), ...textRows(0)], ["fill"]],
  [
    "gState D participates in q Q",
    [save(), gDash([2], 6), restore(), ...textRows(2)],
    ["fill", "stroke"],
  ],
  ["256 dash entries on fill-only", [dash(Array(256).fill(1)), ...textRows(0)], ["fill"]],
  [
    "256 entries reset before stroke",
    [dash(Array(256).fill(1)), dash([]), ...textRows(1)],
    ["stroke"],
  ],
  ["numeric upper bound and positive phase", [dash([1e12, 0], 1e12), ...textRows(0)], ["fill"]],
  ["negative phase lower bound", [dash([1], -1e12), ...textRows(0)], ["fill"]],
  ["signed zero is numerically zero", [dash([], -0), ...textRows(1)], ["stroke"]],
];
for (const [name, rows, kinds] of accepted) {
  test(`dash source accepts ${name}`, () => {
    const { items, events } = capture(rows);
    assert.equal(items.length, 1);
    assert.equal(events.length, 1);
    assert.equal(events[0].kind, "paint");
    assert.deepEqual(
      events[0].paints.map((paint) => paint.kind),
      kinds,
    );
  });
}

for (const mode of [1, 2]) {
  for (const [name, prefix] of [
    ["positive pattern", [dash([3, 2])]],
    ["all-zero nonempty pattern", [dash([0, 0])]],
    ["nonzero phase with empty array", [dash([], 1)]],
    ["negative phase with empty array", [dash([], -1)]],
    ["gState positive pattern", [gDash([3])]],
    ["q Q restores dashed outer state", [dash([3], 2), save(), dash([]), restore()]],
    ["q Q restores nonzero outer phase", [dash([], 2), save(), dash([]), restore()]],
  ]) {
    test(`dash source rejects ${name} at mode ${mode} paint`, () =>
      rejectsLayout([...prefix, ...textRows(mode)]));
  }
}

for (const mode of [1, 2]) {
  test(`dash source accepts no-draw whitespace in mode ${mode} without requiring solid stroke state`, () => {
    const { items, events } = capture([dash([3], 2), ...textRows(mode, noDraw())]);
    assert.deepEqual(items, []);
    assert.equal(events.length, 1);
    assert.equal(events[0].kind, "no-draw-whitespace");
    assert.deepEqual(events[0].paints, []);
  });
}
test("dash source does not skip a real stroke call for drawable whitespace", () => {
  rejectsLayout([dash([3]), ...textRows(1, glyph({ unicode: " ", fontChar: " ", isSpace: true }))]);
});
test("dash source leaves beginText and text matrix changes independent of dash state", () => {
  rejectsLayout([dash([3]), ...textRows(1)]);
});
test("dash source restores an outer dash after an inner solid stroke, so the later stroke rejects", () => {
  rejectsLayout([dash([3]), save(), dash([]), ...textRows(1), restore(), ...textRows(1)]);
});

const invalidAssignments = [
  ["negative element", [[-1], 0]],
  ["NaN element", [[NaN], 0]],
  ["infinite element", [[Infinity], 0]],
  ["string element", [["3"], 0]],
  ["null element", [[null], 0]],
  ["element above numeric cap", [[1e12 + 1], 0]],
  ["NaN phase", [[], NaN]],
  ["infinite phase", [[], Infinity]],
  ["string phase", [[], "0"]],
  ["phase above positive cap", [[], 1e12 + 1]],
  ["phase below negative cap", [[], -1e12 - 1]],
  ["257 elements", [Array(257).fill(1), 0]],
  ["missing phase", [[]]],
  ["extra argument", [[], 0, 0]],
  ["null array", [null, 0]],
  ["typed array", [new Uint8Array([1]), 0]],
];
for (const [name, value] of invalidAssignments) {
  for (const via of ["setDash", "gState D"]) {
    test(`dash grammar rejects ${name} through ${via} even before reset and fill-only`, () => {
      const row = via === "setDash" ? [OPS.setDash, value] : [OPS.setGState, [[["D", value]]]];
      rejectsLayout([row, dash([]), ...textRows(0)]);
    });
  }
}

// Actual native dash/phase rejection remains covered by
// tests/trace-extract-p8-glyph-ink-stroke.test.mjs; its native harness is not copied here.
