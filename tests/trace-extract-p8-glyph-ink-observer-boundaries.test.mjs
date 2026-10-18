import { syntheticFontRealm } from "./fixtures/record-extract/synthetic-font-face.mjs";
// Boundary regression contract; copied minimal local harness, no product implementation read.
// Synthetic SFNT covers cmap/maxp only and must never be loaded as a real FontFace.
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
const A = glyph("A");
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

const noDraw = () => space({ isInFont: false, fontChar: "", width: 0 });
function noDrawRows(raw = [noDraw()]) {
  const rows = defaultRows();
  rows[3] = [OPS.showText, [raw]];
  return rows;
}
function noDrawHarness(options = {}) {
  return harness({ rows: noDrawRows(), paints: [], flow: filtered, ...options });
}
function fontBatch(count, byteLengths = []) {
  const map = new Map();
  const rows = [
    [OPS.beginText, null],
    [OPS.setTextMatrix, [[1, 0, 0, 1, 10, 20]]],
  ];
  for (let index = 0; index < count; index++) {
    const reference = "F" + index;
    map.set(
      reference,
      syntheticInkFont({
        loadedName: "g_test_boundary_" + index,
        data: syntheticInkFontBytes([32, 65, 66], byteLengths[index]),
      }),
    );
    rows.push([OPS.setFont, [reference, 10]], [OPS.showText, [[noDraw()]]]);
  }
  return noDrawHarness({
    rows,
    font: map.get("F0"),
    resolveFont: (reference) => map.get(reference),
    onStart({ fonts, face, view }) {
      for (const font of map.values()) {
        if (font.loadedName === face.family) continue;
        fonts.add(new view.FontFace(font.loadedName, font.data, {}));
      }
    },
    flow(env) {
      for (let i = 0; i < rows.length; i++) {
        env.filter(i);
        if (rows[i][0] === OPS.setFont)
          env.context.font = '16px "' + map.get(rows[i][1][0]).loadedName + '", sans-serif';
      }
    },
  });
}

for (const [count, accept] of [
  [64, true],
  [65, false],
])
  test("P8 ink boundary distinct fonts " + count, async () => {
    const create = await factory();
    const h = fontBatch(count);
    if (accept) assert.deepEqual(await observe(create, h), { layoutItems: [], glyphs: [] });
    else await rejected(create, h);
  });

const MIB = 1024 * 1024;
const minimumFontBytes = syntheticInkFontBytes().byteLength;
for (const [label, lengths, accept] of [
  ["32MiB exact", Array(8).fill(4 * MIB), true],
  [
    "32MiB plus one byte",
    [...Array(7).fill(4 * MIB), 4 * MIB - minimumFontBytes + 1, minimumFontBytes],
    false,
  ],
  ["nine 4MiB fonts", Array(9).fill(4 * MIB), false],
])
  test("P8 ink boundary cumulative font bytes " + label, async () => {
    const create = await factory();
    const h = fontBatch(lengths.length, lengths);
    if (accept) assert.deepEqual(await observe(create, h), { layoutItems: [], glyphs: [] });
    else await rejected(create, h);
  });

function unrelatedFaces(count) {
  return Array.from({ length: count }, (_, i) => ({
    family: "unrelated_boundary_" + i,
    status: "loaded",
    style: "normal",
    weight: "normal",
    stretch: "normal",
  }));
}
for (const [count, accept] of [
  [2048, true],
  [2049, false],
])
  test("P8 ink boundary current FontFaceSet includes document face " + count, async () => {
    const create = await factory();
    // The real document face is added during render, after the constructor snapshot.
    const h = harness({ preexisting: unrelatedFaces(count - 1) });
    if (accept) await observe(create, h);
    else await rejected(create, h);
  });

test("P8 ink boundary constructor rejects 2049 initial FontFaces", async () => {
  const create = await factory();
  const h = harness({ preexisting: unrelatedFaces(2049) });
  assert.throws(() => create(h.ownerDocument), { message: ERROR });
  assert.equal(h.renderCount, 0);
});

test("P8 ink boundary FontFaceSet grows past cap after final measured call", async () => {
  const create = await factory();
  const h = harness({
    preexisting: unrelatedFaces(2047),
    beforeResolve({ fonts }) {
      fonts.add({
        family: "late_boundary_face",
        status: "loaded",
        style: "normal",
        weight: "normal",
        stretch: "normal",
      });
    },
  });
  await rejected(create, h);
  assert.equal(h.calls.length, 1);
});

for (const [count, accept] of [
  [200_000, true],
  [200_001, false],
])
  test("P8 ink boundary source operators " + count, async () => {
    const create = await factory();
    const rows = noDrawRows();
    while (rows.length < count) rows.push([OPS.endText, null]);
    const h = noDrawHarness({ rows });
    if (accept) assert.deepEqual(await observe(create, h), { layoutItems: [], glyphs: [] });
    else await rejected(create, h);
  });

for (const [count, accept] of [
  [50_000, true],
  [50_001, false],
])
  test("P8 ink boundary raw glyph limit counts zero kerning " + count, async () => {
    const create = await factory();
    const raw = [noDraw(), ...Array(count - 1).fill(0)];
    const h = noDrawHarness({ rows: noDrawRows(raw) });
    if (accept) assert.deepEqual(await observe(create, h), { layoutItems: [], glyphs: [] });
    else await rejected(create, h);
  });

for (const [count, accept] of [
  [50_000, true],
  [50_001, false],
])
  test(
    "P8 ink boundary Unicode character budget is independent of source glyph count " + count,
    async () => {
      const create = await factory();
      const h = noDrawHarness({ rows: noDrawRows([{ ...noDraw(), unicode: " ".repeat(count) }]) });
      if (accept) assert.deepEqual(await observe(create, h), { layoutItems: [], glyphs: [] });
      else await rejected(create, h);
    },
  );

for (const [count, accept] of [
  [50_000, true],
  [50_001, false],
])
  test("P8 ink boundary all no-draw source events " + count, async () => {
    const create = await factory();
    const h = noDrawHarness({ rows: noDrawRows(Array.from({ length: count }, noDraw)) });
    if (accept) assert.deepEqual(await observe(create, h), { layoutItems: [], glyphs: [] });
    else await rejected(create, h);
  });

for (const [label, rows, mutate, draw] of [
  [
    "same object unicode/fontChar replacement",
    defaultRows(),
    (g) => {
      g.unicode = "B";
      g.fontChar = "B";
    },
    "B",
  ],
  [
    "fill becomes no-draw",
    defaultRows(),
    (g) => {
      g.unicode = " ";
      g.fontChar = "";
      g.isInFont = false;
    },
    null,
  ],
  [
    "no-draw becomes fill",
    noDrawRows(),
    (g) => {
      g.unicode = "A";
      g.fontChar = "A";
      g.isInFont = true;
      g.width = 500;
    },
    "A",
  ],
])
  test("P8 ink boundary source in-place mutation " + label, async () => {
    const create = await factory();
    const h = harness({
      rows,
      flow(env) {
        const originalObject = env.operators.argsArray[3][0][0];
        mutate(originalObject);
        assert.equal(env.operators.argsArray[3][0][0], originalObject);
        filtered(env);
        if (draw) env.context.fillText(draw, 0, 0);
      },
    });
    await rejected(create, h);
  });

for (const [label, options] of [
  ["missing face", { omitFace: true }],
  [
    "duplicate face",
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
    "face removed before resolve",
    {
      beforeResolve({ fonts, face }) {
        fonts.delete(face);
      },
    },
  ],
  ["missingFile font", { font: syntheticInkFont({ missingFile: true }) }],
])
  test("P8 ink boundary no-draw-only still rejects " + label, async () => {
    const create = await factory();
    await rejected(create, noDrawHarness(options));
  });

test("P8 ink boundary no-draw source cannot gain an actual whitespace call", async () => {
  const create = await factory();
  const h = noDrawHarness({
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
  await rejected(create, h);
});

test("P8 ink boundary included whitespace requires its actual zero-ink call", async () => {
  const create = await factory();
  const h = noDrawHarness({ rows: noDrawRows([space()]) });
  await rejected(create, h);
});

for (const [property, value] of [
  ["style", "italic"],
  ["weight", "700"],
  ["stretch", "condensed"],
])
  for (const noDrawOnly of [false, true])
    test("P8 ink boundary actual face " + property + " rejects, noDraw=" + noDrawOnly, async () => {
      const create = await factory();
      const options = {
        onStart({ face }) {
          face[property] = value;
        },
      };
      await rejected(create, noDrawOnly ? noDrawHarness(options) : harness(options));
    });

for (const prefix of ["italic ", "bold ", "oblique "])
  test("P8 ink boundary actual ctx.font style " + prefix.trim(), async () => {
    const create = await factory();
    const h = harness({
      configureContext(context) {
        context.font = prefix + '16px "g_test_ink_F", sans-serif';
      },
    });
    await rejected(create, h);
  });

test("P8 ink boundary final source index cannot be silently omitted", async () => {
  const create = await factory();
  const rows = [...defaultRows(), [OPS.endText, null]];
  const h = harness({
    rows,
    flow(env) {
      for (let i = 0; i < 4; i++) env.filter(i);
      env.context.fillText("A", 0, 0);
    },
  });
  await rejected(create, h);
});

for (const cancelThrows of [false, true])
  test(
    "P8 ink boundary cancellation waits for renderer settlement; cancelThrows=" + cancelThrows,
    async () => {
      const create = await factory();
      let release, entered;
      const gate = new Promise((resolve) => {
        release = resolve;
      });
      const started = new Promise((resolve) => {
        entered = resolve;
      });
      const h = harness({
        async flow(env) {
          filtered(env);
          entered();
          await gate;
        },
        onCancel() {
          if (cancelThrows) throw new Error("synthetic-cancel-detail");
        },
      });
      const doc = create(h.ownerDocument);
      const pending = doc.observePage(h.input);
      const rejection = assert.rejects(pending, { message: ERROR });
      try {
        await Promise.race([
          started,
          pending.then(() => {
            throw new Error("unexpected early success");
          }),
        ]);
        const wrapped = h.context.fillText;
        const descriptor = Object.getOwnPropertyDescriptor(h.context, "fillText");
        assert.ok(descriptor, "actual context wrapper installed before render");
        if (cancelThrows)
          assert.doesNotThrow(
            () => doc.dispose(),
            "cancel exception cannot escape or skip cleanup",
          );
        else h.controller.abort();
        await Promise.resolve();
        await Promise.resolve();
        assert.equal(
          h.context.fillText,
          wrapped,
          "wrapper must remain until render promise settles",
        );
        assert.equal(h.resetOrder.length, 0, "canvas must not reset during pending renderer");
        assert.equal(h.paintReads, 0);
      } finally {
        release();
        await rejection;
        doc.dispose();
        h.assertRestored();
      }
      assert.ok(h.cancelCount >= 1);
      assert.equal(h.paintReads, 0);
    },
  );
