// Public native workload only; original observer/source/font/reader integration is a separate gate.
// 634 control paints + 19 whole-page omissions, excluding two paints per group.
import { createServer } from "vite";
import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
test("native transform recipes handle the public 634-paint 19-group replay count within fixed caps", async () => {
  const cache = await mkdtemp(resolve("work/native-transform-scale-"));
  const server = await createServer({
    configFile: false,
    root: process.cwd(),
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    server: { host: "127.0.0.1", port: 0 },
    logLevel: "silent",
  });
  let browser, result;
  try {
    await server.listen();
    const origin = server.resolvedUrls.local[0];
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    let external = 0;
    await page.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== new URL(origin).origin) {
        external++;
        return route.abort();
      }
      if (u.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public transform cost</title>",
        });
      return route.continue();
    });
    await page.goto(origin);
    result = await page.evaluate(async () => {
      const api = await import("/lib/trace/record-extract/native-transform-recipe.ts");
      const make = () => {
        const c = document.createElement("canvas");
        c.width = 128;
        c.height = 180;
        return c.getContext("2d");
      };
      const source = make(),
        target = make();
      const read = (c) => c.getImageData(0, 0, 128, 180).data;
      let tracker,
        completed = 0,
        failure,
        stats,
        before;
      const requested = 634 * 20 - 2 * 19;
      try {
        tracker = api.observeNativeTransforms({
          context: source,
          limits: { nodes: 128, depth: 32, bytes: 65536, visits: 8000000 },
        });
        source.translate(48, 142.2750244140625);
        source.scale(0.4285714030265808, 1);
        source.scale(0.65625, 0.65625);
        source.font = "16px serif";
        source.fillText("H", 0, 0);
        before = read(source);
        const token = api.captureNativeTransform(source);
        for (; completed < requested; completed++)
          api.replayNativeTransform(token, target, { visits: 8000000 });
      } catch (e) {
        failure = e.message;
      } finally {
        stats = tracker?.stats();
        tracker?.dispose();
      }
      const after = read(source);
      const out = {
        syntheticOnly: true,
        requestedReplays: requested,
        completedReplays: completed,
        failure,
        stats,
        sourceRGBAPreserved: before?.every((v, i) => v === after[i]),
        retainedAfterDispose: tracker?.stats().retainedBytes,
        complete: completed === requested,
      };
      for (const c of [source, target]) c.canvas.width = c.canvas.height = 0;
      return out;
    });
    result.externalRequests = external;
    console.log(JSON.stringify(result));
  } finally {
    await browser?.close();
    await server.close();
    await rm(cache, { recursive: true, force: true });
  }
  assert.equal(result.complete, true, JSON.stringify(result));
  assert.equal(result.sourceRGBAPreserved, true);
  assert.equal(result.retainedAfterDispose, 0);
  assert.equal(result.externalRequests, 0);
  assert.ok(result.stats.visits <= 8000000);
});
