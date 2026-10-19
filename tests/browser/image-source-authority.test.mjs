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

for (const scenario of [
  "normal",
  "disabled-mask",
  "restored-alpha",
  "changed-pixel",
  "wrong-rounding",
  "source-disposed",
  "duplicate",
  "missing",
  "resource-change",
  "resource-interpolate",
  "resource-default-interpolate",
  "abort",
  "budget",
]) {
  test(`source-bound image authorizer (${scenario})`, async () => {
    const page = await browser.newPage();
    try {
      await page.route("**/*", (route) => {
        const u = new URL(route.request().url());
        if (u.origin !== new URL(origin).origin) return route.abort();
        if (u.pathname === "/")
          return route.fulfill({
            contentType: "text/html",
            body: "<!doctype html><title>Public synthetic image contracts</title>",
          });
        return route.continue();
      });
      await page.goto(origin);
      const out = await page.evaluate(async (scenario) => {
        const I = await import("/lib/trace/record-extract/image-source-authority.ts");
        const W = 64,
          H = 64,
          OPS = { transform: 1, paintImageXObject: 2, save: 3, restore: 4, setGState: 5 };
        const source = {
          fnArray: [1, 2],
          argsArray: [
            [16, 0, 0, 16, 2.49, 2.51],
            ["public-image", W, H],
          ],
        };
        if (scenario === "restored-alpha") {
          source.fnArray = [
            OPS.save,
            OPS.setGState,
            OPS.restore,
            OPS.transform,
            OPS.paintImageXObject,
            OPS.setGState,
          ];
          source.argsArray = [
            null,
            [[["ca", 0]]],
            null,
            [16, 0, 0, 16, 2.49, 2.51],
            ["public-image", W, H],
            [[["ca", 0]]],
          ];
        }
        if (scenario === "disabled-mask") {
          source.fnArray.unshift(OPS.setGState);
          source.argsArray.unshift([[["SMask", false]]]);
        }
        const imageIndex = source.fnArray.findIndex((op) => op === OPS.paintImageXObject);
        const viewport = { width: 64, height: 64, transform: [1, 0, 0, -1, 0, 64] };
        const controller = new AbortController();
        const original = document.createElement("canvas");
        original.width = W;
        original.height = H;
        const oc = original.getContext("2d", { willReadFrequently: true });
        const data = oc.createImageData(W, H);
        for (let p = 0; p < W * H; p++) {
          data.data[p * 4] = p % 2 ? 220 : 20;
          data.data[p * 4 + 1] = Math.floor(p / W) % 2 ? 190 : 40;
          data.data[p * 4 + 2] = 100;
          data.data[p * 4 + 3] = 255;
        }
        oc.putImageData(data, 0, 0);
        let bitmap = await createImageBitmap(original),
          resource = { width: W, height: H, bitmap, interpolate: false };
        const target = document.createElement("canvas");
        target.width = 64;
        target.height = 64;
        const ctx = target.getContext("2d", { willReadFrequently: true });
        ctx.setTransform(1, 0, 0, 1, 2, 45);
        ctx.imageSmoothingEnabled = true;
        const scaled = document.createElement("canvas");
        scaled.width = 32;
        scaled.height = 32;
        const sc = scaled.getContext("2d", { willReadFrequently: true });
        sc.drawImage(bitmap, 0, 0, W, H, 0, 0, 32, 32);
        const args = [scaled, 0, 0, 32, 32, 0, 0, 16, 16];
        const authority = I.createImageSourceAuthority({
          ownerDocument: document,
          source,
          OPS,
          viewport,
          resolveImage: (id) => {
            if (id !== "public-image") throw Error("wrong public resource");
            return resource;
          },
          signal: controller.signal,
          ...(scenario === "budget" ? { limits: { readBytes: 1, peakBytes: 1 } } : {}),
        });
        let caught = false,
          token,
          first,
          duplicateRejected = false,
          revoked = false;
        try {
          I.beginImagePass(authority, ctx, source, OPS, viewport);
          for (let i = 0; i <= imageIndex; i++) I.beforeImageOperation(authority, i);
          if (scenario === "changed-pixel") {
            const d = sc.getImageData(0, 0, 32, 32);
            d.data[0] ^= 1;
            sc.putImageData(d, 0, 0);
          }
          if (scenario === "wrong-rounding") ctx.setTransform(1, 0, 0, 1, 3, 45);
          if (scenario === "abort") controller.abort();
          if (scenario !== "missing") token = I.authorizeImageDraw(authority, ctx, args).ticket;
          if (scenario === "source-disposed") {
            scaled.width = 0;
            scaled.height = 0;
          }
          if (scenario === "duplicate") {
            try {
              I.authorizeImageDraw(authority, ctx, args);
            } catch {
              duplicateRejected = true;
            }
          }
          for (let i = imageIndex + 1; i < source.fnArray.length; i++)
            I.beforeImageOperation(authority, i);
          I.finishImagePass(authority);
          if (
            scenario === "normal" ||
            scenario === "disabled-mask" ||
            scenario === "restored-alpha" ||
            scenario === "source-disposed" ||
            scenario === "resource-change" ||
            scenario === "resource-interpolate" ||
            scenario === "resource-default-interpolate"
          ) {
            first = token;
            const replacement = document.createElement("canvas");
            replacement.width = 64;
            replacement.height = 64;
            const rc = replacement.getContext("2d", { willReadFrequently: true });
            rc.drawImage(original, 0, 0);
            if (scenario === "resource-change") {
              const d = rc.getImageData(0, 0, 64, 64);
              d.data[0] ^= 1;
              rc.putImageData(d, 0, 0);
            }
            const replacementBitmap = await createImageBitmap(replacement);
            resource = {
              width: W,
              height: H,
              bitmap: replacementBitmap,
              interpolate:
                scenario === "resource-interpolate"
                  ? true
                  : scenario === "resource-default-interpolate"
                    ? undefined
                    : false,
            };
            const secondScaled = document.createElement("canvas");
            secondScaled.width = 32;
            secondScaled.height = 32;
            secondScaled
              .getContext("2d", { willReadFrequently: true })
              .drawImage(replacementBitmap, 0, 0, W, H, 0, 0, 32, 32);
            I.beginImagePass(authority, ctx, source, OPS, viewport);
            for (let i = 0; i <= imageIndex; i++) I.beforeImageOperation(authority, i);
            token = I.authorizeImageDraw(authority, ctx, [
              secondScaled,
              0,
              0,
              32,
              32,
              0,
              0,
              16,
              16,
            ]).ticket;
            for (let i = imageIndex + 1; i < source.fnArray.length; i++)
              I.beforeImageOperation(authority, i);
            I.finishImagePass(authority);
            replacementBitmap.close();
            if (!I.sameImageResources(first, token)) throw Error("RESOURCE_COMPARISON_FAILED");
          }
        } catch {
          caught = true;
        } finally {
          I.disposeImageSourceAuthority(authority);
          bitmap.close();
        }
        if (first) {
          try {
            I.sameImageResources(first, first);
          } catch {
            revoked = true;
          }
        }
        return { caught, duplicateRejected, revoked };
      }, scenario);
      if (
        scenario === "normal" ||
        scenario === "resource-default-interpolate" ||
        scenario === "disabled-mask" ||
        scenario === "restored-alpha" ||
        scenario === "source-disposed"
      ) {
        assert.equal(out.caught, false);
        assert.equal(out.revoked, true);
      } else {
        assert.equal(out.caught, true, JSON.stringify(out));
        if (scenario === "duplicate") assert.equal(out.duplicateRejected, true);
      }
    } finally {
      await page.close();
    }
  });
}

test("image source accepts only explicit disabled SMask without resetting other state", async () => {
  const page = await browser.newPage();
  try {
    await page.goto(origin);
    const results = await page.evaluate(async () => {
      const I = await import("/lib/trace/record-extract/image-source-authority.ts");
      const OPS = { paintImageXObject: 2, save: 3, restore: 4, setGState: 5 };
      const paint = [2, ["synthetic-image", 1, 1]];
      const g = (key, value) => [5, [[[key, value]]]];
      const cases = [
        [true, [g("SMask", false), paint]],
        [true, [[3, null], g("SMask", false), paint, [4, null], paint]],
        [true, [[3, null], g("ca", 0), g("SMask", false), [4, null], paint]],
        [false, [g("ca", 0), g("SMask", false), paint]],
        [false, [g("TR", null), g("SMask", false), paint]],
        [false, [g("SMask", true), g("SMask", false), paint]],
        ...[true, {}, null, 0, "", undefined].map((v) => [false, [g("SMask", v), paint]]),
      ];
      return cases.map(([expected, commands]) => {
        let a,
          accepted = false;
        try {
          a = I.createImageSourceAuthority({
            ownerDocument: document,
            source: { fnArray: commands.map((c) => c[0]), argsArray: commands.map((c) => c[1]) },
            OPS,
            viewport: { width: 2, height: 2, transform: [1, 0, 0, -1, 0, 2] },
            signal: new AbortController().signal,
            resolveImage: () => undefined,
          });
          accepted = true;
        } catch {
        } finally {
          if (a) I.disposeImageSourceAuthority(a);
        }
        return { expected, accepted };
      });
    });
    for (const result of results)
      assert.equal(result.accepted, result.expected, JSON.stringify(result));
  } finally {
    await page.close();
  }
});
