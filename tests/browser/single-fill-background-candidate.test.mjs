// Public background-candidate behavior pretest. Detailed native glyph/background
// prerequisites belong to the separate preflight. Browser execution: root only.
// No CDP, old counter, selection, or diagnostic stats transform is composed here.
import { viteZodPrefix } from "./vite-zod-path.mjs";
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { createHash } from "node:crypto";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import {
  SINGLE_FILL_SHA256,
  SINGLE_FILL_EDGE_SHA256,
  singleFillFixture,
} from "../fixtures/record-extract/single-fill-preflight-corpus.mjs";
import {
  SINGLE_FILL_NEGATIVE_SHA256,
  singleFillNegativeFixture,
} from "../fixtures/record-extract/single-fill-negative-corpus.mjs";
import {
  SINGLE_FILL_BACKGROUND_CASES,
  SINGLE_FILL_BACKGROUND_SHA256,
  singleFillBackgroundFixture,
} from "../fixtures/record-extract/single-fill-background-corpus.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const assets = "/trace-pdfjs/6.3.289/",
  pdfPrefix = "/tests/fixtures/record-extract/pdf/";
const specs = [
  ...SINGLE_FILL_BACKGROUND_CASES.map(singleFillBackgroundFixture),
  singleFillFixture("edge"),
  singleFillFixture("partial"),
  singleFillNegativeFixture("later-same-color-inside-core"),
];
const hashes = {
  ...SINGLE_FILL_SHA256,
  ...SINGLE_FILL_EDGE_SHA256,
  ...SINGLE_FILL_NEGATIVE_SHA256,
  ...SINGLE_FILL_BACKGROUND_SHA256,
};
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
let browser, server, cache, origin, zodPrefix, candidate, candidateEnabled, createCandidate;
before(async () => {
  // Missing module/export must fail. No catch, skip or alternate implementation.
  const api = await import("../../scripts/p8-single-fill-background-candidate.mjs");
  assert.equal(
    typeof api.createSingleFillBackgroundCandidate,
    "function",
    "BACKGROUND_CANDIDATE_API_ABSENT",
  );
  createCandidate = api.createSingleFillBackgroundCandidate;
  assert.equal(
    hash(await readFile(resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts"))),
    "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8",
  );
  assert.equal(
    hash(await readFile(resolve(root, "public/trace-pdfjs/6.3.289/pdf.mjs"))),
    "495588717f62303a839e91a5343deebf1b41f52e2f9f6361e73dee6ea6a4355e",
  );
  const defaultCandidate = await createCandidate(root);
  assert.equal(typeof defaultCandidate.transform, "function");
  assert.equal(
    await defaultCandidate.transform.call(
      {},
      await readFile(resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts"), "utf8"),
      resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts"),
    ),
    undefined,
    "BACKGROUND_DEFAULT_OFF_IDENTITY",
  );
  for (const spec of specs)
    assert.equal(
      hash(await readFile(resolve(root, pdfPrefix.slice(1), spec.filename))),
      hashes[spec.kind],
    );
  zodPrefix = await viteZodPrefix(root);
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  try {
    await closeServer();
  } finally {
    await browser?.close();
  }
});
async function startServer(enabled) {
  candidateEnabled = enabled;
  candidate = await createCandidate(root, { enabled });
  assert.equal(typeof candidate.transform, "function");
  assert.equal(typeof candidate.assertApplied, "function");
  cache = await mkdtemp(resolve(tmpdir(), "single-fill-background-"));
  server = await createServer({
    root,
    configFile: false,
    envDir: false,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    plugins: [candidate],
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, hmr: false },
  });
  await server.listen();
  origin = server.resolvedUrls.local[0];
}
async function closeServer() {
  try {
    await server?.close();
  } finally {
    server = undefined;
    if (cache) await rm(cache, { recursive: true, force: true });
    cache = undefined;
  }
}
async function readCase(spec, product) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  try {
    const page = await context.newPage(),
      denied = [],
      errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (request.method() !== "GET" || url.origin !== new URL(origin).origin || url.search) {
        denied.push(url.pathname);
        return route.abort();
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          headers: {
            "Content-Security-Policy":
              "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; font-src 'self' data: blob:; img-src data: blob:; base-uri 'none'; form-action 'none'; frame-src 'none'",
          },
          body: '<!doctype html><html dir="ltr"><title>Public background parity</title></html>',
        });
      if (
        url.pathname === pdfPrefix + spec.filename ||
        url.pathname.startsWith(assets) ||
        (product && (url.pathname.startsWith("/lib/trace/") || url.pathname.startsWith(zodPrefix)))
      )
        return route.continue();
      denied.push(url.pathname);
      return route.abort();
    });
    await page.goto(origin);
    const report = await page.evaluate(
      async ({ spec, expected, product }) => {
        const need = (ok, code) => {
          if (!ok) throw Error(code);
        };
        const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
        const sha = async (bytes) =>
          Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
            .map((v) => v.toString(16).padStart(2, "0"))
            .join("");
        // Full bytes cross the page boundary for exact Node Buffer comparison,
        // not just a selected ROI or candidate-provided digest.
        const frame = async (context) => {
          const bytes = new Uint8Array(context.getImageData(0, 0, 750, 1050).data);
          need(bytes.length === 750 * 1050 * 4, "FULL_RGBA_LENGTH");
          const chunks = [];
          for (let i = 0; i < bytes.length; i += 32768)
            chunks.push(String.fromCharCode(...bytes.subarray(i, i + 32768)));
          return { length: bytes.length, sha256: await sha(bytes), rgba: btoa(chunks.join("")) };
        };
        let api, bridge, budget, loading, inspection, pixels;
        const borrowed = [],
          contexts = [];
        const result = { frames: [], cleanup: {} };
        try {
          if (product) {
            const [b, r, a, s, l, p] = await Promise.all([
              import("/lib/trace/record-extract/two-pass-pixel-bridge.ts"),
              import("/lib/trace/record-extract/pinned-page-replay.ts"),
              import("/lib/trace/record-extract/read-adapter.ts"),
              import("/lib/trace/record-extract/pdf-structure.ts"),
              import("/lib/trace/record-extract/ruled-layout.ts"),
              import("/lib/trace/record-extract/pixel-region-index.ts"),
            ]);
            need(
              b === (await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts")),
              "CANONICAL_BRIDGE_MODULE_IDENTITY",
            );
            api = { ...b, ...r, ...a, ...s, ...l, ...p };
            bridge = api.createTwoPassPixelBridge(document);
            budget = api.createPixelRegionBudget();
          }
          const assets = "/trace-pdfjs/6.3.289/",
            pdfjs = await import(assets + "pdf.mjs");
          need(pdfjs.version === "6.3.289", "PINNED_PDFJS");
          pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
          const response = await fetch("/tests/fixtures/record-extract/pdf/" + spec.filename);
          need(response.ok, "PUBLIC_PDF_REQUIRED");
          const bytes = await response.arrayBuffer();
          need((await sha(bytes)) === expected, "PUBLIC_SOURCE_SHA256");
          loading = pdfjs.getDocument({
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
          const pdf = await loading.promise;
          need(pdf.numPages === 1, "ONE_PUBLIC_PAGE");
          const page = await pdf.getPage(1),
            viewport = page.getViewport({ scale: 1 });
          need(viewport.width === 750 && viewport.height === 1050, "FIXED_PUBLIC_GRID");
          if (!product) {
            const canvas = document.createElement("canvas");
            borrowed.push(canvas);
            canvas.width = 750;
            canvas.height = 1050;
            const context = canvas.getContext("2d", { willReadFrequently: true });
            await page.render({
              canvas,
              canvasContext: context,
              viewport,
              background: "rgb(255,255,255)",
            }).promise;
            result.frames.push(await frame(context));
          } else {
            const raw = await page.getOperatorList();
            const sourceGlyphs = raw.fnArray.flatMap((op, order) => {
              if (op !== pdfjs.OPS.showText) return [];
              const glyphs = raw.argsArray[order][0];
              need(
                Array.isArray(glyphs) &&
                  glyphs.length === 1 &&
                  glyphs[0].unicode === "H" &&
                  glyphs[0].width === 500,
                "EXACT_PUBLIC_H_SOURCE",
              );
              return [{ order, fontChar: glyphs[0].fontChar }];
            });
            need(sourceGlyphs.length === spec.glyphs.length, "EXACT_SOURCE_GLYPH_COUNT");
            const refs = [
              ...new Set(
                raw.fnArray.flatMap((op, i) =>
                  op === pdfjs.OPS.setFont ? [raw.argsArray[i][0]] : [],
                ),
              ),
            ];
            await Promise.all(
              refs.map((id) => new Promise((done) => page.commonObjs.get(id, done))),
            );
            const source = api.snapshotPdfOperators(raw, pdfjs.OPS.constructPath),
              controller = new AbortController();
            const replay = api.createPinnedPageReplay({
              signal: controller.signal,
              page,
              source,
              OPS: pdfjs.OPS,
              viewport,
            });
            let structure,
              passes = 0;
            const output = await bridge.observePage({
              signal: controller.signal,
              operators: source,
              OPS: pdfjs.OPS,
              viewport,
              supportedPaints: "fill-and-stroke",
              supportedClips: "rectangular-end-path",
              supportedGeometry: "source-paths",
              regionBudget: budget,
              resolveFont: (id) => page.commonObjs.get(id),
              render({ canvas, context, operationsFilter }) {
                const pass = passes++;
                borrowed.push(canvas);
                contexts.push(context);
                const task = replay.render({ canvas, context, operationsFilter });
                return {
                  cancel: () => task.cancel(),
                  promise: task.promise.then(async () => {
                    // Copy native full-page bytes before a lease can release canvas.
                    result.frames[pass] = await frame(context);
                  }),
                };
              },
              getTextPaints: () =>
                (structure = api.collectPageStructure(
                  source,
                  { page: 1, width: 750, height: 1050, transform: viewport.transform },
                  pdfjs.OPS,
                  replay.getRecordedBBoxes(),
                  { sourceRules: true },
                )).textPaints ?? [],
            });
            pixels = output.pixels;
            need(passes === 2 && pixels.finalFrameVerified, "TWO_PASSES_FINAL_FRAME_VERIFIED");
            result.finalFrameVerified = pixels.finalFrameVerified;
            result.pixelStats = { ...pixels.stats };
            result.regionStats = api.getPixelRegionStats(budget);
            const before = JSON.stringify(pixels.assessments);
            const effectsBefore = JSON.stringify(pixels.paintEffects());
            result.assessments = JSON.parse(before);
            result.paintEffects = JSON.parse(effectsBefore);
            if (spec.backgroundRect) {
              const [x, y, width, height] = spec.backgroundRect;
              const orders = raw.fnArray.flatMap((op, order) => {
                const args = raw.argsArray[order];
                return op === pdfjs.OPS.constructPath &&
                  args?.[0] === pdfjs.OPS.fill &&
                  args[2] &&
                  same(Array.from(args[2]), [x, y, x + width, y + height])
                  ? [order]
                  : [];
              });
              need(orders.length === 1, "EXACT_SOURCE_BACKGROUND_ORDER");
              const backgroundRows = result.assessments.filter(
                (row) =>
                  row.source.operatorOrder === orders[0] &&
                  row.source.kind === "geometry-fill" &&
                  row.source.glyphOrdinal === null,
              );
              need(backgroundRows.length === 1, "EXACT_BACKGROUND_ASSESSMENT_JOIN");
              const background = backgroundRows[0];
              need(background.paintId === background.source.paintId, "BACKGROUND_PAINT_IDENTITY");
              const effects = result.paintEffects.filter(
                (row) => row.paintId === background.paintId,
              );
              need(effects.length === 1, "EXACT_BACKGROUND_EFFECT_JOIN");
              const effect = effects[0];
              // Final refusal alone is confounded by existing assessment guards.
              // Bind the history predicate itself to the declared background.
              if (
                [
                  "earlier-text",
                  "white-on-white-earlier-text",
                  "earlier-text-outside-pair",
                  "white-on-white-earlier-text-outside-pair",
                ].includes(spec.kind)
              )
                need(effect.intersectsEarlierTextSupport === true, "BACKGROUND_PRIOR_TEXT_HISTORY");
              if (spec.kind === "partial-noop")
                need(effect.changedPixels > 0, "BACKGROUND_WHOLE_CHANGE_DESPITE_PAIR_LOCAL_NOOP");
              if (spec.kind === "white")
                need(
                  effect.changedPixels === 0 &&
                    effect.intersectsEarlierTextSupport === false &&
                    background.clipLoss === 0,
                  "PUBLIC_FIELDS_MATCH_SPARSE_NOOP_CONDITIONS",
                );
              // sparse's nontext/origin ledger is private. This checks its noop
              // input conditions, not an independently exposed origin receipt.
            }
            result.publicFlags = pixels.assessments.map((row) => ({
              paintId: row.paintId,
              composedText: pixels.composedText(row.paintId),
              glyphGroupContribution: pixels.glyphGroupContribution(row.paintId),
            }));
            result.rows = sourceGlyphs.map((source, slot) => {
              const glyphs = output.glyphs.filter(
                (g) => g.operatorOrder === source.order && g.glyphOrdinal === 0,
              );
              need(
                glyphs.length === 1 &&
                  glyphs[0].unicode === "H" &&
                  glyphs[0].fontChar === source.fontChar &&
                  glyphs[0].paints.length === 1 &&
                  glyphs[0].paints[0].kind === "fill",
                "SOURCE_GLYPH_NATIVE_FILL_JOIN",
              );
              // Compare identical PDFs by source operator/glyph/call/kind.
              // Prefix-shifted cross-fixture paint IDs are not the oracle.
              const rows = pixels.assessments.filter(
                (row) =>
                  row.source.operatorOrder === source.order &&
                  row.source.glyphOrdinal === 0 &&
                  row.source.callOrdinal === glyphs[0].paints[0].callOrdinal &&
                  row.source.kind === "text-fill",
              );
              need(rows.length === 1, "EXACT_ASSESSMENT_JOIN");
              const row = rows[0];
              return {
                slot,
                paintId: row.paintId,
                source: { ...row.source },
                verified: row.verified,
                disturbedAt: row.disturbedAt,
                clipLoss: row.clipLoss,
                occludedSameColor: row.occludedSameColor,
                boundaryContact: row.boundaryContact,
                composedText: pixels.composedText(row.paintId),
                glyphGroupContribution: pixels.glyphGroupContribution(row.paintId),
              };
            });
            const cells = api.closedCells(1, structure.rules, output.layoutItems);
            const target = cells?.filter((c) => same([c.x0, c.y0, c.x1, c.y1], spec.target));
            need(target?.length === 1 && target[0].items.length === 0, "ORIGINAL_EMPTY_TARGET");
            const tile = [
              target[0].x0,
              target[0].y0,
              target[0].x1 - target[0].x0,
              target[0].y1 - target[0].y0,
            ];
            need(
              (structure.textPaints ?? []).every(
                ({ bbox }) =>
                  !(
                    bbox[0] < tile[0] + tile[2] &&
                    bbox[0] + bbox[2] > tile[0] &&
                    bbox[1] < tile[1] + tile[3] &&
                    bbox[1] + bbox[3] > tile[1]
                  ),
              ),
              "SOURCE_BBOX_OUTSIDE_TARGET",
            );
            const markers = pixels
              .geometry()
              .filter(
                (g) =>
                  g.segments.length === 1 &&
                  same(
                    [g.segments[0].x0, g.segments[0].y0, g.segments[0].x1, g.segments[0].y1],
                    spec.target,
                  ),
              );
            need(
              markers.length === (spec.markerPresent === false ? 0 : 1),
              "EXACT_ORIGINAL_MARKER",
            );
            result.markerCount = markers.length;
            if (spec.markerPresent !== false) {
              pixels.assertCurrentSourceFonts();
              inspection = pixels.inspectMarker(markers[0].paintId, [tile]);
              pixels.assertCurrentSourceFonts();
              result.inspection = {
                status: inspection.status,
                reason: inspection.status === "verified" ? null : inspection.reason,
              };
            } else result.inspection = null;
            result.assessmentsUnchanged = before === JSON.stringify(pixels.assessments);
            result.paintEffectsUnchanged = effectsBefore === JSON.stringify(pixels.paintEffects());
          }
        } finally {
          try {
            if (bridge) {
              bridge.dispose();
              result.cleanup.retainedBytes = api.getPixelRegionStats(budget).retainedBytes;
            }
            if (inspection) {
              try {
                void inspection.status;
                result.cleanup.inspectionRevoked = false;
              } catch {
                result.cleanup.inspectionRevoked = true;
              }
            }
            if (product) {
              result.cleanup.canvasReleased =
                borrowed.length === 2 && borrowed.every((c) => c.width === 0 && c.height === 0);
              result.cleanup.contextsRestored = contexts.every((context) =>
                ["fillText", "strokeText", "clip", "save", "restore", "drawImage"].every(
                  (key) => !Object.hasOwn(context, key),
                ),
              );
            }
          } finally {
            if (budget) api.disposePixelRegionBudget(budget);
            for (const canvas of borrowed) canvas.width = canvas.height = 0;
            await loading?.destroy();
          }
        }
        return result;
      },
      { spec, expected: hashes[spec.kind], product },
    );
    assert.deepEqual(denied, [], "NO_EXTERNAL_OR_WRITE_REQUESTS");
    assert.deepEqual(errors, [], "NO_PAGE_ERRORS");
    if (product && candidateEnabled) await candidate.assertApplied();
    return report;
  } finally {
    await context.close();
  }
}

function assertFrameParity(original, actual) {
  assert.equal(original.frames.length, 1);
  assert.equal(actual.frames.length, 2);
  const rgba = Buffer.from(original.frames[0].rgba, "base64");
  assert.equal(rgba.length, 750 * 1050 * 4);
  for (const frame of actual.frames)
    assert.ok(Buffer.from(frame.rgba, "base64").equals(rgba), "ORIGINAL_FULL_RGBA_EXACT");
  assert.equal(actual.finalFrameVerified, true);
  assert.equal(actual.assessmentsUnchanged, true);
  assert.equal(actual.paintEffectsUnchanged, true);
  assert.deepEqual(actual.cleanup, {
    retainedBytes: 0,
    inspectionRevoked: true,
    canvasReleased: true,
    contextsRestored: true,
  });
}
function immutablePublicResult(actual) {
  const { frames, pixelStats, regionStats, inspection, ...rest } = actual;
  void pixelStats;
  void regionStats;
  void inspection;
  return { ...rest, frames: frames.map(({ length, sha256 }) => ({ length, sha256 })) };
}
function fullResult(actual) {
  const { frames, ...rest } = actual;
  return { ...rest, frames: frames.map(({ length, sha256 }) => ({ length, sha256 })) };
}
for (const spec of specs)
  test(`background candidate off/on/off: ${spec.kind}`, { timeout: 180000 }, async (t) => {
    let original;
    const trials = [];
    for (const enabled of [false, true, false]) {
      try {
        await startServer(enabled);
        if (!original) original = await readCase(spec, false); // TRACE denied in this completed context.
        const actual = await readCase(spec, true);
        assertFrameParity(original, actual);
        trials.push(actual);
      } finally {
        await closeServer();
      }
    }
    // New work may change costs. Public metadata and cleanup stay identical;
    // off-after-on additionally preserves the complete original stats.
    assert.deepEqual(
      immutablePublicResult(trials[1]),
      immutablePublicResult(trials[0]),
      "ON_PUBLIC_METADATA_RGBA_CLEANUP_UNCHANGED",
    );
    assert.deepEqual(
      fullResult(trials[2]),
      fullResult(trials[0]),
      "OFF_AFTER_ON_COMPLETE_ISOLATION",
    );
    const refuse = { status: "refuse", reason: "glyph-contribution-not-verified" },
      verified = { status: "verified", reason: null };
    const originalExpected = spec.kind === "edge" ? verified : refuse;
    assert.deepEqual(trials[0].inspection, originalExpected, "FROZEN_OFF_MARKER_RESULT");
    assert.deepEqual(trials[2].inspection, originalExpected, "FROZEN_OFF_AFTER_ON_MARKER_RESULT");
    // White positive is conditional on the separately frozen native preflight.
    // A failed source premise cannot be repaired by tuning this test's oracle.
    assert.deepEqual(
      trials[1].inspection,
      ["white", "edge"].includes(spec.kind) ? verified : refuse,
      "BACKGROUND_CANDIDATE_BEHAVIOR_RED",
    );
    t.diagnostic(
      "PUBLIC_SINGLE_FILL_BACKGROUND_CANDIDATE=" +
        JSON.stringify({
          kind: spec.kind,
          originalRGBA: original.frames[0].sha256,
          modes: trials.map((trial, index) => ({
            enabled: index === 1,
            inspection: trial.inspection,
            pixelStats: trial.pixelStats,
            regionStats: trial.regionStats,
            cleanup: trial.cleanup,
            assessments: trial.assessments,
            paintEffects: trial.paintEffects,
            publicFlags: trial.publicFlags,
          })),
          unmeasured: [
            "markerVisits",
            "native forwarding call counts",
            "private mode2 witness receipts",
          ],
          witnessScope: "public glyphGroupContribution/composed flags only; no private witness API",
          cdpDiagnostic: false,
        }),
    );
  });
