// Public ten-page capacity target, frozen before its first native execution.
// The original three-page GREEN stays in its separate committed regression.
// Root runs this outside the browser sandbox. No fabricated query, budget
// fill, changed cap, cached verdict or substitute parser is used. Publication
// below means the real reader returned fields in memory; no save/API is called.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { createHash } from "node:crypto";
import { readFile, realpath, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import {
  SOURCE_CAPACITY_TARGET as target,
  SOURCE_CAPACITY_GRADES,
  SOURCE_CAPACITY_SUBJECTS,
  SOURCE_CAPACITY_INDIVIDUAL,
  SOURCE_CAPACITY_BEHAVIOR,
  sourceCapacityFixture,
} from "../fixtures/record-extract/source-capacity-corpus.mjs";
import { CANARIES } from "../fixtures/record-extract/corpus.mjs";
import { createMarkerByteCandidate } from "../../scripts/p8-marker-byte-candidate.mjs";
import { addSourceCapacityRejectionProbe } from "../fixtures/record-extract/source-capacity-rejection-probe.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const prefix = "lib/trace/record-extract/";
const assets = "/trace-pdfjs/6.3.289/";
const pdfPath = "/tests/fixtures/record-extract/pdf/synthetic-source-capacity.pdf";
const pdfSHA = "7da9b278dbb5dc9d1c86d2fa89c01244ace0ebda30c1a2d90660e18fe11ec528";
const pins = {
  [prefix + "neis-parser.ts"]: "09d25629ce9e23d1fa45315305a1aa26ebb064cb417dd9e7b78356ef32a08c41",
  "tests/fixtures/record-extract/source-capacity-corpus.mjs":
    "6eb31330bfd303cf5e4844fe14d20449699bcf5b164dd838222bf3e6c5265135",
  [prefix + "two-pass-pixel-bridge.ts"]:
    "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8",
  [prefix + "glyph-ink-observer.ts"]:
    "b6f02ae4d72399123338c3a5b34a1dda9e66eafc9203fc01922775aca0a9fe64",
  [prefix + "observed-read.ts"]: "20f18592b3be1d261a2bbf7e9ea61c6513af2b380bb2a0fe37af605997b9a8aa",
  "scripts/p8-marker-byte-candidate.mjs":
    "5fc1cba491e22276eaa68510ad30ab7c21a22d2021c153a616e9cc5783d45b12",
  "tests/fixtures/record-extract/ruled-corpus.mjs":
    "1563e25cd79ebf5e7d8dddc783ba3ed93ceae311e3740d739e172dd80957f164",
  "public/trace-pdfjs/6.3.289/pdf.mjs":
    "495588717f62303a839e91a5343deebf1b41f52e2f9f6361e73dee6ea6a4355e",
};
const hash = (value) => createHash("sha256").update(value).digest("hex");
assert.ok([undefined, "absent"].includes(process.env.TRACE_PUBLIC_REJECTION_HOOK));
const rejectionHookAbsent = process.env.TRACE_PUBLIC_REJECTION_HOOK === "absent";
let browser, server, cache, origin, zodPrefix, candidate;
const applied = new Set();
const rejectionApplied = new Set();
const rejectionSiteMap = new Map();

// Test-owned scalar event IDs. No original object, callback capability, string
// content, source/font bytes or complete reservation receipt stream escapes.
// Site: 1=same key array, 2=same source descriptor, 3=same owned descriptor.
function probe(source, relative) {
  const insertions = [];
  const add = (anchor, addition, after = false) => {
    assert.equal(source.split(anchor).length, 2, "CAPACITY_PROBE_UNIQUE_ANCHOR: " + relative);
    assert.equal(source.includes(addition), false);
    source = source.replace(anchor, () => (after ? anchor + addition : addition + anchor));
    insertions.push(addition);
  };
  if (relative.endsWith("observed-read.ts")) {
    add(
      "    for (let number = 1; number <= count; number++) {",
      "\n      globalThis.__CAPACITY_PROBE__?.(1, number, sourceMetadataBytes);",
      true,
    );
    add(
      "      sourceMetadataBytes += bytes;",
      "\n      globalThis.__CAPACITY_PROBE__?.(2, sourceMetadataBytes);",
      true,
    );
    add(
      "      if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > 64 * 2 ** 20 - sourceMetadataBytes)",
      "      globalThis.__CAPACITY_PROBE__?.(3, bytes, sourceMetadataBytes);\n",
    );
    add(
      "        layoutPages.push(output.layoutItems);",
      "        globalThis.__CAPACITY_PROBE__?.(5, number, captured.fnArray.length, output.layoutItems.length, output.glyphs.length, structure.textPaints?.length ?? 0, sourceMetadataBytes);\n",
    );
    add(
      "        const step = sourceFontAccounting.visit;",
      "\n        globalThis.__CAPACITY_PROBE__?.(6, number, sourceFontAccounting.count(), sourceMetadataBytes);",
      true,
    );
    add(
      "      result = parseRecord(finalPages, selected);",
      "      globalThis.__CAPACITY_PROBE__?.(7, sourceMetadataBytes);\n",
    );
    add(
      "      diagnostics = buildDiagnostics(finalPages, result);",
      "      globalThis.__CAPACITY_PROBE__?.(8, sourceMetadataBytes);\n",
    );
    add(
      "              output.pixels.assertCurrentSourceFonts(sourceFontAccounting);\n              const result = unsupportedSemanticAnchor(items);",
      "              globalThis.__CAPACITY_PROBE__?.(14, number, sourceFontAccounting.count(), sourceMetadataBytes);\n",
    );
    add(
      "              return result;\n            });\n          },\n          hasUnsupportedSourceHazard",
      "              globalThis.__CAPACITY_PROBE__?.(16, number, sourceFontAccounting.count(), sourceMetadataBytes);\n",
    );
  } else if (relative.endsWith("glyph-ink-observer.ts")) {
    add(
      '      if (++checks > LIMIT) throw new Error("PDF_INK_GEOMETRY_LIMIT");',
      "      if (checks >= LIMIT) globalThis.__CAPACITY_PROBE__?.(18, checks + 1, LIMIT);\n",
    );
    add(
      "      if (!markerSafeInteger(n) || n < 0 || n > 8_000_000 - count) {",
      "\n        globalThis.__CAPACITY_PROBE__?.(19, n, count);",
      true,
    );

    add(
      "function same(source: unknown, owned: unknown, accounting?: SourceFontAccounting): boolean {",
      "\n  globalThis.__CAPACITY_PROBE__?.(9);",
      true,
    );
    add(
      "            const assertSourceFonts = (requested?: SourceFontAccounting) => {",
      "\n              globalThis.__CAPACITY_PROBE__?.(10);",
      true,
    );
    add(
      "                checkingSourceFonts = false;",
      "\n                globalThis.__CAPACITY_PROBE__?.(11);",
      true,
    );
    add(
      "    accounting.reserve(64 + pinnedCount * 8);",
      "    globalThis.__CAPACITY_PROBE__?.(12, 1);\n",
    );
    add(
      "    const keys = Object.keys(owned);",
      "    globalThis.__CAPACITY_PROBE__?.(12, 0); // key-array reserved\n",
    );
    add(
      "                  for (let i = 0; i < 32; i++) accounting.visit();",
      "                  globalThis.__CAPACITY_PROBE__?.(17, Number(isClosedSourceAccounting(requested)), Number(isClosedSourceAccounting(accounting)));\n",
    );
    const rootCheck = "!same(sourceInput, source, accounting)";
    assert.equal(source.split(rootCheck).length, 3, "TWO_ROOT_COMPARISONS_PER_GUARD");
    const at2 = source.lastIndexOf(rootCheck),
      at1 = source.indexOf(rootCheck);
    for (const [at, id] of [
      [at2, 2],
      [at1, 1],
    ]) {
      const open = `(globalThis.__CAPACITY_PROBE__?.(15) /* capacity-root-${id} */, `,
        close = ` /* capacity-root-end-${id} */)`;
      source = source.slice(0, at) + open + rootCheck + close + source.slice(at + rootCheck.length);
      insertions.push(open, close);
    }
    const descriptors =
      "      accounting.reserve(64);\n      const descriptor = Object.getOwnPropertyDescriptor(source, key);";
    assert.equal(source.split(descriptors).length, 3, "TWO_ACTUAL_SAME_DESCRIPTOR_RESERVATIONS");
    // The two identical original statements remain byte-for-byte in place.
    const first = source.indexOf(descriptors),
      second = source.indexOf(descriptors, first + descriptors.length);
    const extra2 = "      globalThis.__CAPACITY_PROBE__?.(12, 2);\n";
    const extra3 = "      globalThis.__CAPACITY_PROBE__?.(12, 3);\n";
    source = source.slice(0, second) + extra3 + source.slice(second);
    source = source.slice(0, first) + extra2 + source.slice(first);
    insertions.push(extra3, extra2);
    add(
      "      const descriptor = Object.getOwnPropertyDescriptor(source, key);\n      if (!descriptor) continue;",
      "      globalThis.__CAPACITY_PROBE__?.(12, 0); // source descriptor reserved\n",
    );
    add(
      "      const descriptor = Object.getOwnPropertyDescriptor(source, key);\n      if (\n        !descriptor?.enumerable",
      "      globalThis.__CAPACITY_PROBE__?.(12, 0); // owned descriptor reserved\n",
    );
  } else {
    add(
      "          revoke() {\n            session.live = false;",
      "\n            globalThis.__CAPACITY_PROBE__?.(13);",
      true,
    );
  }
  return { code: source, insertions };
}

before(async () => {
  for (const [file, expected] of Object.entries(pins))
    assert.equal(
      hash(await readFile(resolve(root, file))),
      expected,
      "FROZEN_MODULE_PREMISE: " + file,
    );
  assert.equal(hash(await readFile(resolve(root, pdfPath.slice(1)))), pdfSHA, "FROZEN_PUBLIC_PDF");
  const declared = sourceCapacityFixture();
  assert.deepEqual(
    declared.pages.map((p) => p.page),
    Array.from({ length: target.pageCount }, (_, i) => i + 1),
    "DECLARED_TEN_PAGE_ORACLE",
  );
  zodPrefix = "/@fs" + (await realpath(resolve(root, "node_modules/zod"))) + "/";
  candidate = await createMarkerByteCandidate({ root, enabled: true });
  cache = await mkdtemp(resolve(tmpdir(), "public-source-capacity-"));
  server = await createServer({
    root,
    configFile: false,
    envDir: false,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, hmr: false },
    plugins: [
      {
        ...candidate,
        name: "public-capacity-readonly-probes",
        enforce: "pre",
        async transform(raw, id) {
          const changed = await candidate.transform.call(this, raw, id);
          const relative = Object.keys(pins).find((file) => id === resolve(root, file));
          if (!changed && relative !== prefix + "neis-parser.ts") return;
          assert.ok(relative?.startsWith(prefix), "ONLY_PINNED_CANONICAL_TRANSFORMS");
          assert.equal(hash(raw), pins[relative]);
          const instrumented = changed
            ? probe(changed.code, relative)
            : { code: raw, insertions: [] };
          const rejected = addSourceCapacityRejectionProbe(instrumented.code, relative);
          for (const insertion of rejected.insertions) {
            const site = insertion.match(
              /input-generated-line=(\d+);raw-line=(\d+);event=(\d+);id=(\d+)/u,
            );
            if (site)
              rejectionSiteMap.set(relative + ":" + site[4], {
                file: relative,
                inputLine: Number(site[1]),
                rawLine: Number(site[2]),
                event: Number(site[3]),
              });
          }
          let recovered = rejected.code;
          for (const insertion of [...rejected.insertions].reverse()) {
            assert.equal(recovered.split(insertion).length, 2, "ONE_REJECTION_PROBE_OCCURRENCE");
            recovered = recovered.replace(insertion, "");
          }
          assert.equal(recovered, instrumented.code, "REJECTION_PROBE_INVERSE_EXACT");
          if (rejected.insertions.length) rejectionApplied.add(relative);
          for (const insertion of [...instrumented.insertions].reverse()) {
            assert.equal(recovered.split(insertion).length, 2, "ONE_READONLY_PROBE_OCCURRENCE");
            recovered = recovered.replace(insertion, "");
          }
          assert.equal(recovered, changed?.code ?? raw, "PROBE_REMOVAL_RECOVERS_EXACT_B8_BYTES");
          if (changed) applied.add(relative);
          return { code: rejected.code, map: null };
        },
      },
    ],
  });
  await server.listen();
  origin = server.resolvedUrls.local[0];
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  try {
    await browser?.close();
  } finally {
    try {
      await server?.close();
    } finally {
      if (cache) await rm(cache, { recursive: true, force: true });
    }
  }
});

async function runPage(product) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  try {
    const page = await context.newPage(),
      blocked = [],
      pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await context.route("**/*", (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (request.method() !== "GET" || url.origin !== new URL(origin).origin || url.search) {
        blocked.push(url.pathname);
        return route.abort();
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          headers: {
            "Content-Security-Policy":
              "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; font-src 'self' data: blob:; img-src data: blob:; base-uri 'none'; form-action 'none'; frame-src 'none'",
          },
          body: "<!doctype html><title>Public full-parser source capacity regression</title>",
        });
      if (
        url.pathname === pdfPath ||
        url.pathname.startsWith(assets) ||
        (product && (url.pathname.startsWith("/lib/trace/") || url.pathname.startsWith(zodPrefix)))
      )
        return route.continue();
      blocked.push(url.pathname);
      return route.abort();
    });
    await page.goto(origin);
    const value = await page.evaluate(
      async ({ product, pdfPath, pdfSHA, parseContext, target, rejectionHookAbsent }) => {
        const need = (ok, label) => {
          if (!ok) throw Error("CAPACITY_PREMISE: " + label);
        };
        const report = {
          frames: [],
          rejectionEvents: [],
          rejectionEventCount: 0,
          firstParserRejection: null,
          firstRejectedGlyph: null,
          queryResults: [],
          sources: [],
          pageCounters: [],
          parserEntries: 0,
          parserReturns: 0,
          sameEntries: 0,
          guardEntries: 0,
          sameInGuard: 0,
          reserveAttempts: 0,
          metadata: 0,
          firstRefusal: null,
          firstVisitRefusal: null,
          revokeEntries: 0,
          hookFault: false,
          unexpectedQueryRootCounts: 0,
          queryEntries: 0,
          queryReturns: 0,
          rootComparisons: 0,
          queryRootCounts: [],
          queryVisits: [],
          requestedClosed: 0,
          wrapperClosed: 0,
          requestedOther: 0,
        };
        let activePage = 0,
          guardDepth = 0,
          site = 0,
          reading = true,
          queryStartRoots = 0,
          queryStartVisits = 0;
        // Fixed scalar-only diagnostics, excluded from production modules.
        // Catch probe faults here so they cannot replace the original first error.
        globalThis.__CAPACITY_REJECTION__ = (...values) => {
          try {
            const [event] = values;
            if (
              !values.every((value, index) =>
                (event === 24 && index >= 7 && index <= 10) ||
                (event === 25 && index >= 5 && index <= 8)
                  ? Number.isFinite(value)
                  : Number.isSafeInteger(value),
              )
            ) {
              report.hookFault = true;
              return;
            }
            // Retain only the first actual raw1508 rejection tuple and at most
            // four query slots. No text, document identity or font bytes escape.
            if (event === 23 && report.firstRejectedGlyph === null)
              report.firstRejectedGlyph = {
                tuple: values,
                ownerAndCell: null,
                queryBoxes: [],
                queryBoxesTruncated: false,
              };
            const first = report.firstRejectedGlyph;
            if (first && first.tuple[1] === values[1] && first.tuple[2] === values[2]) {
              if (event === 24 && first.ownerAndCell === null) {
                first.ownerAndCell = values;
                first.queryBoxesTruncated = values[12] > 4;
              }
              if (event === 25 && first.queryBoxes.length < 4) first.queryBoxes.push(values);
            }
            if (event === 1 && report.firstParserRejection === null)
              report.firstParserRejection = values;
            if (event === 30 && report.queryResults.length < 32) report.queryResults.push(values);
            report.rejectionEventCount++;
            if (report.rejectionEvents.length < 128) report.rejectionEvents.push(values);
          } catch {
            report.hookFault = true;
          }
        };
        globalThis.__CAPACITY_PROBE__ = (event, a, b, c, d, e, f) => {
          try {
            // Fast path only for test accounting: identical counts, no product change.
            if (event === 9) {
              report.sameEntries++;
              if (guardDepth > 0) report.sameInGuard++;
              return;
            }
            if (event === 1) {
              activePage = a;
            }
            if (event === 2) report.metadata = a;
            if (event === 3) {
              report.reserveAttempts++;
              if (
                report.firstRefusal === null &&
                (!Number.isSafeInteger(a) || a < 0 || a > 64 * 2 ** 20 - b)
              )
                report.firstRefusal = {
                  request: a,
                  used: b,
                  page: activePage,
                  site,
                  guardDepth,
                  parserEntered: report.parserEntries === 1,
                  duringRead: reading,
                };
            }
            if (event === 5) report.sources.push([a, b, c, d, e, f]);
            if (event === 6) report.pageCounters.push([a, b, c]);
            if (event === 7) report.parserEntries++;
            if (event === 8) report.parserReturns++;
            if (event === 10) {
              report.guardEntries++;
              guardDepth++;
            }
            if (event === 11) guardDepth--;
            if (event === 12) site = a;
            if (event === 13) report.revokeEntries++;
            if (event === 14) {
              activePage = a;
              report.queryEntries++;
              queryStartRoots = report.rootComparisons;
              queryStartVisits = b;
            }
            if (event === 15) report.rootComparisons++;
            if (event === 16) {
              report.queryReturns++;
              const delta = report.rootComparisons - queryStartRoots;
              if (report.queryRootCounts.length < 32) report.queryRootCounts.push(delta);
              if (report.queryVisits.length < 32)
                report.queryVisits.push([a, b - queryStartVisits, b, c]);
              if (delta !== 8) report.unexpectedQueryRootCounts++;
            }
            if (event === 18 && report.firstVisitRefusal === null)
              report.firstVisitRefusal = {
                kind: "source",
                count: a,
                limit: b,
                page: activePage,
                parserEntered: report.parserEntries === 1,
              };
            if (event === 19 && report.firstVisitRefusal === null)
              report.firstVisitRefusal = {
                kind: "marker",
                requested: a,
                count: b,
                limit: 8000000,
                page: activePage,
                parserEntered: report.parserEntries === 1,
              };
            if (event === 17) {
              if (a) report.requestedClosed++;
              else report.requestedOther++;
              if (b) report.wrapperClosed++;
            }
          } catch {
            report.hookFault = true;
          }
        };
        // Test-only negative control: keep every injected expression present but
        // remove the optional recorder before any product module is imported.
        if (rejectionHookAbsent) delete globalThis.__CAPACITY_REJECTION__;
        const encode = (ctx) => {
          const bytes = ctx.getImageData(0, 0, 750, 1050).data,
            chunks = [];
          for (let i = 0; i < bytes.length; i += 32768)
            chunks.push(String.fromCharCode(...bytes.subarray(i, i + 32768)));
          return btoa(chunks.join(""));
        };
        const assets = "/trace-pdfjs/6.3.289/";
        const pdfjs = await import(assets + "pdf.mjs");
        need(pdfjs.version === "6.3.289", "PDFJS_VERSION");
        pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
        let reader;
        if (product) {
          const api = await import("/lib/trace/record-extract/observed-read.ts");
          need(typeof api.createObservedRecordReader === "function", "READER_API");
          reader = api.createObservedRecordReader(document, pdfjs); // Before font loading.
        }
        const response = await fetch(pdfPath);
        need(response.ok, "PDF_FETCH");
        const bytes = await response.arrayBuffer();
        const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
          .map((v) => v.toString(16).padStart(2, "0"))
          .join("");
        need(digest === pdfSHA, "SERVED_PDF_SHA");
        const loading = pdfjs.getDocument({
          data: new Uint8Array(bytes),
          fontExtraProperties: true,
          isEvalSupported: false,
          verbosity: 0,
          cMapUrl: assets + "cmaps/",
          cMapPacked: true,
          standardFontDataUrl: assets + "standard_fonts/",
          wasmUrl: assets + "wasm/",
          iccUrl: assets + "iccs/",
        });
        const controller = new AbortController(),
          canvases = [],
          contexts = [],
          captures = [];
        // Cooperative abort bounds asynchronous work; the original source/index
        // budgets bound synchronous loops. The 300-second document watchdog is separate from the 360-second
        // whole-test timeout, which includes independent native frames and cleanup.
        const timer = setTimeout(() => controller.abort(), 300_000);
        try {
          const doc = await loading.promise;
          need(doc.numPages === target.pageCount, "TEN_ORIGINAL_PAGES");
          if (!product) {
            for (let n = 1; n <= target.pageCount; n++) {
              const p = await doc.getPage(n),
                viewport = p.getViewport({ scale: 1 });
              need(viewport.width === 750 && viewport.height === 1050, "NATIVE_GRID");
              const canvas = document.createElement("canvas");
              canvases.push(canvas);
              canvas.width = 750;
              canvas.height = 1050;
              const ctx = canvas.getContext("2d", { willReadFrequently: true });
              await p.render({
                canvas,
                canvasContext: ctx,
                viewport,
                background: "rgb(255,255,255)",
              }).promise;
              report.frames.push({ page: n, rgba: encode(ctx) });
            }
          } else {
            const getPage = doc.getPage.bind(doc),
              wrapped = new WeakSet();
            doc.getPage = async (n) => {
              const p = await getPage(n);
              if (!wrapped.has(p)) {
                wrapped.add(p);
                const render = p.render.bind(p);
                p.render = (options) => {
                  const ctx = options.canvasContext ?? options.canvas.getContext("2d");
                  canvases.push(options.canvas);
                  contexts.push(ctx);
                  const task = render(options);
                  const capture = task.promise.then(() => {
                    need(
                      options.canvas.width === 750 && options.canvas.height === 1050,
                      "PRODUCT_FRAME_GRID",
                    );
                    return { page: n, rgba: encode(ctx) };
                  });
                  capture.catch(() => {});
                  captures.push(capture);
                  return task; // The original native task is forwarded unchanged.
                };
              }
              return p;
            };
            try {
              report.result = await reader.read(
                doc,
                { ...parseContext, sha256: pdfSHA, layoutVersion: "TRACE-auto-2" },
                controller.signal,
              );
            } catch (error) {
              report.readError = { name: error?.name, message: error?.message };
            }
            reading = false;
            report.frames = await Promise.all(captures);
            report.signalAbortedBeforeCleanup = controller.signal.aborted;
          }
        } finally {
          clearTimeout(timer);
          try {
            await reader?.destroy();
          } finally {
            controller.abort();
            await loading.destroy();
            if (!product) for (const canvas of canvases) canvas.width = canvas.height = 0;
            report.cleanup = {
              signalAborted: controller.signal.aborted,
              canvasesReleased: canvases.every(
                (canvas) => canvas.width === 0 && canvas.height === 0,
              ),
              contextsRestored: contexts.every((ctx) =>
                ["fillText", "strokeText", "clip", "save", "restore", "drawImage"].every(
                  (key) => !Object.hasOwn(ctx, key),
                ),
              ),
            };
            // Record product cleanup before the harness releases any remaining
            // canvas itself; forced test teardown must not hide a product leak.
            for (const canvas of canvases) canvas.width = canvas.height = 0;
            if (reader) {
              try {
                await reader.read({}, parseContext, controller.signal);
                report.cleanup.repeatRejected = false;
              } catch {
                report.cleanup.repeatRejected = true;
              }
            }
            delete globalThis.__CAPACITY_PROBE__;
            delete globalThis.__CAPACITY_REJECTION__;
          }
        }
        return report;
      },
      {
        product,
        pdfPath,
        pdfSHA,
        parseContext: sourceCapacityFixture().context,
        target,
        rejectionHookAbsent,
      },
    );
    assert.deepEqual(blocked, [], "CAPACITY_PREMISE: LOOPBACK_ALLOWLIST_GET_ONLY");
    assert.deepEqual(pageErrors, [], "CAPACITY_PREMISE: NO_MODULE_OR_PAGE_ERRORS");
    return value;
  } catch (cause) {
    throw new Error("CAPACITY_SETUP_OR_NATIVE_PREMISE_FAILURE: " + cause.message, { cause });
  } finally {
    await context.close();
  }
}

const compact = (s) => s.replace(/\s/gu, "");
test(
  "public ten-page full parser publishes its declared fields within unchanged source reservation capacity",
  { timeout: 360_000 },
  async (t) => {
    const native = await runPage(false),
      actual = await runPage(true);
    const { frames, result, ...numbers } = actual;
    t.diagnostic(
      JSON.stringify({
        fixture: "synthetic-source-capacity.pdf",
        rejectionRecorder: rejectionHookAbsent ? "absent" : "present",
        observations: numbers,
        rejectionSites: [...rejectionSiteMap.values()].filter((site) =>
          actual.rejectionEvents.some(
            (event) => event[0] === site.event && event[1] === site.inputLine,
          ),
        ),
        published: result
          ? {
              grades: result.data.grades.length,
              attendance: result.data.attendance.length,
              activities: result.data.activities.length,
              blocking: result.issues.filter((i) => i.severity === "blocking").map((i) => i.code),
            }
          : null,
      }),
    );
    assert.equal(actual.hookFault, false, "CAPACITY_PREMISE: PROBE_MUST_NOT_THROW");
    assert.deepEqual(
      native.frames.map((f) => f.page),
      Array.from({ length: target.pageCount }, (_, i) => i + 1),
      "ORIGINAL_NATIVE_COMPLETE",
    );
    assert.deepEqual(
      frames.map((f) => f.page),
      Array.from({ length: target.pageCount }, (_, i) => [i + 1, i + 1]).flat(),
      "CAPACITY_PREMISE: ALL_NATIVE_PASSES_COMPLETE",
    );
    for (const frame of frames) {
      const expected = Buffer.from(native.frames[frame.page - 1].rgba, "base64");
      assert.equal(expected.length, 750 * 1050 * 4);
      assert.ok(Buffer.from(frame.rgba, "base64").equals(expected), "FULL_ORIGINAL_RGBA_EXACT");
    }
    candidate.assertApplied();
    assert.equal(applied.size, 3, "THREE_PINNED_MODULES_ACTUALLY_SERVED");
    assert.deepEqual(
      [...rejectionApplied].sort(),
      [prefix + "neis-parser.ts", prefix + "observed-read.ts"].sort(),
      "BOTH_REJECTION_MODULES_SERVED",
    );
    assert.deepEqual(
      actual.sources.map((r) => r[0]),
      Array.from({ length: target.pageCount }, (_, i) => i + 1),
      "CAPACITY_PREMISE: ORIGINAL_SOURCE_OUTPUTS_COMPLETE",
    );
    assert.ok(
      actual.sources.every((r) => r.slice(1, 5).every((n) => Number.isSafeInteger(n) && n > 0)),
    );
    assert.deepEqual(
      actual.pageCounters.map((r) => r[0]),
      Array.from({ length: target.pageCount }, (_, i) => i + 1),
    );
    assert.equal(actual.parserEntries, 1, "CAPACITY_PREMISE: ACTUAL_PARSE_RECORD_ENTERED");
    assert.ok(
      actual.guardEntries > 0 && actual.sameInGuard > 0,
      "CAPACITY_PREMISE: REAL_SOURCE_FONT_GUARD_AND_SAME_ENTERED",
    );
    assert.ok(actual.queryEntries > 0, "ACTUAL_SEMANTIC_QUERY_ENTERED");
    assert.ok(actual.requestedClosed > 0);
    assert.equal(actual.wrapperClosed, 0);
    assert.ok(actual.metadata <= 64 * 2 ** 20, "ORIGINAL_DOCUMENT_CAP_UNCHANGED");
    assert.deepEqual(actual.cleanup, {
      signalAborted: true,
      canvasesReleased: true,
      contextsRestored: true,
      repeatRejected: true,
    });
    assert.ok(actual.revokeEntries > 0, "NATIVE_SESSION_REVOKE_EXECUTED");
    if (actual.firstRefusal)
      assert.ok(
        actual.firstRefusal.request > 64 * 2 ** 20 - actual.firstRefusal.used,
        "OBSERVED_REAL_RESERVATION_EXCEEDED_REMAINDER",
      );
    // A different first failure is reported above and is never rewritten to an
    // expected descriptor-64 failure. This is the independent behavioral goal.
    assert.equal(
      actual.readError,
      undefined,
      "SOURCE_RESERVATION_CAPACITY_BEHAVIOR: full reader must return declared fields",
    );
    assert.equal(actual.parserReturns, 1);
    assert.ok(actual.queryReturns > 0);
    assert.equal(actual.queryReturns, actual.queryEntries);
    assert.equal(actual.requestedOther, 0);
    assert.equal(
      actual.unexpectedQueryRootCounts,
      0,
      "OBSERVED_EIGHT_ROOT_WALKS_PER_COMPLETED_QUERY",
    );
    assert.equal(result.identity, "matched");
    assert.equal(result.diagnostics.pageCount, target.pageCount);
    assert.deepEqual(
      result.issues.filter((i) => i.severity === "blocking"),
      [],
    );
    assert.deepEqual(
      result.data.grades.map((r) => [
        r.grade,
        r.semester,
        r.subjectGroup,
        r.subject,
        r.credits,
        r.rawScore,
        r.subjectMean,
        r.achievement,
        r.rank,
        r.enrollmentCount,
      ]),
      SOURCE_CAPACITY_GRADES,
    );
    assert.deepEqual(
      result.data.grades.map((r) => r.scale),
      Array(12).fill("rank5").concat(["achievement", "achievement"]),
    );
    assert.deepEqual(
      result.data.grades.slice(0, 12).map((r) => r.achievementDistribution),
      Array.from({ length: 12 }, (_, i) =>
        i === 1 ? { A: 10, B: 20, C: 30, D: 20, E: 20 } : { A: 20, B: 30, C: 30, D: 15, E: 5 },
      ),
    );
    assert.deepEqual(
      result.data.attendance.map((r) => [r.grade, r.schoolDays]),
      [
        [1, 190],
        [2, 110],
      ],
    );
    assert.deepEqual(result.data.attendance[0].byReason, {
      absence: { illness: 2, unexcused: 1, other: 0 },
      late: { illness: 1, unexcused: 0, other: 0 },
      early: { illness: 0, unexcused: 1, other: 0 },
      missed: { illness: 0, unexcused: 0, other: 2 },
    });
    assert.deepEqual(result.data.attendance[1].byReason, {
      absence: { illness: 0, unexcused: 0, other: 0 },
      late: { illness: 0, unexcused: 0, other: 0 },
      early: { illness: 0, unexcused: 0, other: 0 },
      missed: { illness: 0, unexcused: 0, other: 0 },
    });
    const creative = result.data.activities.filter((r) => r.kind === "creative");
    assert.deepEqual(
      creative.map((r) => [r.grade, r.hours]),
      [
        [1, 12],
        [1, 14],
        [2, 6],
      ],
    );
    assert.deepEqual(
      creative.map((r) => r.area),
      ["자율·자치활동", "동아리활동", "진로활동"],
    );
    for (const [i, text] of [
      "질문을 정리함.자료를 비교함.",
      "(가상 동아리)(14시간) 탐구를 수행함.",
      "진로의 설명 범위를 비교함.",
    ].entries())
      assert.equal(compact(creative[i].text), compact(text));
    const subject = result.data.activities.filter((r) => r.kind === "subject");
    assert.equal(subject.length, target.subjectActivities);
    assert.deepEqual(
      subject.map((r) => [r.grade, r.semester, r.subject]),
      SOURCE_CAPACITY_SUBJECTS.map((r) => [r.grade, r.semester, r.subject]),
    );
    for (const expected of SOURCE_CAPACITY_SUBJECTS)
      assert.equal(
        compact(subject.find((r) => r.subject === expected.subject).text),
        compact(expected.lines.join("")),
      );
    for (const [kind, expected] of [
      ["individual", SOURCE_CAPACITY_INDIVIDUAL],
      ["behavior", SOURCE_CAPACITY_BEHAVIOR],
    ]) {
      const rows = result.data.activities.filter((r) => r.kind === kind);
      assert.equal(rows.length, 1);
      assert.equal(compact(rows[0].text), compact(expected.join("")));
    }
    assert.equal(result.data.activities.length, target.totalActivities);
    for (const canary of Object.values(CANARIES))
      assert.equal(JSON.stringify(result).includes(canary), false);
  },
);
