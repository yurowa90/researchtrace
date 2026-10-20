// Public native transform-only pretests. No source/font/clip/reader authority.
// Chief runs Chromium. Numeric DOMMatrix snapshots are comparison data, not tokens.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, cache, origin;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/native-transform-recipe-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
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
async function run(branch) {
  const page = await browser.newPage(),
    external = [],
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== new URL(origin).origin) {
      external.push(u.origin);
      return route.abort();
    }
    if (u.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Native transform recipe</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const r = await page.evaluate(async (branch) => {
      const canvases = [],
        proto = CanvasRenderingContext2D.prototype;
      const names = [
        "translate",
        "scale",
        "save",
        "restore",
        "getTransform",
        "setTransform",
        "strokeRect",
        "getImageData",
      ];
      const native = Object.fromEntries(names.map((k) => [k, proto[k]]));
      const make = () => {
        const c = document.createElement("canvas");
        c.width = 240;
        c.height = 240;
        canvases.push(c);
        return c.getContext("2d", { willReadFrequently: true });
      };
      const call = (c, k, args = []) => Reflect.apply(native[k], c, args);
      const matrix = (c) => {
        const m = call(c, "getTransform");
        return [m.a, m.b, m.c, m.d, m.e, m.f];
      };
      const ops = [
        ["translate", [48, 142.2750244140625]],
        ["scale", [0.4285714030265808, 1]],
        ["scale", [0.65625, 0.65625]],
      ];
      const apply = (c) => {
        for (const [k, args] of ops) call(c, k, args);
      };
      const draw = (c) => {
        c.strokeStyle = "#121212";
        c.lineWidth = 1;
        call(c, "strokeRect", [0, -80, 190, 90]);
        return call(c, "getImageData", [0, 0, 240, 240]).data;
      };
      const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
      const r = { branch };
      let tracker;
      try {
        const actual = make(),
          copy = make(),
          dom = make(),
          replayed = make();
        apply(actual);
        apply(replayed);
        r.original = matrix(actual);
        call(copy, "setTransform", r.original);
        call(dom, "setTransform", [call(actual, "getTransform")]);
        r.tuple = matrix(copy);
        r.dom = matrix(dom);
        r.replayed = matrix(replayed);
        const a = draw(actual),
          b = draw(replayed);
        r.nativeRGBAEqual = equal(a, b);
        r.alphaPixels = 0;
        for (let i = 3; i < a.length; i += 4) if (a[i]) r.alphaPixels++;
        if (branch) {
          const c = make(),
            independent = make();
          apply(c);
          apply(independent);
          call(c, "save");
          call(c, "translate", [7.125, -9.75]);
          call(independent, "translate", [7.125, -9.75]);
          r.child = matrix(c);
          r.childOracle = matrix(independent);
          r.childRGBAEqual = equal(draw(c), draw(independent));
          call(c, "restore");
          r.restored = matrix(c);
        }
        // Native premises precede even the module existence/capability probe.
        r.premise =
          r.original[0] === 0.28124998323619366 &&
          r.tuple[0] === 0.2812499701976776 &&
          r.dom[0] === r.tuple[0] &&
          equal(r.original, r.replayed) &&
          r.nativeRGBAEqual &&
          r.alphaPixels > 0 &&
          (!branch ||
            (equal(r.child, r.childOracle) && equal(r.restored, r.original) && r.childRGBAEqual));
        if (!r.premise) return r;
        const url = "/lib/trace/record-extract/native-transform-recipe.ts";
        const response = await fetch(url);
        r.modulePresent =
          response.ok && !(await response.clone().text()).startsWith("<!doctype html>");
        if (!r.modulePresent) return r;
        const api = await import(url);
        r.capability = [
          "observeNativeTransforms",
          "captureNativeTransform",
          "replayNativeTransform",
        ].every((k) => typeof api[k] === "function");
        if (!r.capability) return r;
        const source = make(),
          target = make();
        tracker = api.observeNativeTransforms({
          context: source,
          limits: { nodes: 128, depth: 32, bytes: 65536, visits: 10000 },
        });
        // Use the observed own wrappers; bypassing them with captured intrinsics
        // would not establish an authenticated operation history.
        for (const [k, args] of ops) source[k](...args);
        const parent = api.captureNativeTransform(source);
        let token = parent;
        if (branch) {
          source.save();
          source.translate(7.125, -9.75);
          token = api.captureNativeTransform(source);
          source.restore();
        }
        api.replayNativeTransform(token, target, { visits: 10000 });
        r.helperMatrix = matrix(target);
        const reference = make();
        apply(reference);
        if (branch) call(reference, "translate", [7.125, -9.75]);
        r.helperRGBAEqual = equal(draw(target), draw(reference));
        if (branch) {
          const parentTarget = make();
          api.replayNativeTransform(parent, parentTarget, { visits: 10000 });
          r.parentMatrix = matrix(parentTarget);
          r.sourceRestored = matrix(source);
        }
        r.stats = { ...tracker.stats() };
      } catch (e) {
        r.error = e.message;
      } finally {
        tracker?.dispose();
        for (const c of canvases) {
          c.width = 0;
          c.height = 0;
        }
        r.released = canvases.every((c) => c.width === 0 && c.height === 0);
      }
      return r;
    }, branch);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    return r;
  } finally {
    await page.close();
  }
}
for (const branch of [false, true])
  test(`native transform recipe ${branch ? "save branch retains parent and child" : "preserves lossy CTM and transparent alpha"}`, async () => {
    const r = await run(branch);
    assert.equal(r.premise, true, "NATIVE PREREQUISITE: " + JSON.stringify(r));
    assert.equal(r.released, true);
    assert.equal(
      r.modulePresent,
      true,
      "CAPABILITY RED: native-transform-recipe module missing after native premises",
    );
    assert.equal(r.capability, true, "CAPABILITY RED: transform recipe exports missing");
    assert.equal(r.error, undefined, JSON.stringify(r));
    assert.deepEqual(r.helperMatrix, branch ? r.childOracle : r.original);
    assert.equal(r.helperRGBAEqual, true);
    if (branch) {
      assert.deepEqual(r.parentMatrix, r.original);
      assert.deepEqual(r.sourceRestored, r.original);
    }
  });
