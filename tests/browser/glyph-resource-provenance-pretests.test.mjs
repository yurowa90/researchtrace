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
  cache = await mkdtemp(resolve(tmpdir(), "p8-glyph-resource-provenance-"));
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
        ].map((k) => [k, Object.getOwnPropertyDescriptor(proto, k)]),
      );
      const nativeRead = proto.getImageData;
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
        const baselinePage = await (await baselineLoading.promise).getPage(1),
          actualPage = await (await loading.promise).getPage(1),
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
        const raw = await actualPage.getOperatorList(),
          source = snapshotPdfOperators(raw, pdfjs.OPS.constructPath),
          refs = new Set();
        raw.fnArray.forEach((op, i) => {
          if (op === pdfjs.OPS.setFont) refs.add(raw.argsArray[i][0]);
          if (op === pdfjs.OPS.setGState)
            for (const pair of raw.argsArray[i][0]) if (pair[0] === "Font") refs.add(pair[1][0]);
        });
        await Promise.all(
          [...refs].map((id) => new Promise((done) => actualPage.commonObjs.get(id, done))),
        );
        const replay = createPinnedPageReplay({
          signal: controller.signal,
          page: actualPage,
          source,
          OPS: pdfjs.OPS,
          viewport,
        });
        phase = "actual";
        stage = "observation";
        output = await observer.observeCandidatePage({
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
        });
      } catch (e) {
        error = e instanceof Error ? e.message : "NON_ERROR";
      } finally {
        lease?.dispose();
        observer?.dispose();
        if (baselineCanvas) baselineCanvas.width = baselineCanvas.height = 0;
        if (loading) await loading.destroy();
        if (baselineLoading) await baselineLoading.destroy();
        for (const [key, d] of descriptors) Object.defineProperty(proto, key, d);
        delete globalThis.__GLYPH_RESOURCE_TRACKER__;
        delete globalThis.__GLYPH_RESOURCE_CANVAS__;
      }
      return {
        mode,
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
  if (r.renderEntries) assert.equal(r.taskSettled, true);
}
test("normal public PDF native pixels and source lifetime remain unchanged", async () =>
  normal(await run()));
test("real original native visit resource failure survives glyph catch/cancel/finally", async () => {
  normal(await run());
  const r = await run("native-resource");
  refused(r);
  assert.ok(r.hookEntries > 0 && r.renderEntries === 1, "actual native callback reached");
  assert.equal(r.resourceFaults, 1);
  assert.equal(r.resourceErrorObserved, true);
  assert.equal(r.faultDebt, 100000);
  assert.equal(r.debt, r.faultDebt, "resource debt is not refunded");
  assert.equal(
    r.error,
    "PDF_RASTER_LIMIT",
    "RESOURCE_PROVENANCE_RED: real internal resource identity must survive",
  );
});
for (const mode of ["render-spoof", "font-spoof", "hook-spoof", "cancel-spoof", "render-getter"])
  test(`untrusted ${mode} cannot impersonate an internal resource failure`, async () => {
    const r = await run(mode);
    refused(r);
    assert.equal(r.error, "PDF_GLYPH_INK_NOT_VERIFIED");
    assert.equal(r.resourceFaults, 0);
    assert.equal(r.messageGetterCalls, 0);
    if (mode === "font-spoof") assert.ok(r.resolveCalls > 0);
    if (mode === "hook-spoof") assert.ok(r.hookEntries > 0);
    if (mode === "cancel-spoof") assert.equal(r.cancelCalls, 1);
  });
test("ordinary first failure cannot be upgraded by later genuine resource failure", async () => {
  const r = await run("generic-first-resource-later");
  refused(r);
  assert.equal(r.genericFirst, true);
  assert.equal(r.cancelCalls, 1);
  assert.equal(r.resourceFaults, 1);
  assert.equal(r.resourceErrorObserved, true);
  assert.equal(r.faultDebt, 100000);
  assert.equal(r.debt, r.faultDebt);
  assert.equal(r.error, "PDF_GLYPH_INK_NOT_VERIFIED");
});

test("clip state callback preserves genuine resource failure after original native save/restore", async () => {
  normal(await run());
  const r = await run("state-resource");
  refused(r);
  assert.equal(r.stateHookEntries, 1, "actual clip afterStateNative save/restore must be reached");
  assert.ok(r.actualStateCalls > 0);
  assert.equal(r.resourceFaults, 1);
  assert.equal(r.resourceErrorObserved, true);
  assert.equal(r.faultDebt, 100000);
  assert.equal(r.debt, r.faultDebt);
  assert.equal(r.error, "PDF_RASTER_LIMIT", "CLIP_STATE_RESOURCE_PROVENANCE_RED");
});

for (const edge of ["before", "after"]) {
  test(`geometry ${edge} callback preserves actual resource failure and native forwarding`, async () => {
    normal(await run());
    const r = await run(`geometry-${edge}-resource`);
    refused(r);
    assert.equal(r.geometryHookEntries, 1, "actual geometry callback must be reached");
    assert.ok(
      [
        "fill",
        "stroke",
        "fillRect",
        "strokeRect",
        "clearRect",
        "drawImage",
        "putImageData",
      ].includes(r.geometryFaultMethod),
    );
    assert.equal(
      r.geometryAtFault,
      edge === "before" ? 0 : 1,
      "fault brackets first original native call",
    );
    assert.ok(
      r.geometryAfter >= 1,
      "original native geometry still executes after observation failure",
    );
    assert.equal(r.resourceFaults, 1);
    assert.equal(r.resourceErrorObserved, true);
    assert.equal(r.faultDebt, 100000);
    assert.equal(r.debt, r.faultDebt);
    assert.equal(r.error, "PDF_RASTER_LIMIT", "GEOMETRY_RESOURCE_PROVENANCE_RED");
  });
}
