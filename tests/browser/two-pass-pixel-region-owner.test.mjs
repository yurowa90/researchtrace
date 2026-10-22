import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";

// Standalone public-module integration, not the school UI or live Google.
const root = fileURLToPath(new URL("../../", import.meta.url));

// Test-only fault after the real support disposal; never grants evidence.
const regionCleanupFault = {
  name: "public-region-cleanup-fault",
  enforce: "pre",
  transform(source, id) {
    if (id.split("?")[0] !== resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts"))
      return;
    const anchor = "support?.dispose();";
    assert.equal(source.split(anchor).length, 2, "cleanup seam must occur exactly once");
    return {
      code: source.replace(
        anchor,
        anchor +
          ' if (globalThis.__REGION_CLEANUP_FAULT__) { globalThis.__REGION_CLEANUP_RETAINED__ = region?.stats.retainedBytes ?? 0; throw new Error("SYNTHETIC_REGION_CLEANUP_FAILURE"); }',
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
for (const mode of [
  "normal",
  "fractional",
  "dispose",
  "abort",
  "callback-dispose",
  "final-pixel",
  "shared-budget",
  "invalid-query",
  "rect-getter-reentry",
  "cleanup-failure",
]) {
  test("two-pass region owner on public PDF: " + mode, async () => {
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
            await fetch("/tests/fixtures/record-extract/pdf/synthetic-glyph-clamp.pdf")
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
          mode === "shared-budget" ? { queries: 1 } : undefined,
        );
        const abort = new AbortController();
        const nativeRead = CanvasRenderingContext2D.prototype.getImageData;
        const nativePut = CanvasRenderingContext2D.prototype.putImageData;
        const originals = new Map();
        const contexts = new Map();
        const samples = [];
        let renders = 0,
          result,
          second,
          lastFrame,
          baselineDifferences = null;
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
          const pdf = await loading.promise,
            page = await pdf.getPage(1);
          const raw = await page.getOperatorList();
          const source = snapshotPdfOperators(raw, pdfjs.OPS.constructPath);
          const viewport = page.getViewport({ scale: 1 });
          // Deliberately vary the render domain, not the transform or source geometry.
          if (mode === "fractional") {
            viewport.width += 0.5;
            viewport.height += 0.5;
          }
          const width = Math.ceil(viewport.width),
            height = Math.ceil(viewport.height);
          const refs = new Set();
          raw.fnArray.forEach((op, i) => {
            if (op === pdfjs.OPS.setFont) refs.add(raw.argsArray[i][0]);
          });
          await Promise.all(
            [...refs].map((id) => new Promise((done) => page.commonObjs.get(id, done))),
          );
          const replay = createPinnedPageReplay({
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
                    lastFrame = Reflect.apply(nativeRead, context, [0, 0, width, height]).data;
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
          let observeError = null;
          try {
            result = await observe();
          } catch (e) {
            observeError = e.message;
          }
          if (mode === "cleanup-failure") {
            require(renders === 2, "cleanup fault follows both native passes");
            require(globalThis.__REGION_CLEANUP_RETAINED__ >
              0, "region existed at post-disposal fault seam");
            require(B.getPixelRegionStats(budget).peakBytes >
              0, "region allocation contributed peak");
            require(!result && !!observeError, "cleanup fault withholds output");
            require(B.getPixelRegionStats(budget).retainedBytes ===
              0, "cleanup failure releases region ownership");
            return { checks, renders, phase: "behavior", observeError };
          }
          if (mode === "final-pixel") {
            require(!result && !!observeError, "final mismatch rejects before output");
            require(B.getPixelRegionStats(budget).retainedBytes ===
              0, "failed observation retains no region");
            return { checks, renders, phase: "behavior", observeError };
          }
          require(!!result, "real two-pass accepted: " + observeError);
          // Separate API absence from behavioral failure in test diagnostics.
          if (typeof result.pixels.visit !== "function")
            throw Error("REGION_API_MISSING: pixels.visit");
          require(result.pixels.finalFrameVerified &&
            result.pixels.passes === 2, "full-frame verified");
          require(result.pixels.stats.regionRetainedBytes > 0, "page owns retained region bytes");
          const all = (rect) => {
            const ids = [];
            result.pixels.visit(rect, "clipped", (id) => ids.push(id));
            return ids;
          };
          if (mode === "rect-getter-reentry") {
            const pixels = result.pixels;
            const rect = [0, 0, 1, 1];
            let getterCalls = 0,
              innerRejected = false,
              callbacks = 0;
            Object.defineProperty(rect, 0, {
              get() {
                getterCalls++;
                try {
                  pixels.visit([0, 0, 1, 1], "clipped", () => {
                    callbacks++;
                  });
                } catch {
                  innerRejected = true;
                }
                return 0;
              },
            });
            const outerRejected = rejects(() =>
              pixels.visit(rect, "clipped", () => {
                callbacks++;
              }),
            );
            require(getterCalls === 1, "rect accessor reached once");
            require(innerRejected, "getter nested visit rejected even when caught");
            require(outerRejected &&
              callbacks === 0, "getter reentry poisons outer visit before callbacks");
            require(rejects(() => pixels.assessments), "reentry revokes assessments getter");
            require(rejects(() => pixels.finalFrameVerified), "reentry revokes final-frame getter");
            require(rejects(() => pixels.stats), "reentry revokes pixel stats getter");
            require(rejects(() => result.glyphs), "reentry revokes glyph getter");
            require(rejects(() => result.layoutItems), "reentry revokes layout getter");
            require(rejects(() => result.pixels), "reentry revokes result pixel getter");
          } else if (mode === "shared-budget") {
            const retained = B.getPixelRegionStats(budget).retainedBytes;
            second = await observe();
            require(typeof second.pixels.visit === "function", "second page has query");
            require(B.getPixelRegionStats(budget).retainedBytes >
              retained, "shared retained accumulates");
            all([0, 0, 1, 1]);
            require(rejects(() =>
              second.pixels.visit([0, 0, 1, 1], "clipped", () => {}),
            ), "shared query cap rejects");
            require(rejects(() => all([0, 0, 1, 1])), "shared exhaustion revokes first page");
          } else if (mode === "dispose" || mode === "abort" || mode === "callback-dispose") {
            if (mode === "dispose") bridge.dispose();
            if (mode === "abort") abort.abort();
            if (mode === "callback-dispose")
              require(rejects(() =>
                result.pixels.visit([0, 0, 1, 1], "clipped", () => bridge.dispose()),
              ), "callback disposal rejects active visit");
            require(rejects(() => all([0, 0, 1, 1])), "revoked query rejects");
            bridge.dispose();
            bridge.dispose();
            require(B.getPixelRegionStats(budget).retainedBytes === 0, "retained releases once");
          } else if (mode === "invalid-query") {
            require(rejects(() =>
              all([1, 0, Number.MIN_VALUE, 1]),
            ), "collapsed normalized bounds rejected");
          } else {
            const ids = all([0, 0, 1, 1]);
            const assessments = result.pixels.assessments;
            require(ids.length > 0 &&
              new Set(ids).size === ids.length, "unique nonempty paint hits");
            require(ids.every((id) =>
              assessments.some((a) => a.paintId === id),
            ), "query paint IDs join assessments");
            const text = assessments.filter(
              (a) => a.source.kind === "text-fill" || a.source.kind === "text-stroke",
            );
            const actual = samples.filter((s) => s.pass === 2);
            const first = samples.filter((s) => s.pass === 1);
            require(actual.length === text.length &&
              first.length === actual.length, "native text and source count align");
            const glyphPaints = result.glyphs.flatMap((g) => g.paints);
            require(glyphPaints.length === actual.length, "glyph call count aligns");
            for (let i = 0; i < actual.length; i++) {
              require(JSON.stringify(actual[i].args) ===
                JSON.stringify(first[i].args), "native text args preserved");
              const pixels = actual[i].changed;
              if (!pixels.length) continue;
              const pixel = pixels[Math.floor(pixels.length / 2)],
                x = pixel % width,
                y = Math.floor(pixel / width);
              const dx = Math.min(1, viewport.width - x),
                dy = Math.min(1, viewport.height - y);
              const found = all([
                (x + dx / 4) / viewport.width,
                (y + dy / 4) / viewport.height,
                dx / 2 / viewport.width,
                dy / 2 / viewport.height,
              ]);
              require(found.includes(
                text[i].paintId,
              ), "native changed pixel joins exact source paint");
              const left = Math.min(...pixels.map((p) => p % width)),
                top = Math.min(...pixels.map((p) => Math.floor(p / width)));
              const right = Math.min(viewport.width, Math.max(...pixels.map((p) => p % width)) + 1);
              const bottom = Math.min(
                viewport.height,
                Math.max(...pixels.map((p) => Math.floor(p / width))) + 1,
              );
              const expected = [
                left / viewport.width,
                top / viewport.height,
                (right - left) / viewport.width,
                (bottom - top) / viewport.height,
              ];
              require(JSON.stringify(glyphPaints[i].bbox) ===
                JSON.stringify(expected), "glyph bbox uses original viewport pixel-square oracle");
            }
            const baseline = document.createElement("canvas");
            baseline.width = width;
            baseline.height = height;
            const ctx = baseline.getContext("2d", { willReadFrequently: true });
            await replay.render({ canvas: baseline, context: ctx, operationsFilter: () => true })
              .promise;
            const bytes = Reflect.apply(nativeRead, ctx, [0, 0, width, height]).data;
            baselineDifferences = 0;
            for (let i = 0; i < bytes.length; i++)
              if (bytes[i] !== lastFrame[i]) baselineDifferences++;
            require(baselineDifferences === 0, "baseline full RGBA preserved");
          }
          bridge.dispose();
          require(B.getPixelRegionStats(budget).retainedBytes ===
            0, "all region ownership released");
          return { checks, renders, phase: "behavior", baselineDifferences };
        } finally {
          for (const [method, original] of originals)
            CanvasRenderingContext2D.prototype[method] = original;
          bridge.dispose();
          B.disposePixelRegionBudget(budget);
          await loading.destroy();
        }
      }, mode);
      assert.equal(report.phase, "behavior");
      assert.ok(report.checks.length >= 2, JSON.stringify(report));
      if (mode === "normal" || mode === "fractional") assert.equal(report.baselineDifferences, 0);
    } finally {
      await tab.close();
    }
  });
}
