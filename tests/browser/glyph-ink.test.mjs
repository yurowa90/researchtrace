import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";

// Standalone public-module integration, not the school UI or live Google.
const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, origin, cache;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/ink-browser-cache-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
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

for (const [name, geometryEnabled] of [
  "synthetic-native-2022.pdf",
  "synthetic-native-empty-liberal-2022.pdf",
  "synthetic-glyph-clamp.pdf",
  "synthetic-glyph-stroke.pdf",
  "synthetic-glyph-clip.pdf",
  "synthetic-glyph-dash-state.pdf",
].flatMap((name) => [
  [name, false],
  [name, true],
]))
  test(`P8 actual glyph observer preserves native PDF calls and pixels (${name}; geometry=${geometryEnabled})`, async () => {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    try {
      await page.route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== new URL(origin).origin) return route.abort();
        if (url.pathname === "/")
          return route.fulfill({
            contentType: "text/html",
            body: "<!doctype html><title>Public synthetic glyph integration</title>",
          });
        const allowed = [
          "/lib/trace/record-extract/",
          "/trace-pdfjs/6.3.289/",
          "/tests/fixtures/record-extract/pdf/",
          "/node_modules/",
          "/@vite/",
          "/@id/",
        ];
        return allowed.some((prefix) => url.pathname.startsWith(prefix))
          ? route.continue()
          : route.abort();
      });
      await page.goto(origin);
      const rows = await page.evaluate(
        async ({ pdfName, geometryEnabled }) => {
          const { createGlyphInkDocument } =
            await import("/lib/trace/record-extract/glyph-ink-observer.ts");
          const { collectPageStructure } =
            await import("/lib/trace/record-extract/pdf-structure.ts");
          const { snapshotPdfOperators } =
            await import("/lib/trace/record-extract/read-adapter.ts");
          const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs");
          const assets = "/trace-pdfjs/6.3.289/";
          pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
          const geometryPolicy = geometryEnabled ? "source-paths" : undefined;
          const clipPolicy =
            pdfName === "synthetic-glyph-clip.pdf" || geometryPolicy
              ? "rectangular-end-path"
              : undefined;
          const pathDescriptor = Object.getOwnPropertyDescriptor(window, "Path2D");
          const pathPrototype = Path2D.prototype;
          const pathMethods = Object.getOwnPropertyDescriptors(pathPrototype);
          const observer = createGlyphInkDocument(document);
          const data = new Uint8Array(
            await (await fetch("/tests/fixtures/record-extract/pdf/" + pdfName)).arrayBuffer(),
          );
          const loadConfig = {
            fontExtraProperties: true,
            isEvalSupported: false,
            verbosity: 0,
            standardFontDataUrl: assets + "standard_fonts/",
            cMapUrl: assets + "cmaps/",
            cMapPacked: true,
            wasmUrl: assets + "wasm/",
          };
          const baselineLoading = clipPolicy
            ? pdfjs.getDocument({ ...loadConfig, data: data.slice() })
            : undefined;
          const loading = pdfjs.getDocument({ ...loadConfig, data });
          const native = CanvasRenderingContext2D.prototype.fillText;
          const nativeStroke = CanvasRenderingContext2D.prototype.strokeText;
          const nativeClip = CanvasRenderingContext2D.prototype.clip;
          const nativeGetTransform = CanvasRenderingContext2D.prototype.getTransform;
          const stateDescriptors = new Map(
            ["save", "restore"].map((k) => [
              k,
              Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, k),
            ]),
          );
          const activeClipStates = new WeakMap();
          const clipState = (context) => {
            let state = activeClipStates.get(context);
            if (!state) {
              state = { active: [], stack: [], next: 0 };
              activeClipStates.set(context, state);
            }
            return state;
          };
          const paintPlacement = (context) => {
            const m = Reflect.apply(nativeGetTransform, context, []);
            return {
              matrix: [m.a, m.b, m.c, m.d, m.e, m.f],
              activeClips: clipState(context).active.map((c) => ({
                order: c.order,
                matrix: [...c.matrix],
              })),
            };
          };
          for (const [kind, descriptor] of stateDescriptors)
            Object.defineProperty(CanvasRenderingContext2D.prototype, kind, {
              ...descriptor,
              value: function (...args) {
                const result = Reflect.apply(descriptor.value, this, args);
                const state = clipState(this);
                if (kind === "save") state.stack.push([...state.active]);
                else if (state.stack.length) state.active = state.stack.pop();
                return result;
              },
            });

          const strokePolicy =
            pdfName === "synthetic-glyph-stroke.pdf" ||
            pdfName === "synthetic-glyph-dash-state.pdf" ||
            clipPolicy
              ? "fill-and-stroke"
              : undefined;
          let phase = "baseline",
            calls = [],
            clipCalls = [],
            events = [],
            observedContext,
            geometryCalls = [];
          const geometryOriginals = new Map(
            [
              "fill",
              "stroke",
              "fillRect",
              "strokeRect",
              "clearRect",
              "drawImage",
              "putImageData",
            ].map((method) => [
              method,
              Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, method),
            ]),
          );
          if (geometryPolicy)
            for (const [method, descriptor] of geometryOriginals)
              Object.defineProperty(CanvasRenderingContext2D.prototype, method, {
                ...descriptor,
                value: function (...args) {
                  geometryCalls.push({ phase, method, context: this, args });
                  return Reflect.apply(descriptor.value, this, args);
                },
              });
          CanvasRenderingContext2D.prototype.fillText = function (...args) {
            calls.push({
              phase,
              kind: "fill",
              context: this,
              args,
              font: this.font,
              placement: paintPlacement(this),
            });
            events.push({ phase, kind: "fill" });
            return Reflect.apply(native, this, args);
          };
          CanvasRenderingContext2D.prototype.strokeText = function (...args) {
            calls.push({
              phase,
              kind: "stroke",
              context: this,
              args,
              font: this.font,
              placement: paintPlacement(this),
            });
            events.push({ phase, kind: "stroke" });
            return Reflect.apply(nativeStroke, this, args);
          };
          CanvasRenderingContext2D.prototype.clip = function (...args) {
            const m = Reflect.apply(nativeGetTransform, this, []);
            clipCalls.push({
              phase,
              context: this,
              args: args.map((value) =>
                typeof value === "object"
                  ? value instanceof pathDescriptor.value
                    ? "native-path"
                    : "other-object"
                  : value,
              ),
              matrix: [m.a, m.b, m.c, m.d, m.e, m.f],
            });
            events.push({ phase, kind: "clip" });
            const result = Reflect.apply(nativeClip, this, args);
            const state = clipState(this);
            state.active.push({ order: ++state.next, matrix: [m.a, m.b, m.c, m.d, m.e, m.f] });
            return result;
          };
          const results = [];
          try {
            const pdf = await loading.promise;
            const baselinePdf = baselineLoading ? await baselineLoading.promise : undefined;
            for (let number = 1; number <= pdf.numPages; number++) {
              const sourcePage = await pdf.getPage(number);
              const operators = await sourcePage.getOperatorList();
              const source = snapshotPdfOperators(operators, pdfjs.OPS.constructPath);
              const viewport = sourcePage.getViewport({ scale: 1 });
              const references = new Set();
              operators.fnArray.forEach((op, index) => {
                if (op === pdfjs.OPS.setFont) references.add(operators.argsArray[index][0]);
                if (op === pdfjs.OPS.setGState)
                  for (const pair of operators.argsArray[index][0])
                    if (pair[0] === "Font") references.add(pair[1][0]);
              });
              await Promise.all(
                [...references].map(
                  (ref) => new Promise((done) => sourcePage.commonObjs.get(ref, done)),
                ),
              );
              const baselinePage = baselinePdf ? await baselinePdf.getPage(number) : sourcePage;
              const baseline = document.createElement("canvas");
              baseline.width = Math.ceil(viewport.width);
              baseline.height = Math.ceil(viewport.height);
              const context = baseline.getContext("2d");
              context.textAlign = "left";
              context.direction = "ltr";
              calls = [];
              geometryCalls = [];
              clipCalls = [];
              events = [];
              phase = "baseline";
              // No stale recordedBBoxes may be reused by the observed render.
              await baselinePage.render({
                canvas: baseline,
                canvasContext: context,
                viewport,
                recordOperations: false,
              }).promise;
              if (baselinePage.recordedBBoxes || sourcePage.recordedBBoxes)
                throw new Error("BASELINE_CREATED_PAINT_PROOF");
              const baselinePixels = context.getImageData(
                0,
                0,
                baseline.width,
                baseline.height,
              ).data;
              const baselineCalls = calls.filter((call) => call.phase === "baseline");
              phase = "observed";
              let observedPixels,
                proofReads = 0;
              const geometryEvents = [];
              const hookEvents = [],
                hookOperations = [],
                hookStates = [];
              let hooksImmutable = true;
              const output = await observer.observePage({
                supportedGeometry: geometryPolicy,
                nativeHooks: {
                  beforeGeometry(event) {
                    hooksImmutable &&=
                      Object.isFrozen(event) &&
                      Object.isFrozen(event.args) &&
                      (event.source === null || Object.isFrozen(event.source)) &&
                      event.context === observedContext;
                    geometryEvents.push({
                      phase: "before",
                      event,
                      count: geometryCalls.filter((c) => c.phase === "observed").length,
                    });
                  },
                  afterGeometry(event, result) {
                    if (result !== undefined) throw new Error("UNEXPECTED_NATIVE_GEOMETRY_RESULT");
                    geometryEvents.push({
                      phase: "after",
                      event,
                      count: geometryCalls.filter((c) => c.phase === "observed").length,
                    });
                  },
                  beforeOperation(event) {
                    hookOperations.push(event.operatorOrder);
                    hooksImmutable &&= Object.isFrozen(event) && event.context === observedContext;
                  },
                  beforeNative(event) {
                    hooksImmutable &&=
                      Object.isFrozen(event) &&
                      Object.isFrozen(event.glyph) &&
                      Object.isFrozen(event.args) &&
                      event.context === observedContext;
                    hookEvents.push({
                      phase: "before",
                      event,
                      count: calls.filter((c) => c.phase === "observed").length,
                    });
                  },
                  afterNative(event) {
                    hooksImmutable &&=
                      Object.isFrozen(event) &&
                      Object.isFrozen(event.glyph) &&
                      Object.isFrozen(event.args) &&
                      event.context === observedContext;
                    hookEvents.push({
                      phase: "after",
                      event,
                      count: calls.filter((c) => c.phase === "observed").length,
                    });
                  },
                  afterStateNative(event) {
                    hooksImmutable &&=
                      Object.isFrozen(event) &&
                      Object.isFrozen(event.args) &&
                      event.context === observedContext &&
                      event.method === event.kind;
                    hookStates.push({
                      kind: event.kind,
                      order: event.operatorOrder,
                      clips: clipCalls.filter((c) => c.phase === "observed").length,
                    });
                  },
                },
                supportedPaints: strokePolicy,
                supportedClips: clipPolicy,
                operators: source,
                viewport,
                OPS: pdfjs.OPS,
                resolveFont: (id) => sourcePage.commonObjs.get(id),
                signal: new AbortController().signal,
                render({ canvas, context: actualContext, operationsFilter }) {
                  observedContext = actualContext;
                  const task = sourcePage.render({
                    canvas,
                    canvasContext: actualContext,
                    viewport,
                    recordOperations: true,
                    operationsFilter,
                  });
                  return {
                    cancel: () => task.cancel(),
                    promise: task.promise.then(() => {
                      observedPixels = actualContext.getImageData(
                        0,
                        0,
                        canvas.width,
                        canvas.height,
                      ).data;
                    }),
                  };
                },
                getTextPaints() {
                  proofReads++;
                  if (!sourcePage.recordedBBoxes) throw new Error("CURRENT_PAINT_PROOF_MISSING");
                  return (
                    collectPageStructure(
                      source,
                      {
                        page: number,
                        width: viewport.width,
                        height: viewport.height,
                        transform: viewport.transform,
                      },
                      pdfjs.OPS,
                      sourcePage.recordedBBoxes,
                    ).textPaints ?? []
                  );
                },
              });
              const actualCalls = calls.filter((call) => call.phase === "observed");
              const expectedHookSources = output.glyphs.flatMap((glyph) => {
                const paints =
                  "paints" in glyph
                    ? glyph.paints
                    : [{ kind: "fill", callOrdinal: glyph.callOrdinal }];
                return paints.map((paint) => [
                  glyph.operatorOrder,
                  glyph.glyphOrdinal,
                  paint.callOrdinal,
                  paint.kind,
                  glyph.fontRef,
                  glyph.unicode,
                  glyph.fontChar,
                ]);
              });
              const hookSources = hookEvents
                .filter((e) => e.phase === "before")
                .map(({ event: e }) => [
                  e.glyph.operatorOrder,
                  e.glyph.glyphOrdinal,
                  e.callOrdinal,
                  e.kind,
                  e.glyph.fontRef,
                  e.glyph.unicode,
                  e.glyph.fontChar,
                ]);
              const actualClips = clipCalls.filter((call) => call.phase === "observed");
              const baselineClips = clipCalls.filter((call) => call.phase === "baseline");
              let pixelDifferences = baselinePixels.length !== observedPixels.length ? 1 : 0;
              for (let i = 0; i < baselinePixels.length; i++)
                if (baselinePixels[i] !== observedPixels[i]) pixelDifferences++;
              const actualGeometry = geometryCalls.filter((c) => c.phase === "observed"),
                baselineGeometry = geometryCalls.filter((c) => c.phase === "baseline");
              const geometryArgs = (c) => [
                c.method,
                c.args.map((v) =>
                  typeof v === "object"
                    ? v instanceof pathDescriptor.value
                      ? "native-path"
                      : "other-object"
                    : v,
                ),
              ];
              const geometrySources = geometryEvents
                .filter((e) => e.phase === "before")
                .map((e) => e.event.source)
                .filter(Boolean);
              const expectedGeometrySources = source.fnArray.flatMap((op, operatorOrder) => {
                if (op !== pdfjs.OPS.constructPath) return [];
                const paint = source.argsArray[operatorOrder][0],
                  fill = [
                    "fill",
                    "eoFill",
                    "rawFillPath",
                    "fillStroke",
                    "eoFillStroke",
                    "closeFillStroke",
                    "closeEOFillStroke",
                  ].some((name) => paint === pdfjs.OPS[name]),
                  stroke = [
                    "stroke",
                    "closeStroke",
                    "fillStroke",
                    "eoFillStroke",
                    "closeFillStroke",
                    "closeEOFillStroke",
                  ].some((name) => paint === pdfjs.OPS[name]);
                return [
                  ...(fill ? ["geometry-fill"] : []),
                  ...(stroke ? ["geometry-stroke"] : []),
                ].map((kind, callOrdinal) => ({ operatorOrder, callOrdinal, kind }));
              });
              results.push({
                page: number,
                geometryEnabled: !!geometryPolicy,
                geometryNativeExact:
                  !geometryPolicy ||
                  (actualGeometry.length > 0 &&
                    JSON.stringify(actualGeometry.map(geometryArgs)) ===
                      JSON.stringify(baselineGeometry.map(geometryArgs)) &&
                    actualGeometry.every((c) => c.context === observedContext)),
                geometrySourceExact:
                  !geometryPolicy ||
                  JSON.stringify(geometrySources) === JSON.stringify(expectedGeometrySources),
                geometryBracketExact:
                  !geometryPolicy ||
                  (geometryEvents.length === 2 * actualGeometry.length &&
                    actualGeometry.every((call, i) => {
                      const b = geometryEvents[2 * i],
                        a = geometryEvents[2 * i + 1];
                      return (
                        b.phase === "before" &&
                        a.phase === "after" &&
                        b.event === a.event &&
                        b.event.method === call.method &&
                        b.count === i &&
                        a.count === i + 1 &&
                        b.event.args.length === call.args.length &&
                        b.event.args.every((arg, index) => arg === call.args[index])
                      );
                    })),
                preambleObservationCount: geometryEvents.filter(
                  (e) => e.phase === "before" && e.event.source === null,
                ).length,
                hooksImmutable,
                hookSourcesExact:
                  JSON.stringify(expectedHookSources) === JSON.stringify(hookSources),
                hookOperationsExact:
                  JSON.stringify(hookOperations) ===
                  JSON.stringify(source.fnArray.map((_, i) => i)),
                hookGlyphBracketExact:
                  hookEvents.length === 2 * actualCalls.length &&
                  actualCalls.every((call, i) => {
                    const before = hookEvents[2 * i],
                      after = hookEvents[2 * i + 1];
                    return (
                      before.phase === "before" &&
                      after.phase === "after" &&
                      before.event === after.event &&
                      before.event.kind === call.kind &&
                      before.event.operatorOrder === before.event.glyph.operatorOrder &&
                      before.event.glyphOrdinal === before.event.glyph.glyphOrdinal &&
                      JSON.stringify(before.event.args) === JSON.stringify(call.args) &&
                      before.count === i &&
                      after.count === i + 1
                    );
                  }),
                hookClipBracketExact:
                  !clipPolicy ||
                  (hookStates.filter((e) => e.kind === "clip").length === actualClips.length &&
                    hookStates.filter((e) => e.kind === "clip").every((e, i) => e.clips === i + 1)),
                clipCount: actualClips.length,
                paintClipPlacementEqual:
                  JSON.stringify(actualCalls.map((c) => c.placement)) ===
                  JSON.stringify(baselineCalls.map((c) => c.placement)),
                paintClipDifferent: actualCalls.some((c) =>
                  c.placement.activeClips.some((clip) =>
                    clip.matrix.some((v, i) => v !== c.placement.matrix[i]),
                  ),
                ),
                activeClipOrders: actualCalls.map((c) =>
                  c.placement.activeClips.map((clip) => clip.order),
                ),
                sameClipCalls:
                  JSON.stringify(actualClips.map((c) => [c.args, c.matrix])) ===
                  JSON.stringify(baselineClips.map((c) => [c.args, c.matrix])),
                sameClipContext: actualClips.every((c) => c.context === observedContext),
                sameEventOrder:
                  JSON.stringify(
                    events.filter((c) => c.phase === "observed").map((c) => c.kind),
                  ) ===
                  JSON.stringify(events.filter((c) => c.phase === "baseline").map((c) => c.kind)),
                glyphs: output.glyphs.length,
                paintCount: strokePolicy
                  ? output.glyphs.reduce((sum, glyph) => sum + glyph.paints.length, 0)
                  : output.glyphs.length,
                paintKinds: actualCalls.map((call) => call.kind),
                baselineCalls: baselineCalls.length,
                actualCalls: actualCalls.length,
                nativeSizes: [
                  ...new Set(
                    actualCalls.map((call) => Number(/^(\d+(?:\.\d+)?)px/.exec(call.font)?.[1])),
                  ),
                ],
                sameContext: actualCalls.every((call) => call.context === observedContext),
                sameArguments:
                  JSON.stringify(actualCalls.map((c) => [c.kind, c.args])) ===
                  JSON.stringify(baselineCalls.map((c) => [c.kind, c.args])),
                pixelDifferences,
                proofReads,
                pathRestored: (() => {
                  const now = Object.getOwnPropertyDescriptor(window, "Path2D");
                  const descriptorsEqual = (a, b) =>
                    a &&
                    b &&
                    ["value", "get", "set", "writable", "configurable", "enumerable"].every(
                      (key) => a[key] === b[key],
                    );
                  const current = Object.getOwnPropertyDescriptors(pathPrototype);
                  return (
                    descriptorsEqual(now, pathDescriptor) &&
                    Reflect.ownKeys(current).length === Reflect.ownKeys(pathMethods).length &&
                    Reflect.ownKeys(pathMethods).every((key) =>
                      descriptorsEqual(current[key], pathMethods[key]),
                    )
                  );
                })(),
                methodsRestored:
                  !Object.hasOwn(observedContext, "fillText") &&
                  !Object.hasOwn(observedContext, "clip") &&
                  !Object.hasOwn(observedContext, "save") &&
                  !Object.hasOwn(observedContext, "restore") &&
                  !Object.hasOwn(observedContext, "strokeText") &&
                  !Object.hasOwn(observedContext, "letterSpacing") &&
                  !Object.hasOwn(observedContext, "wordSpacing"),
                canvasReleased:
                  observedContext.canvas.width === 0 && observedContext.canvas.height === 0,
              });
              // A real RenderTask is suspended/cancelled before its next paint.
              if (number === 1 && !clipPolicy) {
                for (const spacing of ["letterSpacing", "wordSpacing"]) {
                  let refusedContext,
                    forbiddenProof = 0,
                    failure;
                  phase = "nonzero-spacing";
                  try {
                    await observer.observePage({
                      supportedPaints: strokePolicy,
                      supportedClips: clipPolicy,
                      operators: source,
                      viewport,
                      OPS: pdfjs.OPS,
                      resolveFont: (id) => sourcePage.commonObjs.get(id),
                      signal: new AbortController().signal,
                      render({ canvas, context: target, operationsFilter }) {
                        refusedContext = target;
                        target[spacing] = "3px";
                        target.save();
                        // Some engines now report an empty getter, while the
                        // nonzero spacing still changes measurements. It is not zero proof.
                        return sourcePage.render({
                          canvas,
                          canvasContext: target,
                          viewport,
                          operationsFilter,
                        });
                      },
                      getTextPaints() {
                        forbiddenProof++;
                        return [];
                      },
                    });
                  } catch (error) {
                    failure = error.message;
                  }
                  if (
                    failure !== "PDF_GLYPH_INK_NOT_VERIFIED" ||
                    !refusedContext ||
                    forbiddenProof !== 0 ||
                    Object.hasOwn(refusedContext, "fillText") ||
                    Object.hasOwn(refusedContext, "letterSpacing") ||
                    Object.hasOwn(refusedContext, "wordSpacing") ||
                    refusedContext.canvas.width !== 0 ||
                    refusedContext.canvas.height !== 0
                  )
                    throw new Error("NONZERO_NATIVE_SPACING_NOT_REJECTED");
                }
                const controller = new AbortController();
                let cancelledContext,
                  continues = 0,
                  cancelCalls = 0,
                  forbiddenProof = 0;
                let cancellation;
                phase = "cancelled";
                try {
                  await observer.observePage({
                    supportedPaints: strokePolicy,
                    supportedClips: clipPolicy,
                    operators: source,
                    viewport,
                    OPS: pdfjs.OPS,
                    resolveFont: (id) => sourcePage.commonObjs.get(id),
                    signal: controller.signal,
                    render({ canvas, context: target, operationsFilter }) {
                      cancelledContext = target;
                      const task = sourcePage.render({
                        canvas,
                        canvasContext: target,
                        viewport,
                        operationsFilter,
                      });
                      task.onContinue = (resume) => {
                        continues++;
                        controller.abort();
                        resume();
                      };
                      return {
                        promise: task.promise,
                        cancel() {
                          cancelCalls++;
                          task.cancel();
                        },
                      };
                    },
                    getTextPaints() {
                      forbiddenProof++;
                      return [];
                    },
                  });
                } catch (error) {
                  cancellation = error.message;
                }
                if (
                  cancellation !== "PDF_GLYPH_INK_NOT_VERIFIED" ||
                  continues < 1 ||
                  cancelCalls < 1 ||
                  forbiddenProof !== 0 ||
                  !cancelledContext ||
                  Object.hasOwn(cancelledContext, "fillText") ||
                  Object.hasOwn(cancelledContext, "letterSpacing") ||
                  Object.hasOwn(cancelledContext, "wordSpacing") ||
                  cancelledContext.canvas.width !== 0 ||
                  cancelledContext.canvas.height !== 0
                )
                  throw new Error("ACTUAL_RENDER_CANCELLATION_NOT_VERIFIED");
              }
              baseline.width = 0;
              baseline.height = 0;
            }
            return results;
          } finally {
            for (const [method, descriptor] of geometryOriginals)
              Object.defineProperty(CanvasRenderingContext2D.prototype, method, descriptor);
            CanvasRenderingContext2D.prototype.fillText = native;
            CanvasRenderingContext2D.prototype.strokeText = nativeStroke;
            CanvasRenderingContext2D.prototype.clip = nativeClip;
            for (const [kind, descriptor] of stateDescriptors)
              Object.defineProperty(CanvasRenderingContext2D.prototype, kind, descriptor);
            observer.dispose();
            await loading.destroy();
            await baselineLoading?.destroy();
          }
        },
        { pdfName: name, geometryEnabled },
      );
      assert.equal(rows.length, name.startsWith("synthetic-glyph-") ? 1 : 3);
      if (name === "synthetic-glyph-clamp.pdf")
        assert.deepEqual(
          rows[0].nativeSizes.sort((a, b) => a - b),
          [16, 100],
        );
      for (const row of rows) {
        assert.ok(row.glyphs > 0);
        assert.equal(row.paintCount, row.baselineCalls);
        if (name === "synthetic-glyph-clip.pdf") {
          assert.equal(row.clipCount, 2);
          assert.equal(
            row.paintClipPlacementEqual,
            true,
            "baseline/observed native paint and active clip CTMs differ",
          );
          assert.equal(
            row.paintClipDifferent,
            true,
            "NATIVE PREMISE: no paint/active-clip CTM difference observed",
          );
          assert.deepEqual(row.activeClipOrders, [
            ...Array.from({ length: 3 }, () => [1]),
            ...Array.from({ length: 6 }, () => [1, 2]),
            ...Array.from({ length: 3 }, () => []),
          ]);
          assert.equal(row.glyphs, 9);
          assert.deepEqual(row.paintKinds, [
            ...Array(3).fill("fill"),
            ...Array.from({ length: 3 }, () => ["fill", "stroke"]).flat(),
            ...Array(3).fill("stroke"),
          ]);
        }
        if (name === "synthetic-glyph-dash-state.pdf") {
          assert.equal(row.glyphs, 9);
          assert.deepEqual(row.paintKinds, [
            ...Array(3).fill("fill"),
            ...Array.from({ length: 3 }, () => ["fill", "stroke"]).flat(),
            ...Array(3).fill("stroke"),
          ]);
        }
        if (name === "synthetic-glyph-stroke.pdf") {
          assert.equal(row.glyphs, 9);
          assert.deepEqual(row.paintKinds, [
            "stroke",
            "stroke",
            "stroke",
            ...Array.from({ length: 6 }, () => ["fill", "stroke"]).flat(),
          ]);
        }
        for (const key of [
          "geometryNativeExact",
          "geometrySourceExact",
          "geometryBracketExact",
          "hooksImmutable",
          "hookSourcesExact",
          "hookOperationsExact",
          "hookGlyphBracketExact",
          "hookClipBracketExact",
        ])
          assert.equal(row[key], true, key);
        if (row.geometryEnabled) assert.equal(row.preambleObservationCount, 1);
        assert.equal(row.actualCalls, row.baselineCalls);
        assert.equal(row.pixelDifferences, 0);
        assert.equal(row.proofReads, 1);
        for (const key of [
          "sameContext",
          "sameArguments",
          "methodsRestored",
          "canvasReleased",
          "pathRestored",
          "sameClipCalls",
          "sameClipContext",
          "sameEventOrder",
        ])
          assert.equal(row[key], true, key);
      }
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });
