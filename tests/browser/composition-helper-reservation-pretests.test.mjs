// Public full-form integration: future helper reservation must precede sparse allocation.
// Initial tranche: normal genuine RED + exhausted shared-budget cleanup.
// Overlap/claim and all exit paths remain pending until native helper admission succeeds.
// No predicate, budget, producer result, or fixture is replaced.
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
async function run(pressure) {
  const cache = await mkdtemp(resolve(tmpdir(), "p8-helper-reservation-"));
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
          name: "readonly-helper-reservation-accounting",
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
              "            charge(readBytes);",
              `
            charge(readBytes);
            diagnosticSnapshot("helper-before-reserve", helperPeak, {
              helperPeak, roiArea, count, earlierPaintId: next.earlierPaintId,
              laterPaintId: next.laterPaintId,
            });
            `,
            );
            source = replaceOnce(
              source,
              "        reserve(sparsePool);",
              `
        diagnosticSnapshot("sparse-before", sparsePool, { plan: pairs.map(p => {
          let l = width, t = height, r = 0, b = 0;
          for (const pixel of p.pixels) { const x = pixel % width, y = Math.floor(pixel / width);
            l = Math.min(l, x); t = Math.min(t, y); r = Math.max(r, x + 1); b = Math.max(b, y + 1); }
          return { earlier: p.earlierPaintId, later: p.laterPaintId,
            count: p.pixels.length, area: (r-l)*(b-t), pageBytes };
        }) });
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
            source = replaceOnce(
              source,
              "      const release = (bytes: number) => {",
              '      const release = (bytes: number) => {\n        diagnosticSnapshot("release", bytes);',
            );
            source = replaceOnce(
              source,
              "        const closeProbe = (pair: Pair) => {",
              '        const closeProbe = (pair: Pair) => {\n          diagnosticSnapshot("close-probe", pair.peak, { earlier: pair.earlierPaintId, later: pair.laterPaintId, probeLive: !!pair.probe });',
            );
            source = replaceOnce(
              source,
              "        const probeAfter = (event: NativeGlyphEvent, id: number) => {",
              '        const probeAfter = (event: NativeGlyphEvent, id: number) => {\n          diagnosticSnapshot("after-native", 0, { id });',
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
    const report = await page.evaluate(async (pressure) => {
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
      const heldBytes = pressure ? 60 * 2 ** 20 : 0;
      const outside = reservePixelRegionRetained(budget, heldBytes);
      const rows = [],
        helpers = [];
      let failure;
      globalThis.__MARKER_PEAK__ = (row) => {
        if (row.stage === "helper-before-reserve" && helpers.length < 256) helpers.push(row);
        if (row.exceeds) failure ??= row;
        rows.push(row);
      };
      const result = { fixture: "synthetic-mode2-marker-consumer-normal.pdf", rows, helpers };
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
            const task = replay.render({ canvas, context, operationsFilter });
            return {
              promise: task.promise.then(() => {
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
        result.failure = failure;
        result.borrowedReleased =
          canvases.length > 0 && canvases.every((c) => c.width === 0 && c.height === 0);
        delete globalThis.__MARKER_PEAK__;
        await loading?.destroy();
        await baselineLoading?.destroy();
        if (baselineCanvas) {
          baselineCanvas.width = 0;
          baselineCanvas.height = 0;
        }
      }
      return result;
    }, pressure);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    return report;
  } finally {
    await browser?.close();
    await server?.close();
    await rm(cache, { recursive: true, force: true });
  }
}

function common(r) {
  assert.equal(
    r.nativePremise,
    true,
    "NATIVE_PREMISE: independent full-form render must be opaque with ink",
  );
  assert.ok(r.operators > 100 && r.nativeBytes > 1_000_000, "FULLFORM_PREMISE: no reduced fixture");
  assert.equal(r.borrowedReleased, true, "LIFETIME: borrowed native canvas must be zeroed");
  assert.equal(
    r.retainedAfterBridge,
    r.heldBytes,
    "LIFETIME: preserve only the unrelated caller lease",
  );
  assert.equal(r.retainedAfterOutside, 0, "LIFETIME: final outside lease release exactly once");
  for (const row of r.rows) assert.equal(row.maxPeak, 128 * 2 ** 20, "fixed shared cap");
}
function plannedPeak(plan) {
  const events = new Map();
  for (const p of plan) {
    assert.ok(p.earlier < p.later && p.count > 0 && p.area > 0, "PAIR_MANIFEST_PREMISE");
    const bytes = Math.max(
      p.pageBytes + 12 * p.count + 704,
      2 * p.pageBytes + 16 * p.area + 4 * p.count + 704,
    );
    assert.ok(Number.isSafeInteger(bytes));
    for (const [id, field] of [
      [p.earlier, "start"],
      [p.later, "end"],
    ]) {
      if (!events.has(id)) events.set(id, { start: 0, end: 0 });
      events.get(id)[field] += bytes;
    }
  }
  let active = 0,
    peak = 0;
  for (const [, e] of [...events].sort((a, b) => a[0] - b[0])) {
    active += e.start;
    peak = Math.max(peak, active);
    active -= e.end;
    assert.ok(Number.isSafeInteger(active) && active >= 0);
  }
  assert.equal(active, 0);
  return peak;
}
test("full-form native helper reservation precedes sparse and succeeds within unchanged shared cap", async () => {
  const r = await run(false);
  // Emit before every premise assertion: an earlier failure must remain visible
  // without relabeling it as helper admission or weakening the success gate.
  const compact = (row) =>
    row && {
      stage: row.stage,
      bytes: row.bytes,
      resident: row.resident,
      maxPeak: row.maxPeak,
      peak: row.peak,
      exceeds: row.exceeds,
      sparsePool: row.sparsePool,
      sparseLive: row.sparseLive,
      witnessPool: row.witnessPool,
      backdropPool: row.backdropPool,
      groupPool: row.groupPool,
      livePairs: row.pairs?.liveCount,
      livePairBytes: row.pairs?.livePeak,
      helperPeak: row.helperPeak,
      earlierPaintId: row.earlierPaintId,
      laterPaintId: row.laterPaintId,
      count: row.count,
      roiArea: row.roiArea,
      stack: row.stack?.slice(0, 1600),
    };
  const sparseRows = r.rows.filter((row) => row.stage === "sparse-before");
  console.log(
    "PUBLIC_HELPER_BEFORE_PREMISES=" +
      JSON.stringify({
        error: r.error,
        success: r.success,
        nativePremise: r.nativePremise,
        operators: r.operators,
        frames: r.frames,
        borrowedReleased: r.borrowedReleased,
        retainedAfterBridge: r.retainedAfterBridge,
        retainedAfterOutside: r.retainedAfterOutside,
        rowCount: r.rows.length,
        helperCount: r.helpers.length,
        failure: compact(r.failure),
        recentReserves: r.rows
          .filter((row) => row.stage === "reserve")
          .slice(-64)
          .map(compact),
        recentBoundaries: r.rows.slice(-32).map(compact),
        helpers: r.helpers.slice(0, 8).map(compact),
        sparse: sparseRows
          .slice(0, 2)
          .map((row) => ({
            ...compact(row),
            pairCount: row.plan?.length,
            planSample: row.plan?.slice(0, 16),
          })),
      }),
  );
  common(r);
  const index = r.rows.findIndex((row) => row.stage === "sparse-before");
  assert.ok(index >= 0, "REACHABILITY: fixed manifest and sparse admission required");
  const sparse = r.rows[index],
    expected = plannedPeak(sparse.plan);
  assert.ok(
    expected > 0 && r.helpers.length > 0,
    "REACHABILITY: actual planned helper admission required",
  );
  const candidates = r.rows
    .slice(0, index)
    .filter((row) => row.stage === "reserve" && row.bytes === expected && !row.exceeds);
  console.log(
    "PUBLIC_HELPER_RESERVATION=" +
      JSON.stringify({
        expected,
        reservedCandidates: candidates.length,
        sparse: sparse.bytes,
        helperAttempts: r.helpers.length,
        failure: r.failure,
        error: r.error,
        success: r.success,
      }),
  );
  if (r.failure) {
    assert.ok(
      r.failure.bytes > r.failure.maxPeak - r.failure.resident,
      "real shared admission refusal",
    );
    assert.ok(
      r.helpers.some((h) => h.helperPeak === r.failure.bytes && h.resident === r.failure.resident),
      "REACHABILITY: normal failure must be actual helper admission, not another earlier failure",
    );
  }
  assert.ok(
    candidates.length > 0,
    "HELPER_RESERVATION_CAPABILITY_RED: planned simultaneous H has no actual pre-sparse reservation",
  );
  assert.equal(
    r.error,
    undefined,
    "HELPER_RESERVATION_NATIVE_RED: full-form helper must fit without raising cap",
  );
  assert.equal(r.success, true);
  assert.deepEqual(
    r.frames,
    [true, true],
    "both normal native frames must equal independent full-form baseline",
  );
});
test("exhausted shared budget rejects without consuming the caller lease and cleans native canvases", async () => {
  const r = await run(true);
  common(r);
  assert.notEqual(r.success, true);
  assert.ok(["PDF_RASTER_LIMIT", "PDF_TWO_PASS_PIXELS_NOT_VERIFIED"].includes(r.error));
  assert.ok(
    r.failure,
    "BUDGET_PREMISE: actual shared reserve failure required, not generic rejection",
  );
  assert.ok(r.failure.bytes > r.failure.maxPeak - r.failure.resident);
  console.log(
    "PUBLIC_HELPER_BUDGET_REFUSAL=" +
      JSON.stringify({
        bytes: r.failure.bytes,
        resident: r.failure.resident,
        maxPeak: r.failure.maxPeak,
        held: r.heldBytes,
        error: r.error,
      }),
  );
});
