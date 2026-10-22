// Public native fixture only. Current reference/default/explicit opt-in paths
// share an original native pixel oracle. No Git history or product source patch.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, cache, origin;
before(async () => {
  cache = await mkdtemp(resolve(root, "work/cutoff-budget-preservation-"));
  server = await createServer({
    configFile: false,
    root,
    plugins: [
      {
        name: "observe-actual-cutoff-entry",
        enforce: "pre",
        transform(source, id) {
          if (id.split("?")[0] !== resolve(root, "lib/trace/record-extract/page-support.ts"))
            return;
          const anchor = "              for (let i = start; i < end; i++) walk(i, i + 1, tiles);";
          assert.equal(source.split(anchor).length, 2);
          return {
            code: source.replace(
              anchor,
              "globalThis.__P8_CUTOFF_SELECTED__?.({pass,bytes:leafReadBytes,readLimit:readBytes});\n" +
                anchor,
            ),
            map: null,
          };
        },
      },
    ],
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
test("bounded selection accumulates across siblings and resets only between support passes", async () => {
  const page = await browser.newPage(),
    external = [];
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(origin).origin) {
      external.push(url.origin);
      return route.abort();
    }
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Cutoff budget preservation</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const r = await page.evaluate(async () => {
      const W = 48,
        H = 32,
        proto = CanvasRenderingContext2D.prototype;
      const readDescriptor = Object.getOwnPropertyDescriptor(proto, "getImageData");
      const fillDescriptor = Object.getOwnPropertyDescriptor(proto, "fillRect");
      const create = document.createElement;
      const nativeRead = readDescriptor.value,
        nativeFill = fillDescriptor.value;
      let meter;
      const make = () => {
        const canvas = Reflect.apply(create, document, ["canvas"]);
        canvas.width = W;
        canvas.height = H;
        return canvas.getContext("2d", { willReadFrequently: true });
      };
      const oracle = make();
      Reflect.apply(nativeFill, oracle, [0, 0, W, H]);
      const bytes = Reflect.apply(nativeRead, oracle, [0, 0, W, H]).data;
      const expected = Array.from({ length: W * H }, (_, i) => i).filter(
        (i) => bytes[i * 4 + 3] === 255,
      );
      oracle.canvas.width = oracle.canvas.height = 0;
      Object.defineProperty(proto, "getImageData", {
        ...readDescriptor,
        value: function (...args) {
          const image = Reflect.apply(nativeRead, this, args);
          if (meter) {
            meter.readBytes += image.data.byteLength;
            meter.boxes.push(args.slice(0, 4));
          }
          return image;
        },
      });
      Object.defineProperty(proto, "fillRect", {
        ...fillDescriptor,
        value: function (...args) {
          if (meter) meter.draws++;
          return Reflect.apply(nativeFill, this, args);
        },
      });
      document.createElement = function (...args) {
        const node = Reflect.apply(create, this, args);
        if (meter && String(args[0]).toLowerCase() === "canvas") meter.canvases.push(node);
        return node;
      };
      try {
        const current = await import("/lib/trace/record-extract/page-support.ts");
        const run = (readBytes, options = {}, count = 4) => {
          const P = current;
          const lease = P.createPageCapture({ width: W, height: H });
          const paints = Array.from({ length: count }, (_, i) =>
            lease.capture({ id: i + 1, method: "fillRect", args: [0, 0, W, H] }),
          );
          const m = { readBytes: 0, draws: 0, boxes: [], canvases: [], selections: [] };
          let result,
            data,
            stats,
            error,
            disposed = false;
          meter = m;
          globalThis.__P8_CUTOFF_SELECTED__ = (row) => m.selections.push({ ...row });
          try {
            result = P.observePageSupport({
              width: W,
              height: H,
              paints,
              mode: "partition",
              ...options,
              limits: { readBytes, peakBytes: 1_000_000 },
            });
            data = result.paints.map((p) => ({
              id: p.id,
              support: [...p.support],
              clipped: [...p.clipped],
              opaque: [...p.opaqueOverwritePixels],
              cleared: [...p.fullyClearedPixels],
            }));
            stats = result.stats;
          } catch (e) {
            error = e.message;
          } finally {
            meter = undefined;
            delete globalThis.__P8_CUTOFF_SELECTED__;
            result?.dispose();
            result?.dispose();
            if (result) {
              try {
                void result.paints;
              } catch {
                disposed = true;
              }
            }
            lease.dispose();
          }
          return {
            data,
            stats,
            error,
            disposed,
            readBytes: m.readBytes,
            selections: m.selections,
            draws: m.draws,
            boxes: m.boxes,
            scratchCount: m.canvases.length,
            clean: m.canvases.every((c) => c.width * c.height === 0),
            captureClean: lease.context.canvas.width * lease.context.canvas.height === 0,
          };
        };
        return {
          expected,
          reference: run(1_000_000, { mode: "reference" }, 12),
          dense: run(150_003, { partitionStrategy: "bounded-replay" }, 12),
          equal: run(61_440, { partitionStrategy: "bounded-replay" }),
          below: run(61_439, { partitionStrategy: "bounded-replay" }),
          small: run(3, { partitionStrategy: "bounded-replay" }),
        };
      } finally {
        meter = undefined;
        document.createElement = create;
        Object.defineProperty(proto, "getImageData", readDescriptor);
        Object.defineProperty(proto, "fillRect", fillDescriptor);
      }
    });
    assert.deepEqual(external, []);
    const all = Array.from({ length: 48 * 32 }, (_, i) => i);
    assert.deepEqual(r.expected, all, "NATIVE PREMISE: full opaque independent raster");
    assert.equal(r.reference.error, undefined);
    assert.equal(r.reference.draws, 24);
    assert.equal(r.reference.readBytes, 147456);
    assert.equal(r.reference.stats.readBytes, r.reference.readBytes);
    assert.equal(r.reference.data.length, 12);
    for (const paint of r.reference.data) {
      assert.deepEqual(paint.support, all);
      assert.deepEqual(paint.clipped, all);
      assert.deepEqual(paint.opaque, all);
      assert.deepEqual(paint.cleared, []);
    }
    const quota = Math.floor(150003 / 5) * 2;
    const sums = [0, 0];
    for (const selection of r.dense.selections) {
      assert.ok(selection.pass === 0 || selection.pass === 1);
      sums[selection.pass] += selection.bytes;
      assert.ok(
        sums[selection.pass] <= quota,
        "QUOTA RED: sibling selection sum must fit the fixed per-pass quota",
      );
    }
    assert.ok(
      sums.every((n) => n > 0),
      "both support passes must be exercised",
    );
    assert.ok(sums[0] + sums[1] > quota, "quota must reset once between passes");
    assert.ok(
      r.dense.selections.filter((x) => x.pass === 0).length > 1,
      "multiple sibling choices must be observed",
    );
    assert.equal(r.equal.error, undefined);
    assert.equal(r.equal.draws, 8);
    assert.equal(r.equal.readBytes, 49152);
    assert.deepEqual(
      r.equal.selections.map((x) => x.bytes),
      [24576, 24576],
    );
    assert.ok(
      r.below.selections.every((x) => x.bytes < 24576),
      "one-byte-below boundary must not choose the full subtree",
    );
    assert.deepEqual(r.small.selections, []);
    assert.equal(r.small.error, "PDF_RASTER_LIMIT");
    assert.equal(r.small.readBytes, 0);
    for (const [key, limit] of [
      ["dense", 150003],
      ["equal", 61440],
      ["below", 61439],
      ["small", 3],
    ]) {
      const row = r[key];
      assert.ok(row.error === undefined || row.error === "PDF_RASTER_LIMIT");
      assert.ok(row.readBytes <= limit);
      if (row.data)
        for (const paint of row.data) {
          assert.deepEqual(paint.support, all);
          assert.deepEqual(paint.clipped, all);
        }
      if (row.stats) assert.equal(row.stats.readBytes, row.readBytes);
    }
    for (const row of Object.values(r).filter((x) => x && typeof x === "object" && "clean" in x)) {
      assert.equal(row.clean, true);
      assert.equal(row.captureClean, true);
    }
  } finally {
    await page.close();
  }
});
