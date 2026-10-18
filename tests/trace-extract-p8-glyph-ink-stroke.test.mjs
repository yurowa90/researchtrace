import { syntheticFontRealm } from "./fixtures/record-extract/synthetic-font-face.mjs";
// Independent stroke contract pretests. All glyphs, font bytes and calls are synthetic.
// No browser/PDF renderer runs here; the fixed renderer must be checked separately.
import test from "node:test";
import assert from "node:assert/strict";
import { collectTextLayouts } from "../lib/trace/record-extract/pdf-text-layout.ts";
import { createGlyphInkDocument } from "../lib/trace/record-extract/glyph-ink-observer.ts";
import { syntheticInkFont } from "./fixtures/record-extract/synthetic-ink-font.mjs";

const POLICY = "fill-and-stroke";
const ERROR = "PDF_GLYPH_INK_NOT_VERIFIED";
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
const g = (unicode, extra = {}) => ({
  unicode,
  fontChar: unicode,
  width: 500,
  isSpace: false,
  isInFont: true,
  accent: null,
  ...extra,
});
const A = () => g("A");
const B = () => g("B", { width: 600 });
const missingSpace = () => g(" ", { width: 250, isSpace: true, isInFont: false });
const list = (rows) => ({
  fnArray: rows.map(([op]) => op),
  argsArray: rows.map(([, args]) => args),
});
const viewport = { width: 100.25, height: 100, transform: [1, 0, 0, -1, 0, 100] };
const METRICS = {
  actualBoundingBoxLeft: 1,
  actualBoundingBoxRight: 3,
  actualBoundingBoxAscent: 4,
  actualBoundingBoxDescent: 1,
  width: 8,
};
const TOKEN = Object.freeze({ syntheticPaintReturn: true });
const METHODS = ["fillText", "strokeText", "measureText", "clip", "getLineDash"];

function rows(mode = 2, glyphs = [A()], options = {}) {
  return [
    [OPS.beginText, null],
    [OPS.setFont, ["F", options.size ?? 16]],
    [OPS.setTextMatrix, [options.matrix ?? [1, 0, 0, 1, 20, 20]]],
    [OPS.setTextRenderingMode, [mode]],
    [OPS.setLineWidth, [options.lineWidth ?? 2]],
    [OPS.setLineCap, [options.cap ?? 0]],
    [OPS.setLineJoin, [options.join ?? 0]],
    [OPS.setMiterLimit, [options.miter ?? 3]],
    [OPS.setDash, [options.dash ?? [], options.offset ?? 0]],
    ...(options.extra ?? []),
    [OPS.showText, [glyphs]],
  ];
}
function fixture(sourceRows = rows(), view = viewport) {
  const operators = list(sourceRows);
  const font = syntheticInkFont();
  const paints = operators.fnArray.flatMap((op, order) =>
    op === OPS.showText ? [{ order, visible: true, bbox: [0, 0, 1, 1] }] : [],
  );
  return { operators, font, paints, view };
}
function args(f) {
  return [f.operators, f.view, OPS, () => f.font, f.paints];
}
function capture(f) {
  const events = [];
  const items = collectTextLayouts(...args(f), {
    supportedPaints: POLICY,
    onExpectedGlyph(event) {
      events.push(event);
    },
  });
  return { events, items };
}
const calls = (...entries) =>
  entries.map(([kind, text, x = 0, y = 0, state]) => ({
    kind,
    text,
    x,
    y,
    state,
  }));
const pair = (text = "A", x = 0) => calls(["fill", text, x], ["stroke", text, x]);
const normalize = (box, view = viewport) => [
  box[0] / view.width,
  box[1] / view.height,
  box[2] / view.width,
  box[3] / view.height,
];
function near(actual, expected) {
  assert.ok(Array.isArray(actual), "expected a materialized bbox");
  assert.equal(actual.length, expected.length);
  actual.forEach((v, i) =>
    assert.ok(
      Number.isFinite(v) && Math.abs(v - expected[i]) < 1e-12,
      `coordinate ${i}: ${v} vs ${expected[i]}`,
    ),
  );
}

// A scripted render adapter, not a second text-advance implementation. Every call
// position and matrix in tests is a literal independently chosen fixture value.
function harness(options = {}) {
  const f = fixture(options.rows ?? rows(), options.viewport ?? viewport);
  const fonts = new Set();
  const realm = syntheticFontRealm();
  let face;
  const controller = new AbortController();
  const nativeCalls = [],
    returns = [],
    nativeCaught = [],
    contexts = [];
  let renderCount = 0,
    settled = false,
    cancelCount = 0;
  const proto = {
    fillText(...values) {
      return native("fill", this, values);
    },
    strokeText(...values) {
      return native("stroke", this, values);
    },
    measureText(text) {
      options.onMeasure?.(this, text);
      if (options.measureError) throw options.measureError;
      return { ...METRICS, ...options.metrics };
    },
    clip(...values) {
      nativeCalls.push({ kind: "clip", receiver: this, values });
      return TOKEN;
    },
    getTransform() {
      const [a, b, c, d, e, ff] = this.ctm;
      return { a, b, c, d, e, f: ff };
    },
    getLineDash() {
      return [...this.dash];
    },
  };
  function native(kind, receiver, values) {
    nativeCalls.push({ kind, receiver, values });
    if (options.nativeError && kind === (options.nativeErrorKind ?? "stroke"))
      throw options.nativeError;
    return TOKEN;
  }
  const ownerDocument = {
    defaultView: realm.view,
    fonts,
    createElement(name) {
      assert.equal(name, "canvas");
      let context;
      const canvas = {
        ownerDocument,
        getContext(type) {
          assert.equal(type, "2d");
          return context;
        },
      };
      context = Object.assign(Object.create(proto), {
        canvas,
        font: `16px "${f.font.loadedName}", sans-serif`,
        textAlign: "left",
        textBaseline: "alphabetic",
        direction: "ltr",
        globalAlpha: 1,
        globalCompositeOperation: "source-over",
        filter: "none",
        shadowColor: "rgba(0, 0, 0, 0)",
        shadowBlur: 0,
        shadowOffsetX: 0,
        shadowOffsetY: 0,
        fillStyle: "#000000",
        strokeStyle: "#000000",
        letterSpacing: "0px",
        wordSpacing: "0px",
        fontStretch: "normal",
        fontVariantCaps: "normal",
        fontKerning: "auto",
        textRendering: "auto",
        lineWidth: 2,
        lineCap: "butt",
        lineJoin: "miter",
        miterLimit: 3,
        dash: [],
        lineDashOffset: 0,
        ctm: [1, 0, 0, 1, 20, 80],
        ...options.state,
      });
      if (options.ownMethods)
        for (const method of METHODS)
          Object.defineProperty(context, method, {
            value: proto[method],
            configurable: true,
            writable: true,
            enumerable: false,
          });
      context.originalDescriptors = Object.fromEntries(
        METHODS.map((name) => [name, Object.getOwnPropertyDescriptor(context, name)]),
      );
      for (const axis of ["width", "height"]) {
        let value = 0;
        Object.defineProperty(canvas, axis, {
          configurable: true,
          enumerable: true,
          get() {
            return value;
          },
          set(next) {
            if (next === 0) {
              for (const method of METHODS)
                assert.deepEqual(
                  Object.getOwnPropertyDescriptor(context, method),
                  context.originalDescriptors[method],
                  "restore before bitmap reset",
                );
              assert.equal(settled, true, "release only after render settles");
            }
            value = next;
          },
        });
      }
      contexts.push(context);
      return canvas;
    },
  };
  const input = {
    operators: f.operators,
    OPS,
    viewport: f.view,
    signal: controller.signal,
    supportedPaints: POLICY,
    resolveFont() {
      return f.font;
    },
    getTextPaints() {
      assert.equal(settled, true);
      return f.paints;
    },
    render({ canvas, context, operationsFilter }) {
      renderCount++;
      assert.equal(canvas.getContext("2d"), context);
      const promise = Promise.resolve()
        .then(async () => {
          face ??= new realm.view.FontFace(f.font.loadedName, f.font.data, {});
          fonts.add(face);
          let showIndex = 0;
          for (let order = 0; order < f.operators.fnArray.length; order++) {
            assert.equal(operationsFilter(order), true);
            if (f.operators.fnArray[order] !== OPS.showText) continue;
            const script = options.scripts?.[showIndex++] ?? options.calls ?? pair();
            for (const call of script) {
              if (call.state) Object.assign(context, call.state);
              const receiver = call.otherReceiver ? Object.create(context) : context;
              try {
                returns.push(
                  Reflect.apply(
                    context[`${call.kind}Text`],
                    receiver,
                    call.values ?? [call.text, call.x, call.y],
                  ),
                );
              } catch (error) {
                nativeCaught.push(error);
                throw error;
              }
              options.afterCall?.({ context, controller, calls: nativeCalls });
            }
          }
          if (options.renderError) throw options.renderError;
        })
        .finally(() => {
          settled = true;
        });
      return {
        promise,
        cancel() {
          cancelCount++;
        },
      };
    },
  };
  if (options.legacy) delete input.supportedPaints;
  return {
    input,
    ownerDocument,
    nativeCalls,
    returns,
    nativeCaught,
    contexts,
    get renderCount() {
      return renderCount;
    },
    get cancelCount() {
      return cancelCount;
    },
    assertRestored() {
      for (const context of contexts)
        for (const name of METHODS)
          assert.deepEqual(
            Object.getOwnPropertyDescriptor(context, name),
            context.originalDescriptors[name],
          );
    },
  };
}
async function observe(h) {
  const doc = createGlyphInkDocument(h.ownerDocument);
  try {
    return await doc.observePage(h.input);
  } finally {
    doc.dispose();
    h.assertRestored();
  }
}
async function rejected(h, nativeCount) {
  await assert.rejects(observe(h), (e) => e instanceof Error && e.message === ERROR);
  if (nativeCount !== undefined) {
    assert.equal(h.renderCount, 1, "exercise the actual-call guard, not an earlier mode rejection");
    assert.equal(h.nativeCalls.length, nativeCount, "every scripted native call is delegated once");
  }
}
const paintSummary = (result) =>
  result.glyphs.map((glyph) => ({
    glyphOrdinal: glyph.glyphOrdinal,
    paints: glyph.paints.map(({ kind, callOrdinal }) => ({ kind, callOrdinal })),
  }));

test("P8 stroke preserves five-argument mode 1/2 layouts", () => {
  for (const mode of [1, 2])
    assert.equal(collectTextLayouts(...args(fixture(rows(mode))))[0].text, "A");
});
test("P8 stroke preserves six-argument function rejection of mode 1/2", () => {
  for (const mode of [1, 2])
    assert.throws(
      () => collectTextLayouts(...args(fixture(rows(mode))), () => {}),
      (e) => e.message === LAYOUT_ERROR,
    );
});
test("P8 stroke preserves legacy fill callback DTO", () => {
  const events = [];
  collectTextLayouts(...args(fixture(rows(0))), (e) => events.push(e));
  assert.equal(events[0].kind, "fill");
  assert.equal(events[0].callOrdinal, 0);
  assert.equal(Object.hasOwn(events[0], "paints"), false);
});
test("P8 stroke object callback emits one stroke paint per glyph", () => {
  const { events } = capture(fixture(rows(1, [A(), B()])));
  assert.deepEqual(
    events.map((e) => [e.kind, e.glyphOrdinal, e.baseline, e.paints]),
    [
      ["paint", 0, [20, 80], [{ kind: "stroke", callOrdinal: 0 }]],
      ["paint", 1, [28, 80], [{ kind: "stroke", callOrdinal: 1 }]],
    ],
  );
});
test("P8 stroke object callback emits interleaved fill/stroke ordinals", () => {
  const { events } = capture(fixture(rows(2, [A(), B()])));
  assert.deepEqual(
    events.map((e) => e.paints),
    [
      [
        { kind: "fill", callOrdinal: 0 },
        { kind: "stroke", callOrdinal: 1 },
      ],
      [
        { kind: "fill", callOrdinal: 2 },
        { kind: "stroke", callOrdinal: 3 },
      ],
    ],
  );
});
test("P8 stroke no-draw event preserves kerning advance and source ordinal", () => {
  const { events } = capture(fixture(rows(2, [A(), 100, missingSpace(), B()])));
  assert.deepEqual(
    events.map((e) => e.glyphOrdinal),
    [0, 1, 2],
  );
  assert.equal(events[1].kind, "no-draw-whitespace");
  assert.equal(events[1].reason, "pdfjs-isInFont-false");
  assert.deepEqual(events[1].paints, []);
  near(events[1].baseline, [26.4, 80]);
  near(events[2].baseline, [30.4, 80]);
  assert.deepEqual(
    events[2].paints.map((p) => p.callOrdinal),
    [2, 3],
  );
});
test("P8 stroke observer remains fill-only without opt-in", async () => {
  const h = harness({ legacy: true });
  await rejected(h);
  assert.equal(h.renderCount, 0);
});
test("P8 stroke opt-in fill returns new paints DTO", async () => {
  const result = await observe(harness({ rows: rows(0), calls: calls(["fill", "A"]) }));
  assert.deepEqual(paintSummary(result), [
    { glyphOrdinal: 0, paints: [{ kind: "fill", callOrdinal: 0 }] },
  ]);
  near(result.glyphs[0].paints[0].bbox, normalize([19, 76, 4, 5]));
});
test("P8 stroke-only observer binds actual stroke to glyph", async () => {
  const h = harness({ rows: rows(1), calls: calls(["stroke", "A"]) });
  const result = await observe(h);
  assert.deepEqual(paintSummary(result), [
    { glyphOrdinal: 0, paints: [{ kind: "stroke", callOrdinal: 0 }] },
  ]);
  near(result.glyphs[0].paints[0].bbox, normalize([16, 73, 10, 11]));
  assert.deepEqual(h.returns, [TOKEN]);
});
test("P8 stroke mode 2 pairs paints without merging distinct glyphs", async () => {
  const h = harness({ rows: rows(2, [A(), B()]), calls: [...pair(), ...pair("B", 8)] });
  const result = await observe(h);
  assert.deepEqual(paintSummary(result), [
    {
      glyphOrdinal: 0,
      paints: [
        { kind: "fill", callOrdinal: 0 },
        { kind: "stroke", callOrdinal: 1 },
      ],
    },
    {
      glyphOrdinal: 1,
      paints: [
        { kind: "fill", callOrdinal: 2 },
        { kind: "stroke", callOrdinal: 3 },
      ],
    },
  ]);
  near(result.glyphs[1].paints[1].bbox, normalize([24, 73, 10, 11]));
  assert.equal(h.nativeCalls.length, 4);
});
test("P8 stroke missing space emits no paint but keeps later baseline", async () => {
  const result = await observe(
    harness({
      rows: rows(2, [A(), 100, missingSpace(), B()]),
      calls: [...pair(), ...pair("B", 10.4)],
    }),
  );
  assert.deepEqual(
    result.glyphs.map((e) => e.glyphOrdinal),
    [0, 1, 2],
  );
  assert.equal(result.glyphs[1].operatorOrder, result.glyphs[0].operatorOrder);
  assert.equal(result.glyphs[1].fontRef, "F");
  assert.equal(result.glyphs[1].unicode, " ");
  assert.deepEqual(result.glyphs[1].paints, []);
  assert.deepEqual(
    result.glyphs[2].paints.map((p) => p.callOrdinal),
    [2, 3],
  );
  near(result.glyphs[2].paints[1].bbox, normalize([26.4, 73, 10, 11]));
});

for (const mode of [0, 1, 2]) {
  test(`P8 stroke no-draw manifest retains whitespace-only mode ${mode}`, async () => {
    const h = harness({ rows: rows(mode, [missingSpace(), missingSpace()]), calls: [] });
    const result = await observe(h);
    assert.equal(h.renderCount, 1);
    assert.equal(h.cancelCount, 0);
    assert.deepEqual(h.nativeCalls, [], "no-draw glyphs must not invent native paint calls");
    assert.deepEqual(result.layoutItems, []);
    assert.deepEqual(
      result.glyphs.map(({ operatorOrder, glyphOrdinal, fontRef, unicode, paints }) => ({
        operatorOrder,
        glyphOrdinal,
        fontRef,
        unicode,
        paints,
      })),
      [
        { operatorOrder: 9, glyphOrdinal: 0, fontRef: "F", unicode: " ", paints: [] },
        { operatorOrder: 9, glyphOrdinal: 1, fontRef: "F", unicode: " ", paints: [] },
      ],
    );
    for (const context of h.contexts) {
      assert.equal(context.canvas.width, 0);
      assert.equal(context.canvas.height, 0);
    }
  });
}

test("P8 stroke legacy no-draw preserves the default fill-only DTO", async () => {
  const h = harness({
    legacy: true,
    rows: rows(0, [A(), 100, missingSpace(), B()]),
    calls: calls(["fill", "A"], ["fill", "B", 10.4]),
  });
  const result = await observe(h);
  assert.equal(h.nativeCalls.length, 2);
  assert.deepEqual(
    result.glyphs.map((glyph) => glyph.glyphOrdinal),
    [0, 2],
  );
  assert.deepEqual(
    result.glyphs.map((glyph) => glyph.callOrdinal),
    [0, 1],
  );
  assert.ok(result.glyphs.every((glyph) => !("paints" in glyph)));
  near(result.glyphs[1].bbox, normalize([29.4, 76, 4, 5]));
});

for (const [name, scripted, count] of [
  ["missing stroke", calls(["fill", "A"]), 1],
  ["extra stroke", [...pair(), ...calls(["stroke", "A"])], 3],
  ["wrong kind", calls(["stroke", "A"], ["stroke", "A"]), 2],
  ["reversed pair", calls(["stroke", "A"], ["fill", "A"]), 2],
  ["changed baseline", calls(["fill", "A"], ["stroke", "A", 1]), 2],
])
  test(`P8 stroke rejects ${name} while preserving native calls`, async () => {
    await rejected(harness({ calls: scripted }), count);
  });
test("P8 stroke rejects globally grouped fills before strokes", async () => {
  await rejected(
    harness({
      rows: rows(2, [A(), B()]),
      calls: calls(["fill", "A"], ["fill", "B", 8], ["stroke", "A"], ["stroke", "B", 8]),
    }),
    4,
  );
});
test("P8 stroke rejects an unexpected draw of a source no-draw space", async () => {
  await rejected(harness({ rows: rows(2, [missingSpace()]), calls: pair(" ") }), 2);
});
test("P8 stroke manual miter envelope uses viewport rather than ceil canvas", async () => {
  const view = { width: 100.25, height: 200.25, transform: [1, 0, 0, -1, 0, 200.25] };
  const result = await observe(
    harness({
      viewport: view,
      rows: rows(1, [A()], { matrix: [2, 0, 0, 3, 20, 150.25], lineWidth: 8 }),
      state: { ctm: [2, 0, 0, 3, 20, 50], lineWidth: 4 },
      calls: calls(["stroke", "A"]),
    }),
  );
  // Equivalent to x5/y10 with CTM translation10/20: same device baseline20/50.
  near(result.glyphs[0].paints[0].bbox, normalize([6, 20, 32, 51], view));
});
test("P8 stroke lower font clamp is applied exactly once to line width", async () => {
  const result = await observe(
    harness({
      rows: rows(1, [A()], { size: 8, matrix: [2, 0, 0, 3, 20, 20], lineWidth: 4 }),
      state: { ctm: [1, 0, 0, 1.5, 20, 80], lineWidth: 4 },
      calls: calls(["stroke", "A"]),
    }),
  );
  near(result.glyphs[0].paints[0].bbox, normalize([13, 65, 16, 25.5]));
});
test("P8 stroke upper font clamp keeps device advance and stroke scale", async () => {
  const view = { width: 1000, height: 1000, transform: [1, 0, 0, -1, 0, 1000] };
  const result = await observe(
    harness({
      viewport: view,
      rows: rows(1, [A(), B()], { size: 200, matrix: [1, 0, 0, 1, 20, 600], lineWidth: 8 }),
      state: { font: '100px "g_test_ink_F", sans-serif', ctm: [2, 0, 0, 2, 20, 400], lineWidth: 4 },
      calls: calls(["stroke", "A"], ["stroke", "B", 50]),
    }),
  );
  near(result.glyphs[0].paints[0].bbox, normalize([6, 380, 32, 34], view));
  near(result.glyphs[1].paints[0].bbox, normalize([106, 380, 32, 34], view));
});
test("P8 stroke square cap uses sqrt2 radius even with bevel join", async () => {
  const result = await observe(
    harness({
      rows: rows(1, [A()], { cap: 2, join: 2 }),
      state: { lineCap: "square", lineJoin: "bevel" },
      calls: calls(["stroke", "A"]),
    }),
  );
  const r = Math.SQRT2;
  near(result.glyphs[0].paints[0].bbox, normalize([19 - r, 76 - r, 4 + 2 * r, 5 + 2 * r]));
});
test("P8 stroke round join does not multiply radius by unused miter limit", async () => {
  const result = await observe(
    harness({
      rows: rows(1, [A()], { cap: 1, join: 1, miter: 10 }),
      state: { lineCap: "round", lineJoin: "round", miterLimit: 10 },
      calls: calls(["stroke", "A"]),
    }),
  );
  near(result.glyphs[0].paints[0].bbox, normalize([18, 75, 6, 7]));
});
test("P8 stroke miter below one cannot shrink ordinary half-width envelope", async () => {
  const result = await observe(
    harness({
      rows: rows(1, [A()], { miter: 0.5 }),
      state: { miterLimit: 0.5 },
      calls: calls(["stroke", "A"]),
    }),
  );
  near(result.glyphs[0].paints[0].bbox, normalize([18, 75, 6, 7]));
});
test("P8 stroke rejects extension outside viewport although fill is inside", async () => {
  await rejected(
    harness({
      rows: rows(2, [A()], { matrix: [1, 0, 0, 1, 2, 20] }),
      state: { ctm: [1, 0, 0, 1, 2, 80] },
    }),
    2,
  );
});
test("P8 stroke rejects zero metrics of an included whitespace glyph", async () => {
  await rejected(
    harness({
      rows: rows(1, [g(" ", { isSpace: true })]),
      calls: calls(["stroke", " "]),
      metrics: {
        actualBoundingBoxLeft: 0,
        actualBoundingBoxRight: 0,
        actualBoundingBoxAscent: 0,
        actualBoundingBoxDescent: 0,
      },
    }),
    1,
  );
});
test("P8 stroke rejects each actual line-state mismatch", async () => {
  for (const state of [
    { lineWidth: 1 },
    { lineCap: "round" },
    { lineJoin: "bevel" },
    { miterLimit: 4 },
  ])
    await rejected(harness({ state }), 2);
});
test("P8 stroke rejects source hairline and invalid stroke setters", () => {
  for (const options of [
    { lineWidth: 0 },
    { lineWidth: -1 },
    { lineWidth: NaN },
    { cap: 3 },
    { join: 0.5 },
    { miter: 0 },
    { miter: Infinity },
  ])
    assert.throws(
      () => capture(fixture(rows(1, [A()], options))),
      (e) => e.message === LAYOUT_ERROR,
    );
});
test("P8 stroke rejects source and actual dash or offset", async () => {
  for (const options of [{ dash: [2, 1] }, { offset: 1 }])
    assert.throws(
      () => capture(fixture(rows(1, [A()], options))),
      (e) => e.message === LAYOUT_ERROR,
    );
  for (const state of [{ dash: [2, 1] }, { lineDashOffset: 1 }])
    await rejected(harness({ state }), 2);
});
test("P8 stroke rejects either source alpha and actual translucent state", async () => {
  for (const key of ["ca", "CA"])
    assert.throws(
      () => capture(fixture(rows(1, [A()], { extra: [[OPS.setGState, [[[key, 0]]]]] }))),
      (e) => e.message === LAYOUT_ERROR,
    );
  for (const state of [
    { globalAlpha: 0.5 },
    { strokeStyle: "rgba(0,0,0,0.5)" },
    { strokeStyle: {} },
    { filter: "blur(1px)" },
  ])
    await rejected(harness({ state }), 2);
});
test("P8 stroke rejects overflow and nonfinite geometric evidence", async () => {
  for (const metrics of [
    { actualBoundingBoxLeft: Infinity },
    { actualBoundingBoxRight: NaN },
    { actualBoundingBoxRight: Number.MAX_VALUE },
  ])
    await rejected(harness({ metrics }), 2);
});
test("P8 stroke rejects paint-pair CTM drift even with same baseline", async () => {
  await rejected(
    harness({ calls: calls(["fill", "A"], ["stroke", "A", 0, 0, { ctm: [2, 0, 0, 1, 20, 80] }]) }),
    2,
  );
});
test("P8 stroke opt-in preserves source and actual clip rejection", async () => {
  const sourceClip = harness({ rows: rows(2, [A()], { extra: [[OPS.clip, null]] }) });
  await rejected(sourceClip);
  assert.equal(sourceClip.renderCount, 0);
  const actualClip = harness({
    afterCall({ context, calls }) {
      if (calls.length === 1) assert.equal(context.clip(), TOKEN);
    },
  });
  await rejected(actualClip, 3);
  assert.deepEqual(
    actualClip.nativeCalls.map((call) => call.kind),
    ["fill", "clip", "stroke"],
  );
});
test("P8 stroke standalone and GState line styles share save restore semantics", async () => {
  const first = rows(2);
  const sourceRows = [
    ...first,
    [OPS.save, null],
    [OPS.setTextRenderingMode, [1]],
    [
      OPS.setGState,
      [
        [
          ["LW", 4],
          ["LC", 1],
          ["LJ", 2],
          ["ML", 2],
          ["D", [[], 0]],
        ],
      ],
    ],
    [OPS.showText, [[B()]]],
    [OPS.restore, null],
    [OPS.showText, [[A()]]],
  ];
  const result = await observe(
    harness({
      rows: sourceRows,
      scripts: [
        pair(),
        calls([
          "stroke",
          "B",
          8,
          0,
          { lineWidth: 4, lineCap: "round", lineJoin: "bevel", miterLimit: 2 },
        ]),
        calls(
          ["fill", "A", 8, 0, { lineWidth: 2, lineCap: "butt", lineJoin: "miter", miterLimit: 3 }],
          ["stroke", "A", 8],
        ),
      ],
    }),
  );
  assert.deepEqual(
    result.glyphs.map((e) => e.paints.map((p) => [p.kind, p.callOrdinal])),
    [
      [
        ["fill", 0],
        ["stroke", 1],
      ],
      [["stroke", 0]],
      [
        ["fill", 0],
        ["stroke", 1],
      ],
    ],
  );
});
test("P8 stroke failed measurement still delegates exact receiver args and return", async () => {
  const h = harness({ measureError: new Error("SYNTHETIC_MEASURE_FAILURE") });
  await rejected(h, 2);
  assert.deepEqual(h.returns, [TOKEN, TOKEN]);
  assert.deepEqual(
    h.nativeCalls.map((c) => c.values),
    [
      ["A", 0, 0],
      ["A", 0, 0],
    ],
  );
  assert.ok(h.nativeCalls.every((c) => c.receiver === h.contexts[0]));
});
test("P8 stroke native exception identity is preserved inside render and sanitized outside", async () => {
  const nativeError = new Error("SYNTHETIC_NATIVE_STROKE_FAILURE");
  const h = harness({ nativeError });
  await rejected(h, 2);
  assert.deepEqual(h.nativeCaught, [nativeError]);
});
test("P8 stroke cancellation between paints delegates then settles before cleanup", async () => {
  const h = harness({
    afterCall({ controller, calls }) {
      if (calls.length === 1) controller.abort();
    },
  });
  await rejected(h, 2);
  assert.ok(h.cancelCount >= 1);
});
test("P8 stroke restores own and inherited descriptors after render rejection", async () => {
  for (const ownMethods of [false, true]) {
    const h = harness({ ownMethods, renderError: new Error("SYNTHETIC_RENDER_FAILURE") });
    await rejected(h, 2);
    h.assertRestored();
  }
});
test("P8 stroke successful observation restores both method descriptor variants", async () => {
  for (const ownMethods of [false, true]) {
    const h = harness({ ownMethods });
    const result = await observe(h);
    assert.equal(result.glyphs[0].paints.length, 2);
    assert.deepEqual(h.returns, [TOKEN, TOKEN]);
    h.assertRestored();
  }
});
test("P8 stroke expected glyph limit remains 50000 despite two paints each", () => {
  const tiny = () => g("A", { width: 0.001 });
  const { events } = capture(fixture(rows(2, Array.from({ length: 50_000 }, tiny))));
  assert.equal(events.length, 50_000);
  assert.deepEqual(
    events.at(-1).paints.map((p) => p.callOrdinal),
    [99_998, 99_999],
  );
  assert.throws(
    () => capture(fixture(rows(2, Array.from({ length: 50_001 }, tiny)))),
    (e) => e.message === LAYOUT_ERROR,
  );
});

test("P8 stroke observer permits exactly 100000 paints and rejects the next", async () => {
  const glyphs = Array.from({ length: 50_000 }, () => g("A", { width: 0.001 }));
  const scripted = glyphs.flatMap((_, i) => pair("A", i * 0.000016));
  const options = { rows: rows(2, glyphs), calls: scripted };
  const h = harness(options);
  const result = await observe(h);
  assert.equal(result.glyphs.length, 50_000);
  assert.equal(h.nativeCalls.length, 100_000);
  assert.deepEqual(
    result.glyphs.at(-1).paints.map((p) => p.callOrdinal),
    [99_998, 99_999],
  );
  await rejected(
    harness({ ...options, calls: [...scripted, ...calls(["stroke", "A", 0.799984])] }),
    100_001,
  );
});
test("P8 stroke rejects line state mutation during stroke measurement", async () => {
  for (const mutate of [
    (ctx) => {
      ctx.lineWidth = 4;
    },
    (ctx) => {
      ctx.miterLimit = 30;
    },
    (ctx) => {
      ctx.dash = [1, 1];
    },
    (ctx) => {
      ctx.strokeStyle = "rgba(0,0,0,0.5)";
    },
  ]) {
    let measured = 0;
    const h = harness({
      onMeasure(ctx) {
        if (++measured === 2) mutate(ctx);
      },
    });
    await rejected(h, 2);
    assert.deepEqual(h.returns, [TOKEN, TOKEN]);
  }
});
test("P8 stroke rejects foreign receiver and maxWidth without changing native delegation", async () => {
  for (const extra of [{ otherReceiver: true }, { values: ["A", 0, 0, 1] }]) {
    const scripted = pair();
    Object.assign(scripted[1], extra);
    const h = harness({ calls: scripted });
    await rejected(h, 2);
    assert.deepEqual(h.returns, [TOKEN, TOKEN]);
    assert.deepEqual(h.nativeCalls[1].values, extra.values ?? ["A", 0, 0]);
    if (extra.otherReceiver) assert.notEqual(h.nativeCalls[1].receiver, h.contexts[0]);
  }
});
test("P8 stroke rejects invalid GState even after valid line setters", () => {
  for (const entry of [
    ["LW", 0],
    ["LW", -1],
    ["LW", NaN],
    ["LC", 3],
    ["LJ", 0.5],
    ["ML", 0],
    ["ML", Infinity],
    ["D", [[2, 1], 0]],
    ["D", [[], 1]],
  ])
    assert.throws(
      () => capture(fixture(rows(1, [A()], { extra: [[OPS.setGState, [[entry]]]] }))),
      (e) => e.message === LAYOUT_ERROR,
    );
});
test("P8 stroke rejects degenerate fill metrics before expansion and tiny overflow", async () => {
  for (const metrics of [
    { actualBoundingBoxLeft: -3, actualBoundingBoxRight: 3 },
    { actualBoundingBoxAscent: -1, actualBoundingBoxDescent: 1 },
    { actualBoundingBoxLeft: -4, actualBoundingBoxRight: 3 },
  ])
    await rejected(harness({ rows: rows(1), calls: calls(["stroke", "A"]), metrics }), 1);
  const baselineX = 4 - 2 ** -20;
  await rejected(
    harness({
      rows: rows(2, [A()], { matrix: [1, 0, 0, 1, baselineX, 20] }),
      state: { ctm: [1, 0, 0, 1, baselineX, 80] },
    }),
    2,
  );
  const result = await observe(
    harness({
      rows: rows(1),
      calls: calls(["stroke", "A"]),
      metrics: { actualBoundingBoxLeft: -1, actualBoundingBoxRight: 3 },
    }),
  );
  assert.ok(result.glyphs[0].paints[0].bbox);
});

test("P8 stroke accepts exact float32 line width representation without geometry inflation", async () => {
  const expected = 0.533328,
    actual = Math.fround(expected);
  const baselineX = 1 + (actual / 2) * 3;
  const view = { width: 100, height: 100, transform: [1, 0, 0, -1, 0, 100] };
  const result = await observe(
    harness({
      viewport: view,
      rows: rows(1, [A()], { lineWidth: expected, matrix: [1, 0, 0, 1, baselineX, 20] }),
      state: { lineWidth: actual, ctm: [1, 0, 0, 1, baselineX, 80] },
      calls: calls(["stroke", "A"]),
    }),
  );
  near(result.glyphs[0].paints[0].bbox, [
    0,
    (76 - (actual / 2) * 3) / 100,
    (4 + actual * 3) / 100,
    (5 + actual * 3) / 100,
  ]);
});
test("P8 stroke accepts exact float32 miter representation", async () => {
  const miter = 1.1,
    actual = Math.fround(miter);
  const result = await observe(
    harness({
      rows: rows(1, [A()], { miter }),
      state: { miterLimit: actual },
      calls: calls(["stroke", "A"]),
    }),
  );
  near(
    result.glyphs[0].paints[0].bbox,
    normalize([19 - actual, 76 - actual, 4 + 2 * actual, 5 + 2 * actual]),
  );
});
test("P8 stroke rejects neighboring float32 widths and intermediate double", async () => {
  const expected = 0.533328,
    rounded = Math.fround(expected);
  const data = new DataView(new ArrayBuffer(4));
  data.setFloat32(0, rounded);
  const bits = data.getUint32(0),
    neighbors = [];
  for (const next of [bits - 1, bits + 1]) {
    data.setUint32(0, next);
    neighbors.push(data.getFloat32(0));
  }
  for (const actual of [...neighbors, (expected + rounded) / 2])
    await rejected(
      harness({
        rows: rows(1, [A()], { lineWidth: expected }),
        state: { lineWidth: actual },
        calls: calls(["stroke", "A"]),
      }),
      1,
    );
});
test("P8 stroke float32 matching never admits invalid or underflow widths", async () => {
  for (const actual of ["0.533328", NaN, Infinity, -Infinity, 0, -0, -1])
    await rejected(
      harness({
        rows: rows(1, [A()], { lineWidth: 0.533328 }),
        state: { lineWidth: actual },
        calls: calls(["stroke", "A"]),
      }),
      1,
    );
  await rejected(
    harness({
      rows: rows(1, [A()], { lineWidth: 2 ** -150 }),
      state: { lineWidth: 0 },
      calls: calls(["stroke", "A"]),
    }),
    1,
  );
});
test("P8 stroke rounded width cannot hide actual tiny viewport overflow", async () => {
  const expected = 0.1,
    actual = Math.fround(expected),
    baselineX = 1 + (expected / 2) * 3;
  await rejected(
    harness({
      rows: rows(1, [A()], { lineWidth: expected, matrix: [1, 0, 0, 1, baselineX, 20] }),
      state: { lineWidth: actual, ctm: [1, 0, 0, 1, baselineX, 80] },
      calls: calls(["stroke", "A"]),
    }),
    1,
  );
});
test("P8 stroke double to float32 state drift during measurement remains rejected", async () => {
  const expected = 0.533328;
  await rejected(
    harness({
      rows: rows(1, [A()], { lineWidth: expected }),
      state: { lineWidth: expected },
      onMeasure(ctx) {
        ctx.lineWidth = Math.fround(expected);
      },
      calls: calls(["stroke", "A"]),
    }),
    1,
  );
});
