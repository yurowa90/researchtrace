import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";

// Standalone public-module integration, not the school UI or live Google.
const root = fileURLToPath(new URL("../../", import.meta.url));

// Observe real owned allocations; never modify bytes, budgets, source or native calls.
const regionCleanupFault = {
  name: "public-retained-allocation-observer",
  enforce: "pre",
  transform(source, id) {
    if (id.split("?")[0] !== resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts"))
      return;
    const stroke = "strokeOffLine.set(paint.source.paintId, retained);";
    const numeric = "release(regionExtra - region.stats.retainedBytes);";
    const clear = "strokeOffLine.clear();";
    for (const anchor of [stroke, numeric, clear])
      assert.equal(source.split(anchor).length, 2, "unique retained observation seam");
    return {
      code: source
        .replace(
          stroke,
          stroke + " globalThis.__RETAINED_OBSERVATIONS__?.strokes.push(32 + retained.byteLength);",
        )
        .replace(
          numeric,
          numeric +
            " globalThis.__RETAINED_OBSERVATIONS__?.numeric.push(region.stats.retainedBytes);",
        )
        .replace(
          clear,
          "globalThis.__RETAINED_OBSERVATIONS__?.clears.push(strokeOffLine.size); " + clear,
        ),
      map: null,
    };
  },
};

let server, browser, origin, cache;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/ink-browser-cache-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    plugins: [regionCleanupFault],
    optimizeDeps: { noDiscovery: true },
    server: { host: "127.0.0.1", port: 0 },
    logLevel: "error",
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

// Region ownership contracts. Public PDF only. No registry/parser proof is claimed.
for (const mode of ["two-live-pages", "shared-query-failure-clears-both-pages"]) {
  test("shared document budget retains actual stroke pixels: " + mode, async () => {
    const tab = await browser.newPage();
    try {
      await tab.route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== new URL(origin).origin) return route.abort();
        if (url.pathname === "/")
          return route.fulfill({
            contentType: "text/html",
            body: "<!doctype html><title>Public region contracts</title>",
          });
        return route.continue();
      });
      await tab.goto(origin);
      const report = await tab.evaluate(async (mode) => {
        globalThis.__REGION_CLEANUP_FAULT__ = mode === "cleanup-failure";
        globalThis.__REGION_CLEANUP_RETAINED__ = 0;
        const { createTwoPassPixelBridge } =
          await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts");
        const { createPinnedPageReplay } =
          await import("/lib/trace/record-extract/pinned-page-replay.ts");
        const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
        const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
        const B = await import("/lib/trace/record-extract/pixel-region-index.ts");
        const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs");
        const assets = "/trace-pdfjs/6.3.289/";
        pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
        const data = new Uint8Array(
          await (
            await fetch("/tests/fixtures/record-extract/pdf/synthetic-native-2022.pdf")
          ).arrayBuffer(),
        );
        const loading = pdfjs.getDocument({
          data,
          fontExtraProperties: true,
          isEvalSupported: false,
          verbosity: 0,
          standardFontDataUrl: assets + "standard_fonts/",
          cMapUrl: assets + "cmaps/",
          cMapPacked: true,
          wasmUrl: assets + "wasm/",
        });
        const bridge = createTwoPassPixelBridge(document);
        const budget = B.createPixelRegionBudget(
          mode === "shared-query-failure-clears-both-pages" ? { queries: 0 } : undefined,
        );
        const abort = new AbortController();
        const nativeRead = CanvasRenderingContext2D.prototype.getImageData;
        const nativePut = CanvasRenderingContext2D.prototype.putImageData;
        const originals = new Map();
        const contexts = new Map();
        const samples = [];
        let renders = 0;
        const checks = [];
        const require = (condition, label) => {
          if (!condition) throw Error(label);
          checks.push(label);
        };
        const rejects = (fn) => {
          try {
            fn();
            return false;
          } catch {
            return true;
          }
        };
        for (const method of ["fillText", "strokeText"]) {
          const original = CanvasRenderingContext2D.prototype[method];
          originals.set(method, original);
          CanvasRenderingContext2D.prototype[method] = function (...args) {
            const pass = contexts.get(this);
            const w = this.canvas.width,
              h = this.canvas.height;
            const before = pass ? Reflect.apply(nativeRead, this, [0, 0, w, h]).data : null;
            const ret = Reflect.apply(original, this, args);
            if (pass) {
              const after = Reflect.apply(nativeRead, this, [0, 0, w, h]).data;
              const changed = [];
              for (let p = 0; p < w * h; p++)
                if ([0, 1, 2, 3].some((k) => before[p * 4 + k] !== after[p * 4 + k]))
                  changed.push(p);
              samples.push({ pass, method, args: [...args], changed });
            }
            return ret;
          };
        }
        try {
          const pdf = await loading.promise;
          let page = await pdf.getPage(1);
          let raw = await page.getOperatorList();
          let source = snapshotPdfOperators(raw, pdfjs.OPS.constructPath);
          let viewport = page.getViewport({ scale: 1 });
          // Deliberately vary the render domain, not the transform or source geometry.
          if (mode === "fractional") {
            viewport.width += 0.5;
            viewport.height += 0.5;
          }
          const refs = new Set();
          raw.fnArray.forEach((op, i) => {
            if (op === pdfjs.OPS.setFont) refs.add(raw.argsArray[i][0]);
          });
          await Promise.all(
            [...refs].map((id) => new Promise((done) => page.commonObjs.get(id, done))),
          );
          let replay = createPinnedPageReplay({
            page,
            source,
            OPS: pdfjs.OPS,
            viewport,
            signal: abort.signal,
          });
          const observe = () =>
            bridge.observePage({
              supportedPaints: "fill-and-stroke",
              supportedClips: "rectangular-end-path",
              supportedGeometry: "source-paths",
              regionBudget: budget,
              operators: source,
              OPS: pdfjs.OPS,
              viewport,
              signal: abort.signal,
              resolveFont: (id) => page.commonObjs.get(id),
              render({ canvas, context, operationsFilter }) {
                const pass = ++renders;
                contexts.set(context, pass);
                const task = replay.render({ canvas, context, operationsFilter });
                return {
                  cancel: () => task.cancel(),
                  promise: task.promise.then(() => {
                    if (mode === "final-pixel" && pass === 2)
                      Reflect.apply(nativePut, context, [
                        new ImageData(new Uint8ClampedArray([128, 128, 128, 255]), 1, 1),
                        0,
                        0,
                      ]);
                  }),
                };
              },
              getTextPaints: () =>
                collectPageStructure(
                  source,
                  {
                    page: 1,
                    width: viewport.width,
                    height: viewport.height,
                    transform: viewport.transform,
                  },
                  pdfjs.OPS,
                  replay.getRecordedBBoxes(),
                ).textPaints ?? [],
            });

          globalThis.__RETAINED_OBSERVATIONS__ = { strokes: [], numeric: [], clears: [] };
          const results = [],
            snapshots = [];
          for (let pageNumber = 1; pageNumber <= 2; pageNumber++) {
            // Distinct public PDF pages; prior output remains live under the same budget.
            if (pageNumber === 2) {
              page = await pdf.getPage(2);
              raw = await page.getOperatorList();
              source = snapshotPdfOperators(raw, pdfjs.OPS.constructPath);
              viewport = page.getViewport({ scale: 1 });
              const pageRefs = new Set();
              raw.fnArray.forEach((op, i) => {
                if (op === pdfjs.OPS.setFont) pageRefs.add(raw.argsArray[i][0]);
              });
              await Promise.all(
                [...pageRefs].map((id) => new Promise((done) => page.commonObjs.get(id, done))),
              );
              replay = createPinnedPageReplay({
                page,
                source,
                OPS: pdfjs.OPS,
                viewport,
                signal: abort.signal,
              });
            }
            results.push(await observe());
            const record = globalThis.__RETAINED_OBSERVATIONS__;
            snapshots.push({
              reported: B.getPixelRegionStats(budget).retainedBytes,
              strokeBytes: record.strokes.reduce((sum, n) => sum + n, 0),
              numericBytes: record.numeric.reduce((sum, n) => sum + n, 0),
              numericPages: record.numeric.length,
              strokeAllocations: record.strokes.length,
            });
          }
          require(renders === 4, "two actual two-pass observations completed");
          require(results.every(
            (r) => r.pixels.finalFrameVerified && r.pixels.passes === 2,
          ), "both final frames verified");
          require(snapshots[0].numericPages === 1 &&
            snapshots[1].numericPages === 2, "numeric allocations observed for both pages");
          require(snapshots[0].strokeAllocations > 0 &&
            snapshots[1].strokeAllocations >
              snapshots[0].strokeAllocations, "actual owned stroke allocations accumulate");
          if (mode === "shared-query-failure-clears-both-pages") {
            for (const r of results)
              require(r.pixels.geometry().length >
                0, "both page capabilities live before shared failure");
            const observations = globalThis.__RETAINED_OBSERVATIONS__;
            require(observations.clears.every(
              (size) => size === 0,
            ), "no live stroke map cleared before fault");
            let failure;
            try {
              results[1].pixels.visit([0, 0, 1, 1], "support", () => {});
            } catch (error) {
              failure = error.message;
            }
            require(failure ===
              "PDF_RASTER_LIMIT", "second page triggers actual shared query limit");
            require(B.getPixelRegionStats(budget).retainedBytes ===
              0, "shared failure returns logical retained accounting");
            // Inspect numeric observations BEFORE touching the first capability
            // or disposing the bridge; neither may perform the missing cleanup.
            const nonemptyClears = observations.clears.filter((size) => size > 0);
            require(nonemptyClears.length ===
              2, "same-bridge shared failure clears both live stroke maps immediately");
            require(nonemptyClears.reduce((sum, size) => sum + size, 0) ===
              snapshots[1].strokeAllocations, "every allocated stroke map entry was cleared");
            for (const r of results)
              require(rejects(() =>
                r.pixels.geometry(),
              ), "shared failure revokes both capabilities");
            return { checks, renders, snapshots };
          }
          for (const r of results) {
            require(r.pixels.geometry().length > 0, "both source capabilities remain live");
            let hits = 0;
            r.pixels.visit([0, 0, 1, 1], "support", () => hits++);
            require(hits > 0, "both retained region capabilities remain live");
          }
          // Snapshot accounting before disposal; evaluate assertions after cleanup
          // so failure cannot obscure the release check.
          bridge.dispose();
          require(B.getPixelRegionStats(budget).retainedBytes ===
            0, "document disposal releases shared retained storage once");
          for (const r of results)
            require(rejects(() => r.pixels.geometry()), "disposed page capability revoked");
          return { checks, renders, snapshots };
        } finally {
          globalThis.__RETAINED_OBSERVATIONS__ = undefined;
          for (const [method, original] of originals)
            CanvasRenderingContext2D.prototype[method] = original;
          bridge.dispose();
          B.disposePixelRegionBudget(budget);
          await loading.destroy();
        }
      }, mode);
      assert.equal(report.renders, 4);
      assert.equal(report.snapshots.length, 2);
      for (const [i, snapshot] of report.snapshots.entries()) {
        assert.ok(snapshot.strokeBytes > 0);
        assert.ok(
          snapshot.reported >= snapshot.numericBytes + snapshot.strokeBytes,
          "page " +
            (i + 1) +
            " shared retained excludes owned stroke allocations: " +
            JSON.stringify(snapshot),
        );
      }
      assert.ok(report.snapshots[1].reported > report.snapshots[0].reported);
    } finally {
      await tab.close();
    }
  });
}
