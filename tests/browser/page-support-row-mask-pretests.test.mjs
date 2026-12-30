// Public native fixtures. Product source is neither transformed nor substituted.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import { loadP1AddressedReference } from "../fixtures/record-extract/p1-addressed-fault-harness.mjs";
import { buildP1VisitManifest } from "../fixtures/record-extract/p1-independent-visit-manifest.mjs";
const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, cache, origin;
before(async () => {
  cache = await mkdtemp(resolve(tmpdir(), "p8-row-mask-"));
  server = await createServer({
    root,
    configFile: false,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
  });
  await server.listen();
  origin = server.resolvedUrls.local[0];
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  await browser?.close();
  await server?.close();
  if (cache) await rm(cache, { recursive: true, force: true });
});
async function run(kind = "sparse", strategy = "bounded-replay", limits = {}, fault = "") {
  const page = await browser.newPage();
  let external = 0;
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== new URL(origin).origin) {
      external++;
      return route.abort();
    }
    if (u.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Row mask native</title>",
      });
    if (u.pathname.startsWith("/work/")) return route.abort();
    return route.continue();
  });
  try {
    await page.goto(origin);
    const r = await page.evaluate(
      async ({ kind, strategy, limits, fault }) => {
        const W = 101,
          H = 83,
          proto = CanvasRenderingContext2D.prototype;
        const read = Object.getOwnPropertyDescriptor(proto, "getImageData"),
          create = document.createElement;
        const nativeRead = (c) => Reflect.apply(read.value, c, [0, 0, W, H]).data;
        const fresh = () => {
          const c = Reflect.apply(create, document, ["canvas"]);
          c.width = W;
          c.height = H;
          return c.getContext("2d", { willReadFrequently: true });
        };
        const scenes =
          kind === "sparse"
            ? Array.from({ length: 129 }, (_, i) => ({
                x: i % 2 ? 97 : 7,
                y: i % 2 ? 80 : 1,
                w: i % 2 ? 4 : 3,
                h: 2,
                method: "fillRect",
              }))
            : kind === "fragmented"
              ? Array.from({ length: 129 }, (_, i) => ({
                  x: (i % 25) * 4,
                  y: Math.floor(i / 25) * 4,
                  w: 1,
                  h: 1,
                  method: "fillRect",
                }))
              : Array.from(
                  { length: 129 },
                  (_, i) =>
                    [
                      { x: 7.5, y: 15.5, w: 10, h: 3, method: "fillRect", alpha: 0.5, clip: true },
                      { x: 95.5, y: 79.5, w: 7, h: 5, method: "fillRect" },
                      { x: 7.5, y: 7.5, w: 3, h: 10, method: "clearRect", clip: true },
                      { x: 7.5, y: 7.5, w: 10, h: 10, method: "fillRect", composite: "copy" },
                    ][i % 4],
                );
        const state = (c, s, clipped) => {
          c.fillStyle = "#000000";
          c.globalAlpha = s.alpha ?? 1;
          c.globalCompositeOperation = s.composite ?? "source-over";
          if (clipped && s.clip) {
            const p = new Path2D();
            p.rect(8, 8, 8, 12);
            c.clip(p);
          }
          // Clip at identity, paint at a distinct exact native CTM.
          if (s.clip) c.translate(1, 0);
        };
        const pixels = (data, predicate) => {
          const out = [];
          for (let i = 0; i < W * H; i++) if (predicate(data[4 * i + 3])) out.push(i);
          return out;
        };
        const expected = scenes.map((s, id) => {
          const observe = (clipped) => {
            const c = fresh();
            if (s.method === "clearRect") {
              c.fillStyle = "#000";
              c.fillRect(0, 0, W, H);
            }
            state(c, s, clipped);
            c[s.method](s.x, s.y, s.w, s.h);
            const data = nativeRead(c),
              v = {
                ink: pixels(data, (a) => (s.method === "clearRect" ? a < 255 : a > 0)),
                opaque: pixels(data, (a) => a === 255),
                clear: pixels(data, (a) => a === 0),
                aa: pixels(data, (a) => a > 0 && a < 255).length,
              };
            c.canvas.width = c.canvas.height = 0;
            return v;
          };
          const u = observe(false),
            c = observe(true);
          return {
            id,
            support: u.ink,
            clipped: c.ink,
            opaqueOverwritePixels: s.method !== "clearRect" && !s.composite ? c.opaque : [],
            fullyClearedPixels: s.method === "clearRect" ? c.clear : [],
            aa: c.aa,
          };
        });
        const P = await import("/lib/trace/record-extract/page-support.ts");
        let active = false,
          debt = 0,
          visits = 0,
          attempts = 0,
          faultAt,
          lease,
          result,
          input;
        const negativeIndexDescriptor = Object.getOwnPropertyDescriptor(Array.prototype, "-1");
        const poison = { x: 7, y: 1, width: 1, height: 1 };
        let poisonCalls = 0,
          poisonInstalled = false;
        const reads = [],
          surfaces = [];
        let accepted = false,
          error,
          values,
          stats,
          revoked = false;
        Object.defineProperty(proto, "getImageData", {
          ...read,
          value: function (...args) {
            if (active)
              reads.push({
                x: args[0],
                y: args[1],
                w: args[2],
                h: args[3],
                debt,
                canvas: [this.canvas.width, this.canvas.height],
              });
            return Reflect.apply(read.value, this, args);
          },
        });
        document.createElement = function (...args) {
          const c = Reflect.apply(create, this, args);
          if (active && args[0] === "canvas") surfaces.push(c);
          return c;
        };
        try {
          lease = P.createPageCapture({ width: W, height: H });
          const c = lease.context,
            paints = scenes.map((s, id) => {
              c.save();
              state(c, s, true);
              const token = lease.capture({ id, method: s.method, args: [s.x, s.y, s.w, s.h] });
              c.restore();
              return token;
            });
          input = {
            width: W,
            height: H,
            paints,
            mode: strategy === "reference" ? "reference" : "partition",
            ...(strategy === "bounded-replay" ? { partitionStrategy: strategy } : {}),
            limits: {
              readBytes: limits.readBytes ?? 512 * 2 ** 20,
              peakBytes: limits.peakBytes ?? 128 * 2 ** 20,
            },
            accounting: {
              consumeVisits(n) {
                if (fault === "visits" && visits + n > limits.sharedVisits) {
                  faultAt = reads.length;
                  throw Error("PDF_RASTER_LIMIT");
                }
                visits += n;
              },
              consumeReadBytes(n) {
                attempts++;
                if (attempts === 2 && ["throw", "dispose", "reenter"].includes(fault)) {
                  faultAt = reads.length;
                  if (fault === "throw") throw Error("ROW_READ_FAULT");
                  if (fault === "dispose") lease.dispose();
                  if (fault === "reenter") {
                    try {
                      P.observePageSupport(input);
                    } catch {}
                  }
                }
                debt += n;
              },
            },
          };
          // Install only after independent oracle, module, capture and input setup.
          if (fault === "negative-index") {
            Object.defineProperty(Array.prototype, "-1", {
              configurable: true,
              get() {
                poisonCalls++;
                return poison;
              },
            });
            poisonInstalled = true;
          }
          active = true;
          result = P.observePageSupport(input);
          values = result.paints.map((p) => ({
            id: p.id,
            support: [...p.support],
            clipped: [...p.clipped],
            opaqueOverwritePixels: [...p.opaqueOverwritePixels],
            fullyClearedPixels: [...p.fullyClearedPixels],
          }));
          stats = result.stats;
          accepted = true;
        } catch (e) {
          error = e.message;
        } finally {
          if (poisonInstalled) {
            if (negativeIndexDescriptor)
              Object.defineProperty(Array.prototype, "-1", negativeIndexDescriptor);
            else delete Array.prototype["-1"];
          }
          result?.dispose();
          lease?.dispose();
          active = false;
          Object.defineProperty(proto, "getImageData", read);
          document.createElement = create;
        }
        if (result) {
          try {
            void result.stats;
          } catch {
            revoked = true;
          }
        }
        return {
          poisonCalls,
          poison: { ...poison },
          accepted,
          error,
          values,
          stats,
          expected: expected.map((row) => ({
            id: row.id,
            support: row.support,
            clipped: row.clipped,
            opaqueOverwritePixels: row.opaqueOverwritePixels,
            fullyClearedPixels: row.fullyClearedPixels,
          })),
          aa: expected.some((p) => p.aa > 0),
          clippedDifferent: expected.some(
            (p) => JSON.stringify(p.support) !== JSON.stringify(p.clipped),
          ),
          reads,
          debt,
          visits,
          faultAt,
          released: surfaces.length > 0 && surfaces.every((c) => c.width === 0 && c.height === 0),
          revoked,
        };
      },
      { kind, strategy, limits, fault },
    );
    assert.equal(external, 0);
    return r;
  } finally {
    await page.close();
  }
}
function positive(r) {
  assert.equal(r.accepted, true, r.error);
  assert.deepEqual(r.values, r.expected);
  assert.equal(
    r.debt,
    r.reads.reduce((n, b) => n + 4 * b.w * b.h, 0),
  );
  assert.equal(r.stats.readBytes, r.debt);
  assert.ok(Number.isSafeInteger(r.visits) && r.visits > 0);
  assert.ok(r.reads.every((b) => b.canvas[0] === 101 && b.canvas[1] === 83));
  let used = 0;
  for (const b of r.reads) {
    used += 4 * b.w * b.h;
    assert.ok(b.debt >= used);
  }
  assert.equal(r.released, true);
  assert.equal(r.revoked, true);
}
// Original masks remain exact h1 intervals; only independent leaf reads coalesce.
// The full ordered native sequence preserves parent probes without classifying
// roles from the candidate. All roles/geometry come from hash-pinned old source.
const frozenMasks = new Map();
function expectedRowMaskReads(kind) {
  if (frozenMasks.has(kind)) return frozenMasks.get(kind);
  const { reference } = loadP1AddressedReference({ root, caseId: `${kind}-both-e0` });
  const manifest = buildP1VisitManifest(reference);
  const byLeaf = new Map(manifest.leafPlans.map((leaf) => [leaf.leafId, leaf]));
  const expected = [];
  for (let i = 0; i < reference.audit.reads.length; i++) {
    const read = reference.audit.reads[i];
    assert.equal(read.id, i);
    if (read.leafId === null) {
      expected.push(...read.chunks.map((chunk) => chunk.box));
      continue;
    }
    const leaf = byLeaf.get(read.leafId);
    assert.ok(leaf);
    const offset = leaf.readIds.indexOf(i);
    assert.ok(offset >= 0);
    assert.equal(i, leaf.readIds[0] + offset, "one contiguous frozen leaf span");
    if (offset === 0) expected.push(...leaf.groups.map(({ x, y, w, h }) => ({ x, y, w, h })));
  }
  const result = { original: reference.reads, expected };
  frozenMasks.set(kind, result);
  return result;
}
const readBox = ({ x, y, w, h }) => ({ x, y, w, h });
test("bounded row masks eliminate observed overfetch with exact full-D four-channel results", async () => {
  const ref = await run("sparse", "reference"),
    adaptive = await run("sparse", "adaptive"),
    rows = await run();
  for (const r of [ref, adaptive, rows]) positive(r);
  assert.deepEqual(rows.values, ref.values);
  assert.deepEqual(adaptive.values, ref.values);
  assert.deepEqual(
    [rows.reads[0].x, rows.reads[0].y, rows.reads[0].w, rows.reads[0].h],
    [0, 0, 101, 83],
    "129 paints require the real full-D parent probe",
  );
  const frozen = expectedRowMaskReads("sparse");
  assert.ok(rows.reads.some((b) => b.w !== 101 || b.h !== 83));
  const partial = frozen.original.filter((b) => b.w !== 101 || b.h !== 83);
  assert.ok(partial.length > 0);
  assert.deepEqual(
    rows.reads.map(readBox),
    frozen.expected,
    "P1_ROW_MASK_ORDER_RED: parent masks unchanged, exact leaf groups",
  );
  assert.ok(
    partial.every((b) => b.h === 1),
    "ROW_MASK_RED: descendant reads use exact one-row intervals",
  );
  const expectedBoxes = [
    [7, 1, 3, 1],
    [7, 2, 3, 1],
    [97, 80, 4, 1],
    [97, 81, 4, 1],
  ];
  const actualBoxes = [...new Set(partial.map((b) => JSON.stringify([b.x, b.y, b.w, b.h])))].sort();
  assert.deepEqual(
    actualBoxes,
    expectedBoxes.map(JSON.stringify).sort(),
    "no empty rows, gaps, or 8px boundary splits",
  );
  // Two full-D parent probes plus 129 independent leaves reading the exact
  // 14-pixel union in each pass. This is geometry-derived, not cost calibration.
  assert.equal(rows.debt, 2 * 101 * 83 * 4 + 2 * 129 * 14 * 4);
  assert.ok(adaptive.reads.some((b) => b.w === 16 && b.h === 16));
  assert.ok(rows.debt < adaptive.debt && rows.debt < ref.debt);
});
test("row masks preserve AA edges clip-time clear and nonempty nonadditive copy", async () => {
  const ref = await run("mixed", "reference"),
    rows = await run("mixed");
  positive(ref);
  positive(rows);
  assert.equal(ref.aa, true);
  assert.equal(ref.clippedDifferent, true);
  assert.ok(ref.values[3].clipped.length > 0, "copy is a genuinely nonempty nonadditive paint");
  assert.ok(ref.values[2].fullyClearedPixels.length > 0);
  assert.deepEqual(rows.values, ref.values);
  const frozen = expectedRowMaskReads("mixed");
  assert.ok(rows.reads.some((b) => b.w !== 101 || b.h !== 83));
  const partial = frozen.original.filter((b) => b.w !== 101 || b.h !== 83);
  assert.ok(partial.length > 0 && partial.every((b) => b.h === 1));
  assert.deepEqual(
    rows.reads.map(readBox),
    frozen.expected,
    "P1_ROW_MASK_MIXED_RED: implicit rows preserve all parent probes and exact leaf groups",
  );
});
test("fragmented row masks keep exact pixels and refuse insufficient peak without partial output", async () => {
  const ref = await run("fragmented", "reference"),
    rows = await run("fragmented");
  positive(ref);
  positive(rows);
  assert.deepEqual(rows.values, ref.values);
  assert.ok(rows.reads.some((b) => b.w === 1 && b.h === 1));
  const exact = await run("fragmented", "bounded-replay", { peakBytes: rows.stats.peakBytes });
  positive(exact);
  const short = await run("fragmented", "bounded-replay", { peakBytes: rows.stats.peakBytes - 1 });
  assert.equal(short.accepted, false);
  assert.equal(short.error, "PDF_RASTER_LIMIT");
  assert.equal(short.values, undefined);
  assert.equal(short.released, true);
});
test("row masks preserve mandatory root read admission and actual shared visit refusal", async () => {
  const rootBytes = 101 * 83 * 4;
  for (const [limit, count] of [
    [rootBytes - 1, 0],
    [rootBytes, 1],
  ]) {
    const r = await run("sparse", "bounded-replay", { readBytes: limit });
    assert.equal(r.accepted, false);
    assert.equal(r.error, "PDF_RASTER_LIMIT");
    assert.equal(r.reads.length, count);
    assert.equal(r.debt, count * rootBytes);
    assert.equal(r.values, undefined);
    assert.equal(r.released, true);
  }
  const baseline = await run();
  positive(baseline);
  const r = await run("sparse", "bounded-replay", { sharedVisits: baseline.visits - 1 }, "visits");
  assert.equal(r.accepted, false);
  assert.equal(r.error, "PDF_RASTER_LIMIT");
  assert.equal(r.values, undefined);
  assert.ok(r.faultAt > 0);
  assert.equal(r.reads.length, r.faultAt);
  assert.ok(r.visits <= baseline.visits - 1);
  assert.equal(r.released, true);
});
for (const fault of ["throw", "dispose", "reenter"])
  test(`row mask late read ${fault} refuses before another native read`, async () => {
    const r = await run("sparse", "bounded-replay", {}, fault);
    assert.equal(typeof r.faultAt, "number");
    assert.ok(r.faultAt > 0);
    assert.equal(r.accepted, false);
    assert.equal(r.values, undefined);
    assert.equal(r.reads.length, r.faultAt);
    assert.equal(r.released, true);
    if (fault === "throw") assert.equal(r.error, "PDF_PIXEL_INK_NOT_VERIFIED");
  });

test("row canonicalization never reads inherited negative array indices or mutates external rows", async () => {
  const r = await run("sparse", "bounded-replay", {}, "negative-index");
  assert.ok(r.reads.length > 0, "actual parent native read was reached");
  assert.deepEqual([r.reads[0].x, r.reads[0].y, r.reads[0].w, r.reads[0].h], [0, 0, 101, 83]);
  assert.equal(
    r.poisonCalls,
    0,
    "ROW_PROTOTYPE_RED: empty canonical array must not access inherited -1",
  );
  assert.deepEqual(r.poison, { x: 7, y: 1, width: 1, height: 1 });
  positive(r);
});
