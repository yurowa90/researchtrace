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
test("default preserves adaptive budget success and bounded replay requires explicit valid opt-in", async () => {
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
      Reflect.apply(nativeFill, oracle, [1, 1, 2, 2]);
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
        const run = (readBytes, options = {}) => {
          const P = current;
          const lease = P.createPageCapture({ width: W, height: H });
          const paints = Array.from({ length: 4 }, (_, i) =>
            lease.capture({ id: i + 1, method: "fillRect", args: [1, 1, 2, 2] }),
          );
          const m = { readBytes: 0, draws: 0, boxes: [], canvases: [] };
          let result,
            data,
            stats,
            error,
            disposed = false;
          meter = m;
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
            draws: m.draws,
            boxes: m.boxes,
            scratchCount: m.canvases.length,
            clean: m.canvases.every((c) => c.width * c.height === 0),
            captureClean: lease.context.canvas.width * lease.context.canvas.height === 0,
          };
        };
        return {
          expected,
          reference: run(100_000, { mode: "reference" }),
          defaultAmple: run(100_000),
          defaultTight: run(30_000),
          optAmple: run(100_000, { partitionStrategy: "bounded-replay" }),
          optTight: run(30_000, { partitionStrategy: "bounded-replay" }),
          adaptive: run(30_000, { partitionStrategy: "adaptive" }),
          unknown: run(100_000, { partitionStrategy: "not-a-strategy" }),
          nullStrategy: run(100_000, { partitionStrategy: null }),
          referenceBounded: run(100_000, {
            mode: "reference",
            partitionStrategy: "bounded-replay",
          }),
        };
      } finally {
        meter = undefined;
        document.createElement = create;
        Object.defineProperty(proto, "getImageData", readDescriptor);
        Object.defineProperty(proto, "fillRect", fillDescriptor);
      }
    });
    assert.deepEqual(external, []);
    assert.deepEqual(r.expected, [49, 50, 97, 98], "NATIVE_PREMISE: original native raster");
    const expected = Array.from({ length: 4 }, (_, i) => ({
      id: i + 1,
      support: r.expected,
      clipped: r.expected,
      opaque: r.expected,
      cleared: [],
    }));
    // Native/reference premise is established before strategy assertions.
    assert.equal(
      r.reference.error,
      undefined,
      "NATIVE_PREMISE: full independent reference succeeds",
    );
    assert.deepEqual(r.reference.data, expected);
    assert.equal(r.reference.draws, 8);
    assert.equal(r.reference.readBytes, 49_152);
    for (const [label, row] of Object.entries({
      reference: r.reference,
      defaultAmple: r.defaultAmple,
      defaultTight: r.defaultTight,
      adaptive: r.adaptive,
      optAmple: r.optAmple,
    })) {
      assert.equal(row.error, undefined, `${label} must succeed`);
      assert.deepEqual(row.data, expected, `${label} exact original-native pixels`);
      assert.equal(row.stats.readBytes, row.readBytes, `${label} native reads corroborate ledger`);
      assert.equal(row.disposed, true);
      assert.ok(row.scratchCount > 0);
    }
    for (const row of [r.defaultAmple, r.defaultTight, r.adaptive]) {
      assert.equal(
        row.readBytes,
        24_576,
        "default adaptive retains both-pass affordable tile reads",
      );
      assert.equal(row.draws, 24, "default retains original parent+leaf native calls");
    }
    assert.equal(r.optAmple.draws, 8, "explicit opt-in removes parent native draws");
    assert.equal(r.optAmple.readBytes, 49_152, "opt-in trades larger reads for fewer replays");
    assert.equal(
      r.optTight.error,
      "PDF_RASTER_LIMIT",
      "opt-in may exhaust this budget; default must still succeed",
    );
    assert.equal(r.optTight.data, undefined);
    assert.equal(
      r.optTight.readBytes,
      24_576,
      "current bounded policy refuses after first pass, before the next read",
    );
    for (const [label, row] of Object.entries({
      unknown: r.unknown,
      nullStrategy: r.nullStrategy,
      referenceBounded: r.referenceBounded,
    })) {
      assert.equal(
        row.error,
        "PDF_PIXEL_INK_NOT_VERIFIED",
        `${label} must not silently select a policy`,
      );
      assert.equal(row.data, undefined);
      assert.equal(row.draws, 0, `${label} refused before native paint`);
      assert.equal(row.readBytes, 0, `${label} refused before native read`);
    }
    for (const row of [
      r.reference,
      r.defaultAmple,
      r.defaultTight,
      r.optAmple,
      r.optTight,
      r.unknown,
      r.adaptive,
      r.nullStrategy,
      r.referenceBounded,
    ]) {
      assert.equal(row.clean, true, "all scratch native bitmap areas released even after refusal");
      assert.equal(row.captureClean, true);
    }
  } finally {
    await page.close();
  }
});
