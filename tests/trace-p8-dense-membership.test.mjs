import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import ts from "typescript";

const id = resolve("lib/trace/record-extract/sparse-pixel-provenance.ts");
const original = await readFile(id, "utf8");
const factory = await import("../scripts/p8-dense-membership-candidate.mjs").catch((e) => {
  if (e.code !== "ERR_MODULE_NOT_FOUND") throw e;
  return {};
});
const transform = factory.denseMembershipCandidate;
const plugin = transform?.({ root: process.cwd(), enabled: true, packedHistory: true });
plugin?.configResolved({ server: { hmr: false } });
const candidate = plugin?.transform(original, id)?.code ?? original;
async function compile(source) {
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return (await import("data:text/javascript;base64," + Buffer.from(code).toString("base64")))
    .createSparsePixelProvenance;
}
const baseline = await compile(original),
  compact = await compile(candidate);
const source = {
  paintId: 0,
  operatorOrder: 0,
  callOrdinal: 0,
  glyphOrdinal: null,
  kind: "geometry-fill",
};
const limit = /PDF_RASTER_LIMIT/,
  invalid = /PDF_PIXEL_PROVENANCE_NOT_VERIFIED/;
const seq = (n) => Array.from({ length: n }, (_, i) => i);
function exercise(
  make,
  {
    width = 500000,
    n = 241820,
    peakBytes = 832699,
    edit = () => {},
    limits = {},
    kind = source.kind,
  } = {},
) {
  const src = { ...source, kind };
  const p = make({
    width,
    height: 1,
    initialPixel: [0, 0, 0, 0],
    manifest: [src],
    limits: { peakBytes, readBytes: width * 8, memberships: 2 * n, originVisits: n, ...limits },
  });
  const packet = {
    source: src,
    boundaryContact: false,
    outsidePage: "unknown",
    support: seq(n),
    clipped: seq(n),
    tiles: [
      {
        x: 0,
        y: 0,
        width,
        height: 1,
        beforeRGBA: new Uint8Array(width * 4),
        afterRGBA: new Uint8Array(width * 4),
      },
    ],
  };
  edit(packet);
  p.push(packet);
  const r = p.finish();
  return {
    stats: r.stats,
    paints: r.paints,
    first: r.currentOrigins(0),
    last: r.currentOrigins(n - 1),
  };
}
test("baseline rejects the observed list size within remaining bytes", () => {
  let read = 0;
  assert.throws(
    () =>
      exercise(baseline, {
        edit(p) {
          Object.defineProperty(p.support, 0, {
            get() {
              read++;
              return 0;
            },
          });
        },
      }),
    limit,
  );
  assert.equal(read, 0);
});
test("dense unchanged geometry fits with the same remaining bytes and accounting", () => {
  const a = exercise(compact),
    b = exercise(baseline, { peakBytes: 8_000_000 });
  assert.ok(a.stats.peakBytes <= 832699);
  assert.deepEqual({ ...a, stats: { ...a.stats, peakBytes: b.stats.peakBytes } }, b);
});
test("one byte below peak, membership, visit, read bounds still refuse", () => {
  const opts = { width: 10001, n: 9000 };
  const { stats } = exercise(compact, opts);
  for (const k of ["peakBytes", "readBytes", "originVisits", "memberships"]) {
    assert.throws(() => exercise(compact, { ...opts, limits: { [k]: stats[k] - 1 } }), limit);
  }
  assert.deepEqual(exercise(compact, { ...opts, peakBytes: stats.peakBytes }).stats, stats);
});
test("dense lists validate before conversion and reject changed padding", () => {
  for (const edit of [
    (p) => (p.support[4000] = 3999),
    (p) => (p.support[4000] = 3998),
    (p) => (p.support[8999] = 10001),
    (p) => (p.support[2] = 2.5),
    (p) => (p.clipped[8999] = 9001),
    (p) => (p.tiles[0].afterRGBA[40000] = 1),
  ]) {
    assert.throws(() => exercise(compact, { width: 10001, n: 9000, edit }), invalid);
  }
});
test("snapshot resists caller mutation and reads each membership once", () => {
  let reads = 0;
  const a = exercise(compact, {
    width: 10001,
    n: 9000,
    edit(p) {
      const data = p.support;
      p.support = new Proxy(data, {
        get(t, k) {
          if (k !== "length") reads++;
          return t[k];
        },
      });
      Object.defineProperty(p.tiles[0], "beforeRGBA", {
        get() {
          data.fill(0);
          p.clipped.fill(0);
          return buffer;
        },
      });
      const buffer = new Uint8Array(40004);
    },
  });
  assert.equal(reads, 9000);
  const b = exercise(baseline, { width: 10001, n: 9000 });
  assert.deepEqual({ ...a, stats: { ...a.stats, peakBytes: b.stats.peakBytes } }, b);
});
test("overlapping, interleaved and trailing backdrop pixels merge once, including high bit", () => {
  for (const start of [0, 1, 4095, 5000]) {
    const opts = {
      width: 10001,
      n: 5000,
      kind: "geometry-stroke",
      peakBytes: 2000000,
      limits: { memberships: 20000 },
      edit(p) {
        p.actualBackdropChanges = seq(5001).map((i) => i + start);
        for (const x of p.actualBackdropChanges) p.tiles[0].afterRGBA[x * 4 + 3] = 255;
      },
    };
    const a = exercise(compact, opts),
      b = exercise(baseline, opts);
    assert.deepEqual({ ...a, stats: { ...a.stats, peakBytes: b.stats.peakBytes } }, b);
    assert.equal(a.stats.currentOriginMemberships, 10001 - Math.max(0, 5000 - start));
  }
});
test("default-off and exact input pin, no build, HMR, query or duplicate input", () => {
  plugin.assertApplied();
  const root = process.cwd();
  assert.equal(transform({ root }).transform(original, id), undefined);
  const p = transform({ root, enabled: true });
  for (const config of [{ command: "build", server: { hmr: false } }, { server: { hmr: true } }]) {
    p.configResolved(config);
    assert.throws(() => p.transform(original, id), /PREMISE/);
  }
  p.configResolved({ server: { hmr: false } });
  assert.throws(() => p.transform(original + " ", id), /PREMISE/);
  assert.throws(() => p.transform(original, id + "?x"), /PREMISE/);
  assert.throws(() => plugin.transform(original, id), /PREMISE/);
});
test("dense history preserves text occlusion, explicit overwrite and clearing across packets", () => {
  function sample(make) {
    const width = 10007,
      support = seq(5004).map((i) => 2 * i);
    const manifest = ["text-fill", "geometry-fill", "clear"].map((kind, i) => ({
      ...source,
      kind,
      paintId: i,
      operatorOrder: i,
      glyphOrdinal: i === 0 ? 0 : null,
    }));
    const ctx = make({
      width,
      height: 1,
      initialPixel: [0, 0, 0, 0],
      manifest,
      limits: {
        peakBytes: 3000000,
        memberships: 100000,
        originVisits: 100000,
        readBytes: width * 28,
      },
    });
    const zero = new Uint8Array(width * 4),
      painted = zero.slice();
    for (const x of support) painted[4 * x + 3] = 255;
    for (const [i, src] of manifest.entries()) {
      ctx.push({
        source: src,
        support,
        clipped: support,
        opaqueOverwritePixels: i === 1 ? support : undefined,
        fullyClearedPixels: i === 2 ? support : undefined,
        boundaryContact: false,
        outsidePage: "unknown",
        tiles: [
          {
            x: 0,
            y: 0,
            width,
            height: 1,
            beforeRGBA: i === 0 ? zero : painted,
            afterRGBA: i === 2 ? zero : painted,
          },
        ],
      });
    }
    const r = ctx.finish({ finalRGBA: zero });
    return {
      verified: r.finalFrameVerified,
      paints: r.paints,
      origins: r.currentOrigins(width - 1),
      stats: { ...r.stats, peakBytes: undefined },
    };
  }
  const a = sample(compact);
  assert.deepEqual(a, sample(baseline));
  assert.equal(a.paints[0].disturbedAt, 1);
  assert.equal(a.paints[0].verified, false);
  assert.equal(a.stats.currentOriginMemberships, 0);
  assert.deepEqual(a.origins, []);
});

function history(make, peakBytes, color = 255) {
  const width = 5003;
  const manifest = ["text-fill", "text-fill", "clear", "geometry-stroke"].map((kind, i) => ({
    ...source,
    kind,
    paintId: i + 1,
    operatorOrder: i,
    glyphOrdinal: i < 2 ? i : null,
  }));
  const ctx = make({
    width,
    height: 1,
    initialPixel: [0, 0, 0, 0],
    manifest,
    limits: { peakBytes, memberships: 50000, readBytes: width * 36, originVisits: 50000 },
  });
  const all = seq(width),
    zero = new Uint8Array(4 * width),
    frame = zero.slice().fill(color),
    cleared = frame.slice();
  cleared.fill(0, 0, 8);
  const final = cleared.slice();
  final.fill(255, 4, 12);
  for (const [i, src] of manifest.entries()) {
    const pixels = [all, [0, 1, 2], [0, 1], [1, 2]][i];
    ctx.push({
      source: src,
      support: pixels,
      clipped: pixels,
      boundaryContact: false,
      outsidePage: "unknown",
      fullyClearedPixels: i === 2 ? pixels : undefined,
      opaqueOverwritePixels: i === 3 ? pixels : undefined,
      tiles: [
        {
          x: 0,
          y: 0,
          width,
          height: 1,
          beforeRGBA: [zero, frame, frame, cleared][i],
          afterRGBA: [frame, frame, cleared, final][i],
        },
      ],
    });
  }
  const r = ctx.finish({ finalRGBA: final });
  return {
    paints: r.paints,
    origins: [0, 1, 2, 3, 5002].map((x) => r.currentOrigins(x)),
    stats: { ...r.stats, peakBytes: undefined },
  };
}
test("one color and first origin share a cell, with history and alpha extremes preserved", () => {
  for (const color of [0, 1, 253, 255]) {
    const expected = history(baseline, 1000000, color);
    assert.throws(() => history(baseline, 180000, color), limit);
    assert.deepEqual(history(compact, 180000, color), expected);
  }
});

test("mixed transparent, opaque and repeated draws preserve every origin in order", () => {
  function draw(make, initial) {
    const width = 73;
    const manifest = seq(125).map((i) => ({
      ...source,
      kind: i % 7 === 0 ? "clear" : i % 5 === 0 ? "geometry-stroke" : "text-fill",
      glyphOrdinal: i % 7 === 0 || i % 5 === 0 ? null : i,
      paintId: i * 3 + 2,
      operatorOrder: i,
    }));
    const stream = make({
      width,
      height: 1,
      manifest,
      initialPixel: [initial, initial, initial, initial],
      limits: { peakBytes: 1e6, memberships: 1e6, originVisits: 1e6, readBytes: 1e6 },
    });
    let beforeRGBA = new Uint8Array(width * 4).fill(initial);
    for (const [i, src] of manifest.entries()) {
      const support = seq(width).filter((p) => (p * 17 + i * 7) % 11 < 6);
      const afterRGBA = beforeRGBA.slice();
      const clear = src.kind === "clear";
      const overwrite = [];
      for (const p of support) {
        if (clear) afterRGBA.fill(0, 4 * p, 4 * p + 4);
        else if ((p + i) % 4 === 0) {
          overwrite.push(p);
          afterRGBA.set([255, 255, 255, 255], 4 * p);
        } else if ((p + i) % 4 === 1) afterRGBA.set([p, i, 255 - p, (i * p) % 256], 4 * p);
      }
      stream.push({
        source: src,
        boundaryContact: false,
        outsidePage: "unknown",
        support,
        clipped: support,
        opaqueOverwritePixels: overwrite,
        fullyClearedPixels: clear ? support : undefined,
        tiles: [{ x: 0, y: 0, width, height: 1, beforeRGBA, afterRGBA }],
      });
      beforeRGBA = afterRGBA;
    }
    const r = stream.finish({ finalRGBA: beforeRGBA });
    const origins = seq(width).map((p) => r.currentOrigins(p));
    assert.equal(origins.flat().length, r.stats.currentOriginMemberships);
    return {
      origins,
      paints: JSON.parse(JSON.stringify(r.paints)),
      stats: { ...r.stats, peakBytes: undefined },
    };
  }
  for (const initial of [0, 255]) assert.deepEqual(draw(compact, initial), draw(baseline, initial));
});

const witnessPlugin = transform({
  root: process.cwd(),
  enabled: true,
  packedHistory: true,
  exclusiveInk: true,
});
witnessPlugin.configResolved({ server: { hmr: false } });
const witness = await compile(witnessPlugin.transform(original, id).code);

function overlap(
  make,
  {
    rear = [1, 2],
    unchanged = false,
    boundary = false,
    clip = false,
    opaque = false,
    extra = false,
    geometry = false,
    final = true,
    bad = false,
    peakBytes = 1e5,
  } = {},
) {
  const manifest = [
    "text-fill",
    geometry ? "geometry-fill" : "text-fill",
    ...(extra ? ["text-fill"] : []),
  ].map((kind, i) => ({
    ...source,
    kind,
    paintId: i,
    operatorOrder: i,
    glyphOrdinal: kind === "text-fill" ? 0 : null,
  }));
  const ctx = make({
    width: 3,
    height: 1,
    initialPixel: [255, 255, 255, 255],
    manifest,
    limits: { peakBytes, memberships: 100, originVisits: 100, readBytes: 1000 },
  });
  let frame = new Uint8Array(12).fill(255);
  for (const [i, src] of manifest.entries()) {
    const pixels = i === 0 ? [0, 1] : i === 1 ? rear : [0];
    const after = frame.slice();
    if (i !== 1 || !unchanged) for (const x of pixels) after[4 * x] = 180 - i * 50;
    ctx.push({
      source: src,
      support: clip && i === 0 ? [0, 1, 2] : pixels,
      clipped: pixels,
      opaqueOverwritePixels: opaque && i === 1 ? [1] : [],
      boundaryContact: boundary && i === 0,
      outsidePage: "unknown",
      tiles: [{ x: 0, y: 0, width: 3, height: 1, beforeRGBA: frame, afterRGBA: after }],
    });
    frame = after;
  }
  if (bad) frame[0] ^= 1;
  const receipt = final ? ctx.finish({ finalRGBA: frame }) : ctx.finish();
  const has = () => receipt.hasExclusiveInk?.(0) ?? false;
  return { ctx, receipt, has };
}
test("exclusive ink needs a surviving actual change, while original disturbance is retained", () => {
  const a = overlap(compact),
    b = overlap(witness);
  assert.equal(a.has(), false);
  assert.equal(b.receipt.paints[0].verified, false);
  assert.equal(b.receipt.paints[0].disturbedAt, 1);
  assert.deepEqual(b.receipt.paints, a.receipt.paints);
  assert.equal(b.has(), true);
  assert.equal(overlap(witness, { rear: [0, 2] }).has(), true);
  b.ctx.dispose();
  assert.throws(b.has, invalid);
});
test("exclusive ink cannot certify hidden, clipped, same-color, boundary or unobserved changes", () => {
  for (const opts of [
    { rear: [0, 1] },
    { extra: true },
    { opaque: true },
    { opaque: true, unchanged: true },
    { boundary: true },
    { clip: true },
    { geometry: true },
    { final: false },
  ])
    assert.equal(overlap(witness, opts).has(), false);
  assert.throws(() => overlap(witness, { bad: true }), invalid);
  assert.throws(
    () => overlap(witness, { peakBytes: overlap(witness).receipt.stats.peakBytes - 1 }),
    limit,
  );
  assert.throws(() => transform({ root: process.cwd(), enabled: true, exclusiveInk: true }));
});

const retirePlugin = transform({
  root: process.cwd(),
  enabled: true,
  packedHistory: true,
  exclusiveInk: true,
  retireHistory: true,
});
retirePlugin.configResolved({ server: { hmr: false } });
const retired = await compile(retirePlugin.transform(original, id).code);
function finalFill(make, peakBytes = 1e6, secondFill = false) {
  const width = 8192,
    kinds = [
      "text-fill",
      "geometry-fill",
      "text-fill",
      ...(secondFill ? ["geometry-fill"] : []),
      "text-fill",
    ];
  const manifest = kinds.map((kind, i) => ({
    ...source,
    kind,
    paintId: i,
    operatorOrder: i,
    glyphOrdinal: kind === "text-fill" ? 0 : null,
  }));
  const ctx = make({
    width,
    height: 1,
    initialPixel: [255, 255, 255, 255],
    manifest,
    limits: { peakBytes, memberships: 50000, originVisits: 50000, readBytes: width * 48 },
  });
  let frame = new Uint8Array(4 * width).fill(255);
  for (const [i, src] of manifest.entries()) {
    const pixels = i === manifest.length - 1 ? seq(2048) : [0];
    const after = frame.slice();
    if (src.kind === "text-fill") for (const x of pixels) after[x * 4] = 200 - 10 * i;
    ctx.push({
      source: src,
      support: pixels,
      clipped: pixels,
      opaqueOverwritePixels: [],
      boundaryContact: false,
      outsidePage: "unknown",
      tiles: [
        {
          x: 0,
          y: 0,
          width: pixels.length,
          height: 1,
          beforeRGBA: frame.subarray(0, pixels.length * 4),
          afterRGBA: after.subarray(0, pixels.length * 4),
        },
      ],
    });
    frame = after;
  }
  const r = ctx.finish({ finalRGBA: frame });
  const result = structuredClone({
    paints: r.paints,
    verified: r.finalFrameVerified,
    stats: r.stats,
  });
  ctx.dispose();
  return result;
}
test("retire text history only after the last geometry fill in the owned manifest", () => {
  for (const second of [true, false]) {
    const a = finalFill(witness, 1e6, second),
      b = finalFill(retired, 1e6, second);
    assert.deepEqual(b.paints, a.paints);
    assert.equal(b.verified, true);
    assert.equal(a.stats.peakBytes - b.stats.peakBytes, 1024);
    assert.throws(() => finalFill(retired, b.stats.peakBytes - 1, second), limit);
    assert.deepEqual(finalFill(retired, b.stats.peakBytes, second), b);
    assert.throws(() => finalFill(witness, b.stats.peakBytes, second), limit);
  }
  assert.throws(
    () => transform({ root: process.cwd(), enabled: true, retireHistory: true }),
    /DENSE_MODE/,
  );
});
