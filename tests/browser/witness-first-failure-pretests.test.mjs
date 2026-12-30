// Public synthetic integration: first shared witness failure must survive replay finally.
// Explicit numeric debt fault, not measured work. No source/limit/result override.
// Harness excerpt from composition-shared-budget-pretests; no shared-helper refactor.
// T1/T2/T3 are expected RED before repair; T4 is GREEN-before characterization.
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
  const cache = await mkdtemp(resolve(tmpdir(), "p8-composition-shared-"));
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
            const path = id.split("?")[0];
            const before = (anchor, extra) => {
              source = replaceOnce(source, anchor, extra + anchor);
            };
            if (path.endsWith("/lib/trace/record-extract/page-support.ts")) {
              const marker = "export function beginCapturedGroupWitnessObservation(";
              assert.equal(source.split(marker).length, 2, "unique witness scope");
              const at = source.indexOf(marker);
              const prefix = source.slice(0, at);
              source = source.slice(at);
              before("    apply(owner.backdrop.save, []);\n    try {", "");
              source = replaceOnce(
                source,
                "    apply(owner.backdrop.save, []);\n    try {",
                "    apply(owner.backdrop.save, []);\n    try {\n      globalThis.__WF_SAVE__?.(scratch, sharedReceiver, sharedVisit);",
              );
              before(
                "      sharedFailed = true;\n      throw error;",
                "      globalThis.__WF_FIRST__?.(error, amount);\n",
              );
              assert.equal(
                source.split("owner.backdrop.restore").length,
                2,
                "single guarded restore",
              );
              assert.equal(source.split("apply(owner.backdrop.restore, []);").length, 2);
              before(
                "      apply(owner.backdrop.restore, []);",
                "      globalThis.__WF_RESTORE__?.(scratch, sharedReceiver, sharedVisit);\n",
              );
              before(
                '    phase = "failed";\n    cleanup();',
                "    globalThis.__WF_BOUNDARY__?.(error);\n",
              );
              source = replaceOnce(
                source,
                "    cleanup();\n    throw error;",
                "    cleanup();\n    globalThis.__WF_CLEAN__?.(retained, finishHeld, scratch, error);\n    throw error;",
              );
              before(
                "    const result = Reflect.apply(owner.readFrame, target, box) as ImageData;",
                "    globalThis.__WF_IO__?.('read');\n",
              );
              before(
                "      apply(method, capture.args);",
                "      globalThis.__WF_IO__?.('paint');\n",
              );
              before(
                '        phase = "finished";\n        return Object.freeze({\n          get fullRGBAEqual()',
                "        globalThis.__WF_RECEIPT__?.();\n",
              );
              source = prefix + source;
            } else if (path.endsWith("/lib/trace/record-extract/native-transform-recipe.ts")) {
              before(
                "  return Object.freeze({\n    stats() {",
                "  globalThis.__SHARED_NATIVE_COUNTER__?.(context,()=>visits);\n",
              );
              before(
                '  const consumeVisits = accounting && data<(count: number) => void>(accounting, "consumeVisits");',
                "  globalThis.__SHARED_ACCOUNTING__?.(context, accounting, input);\n",
              );
            } else if (path.endsWith("/lib/trace/record-extract/two-pass-pixel-bridge.ts")) {
              before(
                "        const visitComposition = () => {",
                "        globalThis.__SHARED_COUNTER__?.(() => compositionVisits, COMPOSITION_VISIT_LIMIT);\n",
              );
            } else return;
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
      const trace = { mode, nativeLimits: [], plans: [], witness: [], snapshots: [], refusals: [] };
      const accountingByContext = new Map();
      const nativeVisitReaders = [];
      let readCounter, sharedLimit, firstError, faultScratch, expectedPrimary;
      let hasPrimary = false;
      let armed = false;
      globalThis.__SHARED_ACCOUNTING__ = (ctx, accounting, input) => {
        if (accounting) {
          accountingByContext.set(ctx, accounting);
          trace.nativeLimits.push(input.limits.visits);
        }
      };
      globalThis.__SHARED_NATIVE_COUNTER__ = (ctx, read) => {
        if (accountingByContext.has(ctx)) nativeVisitReaders.push(read);
      };
      globalThis.__SHARED_COUNTER__ = (read, limit) => {
        readCounter = read;
        sharedLimit = limit;
        trace.counterRegistrations = (trace.counterRegistrations ?? 0) + 1;
      };
      const drain = (scratch, receiver, consume) => {
        if (!readCounter || typeof consume !== "function" || !receiver)
          throw Error("WITNESS_ACCOUNTING_PREMISE");
        faultScratch = scratch.canvas;
        trace.beforeFault = readCounter();
        const amount = sharedLimit - trace.beforeFault;
        if (!Number.isSafeInteger(amount) || amount <= 0) throw Error("SHARED_REMAINDER_PREMISE");
        // Numeric fault through the original consumer; no budget or guard override.
        Reflect.apply(consume, receiver, [amount]);
        trace.faultAmount = amount;
        trace.exactAccepted = readCounter();
        if (trace.exactAccepted !== sharedLimit) throw Error("EXACT_DEBT_PREMISE");
        armed = true;
      };
      globalThis.__WF_SAVE__ = (scratch, receiver, consume) => {
        trace.saved = (trace.saved ?? 0) + 1;
        trace.currentReplayPaints = 0;
        trace.stage = "body";
        if (armed || !["fault", "ordinary", "undefined"].includes(mode)) return;
        drain(scratch, receiver, consume);
        if (mode === "ordinary") {
          expectedPrimary = new Error("WF_SYNTHETIC_ORDINARY_FAULT");
          hasPrimary = true;
          trace.ordinaryThrown = true;
          throw expectedPrimary;
        }
        if (mode === "undefined") {
          expectedPrimary = undefined;
          hasPrimary = true;
          trace.threwUndefined = true;
          throw undefined;
        }
      };
      globalThis.__WF_RESTORE__ = (scratch, receiver, consume) => {
        trace.restoreAttempts = (trace.restoreAttempts ?? 0) + 1;
        trace.stage = "restore";
        if (mode === "restore" && !armed) {
          if (!(trace.currentReplayPaints >= 1)) throw Error("BODY_PAINT_PREMISE");
          trace.paintsBeforeArm = trace.currentReplayPaints;
          drain(scratch, receiver, consume);
        }
        if (armed) trace.restoreAttemptsAfterArm = (trace.restoreAttemptsAfterArm ?? 0) + 1;
      };
      globalThis.__WF_FIRST__ = (error, amount) => {
        trace.refusals.push({
          message: error instanceof Error ? error.message : "NON_ERROR",
          amount,
          counter: readCounter(),
          stage: trace.stage,
        });
        if (!armed) return;
        if (trace.refusals.length === 1) {
          firstError = error;
          if (!hasPrimary) {
            expectedPrimary = firstError;
            hasPrimary = true;
          }
        }
      };
      globalThis.__WF_BOUNDARY__ = (error) => {
        if (!armed) return;
        trace.boundarySeen = true;
        trace.sameFirstError = hasPrimary && Object.is(error, expectedPrimary);
        trace.boundaryArgIsUndefined = Object.is(error, undefined);
        trace.boundaryMessage = error instanceof Error ? error.message : "NON_ERROR";
      };
      globalThis.__WF_CLEAN__ = (retained, lease, scratch, error) => {
        if (armed) {
          trace.cleanup = { retained, lease, noScratch: scratch === undefined };
          trace.sameFirstErrorAfterCleanup = hasPrimary && Object.is(error, expectedPrimary);
          trace.cleanupArgIsUndefined = Object.is(error, undefined);
        }
      };
      globalThis.__WF_IO__ = (kind) => {
        if (kind === "paint") trace.currentReplayPaints = (trace.currentReplayPaints ?? 0) + 1;
        if (armed) trace.afterFaultIO = [...(trace.afterFaultIO ?? []), kind];
      };
      globalThis.__WF_RECEIPT__ = () => {
        trace.receipts = (trace.receipts ?? 0) + 1;
        if (armed) trace.partialReceipts = (trace.partialReceipts ?? 0) + 1;
      };
      const result = {
        fixture: "synthetic-resource-depth-24.pdf",
        trace,
      };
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
            if (!accountingByContext.has(context) || !readCounter)
              throw Error("ORIGINAL_ACCOUNTING_PREMISE");
            trace.snapshots.push(readCounter());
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
        trace.nativeVisits = nativeVisitReaders.map((read) => read());
        bridge.dispose();
        bridge.dispose();
        result.retainedAfterBridge = getPixelRegionStats(budget).retainedBytes;
        outside.dispose();
        outside.dispose();
        result.retainedAfterOutside = getPixelRegionStats(budget).retainedBytes;
        disposePixelRegionBudget(budget);
        result.heldBytes = heldBytes;
        trace.finalCounter = readCounter?.();
        trace.sharedLimit = sharedLimit;
        trace.faultScratchReleased =
          !faultScratch || (faultScratch.width === 0 && faultScratch.height === 0);
        result.borrowedReleased =
          canvases.length > 0 && canvases.every((c) => c.width === 0 && c.height === 0);
        for (const key of [
          "__WF_SAVE__",
          "__WF_FIRST__",
          "__WF_RESTORE__",
          "__WF_BOUNDARY__",
          "__WF_CLEAN__",
          "__WF_IO__",
          "__WF_RECEIPT__",
          "__SHARED_ACCOUNTING__",
          "__SHARED_COUNTER__",
          "__SHARED_BEFORE_PLAN__",
          "__SHARED_PLANNER__",
          "__SHARED_WITNESS_LIMIT__",
          "__SHARED_NATIVE_CONSUME__",
          "__SHARED_NATIVE_COUNTER__",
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

function cleanup(r) {
  assert.equal(r.borrowedReleased, true);
  assert.equal(r.retainedAfterBridge, 0);
  assert.equal(r.retainedAfterOutside, 0);
  assert.equal(r.trace.faultScratchReleased, true);
}
let controlPromise;
function controlPremise() {
  return (controlPromise ??= run("control").then((r) => {
    assert.equal(r.nativePremise, true, "CONTROL_NATIVE_PREMISE");
    assert.equal(r.success, true, r.error);
    assert.deepEqual(r.frames, [true, true]);
    assert.ok(r.assessments > 0 && r.contributing > 0);
    assert.ok(r.trace.receipts > 0 && r.trace.saved > 0);
    assert.deepEqual(r.trace.refusals, []);
    assert.equal(r.trace.restoreAttempts, r.trace.saved);
    assert.equal(r.trace.sharedLimit, 32000000);
    assert.ok(r.trace.finalCounter < r.trace.sharedLimit);
    cleanup(r);
    return r;
  }));
}
test("T0 original native two-frame witness control", async () => {
  await controlPremise();
});
for (const [id, mode, outward] of [
  ["T1 body LIMIT first (RED-before)", "fault", "PDF_RASTER_LIMIT"],
  [
    "T2 ordinary first then restore LIMIT (RED-before)",
    "ordinary",
    "PDF_TWO_PASS_PIXELS_NOT_VERIFIED",
  ],
  [
    "T3 undefined first then restore LIMIT (RED-before)",
    "undefined",
    "PDF_TWO_PASS_PIXELS_NOT_VERIFIED",
  ],
  [
    "T4 body success then restore LIMIT (GREEN-before characterization)",
    "restore",
    "PDF_RASTER_LIMIT",
  ],
]) {
  test(id, async () => {
    const control = await controlPremise();
    const r = await run(mode);
    assert.equal(r.nativePremise, true, "FAULT_NATIVE_PREMISE");
    assert.ok(
      r.frames.length > 0 && r.frames.every(Boolean),
      "actual original native frame before witness",
    );
    assert.ok(r.trace.saved > 0 && r.trace.faultAmount > 0, "save succeeded before numeric fault");
    assert.equal(r.trace.sharedLimit, control.trace.sharedLimit);
    assert.equal(r.trace.exactAccepted, r.trace.sharedLimit);
    assert.equal(r.trace.refusals.length, 1, "exactly one original shared consumer refusal");
    const refusal = r.trace.refusals[0];
    assert.equal(refusal.message, "PDF_RASTER_LIMIT");
    assert.ok(refusal.amount > 0);
    assert.equal(refusal.counter, r.trace.sharedLimit);
    assert.equal(
      r.trace.restoreAttemptsAfterArm,
      1,
      "guarded restore was attempted; native restore is not required",
    );
    if (mode !== "fault") {
      assert.equal(refusal.amount, 1);
      assert.equal(refusal.stage, "restore");
    } else assert.equal(refusal.stage, "body");
    if (mode === "ordinary") assert.equal(r.trace.ordinaryThrown, true);
    if (mode === "undefined") assert.equal(r.trace.threwUndefined, true);
    if (mode === "restore") assert.ok(r.trace.paintsBeforeArm >= 1);
    assert.equal(r.trace.boundarySeen, true);
    assert.deepEqual(r.trace.afterFaultIO ?? [], []);
    assert.equal(r.trace.partialReceipts ?? 0, 0);
    assert.equal(r.success, undefined);
    assert.equal(r.assessments, undefined);
    assert.deepEqual(r.trace.cleanup, { retained: 0, lease: 0, noScratch: true });
    assert.equal(r.trace.finalCounter, r.trace.sharedLimit, "successful debt is never refunded");
    cleanup(r);
    assert.equal(r.trace.sameFirstError, true, "WITNESS_PRIMARY_FAILURE_IDENTITY");
    assert.equal(r.trace.sameFirstErrorAfterCleanup, true, "post-cleanup outward error identity");
    if (mode === "undefined") {
      assert.equal(r.trace.boundaryArgIsUndefined, true);
      assert.equal(r.trace.cleanupArgIsUndefined, true);
    }
    assert.equal(r.error, outward, "bridge classification must follow the primary failure");
  });
}
