// Public source PDF -> pinned native replay -> two-pass pixel bridge.
// The observer only copies existing before/after native tile reads. It never
// registers proof, changes source/paint pixels, or supplies an assessment.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
const hashes = {
  control: "740652d0e9c26e27345e33a7fadb286ce9ee434db5f0f3ee20c25d2baecc2bfd",
  overlap: "2b3e58fad08641f31103b74175225011843fd83fa87b61de4821a09ea754ab9c",
};
const nativeTileObserver = {
  name: "public-text-overwrite-native-tiles",
  enforce: "pre",
  transform(source, id) {
    if (id.split("?")[0] !== resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts"))
      return;
    const anchor = "              sparse!.push({";
    assert.equal(source.split(anchor).length, 2, "native second-pass tile observer anchor changed");
    return {
      code: source.replace(
        anchor,
        `
              globalThis.__PUBLIC_TEXT_NATIVE_TILES__?.push({
                source: { ...pending.paint.source },
                support: Array.from(ink.support),
                clipped: Array.from(ink.clipped),
                opaque: Array.from(ink.opaqueOverwritePixels),
                tiles: pending.tiles.map(tile => ({
                  x: tile.x, y: tile.y, width: tile.width, height: tile.height,
                  beforeRGBA: Array.from(tile.beforeRGBA),
                  afterRGBA: Array.from(tile.afterRGBA),
                })),
              });
${anchor}`,
      ),
      map: null,
    };
  },
};
let server, browser, origin, cache;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/public-text-overwrite-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    plugins: [nativeTileObserver],
    optimizeDeps: { noDiscovery: true },
    server: { host: "127.0.0.1", port: 0 },
    logLevel: "error",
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

for (const kind of ["control", "overlap"]) {
  test(`native same-color text overwrite: ${kind}`, async () => {
    const page = await browser.newPage();
    const external = [],
      errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(origin).origin) {
        external.push(url.origin);
        return route.abort();
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public native text overwrite</title>",
        });
      return route.continue();
    });
    try {
      await page.goto(origin);
      const value = await page.evaluate(async (kind) => {
        const { createTwoPassPixelBridge } =
          await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts");
        const { createPinnedPageReplay } =
          await import("/lib/trace/record-extract/pinned-page-replay.ts");
        const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
        const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
        const assets = "/trace-pdfjs/6.3.289/";
        const pdfjs = await import(assets + "pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
        const response = await fetch(
          `/tests/fixtures/record-extract/pdf/synthetic-text-overwrite-${kind}.pdf`,
        );
        if (!response.ok) throw Error("PUBLIC_TEXT_OVERWRITE_FIXTURE_MISSING");
        const bytes = await response.arrayBuffer();
        const sha256 = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
          .map((byte) => byte.toString(16).padStart(2, "0"))
          .join("");
        const loading = pdfjs.getDocument({
          data: new Uint8Array(bytes),
          fontExtraProperties: true,
          isEvalSupported: false,
          verbosity: 0,
          cMapUrl: assets + "cmaps/",
          cMapPacked: true,
          standardFontDataUrl: assets + "standard_fonts/",
          wasmUrl: assets + "wasm/",
        });
        const bridge = createTwoPassPixelBridge(document);
        const signal = new AbortController().signal;
        const canvases = [],
          contexts = [],
          packets = [];
        globalThis.__PUBLIC_TEXT_NATIVE_TILES__ = packets;
        let result,
          renders = 0;
        try {
          const pdf = await loading.promise;
          if (pdf.numPages !== 1) throw Error("PUBLIC_TEXT_OVERWRITE_EXPECTS_ONE_PAGE");
          const pdfPage = await pdf.getPage(1);
          const raw = await pdfPage.getOperatorList();
          const source = snapshotPdfOperators(raw, pdfjs.OPS.constructPath);
          const viewport = pdfPage.getViewport({ scale: 1 });
          const sourceGlyphs = [],
            refs = new Set();
          let fontRef;
          source.fnArray.forEach((op, operatorOrder) => {
            if (op === pdfjs.OPS.setFont) {
              fontRef = source.argsArray[operatorOrder][0];
              refs.add(fontRef);
            }
            if (op === pdfjs.OPS.showText) {
              const glyphs = source.argsArray[operatorOrder][0];
              if (glyphs.length !== 1 || typeof glyphs[0] !== "object")
                throw Error("EXPECTED_SINGLE_SOURCE_GLYPH");
              sourceGlyphs.push({
                operatorOrder,
                glyphOrdinal: 0,
                fontRef,
                unicode: glyphs[0].unicode,
                fontChar: glyphs[0].fontChar,
              });
            }
          });
          await Promise.all(
            [...refs].map((id) => new Promise((done) => pdfPage.commonObjs.get(id, done))),
          );
          const replay = createPinnedPageReplay({
            page: pdfPage,
            source,
            OPS: pdfjs.OPS,
            viewport,
            signal,
          });
          const output = await bridge.observePage({
            supportedPaints: "fill-and-stroke",
            supportedClips: "rectangular-end-path",
            supportedGeometry: "source-paths",
            operators: source,
            viewport,
            OPS: pdfjs.OPS,
            signal,
            resolveFont: (id) => pdfPage.commonObjs.get(id),
            render({ canvas, context, operationsFilter }) {
              renders++;
              canvases.push(canvas);
              contexts.push(context);
              return replay.render({ canvas, context, operationsFilter });
            },
            getTextPaints() {
              return (
                collectPageStructure(
                  source,
                  {
                    page: 1,
                    width: viewport.width,
                    height: viewport.height,
                    transform: viewport.transform,
                  },
                  pdfjs.OPS,
                  replay.getRecordedBBoxes(),
                ).textPaints ?? []
              );
            },
          });
          result = JSON.parse(
            JSON.stringify({
              width: viewport.width,
              height: viewport.height,
              sourceGlyphs,
              glyphs: output.glyphs,
              assessments: output.pixels.assessments,
              passes: output.pixels.passes,
              finalFrameVerified: output.pixels.finalFrameVerified,
              paintCount: output.pixels.paintCount,
            }),
          );
        } finally {
          bridge.dispose();
          await loading.destroy();
          delete globalThis.__PUBLIC_TEXT_NATIVE_TILES__;
        }
        return {
          ...result,
          sha256,
          packets,
          renders,
          released: canvases.every((canvas) => canvas.width === 0 && canvas.height === 0),
          restored: contexts.every((ctx) =>
            ["fillText", "strokeText", "clip", "save", "restore"].every(
              (key) => !Object.hasOwn(ctx, key),
            ),
          ),
        };
      }, kind);
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
      assert.equal(value.sha256, hashes[kind]);
      assert.deepEqual([value.width, value.height], [240, 120]);
      assert.equal(value.renders, 2);
      assert.equal(value.passes, 2);
      assert.equal(value.finalFrameVerified, true);
      assert.equal(value.released, true);
      assert.equal(value.restored, true);
      assert.equal(value.paintCount, 2);
      assert.equal(value.sourceGlyphs.length, 2);
      assert.equal(value.glyphs.length, 2);
      assert.equal(value.assessments.length, 2);
      assert.equal(value.packets.length, 2, "must observe both real second-pass native calls");
      assert.notEqual(value.sourceGlyphs[0].operatorOrder, value.sourceGlyphs[1].operatorOrder);
      assert.equal(value.sourceGlyphs[0].fontRef, value.sourceGlyphs[1].fontRef);
      assert.equal(value.sourceGlyphs[0].fontChar, value.sourceGlyphs[1].fontChar);
      for (let i = 0; i < 2; i++) {
        const source = value.sourceGlyphs[i],
          glyph = value.glyphs[i],
          row = value.assessments[i];
        assert.equal(source.unicode, "가");
        assert.equal(glyph.unicode, source.unicode);
        assert.equal(glyph.fontRef, source.fontRef);
        assert.equal(glyph.fontChar, source.fontChar);
        assert.equal(glyph.operatorOrder, source.operatorOrder);
        assert.equal(glyph.glyphOrdinal, 0);
        assert.equal(glyph.paints.length, 1);
        assert.equal(glyph.paints[0].kind, "fill");
        assert.deepEqual(row.source, {
          paintId: i,
          operatorOrder: source.operatorOrder,
          glyphOrdinal: 0,
          callOrdinal: glyph.paints[0].callOrdinal,
          kind: "text-fill",
        });
        assert.equal(row.paintId, i);
        assert.deepEqual(value.packets[i].source, row.source);
        assert.equal(row.clipLoss, 0);
        assert.equal(row.boundaryContact, false);
        assert.deepEqual(value.packets[i].support, value.packets[i].clipped);
        assert.ok(
          value.packets[i].opaque.length >= 16,
          "actual glyph must have a substantial opaque core",
        );
      }
      const rgba = (packet, pixel, channel) => {
        const x = pixel % value.width,
          y = Math.floor(pixel / value.width);
        const tiles = packet.tiles.filter(
          (t) => x >= t.x && x < t.x + t.width && y >= t.y && y < t.y + t.height,
        );
        assert.equal(tiles.length, 1, "every sampled opaque pixel needs exactly one native tile");
        const tile = tiles[0],
          at = ((y - tile.y) * tile.width + x - tile.x) * 4;
        return tile[channel].slice(at, at + 4);
      };
      const [first, second] = value.packets;
      for (const pixel of first.opaque) {
        assert.deepEqual(rgba(first, pixel, "beforeRGBA"), [255, 255, 255, 255]);
        assert.deepEqual(rgba(first, pixel, "afterRGBA"), [0, 0, 0, 255]);
      }
      if (kind === "control") {
        const initial = new Set(first.support);
        assert.equal(second.support.filter((p) => initial.has(p)).length, 0);
      } else {
        assert.deepEqual(
          second.support,
          first.support,
          "the two source glyphs must cover identical native pixels",
        );
        assert.deepEqual(second.opaque, first.opaque);
      }
      for (const pixel of second.opaque) {
        assert.deepEqual(
          rgba(second, pixel, "beforeRGBA"),
          kind === "control" ? [255, 255, 255, 255] : [0, 0, 0, 255],
        );
        assert.deepEqual(rgba(second, pixel, "afterRGBA"), [0, 0, 0, 255]);
      }
      // All source/native prerequisites above precede the behavior verdict.
      if (kind === "control")
        for (const row of value.assessments) {
          assert.equal(row.verified, true);
          assert.equal(row.occludedSameColor, 0);
          assert.equal(row.disturbedAt, null);
        }
      else {
        assert.equal(
          value.assessments[1].verified,
          false,
          "identical opaque text B must not remain verified after overwriting A",
        );
        assert.ok(
          value.assessments[1].occludedSameColor > 0,
          "native unchanged black core must register same-color occlusion",
        );
      }
    } finally {
      await page.close();
    }
  });
}
