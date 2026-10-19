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
for (const mode of ["normal", "dispose", "abort"]) {
  test("source segments bind actual public PDF native paints: " + mode, async () => {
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

          result = await observe();
          require(renders === 2 &&
            result.pixels.finalFrameVerified, "actual two-pass completion precedes metadata");
          require(typeof result.pixels.geometry ===
            "function", "SOURCE_SEGMENTS_API_MISSING: pixels.geometry");
          const records = result.pixels.geometry();
          require(Object.isFrozen(records) && records.length > 0, "owned nonempty source geometry");
          const assessment = new Map(result.pixels.assessments.map((a) => [a.paintId, a]));
          const seen = new Set();
          // Independent numeric oracle from the immutable public operator snapshot.
          // This calculates expected metadata only; the bridge supplies native binding.
          const mul = (a, b) => [
            a[0] * b[0] + a[2] * b[1],
            a[1] * b[0] + a[3] * b[1],
            a[0] * b[2] + a[2] * b[3],
            a[1] * b[2] + a[3] * b[3],
            a[0] * b[4] + a[2] * b[5] + a[4],
            a[1] * b[4] + a[3] * b[5] + a[5],
          ];
          let ctm = [1, 0, 0, 1, 0, 0];
          const stack = [],
            expected = new Map();
          source.fnArray.forEach((op, order) => {
            const a = source.argsArray[order];
            if (op === pdfjs.OPS.save) stack.push([...ctm]);
            else if (op === pdfjs.OPS.restore) ctm = stack.pop();
            else if (op === pdfjs.OPS.transform) ctm = mul(ctm, a);
            else if (op === pdfjs.OPS.constructPath) {
              const m = mul(viewport.transform, ctm);
              const point = (x, y) => [
                (m[0] * x + m[2] * y + m[4]) / viewport.width,
                (m[1] * x + m[3] * y + m[5]) / viewport.height,
              ];
              const commands = a[1][0] ?? [],
                segments = [];
              let current, start;
              for (let k = 0; k < commands.length;) {
                const code = commands[k++];
                if (code === 0) current = start = point(commands[k++], commands[k++]);
                else {
                  if (code !== 1 && code !== 4) throw Error("public oracle supports M/L/Z only");
                  const next = code === 4 ? start : point(commands[k++], commands[k++]);
                  segments.push({
                    segmentOrdinal: segments.length,
                    x0: current[0],
                    y0: current[1],
                    x1: next[0],
                    y1: next[1],
                  });
                  current = next;
                }
              }
              expected.set(order, segments);
            }
          });
          for (const row of records) {
            require(!seen.has(row.paintId), "unique geometry paint binding");
            seen.add(row.paintId);
            const a = assessment.get(row.paintId);
            require(a &&
              a.source.operatorOrder === row.operatorOrder &&
              a.source.callOrdinal === row.callOrdinal &&
              a.source.glyphOrdinal === null &&
              a.source.kind === "geometry-stroke", "geometry joins full native assessment source");
            require(Object.isFrozen(row) &&
              Object.isFrozen(row.segments) &&
              row.segments.every(Object.isFrozen), "deep frozen numeric metadata");
            const want = expected.get(row.operatorOrder);
            require(want &&
              row.segments.length === want.length &&
              row.segments.every((seg, i) =>
                ["segmentOrdinal", "x0", "y0", "x1", "y1"].every(
                  (key) => seg[key] === want[i][key],
                ),
              ), "source M/L/Z plus fixed CTM exactly matches native-bound segments");
          }
          require(records.length ===
            result.pixels.assessments.filter((a) => a.source.kind === "geometry-stroke")
              .length, "no missing stroke native call");
          if (mode === "normal") {
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            const context = canvas.getContext("2d", { willReadFrequently: true });
            await replay.render({ canvas, context, operationsFilter: () => true }).promise;
            const baseline = Reflect.apply(nativeRead, context, [0, 0, width, height]).data;
            require(baseline.length === lastFrame.length &&
              baseline.every(
                (v, i) => v === lastFrame[i],
              ), "geometry metadata preserves complete baseline RGBA");
          }
          if (mode === "abort") abort.abort();
          else bridge.dispose();
          require(rejects(() =>
            result.pixels.geometry(),
          ), "geometry capability revoked with owner lifetime");
          require(B.getPixelRegionStats(budget).retainedBytes === 0, "retained region released");
          return { checks, renders };
        } finally {
          for (const [method, original] of originals)
            CanvasRenderingContext2D.prototype[method] = original;
          bridge.dispose();
          B.disposePixelRegionBudget(budget);
          await loading.destroy();
        }
      }, mode);
      assert.equal(report.renders, 2);
      assert.ok(report.checks.length >= 8);
    } finally {
      await tab.close();
    }
  });
}
