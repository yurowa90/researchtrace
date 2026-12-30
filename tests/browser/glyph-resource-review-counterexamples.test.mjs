// Public synthetic PDF; resource injection spends the original private tracker
// visit budget. It never manufactures/registers a branded resource error.
// Numeric fault debt is not measured CPU work. Bridge shared/read failures remain
// separate integration gates; this file tests glyph classification and cleanup.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, cache, origin;
before(async () => {
  cache = await mkdtemp(resolve(tmpdir(), "p8-glyph-resource-review-"));
  server = await createServer({
    root,
    configFile: false,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
    plugins: [
      {
        name: "original-tracker-and-owned-canvas-observation",
        enforce: "pre",
        transform(source, id) {
          const file = id.split("?")[0];
          let anchor, hook;
          if (file.endsWith("/lib/trace/record-extract/native-transform-recipe.ts")) {
            anchor = "  return Object.freeze({\n    stats() {";
            hook = "  globalThis.__GLYPH_RESOURCE_TRACKER__?.(t);\n";
            const visitAnchor = "    visit(count) {\n";
            assert.equal(source.split(visitAnchor).length, 2, "original tracker visit entry");
            source = source.replace(
              visitAnchor,
              visitAnchor + "      globalThis.__GLYPH_RESOURCE_VISIT__?.(count);\n",
            );
          } else if (file.endsWith("/lib/trace/record-extract/glyph-ink-observer.ts")) {
            anchor =
              "          // Normalize only the fresh owned canvas's native defaults, before the";
            hook = "          globalThis.__GLYPH_RESOURCE_CANVAS__?.(context);\n";
          } else return;
          assert.equal(source.split(anchor).length, 2, "unique read-only observation anchor");
          return { code: source.replace(anchor, hook + anchor), map: null };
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
async function run(mode = "normal") {
  const page = await browser.newPage();
  let external = 0;
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== new URL(origin).origin) {
      external++;
      return route.abort();
    }
    if (u.pathname.startsWith("/work/")) return route.abort();
    if (u.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Public glyph resource provenance</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const r = await page.evaluate(async (mode) => {
      const proto = CanvasRenderingContext2D.prototype;
      const descriptors = new Map(
        [
          "fillText",
          "strokeText",
          "save",
          "restore",
          "fill",
          "stroke",
          "fillRect",
          "strokeRect",
          "clearRect",
          "drawImage",
          "putImageData",
          "translate",
        ].map((k) => [k, Object.getOwnPropertyDescriptor(proto, k)]),
      );
      let currentReplayRefusals = 0,
        currentReplayError,
        currentReplayTargetReleased = false;
      let currentReplayDebtBefore, currentReplayDebtAfter;
      let trackerReplayCost, trackerControlDebtDelta, trackerExactDebt, trackerReplayError;
      let trackerReplayDebtAfter, trackerNextOneError, trackerProbePhase;
      let trackerTargetReleased = false;
      const trackerReplayAttempts = [];
      globalThis.__GLYPH_RESOURCE_VISIT__ = (count) => {
        if (trackerProbePhase === "replay") trackerReplayAttempts.push(count);
      };
      const nativeRead = proto.getImageData;
      const weakGetDescriptor = Object.getOwnPropertyDescriptor(WeakMap.prototype, "get");
      let registryAttackReports = 0,
        registryAttackInstalled = false;
      let phase = "baseline",
        baselineCalls = 0,
        actualCalls = 0,
        actualStateCalls = 0,
        stateHookEntries = 0;
      const nativeMatrix = proto.getTransform;
      const geometryCounts = Object.create(null);
      let geometryHookEntries = 0,
        geometryFaultMethod,
        geometryAtFault;
      for (const [key, d] of descriptors)
        Object.defineProperty(proto, key, {
          ...d,
          value: function (...args) {
            if (key === "save" || key === "restore") {
              if (phase !== "baseline") actualStateCalls++;
            } else if (key !== "fillText" && key !== "strokeText") {
              if (phase !== "baseline") geometryCounts[key] = (geometryCounts[key] ?? 0) + 1;
            } else if (phase === "baseline") baselineCalls++;
            else actualCalls++;
            return Reflect.apply(d.value, this, args);
          },
        });
      let observer, loading, baselineLoading, lease, ownedContext, privateTracker, baselineCanvas;
      let N,
        donorError,
        donorPositive = false,
        donorReleased = false;
      let pageDonor = false,
        pageDonorDebt,
        pageDonorHeld,
        pageDonorSourceReleased;
      let pageDonorForwarded = false,
        undefinedPending = false,
        undefinedFaults = 0;
      let firstNativeError, laterError, beforeLaterDebt, afterLaterDebt;
      let nativeForwarded = false,
        renderTaskCreated = false;
      let debt = 0,
        held = 0,
        accepts = 0,
        renderEntries = 0,
        cancelCalls = 0,
        resolveCalls = 0,
        messageGetterCalls = 0;
      let faultDebt,
        resourceErrorObserved = false,
        resourceFaults = 0,
        hookEntries = 0,
        genericFirst = false;
      let output,
        error,
        stage = "imports",
        nativeEqual = false,
        nativePremise = false,
        taskSettled = false;
      const limit = 100000;
      const controller = new AbortController();
      globalThis.__GLYPH_RESOURCE_TRACKER__ = (t) => {
        privateTracker = t;
      };
      globalThis.__GLYPH_RESOURCE_CANVAS__ = (c) => {
        ownedContext = c;
      };
      const spoof = () => {
        if (mode === "render-getter")
          return Object.defineProperty({}, "message", {
            get() {
              messageGetterCalls++;
              return "PDF_RASTER_LIMIT";
            },
          });
        return Error("PDF_RASTER_LIMIT");
      };
      const actualResourceFault = () => {
        if (!privateTracker || !Number.isSafeInteger(debt) || debt > limit)
          throw Error("TRACKER_FAULT_PREMISE");
        Reflect.apply(privateTracker.visit, privateTracker, [limit - debt]);
        faultDebt = debt;
        resourceFaults++;
        try {
          Reflect.apply(privateTracker.visit, privateTracker, [1]);
        } catch (e) {
          resourceErrorObserved = e instanceof Error && e.message === "PDF_RASTER_LIMIT";
          throw e;
        }
        throw Error("ORIGINAL_RESOURCE_GUARD_DID_NOT_REFUSE");
      };
      try {
        N = await import("/lib/trace/record-extract/native-transform-recipe.ts");
        if (mode.startsWith("reuse-")) {
          const donorCanvas = document.createElement("canvas");
          const targetCanvas = document.createElement("canvas");
          donorCanvas.width = targetCanvas.width = 16;
          donorCanvas.height = targetCanvas.height = 16;
          const donor = donorCanvas.getContext("2d"),
            target = targetCanvas.getContext("2d");
          const tracker = N.observeNativeTransforms({
            context: donor,
            limits: { nodes: 100, depth: 100, bytes: 1048576, visits: 100000 },
          });
          try {
            donor.translate(2, 3);
            const token = N.captureNativeTransform(donor);
            N.replayNativeTransform(token, target, { visits: 8000000 });
            const matrix = Reflect.apply(nativeMatrix, target, []);
            donorPositive = matrix.a === 1 && matrix.d === 1 && matrix.e === 2 && matrix.f === 3;
            try {
              N.replayNativeTransform(token, target, { visits: 0 });
            } catch (e) {
              donorError = e;
            }
          } finally {
            tracker.dispose();
            donorReleased = tracker.stats().retainedBytes === 0;
            donorCanvas.width = targetCanvas.width = 0;
            donorCanvas.height = targetCanvas.height = 0;
          }
          if (
            !donorPositive ||
            !donorReleased ||
            !(donorError instanceof Error) ||
            donorError.message !== "PDF_RASTER_LIMIT"
          )
            throw Error("DONOR_RESOURCE_PREMISE");
        }
        const { createGlyphCandidateDocument } =
          await import("/lib/trace/record-extract/glyph-ink-observer.ts");
        const { createPinnedPageReplay } =
          await import("/lib/trace/record-extract/pinned-page-replay.ts");
        const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
        const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
        const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs"),
          assets = "/trace-pdfjs/6.3.289/";
        pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
        observer = createGlyphCandidateDocument(document);
        const data = new Uint8Array(
          await (
            await fetch("/tests/fixtures/record-extract/pdf/synthetic-glyph-clip.pdf")
          ).arrayBuffer(),
        );
        const config = {
          fontExtraProperties: true,
          isEvalSupported: false,
          verbosity: 0,
          standardFontDataUrl: assets + "standard_fonts/",
          cMapUrl: assets + "cmaps/",
          cMapPacked: true,
          wasmUrl: assets + "wasm/",
        };
        baselineLoading = pdfjs.getDocument({ ...config, data: data.slice() });
        loading = pdfjs.getDocument({ ...config, data: data.slice() });
        const baselinePage = await (await baselineLoading.promise).getPage(1);
        let actualPage = await (await loading.promise).getPage(1),
          viewport = actualPage.getViewport({ scale: 1 });
        baselineCanvas = document.createElement("canvas");
        baselineCanvas.width = Math.ceil(viewport.width);
        baselineCanvas.height = Math.ceil(viewport.height);
        const baseline = baselineCanvas.getContext("2d", { willReadFrequently: true });
        baseline.textAlign = "left";
        baseline.direction = "ltr";
        await baselinePage.render({
          canvas: baselineCanvas,
          canvasContext: baseline,
          viewport,
          recordOperations: false,
        }).promise;
        const nativeRGBA = Reflect.apply(nativeRead, baseline, [
          0,
          0,
          baselineCanvas.width,
          baselineCanvas.height,
        ]).data;
        nativePremise = baselineCalls > 0 && nativeRGBA.some((v, i) => i % 4 !== 3 && v < 255);
        let raw = await actualPage.getOperatorList(),
          source = snapshotPdfOperators(raw, pdfjs.OPS.constructPath);
        const refs = new Set();
        raw.fnArray.forEach((op, i) => {
          if (op === pdfjs.OPS.setFont) refs.add(raw.argsArray[i][0]);
          if (op === pdfjs.OPS.setGState)
            for (const pair of raw.argsArray[i][0]) if (pair[0] === "Font") refs.add(pair[1][0]);
        });
        await Promise.all(
          [...refs].map((id) => new Promise((done) => actualPage.commonObjs.get(id, done))),
        );
        let replay = createPinnedPageReplay({
          signal: controller.signal,
          page: actualPage,
          source,
          OPS: pdfjs.OPS,
          viewport,
        });
        phase = "actual";
        stage = "observation";
        const observationOptions = {
          signal: controller.signal,
          operators: source,
          OPS: pdfjs.OPS,
          viewport,
          supportedPaints: "fill-and-stroke",
          supportedClips: "rectangular-end-path",
          supportedGeometry: "source-paths",
          nativeTransformLifetime: {
            limits: { nodes: 100000, depth: 100000, bytes: 128 * 2 ** 20, visits: limit },
            accounting: {
              consumeVisits(n) {
                if (undefinedPending) {
                  undefinedPending = false;
                  undefinedFaults++;
                  throw undefined; // Explicit first-failure fault, not a resource brand.
                }
                debt += n;
              },
              retainBytes(n) {
                held += n;
              },
              releaseBytes(n) {
                held -= n;
              },
            },
            accept(value) {
              accepts++;
              lease = value;
            },
          },
          resolveFont(id) {
            resolveCalls++;
            const font = actualPage.commonObjs.get(id);
            if (mode === "reuse-font" || (!pageDonor && mode === "page-reuse-font"))
              throw donorError;
            if (mode === "font-spoof") throw spoof();
            return font;
          },
          nativeHooks: {
            beforeGeometry(event) {
              if (mode !== "geometry-before-resource") return;
              geometryHookEntries++;
              geometryFaultMethod = event.method;
              geometryAtFault = geometryCounts[event.method] ?? 0;
              actualResourceFault();
            },
            afterGeometry(event) {
              if (mode !== "geometry-after-resource") return;
              geometryHookEntries++;
              geometryFaultMethod = event.method;
              geometryAtFault = geometryCounts[event.method] ?? 0;
              actualResourceFault();
            },
            afterStateNative(event) {
              if (mode !== "state-resource" || !["save", "restore"].includes(event.kind)) return;
              stateHookEntries++;
              const matrix = Reflect.apply(nativeMatrix, event.context, []);
              if (
                !actualStateCalls ||
                ![matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f].every(Number.isFinite)
              )
                throw Error("NATIVE_STATE_PREMISE");
              actualResourceFault();
            },
            beforeNative() {
              hookEntries++;
              if (
                mode === "reuse-hook" ||
                mode === "reuse-registry" ||
                (!pageDonor && mode === "page-reuse-hook")
              )
                throw donorError;
              if (mode === "native-resource") actualResourceFault();
              if (mode === "hook-spoof") throw spoof();
              if (mode === "generic-first-resource-later") {
                genericFirst = true;
                throw Error("ORDINARY_HOOK_FAILURE");
              }
            },
          },
          render({ canvas, context, operationsFilter }) {
            renderEntries++;
            if (mode === "reuse-registry") {
              const unregisteredHook = observationOptions.nativeHooks.beforeNative;
              Object.defineProperty(WeakMap.prototype, "get", {
                ...weakGetDescriptor,
                value: function (key) {
                  if (key === unregisteredHook) {
                    return (_receiver, _args, sink) => {
                      registryAttackReports++;
                      sink(donorError, true);
                      throw donorError;
                    };
                  }
                  return Reflect.apply(weakGetDescriptor.value, this, [key]);
                },
              });
              registryAttackInstalled = true;
            }
            if (pageDonor) {
              // Exhaust A's original tracker, then make its native wrapper hit
              // the guard. This is A-owned failure provenance, not a loose error.
              Reflect.apply(privateTracker.visit, privateTracker, [limit - debt]);
              const before = Reflect.apply(nativeMatrix, context, []);
              const calls = geometryCounts.translate ?? 0;
              context.translate(1, 0);
              const after = Reflect.apply(nativeMatrix, context, []);
              pageDonorForwarded =
                geometryCounts.translate === calls + 1 &&
                after.e === before.e + before.a &&
                after.f === before.f + before.b;
              resourceFaults++;
              try {
                N.captureNativeTransform(context);
              } catch (e) {
                resourceErrorObserved = e instanceof Error && e.message === "PDF_RASTER_LIMIT";
                throw e;
              }
              throw Error("PAGE_A_NATIVE_RESOURCE_PREMISE");
            }
            if (mode === "reuse-render" || mode === "page-reuse-render") throw donorError;
            if (mode === "native-undefined-first") {
              const before = Reflect.apply(nativeMatrix, context, []);
              const calls = geometryCounts.translate ?? 0;
              undefinedPending = true;
              context.translate(1, 0);
              const after = Reflect.apply(nativeMatrix, context, []);
              nativeForwarded =
                geometryCounts.translate === calls + 1 &&
                after.e === before.e + before.a &&
                after.f === before.f + before.b;
              beforeLaterDebt = debt;
              try {
                Reflect.apply(privateTracker.visit, privateTracker, [limit - debt + 1]);
              } catch (e) {
                laterError = e instanceof Error ? e.message : "NON_ERROR";
                afterLaterDebt = debt;
                throw e;
              }
              throw Error("LATER_RESOURCE_PREMISE");
            }
            if (mode === "native-invalid-first") {
              const before = Reflect.apply(nativeMatrix, context, []);
              const calls = geometryCounts.translate ?? 0;
              context.translate(NaN, 0);
              if (geometryCounts.translate !== calls + 1) throw Error("NATIVE_FORWARD_PREMISE");
              const after = Reflect.apply(nativeMatrix, context, []);
              nativeForwarded = ["a", "b", "c", "d", "e", "f"].every((k) => before[k] === after[k]);
              try {
                N.captureNativeTransform(context);
              } catch (e) {
                firstNativeError = e.message;
              }
              beforeLaterDebt = debt;
              try {
                Reflect.apply(privateTracker.visit, privateTracker, [limit - debt + 1]);
              } catch (e) {
                laterError = e.message;
                afterLaterDebt = debt;
                throw e;
              }
              throw Error("LATER_RESOURCE_PREMISE");
            }
            if (mode === "native-resource-first") {
              Reflect.apply(privateTracker.visit, privateTracker, [limit - debt]);
              const before = Reflect.apply(nativeMatrix, context, []);
              const calls = geometryCounts.translate ?? 0;
              context.translate(1, 0);
              if (geometryCounts.translate !== calls + 1) throw Error("NATIVE_FORWARD_PREMISE");
              const after = Reflect.apply(nativeMatrix, context, []);
              nativeForwarded = after.e === before.e + before.a && after.f === before.f + before.b;
              try {
                N.captureNativeTransform(context);
              } catch (e) {
                firstNativeError = e.message;
              }
              beforeLaterDebt = debt;
              laterError = "ORDINARY_RENDER_FAILURE";
              afterLaterDebt = debt;
              throw Error(laterError);
            }
            renderTaskCreated = true;
            const task = replay.render({ canvas, context, operationsFilter });
            const promise = task.promise.then(() => {
              const rgba = Reflect.apply(nativeRead, context, [
                0,
                0,
                canvas.width,
                canvas.height,
              ]).data;
              nativeEqual =
                rgba.length === nativeRGBA.length && rgba.every((v, i) => v === nativeRGBA[i]);
              if (mode === "replay-current") {
                const token = N.captureNativeTransform(context);
                const targetCanvas = document.createElement("canvas");
                targetCanvas.width = targetCanvas.height = 16;
                const target = targetCanvas.getContext("2d");
                currentReplayDebtBefore = debt;
                try {
                  N.replayNativeTransform(token, target, { visits: 0 });
                } catch (e) {
                  currentReplayRefusals++;
                  currentReplayError = e instanceof Error ? e.message : "NON_ERROR";
                } finally {
                  currentReplayDebtAfter = debt;
                  targetCanvas.width = targetCanvas.height = 0;
                  currentReplayTargetReleased =
                    targetCanvas.width === 0 && targetCanvas.height === 0;
                }
                // Probe only after the original full native render has completed.
                // The caller ceiling failure is caught without replacing its pixels.
              }
              if (mode === "replay-current-tracker-exhaust") {
                const token = N.captureNativeTransform(context);
                const targetCanvas = document.createElement("canvas");
                targetCanvas.width = targetCanvas.height = 16;
                const target = targetCanvas.getContext("2d");
                try {
                  const beforeControl = debt;
                  const stats = N.replayNativeTransform(token, target, { visits: 8000000 });
                  trackerReplayCost = stats.visits;
                  trackerControlDebtDelta = debt - beforeControl;
                  Reflect.apply(privateTracker.visit, privateTracker, [limit - debt]);
                  trackerExactDebt = debt;
                  trackerProbePhase = "replay";
                  try {
                    N.replayNativeTransform(token, target, { visits: 8000000 });
                  } catch (e) {
                    trackerReplayError = e instanceof Error ? e.message : "NON_ERROR";
                  } finally {
                    trackerProbePhase = undefined;
                    trackerReplayDebtAfter = debt;
                  }
                  try {
                    Reflect.apply(privateTracker.visit, privateTracker, [1]);
                  } catch (e) {
                    trackerNextOneError = e instanceof Error ? e.message : "NON_ERROR";
                  }
                } finally {
                  trackerProbePhase = undefined;
                  targetCanvas.width = targetCanvas.height = 0;
                  trackerTargetReleased = targetCanvas.width === 0 && targetCanvas.height === 0;
                }
              }
              if (mode === "render-spoof" || mode === "render-getter") throw spoof();
              if (mode === "cancel-spoof") throw Error("ORDINARY_RENDER_FAILURE");
            });
            return {
              promise: promise.finally(() => {
                taskSettled = true;
              }),
              cancel() {
                cancelCalls++;
                task.cancel();
                if (mode === "generic-first-resource-later") actualResourceFault();
                if (mode === "cancel-spoof") throw spoof();
              },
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
        };
        if (mode.startsWith("page-reuse-")) {
          pageDonor = true;
          try {
            await observer.observeCandidatePage(observationOptions);
          } catch (e) {
            donorError = e;
          } finally {
            lease?.dispose();
            observer.dispose();
            pageDonorDebt = debt;
            pageDonorHeld = held;
            pageDonorSourceReleased =
              !!ownedContext && ownedContext.canvas.width === 0 && ownedContext.canvas.height === 0;
          }
          donorPositive =
            nativePremise &&
            pageDonorForwarded &&
            resourceErrorObserved &&
            pageDonorDebt === limit &&
            donorError instanceof Error &&
            donorError.message === "PDF_RASTER_LIMIT";
          donorReleased = pageDonorHeld === 0 && pageDonorSourceReleased;
          if (!donorPositive || !donorReleased) throw Error("PAGE_A_RESOURCE_PREMISE");
          pageDonor = false;
          lease = undefined;
          ownedContext = undefined;
          privateTracker = undefined;
          debt = held = accepts = renderEntries = resolveCalls = hookEntries = 0;
          resourceFaults = 0;
          resourceErrorObserved = false;
          await loading.destroy();
          // B must capture its own newly loaded faces. Reusing A's PDF proxy
          // would hit the original initialFaces guard before the requested edge.
          observer = createGlyphCandidateDocument(document);
          loading = pdfjs.getDocument({ ...config, data: data.slice() });
          actualPage = await (await loading.promise).getPage(1);
          viewport = actualPage.getViewport({ scale: 1 });
          raw = await actualPage.getOperatorList();
          source = snapshotPdfOperators(raw, pdfjs.OPS.constructPath);
          refs.clear();
          raw.fnArray.forEach((op, i) => {
            if (op === pdfjs.OPS.setFont) refs.add(raw.argsArray[i][0]);
            if (op === pdfjs.OPS.setGState)
              for (const pair of raw.argsArray[i][0]) if (pair[0] === "Font") refs.add(pair[1][0]);
          });
          await Promise.all(
            [...refs].map((id) => new Promise((done) => actualPage.commonObjs.get(id, done))),
          );
          replay = createPinnedPageReplay({
            signal: controller.signal,
            page: actualPage,
            source,
            OPS: pdfjs.OPS,
            viewport,
          });
          observationOptions.operators = source;
          observationOptions.viewport = viewport;
        }
        output = await observer.observeCandidatePage(observationOptions);
      } catch (e) {
        error = e instanceof Error ? e.message : "NON_ERROR";
      } finally {
        Object.defineProperty(WeakMap.prototype, "get", weakGetDescriptor);
        lease?.dispose();
        observer?.dispose();
        if (baselineCanvas) baselineCanvas.width = baselineCanvas.height = 0;
        if (loading) await loading.destroy();
        if (baselineLoading) await baselineLoading.destroy();
        for (const [key, d] of descriptors) Object.defineProperty(proto, key, d);
        delete globalThis.__GLYPH_RESOURCE_VISIT__;
        delete globalThis.__GLYPH_RESOURCE_TRACKER__;
        delete globalThis.__GLYPH_RESOURCE_CANVAS__;
      }
      return {
        mode,
        trackerReplayCost,
        trackerControlDebtDelta,
        trackerExactDebt,
        trackerReplayError,
        trackerReplayDebtAfter,
        trackerNextOneError,
        trackerReplayAttempts,
        trackerTargetReleased,
        currentReplayRefusals,
        currentReplayError,
        currentReplayTargetReleased,
        currentReplayDebtBefore,
        currentReplayDebtAfter,
        registryAttackReports,
        registryAttackInstalled,
        registryGetRestored:
          Object.getOwnPropertyDescriptor(WeakMap.prototype, "get").value ===
          weakGetDescriptor.value,
        donorPositive,
        donorReleased,
        pageDonorDebt,
        pageDonorHeld,
        pageDonorSourceReleased,
        pageDonorForwarded,
        undefinedFaults,
        donorError: donorError?.message,
        firstNativeError,
        laterError,
        beforeLaterDebt,
        afterLaterDebt,
        nativeForwarded,
        renderTaskCreated,
        stage,
        error,
        nativePremise,
        nativeEqual,
        baselineCalls,
        actualCalls,
        actualStateCalls,
        stateHookEntries,
        geometryHookEntries,
        geometryFaultMethod,
        geometryAtFault,
        geometryAfter: geometryCounts[geometryFaultMethod] ?? 0,
        renderEntries,
        cancelCalls,
        resolveCalls,
        hookEntries,
        accepted: !!output,
        glyphCount: output?.glyphCandidates.length,
        accepts,
        held,
        debt,
        faultDebt,
        resourceErrorObserved,
        resourceFaults,
        genericFirst,
        messageGetterCalls,
        taskSettled,
        sourceReleased:
          !ownedContext || (ownedContext.canvas.width === 0 && ownedContext.canvas.height === 0),
        descriptorsRestored:
          !ownedContext ||
          [
            "fillText",
            "strokeText",
            "translate",
            "save",
            "restore",
            "fill",
            "stroke",
            "fillRect",
            "strokeRect",
            "clearRect",
            "drawImage",
            "putImageData",
          ].every((k) => !Object.hasOwn(ownedContext, k)),
      };
    }, mode);
    assert.equal(external, 0);
    return r;
  } finally {
    await page.close();
  }
}
function normal(r) {
  assert.equal(r.nativePremise, true);
  assert.equal(r.accepted, true, r.error);
  assert.ok(r.glyphCount > 0);
  assert.equal(r.nativeEqual, true);
  assert.equal(r.actualCalls, r.baselineCalls);
  assert.equal(r.accepts, 1);
  assert.equal(r.taskSettled, true);
  assert.equal(r.held, 0);
  assert.equal(r.sourceReleased, true);
  assert.equal(r.descriptorsRestored, true);
}
function refused(r) {
  assert.equal(r.nativePremise, true, "independent original PDF/native premise");
  assert.equal(r.stage, "observation");
  assert.equal(r.accepted, false);
  assert.equal(r.accepts, 0);
  assert.equal(r.glyphCount, undefined);
  assert.equal(r.held, 0);
  assert.equal(r.sourceReleased, true);
  assert.equal(r.descriptorsRestored, true);
  if (r.renderTaskCreated) assert.equal(r.taskSettled, true);
}

// These are direct glyph observer counterexamples, not normal bridge reachability
// claims. The donor error comes from the public replay guard, never a factory or
// injected brand. Numeric tracker faults are boundary debt, not CPU measurements.
test("normal public native control remains valid", async () => normal(await run()));
for (const edge of ["font", "render", "hook"]) {
  test(`reused external replay LIMIT cannot authenticate current glyph ${edge} failure`, async () => {
    const r = await run(`reuse-${edge}`);
    refused(r);
    assert.equal(r.donorPositive, true);
    assert.equal(r.donorReleased, true);
    assert.equal(r.donorError, "PDF_RASTER_LIMIT");
    assert.ok(r.debt < 100000, "current observer resource budget was not exhausted");
    if (edge === "font") assert.ok(r.resolveCalls > 0);
    if (edge === "render") assert.equal(r.renderEntries, 1);
    if (edge === "hook") assert.ok(r.hookEntries > 0);
    assert.equal(r.error, "PDF_GLYPH_INK_NOT_VERIFIED", "CROSS_OPERATION_RESOURCE_REUSE_RED");
  });
}
test("first native integrity failure cannot be upgraded by later original resource guard", async () => {
  const r = await run("native-invalid-first");
  refused(r);
  assert.equal(r.nativeForwarded, true);
  assert.equal(r.firstNativeError, "PDF_NATIVE_TRANSFORM_NOT_VERIFIED");
  assert.equal(r.laterError, "PDF_RASTER_LIMIT");
  assert.ok(r.beforeLaterDebt < 100000);
  assert.equal(r.afterLaterDebt, r.beforeLaterDebt);
  assert.equal(r.debt, r.afterLaterDebt);
  assert.equal(r.error, "PDF_GLYPH_INK_NOT_VERIFIED", "NATIVE_FIRST_INTEGRITY_RED");
});
test("first native wrapper resource refusal survives a later ordinary render failure", async () => {
  const r = await run("native-resource-first");
  refused(r);
  assert.equal(r.nativeForwarded, true);
  assert.equal(r.firstNativeError, "PDF_RASTER_LIMIT");
  assert.equal(r.laterError, "ORDINARY_RENDER_FAILURE");
  assert.equal(r.beforeLaterDebt, 100000);
  assert.equal(r.afterLaterDebt, 100000);
  assert.equal(r.debt, 100000);
  assert.equal(r.error, "PDF_RASTER_LIMIT", "NATIVE_FIRST_RESOURCE_RED");
});

// A is a real glyph observation, not an unrelated replay donor. Reuse occurs
// only after A's failure and disposal, against a fresh B observer in this realm.
for (const edge of ["font", "render", "hook"]) {
  test(`disposed page A resource error cannot authenticate page B ${edge} failure`, async () => {
    const r = await run(`page-reuse-${edge}`);
    refused(r);
    assert.equal(r.donorPositive, true, "PAGE_A_ORIGINAL_RESOURCE_PREMISE");
    assert.equal(r.pageDonorForwarded, true);
    assert.equal(r.pageDonorDebt, 100000);
    assert.equal(r.pageDonorHeld, 0);
    assert.equal(r.pageDonorSourceReleased, true);
    assert.equal(r.donorReleased, true);
    assert.equal(r.donorError, "PDF_RASTER_LIMIT");
    assert.ok(r.debt < 100000, "page B original ledger remains below its limit");
    assert.equal(r.resourceFaults, 0, "no new page B resource fault injected");
    if (edge === "font") assert.ok(r.resolveCalls > 0);
    if (edge === "render") assert.equal(r.renderEntries, 1);
    if (edge === "hook") assert.ok(r.hookEntries > 0);
    assert.equal(r.error, "PDF_GLYPH_INK_NOT_VERIFIED", "CROSS_PAGE_RESOURCE_REUSE_RED");
  });
}
test("undefined first native accounting failure cannot be replaced by later resource refusal", async () => {
  const r = await run("native-undefined-first");
  refused(r);
  assert.equal(r.undefinedFaults, 1, "original native tracker accounting callback threw undefined");
  assert.equal(r.nativeForwarded, true, "the original translate still reached native canvas");
  assert.ok(r.beforeLaterDebt < 100000);
  assert.equal(r.laterError, "PDF_RASTER_LIMIT", "later original guard actually refused");
  assert.equal(r.afterLaterDebt, r.beforeLaterDebt);
  assert.equal(r.debt, r.afterLaterDebt);
  assert.equal(r.error, "PDF_GLYPH_INK_NOT_VERIFIED", "UNDEFINED_FIRST_FAILURE_RED");
});

// Deliberately replace only the lookup for this unregistered public hook after
// realm/source initialization. The old genuine replay error is reused unchanged;
// no resource factory, error brand, or private registry is directly modified.
test("mutable registry lookup cannot give an unregistered hook the glyph resource sink", async () => {
  const r = await run("reuse-registry");
  refused(r);
  assert.equal(r.donorPositive, true);
  assert.equal(r.donorReleased, true);
  assert.equal(r.donorError, "PDF_RASTER_LIMIT");
  assert.equal(r.registryAttackInstalled, true, "original render callback was reached");
  assert.equal(r.renderEntries, 1);
  assert.equal(r.registryGetRestored, true);
  assert.ok(
    r.hookEntries > 0 || r.registryAttackReports > 0,
    "hook or substituted registry invocation reached",
  );
  assert.ok(r.actualCalls > 0, "original glyph paint still forwarded to native canvas");
  assert.ok(r.debt < 100000, "current observer original budget was not exhausted");
  assert.equal(r.resourceFaults, 0);
  assert.equal(r.error, "PDF_GLYPH_INK_NOT_VERIFIED", "REGISTRY_LOOKUP_RESOURCE_SINK_RED");
});

// Only this mode replays the current observation's token. The caller's zero
// ceiling must not authenticate exhaustion of the observation's own resource ledger.
test("current token caller replay ceiling cannot authenticate observer resource exhaustion", async () => {
  const r = await run("replay-current");
  refused(r);
  assert.equal(r.currentReplayRefusals, 1, "original replay guard actually refused");
  assert.equal(r.currentReplayError, "PDF_RASTER_LIMIT");
  assert.equal(r.currentReplayTargetReleased, true);
  assert.ok(r.currentReplayDebtBefore < 100000);
  assert.equal(r.currentReplayDebtAfter, r.currentReplayDebtBefore);
  assert.ok(r.debt < 100000, "observation's own ledger remains below its limit");
  assert.equal(r.resourceFaults, 0);
  assert.equal(r.renderEntries, 1);
  assert.equal(r.renderTaskCreated, true);
  assert.equal(r.taskSettled, true);
  assert.ok(r.actualCalls > 0, "original native glyph calls were forwarded");
  assert.equal(r.actualCalls, r.baselineCalls);
  assert.equal(r.nativeEqual, true, "caught replay refusal did not replace the original render");
  assert.equal(r.error, "PDF_GLYPH_INK_NOT_VERIFIED", "CURRENT_TOKEN_CALLER_REPLAY_LIMIT_RED");
});

// Added after the official F1 review: this coverage was not part of that review.
test("current token replay preserves genuine tracker exhaustion with sufficient caller ceiling", async () => {
  const r = await run("replay-current-tracker-exhaust");
  refused(r);
  assert.ok(
    r.trackerReplayCost > 0 && r.trackerReplayCost <= 8000000,
    "same token replay succeeded under the unchanged caller ceiling",
  );
  assert.equal(r.trackerControlDebtDelta, r.trackerReplayCost);
  assert.equal(r.trackerExactDebt, 100000);
  assert.deepEqual(
    r.trackerReplayAttempts,
    [r.trackerReplayCost],
    "failing replay reached original tracker visit with the proven cost",
  );
  assert.equal(r.trackerReplayError, "PDF_RASTER_LIMIT");
  assert.equal(r.trackerReplayDebtAfter, 100000);
  assert.equal(r.trackerNextOneError, "PDF_RASTER_LIMIT");
  assert.equal(r.debt, 100000);
  assert.equal(r.trackerTargetReleased, true);
  assert.equal(r.resourceFaults, 0);
  assert.equal(r.renderTaskCreated, true);
  assert.equal(r.taskSettled, true);
  assert.ok(r.actualCalls > 0);
  assert.equal(r.actualCalls, r.baselineCalls);
  assert.equal(r.nativeEqual, true);
  assert.equal(r.error, "PDF_RASTER_LIMIT", "GENUINE_CURRENT_TRACKER_REPLAY_EXHAUSTION");
});
