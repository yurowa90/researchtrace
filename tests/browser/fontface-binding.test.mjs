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

// Astra S2 pretests: vary only the native constructor source, never replace its lease.
for (const mutate of [false, true]) {
  test(`S2 native PDF FontFace source mismatch=${mutate}`, async () => {
    const page = await browser.newPage();
    let replacementCount = 0,
      external = 0;
    try {
      await page.route("**/*", async (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== new URL(origin).origin) {
          external++;
          return route.abort();
        }
        if (url.pathname === "/")
          return route.fulfill({
            contentType: "text/html",
            body: "<!doctype html><title>S2 synthetic constructor test</title>",
          });
        if (url.pathname === "/trace-pdfjs/6.3.289/pdf.mjs") {
          const response = await route.fetch(),
            source = await response.text();
          const needle = "new FontFace(this.loadedName, this.data, {})";
          assert.equal(source.split(needle).length - 1, 1);
          replacementCount++;
          return route.fulfill({
            response,
            body: source.replace(
              needle,
              "window.__s2ConstructFont(this.loadedName, this.data, {})",
            ),
          });
        }
        return [
          "/lib/trace/record-extract/",
          "/trace-pdfjs/6.3.289/",
          "/tests/fixtures/record-extract/pdf/",
          "/node_modules/",
          "/@vite/",
          "/@id/",
        ].some((p) => url.pathname.startsWith(p))
          ? route.continue()
          : route.abort();
      });
      await page.goto(origin);
      const result = await page.evaluate(async (mutate) => {
        const { createGlyphInkDocument } =
          await import("/lib/trace/record-extract/glyph-ink-observer.ts");
        const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
        const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
        const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs"),
          assets = "/trace-pdfjs/6.3.289/";
        pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
        const beforeDescriptor = Object.getOwnPropertyDescriptor(window, "FontFace");
        const observer = createGlyphInkDocument(document),
          capturedConstructor = window.FontFace,
          construction = [];
        window.__s2ConstructFont = (family, original, descriptors) => {
          const before = new Uint8Array(original).slice(),
            source = new Uint8Array(before.length + (mutate ? 4 : 0));
          source.set(before);
          const face = new window.FontFace(family, source, descriptors);
          construction.push({ family, original, before, source, face });
          return face;
        };
        let loading,
          output,
          failure,
          unchanged = false,
          nativeLoaded = false,
          sourceDiffers = false,
          leaseIntact = false;
        try {
          const data = new Uint8Array(
            await (
              await fetch("/tests/fixtures/record-extract/pdf/synthetic-glyph-clamp.pdf")
            ).arrayBuffer(),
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
            sourcePage = await pdf.getPage(1),
            operators = await sourcePage.getOperatorList(),
            refs = new Set();
          operators.fnArray.forEach((op, i) => {
            if (op === pdfjs.OPS.setFont) refs.add(operators.argsArray[i][0]);
          });
          await Promise.all(
            [...refs].map((ref) => new Promise((done) => sourcePage.commonObjs.get(ref, done))),
          );
          if (!construction.length) throw Error("S2_NO_CONSTRUCTOR_CALL");
          await Promise.all(construction.map(({ face }) => face.loaded));
          nativeLoaded = construction.every(
            ({ face }) => face.status === "loaded" && document.fonts.has(face),
          );
          const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
          const source = snapshotPdfOperators(operators, pdfjs.OPS.constructPath),
            viewport = sourcePage.getViewport({ scale: 1 });
          try {
            output = await observer.observePage({
              operators: source,
              viewport,
              OPS: pdfjs.OPS,
              resolveFont: (ref) => sourcePage.commonObjs.get(ref),
              signal: new AbortController().signal,
              render({ canvas, context, operationsFilter }) {
                return sourcePage.render({
                  canvas,
                  canvasContext: context,
                  viewport,
                  recordOperations: true,
                  operationsFilter,
                });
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
                    sourcePage.recordedBBoxes,
                  ).textPaints ?? []
                );
              },
            });
          } catch (error) {
            failure = error.message;
          }
          unchanged =
            construction.every(({ original, before }) => equal(new Uint8Array(original), before)) &&
            [...refs].every((ref) => {
              const font = sourcePage.commonObjs.get(ref),
                record = construction.find(({ family }) => family === font.loadedName);
              return record && equal(font.data, record.before);
            });
          sourceDiffers = construction.every(({ before, source }) => !equal(before, source));
          leaseIntact = window.FontFace === capturedConstructor;
        } finally {
          observer.dispose();
          await loading?.destroy();
          delete window.__s2ConstructFont;
        }
        const afterDescriptor = Object.getOwnPropertyDescriptor(window, "FontFace");
        const restored = ["value", "get", "set", "writable", "enumerable", "configurable"].every(
          (key) => beforeDescriptor[key] === afterDescriptor[key],
        );
        return {
          nativeLoaded,
          unchanged,
          sourceDiffers,
          leaseIntact,
          restored,
          failure,
          glyphs: output?.glyphs.length ?? 0,
        };
      }, mutate);
      assert.equal(replacementCount, 1);
      assert.equal(external, 0);
      assert.equal(result.nativeLoaded, true, "actual native font must load");
      assert.equal(result.unchanged, true, "PDF font.data must remain unchanged");
      assert.equal(result.sourceDiffers, mutate);
      assert.equal(result.leaseIntact, true);
      assert.equal(result.restored, true);
      if (mutate) {
        assert.equal(result.failure, "PDF_GLYPH_INK_NOT_VERIFIED");
        assert.equal(result.glyphs, 0);
      } else {
        assert.equal(result.failure, undefined);
        assert.ok(result.glyphs > 0);
      }
    } finally {
      await page.close();
    }
  });
}
