// Public shared 64MiB query key-array reservation boundaries.
// These are boundary regressions, not a claim of a new genuine product RED.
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
  cache = await mkdtemp(resolve(tmpdir(), "p8-semantic-key-reservation-"));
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
          if (id.split("?")[0].endsWith("/lib/trace/record-extract/glyph-ink-observer.ts")) {
            const pattern =
              /    accounting\.reserve\((64 \+ [^;\n]+)\);\n    const keys = Object\.keys\(owned\);/g;
            assert.equal([...source.matchAll(pattern)].length, 1, "OWNED_KEY_RESERVATION_ANCHOR");
            const code = source.replace(
              pattern,
              (_, expression) =>
                `    globalThis.__KEY_STAGE__?.("before-reserve", ${expression});\n    accounting.reserve(${expression});\n    globalThis.__KEY_STAGE__?.("reserved", ${expression});\n    globalThis.__KEY_STAGE__?.("before-keys", ${expression});\n    const keys = Object.keys(owned);\n    globalThis.__KEY_STAGE__?.("after-keys", keys.length);`,
            );
            return { code, map: null };
          }
          if (!id.split("?")[0].endsWith("/lib/trace/record-extract/observed-read.ts")) return;
          let code = once(
            source,
            "      result = parseRecord(finalPages, selected);",
            "      globalThis.__QUERY_REGISTERED__?.(finalPages);\n",
          );
          code = once(
            code,
            "        if (!structure) reject();\n        layoutPages.push(output.layoutItems);",
            "        globalThis.__QUERY_OUTPUT__?.(number, output);\n",
          );
          code = once(
            code,
            "    let queries = 0,",
            "    globalThis.__KEY_DOCUMENT_BUDGET__?.({ read: () => sourceMetadataBytes, spend: reserveSource });\n",
          );
          code = once(code, "    const reserveSource = (bytes: number) => {", "");
          code = code.replace(
            "    const reserveSource = (bytes: number) => {",
            "    const reserveSource = (bytes: number) => {\n      globalThis.__KEY_RESERVE_ATTEMPT__?.(bytes, sourceMetadataBytes);",
          );
          code = once(
            code,
            "      sourceMetadataBytes += bytes;",
            "      globalThis.__KEY_RESERVE_ACCEPTED__?.(bytes, sourceMetadataBytes);\n",
          );
          code = once(
            code,
            "        const unsupportedSemanticAnchor = (items: readonly TextItem[]): boolean => {",
            "",
          );
          code = code.replace(
            "        const unsupportedSemanticAnchor = (items: readonly TextItem[]): boolean => {",
            "        const unsupportedSemanticAnchor = (items: readonly TextItem[]): boolean => {\n          globalThis.__KEY_QUERY_BODY__?.();",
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
for (const scenario of ["short-one", "exact-envelope"]) {
  test(`semantic key-array reservation: ${scenario}`, async (t) => {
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
          let documentBudget,
            armed = false,
            injected = false,
            spending = false,
            activePage;
          const outcome = { stages: [], attempts: [], accepted: [], bodyAfterFault: 0 };
          globalThis.__KEY_DOCUMENT_BUDGET__ = (value) => {
            documentBudget = value;
          };
          globalThis.__KEY_RESERVE_ATTEMPT__ = (bytes, resident) => {
            if (armed && injected && !spending) outcome.attempts.push({ bytes, resident });
          };
          globalThis.__KEY_RESERVE_ACCEPTED__ = (bytes, resident) => {
            if (armed && injected && !spending) outcome.accepted.push({ bytes, resident });
          };
          globalThis.__KEY_QUERY_BODY__ = () => {
            if (armed && injected) outcome.bodyAfterFault++;
          };
          globalThis.__KEY_STAGE__ = (stage, value) => {
            if (!armed) return;
            if (stage === "before-reserve" && !injected) {
              if (!Number.isSafeInteger(value) || value < 64 || (value - 64) % 8)
                throw Error("ENVELOPE_PREMISE");
              const remainder = value - (scenario === "short-one" ? 1 : 0);
              const delta = 64 * 2 ** 20 - remainder - documentBudget.read();
              if (!Number.isSafeInteger(delta) || delta < 0) throw Error("SHARED_BUDGET_PREMISE");
              spending = true;
              try {
                documentBudget.spend(delta);
              } finally {
                spending = false;
              }
              injected = true;
              outcome.envelope = value;
              outcome.faultResident = documentBudget.read();
              outcome.remainder = 64 * 2 ** 20 - outcome.faultResident;
            }
            outcome.stages.push({ stage, value });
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

            const result = () => ({ reports, outcome });
            if (!a.report.registered || a.report.readError || !a.title)
              return { ...result(), stage: "FINAL_REGISTRY_PREMISE" };
            if (!a.report.capability) return { ...result(), stage: "QUERY_CAPABILITY_PREMISE" };
            const query = (items = a.title) => a.ink.hasUnsupportedSemanticAnchor(items);
            outcome.queryBefore = query();
            outcome.budgetCaptured = !!documentBudget;
            if (!documentBudget) return { ...result(), stage: "DOCUMENT_BUDGET_PREMISE" };
            armed = true;
            try {
              outcome.queryAfter = query();
            } catch (e) {
              outcome.queryError = e.message;
            }
            armed = false;
            outcome.injected = injected;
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
            outcome.canvasesReleased =
              a.canvases.length > 0 && a.canvases.every((c) => c.width * c.height === 0);
            return result();
          } finally {
            for (const r of resources) {
              await r.reader.destroy();
              await r.loading.destroy();
              await r.baselineLoading.destroy();
            }
            for (const key of [
              "__KEY_DOCUMENT_BUDGET__",
              "__KEY_RESERVE_ATTEMPT__",
              "__KEY_RESERVE_ACCEPTED__",
              "__KEY_QUERY_BODY__",
              "__KEY_STAGE__",
              "__QUERY_OUTPUT__",
              "__QUERY_REGISTERED__",
            ])
              delete globalThis[key];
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
      t.diagnostic(
        JSON.stringify({ stage: r.stage ?? "KEY_RESERVATION_QUERY", outcome: r.outcome }),
      );
      const o = r.outcome;
      assert.equal(
        o.queryBefore,
        false,
        "live original final title query before any font mutation",
      );
      assert.equal(o.budgetCaptured, true);
      assert.equal(o.injected, true);
      assert.equal(o.remainder, o.envelope - (scenario === "short-one" ? 1 : 0));
      assert.equal(o.faultResident, 64 * 2 ** 20 - o.remainder);
      assert.deepEqual(
        o.attempts[0],
        { bytes: o.envelope, resident: o.faultResident },
        "original document reserve receives exact envelope",
      );
      assert.equal(
        o.queryError,
        "PDF_INK_GEOMETRY_LIMIT",
        "original shared limit, not a generic late refusal",
      );
      assert.equal(o.queryAfter, undefined, "fault query cannot publish a verdict");
      assert.equal(
        o.bodyAfterFault,
        0,
        "source font reservation rejects before semantic query body",
      );
      const count = (stage) => o.stages.filter((s) => s.stage === stage).length;
      if (scenario === "short-one") {
        assert.equal(o.accepted.length, 0);
        assert.equal(count("reserved"), 0);
        assert.equal(count("before-keys"), 0, "no Object.keys call before failing reservation");
        assert.equal(count("after-keys"), 0);
        assert.equal(o.attempts[0].bytes > 64 * 2 ** 20 - o.attempts[0].resident, true);
      } else {
        assert.deepEqual(o.accepted[0], { bytes: o.envelope, resident: o.faultResident });
        assert.equal(count("reserved"), 1);
        assert.equal(count("before-keys"), 1);
        assert.equal(
          count("after-keys"),
          1,
          "exact remainder permits the original owned key array once",
        );
        assert.equal(o.stages.find((s) => s.stage === "after-keys").value, (o.envelope - 64) / 8);
        assert.ok(
          o.attempts.length > 1,
          "later positive reservation hits exhausted shared budget separately",
        );
        assert.equal(o.attempts[1].resident, 64 * 2 ** 20);
        assert.ok(o.attempts[1].bytes > 0);
      }
      assert.equal(o.revoked, true);
      assert.equal(o.repeatRejected, true);
      assert.equal(o.canvasesReleased, true);
    } finally {
      await page.close();
    }
  });
}
