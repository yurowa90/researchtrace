import { syntheticFontRealm } from "./fixtures/record-extract/synthetic-font-face.mjs";
// Synthetic contract pretests only. No browser, renderer, or private inputs.
import test from "node:test";
import assert from "node:assert/strict";
import { createRectClipObserver } from "../lib/trace/record-extract/rect-clip-observer.ts";
import { createGlyphInkDocument } from "../lib/trace/record-extract/glyph-ink-observer.ts";
import { syntheticInkFont } from "./fixtures/record-extract/synthetic-ink-font.mjs";

const ERROR = "PDF_GLYPH_INK_NOT_VERIFIED";
const TOKEN = Object.freeze({ nativeReturn: true });
const OPS = {
  dependency: 1,
  setLineWidth: 2,
  setMiterLimit: 5,
  save: 10,
  restore: 11,
  transform: 12,
  fill: 22,
  endPath: 28,
  clip: 29,
  eoClip: 30,
  beginText: 31,
  setFont: 37,
  setTextRenderingMode: 38,
  setTextMatrix: 42,
  showText: 44,
  constructPath: 91,
};
const VIEW = { width: 100, height: 100, transform: [1, 0, 0, -1, 0, 100] };
const RECT = [0, 10, 10, 1, 90, 10, 1, 90, 90, 1, 10, 90, 4];
const SMALL = [0, 15, 15, 1, 30, 15, 1, 30, 30, 1, 15, 30, 4];
const MUTATORS = [
  "moveTo",
  "lineTo",
  "closePath",
  "bezierCurveTo",
  "quadraticCurveTo",
  "arc",
  "arcTo",
  "ellipse",
  "rect",
  "roundRect",
  "addPath",
];
const METHODS = [
  "fillText",
  "strokeText",
  "measureText",
  "getTransform",
  "getLineDash",
  "clip",
  "save",
  "restore",
  "fill",
  "stroke",
  "fillRect",
  "strokeRect",
  "clearRect",
  "drawImage",
  "putImageData",
];
const METRICS = {
  actualBoundingBoxLeft: 1,
  actualBoundingBoxRight: 3,
  actualBoundingBoxAscent: 4,
  actualBoundingBoxDescent: 1,
  width: 8,
};
const glyph = () => ({
  unicode: "A",
  fontChar: "A",
  width: 500,
  isSpace: false,
  isInFont: true,
  accent: null,
});
const sourceClip = (path = RECT, bounds = [10, 10, 90, 90], rule = "clip", paint = OPS.endPath) => [
  [OPS[rule], null],
  [OPS.constructPath, [paint, [[...path]], [...bounds]]],
];
const textRows = (mode = 0) => [
  [OPS.beginText, null],
  [OPS.setFont, ["F", 16]],
  [OPS.setTextMatrix, [[1, 0, 0, 1, 20, 20]]],
  [OPS.setTextRenderingMode, [mode]],
  [OPS.setLineWidth, [2]],
  [OPS.setMiterLimit, [3]],
  [OPS.showText, [[glyph()]]],
];
// Explicit script, not an interpreter of the source path or text advance.
function nativeRect(
  realm,
  points = [
    [10, 10],
    [90, 10],
    [90, 90],
    [10, 90],
  ],
) {
  const path = new realm.Path2D();
  assert.equal(path.moveTo(...points[0]), TOKEN);
  assert.equal(path.lineTo(...points[1]), TOKEN);
  assert.equal(path.lineTo(...points[2]), TOKEN);
  assert.equal(path.lineTo(...points[3]), TOKEN);
  assert.equal(path.closePath(), TOKEN);
  return path;
}
const clipAction =
  (options = {}) =>
  ({ context, realm }) => {
    context.ctm = [...(options.ctm ?? [1, 0, 0, -1, 0, 100])];
    const path = options.path
      ? options.path({ context, realm })
      : nativeRect(realm, options.points);
    const args = options.args
      ? options.args(path)
      : options.rule === "evenodd"
        ? [path, "evenodd"]
        : [path];
    return Reflect.apply(context.clip, options.otherThis ? Object.create(context) : context, args);
  };
const glyphAction =
  (mode = 0, ctm = [1, 0, 0, 1, 20, 80]) =>
  ({ context }) => {
    context.ctm = [...ctm];
    const results = [];
    if (mode !== 1) results.push(context.fillText("A", 0, 0));
    if (mode !== 0) results.push(context.strokeText("A", 0, 0));
    return results;
  };
const descriptors = (object, names) =>
  Object.fromEntries(names.map((name) => [name, Object.getOwnPropertyDescriptor(object, name)]));

function harness(options = {}) {
  const font = syntheticInkFont(),
    fonts = new Set(),
    controller = new AbortController();
  const rows = options.rows ?? [...sourceClip(), ...textRows(options.mode ?? 0)];
  const operators = { fnArray: rows.map(([op]) => op), argsArray: rows.map(([, args]) => args) };
  const nativeCalls = [],
    pathCalls = [],
    returns = [],
    caught = [],
    contexts = [],
    cleanupEvents = [];
  let renderCount = 0,
    cancelCount = 0,
    settled = false;
  function native(kind, receiver, args) {
    nativeCalls.push({ kind, receiver, args });
    if (options.throwKind === kind) throw options.nativeError;
    return TOKEN;
  }
  class NativePath {
    constructor(...args) {
      pathCalls.push({ kind: "constructor", receiver: this, args });
      if (options.throwKind === "constructor") throw options.nativeError;
    }
  }
  for (const name of MUTATORS)
    Object.defineProperty(NativePath.prototype, name, {
      configurable: true,
      writable: true,
      enumerable: false,
      value: function (...args) {
        pathCalls.push({ kind: name, receiver: this, args });
        if (options.throwKind === name) throw options.nativeError;
        return TOKEN;
      },
    });
  if (options.frozenMethod)
    Object.defineProperty(NativePath.prototype, options.frozenMethod, {
      configurable: false,
      writable: false,
    });
  const realmTarget = options.realm ?? { Path2D: NativePath },
    OriginalPath = realmTarget.Path2D;
  if (!Object.hasOwn(realmTarget, "FontFace")) {
    Object.defineProperty(
      realmTarget,
      "FontFace",
      Object.getOwnPropertyDescriptor(syntheticFontRealm().view, "FontFace"),
    );
  }
  let fontFace;
  const restoreFault = {
    installed: false,
    blocked: 0,
    error: new Error("SYNTHETIC_GLOBAL_PATH_RESTORE_FAILURE"),
  };
  // Fault only restoration of the original constructor, never installation or render.
  const realm = options.failGlobalRestore
    ? new Proxy(realmTarget, {
        defineProperty(target, name, descriptor) {
          if (name === "Path2D" && descriptor.value === OriginalPath && restoreFault.installed) {
            restoreFault.blocked++;
            cleanupEvents.push({ kind: "global-restore-failed" });
            throw restoreFault.error;
          }
          const success = Reflect.defineProperty(target, name, descriptor);
          if (success && name === "Path2D" && descriptor.value !== OriginalPath)
            restoreFault.installed = true;
          return success;
        },
      })
    : realmTarget;
  const pathDescriptors = descriptors(OriginalPath.prototype, MUTATORS);
  const globalDescriptor = Object.getOwnPropertyDescriptor(realm, "Path2D");
  const proto = {
    ...Object.fromEntries(
      ["fill", "stroke", "fillRect", "strokeRect", "clearRect", "drawImage", "putImageData"].map(
        (kind) => [
          kind,
          function (...args) {
            return native(kind, this, args);
          },
        ],
      ),
    ),
    fillText(...args) {
      return native("fillText", this, args);
    },
    strokeText(...args) {
      return native("strokeText", this, args);
    },
    measureText() {
      return { ...METRICS, ...options.metrics };
    },
    getTransform() {
      const [a, b, c, d, e, f] = this.ctm;
      return { a, b, c, d, e, f };
    },
    getLineDash() {
      return [];
    },
    clip(...args) {
      const value = native("clip", this, args);
      this.nativeClip = args[0];
      return value;
    },
    save(...args) {
      const value = native("save", this, args);
      this.nativeStack.push({ ctm: [...this.ctm], nativeClip: this.nativeClip });
      return value;
    },
    restore(...args) {
      const value = native("restore", this, args),
        previous = this.nativeStack.pop();
      if (previous) Object.assign(this, previous);
      return value;
    },
  };
  const ownerDocument = {
    fonts,
    defaultView: realm,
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
        ctm: [1, 0, 0, -1, 0, 100],
        nativeClip: null,
        nativeStack: [],
        font: '16px "' + font.loadedName + '", sans-serif',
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
        miterLimit: 3,
        lineCap: "butt",
        lineJoin: "miter",
        lineDashOffset: 0,
      });
      if (options.ownMethods)
        for (const name of METHODS)
          Object.defineProperty(context, name, {
            configurable: true,
            writable: true,
            enumerable: false,
            value: proto[name],
          });
      context.savedDescriptors = descriptors(context, METHODS);
      for (const axis of ["width", "height"]) {
        let value = 0;
        Object.defineProperty(canvas, axis, {
          get() {
            return value;
          },
          set(next) {
            if (next === 0 && (renderCount || options.failGlobalRestore)) {
              if (renderCount) assert.equal(settled, true, "settle before bitmap release");
              if (options.failGlobalRestore) {
                // Only these fault-injection cases waive the impossible global restore.
                assertRecoverableRestored();
                cleanupEvents.push({ kind: "bitmap-reset", axis, settled, renderCount });
              } else if (options.assertBitmapRelease) {
                assertPathRestored();
                options.assertBitmapRelease(context);
              } else assertRestored();
            }
            value = next;
          },
        });
      }
      contexts.push(context);
      options.onContext?.(context);
      return canvas;
    },
  };
  const actions =
    options.actions ??
    new Map([
      [1, clipAction(options.clip)],
      [rows.length - 1, glyphAction(options.mode ?? 0)],
    ]);
  const input = {
    operators,
    OPS,
    viewport: options.viewport ?? VIEW,
    signal: controller.signal,
    supportedClips: "rectangular-end-path",
    ...(options.mode ? { supportedPaints: "fill-and-stroke" } : {}),
    resolveFont() {
      return font;
    },
    getTextPaints() {
      assert.equal(settled, true);
      return operators.fnArray.flatMap((op, order) =>
        op === OPS.showText ? [{ order, visible: true, bbox: [0, 0, 1, 1] }] : [],
      );
    },
    render({ context, operationsFilter }) {
      renderCount++;
      const promise = Promise.resolve()
        .then(async () => {
          fontFace ??= new realm.FontFace(font.loadedName, font.data, {});
          fonts.add(fontFace);
          await options.beforeLoop?.();
          for (let order = 0; order < operators.fnArray.length; order++) {
            assert.equal(operationsFilter(order), true);
            if (actions.has(order)) {
              try {
                returns.push(await actions.get(order)({ context, realm, controller, order }));
              } catch (error) {
                caught.push(error);
                throw error;
              }
            }
          }
          await options.afterLoop?.({ context, realm, controller });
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
  if (options.noOptIn) delete input.supportedClips;
  function assertPathRestored() {
    assert.deepEqual(Object.getOwnPropertyDescriptor(realm, "Path2D"), globalDescriptor);
    assert.deepEqual(descriptors(OriginalPath.prototype, MUTATORS), pathDescriptors);
  }
  function assertRestored() {
    assertPathRestored();
    assertRecoverableRestored();
  }
  function assertRecoverableRestored() {
    assert.deepEqual(descriptors(OriginalPath.prototype, MUTATORS), pathDescriptors);
    for (const context of contexts)
      assert.deepEqual(descriptors(context, METHODS), context.savedDescriptors);
  }
  return {
    input,
    ownerDocument,
    realm,
    OriginalPath,
    nativeCalls,
    pathCalls,
    returns,
    caught,
    contexts,
    controller,
    actions,
    assertPathRestored,
    assertRestored,
    assertRecoverableRestored,
    restoreFault,
    cleanupEvents,
    restoreGlobalForLeaseProbe() {
      // Restore the native constructor externally so a subsequent rejection cannot
      // be attributed merely to the poisoned constructor instead of the realm lease.
      Object.defineProperty(realmTarget, "Path2D", globalDescriptor);
    },
    get renderCount() {
      return renderCount;
    },
    get cancelCount() {
      return cancelCount;
    },
  };
}
async function observe(h) {
  const document = createGlyphInkDocument(h.ownerDocument);
  try {
    return await document.observePage(h.input);
  } finally {
    document.dispose();
    h.assertRestored();
  }
}
async function rejected(h, nativeKinds) {
  await assert.rejects(observe(h), (error) => error instanceof Error && error.message === ERROR);
  if (nativeKinds) {
    assert.equal(h.renderCount, 1, "exercise actual observations, not only source rejection");
    assert.deepEqual(
      h.nativeCalls.map((call) => call.kind),
      nativeKinds,
    );
  }
}
function box(actual, expected) {
  assert.equal(actual.length, 4);
  actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-12));
}

// Synthetic pinned-renderer lifecycle: beginDrawing saves once, normal completion
// restores once, and cancel also restores (even if called after completion).
// This intentionally models the non-idempotent native cleanup without PDF.js or
// a browser. The existing render harness and its descriptor assertions are reused.
function withNativeLifecycle(h) {
  const render = h.input.render;
  const state = { fulfilled: false, events: [], context: undefined };
  h.input.render = (input) => {
    const context = (state.context = input.context);
    state.events.push("begin");
    assert.equal(context.save(), TOKEN);
    const task = render(input);
    return {
      promise: task.promise.then((value) => {
        state.events.push("normal-end");
        assert.equal(context.restore(), TOKEN);
        state.fulfilled = true;
        return value;
      }),
      cancel() {
        state.events.push("cancel-end");
        task.cancel();
        assert.equal(context.restore(), TOKEN);
      },
    };
  };
  return state;
}

function assertLifecycleReleased(h, state) {
  h.assertRestored();
  assert.equal(state.context.canvas.width, 0);
  assert.equal(state.context.canvas.height, 0);
}

test("rect clip lifecycle never cancels a fulfilled render after proof acquisition fails", async () => {
  const h = harness();
  const state = withNativeLifecycle(h);
  let proofReads = 0;
  h.input.getTextPaints = () => {
    proofReads++;
    assert.equal(state.fulfilled, true);
    assert.equal(state.context.nativeStack.length, 0, "normal renderer cleanup already ran");
    throw new Error("SYNTHETIC_POST_RENDER_PROOF_FAILURE");
  };
  await rejected(h);
  assert.equal(proofReads, 1);
  assertLifecycleReleased(h, state);
  assert.equal(h.cancelCount, 0, "a fulfilled render must not be cancelled again");
  assert.deepEqual(state.events, ["begin", "normal-end"]);
  assert.deepEqual(
    h.nativeCalls.map((call) => call.kind),
    ["save", "clip", "fillText", "restore"],
  );
});

test("rect clip lifecycle keeps finish stack failure without cancelling a fulfilled render", async () => {
  const h = harness({
    afterLoop({ context }) {
      // Deliberate missing restore: finish must reject this, not silently repair it.
      assert.equal(context.save(), TOKEN);
    },
  });
  const state = withNativeLifecycle(h);
  const paints = h.input.getTextPaints;
  let proofReads = 0;
  h.input.getTextPaints = () => {
    proofReads++;
    assert.equal(state.fulfilled, true);
    assert.equal(state.context.nativeStack.length, 1, "reach finish with a known unmatched save");
    return paints();
  };
  await rejected(h);
  assert.equal(proofReads, 1);
  assertLifecycleReleased(h, state);
  assert.equal(h.cancelCount, 0, "finish rejection must not trigger a second renderer teardown");
  assert.deepEqual(state.events, ["begin", "normal-end"]);
  assert.deepEqual(
    h.nativeCalls.map((call) => call.kind),
    ["save", "clip", "fillText", "save", "restore"],
  );
});

test("rect clip lifecycle preserves an earlier glyph latch without a post-fulfillment cancel", async () => {
  const h = harness({
    actions: new Map([
      [1, clipAction()],
      [
        8,
        (env) => {
          env.context.letterSpacing = "1px";
          const result = glyphAction()(env);
          env.context.letterSpacing = "0px";
          assert.deepEqual(result, [TOKEN], "the original fill still runs exactly once");
          return result;
        },
      ],
    ]),
  });
  const state = withNativeLifecycle(h);
  const paints = h.input.getTextPaints;
  let proofReads = 0;
  h.input.getTextPaints = () => {
    proofReads++;
    assert.equal(state.fulfilled, true);
    assert.equal(state.context.nativeStack.length, 0);
    return paints();
  };
  await rejected(h);
  assert.equal(proofReads, 1, "the glyph latch survives a successfully fulfilled renderer");
  assertLifecycleReleased(h, state);
  assert.equal(h.cancelCount, 0, "glyph failure must not be replaced by repeated teardown");
  assert.deepEqual(state.events, ["begin", "normal-end"]);
  assert.deepEqual(
    h.nativeCalls.map((call) => call.kind),
    ["save", "clip", "fillText", "restore"],
  );
});

test("rect clip lifecycle cancels an in-flight render once and waits to release instrumentation", async () => {
  let release, entered;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const started = new Promise((resolve) => {
    entered = resolve;
  });
  const h = harness({
    async beforeLoop() {
      entered();
      await gate;
    },
  });
  const state = withNativeLifecycle(h);
  let proofReads = 0;
  h.input.getTextPaints = () => {
    proofReads++;
    return [];
  };
  const pending = observe(h);
  const rejectedPending = assert.rejects(pending, { message: ERROR });
  try {
    await Promise.race([
      started,
      pending.then(() => {
        throw new Error("unexpected early fulfillment");
      }),
    ]);
    h.controller.abort();
    h.controller.abort();
    assert.equal(h.cancelCount, 1);
    assert.equal(state.fulfilled, false);
    assert.equal(Object.hasOwn(state.context, "save"), true);
    assert.equal(Object.hasOwn(state.context, "restore"), true);
    assert.equal(state.context.canvas.width, VIEW.width);
    assert.equal(state.context.canvas.height, VIEW.height);
  } finally {
    release();
    await rejectedPending;
  }
  assertLifecycleReleased(h, state);
  assert.equal(h.cancelCount, 1);
  assert.equal(proofReads, 0);
  assert.deepEqual(state.events, ["begin", "cancel-end"]);
  assert.deepEqual(
    h.nativeCalls.map((call) => call.kind),
    ["save", "restore"],
  );
});

test("rect clip opt-in observes native rectangle with negative d and preserves fill DTO", async () => {
  const h = harness(),
    result = await observe(h);
  assert.equal(result.glyphs.length, 1);
  box(result.glyphs[0].bbox, [0.19, 0.76, 0.04, 0.05]);
  assert.equal(Object.hasOwn(result.glyphs[0], "paints"), false);
  assert.deepEqual(
    h.pathCalls.map((call) => call.kind),
    ["constructor", "moveTo", "lineTo", "lineTo", "lineTo", "closePath"],
  );
  assert.deepEqual(
    h.nativeCalls.map((call) => call.kind),
    ["clip", "fillText"],
  );
  assert.equal(h.nativeCalls[0].args[0], h.pathCalls[0].receiver);
  assert.deepEqual(h.pathCalls[0].args, []);
  assert.deepEqual(
    h.pathCalls.slice(1).map((call) => call.args),
    [[10, 10], [90, 10], [90, 90], [10, 90], []],
  );
  for (const call of h.pathCalls) assert.equal(call.receiver, h.nativeCalls[0].args[0]);
  assert.deepEqual(h.returns, [TOKEN, [TOKEN]]);
});
test("rect clip nonzero passes exactly one native argument", async () => {
  const h = harness();
  await observe(h);
  assert.equal(h.nativeCalls[0].args.length, 1);
});
test("rect clip evenodd passes the exact source rule", async () => {
  const h = harness({
    rows: [...sourceClip(RECT, [10, 10, 90, 90], "eoClip"), ...textRows()],
    clip: { rule: "evenodd" },
  });
  await observe(h);
  assert.equal(h.nativeCalls[0].args.length, 2);
  assert.equal(h.nativeCalls[0].args[1], "evenodd");
});
test("rect clip default policy rejects source clip before render", async () => {
  const h = harness({ noOptIn: true });
  await rejected(h);
  assert.equal(h.renderCount, 0);
});
test("rect clip no-opt-in fill leaves global Path2D and prototype untouched", async () => {
  const h = harness({ noOptIn: true, rows: textRows(), actions: new Map() });
  h.actions.set(6, (env) => {
    h.assertPathRestored();
    return glyphAction()(env);
  });
  await observe(h);
});
test("rect clip exact boundary preserves the unmodified ink bbox", async () => {
  const path = [0, 19, 19, 1, 23, 19, 1, 23, 24, 1, 19, 24, 4];
  const h = harness({
    rows: [...sourceClip(path, [19, 19, 23, 24]), ...textRows()],
    clip: {
      points: [
        [19, 19],
        [23, 19],
        [23, 24],
        [19, 24],
      ],
    },
  });
  box((await observe(h)).glyphs[0].bbox, [0.19, 0.76, 0.04, 0.05]);
});
test("rect clip tiny overflow is rejected without epsilon allowance", async () => {
  const x = 19 + 1e-10;
  const h = harness({
    rows: [
      ...sourceClip([0, x, 19, 1, 23, 19, 1, 23, 24, 1, x, 24, 4], [x, 19, 23, 24]),
      ...textRows(),
    ],
    clip: {
      points: [
        [x, 19],
        [23, 19],
        [23, 24],
        [x, 24],
      ],
    },
  });
  await rejected(h, ["clip", "fillText"]);
});
test("rect clip partial glyph cannot be repaired by shrinking its bbox", async () => {
  const h = harness({
    rows: [
      ...sourceClip([0, 20, 10, 1, 90, 10, 1, 90, 90, 1, 20, 90, 4], [20, 10, 90, 90]),
      ...textRows(),
    ],
    clip: {
      points: [
        [20, 10],
        [90, 10],
        [90, 90],
        [20, 90],
      ],
    },
  });
  await rejected(h, ["clip", "fillText"]);
});
test("rect clip mode 2 preserves separate fill and stroke envelopes", async () => {
  const result = await observe(harness({ mode: 2 }));
  box(result.glyphs[0].paints[0].bbox, [0.19, 0.76, 0.04, 0.05]);
  box(result.glyphs[0].paints[1].bbox, [0.16, 0.73, 0.1, 0.11]);
});
test("rect clip mode 2 rejects stroke overflow even if fill fits", async () => {
  const h = harness({
    mode: 2,
    rows: [
      ...sourceClip([0, 18, 18, 1, 24, 18, 1, 24, 25, 1, 18, 25, 4], [18, 18, 24, 25]),
      ...textRows(2),
    ],
    clip: {
      points: [
        [18, 18],
        [24, 18],
        [24, 25],
        [18, 25],
      ],
    },
  });
  await rejected(h, ["clip", "fillText", "strokeText"]);
});
test("rect clip internal save restore need not correspond to source q Q", async () => {
  const h = harness({
    actions: new Map([
      [
        1,
        (env) => {
          assert.equal(env.context.save(), TOKEN);
          assert.equal(env.context.restore(), TOKEN);
          return clipAction()(env);
        },
      ],
      [
        8,
        (env) => {
          env.context.save();
          const value = glyphAction()(env);
          env.context.restore();
          return value;
        },
      ],
    ]),
  });
  await observe(h);
});
test("rect clip source q Q restores outer chain", async () => {
  const rows = [
    ...sourceClip(),
    [OPS.save, null],
    ...sourceClip(SMALL, [15, 15, 30, 30]),
    [OPS.restore, null],
    ...textRows(),
  ];
  const h = harness({
    rows,
    actions: new Map([
      [1, clipAction()],
      [2, ({ context }) => context.save()],
      [
        4,
        clipAction({
          points: [
            [15, 15],
            [30, 15],
            [30, 30],
            [15, 30],
          ],
        }),
      ],
      [5, ({ context }) => context.restore()],
      [12, glyphAction()],
    ]),
  });
  await observe(h);
});
test("rect clip missing native restore fails even when both rectangles contain ink", async () => {
  const rows = [
    ...sourceClip(),
    [OPS.save, null],
    ...sourceClip(SMALL, [15, 15, 30, 30]),
    [OPS.restore, null],
    ...textRows(),
  ];
  await rejected(
    harness({
      rows,
      actions: new Map([
        [1, clipAction()],
        [2, ({ context }) => context.save()],
        [
          4,
          clipAction({
            points: [
              [15, 15],
              [30, 15],
              [30, 30],
              [15, 30],
            ],
          }),
        ],
        [12, glyphAction()],
      ]),
    }),
    ["clip", "save", "clip", "fillText"],
  );
});
test("rect clip premature native restore to viewport fails", async () => {
  await rejected(
    harness({
      actions: new Map([
        [
          1,
          (env) => {
            env.context.save();
            clipAction()(env);
            env.context.restore();
          },
        ],
        [8, glyphAction()],
      ]),
    }),
    ["save", "clip", "restore", "fillText"],
  );
});
test("rect clip nested intersection retains the full measured bbox", async () => {
  const rows = [...sourceClip(), ...sourceClip(SMALL, [15, 15, 30, 30]), ...textRows()];
  const h = harness({
    rows,
    actions: new Map([
      [1, clipAction()],
      [
        3,
        clipAction({
          points: [
            [15, 15],
            [30, 15],
            [30, 30],
            [15, 30],
          ],
        }),
      ],
      [10, glyphAction()],
    ]),
  });
  box((await observe(h)).glyphs[0].bbox, [0.19, 0.76, 0.04, 0.05]);
});
for (const [name, path, bounds] of [
  ["same-bbox triangle", [0, 10, 10, 1, 90, 10, 1, 90, 90, 4], [10, 10, 90, 90]],
  ["diagonal fourth edge", [0, 10, 10, 1, 90, 10, 1, 90, 90, 1, 11, 90, 4], [10, 10, 90, 90]],
  ["extra subpath", [...RECT, ...SMALL], [10, 10, 90, 90]],
  ["missing close", RECT.slice(0, -1), [10, 10, 90, 90]],
  ["false minMax", RECT, [9, 10, 90, 90]],
  ["zero area", [0, 10, 10, 1, 10, 10, 1, 10, 90, 1, 10, 90, 4], [10, 10, 10, 90]],
  ["nonfinite coordinate", [0, NaN, 10, ...RECT.slice(3)], [10, 10, 90, 90]],
])
  test("rect clip source rejects " + name, async () => {
    const h = harness({ rows: [...sourceClip(path, bounds), ...textRows()] });
    await rejected(h);
    assert.equal(h.renderCount, 0);
  });
test("rect clip rejects intervening source operator before consumption", async () => {
  const pair = sourceClip();
  await rejected(harness({ rows: [pair[0], [OPS.setLineWidth, [2]], pair[1], ...textRows()] }));
});
test("rect clip rejects paint-combined consumption", async () => {
  await rejected(
    harness({ rows: [...sourceClip(RECT, [10, 10, 90, 90], "clip", OPS.fill), ...textRows()] }),
  );
});
test("rect clip rejects missing source consumption", async () => {
  await rejected(harness({ rows: [[OPS.clip, null], ...textRows()] }));
});
test("rect clip rejects native clip at declaration index", async () => {
  await rejected(
    harness({
      actions: new Map([
        [0, clipAction()],
        [8, glyphAction()],
      ]),
    }),
    ["clip"],
  );
});
test("rect clip rejects missing native consumption", async () => {
  await rejected(
    harness({
      actions: new Map([
        [1, ({ realm }) => nativeRect(realm)],
        [8, glyphAction()],
      ]),
    }),
    [],
  );
});
test("rect clip duplicates still delegate both native calls", async () => {
  await rejected(
    harness({
      actions: new Map([
        [
          1,
          (env) => {
            clipAction()(env);
            clipAction()(env);
          },
        ],
        [8, glyphAction()],
      ]),
    }),
    ["clip", "clip"],
  );
});
test("rect clip rejects extra clip outside source plan", async () => {
  await rejected(
    harness({
      actions: new Map([
        [1, clipAction()],
        [
          8,
          (env) => {
            glyphAction()(env);
            return clipAction()(env);
          },
        ],
      ]),
    }),
    ["clip", "fillText", "clip"],
  );
});
for (const [name, path] of [
  ["SVG constructor", ({ realm }) => new realm.Path2D("M10 10H90V90H10Z")],
  ["copy constructor", ({ realm }) => new realm.Path2D(nativeRect(realm))],
  [
    "addPath",
    ({ realm }) => {
      const p = nativeRect(realm);
      p.addPath(nativeRect(realm));
      return p;
    },
  ],
  [
    "extra mutation",
    ({ realm }) => {
      const p = nativeRect(realm);
      p.lineTo(10, 10);
      return p;
    },
  ],
  [
    "curve substitution",
    ({ realm }) => {
      const p = new realm.Path2D();
      p.moveTo(10, 10);
      p.bezierCurveTo(90, 10, 90, 90, 10, 90);
      p.closePath();
      return p;
    },
  ],
  [
    "same bbox wrong vertices",
    ({ realm }) =>
      nativeRect(realm, [
        [10, 10],
        [90, 90],
        [90, 10],
        [10, 90],
      ]),
  ],
  ["forged metadata", () => ({ verified: true, bbox: [10, 10, 90, 90], commands: RECT })],
])
  test("rect clip actual rejects " + name + " and delegates", async () => {
    await rejected(harness({ clip: { path } }), ["clip"]);
  });
test("rect clip rejects cached native path created before observation", async () => {
  const h = harness(),
    cached = nativeRect(h.realm);
  h.actions.set(1, clipAction({ path: () => cached }));
  await rejected(h, ["clip"]);
});
for (const [name, clip] of [
  ["wrong rule", { rule: "evenodd" }],
  ["explicit nonzero extra argument", { args: (p) => [p, "nonzero"] }],
  ["third argument", { args: (p) => [p, "nonzero", TOKEN] }],
  ["current-path overload", { args: () => [] }],
  ["other receiver", { otherThis: true }],
  ["CTM translation mismatch", { ctm: [1, 0, 0, -1, 1, 100] }],
  ["CTM shear", { ctm: [1, 0.1, 0, -1, 0, 100] }],
  ["singular CTM", { ctm: [0, 0, 0, -1, 0, 100] }],
])
  test("rect clip rejects " + name + " with original invocation", async () => {
    const h = harness({ clip });
    await rejected(h, ["clip"]);
    assert.equal(h.returns[0], TOKEN);
    if (clip.otherThis) assert.notEqual(h.nativeCalls[0].receiver, h.contexts[0]);
  });
test("rect clip native exception preserves identity and cleanup", async () => {
  const error = new Error("SYNTHETIC_CLIP_ERROR"),
    h = harness({ throwKind: "clip", nativeError: error });
  await rejected(h, ["clip"]);
  assert.equal(h.caught[0], error);
});
test("rect clip mutator exception preserves identity and cleanup", async () => {
  const error = new Error("SYNTHETIC_LINE_ERROR"),
    h = harness({ throwKind: "lineTo", nativeError: error });
  await rejected(h, []);
  assert.equal(h.caught[0], error);
  assert.equal(h.pathCalls.filter((c) => c.kind === "lineTo").length, 1);
});
test("rect clip original own context descriptors are restored", async () => {
  await observe(harness({ ownMethods: true }));
});
test("rect clip abort settles before restoring realm and releasing bitmap", async () => {
  const h = harness({
    actions: new Map([
      [
        1,
        (env) => {
          clipAction()(env);
          env.controller.abort();
        },
      ],
      [8, glyphAction()],
    ]),
  });
  await rejected(h, ["clip"]);
  assert.ok(h.cancelCount >= 1);
});
test("rect clip render failure restores realm and releases lease", async () => {
  const h = harness({ renderError: new Error("SYNTHETIC_RENDER_ERROR") });
  await rejected(h, ["clip", "fillText"]);
  await observe(harness({ realm: h.realm }));
});
test("rect clip source stack 65 is rejected before rendering", async () => {
  const h = harness({
    rows: [...Array.from({ length: 65 }, () => [OPS.save, null]), ...sourceClip(), ...textRows()],
  });
  await rejected(h);
  assert.equal(h.renderCount, 0);
});
test("rect clip source 200001 operator ceiling is enforced", async () => {
  const h = harness({ rows: Array.from({ length: 200001 }, () => [OPS.dependency, [[]]]) });
  await rejected(h);
  assert.equal(h.renderCount, 0);
});
test("rect clip native save 129 delegates overflow call then rejects", async () => {
  const h = harness({
    actions: new Map([
      [
        1,
        (env) => {
          for (let i = 0; i < 129; i++) assert.equal(env.context.save(), TOKEN);
          for (let i = 0; i < 129; i++) assert.equal(env.context.restore(), TOKEN);
          return clipAction()(env);
        },
      ],
      [8, glyphAction()],
    ]),
  });
  await rejected(h, [...Array(129).fill("save"), ...Array(129).fill("restore"), "clip"]);
});
test("rect clip source clip 10001 exceeds the plan ceiling", async () => {
  const rows = Array.from({ length: 10001 }, () => sourceClip()).flat();
  const h = harness({ rows: [...rows, ...textRows()] });
  await rejected(h);
  assert.equal(h.renderCount, 0);
});
test("rect clip tracked path 10001 delegates construction then rejects", async () => {
  const h = harness({
    actions: new Map([
      [
        1,
        (env) => {
          for (let i = 0; i < 10000; i++) new env.realm.Path2D();
          return clipAction()(env);
        },
      ],
      [8, glyphAction()],
    ]),
  });
  await rejected(h, ["clip"]);
  assert.equal(h.pathCalls.filter((call) => call.kind === "constructor").length, 10001);
});
test("rect clip constructor exception preserves identity and cleanup", async () => {
  const error = new Error("SYNTHETIC_CONSTRUCTOR_ERROR");
  const h = harness({ throwKind: "constructor", nativeError: error });
  await rejected(h, []);
  assert.equal(h.caught[0], error);
  assert.equal(h.pathCalls.length, 1);
});
test("rect clip native save exception preserves identity and cleanup", async () => {
  const error = new Error("SYNTHETIC_SAVE_ERROR");
  const h = harness({
    throwKind: "save",
    nativeError: error,
    actions: new Map([[1, ({ context }) => context.save()]]),
  });
  await rejected(h, ["save"]);
  assert.equal(h.caught[0], error);
});
test("rect clip global descriptor tampering cannot return success", async () => {
  const h = harness({
    afterLoop({ realm }) {
      realm.Path2D = function ForgedPath() {};
    },
  });
  await rejected(h, ["clip", "fillText"]);
});
test("rect clip uninstrumentable prototype preserves all original descriptors", async () => {
  const h = harness({ frozenMethod: "lineTo" });
  await rejected(h);
  assert.equal(h.renderCount, 0);
});
test("rect clip realm lease rejects simultaneous observation and allows later reuse", async () => {
  let start, release;
  const started = new Promise((resolve) => {
    start = resolve;
  });
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const first = harness({
    beforeLoop: async () => {
      start();
      await gate;
    },
  });
  const document = createGlyphInkDocument(first.ownerDocument);
  const pending = document.observePage(first.input);
  // Missing implementation must fail promptly rather than wait forever for render.
  const state = await Promise.race([
    started.then(() => "started"),
    pending.then(
      () => "done",
      () => "rejected",
    ),
  ]);
  if (state !== "started") {
    document.dispose();
    release();
    await pending.catch(() => {});
    assert.equal(state, "started", "opt-in must reach render");
  }
  try {
    const second = harness({ realm: first.realm });
    // S2 now leases the constructor at document creation, before any page render.
    assert.throws(() => createGlyphInkDocument(second.ownerDocument), { message: ERROR });
    assert.equal(second.renderCount, 0);
  } finally {
    release();
    try {
      await pending;
    } finally {
      document.dispose();
      first.assertRestored();
    }
  }
  await observe(harness({ realm: first.realm }));
});

function assertGlobalRestoreFailureReleasedBitmap(h, expectedRenderCount) {
  assert.equal(h.renderCount, expectedRenderCount);
  assert.equal(h.restoreFault.installed, true, "constructor instrumentation was installed");
  assert.ok(
    h.restoreFault.blocked > 0,
    "the Proxy actually threw during original constructor restoration",
  );
  assert.notEqual(
    h.realm.Path2D,
    h.OriginalPath,
    "the injected restoration failure remains observable",
  );
  assert.equal(h.contexts.length, 1);
  assert.equal(h.contexts[0].canvas.width, 0, "release the bitmap even when restoration fails");
  assert.equal(h.contexts[0].canvas.height, 0, "release both bitmap dimensions");
  h.assertRecoverableRestored();
  const failedAt = h.cleanupEvents.findIndex((event) => event.kind === "global-restore-failed");
  const resets = h.cleanupEvents.filter((event) => event.kind === "bitmap-reset");
  assert.deepEqual(
    resets.map((event) => event.axis),
    ["width", "height"],
  );
  for (const event of resets) {
    assert.ok(
      h.cleanupEvents.indexOf(event) > failedAt,
      "attempt global restoration before bitmap release",
    );
    assert.equal(event.renderCount, expectedRenderCount);
    assert.equal(event.settled, expectedRenderCount === 1);
  }
}

test("rect clip successful render still releases bitmap when global restoration throws and retains lease", async () => {
  const h = harness({ failGlobalRestore: true, ownMethods: true });
  const document = createGlyphInkDocument(h.ownerDocument);
  try {
    // Do not use observe(): its normal assertRestored intentionally cannot pass here.
    await assert.rejects(document.observePage(h.input), (error) => error.message === ERROR);
    assert.deepEqual(
      h.nativeCalls.map((call) => call.kind),
      ["clip", "fillText"],
    );
    assert.deepEqual(h.returns, [TOKEN, [TOKEN]], "the render itself finished normally");
    assertGlobalRestoreFailureReleasedBitmap(h, 1);
  } finally {
    document.dispose();
  }

  h.restoreGlobalForLeaseProbe();
  h.assertRestored();
  const next = harness({ realm: h.realm });
  const other = createGlyphInkDocument(next.ownerDocument);
  try {
    await assert.rejects(other.observePage(next.input), (error) => error.message === ERROR);
    assert.equal(
      next.renderCount,
      0,
      "failed cleanup must retain the realm lease even after external constructor repair",
    );
    assert.equal(h.realm.Path2D, h.OriginalPath);
  } finally {
    other.dispose();
  }
});

test("rect clip partial installation releases bitmap when global restoration also throws", async () => {
  const h = harness({ failGlobalRestore: true, frozenMethod: "lineTo", ownMethods: true });
  const document = createGlyphInkDocument(h.ownerDocument);
  try {
    await assert.rejects(document.observePage(h.input), (error) => error.message === ERROR);
    assert.deepEqual(h.nativeCalls, [], "partial installation must not invoke rendering");
    assertGlobalRestoreFailureReleasedBitmap(h, 0);
  } finally {
    document.dispose();
  }
});

// Astra independent native-owner hook pretests. No pixel evidence is registered here.
test("owner hooks bracket fill/stroke without a second native caller", async () => {
  const events = [],
    h = harness({ mode: 2 });
  h.input.nativeHooks = {
    beforeOperation(e) {
      events.push(["op", e.operatorOrder]);
    },
    beforeNative(e) {
      events.push([
        "before",
        e.kind,
        e.sourceOrdinal,
        e.callOrdinal,
        h.nativeCalls.filter((c) => /Text$/.test(c.kind)).length,
      ]);
    },
    afterNative(e) {
      events.push([
        "after",
        e.kind,
        e.sourceOrdinal,
        e.callOrdinal,
        h.nativeCalls.filter((c) => /Text$/.test(c.kind)).length,
      ]);
    },
  };
  const result = await observe(h);
  assert.deepEqual(
    events.filter((e) => e[0] === "op"),
    h.input.operators.fnArray.map((_, i) => ["op", i]),
  );
  assert.deepEqual(
    events.filter((e) => e[0] !== "op"),
    [
      ["before", "fill", 0, 0, 0],
      ["after", "fill", 0, 0, 1],
      ["before", "stroke", 0, 1, 1],
      ["after", "stroke", 0, 1, 2],
    ],
  );
  assert.deepEqual(h.returns.at(-1), [TOKEN, TOKEN]);
  assert.equal(result.glyphs.length, 1);
  for (const kind of ["fillText", "strokeText"])
    assert.equal(h.nativeCalls.filter((c) => c.kind === kind).length, 1);
});

test("owner hook metadata is immutable and returned DTO is not evidence", async () => {
  const h = harness(),
    seen = [],
    order = h.input.operators.fnArray.length - 1;
  const raw = h.input.operators.argsArray[order][0][0];
  const forged = {
    operatorOrder: order,
    glyphOrdinal: 0,
    callOrdinal: 0,
    bbox: [0, 0, 1, 1],
    verified: true,
  };
  h.input.nativeHooks = {
    beforeNative(e) {
      seen.push(e);
      assert.equal(e.context, h.contexts[0]);
      assert.equal(e.operatorOrder, order);
      assert.equal(e.glyphOrdinal, 0);
      assert.equal(Object.isFrozen(e.args), true);
      assert.deepEqual(e.args, ["A", 0, 0]);
      assert.equal(Object.isFrozen(e), true);
      assert.equal(Object.isFrozen(e.glyph), true);
      assert.notEqual(e.glyph, raw);
      assert.equal(Reflect.set(e, "callOrdinal", 99), false);
      assert.equal(Reflect.set(e.glyph, "unicode", "B"), false);
      return forged;
    },
    afterNative(e, result) {
      seen.push(e);
      assert.equal(result, TOKEN);
      assert.equal(e, seen[0]);
      assert.notEqual(e.args, h.nativeCalls.at(-1).args);
      return forged;
    },
  };
  const result = await observe(h);
  assert.equal(seen.length, 2);
  assert.equal(seen[1].glyph.unicode, "A");
  assert.equal(seen[1].callOrdinal, 0);
  assert.equal(raw.unicode, "A");
  assert.notDeepEqual(result.glyphs[0].bbox, forged.bbox);
  assert.equal(Object.hasOwn(result.glyphs[0], "verified"), false);
});

test("beforeNative failure latches while preserving native receiver args and return", async () => {
  const h = harness();
  let before = 0,
    after = 0;
  h.input.nativeHooks = {
    beforeNative() {
      before++;
      throw new Error("SYNTHETIC_BEFORE_HOOK_FAILURE");
    },
    afterNative() {
      after++;
    },
  };
  await assert.rejects(observe(h), { message: ERROR });
  assert.equal(before, 1);
  assert.equal(after, 0);
  assert.deepEqual(h.returns.at(-1), [TOKEN]);
  const calls = h.nativeCalls.filter((c) => c.kind === "fillText");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].receiver, h.contexts[0]);
  assert.deepEqual(calls[0].args, ["A", 0, 0]);
  h.assertRestored();
});

test("afterNative failure rejects admission and suppresses later hooks", async () => {
  const h = harness({ mode: 2 }),
    events = [];
  h.input.nativeHooks = {
    beforeNative(e) {
      events.push(["before", e.kind]);
    },
    afterNative(e) {
      events.push(["after", e.kind]);
      throw new Error("SYNTHETIC_AFTER_HOOK_FAILURE");
    },
  };
  await assert.rejects(observe(h), { message: ERROR });
  assert.deepEqual(events, [
    ["before", "fill"],
    ["after", "fill"],
  ]);
  assert.deepEqual(
    h.nativeCalls.filter((c) => /Text$/.test(c.kind)).map((c) => c.kind),
    ["fillText", "strokeText"],
  );
  assert.deepEqual(h.returns.at(-1), [TOKEN, TOKEN]);
  h.assertRestored();
});

test("native glyph throw retains identity even when before hook fails", async () => {
  for (const hookThrows of [false, true]) {
    const nativeError = Object.freeze({ syntheticNativeError: true }),
      h = harness({ throwKind: "fillText", nativeError });
    let before = 0,
      after = 0;
    h.input.nativeHooks = {
      beforeNative() {
        before++;
        if (hookThrows) throw new Error("SYNTHETIC_HOOK_FAILURE");
      },
      afterNative() {
        after++;
      },
    };
    await assert.rejects(observe(h), { message: ERROR });
    assert.equal(before, 1);
    assert.equal(after, 0);
    assert.equal(h.caught.length, 1);
    assert.equal(h.caught[0], nativeError);
    assert.equal(h.nativeCalls.filter((c) => c.kind === "fillText").length, 1);
    h.assertRestored();
  }
});

test("rect hooks follow successful native state and preserve throws", async () => {
  for (const throwKind of [undefined, "save", "clip", "restore"]) {
    const nativeError = Object.freeze({ syntheticNativeError: throwKind }),
      rows = [[OPS.save, null], ...sourceClip(), [OPS.restore, null], ...textRows()],
      events = [];
    const h = harness({
      rows,
      throwKind,
      nativeError,
      actions: new Map([
        [0, ({ context }) => context.save()],
        [2, clipAction()],
        [3, ({ context }) => context.restore()],
        [rows.length - 1, glyphAction()],
      ]),
    });
    h.input.nativeHooks = {
      afterStateNative(e, result) {
        const c = h.contexts[0];
        assert.equal(e.context, c);
        assert.equal(e.method, e.kind);
        assert.equal(result, TOKEN);
        assert.equal(Object.isFrozen(e.args), true);
        assert.notEqual(e.args, h.nativeCalls.at(-1).args);
        assert.deepEqual(e.args, h.nativeCalls.at(-1).args);
        events.push([e.kind, e.operatorOrder]);
        assert.equal(Object.isFrozen(e), true);
        assert.equal(h.nativeCalls.at(-1).kind, e.kind);
        assert.equal(Object.hasOwn(e, "commands"), false);
        assert.equal(Object.hasOwn(e, "path"), false);
        if (e.kind === "save") assert.equal(c.nativeStack.length, 1);
        if (e.kind === "clip") assert.notEqual(c.nativeClip, null);
        if (e.kind === "restore") {
          assert.equal(c.nativeStack.length, 0);
          assert.equal(c.nativeClip, null);
        }
      },
    };
    if (throwKind) {
      await assert.rejects(observe(h), { message: ERROR });
      assert.equal(h.caught[0], nativeError);
    } else {
      await observe(h);
      assert.deepEqual(h.returns.slice(0, 3), [TOKEN, TOKEN, TOKEN]);
    }
    const expected = [
        ["save", 0],
        ["clip", 2],
        ["restore", 3],
      ],
      end = throwKind ? expected.findIndex((e) => e[0] === throwKind) : 3;
    assert.deepEqual(events, expected.slice(0, end));
    for (const kind of ["save", "clip", "restore"])
      assert.ok(h.nativeCalls.filter((c) => c.kind === kind).length <= 1);
    h.assertRestored();
  }
});

test("hook numeric DTO cannot replace private native path provenance", async () => {
  const h = harness({ clip: { path: () => ({ commands: [...RECT], verified: true }) } });
  let operations = 0,
    states = 0,
    glyphs = 0;
  h.input.nativeHooks = {
    beforeOperation(e) {
      operations++;
      return {
        operatorOrder: e.operatorOrder,
        commands: [...RECT],
        bbox: [10, 10, 90, 90],
        verified: true,
      };
    },
    afterStateNative() {
      states++;
    },
    beforeNative() {
      glyphs++;
    },
  };
  await assert.rejects(observe(h), { message: ERROR });
  assert.ok(operations > 0);
  assert.equal(states, 0);
  assert.equal(glyphs, 0);
  assert.equal(h.nativeCalls.filter((c) => c.kind === "clip").length, 1);
  assert.equal(h.returns[0], TOKEN);
  h.assertRestored();
});

test("hook abort holds wrappers and bitmap until render settles", async () => {
  let release, reached;
  const gate = new Promise((resolve) => {
      release = resolve;
    }),
    arrived = new Promise((resolve) => {
      reached = resolve;
    });
  const h = harness({
    afterLoop: async () => {
      reached();
      await gate;
    },
  });
  let before = 0,
    after = 0;
  h.input.nativeHooks = {
    beforeNative() {
      before++;
      h.controller.abort();
    },
    afterNative() {
      after++;
    },
  };
  const pending = observe(h),
    rejected = assert.rejects(pending, { message: ERROR });
  try {
    await arrived;
    assert.equal(before, 1);
    assert.equal(after, 0);
    assert.equal(h.cancelCount, 1);
    assert.equal(h.nativeCalls.filter((c) => c.kind === "fillText").length, 1);
    assert.equal(h.contexts[0].canvas.width > 0, true);
    assert.equal(Object.hasOwn(h.contexts[0], "fillText"), true);
  } finally {
    release();
    await rejected;
  }
  h.assertRestored();
  assert.equal(h.contexts[0].canvas.width, 0);
  assert.equal(h.contexts[0].canvas.height, 0);
});

test("owner hooks snapshot all four function getters before render", async () => {
  const reads = {},
    seen = [],
    hooks = {};
  let late = 0,
    h;
  const names = ["beforeOperation", "beforeNative", "afterNative", "afterStateNative"];
  for (const name of names)
    Object.defineProperty(hooks, name, {
      configurable: true,
      get() {
        reads[name] = (reads[name] ?? 0) + 1;
        return (event) => {
          seen.push(name);
          if (name === "beforeOperation") {
            assert.equal(event.context, h.contexts[0]);
            assert.equal(Object.isFrozen(event), true);
          }
        };
      },
    });
  h = harness({
    beforeLoop() {
      for (const name of names)
        Object.defineProperty(hooks, name, { value: () => late++, configurable: true });
      h.input.nativeHooks = Object.fromEntries(names.map((name) => [name, () => late++]));
    },
  });
  h.input.nativeHooks = hooks;
  await observe(h);
  assert.deepEqual(reads, Object.fromEntries(names.map((name) => [name, 1])));
  assert.equal(late, 0);
  for (const name of names) assert.ok(seen.includes(name), name);
});

test("beforeOperation failure prevents operation and later hook admission", async () => {
  const h = harness();
  let operations = 0,
    paints = 0,
    states = 0;
  h.input.nativeHooks = {
    beforeOperation() {
      operations++;
      throw new Error("SYNTHETIC_OPERATION_HOOK_FAILURE");
    },
    beforeNative() {
      paints++;
    },
    afterStateNative() {
      states++;
    },
  };
  await assert.rejects(observe(h), { message: ERROR });
  assert.equal(operations, 1);
  assert.equal(paints, 0);
  assert.equal(states, 0);
  assert.equal(h.nativeCalls.length, 0);
  h.assertRestored();
});

test("state hook failure preserves successful clip and suppresses later hooks", async () => {
  const h = harness();
  let states = 0,
    paints = 0;
  h.input.nativeHooks = {
    afterStateNative() {
      states++;
      throw new Error("SYNTHETIC_STATE_HOOK_FAILURE");
    },
    beforeNative() {
      paints++;
    },
    afterNative() {
      paints++;
    },
  };
  await assert.rejects(observe(h), { message: ERROR });
  assert.equal(states, 1);
  assert.equal(paints, 0);
  assert.equal(h.nativeCalls.filter((c) => c.kind === "clip").length, 1);
  assert.equal(h.returns[0], TOKEN);
  h.assertRestored();
});

test("invalid glyph call still reaches native once but cannot issue hook event", async () => {
  const rows = [...sourceClip(), ...textRows()],
    h = harness({
      rows,
      actions: new Map([
        [1, clipAction()],
        [rows.length - 1, ({ context }) => context.fillText("B", 0, 0)],
      ]),
    });
  let calls = 0;
  h.input.nativeHooks = {
    beforeNative() {
      calls++;
    },
    afterNative() {
      calls++;
    },
  };
  await assert.rejects(observe(h), { message: ERROR });
  assert.equal(calls, 0);
  assert.equal(h.nativeCalls.filter((c) => c.kind === "fillText").length, 1);
  assert.equal(h.returns.at(-1), TOKEN);
  h.assertRestored();
});

test("dependency reentry does not emit a second operation hook", async () => {
  const rows = [[OPS.dependency, [["synthetic-resource"]]], ...sourceClip(), ...textRows()];
  const h = harness({
      rows,
      actions: new Map([
        [2, clipAction()],
        [rows.length - 1, glyphAction()],
      ]),
    }),
    render = h.input.render,
    seen = [];
  h.input.render = (options) =>
    render({
      ...options,
      operationsFilter(index) {
        const result = options.operationsFilter(index);
        if (index === 0) assert.equal(options.operationsFilter(index), true);
        return result;
      },
    });
  h.input.nativeHooks = {
    beforeOperation(e) {
      seen.push(e.operatorOrder);
    },
  };
  const result = await observe(h);
  assert.equal(result.glyphs.length, 1);
  assert.deepEqual(
    seen,
    rows.map((_, i) => i),
  );
});

// Astra geometry-source authorization pretests. These do not execute native paint.
const GEOM_OPS = {
  ...OPS,
  stroke: 23,
  eoFill: 24,
  fillStroke: 25,
  eoFillStroke: 26,
  closeStroke: 27,
  closeFillStroke: 32,
  closeEOFillStroke: 33,
  rawFillPath: 34,
};
const geomRow = (paint = GEOM_OPS.fill, commands = RECT, bounds = [10, 10, 90, 90]) => [
  GEOM_OPS.constructPath,
  [paint, [[...commands]], [...bounds]],
];
function geometryHarness(rows = [geomRow()], options = {}) {
  const h = harness({ rows }),
    context = h.ownerDocument.createElement("canvas").getContext("2d");
  let failures = 0;
  const observer = createRectClipObserver({
    source: h.input.operators,
    viewport: VIEW,
    OPS: GEOM_OPS,
    ownerDocument: h.ownerDocument,
    context,
    supportedGeometry: "source-paths",
    fail() {
      failures++;
    },
    restorationFailed() {
      throw new Error("UNEXPECTED_RESTORE_FAILURE");
    },
    ...options,
  });
  return {
    h,
    context,
    observer,
    get failures() {
      return failures;
    },
    close() {
      observer.restore();
      h.assertRestored();
    },
  };
}
const geometryRejected = (g, action) => {
  assert.throws(action, { message: ERROR });
  assert.ok(g.failures > 0);
  assert.throws(() => g.observer.finish(), { message: ERROR });
};

test("geometry owner joins fill stroke and combined paints to exact source", () => {
  for (const [paint, calls] of [
    [GEOM_OPS.fill, [["fill", undefined]]],
    [GEOM_OPS.eoFill, [["fill", "evenodd"]]],
    [GEOM_OPS.stroke, [["stroke", undefined]]],
    [
      GEOM_OPS.fillStroke,
      [
        ["fill", undefined],
        ["stroke", undefined],
      ],
    ],
    [
      GEOM_OPS.eoFillStroke,
      [
        ["fill", "evenodd"],
        ["stroke", undefined],
      ],
    ],
  ]) {
    const g = geometryHarness([geomRow(paint)]);
    try {
      g.observer.beforeOperation(0);
      const path = nativeRect(g.h.realm);
      calls.forEach(([method, rule], callOrdinal) => {
        const event = g.observer.verifyGeometryCall(method, rule ? [path, rule] : [path]);
        assert.deepEqual(event, {
          operatorOrder: 0,
          callOrdinal,
          kind: method === "fill" ? "geometry-fill" : "geometry-stroke",
        });
        assert.equal(Object.isFrozen(event), true);
      });
      g.observer.finish();
      assert.equal(g.failures, 0);
      assert.deepEqual(g.h.nativeCalls, [], "source authorization must not execute native paint");
    } finally {
      g.close();
    }
  }
});

test("geometry owner supports an open line without rectangle coercion", () => {
  const g = geometryHarness([geomRow(GEOM_OPS.stroke, [0, 10, 10, 1, 90, 10], [10, 10, 90, 10])]);
  try {
    g.observer.beforeOperation(0);
    const path = new g.h.realm.Path2D();
    path.moveTo(10, 10);
    path.lineTo(90, 10);
    assert.deepEqual(g.observer.verifyGeometryCall("stroke", [path]), {
      operatorOrder: 0,
      callOrdinal: 0,
      kind: "geometry-stroke",
    });
    g.observer.finish();
  } finally {
    g.close();
  }
});

test("geometry owner checks commands rather than equal bounding boxes", () => {
  const g = geometryHarness();
  try {
    g.observer.beforeOperation(0);
    const path = nativeRect(g.h.realm, [
      [10, 10],
      [90, 90],
      [90, 10],
      [10, 90],
    ]);
    geometryRejected(g, () => g.observer.verifyGeometryCall("fill", [path]));
  } finally {
    g.close();
  }
});

test("geometry owner refuses wrong method rule and current-path overload", () => {
  for (const [method, makeArgs] of [
    ["stroke", (p) => [p]],
    ["fill", (p) => [p, "evenodd"]],
    ["fill", (p) => [p, "nonzero"]],
    ["fill", (p) => [p, "nonzero", TOKEN]],
    ["fill", () => []],
  ]) {
    const g = geometryHarness();
    try {
      g.observer.beforeOperation(0);
      const path = nativeRect(g.h.realm);
      geometryRejected(g, () => g.observer.verifyGeometryCall(method, makeArgs(path)));
    } finally {
      g.close();
    }
  }
});

test("geometry owner checks CTM and actual clip ancestry", () => {
  {
    const g = geometryHarness();
    try {
      g.observer.beforeOperation(0);
      const path = nativeRect(g.h.realm);
      g.context.ctm = [1, 0, 0, -1, 1, 100];
      geometryRejected(g, () => g.observer.verifyGeometryCall("fill", [path]));
    } finally {
      g.close();
    }
  }
  const g = geometryHarness([...sourceClip(), geomRow()]);
  try {
    g.observer.beforeOperation(0);
    g.observer.beforeOperation(1);
    g.context.save();
    g.context.clip(nativeRect(g.h.realm));
    g.context.restore();
    g.observer.beforeOperation(2);
    const path = nativeRect(g.h.realm);
    geometryRejected(g, () => g.observer.verifyGeometryCall("fill", [path]));
  } finally {
    g.close();
  }
});

test("geometry owner rejects missing duplicate and reversed consumption", () => {
  for (const scenario of ["missing-final", "missing-transition", "duplicate", "reverse"]) {
    const rows =
        scenario === "missing-transition"
          ? [geomRow(), [GEOM_OPS.dependency, [[]]]]
          : [geomRow(scenario === "reverse" ? GEOM_OPS.fillStroke : GEOM_OPS.fill)],
      g = geometryHarness(rows);
    try {
      g.observer.beforeOperation(0);
      const path = nativeRect(g.h.realm);
      if (scenario === "missing-final") geometryRejected(g, () => g.observer.finish());
      else if (scenario === "missing-transition")
        geometryRejected(g, () => g.observer.beforeOperation(1));
      else if (scenario === "reverse")
        geometryRejected(g, () => g.observer.verifyGeometryCall("stroke", [path]));
      else {
        g.observer.verifyGeometryCall("fill", [path]);
        geometryRejected(g, () => g.observer.verifyGeometryCall("fill", [path]));
      }
    } finally {
      g.close();
    }
  }
});

test("geometry combined paints use one path sealed after first paint", () => {
  for (const scenario of ["substitute", "mutate", "missing-stroke"]) {
    const g = geometryHarness([geomRow(GEOM_OPS.fillStroke)]);
    try {
      g.observer.beforeOperation(0);
      const path = nativeRect(g.h.realm),
        substitute = scenario === "substitute" ? nativeRect(g.h.realm) : path;
      g.observer.verifyGeometryCall("fill", [path]);
      if (scenario === "missing-stroke") geometryRejected(g, () => g.observer.finish());
      else {
        if (scenario === "mutate") path.lineTo(10, 10);
        geometryRejected(g, () => g.observer.verifyGeometryCall("stroke", [substitute]));
      }
    } finally {
      g.close();
    }
  }
});

test("geometry owner refuses fabricated cached and previous-operation paths", () => {
  for (const scenario of ["fabricated", "cached", "prior-operation"]) {
    const rows =
        scenario === "prior-operation" ? [[GEOM_OPS.dependency, [[]]], geomRow()] : [geomRow()],
      g = geometryHarness(rows);
    try {
      let path;
      if (scenario === "cached") path = new g.h.OriginalPath();
      else if (scenario === "fabricated")
        path = { commands: [...RECT], bbox: [10, 10, 90, 90], verified: true };
      else {
        g.observer.beforeOperation(0);
        path = nativeRect(g.h.realm);
      }
      g.observer.beforeOperation(rows.length - 1);
      geometryRejected(g, () => g.observer.verifyGeometryCall("fill", [path]));
    } finally {
      g.close();
    }
  }
});

test("geometry opt-in cannot authorize undeclared paint or preamble source id", () => {
  for (const scenario of ["preamble", "fillRect", "strokeRect", "clearRect", "drawImage"]) {
    const g = geometryHarness();
    try {
      if (scenario !== "preamble") g.observer.beforeOperation(0);
      const path = nativeRect(g.h.realm);
      geometryRejected(g, () =>
        g.observer.verifyGeometryCall(
          scenario === "preamble" ? "fill" : scenario,
          scenario === "preamble" ? [path] : [0, 0, 10, 10],
        ),
      );
    } finally {
      g.close();
    }
  }
  const g = geometryHarness([geomRow()], { supportedGeometry: undefined });
  try {
    g.observer.beforeOperation(0);
    g.observer.finish();
    assert.equal(g.failures, 0);
  } finally {
    g.close();
  }
});

test("geometry close variants follow pinned commands without synthesizing closePath", () => {
  const commands = [0, 10, 10, 1, 90, 10, 1, 90, 90];
  for (const [paint, calls] of [
    [GEOM_OPS.closeStroke, [["stroke"]]],
    [GEOM_OPS.closeFillStroke, [["fill"], ["stroke"]]],
    [GEOM_OPS.closeEOFillStroke, [["fill", "evenodd"], ["stroke"]]],
    [GEOM_OPS.rawFillPath, [["fill"]]],
  ]) {
    const g = geometryHarness([geomRow(paint, commands)]);
    try {
      g.observer.beforeOperation(0);
      const path = new g.h.realm.Path2D();
      path.moveTo(10, 10);
      path.lineTo(90, 10);
      path.lineTo(90, 90);
      for (const [method, rule] of calls)
        g.observer.verifyGeometryCall(method, rule ? [path, rule] : [path]);
      g.observer.finish();
      assert.equal(g.failures, 0);
    } finally {
      g.close();
    }
  }
});

test("geometry empty stroke retains a native call without inventing support", () => {
  const g = geometryHarness([[GEOM_OPS.constructPath, [GEOM_OPS.stroke, [null], null]]]);
  try {
    g.observer.beforeOperation(0);
    const path = new g.h.realm.Path2D();
    const event = g.observer.verifyGeometryCall("stroke", [path]);
    assert.deepEqual(event, { operatorOrder: 0, callOrdinal: 0, kind: "geometry-stroke" });
    assert.equal(Object.hasOwn(event, "bbox"), false);
    g.observer.finish();
    assert.equal(g.failures, 0);
  } finally {
    g.close();
  }
});

test("unsupported geometry source fails before realm installation and leaves lease reusable", () => {
  for (const commands of [
    [0, 10, 10, 2, 20, 20, 30, 30, 90, 90],
    [0, 10, 10, 1, 20, 20, 1, 30, 30, 1, 40, 40, 1, 50, 50, 1, 60, 60],
  ]) {
    const h = harness({ rows: [geomRow(GEOM_OPS.stroke, commands)] }),
      context = h.ownerDocument.createElement("canvas").getContext("2d");
    const options = {
      source: h.input.operators,
      viewport: VIEW,
      OPS: GEOM_OPS,
      ownerDocument: h.ownerDocument,
      context,
      supportedGeometry: "source-paths",
      fail() {},
      restorationFailed() {
        throw new Error("UNEXPECTED_RESTORE_FAILURE");
      },
    };
    assert.throws(() => createRectClipObserver(options), { message: ERROR });
    h.assertRestored();
    const valid = createRectClipObserver({ ...options, supportedGeometry: undefined });
    try {
      valid.beforeOperation(0);
      valid.finish();
    } finally {
      valid.restore();
      h.assertRestored();
    }
  }
});

test("geometry source authorization rejects live source opcode command or bounds replacement", () => {
  for (const part of ["opcode", "command", "bounds"]) {
    const g = geometryHarness();
    try {
      g.observer.beforeOperation(0);
      const path = nativeRect(g.h.realm),
        args = g.h.input.operators.argsArray[0];
      if (part === "opcode") args[0] = GEOM_OPS.stroke;
      else if (part === "command") args[1][0][1] = 11;
      else args[2][0] = 9;
      geometryRejected(g, () => g.observer.verifyGeometryCall("fill", [path]));
    } finally {
      g.close();
    }
  }
});

test("restored geometry source owner cannot issue authorization", () => {
  const g = geometryHarness();
  g.observer.beforeOperation(0);
  const path = nativeRect(g.h.realm),
    verify = g.observer.verifyGeometryCall;
  g.close();
  assert.throws(() => verify("fill", [path]), { message: ERROR });
  assert.ok(g.failures > 0);
  g.h.assertRestored();
});

// Actual product geometry wrapper contract; no fake wrapper in the fixture.
function geometryPageHarness(options = {}) {
  const rows = options.rows ?? [...sourceClip(), geomRow(GEOM_OPS.fillStroke), ...textRows()];
  const actions =
    options.actions ??
    new Map([
      [1, clipAction()],
      [
        2,
        ({ context, realm }) => {
          const path = nativeRect(realm);
          return [context.fill(path), context.stroke(path)];
        },
      ],
      [rows.length - 1, glyphAction()],
    ]);
  const h = harness({ ...options, rows, actions });
  h.input.OPS = GEOM_OPS;
  h.input.supportedGeometry = "source-paths";
  return h;
}

test("native geometry owner brackets source fillStroke exactly once", async () => {
  const h = geometryPageHarness(),
    events = [];
  h.input.nativeHooks = {
    beforeGeometry(e) {
      events.push([
        "before",
        e,
        h.nativeCalls.filter((c) => ["fill", "stroke"].includes(c.kind)).length,
      ]);
    },
    afterGeometry(e, result) {
      assert.equal(result, TOKEN);
      events.push([
        "after",
        e,
        h.nativeCalls.filter((c) => ["fill", "stroke"].includes(c.kind)).length,
      ]);
    },
  };
  await observe(h);
  assert.equal(events.length, 4);
  assert.deepEqual(
    events.map(([phase, e, count]) => [phase, e.method, count]),
    [
      ["before", "fill", 0],
      ["after", "fill", 1],
      ["before", "stroke", 1],
      ["after", "stroke", 2],
    ],
  );
  for (let i = 0; i < 2; i++) {
    const before = events[2 * i][1],
      after = events[2 * i + 1][1],
      native = h.nativeCalls.filter((c) => ["fill", "stroke"].includes(c.kind))[i];
    assert.equal(before, after);
    assert.equal(Object.isFrozen(before), true);
    assert.equal(Object.isFrozen(before.source), true);
    assert.equal(Object.isFrozen(before.args), true);
    assert.equal(before.context, h.contexts[0]);
    assert.deepEqual(before.source, {
      operatorOrder: 2,
      callOrdinal: i,
      kind: i === 0 ? "geometry-fill" : "geometry-stroke",
    });
    assert.notEqual(before.args, native.args);
    assert.deepEqual(before.args, native.args);
  }
  assert.deepEqual(h.returns[1], [TOKEN, TOKEN]);
  h.assertRestored();
});

test("geometry source rejection preserves one native call and issues no event", async () => {
  for (const scenario of ["path", "rule", "matrix"]) {
    const rows = [...sourceClip(), geomRow(), ...textRows()],
      h = geometryPageHarness({
        rows,
        actions: new Map([
          [1, clipAction()],
          [
            2,
            ({ context, realm }) => {
              const path = nativeRect(
                realm,
                scenario === "path"
                  ? [
                      [10, 10],
                      [90, 90],
                      [90, 10],
                      [10, 90],
                    ]
                  : undefined,
              );
              if (scenario === "matrix") context.ctm = [1, 0, 0, -1, 1, 100];
              return scenario === "rule" ? context.fill(path, "evenodd") : context.fill(path);
            },
          ],
          [rows.length - 1, glyphAction()],
        ]),
      });
    let events = 0;
    h.input.nativeHooks = {
      beforeGeometry() {
        events++;
      },
      afterGeometry() {
        events++;
      },
    };
    await assert.rejects(observe(h), { message: ERROR });
    assert.equal(events, 0);
    assert.equal(h.nativeCalls.filter((c) => c.kind === "fill").length, 1);
    assert.equal(h.returns[1], TOKEN);
    h.assertRestored();
  }
});

test("geometry callback failure preserves native result and suppresses after admission", async () => {
  for (const failing of ["beforeGeometry", "afterGeometry"]) {
    const h = geometryPageHarness(),
      events = [];
    h.input.nativeHooks = {
      beforeGeometry() {
        events.push("before");
        if (failing === "beforeGeometry") throw new Error("SYNTHETIC_GEOMETRY_BEFORE_FAILURE");
      },
      afterGeometry() {
        events.push("after");
        if (failing === "afterGeometry") throw new Error("SYNTHETIC_GEOMETRY_AFTER_FAILURE");
      },
    };
    await assert.rejects(observe(h), { message: ERROR });
    assert.deepEqual(events, failing === "beforeGeometry" ? ["before"] : ["before", "after"]);
    assert.deepEqual(h.returns[1], [TOKEN, TOKEN]);
    assert.deepEqual(
      h.nativeCalls.filter((c) => ["fill", "stroke"].includes(c.kind)).map((c) => c.kind),
      ["fill", "stroke"],
    );
    h.assertRestored();
  }
});

test("native geometry throw keeps object identity even with failing before hook", async () => {
  for (const hookFails of [false, true]) {
    const nativeError = Object.freeze({ syntheticGeometryNativeError: true }),
      h = geometryPageHarness({ throwKind: "fill", nativeError });
    let before = 0,
      after = 0;
    h.input.nativeHooks = {
      beforeGeometry() {
        before++;
        if (hookFails) throw new Error("SYNTHETIC_GEOMETRY_BEFORE_FAILURE");
      },
      afterGeometry() {
        after++;
      },
    };
    await assert.rejects(observe(h), { message: ERROR });
    assert.equal(before, 1);
    assert.equal(after, 0);
    assert.equal(h.caught[0], nativeError);
    assert.equal(h.nativeCalls.filter((c) => c.kind === "fill").length, 1);
    h.assertRestored();
  }
});

test("geometry preamble is a separate full canvas initialization observation", async () => {
  for (const scenario of ["full", "partial", "receiver", "state", "style", "duplicate"]) {
    let h,
      coercions = 0,
      preambleReturns = [];
    h = geometryPageHarness({
      beforeLoop() {
        const c = h.contexts[0],
          old = [...c.ctm],
          oldColor = c.fillStyle;
        c.ctm = [1, 0, 0, 1, 0, 0];
        c.fillStyle = "#ffffff";
        if (scenario === "style")
          c.fillStyle = {
            toString() {
              coercions++;
              return "#ffffff";
            },
          };
        if (scenario === "state") c.globalAlpha = 0.5;
        const target = scenario === "receiver" ? Object.create(c) : c;
        preambleReturns.push(
          Reflect.apply(c.fillRect, target, [0, 0, scenario === "partial" ? 50 : 100, 100]),
        );
        if (scenario === "duplicate") preambleReturns.push(c.fillRect(0, 0, 100, 100));
        c.ctm = old;
        c.fillStyle = oldColor;
        c.globalAlpha = 1;
      },
    });
    const seen = [];
    h.input.nativeHooks = {
      beforeGeometry(e) {
        if (e.source === null) seen.push(["before", e]);
      },
      afterGeometry(e, result) {
        if (e.source === null) {
          seen.push(["after", e]);
          assert.equal(result, TOKEN);
        }
      },
    };
    if (scenario === "full") {
      await observe(h);
      assert.equal(seen.length, 2);
      assert.equal(seen[0][1], seen[1][1]);
      assert.equal(seen[0][1].method, "fillRect");
      assert.deepEqual(seen[0][1].args, [0, 0, 100, 100]);
      assert.equal(Object.hasOwn(seen[0][1], "paintId"), false);
    } else {
      await assert.rejects(observe(h), { message: ERROR });
      assert.equal(seen.length, scenario === "duplicate" ? 2 : 0);
    }
    assert.deepEqual(preambleReturns, scenario === "duplicate" ? [TOKEN, TOKEN] : [TOKEN]);
    assert.equal(
      h.nativeCalls.filter((c) => c.kind === "fillRect").length,
      scenario === "duplicate" ? 2 : 1,
    );
    assert.equal(coercions, 0, "unsupported style must not trigger extra string coercion");
    h.assertRestored();
  }
});

test("content rect clear and image cannot take preamble source identity", async () => {
  for (const method of ["fillRect", "strokeRect", "clearRect", "drawImage", "putImageData"]) {
    const rows = [...sourceClip(), geomRow(), ...textRows()],
      h = geometryPageHarness({
        rows,
        actions: new Map([
          [1, clipAction()],
          [2, ({ context }) => context[method](0, 0, 10, 10)],
          [rows.length - 1, glyphAction()],
        ]),
      });
    let events = 0;
    h.input.nativeHooks = {
      beforeGeometry() {
        events++;
      },
      afterGeometry() {
        events++;
      },
    };
    await assert.rejects(observe(h), { message: ERROR });
    assert.equal(events, 0);
    assert.equal(h.nativeCalls.filter((c) => c.kind === method).length, 1);
    assert.equal(h.returns[1], TOKEN);
    h.assertRestored();
  }
  const rows = [geomRow(), ...textRows()],
    h = geometryPageHarness({
      rows,
      actions: new Map([
        [0, ({ context, realm }) => context.fill(nativeRect(realm))],
        [rows.length - 1, glyphAction()],
      ]),
    });
  delete h.input.supportedClips;
  await assert.rejects(observe(h), { message: ERROR });
  assert.equal(h.renderCount, 0);
  h.assertRestored();
});

test("geometry source transition rejects changed transform dependency", () => {
  const g = geometryHarness([[GEOM_OPS.transform, [1, 0, 0, 1, 0, 0]], geomRow()]);
  try {
    g.observer.beforeOperation(0);
    g.h.input.operators.argsArray[0][4] = 5;
    geometryRejected(g, () => g.observer.beforeOperation(1));
  } finally {
    g.close();
  }
});

test("geometry source transition rejects changed clip declaration or consumed path", () => {
  for (const scenario of ["declaration", "consumed-path"]) {
    const g = geometryHarness([...sourceClip(), geomRow()]);
    try {
      g.observer.beforeOperation(0);
      if (scenario === "declaration") {
        g.h.input.operators.fnArray[0] = GEOM_OPS.eoClip;
        geometryRejected(g, () => g.observer.beforeOperation(1));
      } else {
        g.observer.beforeOperation(1);
        g.context.clip(nativeRect(g.h.realm));
        g.h.input.operators.argsArray[1][1][0][1] = 11;
        geometryRejected(g, () => g.observer.beforeOperation(2));
      }
    } finally {
      g.close();
    }
  }
});

test("geometry completion rejects late change to an already consumed dependency", () => {
  const g = geometryHarness([[GEOM_OPS.transform, [1, 0, 0, 1, 0, 0]], geomRow()]);
  try {
    g.observer.beforeOperation(0);
    g.observer.beforeOperation(1);
    const path = nativeRect(g.h.realm);
    g.observer.verifyGeometryCall("fill", [path]);
    g.h.input.operators.argsArray[0][4] = 5;
    geometryRejected(g, () => g.observer.finish());
  } finally {
    g.close();
  }
});

test("native geometry cleanup restores its wrapper after configurable attribute tampering", async () => {
  const rows = [...sourceClip(), geomRow(), ...textRows()],
    h = geometryPageHarness({
      rows,
      actions: new Map([
        [1, clipAction()],
        [2, ({ context, realm }) => context.fill(nativeRect(realm))],
        [rows.length - 1, glyphAction()],
      ]),
    });
  let after = 0;
  h.input.nativeHooks = {
    afterGeometry(e) {
      after++;
      const descriptor = Object.getOwnPropertyDescriptor(e.context, e.method);
      Object.defineProperty(e.context, e.method, { enumerable: !descriptor.enumerable });
    },
  };
  const owner = createGlyphInkDocument(h.ownerDocument);
  try {
    await assert.rejects(owner.observePage(h.input), { message: ERROR });
  } finally {
    owner.dispose();
  }
  assert.equal(after, 1);
  assert.equal(h.nativeCalls.filter((c) => c.kind === "fill").length, 1);
  assert.equal(h.returns[1], TOKEN);
  h.assertRestored();
  assert.equal(h.contexts[0].canvas.width, 0);
  assert.equal(h.contexts[0].canvas.height, 0);
});

test("native geometry cleanup preserves a foreign replacement while poisoning the page", async () => {
  const rows = [...sourceClip(), geomRow(), ...textRows()],
    h = geometryPageHarness({
      rows,
      assertBitmapRelease(context) {
        assert.equal(context.fill, foreign);
        for (const method of METHODS.filter((m) => m !== "fill"))
          assert.deepEqual(
            Object.getOwnPropertyDescriptor(context, method),
            context.savedDescriptors[method],
          );
      },
      actions: new Map([
        [1, clipAction()],
        [2, ({ context, realm }) => context.fill(nativeRect(realm))],
        [rows.length - 1, glyphAction()],
      ]),
    }),
    foreign = () => "SYNTHETIC_FOREIGN_REPLACEMENT";
  h.input.nativeHooks = {
    afterGeometry(e) {
      Object.defineProperty(e.context, e.method, {
        configurable: true,
        writable: true,
        value: foreign,
      });
    },
  };
  const owner = createGlyphInkDocument(h.ownerDocument);
  try {
    await assert.rejects(owner.observePage(h.input), { message: ERROR });
  } finally {
    owner.dispose();
  }
  assert.equal(h.nativeCalls.filter((c) => c.kind === "fill").length, 1);
  assert.equal(h.returns[1], TOKEN);
  assert.equal(h.contexts[0].fill, foreign);
  for (const method of METHODS.filter((m) => m !== "fill"))
    assert.equal(Object.hasOwn(h.contexts[0], method), false);
  h.assertPathRestored();
  assert.equal(h.contexts[0].canvas.width, 0);
  assert.equal(h.contexts[0].canvas.height, 0);
});

// Astra candidate-admission pretests. These are provisional measurements, never parser evidence.
async function candidateObserve(h) {
  const { createGlyphCandidateDocument } =
    await import("../lib/trace/record-extract/glyph-ink-observer.ts");
  const owner = createGlyphCandidateDocument(h.ownerDocument);
  try {
    return await owner.observeCandidatePage(h.input);
  } finally {
    owner.dispose();
    h.assertRestored();
  }
}
test("candidate glyph path preserves an oversized measurement without clamping or verified bbox", async () => {
  const h = harness({ metrics: { actualBoundingBoxRight: 120 } });
  const result = await candidateObserve(h);
  assert.equal(Object.hasOwn(result, "glyphs"), false);
  assert.equal(result.glyphCandidates.length, 1);
  const glyph = result.glyphCandidates[0];
  assert.equal(Object.hasOwn(glyph, "bbox"), false);
  assert.ok(glyph.candidateBBox[0] + glyph.candidateBBox[2] > 100);
  assert.equal(glyph.candidateBBox[0], 19);
  assert.equal(h.nativeCalls.filter((c) => c.kind === "fillText").length, 1);
});
test("candidate-only mode cannot be enabled by a caller flag on the existing strict entry", async () => {
  const h = harness({ metrics: { actualBoundingBoxRight: 120 } });
  h.input.deferRaster = true;
  h.input.mode = "candidate";
  await rejected(h, ["clip", "fillText"]);
});
test("candidate glyph path defers measured clip containment only", async () => {
  const h = harness({ metrics: { actualBoundingBoxRight: 75 } });
  const result = await candidateObserve(h);
  assert.ok(
    result.glyphCandidates[0].candidateBBox[0] + result.glyphCandidates[0].candidateBBox[2] > 90,
  );
  assert.equal(Object.hasOwn(result, "pixels"), false);
});
test("candidate glyph path still rejects non-finite metrics", async () => {
  const h = harness({ metrics: { actualBoundingBoxRight: NaN } });
  await assert.rejects(candidateObserve(h), { message: ERROR });
  assert.equal(h.nativeCalls.filter((c) => c.kind === "fillText").length, 1);
});
test("candidate glyph path keeps actual clip ancestry validation", async () => {
  const h = harness({ clip: { otherThis: true } });
  await assert.rejects(candidateObserve(h), { message: ERROR });
});
test("candidate glyph path keeps source/native string correspondence", async () => {
  const rows = [...sourceClip(), ...textRows()];
  const h = harness({
    rows,
    actions: new Map([
      [1, clipAction()],
      [
        rows.length - 1,
        ({ context }) => {
          context.ctm = [1, 0, 0, 1, 20, 80];
          return context.fillText("B", 0, 0);
        },
      ],
    ]),
  });
  await assert.rejects(candidateObserve(h), { message: ERROR });
  assert.equal(h.nativeCalls.filter((c) => c.kind === "fillText").length, 1);
});
test("candidate glyph path rejects a valid-receiver native clip ancestry mismatch", async () => {
  const h = harness({
    actions: new Map([
      [
        1,
        (env) => {
          env.context.save();
          clipAction()(env);
          env.context.restore();
        },
      ],
      [8, glyphAction()],
    ]),
  });
  await assert.rejects(candidateObserve(h), { message: ERROR });
  assert.deepEqual(
    h.nativeCalls.map((c) => c.kind),
    ["save", "clip", "restore", "fillText"],
  );
});
