// Public native prerequisites precede the deliberately missing private query assertion.
// Only read-only hooks; no source, draw, receipt, or registration mutation.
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
  cache = await mkdtemp(resolve(tmpdir(), "p8-semantic-query-"));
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

// Separate contracts, NOT native passes: atomic multi-codepoint partial glyph;
// actual split-title reverse; source-font revoke; reentrant revoke; shared 64 MiB/
// 8M counters and allocation cleanup; unused hidden heading; clip/same-color/
// boundary combinations. These require independently proven fixtures/fault sites.
// The reverse case below is ordered TWO genuine items, not a claimed split title.
const cases = [
  "visible",
  "clone",
  "getter-item",
  "getter-array",
  "duplicate",
  "reverse",
  "cross-page",
  "cross-session",
  "empty",
  "destroy",
  "abort",
];
for (const mode of [0, 2])
  for (const scenario of cases) {
    // Mode0 establishes normal whole-title compatibility; adversarial cases use mode2.
    if (mode === 0 && scenario !== "visible") continue;
    test(`semantic private query mode${mode}: ${scenario}`, async (t) => {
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
              return { reader, controller, report, finalPages, ink, title, canvases };
            }
            try {
              const a = await run();
              // Missing export is reported only AFTER the independent native premises.
              if (!a.report.capability) return { reports };
              let target = a;
              const call = (items) => target.ink.hasUnsupportedSemanticAnchor(items);
              const outcome = { getterCalls: 0 };
              let input = a.title;
              if (scenario === "clone") input = a.title.map((i) => ({ ...i }));
              if (scenario === "getter-item")
                input = [
                  Object.defineProperty({}, "text", {
                    get() {
                      outcome.getterCalls++;
                      throw Error("UNTRUSTED_GETTER");
                    },
                  }),
                ];
              if (scenario === "getter-array") {
                input = new Array(1);
                Object.defineProperty(input, 0, {
                  get() {
                    outcome.getterCalls++;
                    throw Error("UNTRUSTED_GETTER");
                  },
                });
              }
              if (scenario === "duplicate") input = [a.title[0], a.title[0]];
              if (scenario === "empty") input = [];
              if (scenario === "cross-page")
                input = [a.finalPages[0].items.find((i) => i.text.trim())];
              if (scenario === "cross-session") {
                // FontFace capture permits one reader per realm. Two simultaneous
                // live sessions are not a supported premise. Retain genuine A items,
                // release A, then query the live B authority with that foreign identity.
                outcome.firstOwn = call(a.title);
                const foreign = a.title;
                await a.reader.destroy();
                const b = await run();
                if (!b.report.registered || b.report.readError || !b.title)
                  return { stage: "SECOND_SESSION_NATIVE_PREMISE", reports };
                target = b;
                input = foreign;
                outcome.distinct = foreign[0] !== b.title[0];
                outcome.sameText = foreign[0].text === b.title[0].text;
                outcome.originalStillLive = call(b.title);
              }
              if (scenario === "reverse") {
                const items = a.finalPages[1].items;
                const index = items.indexOf(a.title[0]);
                const next = items.slice(index + 1).find((i) => i.text.trim());
                if (!next) throw Error("BINDING_PREMISE: no second genuine ordered item");
                outcome.ordered = call([a.title[0], next]);
                input = [next, a.title[0]];
              }
              if (scenario === "destroy") {
                await a.reader.destroy();
                await a.reader.destroy();
              }
              if (scenario === "abort") a.controller.abort();
              try {
                outcome.value = call(input);
              } catch (e) {
                outcome.error = e.message;
              }
              if (!["visible"].includes(scenario)) {
                try {
                  void target.ink.pixels.stats;
                  outcome.revoked = false;
                } catch {
                  outcome.revoked = true;
                }
              }
              return { reports, outcome };
            } finally {
              for (const r of resources) {
                await r.reader.destroy();
                await r.loading.destroy();
                await r.baselineLoading.destroy();
              }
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
                assert.equal(
                  p.group,
                  true,
                  "NATIVE_PREMISE: current exact mode2 member contributes",
                );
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
        if (scenario === "visible")
          assert.equal(r.outcome.value, false, "live query remains usable after read");
        else {
          if (scenario === "reverse")
            assert.equal(
              r.outcome.ordered,
              false,
              "BINDING_PREMISE: actual ordered pair first accepted",
            );
          if (scenario === "cross-session") {
            assert.equal(r.outcome.firstOwn, false);
            assert.equal(r.outcome.distinct, true);
            assert.equal(r.outcome.sameText, true);
            assert.equal(r.outcome.originalStillLive, false);
          }
          assert.equal(
            r.outcome.getterCalls,
            0,
            "unregistered/accessor input rejected without running getter",
          );
          assert.equal(
            typeof r.outcome.error,
            "string",
            "forgery/lifetime must throw, not content false/true",
          );
          assert.equal(r.outcome.revoked, true, "guard failure revokes current session");
        }
      } finally {
        await page.close();
      }
    });
  }
