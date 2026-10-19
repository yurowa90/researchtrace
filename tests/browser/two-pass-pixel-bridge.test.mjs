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

for (const [fault, pdfName] of [
  "none",
  "initial-pixel",
  "final-pixel",
  "same-missing-pixel",
  "trace",
  "abort-between",
]
  .map((fault) => [fault, "synthetic-glyph-clamp.pdf"])
  .concat([
    ["none", "synthetic-native-2022.pdf"],
    ["none", "synthetic-image-scaled.pdf"],
    ["none", "synthetic-image-mixed.pdf"],
    ["none", "synthetic-image-video-frame.pdf"],
    ["none", "synthetic-image-video-frame-direct.pdf"],
    ["resource-byte", "synthetic-image-mixed.pdf"],
    ["resource-interpolate", "synthetic-image-mixed.pdf"],
  ])) {
  test(`two-pass pixel bridge observes real public PDF (${pdfName}; ${fault})`, async () => {
    const page = await browser.newPage();
    try {
      await page.route("**/*", (route) => {
        const u = new URL(route.request().url());
        if (u.origin !== new URL(origin).origin) return route.abort();
        if (u.pathname === "/")
          return route.fulfill({
            contentType: "text/html",
            body: "<!doctype html><title>Public two-pass fixture</title>",
          });
        return route.continue();
      });
      await page.goto(origin);
      const out = await page.evaluate(
        async ({ fault, pdfName }) => {
          const { createTwoPassPixelBridge } =
            await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts");
          const { createPinnedPageReplay } =
            await import("/lib/trace/record-extract/pinned-page-replay.ts");
          const { collectPageStructure } =
            await import("/lib/trace/record-extract/pdf-structure.ts");
          const { snapshotPdfOperators } =
            await import("/lib/trace/record-extract/read-adapter.ts");
          const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs");
          const assets = "/trace-pdfjs/6.3.289/";
          pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
          const data = new Uint8Array(
            await (await fetch("/tests/fixtures/record-extract/pdf/" + pdfName)).arrayBuffer(),
          );
          const loading = pdfjs.getDocument({
            data,
            fontExtraProperties: true,
            isEvalSupported: false,
            verbosity: 0,
            standardFontDataUrl: assets + "standard_fonts/",
            cMapUrl: assets + "cmaps/",
            cMapPacked: true,
            wasmUrl: assets + "wasm/",
          });
          const bridge = createTwoPassPixelBridge(document);
          const abort = new AbortController();
          const original = CanvasRenderingContext2D.prototype.fillRect;
          const nativeDraw = CanvasRenderingContext2D.prototype.drawImage;
          const targetContexts = new Set();
          const resourceIDs = [];
          let firstResource, alteredBitmap;
          let sawVideoFrame = false;
          let nativeImageCalls = 0,
            lastPixels;
          CanvasRenderingContext2D.prototype.drawImage = function (...args) {
            if (targetContexts.has(this)) nativeImageCalls++;
            return Reflect.apply(nativeDraw, this, args);
          };
          let renders = 0,
            changed = false,
            result;
          try {
            const pdf = await loading.promise,
              sourcePage = await pdf.getPage(1);
            const raw = await sourcePage.getOperatorList(),
              source = snapshotPdfOperators(raw, pdfjs.OPS.constructPath),
              viewport = sourcePage.getViewport({ scale: 1 });
            const replay = createPinnedPageReplay({
              page: sourcePage,
              source,
              OPS: pdfjs.OPS,
              viewport,
              signal: abort.signal,
            });
            const refs = new Set();
            raw.fnArray.forEach((op, i) => {
              if (op === pdfjs.OPS.setFont) refs.add(raw.argsArray[i][0]);
            });
            await Promise.all(
              [...refs].map((id) => new Promise((done) => sourcePage.commonObjs.get(id, done))),
            );
            if (fault === "initial-pixel")
              CanvasRenderingContext2D.prototype.fillRect = function (...args) {
                const r = Reflect.apply(original, this, args);
                if (
                  !changed &&
                  this.canvas.width === Math.ceil(viewport.width) &&
                  this.canvas.height === Math.ceil(viewport.height)
                ) {
                  changed = true;
                  const px = new ImageData(new Uint8ClampedArray([128, 128, 128, 255]), 1, 1);
                  Reflect.apply(CanvasRenderingContext2D.prototype.putImageData, this, [px, 0, 0]);
                }
                return r;
              };
            let error = null;
            try {
              result = await bridge.observePage({
                supportedPaints: "fill-and-stroke",
                supportedClips: "rectangular-end-path",
                supportedGeometry: "source-paths",
                ...(pdfName.startsWith("synthetic-image-")
                  ? {
                      supportedImages: "bitmap-xobject",
                      resolveImage: (id) => {
                        const currentID = replay.resolveImageID(id);
                        resourceIDs.push(currentID);
                        const resource = currentID.startsWith("g_")
                          ? sourcePage.commonObjs.get(currentID)
                          : sourcePage.objs.get(currentID);
                        if (
                          typeof VideoFrame === "function" &&
                          resource.bitmap instanceof VideoFrame
                        )
                          sawVideoFrame = true;
                        if (renders === 1) firstResource = resource;
                        if (renders === 2 && fault === "resource-byte")
                          return { ...resource, bitmap: alteredBitmap };
                        if (renders === 2 && fault === "resource-interpolate")
                          return { ...resource, interpolate: !resource.interpolate };
                        return resource;
                      },
                    }
                  : {}),
                operators: source,
                viewport,
                OPS: pdfjs.OPS,
                signal: abort.signal,
                resolveFont: (id) => sourcePage.commonObjs.get(id),
                render({ canvas, context, operationsFilter }) {
                  targetContexts.add(context);
                  renders++;
                  const current = renders;
                  const task = replay.render({
                    canvas,
                    context,
                    operationsFilter(index) {
                      const accepted = operationsFilter(index);
                      if (
                        fault === "trace" &&
                        current === 2 &&
                        raw.fnArray[index] === pdfjs.OPS.showText
                      )
                        context.globalAlpha = 0.5;
                      return accepted;
                    },
                  });
                  return {
                    cancel: () => task.cancel(),
                    promise: task.promise.then(async () => {
                      if (
                        fault === "same-missing-pixel" ||
                        (fault === "final-pixel" && current === 2)
                      ) {
                        const px = new ImageData(new Uint8ClampedArray([128, 128, 128, 255]), 1, 1);
                        Reflect.apply(CanvasRenderingContext2D.prototype.putImageData, context, [
                          px,
                          0,
                          0,
                        ]);
                      }
                      if (pdfName.startsWith("synthetic-image-"))
                        lastPixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
                      if (fault === "resource-byte" && current === 1) {
                        const scratch = document.createElement("canvas");
                        scratch.width = firstResource.width;
                        scratch.height = firstResource.height;
                        const sc = scratch.getContext("2d", { willReadFrequently: true });
                        sc.drawImage(firstResource.bitmap, 0, 0);
                        const bytes = sc.getImageData(0, 0, scratch.width, scratch.height);
                        bytes.data[0] ^= 1;
                        sc.putImageData(bytes, 0, 0);
                        alteredBitmap = await createImageBitmap(scratch);
                      }
                      if (fault === "abort-between" && current === 1) abort.abort();
                    }),
                  };
                },
                getTextPaints() {
                  return (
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
                    ).textPaints ?? []
                  );
                },
              });
            } catch (e) {
              error = e.message;
            }
            let baselineDifferences = null;
            if (result && pdfName.startsWith("synthetic-image-")) {
              const baseline = document.createElement("canvas");
              baseline.width = Math.ceil(viewport.width);
              baseline.height = Math.ceil(viewport.height);
              const c = baseline.getContext("2d", { willReadFrequently: true });
              await replay.render({ canvas: baseline, context: c, operationsFilter: () => true })
                .promise;
              const pixels = c.getImageData(0, 0, baseline.width, baseline.height).data;
              baselineDifferences = 0;
              for (let i = 0; i < pixels.length; i++)
                if (pixels[i] !== lastPixels[i]) baselineDifferences++;
            }
            const accepted = !!result;
            const summary = result
              ? {
                  passes: result.pixels.passes,
                  paintCount: result.pixels.paintCount,
                  verified: result.pixels.finalFrameVerified,
                  glyphs: result.glyphs.length,
                  nativeImageCalls,
                  sawVideoFrame,
                  distinctResourceIDs: new Set(resourceIDs).size,
                  baselineDifferences,
                }
              : null;
            bridge.dispose();
            let revoked = false;
            if (result) {
              try {
                void result.pixels.finalFrameVerified;
              } catch {
                revoked = true;
              }
            }
            return { accepted, error, renders, summary, revoked, nativeImageCalls };
          } finally {
            CanvasRenderingContext2D.prototype.fillRect = original;
            CanvasRenderingContext2D.prototype.drawImage = nativeDraw;
            bridge.dispose();
            alteredBitmap?.close();
            await loading.destroy();
          }
        },
        { fault, pdfName },
      );
      if (fault === "none") {
        assert.equal(out.accepted, true, JSON.stringify(out));
        assert.equal(out.renders, 2);
        assert.equal(out.summary.passes, 2);
        assert.equal(out.summary.verified, true);
        assert.ok(out.summary.paintCount > 0);
        assert.ok(
          pdfName.startsWith("synthetic-image-")
            ? out.summary.glyphs === 0
            : out.summary.glyphs > 0,
        );
        assert.equal(out.revoked, true);
        if (pdfName.startsWith("synthetic-image-")) {
          assert.equal(out.summary.nativeImageCalls, 2);
          if (pdfName.startsWith("synthetic-image-video-frame"))
            assert.equal(out.summary.sawVideoFrame, true);
          assert.equal(out.summary.baselineDifferences, 0);
          assert.equal(
            out.summary.distinctResourceIDs,
            pdfName !== "synthetic-image-scaled.pdf" ? 2 : 1,
          );
        }
      } else {
        assert.equal(out.accepted, false, JSON.stringify(out));
        assert.ok(out.error);
        if (fault === "abort-between") assert.equal(out.renders, 1);
        if (fault === "resource-byte" || fault === "resource-interpolate")
          assert.equal(out.nativeImageCalls, 2);
      }
    } finally {
      await page.close();
    }
  });
}
