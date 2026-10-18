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
