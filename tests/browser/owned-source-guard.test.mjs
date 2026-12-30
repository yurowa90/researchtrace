// Actual native guard/enrollment gate. Coordinator runs outside the macOS sandbox.
// No handmade receipt, source registration, changed cap or substitute renderer.
// Normal three-page parity and C4 pageRegion.dispose-fault are separate gates.
import { viteZodPrefix } from "./vite-zod-path.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { access, readFile, mkdtemp, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
const apiURL = new URL("../../scripts/p8-owned-source-candidate.mjs", import.meta.url);
const prefix = "lib/trace/record-extract/";
const assets = "/trace-pdfjs/6.3.289/";
const pdfPath = "/tests/fixtures/record-extract/pdf/synthetic-native-2022.pdf";
const pdfSHA = "45e667125973f594c9797da06cbd9577ecb10fd4bbb2836673c2dddaad7c2e5f";
const foreignPath = "/tests/fixtures/record-extract/source-font-byte-proposal.mjs";
const pins = {
  [prefix + "glyph-ink-observer.ts"]:
    "b6f02ae4d72399123338c3a5b34a1dda9e66eafc9203fc01922775aca0a9fe64",
  [prefix + "two-pass-pixel-bridge.ts"]:
    "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8",
  [foreignPath.slice(1)]: "430e23e7d41257759b6204d49f03e1376c9ddb5c0887fe60c5623b8d48bd30a6",
  [pdfPath.slice(1)]: pdfSHA,
  "public/trace-pdfjs/6.3.289/pdf.mjs":
    "495588717f62303a839e91a5343deebf1b41f52e2f9f6361e73dee6ea6a4355e",
};
const hash = (data) => createHash("sha256").update(data).digest("hex");
let available = true;
try {
  await access(apiURL);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  available = false;
}

function observePrepared(code) {
  const edits = [];
  const add = (anchor, extra) => {
    assert.equal(code.split(anchor).length, 2, "OWNED_GUARD_PROBE_UNIQUE_ANCHOR");
    code = code.replace(anchor, () => anchor + extra);
    edits.push(extra);
  };
  // Actual caller roots exposed by createSourcePage, not a private authority.
  // Root three is viewport.transform, exactly as the six original same calls.
  add(
    "function same(source: unknown, owned: unknown, accounting?: SourceFontAccounting): boolean {",
    `\n  if (globalThis.__OWNED_GUARD_METRIC__ &&
      (source === globalThis.__OWNED_GUARD_ROOTS__?.operators ||
       source === globalThis.__OWNED_GUARD_ROOTS__?.OPS ||
       source === globalThis.__OWNED_GUARD_ROOTS__?.transform))
    globalThis.__OWNED_GUARD_METRIC__?.(1);`,
  );
  add(
    "      async observePage(input: PageInput) {",
    "\n        globalThis.__OWNED_GUARD_METRIC__?.(2);",
  );
  let restored = code;
  for (const edit of [...edits].reverse()) {
    assert.equal(restored.split(edit).length, 2);
    restored = restored.replace(edit, "");
  }
  return { code, restored };
}

async function scenario({ mode, deadAccounting, pdfPath, pdfSHA, assets, foreignPath }) {
  const need = (value, label) => {
    if (!value) throw Error("OWNED_GUARD_PREMISE: " + label);
  };
  const report = {
    mode,
    deadAccounting: deadAccounting ?? null,
    error: null,
    guards: [],
    admissions: [],
    cleanup: {},
  };
  const originalFontFace = globalThis.FontFace;
  const controller = new AbortController(),
    canvases = [],
    contexts = [],
    tasks = new Set();
  let factory,
    budget,
    loading,
    pageHandle,
    pixel,
    working = 0,
    peak = 0,
    renders = 0,
    nativeCalls = 0,
    coreEntries = 0,
    genericRoots = 0,
    hookFault = false;
  const timer = setTimeout(() => {
    controller.abort();
    for (const task of tasks) task.cancel();
  }, 60_000);
  globalThis.__OWNED_GUARD_METRIC__ = (event) => {
    try {
      if (event === 1) genericRoots++;
      else if (event === 2) coreEntries++;
      else hookFault = true;
    } catch {
      hookFault = true;
    }
  };
  const caught = (action) => {
    try {
      action();
      return { refused: false };
    } catch (error) {
      return {
        refused: true,
        name: error?.name ?? null,
        code: error?.message ?? null,
        thrownUndefined: error === undefined,
      };
    }
  };
  try {
    const [glyph, adapter, structure, replayModule, pixelModule, foreign, pdfjs] =
      await Promise.all([
        import("/lib/trace/record-extract/glyph-ink-observer.ts"),
        import("/lib/trace/record-extract/read-adapter.ts"),
        import("/lib/trace/record-extract/pdf-structure.ts"),
        import("/lib/trace/record-extract/pinned-page-replay.ts"),
        import("/lib/trace/record-extract/pixel-region-index.ts"),
        import(foreignPath),
        import(assets + "pdf.mjs"),
      ]);
    pixel = pixelModule;
    need(
      typeof glyph.createOwnedSourceGlyphCandidateDocument === "function" &&
        typeof glyph.createClosedSourceAccounting === "function" &&
        typeof glyph.createClosedMarkerAccounting === "function",
      "ACTUAL_FACTORY_APIS",
    );
    need(pdfjs.version === "6.3.289", "PDFJS_PIN");
    pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
    // Capture actual FontFace ownership before loading this PDF's fonts.
    factory = glyph.createOwnedSourceGlyphCandidateDocument(document);
    budget = pixel.createPixelRegionBudget();
    const reserve = (n) => {
      need(
        Number.isSafeInteger(n) && n >= 0 && n <= 128 * 2 ** 20 - working,
        "UNCHANGED_WORKING_CAP",
      );
      working += n;
      peak = Math.max(peak, working);
    };
    const release = (n) => {
      need(Number.isSafeInteger(n) && n >= 0 && n <= working, "NO_WORKING_UNDERFLOW");
      working -= n;
    };
    const marker = glyph.createClosedMarkerAccounting(reserve, () => {
      throw Error("PDF_RASTER_LIMIT");
    });
    const response = await fetch(pdfPath);
    need(response.ok, "PUBLIC_PDF");
    const bytes = await response.arrayBuffer();
    const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("");
    need(sha === pdfSHA, "FROZEN_PUBLIC_PDF");
    loading = pdfjs.getDocument({
      data: bytes,
      fontExtraProperties: true,
      isEvalSupported: false,
      verbosity: 0,
      cMapUrl: assets + "cmaps/",
      cMapPacked: true,
      standardFontDataUrl: assets + "standard_fonts/",
      wasmUrl: assets + "wasm/",
      iccUrl: assets + "iccs/",
    });
    const doc = await loading.promise;
    need(doc.numPages === 3, "ACTUAL_THREE_PAGE_DOCUMENT");
    const page = await doc.getPage(1),
      viewport = page.getViewport({ scale: 1 });
    need(viewport.width === 750 && viewport.height === 1050, "ORIGINAL_VIEWPORT");
    const raw = await page.getOperatorList();
    const refs = [
      ...new Set(
        raw.fnArray.flatMap((op, i) => (op === pdfjs.OPS.setFont ? [raw.argsArray[i][0]] : [])),
      ),
    ];
    await Promise.all(refs.map((ref) => new Promise((done) => page.commonObjs.get(ref, done))));
    const roots = {
      operators: adapter.snapshotPdfOperators(raw, pdfjs.OPS.constructPath),
      OPS: pdfjs.OPS,
      viewport: {
        width: viewport.width,
        height: viewport.height,
        transform: Array.from(viewport.transform),
      },
    };
    pageHandle = factory.createSourcePage(
      roots,
      { regionBudget: budget, reserve, release, visit: marker.visit },
      controller.signal,
    );
    need(
      pageHandle.operators !== roots.operators &&
        pageHandle.OPS !== roots.OPS &&
        pageHandle.viewport !== roots.viewport,
      "PRODUCER_OWNED_ROOTS_NOT_CALLER_REGISTRATION",
    );
    globalThis.__OWNED_GUARD_ROOTS__ = Object.freeze({
      operators: pageHandle.operators,
      OPS: pageHandle.OPS,
      transform: pageHandle.viewport.transform,
    });
    const replay = replayModule.createPinnedPageReplay({
      page,
      source: pageHandle.operators,
      OPS: pageHandle.OPS,
      viewport,
      signal: controller.signal,
    });
    const frames = [];
    const input = () => ({
      operators: pageHandle.operators,
      OPS: pageHandle.OPS,
      viewport: pageHandle.viewport,
      signal: controller.signal,
      supportedPaints: "fill-and-stroke",
      supportedClips: "rectangular-end-path",
      supportedGeometry: "source-paths",
      resolveFont: (ref) => page.commonObjs.get(ref),
      nativeHooks: {
        afterNative() {
          nativeCalls++;
        },
      },
      render({ canvas, context, operationsFilter }) {
        renders++;
        canvases.push(canvas);
        contexts.push(context);
        const task = replay.render({ canvas, context, operationsFilter });
        tasks.add(task);
        return {
          cancel: () => task.cancel(),
          promise: task.promise
            .then(() => {
              frames.push(new Uint8Array(context.getImageData(0, 0, 750, 1050).data));
            })
            .finally(() => tasks.delete(task)),
        };
      },
      getTextPaints: () =>
        structure.collectPageStructure(
          pageHandle.operators,
          {
            page: 1,
            width: viewport.width,
            height: viewport.height,
            transform: pageHandle.viewport.transform,
          },
          pageHandle.OPS,
          replay.getRecordedBBoxes(),
          { sourceRules: true },
        ).textPaints ?? [],
    });
    let sourceBytes = 0;
    const sourceReserve = (n) => {
      need(
        Number.isSafeInteger(n) && n >= 0 && n <= 64 * 2 ** 20 - sourceBytes,
        "UNCHANGED_SOURCE_CAP",
      );
      sourceBytes += n;
    };
    const sourceClosed = glyph.createClosedSourceAccounting(sourceReserve);
    const markerClosed = glyph.createClosedMarkerAccounting(sourceReserve, () => {
      throw Error("PDF_RASTER_LIMIT");
    });
    let genericVisits = 0;
    const generic = Object.freeze({
      reserve: sourceReserve,
      visit() {
        need(genericVisits < 8_000_000, "UNCHANGED_GENERIC_VISIT_CAP");
        genericVisits++;
      },
    });
    const foreignClosed = foreign.createClosedSourceAccounting(sourceReserve);
    const accountings = [
      ["source-closed", sourceClosed, 0],
      ["marker-closed", markerClosed, 0],
      ["generic-frozen", generic, 6],
      ["foreign-closed", foreignClosed, 6],
      ["undefined", undefined, 6],
    ];
    const firstInput = input();
    const first = await pageHandle.observeCandidatePage(firstInput);
    need(
      renders === 1 &&
        nativeCalls > 0 &&
        first.glyphCandidates.length > 0 &&
        typeof first.assertSourceFonts === "function",
      "GENUINE_FIRST_NATIVE_OUTPUT_AND_GUARD",
    );
    const checkGuard = (guard, name, accounting, expectedRoots, shouldRefuse = false) => {
      const before = genericRoots;
      const result = caught(() => guard(accounting));
      need(result.refused === shouldRefuse, "GUARD_OUTCOME_" + name);
      const delta = genericRoots - before;
      need(delta === expectedRoots, "EXACT_ROOT_PATH_" + name);
      report.guards.push({ name, refused: result.refused, genericRoots: delta });
    };
    checkGuard(first.assertSourceFonts, "first-live-source-closed", sourceClosed, 0);
    const denyInput = async (value, name) => {
      const beforeCore = coreEntries,
        beforeRender = renders;
      let refused = false;
      try {
        await pageHandle.observeCandidatePage(value);
      } catch {
        refused = true;
      }
      report.admissions.push({
        name,
        refused,
        coreEntries: coreEntries - beforeCore,
        renders: renders - beforeRender,
      });
      need(
        refused && coreEntries === beforeCore && renders === beforeRender,
        "REJECT_BEFORE_CORE_" + name,
      );
    };
    if (mode === "input-reuse") await denyInput(firstInput, "same-input-after-first-native");
    else {
      const second = await pageHandle.observeCandidatePage(input());
      need(
        renders === 2 && second.glyphCandidates.length === first.glyphCandidates.length,
        "GENUINE_SECOND_NATIVE_OUTPUT",
      );
      need(
        frames.length === 2 &&
          frames[0].length === 750 * 1050 * 4 &&
          frames[0].length === frames[1].length &&
          frames[0].every((v, i) => v === frames[1][i]),
        "BOTH_NATIVE_FULL_RGBA_EXACT",
      );
      report.twoFramesExact = true;
      checkGuard(second.assertSourceFonts, "second-live-source-closed", sourceClosed, 0);
      if (mode === "accounting-matrix") {
        for (const [name, accounting, expectedRoots] of accountings)
          checkGuard(first.assertSourceFonts, "live-" + name, accounting, expectedRoots);
      } else if (mode === "last-generic-visit-revoke") {
        // Independent completed run measures the actual generic visit schedule.
        // No counter is filled, guard query substituted, or production predicate changed.
        let baselineVisits = 0;
        const before = genericRoots;
        const baseline = caught(() =>
          first.assertSourceFonts(
            Object.freeze({
              reserve: sourceReserve,
              visit() {
                need(baselineVisits < 8_000_000, "UNCHANGED_BASELINE_GENERIC_VISIT_CAP");
                baselineVisits++;
              },
            }),
          ),
        );
        const baselineRootCalls = genericRoots - before;
        need(
          !baseline.refused && baselineVisits > 0 && baselineRootCalls === 6,
          "LAST_VISIT_NORMAL_GENERIC_BASELINE_COMPLETED",
        );
        let actualVisits = 0,
          revokeCalls = 0,
          revokeCompleted = false;
        const armed = Object.freeze({
          reserve: sourceReserve,
          visit() {
            need(actualVisits < 8_000_000, "UNCHANGED_ARMED_GENERIC_VISIT_CAP");
            actualVisits++;
            if (actualVisits === baselineVisits) {
              revokeCalls++;
              pageHandle.revoke();
              revokeCompleted = true;
            }
          },
        });
        const result = caught(() => first.assertSourceFonts(armed));
        report.lastGenericVisitRevoke = {
          baselineSucceeded: !baseline.refused,
          baselineVisits,
          baselineRootCalls,
          actualVisits,
          revokeCalls,
          revokeCompleted,
          guardRefused: result.refused,
          workingAfterCallback: working,
          retainedAfterCallback: pixel.getPixelRegionStats(budget).retainedBytes,
        };
        // Outcome assertion belongs LAST on the host, after all native,
        // callback effectiveness and cleanup premises have been established.
      } else if (mode === "third-enrollment")
        await denyInput(input(), "third-distinct-input-after-two-native-passes");
      else {
        // Capture while live: revoked page accessors may themselves reject.
        const deadInput = input();
        report.retainedBeforeInvalidation = pixel.getPixelRegionStats(budget).retainedBytes;
        need(
          report.retainedBeforeInvalidation > 0 && working > 0,
          "LIVE_METADATA_BEFORE_INVALIDATION",
        );
        if (mode === "page-revoke") pageHandle.revoke();
        else if (mode === "document-dispose") factory.dispose();
        else if (mode === "signal-abort") controller.abort();
        else need(false, "KNOWN_MODE");
        // Every accounting kind, including generic/undefined, must reject before
        // the old same roots. A dead receipt must never become a fallback.
        if (mode !== "signal-abort")
          need(
            working === 0 && pixel.getPixelRegionStats(budget).retainedBytes === 0,
            "EXPLICIT_REVOKE_RELEASES_IMMEDIATELY",
          );
        const selected = accountings.find(([name]) => name === deadAccounting);
        need(selected, "PRIMARY_DEAD_ACCOUNTING_CASE");
        // Each kind is the FIRST call on each previously live guard in a fresh
        // context. A preceding closed-path failure must not mask generic fallback.
        checkGuard(first.assertSourceFonts, "first-dead-" + selected[0], selected[1], 0, true);
        checkGuard(second.assertSourceFonts, "second-dead-" + selected[0], selected[1], 0, true);
        report.deadWorking = working;
        report.deadRetained = pixel.getPixelRegionStats(budget).retainedBytes;
        report.preTeardownResidue = { working, retained: report.deadRetained };
        if (mode !== "signal-abort")
          need(
            working === 0 && report.deadRetained === 0,
            "EXPLICIT_REVOKE_RELEASES_BEFORE_TEST_TEARDOWN",
          );
        if (mode === "signal-abort") {
          // The unchanged raw guard rejects sourceSignal.aborted before binding
          // assertLive. Direct-factory signal rejection does not itself promise
          // metadata release; final explicit disposal must still return both to 0.
          report.abortCleanupScope =
            "signal rejection/no generic fallback; residue recorded before admission and final explicit disposal; not bridge abort listener";
        }
        await denyInput(deadInput, "dead-source-page");
      }
    }
    report.nativeCalls = nativeCalls;
    report.renders = renders;
    report.coreEntries = coreEntries;
    report.sourceBytes = sourceBytes;
    report.producerVisits = marker.count();
    report.peakWorking = peak;
    report.hookFault = hookFault;
  } catch (error) {
    report.error = {
      name: error?.name ?? null,
      message: error?.message ?? String(error),
      thrownUndefined: error === undefined,
    };
  } finally {
    clearTimeout(timer);
    const cleanupErrors = [];
    const attempt = (action) => {
      try {
        action();
      } catch (error) {
        cleanupErrors.push(error?.message ?? String(error));
      }
    };
    for (const task of tasks) attempt(() => task.cancel());
    attempt(() => pageHandle?.revoke());
    attempt(() => factory?.dispose());
    controller.abort();
    report.cleanup.working = working;
    report.cleanup.fontFaceRestored = globalThis.FontFace === originalFontFace;
    if (budget)
      attempt(() => {
        report.cleanup.retained = pixel.getPixelRegionStats(budget).retainedBytes;
      });
    report.cleanup.contextCount = contexts.length;
    report.cleanup.contextsRestored =
      contexts.length > 0 &&
      contexts.every((ctx) =>
        ["fillText", "strokeText", "clip", "save", "restore", "drawImage"].every(
          (key) => !Object.hasOwn(ctx, key),
        ),
      );
    report.cleanup.canvasesReleased =
      canvases.length > 0 && canvases.every((canvas) => canvas.width === 0 && canvas.height === 0);
    if (budget) attempt(() => pixel.disposePixelRegionBudget(budget));
    try {
      await loading?.destroy();
    } catch (error) {
      cleanupErrors.push(error?.message ?? String(error));
    }
    for (const canvas of canvases) canvas.width = canvas.height = 0;
    report.cleanup.errors = cleanupErrors;
    delete globalThis.__OWNED_GUARD_METRIC__;
    delete globalThis.__OWNED_GUARD_ROOTS__;
  }
  return report;
}

if (!available)
  test.todo(
    "API_ABSENT: actual owned-source native guard/accounting/enrollment/lifetime gate; not a behavioral RED",
  );
else
  test(
    "actual native owned-source guards keep closed/generic/foreign paths and reject reuse/dead fallback",
    { timeout: 240_000 },
    async (t) => {
      for (const [file, sha] of Object.entries(pins))
        assert.equal(hash(await readFile(resolve(root, file))), sha);
      const { createOwnedSourceCandidate } = await import(apiURL.href);
      const candidate = await createOwnedSourceCandidate({ root, enabled: true });
      const cache = await mkdtemp(resolve(tmpdir(), "trace-owned-guard-"));
      const zodPrefix = await viteZodPrefix(root);
      const applied = new Set();
      let server, browser;
      try {
        server = await createServer({
          root,
          configFile: false,
          envDir: false,
          cacheDir: cache,
          logLevel: "error",
          optimizeDeps: { noDiscovery: true },
          server: { host: "127.0.0.1", port: 0, hmr: false },
          plugins: [
            {
              ...candidate,
              async transform(raw, id) {
                const result = await candidate.transform(raw, id);
                if (!result) return;
                applied.add(id);
                if (id !== resolve(root, prefix + "glyph-ink-observer.ts")) return result;
                const probed = observePrepared(result.code);
                assert.equal(
                  probed.restored,
                  result.code,
                  "GUARD_PROBE_REVERSES_EXACT_PREPARED_BYTES",
                );
                return { code: probed.code, map: null };
              },
            },
          ],
        });
        await server.listen();
        const origin = server.resolvedUrls.local[0];
        browser = await chromium.launch({ headless: true });
        for (const [mode, deadAccounting] of [
          ["accounting-matrix"],
          ["input-reuse"],
          ["third-enrollment"],
          ...[
            "source-closed",
            "marker-closed",
            "generic-frozen",
            "foreign-closed",
            "undefined",
          ].map((kind) => ["page-revoke", kind]),
          ["document-dispose", "generic-frozen"],
          ["last-generic-visit-revoke"],
          ["signal-abort", "generic-frozen"],
        ]) {
          const context = await browser.newContext({ serviceWorkers: "block" });
          try {
            const page = await context.newPage(),
              blocked = [],
              errors = [];
            page.on("pageerror", (error) => errors.push(error.message));
            await context.route("**/*", (route) => {
              const request = route.request(),
                url = new URL(request.url());
              if (
                request.method() !== "GET" ||
                url.origin !== new URL(origin).origin ||
                url.search
              ) {
                blocked.push(url.pathname);
                return route.abort();
              }
              if (url.pathname === "/")
                return route.fulfill({
                  contentType: "text/html",
                  headers: {
                    "Content-Security-Policy":
                      "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; font-src 'self' data: blob:; img-src data: blob:; frame-src 'none'; base-uri 'none'; form-action 'none'",
                  },
                  body: "<!doctype html><html dir='ltr'><title>Public owned-source native guard</title></html>",
                });
              if (
                url.pathname === pdfPath ||
                url.pathname === foreignPath ||
                url.pathname.startsWith(assets) ||
                url.pathname.startsWith("/lib/trace/") ||
                url.pathname.startsWith(zodPrefix)
              )
                return route.continue();
              blocked.push(url.pathname);
              return route.abort();
            });
            await page.goto(origin);
            const report = await page.evaluate(scenario, {
              mode,
              deadAccounting,
              pdfPath,
              pdfSHA,
              assets,
              foreignPath,
            });
            t.diagnostic(JSON.stringify(report));
            assert.equal(
              report.error,
              null,
              "GENUINE_NATIVE_FACTORY_PRECONDITIONS_AND_GUARD_CONTRACT",
            );
            assert.equal(report.hookFault, false);
            assert.ok(report.nativeCalls > 0);
            assert.equal(report.renders, mode === "input-reuse" ? 1 : 2);
            assert.equal(report.coreEntries, report.renders);
            assert.equal(report.cleanup.working, 0);
            assert.equal(report.cleanup.retained, 0);
            assert.equal(report.cleanup.fontFaceRestored, true);
            assert.ok(report.cleanup.contextCount > 0);
            assert.equal(report.cleanup.contextsRestored, true);
            assert.equal(report.cleanup.canvasesReleased, true);
            assert.deepEqual(report.cleanup.errors, []);
            assert.deepEqual(blocked, []);
            assert.deepEqual(errors, []);
            if (mode === "last-generic-visit-revoke") {
              const late = report.lastGenericVisitRevoke;
              assert.equal(late.baselineSucceeded, true);
              assert.ok(Number.isSafeInteger(late.baselineVisits) && late.baselineVisits > 0);
              assert.equal(late.baselineRootCalls, 6);
              assert.equal(
                late.actualVisits,
                late.baselineVisits,
                "SAME_GUARD_REACHED_MEASURED_LAST_VISIT",
              );
              assert.equal(late.revokeCalls, 1, "CALLBACK_REVOKE_ACTUALLY_EXECUTED");
              assert.equal(late.revokeCompleted, true, "CALLBACK_REVOKE_RETURNED_NORMALLY");
              assert.equal(late.workingAfterCallback, 0);
              assert.equal(late.retainedAfterCallback, 0);
              assert.equal(
                late.guardRefused,
                true,
                "OWNED_AUTHORITY_REVOKED_AT_LAST_GENERIC_VISIT_MUST_REFUSE",
              );
            }
          } finally {
            await context.close();
          }
        }
        assert.ok(applied.has(resolve(root, prefix + "glyph-ink-observer.ts")));
        // The reader is not imported: full three-module assertApplied belongs to the
        // separate normal-reader off/on/off gate, not this direct factory gate.
      } finally {
        try {
          await browser?.close();
        } finally {
          try {
            await server?.close();
          } finally {
            await rm(cache, { recursive: true, force: true });
          }
        }
        for (const [file, sha] of Object.entries(pins))
          assert.equal(hash(await readFile(resolve(root, file))), sha);
      }
    },
  );
