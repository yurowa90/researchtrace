// Diagnostic source/font slope and page 8M/document 64MiB cap boundaries.
// Query 100K is observed, not boundary-tested. No absolute complexity claim.
// No product/profile cap changes, font padding, proof injection or cached verdicts.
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
  return source.replace(anchor, () => extra + anchor);
};
const byteCandidate = process.env.TRACE_SOURCE_BYTE_CANDIDATE === "1";
let server, browser, cache, origin;
const anchorErrors = [];
before(async () => {
  cache = await mkdtemp(resolve(tmpdir(), "p8-semantic-source-font-slope-"));
  server = await createServer({
    configFile: false,
    envDir: false,
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, hmr: false },
    plugins: [
      ...(byteCandidate
        ? [
            await (
              await import("../../scripts/p8-source-font-byte-candidate.mjs")
            ).createSourceFontByteCandidate(root),
          ]
        : []),
      {
        name: "public-source-font-slope-only",
        enforce: "pre",
        transform(source, id) {
          try {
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
              '      globalThis.__SLOPE_READ_PHASE__?.("registry");\n      globalThis.__QUERY_REGISTERED__?.(finalPages);\n      globalThis.__SLOPE_READ_PHASE__?.("parser");\n',
            );
            code = once(
              code,
              "    let queries = 0,",
              "    globalThis.__SLOPE_DOC__?.({ read: () => sourceMetadataBytes, spend: reserveSource });\n",
            );
            code = once(
              code,
              "    // At most 4 indexes per page",
              "    globalThis.__SLOPE_QUERIES__?.(() => queries);\n",
            );
            code = once(
              code,
              "      if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > 64 * 2 ** 20 - sourceMetadataBytes)",
              "      globalThis.__SLOPE_RESERVE__?.(bytes, sourceMetadataBytes);\n",
            );
            const step = byteCandidate
              ? "        const step = sourceFontAccounting.visit;"
              : '          if (++sourceChecks > 8_000_000) throw new Error("PDF_INK_GEOMETRY_LIMIT");';
            assert.equal(code.split(step).length, 2, "STEP_LITERAL_ANCHOR");
            assert.equal(
              code.split("8_000_000").length,
              byteCandidate ? 2 : 3,
              "EXACT_SOURCE_BUDGET_LITERALS",
            );
            if (byteCandidate) {
              code = once(
                code,
                "        // Fix expected owners from source layout",
                "        globalThis.__SLOPE_PAGE__?.(number, { read: () => sourceFontAccounting.count(), spendTo(t) { if (!Number.isSafeInteger(t) || t < sourceFontAccounting.count() || t > 8_000_000) throw new Error('BUDGET_FAULT_PREMISE'); while(sourceFontAccounting.count() < t) sourceFontAccounting.visit(); } });\n",
              );
            } else {
              code = once(
                code,
                "        reserveSource(128);\n        const sourceFontAccounting",
                "        globalThis.__SLOPE_PAGE__?.(number, { read: () => sourceChecks, spendTo(t) { if (!Number.isSafeInteger(t) || t < sourceChecks || t > 8_000_000) throw new Error('BUDGET_FAULT_PREMISE'); sourceChecks = t; } });\n",
              );
            }
            code = once(
              code,
              "        const unsupportedSemanticAnchor = (items: readonly TextItem[]): boolean => {",
              "",
            );
            code = code.replace(
              "        const unsupportedSemanticAnchor = (items: readonly TextItem[]): boolean => {",
              () =>
                "        const unsupportedSemanticAnchor = (items: readonly TextItem[]): boolean => {\n          globalThis.__SLOPE_BODY__?.(number);",
            );
            const seq =
              "              output.pixels.assertCurrentSourceFonts(sourceFontAccounting);\n              const result = unsupportedSemanticAnchor(items);\n              output.pixels.assertCurrentSourceFonts(sourceFontAccounting);\n";
            assert.equal(code.split(seq).length, 2, "GUARD_SEQUENCE_ANCHOR");
            const m = (tag) =>
              `              globalThis.__SLOPE_MARK__?.(number, "${tag}", ${byteCandidate ? "sourceFontAccounting.count()" : "sourceChecks"}, sourceMetadataBytes, queries);\n`;
            const [g0, body, g1] = seq
              .split("\n")
              .filter(Boolean)
              .map((line) => line + "\n");
            code = code.replace(
              seq,
              () => m("pre") + g0 + m("mid0") + body + m("mid1") + g1 + m("post"),
            );
            // The original step/raster and document reserve predicates remain intact.
            assert.equal(code.split(step).length, 2, "ORIGINAL_STEP_PRESERVED");
            return { code, map: null };
          } catch {
            anchorErrors.push("PUBLIC_SLOPE_ANCHOR_FAILURE");
            throw new Error("PUBLIC_SLOPE_ANCHOR_FAILURE");
          }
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
for (const scenario of [
  "natural-repeat",
  "page-exact",
  "page-short",
  "doc-exact",
  "doc-short",
  "both-short",
  "mid-series-byte-flip",
]) {
  test(`public semantic source/font slope: ${scenario}`, async (t) => {
    const page = await browser.newPage(),
      external = [],
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() !== "GET" || url.origin !== new URL(origin).origin) {
        external.push("BLOCKED_NONLOCAL_OR_NONGET");
        return route.abort();
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public source font slope</title>",
        });
      if (url.pathname.startsWith("/work/")) return route.abort();
      return route.continue();
    });
    try {
      await page.goto(origin);
      const r = await page.evaluate(
        async ({ context, mode, scenario, byteCandidate }) => {
          const { createObservedRecordReader, requireObservedInk } =
            await import("/lib/trace/record-extract/observed-read.ts");
          const candidateModule = byteCandidate
            ? await import("/lib/trace/record-extract/glyph-ink-observer.ts")
            : null;
          const metrics = () => candidateModule?.readSourceByteCandidateMetrics();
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
            pageInitialCharges = [],
            bodyMarks = new Map();
          let docBudget,
            queriesRead,
            lastReserve,
            hookFault = false,
            marks = [],
            markCount = 0,
            activePage,
            reading = true,
            readPhase = "before-registry";
          const safe =
            (fn) =>
            (...args) => {
              try {
                fn(...args);
              } catch {
                hookFault = true;
              }
            };
          globalThis.__SLOPE_DOC__ = safe((b) => {
            docBudget = b;
          });
          globalThis.__SLOPE_QUERIES__ = safe((b) => {
            queriesRead = b;
          });
          globalThis.__SLOPE_PAGE__ = safe((n, b) => {
            pageBudgets.set(n, b);
            if (byteCandidate) pageInitialCharges.push(lastReserve?.request);
          });
          globalThis.__SLOPE_READ_PHASE__ = safe((phase) => {
            readPhase = phase;
          });
          globalThis.__SLOPE_BODY__ = safe((n) => {
            const k = reading ? `read:${n}` : `series:${n}`;
            bodyMarks.set(k, (bodyMarks.get(k) ?? 0) + 1);
            if (reading) {
              const phaseKey = `read:${readPhase}:${n}`;
              bodyMarks.set(phaseKey, (bodyMarks.get(phaseKey) ?? 0) + 1);
            }
          });
          globalThis.__SLOPE_RESERVE__ = safe((request, used) => {
            lastReserve = { request, used };
          });
          globalThis.__SLOPE_MARK__ = safe((n, tag, checks, bytes, queries) => {
            markCount++;
            marks.push({ n, tag, checks, bytes, queries });
            if (marks.length > 4) marks.shift();
          });
          globalThis.__FONT_SOURCE_GUARD__ = safe((output) => {
            if (sourceGuards.has(activePage)) {
              hookFault = true;
              return;
            }
            sourceGuards.set(activePage, output.assertSourceFonts);
          });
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
            reading = false;
            const o = {
              scenario,
              classification: "PUBLIC_DIAGNOSTIC",
              verdicts: [],
              series: [],
              readBodyMarks: [1, 2, 3].map((n) => ({
                page: n,
                count: bodyMarks.get(`read:${n}`) ?? 0,
                harnessRegistration: bodyMarks.get(`read:registry:${n}`) ?? 0,
                parser: bodyMarks.get(`read:parser:${n}`) ?? 0,
              })),
            };
            const result = () => ({ reports, outcome: o, hookFault });
            const missing = (stage) => ({ ...result(), stage: `MISSING_PREMISE:${stage}` });
            if (!a.report.registered || a.report.readError || !a.title || !a.report.capability)
              return missing("FINAL_REGISTRY");
            if (
              !a.report.nativeEqual ||
              a.report.pages !== 3 ||
              a.report.beforeParse !== false ||
              a.report.sourceTitleCount !== 1 ||
              a.report.titleUnicode !== "[1학년]" ||
              JSON.stringify(a.report.scores) !== JSON.stringify([90, 82, null, null])
            )
              return missing("FULL_NATIVE");
            const pb = pageBudgets.get(2),
              CAP = 8_000_000,
              DOC = 64 * 2 ** 20;
            if (!pb || !docBudget || !queriesRead || !sourceGuards.has(2))
              return missing("BUDGET_HOOKS");
            // Acquire while the registry/session is live: registration itself
            // intentionally rejects after revocation, before revoked() can run.
            const savedPage1Ink = requireObservedInk(a.finalPages[0]);
            if (!savedPage1Ink) return missing("PAGE1_LIVE_INK");
            try {
              void savedPage1Ink.pixels.stats;
              o.page1InitiallyLive = true;
            } catch {
              return missing("PAGE1_LIVE_STATS");
            }
            const q = () => a.ink.hasUnsupportedSemanticAnchor(a.title);
            const snapshot = () => ({
              checks: pb.read(),
              bytes: docBudget.read(),
              queries: queriesRead(),
              bodyCount: bodyMarks.get("series:2") ?? 0,
            });
            const phase = () => {
              if (
                marks.map((x) => x.tag).join() !== "pre,mid0,mid1,post" ||
                !marks.every((x) => x.n === 2)
              )
                return null;
              const [pre, mid0, mid1, post] = marks;
              return {
                d: post.checks - pre.checks,
                rho: post.bytes - pre.bytes,
                dq: post.queries - pre.queries,
                gPre: mid0.checks - pre.checks,
                body: mid1.checks - mid0.checks,
                gPost: post.checks - mid1.checks,
              };
            };
            o.candidateQueries = [];
            for (let i = 0; i < 6; i++) {
              const metricBefore = metrics();
              marks = [];
              try {
                o.verdicts.push(q());
              } catch {
                return missing("SIX_SUCCESSFUL_STEADY_QUERIES");
              }
              if (byteCandidate) {
                const after = metrics();
                o.candidateQueries.push(
                  Object.fromEntries(
                    Object.keys(after).map((k) => [k, after[k] - metricBefore[k]]),
                  ),
                );
              }
              const p = phase();
              if (!p) return missing("FOUR_PHASE_MARKS");
              o.series.push(p);
            }
            const steady = o.series.slice(1);
            o.steady = steady.every((x) => JSON.stringify(x) === JSON.stringify(steady[0]));
            if (!o.steady) return missing("STEADY_STATE");
            Object.assign(o, steady[0]);
            if (![o.d, o.rho, o.dq].every((x) => Number.isSafeInteger(x) && x > 0))
              return missing("POSITIVE_STEADY_COST");
            const refs = [...new Set(a.outputs.get(2).glyphs.map((g) => g.fontRef))];
            const p2 = await a.doc.getPage(2),
              fonts = refs.map((ref) => p2.commonObjs.get(ref));
            const canonical = (name) =>
              typeof name === "string" ? name.trim().replace(/^(["'])(.*)\1$/, "$2") : null;
            o.pageInitialCharges = pageInitialCharges;
            o.fontLengths = fonts.map((font) => font.data.byteLength);
            o.bindings = refs.length;
            o.fontBytes = fonts.reduce((sum, font) => sum + font.data.byteLength, 0);
            o.fontLoaded = fonts.every((font) => {
              const matches = [...document.fonts].filter(
                (face) => canonical(face.family) === canonical(font.loadedName),
              );
              return matches.length === 1 && matches[0].status === "loaded";
            });
            if (!o.bindings || !o.fontLoaded) return missing("LOADED_PAGE_FONT_BYTES");
            o.start = snapshot();
            o.kPage = Math.floor((CAP - o.start.checks) / o.d);
            o.kDoc = Math.floor((DOC - o.start.bytes) / o.rho);
            o.kQueries = Math.floor((100_000 - o.start.queries) / o.dq);
            const k = Math.min(o.kPage, o.kDoc);
            if (scenario === "natural-repeat" && o.kQueries <= k)
              return missing("QUERY_CAP_MUST_BE_NONBINDING");
            o.predictedCaps = [
              ["page8M", o.kPage],
              ["doc64MiB", o.kDoc],
            ]
              .filter(([, count]) => count === k)
              .map(([name]) => name);
            o.predictedFirstCap =
              o.predictedCaps.length === 1 ? o.predictedCaps[0] : "WITHIN_QUERY_TIE";
            o.spendOperations = 0;
            const spendPage = (t) => {
              if (t < pb.read() || t > CAP) return false;
              pb.spendTo(t);
              o.spendOperations++;
              return true;
            };
            const spendDoc = (t) => {
              if (t < docBudget.read() || t > DOC) return false;
              docBudget.spend(t - docBudget.read());
              o.spendOperations++;
              return true;
            };
            if (scenario === "natural-repeat") {
              if (k < 0 || k > 5000) return missing("BOUNDED_NATURAL_REPEAT");
              o.naturalSuccessful = 0;
              for (let i = 0; i < k; i++) {
                if (q() !== false) return missing("NATURAL_VERDICT_PARITY");
                o.naturalSuccessful++;
              }
              o.beforeFail = snapshot();
            } else if (scenario === "page-exact" || scenario === "page-short") {
              if (DOC - docBudget.read() < 2 * o.rho || 100_000 - queriesRead() < 2 * o.dq)
                return missing("OTHER_CAPS_NONBINDING");
              if (!spendPage(CAP - o.d + (scenario === "page-short" ? 1 : 0)))
                return missing("MONOTONE_PAGE_SPEND");
              o.faultStart = snapshot();
              if (scenario === "page-exact") {
                o.exactVerdict = q();
                o.exactAfter = snapshot();
              }
            } else if (scenario === "doc-exact" || scenario === "doc-short") {
              if (CAP - pb.read() < 2 * o.d || 100_000 - queriesRead() < 2 * o.dq)
                return missing("OTHER_CAPS_NONBINDING");
              if (!spendDoc(DOC - o.rho + (scenario === "doc-short" ? 1 : 0)))
                return missing("MONOTONE_DOC_SPEND");
              o.faultStart = snapshot();
              if (scenario === "doc-exact") {
                o.exactVerdict = q();
                o.exactAfter = snapshot();
              }
            } else if (scenario === "both-short") {
              if (!spendPage(CAP - o.d + 1) || !spendDoc(DOC - o.rho + 1))
                return missing("MONOTONE_BOTH_SPEND");
              o.faultStart = snapshot();
            } else {
              if (
                CAP - pb.read() < o.d ||
                DOC - docBudget.read() < o.rho ||
                100_000 - queriesRead() < o.dq
              )
                return missing("MUTATION_OTHER_CAPS_NONBINDING");
              const bytes = fonts[0].data,
                old = bytes[bytes.length - 1];
              if (!bytes.length) return missing("MUTABLE_FONT_BYTES");
              bytes[bytes.length - 1] = old ^ 1;
              o.flipEffective = bytes[bytes.length - 1] !== old;
              try {
                try {
                  q();
                } catch (e) {
                  o.flipError = e.message;
                }
              } finally {
                bytes[bytes.length - 1] = old;
              }
              o.flipRestored = bytes[bytes.length - 1] === old;
            }
            o.beforeFail ??= snapshot();
            marks = [];
            const markBefore = markCount;
            try {
              o.failVerdict = q();
            } catch (e) {
              o.queryError = e.message;
            }
            o.after = snapshot();
            o.failureMarks = markCount - markBefore;
            o.lastReserve = lastReserve;
            o.observedCap =
              o.after.checks > CAP
                ? "page8M"
                : lastReserve?.request > DOC - lastReserve?.used
                  ? "doc64MiB"
                  : "UNKNOWN";
            if (scenario !== "mid-series-byte-flip") o.classification = "EXPECTED_CAP_REFUSAL";
            else o.classification = "EXPECTED_MUTATION_REFUSAL";
            const revoked = (ink) => {
              try {
                void ink.pixels.stats;
                return false;
              } catch {
                return true;
              }
            };
            o.revoked = revoked(a.ink);
            o.page1Revoked = revoked(savedPage1Ink);
            const beforeRepeat = markCount;
            o.beforeRepeat = snapshot();
            try {
              q();
              o.repeatRejected = false;
            } catch {
              o.repeatRejected = true;
            }
            o.afterRepeat = snapshot();
            o.marksAfterRevoke = markCount - beforeRepeat;
            await a.reader.destroy();
            await a.reader.destroy();
            o.canvasesReleased =
              a.canvases.length > 0 && a.canvases.every((c) => c.width * c.height === 0);
            o.bodyRecomputed = (bodyMarks.get("series:2") ?? 0) >= 6;
            return result();
          } finally {
            for (const r of resources) {
              await r.reader.destroy();
              await r.loading.destroy();
              await r.baselineLoading.destroy();
            }
            for (const key of [
              "SLOPE_READ_PHASE",
              "SLOPE_DOC",
              "SLOPE_QUERIES",
              "SLOPE_PAGE",
              "SLOPE_BODY",
              "SLOPE_RESERVE",
              "SLOPE_MARK",
              "FONT_SOURCE_GUARD",
              "QUERY_OUTPUT",
              "QUERY_REGISTERED",
            ])
              delete globalThis[`__${key}__`];
          }
        },
        { context: ruledRecordFixture().context, mode, scenario, byteCandidate },
      );
      assert.deepEqual(anchorErrors, [], "MISSING_PREMISE: frozen observation anchors");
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
        JSON.stringify({ stage: r.stage ?? "PUBLIC_SOURCE_FONT_SLOPE", outcome: r.outcome }),
      );
      assert.equal(r.hookFault, false, "HOOK_PREMISE: recorder must not throw");
      assert.equal(r.stage, undefined, `MISSING_PREMISE: ${r.stage ?? "none"}`);
      const o = r.outcome,
        CAP = 8_000_000,
        DOC = 64 * 2 ** 20;
      assert.equal(o.steady, true);
      assert.equal(o.verdicts.length, 6);
      assert(o.verdicts.every((v) => v === false));
      assert.equal(o.bodyRecomputed, true);
      assert.equal(o.gPre, o.gPost, "both source/font boundaries retained");
      if (byteCandidate) {
        const visits = o.fontLengths.reduce((sum, n) => sum + 1 + Math.ceil(n / 8), 0);
        assert.deepEqual(o.pageInitialCharges, [512, 512, 512]);
        for (const m of o.candidateQueries) {
          assert.equal(m.closedGuards, 4);
          assert.equal(m.closedComparisons, 4 * o.bindings);
          assert.equal(m.closedByteVisits, 4 * visits);
          assert.equal(m.closedGuardGenericComparisons, 0);
          assert.equal(m.activeClosedGuards, 0);
        }
        assert(o.gPre >= 2 * visits);
      } else
        assert(
          o.gPre >= 2 * (o.fontBytes + o.bindings),
          "both native passes compare full page font bytes",
        );
      assert(o.body > 0 && o.body < o.d);
      assert(o.rho > 0);
      assert(o.fontLoaded);
      assert(o.readBodyMarks.some((x) => x.count > 0));
      assert.equal(o.failVerdict, undefined);
      assert(o.after.bytes <= DOC);
      assert(o.after.checks <= CAP + 1);
      if (scenario === "mid-series-byte-flip") {
        assert.equal(o.flipEffective, true);
        assert.equal(o.flipRestored, true);
        assert.equal(
          o.flipError,
          "PDF_OBSERVED_READ_NOT_VERIFIED",
          "byte mutation must follow the original scrub path",
        );
        assert.equal(
          o.queryError,
          "PDF_OBSERVED_READ_NOT_VERIFIED",
          "restoring bytes must not revive a revoked session",
        );
        assert.equal(o.classification, "EXPECTED_MUTATION_REFUSAL");
        assert.equal(o.spendOperations, 0);
      } else {
        assert.equal(o.classification, "EXPECTED_CAP_REFUSAL");
        assert.equal(o.queryError, "PDF_INK_GEOMETRY_LIMIT");
        assert.notEqual(o.observedCap, "UNKNOWN");
        if (scenario === "natural-repeat") {
          assert.equal(o.spendOperations, 0);
          assert(o.kQueries > Math.min(o.kPage, o.kDoc));
          assert.equal(o.naturalSuccessful, Math.min(o.kPage, o.kDoc));
          assert(
            o.predictedCaps.includes(o.observedCap),
            "observed first cap must match deterministic remaining-query bounds",
          );
          if (o.observedCap === "page8M") {
            assert(o.beforeFail.checks <= CAP && o.beforeFail.checks + o.d > CAP);
            assert.equal(o.after.checks, CAP + 1);
          } else if (o.observedCap === "doc64MiB")
            assert(o.lastReserve.used + o.lastReserve.request > DOC);
        }
        if (scenario === "page-exact") {
          assert.equal(o.exactVerdict, false);
          assert.equal(o.exactAfter.checks, CAP);
          assert.equal(o.observedCap, "page8M");
        }
        if (scenario === "page-short") {
          assert.equal(o.exactVerdict, undefined);
          assert.equal(o.faultStart.checks, CAP - o.d + 1);
          assert.equal(o.observedCap, "page8M");
          assert.equal(o.after.checks, CAP + 1);
        }
        if (scenario === "doc-exact") {
          assert.equal(o.exactVerdict, false);
          assert.equal(o.exactAfter.bytes, DOC);
          assert.equal(o.observedCap, "doc64MiB");
        }
        if (scenario === "doc-short") {
          assert.equal(o.exactVerdict, undefined);
          assert.equal(o.faultStart.bytes, DOC - o.rho + 1);
          assert.equal(o.observedCap, "doc64MiB");
          assert(o.lastReserve.request > DOC - o.lastReserve.used);
        }
        if (scenario === "both-short") {
          assert.equal(o.exactVerdict, undefined);
          assert.equal(o.faultStart.checks, CAP - o.d + 1);
          assert.equal(o.faultStart.bytes, DOC - o.rho + 1);
          assert(["page8M", "doc64MiB"].includes(o.observedCap));
        }
      }
      assert.equal(o.revoked, true);
      assert.equal(o.page1InitiallyLive, true);
      assert.equal(o.page1Revoked, true);
      assert.equal(o.repeatRejected, true);
      assert.equal(o.marksAfterRevoke, 0);
      assert.deepEqual(
        o.afterRepeat,
        o.beforeRepeat,
        "revoked repeat performs no checks/bytes/queries/body work",
      );
      assert(o.failureMarks <= 4);
      assert.equal(o.canvasesReleased, true);
    } finally {
      await page.close();
    }
  });
}
