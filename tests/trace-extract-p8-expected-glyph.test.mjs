// Independent Astra contract pretests. All fonts, glyphs and coordinates are synthetic.
import test from "node:test";
import assert from "node:assert/strict";
import { collectTextLayouts } from "../lib/trace/record-extract/pdf-text-layout.ts";

const ERROR = "PDF_TEXT_LAYOUT_NOT_VERIFIED";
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
  moveText: 13,
  setGState: 14,
  setTextRenderingMode: 15,
  dependency: 16,
};
const viewport = { width: 100.25, height: 200.25, transform: [1, 0, 0, -1, 0, 200.25] };
const font = {
  fontMatrix: [0.001, 0, 0, 0.001, 0, 0],
  vertical: false,
  isType3Font: false,
  remeasure: false,
  isInvalidPDFjsFont: false,
  missingFile: false,
};
const glyph = (unicode, fontChar, width = 500, isSpace = false) => ({
  unicode,
  fontChar,
  width,
  isSpace,
  isInFont: true,
  accent: null,
});
const A = glyph("A", "\uE001"),
  B = glyph("B", "\uE002", 600),
  C = glyph("C", "\uE003"),
  SP = glyph(" ", "\uE004", 250, true);
const show = (glyphs) => [OPS.showText, [glyphs]];
const list = (rows) => ({
  fnArray: rows.map(([op]) => op),
  argsArray: rows.map(([, args]) => args),
});
const defaults = [
  [OPS.beginText, null],
  [OPS.setFont, ["F", 10]],
  [OPS.setTextMatrix, [[1, 0, 0, 1, 10, 20]]],
];
const fixture = (rows, options = {}) => {
  const source = list(options.bare ? rows : [...defaults, ...rows]);
  const proof =
    options.proof ??
    source.fnArray.flatMap((op, order) =>
      op === OPS.showText ? [{ order, visible: true, bbox: [0, 0, 1, 1] }] : [],
    );
  return { source, proof, viewport: options.viewport ?? viewport };
};
const fiveArgs = (f) => [f.source, f.viewport, OPS, () => font, f.proof];
const capture = (f, events) => collectTextLayouts(...fiveArgs(f), (event) => events.push(event));
const expected = (operatorOrder, glyphOrdinal, g, baseline, fontRef = "F", fontSize = 10) => ({
  kind: "fill",
  operatorOrder,
  glyphOrdinal,
  callOrdinal: glyphOrdinal,
  fontRef,
  fontChar: g.fontChar,
  unicode: g.unicode,
  fontSize,
  baseline,
});
const layoutError = (action) =>
  assert.throws(action, (error) => error instanceof Error && error.message === ERROR);

test("P8 expected glyph emits literal pre-advance device baselines including spaces", () => {
  const f = fixture(
    [
      [OPS.beginText, null],
      [OPS.transform, [2, 0, 0, 3, 10, 20]],
      [OPS.setFont, ["F", 10]],
      [OPS.setTextMatrix, [[1, 0, 0, 1, 4, 5]]],
      [OPS.moveText, [7, 11]],
      [OPS.setCharSpacing, [1]],
      [OPS.setWordSpacing, [3]],
      [OPS.setHScale, [50]],
      [OPS.setTextRise, [2]],
      show([A, 100, SP, B]),
      show([C]),
    ],
    { bare: true },
  );
  const before = structuredClone(f),
    events = [],
    items = capture(f, events);
  // Hand calculations: M=[2,0,0,-3,18,165.25], baselineY=11+2.
  // These are device coordinates, never normalized by viewport or ceil canvas size.
  assert.deepEqual(events, [
    expected(9, 0, A, [32, 126.25]),
    expected(9, 1, SP, [37, 126.25]),
    expected(9, 2, B, [43.5, 126.25]),
    expected(10, 0, C, [50.5, 126.25]),
  ]);
  assert.deepEqual(items, collectTextLayouts(...fiveArgs(f)));
  assert.deepEqual(
    items.map((item) => item.text),
    ["A B", "C"],
  );
  assert.deepEqual(f, before);
});

test("P8 expected glyph restores font reference size and advance as F G F", () => {
  const g = glyph("B", "\uE005"),
    f = fixture([
      show([A]),
      [OPS.save, null],
      [OPS.setFont, ["G", 20]],
      show([g]),
      [OPS.restore, null],
      show([C]),
    ]),
    events = [];
  capture(f, events);
  assert.deepEqual(events, [
    expected(3, 0, A, [10, 180.25]),
    expected(6, 0, g, [15, 180.25], "G", 20),
    expected(8, 0, C, [15, 180.25]),
  ]);
});

test("P8 expected glyph tracks a font selected through graphics state", () => {
  const f = fixture([[OPS.setGState, [[["Font", ["G", 20]]]]], show([A])]),
    events = [];
  capture(f, events);
  assert.deepEqual(events, [expected(4, 0, A, [10, 180.25], "G", 20)]);
});

test("P8 expected glyph keeps fontSize 200 and advance 100 without applying browser clamp twice", () => {
  const f = fixture(
    [
      [OPS.beginText, null],
      [OPS.setFont, ["F", 200]],
      [OPS.setTextMatrix, [[1, 0, 0, 0.5, 10, 20]]],
      show([A, C]),
    ],
    { bare: true, viewport: { ...viewport, width: 1000 } },
  );
  const events = [];
  capture(f, events);
  // The vertical text scale keeps this large em box inside the synthetic page.
  // Browser font 100 / scale 2 must not change these pre-advance device points.
  assert.deepEqual(events, [
    expected(3, 0, A, [10, 180.25], "F", 200),
    expected(3, 1, C, [110, 180.25], "F", 200),
  ]);
});

test("P8 expected glyph separates PUA fontChar from indivisible multi-Unicode text", () => {
  const ligature = glyph("fi", "\uE100", 400),
    f = fixture([show([ligature])]),
    events = [];
  const items = capture(f, events);
  assert.deepEqual(events, [expected(3, 0, ligature, [10, 180.25])]);
  assert.equal(items[0].text, "fi");
});

test("P8 expected glyph accepts one supplementary scalar as fontChar", () => {
  const g = glyph("A", "\u{F0001}"),
    events = [];
  capture(fixture([show([g])]), events);
  assert.deepEqual(events, [expected(3, 0, g, [10, 180.25])]);
});

test("P8 expected glyph ordinal excludes numeric kerning and resets per showText", () => {
  const f = fixture([show([100, A, -200, C, 50]), show([B])]),
    events = [];
  capture(f, events);
  assert.deepEqual(
    events.map((event) => [event.operatorOrder, event.glyphOrdinal]),
    [
      [3, 0],
      [3, 1],
      [4, 0],
    ],
  );
  assert.deepEqual(events[0].baseline, [9, 180.25]);
});

test("P8 expected glyph emits blank glyph without requiring a whitespace paint proof", () => {
  const f = fixture([show([SP]), show([100]), show([])], { proof: [] }),
    events = [];
  assert.deepEqual(capture(f, events), []);
  assert.deepEqual(events, [expected(3, 0, SP, [10, 180.25])]);
});

test("P8 expected glyph emits no event for non-showText operations", () => {
  const f = fixture([
      [OPS.dependency, [["synthetic-font-resource"]]],
      [OPS.endText, null],
    ]),
    events = [];
  assert.deepEqual(capture(f, events), []);
  assert.deepEqual(events, []);
});

test("P8 expected glyph callback receives fresh DTO and baseline objects", () => {
  const f = fixture([show([A, C]), show([A])]),
    events = [],
    references = [],
    baselines = [],
    control = collectTextLayouts(...fiveArgs(f));
  const items = collectTextLayouts(...fiveArgs(f), (event) => {
    events.push(structuredClone(event));
    references.push(event);
    baselines.push(event.baseline);
    event.fontRef = "mutated";
    event.fontSize = -1;
    event.glyphOrdinal = 999;
    event.baseline[0] = -1000;
    event.baseline[1] = -1000;
  });
  assert.equal(events.length, 3);
  assert.equal(new Set(references).size, 3);
  assert.equal(new Set(baselines).size, 3);
  assert.deepEqual(events, [
    expected(3, 0, A, [10, 180.25]),
    expected(3, 1, C, [15, 180.25]),
    expected(4, 0, A, [20, 180.25]),
  ]);
  assert.deepEqual(items, control);
});

test("P8 expected glyph omitted or undefined callback preserves the five-argument result", () => {
  const withoutFontChar = { ...A };
  delete withoutFontChar.fontChar;
  const f = fixture([show([withoutFontChar]), show([{ ...SP, isInFont: false }])]),
    control = collectTextLayouts(...fiveArgs(f));
  assert.equal(control.length, 1);
  assert.equal(control[0].text, "A");
  assert.deepEqual(collectTextLayouts(...fiveArgs(f), undefined), control);
});

test("P8 expected glyph legacy five-argument stroke and unverified whitespace behavior remains compatible", () => {
  const f = fixture([
    [OPS.setTextRenderingMode, [1]],
    show([A]),
    [OPS.setGState, [[["ca", 0]]]],
    show([{ ...SP, isInFont: false }]),
  ]);
  assert.equal(collectTextLayouts(...fiveArgs(f))[0].text, "A");
});

for (const [name, value] of [
  ["null", null],
  ["boolean", true],
  ["number", 1],
  ["object", {}],
  ["string", "callback"],
])
  test(`P8 expected glyph rejects a nonfunction callback: ${name}`, () => {
    const f = fixture([show([A])]);
    layoutError(() => collectTextLayouts(...fiveArgs(f), value));
  });

for (const [name, value] of [
  ["missing", undefined],
  ["empty", ""],
  ["two scalars", "AB"],
  ["two supplementary scalars", "\u{F0001}\u{F0002}"],
  ["lone high surrogate", "\uD800"],
  ["lone low surrogate", "\uDC00"],
  ["nonstring", 65],
])
  test(`P8 expected glyph rejects invalid fontChar only in callback mode: ${name}`, () => {
    const f = fixture([show([{ ...A, fontChar: value }])]);
    assert.equal(collectTextLayouts(...fiveArgs(f))[0].text, "A");
    layoutError(() => capture(f, []));
  });

for (const [name, rows] of [
  ["stroke mode", [[OPS.setTextRenderingMode, [1]]]],
  ["fill-stroke mode", [[OPS.setTextRenderingMode, [2]]]],
  ["invisible fill", [[OPS.setGState, [[["ca", 0]]]]]],
])
  test(`P8 expected glyph requires visible simple fill even for spaces: ${name}`, () => {
    const f = fixture([...rows, show([SP])], { proof: [] });
    layoutError(() => capture(f, []));
  });

test("P8 expected glyph records explicitly absent whitespace without a draw-call ordinal", () => {
  const f = fixture([show([{ ...SP, isInFont: false }])], { proof: [] });
  assert.deepEqual(collectTextLayouts(...fiveArgs(f)), []);
  const events = [];
  assert.deepEqual(capture(f, events), []);
  assert.deepEqual(events, [
    {
      kind: "no-draw-whitespace",
      operatorOrder: 3,
      glyphOrdinal: 0,
      callOrdinal: null,
      fontRef: "F",
      unicode: " ",
      fontSize: 10,
      baseline: [10, 180.25],
      reason: "pdfjs-isInFont-false",
    },
  ]);
});

test("P8 expected glyph callback mode preserves existing Unicode validation", () => {
  for (const unicode of ["", "\uE100", "\uD800", "\uFFFD"])
    layoutError(() => capture(fixture([show([{ ...A, unicode }])]), []));
});

test("P8 expected glyph callback errors become the fixed public error", () => {
  const f = fixture([show([A])]);
  for (const thrown of [new Error("synthetic callback detail"), "synthetic callback detail", null])
    layoutError(() =>
      collectTextLayouts(...fiveArgs(f), () => {
        throw thrown;
      }),
    );
});

test("P8 expected glyph second callback failure never returns partial layout items", () => {
  const f = fixture([show([A, C])]),
    events = [];
  let result;
  layoutError(() => {
    result = collectTextLayouts(...fiveArgs(f), (event) => {
      events.push(event);
      if (events.length === 2) throw new Error("synthetic second callback failure");
    });
  });
  assert.equal(result, undefined);
  assert.deepEqual(
    events.map((event) => event.glyphOrdinal),
    [0, 1],
  );
});

for (const failure of ["later glyph", "later proof", "unbalanced save"])
  test(`P8 expected glyph earlier events remain provisional on ${failure} failure`, () => {
    const rows = [show([A])];
    if (failure === "later glyph") rows.push(show([{ ...B, width: NaN }]));
    else if (failure === "later proof") rows.push(show([B]));
    else rows.push([OPS.save, null]);
    const f = fixture(rows);
    if (failure === "later proof") f.proof = f.proof.filter((proof) => proof.order === 3);
    const events = [];
    let result;
    layoutError(() => {
      result = capture(f, events);
    });
    assert.equal(result, undefined);
    // The caller discards all events when replay throws; emitted callbacks cannot be rolled back.
    assert.deepEqual(events[0], expected(3, 0, A, [10, 180.25]));
  });

test("P8 expected glyph rejects malformed proof before emitting any callback", () => {
  const f = fixture([show([A])], {
    proof: [{ order: 0, visible: true, bbox: [0, 0, 1, 1] }],
  });
  const events = [];
  layoutError(() => capture(f, events));
  assert.deepEqual(events, []);
});
