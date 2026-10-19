import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";

// Standalone public-module integration, not the school UI or live Google.
const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, origin, cache;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/ink-browser-cache-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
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

for (const mode of ["snapshot", "ownership", "limit", "overload", "closed", "forged"])
  test(`private VideoFrame capture (${mode})`, async () => {
    const page = await browser.newPage();
    try {
      await page.route("**/*", (r) => {
        const u = new URL(r.request().url());
        if (u.origin !== new URL(origin).origin) return r.abort();
        if (u.pathname === "/")
          return r.fulfill({
            contentType: "text/html",
            body: "<!doctype html><title>Public image capture</title>",
          });
        return r.continue();
      });
      await page.goto(origin);
      const out = await page.evaluate(async (mode) => {
        const { createPageCapture, observePageSupport } =
          await import("/lib/trace/record-extract/page-support.ts");
        const image = document.createElement("canvas");
        image.width = 8;
        image.height = 8;
        image.getContext("2d").fillRect(0, 0, 8, 8);
        if (typeof VideoFrame !== "function") throw Error("NATIVE_VIDEOFRAME_REQUIRED");
        const frame = new VideoFrame(image, { timestamp: 0 });
        let source = frame;
        if (mode === "closed") frame.close();
        if (mode === "forged") source = Object.create(VideoFrame.prototype);
        const lease = createPageCapture({
          width: 32,
          height: 32,
          ...(mode === "limit" ? { limits: { imageBytes: 255 } } : {}),
        });
        let rejected = false,
          support,
          retained,
          frameLiveAfterDispose;
        try {
          const token = lease.capture({
            id: 0,
            method: "drawImage",
            args: mode === "overload" ? [source, 4, 5] : [source, 0, 0, 8, 8, 4, 5, 8, 8],
          });
          if (mode !== "ownership") frame.close();
          image.width = 0;
          image.height = 0;
          const result = observePageSupport({
            width: 32,
            height: 32,
            paints: [token],
            mode: "reference",
            limits: { readBytes: 1e6, peakBytes: 1e6 },
          });
          support = [...result.paints[0].support];
          retained = lease.stats.retainedImageBytes;
          result.dispose();
        } catch {
          rejected = true;
        } finally {
          lease.dispose();
          frameLiveAfterDispose =
            Reflect.apply(
              Object.getOwnPropertyDescriptor(VideoFrame.prototype, "displayWidth").get,
              frame,
              [],
            ) === 8;
          frame.close();
        }
        return { rejected, support, retained, frameLiveAfterDispose };
      }, mode);
      if (mode === "snapshot" || mode === "ownership") {
        if (mode === "ownership") assert.equal(out.frameLiveAfterDispose, true);
        assert.equal(out.rejected, false);
        assert.equal(out.retained, 256);
        const expected = [];
        for (let y = 5; y < 13; y++) for (let x = 4; x < 12; x++) expected.push(y * 32 + x);
        assert.deepEqual(out.support, expected);
      } else assert.equal(out.rejected, true);
    } finally {
      await page.close();
    }
  });
