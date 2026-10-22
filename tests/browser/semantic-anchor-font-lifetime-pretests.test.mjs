// Public exact FontFace lifetime fault, after native/source/query premises.
// Readonly hooks retain the ORIGINAL private source-font guard. No proof injection.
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
const once = (source, anchor, extra) => {
  assert.equal(source.split(anchor).length, 2, "READONLY_OBSERVATION_ANCHOR_CHANGED");
  return source.replace(anchor, extra + anchor);
};
let server, browser, cache, origin;
before(async () => {
  cache = await mkdtemp(resolve(tmpdir(), "p8-semantic-font-lifetime-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
    plugins: [
      {
        name: "readonly-final-semantic-query",
        enforce: "pre",
        transform(source, id) {
          if (id.split("?")[0].endsWith("/lib/trace/record-extract/two-pass-pixel-bridge.ts"))
            return {
              code: once(
                source,
                "        const beforeSupport = resident;",
                "        globalThis.__FONT_SOURCE_GUARD__?.(first.output);\n",
              ),
              map: null,
            };
          if (!id.split("?")[0].endsWith("/lib/trace/record-extract/observed-read.ts")) return;
          let code = once(
            source,
            "        if (!structure) reject();\n        layoutPages.push(output.layoutItems);",
            "        globalThis.__QUERY_OUTPUT__?.(number, output);\n",
          );
          code = once(
            code,
            "      result = parseRecord(finalPages, selected);",
            "      globalThis.__QUERY_REGISTERED__?.(finalPages);\n",
          );
          // Explicit negative-only test fault: spend the EXISTING page counter.
          code = once(code, "        let sourceChecks = 0;", "");
          code = code.replace(
            "        let sourceChecks = 0;",
            "        let sourceChecks = 0;\n        globalThis.__FONT_PAGE_BUDGET__?.(number, { read: () => sourceChecks, exhaust: () => { if (sourceChecks > 8_000_000 - 2000) throw new Error('BUDGET_FAULT_PREMISE'); sourceChecks = 8_000_000 - 2000; } });",
          );
          code = once(
            code,
            "        const unsupportedSemanticAnchor = (items: readonly TextItem[]): boolean => {",
            "",
          );
          code = code.replace(
            "        const unsupportedSemanticAnchor = (items: readonly TextItem[]): boolean => {",
            "        const unsupportedSemanticAnchor = (items: readonly TextItem[]): boolean => {\n          globalThis.__FONT_BODY_START__?.(number, sourceChecks);",
          );
          code = once(
            code,
            "          if (!meaningful || current < 0 || covered !== anchorGlyphs[current].end) reject();",
            "          globalThis.__FONT_BODY_END__?.(number, sourceChecks);\n",
          );
          return { code, map: null };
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

const mode = 2;
// 64 MiB metadata boundary remains a separate unverified native contract.
for (const scenario of [
  "exact-source-font-revoke",
  "descriptor-trap-revoke",
  "shared-source-budget",
]) {
  test(`semantic font lifetime: ${scenario}`, async (t) => {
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
          body: "<!doctype html><title>Public semantic query</title>",
        });
      if (url.pathname.startsWith("/work/")) return route.abort();
      return route.continue();
    });
    try {
      await page.goto(origin);
      const r = await page.evaluate(
        async ({ context, mode, scenario }) => {
          const { createObservedRecordReader, requireObservedInk } =
            await import("/lib/trace/record-extract/observed-read.ts");
          const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs");
          const assets = "/trace-pdfjs/6.3.289/";
          pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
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
          const name =
            mode === 2 ? "synthetic-native-mode2-small-2022.pdf" : "synthetic-native-2022.pdf";
          const data = new Uint8Array(
            await (await fetch("/tests/fixtures/record-extract/pdf/" + name)).arrayBuffer(),
          );
          const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
          const sourceGuards = new Map(),
            pageBudgets = new Map(),
            bodyStarts = new Map(),
            bodyCosts = new Map();
          globalThis.__FONT_PAGE_BUDGET__ = (number, budget) => pageBudgets.set(number, budget);
          globalThis.__FONT_BODY_START__ = (number, count) => bodyStarts.set(number, count);
          globalThis.__FONT_BODY_END__ = (number, count) =>
            bodyCosts.set(number, count - bodyStarts.get(number));
          let activePage;
          globalThis.__FONT_SOURCE_GUARD__ = (output) => {
            if (sourceGuards.has(activePage))
              throw Error("SOURCE_GUARD_PREMISE: duplicate page capture");
            sourceGuards.set(activePage, output.assertSourceFonts);
          };
          const resources = [],
            reports = [];
          async function run() {
            const reader = createObservedRecordReader(document, pdfjs),
              controller = new AbortController();
            const loading = pdfjs.getDocument({ ...options, data: data.slice() });
            const baselineLoading = pdfjs.getDocument({ ...options, data: data.slice() });
            const resource = { reader, loading, baselineLoading };
            resources.push(resource);
            const doc = await loading.promise,
              baseline = await baselineLoading.promise;
            const outputs = new Map(),
              canvases = [];
            const report = {
              pages: doc.numPages,
              renders: [],
              nativeEqual: true,
              registered: false,
            };
            reports.push(report);
            const frames = [];
            for (let n = 1; n <= baseline.numPages; n++) {
              const p = await baseline.getPage(n),
                viewport = p.getViewport({ scale: 1 });
              const canvas = document.createElement("canvas");
              canvas.width = viewport.width;
              canvas.height = viewport.height;
              const ctx = canvas.getContext("2d", { willReadFrequently: true });
              try {
                await p.render({ canvas, canvasContext: ctx, viewport }).promise;
                frames.push(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
              } finally {
                canvas.width = canvas.height = 0;
              }
            }
            const getPage = doc.getPage.bind(doc),
              wrapped = new WeakSet();
            doc.getPage = async (number) => {
              const p = await getPage(number);
              if (wrapped.has(p)) return p;
              wrapped.add(p);
              const render = p.render.bind(p);
              p.render = (opts) => {
                activePage = number;
                const ctx = opts.canvasContext ?? opts.canvas.getContext("2d");
                canvases.push(opts.canvas);
                report.renders.push(number);
                const task = render(opts);
                return {
                  ...task,
                  cancel: () => task.cancel(),
                  promise: task.promise.then(() => {
                    report.nativeEqual &&= equal(
                      ctx.getImageData(0, 0, opts.canvas.width, opts.canvas.height).data,
                      frames[number - 1],
                    );
                  }),
                };
              };
              return p;
            };
            let finalPages, ink, title;
            globalThis.__QUERY_OUTPUT__ = (n, output) => outputs.set(n, output);
            globalThis.__QUERY_REGISTERED__ = (pages) => {
              finalPages = pages;
              ink = requireObservedInk(pages[1]);
              title = pages[1].items.filter((i) => i.text.replace(/\s/gu, "") === "[1학년]");
              report.registered = !!ink && Object.isFrozen(pages[1]) && title.length === 1;
              report.capability = typeof ink?.hasUnsupportedSemanticAnchor === "function";
              if (report.capability && report.registered) {
                // Actual original final item, queried while parser's registry is live.
                report.beforeParse = ink.hasUnsupportedSemanticAnchor(title);
              }
            };
            try {
              const result = await reader.read(
                doc,
                { ...context, layoutVersion: "TRACE-auto-2" },
                controller.signal,
              );
              report.scores = result.data.grades.map((g) => g.rawScore);
              report.issueCodes = result.issues.map((i) => i.code);
            } catch (e) {
              report.readError = e.message;
            }
            const output = outputs.get(2);
            if (output) {
              const sources = output.layoutItems.filter(
                (i) => i.text.replace(/\s/gu, "") === "[1학년]",
              );
              report.sourceTitleCount = sources.length;
              const glyphs = output.glyphs.filter(
                (g) => g.operatorOrder === sources[0]?.operatorOrder,
              );
              report.titleUnicode = glyphs.map((g) => g.unicode).join("");
              report.members = glyphs.map((g) => ({
                unicode: g.unicode,
                paints: g.paints.map((p) => {
                  const rows = output.pixels.assessments.filter(
                    (row) =>
                      row.source.operatorOrder === g.operatorOrder &&
                      row.source.glyphOrdinal === g.glyphOrdinal &&
                      row.source.callOrdinal === p.callOrdinal &&
                      row.source.kind === `text-${p.kind}`,
                  );
                  if (rows.length !== 1)
                    throw Error("NATIVE_PREMISE: exact source tuple is not unique");
                  const row = rows[0];
                  return {
                    kind: p.kind,
                    verified: row.verified,
                    group: output.pixels.glyphGroupContribution(row.paintId),
                    composed: output.pixels.composedText(row.paintId),
                    clipLoss: row.clipLoss,
                    occludedSameColor: row.occludedSameColor,
                    boundaryContact: row.boundaryContact,
                  };
                }),
              }));
            }
            return { reader, controller, report, finalPages, ink, title, canvases, doc, outputs };
          }
          try {
            const a = await run();
            const outcome = {};
            const result = () => ({ reports, outcome });
            if (!a.report.registered || a.report.readError || !a.title)
              return { ...result(), stage: "FINAL_REGISTRY_PREMISE" };
            if (!a.report.capability) return { ...result(), stage: "QUERY_CAPABILITY_PREMISE" };
            const query = (items = a.title) => a.ink.hasUnsupportedSemanticAnchor(items);
            outcome.queryBefore = query();
            outcome.originalBodyVisits = bodyCosts.get(2);
            const output = a.outputs.get(2);
            const layout = output.layoutItems.find((i) => i.text.replace(/\s/gu, "") === "[1학년]");
            const glyphs = output.glyphs.filter((g) => g.operatorOrder === layout.operatorOrder);
            const refs = [...new Set(glyphs.map((g) => g.fontRef))];
            outcome.sourceFontCount = refs.length;
            if (refs.length !== 1) return { ...result(), stage: "SOURCE_FONT_IDENTITY_PREMISE" };
            const pdfPage = await a.doc.getPage(2);
            const font = pdfPage.commonObjs.get(refs[0]);
            const canonical = (name) =>
              typeof name === "string" ? name.trim().replace(/^(["'])(.*)\1$/, "$2") : null;
            const loadedName = canonical(font?.loadedName);
            outcome.loadedNamePresent = typeof loadedName === "string" && loadedName.length > 0;
            const allFaces = [...document.fonts];
            const matches = allFaces.filter((face) => canonical(face.family) === loadedName);
            outcome.matchCount = matches.length;
            if (!outcome.loadedNamePresent || matches.length !== 1)
              return { ...result(), stage: "EXACT_FONTFACE_PREMISE" };
            const face = matches[0];
            outcome.faceLoaded = face.status === "loaded";
            const guard = sourceGuards.get(2);
            outcome.guardCaptured = typeof guard === "function";
            if (!outcome.guardCaptured)
              return { ...result(), stage: "SOURCE_GUARD_CAPTURE_PREMISE" };
            try {
              guard();
              outcome.guardBefore = true;
            } catch (e) {
              outcome.guardBefore = false;
              outcome.guardBeforeError = e.message;
            }
            if (!outcome.guardBefore)
              return { ...result(), stage: "SOURCE_GUARD_ALREADY_INVALID_PREMISE" };
            const deleteExactFace = () => {
              outcome.deleted = document.fonts.delete(face);
              outcome.absent = !document.fonts.has(face);
              outcome.onlyExactFaceRemoved =
                document.fonts.size === allFaces.length - 1 &&
                allFaces
                  .filter((other) => other !== face)
                  .every((other) => document.fonts.has(other));
              try {
                guard();
                outcome.guardAfter = true;
              } catch (e) {
                outcome.guardAfter = false;
                outcome.guardAfterError = e.message;
              }
            };
            let queryItems = a.title;
            if (scenario === "shared-source-budget") {
              // An exact source font byte loop alone is longer than the remainder.
              // This is metadata only, never font bytes or source text output.
              outcome.fontByteLength = font.data.byteLength;
              const budget = pageBudgets.get(2);
              outcome.budgetCaptured = !!budget;
              if (!budget) return { ...result(), stage: "PAGE_BUDGET_CAPTURE_PREMISE" };
              budget.exhaust();
              outcome.faultCounter = budget.read();
              outcome.fontStillLoaded = document.fonts.has(face) && face.status === "loaded";
            } else if (scenario === "descriptor-trap-revoke") {
              outcome.trapCalls = 0;
              queryItems = new Proxy(a.title, {
                getOwnPropertyDescriptor(target, key) {
                  if (key === "0" && outcome.trapCalls++ === 0) deleteExactFace();
                  return Reflect.getOwnPropertyDescriptor(target, key);
                },
              });
            } else deleteExactFace();
            // No reader dispose/session mutation before query; only exact face
            // deletion or the explicit shared-counter negative fault above.
            try {
              outcome.queryAfter = query(queryItems);
            } catch (e) {
              outcome.queryError = e.message;
            }
            if (scenario === "shared-source-budget") {
              outcome.fontPreserved = document.fonts.has(face);
              try {
                void a.ink.pixels.stats;
                outcome.revoked = false;
              } catch {
                outcome.revoked = true;
              }
              try {
                query();
                outcome.repeatRejected = false;
              } catch {
                outcome.repeatRejected = true;
              }
              await a.reader.destroy();
              await a.reader.destroy();
              outcome.canvasesReleased = a.canvases.every((c) => c.width * c.height === 0);
            }
            return result();
          } finally {
            for (const r of resources) {
              await r.reader.destroy();
              await r.loading.destroy();
              await r.baselineLoading.destroy();
            }
            delete globalThis.__FONT_PAGE_BUDGET__;
            delete globalThis.__FONT_BODY_START__;
            delete globalThis.__FONT_BODY_END__;
            delete globalThis.__FONT_SOURCE_GUARD__;
            delete globalThis.__QUERY_OUTPUT__;
            delete globalThis.__QUERY_REGISTERED__;
          }
        },
        { context: ruledRecordFixture().context, mode, scenario },
      );
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
      for (const row of r.reports) {
        assert.equal(
          row.readError,
          undefined,
          `NATIVE_PREMISE: closed reader completed; stage=${r.stage ?? "query"}; error=${row.readError ?? "none"}; registered=${row.registered}`,
        );
        assert.equal(row.pages, 3);
        assert.deepEqual(row.renders, [1, 1, 2, 2, 3, 3]);
        assert.equal(
          row.nativeEqual,
          true,
          "NATIVE_PREMISE: both complete passes match independent original RGBA",
        );
        assert.deepEqual(row.scores, [90, 82, null, null]);
        assert.equal(
          row.registered,
          true,
          "REGISTRY_PREMISE: original final page and unique title",
        );
        assert.equal(row.sourceTitleCount, 1);
        assert.equal(row.titleUnicode, "[1학년]");
        assert.equal(row.members.length, 5);
        for (const glyph of row.members) {
          assert.equal(glyph.paints.length, mode === 2 ? 2 : 1);
          for (const p of glyph.paints) {
            if (mode === 2)
              assert.equal(p.group, true, "NATIVE_PREMISE: current exact mode2 member contributes");
            else
              assert.equal(
                p.verified || p.composed,
                true,
                "NATIVE_PREMISE: current mode0 fill verified",
              );
            assert.equal(Boolean(p.clipLoss || p.occludedSameColor || p.boundaryContact), false);
          }
        }
        if (mode === 2)
          assert.equal(
            row.members.some((g) => g.paints.some((p) => p.composed === false)),
            true,
          );
      }
      t.diagnostic(
        JSON.stringify({
          stage: "NATIVE_AND_FINAL_REGISTRY_PREMISES",
          mode,
          scenario,
          reports: r.reports,
        }),
      );
      for (const row of r.reports) {
        assert.equal(
          row.capability,
          true,
          "SEMANTIC_ANCHOR_QUERY_CAPABILITY_RED: final registry lacks private query",
        );
        assert.equal(row.beforeParse, false, "whole visible title accepted before parse");
      }
      t.diagnostic(JSON.stringify({ stage: r.stage ?? "FONT_REVOKE_QUERY", outcome: r.outcome }));
      const o = r.outcome;
      assert.equal(
        o.queryBefore,
        false,
        "live original final title query before any font mutation",
      );
      assert.equal(o.sourceFontCount, 1);
      assert.equal(o.loadedNamePresent, true);
      assert.equal(o.matchCount, 1, "exact PDF.js loadedName maps to one FontFace");
      assert.equal(o.faceLoaded, true);
      assert.equal(o.guardCaptured, true);
      assert.equal(
        o.guardBefore,
        true,
        `SOURCE_GUARD_LIFETIME_PREMISE: ${o.guardBeforeError ?? r.stage ?? "unknown"}`,
      );
      if (scenario === "shared-source-budget") {
        assert.ok(
          Number.isSafeInteger(o.originalBodyVisits) &&
            o.originalBodyVisits > 0 &&
            o.originalBodyVisits < 2000,
          "PREMISE: original semantic body fits remainder, independently of new font checks",
        );
        assert.ok(
          o.fontByteLength > 2000,
          "PREMISE: actual pinned font-byte comparison alone exceeds remainder",
        );
        assert.equal(o.budgetCaptured, true);
        assert.equal(o.faultCounter, 7_998_000);
        assert.equal(o.fontStillLoaded, true);
        assert.equal(o.fontPreserved, true);
        assert.equal(
          o.queryError,
          "PDF_INK_GEOMETRY_LIMIT",
          "SHARED_FONT_COST_RED: preserve actual source-budget LIMIT code",
        );
        assert.equal(o.revoked, true);
        assert.equal(o.repeatRejected, true);
        assert.equal(o.canvasesReleased, true);
      } else {
        if (scenario === "descriptor-trap-revoke")
          assert.equal(o.trapCalls, 1, "exact deletion occurs INSIDE query input descriptor read");
        assert.equal(o.deleted, true);
        assert.equal(o.absent, true);
        assert.equal(o.onlyExactFaceRemoved, true, "unrelated FontFaces preserved");
        assert.equal(
          o.guardAfter,
          false,
          "original source-font guard independently detects deletion",
        );
        assert.equal(typeof o.guardAfterError, "string");
        assert.equal(
          typeof o.queryError,
          "string",
          "SEMANTIC_FONT_LIFETIME_RED: query must reject after proven source-font revoke",
        );
      }
    } finally {
      await page.close();
    }
  });
}
