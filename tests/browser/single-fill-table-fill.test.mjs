// Read-only markerVisits cost diagnostic, separate from the untransformed dense
// behavior test. Exactly one statistics key is inserted; no decision/counter changes.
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
  SINGLE_FILL_TABLE_FILL_SHA256,
  singleFillTableFillFixture,
} from "../fixtures/record-extract/single-fill-table-fill-corpus.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const assets = "/trace-pdfjs/6.3.289/";
const pdfPrefix = "/tests/fixtures/record-extract/pdf/";
const cases = ["table-fill"];
const hashes = { "table-fill": SINGLE_FILL_TABLE_FILL_SHA256 };
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const bridgeFile = "lib/trace/record-extract/two-pass-pixel-bridge.ts";
const bridgePins = new Set([
  "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8",
  "31ad767b55872c3f9a2dae690f3dffa02d03d1aa3e740ef8f65509e7c74cd090",
]);
const statsSeam = "              readBytes: reads,";
const statsInsertion = "\n              diagnosticMarkerVisits: markerVisits,";
let server, browser, cache, origin, zodPrefix, bridgeSourceSha;
function instrumentStats(code) {
  assert.equal(hash(code), bridgeSourceSha, "DENSE_COST_SOURCE_SHA_CHANGED");
  assert.equal(code.split(statsSeam).length, 2, "DENSE_COST_EXACTLY_ONE_STATS_SEAM");
  assert.equal(code.includes("diagnosticMarkerVisits:"), false, "DENSE_COST_NO_PREEXISTING_KEY");
  const result = code.replace(statsSeam, statsSeam + statsInsertion);
  // Removing the sole added line must recover every original byte.
  assert.equal(result.replace(statsInsertion, ""), code, "DENSE_COST_SOURCE_BODY_UNCHANGED");
  if (bridgeSourceSha !== "31ad767b55872c3f9a2dae690f3dffa02d03d1aa3e740ef8f65509e7c74cd090") {
    const anchor =
      "              tileCandidates = createSingleFillTileCandidates(support.paints, width, height, {";
    const extra =
      "              globalThis.__PUBLIC_TABLE_PLAN_COST__?.(support.paints, eligible, width, height, plan.eligiblePaintIds.length, witnessGroups.length, witnessGroups.reduce((n, group) => n + group.paintIds.length, 0));\n";
    assert.equal(result.split(anchor).length, 2, "TABLE_PLAN_EXACT_READ_ONLY_SEAM");
    const observed = result.replace(anchor, extra + anchor);
    assert.equal(
      observed.replace(extra, "").replace(statsInsertion, ""),
      code,
      "TABLE_PLAN_BODY_BYTES_UNCHANGED",
    );
    return observed;
  }
  return result;
}

before(async () => {
  const bridgeSource = await readFile(resolve(root, bridgeFile), "utf8");
  bridgeSourceSha = hash(bridgeSource);
  assert.equal(bridgePins.has(bridgeSourceSha), true, "DENSE_COST_FROZEN_SOURCE_REQUIRED");
  instrumentStats(bridgeSource);
  assert.equal(
    hash(await readFile(resolve(root, "public/trace-pdfjs/6.3.289/pdf.mjs"))),
    "495588717f62303a839e91a5343deebf1b41f52e2f9f6361e73dee6ea6a4355e",
  );
  for (const kind of cases) {
    assert.match(hashes[kind], /^[a-f0-9]{64}$/);
    assert.equal(
      hash(
        await readFile(resolve(root, pdfPrefix.slice(1), singleFillTableFillFixture().filename)),
      ),
      hashes[kind],
    );
  }
  zodPrefix = await viteZodPrefix(root);
  cache = await mkdtemp(resolve(tmpdir(), "single-fill-dense-cost-"));
  // A single read-only statistics seam; baseline PDF.js page never requests TRACE.
  server = await createServer({
    root,
    configFile: false,
    envDir: false,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    plugins: [
      {
        name: "dense-marker-visits-read-only",
        enforce: "pre",
        transform(code, id) {
          if (id.split("?")[0] !== resolve(root, bridgeFile)) return;
          return { code: instrumentStats(code), map: null };
        },
      },
    ],
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, hmr: false },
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

// A baseline page cannot request TRACE at all. It closes before a distinct
// product page installs its FontFace owner and loads its own PDF.js document.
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
          body: '<!doctype html><html dir="ltr"><title>Public dense marker cost diagnostic</title></html>',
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
        let planCost = null;
        globalThis.__PUBLIC_TABLE_PLAN_COST__ = (
          rows,
          eligible,
          width,
          height,
          excludedCount,
          groupCount,
          groupMembers,
        ) => {
          need(planCost === null && width === 750 && height === 1050, "TABLE_SINGLE_PLAN_INPUT");
          need(
            [excludedCount, groupCount, groupMembers].every(
              (n) => Number.isSafeInteger(n) && n >= 0 && n <= rows.length,
            ),
            "TABLE_FIXED_LOOP_BOUND_PREMISES",
          );
          // Independent Set oracle over authenticated inputs; never uses measured visits.
          const tile = (pixel) =>
            Math.floor(Math.floor(pixel / width) / 16) * Math.ceil(width / 16) +
            Math.floor((pixel % width) / 16);
          const buckets = new Map();
          const sets = rows.map((row, index) => {
            need(row.id === index, "TABLE_TRUSTED_SOURCE_ORDER");
            const channels = [row.support, row.opaqueOverwritePixels, row.fullyClearedPixels];
            const tiles = new Set();
            for (const list of channels)
              for (const pixel of list) {
                need(
                  Number.isSafeInteger(pixel) && pixel >= 0 && pixel < width * height,
                  "TABLE_FINITE_INPUT_PIXEL",
                );
                tiles.add(tile(pixel));
              }
            for (const key of tiles) {
              if (!buckets.has(key)) buckets.set(key, new Set());
              buckets.get(key).add(index);
            }
            return channels.map((list) => new Set(list));
          });
          const exactBound = (a, b) => {
            if (!a || !b) return 0;
            const k = Math.min(a, b),
              L = Math.max(a, b);
            return L <= k * 8 ? 2 + k + L : 2 + k * (1 + Math.ceil(Math.log2(L + 1)));
          };
          const intersects = (front, set) => front.some((pixel) => set.has(pixel));
          const buildBound =
            4 * rows.length +
            rows.reduce(
              (n, row) =>
                n +
                row.support.length +
                row.opaqueOverwritePixels.length +
                row.fullyClearedPixels.length,
              0,
            );
          let queryBound = 0,
            overlapBound = 0,
            eligibleCount = 0,
            possibleProofs = 0;
          for (let id = 0; id < rows.length; id++) {
            if (!eligible[id]) continue;
            eligibleCount++;
            const front = rows[id].support,
              tiles = new Set(front.map(tile)),
              candidates = new Set();
            queryBound += 1 + front.length;
            for (const key of tiles) {
              const ids = buckets.get(key) ?? new Set();
              queryBound += ids.size;
              for (const other of ids) candidates.add(other);
            }
            queryBound += candidates.size; // caller's charged callback for each distinct candidate
            let valid = true,
              rear = -1;
            for (const other of candidates) {
              if (other === id) continue;
              for (const set of sets[other]) overlapBound += exactBound(front.length, set.size);
              if (intersects(front, sets[other][1]) || intersects(front, sets[other][2]))
                valid = false;
              if (intersects(front, sets[other][0])) {
                if (other <= id || !eligible[other] || rear !== -1) valid = false;
                rear = other;
              }
            }
            if (valid && rear >= 0) possibleProofs++;
          }
          need(possibleProofs === 0, "TABLE_INPUT_HAS_NO_NEW_WITNESS_WORK");
          const eligibilityBound =
            64 * rows.length + rows.reduce((n, row) => n + row.support.length, 0);
          planCost = {
            buildBound,
            queryBound,
            overlapBound,
            eligibilityBound,
            eligibleCount,
            possibleProofs,
            addedVisitUpper: buildBound + queryBound + overlapBound + eligibilityBound,
          };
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
            need(markers.length === 1, "EXACT_ORIGINAL_MARKER");
            pixels.assertCurrentSourceFonts();
            inspection = pixels.inspectMarker(markers[0].paintId, [tile]);
            pixels.assertCurrentSourceFonts();
            result.inspection = {
              status: inspection.status,
              reason: inspection.status === "verified" ? null : inspection.reason,
            };
            result.markerVisitsAfterInspection = pixels.stats.diagnosticMarkerVisits;
            result.planCost = planCost;
            result.assessmentsUnchanged = before === JSON.stringify(pixels.assessments);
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
    return report;
  } finally {
    await context.close();
  }
}

test(
  "table backdrop preserves old native frames and exact glyph result",
  { timeout: 180000 },
  async (t) => {
    const spec = singleFillTableFillFixture();
    const original = await readCase(spec, false);
    const actual = await readCase(spec, true);
    assert.equal(original.frames.length, 1);
    assert.equal(actual.frames.length, 2);
    const originalBytes = Buffer.from(original.frames[0].rgba, "base64");
    for (const frame of actual.frames)
      assert.ok(Buffer.from(frame.rgba, "base64").equals(originalBytes), "DENSE_FULL_RGBA_EXACT");
    assert.equal(actual.finalFrameVerified, true);
    assert.equal(actual.assessmentsUnchanged, true);
    assert.equal(actual.rows.length, spec.glyphs.length);
    const { diagnosticMarkerVisits: markerVisits, ...originalPixelStats } = actual.pixelStats;
    // Frozen from OLD31ad baseline before B1-R correction native execution.
    assert.equal(
      original.frames[0].sha256,
      "84324b59b5ec363c7f0792a5f0ccb4750db9e2b0ef6c7455f7e40a40cbee7572",
      "TABLE_OLD_NATIVE_RGBA",
    );
    assert.deepEqual(
      originalPixelStats,
      {
        readBytes: 556534340,
        peakBytes: 134217728,
        accounting: "observer-working-buffers-reserved-pool",
        regionRetainedBytes: 422392,
      },
      "TABLE_OLD_READ_AND_PEAK_STATS",
    );
    assert.deepEqual(
      actual.regionStats,
      {
        retainedBytes: 648001,
        peakBytes: 5866593,
        queries: 0,
        visits: 0,
        accounting: "observer-working-buffers",
      },
      "TABLE_OLD_REGION_STATS",
    );
    assert.equal(
      hash(JSON.stringify(actual.rows)),
      "9c0223a56782ac67556c21dbc1a428f65c037b383337b4416e208014b5d9f595",
      "TABLE_OLD_ROWS_DIGEST",
    );
    for (const row of actual.rows) {
      assert.equal(row.verified, true);
      assert.equal(row.disturbedAt, null);
      assert.equal(row.clipLoss, 0);
      assert.equal(row.occludedSameColor, 0);
      assert.equal(row.boundaryContact, false);
      assert.equal(row.composedText, false);
      assert.equal(row.glyphGroupContribution, false);
    }
    assert.deepEqual(
      actual.inspection,
      { status: "verified", reason: null },
      "DENSE_SINGLE_FILL_SELECTION_COST_RED",
    );
    assert.deepEqual(actual.cleanup, {
      retainedBytes: 0,
      inspectionRevoked: true,
      canvasReleased: true,
      contextsRestored: true,
    });
    for (const visits of [markerVisits, actual.markerVisitsAfterInspection]) {
      assert.equal(Number.isSafeInteger(visits), true, "DENSE_MARKER_VISITS_FINITE_INTEGER");
      assert.ok(visits > 0 && visits < 8_000_000, "DENSE_MARKER_VISITS_WITHIN_EXISTING_CAP");
    }
    assert.ok(actual.markerVisitsAfterInspection >= markerVisits, "DENSE_MARKER_VISITS_MONOTONE");
    if (bridgeSourceSha !== "31ad767b55872c3f9a2dae690f3dffa02d03d1aa3e740ef8f65509e7c74cd090") {
      assert.ok(
        actual.planCost && actual.planCost.possibleProofs === 0,
        "TABLE_COST_INPUT_OBSERVED",
      );
      const bound = 1021227 + actual.planCost.addedVisitUpper; // frozen old native work + input-only planning ceiling
      assert.ok(bound < 8_000_000, "TABLE_INPUT_BOUND_FITS_ORIGINAL_CAP");
      assert.ok(actual.markerVisitsAfterInspection <= bound, "TABLE_INPUT_DERIVED_VISIT_CEILING");
    }
    t.diagnostic(
      "PUBLIC_SINGLE_FILL_TABLE_FILL=" +
        JSON.stringify({
          glyphs: actual.rows.length,
          originalRGBA: original.frames[0].sha256,
          productRGBA: actual.frames.map((f) => f.sha256),
          bridgeSourceSha256: bridgeSourceSha,
          planCost: actual.planCost,
          markerVisitsBeforeInspection: markerVisits,
          markerVisitsAfterInspection: actual.markerVisitsAfterInspection,
          markerVisitsInspectionDelta: actual.markerVisitsAfterInspection - markerVisits,
          pixelStats: originalPixelStats,
          regionStats: actual.regionStats,
          inspection: actual.inspection,
          rows: actual.rows,
          cleanup: actual.cleanup,
        }),
    );
  },
);
