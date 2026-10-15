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
import { createGlyphInkDocument } from "../../../lib/trace/record-extract/glyph-ink-observer.ts";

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
};
const viewport = { width: 100, height: 100, transform: [1, 0, 0, -1, 0, 100] };
const ERROR = /PDF_GLYPH_INK_NOT_VERIFIED/;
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
async function observe(rows, drive) {
  const doc = createGlyphInkDocument(document);
  try {
    return await doc.observePage({
      supportedClips: "rectangular-end-path",
      supportedGraphics: "line-stroke-and-white-fill",
      operators: { fnArray: rows.map((r) => r[0]), argsArray: rows.map((r) => r[1]) },
      viewport,
      OPS,
      signal: new AbortController().signal,
      resolveFont() {
        throw new Error("unused");
      },
      getTextPaints: () => [],
      render: ({ context, operationsFilter }) => ({
        promise: Promise.resolve().then(() => {
          drive(context, operationsFilter);
          context.restore(); // pinned endDrawing balances beginDrawing save
        }),
        cancel() {},
      }),
    });
  } finally {
    doc.dispose();
  }
}
const diagonals = (r) => r.graphics.structure.hazards.filter((h) => h.reason === "diagonal_stroke");
const proofs = (r) => r.graphics.structure.paints.map((p) => [p.order, p.proof]);
const PAGE_DIAGONAL = { bbox: [0, 0, 1, 1], reason: "diagonal_stroke", order: 0 };

test("H00 unchanged empty observer entry accepts the controlled adapter", async () => {
  const r = await observe([], (c) => begin(c));
  assert.deepEqual(r.glyphs, []);
});

test("G01 observed round diagonal localizes to its device capsule", async () => {
  const r = await observe([line(10, 10, 20, 20)], (c, f) => {
    begin(c);
    strokeAt(c, f, 0, [10, 10, 20, 20]);
  });
  const [h] = diagonals(r);
  assert.deepEqual(
    [h.order, h.capsule, h.pixels],
    [0, { p: [10, 90], q: [20, 80], r: 1 }, [8, 78, 21, 91]],
  );
});

for (const [name, opts] of [["square cap", { cap: "square" }]])
  test(`G-keep ${name}: honest unsupported shape keeps PAGE`, async () => {
    const r = await observe([line(10, 10, 20, 20)], (c, f) => {
      begin(c);
      strokeAt(c, f, 0, [10, 10, 20, 20], opts);
    });
    assert.deepEqual(diagonals(r), [PAGE_DIAGONAL]);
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
      c.drawImage(document.createElement("canvas"), 0, 0);
      strokeAt(c, f, 0, [10, 10, 20, 20]);
    },
  ],
])
  test(`G-reject ${name}`, async () => {
    await assert.rejects(observe([line(10, 10, 20, 20)], drive), ERROR);
  });

test("F white fill disjoint from all earlier ink is a pixel no-op", async () => {
  const r = await observe([line(10, 10, 20, 20), rect(40, 40, 50, 50)], (c, f) => {
    begin(c);
    strokeAt(c, f, 0, [10, 10, 20, 20]);
    fillAt(c, f, 1, [40, 40, 50, 50]);
  });
  assert.deepEqual(proofs(r), [[1, "white-noop"]]);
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
  test(`F-keep ${name}: paint stays without proof`, async () => {
    const r = await observe(rows, drive);
    assert.ok(proofs(r).every(([, proof]) => proof === undefined));
  });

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
  test(`F-reject ${name}`, async () => {
    await assert.rejects(
      observe([rect(40, 40, 50, 50)], (c, f) => {
        begin(c);
        setup(c);
        fillAt(c, f, 0, [40, 40, 50, 50]);
      }),
      ERROR,
    );
  });

test("G2 single-segment axis rule exposes observed device region and style", async () => {
  const r = await observe([line(10, 30, 90, 30)], (c, f) => {
    begin(c);
    strokeAt(c, f, 0, [10, 30, 90, 30], { width: 1 });
  });
  assert.deepEqual(r.graphics.strokes, [
    {
      order: 0,
      region: { p: [10, 70], q: [90, 70], r: 0.5 },
      strokeStyle: "#000000",
    },
  ]);
});

test("G1 localized diagonal is exposed only through its frozen observer record", async () => {
  const r = await observe([line(10, 10, 20, 20)], (c, f) => {
    begin(c);
    strokeAt(c, f, 0, [10, 10, 20, 20], { width: 1 });
  });
  const value = r.graphics.diagonal(0);
  assert.deepEqual(value, { region: { p: [10, 90], q: [20, 80], r: 0.5 }, strokeStyle: "#000000" });
  assert.equal(r.graphics.diagonal(1), null);
  assert.ok(Object.isFrozen(value));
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
