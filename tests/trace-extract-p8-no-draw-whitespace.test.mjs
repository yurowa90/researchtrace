// TEST ONLY: independent hand-written synthetic fonts and advance calculations.
// This checks the replay callback contract, not browser/PDF.js fillText observation.
import test from "node:test";
import assert from "node:assert/strict";
import { collectTextLayouts } from "../lib/trace/record-extract/pdf-text-layout.ts";

const ERROR = "PDF_TEXT_LAYOUT_NOT_VERIFIED";
const OPS = {
  save: 1,
  restore: 2,
  beginText: 3,
  endText: 4,
  setFont: 5,
  setTextMatrix: 6,
  showText: 7,
  setCharSpacing: 8,
  setWordSpacing: 9,
  setHScale: 10,
  setTextRenderingMode: 11,
  setGState: 12,
};
const viewport = { width: 100, height: 100, transform: [1, 0, 0, -1, 0, 100] };
const font = {
  fontMatrix: [0.001, 0, 0, 0.001, 0, 0],
  vertical: false,
  isType3Font: false,
  remeasure: false,
  isInvalidPDFjsFont: false,
  missingFile: false,
};
const glyph = (unicode, fontChar, width = 500, isSpace = false, isInFont = true) => ({
  unicode,
  fontChar,
  width,
  isSpace,
  isInFont,
  accent: null,
});
const A = glyph("A", "\uE001"),
  B = glyph("B", "\uE002", 600),
  C = glyph("C", "\uE003"),
  ND = glyph(" ", "", 250, true, false),
  SP = glyph(" ", "\uE004", 250, true);
const show = (glyphs) => [OPS.showText, [glyphs]];
function fixture(rows, { proof, fontOverride = {}, charSpacing = 1, wordSpacing = 3 } = {}) {
  const all = [
    [OPS.beginText, null],
    [OPS.setFont, ["F", 10]],
    [OPS.setTextMatrix, [[1, 0, 0, 1, 10, 20]]],
    [OPS.setCharSpacing, [charSpacing]],
    [OPS.setWordSpacing, [wordSpacing]],
    ...rows,
  ];
  return {
    source: { fnArray: all.map(([op]) => op), argsArray: all.map(([, args]) => args) },
    proof:
      proof ??
      all.flatMap(([op], order) =>
        op === OPS.showText ? [{ order, visible: true, bbox: [0, 0, 1, 1] }] : [],
      ),
    font: { ...font, ...fontOverride },
  };
}
const fiveArgs = (f) => [f.source, viewport, OPS, () => f.font, f.proof];
const capture = (f, events) => collectTextLayouts(...fiveArgs(f), (event) => events.push(event));
const fill = (operatorOrder, glyphOrdinal, callOrdinal, g, baseline) => ({
  kind: "fill",
  operatorOrder,
  glyphOrdinal,
  callOrdinal,
  fontRef: "F",
  fontChar: g.fontChar,
  unicode: g.unicode,
  fontSize: 10,
  baseline,
});
const noDraw = (operatorOrder, glyphOrdinal, g, baseline) => ({
  kind: "no-draw-whitespace",
  operatorOrder,
  glyphOrdinal,
  callOrdinal: null,
  fontRef: "F",
  unicode: g.unicode,
  fontSize: 10,
  baseline,
  reason: "pdfjs-isInFont-false",
});
const layoutError = (action) =>
  assert.throws(action, (error) => error instanceof Error && error.message === ERROR);

test("P8 no-draw whitespace advances with kerning char spacing and word spacing without a fill call", () => {
  const f = fixture([show([A, 100, ND, B]), show([C])]),
    before = structuredClone(f),
    events = [],
    items = capture(f, events);
  // A: 10 -> 16; kerning: 16 -> 15; SP: 15 -> 21.5; B: 21.5 -> 28.5.
  assert.deepEqual(events, [
    fill(5, 0, 0, A, [10, 80]),
    noDraw(5, 1, ND, [15, 80]),
    fill(5, 2, 1, B, [21.5, 80]),
    fill(6, 0, 0, C, [28.5, 80]),
  ]);
  assert.deepEqual(
    items.map((item) => item.text),
    ["A B", "C"],
  );
  assert.deepEqual(items, collectTextLayouts(...fiveArgs(f)));
  assert.deepEqual(items, collectTextLayouts(...fiveArgs(f), undefined));
  assert.equal(Object.hasOwn(events[1], "fontChar"), false);
  assert.deepEqual(f, before);
});

test("P8 no-draw whitespace with isSpace false still emits a whitespace event but omits word spacing", () => {
  const g = { ...ND, fontChar: "\uE100", isSpace: false },
    f = fixture([show([A, 100, g, B]), show([C])]),
    events = [];
  capture(f, events);
  assert.deepEqual(events, [
    fill(5, 0, 0, A, [10, 80]),
    noDraw(5, 1, g, [15, 80]),
    fill(5, 2, 1, B, [18.5, 80]),
    fill(6, 0, 0, C, [25.5, 80]),
  ]);
  assert.equal(Object.hasOwn(events[1], "fontChar"), false);
});

for (const [label, values, expected, nextX, raw] of [
  ["leading", [ND, A], [noDraw(5, 0, ND, [10, 80]), fill(5, 1, 0, A, [16.5, 80])], 22.5, " A"],
  ["trailing", [A, ND], [fill(5, 0, 0, A, [10, 80]), noDraw(5, 1, ND, [16, 80])], 22.5, "A "],
  [
    "consecutive",
    [A, ND, ND, B],
    [
      fill(5, 0, 0, A, [10, 80]),
      noDraw(5, 1, ND, [16, 80]),
      noDraw(5, 2, ND, [22.5, 80]),
      fill(5, 3, 1, B, [29, 80]),
    ],
    36,
    "A  B",
  ],
])
  test(`P8 no-draw whitespace preserves ${label} whitespace and source ordinals`, () => {
    const f = fixture([show(values), show([C])]),
      events = [],
      items = capture(f, events);
    assert.deepEqual(events, [...expected, fill(6, 0, 0, C, [nextX, 80])]);
    assert.equal(items[0].text, raw);
  });

test("P8 no-draw whitespace-only shows need no paint proof and return no text layout item", () => {
  const f = fixture([show([ND, ND]), show([ND]), show([100]), show([])], { proof: [] }),
    events = [];
  assert.deepEqual(capture(f, events), []);
  assert.deepEqual(events, [
    noDraw(5, 0, ND, [10, 80]),
    noDraw(5, 1, ND, [16.5, 80]),
    noDraw(6, 0, ND, [23, 80]),
  ]);
});

test("P8 no-draw contract retains filled whitespace as a fill event and increments its call ordinal", () => {
  const events = [];
  capture(fixture([show([A, SP, B]), show([C])]), events);
  assert.deepEqual(events, [
    fill(5, 0, 0, A, [10, 80]),
    fill(5, 1, 1, SP, [16, 80]),
    fill(5, 2, 2, B, [22.5, 80]),
    fill(6, 0, 0, C, [29.5, 80]),
  ]);
});
test("P8 no-draw and filled whitespace retain distinct call ordinals in the same show", () => {
  const events = [];
  capture(fixture([show([100, ND, SP, -200, ND, A]), show([SP, ND, B])]), events);
  assert.deepEqual(events, [
    noDraw(5, 0, ND, [9, 80]),
    fill(5, 1, 0, SP, [15.5, 80]),
    noDraw(5, 2, ND, [24, 80]),
    fill(5, 3, 1, A, [30.5, 80]),
    fill(6, 0, 0, SP, [36.5, 80]),
    noDraw(6, 1, ND, [43, 80]),
    fill(6, 2, 1, B, [49.5, 80]),
  ]);
});

for (const fontChar of ["", "A", " ", "\uE100", "\u{F0001}"])
  test(`P8 no-draw whitespace accepts empty or single-scalar fontChar ${JSON.stringify(fontChar)}`, () => {
    const g = { ...ND, fontChar },
      events = [];
    assert.deepEqual(capture(fixture([show([g])], { proof: [] }), events), []);
    assert.deepEqual(events, [noDraw(5, 0, g, [10, 80])]);
    assert.equal(Object.hasOwn(events[0], "fontChar"), false);
  });

for (const unicode of ["\t", "\n", "\u00A0", " \t"])
  test(`P8 no-draw whitespace uses Unicode trim classification for ${JSON.stringify(unicode)}`, () => {
    const g = { ...ND, unicode },
      events = [];
    assert.deepEqual(capture(fixture([show([g])], { proof: [] }), events), []);
    assert.deepEqual(events, [noDraw(5, 0, g, [10, 80])]);
  });

for (const [label, fontChar] of [
  ["missing", undefined],
  ["null", null],
  ["nonstring", 32],
  ["two scalars", "AB"],
  ["combining sequence", "e\u0301"],
  ["two supplementary scalars", "\u{F0001}\u{F0002}"],
  ["lone high surrogate", "\uD800"],
  ["lone low surrogate", "\uDC00"],
])
  test(`P8 no-draw whitespace rejects invalid fontChar in callback mode: ${label}`, () => {
    const f = fixture([show([{ ...ND, fontChar }])], { proof: [] });
    assert.deepEqual(collectTextLayouts(...fiveArgs(f)), []);
    layoutError(() => capture(f, []));
  });
test("P8 no-draw contract rejects included whitespace with empty fontChar", () => {
  const f = fixture([show([{ ...SP, fontChar: "" }])], { proof: [] });
  assert.deepEqual(collectTextLayouts(...fiveArgs(f)), []);
  layoutError(() => capture(f, []));
});

for (const unicode of ["A", " A ", "\u200B", "", "\uFFFD", "\uE100", "\uD800"])
  test(`P8 no-draw contract never excuses absent nonblank or invalid Unicode ${JSON.stringify(unicode)}`, () => {
    const f = fixture([show([{ ...ND, unicode }])], { proof: [] }),
      events = [];
    layoutError(() => capture(f, events));
    assert.deepEqual(events, []);
  });
for (const isInFont of [undefined, null, 0, 1, "false", "true"])
  test(`P8 no-draw whitespace rejects unknown isInFont flag ${String(isInFont)}`, () => {
    const events = [];
    layoutError(() => capture(fixture([show([{ ...ND, isInFont }])], { proof: [] }), events));
    assert.deepEqual(events, []);
  });
for (const isSpace of [undefined, null, 0, 1, "false", "true"])
  test(`P8 no-draw whitespace rejects nonboolean isSpace flag ${String(isSpace)}`, () => {
    layoutError(() => capture(fixture([show([{ ...ND, isSpace }])], { proof: [] }), []));
  });

for (const [label, rows] of [
  ["stroke", [[OPS.setTextRenderingMode, [1]]]],
  ["fill-stroke", [[OPS.setTextRenderingMode, [2]]]],
  ["invisible mode", [[OPS.setTextRenderingMode, [3]]]],
  ["zero fill alpha", [[OPS.setGState, [[["ca", 0]]]]]],
  ["fractional fill alpha", [[OPS.setGState, [[["ca", 0.5]]]]]],
  ["unknown blend mode", [[OPS.setGState, [[["BM", "multiply"]]]]]],
])
  test(`P8 no-draw whitespace preserves strict simple-fill state rejection: ${label}`, () => {
    layoutError(() => capture(fixture([...rows, show([ND])], { proof: [] }), []));
  });
test("P8 no-draw whitespace accepts explicitly selected fill mode and opaque alpha", () => {
  const f = fixture([[OPS.setTextRenderingMode, [0]], [OPS.setGState, [[["ca", 1]]]], show([ND])], {
      proof: [],
    }),
    events = [];
  assert.deepEqual(capture(f, events), []);
  assert.deepEqual(events, [noDraw(7, 0, ND, [10, 80])]);
});

for (const [label, fontOverride] of [
  ["vertical", { vertical: true }],
  ["Type3", { isType3Font: true }],
  ["remeasure", { remeasure: true }],
  ["invalid PDF.js font", { isInvalidPDFjsFont: true }],
  ["missing font file", { missingFile: true }],
  ["unknown missing-file flag", { missingFile: "false" }],
  ["null missing-file flag", { missingFile: null }],
])
  test(`P8 no-draw whitespace never hides unsupported font state: ${label}`, () => {
    const events = [];
    layoutError(() => capture(fixture([show([ND])], { proof: [], fontOverride }), events));
    assert.deepEqual(events, []);
  });
for (const accent of [{ fontChar: "x", offset: { x: 0, y: 0 } }, false, ""])
  test(`P8 no-draw whitespace never hides an accent ${JSON.stringify(accent)}`, () => {
    layoutError(() => capture(fixture([show([{ ...ND, accent }])], { proof: [] }), []));
  });
for (const width of [-1, NaN, Infinity])
  test(`P8 no-draw whitespace rejects invalid glyph advance ${String(width)}`, () => {
    layoutError(() => capture(fixture([show([{ ...ND, width }])], { proof: [] }), []));
  });

test("P8 no-draw whitespace callback DTOs and baselines are fresh and mutations cannot change advances", () => {
  const f = fixture([show([A, ND, B]), show([ND])]),
    before = structuredClone(f),
    control = collectTextLayouts(...fiveArgs(f)),
    events = [],
    references = [],
    baselines = [];
  const items = collectTextLayouts(...fiveArgs(f), (event) => {
    events.push(structuredClone(event));
    references.push(event);
    baselines.push(event.baseline);
    event.kind = "changed";
    event.callOrdinal = -1;
    event.glyphOrdinal = -1;
    event.fontChar = "changed";
    event.unicode = "changed";
    event.baseline[0] = -1000;
  });
  assert.deepEqual(events, [
    fill(5, 0, 0, A, [10, 80]),
    noDraw(5, 1, ND, [16, 80]),
    fill(5, 2, 1, B, [22.5, 80]),
    noDraw(6, 0, ND, [29.5, 80]),
  ]);
  assert.equal(new Set(references).size, 4);
  assert.equal(new Set(baselines).size, 4);
  assert.deepEqual(items, control);
  assert.deepEqual(f, before);
});

for (const failure of ["later glyph", "later proof", "unbalanced save"])
  test(`P8 no-draw whitespace earlier events remain provisional on ${failure} failure`, () => {
    const rows = [show([A, ND])];
    if (failure === "later glyph") rows.push(show([{ ...B, width: NaN }]));
    else if (failure === "later proof") rows.push(show([B]));
    else rows.push([OPS.save, null]);
    const f = fixture(rows);
    if (failure === "later proof") f.proof = f.proof.filter((proof) => proof.order === 5);
    const events = [];
    let result;
    layoutError(() => {
      result = capture(f, events);
    });
    assert.equal(result, undefined);
    assert.deepEqual(events.slice(0, 2), [fill(5, 0, 0, A, [10, 80]), noDraw(5, 1, ND, [16, 80])]);
    assert.equal(events.length, failure === "later proof" ? 3 : 2);
  });
test("P8 no-draw whitespace callback failure exposes only the fixed error and returns no partial layout", () => {
  const f = fixture([show([A, ND, B])]),
    events = [];
  let result;
  layoutError(() => {
    result = collectTextLayouts(...fiveArgs(f), (event) => {
      events.push(event);
      if (event.kind === "no-draw-whitespace") throw new Error("synthetic no-draw callback detail");
    });
  });
  assert.equal(result, undefined);
  assert.deepEqual(events, [fill(5, 0, 0, A, [10, 80]), noDraw(5, 1, ND, [16, 80])]);
});

// Tiny positive widths stay inside the 100x100 page. Limits are not tested by
// accidentally overflowing the page or substituting a smaller test-only limit.
const tiny = { ...ND, width: 0.00001, isSpace: false };
test("P8 no-draw whitespace accepts exactly 50000 source objects without paint proof", () => {
  const f = fixture([show(Array.from({ length: 50_000 }, () => ({ ...tiny })))], {
      proof: [],
      charSpacing: 0,
      wordSpacing: 0,
    }),
    events = [];
  assert.deepEqual(capture(f, events), []);
  assert.equal(events.length, 50_000);
  assert.deepEqual(events[0], noDraw(5, 0, tiny, [10, 80]));
  assert.equal(events.at(-1).glyphOrdinal, 49_999);
  assert.ok(
    events.every((event) => event.callOrdinal === null && !Object.hasOwn(event, "fontChar")),
  );
});
test("P8 no-draw whitespace rejects 50001 source objects before invoking a callback", () => {
  const f = fixture([show(Array.from({ length: 50_001 }, () => ({ ...tiny })))], {
      proof: [],
      charSpacing: 0,
      wordSpacing: 0,
    }),
    events = [];
  layoutError(() => capture(f, events));
  assert.deepEqual(events, []);
});
