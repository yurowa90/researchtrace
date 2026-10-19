// Public synthetic source layout only. Slots are NOT natural-font metrics,
// pixel contribution evidence, or permission to exempt overlapping glyphs.
import test from "node:test";
import assert from "node:assert/strict";
import { collectTextLayouts } from "../lib/trace/record-extract/pdf-text-layout.ts";

const OPS = {
  save: 1,
  restore: 2,
  transform: 3,
  beginText: 4,
  endText: 5,
  setFont: 6,
  setTextMatrix: 7,
  showText: 8,
  setCharSpacing: 9,
  setWordSpacing: 10,
  setHScale: 11,
  setTextRise: 12,
  setTextRenderingMode: 13,
};
const glyph = (unicode, width, extra = {}) => ({
  unicode,
  fontChar: unicode,
  width,
  isSpace: unicode === " ",
  isInFont: true,
  accent: null,
  ...extra,
});
const A = () => glyph("A", 500),
  B = () => glyph("B", 600);
function run(sequence, options = {}) {
  const font = {
    fontMatrix: [0.001, 0, 0, 0.001, 0, 0],
    vertical: false,
    isType3Font: false,
    remeasure: false,
    isInvalidPDFjsFont: false,
    missingFile: false,
  };
  const rows = [
    ...(options.prefix ?? []),
    [OPS.beginText, null],
    [OPS.setFont, ["F", 10]],
    [OPS.setTextMatrix, [[1, 0, 0, 1, 10, 20]]],
    ...(options.state ?? []),
    [OPS.showText, [sequence]],
  ];
  const source = { fnArray: rows.map((r) => r[0]), argsArray: rows.map((r) => r[1]) };
  const events = [];
  const callback = (event) => events.push(event);
  collectTextLayouts(
    source,
    { width: 200, height: 200, transform: [1, 0, 0, -1, 0, 200] },
    OPS,
    () => font,
    [{ order: rows.length - 1, visible: true, bbox: [0, 0, 1, 1] }],
    options.paintMode
      ? { supportedPaints: "fill-and-stroke", onExpectedGlyph: callback }
      : callback,
  );
  return { events, font, source };
}
function slot(event) {
  assert.ok(event.slot, "SOURCE_SLOT_API_MISSING: ExpectedGlyph.slot");
  return event.slot;
}
function position(event, rawIndex, origin, advance, tjBefore = []) {
  const s = slot(event);
  assert.equal(s.rawIndex, rawIndex);
  assert.deepEqual(s.origin, origin);
  assert.deepEqual(s.advance, advance);
  assert.deepEqual(s.tjBefore, tjBefore);
  assert.deepEqual(s.origin, event.baseline);
}

test("source slots preserve unequal pure advances and exact source state", () => {
  const { events } = run([A(), B()]);
  assert.equal(events.length, 2);
  position(events[0], 0, [10, 180], [5, 0]);
  position(events[1], 1, [15, 180], [6, 0]);
  assert.deepEqual(slot(events[0]).state, {
    fontRef: "F",
    fontSize: 10,
    fontMatrix: [0.001, 0, 0, 0.001, 0, 0],
    deviceTextMatrix: [1, 0, 0, -1, 10, 180],
    hscale: 1,
    charSpacing: 0,
    wordSpacing: 0,
    rise: 0,
    mode: 0,
    fillAlpha: 1,
    strokeAlpha: 1,
  });
});

for (const [value, origin, textDelta] of [
  [-200, [17, 180], 2],
  [200, [13, 180], -2],
])
  test("source slot keeps TJ " + value + " separate from advance", () => {
    const { events } = run([A(), value, B()]);
    position(events[0], 0, [10, 180], [5, 0]);
    position(events[1], 2, origin, [6, 0], [{ rawIndex: 1, value, textDelta }]);
  });

test("character and word spacing affect origins but never widen pure glyph advance", () => {
  const { events } = run([A(), glyph(" ", 250), B()], {
    state: [
      [OPS.setCharSpacing, [1]],
      [OPS.setWordSpacing, [2]],
    ],
  });
  position(events[0], 0, [10, 180], [5, 0]);
  position(events[1], 1, [16, 180], [2.5, 0]);
  position(events[2], 2, [21.5, 180], [6, 0]);
  assert.equal(slot(events[1]).state.charSpacing, 1);
  assert.equal(slot(events[1]).state.wordSpacing, 2);
});

test("horizontal scale transforms pure advance while retaining source hscale", () => {
  const { events } = run([A(), B()], { state: [[OPS.setHScale, [50]]] });
  position(events[0], 0, [10, 180], [2.5, 0]);
  position(events[1], 1, [12.5, 180], [3, 0]);
  assert.equal(slot(events[0]).state.hscale, 0.5);
});

test("device CTM transforms origin and advance without applying translation to advance", () => {
  const { events } = run([A(), B()], { prefix: [[OPS.transform, [2, 0, 0, 3, 7, 11]]] });
  position(events[0], 0, [27, 129], [10, 0]);
  position(events[1], 1, [37, 129], [12, 0]);
  assert.deepEqual(slot(events[0]).state.deviceTextMatrix, [2, 0, 0, -3, 27, 129]);
});

test("slot metadata is deeply frozen and owns source font matrix and TJ entries", () => {
  const { events, font, source } = run([A(), -100, -100, B()]);
  const s = slot(events[1]);
  position(
    events[1],
    3,
    [17, 180],
    [6, 0],
    [
      { rawIndex: 1, value: -100, textDelta: 1 },
      { rawIndex: 2, value: -100, textDelta: 1 },
    ],
  );
  for (const value of [
    s,
    s.origin,
    s.advance,
    s.tjBefore,
    ...s.tjBefore,
    s.state,
    s.state.fontMatrix,
    s.state.deviceTextMatrix,
  ])
    assert.ok(Object.isFrozen(value));
  font.fontMatrix[0] = 1;
  source.argsArray.at(-1)[0][1] = 300;
  assert.equal(s.state.fontMatrix[0], 0.001);
  assert.equal(s.tjBefore[0].value, -100);
});

test("no-draw whitespace retains source slot without inventing a native call", () => {
  const { events } = run([A(), glyph(" ", 250, { fontChar: "", isInFont: false }), B()]);
  assert.equal(events[1].kind, "no-draw-whitespace");
  assert.equal(events[1].callOrdinal, null);
  position(events[1], 1, [15, 180], [2.5, 0]);
  position(events[2], 2, [17.5, 180], [6, 0]);
});

test("nonblank zero advance preserves the existing source layout rejection", () => {
  assert.throws(() => run([glyph("A", 0), B()]), /PDF_TEXT_LAYOUT_NOT_VERIFIED/);
});

test("no-draw zero-advance whitespace keeps a slot without inventing a paint", () => {
  const { events } = run([glyph(" ", 0, { fontChar: "", isInFont: false }), B()]);
  assert.equal(events[0].kind, "no-draw-whitespace");
  assert.equal(events[0].callOrdinal, null);
  position(events[0], 0, [10, 180], [0, 0]);
  position(events[1], 1, [10, 180], [6, 0]);
});

test("paint callback carries same source slot without merging fill and stroke call IDs", () => {
  const { events } = run([A(), B()], { paintMode: true });
  assert.equal(events[0].kind, "paint");
  position(events[0], 0, [10, 180], [5, 0]);
  position(events[1], 1, [15, 180], [6, 0]);
  assert.deepEqual(events[0].paints, [{ kind: "fill", callOrdinal: 0 }]);
  assert.deepEqual(events[1].paints, [{ kind: "fill", callOrdinal: 1 }]);
});

test("slot sideband does not widen unsupported transform acceptance", () => {
  assert.throws(
    () => run([A(), B()], { prefix: [[OPS.transform, [1, 0.1, 0, 1, 0, 0]]] }),
    /PDF_TEXT_LAYOUT_NOT_VERIFIED/,
  );
});
