// Public frozen source only. Untransformed product RED; no diagnostic plugin.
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

const root = fileURLToPath(new URL("../../", import.meta.url));
const assets = "/trace-pdfjs/6.3.289/";
const pdfPrefix = "/tests/fixtures/record-extract/pdf/";
const cases = ["apart", "partial", "covered", "edge-earlier-nontext", "edge-later-cover", "edge"];
const hashes = { ...SINGLE_FILL_SHA256, ...SINGLE_FILL_EDGE_SHA256 };
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
let server, browser, cache, origin, zodPrefix;

before(async () => {
  assert.equal(
    hash(await readFile(resolve(root, "public/trace-pdfjs/6.3.289/pdf.mjs"))),
    "495588717f62303a839e91a5343deebf1b41f52e2f9f6361e73dee6ea6a4355e",
  );
  for (const kind of cases) {
    assert.match(hashes[kind], /^[a-f0-9]{64}$/);
    assert.equal(
      hash(await readFile(resolve(root, pdfPrefix.slice(1), singleFillFixture(kind).filename))),
      hashes[kind],
    );
  }
  zodPrefix = await viteZodPrefix(root);
  cache = await mkdtemp(resolve(tmpdir(), "single-fill-edge-red-"));
  // No plugins or source replacements; ordinary Vite TS serving only.
  server = await createServer({
    root,
    configFile: false,
    envDir: false,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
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
          body: '<!doctype html><html dir="ltr"><title>Public untransformed edge RED</title></html>',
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
                "EXACT_TWO_PUBLIC_H_SOURCE",
              );
              return [{ order, fontChar: glyphs[0].fontChar }];
            });
            need(sourceGlyphs.length === 2, "EXACT_SOURCE_GLYPH_COUNT");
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

// Six sequential top-level cases make five controls and one behavior RED count
// separately, without an extra failing parent aggregate in Node's totals.
for (const kind of cases)
  test(`untransformed singleton edge: ${kind}`, { timeout: 50000 }, async (t) => {
    const spec = singleFillFixture(kind);
    const original = await readCase(spec, false); // TRACE requests denied in this completed page.
    const actual = await readCase(spec, true);
    assert.equal(original.frames.length, 1);
    assert.equal(actual.frames.length, 2);
    const originalBytes = Buffer.from(original.frames[0].rgba, "base64");
    assert.equal(originalBytes.length, 750 * 1050 * 4);
    for (const frame of actual.frames) {
      const bytes = Buffer.from(frame.rgba, "base64");
      assert.equal(frame.length, originalBytes.length);
      assert.ok(bytes.equals(originalBytes), "FULL_ORIGINAL_RGBA_EXACT");
      assert.equal(frame.sha256, original.frames[0].sha256);
    }
    assert.equal(actual.finalFrameVerified, true);
    assert.equal(actual.assessmentsUnchanged, true);
    assert.deepEqual(actual.cleanup, {
      retainedBytes: 0,
      inspectionRevoked: true,
      canvasReleased: true,
      contextsRestored: true,
    });
    const [front, rear] = actual.rows;
    assert.equal(actual.rows.length, 2);
    for (const row of actual.rows) {
      assert.equal(row.clipLoss, 0);
      assert.equal(row.boundaryContact, false);
      assert.equal(row.composedText, false);
      assert.equal(row.glyphGroupContribution, false);
    }
    const compact = actual.rows.map(({ paintId, verified, disturbedAt, occludedSameColor }) => ({
      paintId,
      verified,
      disturbedAt,
      occludedSameColor,
    }));
    const first = kind === "edge-earlier-nontext" ? 8 : 7;
    assert.deepEqual(
      compact,
      [
        {
          paintId: first,
          verified: kind === "apart",
          disturbedAt: kind === "apart" ? null : first + 1,
          occludedSameColor: 0,
        },
        {
          paintId: first + 1,
          verified: !["partial", "covered"].includes(kind),
          disturbedAt: kind === "covered" ? 9 : null,
          occludedSameColor: ["partial", "covered"].includes(kind) ? 20 : 0,
        },
      ],
      "FROZEN_SPARSE_ROWS_AND_GLYPH_FLAGS",
    );
    t.diagnostic(
      "PUBLIC_UNTRANSFORMED_SINGLE_FILL=" +
        JSON.stringify({
          kind,
          originalRGBA: original.frames[0].sha256,
          productRGBA: actual.frames.map((f) => f.sha256),
          finalFrameVerified: actual.finalFrameVerified,
          rows: actual.rows,
          inspection: actual.inspection,
          cleanup: actual.cleanup,
        }),
    );
    if (kind === "edge") {
      assert.equal(front.verified, false);
      assert.equal(front.disturbedAt, rear.paintId);
      assert.equal(front.occludedSameColor, 0);
      assert.equal(rear.verified, true);
      assert.equal(rear.occludedSameColor, 0);
      // Intentional behavior RED, after all independent source/native invariants.
      assert.equal(actual.inspection.status, "verified", "SINGLETON_EDGE_CONTRIBUTION_RED");
    } else
      assert.deepEqual(
        actual.inspection,
        kind === "apart"
          ? { status: "verified", reason: null }
          : { status: "refuse", reason: "glyph-contribution-not-verified" },
      );
  });
