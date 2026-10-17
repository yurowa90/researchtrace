// Public synthetic canvas fixtures only; no records. RED until pixel-observer.ts implements the P8 contract.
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

async function inPage() {
  const P = await import("/lib/trace/record-extract/pixel-observer.ts");
  const { mayShareCapsuleBox, pixelSpan } = await import("/lib/trace/record-extract/ink-region.ts");
  const W = 160,
    H = 128,
    out = {};
  const proto = CanvasRenderingContext2D.prototype;
  const nativeGet = proto.getImageData,
    nativeFillRect = proto.fillRect;
  const WRAPPED = [
    "fill",
    "stroke",
    "fillRect",
    "strokeRect",
    "clearRect",
    "fillText",
    "strokeText",
    "drawImage",
    "putImageData",
    "clip",
    "save",
    "restore",
  ];
  const fresh = (frequent = true) => {
    const canvas = Object.assign(document.createElement("canvas"), { width: W, height: H });
    return { canvas, context: canvas.getContext("2d", { willReadFrequently: frequent }) };
  };
  const rgba = (c) => Array.from(nativeGet.call(c, 0, 0, W, H).data);
  const where = (f) => {
    const s = [];
    for (let i = 0; i < W * H; i++) if (f(i * 4)) s.push(i);
    return s;
  };
  const alpha = (d) => where((o) => d[o + 3] !== 0);
  const diff = (a, b) =>
    where(
      (o) =>
        a[o] !== b[o] || a[o + 1] !== b[o + 1] || a[o + 2] !== b[o + 2] || a[o + 3] !== b[o + 3],
    );
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const within = (a, b) => {
    const s = new Set(b);
    return a.every((v) => s.has(v));
  };
  const attempt = (f) => {
    try {
      return { ok: true, value: f() };
    } catch (e) {
      return { ok: false, name: e?.constructor?.name, message: String(e?.message) };
    }
  };
  const own = (c) => WRAPPED.filter((m) => Object.hasOwn(c, m)).length;
  const bg = (c) => {
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, W, H);
  };
  const plain = (steps, background = true) => {
    const { context } = fresh();
    if (background) bg(context);
    for (const [, f] of steps) attempt(() => f(context));
    return rgba(context);
  };
  const reference = (f) => {
    const { context } = fresh();
    f(context);
    return alpha(rgba(context));
  };
  const open = (limits, roiHint) => {
    const { canvas, context } = fresh();
    const state = { order: -1 },
      controller = new AbortController();
    const observer = P.createPixelObserver({
      canvas,
      context,
      order: () => state.order,
      signal: controller.signal,
      ...(limits ? { limits } : {}),
      ...(roiHint ? { roiHint } : {}),
    });
    observer.install();
    return { canvas, context, state, controller, observer };
  };
  const observe = (steps, { limits, roiHint, background = true, between } = {}) => {
    const s = open(limits, roiHint);
    if (background) bg(s.context);
    const installed = own(s.context);
    const diffs = [];
    steps.forEach(([order, f], i) => {
      s.state.order = order;
      const before = rgba(s.context);
      attempt(() => f(s.context));
      diffs.push(diff(rgba(s.context), before));
      between?.(s, i);
    });
    const data = rgba(s.context);
    const done = attempt(() => s.observer.finish());
    return {
      s,
      data,
      diffs,
      done,
      installed,
      e: done.ok ? done.value : null,
      own: own(s.context),
      native: same(data, plain(steps, background)),
    };
  };
  const info = (e, id) => {
    if (!e) return { missing: true };
    const p = e.paints[id];
    return {
      id: p.id,
      order: p.order,
      method: p.method,
      grouped: p.grouped,
      codePoints: p.codePoints,
      verified: p.verified,
      changed: p.changed,
      support: p.support,
      clipLoss: p.clipLoss,
      canvasLoss: p.canvasLoss,
      occludedSameColor: p.occludedSameColor,
      disturbedAt: p.disturbedAt,
      changedInSupport: within(P.changedPixels(e, id), P.supportPixels(e, id)),
    };
  };
  const fail = (o) => ({ ok: o.done.ok, message: o.done.message, native: o.native, own: o.own });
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
  const line =
    (p, q, width, color = "#000000", cap = "butt") =>
    (c) => {
      const path = new Path2D();
      path.moveTo(...p);
      path.lineTo(...q);
      c.lineWidth = width;
      c.lineCap = cap;
      c.strokeStyle = color;
      c.stroke(path);
    };

  out.defaultMode =
    attempt(() =>
      P.createPixelObserver({
        ...fresh(false),
        order: () => 0,
        signal: new AbortController().signal,
      }),
    ).message ?? "created";

  // Former capsule counterexample space (frequent mode, the only pinned mode).
  const L = {
    cases: 0,
    ok: 0,
    native: 0,
    changedExact: 0,
    supportExact: 0,
    changedInSupport: 0,
    capsuleEscapes: 0,
  };
  for (const width of [0.5, 1, 1.5, 2.4, 6])
    for (const [dx, dy] of [
      [1, 0.1],
      [1, 0.5],
      [1, 1],
      [0.2, 1],
    ])
      for (const offset of [0, 0.25, 0.5, 0.75]) {
        L.cases++;
        const p = [20 + offset, 20 + offset / 3],
          q = [p[0] + 20 * dx, p[1] + 20 * dy];
        const draw = line(p, q, width, "#000000", "round");
        const o = observe([[0, draw]]);
        if (!o.done.ok) continue;
        L.ok++;
        if (o.native) L.native++;
        const changed = P.changedPixels(o.e, 1),
          support = P.supportPixels(o.e, 1);
        if (same(changed, o.diffs[0])) L.changedExact++;
        if (same(support, reference(draw))) L.supportExact++;
        if (within(changed, support)) L.changedInSupport++;
        for (const i of support) {
          const x = (i % W) + 0.5,
            y = Math.floor(i / W) + 0.5;
          if (!mayShareCapsuleBox({ p, q, r: Math.max(width, 1) / 2 }, [x, y, x, y]))
            L.capsuleEscapes++;
        }
      }
  out.line = L;

  const G = {
    cases: 0,
    ok: 0,
    native: 0,
    changedExact: 0,
    supportExact: 0,
    changedInSupport: 0,
    measureEscapes: 0,
  };
  for (const font of ["16px sans-serif", "24px serif", "32px monospace"])
    for (const ch of ["M", "g", "j", "W", "가"])
      for (const scale of [1, 1.25, 2])
        for (const offset of [0, 0.25, 0.5, 0.75]) {
          G.cases++;
          const x = (24 + offset) / scale,
            y = (96 + offset / 3) / scale;
          const draw = (c) => {
            c.setTransform(scale, 0, 0, scale, 0, 0);
            text(ch, x, y, font)(c);
            c.setTransform(1, 0, 0, 1, 0, 0);
          };
          const o = observe([[0, draw]]);
          if (!o.done.ok) continue;
          G.ok++;
          if (o.native) G.native++;
          const changed = P.changedPixels(o.e, 1),
            support = P.supportPixels(o.e, 1);
          if (same(changed, o.diffs[0])) G.changedExact++;
          if (same(support, reference(draw))) G.supportExact++;
          if (within(changed, support)) G.changedInSupport++;
          const m = (() => {
            const { context } = fresh();
            context.setTransform(scale, 0, 0, scale, 0, 0);
            context.font = font;
            return context.measureText(ch);
          })();
          const span = pixelSpan([
            (x - m.actualBoundingBoxLeft) * scale,
            (y - m.actualBoundingBoxAscent) * scale,
            (x + m.actualBoundingBoxRight) * scale,
            (y + m.actualBoundingBoxDescent) * scale,
          ]);
          for (const i of support) {
            const px = i % W,
              py = Math.floor(i / W);
            if (px < span[0] || px > span[2] || py < span[1] || py > span[3]) G.measureEscapes++;
          }
        }
  out.glyph = G;

  // Alpha-1 edge: search a public configuration whose independent native raster has alpha exactly 1.
  let a1 = null;
  for (const shape of ["rect", "line"])
    for (let k = 1; k <= 256 && !a1; k++) {
      const draw =
        shape === "rect"
          ? rect(40.5, 40, k / 4096, 1, "#000000")
          : line([30, 30.3], [90, 61.7], k / 1024);
      const { context } = fresh();
      draw(context);
      const d = rgba(context);
      for (let i = 0; i < W * H && !a1; i++) if (d[i * 4 + 3] === 1) a1 = { draw, i };
    }
  if (a1) {
    const o = observe([[0, a1.draw]]);
    out.alphaOne = {
      found: true,
      ok: o.done.ok,
      native: o.native,
      inSupport: !!o.e && P.supportPixels(o.e, 1).includes(a1.i),
      paint: info(o.e, 1),
    };
  } else out.alphaOne = { found: false };

  {
    let returned = 1;
    const o = observe([
      [
        0,
        (c) => {
          c.font = "20px serif";
          returned = c.fillText("WWWW", 10, 40, 20);
        },
      ],
    ]);
    out.maxWidth = {
      ok: o.done.ok,
      native: o.native,
      returnedUndefined: returned === undefined,
      installed: o.installed,
      own: o.own,
    };
  }

  {
    let nativeError = null,
      observedError = null;
    try {
      fresh().context.drawImage(null, 0, 0);
    } catch (e) {
      nativeError = [e.constructor.name, e.message];
    }
    const o = observe([
      [
        0,
        (c) => {
          try {
            c.drawImage(null, 0, 0);
          } catch (e) {
            observedError = [e.constructor.name, e.message];
          }
        },
      ],
    ]);
    out.exception = {
      sameError: !!nativeError && !!observedError && same(nativeError, observedError),
      ...fail(o),
    };
  }

  {
    const other = fresh(),
      expected = fresh();
    bg(other.context);
    bg(expected.context);
    expected.context.fillText("Q", 20, 40);
    const s = open();
    bg(s.context);
    s.state.order = 0;
    s.context.fillText.call(other.context, "Q", 20, 40);
    const done = attempt(() => s.observer.finish());
    out.foreignThis = {
      otherNative: same(rgba(other.context), rgba(expected.context)),
      ok: done.ok,
      message: done.message,
      own: own(s.context),
    };
  }

  {
    const seq = (c) => {
      c.save();
      c.translate(3.5, 2);
      c.font = "20px serif";
      c.fillStyle = "#123456";
      c.lineWidth = 2.5;
      const clip = new Path2D();
      clip.rect(0, 0, 120, 100);
      c.clip(clip);
      c.fillText("A", 10, 50);
      c.restore();
      c.font = "18px monospace";
      c.fillStyle = "#000000";
      c.fillText("B", 60, 90);
    };
    const props = (c) => {
      const t = c.getTransform();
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
        t.a,
        t.b,
        t.c,
        t.d,
        t.e,
        t.f,
        c.getLineDash().length,
      ];
    };
    const o = observe([[0, seq]]);
    const { context } = fresh();
    bg(context);
    seq(context);
    out.state = {
      ok: o.done.ok,
      native: o.native,
      props: same(props(o.s.context), props(context)),
      own: o.own,
    };
  }

  const clipped =
    (w, h, x, implicit = false) =>
    (c) => {
      c.save();
      if (implicit) {
        c.beginPath();
        c.rect(0, 0, w, h);
        c.clip();
      } else {
        const p = new Path2D();
        p.rect(0, 0, w, h);
        c.clip(p);
      }
      text("M", x, 80)(c);
      c.restore();
    };
  {
    const o = observe([[0, clipped(40, H, 30)]]);
    out.clipPartial = { ...fail(o), paint: info(o.e, 1) };
  }
  {
    const o = observe([[0, clipped(8, 8, 60)]]);
    out.clipFull = { ...fail(o), paint: info(o.e, 1) };
  }
  out.clipImplicit = fail(observe([[0, clipped(40, H, 30, true)]]));
  {
    const o = observe([[0, text("M", -8, 80)]]);
    out.canvasEdge = { ...fail(o), paint: info(o.e, 1) };
  }

  {
    const o = observe([
      [0, rect(20, 50, 70, 40, "#000000")],
      [1, text("M", 30, 80)],
    ]);
    out.sameColorRect = { ...fail(o), paint: info(o.e, 2) };
  }
  {
    const o = observe([
      [0, text("l", 40, 80, "40px serif")],
      [1, text("l", 40.5, 80, "40px serif")],
    ]);
    out.sameColorText = { ...fail(o), a: info(o.e, 1), b: info(o.e, 2) };
  }

  {
    const o = observe([
      [0, text("H", 30, 80)],
      [1, rect(20, 40, 60, 60, "#ffffff")],
      [2, text("H", 30, 80)],
    ]);
    out.erasure = {
      ...fail(o),
      finalFrameIndistinguishable: same(o.data, plain([[0, text("H", 30, 80)]])),
      first: info(o.e, 1),
      last: info(o.e, 3),
    };
  }
  {
    const o = observe([
      [0, text("H", 30, 80)],
      [1, text("H", 30, 80, "32px sans-serif", "#808080")],
    ]);
    out.grayOverBlack = { ...fail(o), first: info(o.e, 1) };
  }

  const two = [
    [0, text("A", 20, 40)],
    [1, text("B", 90, 100)],
  ];
  out.tamperOutside = fail(
    observe(two, {
      between: (s, i) => {
        if (!i) nativeFillRect.call(s.context, 150, 5, 4, 4);
      },
    }),
  );
  out.tamperInside = fail(
    observe(two, {
      between: (s, i) => {
        if (!i) nativeFillRect.call(s.context, 85, 80, 12, 12);
      },
    }),
  );
  out.tamperWrapper = fail(
    observe(two, {
      between: (s, i) => {
        if (!i) s.context.fillText = proto.fillText;
      },
    }),
  );

  {
    const o = observe([[0, text("AB", 20, 80)]]);
    out.group = { ...fail(o), paint: info(o.e, 1) };
  }

  {
    const s = open();
    bg(s.context);
    s.controller.abort();
    s.state.order = 0;
    text("M", 30, 80)(s.context);
    const data = rgba(s.context),
      done = attempt(() => s.observer.finish());
    out.abort = {
      ok: done.ok,
      message: done.message,
      native: same(data, plain([[0, text("M", 30, 80)]])),
      own: own(s.context),
      retained: P.pixelObserverRetainedBytes(),
    };
  }
  {
    const s = open();
    const second = attempt(() => s.observer.install());
    s.observer.abort();
    s.observer.abort();
    const after = attempt(() => s.observer.finish());
    out.reuse = {
      second: second.ok,
      finishAfterAbort: after.ok,
      own: own(s.context),
      retained: P.pixelObserverRetainedBytes(),
    };
  }
  {
    const o = observe([[0, text("M", 30, 80)]]);
    const again = attempt(() => o.s.observer.finish());
    const frozen =
      !!o.e &&
      Object.isFrozen(o.e) &&
      Object.isFrozen(o.e.paints) &&
      Object.isFrozen(o.e.paints[1]);
    const forged = !!o.e && P.isPixelEvidence({ ...o.e });
    const validBefore = !!o.e && P.isPixelEvidence(o.e);
    if (o.e) P.revokePixelEvidence(o.e);
    out.lifetime = {
      ok: o.done.ok,
      again: again.ok,
      frozen,
      forged,
      validBefore,
      validAfter: !!o.e && P.isPixelEvidence(o.e),
      readAfter: attempt(() => P.supportPixels(o.e, 1)).ok,
      retained: P.pixelObserverRetainedBytes(),
    };
  }

  for (const [name, limits] of [
    ["paints", { paints: 2 }],
    ["readBytes", { readBytes: 4096 }],
    ["roiPixels", { roiPixels: 64 }],
    ["deadline", { deadlineMs: 0 }],
    ["checkpoints", { checkpointEvery: 1, checkpoints: 2 }],
  ])
    out["limit_" + name] = fail(observe(two, { limits }));
  for (const [name, limits] of [
    ["raise", { paints: 10 ** 9 }],
    ["negative", { paints: -1 }],
    ["fraction", { readBytes: 1.5 }],
    ["unknown", { extra: 1 }],
    ["nonObject", 7],
  ])
    out["badLimits_" + name] =
      attempt(() =>
        P.createPixelObserver({
          ...fresh(),
          order: () => 0,
          signal: new AbortController().signal,
          limits,
        }),
      ).message ?? "created";

  out.translucentBase = fail(
    observe(
      [
        [0, text("M", 30, 80)],
        [1, text("M", 31, 80)],
      ],
      { background: false },
    ),
  );
  for (const [name, f] of [
    [
      "globalAlpha",
      (c) => {
        c.globalAlpha = 0.5;
        text("M", 30, 80)(c);
      },
    ],
    [
      "composite",
      (c) => {
        c.globalCompositeOperation = "multiply";
        text("M", 30, 80)(c);
      },
    ],
    [
      "shadow",
      (c) => {
        c.shadowColor = "#000000";
        c.shadowBlur = 2;
        text("M", 30, 80)(c);
      },
    ],
    [
      "filter",
      (c) => {
        c.filter = "blur(1px)";
        text("M", 30, 80)(c);
      },
    ],
    [
      "gradient",
      (c) => {
        const g = c.createLinearGradient(0, 0, 10, 0);
        g.addColorStop(0, "#000");
        g.addColorStop(1, "#fff");
        c.font = "32px sans-serif";
        c.fillStyle = g;
        c.fillText("M", 30, 80);
      },
    ],
    ["translucentColor", text("M", 30, 80, "32px sans-serif", "rgba(0, 0, 0, 0.5)")],
  ])
    out["unsupported_" + name] = fail(observe([[0, f]]));

  out.orderPreOperatorText = fail(observe([[-1, text("M", 30, 80)]]));
  out.orderRegression = fail(
    observe([
      [1, text("A", 20, 40)],
      [0, text("B", 90, 100)],
    ]),
  );
  out.orderNonInteger = fail(observe([[0.5, text("A", 20, 40)]]));

  // Source-order cells A|B with width-3 observed borders. Paint ids: background 0, borders 1..5, glyph 6, diagonal 7.
  const frame = (glyph) => [
    [0, line([20, 10], [20, 50], 3)],
    [1, line([60, 10], [60, 50], 3)],
    [2, line([100, 10], [100, 50], 3)],
    [3, line([20, 10], [100, 10], 3)],
    [4, line([20, 50], [100, 50], 3)],
    [5, glyph],
  ];
  const inB = text("7", 75, 40, "16px sans-serif"),
    inA = text("7", 36, 36, "16px sans-serif");
  const A = [20, 10, 60, 50],
    B = [60, 10, 100, 50],
    diag = line([20, 10], [60, 50], 1);
  const marker = (extra, query = {}, glyph = inB) => {
    const o = observe([...frame(glyph), ...extra]);
    if (!o.e) return { ok: false, message: o.done.message };
    const q = { diagonal: 7, run: A, cells: [B], borders: [1, 2, 3, 4, 5], glyphs: [6], ...query };
    return {
      ok: true,
      native: o.native,
      admitted: P.diagonalMarkerPixels(o.e, q),
      orders: o.e.paints.map((p) => p.order),
      glyphBox: P.supportBox(o.e, 6),
      malformed: [
        null,
        {},
        { ...q, run: [NaN, 10, 60, 50] },
        { ...q, diagonal: 99 },
        { ...q, diagonal: 6 },
      ]
        .map((m) => P.diagonalMarkerPixels(o.e, m))
        .concat(P.diagonalMarkerPixels({ ...o.e }, q)),
    };
  };
  out.markerCorner = marker([[6, diag]]);
  out.markerOverrun = marker([[6, line([20, 10], [80, 50], 1)]]);
  out.markerGray = marker([[6, line([20, 10], [60, 50], 1, "#808080")]]);
  out.markerBorderErased = marker([
    [6, diag],
    [7, rect(55, 20, 10, 10, "#ffffff")],
  ]);
  out.markerErased = marker([
    [6, diag],
    [7, rect(35, 25, 10, 10, "#ffffff")],
  ]);
  out.markerOverGlyph = marker([[6, diag]], {}, inA);
  out.markerMissingBorder = marker([[6, diag]], { borders: [1, 3, 4, 5] });

  // Astra independent counterexamples: a hint is not a support-completeness certificate.
  const disconnected = (c) => {
    c.fillStyle = "#000000";
    const path = new Path2D();
    path.rect(20, 20, 8, 8);
    path.rect(120, 90, 8, 8);
    c.fill(path);
  };
  const hiddenSteps = [
    [0, rect(120, 90, 8, 8, "#000000")],
    [1, disconnected],
  ];
  const hint = () => [18, 18, 32, 32];
  {
    const o = observe(hiddenSteps, { roiHint: hint });
    out.disconnectedHidden = {
      ...fail(o),
      supportExact: !!o.e && same(P.supportPixels(o.e, 2), reference(disconnected)),
    };
  }
  out.disconnectedBudget = fail(
    observe(hiddenSteps, { roiHint: hint, limits: { readBytes: 4096 } }),
  );

  // Prove the canary pixel belongs to the opaque intersection of BOTH native glyphs.
  {
    const first = text("M", 30, 80, "40px serif"),
      second = text("M", 30.5, 80, "40px serif");
    const a = fresh(),
      b = fresh();
    first(a.context);
    second(b.context);
    const aa = rgba(a.context),
      bb = rgba(b.context);
    const common = Array.from({ length: W * H }, (_, i) => i).find(
      (i) => aa[i * 4 + 3] === 255 && bb[i * 4 + 3] === 255,
    );
    if (common === undefined) throw Error("PUBLIC_SHARED_INK_CANARY_MISSING");
    const o = observe([
      [0, rect(common % W, Math.floor(common / W), 1, 1, "#000000")],
      [1, first],
      [2, second],
    ]);
    out.sharedInkOverFill = {
      ...fail(o),
      canaryOpaqueInBoth: true,
      a: info(o.e, 2),
      b: info(o.e, 3),
    };
  }
  {
    const o = observe([
      [0, text("M", 30, 80)],
      [1, (c) => c.clearRect(35.25, 50.25, 10.5, 20.5)],
    ]);
    out.clearCoverage = { ...fail(o), first: info(o.e, 1), erase: info(o.e, 2) };
  }
  {
    const o = observe([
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
    out.clipPathSnapshot = { ...fail(o), first: info(o.e, 1), last: info(o.e, 2) };
  }
  {
    const make = () => {
      const canvas = Object.assign(document.createElement("canvas"), { width: 640, height: 800 });
      return { canvas, context: canvas.getContext("2d", { willReadFrequently: true }) };
    };
    const actual = make(),
      expected = make();
    let order = -1;
    const observer = P.createPixelObserver({
      ...actual,
      order: () => order,
      signal: new AbortController().signal,
      limits: { roiPixels: 4096 },
    });
    observer.install();
    for (const target of [actual, expected]) {
      target.context.fillStyle = "#ffffff";
      target.context.fillRect(0, 0, 640, 800);
    }
    order = 0;
    text("M", 40, 80)(actual.context);
    text("M", 40, 80)(expected.context);
    const done = attempt(() => observer.finish());
    const a = nativeGet.call(actual.context, 0, 0, 640, 800).data;
    const b = nativeGet.call(expected.context, 0, 0, 640, 800).data;
    out.largeBackground = {
      ok: done.ok,
      message: done.message,
      native: same(a, b),
      own: own(actual.context),
      text: info(done.ok ? done.value : null, 1),
    };
  }

  out.retainedAtEnd = P.pixelObserverRetainedBytes();
  return out;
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
    logLevel: "silent",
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
  r = await page.evaluate(inPage);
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
test("P8 pixel observer refuses a GPU/default-mode context", () =>
  assert.equal(r.defaultMode, ERROR));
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
test("P8 native args/return preserved; wrappers own during install, removed after", () => {
  assert.deepEqual(r.maxWidth, {
    ok: true,
    native: true,
    returnedUndefined: true,
    installed: 12,
    own: 0,
  });
});
test("P8 native exception rethrown unchanged and evidence withheld", () => {
  assert.equal(r.exception.sameError, true);
  refused(r.exception);
  nativeKept(r.exception);
});
test("P8 foreign this still drawn natively, evidence withheld", () => {
  assert.equal(r.foreignThis.otherNative, true);
  refused(r.foreignThis);
  assert.equal(r.foreignThis.own, 0);
});
test("P8 drawing state identical to uninstrumented run", () => {
  assert.deepEqual(r.state, { ok: true, native: true, props: true, own: 0 });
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
test("P8 implicit current-path clip is refused, native kept", () => {
  refused(r.clipImplicit);
  nativeKept(r.clipImplicit);
});
test("P8 canvas-edge loss blocks verification", () => {
  assert.equal(r.canvasEdge.ok, true);
  assert.ok(r.canvasEdge.paint.canvasLoss > 0);
  assert.equal(r.canvasEdge.paint.verified, false);
});
test("P8 text on same-colour fill is occluded, not verified", () => {
  assert.ok(r.sameColorRect.paint.occludedSameColor > 0);
  assert.equal(r.sameColorRect.paint.verified, false);
});
test("P8 same-colour text overlap is shared ink, not erasure", () => {
  assert.equal(r.sameColorText.a.verified, true);
  assert.equal(r.sameColorText.b.verified, true);
  assert.equal(r.sameColorText.a.disturbedAt, null);
});
test("P8 intermediate erasure detected although final frame is indistinguishable", () => {
  assert.equal(r.erasure.ok, true);
  assert.equal(r.erasure.finalFrameIndistinguishable, true);
  assert.equal(r.erasure.first.disturbedAt, 1);
  assert.equal(r.erasure.first.verified, false);
  assert.equal(r.erasure.last.verified, true);
});
test("P8 lighter later ink disturbs earlier glyph", () => {
  assert.equal(r.grayOverBlack.first.disturbedAt, 1);
  assert.equal(r.grayOverBlack.first.verified, false);
});
for (const name of ["tamperOutside", "tamperInside", "tamperWrapper"])
  test(`P8 ${name} withholds evidence`, () => {
    refused(r[name]);
    assert.equal(r[name].own, 0);
  });
test("P8 grouped text call is observed but never per-glyph verified", () => {
  assert.equal(r.group.ok, true);
  assert.equal(r.group.paint.grouped, true);
  assert.equal(r.group.paint.codePoints, 2);
  assert.equal(r.group.paint.verified, false);
});
test("P8 abort keeps native drawing, withholds evidence, releases resources", () => {
  assert.deepEqual(r.abort, { ok: false, message: ERROR, native: true, own: 0, retained: 0 });
});
test("P8 observer is single-use", () =>
  assert.deepEqual(r.reuse, { second: false, finishAfterAbort: false, own: 0, retained: 0 }));
test("P8 evidence is branded, frozen, revocable", () => {
  assert.deepEqual(r.lifetime, {
    ok: true,
    again: false,
    frozen: true,
    forged: false,
    validBefore: true,
    validAfter: false,
    readAfter: false,
    retained: 0,
  });
});
for (const name of ["paints", "readBytes", "roiPixels", "deadline", "checkpoints"])
  test(`P8 ${name} exhaustion fails with limit, native kept`, () => {
    refused(r["limit_" + name], LIMIT);
    nativeKept(r["limit_" + name]);
  });
for (const name of ["raise", "negative", "fraction", "unknown", "nonObject"])
  test(`P8 invalid limits ${name} refused`, () => assert.equal(r["badLimits_" + name], ERROR));
for (const name of [
  "translucentBase",
  "unsupported_globalAlpha",
  "unsupported_composite",
  "unsupported_shadow",
  "unsupported_filter",
  "unsupported_gradient",
  "unsupported_translucentColor",
  "orderPreOperatorText",
  "orderRegression",
  "orderNonInteger",
])
  test(`P8 refuses ${name}, native kept`, () => {
    refused(r[name]);
    assert.equal(r[name].own, 0);
  });
test("P8 corner diagonal marker admitted by observed pixels; source order and cell box", () => {
  const m = r.markerCorner;
  assert.equal(m.ok, true);
  assert.equal(m.native, true);
  assert.equal(m.admitted, true);
  assert.deepEqual(m.orders, [-1, 0, 1, 2, 3, 4, 5, 6]);
  const [x0, y0, x1, y1] = m.glyphBox;
  assert.ok(x0 >= 62 && x1 <= 97 && y0 >= 12 && y1 <= 47, JSON.stringify(m.glyphBox));
  assert.deepEqual(m.malformed, [false, false, false, false, false, false]);
});
for (const name of [
  "markerOverrun",
  "markerGray",
  "markerBorderErased",
  "markerErased",
  "markerOverGlyph",
  "markerMissingBorder",
])
  test(`P8 marker refused: ${name}`, () => {
    assert.equal(r[name].ok, true);
    assert.equal(r[name].admitted, false);
  });
test("P8 nothing retained after all sessions", () => assert.equal(r.retainedAtEnd, 0));

test("P8 incorrect ROI hint cannot hide disconnected same-colour support", () => {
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
  assert.equal(v.first.disturbedAt, 1);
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
test("P8 large page background is observed with bounded tile area", () => {
  const v = r.largeBackground;
  assert.equal(v.ok, true);
  nativeKept(v);
  assert.equal(v.text.verified, true);
});
