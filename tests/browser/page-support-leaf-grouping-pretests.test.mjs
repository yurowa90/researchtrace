// P0/P1 public-only draft. NO product implementation or fabricated baseline.
// P2-P11 remain unimplemented, including fault/poison/peak-boundary/witness gates.
// Public native fixtures. Product source is neither transformed nor substituted.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { pathToFileURL, fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
const root = process.env.P8_LEAF_ROOT ?? fileURLToPath(new URL("../../", import.meta.url));
assert.ok(root, "P8_LEAF_ROOT must name the reviewed checkout; never infer /tmp as repo");
const requireFromRoot = createRequire(resolve(root, "package.json"));
const { createServer } = await import(pathToFileURL(requireFromRoot.resolve("vite")).href);
const { chromium } = requireFromRoot("playwright");
const mode = process.env.P8_LEAF_MODE ?? "compare";
assert.ok(["collect", "compare"].includes(mode));
const baselinePath =
  process.env.P8_LEAF_BASELINE ??
  resolve(root, "tests/browser/fixtures/p8-leaf-grouping-baseline-8611fdd.json.gz");
assert.ok(baselinePath, "explicit baseline path required");
const sourcePath = resolve(root, "lib/trace/record-extract/page-support.ts");
const sourceHash = createHash("sha256")
  .update(await readFile(sourcePath))
  .digest("hex");
const baselineSourceHash = "6d6ff3a2ce265e6670afc1cdd1866e89ca84371f587be100848cdbae4e1566c1";
if (mode === "collect")
  assert.equal(sourceHash, baselineSourceHash, "baseline must use frozen pre-grouping source");
const replaceOnce = (s, a, r) => {
  assert.equal(s.split(a).length, 2, a);
  return s.replace(a, r);
};
let server, browser, cache, origin;
before(async () => {
  cache = await mkdtemp(resolve(tmpdir(), "p8-row-mask-"));
  server = await createServer({
    root,
    configFile: false,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    plugins: [
      {
        name: "readonly-leaf-peak-baseline",
        enforce: "pre",
        transform(source, id) {
          if (id.includes("leaf-plain")) return;
          if (!id.split("?")[0].endsWith("/lib/trace/record-extract/page-support.ts")) return;
          source = replaceOnce(
            source,
            "      const chunkBytes = tile.width * rows * 4;\n      reserve(chunkBytes);",
            "      const chunkBytes = tile.width * rows * 4;\n      globalThis.__LEAF_PEAK__?.(resident, peak, peakBytes);\n      reserve(chunkBytes);",
          );
          source = replaceOnce(
            source,
            "          if (end - start === 1) {\n            const canvas = raster(all[start], clipped);",
            "          if (end - start === 1) {\n            const canvas = raster(all[start], clipped);\n            globalThis.__LEAF_ROLE__?.(pass, start, tiles === full ? 1 : 0, clippedOnly ? 1 : 0);",
          );
          return { code: source, map: null };
        },
      },
    ],
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
  });
  await server.listen();
  origin = server.resolvedUrls.local[0];
  browser = await chromium.launch({ headless: true });
  await initializeBaseline();
});
after(async () => {
  await browser?.close();
  await server?.close();
  if (cache) await rm(cache, { recursive: true, force: true });
});
async function run(
  kind = "sparse",
  strategy = "bounded-replay",
  limits = {},
  fault = "",
  accounting = true,
  numericObservation = true,
) {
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
      async ({ kind, strategy, limits, fault, accounting, numericObservation }) => {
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
        let scenes =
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
                      {
                        x: 7.5,
                        y: 15.5,
                        w: 10,
                        h: 3,
                        method: "fillRect",
                        alpha: 0.5,
                        clip: true,
                      },
                      { x: 95.5, y: 79.5, w: 7, h: 5, method: "fillRect" },
                      {
                        x: 7.5,
                        y: 7.5,
                        w: 3,
                        h: 10,
                        method: "clearRect",
                        clip: true,
                      },
                      {
                        x: 7.5,
                        y: 7.5,
                        w: 10,
                        h: 10,
                        method: "fillRect",
                        composite: "copy",
                      },
                    ][i % 4],
                );
        const shape = kind === "tall-rb4" ? "tall" : kind;
        if (["tall", "fullwidth", "gap", "widthStep", "twin"].includes(shape)) {
          scenes = Array.from({ length: 129 }, (_, i) => {
            const odd = i % 2;
            if (shape === "tall") return { x: 7, y: odd ? 2 : 1, w: 3, h: 20, method: "fillRect" };
            if (shape === "fullwidth")
              return {
                x: 0,
                y: odd ? 2 : 1,
                w: 101,
                h: 20,
                method: "fillRect",
              };
            if (shape === "gap") return { x: 7, y: odd ? 3 : 1, w: 3, h: 1, method: "fillRect" };
            if (shape === "widthStep")
              return {
                x: 7,
                y: odd ? 2 : 1,
                w: odd ? 4 : 3,
                h: 1,
                method: "fillRect",
              };
            return { x: odd ? 20 : 7, y: 1, w: 3, h: 20, method: "fillRect" };
          });
        }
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
        const P = await import(
          "/lib/trace/record-extract/page-support.ts" + (numericObservation ? "" : "?leaf-plain")
        );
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
        const events = [],
          canvasRows = [],
          ids = new Map(),
          roles = new Map();
        let pendingPeak, lastPaintCanvas;
        const methods = [
          "fillRect",
          "clearRect",
          "fill",
          "stroke",
          "fillText",
          "drawImage",
          "getImageData",
        ];
        const descriptors = new Map(
          methods.map((k) => [k, Object.getOwnPropertyDescriptor(proto, k)]),
        );
        const canvasId = (canvas) => {
          if (!ids.has(canvas)) {
            const id = canvasRows.length;
            ids.set(canvas, id);
            canvasRows.push({ id, reads: [], paints: [] });
          }
          return ids.get(canvas);
        };
        globalThis.__LEAF_PEAK__ = (resident, peak, peakLimit) => {
          if (active) pendingPeak = { resident, peak, peakLimit };
        };
        globalThis.__LEAF_ROLE__ = (pass, index, full, clippedOnly) => {
          if (active) {
            if (!Number.isSafeInteger(lastPaintCanvas)) throw Error("LEAF_CANVAS_PREMISE");
            roles.set(lastPaintCanvas, {
              pass,
              index,
              full: !!full,
              clippedOnly: !!clippedOnly,
            });
          }
        };
        for (const [op, descriptor] of descriptors)
          Object.defineProperty(proto, op, {
            ...descriptor,
            value: function (...args) {
              if (active) {
                const id = canvasId(this.canvas),
                  row = canvasRows[id];
                const box = args.map((v) =>
                  typeof v === "number" || typeof v === "string" ? v : "native-object",
                );
                events.push({ kind: "native", op, canvas: id, box });
                if (op === "getImageData") {
                  const b = {
                    x: args[0],
                    y: args[1],
                    w: args[2],
                    h: args[3],
                    debt,
                    canvas: [this.canvas.width, this.canvas.height],
                    canvasId: id,
                    admission: pendingPeak,
                  };
                  reads.push(b);
                  row.reads.push(b);
                } else {
                  row.paints.push({ op, box });
                  lastPaintCanvas = id;
                }
              }
              return Reflect.apply(descriptor.value, this, args);
            },
          });
        document.createElement = function (...args) {
          const c = Reflect.apply(create, this, args);
          if (active && args[0] === "canvas") {
            surfaces.push(c);
            canvasId(c);
          }
          return c;
        };
        try {
          lease = P.createPageCapture({ width: W, height: H });
          const c = lease.context,
            paints = scenes.map((s, id) => {
              c.save();
              state(c, s, true);
              const token = lease.capture({
                id,
                method: s.method,
                args: [s.x, s.y, s.w, s.h],
              });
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
            ...(kind === "fullwidth"
              ? { readbackRows: 16 }
              : kind === "tall-rb4"
                ? { readbackRows: 4 }
                : {}),
            accounting: {
              consumeVisits(n) {
                events.push({
                  kind: "charge",
                  type: "visit",
                  n,
                  thisOk: this === input.accounting,
                  argc: arguments.length,
                });
                if (fault === "visits" && visits + n > limits.sharedVisits) {
                  faultAt = reads.length;
                  throw Error("PDF_RASTER_LIMIT");
                }
                visits += n;
              },
              consumeReadBytes(n) {
                events.push({
                  kind: "charge",
                  type: "read",
                  n,
                  thisOk: this === input.accounting,
                  argc: arguments.length,
                });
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
          if (!accounting) delete input.accounting;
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
          for (const [op, descriptor] of descriptors) Object.defineProperty(proto, op, descriptor);
          delete globalThis.__LEAF_PEAK__;
          delete globalThis.__LEAF_ROLE__;
          document.createElement = create;
        }
        if (result) {
          try {
            void result.stats;
          } catch {
            revoked = true;
          }
        }
        for (const [, id] of ids) {
          const row = canvasRows[id];
          const real = row.paints.filter(
            (e) => !(e.op === "fillRect" && JSON.stringify(e.box) === JSON.stringify([0, 0, W, H])),
          );
          row.role =
            real.length === 1 && !row.paints.some((e) => e.op === "drawImage") ? "leaf" : "parent";
          row.leaf = roles.get(id);
          if (row.reads.length && row.leaf && row.role !== "leaf")
            throw Error("NATIVE_LEAF_ROLE_MISMATCH");
          for (const b of row.reads) b.role = row.role;
        }
        return {
          events,
          canvases: canvasRows,
          accounting,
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
      { kind, strategy, limits, fault, accounting, numericObservation },
    );
    assert.equal(external, 0);
    return r;
  } finally {
    await page.close();
  }
}
function positive(r) {
  assert.equal(r.accepted, true, r.error);
  assert.deepEqual(r.values, r.expected, "independently rendered four-channel oracle");
  for (const p of r.values)
    for (const key of ["support", "clipped", "opaqueOverwritePixels", "fullyClearedPixels"])
      assert.ok(
        p[key].every((v, i, a) => i === 0 || a[i - 1] < v),
        key + " strictly sorted",
      );
  const nativeBytes = r.reads.reduce((n, b) => n + 4 * b.w * b.h, 0);
  assert.equal(r.stats.readBytes, nativeBytes);
  if (r.accounting) {
    assert.equal(r.debt, nativeBytes);
    const charges = r.events.filter((e) => e.kind === "charge");
    assert.ok(charges.every((e) => e.thisOk && e.argc === 1 && Number.isSafeInteger(e.n)));
    const readCharges = charges.filter((e) => e.type === "read");
    assert.equal(readCharges.length, r.reads.length);
    r.reads.forEach((b, i) => assert.equal(readCharges[i].n, 4 * b.w * b.h));
    let used = 0;
    for (const b of r.reads) {
      used += 4 * b.w * b.h;
      assert.ok(b.debt >= used);
    }
    assert.ok(r.visits > 0);
  } else {
    assert.equal(r.debt, 0);
    assert.equal(r.visits, 0);
  }
  assert.ok(r.reads.every((b) => b.canvas[0] === 101 && b.canvas[1] === 83));
  assert.equal(r.released, true);
  assert.equal(r.revoked, true);
}
const allKinds = [
  "sparse",
  "tall",
  "fullwidth",
  "fragmented",
  "gap",
  "widthStep",
  "twin",
  "mixed",
  "tall-rb4",
];
const kinds = process.env.P8_LEAF_KINDS ? process.env.P8_LEAF_KINDS.split(",") : ["sparse", "tall"];
assert.ok(
  kinds.length && kinds.every((k) => allKinds.includes(k)) && new Set(kinds).size === kinds.length,
);
const box = (b) => ({ x: b.x, y: b.y, w: b.w, h: b.h });
const leaves = (r) => r.canvases.filter((c) => c.role === "leaf" && c.reads.length);
const parentSeq = (r) => r.reads.filter((b) => b.role === "parent").map(box);
const paintLog = (r) =>
  r.canvases
    .filter((c) => c.reads.length)
    .map((c) => ({ id: c.id, role: c.role, paints: c.paints }));
// B2: deterministic maximum admissible contiguous height. Source snapshots are
// observations only; no current candidate grouping decision is used as oracle.
function expectedLeaves(base, cap) {
  return leaves(base).map((c) => {
    assert.ok(c.leaf, "read-bearing leaf must have independent source role/pass observation");
    const out = [];
    for (let i = 0; i < c.reads.length;) {
      const b = c.reads[i];
      let h = 1;
      if (!c.leaf.full && b.h === 1) {
        const a = b.admission;
        assert.ok(a && Number.isSafeInteger(a.resident) && Number.isSafeInteger(a.peak));
        const store = c.leaf.pass === 1 && !c.leaf.clippedOnly ? 16 : 8;
        while (i + h < c.reads.length && h < cap) {
          const next = c.reads[i + h];
          if (next.h !== 1 || next.x !== b.x || next.w !== b.w || next.y !== b.y + h) break;
          const candidate = h + 1;
          if (a.resident + (4 + store) * b.w * candidate + 64 > Math.min(a.peakLimit, a.peak))
            break;
          h = candidate;
        }
      }
      out.push({ ...box(b), h: b.h === 1 ? h : b.h });
      i += h;
    }
    return out;
  });
}
const collected = {
  schema: 1,
  sourceHash,
  kinds,
  chromium: null,
  cases: {},
  notes: "P0/P1 only; numeric admission is readonly; no adoption evidence",
};
let baseline;
async function initializeBaseline() {
  collected.chromium = browser.version();
  if (mode === "compare") {
    const bytes = await readFile(baselinePath);
    baseline = JSON.parse(
      (baselinePath.endsWith(".gz") ? gunzipSync(bytes) : bytes).toString("utf8"),
    );
    assert.equal(baseline.schema, 1);
    assert.equal(baseline.chromium, browser.version(), "browser baseline drift");
    assert.equal(baseline.sourceHash, baselineSourceHash, "reviewed baseline source hash");
  }
}
after(async () => {
  if (mode === "collect") {
    assert.equal(
      Object.keys(collected.cases).length,
      kinds.length * 2,
      "no incomplete baseline publication",
    );
    await writeFile(baselinePath, JSON.stringify(collected), { flag: "wx" });
  }
});
for (const kind of kinds)
  for (const accounting of [false, true])
    test(`P0/P1 ${kind} accounting=${accounting}`, async () => {
      const r = await run(kind, "bounded-replay", {}, "", accounting);
      positive(r);
      const unobserved = await run(kind, "bounded-replay", {}, "", accounting, false);
      positive(unobserved);
      assert.deepEqual(r.values, unobserved.values, "numeric observation preserves output");
      assert.deepEqual(r.stats, unobserved.stats, "numeric observation preserves stats");
      assert.deepEqual(
        r.events,
        unobserved.events,
        "numeric observation preserves all native/charge events",
      );
      assert.deepEqual(r.reads.map(box), unobserved.reads.map(box));
      const reference = await run(kind, "reference", {}, "", accounting);
      positive(reference);
      assert.deepEqual(r.values, reference.values);
      const key = kind + ":" + (accounting ? "on" : "off");
      if (mode === "collect") {
        assert.ok(
          leaves(r).length > 0 && parentSeq(r).length > 0,
          "actual root parent and independent leaves",
        );
        assert.ok(
          leaves(r)
            .filter((c) => !c.leaf.full)
            .every((c) => c.reads.every((b) => b.h === 1)),
          "baseline must be pre-grouping product",
        );
        collected.cases[key] = r;
        return;
      }
      const b = baseline.cases[key];
      assert.ok(b, "frozen case missing");
      positive(b);
      assert.deepEqual(r.values, b.values);
      assert.deepEqual(parentSeq(r), parentSeq(b), "all parent probes unchanged");
      assert.deepEqual(
        paintLog(r),
        paintLog(b),
        "per-canvas original paint order and arguments unchanged",
      );
      for (const k of ["readBytes", "peakBytes", "retainedBytes", "drawCalls"])
        assert.equal(r.stats[k], b.stats[k], k);
      const expected = expectedLeaves(b, kind === "tall-rb4" ? 4 : 16);
      const beforeCount = leaves(b).reduce((n, c) => n + c.reads.length, 0),
        afterCount = expected.reduce((n, a) => n + a.length, 0);
      if (["sparse", "tall", "mixed", "fullwidth", "tall-rb4"].includes(kind))
        assert.ok(
          afterCount < beforeCount,
          "BASELINE_MERGE_PREMISE: high-water snapshots must admit an actual merge",
        );
      assert.deepEqual(
        leaves(r).map((c) => c.reads.map(box)),
        expected,
        "P1_LEAF_COALESCE_RED",
      );
      if (afterCount < beforeCount) assert.ok(r.reads.length < b.reads.length);
    });
