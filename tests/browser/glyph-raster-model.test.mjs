// Public synthetic fixture only. No private or live data.
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import fs from "node:fs/promises";
import { resolve } from "node:path";
test("P8 synthetic embedded glyph raster stays inside measured transformed bounds", async () => {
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
      const captures = [];
      try {
        const pdf = await loading.promise;
        const pg = await pdf.getPage(1);
        const vp = pg.getViewport({ scale: 1 });
        const cv = Object.assign(document.createElement("canvas"), {
          width: Math.ceil(vp.width),
          height: Math.ceil(vp.height),
        });
        const ctx = cv.getContext("2d");
        const native = ctx.fillText;
        ctx.fillText = function (...args) {
          const family = String(this.font);
          for (const char of args[0]) {
            if (char.trim()) captures.push({ font: family, char });
          }
          return Reflect.apply(native, this, args);
        };
        await pg.render({ canvas: cv, canvasContext: ctx, viewport: vp }).promise;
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
        const bySize = {};
        const byScale = {};
        for (const frequent of [false, true]) {
          const c = Object.assign(document.createElement("canvas"), { width: 128, height: 128 });
          const x = c.getContext("2d", { willReadFrequently: frequent });
          const m = modes[frequent ? "frequent" : "default"];
          for (const glyph of glyphs)
            for (const size of [16, 24, 32])
              for (const scale of [1, 1.25, 2])
                for (const offset of [0, 0.25, 0.5, 0.75]) {
                  x.resetTransform();
                  x.clearRect(0, 0, 128, 128);
                  x.setTransform(scale, 0, 0, scale, 0, 0);
                  x.font = glyph.font.replace(/\d+(?:\.\d+)?px/u, size + "px");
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
        return {
          syntheticOnly: true,
          glyphs: glyphs.length,
          loadedFamilies: loadedFamilies.length,
          modes,
          bySize,
          byScale,
          failures,
        };
      } finally {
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
    assert.equal(result.modes.default.violations, 0);
    assert.equal(result.modes.frequent.violations, 0);
  } finally {
    await browser?.close();
    await server?.close();
    await fs.rm(cache, { recursive: true, force: true });
  }
});
