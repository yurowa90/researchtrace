import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const root = fileURLToPath(new URL("../../", import.meta.url));
const profile = process.env.P8_PROFILE_PLUGIN
  ? await (
      await import(pathToFileURL(process.env.P8_PROFILE_PLUGIN).href)
    ).createLocalCompletionProfile({ root })
  : undefined;
const expanded = process.env.P8_PROFILE_EXPECT === "expanded" || !!profile;
const cache = await mkdtemp(join(tmpdir(), "p8-profile-baseline-"));
let server, browser;
try {
  server = await createServer({
    root,
    configFile: false,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    plugins: profile ? [profile.plugin] : [],
    server: { host: "127.0.0.1", port: 0 },
  });
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const p = await browser.newPage();
  const origin = server.resolvedUrls.local[0];
  let external = 0;
  await p.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.origin !== new URL(origin).origin) {
      external++;
      return r.abort();
    }
    if (u.pathname === "/")
      return r.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Public profile boundary</title>",
      });
    return r.continue();
  });
  await p.goto(origin);
  const result = await p.evaluate(async () => {
    const N = await import("/lib/trace/record-extract/native-transform-recipe.ts");
    const c = document.createElement("canvas");
    c.width = 16;
    c.height = 16;
    const ctx = c.getContext("2d");
    const rows = [];
    for (const visits of [32000000, 64000000, 64000001]) {
      let t;
      try {
        t = N.observeNativeTransforms({
          context: ctx,
          limits: { nodes: 1000, depth: 1000, bytes: 1048576, visits },
        });
        ctx.translate(2, 3);
        const m = ctx.getTransform();
        rows.push({ visits, accepted: true, native: m.e === 2 && m.f === 3 });
      } catch (e) {
        rows.push({ visits, accepted: false, error: e.message });
      } finally {
        t?.dispose();
        ctx.resetTransform();
      }
    }
    c.width = c.height = 0;
    return rows;
  });
  assert.equal(external, 0);
  assert.equal(result[0].accepted, true, "native32 control");
  assert.equal(result[0].native, true, "native CTM premise");
  console.log(JSON.stringify({ baselineNative64: result }));
  assert.equal(result[2].accepted, false, "native64+1 remains rejected");
  assert.equal(result[1].accepted, expanded, "PROFILE_NATIVE64_CREATION_RED");
  if (profile) console.log(JSON.stringify({ profileManifest: profile.getManifest() }));
} finally {
  await browser?.close();
  await server?.close();
  await rm(cache, { recursive: true, force: true });
}
