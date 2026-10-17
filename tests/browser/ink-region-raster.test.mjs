import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";

// Model gate only: native pixel observation is not a graphics/marker approval.
test("P8 native line raster stays inside the declared closed pixel model", async () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  await mkdir(resolve(root, "work/p8-review"), { recursive: true });
  const cache = await mkdtemp(resolve(root, "work/raster-browser-cache-"));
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
    await page.route("**/*", (route) => {
      if (new URL(route.request().url()).origin !== origin) {
        external++;
        return route.abort();
      }
      if (new URL(route.request().url()).pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public raster model gate</title>",
        });
      return route.continue();
    });
    await page.goto(origin);
    const result = await page.evaluate(async () => {
      const { mayShareCapsuleBox } = await import("/lib/trace/record-extract/ink-region.ts");
      const failures = [];
      const violationsByMode = { default: 0, frequent: 0 };
      let violations = 0;
      let cases = 0,
        inkPixels = 0;
      for (const willReadFrequently of [false, true]) {
        const canvas = Object.assign(document.createElement("canvas"), { width: 64, height: 64 });
        const context = canvas.getContext("2d", { willReadFrequently });
        if (!context) throw new Error("NATIVE_CONTEXT_MISSING");
        for (const width of [0.5, 1, 1.5, 2.4, 6])
          for (const [dx, dy] of [
            [1, 0.1],
            [1, 0.5],
            [1, 1],
            [0.2, 1],
          ])
            for (const offset of [0, 0.25, 0.5, 0.75]) {
              cases++;
              context.clearRect(0, 0, 64, 64);
              const p = [20 + offset, 20 + offset / 3];
              const q = [p[0] + 20 * dx, p[1] + 20 * dy];
              const path = new Path2D();
              path.moveTo(...p);
              path.lineTo(...q);
              Object.assign(context, { lineWidth: width, lineCap: "round", strokeStyle: "#000" });
              context.stroke(path);
              const capsule = { p, q, r: Math.max(width, 1) / 2 };
              const { data } = context.getImageData(0, 0, 64, 64);
              for (let y = 0; y < 64; y++)
                for (let x = 0; x < 64; x++) {
                  if (!data[(y * 64 + x) * 4 + 3]) continue;
                  inkPixels++;
                  if (!mayShareCapsuleBox(capsule, [x + 0.5, y + 0.5, x + 0.5, y + 0.5])) {
                    violations++;
                    violationsByMode[willReadFrequently ? "frequent" : "default"]++;
                    if (failures.length < 20)
                      failures.push({
                        willReadFrequently,
                        width,
                        dx,
                        dy,
                        offset,
                        x,
                        y,
                        alpha: data[(y * 64 + x) * 4 + 3],
                      });
                  }
                }
            }
      }
      return { cases, inkPixels, violations, violationsByMode, failures };
    });
    await writeFile(
      resolve(root, "work/p8-review/line-raster-model-result.json"),
      JSON.stringify(result),
    );
    assert.equal(external, 0);
    assert.equal(result.cases, 160);
    assert.ok(result.inkPixels > 0);
    assert.deepEqual(result.failures, []);
  } finally {
    await browser?.close();
    await server?.close();
    await rm(cache, { recursive: true, force: true });
  }
});
