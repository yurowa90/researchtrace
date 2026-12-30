import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";

// Standalone public-module integration, not the school UI or live Google.
const root = fileURLToPath(new URL("../../", import.meta.url));
const byteCandidate = process.env.TRACE_SOURCE_BYTE_CANDIDATE === "1";
let server, browser, origin, cache;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/ink-browser-cache-"));
  server = await createServer({
    configFile: false,
    envDir: false,
    plugins: byteCandidate
      ? [
          await (
            await import("../../scripts/p8-source-font-byte-candidate.mjs")
          ).createSourceFontByteCandidate(root),
        ]
      : [],
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    server: { host: "127.0.0.1", port: 0, hmr: false },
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

// Source-font observation points only, not unseen restored-mutation history.
// No caller validator or renderer/proof registration is supplied to the API.
for (const mode of [
  "normal",
  ...(byteCandidate
    ? [
        "candidate-reserve-abort",
        "candidate-reserve-reentry",
        "candidate-cap-short",
        "candidate-late-reserve-abort",
        "candidate-late-reserve-reentry",
      ]
    : []),
  ...Object.keys(descriptorChanges),
  "resource-bytes",
  "source-snapshot",
  "copied-guard",
  "resolver-replaced",
  "signal-abort",
  "document-dispose",
  "later-page-font-scope",
  "resolver-source-during-guard",
  "resolver-viewport-during-guard",
  "resolver-abort-during-guard",
  "resolver-reentry-caught",
]) {
  test("post-render source font lifetime: " + mode, async () => {
    const tab = await browser.newPage();
    const external = [];
    try {
      await tab.route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== new URL(origin).origin) {
          external.push(url.origin);
          return route.abort();
        }
        if (url.pathname === "/")
          return route.fulfill({
            contentType: "text/html",
            body: "<!doctype html><title>Public source font lifetime</title>",
          });
        return route.continue();
      });
      await tab.goto(origin);
      const report = await tab.evaluate(
        async ({ mode, descriptorChanges, byteCandidate }) => {
          const {
            createGlyphCandidateDocument,
            createClosedSourceAccounting,
            readSourceByteCandidateMetrics,
          } = await import("/lib/trace/record-extract/glyph-ink-observer.ts");
          const { snapshotPdfOperators } =
            await import("/lib/trace/record-extract/read-adapter.ts");
          const { collectPageStructure } =
            await import("/lib/trace/record-extract/pdf-structure.ts");
          const assets = "/trace-pdfjs/6.3.289/";
          const pdfjs = await import(assets + "pdf.mjs");
          pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
          const observer = createGlyphCandidateDocument(document);
          const loadings = [],
            resources = new Map(),
            canvases = [],
            contexts = [];
          const error = (fn) => {
            try {
              fn();
              return null;
            } catch (e) {
              return e.message;
            }
          };
          let nativeCount = 0,
            savedEventGuard;
          const bytes = new Uint8Array(
            await (
              await fetch("/tests/fixtures/record-extract/pdf/synthetic-glyph-clamp.pdf")
            ).arrayBuffer(),
          );
          const observe = async () => {
            const loading = pdfjs.getDocument({
              data: new Uint8Array(bytes),
              fontExtraProperties: true,
              isEvalSupported: false,
              verbosity: 0,
              standardFontDataUrl: assets + "standard_fonts/",
              cMapUrl: assets + "cmaps/",
              cMapPacked: true,
              wasmUrl: assets + "wasm/",
            });
            loadings.push(loading);
            const pdf = await loading.promise,
              page = await pdf.getPage(1),
              raw = await page.getOperatorList();
            const refs = [
              ...new Set(
                raw.fnArray.flatMap((op, i) =>
                  op === pdfjs.OPS.setFont ? [raw.argsArray[i][0]] : [],
                ),
              ),
            ];
            await Promise.all(
              refs.map((ref) => new Promise((done) => page.commonObjs.get(ref, done))),
            );
            for (const ref of refs) {
              if (resources.has(ref))
                throw Error("PREREQUISITE: distinct document font refs required");
              resources.set(ref, page.commonObjs.get(ref));
            }
            const source = snapshotPdfOperators(raw, pdfjs.OPS.constructPath),
              viewport = page.getViewport({ scale: 1 });
            const controller = new AbortController();
            // The same real resolver serves rendering and post-render checks.
            // The test arms it only after genuine rendering and a clean guard.
            let resolverAction;
            const resolverObservation = { calls: 0, completed: 0, originalFont: true };
            const resolvePageFont = (ref) => {
              const font = resources.get(ref);
              if (resolverAction) {
                const action = resolverAction;
                resolverAction = undefined;
                resolverObservation.calls++;
                action();
                resolverObservation.completed++;
                resolverObservation.originalFont &&= font === resources.get(ref);
              }
              return font;
            };
            const input = {
              operators: source,
              viewport,
              OPS: pdfjs.OPS,
              resolveFont: resolvePageFont,
              signal: controller.signal,
              nativeHooks: {
                afterNative(event) {
                  nativeCount++;
                  event.assertBoundFont();
                  savedEventGuard = event.assertBoundFont;
                },
              },
              render({ canvas, context, operationsFilter }) {
                canvases.push(canvas);
                contexts.push(context);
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
            };
            const output = await observer.observeCandidatePage(input);
            return {
              output,
              source,
              input,
              controller,
              refs,
              resolvePageFont,
              resolverObservation,
              armResolver(action) {
                resolverAction = action;
              },
            };
          };
          try {
            const first = await observe();
            const prerequisite = {
              nativeCount,
              glyphCount: first.output.glyphCandidates.length,
              released: canvases.every((c) => c.width === 0 && c.height === 0),
              restored: contexts.every((c) =>
                ["fillText", "strokeText", "clip", "save", "restore"].every(
                  (k) => !Object.hasOwn(c, k),
                ),
              ),
              eventExpired: error(() => savedEventGuard()),
            };
            if (typeof first.output.assertSourceFonts !== "function")
              return { prerequisite, apiMissing: true };
            const guard = first.output.assertSourceFonts;
            let reserveAction;
            const accounting = byteCandidate
              ? createClosedSourceAccounting(() => {
                  const action = reserveAction;
                  reserveAction = undefined;
                  action?.();
                })
              : undefined;
            const beforeMetrics = byteCandidate ? readSourceByteCandidateMetrics() : null;
            const countBefore = accounting?.count();
            const initialError = error(() => guard(accounting));
            const initialCost = byteCandidate ? accounting.count() - countBefore : null;
            const afterMetrics = byteCandidate ? readSourceByteCandidateMetrics() : null;
            let genericCost = null,
              expectedSaving = null,
              genericMetrics = null,
              lateObservedByteWork = null;
            if (byteCandidate && mode === "normal") {
              let visits = 0;
              const genericBefore = readSourceByteCandidateMetrics();
              guard({
                visit() {
                  visits++;
                },
                reserve() {},
              });
              genericCost = visits;
              const genericAfter = readSourceByteCandidateMetrics();
              genericMetrics = Object.fromEntries(
                Object.keys(genericAfter).map((k) => [k, genericAfter[k] - genericBefore[k]]),
              );
              expectedSaving = first.refs.reduce((sum, ref) => {
                const n = resources.get(ref).data.length;
                return sum + n - Math.ceil(n / 8);
              }, 0);
            }
            let mutationEffective = false,
              rejection = null,
              latched = null,
              independentError = null,
              resolverCalls = 0;
            let undo = () => {};
            let resolverDuringGuard;
            if (mode.startsWith("candidate-")) {
              if (mode === "candidate-cap-short") {
                while (accounting.count() < 8_000_000 - initialCost + 1) accounting.visit();
                mutationEffective = true;
              } else if (mode.startsWith("candidate-late-")) {
                const before = readSourceByteCandidateMetrics().closedByteVisits;
                const action = () => {
                  const difference = readSourceByteCandidateMetrics().closedByteVisits - before;
                  if (difference === 0) {
                    reserveAction = action;
                    return;
                  }
                  lateObservedByteWork = difference;
                  if (mode.endsWith("abort")) first.controller.abort();
                  else error(() => guard(accounting));
                  mutationEffective = true;
                };
                reserveAction = action;
              } else
                reserveAction = () => {
                  if (mode === "candidate-reserve-abort") first.controller.abort();
                  else error(() => guard(accounting));
                  mutationEffective = true;
                };
              rejection = error(() => guard(accounting));
              latched = error(() => guard(accounting));
            } else if (mode.startsWith("resolver-") && mode !== "resolver-replaced") {
              const beforeNativeCount = nativeCount;
              const beforeCalls = first.resolverObservation.calls;
              let nestedRejection = null,
                remainsChanged = false;
              if (mode === "resolver-source-during-guard") {
                const index = first.source.fnArray.indexOf(pdfjs.OPS.setFont);
                const row = first.source.argsArray[index],
                  old = row[1];
                if (!Number.isFinite(old)) throw Error("PREREQUISITE: numeric source font size");
                first.armResolver(() => {
                  row[1] = old + 0.125;
                  mutationEffective = row[1] !== old;
                });
                undo = () => {
                  remainsChanged = row[1] !== old;
                  row[1] = old;
                };
              } else if (mode === "resolver-viewport-during-guard") {
                const transform = first.input.viewport.transform,
                  old = transform[4];
                if (!Number.isFinite(old)) throw Error("PREREQUISITE: numeric viewport transform");
                first.armResolver(() => {
                  transform[4] = old + 0.125;
                  mutationEffective = transform[4] !== old;
                });
                undo = () => {
                  remainsChanged = transform[4] !== old;
                  transform[4] = old;
                };
              } else if (mode === "resolver-abort-during-guard") {
                if (first.controller.signal.aborted)
                  throw Error("PREREQUISITE: live original signal");
                first.armResolver(() => {
                  first.controller.abort();
                  mutationEffective = first.controller.signal.aborted;
                });
              } else {
                first.armResolver(() => {
                  // Catch the nested error: the outer call must still reject its
                  // independent failure latch, even though the resolver returns.
                  nestedRejection = error(() => guard(accounting));
                  mutationEffective = nestedRejection !== null;
                });
              }
              try {
                rejection = error(() => guard(accounting));
              } finally {
                undo();
              }
              latched = error(() => guard(accounting));
              resolverDuringGuard = {
                beforeCalls,
                ...first.resolverObservation,
                sameResolver: first.input.resolveFont === first.resolvePageFont,
                noNativeCall: nativeCount === beforeNativeCount,
                remainsChanged,
                nestedRejection,
              };
            } else if (mode === "normal") {
              // Receiver changes cannot select new page/font inputs.
              independentError = error(() =>
                Reflect.apply(guard, { fontRef: "FORGED", resolveFont: () => null }, [accounting]),
              );
            } else if (mode === "later-page-font-scope") {
              const second = await observe();
              if (typeof second.output.assertSourceFonts !== "function")
                throw Error("SECOND_SOURCE_FONT_GUARD_MISSING");
              const font = resources.get(second.refs[0]),
                data = font.data,
                old = data[data.length - 1];
              data[data.length - 1] = old ^ 1;
              mutationEffective = data[data.length - 1] !== old;
              try {
                independentError = error(() => guard(accounting));
                rejection = error(() => second.output.assertSourceFonts(accounting));
              } finally {
                data[data.length - 1] = old;
              }
              latched = error(() => second.output.assertSourceFonts(accounting));
            } else if (mode === "signal-abort") {
              first.controller.abort();
              mutationEffective = first.controller.signal.aborted;
              rejection = error(() => guard(accounting));
              latched = error(() => guard(accounting));
            } else if (mode === "document-dispose") {
              observer.dispose();
              mutationEffective = true;
              rejection = error(() => guard(accounting));
              latched = error(() => guard(accounting));
            } else {
              const font = resources.get(first.refs[0]);
              const face = [...document.fonts].find(
                (f) => f.family.replace(/^['"]|['"]$/g, "") === font.loadedName,
              );
              if (!face) throw Error("PREREQUISITE: source face missing");
              if (mode in descriptorChanges) {
                const old = face[mode];
                face[mode] = descriptorChanges[mode];
                mutationEffective = face[mode] !== old;
                undo = () => {
                  face[mode] = old;
                };
              } else if (mode === "source-snapshot") {
                const i = first.source.fnArray.indexOf(pdfjs.OPS.setFont),
                  row = first.source.argsArray[i],
                  old = row[0];
                row[0] = "FORGED_SOURCE_FONT";
                mutationEffective = row[0] !== old;
                undo = () => {
                  row[0] = old;
                };
              } else {
                const data = font.data,
                  old = data[data.length - 1];
                data[data.length - 1] = old ^ 1;
                mutationEffective = data[data.length - 1] !== old;
                undo = () => {
                  data[data.length - 1] = old;
                };
                if (mode === "resolver-replaced")
                  first.input.resolveFont = () => {
                    resolverCalls++;
                    return null;
                  };
              }
              try {
                rejection = error(() =>
                  mode === "copied-guard"
                    ? Reflect.apply(
                        guard,
                        { assertSourceFonts: guard, fontRef: "FORGED", resolveFont: () => null },
                        [accounting],
                      )
                    : guard(accounting),
                );
              } finally {
                undo();
              }
              latched = error(() => guard(accounting));
            }
            observer.dispose();
            return {
              prerequisite,
              candidate: byteCandidate
                ? {
                    beforeMetrics,
                    afterMetrics,
                    initialCost,
                    genericCost,
                    expectedSaving,
                    genericMetrics,
                    lateObservedByteWork,
                    supported:
                      typeof Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "detached")
                        ?.get === "function",
                  }
                : null,
              apiMissing: false,
              initialError,
              mutationEffective,
              rejection,
              latched,
              independentError,
              resolverCalls,
              resolverDuringGuard,
              disposed: error(() => guard(accounting)),
              finalMetrics: byteCandidate ? readSourceByteCandidateMetrics() : null,
            };
          } finally {
            observer.dispose();
            for (const loading of loadings) await loading.destroy();
          }
        },
        { mode, descriptorChanges, byteCandidate },
      );
      assert.deepEqual(external, []);
      assert.ok(report.prerequisite.nativeCount > 0);
      assert.ok(report.prerequisite.glyphCount > 0);
      assert.equal(report.prerequisite.released, true);
      assert.equal(report.prerequisite.restored, true);
      assert.ok(
        report.prerequisite.eventExpired,
        "active event guard must remain expired after rendering",
      );
      assert.equal(report.apiMissing, false, "SOURCE_FONT_LIFETIME_API_MISSING");
      assert.equal(report.initialError, null);
      if (byteCandidate) {
        const c = report.candidate;
        assert.equal(c.supported, true);
        assert.equal(c.afterMetrics.closedGuards - c.beforeMetrics.closedGuards, 1);
        assert(c.afterMetrics.closedComparisons > c.beforeMetrics.closedComparisons);
        assert.equal(c.afterMetrics.closedGuardGenericComparisons, 0);
        assert.equal(c.afterMetrics.activeClosedGuards, 0);
        assert.equal(report.finalMetrics.activeClosedGuards, 0);
        assert.equal(report.finalMetrics.closedGuardGenericComparisons, 0);
        if (mode.startsWith("candidate-late-")) assert(c.lateObservedByteWork > 0);
        if (mode === "normal") {
          assert.equal(c.genericCost - c.initialCost, c.expectedSaving);
          assert.equal(c.genericMetrics.closedGuards, 0);
          assert.equal(c.genericMetrics.closedComparisons, 0);
          assert(c.genericMetrics.genericComparisons > 0);
        }
        if (mode === "candidate-cap-short")
          assert.equal(report.rejection, "PDF_INK_GEOMETRY_LIMIT");
      }
      if (mode.startsWith("resolver-") && mode !== "resolver-replaced") {
        const observed = report.resolverDuringGuard;
        assert.equal(observed.beforeCalls, 0, "callback must not run during genuine rendering");
        assert.equal(observed.calls, 1, "owned original resolver must run the armed callback");
        assert.equal(
          observed.completed,
          1,
          "resolver must finish without propagating callback errors",
        );
        assert.equal(observed.originalFont, true, "resolver must return its original font object");
        assert.equal(observed.sameResolver, true, "resolver function identity remains unchanged");
        assert.equal(observed.noNativeCall, true, "post-render callback cannot add native paints");
        if (mode === "resolver-source-during-guard" || mode === "resolver-viewport-during-guard")
          assert.equal(observed.remainsChanged, true, "mutation persists until the guard returns");
        if (mode === "resolver-reentry-caught") assert.ok(observed.nestedRejection);
      }
      if (mode === "normal") assert.equal(report.independentError, null);
      else {
        assert.equal(report.mutationEffective, true, "native/source mutation must really apply");
        assert.ok(report.rejection, "changed bound source must reject");
        assert.ok(report.latched, "restoring values must not clear a detected failure");
        if (mode === "later-page-font-scope")
          assert.equal(
            report.independentError,
            null,
            "later font must not expand earlier page scope",
          );
        if (mode === "resolver-replaced")
          assert.equal(report.resolverCalls, 0, "resolver function identity must be captured");
      }
      assert.ok(report.disposed, "source guard cannot outlive its observer document");
    } finally {
      await tab.close();
    }
  });
}
