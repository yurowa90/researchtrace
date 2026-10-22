// Public independent Opus pretest matrix; browser assertion shim only.
const cases = [];
const test = (name, run) => cases.push({ name, run });
const fail = (message) => {
  throw new Error(message);
};
const assert = {
  equal(a, b) {
    if (a !== b) fail(`expected ${String(b)}, got ${String(a)}`);
  },
  deepEqual(a, b) {
    if (JSON.stringify(a) !== JSON.stringify(b))
      fail(`expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
  },
  ok(value) {
    if (!value) fail("expected truthy");
  },
  async rejects(promise, pattern) {
    try {
      await promise;
    } catch (error) {
      if (!pattern.test(String(error?.message)))
        fail(`unexpected rejection: ${String(error?.message)}`);
      return;
    }
    fail("expected rejection");
  },
};
// TEST ONLY (browser): hand-driven adapter imitating pinned PDF.js 6.3.289 call shapes.
import { createTwoPassPixelBridge } from "../../../lib/trace/record-extract/two-pass-pixel-bridge.ts";

const OPS = {
  dependency: 1,
  save: 2,
  restore: 3,
  transform: 4,
  constructPath: 12,
  stroke: 20,
  closeStroke: 21,
  fill: 22,
  eoFill: 23,
  fillStroke: 24,
  endPath: 28,
  clip: 29,
  eoClip: 30,
  setGState: 31,
  setLineWidth: 40,
  setLineCap: 41,
  setLineJoin: 42,
  setMiterLimit: 43,
  setDash: 44,
};
const viewport = { width: 100, height: 100, transform: [1, 0, 0, -1, 0, 100] };
const ERROR = /^PDF_TWO_PASS_PIXELS_NOT_VERIFIED$/;
const line = (x0, y0, x1, y1) => [
  OPS.constructPath,
  [
    OPS.stroke,
    [[0, x0, y0, 1, x1, y1]],
    [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)],
  ],
];
const rect = (x0, y0, x1, y1) => [
  OPS.constructPath,
  [OPS.fill, [[0, x0, y0, 1, x1, y0, 1, x1, y1, 1, x0, y1, 4]], [x0, y0, x1, y1]],
];

function begin(ctx, background = "#ffffff") {
  // Pinned beginDrawing initializes the bitmap before saving/resetting state.
  const prior = ctx.fillStyle;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.fillStyle = prior;
  ctx.save();
  ctx.transform(...viewport.transform);
}
function strokeAt(ctx, filter, order, pts, { width = 2, cap = "round", path } = {}) {
  filter(order);
  const p = path ?? new Path2D();
  if (!path) {
    p.moveTo(pts[0], pts[1]);
    p.lineTo(pts[2], pts[3]);
  }
  ctx.lineWidth = width;
  ctx.lineCap = cap;
  ctx.strokeStyle = "#000000";
  ctx.stroke(p);
  return p;
}
function fillAt(ctx, filter, order, [x0, y0, x1, y1], style = "#ffffff") {
  filter(order);
  const p = new Path2D();
  p.moveTo(x0, y0);
  p.lineTo(x1, y0);
  p.lineTo(x1, y1);
  p.lineTo(x0, y1);
  p.closePath();
  ctx.fillStyle = style;
  ctx.fill(p);
}
async function observe(rows, drive, penOverrides = {}) {
  const expanded = [],
    orders = [];
  for (let i = 0; i < rows.length; i++) {
    const prefix = [];
    if (rows[i][1][0] === OPS.stroke) {
      const pen = { width: 2, cap: "round", ...penOverrides[i] };
      prefix.push(
        [OPS.setLineWidth, [pen.width]],
        [OPS.setLineCap, [["butt", "round", "square"].indexOf(pen.cap)]],
        [OPS.setLineJoin, [0]],
        [OPS.setMiterLimit, [10]],
        [OPS.setDash, [[], 0]],
      );
    }
    orders.push({ start: expanded.length, prefix });
    expanded.push(...prefix, rows[i]);
  }
  const replay = (c, f) =>
    drive(c, (order) => {
      const { start, prefix } = orders[order];
      for (let j = 0; j < prefix.length; j++) {
        const [op, args] = prefix[j];
        f(start + j);
        if (op === OPS.setLineWidth) c.lineWidth = args[0];
        else if (op === OPS.setLineCap) c.lineCap = ["butt", "round", "square"][args[0]];
        else if (op === OPS.setLineJoin) c.lineJoin = "miter";
        else if (op === OPS.setMiterLimit) c.miterLimit = args[0];
        else {
          c.setLineDash(args[0]);
          c.lineDashOffset = args[1];
        }
      }
      f(start + prefix.length);
    });
  const doc = createTwoPassPixelBridge(document),
    frames = [],
    sourceOrder = [];
  let driverError;
  try {
    const r = await doc.observePage({
      supportedPaints: "fill-and-stroke",
      supportedClips: "rectangular-end-path",
      supportedGeometry: "source-paths",
      operators: { fnArray: expanded.map((r) => r[0]), argsArray: expanded.map((r) => r[1]) },
      viewport,
      OPS,
      signal: new AbortController().signal,
      resolveFont() {
        throw Error("UNEXPECTED_FONT_REQUEST");
      },
      getTextPaints: () => [],
      render: ({ context, operationsFilter }) => ({
        promise: Promise.resolve()
          .then(() => {
            replay(context, (index) => {
              sourceOrder.push(index);
              return operationsFilter(index);
            });
            context.restore();
            frames.push(new Uint8ClampedArray(context.getImageData(0, 0, 100, 100).data));
          })
          .catch((error) => {
            driverError = error;
            throw error;
          }),
        cancel() {},
      }),
    });
    const baseline = document.createElement("canvas");
    baseline.width = baseline.height = 100;
    let baselineEqual = false;
    try {
      const c = baseline.getContext("2d", { willReadFrequently: true });
      replay(c, () => {});
      c.restore();
      const expected = c.getImageData(0, 0, 100, 100).data;
      baselineEqual =
        frames.length === 2 &&
        frames.every((f) => f.length === expected.length && f.every((v, i) => v === expected[i]));
    } finally {
      baseline.width = baseline.height = 0;
    }
    assert.equal(baselineEqual, true);
    assert.deepEqual(sourceOrder, [...expanded.keys(), ...expanded.keys()]);
    assert.equal(r.pixels.passes, 2);
    assert.equal(r.pixels.finalFrameVerified, true);
    const snapshot = {
      glyphs: r.glyphs,
      geometryFrozen:
        Object.isFrozen(r.pixels.geometry()) &&
        r.pixels
          .geometry()
          .every(
            (g) =>
              Object.isFrozen(g) &&
              Object.isFrozen(g.segments) &&
              g.segments.every(Object.isFrozen) &&
              Object.isFrozen(g.pen),
          ),
      geometry: r.pixels.geometry(),
      effects: r.pixels.paintEffects(),
      assessments: r.pixels.assessments,
      baselineEqual,
      expectedOrders: orders.map((o) => o.start + o.prefix.length),
    };
    // Copy guarded evidence while the original observation is alive.
    return JSON.parse(JSON.stringify(snapshot));
  } catch (error) {
    if (driverError && !/^PDF_[A-Z_]+$/.test(String(driverError.message)))
      throw Error("NATIVE_DRIVER_FAILURE: " + String(driverError.message));
    throw error;
  } finally {
    doc.dispose();
  }
}
const stroke = (r) => {
  assert.equal(r.geometry.length, 1);
  const g = r.geometry[0];
  assert.equal(g.operatorOrder, r.expectedOrders[0]);
  assert.equal(g.callOrdinal, 0);
  assert.ok(r.effects.find((e) => e.paintId === g.paintId).changedPixels > 0);
  assert.ok(r.assessments.find((a) => a.paintId === g.paintId).clipLoss === 0);
  return g;
};

test("H00 unchanged empty observer entry accepts the controlled adapter", async () => {
  const r = await observe([], (c) => begin(c));
  assert.deepEqual(r.glyphs, []);
});

test("G01 round diagonal retains exact source/native geometry and full RGBA", async () => {
  const r = await observe([line(10, 10, 20, 20)], (c, f) => {
    begin(c);
    strokeAt(c, f, 0, [10, 10, 20, 20]);
  });
  const g = stroke(r);
  assert.deepEqual(g.segments, [{ segmentOrdinal: 0, x0: 0.1, y0: 0.9, x1: 0.2, y1: 0.8 }]);
  assert.equal(g.pen.sourceLineWidth, 2);
  assert.equal(g.pen.nativeLineWidth, 2);
  assert.equal(g.pen.lineCap, "round");
  assert.deepEqual(g.pen.sourceTransform, g.pen.nativeTransform);
});
test("G-keep square cap: observer geometry is distinct from reader allowance", async () => {
  const r = await observe(
    [line(10, 10, 20, 20)],
    (c, f) => {
      begin(c);
      strokeAt(c, f, 0, [10, 10, 20, 20], { cap: "square" });
    },
    { 0: { cap: "square" } },
  );
  assert.equal(stroke(r).pen.lineCap, "square");
  assert.equal(r.geometryFrozen, true);
});

for (const [name, drive] of [
  [
    "endpoint moved",
    (c, f) => {
      begin(c);
      strokeAt(c, f, 0, [10, 10, 20, 21]);
    },
  ],
  [
    "stroke missing",
    (c, f) => {
      begin(c);
      f(0);
    },
  ],
  [
    "stroke twice",
    (c, f) => {
      begin(c);
      c.stroke(strokeAt(c, f, 0, [10, 10, 20, 20]));
    },
  ],
  [
    "fill substituted",
    (c, f) => {
      begin(c);
      f(0);
      const p = new Path2D();
      p.moveTo(10, 10);
      p.lineTo(20, 20);
      c.fill(p);
    },
  ],
  [
    "path from earlier order",
    (c, f) => {
      begin(c);
      const p = new Path2D();
      p.moveTo(10, 10);
      p.lineTo(20, 20);
      strokeAt(c, f, 0, null, { path: p });
    },
  ],
  [
    "inverse-scale addPath",
    (c, f) => {
      begin(c);
      f(0);
      const s = new Path2D();
      s.moveTo(10, 10);
      s.lineTo(20, 20);
      const p = new Path2D();
      p.addPath(s, new DOMMatrix([0.5, 0, 0, 1, 0, 0]));
      c.stroke(p);
    },
  ],
  [
    "default path",
    (c, f) => {
      begin(c);
      f(0);
      c.beginPath();
      c.moveTo(10, 10);
      c.lineTo(20, 20);
      c.stroke();
    },
  ],
  [
    "copy composite",
    (c, f) => {
      begin(c);
      c.globalCompositeOperation = "copy";
      strokeAt(c, f, 0, [10, 10, 20, 20]);
    },
  ],
  [
    "mid-render fillRect",
    (c, f) => {
      begin(c);
      f(0);
      c.fillRect(0, 0, 1, 1);
    },
  ],
  [
    "clearRect",
    (c, f) => {
      begin(c);
      c.clearRect(0, 0, 1, 1);
      strokeAt(c, f, 0, [10, 10, 20, 20]);
    },
  ],
  [
    "same-size canvas reset",
    (c, f) => {
      begin(c);
      c.canvas.width = c.canvas.width;
      strokeAt(c, f, 0, [10, 10, 20, 20]);
    },
  ],
  [
    "drawImage",
    (c, f) => {
      begin(c);
      const source = document.createElement("canvas");
      source.width = source.height = 1;
      try {
        c.drawImage(source, 0, 0);
      } finally {
        source.width = source.height = 0;
      }
      strokeAt(c, f, 0, [10, 10, 20, 20]);
    },
  ],
])
  test(`G-reject ${name}`, async () => {
    // Same source/pen sequence succeeds before introducing this single fault.
    stroke(
      await observe([line(10, 10, 20, 20)], (c, f) => {
        begin(c);
        strokeAt(c, f, 0, [10, 10, 20, 20]);
      }),
    );
    await assert.rejects(observe([line(10, 10, 20, 20)], drive), ERROR);
  });

test("F white fill disjoint from all earlier ink is a pixel no-op", async () => {
  const r = await observe([line(10, 10, 20, 20), rect(40, 40, 50, 50)], (c, f) => {
    begin(c);
    strokeAt(c, f, 0, [10, 10, 20, 20]);
    fillAt(c, f, 1, [40, 40, 50, 50]);
  });
  const fill = r.effects.find((e) => e.paintId === 1);
  assert.equal(fill.changedPixels, 0);
  assert.equal(fill.intersectsEarlierTextSupport, false);
  assert.deepEqual(r.glyphs, []);
});

for (const [name, rows, drive] of [
  [
    "over earlier diagonal",
    [line(10, 10, 20, 20), rect(15, 15, 25, 25)],
    (c, f) => {
      begin(c);
      strokeAt(c, f, 0, [10, 10, 20, 20]);
      fillAt(c, f, 1, [15, 15, 25, 25]);
    },
  ],
  [
    "erases rule outside any B",
    [line(0, 30, 100, 30), rect(40, 25, 50, 35)],
    (c, f) => {
      begin(c);
      strokeAt(c, f, 0, [0, 30, 100, 30], { width: 1 });
      fillAt(c, f, 1, [40, 25, 50, 35]);
    },
  ],
  [
    "near-white",
    [rect(40, 40, 50, 50)],
    (c, f) => {
      begin(c);
      fillAt(c, f, 0, [40, 40, 50, 50], "#fefefe");
    },
  ],
  [
    "transparent background",
    [rect(40, 40, 50, 50)],
    (c, f) => {
      begin(c, "rgba(0, 0, 0, 0)");
      fillAt(c, f, 0, [40, 40, 50, 50]);
    },
  ],
])
  test(
    name === "transparent background"
      ? "F-reject transparent initial bitmap: bridge requires opaque white"
      : `F-observe ${name}: changed paint is not a white no-op`,
    async () => {
      if (name === "transparent background") {
        await assert.rejects(observe(rows, drive), ERROR);
        return;
      }
      const r = await observe(
        rows,
        drive,
        name === "erases rule outside any B" ? { 0: { width: 1 } } : {},
      );
      const fill = r.effects.at(-1);
      assert.ok(fill.changedPixels > 0);
      assert.equal(r.assessments.at(-1).verified, false);
      assert.deepEqual(r.glyphs, []);
    },
  );

for (const [name, setup] of [
  [
    "difference composite",
    (c) => {
      c.globalCompositeOperation = "difference";
    },
  ],
  [
    "shadow",
    (c) => {
      c.shadowColor = "#000000";
      c.shadowOffsetX = 3;
    },
  ],
])
  test(`F-observe ${name}: native effects do not grant white-noop authority`, async () => {
    const control = await observe([rect(40, 40, 50, 50)], (c, f) => {
      begin(c);
      fillAt(c, f, 0, [40, 40, 50, 50]);
    });
    assert.equal(control.effects[0].changedPixels, 0);
    const r = await observe([rect(40, 40, 50, 50)], (c, f) => {
      begin(c);
      setup(c);
      fillAt(c, f, 0, [40, 40, 50, 50]);
    });
    assert.ok(r.effects[0].changedPixels > 0);
    assert.equal(r.assessments[0].verified, false);
    assert.deepEqual(r.glyphs, []);
  });

test("G2 axis rule exposes exact owned geometry and pen", async () => {
  const r = await observe(
    [line(10, 30, 90, 30)],
    (c, f) => {
      begin(c);
      strokeAt(c, f, 0, [10, 30, 90, 30], { width: 1 });
    },
    { 0: { width: 1 } },
  );
  const g = stroke(r);
  assert.deepEqual(g.segments, [{ segmentOrdinal: 0, x0: 0.1, y0: 0.7, x1: 0.9, y1: 0.7 }]);
  assert.equal(g.pen.sourceLineWidth, 1);
  assert.equal(g.pen.nativeLineWidth, 1);
  assert.deepEqual(g.pen.sourceTransform, g.pen.nativeTransform);
});
test("G1 exact frozen diagonal geometry; reader authority untested", async () => {
  const r = await observe(
    [line(10, 10, 20, 20)],
    (c, f) => {
      begin(c);
      strokeAt(c, f, 0, [10, 10, 20, 20], { width: 1 });
    },
    { 0: { width: 1 } },
  );
  const g = stroke(r);
  assert.deepEqual(g.segments, [{ segmentOrdinal: 0, x0: 0.1, y0: 0.9, x1: 0.2, y1: 0.8 }]);
  assert.equal(g.pen.sourceLineWidth, 1);
  assert.equal(g.pen.nativeLineWidth, 1);
  assert.deepEqual(g.pen.sourceTransform, g.pen.nativeTransform);
  assert.equal(g.pen.lineCap, "round");
  assert.equal(r.geometryFrozen, true);
});

export async function runPretests() {
  const results = [];
  for (const { name, run } of cases) {
    try {
      await run();
      results.push({ name, pass: true });
    } catch (error) {
      results.push({ name, pass: false, error: String(error?.message) });
    }
  }
  return results;
}
