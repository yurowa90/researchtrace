// Read-only accounting diagnostics for the preserved full-form public fixture.
// No predicate, budget, producer result, or fixture is replaced.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
const replaceOnce = (source, anchor, replacement) => {
  assert.equal(source.split(anchor).length, 2, "peak diagnostic anchor changed");
  return source.replace(anchor, replacement);
};
test("full-form mode2 marker records actual shared peak admission", async () => {
  const cache = await mkdtemp(resolve(root, "work/mode2-marker-peak-"));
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
          name: "readonly-marker-peak-accounting",
          enforce: "pre",
          transform(source, id) {
            if (!id.split("?")[0].endsWith("/lib/trace/record-extract/two-pass-pixel-bridge.ts"))
              return;
            source = replaceOnce(
              source,
              "      const reserve = (bytes: number) => {",
              `
      let diagnosticPairs = () => ({ liveCount: 0, livePeak: 0, samples: [] as unknown[] });
      let diagnosticSparsePool = 0;
      const diagnosticSnapshot = (stage: string, bytes: number, detail = {}) => {
        globalThis.__MARKER_PEAK__?.({ stage, bytes, resident, maxPeak, peak,
          witnessPool, backdropPool, groupPool, sparsePool: diagnosticSparsePool,
          sparseLive: !!sparse, pairs: diagnosticPairs(), ...detail });
      };
      const reserve = (bytes: number) => {
        diagnosticSnapshot("reserve", bytes, { exceeds: bytes > maxPeak - resident,
          stack: new Error().stack?.split("\\n").slice(1, 5).join("\\n") });`,
            );
            source = replaceOnce(
              source,
              "        const pairs: Pair[] = [];",
              `
        const pairs: Pair[] = [];
        diagnosticPairs = () => ({
          liveCount: pairs.filter(p => p.peak > 0).length,
          livePeak: pairs.reduce((n, p) => n + p.peak, 0),
          samples: pairs.filter(p => p.peak > 0).slice(0, 16).map(p => ({
            earlierPaintId: p.earlierPaintId, laterPaintId: p.laterPaintId,
            peak: p.peak, probeLive: !!p.probe, count: p.pixels.length,
          })),
        });`,
            );
            source = replaceOnce(
              source,
              "            if (helperPeak > helperHeld - helperActive) throw new Error(LIMIT);",
              `
            diagnosticSnapshot("helper-before-claim", helperPeak, {
              helperPeak, helperHeld, helperActive, roiArea, count, earlierPaintId: next.earlierPaintId,
              laterPaintId: next.laterPaintId,
            });
            if (helperPeak > helperHeld - helperActive) throw new Error(LIMIT);`,
            );
            source = replaceOnce(
              source,
              "        reserve(sparsePool);",
              `
        reserve(sparsePool);
        diagnosticSparsePool = sparsePool;`,
            );
            source = replaceOnce(
              source,
              "        release(sparsePool);",
              `
        release(sparsePool);
        diagnosticSparsePool = 0;`,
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
      return route.continue();
    });
    await page.goto(origin);
    const report = await page.evaluate(async () => {
      const { createTwoPassPixelBridge } =
        await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts");
      const { createPinnedPageReplay } =
        await import("/lib/trace/record-extract/pinned-page-replay.ts");
      const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
      const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
      const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs");
      const assets = "/trace-pdfjs/6.3.289/";
      pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
      const bridge = createTwoPassPixelBridge(document),
        canvases = [];
      const rows = [],
        helpers = [];
      let failure;
      globalThis.__MARKER_PEAK__ = (row) => {
        if (row.stage === "helper-before-claim" && helpers.length < 256) helpers.push(row);
        if (row.exceeds) failure ??= row;
        rows.push(row);
        if (rows.length > 64) rows.shift();
      };
      const result = { fixture: "synthetic-mode2-marker-consumer-normal.pdf", rows, helpers };
      let loading;
      try {
        const data = new Uint8Array(
          await (await fetch("/tests/fixtures/record-extract/pdf/" + result.fixture)).arrayBuffer(),
        );
        loading = pdfjs.getDocument({
          data,
          fontExtraProperties: true,
          isEvalSupported: false,
          verbosity: 0,
          standardFontDataUrl: assets + "standard_fonts/",
          cMapUrl: assets + "cmaps/",
          cMapPacked: true,
          wasmUrl: assets + "wasm/",
        });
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
        const output = await bridge.observePage({
          signal,
          operators: source,
          OPS: pdfjs.OPS,
          viewport,
          supportedPaints: "fill-and-stroke",
          supportedClips: "rectangular-end-path",
          supportedGeometry: "source-paths",
          resolveFont: (id) => actualPage.commonObjs.get(id),
          render({ canvas, context, operationsFilter }) {
            canvases.push(canvas);
            return replay.render({ canvas, context, operationsFilter });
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
      } catch (error) {
        result.error = String(error?.message ?? error);
      } finally {
        bridge.dispose();
        result.failure = failure;
        result.borrowedReleased =
          canvases.length > 0 && canvases.every((c) => c.width === 0 && c.height === 0);
        delete globalThis.__MARKER_PEAK__;
        await loading?.destroy();
      }
      return result;
    });
    console.log("PUBLIC_MODE2_MARKER_PEAK=" + JSON.stringify(report));
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    assert.ok(report.operators > 100, "preserved full-form fixture must be used");
    assert.ok(report.helpers.length > 0, "must reach actual pair helper admission");
    assert.equal(report.borrowedReleased, true);
    for (const row of report.helpers) {
      assert.equal(row.maxPeak, 128 * 2 ** 20);
      assert.ok(Number.isSafeInteger(row.helperPeak));
    }
    if (!report.success) {
      // Native wrappers may scrub the inner LIMIT into the public bridge code.
      // The actual reserve refusal, not that outer code, identifies the cause.
      assert.ok(
        ["PDF_RASTER_LIMIT", "PDF_TWO_PASS_PIXELS_NOT_VERIFIED"].includes(report.error),
        "only the original LIMIT or its existing scrubbed bridge error is expected",
      );
      assert.ok(report.failure, "budget failure must have an observed real reserve attempt");
      assert.ok(report.failure.bytes > report.failure.maxPeak - report.failure.resident);
      assert.ok(
        report.helpers.some(
          (row) =>
            row.helperPeak === report.failure.bytes && row.resident === report.failure.resident,
        ),
        "the failed real reservation must match an observed pair helper admission",
      );
    }
  } finally {
    await browser?.close();
    await server?.close();
    await rm(cache, { recursive: true, force: true });
  }
});
