// Public synthetic fixture only. No private or live data.
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import fs from "node:fs/promises";
import { resolve } from "node:path";
test("P8 source-bound glyph native support is exact; metric enclosure counterexamples remain visible", async () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  await fs.mkdir(resolve(root, "work/p8-review"), { recursive: true });
  const cache = await fs.mkdtemp(resolve(root, "work/glyph-raster-cache-"));
  let server, browser;
  try {
    server = await createServer({
      configFile: false,
      root,
      cacheDir: cache,
      optimizeDeps: { noDiscovery: true },
      server: { host: "127.0.0.1", port: 0 },
      logLevel: "silent",
    });
    await server.listen();
    const origin = new URL(server.resolvedUrls.local[0]).origin;
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    let external = 0;
    await page.route("**/*", (r) => {
      const u = new URL(r.request().url());
      if (u.origin !== origin) {
        external++;
        return r.abort();
      }
      if (u.pathname === "/")
        return r.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public font raster gate</title>",
        });
      return r.continue();
    });
    await page.goto(origin);
    const result = await page.evaluate(async () => {
      const { pixelSpan } = await import("/lib/trace/record-extract/ink-region.ts");
      const { createGlyphCandidateDocument } =
        await import("/lib/trace/record-extract/glyph-ink-observer.ts");
      const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
      const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
      const P = await import("/lib/trace/record-extract/page-support.ts");
      const observer = createGlyphCandidateDocument(document);
      const supportOwner = P.createPageSupportOwner(document);
      const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs");
      const assets = "/trace-pdfjs/6.3.289/";
      pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
      const bytes = new Uint8Array(
        await (
          await fetch("/tests/fixtures/record-extract/pdf/synthetic-native-2022.pdf")
        ).arrayBuffer(),
      );
      const loading = pdfjs.getDocument({
        data: bytes,
        fontExtraProperties: true,
        isEvalSupported: false,
        verbosity: 0,
        standardFontDataUrl: assets + "standard_fonts/",
        cMapUrl: assets + "cmaps/",
        cMapPacked: true,
        wasmUrl: assets + "wasm/",
      });
      const captures = [],
        nativeSurfaces = [];
      try {
        const pdf = await loading.promise;
        const pg = await pdf.getPage(1);
        const vp = pg.getViewport({ scale: 1 });
        const source = snapshotPdfOperators(await pg.getOperatorList(), pdfjs.OPS.constructPath);
        const sourceBefore = JSON.stringify(source);
        const refs = [
          ...new Set(
            source.fnArray.flatMap((op, i) =>
              op === pdfjs.OPS.setFont ? [source.argsArray[i][0]] : [],
            ),
          ),
        ];
        await Promise.all(refs.map((ref) => new Promise((done) => pg.commonObjs.get(ref, done))));
        const output = await observer.observeCandidatePage({
          operators: source,
          OPS: pdfjs.OPS,
          viewport: vp,
          signal: new AbortController().signal,
          supportedGeometry: "source-paths",
          supportedClips: "rectangular-end-path",
          supportedPaints: "fill-and-stroke",
          resolveFont: (ref) => pg.commonObjs.get(ref),
          nativeHooks: {
            beforeNative(event) {
              event.assertBoundFont();
              if (event.kind !== "fill") throw Error("PUBLIC_GLYPH_FILL_REQUIRED");
              for (const char of event.args[0])
                if (char.trim())
                  captures.push({ font: event.context.font, char, fontRef: event.glyph.fontRef });
            },
            afterNative(event) {
              event.assertBoundFont();
            },
          },
          render({ canvas, context, operationsFilter }) {
            return pg.render({
              canvas,
              canvasContext: context,
              viewport: vp,
              recordOperations: true,
              operationsFilter,
            });
          },
          getTextPaints: () =>
            collectPageStructure(
              source,
              { page: 1, width: vp.width, height: vp.height, transform: vp.transform },
              pdfjs.OPS,
              pg.recordedBBoxes,
            ).textPaints ?? [],
        });
        output.assertSourceFonts();
        const seen = new Set();
        const glyphs = captures
          .filter((c) => {
            const key = c.font + "|" + c.char;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          })
          .slice(0, 32);
        const loadedFamilies = [...document.fonts]
          .filter((f) => f.status === "loaded")
          .map((f) => f.family.replace(/^['"]|['"]$/g, ""));
        if (!glyphs.length || glyphs.some((g) => !loadedFamilies.some((f) => g.font.includes(f))))
          throw Error("SYNTHETIC_EMBEDDED_FONT_NOT_PROVEN");
        const modes = {
          default: { cases: 0, pixels: 0, violations: 0 },
          frequent: { cases: 0, pixels: 0, violations: 0 },
        };
        const failures = [];
        const checks = {
          support: 0,
          bbox: 0,
          partition: 0,
          dispose: 0,
          copyReject: 0,
          fontMutationReject: false,
          fontLatch: false,
          guardDisposed: false,
        };
        const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
        const require = (ok, message) => {
          if (!ok) throw Error(message);
        };
        const throws = (fn) => {
          try {
            fn();
            return false;
          } catch {
            return true;
          }
        };
        const bbox = (values) => {
          if (!values.length) return null;
          let minX = 128,
            minY = 128,
            maxX = -1,
            maxY = -1;
          for (const pixel of values) {
            const x = pixel % 128,
              y = Math.floor(pixel / 128);
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x);
            maxY = Math.max(maxY, y);
          }
          return [minX, minY, maxX + 1, maxY + 1];
        };
        const bySize = {};
        const byScale = {};
        for (const frequent of [false, true]) {
          const c = Object.assign(document.createElement("canvas"), { width: 128, height: 128 });
          nativeSurfaces.push(c);
          const x = c.getContext("2d", { willReadFrequently: frequent });
          const m = modes[frequent ? "frequent" : "default"];
          for (const glyph of glyphs)
            for (const size of [16, 24, 32])
              for (const scale of [1, 1.25, 2])
                for (const offset of [0, 0.25, 0.5, 0.75]) {
                  output.assertSourceFonts();
                  x.resetTransform();
                  x.clearRect(0, 0, 128, 128);
                  x.setTransform(scale, 0, 0, scale, 0, 0);
                  const requestedFont = glyph.font.replace(/\d+(?:\.\d+)?px/u, size + "px");
                  x.font = requestedFont;
                  require(x.font === requestedFont, "PUBLIC_FONT_ASSIGNMENT_CHANGED");
                  x.textAlign = "left";
                  x.textBaseline = "alphabetic";
                  x.direction = "ltr";
                  x.fillStyle = "#000";
                  const a = (24 + offset) / scale,
                    b = (64 + offset / 3) / scale,
                    metrics = x.measureText(glyph.char);
                  const bounds = [
                    (a - metrics.actualBoundingBoxLeft) * scale,
                    (b - metrics.actualBoundingBoxAscent) * scale,
                    (a + metrics.actualBoundingBoxRight) * scale,
                    (b + metrics.actualBoundingBoxDescent) * scale,
                  ];
                  const span = pixelSpan(bounds);
                  if (!span) throw Error("PUBLIC_METRIC_INVALID");
                  x.fillText(glyph.char, a, b);
                  const data = x.getImageData(0, 0, 128, 128).data;
                  const nativeSupport = [];
                  let minX = 128,
                    minY = 128,
                    maxX = -1,
                    maxY = -1;
                  for (let pixel = 0; pixel < 128 * 128; pixel++)
                    if (data[4 * pixel + 3]) {
                      const px = pixel % 128,
                        py = Math.floor(pixel / 128);
                      require(px > 0 &&
                        py > 0 &&
                        px < 127 &&
                        py < 127, "PUBLIC_GLYPH_DOMAIN_CLIPPED");
                      nativeSupport.push(pixel);
                      minX = Math.min(minX, px);
                      minY = Math.min(minY, py);
                      maxX = Math.max(maxX, px);
                      maxY = Math.max(maxY, py);
                    }
                  require(nativeSupport.length > 0, "PUBLIC_GLYPH_NATIVE_EMPTY");
                  const lease = P.createPageCapture({
                    owner: supportOwner,
                    width: 128,
                    height: 128,
                  });
                  let observed;
                  try {
                    const token = lease.captureFrom(
                      { id: 0, method: "fillText", args: [glyph.char, a, b] },
                      x,
                    ).paint;
                    if (checks.copyReject === 0) {
                      require(throws(() =>
                        P.observePageSupport({
                          owner: supportOwner,
                          width: 128,
                          height: 128,
                          paints: [{ ...token }],
                          mode: "partition",
                          limits: { readBytes: 8 * 1024 * 1024, peakBytes: 4 * 1024 * 1024 },
                        }),
                      ), "COPIED_TOKEN_ACCEPTED");
                      checks.copyReject++;
                    }
                    observed = P.observePageSupport({
                      owner: supportOwner,
                      width: 128,
                      height: 128,
                      paints: [token],
                      mode: "partition",
                      limits: { readBytes: 8 * 1024 * 1024, peakBytes: 4 * 1024 * 1024 },
                    });
                    const row = observed.paints[0];
                    require(same(row.support, nativeSupport) &&
                      same(row.clipped, nativeSupport), "PUBLIC_NATIVE_SUPPORT_MISMATCH");
                    checks.support++;
                    require(same(bbox(row.support), [
                      minX,
                      minY,
                      maxX + 1,
                      maxY + 1,
                    ]), "PUBLIC_NATIVE_BBOX_MISMATCH");
                    checks.bbox++;
                    require(row.clipLoss === 0 &&
                      !row.pageBoundaryContact, "PUBLIC_SUPPORT_DOMAIN_LOSS");
                    const inside = [],
                      outside = [];
                    for (const pixel of row.support) {
                      const px = pixel % 128,
                        py = Math.floor(pixel / 128);
                      (px < span[0] || px > span[2] || py < span[1] || py > span[3]
                        ? outside
                        : inside
                      ).push(pixel);
                    }
                    require(same(
                      [...inside, ...outside].sort((a, b) => a - b),
                      nativeSupport,
                    ), "METRIC_PARTITION_LOST_PIXELS");
                    require(outside.every(
                      (pixel) => data[4 * pixel + 3] > 0,
                    ), "METRIC_COUNTEREXAMPLE_WITHOUT_ALPHA");
                    checks.partition++;
                    observed.dispose();
                    require(throws(() => row.support), "DISPOSED_SUPPORT_ACCEPTED");
                    checks.dispose++;
                  } finally {
                    observed?.dispose();
                    lease.dispose();
                  }
                  output.assertSourceFonts();
                  m.cases++;
                  for (let j = 0; j < 128; j++)
                    for (let i = 0; i < 128; i++)
                      if (data[(j * 128 + i) * 4 + 3]) {
                        m.pixels++;
                        if (i < span[0] || i > span[2] || j < span[1] || j > span[3]) {
                          m.violations++;
                          bySize[size] = (bySize[size] ?? 0) + 1;
                          byScale[scale] = (byScale[scale] ?? 0) + 1;
                          if (failures.length < 8)
                            failures.push({
                              frequent,
                              font: glyph.font,
                              codePoint: glyph.char.codePointAt(0),
                              bounds,
                              span,
                              size,
                              scale,
                              offset,
                              x: i,
                              y: j,
                              alpha: data[(j * 128 + i) * 4 + 3],
                            });
                        }
                      }
                }
        }
        output.assertSourceFonts();
        require(JSON.stringify(source) === sourceBefore, "SOURCE_CHANGED");
        const font = pg.commonObjs.get(glyphs[0].fontRef),
          old = font.data[0];
        try {
          font.data[0] = old ^ 1;
          checks.fontMutationReject = throws(() => output.assertSourceFonts());
        } finally {
          font.data[0] = old;
        }
        checks.fontLatch = throws(() => output.assertSourceFonts());
        // The mutation above deliberately latched output. Disposal must instead
        // revoke a separately successful page capability with no failed guard.
        const cleanPage = await pdf.getPage(2),
          cleanViewport = cleanPage.getViewport({ scale: 1 });
        const cleanSource = snapshotPdfOperators(
          await cleanPage.getOperatorList(),
          pdfjs.OPS.constructPath,
        );
        const cleanRefs = [
          ...new Set(
            cleanSource.fnArray.flatMap((op, i) =>
              op === pdfjs.OPS.setFont ? [cleanSource.argsArray[i][0]] : [],
            ),
          ),
        ];
        await Promise.all(
          cleanRefs.map((ref) => new Promise((done) => cleanPage.commonObjs.get(ref, done))),
        );
        const cleanOutput = await observer.observeCandidatePage({
          operators: cleanSource,
          OPS: pdfjs.OPS,
          viewport: cleanViewport,
          signal: new AbortController().signal,
          supportedGeometry: "source-paths",
          supportedClips: "rectangular-end-path",
          supportedPaints: "fill-and-stroke",
          resolveFont: (ref) => cleanPage.commonObjs.get(ref),
          render({ canvas, context, operationsFilter }) {
            return cleanPage.render({
              canvas,
              canvasContext: context,
              viewport: cleanViewport,
              recordOperations: true,
              operationsFilter,
            });
          },
          getTextPaints: () =>
            collectPageStructure(
              cleanSource,
              {
                page: 2,
                width: cleanViewport.width,
                height: cleanViewport.height,
                transform: cleanViewport.transform,
              },
              pdfjs.OPS,
              cleanPage.recordedBBoxes,
            ).textPaints ?? [],
        });
        cleanOutput.assertSourceFonts();
        checks.guardBeforeDispose = true;
        observer.dispose();
        checks.guardDisposed = throws(() => cleanOutput.assertSourceFonts());
        return {
          checks,
          syntheticOnly: true,
          glyphs: glyphs.length,
          loadedFamilies: loadedFamilies.length,
          modes,
          bySize,
          byScale,
          failures,
        };
      } finally {
        for (const canvas of nativeSurfaces) canvas.width = canvas.height = 0;
        observer.dispose();
        await loading.destroy();
      }
    });
    result.externalRequests = external;
    await fs.writeFile(
      resolve(root, "work/p8-review/public-glyph-raster-model-result.json"),
      JSON.stringify(result),
    );
    assert.equal(result.externalRequests, 0);
    assert.equal(result.glyphs, 32);
    assert.equal(result.modes.default.cases, 1152);
    assert.equal(result.modes.frequent.cases, 1152);
    // Metrics remain measured candidates. Their native-alpha counterexamples
    // are retained above, not hidden by padding or an allowed violation count.
    for (const key of ["support", "bbox", "partition", "dispose"])
      assert.equal(result.checks[key], 2304, key);
    assert.equal(result.checks.copyReject, 1);
    for (const key of ["fontMutationReject", "fontLatch", "guardBeforeDispose", "guardDisposed"])
      assert.equal(result.checks[key], true, key);
    assert.equal(
      Object.values(result.bySize).reduce((a, b) => a + b, 0),
      result.modes.default.violations + result.modes.frequent.violations,
    );
    assert.equal(
      Object.values(result.byScale).reduce((a, b) => a + b, 0),
      result.modes.default.violations + result.modes.frequent.violations,
    );
    for (const failure of result.failures) {
      assert.ok(failure.alpha > 0);
      assert.ok(
        failure.x < failure.span[0] ||
          failure.x > failure.span[2] ||
          failure.y < failure.span[1] ||
          failure.y > failure.span[3],
      );
    }
  } finally {
    await browser?.close();
    await server?.close();
    await fs.rm(cache, { recursive: true, force: true });
  }
});
