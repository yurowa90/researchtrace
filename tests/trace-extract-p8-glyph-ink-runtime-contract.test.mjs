// Runtime contract pretests; PDF.js-style fresh typed-array views and native canvas defaults.
// Synthetic cmap/maxp bytes are not a loadable browser FontFace. No real browser is used.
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

// Like pinned FontInfo.data, each property access returns a new view over one backing range.
function runtimeFont() {
  const seed = syntheticInkFontBytes();
  const baseOffset = 16;
  const baseLength = seed.length + 4;
  const originalBuffer = new ArrayBuffer(baseOffset + baseLength * 2 + 16);
  new Uint8Array(originalBuffer, baseOffset, baseLength).set(seed);
  new Uint8Array(originalBuffer, baseOffset + baseLength, baseLength).set(seed);
  let buffer = originalBuffer,
    offset = baseOffset,
    length = baseLength;
  let accesses = 0,
    spoof = false;
  const font = syntheticInkFont();
  Object.defineProperty(font, "data", {
    configurable: true,
    enumerable: true,
    get() {
      accesses++;
      const view = new Uint8Array(buffer, offset, length);
      if (spoof) {
        // Own properties must not disguise the real TypedArray backing identity.
        Object.defineProperties(view, {
          buffer: { value: originalBuffer },
          byteOffset: { value: baseOffset },
          byteLength: { value: baseLength },
        });
      }
      return view;
    },
  });
  return {
    font,
    get accesses() {
      return accesses;
    },
    changeBuffer() {
      buffer = originalBuffer.slice(0);
    },
    changeOffset() {
      offset = baseOffset + baseLength;
    },
    changeLength() {
      length = baseLength + 1;
    },
    mutateBytes() {
      new Uint8Array(buffer)[offset + length - 1] ^= 1;
    },
    spoofOwnIdentity() {
      spoof = true;
    },
  };
}

test("P8 runtime fresh Uint8Array views with identical intrinsic backing range are accepted", async () => {
  const create = await factory();
  const evidence = runtimeFont();
  const first = evidence.font.data,
    second = evidence.font.data;
  assert.notEqual(first, second);
  assert.equal(first.buffer, second.buffer);
  assert.equal(first.byteOffset, 16);
  assert.equal(first.byteOffset, second.byteOffset);
  assert.equal(first.byteLength, second.byteLength);
  const h = harness({ font: evidence.font });
  const result = await observe(create, h);
  assert.equal(result.layoutItems[0].text, "A");
  assert.equal(result.glyphs.length, 1);
  assert.equal(result.glyphs[0].fontChar, "A");
  assert.equal(h.calls.length, 1);
  assert.ok(evidence.accesses > 2, "fresh getter is exercised by actual observer checks");
});

test("P8 runtime same font object and backing survive sequential pages with fresh data views", async () => {
  const create = await factory();
  const evidence = runtimeFont();
  const h = harness({ font: evidence.font });
  const doc = create(h.ownerDocument);
  try {
    const first = await doc.observePage(h.input);
    const second = await doc.observePage(h.input);
    assert.deepEqual(second, first);
    assert.equal(h.canvases.length, 2);
    assert.notEqual(h.contexts[0], h.contexts[1]);
    assert.equal(h.calls.length, 2);
  } finally {
    doc.dispose();
    h.assertRestored();
  }
});

test("P8 runtime fresh views are accepted for no-draw-only font verification", async () => {
  const create = await factory();
  const evidence = runtimeFont();
  const rows = defaultRows();
  rows[3] = [OPS.showText, [[space({ isInFont: false, fontChar: "" })]]];
  const h = harness({ font: evidence.font, rows, paints: [], flow: filtered });
  assert.deepEqual(await observe(create, h), { layoutItems: [], glyphs: [] });
  assert.equal(h.calls.length, 0);
});

for (const [label, change] of [
  ["different buffer with identical bytes", (e) => e.changeBuffer()],
  ["different offset with identical bytes", (e) => e.changeOffset()],
  ["different view length with valid trailing padding", (e) => e.changeLength()],
  ["in-place trailing byte mutation", (e) => e.mutateBytes()],
])
  test("P8 runtime rejects " + label + " after real call", async () => {
    const create = await factory();
    const evidence = runtimeFont();
    let measured = false;
    const h = harness({
      font: evidence.font,
      beforeMeasure() {
        measured = true;
      },
      beforeResolve() {
        change(evidence);
      },
    });
    await rejected(create, h);
    assert.equal(h.calls.length, 1);
    assert.equal(
      measured,
      true,
      "initial fresh view must reach actual measurement before mutation",
    );
  });

for (const [label, change] of [
  ["buffer", (e) => e.changeBuffer()],
  ["offset", (e) => e.changeOffset()],
  ["length", (e) => e.changeLength()],
])
  test(
    "P8 runtime intrinsic " + label + " identity cannot be hidden by own properties",
    async () => {
      const create = await factory();
      const evidence = runtimeFont();
      let measured = false;
      const h = harness({
        font: evidence.font,
        beforeMeasure() {
          measured = true;
        },
        beforeResolve() {
          change(evidence);
          evidence.spoofOwnIdentity();
        },
      });
      await rejected(create, h);
      assert.equal(h.calls.length, 1);
      assert.equal(
        measured,
        true,
        "initial fresh view must reach actual measurement before spoofing",
      );
    },
  );

for (const initialDirection of ["inherit", "ltr"])
  test(
    "P8 runtime start/" + initialDirection + " canvas default is initialized before render only",
    async () => {
      const create = await factory();
      const writes = [];
      let phase = "setup";
      const h = harness({
        configureContext(context) {
          for (const [property, initial] of [
            ["textAlign", "start"],
            ["direction", initialDirection],
          ]) {
            let value = initial;
            Object.defineProperty(context, property, {
              configurable: true,
              enumerable: true,
              get() {
                return value;
              },
              set(next) {
                writes.push({ property, value: next, phase });
                value = next;
              },
            });
          }
        },
        onFactory({ renderInput }) {
          assert.equal(renderInput.context.textAlign, "left");
          assert.equal(renderInput.context.direction, "ltr");
          assert.ok(writes.some((w) => w.property === "textAlign" && w.value === "left"));
          assert.ok(writes.every((w) => w.phase === "setup"));
          phase = "render";
        },
      });
      const result = await observe(create, h);
      assert.equal(result.glyphs.length, 1);
      assert.equal(h.calls.length, 1);
      assert.ok(
        writes.every((w) => w.phase === "setup"),
        "observer must not repair state during drawing",
      );
    },
  );

for (const [align, direction] of [
  ["right", "ltr"],
  ["right", "inherit"],
  ["left", "rtl"],
  ["start", "rtl"],
  ["left", "inherit"],
])
  test(
    "P8 runtime nondefault " + align + "/" + direction + " is rejected without repair",
    async () => {
      const create = await factory();
      const h = harness({
        configureContext(context) {
          context.textAlign = align;
          context.direction = direction;
        },
      });
      await rejected(create, h);
      for (const context of h.contexts) {
        assert.equal(context.textAlign, align);
        assert.equal(context.direction, direction);
      }
    },
  );

for (const direction of ["inherit", "ltr", "rtl"])
  test(
    "P8 runtime start/" + direction + " introduced during rendering is not normalized",
    async () => {
      const create = await factory();
      const h = harness({
        flow(env) {
          filtered(env);
          env.context.textAlign = "start";
          env.context.direction = direction;
          const returned = env.context.fillText("A", 0, 0);
          assert.equal(returned, token);
        },
      });
      await rejected(create, h);
      assert.equal(h.calls.length, 1);
      assert.equal(h.context.textAlign, "start");
      assert.equal(h.context.direction, direction);
    },
  );

// Chromium's empty initial spacing values must be normalized only on the owned canvas,
// before the real renderer starts; later unsupported state remains a rejection.
for (const property of ["letterSpacing", "wordSpacing"]) {
  test("P8 runtime initial empty " + property + " is set to 0px before render", async () => {
    const create = await factory();
    const writes = [];
    let phase = "setup";
    const h = harness({
      configureContext(context) {
        let value = "";
        Object.defineProperty(context, property, {
          configurable: true,
          enumerable: true,
          get() {
            return value;
          },
          set(next) {
            writes.push({ next, phase });
            value = next;
          },
        });
      },
      onFactory({ renderInput }) {
        assert.equal(renderInput.context[property], "0px");
        assert.deepEqual(writes, [{ next: "0px", phase: "setup" }]);
        phase = "render";
      },
    });
    const result = await observe(create, h);
    assert.equal(result.glyphs.length, 1);
    assert.equal(h.calls.length, 1);
    assert.deepEqual(writes, [{ next: "0px", phase: "setup" }]);
  });

  test("P8 runtime empty " + property + " introduced during render is not repaired", async () => {
    const create = await factory();
    const h = harness({
      flow(env) {
        filtered(env);
        env.context[property] = "";
        assert.equal(env.context.fillText("A", 0, 0), token);
      },
    });
    await rejected(create, h);
    assert.equal(h.calls.length, 1);
    assert.equal(h.context[property], "");
  });

  test("P8 runtime initial nonzero " + property + " is rejected unchanged", async () => {
    const create = await factory();
    const h = harness({
      configureContext(context) {
        context[property] = "1px";
      },
    });
    await rejected(create, h);
    assert.equal(h.contexts.length, 1);
    assert.equal(h.contexts[0][property], "1px");
  });

  test("P8 runtime " + property + " initialization requires successful 0px readback", async () => {
    const create = await factory();
    const writes = [];
    const h = harness({
      configureContext(context) {
        Object.defineProperty(context, property, {
          configurable: true,
          enumerable: true,
          get() {
            return "";
          },
          // Simulates a runtime that exposes the property but ignores its setter.
          set(next) {
            writes.push(next);
          },
        });
      },
    });
    await rejected(create, h);
    assert.deepEqual(writes, ["0px"]);
    assert.equal(h.renderCount, 0, "unsupported readback must fail before rendering");
    assert.equal(h.calls.length, 0);
  });
}

test("P8 runtime existing 0px spacing getters are accepted without rewriting", async () => {
  const create = await factory();
  const writes = [];
  const h = harness({
    configureContext(context) {
      for (const property of ["letterSpacing", "wordSpacing"])
        Object.defineProperty(context, property, {
          configurable: true,
          enumerable: true,
          get() {
            return "0px";
          },
          set(next) {
            writes.push({ property, next });
          },
        });
    },
    onFactory({ renderInput }) {
      assert.equal(renderInput.context.letterSpacing, "0px");
      assert.equal(renderInput.context.wordSpacing, "0px");
    },
  });
  const result = await observe(create, h);
  assert.equal(result.glyphs.length, 1);
  assert.deepEqual(writes, []);
});
