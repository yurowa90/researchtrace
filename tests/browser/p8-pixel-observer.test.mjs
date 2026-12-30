// Public synthetic fixtures only. Historical observer source and its original
// contracts remain in Git 693290a. See docs/P8_LEGACY_CANVAS_REVIEW.md.
import { checkMarker } from "./g15-marker-inspection.mjs";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
const ERROR = "PDF_PIXEL_INK_NOT_VERIFIED";
const LIMIT = "PDF_RASTER_LIMIT";
let server, browser, cache, r;
let external = 0;

async function currentRegionBudgetScenes() {
  const B = await import("/lib/trace/record-extract/pixel-region-index.ts");
  const results = {};
  // These are this API's actual limit fields, not aliases for the removed
  // observer's paints/ROI/deadline/checkpoint options.
  for (const [name, limits] of [
    ["raise", { peakBytes: 128 * 2 ** 20 + 1 }],
    ["negative", { retainedBytes: -1 }],
    ["fraction", { visits: 1.5 }],
    ["unknown", { extra: 1 }],
    ["nonObject", 7],
  ]) {
    // A real successful create/stats/dispose precedes every invalid input.
    const control = B.createPixelRegionBudget({
      retainedBytes: 64,
      peakBytes: 128,
      queries: 2,
      visits: 3,
    });
    let before, after;
    try {
      before = B.getPixelRegionStats(control);
    } finally {
      B.disposePixelRegionBudget(control);
    }
    after = B.getPixelRegionStats(control);
    let token, error;
    try {
      token = B.createPixelRegionBudget(limits);
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught);
    } finally {
      if (token) B.disposePixelRegionBudget(token);
    }
    results[name] = { before, after, created: token !== undefined, error };
  }
  return results;
}

async function currentBridgeInitialBitmapScenes() {
  const { createTwoPassPixelBridge } =
    await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts");
  const { OPS } = await import("/trace-pdfjs/6.3.289/pdf.mjs");
  const width = 32,
    height = 24,
    viewport = { width, height, transform: [1, 0, 0, -1, 0, height] };
  const source = { fnArray: [], argsArray: [] };
  const proto = CanvasRenderingContext2D.prototype;
  const original = Object.getOwnPropertyDescriptor(proto, "fillRect");
  const nativeFill = proto.fillRect,
    NativePath = Path2D;
  let actualContext, calls;
  Object.defineProperty(proto, "fillRect", {
    ...original,
    value: function (...args) {
      const result = Reflect.apply(nativeFill, this, args);
      if (this === actualContext)
        calls.push({ args: [...args], returnedUndefined: result === undefined });
      return result;
    },
  });
  const run = async (background) => {
    const bridge = createTwoPassPixelBridge(document);
    const contexts = [],
      frames = [];
    calls = [];
    let issued = false,
      returned = false,
      error,
      passes;
    const baseline = document.createElement("canvas");
    baseline.width = width;
    baseline.height = height;
    let expected;
    try {
      const context = baseline.getContext("2d", { willReadFrequently: true });
      context.fillStyle = background;
      Reflect.apply(nativeFill, context, [0, 0, width, height]);
      expected = new Uint8ClampedArray(context.getImageData(0, 0, width, height).data);
    } finally {
      baseline.width = baseline.height = 0;
    }
    try {
      const result = await bridge.observePage({
        operators: source,
        OPS,
        viewport,
        signal: new AbortController().signal,
        supportedPaints: "fill-and-stroke",
        supportedClips: "rectangular-end-path",
        supportedGeometry: "source-paths",
        resolveFont() {
          throw Error("UNEXPECTED_FONT_REQUEST");
        },
        getTextPaints: () => [],
        render({ context }) {
          contexts.push(context);
          actualContext = context;
          return {
            cancel() {},
            promise: Promise.resolve()
              .then(() => {
                const prior = context.fillStyle;
                context.fillStyle = background;
                context.fillRect(0, 0, width, height);
                context.fillStyle = prior;
                // Sample the original bootstrap result before later state calls
                // can surface the observer's already-latched refusal.
                frames.push(new Uint8ClampedArray(context.getImageData(0, 0, width, height).data));
                context.save();
                context.transform(...viewport.transform);
                context.restore();
              })
              .finally(() => {
                actualContext = undefined;
              }),
          };
        },
      });
      returned = true;
      passes = result.pixels.passes;
      issued = result.pixels.finalFrameVerified === true;
    } catch (caught) {
      error = caught.message;
    } finally {
      bridge.dispose();
    }
    const methods = [
      "fillText",
      "strokeText",
      "fill",
      "stroke",
      "fillRect",
      "strokeRect",
      "clearRect",
      "drawImage",
      "putImageData",
      "save",
      "restore",
      "clip",
    ];
    return {
      issued,
      returned,
      error,
      passes,
      renders: contexts.length,
      calls: [...calls],
      native:
        frames.length === contexts.length &&
        frames.every((f) => f.length === expected.length && f.every((v, i) => v === expected[i])),
      alpha: expected[3],
      restored:
        Path2D === NativePath &&
        contexts.every((c) =>
          methods.every((key) => !Object.hasOwn(c, key) && c[key] === proto[key]),
        ),
      released: contexts.every((c) => c.canvas.width === 0 && c.canvas.height === 0),
    };
  };
  try {
    const control = await run("#ffffff");
    const transparent = await run("rgba(0, 0, 0, 0)");
    return { control, transparent };
  } finally {
    Object.defineProperty(proto, "fillRect", original);
    actualContext = undefined;
  }
}

async function finiteSupportMatrix() {
  const P = await import("/lib/trace/record-extract/page-support.ts");
  const { mayShareCapsuleBox } = await import("/lib/trace/record-extract/ink-region.ts");
  const W = 160,
    H = 128;
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const indices = (bytes, alpha = false, before) => {
    const out = [];
    for (let p = 0; p < W * H; p++)
      if (
        alpha
          ? bytes[p * 4 + 3] > 0
          : [0, 1, 2, 3].some((c) => bytes[p * 4 + c] !== before[p * 4 + c])
      )
        out.push(p);
    return out;
  };
  const fresh = () => {
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const c = canvas.getContext("2d", { willReadFrequently: true });
    c.direction = "ltr";
    return c;
  };
  const read = (c) => c.getImageData(0, 0, W, H).data;
  const white = (c) => {
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, W, H);
  };
  const scene = (draw, method) => {
    const actual = fresh(),
      plain = fresh(),
      transparent = fresh();
    white(actual);
    white(plain);
    const before = new Uint8ClampedArray(read(actual));
    const lease = P.createPageCapture({ width: W, height: H });
    const native = actual[method];
    let calls = 0,
      token;
    Object.defineProperty(actual, method, {
      configurable: true,
      value: function (...args) {
        calls++;
        token = lease.captureFrom({ id: 1, method, args }, this).paint;
        return Reflect.apply(native, this, args);
      },
    });
    let reference, partition;
    try {
      draw(actual);
      draw(plain);
      draw(transparent);
      reference = P.observePageSupport({
        width: W,
        height: H,
        paints: [token],
        mode: "reference",
        limits: { readBytes: 16 * 2 ** 20, peakBytes: 4 * 2 ** 20 },
      });
      partition = P.observePageSupport({
        width: W,
        height: H,
        paints: [token],
        mode: "partition",
        limits: { readBytes: 16 * 2 ** 20, peakBytes: 4 * 2 ** 20 },
      });
      const support = Array.from(reference.paints[0].support),
        clipped = Array.from(reference.paints[0].clipped);
      const expected = indices(read(transparent), true),
        changed = indices(read(actual), false, before),
        plainChanged = indices(read(plain), false, before);
      return {
        ok: 1,
        native: same(read(actual), read(plain)) && calls === 1,
        changedExact: same(changed, plainChanged),
        supportExact:
          same(support, expected) &&
          same(clipped, expected) &&
          same(support, Array.from(partition.paints[0].support)),
        changedInSupport: changed.every((p) => support.includes(p)),
        support,
        alpha: new Uint8ClampedArray(read(transparent)),
      };
    } finally {
      delete actual[method];
      reference?.dispose();
      partition?.dispose();
      lease.dispose();
      for (const c of [actual, plain, transparent]) c.canvas.width = c.canvas.height = 0;
    }
  };
  const count = () => ({
    cases: 0,
    ok: 0,
    native: 0,
    changedExact: 0,
    supportExact: 0,
    changedInSupport: 0,
    capsuleEscapes: 0,
  });
  const add = (to, o) => {
    to.cases++;
    for (const key of ["ok", "native", "changedExact", "supportExact", "changedInSupport"])
      to[key] += Number(o[key]);
  };
  const line = count(),
    glyph = count();
  let alphaOne;
  for (const width of [0.5, 1, 1.5, 2.4, 6])
    for (const [dx, dy] of [
      [1, 0.1],
      [1, 0.5],
      [1, 1],
      [0.2, 1],
    ])
      for (const offset of [0, 0.25, 0.5, 0.75]) {
        const p = [20 + offset, 20 + offset / 3],
          q = [p[0] + 20 * dx, p[1] + 20 * dy];
        const draw = (c) => {
          const path = new Path2D();
          path.moveTo(...p);
          path.lineTo(...q);
          c.lineWidth = width;
          c.lineCap = "round";
          c.strokeStyle = "#000000";
          c.stroke(path);
        };
        const o = scene(draw, "stroke");
        add(line, o);
        for (const pixel of o.support) {
          const x = (pixel % W) + 0.5,
            y = Math.floor(pixel / W) + 0.5;
          if (!mayShareCapsuleBox({ p, q, r: Math.max(width, 1) / 2 }, [x, y, x, y]))
            line.capsuleEscapes++;
        }
        if (!alphaOne) {
          const pixel = o.support.find((p) => o.alpha[p * 4 + 3] === 1);
          if (pixel !== undefined)
            alphaOne = {
              found: true,
              ok: o.ok === 1,
              native: o.native,
              inSupport: o.support.includes(pixel),
              paint: { changedInSupport: o.changedInSupport },
            };
        }
      }
  for (const font of ["16px sans-serif", "24px serif", "32px monospace"])
    for (const ch of ["M", "g", "j", "W", "가"])
      for (const scale of [1, 1.25, 2])
        for (const offset of [0, 0.25, 0.5, 0.75]) {
          const x = (24 + offset) / scale,
            y = (96 + offset / 3) / scale;
          add(
            glyph,
            scene((c) => {
              c.setTransform(scale, 0, 0, scale, 0, 0);
              c.font = font;
              c.fillStyle = "#000000";
              c.textAlign = "left";
              c.textBaseline = "alphabetic";
              c.fillText(ch, x, y);
              c.setTransform(1, 0, 0, 1, 0, 0);
            }, "fillText"),
          );
        }
  // Keep the original dedicated alpha-1 search as well as the 80-stroke matrix.
  for (const shape of ["rect", "line"])
    for (let k = 1; k <= 256 && !alphaOne; k++) {
      const method = shape === "rect" ? "fillRect" : "stroke";
      const draw =
        shape === "rect"
          ? (c) => {
              c.fillStyle = "#000000";
              c.fillRect(40.5, 40, k / 4096, 1);
            }
          : (c) => {
              const path = new Path2D();
              path.moveTo(30, 30.3);
              path.lineTo(90, 61.7);
              c.lineWidth = k / 1024;
              c.strokeStyle = "#000000";
              c.stroke(path);
            };
      const target = fresh();
      let pixel;
      try {
        draw(target);
        const d = read(target);
        for (let p = 0; p < W * H; p++)
          if (d[p * 4 + 3] === 1) {
            pixel = p;
            break;
          }
      } finally {
        target.canvas.width = target.canvas.height = 0;
      }
      if (pixel !== undefined) {
        const o = scene(draw, method);
        alphaOne = {
          found: true,
          ok: o.ok === 1,
          native: o.native,
          inSupport: o.support.includes(pixel),
          paint: { changedInSupport: o.changedInSupport },
        };
      }
    }
  return { line, glyph, alphaOne: alphaOne ?? { found: false } };
}

// Native scenes feed the finite support observer and the independent bounded
// provenance calculator. These numeric results are NOT parser admission proofs.
async function finiteAdditionalScenes() {
  const P = await import("/lib/trace/record-extract/page-support.ts");
  const { evaluatePixelProvenance } = await import("/lib/trace/record-extract/pixel-provenance.ts");
  const W = 160,
    H = 128,
    out = {};
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const attempt = (fn) => {
    try {
      return { ok: true, value: fn() };
    } catch (e) {
      return { ok: false, message: e.message };
    }
  };
  const fresh = (width = W, height = H) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const c = canvas.getContext("2d", { willReadFrequently: true });
    c.direction = "ltr";
    return c;
  };
  const read = (c) => Array.from(c.getImageData(0, 0, c.canvas.width, c.canvas.height).data);
  const bg = (c) => {
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, c.canvas.width, c.canvas.height);
  };
  const changed = (a, b) => {
    const out = [];
    for (let p = 0; p < a.length / 4; p++)
      if ([0, 1, 2, 3].some((k) => a[4 * p + k] !== b[4 * p + k])) out.push(p);
    return out;
  };
  const text =
    (ch, x, y, font = "32px sans-serif", color = "#000000") =>
    (c) => {
      c.font = font;
      c.fillStyle = color;
      c.textAlign = "left";
      c.textBaseline = "alphabetic";
      c.fillText(ch, x, y);
    };
  const rect = (x, y, w, h, color) => (c) => {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  };
  const methods = [
    "fill",
    "stroke",
    "fillRect",
    "strokeRect",
    "clearRect",
    "fillText",
    "strokeText",
    "drawImage",
    "putImageData",
  ];
  const states = ["save", "restore", "clip"];
  const execute = (
    steps,
    {
      limits = { readBytes: 64 * 2 ** 20, peakBytes: 32 * 2 ** 20 },
      between,
      width = W,
      height = H,
      retainTimeline = false,
    } = {},
  ) => {
    const c = fresh(width, height),
      plain = fresh(width, height);
    bg(c);
    bg(plain);
    const initial = read(c),
      lease = P.createPageCapture({ width, height });
    const tokens = [],
      records = [],
      wrappers = new Map(),
      originals = new Map();
    let order = 0,
      failure;
    for (const method of [...methods, ...states]) {
      const native = c[method];
      originals.set(method, native);
      const wrapper = function (...args) {
        let token, before;
        if (methods.includes(method)) {
          before = read(this);
          try {
            token = lease.captureFrom({ id: tokens.length + 1, method, args }, this).paint;
          } catch (e) {
            failure ??= e;
          }
        }
        let result;
        try {
          result = Reflect.apply(native, this, args);
        } catch (e) {
          failure ??= e;
          throw e;
        }
        if (states.includes(method)) {
          try {
            lease.mirrorState(method, args, c, order);
          } catch (e) {
            failure ??= e;
          }
        } else if (token) {
          tokens.push(token);
          records.push({ order, method, args: [...args], before, after: read(c) });
        }
        return result;
      };
      wrappers.set(method, wrapper);
      Object.defineProperty(c, method, { configurable: true, writable: true, value: wrapper });
    }
    let observed,
      result,
      done,
      rows = [];
    try {
      steps.forEach(([at, draw], i) => {
        order = at;
        attempt(() => draw(c));
        between?.(c, i);
      });
      for (const [, draw] of steps) attempt(() => draw(plain));
      const final = read(c),
        native = same(final, read(plain));
      done = attempt(() => {
        if (failure) throw failure;
        for (const [name, wrapper] of wrappers)
          if (c[name] !== wrapper) throw Error("PDF_PIXEL_INK_NOT_VERIFIED");
        if (!same(final, records.length ? records.at(-1).after : initial))
          throw Error("PDF_PIXEL_INK_NOT_VERIFIED");
        observed = P.observePageSupport({
          width,
          height,
          paints: tokens,
          mode: "partition",
          limits,
        });
        const calls = new Map();
        const manifest = records.map((record, i) => {
          const ordinal = calls.get(record.order) ?? 0;
          calls.set(record.order, ordinal + 1);
          const isText = record.method === "fillText" || record.method === "strokeText";
          return {
            paintId: i + 1,
            operatorOrder: record.order,
            callOrdinal: ordinal,
            glyphOrdinal: isText ? ordinal : null,
            kind:
              record.method === "clearRect"
                ? "clear"
                : isText
                  ? record.method === "fillText"
                    ? "text-fill"
                    : "text-stroke"
                  : record.method.includes("stroke")
                    ? "geometry-stroke"
                    : "geometry-fill",
          };
        });
        const events = records.map((record, i) => {
          const ink = observed.paints[i];
          return {
            source: manifest[i],
            support: Array.from(ink.support),
            clipped: Array.from(ink.clipped),
            opaqueOverwritePixels: Array.from(ink.opaqueOverwritePixels),
            fullyClearedPixels: Array.from(ink.fullyClearedPixels),
            beforeRGBA: record.before,
            afterRGBA: record.after,
            boundaryContact: ink.pageBoundaryContact,
            outsidePage: "unknown",
          };
        });
        const numeric = evaluatePixelProvenance({
          width,
          height,
          initialRGBA: initial,
          manifest,
          events,
        });
        rows = numeric.paints.map((row, i) => {
          const support = events[i].support,
            delta = changed(records[i].before, records[i].after);
          return {
            ...row,
            support: support.length,
            changed: delta.length,
            changedInSupport: delta.every((p) => support.includes(p)),
            pixels: support,
            opaque: events[i].opaqueOverwritePixels,
            clipped: events[i].clipped,
          };
        });
        return { rows, stats: { ...observed.stats } };
      });
      result = {
        ok: done.ok,
        message: done.message,
        native,
        own: undefined,
        rows,
        stats: done.value?.stats,
        final,
        timeline: retainTimeline
          ? records.map(({ before, after }) => ({ before, after }))
          : undefined,
      };
      return result;
    } finally {
      for (const name of wrappers.keys()) delete c[name];
      const remaining = [...wrappers.keys()].filter((name) => Object.hasOwn(c, name)).length;
      if (result) result.own = remaining;
      if (remaining) throw Error("FIXTURE_WRAPPER_LEAK");
      observed?.dispose();
      lease.dispose();
      c.canvas.width = c.canvas.height = plain.canvas.width = plain.canvas.height = 0;
    }
  };
  const info = (result, id) => result.rows[id - 1];
  const clipped = (w, h, x) => (c) => {
    const path = new Path2D();
    path.rect(0, 0, w, h);
    c.save();
    c.clip(path);
    text("M", x, 80)(c);
    c.restore();
  };
  {
    const a = execute([[0, clipped(40, H, 30)]]);
    out.clipPartial = { ...a, paint: info(a, 1) };
  }
  {
    const a = execute([[0, clipped(8, 8, 60)]]);
    out.clipFull = { ...a, paint: info(a, 1) };
  }
  {
    const a = execute([
      [0, rect(20, 50, 70, 40, "#000000")],
      [1, text("M", 30, 80)],
    ]);
    out.sameColorRect = { ...a, paint: info(a, 2) };
  }
  {
    const a = execute([
      [0, text("l", 40, 80, "40px serif")],
      [1, text("l", 40.5, 80, "40px serif")],
    ]);
    out.sameColorText = {
      ...a,
      a: info(a, 1),
      b: info(a, 2),
      opaqueShared: info(a, 1)?.opaque.some((p) => info(a, 2)?.opaque.includes(p)) ?? false,
    };
  }
  {
    const a = execute(
        [
          [0, text("H", 30, 80)],
          [1, rect(20, 40, 60, 60, "#ffffff")],
          [2, text("H", 30, 80)],
        ],
        { retainTimeline: true },
      ),
      b = execute([[0, text("H", 30, 80)]]);
    const originalInk = changed(a.timeline[0].before, a.timeline[0].after);
    const lastChanged = changed(a.timeline[2].before, a.timeline[2].after);
    const lastSupport = info(a, 3).pixels;
    const erasedOriginalInk =
      originalInk.length > 0 &&
      originalInk.every((p) => [0, 1, 2, 3].every((k) => a.timeline[1].after[4 * p + k] === 255));
    const lastBeforeDiffersFromControl = !same(a.timeline[2].before, b.final);
    delete a.timeline;
    out.erasure = {
      ...a,
      finalFrameIndistinguishable: same(a.final, b.final),
      erasedOriginalInk,
      lastChangedPixels: lastChanged.length,
      lastChangesInsideSupport: lastChanged.every((p) => lastSupport.includes(p)),
      lastSupportEqualsControl: same(lastSupport, info(b, 1).pixels),
      lastBeforeDiffersFromControl,
      first: info(a, 1),
      last: info(a, 3),
    };
  }
  {
    const a = execute([
      [0, text("H", 30, 80)],
      [1, text("H", 30, 80, "32px sans-serif", "#808080")],
    ]);
    out.grayOverBlack = { ...a, first: info(a, 1) };
  }
  const two = [
    [0, text("A", 20, 40)],
    [1, text("B", 90, 100)],
  ];
  for (const [key, draw] of [
    ["tamperOutside", (c) => Reflect.apply(originalFill, c, [150, 5, 4, 4])],
    ["tamperInside", (c) => Reflect.apply(originalFill, c, [85, 80, 12, 12])],
  ])
    out[key] = execute(two, {
      between(c, i) {
        if (i === 0) draw(c);
      },
    });
  function originalFill(...args) {
    return Reflect.apply(CanvasRenderingContext2D.prototype.fillRect, this, args);
  }
  out.tamperWrapper = execute(two, {
    between(c, i) {
      if (i === 0) c.fillText = CanvasRenderingContext2D.prototype.fillText;
    },
  });
  const disconnected = (c) => {
    c.fillStyle = "#000000";
    const p = new Path2D();
    p.rect(20, 20, 8, 8);
    p.rect(120, 90, 8, 8);
    c.fill(p);
  };
  const hidden = [
    [0, rect(120, 90, 8, 8, "#000000")],
    [1, disconnected],
  ];
  {
    const a = execute(hidden),
      ref = fresh();
    disconnected(ref);
    const bytes = read(ref),
      expected = [];
    for (let p = 0; p < W * H; p++) if (bytes[p * 4 + 3]) expected.push(p);
    out.disconnectedHidden = {
      ...a,
      supportExact: !!info(a, 2) && same(info(a, 2).pixels, expected),
    };
    ref.canvas.width = ref.canvas.height = 0;
  }
  out.disconnectedBudget = execute(hidden, {
    limits: { readBytes: 4096, peakBytes: 32 * 2 ** 20 },
  });
  {
    const a = execute([
      [0, text("M", 30, 80)],
      [1, (c) => c.clearRect(35.25, 50.25, 10.5, 20.5)],
    ]);
    out.clearCoverage = { ...a, first: info(a, 1), erase: info(a, 2) };
  }
  {
    const first = text("M", 30, 80, "40px serif"),
      second = text("M", 30.5, 80, "40px serif"),
      a = fresh(),
      b = fresh();
    first(a);
    second(b);
    const aa = read(a),
      bb = read(b);
    let common;
    for (let p = 0; p < W * H; p++)
      if (aa[4 * p + 3] === 255 && bb[4 * p + 3] === 255) {
        common = p;
        break;
      }
    if (common === undefined) throw Error("PUBLIC_SHARED_INK_CANARY_MISSING");
    const o = execute([
      [0, rect(common % W, Math.floor(common / W), 1, 1, "#000000")],
      [1, first],
      [2, second],
    ]);
    out.sharedInkOverFill = { ...o, canaryOpaqueInBoth: true, a: info(o, 2), b: info(o, 3) };
    a.canvas.width = a.canvas.height = b.canvas.width = b.canvas.height = 0;
  }
  {
    const a = execute([
      [
        0,
        (c) => {
          const clip = new Path2D();
          clip.rect(0, 0, 20, 20);
          c.save();
          c.translate(10, 10);
          c.clip(clip, "nonzero");
          clip.rect(0, 0, 140, 110);
          c.setTransform(1, 0, 0, 1, 0, 0);
          text("M", 70, 80)(c);
          c.restore();
          text("N", 90, 100)(c);
        },
      ],
    ]);
    out.clipPathSnapshot = { ...a, first: info(a, 1), last: info(a, 2) };
  }
  {
    const a = execute([[0, text("M", 40, 80)]], { width: 640, height: 800 });
    out.largeBackground = { ...a, text: info(a, 1) };
  }
  // The current support observer owns readBytes/peakBytes budgets, rather than
  // the removed observer's paints/ROI/deadline/checkpoint options.
  out.limit_readBytes = execute(
    [
      [0, text("M", 30, 80)],
      [1, text("N", 90, 100)],
    ],
    { limits: { readBytes: 4096, peakBytes: 32 * 2 ** 20 } },
  );
  {
    const lease = P.createPageCapture({ width: W, height: H });
    lease.context.direction = "ltr";
    lease.context.font = "32px sans-serif";
    const token = lease.capture({ id: 1, method: "fillText", args: ["M", 30, 80] });
    const observe = (paints) =>
      P.observePageSupport({
        width: W,
        height: H,
        paints,
        mode: "reference",
        limits: { readBytes: 16 * 2 ** 20, peakBytes: 4 * 2 ** 20 },
      });
    const result = observe([token]),
      paint = result.paints[0];
    const frozen =
      Object.isFrozen(result) &&
      Object.isFrozen(result.paints) &&
      Object.isFrozen(paint) &&
      Object.isFrozen(paint.support);
    const retainedBefore = result.stats.retainedBytes;
    const forged = attempt(() => observe([{ ...token }])).ok;
    result.dispose();
    result.dispose();
    const readAfter = attempt(() => paint.support).ok,
      statsAfter = attempt(() => result.stats).ok;
    lease.dispose();
    lease.dispose();
    const captureAfter = attempt(() =>
      lease.capture({ id: 2, method: "fillText", args: ["N", 30, 80] }),
    ).ok;
    const recaptureAfter = attempt(() => observe([token])).ok;
    out.captureLifetime = {
      frozen,
      retainedBefore,
      forged,
      readAfter,
      statsAfter,
      captureAfter,
      recaptureAfter,
    };
  }
  for (const value of Object.values(out)) delete value.final;
  return out;
}

async function currentClipAndDisposalScenes() {
  const P = await import("/lib/trace/record-extract/page-support.ts");
  const B = await import("/lib/trace/record-extract/pixel-region-index.ts");
  const { createRectClipObserver } =
    await import("/lib/trace/record-extract/rect-clip-observer.ts");
  const { OPS } = await import("/trace-pdfjs/6.3.289/pdf.mjs");
  const W = 160,
    H = 128;
  const attempt = (fn) => {
    try {
      return { ok: true, value: fn() };
    } catch (error) {
      return { ok: false, message: error.message };
    }
  };
  const fresh = () => {
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    return canvas.getContext("2d", { willReadFrequently: true });
  };
  const actual = fresh(),
    control = fresh();
  const nativeClip = actual.clip,
    pathBefore = Path2D;
  const methods = ["clip", "save", "restore"];
  const descriptors = methods.map((name) => Object.getOwnPropertyDescriptor(actual, name));
  let calls = 0,
    failed = false,
    owner,
    clipImplicit;
  const countedClip = function (...args) {
    calls++;
    return Reflect.apply(nativeClip, this, args);
  };
  Object.defineProperty(actual, "clip", {
    configurable: true,
    writable: true,
    value: countedClip,
  });
  const draw = (context) => {
    context.beginPath();
    context.rect(0, 0, 40, H);
    context.clip();
    context.fillStyle = "#000000";
    context.fillRect(0, 0, W, H);
  };
  try {
    owner = createRectClipObserver({
      source: {
        fnArray: [OPS.clip, OPS.constructPath],
        argsArray: [
          null,
          [
            OPS.endPath,
            [new Float32Array([0, 0, 0, 1, 40, 0, 1, 40, H, 1, 0, H, 4])],
            new Float32Array([0, 0, 40, H]),
          ],
        ],
      },
      OPS,
      viewport: { width: W, height: H, transform: [1, 0, 0, 1, 0, 0] },
      ownerDocument: document,
      context: actual,
      fail: () => {
        failed = true;
      },
      restorationFailed: () => {
        failed = true;
      },
    });
    owner.beforeOperation(0);
    owner.beforeOperation(1);
    draw(actual);
    draw(control);
    const done = attempt(() => owner.finish());
    const a = actual.getImageData(0, 0, W, H).data;
    const b = control.getImageData(0, 0, W, H).data;
    owner.restore();
    clipImplicit = {
      ok: done.ok,
      message: done.message,
      failed,
      calls,
      native: a.every((value, i) => value === b[i]),
      restored:
        Path2D === pathBefore &&
        actual.clip === countedClip &&
        !Object.hasOwn(actual, "save") &&
        !Object.hasOwn(actual, "restore"),
    };
  } finally {
    owner?.restore();
    methods.forEach((name, i) => {
      if (descriptors[i]) Object.defineProperty(actual, name, descriptors[i]);
      else delete actual[name];
    });
    actual.canvas.width = actual.canvas.height = control.canvas.width = control.canvas.height = 0;
  }
  const createBefore = Object.getOwnPropertyDescriptor(document, "createElement");
  const createElement = document.createElement,
    scratch = [];
  let capture, support, budget, retained;
  const disposal = {};
  try {
    Object.defineProperty(document, "createElement", {
      configurable: true,
      writable: true,
      value: function (...args) {
        const element = Reflect.apply(createElement, this, args);
        if (args[0] === "canvas") scratch.push(element);
        return element;
      },
    });
    capture = P.createPageCapture({ width: W, height: H });
    capture.context.direction = "ltr";
    capture.context.font = "32px sans-serif";
    const token = capture.capture({ id: 1, method: "fillText", args: ["M", 30, 80] });
    support = P.observePageSupport({
      width: W,
      height: H,
      paints: [token],
      mode: "reference",
      limits: { readBytes: 16 * 2 ** 20, peakBytes: 4 * 2 ** 20 },
    });
    const paint = support.paints[0];
    disposal.supportRetainedBefore = support.stats.retainedBytes;
    disposal.supportPixelsBefore = paint.support.length;
    budget = B.createPixelRegionBudget();
    retained = B.reservePixelRegionRetained(budget, 64);
    disposal.budgetRetainedBefore = B.getPixelRegionStats(budget).retainedBytes;
    support.dispose();
    capture.dispose();
    B.disposePixelRegionBudget(budget);
    // Observe the budget's automatic release before explicit lease cleanup can
    // conceal a missing release callback.
    disposal.budgetRetainedAfter = B.getPixelRegionStats(budget).retainedBytes;
    disposal.leaseAfter = attempt(() => retained.stats).ok;
    retained.dispose();
    // Idempotent disposal must not revive handles or allocate replacement surfaces.
    support.dispose();
    capture.dispose();
    B.disposePixelRegionBudget(budget);
    disposal.supportAfter = attempt(() => paint.support).ok;
    disposal.statsAfter = attempt(() => support.stats).ok;
    disposal.captureAfter = attempt(() =>
      capture.capture({
        id: 2,
        method: "fillText",
        args: ["N", 30, 80],
      }),
    ).ok;
    disposal.scratchSizes = scratch.map((canvas) => [canvas.width, canvas.height]);
    disposal.captureWrappersAfter = ["save", "restore", "clip"].filter((name) =>
      Object.hasOwn(capture.context, name),
    ).length;
  } finally {
    support?.dispose();
    capture?.dispose();
    retained?.dispose();
    if (budget) B.disposePixelRegionBudget(budget);
    if (createBefore) Object.defineProperty(document, "createElement", createBefore);
    else delete document.createElement;
  }
  disposal.factoryRestored = document.createElement === createElement;
  return { clipImplicit, disposal };
}

// Source-owner tests use one real public decoded font/FontFace, explicit
// synthetic OPS, actual native Canvas calls and RGBA-derived paint bounds.
// There are no fake fonts, caller verified flags, or parser registrations.
async function actualSourceOwnerScenes() {
  const { createGlyphCandidateDocument } =
    await import("/lib/trace/record-extract/glyph-ink-observer.ts");
  const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs");
  const assets = "/trace-pdfjs/6.3.289/";
  pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
  const observer = createGlyphCandidateDocument(document);
  const data = new Uint8Array(
    await (
      await fetch("/tests/fixtures/record-extract/pdf/synthetic-glyph-clamp.pdf")
    ).arrayBuffer(),
  );
  const loading = pdfjs.getDocument({
    data,
    fontExtraProperties: true,
    isEvalSupported: false,
    verbosity: 0,
    standardFontDataUrl: assets + "standard_fonts/",
    cMapUrl: assets + "cmaps/",
    cMapPacked: true,
    wasmUrl: assets + "wasm/",
  });
  const native = CanvasRenderingContext2D.prototype.fillText;
  let observedContexts = new Set(),
    currentNative = [],
    nativeError;
  CanvasRenderingContext2D.prototype.fillText = function (...args) {
    if (observedContexts.has(this)) currentNative.push({ context: this, args: [...args] });
    try {
      return Reflect.apply(native, this, args);
    } catch (e) {
      if (observedContexts.has(this)) nativeError = e;
      throw e;
    }
  };
  const report = {};
  const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const state = (c) => {
    const m = c.getTransform();
    return [
      c.font,
      c.fillStyle,
      c.strokeStyle,
      c.lineWidth,
      c.lineCap,
      c.lineJoin,
      c.miterLimit,
      c.globalAlpha,
      c.globalCompositeOperation,
      c.textAlign,
      c.textBaseline,
      c.direction,
      c.filter,
      c.shadowBlur,
      c.shadowColor,
      m.a,
      m.b,
      m.c,
      m.d,
      m.e,
      m.f,
      ...c.getLineDash(),
    ];
  };
  try {
    const page = await (await loading.promise).getPage(1),
      raw = await page.getOperatorList();
    let ref, chosen;
    for (let i = 0; i < raw.fnArray.length; i++) {
      if (raw.fnArray[i] === pdfjs.OPS.setFont) ref = raw.argsArray[i][0];
      if (raw.fnArray[i] === pdfjs.OPS.showText) {
        chosen = raw.argsArray[i][0].find(
          (g) =>
            g && typeof g === "object" && g.unicode?.trim() && g.isInFont === true && g.width > 0,
        );
        if (chosen) break;
      }
    }
    if (!ref || !chosen) throw Error("PUBLIC_SOURCE_GLYPH_MISSING");
    await new Promise((done) => page.commonObjs.get(ref, done));
    const font = page.commonObjs.get(ref),
      glyph = {
        unicode: chosen.unicode,
        fontChar: chosen.fontChar,
        width: chosen.width,
        isSpace: false,
        isInFont: true,
        accent: null,
      };
    const viewport = { width: 160, height: 128, transform: [1, 0, 0, -1, 0, 128] };
    const configure = (c, mode) => {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.fillStyle = "#ffffff";
      c.fillRect(0, 0, 160, 128);
      c.direction = "ltr";
      c.font = `20px "${font.loadedName}"`;
      c.textAlign = "left";
      c.textBaseline = "alphabetic";
      c.fillStyle = "#123456";
      c.strokeStyle = "#654321";
      c.lineWidth = 2.5;
      c.setLineDash([2, 3]);
      c.setTransform(1, 0, 0, 1, 20, 40);
      if (mode === "globalAlpha") c.globalAlpha = 0.5;
      if (mode === "composite") c.globalCompositeOperation = "multiply";
      if (mode === "shadow") {
        c.shadowColor = "#000000";
        c.shadowBlur = 2;
      }
      if (mode === "filter") c.filter = "blur(1px)";
      if (mode === "gradient") {
        const g = c.createLinearGradient(0, 0, 10, 0);
        g.addColorStop(0, "#000000");
        g.addColorStop(1, "#ffffff");
        c.fillStyle = g;
      }
      if (mode === "translucentColor") c.fillStyle = "rgba(0,0,0,.5)";
    };
    const fresh = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 160;
      canvas.height = 128;
      return canvas.getContext("2d", { willReadFrequently: true });
    };
    const rgba = (c) => new Uint8ClampedArray(c.getImageData(0, 0, 160, 128).data);
    const run = async (mode) => {
      const source = {
        fnArray: [
          pdfjs.OPS.beginText,
          pdfjs.OPS.setFont,
          pdfjs.OPS.setTextMatrix,
          pdfjs.OPS.showText,
        ],
        argsArray: [null, [ref, 20], [[1, 0, 0, 1, 20, 88]], [[{ ...glyph }]]],
      };
      const controller = new AbortController(),
        contexts = [],
        canvases = [];
      let actual,
        expected,
        paintBounds,
        thrownAtCall = false,
        sameException = false,
        returnedUndefined = false,
        statePreserved = false,
        installed = false,
        cancelCount = 0,
        cancelReceiver = true,
        settled = false,
        nativeArgs,
        drawReceiver,
        hookBefore = 0,
        hookAfter = 0,
        sourceKey = false,
        secondError = null,
        releaseGate;
      const gate =
        mode === "single-active"
          ? new Promise((resolve) => {
              releaseGate = resolve;
            })
          : undefined;
      currentNative = [];
      nativeError = undefined;
      observedContexts = new Set();
      const input = {
        operators: source,
        viewport,
        OPS: pdfjs.OPS,
        signal: controller.signal,
        resolveFont: (id) => (id === ref ? font : undefined),
        nativeHooks: {
          beforeNative(event) {
            event.assertBoundFont();
            hookBefore++;
            sourceKey =
              event.operatorOrder === 3 &&
              event.glyphOrdinal === 0 &&
              event.callOrdinal === 0 &&
              event.glyph.fontRef === ref;
          },
          afterNative(event) {
            event.assertBoundFont();
            hookAfter++;
          },
        },
        render({ canvas, context, operationsFilter }) {
          contexts.push(context);
          canvases.push(canvas);
          const other = mode === "foreign" ? fresh() : undefined,
            baseline = fresh();
          if (other) {
            contexts.push(other);
            canvases.push(other.canvas);
          }
          observedContexts.add(context);
          if (other) observedContexts.add(other);
          const task = {
            cancel() {
              cancelCount++;
              cancelReceiver &&= this === task;
            },
            promise: undefined,
          };
          task.promise = Promise.resolve().then(async () => {
            configure(context, mode);
            if (other) configure(other, mode);
            configure(baseline, mode);
            nativeArgs =
              mode === "exception"
                ? [Symbol("native-argument"), 0, 0]
                : [
                    mode === "group" ? glyph.fontChar + glyph.fontChar : glyph.fontChar,
                    0,
                    0,
                    ...(mode === "maxWidth" ? [1] : []),
                  ];
            drawReceiver = other ?? context;
            const beforeState = state(drawReceiver);
            installed = Object.hasOwn(context, "fillText");
            let filterError;
            const draw = () => {
              try {
                returnedUndefined =
                  Reflect.apply(context.fillText, drawReceiver, nativeArgs) === undefined;
              } catch (error) {
                thrownAtCall = true;
                sameException = error === nativeError;
              }
            };
            try {
              if (mode === "pre-operator") draw();
              const indices =
                mode === "noninteger"
                  ? [0, 1, 2, 3.5]
                  : mode === "regression"
                    ? [0, 1, 2, 3, 2]
                    : [0, 1, 2, 3];
              for (const i of indices) {
                try {
                  operationsFilter(i);
                } catch (error) {
                  filterError ??= error;
                }
                if (i === 3 || i === 3.5) {
                  if (mode === "abort") controller.abort();
                  if (mode !== "pre-operator") draw();
                }
              }
              statePreserved = eq(beforeState, state(drawReceiver));
              try {
                Reflect.apply(native, baseline, nativeArgs);
              } catch {
                /* independent native exception control */
              }
              actual = rgba(drawReceiver);
              expected = rgba(baseline);
              let left = 160,
                top = 128,
                right = -1,
                bottom = -1;
              for (let p = 0; p < 160 * 128; p++)
                if (
                  actual[4 * p] !== 255 ||
                  actual[4 * p + 1] !== 255 ||
                  actual[4 * p + 2] !== 255
                ) {
                  left = Math.min(left, p % 160);
                  right = Math.max(right, p % 160);
                  top = Math.min(top, Math.floor(p / 160));
                  bottom = Math.max(bottom, Math.floor(p / 160));
                }
              paintBounds =
                right < left
                  ? null
                  : [left / 160, top / 128, (right + 1 - left) / 160, (bottom + 1 - top) / 128];
              if (gate) await gate;
              if (filterError) throw filterError;
            } finally {
              settled = true;
              baseline.canvas.width = baseline.canvas.height = 0;
            }
          });
          return task;
        },
        getTextPaints() {
          return [{ order: 3, visible: paintBounds !== null, bbox: paintBounds }];
        },
      };
      let output, error;
      const pending = observer.observeCandidatePage(input);
      if (mode === "single-active") {
        await Promise.resolve();
        try {
          await observer.observeCandidatePage(input);
        } catch (e) {
          secondError = e.message;
        }
        releaseGate();
      }
      try {
        output = await pending;
      } catch (e) {
        error = e.message;
      }
      const nativeExact =
        currentNative.length === 1 &&
        currentNative[0].context === drawReceiver &&
        eq(currentNative[0].args, nativeArgs);
      let sourceGuard = false;
      if (output) {
        output.assertSourceFonts();
        sourceGuard = true;
      }
      const restored = contexts.every((c) =>
        ["fillText", "strokeText", "clip"].every((k) => !Object.hasOwn(c, k)),
      );
      const released = canvases
        .filter((c) => c === canvases[0])
        .every((c) => c.width === 0 && c.height === 0);
      if (mode === "foreign") for (const c of canvases.slice(1)) c.width = c.height = 0;
      return {
        ok: !!output,
        error,
        native: !!actual && eq(actual, expected),
        nativeCount: currentNative.length,
        nativeExact,
        returnedUndefined,
        thrownAtCall,
        sameException,
        statePreserved,
        installed,
        cancelCount,
        cancelReceiver,
        settled,
        restored,
        released,
        hookBefore,
        hookAfter,
        sourceKey,
        sourceGuard,
        candidateCount: output?.glyphCandidates.length ?? 0,
        candidateKey:
          output?.glyphCandidates.map((g) => [
            g.operatorOrder,
            g.glyphOrdinal,
            g.fontRef,
            g.unicode,
          ]) ?? [],
        secondError,
      };
    };
    // Positive must establish actual font/source/native prerequisites first.
    report.normal = await run("normal");
    for (const mode of [
      "maxWidth",
      "exception",
      "foreign",
      "globalAlpha",
      "composite",
      "shadow",
      "filter",
      "gradient",
      "translucentColor",
      "pre-operator",
      "regression",
      "noninteger",
      "group",
      "abort",
      "single-active",
    ])
      report[mode] = await run(mode);
    return report;
  } finally {
    CanvasRenderingContext2D.prototype.fillText = native;
    observer.dispose();
    await loading.destroy();
  }
}

async function onPage(check) {
  const page = await browser.newPage();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  const denied = [];
  try {
    await page.route("**/*", (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (
        url.origin !== origin ||
        request.method() !== "GET" ||
        url.pathname.startsWith("/work/")
      ) {
        denied.push(url.pathname);
        return route.abort();
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public canvas checks</title>",
        });
      return route.continue();
    });
    await page.goto(origin);
    await check(page);
    assert.deepEqual(denied, []);
  } finally {
    await page.close();
  }
}
before(async () => {
  await mkdir(resolve(root, "work/p8-review"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/pixel-observer-cache-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    server: { host: "127.0.0.1", port: 0 },
    logLevel: "error",
  });
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      external++;
      return route.abort();
    }
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>P8 pixel pretest</title>",
      });
    return route.continue();
  });
  await page.goto(origin);
  r = {
    ...(await page.evaluate(finiteSupportMatrix)),
    ...(await page.evaluate(finiteAdditionalScenes)),
  };
  r.sourceOwner = await page.evaluate(actualSourceOwnerScenes);
  Object.assign(r, await page.evaluate(currentClipAndDisposalScenes));
  r.regionBudgetLimits = await page.evaluate(currentRegionBudgetScenes);
  r.bridgeInitialBitmap = await page.evaluate(currentBridgeInitialBitmapScenes);
  await page.close();
  await writeFile(resolve(root, "work/p8-review/pixel-observer-pretest.json"), JSON.stringify(r));
});
after(async () => {
  await browser?.close();
  await server?.close();
  if (cache) await rm(cache, { recursive: true, force: true });
});

const refused = (v, message = ERROR) => {
  assert.equal(v.ok, false);
  assert.equal(v.message, message);
};
const nativeKept = (v) => {
  assert.equal(v.native, true);
  assert.equal(v.own, 0);
};

test("P8 pixel pretest is local and public", () => assert.equal(external, 0));
test("P8 former capsule counterexamples: observed support equals independent native alpha", () => {
  assert.equal(r.line.cases, 80);
  for (const k of ["ok", "native", "changedExact", "supportExact", "changedInSupport"])
    assert.equal(r.line[k], 80, k);
  assert.ok(r.line.capsuleEscapes > 0, "sample must contain capsule-model escapes");
});
test("P8 glyphs: observed support equals independent native alpha", () => {
  assert.equal(r.glyph.cases, 180);
  for (const k of ["ok", "native", "changedExact", "supportExact", "changedInSupport"])
    assert.equal(r.glyph[k], 180, k);
});
test("P8 alpha-1 native edge pixel is inside observed support", () => {
  assert.equal(r.alphaOne.found, true);
  assert.equal(r.alphaOne.ok, true);
  assert.equal(r.alphaOne.native, true);
  assert.equal(r.alphaOne.inSupport, true);
  assert.equal(r.alphaOne.paint.changedInSupport, true);
});
const sourceError = "PDF_GLYPH_INK_NOT_VERIFIED";
const sourcePrerequisite = () => {
  const c = r.sourceOwner.normal;
  assert.equal(c.ok, true, c.error);
  assert.equal(c.nativeCount, 1);
  assert.equal(c.nativeExact, true);
  assert.equal(c.native, true);
  assert.equal(c.hookBefore, 1);
  assert.equal(c.hookAfter, 1);
  assert.equal(c.sourceKey, true);
  assert.equal(c.sourceGuard, true);
  assert.equal(c.candidateCount, 1);
  assert.equal(c.candidateKey.length, 1);
  assert.deepEqual(c.candidateKey[0].slice(0, 2), [3, 0]);
};
const sourceRejected = (mode) => {
  sourcePrerequisite();
  const c = r.sourceOwner[mode];
  assert.equal(c.ok, false);
  assert.equal(c.error, sourceError);
  assert.equal(c.nativeCount, 1);
  assert.equal(c.nativeExact, true);
  assert.equal(c.native, true);
  assert.equal(c.restored, true);
  assert.equal(c.released, true);
  assert.equal(c.settled, true);
  return c;
};
test("P8 native maxWidth args/return preserved while source evidence is withheld", () => {
  const c = sourceRejected("maxWidth");
  assert.equal(c.returnedUndefined, true);
  assert.equal(c.installed, true);
});
test("P8 native exception rethrown unchanged and evidence withheld", () => {
  const c = sourceRejected("exception");
  assert.equal(c.thrownAtCall, true);
  assert.equal(c.sameException, true);
});
test("P8 foreign this still drawn natively, evidence withheld", () => {
  sourceRejected("foreign");
});
test("P8 drawing state identical to uninstrumented run", () => {
  sourcePrerequisite();
  assert.equal(r.sourceOwner.normal.statePreserved, true);
  assert.equal(r.sourceOwner.normal.restored, true);
  assert.equal(r.sourceOwner.normal.released, true);
});
test("P8 partial clip loss is observed and blocks verification", () => {
  assert.equal(r.clipPartial.ok, true);
  nativeKept(r.clipPartial);
  assert.ok(r.clipPartial.paint.clipLoss > 0);
  assert.equal(r.clipPartial.paint.verified, false);
  assert.equal(r.clipPartial.paint.changedInSupport, true);
});
test("P8 full clip: no change, all support lost", () => {
  const p = r.clipFull.paint;
  assert.equal(r.clipFull.ok, true);
  assert.equal(p.changed, 0);
  assert.ok(p.support > 0);
  assert.equal(p.clipLoss, p.support);
  assert.equal(p.verified, false);
});
test("P8 source rect owner refuses implicit current-path clip, native kept", () => {
  // This is the current source owner's error, without legacy code translation.
  refused(r.clipImplicit, sourceError);
  assert.equal(r.clipImplicit.failed, true);
  assert.equal(r.clipImplicit.calls, 1);
  assert.equal(r.clipImplicit.native, true);
  assert.equal(r.clipImplicit.restored, true);
});
test("P8 canvas-edge loss blocks verification", async () => {
  const { checkCanvasEdge } = await import("./g15-canvas-edge.mjs");
  await onPage(checkCanvasEdge);
});
test("P8 text on same-colour fill is occluded, not verified", () => {
  assert.ok(r.sameColorRect.paint.occludedSameColor > 0);
  assert.equal(r.sameColorRect.paint.verified, false);
});
test("P8 same-colour opaque text overlap loses independent contributions", () => {
  assert.equal(r.sameColorText.ok, true);
  assert.equal(r.sameColorText.opaqueShared, true);
  assert.equal(r.sameColorText.a.verified, false);
  assert.equal(r.sameColorText.b.verified, false);
  assert.equal(r.sameColorText.a.disturbedAt, 2);
});
test("P8 intermediate erasure detected although final frame is indistinguishable", () => {
  assert.equal(r.erasure.ok, true);
  assert.equal(r.erasure.finalFrameIndistinguishable, true);
  assert.equal(r.erasure.first.disturbedAt, 2);
  assert.equal(r.erasure.first.verified, false);
  // Native restoration is positive evidence, separate from the stricter
  // arithmetic provenance verdict after an antialiased nontext background.
  assert.equal(r.erasure.native, true);
  assert.equal(r.erasure.erasedOriginalInk, true);
  assert.ok(r.erasure.lastChangedPixels > 0);
  assert.equal(r.erasure.lastChangesInsideSupport, true);
  assert.equal(r.erasure.lastSupportEqualsControl, true);
  assert.equal(r.erasure.lastBeforeDiffersFromControl, true);
});
test("P8 lighter later ink disturbs earlier glyph", () => {
  assert.equal(r.grayOverBlack.first.disturbedAt, 2);
  assert.equal(r.grayOverBlack.first.verified, false);
});
for (const name of ["tamperOutside", "tamperInside", "tamperWrapper"])
  test(`P8 ${name} withholds evidence`, () => {
    refused(r[name], name === "tamperWrapper" ? ERROR : "PDF_PIXEL_PROVENANCE_NOT_VERIFIED");
    assert.equal(r[name].own, 0);
  });
test("P8 source owner rejects grouped text while preserving its native call", () => {
  sourceRejected("group");
});
test("P8 source abort cancels once, settles and restores native methods", () => {
  const c = sourceRejected("abort");
  assert.equal(c.cancelCount, 1);
  assert.equal(c.cancelReceiver, true);
});
test("P8 source owner refuses a second concurrently active page", () => {
  sourcePrerequisite();
  const c = r.sourceOwner["single-active"];
  assert.equal(c.ok, true, c.error);
  assert.equal(c.secondError, sourceError);
  assert.equal(c.nativeCount, 1);
  assert.equal(c.nativeExact, true);
  assert.equal(c.sourceGuard, true);
  assert.equal(c.restored, true);
  assert.equal(c.released, true);
});
test("P8 capture tokens and support results are branded, frozen and revocable", () => {
  assert.equal(r.captureLifetime.frozen, true);
  assert.ok(r.captureLifetime.retainedBefore > 0);
  for (const key of ["forged", "readAfter", "statsAfter", "captureAfter", "recaptureAfter"])
    assert.equal(r.captureLifetime[key], false, key);
});

test("P8 readBytes exhaustion fails with limit, native kept", () => {
  refused(r.limit_readBytes, LIMIT);
  nativeKept(r.limit_readBytes);
});
for (const name of ["raise", "negative", "fraction", "unknown", "nonObject"])
  test(`P8 pixel region budget invalid limits ${name} refused`, () => {
    const result = r.regionBudgetLimits[name];
    const emptyStats = {
      retainedBytes: 0,
      peakBytes: 0,
      queries: 0,
      visits: 0,
      accounting: "observer-working-buffers",
    };
    assert.deepEqual(result.before, emptyStats, "successful budget control before disposal");
    assert.deepEqual(result.after, emptyStats, "budget cost inspection after disposal");
    assert.equal(result.created, false);
    assert.equal(result.error, "PDF_PIXEL_REGION_NOT_VERIFIED");
  });
test("P8 actual bridge refuses transparent initial bitmap while preserving native bootstrap", () => {
  const { control, transparent } = r.bridgeInitialBitmap;
  assert.equal(control.issued, true, JSON.stringify(control));
  assert.equal(control.returned, true);
  assert.equal(control.error, undefined);
  assert.equal(control.passes, 2);
  assert.equal(control.renders, 2);
  assert.equal(control.alpha, 255);
  assert.equal(transparent.issued, false);
  assert.equal(transparent.returned, false);
  assert.equal(transparent.error, "PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
  assert.equal(transparent.renders, 1);
  assert.equal(transparent.alpha, 0);
  for (const result of [control, transparent]) {
    assert.equal(result.native, true, "actual bootstrap equals independent native canvas");
    assert.equal(result.restored, true, "actual bridge restores context wrappers and Path2D");
    assert.equal(result.released, true);
    assert.deepEqual(
      result.calls,
      Array.from({ length: result.renders }, () => ({
        args: [0, 0, 32, 24],
        returnedUndefined: true,
      })),
    );
  }
});
for (const [name, mode] of [
  ["unsupported_globalAlpha", "globalAlpha"],
  ["unsupported_composite", "composite"],
  ["unsupported_shadow", "shadow"],
  ["unsupported_filter", "filter"],
  ["unsupported_gradient", "gradient"],
  ["unsupported_translucentColor", "translucentColor"],
  ["orderPreOperatorText", "pre-operator"],
  ["orderRegression", "regression"],
  ["orderNonInteger", "noninteger"],
])
  test(`P8 refuses ${name}, native kept`, () => {
    sourceRejected(mode);
  });
test("P8 corner diagonal marker admitted by observed pixels; source order and cell box", () =>
  onPage((page) => checkMarker(page, "union-corners", null, "nan")));
for (const [name, kind, reason, invalid] of [
  ["markerOverrun", "overrun", "actual-marker-body-not-present", "null"],
  ["markerGray", "grayscale-mismatch", "native-member-color-mismatch", "empty"],
  ["markerBorderErased", "border-erase", "native-group-not-verified"],
  ["markerErased", "marker-erase", "native-group-not-verified"],
  ["markerOverGlyph", "global-earlier-glyph", "native-group-not-verified"],
  ["markerMissingBorder", "missing-border", "actual-marker-body-not-present"],
])
  test(`P8 marker refused: ${name}`, () =>
    onPage((page) => checkMarker(page, kind, reason, invalid)));
test("P8 owned capture/support/budget disposal releases resources", () => {
  const d = r.disposal;
  assert.ok(d.supportRetainedBefore > 0);
  assert.ok(d.supportPixelsBefore > 0);
  assert.equal(d.budgetRetainedBefore, 64);
  assert.equal(d.budgetRetainedAfter, 0);
  for (const key of ["supportAfter", "statsAfter", "captureAfter", "leaseAfter"])
    assert.equal(d[key], false, key);
  assert.ok(d.scratchSizes.length > 1);
  assert.ok(d.scratchSizes.every(([width, height]) => width === 0 && height === 0));
  assert.equal(d.captureWrappersAfter, 0);
  assert.equal(d.factoryRestored, true);
});

test("P8 full-page support cannot hide disconnected same-colour regions", () => {
  assert.equal(r.disconnectedHidden.ok, true);
  nativeKept(r.disconnectedHidden);
  assert.equal(r.disconnectedHidden.supportExact, true);
});
test("P8 hidden support observation reports budget exhaustion, keeping native output", () => {
  refused(r.disconnectedBudget, LIMIT);
  nativeKept(r.disconnectedBudget);
});
test("P8 shared text cannot launder an earlier same-colour fill", () => {
  const v = r.sharedInkOverFill;
  assert.equal(v.ok, true);
  nativeKept(v);
  assert.equal(v.canaryOpaqueInBoth, true);
  assert.ok(v.a.occludedSameColor > 0);
  assert.equal(v.a.verified, false);
  assert.equal(v.b.verified, false);
});
test("P8 clearRect has erase coverage and disturbs earlier ink", () => {
  const v = r.clearCoverage;
  assert.equal(v.ok, true);
  nativeKept(v);
  assert.ok(v.erase.changed > 0);
  assert.equal(v.erase.changedInSupport, true);
  assert.equal(v.first.disturbedAt, 2);
  assert.equal(v.first.verified, false);
});
test("P8 clip path snapshot survives later mutation and restores the original stack", () => {
  const v = r.clipPathSnapshot;
  assert.equal(v.ok, true);
  nativeKept(v);
  assert.ok(v.first.support > 0);
  assert.equal(v.first.clipLoss, v.first.support);
  assert.equal(v.first.verified, false);
  assert.equal(v.last.verified, true);
});
test("P8 large physical page support remains within finite read and peak budgets", () => {
  const v = r.largeBackground;
  assert.equal(v.ok, true);
  nativeKept(v);
  assert.equal(v.text.verified, true);
  assert.ok(v.stats.readBytes <= 64 * 2 ** 20);
  assert.ok(v.stats.peakBytes <= 32 * 2 ** 20);
});
