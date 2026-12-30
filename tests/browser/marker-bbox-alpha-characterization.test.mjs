// Independent PDF.js rendering of public synthetic PDFs only. No product imports.
// Run only in the coordinator's permitted local Chromium environment.
// Equal pixels and recorded bboxes characterize inputs, not product acceptance.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { createHash } from "node:crypto";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import nativeReference from "../fixtures/record-extract/marker-native-bbox-reference.json" with { type: "json" };

const root = fileURLToPath(new URL("../../", import.meta.url));
const assets = "/trace-pdfjs/6.3.289/";
const pdfPrefix = "/tests/fixtures/record-extract/pdf/";
const hashes = Object.freeze({
  grouped: "4ba21029ca3ed961ec34e2335da4b1409eae812175cfb03828d63a298881bff1",
  split: "a64266e88d1f7cf574c971b37d854f63c5d2454e1a97538d235b82319db4328b",
  tj: "698ee00190dc4c9ad58e0da3d8140a9f8c548c4b895032b49855cfca6821d879",
  "glyph-only": "7d4797514b957939696fad416e4257bcaf9a9da5b80998c26d1a2662266a90f7",
  "marker-only": "60521cdbbebd2233ae10cf8379e6eb53f336edcfb2ede763151043da766dc7b5",
});
const filename = (kind) => `synthetic-marker-bbox-pair-${kind}.pdf`;
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const pdfPaths = new Set(Object.keys(hashes).map((kind) => pdfPrefix + filename(kind)));
let server, browser, cache, origin;

before(async () => {
  for (const [kind, reference] of Object.entries(nativeReference.variants))
    assert.equal(reference.pdfSha256, hashes[kind], "ORIGINAL_REFERENCE_INPUT");
  assert.equal(
    nativeReference.pdfjsSha256,
    "495588717f62303a839e91a5343deebf1b41f52e2f9f6361e73dee6ea6a4355e",
  );
  for (const [kind, expected] of Object.entries(hashes))
    assert.equal(
      sha(await readFile(resolve(root, "tests/fixtures/record-extract/pdf", filename(kind)))),
      expected,
      "FROZEN_PUBLIC_PDF_SHA: " + kind,
    );
  assert.equal(
    sha(await readFile(resolve(root, "public/trace-pdfjs/6.3.289/pdf.mjs"))),
    "495588717f62303a839e91a5343deebf1b41f52e2f9f6361e73dee6ea6a4355e",
    "PINNED_INDEPENDENT_RENDERER",
  );
  cache = await mkdtemp(resolve(tmpdir(), "p8-marker-bbox-alpha-"));
  server = await createServer({
    configFile: false,
    envDir: false,
    root,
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

test("public operator-bbox pair preserves page RGBA and has no glyph alpha in the target or marker", async (t) => {
  const context = await browser.newContext({ serviceWorkers: "block" });
  try {
    const page = await context.newPage(),
      denied = [],
      pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.route("**/*", (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (request.method() !== "GET" || url.origin !== new URL(origin).origin) {
        denied.push(url.origin + url.pathname);
        return route.abort();
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public independent bbox alpha characterization</title>",
        });
      if (!url.search && (pdfPaths.has(url.pathname) || url.pathname.startsWith(assets)))
        return route.continue();
      denied.push(url.pathname);
      return route.abort();
    });
    await page.goto(origin);
    const report = await page.evaluate(
      async ({ hashes, assets, pdfPrefix }) => {
        const pdfjs = await import(assets + "pdf.mjs");
        if (pdfjs.version !== "6.3.289") throw Error("INDEPENDENT_PDFJS_VERSION");
        pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
        const hex = (buffer) =>
          [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
        const require = (value, code) => {
          if (!value) throw Error(code);
        };
        const target = [180, 509.25, 390, 556.5],
          envelope = [179, 508, 391, 558];
        const intersectsPixel = (x, y, rect) =>
          x < rect[2] && x + 1 > rect[0] && y < rect[3] && y + 1 > rect[1];
        const visibleGlyphs = (args) =>
          (args?.[0] ?? []).filter(
            (item) =>
              item &&
              typeof item === "object" &&
              typeof item.unicode === "string" &&
              /\S/u.test(item.unicode),
          );
        async function render(kind, number, transparent) {
          const response = await fetch(pdfPrefix + `synthetic-marker-bbox-pair-${kind}.pdf`);
          require(response.ok, "FROZEN_PUBLIC_PDF_REQUIRED");
          const bytes = await response.arrayBuffer();
          require(hex(await crypto.subtle.digest("SHA-256", bytes)) ===
            hashes[kind], "SERVED_PUBLIC_PDF_SHA");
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
          try {
            const pdf = await loading.promise;
            require(pdf.numPages === (kind === "marker-only" ? 1 : 3), "PUBLIC_PAGE_COUNT");
            const pdfPage = await pdf.getPage(number),
              viewport = pdfPage.getViewport({ scale: 1 });
            require(viewport.width === 750 && viewport.height === 1050, "FIXED_ALPHA_GRID");
            const ops = await pdfPage.getOperatorList(),
              meaningful = [];
            for (let order = 0; order < ops.fnArray.length; order++)
              if (ops.fnArray[order] === pdfjs.OPS.showText) {
                const glyphs = visibleGlyphs(ops.argsArray[order]);
                if (glyphs.length) meaningful.push({ order, glyphs });
              }
            let probe = [];
            if (kind !== "marker-only") {
              let combined = "";
              for (let index = meaningful.length - 1; index >= 0 && combined.length < 2; index--) {
                const entry = meaningful[index];
                probe.unshift(entry);
                combined =
                  entry.glyphs
                    .map((glyph) => glyph.unicode)
                    .join("")
                    .replace(/\s/gu, "") + combined;
              }
              require(combined === "12", "LAST_PUBLIC_PROBE_GLYPHS");
              require(probe
                .flatMap((entry) => entry.glyphs)
                .every((glyph) => glyph.width === 500), "PUBLIC_SOURCE_FONT_WIDTH_500");
            }
            if (kind === "glyph-only")
              require(meaningful
                .flatMap((entry) => entry.glyphs)
                .map((glyph) => glyph.unicode)
                .join("")
                .replace(/\s/gu, "") === "12", "GLYPH_ONLY_SOURCE_UNICODE");
            const canvas = document.createElement("canvas");
            canvas.width = 750;
            canvas.height = 1050;
            const ctx = canvas.getContext("2d", { alpha: true, willReadFrequently: true });
            require(ctx, "INDEPENDENT_CANVAS_REQUIRED");
            let task,
              settled = false;
            try {
              task = pdfPage.render({
                canvas,
                canvasContext: ctx,
                viewport,
                recordOperations: true,
                background: transparent ? "rgba(0,0,0,0)" : "rgb(255,255,255)",
              });
              await task.promise;
              settled = true;
              const rgba = new Uint8Array(ctx.getImageData(0, 0, 750, 1050).data);
              const boxes = pdfPage.recordedBBoxes;
              require(boxes, "RECORDED_OPERATION_BOXES_REQUIRED");
              const recorded = probe.map(({ order }) => {
                require(!boxes.isEmpty(order), "MEANINGFUL_PROBE_BBOX_REQUIRED");
                const bbox = [
                  boxes.minX(order),
                  boxes.minY(order),
                  boxes.maxX(order),
                  boxes.maxY(order),
                ];
                require(bbox.every(Number.isFinite), "FINITE_RECORDED_BBOX_REQUIRED");
                return bbox;
              });
              return {
                rgba,
                recorded,
                meaningfulProbeOps: probe.length,
                sourceGlyphCount: probe.reduce((sum, entry) => sum + entry.glyphs.length, 0),
                rgbaSha256: hex(await crypto.subtle.digest("SHA-256", rgba)),
              };
            } finally {
              if (task && !settled) {
                task.cancel();
                await task.promise.catch(() => {});
              }
              canvas.width = 0;
              canvas.height = 0;
              pdfPage.cleanup();
            }
          } finally {
            await loading.destroy();
          }
        }
        const frames = {};
        for (const kind of ["grouped", "split", "tj"]) frames[kind] = await render(kind, 2, false);
        const difference = (left, right) => {
          require(left.length === right.length &&
            left.length === 750 * 1050 * 4, "FULL_RGBA_LENGTH");
          let changedBytes = 0;
          for (let index = 0; index < left.length; index++)
            if (left[index] !== right[index]) changedBytes++;
          return changedBytes;
        };
        const splitDifference = difference(frames.grouped.rgba, frames.split.rgba);
        const tjDifference = difference(frames.grouped.rgba, frames.tj.rgba);
        const glyph = await render("glyph-only", 2, true),
          marker = await render("marker-only", 1, true);
        let glyphAlphaPixels = 0,
          markerAlphaPixels = 0,
          targetAlphaPixels = 0,
          envelopeAlphaPixels = 0,
          glyphMarkerContact = 0;
        for (let y = 0; y < 1050; y++)
          for (let x = 0; x < 750; x++) {
            const at = (y * 750 + x) * 4 + 3;
            const hasGlyph = glyph.rgba[at] > 0,
              hasMarker = marker.rgba[at] > 0;
            if (hasMarker) markerAlphaPixels++;
            if (!hasGlyph) continue;
            glyphAlphaPixels++;
            if (intersectsPixel(x, y, target)) targetAlphaPixels++;
            if (intersectsPixel(x, y, envelope)) envelopeAlphaPixels++;
            if (hasMarker) glyphMarkerContact++;
          }
        return {
          splitDifference,
          tjDifference,
          glyphAlphaPixels,
          markerAlphaPixels,
          targetAlphaPixels,
          envelopeAlphaPixels,
          glyphMarkerContact,
          glyphSourceCount: glyph.sourceGlyphCount,
          characterization: ["grouped", "split", "tj"].map((kind) => ({
            meaningfulProbeOps: frames[kind].meaningfulProbeOps,
            recordedBBoxes: frames[kind].recorded,
          })),
          rgbaSha256: ["grouped", "split", "tj"].map((kind) => frames[kind].rgbaSha256),
        };
      },
      { hashes, assets, pdfPrefix },
    );
    assert.deepEqual(denied, [], "ONLY_FIVE_PUBLIC_PDFS_AND_PINNED_PDFJS_ASSETS");
    assert.deepEqual(pageErrors, []);
    assert.equal(report.splitDifference, 0, "grouped and split full page RGBA");
    assert.equal(report.tjDifference, 0, "grouped and TJ full page RGBA");
    assert.equal(new Set(report.rgbaSha256).size, 1);
    assert.ok(report.glyphAlphaPixels > 0, "non-vacuous independent glyph alpha");
    assert.ok(report.markerAlphaPixels > 0, "non-vacuous independent marker alpha");
    assert.equal(report.glyphSourceCount, 2);
    assert.equal(report.targetAlphaPixels, 0);
    assert.equal(report.envelopeAlphaPixels, 0);
    assert.equal(report.glyphMarkerContact, 0);
    // Freeze the original native renderer's evidence, not the TRACE reader's
    // output. In split, the FIRST recorded box spans the gap; layouts differ.
    assert.deepEqual(
      report.characterization.map((row) => row.recordedBBoxes),
      ["grouped", "split", "tj"].map((kind) => nativeReference.variants[kind].recordedBBoxes),
      "INDEPENDENT_ORIGINAL_NATIVE_BBOX_REFERENCE",
    );
    // The original target is normalized xyxy [.24,.485,.52,.53]. Each
    // variant has at least one source operator box intruding into that tile,
    // although the independent glyph alpha above has no pixels there.
    for (const row of report.characterization)
      assert.ok(
        row.recordedBBoxes.some(([l, t, r, b]) => l < 0.52 && r > 0.24 && t < 0.53 && b > 0.485),
        "SOURCE_OPERATOR_BBOX_INTRUSION_WITHOUT_ALPHA",
      );
    // Equal boxes remain allowed. This is not a grouped/split causal contrast,
    // proof of source ownership, or permission to change product guards.
    t.diagnostic(
      "PUBLIC_BBOX_OPERATOR_CHARACTERIZATION=" + JSON.stringify(report.characterization),
    );
  } finally {
    await context.close();
  }
});
