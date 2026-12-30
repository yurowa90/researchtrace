// Current-checkout shared remainder vs witness/replay8M. Public synthetic data only.
// Numeric shared-limit observation does not approve a policy increase on main.
// Candidate native constructor32M is distinct from per-replay/witness8M.
// Exact lower-caller cumulative16M/+1 is covered by native-transform-resource-policy-pretests;
// this file preserves a real native CTM control at constructor32M before +1 refusal.
// Direct consumption is an explicit counter fault, not measured work or raised limits.
// No product source edits: Vite hooks observe original arguments/closures; only the
// named negative fault invokes the original consumeVisits to spend existing budget.
// Existing planner8M+1: trace-extract-p8-planner-fused-validation/subset-fusion.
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
  const cache = await mkdtemp(resolve(tmpdir(), "p8-component-budget-"));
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
            if (path.endsWith("/lib/trace/record-extract/native-transform-recipe.ts")) {
              before(
                '  const consumeVisits = accounting && data<(count: number) => void>(accounting, "consumeVisits");',
                "  globalThis.__SHARED_ACCOUNTING__?.(context, accounting, input);\n",
              );
            } else if (path.endsWith("/lib/trace/record-extract/page-support.ts")) {
              const boundary = "export function beginCapturedGroupWitnessObservation(input:";
              assert.equal(source.split(boundary).length, 2, "WITNESS_FUNCTION_ANCHOR");
              const start = source.indexOf(boundary),
                head = source.slice(0, start);
              let tail = source.slice(start);
              tail = replaceOnce(
                tail,
                '  const visitLimit = integer(data<number>(limits, "visits"), 0, 8_000_000);',
                '  globalThis.__COMPONENT_WITNESS_ENTER__?.(data<number>(limits, "visits"));\n  const visitLimit = integer(data<number>(limits, "visits"), 0, 8_000_000);',
              );
              tail = replaceOnce(
                tail,
                "  const visit = (amount = 1) => {",
                "  const visit = (amount = 1) => {\n    globalThis.__COMPONENT_WITNESS_VISIT__?.({ amount, visits, reads });",
              );
              const preflight =
                "  if (12 * pixels + 4 * g > readLimit || n + g + pixels > visitLimit) throw new Error(LIMIT);";
              tail = replaceOnce(
                tail,
                preflight,
                '  globalThis.__COMPONENT_WITNESS_PREFLIGHT__?.({ phase:"before", n, g, pixels, readLimit, visitLimit });\n' +
                  preflight +
                  '\n  globalThis.__COMPONENT_WITNESS_PREFLIGHT__?.({ phase:"passed", n, g, pixels, readLimit, visitLimit });',
              );
              source = head + tail;
            } else if (path.endsWith("/lib/trace/record-extract/text-composition-plan.ts")) {
              before("  let resident = 0,", "  globalThis.__SHARED_PLANNER__?.(input);\n");
            } else if (path.endsWith("/lib/trace/record-extract/two-pass-pixel-bridge.ts")) {
              before(
                "        if (error instanceof Error && error.message === LIMIT) throw new Error(LIMIT);",
                "        globalThis.__SHARED_CAUGHT__?.(error);\n",
              );
              source = source.replace(
                /throw (new Error\(LIMIT\)|createInternalResourceError\(\))/gu,
                (match, expression, offset) => {
                  const line = source.slice(0, offset).split("\n").length;
                  return `throw (globalThis.__SHARED_LIMIT_SITE__?.(${line}), ${expression})`;
                },
              );
              before("                  consumeVisits(count) {", "");
              source = source.replace(
                "                  consumeVisits(count) {",
                "                  consumeVisits(count) {\n                    globalThis.__SHARED_NATIVE_CONSUME__?.(count, compositionVisits);",
              );
              before(
                "        const visitComposition = () => {",
                "        globalThis.__SHARED_COUNTER__?.(() => compositionVisits, () => COMPOSITION_VISIT_LIMIT);\n",
              );
              before(
                "            plan = planTextCompositions({",
                "            globalThis.__SHARED_BEFORE_PLAN__?.();\n",
              );
              before(
                "          // Existing pair probes consume this fixed future allowance separately.",
                "          globalThis.__COMPONENT_BEFORE_WITNESS__?.(futurePairVisits+paints.length*2+witnessGroups.length*4);\n",
              );
              before(
                "          if (!Number.isSafeInteger(witnessVisitLimit) || witnessVisitLimit <= 0)",
                "          globalThis.__SHARED_WITNESS_LIMIT__?.({ limit:witnessVisitLimit, counter:compositionVisits, future:futurePairVisits+paints.length*2+witnessGroups.length*4 });\n",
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
      if (mode === "individual-caps") {
        const N = await import("/lib/trace/record-extract/native-transform-recipe.ts");
        const P = await import("/lib/trace/record-extract/page-support.ts");
        const canvases = [],
          make = () => {
            const c = document.createElement("canvas");
            c.width = 16;
            c.height = 16;
            canvases.push(c);
            return c.getContext("2d");
          };
        const source = make(),
          target = make(),
          oracle = make(),
          actual = make();
        const tuple = (c) => {
          const m = c.getTransform();
          return [m.a, m.b, m.c, m.d, m.e, m.f];
        };
        const result = {};
        let tracker, lease, observation;
        try {
          oracle.translate(2.5, 3.25);
          tracker = N.observeNativeTransforms({
            context: source,
            limits: { nodes: 100, depth: 100, bytes: 1024 * 1024, visits: 32_000_000 },
          });
          result.constructorLimitAccepted = 32_000_000;
          source.translate(2.5, 3.25);
          const token = N.captureNativeTransform(source);
          N.replayNativeTransform(token, target, { visits: 8_000_000 });
          result.nativePremise = JSON.stringify(tuple(target)) === JSON.stringify(tuple(oracle));
          const before = tuple(target);
          try {
            N.replayNativeTransform(token, target, { visits: 8_000_001 });
            result.replayRaisedAccepted = true;
          } catch (e) {
            result.replayError = e.message;
          }
          result.targetUnchanged = JSON.stringify(tuple(target)) === JSON.stringify(before);
          tracker.dispose();
          result.nativeRetained = tracker.stats().retainedBytes;
          const fresh = make();
          try {
            const unexpected = N.observeNativeTransforms({
              context: fresh,
              limits: { nodes: 100, depth: 100, bytes: 1024 * 1024, visits: 32_000_001 },
            });
            result.setupRaisedAccepted = true;
            unexpected.dispose();
          } catch (e) {
            result.setupError = e.message;
          }
          actual.fillStyle = "#fff";
          actual.fillRect(0, 0, 16, 16);
          actual.fillStyle = "#000";
          const owner = P.createPageSupportOwner(document);
          lease = P.createPageCapture({ owner, width: 16, height: 16 });
          const input = {
            owner,
            context: actual,
            paintIds: [0],
            groups: [{ groupId: 7, paintIds: [0], witnessPixels: [17] }],
            limits: { readBytes: 3076, peakBytes: 1024 * 1024, visits: 8_000_000 },
          };
          observation = P.beginCapturedGroupWitnessObservation(input);
          const { paint } = lease.captureFrom(
            { id: 0, method: "fillRect", args: [1, 1, 2, 2] },
            actual,
          );
          observation.append(paint);
          actual.fillRect(1, 1, 2, 2);
          const receipt = observation.finish();
          result.witnessPremise = {
            equal: receipt.fullRGBAEqual,
            status: receipt.groups[0].status,
            different: receipt.groups[0].differentWitnessPixels,
          };
          observation.dispose();
          result.witnessRetained = observation.stats().retainedBytes;
          let reads = 0;
          const proto = CanvasRenderingContext2D.prototype,
            d = Object.getOwnPropertyDescriptor(proto, "getImageData");
          // The owner captures its method before this change; site-level entry
          // observation below proves rejection before any witness visit/read.
          globalThis.__COMPONENT_WITNESS_VISIT__ = () => {
            reads++;
          };
          try {
            const unexpected = P.beginCapturedGroupWitnessObservation({
              ...input,
              limits: { ...input.limits, visits: 8_000_001 },
            });
            result.witnessRaisedAccepted = true;
            unexpected.dispose();
          } catch (e) {
            result.witnessError = e.message;
          }
          result.raisedWitnessWork = reads;
          result.nativeReadDescriptorUnchanged =
            Object.getOwnPropertyDescriptor(proto, "getImageData").value === d.value;
          return result;
        } finally {
          observation?.dispose();
          lease?.dispose();
          tracker?.dispose();
          delete globalThis.__COMPONENT_WITNESS_VISIT__;
          for (const c of canvases) c.width = c.height = 0;
        }
      }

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
      const trace = { mode, nativeLimits: [], plans: [], witness: [], snapshots: [] };
      globalThis.__SHARED_CAUGHT__ = (error) => {
        trace.caughtStack = typeof error?.stack === "string" ? error.stack : "UNKNOWN";
      };
      globalThis.__SHARED_LIMIT_SITE__ = (line) => {
        trace.limitSites ??= [];
        trace.limitSites.push(line);
      };
      const accountingByContext = new Map();
      let originalOperationStarted = false;
      globalThis.__SHARED_NATIVE_CONSUME__ = (count, counter) => {
        if (originalOperationStarted && mode === "exact-shared") {
          trace.realOperationAttempts ??= [];
          trace.realOperationAttempts.push({ count, counter });
        }
      };
      let readCounter,
        actualAccounting,
        injected = false;
      globalThis.__SHARED_COUNTER__ = (read, limit) => {
        readCounter = read;
        trace.sharedLimit = limit();
        if (!Number.isSafeInteger(trace.sharedLimit) || trace.sharedLimit <= 0)
          throw Error("SHARED_LIMIT_OBSERVATION_PREMISE");
        trace.counterRegistrations = (trace.counterRegistrations ?? 0) + 1;
      };
      globalThis.__SHARED_ACCOUNTING__ = (ctx, accounting, input) => {
        if (accounting) {
          accountingByContext.set(ctx, accounting);
          trace.nativeLimits.push(input.limits.visits);
        }
      };
      const consumeTo = (value) => {
        trace.beforeFault = readCounter();
        const amount = value - trace.beforeFault;
        if (!Number.isSafeInteger(amount) || amount < 0) throw Error("SHARED_FAULT_PREMISE");
        try {
          actualAccounting.consumeVisits(amount);
          trace.exactAccepted = readCounter();
        } catch (e) {
          trace.faultError = e.message;
          throw e;
        }
      };
      trace.witnessEntries = [];
      trace.witnessAttempts = [];
      trace.witnessPreflight = [];
      globalThis.__COMPONENT_WITNESS_PREFLIGHT__ = (row) => trace.witnessPreflight.push(row);
      globalThis.__COMPONENT_WITNESS_ENTER__ = (limit) => trace.witnessEntries.push(limit);
      globalThis.__COMPONENT_WITNESS_VISIT__ = (row) => {
        trace.witnessAttempts.push(row);
        if (trace.witnessAttempts.length > 64) trace.witnessAttempts.shift();
      };
      globalThis.__COMPONENT_BEFORE_WITNESS__ = (future) => {
        if (injected) throw Error("DUPLICATE_FAULT_PREMISE");
        injected = true;
        trace.future = future;
        trace.requestedLocal = mode === "future-zero" ? 0 : 250_000;
        consumeTo(trace.sharedLimit - future - trace.requestedLocal);
      };
      globalThis.__SHARED_BEFORE_PLAN__ = () => {
        if (mode === "small-remainder" && !injected) {
          injected = true;
          consumeTo(trace.sharedLimit - 100);
        }
      };
      globalThis.__SHARED_PLANNER__ = (input) =>
        trace.plans.push({ limit: input.limits.visits, counter: readCounter() });
      globalThis.__SHARED_WITNESS_LIMIT__ = (row) => trace.witness.push(row);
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
            actualAccounting = accountingByContext.get(context);
            if (!actualAccounting || !readCounter) throw Error("ORIGINAL_ACCOUNTING_PREMISE");
            trace.snapshots.push(readCounter());
            if (mode === "exact-shared" && !injected) {
              injected = true;
              consumeTo(trace.sharedLimit);
              try {
                actualAccounting.consumeVisits(1);
                trace.nextAccepted = true;
              } catch (e) {
                trace.nextError = e.message;
                trace.afterRefusal = readCounter();
              }
            }
            originalOperationStarted = true;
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
        trace.finalCounter = readCounter?.();
        result.borrowedReleased =
          canvases.length > 0 && canvases.every((c) => c.width === 0 && c.height === 0);
        for (const key of [
          "__SHARED_ACCOUNTING__",
          "__SHARED_COUNTER__",
          "__SHARED_BEFORE_PLAN__",
          "__SHARED_PLANNER__",
          "__SHARED_WITNESS_LIMIT__",
          "__SHARED_NATIVE_CONSUME__",
          "__COMPONENT_WITNESS_PREFLIGHT__",
          "__COMPONENT_WITNESS_ENTER__",
          "__COMPONENT_WITNESS_VISIT__",
          "__COMPONENT_BEFORE_WITNESS__",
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

for (const mode of ["witness-small", "future-zero"])
  test(`original witness shared remainder with future work reserved: ${mode}`, async () => {
    const r = await run(mode);
    console.log("PUBLIC_COMPONENT_BUDGET=" + JSON.stringify(r));
    assert.equal(r.nativePremise, true);
    assert.ok(r.operators > 100 && r.nativeBytes > 1_000_000);
    assert.equal(r.frames[0], true, "independent first-pass full-frame native premise");
    assert.equal(r.trace.counterRegistrations, 1);
    assert.ok(Number.isSafeInteger(r.trace.sharedLimit) && r.trace.sharedLimit > 0);
    assert.equal(
      r.trace.faultError,
      undefined,
      "original shared consume must accept the requested admitted boundary",
    );
    assert.ok(r.trace.future > 0, "public full-form contains actual planned future work");
    assert.equal(
      r.trace.exactAccepted,
      r.trace.sharedLimit - r.trace.future - r.trace.requestedLocal,
    );
    assert.equal(r.trace.witness.length, 1);
    assert.equal(
      r.trace.witness[0].limit,
      r.trace.requestedLocal,
      "future allowance cannot be lent to witness",
    );
    assert.equal(r.trace.witness[0].future, r.trace.future);
    if (mode === "witness-small") {
      assert.deepEqual(
        r.trace.witnessEntries,
        [250_000],
        "REACHABILITY: original native witness receives smaller local limit",
      );
      assert.equal(
        r.trace.witnessPreflight.length,
        1,
        "original witness rejects at minimum-work preflight",
      );
      const preflight = r.trace.witnessPreflight[0];
      assert.equal(preflight.phase, "before");
      assert.equal(preflight.visitLimit, 250_000);
      assert.ok(
        12 * preflight.pixels + 4 * preflight.g <= preflight.readLimit,
        "read allowance is sufficient at the same original branch",
      );
      assert.ok(
        preflight.n + preflight.g + preflight.pixels > preflight.visitLimit,
        "real constructor minimum work exceeds the unchanged small allowance",
      );
      assert.deepEqual(
        r.trace.witnessAttempts,
        [],
        "minimum-work refusal precedes all witness visit loops",
      );
    } else
      assert.deepEqual(
        r.trace.witnessEntries,
        [],
        "zero allowance refuses before original witness construction",
      );
    assert.ok(["PDF_RASTER_LIMIT", "PDF_TWO_PASS_PIXELS_NOT_VERIFIED"].includes(r.error));
    assert.notEqual(r.success, true);
    assert.equal(r.assessments, undefined);
    assert.equal(r.borrowedReleased, true);
    assert.equal(r.retainedAfterBridge, 0);
    assert.equal(r.retainedAfterOutside, 0);
    assert.ok(
      r.trace.finalCounter >= r.trace.exactAccepted && r.trace.finalCounter <= r.trace.sharedLimit,
    );
  });
test("candidate native constructor32M+1 and original replay/witness8M+1 reject after native controls", async () => {
  const r = await run("individual-caps");
  console.log("PUBLIC_INDIVIDUAL_CAPS=" + JSON.stringify(r));
  assert.equal(r.constructorLimitAccepted, 32_000_000);
  assert.equal(r.nativePremise, true);
  assert.deepEqual(r.witnessPremise, { equal: true, status: "witnessed", different: 1 });
  assert.equal(r.setupRaisedAccepted, undefined);
  assert.equal(r.setupError, "PDF_NATIVE_TRANSFORM_NOT_VERIFIED");
  assert.equal(r.replayRaisedAccepted, undefined);
  assert.equal(r.replayError, "PDF_NATIVE_TRANSFORM_NOT_VERIFIED");
  assert.equal(r.targetUnchanged, true);
  assert.equal(r.witnessRaisedAccepted, undefined);
  assert.equal(r.witnessError, "PDF_CAPTURED_GROUP_WITNESS_NOT_VERIFIED");
  assert.equal(r.raisedWitnessWork, 0);
  assert.equal(r.nativeReadDescriptorUnchanged, true);
  assert.equal(r.nativeRetained, 0);
  assert.equal(r.witnessRetained, 0);
});
