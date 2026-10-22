// Public native full-form, images enabled. Explicit negative working-ledger pressure.
// Not a natural reproduction of any private document. No cap/source/verdict replacement.
// The two cases differ by one byte of original available workspace, not by a raised limit.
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
  const cache = await mkdtemp(resolve(tmpdir(), "p8-pass-one-workspace-"));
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
          name: "pass-one-workspace-observation",
          enforce: "pre",
          transform(source, id) {
            const path = id.split("?")[0];
            const before = (anchor, extra) => {
              source = replaceOnce(source, anchor, extra + anchor);
            };
            if (path.endsWith("/lib/trace/record-extract/native-transform-recipe.ts")) {
              source = replaceOnce(
                source,
                "  const latch = (error: unknown) => {",
                "  const latch = (error: unknown) => {\n    globalThis.__WORK_FAILURE__?.('native-transform-latch', error);",
              );
              return { code: source, map: null };
            }
            if (path.endsWith("/lib/trace/record-extract/page-support.ts")) {
              source = replaceOnce(
                source,
                "function fail(): never {",
                "function fail(): never {\n  globalThis.__WORK_FAILURE__?.('page-support-reject', new Error('PDF_PAGE_SUPPORT_NOT_VERIFIED'));",
              );
              return { code: source, map: null };
            }
            if (!path.endsWith("/lib/trace/record-extract/two-pass-pixel-bridge.ts")) return;
            before(
              "        revokeClosedBudget(regionBudget);\n        regionLifetime?.dispose();",
              "        globalThis.__WORK_FAILURE__?.('bridge-outer', error);\n",
            );
            before(
              "        support = observePageSupport({",
              "        globalThis.__WORK_SUPPORT__?.('before', {resident,reads,maxPeak});\n",
            );
            before(
              "        charge(support.stats.readBytes);",
              "        globalThis.__WORK_SUPPORT__?.('after', {resident,reads,maxPeak});\n",
            );
            before(
              source.includes("          reserve(passFixedBytes);")
                ? "          reserve(passFixedBytes);"
                : "          reserve(pageBytes + imageSnapshotPool + geometryCallPool + rawTextEntries * 2048);",
              "          globalThis.__WORK_FIXED__?.({pass, fixed:pageBytes+imageSnapshotPool+geometryCallPool+rawTextEntries*2048,pageBytes,resident,maxPeak});\n",
            );
            before(
              source.includes("        const available = maxPeak - resident;")
                ? "        const available = maxPeak - resident;"
                : "        const sparsePool = Math.max(",
              "        globalThis.__WORK_PRESSURE__?.({resident,maxPeak,pageBytes,paintCount:paints.length,helper:!!helperHeld},reserve,release);\n",
            );
            before(
              "        reserve(sparsePool);",
              "        globalThis.__WORK_POOL__?.({sparsePool,resident,maxPeak,pageBytes});\n",
            );
            source = replaceOnce(
              source,
              "                    const initial = read(event.context, 0, 0, width, height);",
              "                    globalThis.__WORK_PREAMBLE__?.({pass,resident,maxPeak,pageBytes});\n                    const initial = read(event.context, 0, 0, width, height);\n                    globalThis.__WORK_PREAMBLE_OK__?.(pass);",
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
      const trace = { mode, fixed: [], preambles: [], preambleOK: [] };
      let faultBytes = 0,
        releaseFault;
      globalThis.__WORK_FAILURE__ = (phase, error) => {
        trace.failures ??= [];
        if (trace.failures.length >= 4) return;
        const code = /^PDF_[A-Z_]+$/.test(error?.message ?? "") ? error.message : "NON_PDF_ERROR";
        const sites = String(error?.stack ?? "")
          .split("\n")
          .filter((line) =>
            /\/(native-transform-recipe|page-support|two-pass-pixel-bridge)\.ts/.test(line),
          )
          .slice(0, 5)
          .map((line) => line.replace(/https?:\/\/[^/]+/g, ""));
        trace.failures.push({ phase, code, name: error?.name, detail: error?.message, sites });
      };
      globalThis.__WORK_SUPPORT__ = (phase, counters) => {
        (trace.support ??= []).push({ phase, ...counters });
      };
      globalThis.__WORK_FIXED__ = (row) => trace.fixed.push(row);
      globalThis.__WORK_PRESSURE__ = (row, reserve, release) => {
        if (trace.pressure) throw Error("REPEATED_POOL_SELECTION");
        const F = trace.fixed[0]?.fixed;
        const T = 2 * Math.ceil(row.pageBytes / 4 / 8) + 40 * row.paintCount;
        const H = row.pageBytes;
        // Natural image-enabled control, plus one explicit byte of pressure.
        // The old pool already prevents the original pass1 fixed reservation.
        const bytes = mode === "one-byte-pressure" ? 1 : 0;
        const available = row.maxPeak - row.resident - bytes;
        reserve(bytes);
        faultBytes = bytes;
        releaseFault = () => {
          release(bytes);
          faultBytes = 0;
        };
        const oldPool = Math.max(
          0,
          Math.min(64 * 2 ** 20, Math.floor(available / 2)) - (row.helper ? H : 0),
        );
        trace.pressure = {
          ...row,
          F,
          T,
          H,
          bytes,
          available,
          oldPool,
          expectedMaximum: Math.min(oldPool, Math.max(0, available - F - T - H)),
        };
      };
      globalThis.__WORK_POOL__ = (row) => {
        trace.pool = row;
      };
      globalThis.__WORK_PREAMBLE__ = (row) => trace.preambles.push(row);
      globalThis.__WORK_PREAMBLE_OK__ = (pass) => trace.preambleOK.push(pass);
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
          supportedImages: "bitmap-xobject",
          resolveImage: (id) => {
            const key = replay.resolveImageID(id);
            return key.startsWith("g_") ? actualPage.commonObjs.get(key) : actualPage.objs.get(key);
          },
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
        releaseFault?.();
        releaseFault = undefined;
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
          "__WORK_FAILURE__",
          "__WORK_SUPPORT__",
          "__WORK_FIXED__",
          "__WORK_PRESSURE__",
          "__WORK_POOL__",
          "__WORK_PREAMBLE__",
          "__WORK_PREAMBLE_OK__",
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

for (const mode of ["natural-image-enabled", "one-byte-pressure"])
  test(`pass1 fixed/sideband/full-frame headroom (${mode})`, async () => {
    const r = await run(mode);
    console.log("PUBLIC_PASS1_WORKSPACE=" + JSON.stringify(r));
    assert.equal(r.nativePremise, true, "independent opaque nonblank public native baseline");
    assert.equal(r.frames[0], true, "pass0 actual native frame equals independent baseline");
    assert.equal(r.trace.fixed.length, 2, "both native passes entered original fixed reservation");
    assert.equal(r.trace.fixed[0].fixed, r.trace.fixed[1].fixed);
    const p = r.trace.pressure;
    assert.equal(
      p?.bytes,
      mode === "one-byte-pressure" ? 1 : 0,
      "original shared ledger pressure is explicit",
    );
    assert.equal(r.trace.pool.resident, p.resident + p.bytes);
    assert.equal(r.trace.pool.maxPeak, 256 * 2 ** 20, "images-enabled fixed global cap unchanged");
    assert.equal(r.trace.faultOutstanding, 0);
    assert.equal(r.borrowedReleased, true);
    assert.equal(r.retainedAfterBridge, 0);
    assert.equal(r.retainedAfterOutside, 0);
    if (r.trace.pool.sparsePool > p.expectedMaximum) {
      assert.equal(
        r.trace.preambleOK.includes(1),
        false,
        "old planner must fail at selected preamble",
      );
      assert.ok(
        r.trace.fixed[1].resident + p.F > p.maxPeak,
        "natural control fails at original pass1 fixed reservation",
      );
      assert.equal(r.error, "PDF_RASTER_LIMIT");
    }
    assert.ok(r.trace.pool.sparsePool <= p.oldPool, "never enlarge old sparse pool");
    assert.ok(
      r.trace.pool.sparsePool <= p.expectedMaximum,
      "GENUINE_PLAN_RED: reserve F/T/H headroom before sparse selection",
    );
    const observedPreambleBytes = r.trace.preambles[0].resident - r.trace.fixed[0].resident - p.F;
    assert.ok(
      Number.isSafeInteger(observedPreambleBytes) && observedPreambleBytes >= p.H,
      "native observer retains its actual bitmap and preamble records in addition to F",
    );
    const completeInitialMaximum = Math.max(
      0,
      Math.min(p.oldPool, p.available - p.F - p.T - p.H - observedPreambleBytes),
    );
    assert.ok(
      r.trace.pool.sparsePool <= completeInitialMaximum,
      "NATIVE_PREAMBLE_PLAN_RED: leave observed native preamble plus original full-frame read",
    );
    assert.equal(
      r.trace.preambles.length,
      2,
      "PASS1_PREAMBLE_REACHABILITY: native observer workspace must fit before initial read",
    );
    assert.equal(r.trace.preambles[1].pageBytes, r.nativeBytes);
    assert.deepEqual(
      r.trace.preambleOK,
      [0, 1],
      "new plan must complete original full-frame preamble read",
    );
    assert.deepEqual(
      r.frames,
      [true, true],
      "success-only: both actual frames match native baseline",
    );
    assert.equal(r.error, undefined);
    assert.equal(r.success, true);
    assert.equal(r.assessments, 640);
    assert.equal(r.contributing, 12);
  });
