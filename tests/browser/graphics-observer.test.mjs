import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";

test("P8 independent graphics observer adapter pretests", async (t) => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  await mkdir(resolve(root, "work"), { recursive: true });
  const cache = await mkdtemp(resolve(root, "work/graphics-browser-cache-"));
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
      const url = new URL(route.request().url());
      if (url.origin !== origin) {
        external++;
        return route.abort();
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public graphics pretests</title>",
        });
      return route.continue();
    });
    await page.goto(origin);
    const results = await page.evaluate(async () => {
      const adapter = await import("/tests/fixtures/record-extract/graphics-observer-pretests.mjs");
      return adapter.runPretests();
    });
    const expectedNames = [
      "H00 unchanged empty observer entry accepts the controlled adapter",
      "G01 round diagonal retains exact source/native geometry and full RGBA",
      "G-keep square cap: observer geometry is distinct from reader allowance",
      ...[
        "endpoint moved",
        "stroke missing",
        "stroke twice",
        "fill substituted",
        "path from earlier order",
        "inverse-scale addPath",
        "default path",
        "copy composite",
        "mid-render fillRect",
        "clearRect",
        "same-size canvas reset",
        "drawImage",
      ].map((n) => `G-reject ${n}`),
      "F white fill disjoint from all earlier ink is a pixel no-op",
      ...["over earlier diagonal", "erases rule outside any B", "near-white"].map(
        (n) => `F-observe ${n}: changed paint is not a white no-op`,
      ),
      "F-reject transparent initial bitmap: bridge requires opaque white",
      ...["difference composite", "shadow"].map(
        (n) => `F-observe ${n}: native effects do not grant white-noop authority`,
      ),
      "G2 axis rule exposes exact owned geometry and pen",
      "G1 exact frozen diagonal geometry; reader authority untested",
    ];
    assert.equal(
      new Set(results.map((r) => r.name)).size,
      results.length,
      "duplicate graphics cases",
    );
    assert.deepEqual(
      results.map((r) => r.name),
      expectedNames,
      "complete graphics case matrix",
    );
    assert.equal(external, 0);
    for (const result of results)
      await t.test(result.name, () => assert.equal(result.pass, true, result.error));
  } finally {
    await browser?.close();
    await server?.close();
    await rm(cache, { recursive: true, force: true });
  }
});
