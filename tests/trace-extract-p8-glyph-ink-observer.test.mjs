import { syntheticFontRealm } from "./fixtures/record-extract/synthetic-font-face.mjs";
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
  const realm = options.realm ?? syntheticFontRealm();
  let face;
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
    defaultView: realm.view,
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
        if (!options.omitFace) {
          if (!face) {
            const env = { view: realm.view, font, fonts };
            face = options.makeFace
              ? options.makeFace(env)
              : new realm.view.FontFace(font.loadedName, font.data, {});
            options.afterFace?.({ ...env, face });
          }
          fonts.add(face);
        }
        options.onStart?.({ fonts, face, font, view: realm.view, context: currentContext });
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
    realm,
    ownerDocument,
    input,
    font,
    get face() {
      return face;
    },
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

// S2 independent constructor-byte binding pretests. All inputs are synthetic.
test("S2 same family and cmap but different constructor bytes reject", async () => {
  const create = await factory();
  const font = syntheticInkFont();
  const before = font.data.slice();
  const h = harness({
    font,
    makeFace({ view, font }) {
      const wrong = new Uint8Array(font.data.length + 4);
      wrong.set(font.data);
      return new view.FontFace(font.loadedName, wrong, {});
    },
  });
  await rejected(create, h);
  assert.deepEqual(font.data, before);
  assert.equal(h.realm.calls.length, 1);
});

test("S2 face constructed before observer but added later rejects", async () => {
  const create = await factory();
  const realm = syntheticFontRealm();
  const font = syntheticInkFont();
  const earlier = new realm.view.FontFace(font.loadedName, font.data, {});
  await rejected(create, harness({ realm, font, makeFace: () => earlier }));
});

test("S2 captured constructor bypass rejects despite exact bytes", async () => {
  const create = await factory();
  const realm = syntheticFontRealm();
  await rejected(
    create,
    harness({
      realm,
      makeFace({ font }) {
        return new realm.NativeFontFace(font.loadedName, font.data, {});
      },
    }),
  );
});

test("S2 later repair of wrong source cannot rewrite constructor snapshot", async () => {
  const create = await factory();
  await rejected(
    create,
    harness({
      makeFace({ view, font }) {
        const wrong = font.data.slice();
        wrong[0] ^= 1;
        const face = new view.FontFace(font.loadedName, wrong, {});
        wrong.set(font.data);
        return face;
      },
    }),
  );
});

test("S2 later mutation of separate correct source preserves captured evidence", async () => {
  const create = await factory();
  const h = harness({
    makeFace({ view, font }) {
      const source = font.data.slice();
      const face = new view.FontFace(font.loadedName, source, {});
      source.fill(0);
      return face;
    },
  });
  assert.equal((await observe(create, h)).glyphs.length, 1);
});

for (const kind of ["array-buffer", "subarray", "data-view"]) {
  test(`S2 exact byte range accepts ${kind}`, async () => {
    const create = await factory();
    const h = harness({
      makeFace({ view, font }) {
        let source;
        if (kind === "array-buffer") source = font.data.slice().buffer;
        else {
          const backing = new Uint8Array(font.data.length + 16).fill(0xa5);
          backing.set(font.data, 8);
          source =
            kind === "subarray"
              ? backing.subarray(8, 8 + font.data.length)
              : new DataView(backing.buffer, 8, font.data.length);
        }
        return new view.FontFace(font.loadedName, source, {});
      },
    });
    assert.equal((await observe(create, h)).glyphs.length, 1);
  });
}

for (const conversion of ["family", "descriptor", "descriptor-repair"]) {
  test(`S2 native coercion ${conversion} is not trusted byte evidence`, async () => {
    const create = await factory();
    const h = harness({
      makeFace({ view, font }) {
        const source = font.data.slice();
        if (conversion === "descriptor-repair") source[0] ^= 1;
        const family =
          conversion === "family"
            ? {
                toString() {
                  source[0] ^= 1;
                  return font.loadedName;
                },
              }
            : font.loadedName;
        const descriptors =
          conversion === "family"
            ? {}
            : {
                get style() {
                  source[0] ^= 1;
                  return "normal";
                },
              };
        return new view.FontFace(family, source, descriptors);
      },
    });
    await rejected(create, h);
    assert.equal(h.realm.calls.length, 1, "native semantics still run once");
  });
}

for (const sourceKind of ["url", "shared", "resizable", "detached"]) {
  test(`S2 untrusted ${sourceKind} source cannot provide font evidence`, async () => {
    const create = await factory();
    const h = harness({
      makeFace({ view, font }) {
        let source;
        if (sourceKind === "url") source = 'url("synthetic-only.woff")';
        if (sourceKind === "shared") {
          source = new Uint8Array(new SharedArrayBuffer(font.data.length));
          source.set(font.data);
        }
        if (sourceKind === "resizable") {
          const buffer = new ArrayBuffer(font.data.length, { maxByteLength: font.data.length + 4 });
          source = new Uint8Array(buffer);
          source.set(font.data);
        }
        if (sourceKind === "detached") {
          const buffer = font.data.slice().buffer;
          source = new Uint8Array(buffer);
          structuredClone(buffer, { transfer: [buffer] });
        }
        return new view.FontFace(font.loadedName, source, {});
      },
    });
    await rejected(create, h);
    assert.equal(h.realm.calls.length, 1);
  });
}

test("S2 missing realm and locked constructor fail closed", async () => {
  const create = await factory();
  const missing = harness();
  delete missing.ownerDocument.defaultView;
  assert.throws(() => create(missing.ownerDocument), { message: ERROR });
  const locked = harness();
  Object.defineProperty(locked.realm.view, "FontFace", {
    value: locked.realm.NativeFontFace,
    configurable: false,
    writable: false,
  });
  const before = Object.getOwnPropertyDescriptor(locked.realm.view, "FontFace");
  assert.throws(() => create(locked.ownerDocument), { message: ERROR });
  assert.deepEqual(Object.getOwnPropertyDescriptor(locked.realm.view, "FontFace"), before);
});

test("S2 constructor preserves arguments, identity, subclass and native call error", async () => {
  const create = await factory();
  const h = harness();
  const before = Object.getOwnPropertyDescriptor(h.realm.view, "FontFace");
  const doc = create(h.ownerDocument);
  try {
    const Wrapped = h.realm.view.FontFace;
    assert.notEqual(Wrapped, h.realm.NativeFontFace);
    const source = syntheticInkFont().data;
    const descriptors = { style: "normal" };
    class Child extends Wrapped {}
    const face = new Child("g_test_child", source, descriptors);
    assert.equal(face instanceof Child, true);
    assert.equal(face instanceof h.realm.NativeFontFace, true);
    assert.equal(Object.getPrototypeOf(face), Child.prototype);
    assert.equal(h.realm.calls.length, 1);
    assert.equal(h.realm.calls[0].source, source);
    assert.equal(h.realm.calls[0].descriptors, descriptors);
    assert.equal(h.realm.calls[0].newTarget, Child);
    assert.deepEqual(h.realm.calls[0].args, ["g_test_child", source, descriptors]);
    assert.throws(() => Wrapped("g_test_call", source), TypeError);
    assert.equal(h.realm.calls.length, 1);
  } finally {
    doc.dispose();
  }
  assert.deepEqual(Object.getOwnPropertyDescriptor(h.realm.view, "FontFace"), before);
});

test("S2 native constructor exception identity and single invocation survive wrapper", async () => {
  const create = await factory();
  const nativeError = new Error("synthetic-native-error");
  const realm = syntheticFontRealm({ nativeError });
  const h = harness({ realm });
  const doc = create(h.ownerDocument);
  try {
    assert.throws(
      () => new realm.view.FontFace("g_test_error", syntheticInkFont().data, {}),
      (error) => error === nativeError,
    );
    assert.equal(realm.calls.length, 1);
  } finally {
    doc.dispose();
  }
});

test("S2 same window lease is exclusive, first remains usable and dispose releases it", async () => {
  const create = await factory();
  const h = harness();
  const before = Object.getOwnPropertyDescriptor(h.realm.view, "FontFace");
  const first = create(h.ownerDocument);
  const wrapped = h.realm.view.FontFace;
  try {
    assert.throws(() => create(h.ownerDocument), { message: ERROR });
    assert.equal(h.realm.view.FontFace, wrapped);
    assert.equal((await first.observePage(h.input)).glyphs.length, 1);
  } finally {
    first.dispose();
  }
  assert.deepEqual(Object.getOwnPropertyDescriptor(h.realm.view, "FontFace"), before);
  first.dispose();
  const next = create(h.ownerDocument);
  next.dispose();
});

test("S2 separate windows have independent leases", async () => {
  const create = await factory();
  const left = harness(),
    right = harness();
  const a = create(left.ownerDocument),
    b = create(right.ownerDocument);
  try {
    assert.equal((await a.observePage(left.input)).glyphs.length, 1);
    a.dispose();
    assert.equal((await b.observePage(right.input)).glyphs.length, 1);
  } finally {
    a.dispose();
    b.dispose();
  }
});

test("S2 foreign constructor replacement rejects without overwriting external change", async () => {
  const create = await factory();
  class ForeignFace {}
  const h = harness({
    onStart() {
      Object.defineProperty(h.realm.view, "FontFace", {
        value: ForeignFace,
        configurable: true,
        writable: true,
      });
    },
  });
  const doc = create(h.ownerDocument);
  try {
    await assert.rejects(doc.observePage(h.input), { message: ERROR });
    assert.throws(() => doc.dispose(), { message: ERROR });
    assert.equal(h.realm.view.FontFace, ForeignFace);
    h.assertRestored();
  } finally {
    // Synthetic isolated realm: ensure a failing RED assertion still disposes.
    try {
      doc.dispose();
    } catch {
      /* expected restoration refusal */
    }
  }
});

test("S2 impossible restoration is surfaced and disposed document stays unusable", async () => {
  const create = await factory();
  const h = harness();
  const doc = create(h.ownerDocument);
  const wrapper = h.realm.view.FontFace;
  Object.defineProperty(h.realm.view, "FontFace", {
    value: wrapper,
    configurable: false,
    writable: false,
  });
  try {
    assert.throws(() => doc.dispose(), { message: ERROR });
    assert.equal(h.realm.view.FontFace, wrapper);
    await assert.rejects(doc.observePage(h.input), { message: ERROR });
  } finally {
    try {
      doc.dispose();
    } catch {
      /* isolated poisoned realm */
    }
  }
});

test("S2 disposal cancels pending render and restores constructor immediately", async () => {
  const create = await factory();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const h = harness({
    async flow() {
      await gate;
    },
  });
  const before = Object.getOwnPropertyDescriptor(h.realm.view, "FontFace");
  const doc = create(h.ownerDocument);
  const pending = doc.observePage(h.input);
  const rejection = assert.rejects(pending, { message: ERROR });
  await Promise.resolve();
  doc.dispose();
  assert.deepEqual(Object.getOwnPropertyDescriptor(h.realm.view, "FontFace"), before);
  release();
  await rejection;
  assert.ok(h.cancelCount >= 1);
  assert.equal(h.paintReads, 0);
  h.assertRestored();
  doc.dispose();
});

test("S2 coercion changes and repairs source between snapshots but remains untrusted", async () => {
  const create = await factory();
  let source,
    before,
    coercions = 0;
  const h = harness({
    makeFace({ view, font }) {
      source = font.data.slice();
      before = source.slice();
      const family = {
        toString() {
          coercions++;
          source[0] ^= 1;
          return font.loadedName;
        },
      };
      return new view.FontFace(family, source, {
        get style() {
          coercions++;
          source.set(before);
          return "normal";
        },
      });
    },
  });
  await rejected(create, h);
  assert.deepEqual(source, before, "pre/post comparison alone cannot establish consumption bytes");
  assert.equal(coercions, 2, "instrumentation must not replay native coercions");
  assert.equal(h.realm.calls.length, 1);
});

test("S2 accessor descriptor without mutation is native-preserved but untrusted", async () => {
  const create = await factory();
  let reads = 0;
  const h = harness({
    makeFace({ view, font }) {
      return new view.FontFace(font.loadedName, font.data, {
        get style() {
          reads++;
          return "normal";
        },
      });
    },
  });
  await rejected(create, h);
  assert.equal(reads, 1);
  assert.equal(h.realm.calls.length, 1);
});

test("S2 inherited descriptor accessor remains native-preserved but untrusted", async () => {
  const create = await factory();
  let reads = 0;
  const h = harness({
    makeFace({ view, font }) {
      const descriptors = Object.create({
        get style() {
          reads++;
          return "normal";
        },
      });
      return new view.FontFace(font.loadedName, font.data, descriptors);
    },
  });
  await rejected(create, h);
  assert.equal(reads, 1);
  assert.equal(h.realm.calls.length, 1);
});
test("S2 renamed face cannot replace its constructor family identity", async () => {
  const create = await factory();
  const h = harness({
    makeFace({ view, font }) {
      const face = new view.FontFace("g_unrelated_source", font.data, {});
      face.family = font.loadedName;
      return face;
    },
  });
  await rejected(create, h);
});
test("S2 constructor-only capture count is bounded independently of PDF bindings", async () => {
  const create = await factory(),
    h = harness(),
    doc = create(h.ownerDocument);
  try {
    for (let i = 0; i <= 2048; i++)
      new h.realm.view.FontFace("g_capture_only_" + i, h.font.data, {});
    assert.equal(h.realm.calls.length, 2049, "overflow must preserve every native constructor");
    await assert.rejects(doc.observePage(h.input), { message: ERROR });
  } finally {
    doc.dispose();
  }
});

for (const [label, decorate] of [
  ["quoted", (name) => `"${name}"`],
  ["padded", (name) => ` ${name} `],
]) {
  test(`S2 constructor family requires exact identity, not ${label} normalization`, async () => {
    const create = await factory();
    const h = harness({
      makeFace({ view, font }) {
        return new view.FontFace(decorate(font.loadedName), font.data, {});
      },
    });
    await rejected(create, h);
    assert.equal(h.realm.calls.length, 1);
  });
}

test("S2 constructor-only byte budget admits its exact boundary and refuses overflow", async () => {
  const create = await factory();
  const font = syntheticInkFont();
  const source = new Uint8Array(4 * 1024 * 1024);
  source.set(font.data);
  font.data = source;
  const created = [];
  const h = harness({ font, makeFace: () => created[0] });
  const doc = create(h.ownerDocument);
  try {
    for (let i = 0; i < 8; i++) {
      created.push(new h.realm.view.FontFace(i ? "g_byte_only_" + i : font.loadedName, source, {}));
    }
    assert.equal(h.realm.calls.length, 8);
    assert.equal((await doc.observePage(h.input)).glyphs.length, 1);
    created.push(new h.realm.view.FontFace("g_byte_only_overflow", source, {}));
    assert.equal(h.realm.calls.length, 9, "overflow still executes native constructor once");
    await assert.rejects(doc.observePage(h.input), { message: ERROR });
    assert.equal(created.length, 9, "all synthetic faces remain alive through the boundary test");
  } finally {
    doc.dispose();
  }
});
