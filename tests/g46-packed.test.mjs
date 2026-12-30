import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { resolve } from "node:path";
import { localReader } from "../scripts/g37-local-reader.mjs";

const id = resolve("lib/trace/record-extract/sparse-pixel-provenance.ts");
const raw = await readFile(id, "utf8");
const plugin = await localReader(process.cwd(), { schoolDeadline: true });
plugin.configResolved({ command: "serve", server: { host: "127.0.0.1", hmr: false } });
const candidate = plugin.transform(raw, id).code;
async function load(source) {
  const js = stripTypeScriptTypes(source + "\nexport { packed };", { mode: "transform" });
  return import("data:text/javascript," + encodeURIComponent(js));
}
const reference = await load(raw);
const local = await load(candidate);

test("G46 removes per-channel exponentiation from the local sparse pixel reader", () => {
  const body = candidate.match(/function packed\([\s\S]*?\n\}/)?.[0];
  assert.ok(body);
  assert.doesNotMatch(body, /\*\*|Math\.pow\(/);
});

test("G46 packs unsigned RGBA including high alpha at arbitrary byte offsets", () => {
  const data = new Uint8ClampedArray([1, 2, 255, 255, 255, 255, 3]);
  assert.equal(local.packed(data, 2), 0xffffffff);
  for (let channel = 0; channel < 4; channel++) {
    for (let value = 0; value <= 255; value++) {
      data[2 + channel] = value;
      assert.equal(local.packed(data, 2), reference.packed(data, 2));
      data[2 + channel] = 255;
    }
  }
  assert.equal(local.packed([0, 0, 0, 128], 0), 0x80000000);
  assert.equal(local.packed([-0, 0, 0, 0], 0), 0);
});

test("G46 preserves byte getter and guard order, first exception and invalid channel refusal", () => {
  const failure = new Error("synthetic");
  function observe(packed, index, invalid, fault) {
    const events = [];
    const bytes = [1, 2, 3, 4];
    bytes[index] = invalid;
    const data = new Proxy(bytes, {
      get(target, key) {
        events.push("read" + key);
        if (fault === "getter" && Number(key) === index) throw failure;
        return target[key];
      },
    });
    let count = 0;
    let outcome;
    try {
      outcome = packed(data, 0, () => {
        events.push("guard" + count);
        if (fault === "guard" && count === index) throw failure;
        count++;
      });
    } catch (error) {
      outcome = error === failure ? "synthetic" : error.message;
    }
    return { events, outcome };
  }
  for (let index = 0; index < 4; index++) {
    for (const invalid of [-1, 256, 1.5, NaN, Infinity, undefined, null, "0", 1n]) {
      for (const fault of ["none", "getter", "guard"]) {
        const actual = observe(local.packed, index, invalid, fault);
        assert.deepEqual(actual, observe(reference.packed, index, invalid, fault));
        assert.equal(
          actual.outcome,
          fault === "none" ? "PDF_PIXEL_PROVENANCE_NOT_VERIFIED" : "synthetic",
        );
      }
    }
  }
});

test("G46 charges both tile images and the entire final frame, refusing a one-byte deficit or mismatch", () => {
  function verify(readBytes, alpha) {
    const source = {
      paintId: 0,
      operatorOrder: 0,
      callOrdinal: 0,
      glyphOrdinal: 0,
      kind: "text-fill",
    };
    const initialPixel = [255, 255, 255, 255];
    const tracker = local.createSparsePixelProvenance({
      width: 1,
      height: 1,
      initialPixel,
      manifest: [source],
      limits: { readBytes, peakBytes: 4096, memberships: 10, originVisits: 10 },
    });
    try {
      tracker.push({
        source,
        support: [0],
        clipped: [0],
        opaqueOverwritePixels: [0],
        boundaryContact: false,
        outsidePage: "unknown",
        tiles: [
          { x: 0, y: 0, width: 1, height: 1, beforeRGBA: initialPixel, afterRGBA: [2, 3, 4, 255] },
        ],
      });
      const result = tracker.finish({ finalRGBA: [2, 3, 4, alpha] });
      assert.equal(result.finalFrameVerified, true);
      assert.deepEqual(result.currentOrigins(0), [0]);
      return result.stats.readBytes;
    } finally {
      tracker.dispose();
    }
  }
  assert.equal(verify(12, 255), 12);
  assert.throws(() => verify(11, 255), /PDF_RASTER_LIMIT/);
  assert.throws(() => verify(12, 127), /PDF_PIXEL_PROVENANCE_NOT_VERIFIED/);
});
