// Independent contract pretests: all text, font bytes and render flows are synthetic.
// No PDF loader/browser is used here. Every product test imports its factory first.
import test from "node:test";
import assert from "node:assert/strict";
import {
  syntheticInkFont,
  syntheticInkFontBytes,
} from "./fixtures/record-extract/synthetic-ink-font.mjs";

const ERROR = "PDF_GLYPH_INK_NOT_VERIFIED";
async function factory() {
  return (await import("../lib/trace/record-extract/glyph-ink-observer.ts")).createGlyphInkDocument;
}
const OPS = Object.fromEntries(
  [
    "beginText",
    "setFont",
    "setTextMatrix",
    "showText",
    "endText",
    "dependency",
    "setCharSpacing",
    "setWordSpacing",
    "clip",
    "eoClip",
    "paintFormXObjectBegin",
    "beginGroup",
    "beginAnnotation",
    "setTextRenderingMode",
    "setGState",
  ].map((name, index) => [name, index + 1]),
);
const glyph = (unicode, overrides = {}) => ({
  unicode,
  fontChar: unicode,
  width: 500,
  isSpace: false,
  isInFont: true,
  accent: null,
  ...overrides,
});
const A = glyph("A"),
  B = glyph("B", { width: 600 });
const space = (overrides = {}) => glyph(" ", { width: 250, isSpace: true, ...overrides });
const list = (rows) => ({
  fnArray: rows.map(([op]) => op),
  argsArray: rows.map(([, args]) => args),
});
const defaultRows = () => [
  [OPS.beginText, null],
  [OPS.setFont, ["F", 10]],
  [OPS.setTextMatrix, [[1, 0, 0, 1, 10, 20]]],
  [OPS.showText, [[{ ...A }]]],
];
const metrics = {
  actualBoundingBoxLeft: 1,
  actualBoundingBoxRight: 3,
  actualBoundingBoxAscent: 4,
  actualBoundingBoxDescent: 1,
  width: 8,
};
const token = Object.freeze({ syntheticNativeReturn: true });

class FaceSet extends Set {
  status = "loaded";
  check() {
    return true;
  }
  load() {
    return Promise.resolve([...this]);
  }
  get ready() {
    return Promise.resolve(this);
  }
}

function harness(options = {}) {
  const contexts = [],
    canvases = [],
    calls = [],
    nativeEffects = [],
    resetOrder = [];
  const fonts = new FaceSet(options.preexisting ?? []);
  const font = options.font ?? syntheticInkFont();
  const face = {
    family: font.loadedName,
    status: "loaded",
    style: "normal",
    weight: "normal",
    stretch: "normal",
  };
  const controller = new AbortController();
  let paintReads = 0,
    cancelCount = 0,
    renderCount = 0,
    renderSettled = false;
  let currentContext, nativeError;
  const proto = {
    fillText(...args) {
      calls.push({ receiver: this, args, font: this.font });
      if (nativeError) throw nativeError;
      return token;
    },
    measureText(text) {
      options.beforeMeasure?.({ context: this, text, fonts, face, font });
      if (options.measureError) throw options.measureError;
      return { ...metrics, ...options.metrics };
    },
    clip(...args) {
      nativeEffects.push({ method: "clip", receiver: this, args });
      return token;
    },
    strokeText(...args) {
      nativeEffects.push({ method: "strokeText", receiver: this, args });
      return token;
    },
    getTransform() {
      const [a, b, c, d, e, f] = this.ctm;
      return { a, b, c, d, e, f };
    },
    setTransform(...args) {
      this.ctm = args.length === 1 ? Object.values(args[0]) : args;
    },
    getLineDash() {
      return [];
    },
  };
  const methodNames = ["fillText", "measureText", "clip", "strokeText"];
  const ownerDocument = {
    fonts,
    createElement(name) {
      assert.equal(name, "canvas");
      const canvas = {
        ownerDocument,
        getContext(type) {
          assert.equal(type, "2d");
          return context;
        },
      };
      const context = Object.assign(Object.create(proto), {
        canvas,
        font: `16px "${font.loadedName}", sans-serif`,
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
        letterSpacing: "0px",
        wordSpacing: "0px",
        fontStretch: "normal",
        fontVariantCaps: "normal",
        fontKerning: "auto",
        textRendering: "auto",
        ctm: [0.625, 0, 0, 0.625, 10, 80],
      });
      if (options.ownMethods)
        for (const method of methodNames)
          Object.defineProperty(context, method, {
            value: proto[method],
            writable: true,
            enumerable: false,
            configurable: true,
          });
      options.configureContext?.(context);
      const originalDescriptors = Object.fromEntries(
        methodNames.map((method) => [method, Object.getOwnPropertyDescriptor(context, method)]),
      );
      context.originalDescriptors = originalDescriptors;
      for (const axis of ["width", "height"]) {
        let value = 0;
        Object.defineProperty(canvas, axis, {
          enumerable: true,
          configurable: true,
          get() {
            return value;
          },
          set(next) {
            if (next === 0) {
              for (const method of methodNames)
                assert.deepEqual(
                  Object.getOwnPropertyDescriptor(context, method),
                  originalDescriptors[method],
                  "restore before canvas reset",
                );
              resetOrder.push(axis);
            }
            value = next;
          },
        });
      }
      contexts.push(context);
      canvases.push(canvas);
      return canvas;
    },
  };
  const operators = list(options.rows ?? defaultRows());
  const viewport = options.viewport ?? {
    width: 100.25,
    height: 100,
    transform: [1, 0, 0, -1, 0, 100],
  };
  const paints =
    options.paints ??
    operators.fnArray.flatMap((op, order) =>
      op === OPS.showText ? [{ order, visible: true, bbox: [0, 0, 1, 1] }] : [],
    );
  const input = {
    operators,
    viewport,
    OPS,
    signal: controller.signal,
    resolveFont(reference) {
      return options.resolveFont ? options.resolveFont(reference, font) : font;
    },
    getTextPaints() {
      paintReads++;
      assert.equal(renderSettled, true, "proof getter follows successful render");
      options.onPaints?.();
      return paints;
    },
    render(renderInput) {
      renderCount++;
      renderSettled = false;
      currentContext = renderInput.context;
      assert.equal(renderInput.canvas, canvases.at(-1));
      assert.equal(currentContext, renderInput.canvas.getContext("2d"));
      options.onFactory?.({ controller, renderInput });
      if (options.factoryError) throw options.factoryError;
      const promise = Promise.resolve().then(async () => {
        if (!options.omitFace) fonts.add(face);
        options.onStart?.({ fonts, face, font, context: currentContext });
        const env = {
          ...renderInput,
          fonts,
          face,
          font,
          controller,
          operators,
          filter: renderInput.operationsFilter,
          nativeEffects,
          calls,
          defaultFlow() {
            for (let index = 0; index < operators.fnArray.length; index++)
              assert.equal(renderInput.operationsFilter(index), true);
            return currentContext.fillText("A", 0, 0);
          },
          setNativeError(error) {
            nativeError = error;
          },
        };
        if (options.flow) await options.flow(env);
        else env.defaultFlow();
        if (options.renderError) throw options.renderError;
        options.beforeResolve?.(env);
        renderSettled = true;
      });
      return {
        promise,
        cancel() {
          cancelCount++;
          options.onCancel?.();
        },
      };
    },
  };
  return {
    ownerDocument,
    input,
    font,
    face,
    fonts,
    controller,
    contexts,
    canvases,
    calls,
    nativeEffects,
    resetOrder,
    get paintReads() {
      return paintReads;
    },
    get cancelCount() {
      return cancelCount;
    },
    get renderCount() {
      return renderCount;
    },
    get context() {
      return currentContext;
    },
    assertRestored() {
      for (const context of contexts)
        for (const method of methodNames)
          assert.deepEqual(
            Object.getOwnPropertyDescriptor(context, method),
            context.originalDescriptors[method],
          );
    },
  };
}
const observe = async (create, h) => {
  const doc = create(h.ownerDocument);
  try {
    return await doc.observePage(h.input);
  } finally {
    doc.dispose();
    h.assertRestored();
  }
};
const rejected = async (create, h) => {
  await assert.rejects(
    observe(create, h),
    (error) => error instanceof Error && error.message === ERROR,
  );
  h.assertRestored();
};
const filtered = (env) => {
  for (let i = 0; i < env.operators.fnArray.length; i++) assert.equal(env.filter(i), true);
};
const ink = (overrides = {}) => ({
  operatorOrder: 3,
  glyphOrdinal: 0,
  callOrdinal: 0,
  fontRef: "F",
  unicode: "A",
  fontChar: "A",
  bbox: [9.375 / 100.25, 77.5 / 100, 2.5 / 100.25, 3.125 / 100],
  ...overrides,
});
function close(actual, expected) {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, index) =>
    assert.ok(Math.abs(value - expected[index]) < 1e-12, `${value} vs ${expected[index]}`),
  );
}

test("P8 ink basic same-context call and original return survive instrumentation", async () => {
  const create = await factory();
  let result;
  const h = harness({
    flow(env) {
      filtered(env);
      result = env.context.fillText("A", 0, 0);
    },
  });
  const before = structuredClone(h.input.operators);
  const output = await observe(create, h);
  assert.equal(result, token);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].receiver, h.context);
  assert.deepEqual(h.calls[0].args, ["A", 0, 0]);
  assert.deepEqual(output.glyphs, [ink()]);
  assert.deepEqual(
    output.layoutItems.map((item) => [item.text, item.operatorOrder]),
    [["A", 3]],
  );
  assert.equal(h.paintReads, 1);
  assert.deepEqual(h.input.operators, before);
});

test("P8 ink handwritten device bounds use viewport denominator, never ceil canvas dimensions", async () => {
  const create = await factory();
  const rows = defaultRows();
  // Font10 at source scale3.2 yields a16px native font with CTM scale2.
  rows[2][1][0] = [3.2, 0, 0, 3.2, 20, 80.25];
  const h = harness({
    rows,
    viewport: { width: 100.25, height: 200.25, transform: [1, 0, 0, -1, 0, 200.25] },
    flow(env) {
      filtered(env);
      env.context.ctm = [2, 0, 0, 2, 10, 100];
      env.context.fillText("A", 5, 10);
    },
  });
  const out = await observe(create, h);
  close(out.glyphs[0].bbox, [18 / 100.25, 112 / 200.25, 8 / 100.25, 10 / 200.25]);
});

for (const isSpace of [true, false])
  test(`P8 ink no-draw source ordinal and word spacing isSpace=${isSpace}`, async () => {
    const create = await factory();
    const rows = defaultRows();
    rows.splice(
      3,
      1,
      [OPS.setCharSpacing, [1]],
      [OPS.setWordSpacing, [3]],
      [OPS.showText, [[A, 100, space({ isInFont: false, fontChar: "", isSpace }), B]]],
      [OPS.showText, [[A]]],
    );
    const bX = isSpace ? 21.5 : 18.5,
      nextX = isSpace ? 28.5 : 25.5;
    const h = harness({
      rows,
      flow(env) {
        for (let i = 0; i < 5; i++) env.filter(i);
        env.filter(5);
        env.context.fillText("A", 0, 0);
        env.context.ctm = [0.625, 0, 0, 0.625, bX, 80];
        env.context.fillText("B", 0, 0);
        env.filter(6);
        env.context.ctm = [0.625, 0, 0, 0.625, nextX, 80];
        env.context.fillText("A", 0, 0);
      },
    });
    const out = await observe(create, h);
    assert.deepEqual(
      out.glyphs.map((g) => [g.operatorOrder, g.glyphOrdinal, g.callOrdinal, g.unicode]),
      [
        [5, 0, 0, "A"],
        [5, 2, 1, "B"],
        [6, 0, 0, "A"],
      ],
    );
    assert.equal(h.calls.length, 3);
  });

test("P8 ink fill space with four zero metrics preserves call and null bbox", async () => {
  const create = await factory();
  const rows = defaultRows();
  rows[3] = [OPS.showText, [[space()]]];
  const h = harness({
    rows,
    metrics: {
      actualBoundingBoxLeft: 0,
      actualBoundingBoxRight: 0,
      actualBoundingBoxAscent: 0,
      actualBoundingBoxDescent: 0,
    },
    flow(env) {
      filtered(env);
      env.context.fillText(" ", 0, 0);
    },
  });
  const out = await observe(create, h);
  assert.deepEqual(out.glyphs, [ink({ unicode: " ", fontChar: " ", bbox: null })]);
  assert.equal(h.calls.length, 1);
});

test("P8 ink no-draw only still verifies embedded font but returns no glyph ink", async () => {
  const create = await factory();
  const rows = defaultRows();
  rows[3] = [OPS.showText, [[space({ isInFont: false, fontChar: "" })]]];
  const h = harness({ rows, paints: [], flow: filtered });
  const out = await observe(create, h);
  assert.deepEqual(out, { layoutItems: [], glyphs: [] });
  assert.equal(h.calls.length, 0);
  assert.equal(h.paintReads, 1);
});

test("P8 ink signed bearings remain valid when summed dimensions are positive", async () => {
  const create = await factory();
  const h = harness({
    metrics: {
      actualBoundingBoxLeft: -1,
      actualBoundingBoxRight: 3,
      actualBoundingBoxAscent: 4,
      actualBoundingBoxDescent: -1,
    },
  });
  const out = await observe(create, h);
  close(out.glyphs[0].bbox, [10.625 / 100.25, 77.5 / 100, 1.25 / 100.25, 1.875 / 100]);
});

test("P8 ink collector is internal and ignores forged caller expected/verified fields", async () => {
  const create = await factory();
  const h = harness({
    flow(env) {
      filtered(env);
      env.context.fillText("B", 0, 0);
    },
  });
  h.input.collectExpected = () => [{ ...ink({ unicode: "B", fontChar: "B" }), verified: true }];
  h.input.verified = true;
  await rejected(create, h);
});

for (const [name, flow] of [
  ["missing", filtered],
  [
    "extra",
    (env) => {
      env.defaultFlow();
      env.context.fillText("A", 8, 0);
    },
  ],
  [
    "wrong character",
    (env) => {
      filtered(env);
      env.context.fillText("B", 0, 0);
    },
  ],
  [
    "wrong x",
    (env) => {
      filtered(env);
      env.context.fillText("A", 0.001, 0);
    },
  ],
  [
    "wrong y",
    (env) => {
      filtered(env);
      env.context.fillText("A", 0, 0.001);
    },
  ],
  [
    "before filter",
    (env) => {
      env.context.fillText("A", 0, 0);
      filtered(env);
    },
  ],
  [
    "other operator",
    (env) => {
      env.filter(0);
      env.context.fillText("A", 0, 0);
      env.filter(1);
      env.filter(2);
      env.filter(3);
    },
  ],
  [
    "fourth maxWidth argument",
    (env) => {
      filtered(env);
      env.context.fillText("A", 0, 0, 10);
    },
  ],
  [
    "reverse filter",
    (env) => {
      env.filter(1);
      env.filter(0);
    },
  ],
  [
    "missing filter index",
    (env) => {
      env.filter(0);
      env.filter(2);
      env.filter(3);
      env.context.fillText("A", 0, 0);
    },
  ],
  [
    "out of range filter",
    (env) => {
      filtered(env);
      env.filter(4);
    },
  ],
  [
    "repeated showText",
    (env) => {
      env.defaultFlow();
      env.filter(3);
      env.context.fillText("A", 0, 0);
    },
  ],
])
  test(`P8 ink rejects ${name}`, async () => {
    const create = await factory();
    const h = harness({ flow });
    await rejected(create, h);
  });

test("P8 ink reverse A B calls reject even when source count is equal", async () => {
  const create = await factory();
  const rows = defaultRows();
  rows[3] = [OPS.showText, [[A, B]]];
  await rejected(
    create,
    harness({
      rows,
      flow(env) {
        filtered(env);
        env.context.fillText("B", 0, 0);
        env.context.ctm = [0.625, 0, 0, 0.625, 15, 80];
        env.context.fillText("A", 0, 0);
      },
    }),
  );
});

test("P8 ink another context cannot supply the missing actual call", async () => {
  const create = await factory();
  const h = harness({
    flow(env) {
      filtered(env);
      const other = Object.create(env.context);
      other.fillText("A", 0, 0);
    },
  });
  await rejected(create, h);
});

test("P8 ink only same dependency index may reenter", async () => {
  const create = await factory();
  const rows = defaultRows();
  rows.unshift([OPS.dependency, [["synthetic-resource"]]]);
  const h = harness({
    rows,
    flow(env) {
      env.filter(0);
      env.filter(0);
      for (let i = 1; i < 5; i++) env.filter(i);
      env.context.fillText("A", 0, 0);
    },
  });
  const out = await observe(create, h);
  assert.equal(out.glyphs[0].operatorOrder, 4);
});

test("P8 ink invalid metric matrix preserves the one original draw", async () => {
  const create = await factory();
  for (const [name, values] of [
    [
      "empty nonspace",
      {
        actualBoundingBoxLeft: 0,
        actualBoundingBoxRight: 0,
        actualBoundingBoxAscent: 0,
        actualBoundingBoxDescent: 0,
      },
    ],
    ["nonfinite", { actualBoundingBoxRight: NaN }],
    ["negative width sum", { actualBoundingBoxLeft: -4, actualBoundingBoxRight: 3 }],
    ["negative height sum", { actualBoundingBoxAscent: -2, actualBoundingBoxDescent: 1 }],
  ]) {
    const h = harness({ metrics: values });
    await rejected(create, h);
    assert.equal(h.calls.length, 1, name);
  }
});

test("P8 ink native text state refusal matrix never repairs caller state", async () => {
  const create = await factory();
  for (const [name, configureContext] of [
    [
      "first font family fallback",
      (c) => {
        c.font = '16px sans-serif, "g_test_ink_F"';
      },
    ],
    [
      "unclamped native size",
      (c) => {
        c.font = '10px "g_test_ink_F"';
      },
    ],
    [
      "nonalphabetic baseline",
      (c) => {
        c.textBaseline = "top";
      },
    ],
    [
      "right alignment",
      (c) => {
        c.textAlign = "right";
      },
    ],
    [
      "rtl direction",
      (c) => {
        c.direction = "rtl";
      },
    ],
    [
      "alpha",
      (c) => {
        c.globalAlpha = 0.5;
      },
    ],
    [
      "composite",
      (c) => {
        c.globalCompositeOperation = "multiply";
      },
    ],
    [
      "filter",
      (c) => {
        c.filter = "blur(1px)";
      },
    ],
    [
      "shadow",
      (c) => {
        c.shadowColor = "#000000";
        c.shadowBlur = 1;
      },
    ],
    [
      "transparent fill",
      (c) => {
        c.fillStyle = "rgba(0,0,0,0.5)";
      },
    ],
    [
      "gradient fill",
      (c) => {
        c.fillStyle = { addColorStop() {} };
      },
    ],
    [
      "letter spacing",
      (c) => {
        c.letterSpacing = "1px";
      },
    ],
    [
      "word spacing",
      (c) => {
        c.wordSpacing = "1px";
      },
    ],
    [
      "font stretch",
      (c) => {
        c.fontStretch = "condensed";
      },
    ],
    [
      "font variant",
      (c) => {
        c.fontVariantCaps = "small-caps";
      },
    ],
    [
      "rotated CTM",
      (c) => {
        c.ctm = [1, 0.1, 0, 1, 10, 80];
      },
    ],
    [
      "negative CTM",
      (c) => {
        c.ctm = [-1, 0, 0, 1, 10, 80];
      },
    ],
  ]) {
    const h = harness({ configureContext });
    await assert.doesNotReject(async () => rejected(create, h), name);
  }
});

test("P8 ink unsupported embedded font flags each reject", async () => {
  const create = await factory();
  for (const flag of [
    "systemFontInfo",
    "cssFontInfo",
    "missingFile",
    "isInvalidPDFjsFont",
    "disableFontFace",
    "isType3Font",
    "vertical",
    "remeasure",
    "bold",
    "black",
    "italic",
  ]) {
    const h = harness({ font: syntheticInkFont({ [flag]: flag.endsWith("Info") ? {} : true }) });
    await assert.doesNotReject(async () => rejected(create, h), flag);
  }
});

test("P8 ink face and embedded font evidence failure matrix", async () => {
  const create = await factory();
  for (const [name, options] of [
    ["missing loaded face", { omitFace: true }],
    [
      "duplicate family",
      {
        onStart({ fonts, face }) {
          fonts.add({ ...face });
        },
      },
    ],
    [
      "loading face",
      {
        onStart({ face }) {
          face.status = "loading";
        },
      },
    ],
    [
      "face deleted before completion",
      {
        beforeResolve({ fonts, face }) {
          fonts.delete(face);
        },
      },
    ],
    [
      "face replaced before completion",
      {
        beforeResolve({ fonts, face }) {
          fonts.delete(face);
          fonts.add({ ...face });
        },
      },
    ],
    [
      "font bytes mutated",
      {
        beforeResolve({ font }) {
          font.data[0] ^= 1;
        },
      },
    ],
    [
      "font data reference replaced",
      {
        beforeResolve({ font }) {
          font.data = font.data.slice();
        },
      },
    ],
    [
      "loadedName changed",
      {
        beforeResolve({ font }) {
          font.loadedName = "g_test_changed";
        },
      },
    ],
    ["cmap missing A", { font: syntheticInkFont({ data: syntheticInkFontBytes([32, 66]) }) }],
  ]) {
    await assert.doesNotReject(async () => rejected(create, harness(options)), name);
  }
});

test("P8 ink preexisting face is not evidence of this document loader", async () => {
  const create = await factory();
  const face = { family: "g_test_ink_F", status: "loaded" };
  await rejected(create, harness({ preexisting: [face], omitFace: true }));
});

test("P8 ink same fontRef cannot resolve to replacement font object", async () => {
  const create = await factory();
  let count = 0;
  const original = syntheticInkFont();
  const h = harness({
    font: original,
    resolveFont() {
      return ++count === 1 ? original : { ...original };
    },
  });
  await rejected(create, h);
});

for (const sourceOp of ["clip", "eoClip", "paintFormXObjectBegin", "beginGroup", "beginAnnotation"])
  test(`P8 ink source ${sourceOp} is outside initial scope`, async () => {
    const create = await factory();
    const rows = defaultRows();
    rows.unshift([OPS[sourceOp], []]);
    await rejected(create, harness({ rows }));
  });

for (const method of ["clip", "strokeText"])
  test(`P8 ink actual ${method} latches rejection while preserving original`, async () => {
    const create = await factory();
    let returned;
    const h = harness({
      flow(env) {
        filtered(env);
        returned = env.context[method](...(method === "clip" ? [] : ["A", 0, 0]));
        env.context.fillText("A", 0, 0);
      },
    });
    await rejected(create, h);
    assert.equal(returned, token);
    assert.equal(h.nativeEffects.length, 1);
    assert.equal(h.nativeEffects[0].receiver, h.context);
  });

test("P8 ink measure failure still calls original once with this and original arguments", async () => {
  const create = await factory();
  let returned;
  const h = harness({
    measureError: new Error("private-measure-detail"),
    flow(env) {
      filtered(env);
      returned = env.context.fillText("A", 0, 0);
    },
  });
  await rejected(create, h);
  assert.equal(returned, token);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].receiver, h.context);
  assert.deepEqual(h.calls[0].args, ["A", 0, 0]);
});

test("P8 ink original exception is identical inside render and sanitized at API boundary", async () => {
  const create = await factory();
  const original = new Error("private-native-detail");
  let caught;
  const h = harness({
    flow(env) {
      filtered(env);
      env.setNativeError(original);
      try {
        env.context.fillText("A", 0, 0);
      } catch (error) {
        caught = error;
        throw error;
      }
    },
  });
  await rejected(create, h);
  assert.equal(caught, original);
  assert.equal(h.calls.length, 1);
  assert.equal(h.paintReads, 0);
});

for (const [name, options] of [
  ["factory exception", { factoryError: new Error("private-factory-detail") }],
  ["render rejection", { renderError: new Error("private-render-detail") }],
  [
    "callback exception",
    {
      flow() {
        throw new Error("private-callback-detail");
      },
    },
  ],
])
  test(`P8 ink ${name} restores descriptors and reads no paint proofs`, async () => {
    const create = await factory();
    const h = harness(options);
    await rejected(create, h);
    assert.equal(h.paintReads, 0);
  });

test("P8 ink successful render reads proof getter exactly once even if it throws", async () => {
  const create = await factory();
  const h = harness({
    onPaints() {
      throw new Error("private-proof-detail");
    },
  });
  await rejected(create, h);
  assert.equal(h.paintReads, 1);
});

for (const ownMethods of [false, true])
  test(`P8 ink restores complete ${ownMethods ? "own" : "inherited"} method descriptors before reset`, async () => {
    const create = await factory();
    const h = harness({ ownMethods });
    await observe(create, h);
    h.assertRestored();
    assert.ok(h.resetOrder.length >= 2);
  });

for (const [name, options] of [
  ["before factory", {}],
  [
    "immediately after factory",
    {
      onFactory({ controller }) {
        controller.abort();
      },
    },
  ],
  [
    "during render",
    {
      flow(env) {
        filtered(env);
        env.controller.abort();
      },
    },
  ],
  [
    "at promise completion",
    {
      beforeResolve({ controller }) {
        controller.abort();
      },
    },
  ],
])
  test(`P8 ink abort ${name} returns no partial result and restores`, async () => {
    const create = await factory();
    const h = harness(options);
    if (name === "before factory") h.controller.abort();
    await rejected(create, h);
    assert.equal(h.paintReads, 0);
    if (name === "before factory") assert.equal(h.renderCount, 0);
    else assert.ok(h.cancelCount >= 1);
  });

test("P8 ink document creates a fresh context for each sequential page", async () => {
  const create = await factory();
  const h = harness();
  const doc = create(h.ownerDocument);
  try {
    await doc.observePage(h.input);
    await doc.observePage(h.input);
    assert.equal(h.canvases.length, 2);
    assert.notEqual(h.contexts[0], h.contexts[1]);
    assert.equal(h.paintReads, 2);
  } finally {
    doc.dispose();
    h.assertRestored();
  }
});

test("P8 ink concurrent page rejected and dispose cancels active render idempotently", async () => {
  const create = await factory();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const h = harness({
    async flow(env) {
      filtered(env);
      await gate;
    },
  });
  const doc = create(h.ownerDocument);
  const pending = doc.observePage(h.input);
  const pendingAssertion = assert.rejects(pending, { message: ERROR });
  await Promise.resolve();
  await assert.rejects(doc.observePage(h.input), { message: ERROR });
  doc.dispose();
  doc.dispose();
  release();
  await pendingAssertion;
  assert.ok(h.cancelCount >= 1);
  assert.equal(h.paintReads, 0);
  h.assertRestored();
  await assert.rejects(doc.observePage(h.input), { message: ERROR });
});

for (const [name, width, height, accept] of [
  ["axis exact", 8192, 100, true],
  ["axis over", 8193, 100, false],
  ["area exact", 4096, 4096, true],
  ["area over", 4096, 4097, false],
])
  test(`P8 ink viewport ${name}`, async () => {
    const create = await factory();
    const h = harness({ viewport: { width, height, transform: [1, 0, 0, -1, 0, 100] } });
    if (accept) await observe(create, h);
    else await rejected(create, h);
  });

for (const [size, accept] of [
  [4 * 1024 * 1024, true],
  [4 * 1024 * 1024 + 1, false],
])
  test(`P8 ink font byte bound ${size}`, async () => {
    const create = await factory();
    const h = harness({
      font: syntheticInkFont({ data: syntheticInkFontBytes([32, 65, 66], size) }),
    });
    if (accept) await observe(create, h);
    else await rejected(create, h);
  });

test("P8 ink initial canvas clip never expands to tolerate measured overflow", async () => {
  const create = await factory();
  const rows = defaultRows();
  rows[2][1][0][4] = 0;
  await rejected(
    create,
    harness({
      rows,
      flow(env) {
        filtered(env);
        env.context.ctm = [0.625, 0, 0, 0.625, 0, 80];
        env.context.fillText("A", 0, 0);
      },
    }),
  );
});

test("P8 ink failed descriptor installation restores already installed wrappers", async () => {
  const create = await factory();
  const h = harness({
    configureContext(context) {
      Object.defineProperty(context, "strokeText", {
        value: context.strokeText,
        configurable: false,
        writable: false,
      });
    },
  });
  await rejected(create, h);
  assert.equal(h.calls.length, 0);
});

test("P8 ink mutable source cannot replace the snapshotted glyph with matching actual forgery", async () => {
  const create = await factory();
  const h = harness({
    flow(env) {
      env.operators.argsArray[3][0][0] = { ...B };
      filtered(env);
      env.context.fillText("B", 0, 0);
    },
  });
  await rejected(create, h);
});

test("P8 ink no-draw needs font evidence but never cmap coverage of undrawn whitespace", async () => {
  const create = await factory();
  const rows = defaultRows();
  rows[3] = [OPS.showText, [[space({ isInFont: false, fontChar: "" })]]];
  const valid = harness({
    rows,
    paints: [],
    flow: filtered,
    font: syntheticInkFont({ data: syntheticInkFontBytes([65, 66]) }),
  });
  assert.deepEqual(await observe(create, valid), { layoutItems: [], glyphs: [] });
  const invalid = harness({
    rows,
    paints: [],
    flow: filtered,
    font: syntheticInkFont({ data: new Uint8Array(12) }),
  });
  await rejected(create, invalid);
});
