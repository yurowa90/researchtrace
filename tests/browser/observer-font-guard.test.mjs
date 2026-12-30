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

// Public PDF, actual observer/native hooks. No additional FontFace wrapper.
const descriptorChanges = {
  style: "italic",
  weight: "700",
  stretch: "expanded",
  unicodeRange: "U+0041",
  featureSettings: '"liga" 0',
  variationSettings: '"wght" 700',
  display: "swap",
  ascentOverride: "90%",
  descentOverride: "20%",
  lineGapOverride: "5%",
  variant: "small-caps",
  sizeAdjust: "110%",
};
for (const mode of [
  "normal",
  ...Object.keys(descriptorChanges),
  "add-family",
  "delete-face",
  "replace-face",
  "unloaded-face",
  "resource-bytes",
  "copied-event-cannot-rebind",
]) {
  test("bound native glyph font guard: " + mode, async () => {
    const tab = await browser.newPage();
    try {
      await tab.route("**/*", (route) => {
        const u = new URL(route.request().url());
        if (u.origin !== new URL(origin).origin) return route.abort();
        if (u.pathname === "/")
          return route.fulfill({
            contentType: "text/html",
            body: "<!doctype html><title>Public font guard</title>",
          });
        return route.continue();
      });
      await tab.goto(origin);
      const report = await tab.evaluate(
        async ({ mode, descriptorChanges }) => {
          const { createGlyphCandidateDocument } =
            await import("/lib/trace/record-extract/glyph-ink-observer.ts");
          const { snapshotPdfOperators } =
            await import("/lib/trace/record-extract/read-adapter.ts");
          const { collectPageStructure } =
            await import("/lib/trace/record-extract/pdf-structure.ts");
          const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs");
          const assets = "/trace-pdfjs/6.3.289/";
          pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
          const observer = createGlyphCandidateDocument(document);
          let loading,
            savedGuard,
            output,
            failure,
            apiMissing = false,
            attempted = false,
            mutationEffective = false;
          let beforeCount = 0,
            afterCount = 0,
            rejected = false,
            latched = false;
          const throws = (fn) => {
            try {
              fn();
              return false;
            } catch {
              return true;
            }
          };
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
              page = await pdf.getPage(1),
              raw = await page.getOperatorList();
            const refs = new Set();
            raw.fnArray.forEach((op, i) => {
              if (op === pdfjs.OPS.setFont) refs.add(raw.argsArray[i][0]);
            });
            await Promise.all(
              [...refs].map((ref) => new Promise((done) => page.commonObjs.get(ref, done))),
            );
            const source = snapshotPdfOperators(raw, pdfjs.OPS.constructPath),
              viewport = page.getViewport({ scale: 1 });
            const replacements = new Map();
            for (const ref of refs) {
              const font = page.commonObjs.get(ref);
              const face = new FontFace(font.loadedName, new Uint8Array(font.data));
              await face.load();
              replacements.set(ref, face);
            }
            const hook = (event, phase) => {
              if (typeof event.assertBoundFont !== "function") {
                apiMissing = true;
                throw Error("BOUND_FONT_GUARD_API_MISSING");
              }
              savedGuard = event.assertBoundFont;
              event.assertBoundFont();
              if (phase === "before") beforeCount++;
              else afterCount++;
              if (mode === "normal" || attempted || phase !== "after") return;
              attempted = true;
              const ref = event.glyph.fontRef,
                font = page.commonObjs.get(ref);
              const faces = [...document.fonts].filter(
                (face) => face.family.replace(/^['"]|['"]$/g, "") === font.loadedName,
              );
              if (faces.length !== 1) throw Error("expected exactly one native loaded source face");
              const face = faces[0];
              let undo = () => {};
              try {
                if (mode in descriptorChanges) {
                  const prior = face[mode];
                  face[mode] = descriptorChanges[mode];
                  mutationEffective = face[mode] !== prior;
                  undo = () => {
                    face[mode] = prior;
                  };
                } else if (mode === "resource-bytes" || mode === "copied-event-cannot-rebind") {
                  const bytes = font.data,
                    prior = bytes[bytes.length - 1];
                  bytes[bytes.length - 1] = prior ^ 1;
                  mutationEffective = font.data[bytes.length - 1] !== prior;
                  undo = () => {
                    bytes[bytes.length - 1] = prior;
                  };
                } else if (mode === "delete-face") {
                  document.fonts.delete(face);
                  mutationEffective = !document.fonts.has(face);
                  undo = () => document.fonts.add(face);
                } else {
                  const other =
                    mode === "unloaded-face"
                      ? new FontFace(font.loadedName, "url(data:font/ttf;base64,AA==)")
                      : replacements.get(ref);
                  if (mode !== "add-family") document.fonts.delete(face);
                  document.fonts.add(other);
                  mutationEffective =
                    document.fonts.has(other) &&
                    (mode !== "unloaded-face" || other.status !== "loaded");
                  undo = () => {
                    document.fonts.delete(other);
                    document.fonts.add(face);
                  };
                }
                if (mode === "copied-event-cannot-rebind") {
                  const copied = {
                    ...event,
                    assertBoundFont: event.assertBoundFont,
                    glyph: { ...event.glyph, fontRef: "FORGED_OTHER_FONT" },
                  };
                  rejected = throws(() => Reflect.apply(copied.assertBoundFont, copied, []));
                } else rejected = throws(() => event.assertBoundFont());
              } finally {
                undo();
              }
              latched = throws(() => event.assertBoundFont());
            };
            try {
              output = await observer.observeCandidatePage({
                operators: source,
                viewport,
                OPS: pdfjs.OPS,
                resolveFont: (ref) => page.commonObjs.get(ref),
                signal: new AbortController().signal,
                nativeHooks: {
                  beforeNative: (event) => hook(event, "before"),
                  afterNative: (event) => hook(event, "after"),
                },
                render({ canvas, context, operationsFilter }) {
                  return page.render({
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
                      { page: 1, ...viewport },
                      pdfjs.OPS,
                      page.recordedBBoxes,
                    ).textPaints ?? []
                  );
                },
              });
            } catch (error) {
              failure = error.message;
            }
            const endedRejects = !!savedGuard && throws(() => savedGuard());
            observer.dispose();
            const disposedRejects = !!savedGuard && throws(() => savedGuard());
            return {
              apiMissing,
              beforeCount,
              afterCount,
              attempted,
              mutationEffective,
              rejected,
              latched,
              success: !!output,
              failure,
              endedRejects,
              disposedRejects,
            };
          } finally {
            observer.dispose();
            await loading?.destroy();
          }
        },
        { mode, descriptorChanges },
      );
      assert.equal(report.apiMissing, false, "BOUND_FONT_GUARD_API_MISSING");
      assert.ok(
        report.beforeCount > 0 && report.afterCount > 0,
        "actual native before/after hooks reached",
      );
      assert.equal(report.endedRejects, true, "guard cannot outlive active page observation");
      assert.equal(report.disposedRejects, true);
      if (mode === "normal") assert.equal(report.success, true, JSON.stringify(report));
      else {
        assert.equal(report.attempted, true);
        assert.equal(
          report.mutationEffective,
          true,
          "real native font interpretation/resource mutation applied",
        );
        assert.equal(report.rejected, true, "bound font guard must reject the mutation");
        assert.equal(report.latched, true, "restoration must not clear failure latch");
        assert.equal(report.success, false);
        assert.equal(report.failure, "PDF_GLYPH_INK_NOT_VERIFIED");
      }
    } finally {
      await tab.close();
    }
  });
}
