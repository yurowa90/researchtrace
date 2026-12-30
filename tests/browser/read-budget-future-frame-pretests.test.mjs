// Public synthetic whole reader path. Floors are future consumption limits,
// not reserved/read bytes. Support still charges its actual stats after return.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import { ruledRecordFixture } from "../fixtures/record-extract/ruled-corpus.mjs";
const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, cache, origin;
before(async () => {
  cache = await mkdtemp(resolve(tmpdir(), "p8-future-read-floor-"));
  server = await createServer({
    root,
    configFile: false,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
    plugins: [
      {
        name: "future-read-floor-numeric-observation",
        enforce: "pre",
        transform(source, id) {
          if (!id.split("?")[0].endsWith("/lib/trace/record-extract/two-pass-pixel-bridge.ts"))
            return;
          const once = (a, b) => {
            assert.equal(source.split(a).length, 2, "future floor observation anchor: " + a);
            source = source.replace(a, b);
          };
          once(
            "        support = observePageSupport({",
            `        support = ((args) => {
     globalThis.__futureFloor?.("support", width, height, reads, READ_LIMIT, args.limits.readBytes);
     return observePageSupport(args);
   })({`,
          );
          once(
            "witnessObservation = beginCapturedGroupWitnessObservation({",
            `witnessObservation = ((args) => {
     globalThis.__futureFloor?.("witness", width, height, reads, READ_LIMIT, args.limits.readBytes);
     return beginCapturedGroupWitnessObservation(args);
   })({`,
          );
          once(
            "                            return readAllowance(pageBytes);",
            `                            const beforeSelection = reads;
                            const allowance = readAllowance(pageBytes);
                            globalThis.__finishSelectionLedger?.(beforeSelection, reads);
                            globalThis.__futureFloor?.("finish", width, height, reads, READ_LIMIT, allowance);
                            return allowance;`,
          );
          once(
            "        charge(support.stats.readBytes);",
            `        globalThis.__supportPostCharge?.(support.stats.readBytes, reads);
        charge(support.stats.readBytes);`,
          );
          return { code: source, map: null };
        },
      },
    ],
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
test("normal public mode2 reader leaves two/one mandatory native frames outside subordinate read budgets", async () => {
  const page = await browser.newPage(),
    external = [],
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.origin !== new URL(origin).origin) {
      external.push(u.origin);
      return r.abort();
    }
    if (u.pathname.startsWith("/work/")) return r.abort();
    if (u.pathname === "/")
      return r.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Future native frame budget</title>",
      });
    return r.continue();
  });
  try {
    await page.goto(origin);
    const report = await page.evaluate(async (context) => {
      const observations = [],
        supportCharges = [],
        finishSelectionLedger = [];
      globalThis.__finishSelectionLedger = (before, after) =>
        finishSelectionLedger.push({ before, after });
      globalThis.__futureFloor = (stage, width, height, spent, limit, supplied) =>
        observations.push({ stage, width, height, spent, limit, supplied });
      globalThis.__supportPostCharge = (bytes, before) => supportCharges.push({ bytes, before });
      const { createObservedRecordReader } =
        await import("/lib/trace/record-extract/observed-read.ts");
      const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs"),
        assets = "/trace-pdfjs/6.3.289/";
      pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
      const reader = createObservedRecordReader(document, pdfjs);
      const bytes = await (
        await fetch("/tests/fixtures/record-extract/pdf/synthetic-native-mode2-small-2022.pdf")
      ).arrayBuffer();
      const options = {
        fontExtraProperties: true,
        isEvalSupported: false,
        verbosity: 0,
        cMapUrl: assets + "cmaps/",
        cMapPacked: true,
        standardFontDataUrl: assets + "standard_fonts/",
        wasmUrl: assets + "wasm/",
        iccUrl: assets + "iccs/",
      };
      const baselineLoading = pdfjs.getDocument({
        ...options,
        data: new Uint8Array(bytes.slice(0)),
      });
      const loading = pdfjs.getDocument({ ...options, data: new Uint8Array(bytes.slice(0)) });
      const nativeRead = CanvasRenderingContext2D.prototype.getImageData;
      let pdf,
        baseline,
        result,
        error,
        destroyCalls = 0;
      const frameObservers = [],
        frameObservationErrors = [];
      const oracle = [],
        frameMatches = [],
        renders = [],
        canvases = [],
        contexts = [];
      try {
        baseline = await baselineLoading.promise;
        pdf = await loading.promise;
        for (let number = 1; number <= baseline.numPages; number++) {
          const p = await baseline.getPage(number),
            viewport = p.getViewport({ scale: 1 }),
            canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          await p.render({ canvas, canvasContext: ctx, viewport }).promise;
          oracle.push(
            new Uint8ClampedArray(
              Reflect.apply(nativeRead, ctx, [0, 0, canvas.width, canvas.height]).data,
            ),
          );
          canvas.width = canvas.height = 0;
        }
        const getPage = pdf.getPage.bind(pdf),
          wrapped = new WeakSet();
        pdf.getPage = async (number) => {
          const p = await getPage(number);
          if (!wrapped.has(p)) {
            wrapped.add(p);
            const render = p.render.bind(p);
            p.render = (options) => {
              renders.push(number);
              canvases.push(options.canvas);
              contexts.push(options.canvasContext);
              const task = render(options),
                promise = task.promise;
              // Preserve PDF.js task identity and _internalRenderTask. The
              // pinned replay authenticates its original operator-list binding.
              frameObservers.push(
                promise
                  .then(() => {
                    const { canvas, canvasContext: ctx } = options;
                    const actual = Reflect.apply(nativeRead, ctx, [
                      0,
                      0,
                      canvas.width,
                      canvas.height,
                    ]).data;
                    const expected = oracle[number - 1];
                    frameMatches.push({
                      page: number,
                      bytes: actual.length,
                      equal:
                        actual.length === expected.length &&
                        actual.every((v, i) => v === expected[i]),
                    });
                  })
                  .catch((e) => {
                    frameObservationErrors.push(String(e?.message ?? e));
                  }),
              );
              return task;
            };
          }
          return p;
        };
        const destroy = typeof pdf.destroy === "function" ? pdf.destroy.bind(pdf) : undefined;
        pdf.destroy = (...args) => {
          destroyCalls++;
          return destroy?.(...args);
        };
        result = await reader.read(
          pdf,
          { ...context, layoutVersion: "TRACE-auto-2" },
          new AbortController().signal,
        );
      } catch (e) {
        error = e.message;
      } finally {
        await reader.destroy();
      }
      await Promise.all(frameObservers);
      const report = {
        frameObservationErrors,
        error,
        result,
        pages: pdf?.numPages,
        renders,
        frameMatches,
        observations,
        supportCharges,
        finishSelectionLedger,
        destroyCalls,
        nativeReleased:
          canvases.length > 0 && canvases.every((c) => c.width === 0 && c.height === 0),
        methodsRestored: contexts.every((ctx) =>
          [
            "fillText",
            "strokeText",
            "clip",
            "save",
            "restore",
            "letterSpacing",
            "wordSpacing",
          ].every((key) => !Object.hasOwn(ctx, key)),
        ),
      };
      await loading.destroy();
      await baselineLoading.destroy();
      return report;
    }, ruledRecordFixture().context);
    assert.equal(
      report.error,
      undefined,
      "PREMISE: original public reader must complete before assessing a floor",
    );
    assert.deepEqual(
      report.frameObservationErrors,
      [],
      "native frame observation must finish without errors",
    );
    assert.equal(report.result.identity, "matched");
    assert.deepEqual(
      report.result.data.grades.map((r) => r.rawScore),
      [90, 82, null, null],
    );
    assert.deepEqual(
      report.result.data.attendance.map((r) => r.schoolDays),
      [190, 110],
    );
    assert.deepEqual(
      report.renders,
      Array.from({ length: report.pages }, (_, i) => [i + 1, i + 1]).flat(),
    );
    assert.equal(report.frameMatches.length, report.pages * 2);
    assert.ok(
      report.frameMatches.every((f) => f.bytes > 0 && f.equal),
      "both actual native frames equal independent original PDF RGBA",
    );
    assert.equal(report.destroyCalls, 0);
    assert.equal(report.nativeReleased, true);
    assert.equal(report.methodsRestored, true);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    assert.ok(report.observations.some((r) => r.stage === "support"));
    assert.ok(report.observations.some((r) => r.stage === "witness"));
    assert.ok(report.observations.some((r) => r.stage === "finish"));
    assert.ok(report.finishSelectionLedger.length > 0);
    assert.ok(
      report.finishSelectionLedger.every((r) => r.before === r.after),
      "finish selection neither charges nor refunds reads",
    );
    assert.ok(
      report.supportCharges.length > 0 && report.supportCharges.every((r) => r.bytes > 0),
      "support remains actual post-return stats charging",
    );
    console.log(
      JSON.stringify({
        futureFrameReadPublicLedger: report.observations,
        supportPostCharges: report.supportCharges,
      }),
    );
    for (const row of report.observations) {
      const frameBytes = 4 * row.width * row.height,
        floor = (row.stage === "support" ? 2 : 1) * frameBytes;
      assert.equal(row.limit, 768 * 2 ** 20, "candidate cumulative read policy");
      assert.ok(Number.isSafeInteger(frameBytes) && frameBytes > 0);
      assert.ok(row.supplied <= 512 * 2 ** 20, "producer local ceiling remains 512MiB");
      assert.ok(row.limit - row.spent - row.supplied >= floor, "mandatory future bytes remain");
      assert.equal(
        row.supplied,
        Math.min(512 * 2 ** 20, row.limit - row.spent - floor),
        `FUTURE_FRAME_FLOOR_RED: ${row.stage} leaves ${floor} real future bytes unconsumed`,
      );
    }
  } finally {
    await page.close();
  }
});
