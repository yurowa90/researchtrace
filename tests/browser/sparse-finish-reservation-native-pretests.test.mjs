// Public native full-form only. Boundary faults consume the ORIGINAL shared ledger.
// Vite instrumentation observes original retain/release; no cap or verdict is replaced.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
const replaceOnce = (source, anchor, replacement) => {
  assert.equal(source.split(anchor).length, 2, "peak diagnostic anchor changed");
  return source.replace(anchor, replacement);
};
async function run(mode) {
  const cache = await mkdtemp(resolve(tmpdir(), "p8-sparse-finish-native-"));
  let server, browser;
  try {
    server = await createServer({
      configFile: false,
      root,
      cacheDir: cache,
      optimizeDeps: { noDiscovery: true },
      server: { host: "127.0.0.1", port: 0 },
      logLevel: "error",
      plugins: [
        {
          name: "sparse-finish-accounting-observation",
          enforce: "pre",
          transform(source, id) {
            const path = id.split("?")[0];
            const before = (anchor, extra) => {
              source = replaceOnce(source, anchor, extra + anchor);
            };
            if (!path.endsWith("/lib/trace/record-extract/two-pass-pixel-bridge.ts")) return;
            before(
              "        sparseFinishStage = true;",
              "        globalThis.__FINISH_FRAME__?.(verification.final);\n",
            );
            before(
              "              reserve(bytes);\n              sparseFinishExtra = bytes;",
              "              globalThis.__FINISH_RETAIN_BEFORE__?.(bytes, () => resident, maxPeak, reserve, release);\n",
            );
            before(
              "              sparseFinishExtra = bytes;",
              "              globalThis.__FINISH_RETAIN_AFTER__?.(bytes, resident);\n",
            );
            before(
              "              sparseFinishExtra = 0;\n              release(bytes);",
              "              globalThis.__FINISH_RELEASE_BEFORE__?.(bytes, resident);\n",
            );
            source = replaceOnce(
              source,
              "              sparseFinishExtra = 0;\n              release(bytes);",
              "              sparseFinishExtra = 0;\n              release(bytes);\n              globalThis.__FINISH_RELEASE_AFTER__?.(bytes, resident);",
            );
            before(
              "          sparseFinishStage = false;",
              "          globalThis.__FINISH_END__?.();\n",
            );
            return { code: source, map: null };
          },
        },
      ],
    });
    await server.listen();
    const origin = server.resolvedUrls.local[0];
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage(),
      external = [],
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(origin).origin) {
        external.push(url.origin);
        return route.abort();
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Peak accounting</title>",
        });
      if (url.pathname.startsWith("/work/")) return route.abort();
      return route.continue();
    });
    await page.goto(origin);
    const report = await page.evaluate(async (mode) => {
      const { createTwoPassPixelBridge } =
        await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts");
      const { createPinnedPageReplay } =
        await import("/lib/trace/record-extract/pinned-page-replay.ts");
      const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
      const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
      const {
        createPixelRegionBudget,
        reservePixelRegionRetained,
        getPixelRegionStats,
        disposePixelRegionBudget,
      } = await import("/lib/trace/record-extract/pixel-region-index.ts");
      const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs");
      const assets = "/trace-pdfjs/6.3.289/";
      pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
      const bridge = createTwoPassPixelBridge(document),
        canvases = [],
        budget = createPixelRegionBudget();
      const heldBytes = 0;
      const outside = reservePixelRegionRetained(budget, heldBytes);
      const trace = { mode, attempts: [], acquired: [], releases: [], returned: [] };
      let faultBytes = 0,
        releaseFault;
      globalThis.__FINISH_FRAME__ = (frame) => {
        trace.frameBytes = frame.length;
        if (mode === "mismatch") {
          trace.changed = { before: frame[0], after: frame[0] ^ 1 };
          frame[0] ^= 1;
        }
      };
      globalThis.__FINISH_RETAIN_BEFORE__ = (bytes, read, limit, reserve, release) => {
        const before = read();
        if (trace.attempts.length !== 0) throw Error("MULTIPLE_FINISH_LEASE_PREMISE");
        if (mode === "exact" || mode === "short") {
          const remaining = bytes - (mode === "short" ? 1 : 0);
          faultBytes = limit - before - remaining;
          if (!Number.isSafeInteger(faultBytes) || faultBytes <= 0)
            throw Error("FAULT_HEADROOM_PREMISE");
          reserve(faultBytes);
          releaseFault = () => {
            release(faultBytes);
            trace.faultReturned = faultBytes;
            faultBytes = 0;
          };
        }
        trace.attempts.push({ bytes, before, resident: read(), limit, remaining: limit - read() });
      };
      globalThis.__FINISH_RETAIN_AFTER__ = (bytes, resident) =>
        trace.acquired.push({ bytes, resident });
      globalThis.__FINISH_RELEASE_BEFORE__ = (bytes, resident) =>
        trace.releases.push({ bytes, resident });
      globalThis.__FINISH_RELEASE_AFTER__ = (bytes, resident) =>
        trace.returned.push({ bytes, resident });
      globalThis.__FINISH_END__ = () => {
        trace.ends = (trace.ends ?? 0) + 1;
        releaseFault?.();
        releaseFault = undefined;
      };
      const result = { fixture: "synthetic-mode2-marker-consumer-normal.pdf", trace };
      let loading, baselineLoading, baselineCanvas, output;
      try {
        const data = new Uint8Array(
          await (await fetch("/tests/fixtures/record-extract/pdf/" + result.fixture)).arrayBuffer(),
        );
        const options = {
          fontExtraProperties: true,
          isEvalSupported: false,
          verbosity: 0,
          standardFontDataUrl: assets + "standard_fonts/",
          cMapUrl: assets + "cmaps/",
          cMapPacked: true,
          wasmUrl: assets + "wasm/",
        };
        baselineLoading = pdfjs.getDocument({ ...options, data: data.slice() });
        loading = pdfjs.getDocument({ ...options, data: data.slice() });
        const baselinePage = await (await baselineLoading.promise).getPage(2);
        const baselineViewport = baselinePage.getViewport({ scale: 1 });
        baselineCanvas = document.createElement("canvas");
        baselineCanvas.width = baselineViewport.width;
        baselineCanvas.height = baselineViewport.height;
        const baselineContext = baselineCanvas.getContext("2d", { willReadFrequently: true });
        await baselinePage.render({
          canvas: baselineCanvas,
          canvasContext: baselineContext,
          viewport: baselineViewport,
        }).promise;
        const nativeRGBA = baselineContext.getImageData(
          0,
          0,
          baselineCanvas.width,
          baselineCanvas.height,
        ).data;
        result.nativePremise =
          nativeRGBA.some((v, i) => i % 4 !== 3 && v !== 255) &&
          nativeRGBA.every((v, i) => i % 4 !== 3 || v === 255);
        result.nativeBytes = nativeRGBA.length;
        result.frames = [];
        const pdf = await loading.promise,
          actualPage = await pdf.getPage(2);
        const viewport = actualPage.getViewport({ scale: 1 });
        const raw = await actualPage.getOperatorList(),
          source = snapshotPdfOperators(raw, pdfjs.OPS.constructPath);
        result.operators = raw.fnArray.length;
        const refs = new Set();
        raw.fnArray.forEach((op, i) => {
          if (op === pdfjs.OPS.setFont) refs.add(raw.argsArray[i][0]);
        });
        await Promise.all(
          [...refs].map((id) => new Promise((done) => actualPage.commonObjs.get(id, done))),
        );
        const signal = new AbortController().signal;
        const replay = createPinnedPageReplay({
          page: actualPage,
          source,
          OPS: pdfjs.OPS,
          viewport,
          signal,
        });
        output = await bridge.observePage({
          signal,
          regionBudget: budget,
          operators: source,
          OPS: pdfjs.OPS,
          viewport,
          supportedPaints: "fill-and-stroke",
          supportedClips: "rectangular-end-path",
          supportedGeometry: "source-paths",
          resolveFont: (id) => actualPage.commonObjs.get(id),
          render({ canvas, context, operationsFilter }) {
            canvases.push(canvas);
            let task;
            try {
              task = replay.render({ canvas, context, operationsFilter });
            } catch (e) {
              trace.nativeRenderError = e.message;
              throw e;
            }
            return {
              promise: task.promise
                .catch((e) => {
                  trace.nativeRenderError = e.message;
                  throw e;
                })
                .then(() => {
                  const actual = context.getImageData(0, 0, canvas.width, canvas.height).data;
                  result.frames.push(
                    actual.length === nativeRGBA.length &&
                      actual.every((v, i) => v === nativeRGBA[i]),
                  );
                }),
              cancel: () => task.cancel(),
            };
          },
          getTextPaints: () =>
            collectPageStructure(
              source,
              {
                page: 2,
                width: viewport.width,
                height: viewport.height,
                transform: viewport.transform,
              },
              pdfjs.OPS,
              replay.getRecordedBBoxes(),
              { sourceRules: true },
            ).textPaints ?? [],
        });
        result.success = output.pixels.finalFrameVerified;
        result.assessments = output.pixels.assessments.length;
        result.contributing = output.pixels.assessments.filter((a) =>
          output.pixels.glyphGroupContribution(a.paintId),
        ).length;
      } catch (error) {
        result.error = String(error?.message ?? error);
      } finally {
        bridge.dispose();
        bridge.dispose();
        result.retainedAfterBridge = getPixelRegionStats(budget).retainedBytes;
        outside.dispose();
        outside.dispose();
        result.retainedAfterOutside = getPixelRegionStats(budget).retainedBytes;
        disposePixelRegionBudget(budget);
        result.heldBytes = heldBytes;
        trace.faultOutstanding = faultBytes;
        result.borrowedReleased =
          canvases.length > 0 && canvases.every((c) => c.width === 0 && c.height === 0);
        for (const key of [
          "__FINISH_FRAME__",
          "__FINISH_RETAIN_BEFORE__",
          "__FINISH_RETAIN_AFTER__",
          "__FINISH_RELEASE_BEFORE__",
          "__FINISH_RELEASE_AFTER__",
          "__FINISH_END__",
        ])
          delete globalThis[key];
        await loading?.destroy();
        await baselineLoading?.destroy();
        if (baselineCanvas) {
          baselineCanvas.width = 0;
          baselineCanvas.height = 0;
        }
      }
      return result;
    }, mode);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    return report;
  } finally {
    await browser?.close();
    await server?.close();
    await rm(cache, { recursive: true, force: true });
  }
}

// Native glyph coverage changes the size of the sparse comparison buffer.
// Fixed per-host observations from the public fixture, never from the run under test.
const finishBytes = process.platform === "linux" ? 122_486 : 191_132;

function premise(r) {
  console.log("PUBLIC_SPARSE_FINISH=" + JSON.stringify(r));
  assert.equal(r.nativePremise, true, "independent native opaque nonblank baseline");
  assert.equal(r.nativeBytes, 3_150_000);
  assert.ok(r.operators > 100);
  assert.deepEqual(
    r.frames,
    [true, true],
    "both actual native frames equal baseline before finish fault",
  );
  assert.equal(r.trace.frameBytes, 3_150_000);
  assert.equal(r.trace.attempts.length, 1, "actual bridge finish callback reached exactly once");
  assert.equal(
    r.trace.attempts[0].bytes,
    finishBytes,
    "observed extra from original sparse finish calculation",
  );
  assert.equal(r.trace.attempts[0].limit, 134_217_728);
  assert.equal(r.trace.ends, 1);
  assert.equal(r.trace.faultOutstanding, 0);
  assert.equal(r.borrowedReleased, true);
  assert.equal(r.retainedAfterBridge, 0);
  assert.equal(r.retainedAfterOutside, 0);
}
function oneLease(r) {
  const t = r.trace,
    a = t.attempts[0];
  assert.deepEqual(t.acquired, [{ bytes: a.bytes, resident: a.resident + a.bytes }]);
  assert.deepEqual(
    t.releases,
    t.acquired,
    "no unrelated shared allocation during synchronous comparison",
  );
  assert.deepEqual(
    t.returned,
    [{ bytes: a.bytes, resident: a.resident }],
    "one exact shared refund including failure",
  );
}
test("native sparse finish exact shared remainder reserves one lease and publishes unchanged provenance", async () => {
  const r = await run("exact");
  premise(r);
  oneLease(r);
  assert.equal(r.trace.attempts[0].remaining, finishBytes);
  assert.ok(r.trace.faultReturned > 0);
  assert.equal(r.error, undefined);
  assert.equal(r.success, true);
  assert.equal(r.assessments, 640);
  assert.equal(r.contributing, 12);
});
test("native sparse finish one byte short rejects original shared reservation without refund or partial result", async () => {
  const r = await run("short");
  premise(r);
  assert.equal(r.trace.attempts[0].remaining, finishBytes - 1);
  assert.ok(r.trace.faultReturned > 0);
  assert.equal(r.error, "PDF_RASTER_LIMIT");
  assert.deepEqual(r.trace.acquired, []);
  assert.deepEqual(r.trace.releases, []);
  assert.deepEqual(r.trace.returned, []);
  assert.equal(r.success, undefined);
  assert.equal(r.assessments, undefined);
});
test("native sparse finish real final-frame mismatch returns successful lease once and publishes nothing", async () => {
  const r = await run("mismatch");
  premise(r);
  oneLease(r);
  assert.notEqual(r.trace.changed.before, r.trace.changed.after);
  assert.equal(r.error, "PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
  assert.equal(r.success, undefined);
  assert.equal(r.assessments, undefined);
});
