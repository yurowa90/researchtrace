// Astra owner/streaming pretests. Synthetic arithmetic oracle, never authenticated evidence.
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluatePixelProvenance } from "../lib/trace/record-extract/pixel-provenance.ts";
import { createSparsePixelProvenance } from "../lib/trace/record-extract/sparse-pixel-provenance.ts";

const W = [255, 255, 255, 255],
  K = [0, 0, 0, 255],
  G = [128, 128, 128, 255],
  Z = [0, 0, 0, 0];
const limits = {
  readBytes: 1_000_000,
  peakBytes: 1_000_000,
  memberships: 100_000,
  originVisits: 100_000,
};
function fixture(steps, initialPixel = W) {
  const width = 5,
    height = 1;
  const frame = Array.from({ length: width }, () => initialPixel).flat();
  const initialRGBA = frame.slice(),
    manifest = [];
  const events = steps.map((step, paintId) => {
    const kind = step.kind ?? "text-fill";
    const source = {
      paintId,
      operatorOrder: paintId,
      callOrdinal: 0,
      kind,
      glyphOrdinal: kind.startsWith("text") ? paintId : null,
    };
    manifest.push(source);
    const support = step.support ?? [1, 3],
      clipped = step.clipped ?? support,
      beforeRGBA = frame.slice();
    for (const p of clipped) frame.splice(p * 4, 4, ...(step.color ?? K));
    return {
      source,
      support,
      clipped,
      beforeRGBA,
      afterRGBA: frame.slice(),
      opaqueOverwritePixels: step.overwrite ?? [],
      fullyClearedPixels: step.cleared ?? [],
      boundaryContact: false,
      outsidePage: "unknown",
    };
  });
  return { width, height, initialRGBA, initialPixel, manifest, events };
}
function packet(e) {
  return {
    source: e.source,
    support: [...e.support],
    clipped: [...e.clipped],
    opaqueOverwritePixels: [...e.opaqueOverwritePixels],
    fullyClearedPixels: [...e.fullyClearedPixels],
    boundaryContact: e.boundaryContact,
    outsidePage: e.outsidePage,
    tiles: e.support.map((p) => ({
      x: p,
      y: 0,
      width: 1,
      height: 1,
      beforeRGBA: new Uint8ClampedArray(e.beforeRGBA.slice(p * 4, p * 4 + 4)),
      afterRGBA: new Uint8ClampedArray(e.afterRGBA.slice(p * 4, p * 4 + 4)),
    })),
  };
}
const open = (f) =>
  createSparsePixelProvenance({
    width: f.width,
    height: f.height,
    initialPixel: f.initialPixel,
    manifest: f.manifest,
    limits,
  });
function compare(f) {
  const expected = evaluatePixelProvenance(f),
    stream = open(f);
  try {
    for (const e of f.events) stream.push(packet(e));
    const actual = stream.finish();
    assert.deepEqual(actual.paints, expected.paints);
    for (let p = 0; p < f.width * f.height; p++)
      assert.deepEqual(actual.currentOrigins(p), expected.currentOrigins(p));
  } finally {
    stream.dispose();
  }
}
const reject = (fn) => assert.throws(fn, /PDF_PIXEL_PROVENANCE_NOT_VERIFIED/);
test("sparse temporal results equal bounded full frame reference", () => {
  for (const steps of [
    [{}, {}],
    [{ kind: "geometry-fill" }, {}, {}],
    [{}, { kind: "geometry-fill", color: W, overwrite: [1, 3] }],
    [{ kind: "geometry-fill" }, { color: G }],
    [
      { kind: "geometry-fill" },
      { kind: "clear", color: Z, cleared: [1, 3] },
      { color: K, overwrite: [1, 3] },
    ],
    [{ support: [1, 3], clipped: [1] }],
  ])
    compare(fixture(steps));
});
test("transparent initial differs from explicitly approved white initial", () => {
  compare(fixture([{}], Z));
  const f = fixture([{}], Z),
    s = open(f),
    p = packet(f.events[0]);
  p.tiles[0].beforeRGBA.set(W);
  reject(() => s.push(p));
  s.dispose();
});
test("all support tiles source keys and byte continuity are mandatory", () => {
  const f = fixture([{}, {}]);
  for (const mutate of [
    (p) => p.tiles.pop(),
    (p) => {
      p.source = { ...p.source, callOrdinal: 1 };
    },
    (p) => {
      p.source = { ...p.source, glyphOrdinal: 99 };
    },
    (p) => {
      p.source = { ...p.source, kind: "text-stroke" };
    },
    (p) => p.tiles[0].beforeRGBA.set(K),
    (p) => p.tiles.push({ ...p.tiles[0] }),
  ]) {
    const s = open(f),
      p = packet(f.events[0]);
    mutate(p);
    reject(() => s.push(p));
    s.dispose();
  }
  const s = open(f);
  s.push(packet(f.events[0]));
  const p = packet(f.events[1]);
  p.tiles[0].beforeRGBA.set(W);
  reject(() => s.push(p));
  s.dispose();
});
test("push retains no caller buffers", () => {
  const f = fixture([{}, {}]),
    s = open(f),
    first = packet(f.events[0]);
  s.push(first);
  first.tiles[0].afterRGBA.fill(77);
  first.support.length = 0;
  s.push(packet(f.events[1]));
  assert.deepEqual(s.finish().paints, evaluatePixelProvenance(f).paints);
  s.dispose();
});
test("missing events repeated finish and disposed streams are refused", () => {
  const f = fixture([{}, {}]),
    incomplete = open(f);
  incomplete.push(packet(f.events[0]));
  reject(() => incomplete.finish());
  incomplete.dispose();
  const s = open(f);
  for (const e of f.events) s.push(packet(e));
  s.finish();
  reject(() => s.finish());
  s.dispose();
  reject(() => s.push(packet(f.events[0])));
});

// Additional independent API/spec proposal; no implementation-derived expectations.
const extraLimits = {
  readBytes: 64 * 2 ** 20,
  peakBytes: 64 * 2 ** 20,
  memberships: 100_000,
  originVisits: 100_000,
};
const LIMIT = /PDF_RASTER_LIMIT/;
const source = (id, kind = "text-fill") => ({
  paintId: id,
  operatorOrder: id,
  callOrdinal: 0,
  glyphOrdinal: kind.startsWith("text") ? id : null,
  kind,
});
const stream = (manifest, options = {}) =>
  createSparsePixelProvenance({
    width: options.width ?? 2,
    height: options.height ?? 1,
    initialPixel: options.initialPixel ?? W,
    manifest,
    limits: { ...extraLimits, ...options.limits },
  });
const tile = (x, before = W, after = K) => ({
  x,
  y: 0,
  width: 1,
  height: 1,
  beforeRGBA: new Uint8ClampedArray(before),
  afterRGBA: new Uint8ClampedArray(after),
});
function event(key, options = {}) {
  const support = options.support ?? [0];
  return {
    source: key,
    support,
    clipped: options.clipped ?? [...support],
    opaqueOverwritePixels: options.overwrite ?? [],
    fullyClearedPixels: options.cleared ?? [],
    boundaryContact: true,
    outsidePage: "unknown",
    tiles: options.tiles ?? support.map((p) => tile(p, options.before, options.after)),
  };
}
test("tile padding outside support cannot change", () => {
  const key = source(0),
    s = stream([key]);
  try {
    reject(() =>
      s.push(
        event(key, {
          tiles: [
            {
              x: 0,
              y: 0,
              width: 2,
              height: 1,
              beforeRGBA: new Uint8ClampedArray([...W, ...W]),
              afterRGBA: new Uint8ClampedArray([...K, ...K]),
            },
          ],
        }),
      ),
    );
  } finally {
    s.dispose();
  }
});
test("unchanged tile padding is accepted", () => {
  const key = source(0),
    s = stream([key]);
  try {
    s.push(
      event(key, {
        tiles: [
          {
            x: 0,
            y: 0,
            width: 2,
            height: 1,
            beforeRGBA: new Uint8ClampedArray([...W, ...W]),
            afterRGBA: new Uint8ClampedArray([...K, ...W]),
          },
        ],
      }),
    );
    const result = s.finish();
    assert.equal(result.paints[0].verified, true);
    assert.deepEqual(result.currentOrigins(1), []);
  } finally {
    s.dispose();
  }
});
test("invalid tile shape extent overlap and missing support are refused", () => {
  for (const mutate of [
    (e) => {
      e.tiles[0].x = -1;
    },
    (e) => {
      e.tiles[0].y = -1;
    },
    (e) => {
      e.tiles[0].x = 0.5;
    },
    (e) => {
      e.tiles[0].x = NaN;
    },
    (e) => {
      e.tiles[0].width = NaN;
    },
    (e) => {
      e.tiles[0].height = Infinity;
    },
    (e) => {
      e.tiles[0].width = 0;
    },
    (e) => {
      e.tiles[0].height = -1;
    },
    (e) => {
      e.tiles[0].x = 2;
    },
    (e) => {
      e.tiles[0].width = 3;
    },
    (e) => {
      e.tiles[0].beforeRGBA = new Uint8ClampedArray(3);
    },
    (e) => {
      e.tiles[0].afterRGBA = new Uint8ClampedArray(5);
    },
    (e) => {
      e.tiles.push(tile(0));
    },
    (e) => {
      e.tiles.length = 0;
    },
  ]) {
    const key = source(0),
      s = stream([key]);
    try {
      const e = event(key);
      mutate(e);
      reject(() => s.push(e));
    } finally {
      s.dispose();
    }
  }
});
test("empty support consumes its manifest event without inventing ink", () => {
  const a = source(0),
    b = source(1),
    s = stream([a, b]);
  try {
    s.push(event(a, { support: [], tiles: [] }));
    s.push(event(b));
    const r = s.finish();
    assert.equal(r.paints.length, 2);
    assert.equal(r.paints[0].verified, false);
    assert.deepEqual(r.currentOrigins(0), [1]);
    assert.deepEqual(r.currentOrigins(1), []);
  } finally {
    s.dispose();
  }
});
test("transparent initial is retained for first visits and continuity", () => {
  const a = source(0),
    b = source(1),
    c = source(2),
    s = stream([a, b, c], { initialPixel: Z });
  try {
    s.push(event(a, { before: Z }));
    s.push(event(b, { support: [1], before: Z }));
    s.push(event(c, { before: K, after: K }));
    const r = s.finish();
    assert.deepEqual(r.currentOrigins(0), [0, 2]);
    assert.deepEqual(r.currentOrigins(1), [1]);
  } finally {
    s.dispose();
  }
});
test("transparent initial cannot replace an updated pixel", () => {
  const a = source(0),
    b = source(1),
    s = stream([a, b], { initialPixel: Z });
  try {
    s.push(event(a, { before: Z }));
    reject(() => s.push(event(b, { before: Z })));
  } finally {
    s.dispose();
  }
});
test("one pixel before and after costs exactly eight read bytes", () => {
  const key = source(0),
    allowed = stream([key], { limits: { readBytes: 8 } });
  try {
    allowed.push(event(key));
    assert.equal(allowed.finish().paints.length, 1);
  } finally {
    allowed.dispose();
  }
  assert.throws(() => {
    let denied;
    try {
      denied = stream([key], { limits: { readBytes: 7 } });
      denied.push(event(key));
      denied.finish();
    } finally {
      denied?.dispose();
    }
  }, LIMIT);
});
test("origin visit limit counts only actual prior origins on those pixels", () => {
  const a = source(0),
    b = source(1);
  for (const cap of [0, 2]) {
    const s = stream([a, b], { limits: { originVisits: cap } });
    try {
      s.push(event(a, { support: [0, 1] }));
      const next = event(b, { support: [0, 1], before: K, after: K });
      if (cap === 0) assert.throws(() => s.push(next), LIMIT);
      else {
        s.push(next);
        const r = s.finish();
        assert.deepEqual(r.currentOrigins(0), [0, 1]);
        assert.deepEqual(r.currentOrigins(1), [0, 1]);
      }
    } finally {
      s.dispose();
    }
  }
});
test("peakBytes one cannot hold a nonempty observation", () => {
  const key = source(0);
  assert.throws(() => {
    let s;
    try {
      s = stream([key], { limits: { peakBytes: 1 } });
      s.push(event(key));
      s.finish();
    } finally {
      s?.dispose();
    }
  }, LIMIT);
});
test("dispose invalidates existing result accessors", () => {
  const key = source(0),
    s = stream([key]);
  s.push(event(key));
  const r = s.finish();
  assert.equal(r.paints.length, 1);
  s.dispose();
  reject(() => r.paints);
  reject(() => r.currentOrigins(0));
});
test("failed push poisons subsequent push and finish", () => {
  const a = source(0),
    b = source(1),
    s = stream([a, b]);
  try {
    s.push(event(a));
    const invalid = event(b, { before: K, after: K });
    invalid.tiles.length = 0;
    reject(() => s.push(invalid));
    reject(() => s.push(event(b, { before: K, after: K })));
    reject(() => s.finish());
  } finally {
    s.dispose();
  }
});
test("input memberships accumulate separately from live origins", () => {
  const a = source(0),
    b = source(1);
  for (const cap of [2, 4]) {
    const s = stream([a, b], { limits: { memberships: cap } });
    try {
      s.push(event(a));
      const next = event(b, { before: K, after: K });
      if (cap === 2) assert.throws(() => s.push(next), LIMIT);
      else {
        s.push(next);
        assert.deepEqual(s.finish().currentOrigins(0), [0, 1]);
      }
    } finally {
      s.dispose();
    }
  }
});
test("coverage sidebands consume input membership budget", () => {
  for (const kind of ["text-fill", "clear"])
    for (const cap of [2, 3]) {
      const key = source(0, kind),
        options = kind === "clear" ? { after: Z, cleared: [0] } : { overwrite: [0] },
        s = stream([key], { limits: { memberships: cap } });
      try {
        if (cap === 2) assert.throws(() => s.push(event(key, options)), LIMIT);
        else {
          s.push(event(key, options));
          assert.equal(s.finish().paints.length, 1);
        }
      } finally {
        s.dispose();
      }
    }
});
test("3000 sparse events do not inherit full frame reference limits", () => {
  const count = 3000,
    manifest = Array.from({ length: count }, (_, i) => source(i)),
    s = stream(manifest, {
      width: count,
      limits: {
        readBytes: count * 8,
        memberships: count * 2,
        originVisits: 0,
        peakBytes: 64 * 2 ** 20,
      },
    });
  try {
    for (let i = 0; i < count; i++) s.push(event(manifest[i], { support: [i] }));
    const r = s.finish();
    assert.equal(r.paints.length, count);
    assert.ok(r.paints.every((p) => p.verified));
    assert.deepEqual(r.currentOrigins(0), [0]);
    assert.deepEqual(r.currentOrigins(count - 1), [count - 1]);
  } finally {
    s.dispose();
  }
});
test("copied text source cannot become clear through a second kind getter read", () => {
  const key = source(0),
    s = stream([key], { width: 1 });
  let reads = 0;
  const changing = { ...key };
  Object.defineProperty(changing, "kind", {
    enumerable: true,
    get() {
      return ++reads === 1 ? "text-fill" : "clear";
    },
  });
  try {
    reject(() => s.push(event(changing, { after: Z, cleared: [0] })));
  } finally {
    s.dispose();
  }
});
test("membership accounting cannot trust length then custom iteration", () => {
  const width = 8,
    key = source(0, "clear"),
    s = stream([key], { width, limits: { memberships: 3, originVisits: 0 } });
  const expanding = () => {
    const list = [0];
    Object.defineProperty(list, Symbol.iterator, {
      value: function* () {
        for (let p = 0; p < width; p++) yield p;
      },
    });
    return list;
  };
  try {
    const e = event(key, {
      tiles: [
        {
          x: 0,
          y: 0,
          width,
          height: 1,
          beforeRGBA: new Uint8ClampedArray(width * 4).fill(255),
          afterRGBA: new Uint8ClampedArray(width * 4),
        },
      ],
    });
    e.support = expanding();
    e.clipped = expanding();
    e.fullyClearedPixels = expanding();
    assert.throws(() => s.push(e), /PDF_(?:PIXEL_PROVENANCE_NOT_VERIFIED|RASTER_LIMIT)/);
  } finally {
    s.dispose();
  }
});

// Astra bridge pretests: a final full-domain comparison catches paint omitted by both passes.
test("sparse final-frame comparison covers unchanged pixels and every RGBA channel", () => {
  const f = fixture([{}]);
  for (const offset of [0, 1, 2, 3, 19]) {
    const stream = open(f);
    for (const e of f.events) stream.push(packet(e));
    const frame = f.events.at(-1).afterRGBA.slice();
    frame[offset] ^= 1;
    reject(() => stream.finish({ finalRGBA: frame }));
    reject(() => stream.finish());
    stream.dispose();
  }
});
test("sparse final frame matches reconstruction and is revoked on dispose", () => {
  const f = fixture([{}, { kind: "clear", color: Z, cleared: [1, 3] }]);
  const stream = open(f);
  for (const e of f.events) stream.push(packet(e));
  const frame = f.events.at(-1).afterRGBA.slice();
  const result = stream.finish({ finalRGBA: frame });
  assert.equal(result.finalFrameVerified, true);
  assert.equal(result.stats.readBytes, f.events.length * 2 * 8 + frame.length);
  frame[0] ^= 1;
  assert.equal(result.finalFrameVerified, true);
  stream.dispose();
  reject(() => result.finalFrameVerified);
});
test("sparse arithmetic-only finish does not claim final frame verification", () => {
  const f = fixture([]),
    stream = open(f);
  const result = stream.finish();
  assert.equal(result.finalFrameVerified, false);
  stream.dispose();
});
test("sparse final frame rejects incorrect lengths and invalid bytes", () => {
  const f = fixture([]);
  for (const frame of [
    [],
    [...f.initialRGBA, 0],
    f.initialRGBA.map((v, i) => (i === 2 ? 256 : v)),
  ]) {
    const stream = open(f);
    reject(() => stream.finish({ finalRGBA: frame }));
    stream.dispose();
  }
});
test("sparse final frame charges full-domain read before accepting evidence", () => {
  const f = fixture([]);
  const stream = createSparsePixelProvenance({ ...f, limits: { ...limits, readBytes: 19 } });
  assert.throws(() => stream.finish({ finalRGBA: f.initialRGBA }), /PDF_RASTER_LIMIT/);
  stream.dispose();
});
test("sparse final frame counts borrowed frame in peak and snapshots accessor once", () => {
  const f = fixture([]);
  const limited = createSparsePixelProvenance({ ...f, limits: { ...limits, peakBytes: 23 } });
  assert.throws(() => limited.finish({ finalRGBA: f.initialRGBA }), /PDF_RASTER_LIMIT/);
  limited.dispose();
  const stream = open(f);
  let reads = 0;
  const result = stream.finish({
    get finalRGBA() {
      reads++;
      return f.initialRGBA;
    },
  });
  assert.equal(reads, 1);
  assert.equal(result.finalFrameVerified, true);
  assert.equal(result.stats.peakBytes, 24);
  stream.dispose();
});
test("sparse final frame cannot resurrect a stream disposed by a byte getter", () => {
  const f = fixture([]),
    stream = open(f);
  const frame = { length: 20 };
  for (let i = 0; i < 20; i++)
    Object.defineProperty(frame, i, {
      get() {
        if (i === 0) stream.dispose();
        return f.initialRGBA[i];
      },
    });
  reject(() => stream.finish({ finalRGBA: frame }));
  reject(() => stream.finish());
});
test("sparse final frame rejects disposal from input and length accessors", () => {
  for (const stage of ["input", "length"]) {
    const f = fixture([]),
      stream = open(f);
    const frame = new Proxy(f.initialRGBA, {
      get(target, key) {
        if (stage === "length" && key === "length") stream.dispose();
        return Reflect.get(target, key);
      },
    });
    reject(() =>
      stream.finish({
        get finalRGBA() {
          if (stage === "input") stream.dispose();
          return frame;
        },
      }),
    );
    reject(() => stream.finish());
  }
});
test("sparse final-frame accessors cannot reenter finish and retain a result", () => {
  const f = fixture([]),
    stream = open(f);
  let nested;
  reject(() =>
    stream.finish({
      get finalRGBA() {
        nested = stream.finish();
        return f.initialRGBA;
      },
    }),
  );
  if (nested) reject(() => nested.finalFrameVerified);
  reject(() => stream.finish());
  stream.dispose();
});
test("image sources remain nontext origins in sparse and reference provenance", () => {
  compare(fixture([{ kind: "image" }, { color: K }]));
  compare(fixture([{}, { kind: "image", color: W, overwrite: [1, 3] }]));
});
