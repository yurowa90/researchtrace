// Owned-source candidate staged native gate using the existing public three-page GREEN.
// API absence is TODO/premise only, never a feature RED or native success.
// This file covers NORMAL reader parity/lifetime only. Authority-rejection
// bodies live in owned-source-authority.test.mjs. Post-guard and C4 injected
// dispose-fault/dead-authority gates remain separate and are not claimed here.
// Root runs this outside the browser sandbox. No fabricated query, budget
// fill, changed cap, cached verdict or substitute parser is used. Publication
// below means the real reader returned fields in memory; no save/API is called.
import { viteZodPrefix } from "./vite-zod-path.mjs";
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { createHash } from "node:crypto";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import { ruledRecordFixture } from "../fixtures/record-extract/ruled-corpus.mjs";
import { CANARIES } from "../fixtures/record-extract/corpus.mjs";
import { createMarkerByteCandidate } from "../../scripts/p8-marker-byte-candidate.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const prefix = "lib/trace/record-extract/";
const assets = "/trace-pdfjs/6.3.289/";
const pdfPath = "/tests/fixtures/record-extract/pdf/synthetic-native-2022.pdf";
const pdfSHA = "45e667125973f594c9797da06cbd9577ecb10fd4bbb2836673c2dddaad7c2e5f";
const pins = {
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
let browser, server, cache, origin, zodPrefix, candidate, createOwnedSourceCandidate, apiAbsent;
const applied = new Set();
const ownedModules = new Set([
  prefix + "two-pass-pixel-bridge.ts",
  prefix + "glyph-ink-observer.ts",
]);
const candidateFile = "scripts/p8-owned-source-candidate.mjs";
let candidateSHA;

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
  } else if (relative.endsWith("glyph-ink-observer.ts")) {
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
    // Existing raw seams (B8 preserves them). These only inspect the presence
    // of the design's lexical page handle, never its potentially dead getter.
    add(
      "      const releaseStrokeBuffers = () => {",
      '\n        globalThis.__CAPACITY_PROBE__?.(14, typeof ownedSourcePage === "undefined" ? 0 : 1);',
      true,
    );
    add(
      "        strokeOffLine.clear();",
      '        globalThis.__CAPACITY_PROBE__?.(17, typeof ownedSourcePage === "undefined" ? 0 : 1);\n',
    );
    add(
      "        reserve(JSON.stringify({ operators, OPS, viewport }).length * 2);",
      '\n        globalThis.__CAPACITY_PROBE__?.(15, typeof ownedSourcePage === "undefined" ? 0 : 1);',
      true,
    );
    add(
      "        const run = async (pass: 0 | 1) => {",
      '\n          globalThis.__CAPACITY_PROBE__?.(16, pass, typeof ownedSourcePage === "undefined" ? 0 : 1);',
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
  const declared = ruledRecordFixture();
  assert.deepEqual(
    declared.pages.map((p) => p.page),
    [1, 2, 3],
    "DECLARED_THREE_PAGE_ORACLE",
  );
  zodPrefix = await viteZodPrefix(root);
  try {
    candidateSHA = hash(await readFile(resolve(root, candidateFile)));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    apiAbsent = "API_ABSENT: " + candidateFile;
    return;
  }
  const api = await import(pathToFileURL(resolve(root, candidateFile)).href);
  if (typeof api.createOwnedSourceCandidate !== "function") {
    apiAbsent = "API_ABSENT: createOwnedSourceCandidate export";
    return;
  }
  createOwnedSourceCandidate = api.createOwnedSourceCandidate;
  browser = await chromium.launch({ headless: true });
});

async function stopServer() {
  try {
    await server?.close();
  } finally {
    server = undefined;
    if (cache) await rm(cache, { recursive: true, force: true });
    cache = undefined;
  }
}
async function startServer(mode) {
  await stopServer();
  applied.clear();
  // A new composer/cache/port per mode prevents Vite or private-runtime reuse.
  candidate = await createOwnedSourceCandidate(
    mode === "default-off" ? { root } : { root, enabled: mode === "on" },
  );
  assert.equal(typeof candidate.transform, "function", "OWNED_TRANSFORM_API");
  assert.equal(typeof candidate.assertApplied, "function", "OWNED_ASSERT_APPLIED_API");
  assert.ok(Array.isArray(candidate.manifest?.layers), "OWNED_REVERSIBLE_LAYERS_MANIFEST");
  const reference = await createMarkerByteCandidate({ root, enabled: true });
  cache = await mkdtemp(resolve(tmpdir(), "owned-source-" + mode + "-"));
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
        name: "owned-source-single-composer-readonly-probes",
        enforce: "pre",
        async transform(raw, id) {
          const changed = await candidate.transform.call(this, raw, id);
          // The separate B8 instance is a byte oracle, never another Vite plugin.
          const b8 = await reference.transform.call(this, raw, id);
          if (!b8) {
            assert.equal(changed, undefined, "ONLY_CANONICAL_B8_MODULES");
            return;
          }
          assert.ok(changed && typeof changed.code === "string", "OWNED_COMPOSER_INCLUDES_B8");
          const relative = Object.keys(pins).find((file) => id === resolve(root, file));
          assert.ok(relative?.startsWith(prefix), "ONLY_THREE_CANONICAL_TRANSFORMS");
          assert.equal(hash(raw), pins[relative]);
          if (mode !== "on" || !ownedModules.has(relative))
            assert.equal(changed.code, b8.code, "OWNED_OFF_OR_READER_IS_EXACT_B8");
          else assert.notEqual(changed.code, b8.code, "OWNED_ENABLED_MODULE_ACTUALLY_CHANGED");
          let inverse = changed.code,
            passedB8 = inverse === b8.code;
          for (const layer of [...candidate.manifest.layers]
            .reverse()
            .filter((layer) => layer.module === relative))
            for (const { before, after } of [...layer.edits].reverse()) {
              assert.equal(inverse.split(after).length, 2, "ONE_OWNED_INVERSE_EDIT");
              inverse = inverse.replace(after, () => before);
              if (inverse === b8.code) passedB8 = true;
            }
          assert.equal(passedB8, true, "INVERSE_PASSES_EXACT_B8_PREPARED_BYTES");
          assert.equal(inverse, raw, "INVERSE_RECOVERS_EXACT_RAW_BYTES");
          const instrumented = probe(changed.code, relative);
          let recovered = instrumented.code;
          for (const insertion of [...instrumented.insertions].reverse()) {
            assert.equal(recovered.split(insertion).length, 2, "ONE_READONLY_PROBE_OCCURRENCE");
            recovered = recovered.replace(insertion, "");
          }
          assert.equal(recovered, changed.code, "PROBE_REMOVAL_RECOVERS_EXACT_COMPOSER_BYTES");
          applied.add(relative);
          return { code: instrumented.code, map: null };
        },
      },
    ],
  });
  await server.listen();
  origin = server.resolvedUrls.local[0];
}
after(async () => {
  try {
    await browser?.close();
  } finally {
    try {
      await stopServer();
    } finally {
      for (const [file, expected] of Object.entries(pins))
        assert.equal(
          hash(await readFile(resolve(root, file))),
          expected,
          "RAW_DISK_UNCHANGED: " + file,
        );
      if (candidateSHA)
        assert.equal(
          hash(await readFile(resolve(root, candidateFile))),
          candidateSHA,
          "CANDIDATE_DISK_UNCHANGED",
        );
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
      async ({ product, pdfPath, pdfSHA, parseContext }) => {
        const need = (ok, label) => {
          if (!ok) throw Error("CAPACITY_PREMISE: " + label);
        };
        const report = {
          frames: [],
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
          revokeEntries: 0,
          hookFault: false,
          ownedLife: [],
        };
        let activePage = 0,
          guardDepth = 0,
          site = 0,
          reading = true;
        globalThis.__CAPACITY_PROBE__ = (event, a, b, c, d, e, f) => {
          try {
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
            if (event === 9) {
              report.sameEntries++;
              if (guardDepth > 0) report.sameInGuard++;
            }
            if (event === 10) {
              report.guardEntries++;
              guardDepth++;
            }
            if (event === 11) guardDepth--;
            if (event === 12) site = a;
            if (event === 13) report.revokeEntries++;
            if (event >= 14 && event <= 17) {
              if (
                report.ownedLife.length >= 64 ||
                ![event, a, ...(event === 16 ? [b] : [])].every(Number.isSafeInteger)
              )
                report.hookFault = true;
              else report.ownedLife.push(event === 16 ? [event, a, b] : [event, a]);
            }
          } catch {
            report.hookFault = true;
          }
        };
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
        // budgets bound synchronous loops. Node also has a 300-second test timeout.
        const timer = setTimeout(() => controller.abort(), 240_000);
        try {
          const doc = await loading.promise;
          need(doc.numPages === 3, "THREE_ORIGINAL_PAGES");
          if (!product) {
            for (let n = 1; n <= 3; n++) {
              const p = await doc.getPage(n),
                viewport = p.getViewport({ scale: 1 });
              need(viewport.width === 750 && viewport.height === 1050, "NATIVE_GRID");
              const canvas = document.createElement("canvas");
              canvases.push(canvas);
              canvas.width = 750;
              canvas.height = 1050;
              const ctx = canvas.getContext("2d", { willReadFrequently: true });
              contexts.push(ctx);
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
            report.guardDepthAfterRead = guardDepth;
          }
        } finally {
          clearTimeout(timer);
          try {
            await reader?.destroy();
          } catch (error) {
            report.destroyError = {
              name: error?.name,
              message: error?.message ?? String(error),
              thrownUndefined: error === undefined,
            };
          } finally {
            controller.abort();
            try {
              await loading.destroy();
              report.loadingDestroyed = true;
            } catch (error) {
              report.loadingDestroyError = { message: error?.message ?? String(error) };
            }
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
          }
        }
        return report;
      },
      { product, pdfPath, pdfSHA, parseContext: ruledRecordFixture().context },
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
  "public three-page owned-source gate: original RGBA and normal reader off/on/off",
  { timeout: 300_000 },
  async (t) => {
    if (apiAbsent) {
      t.todo(apiAbsent + " — native not executed; not a behavioral RED or PASS");
      t.diagnostic(
        "API_ABSENT/TODO: implement the opt-in internal-B8 composer after frozen pretests",
      );
      return;
    }
    await startServer("default-off");
    const native = await runPage(false);
    let offResult, offGuardEntries;
    for (const mode of ["default-off", "on", "explicit-off"]) {
      if (mode !== "default-off") await startServer(mode);
      const actual = await runPage(true);
      const { frames, result, ...numbers } = actual;
      t.diagnostic(
        JSON.stringify({
          fixture: "synthetic-native-2022.pdf",
          mode,
          interpretation: "three-page compatibility only; no full-PDF capacity claim",
          observations: numbers,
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
      assert.equal(actual.destroyError, undefined, "NORMAL_READER_DESTROY_SUCCEEDED");
      assert.equal(actual.loadingDestroyError, undefined);
      assert.equal(actual.loadingDestroyed, true);
      assert.equal(actual.guardDepthAfterRead, 0);
      assert.deepEqual(
        native.frames.map((f) => f.page),
        [1, 2, 3],
        "ORIGINAL_NATIVE_COMPLETE",
      );
      assert.deepEqual(
        frames.map((f) => f.page),
        [1, 1, 2, 2, 3, 3],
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
        actual.sources.map((r) => r[0]),
        [1, 2, 3],
        "CAPACITY_PREMISE: ORIGINAL_SOURCE_OUTPUTS_COMPLETE",
      );
      assert.ok(
        actual.sources.every((r) => r.slice(1, 5).every((n) => Number.isSafeInteger(n) && n > 0)),
      );
      assert.deepEqual(
        actual.pageCounters.map((r) => r[0]),
        [1, 2, 3],
      );
      assert.equal(actual.parserEntries, 1, "CAPACITY_PREMISE: ACTUAL_PARSE_RECORD_ENTERED");
      assert.ok(
        actual.guardEntries > 0 && actual.sameInGuard > 0,
        "CAPACITY_PREMISE: REAL_SOURCE_FONT_GUARD_AND_SAME_ENTERED",
      );
      assert.ok(actual.metadata <= 64 * 2 ** 20, "ORIGINAL_DOCUMENT_CAP_UNCHANGED");
      assert.deepEqual(actual.cleanup, {
        signalAborted: true,
        canvasesReleased: true,
        contextsRestored: true,
        repeatRejected: true,
      });
      assert.ok(actual.revokeEntries > 0, "NATIVE_SESSION_REVOKE_EXECUTED");
      assert.equal(actual.revokeEntries, 3, "THREE_NORMAL_PAGE_SESSIONS_REVOKED");
      const present = mode === "on" ? 1 : 0;
      assert.deepEqual(
        actual.ownedLife,
        [
          ...Array.from({ length: 3 }, () => [
            [15, present],
            [16, 0, present],
            [16, 1, present],
          ]).flat(),
          // C4 session.revoke detaches/revokes ownedSourcePage BEFORE index
          // disposal and this releaseStrokeBuffers entry (event14). This is a
          // normal cleanup trace, not the separate dispose-fault/dead-authority proof.
          ...Array.from({ length: 3 }, () => [
            [14, 0],
            [17, 0],
          ]).flat(),
        ],
        "OWNED_PAGE_HELD_ACROSS_PASSES_AND_DETACHED_BEFORE_STROKE_CLEANUP",
      );
      if (mode === "default-off") {
        offResult = result;
        offGuardEntries = actual.guardEntries;
      } else {
        assert.deepEqual(result, offResult, "WHOLE_NORMAL_READER_RESULT_UNCHANGED");
        assert.equal(
          actual.guardEntries,
          offGuardEntries,
          "ACTUAL_SOURCE_FONT_GUARD_CALL_COUNT_UNCHANGED",
        );
      }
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
      assert.equal(result.identity, "matched");
      assert.equal(result.diagnostics.pageCount, 3);
      assert.deepEqual(
        result.issues.filter((i) => i.severity === "blocking"),
        [],
      );
      assert.deepEqual(
        result.data.grades.map((r) => [
          r.grade,
          r.semester,
          r.subject,
          r.credits,
          r.scale,
          r.rank,
          r.rawScore,
          r.subjectMean,
        ]),
        [
          [1, 1, "가상 수학", 4, "rank5", 2, 90, 70],
          [1, 1, "가상 과학", 3, "rank5", 3, 82, 74],
          [1, 1, "가상 체육", 2, "achievement", null, null, null],
          [1, 1, "가상 교양", 1, "achievement", null, null, null],
        ],
      );
      assert.deepEqual(
        result.data.grades.map((r) => r.achievement),
        ["A", "B", "B", "P"],
      );
      assert.deepEqual(
        result.data.grades.slice(0, 2).map((r) => r.enrollmentCount),
        [100, 80],
      );
      assert.deepEqual(
        result.data.grades.slice(0, 2).map((r) => r.achievementDistribution),
        [
          { A: 20, B: 30, C: 30, D: 15, E: 5 },
          { A: 10, B: 20, C: 30, D: 20, E: 20 },
        ],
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
      assert.deepEqual(subject.map((r) => r.subject).sort(), ["가상 과학", "가상 수학"]);
      for (const [name, parts] of [
        ["가상 수학", ["자료를 비교함.", "결론: 결과를 설명함."]],
        [
          "가상 과학",
          ["생태 자료를 비교함.", "변인의 범위를 확인함.", "추가 탐구에서 측정 방법을 수정함."],
        ],
      ])
        for (const part of parts)
          assert.ok(compact(subject.find((r) => r.subject === name).text).includes(compact(part)));
      for (const [kind, text] of [
        ["individual", "자료의 설명 범위를 비교함."],
        ["behavior", "동료의 의견을 듣고 탐구를 조정함."],
      ]) {
        const rows = result.data.activities.filter((r) => r.kind === kind);
        assert.equal(rows.length, 1);
        assert.equal(compact(rows[0].text), compact(text));
      }
      assert.equal(result.data.activities.length, 7);
      for (const canary of Object.values(CANARIES))
        assert.equal(JSON.stringify(result).includes(canary), false);
      for (const [file, expected] of Object.entries(pins))
        assert.equal(
          hash(await readFile(resolve(root, file))),
          expected,
          "PRODUCT_FIXTURE_AND_API_DISK_UNCHANGED",
        );
    }
  },
);
