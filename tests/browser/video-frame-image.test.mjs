import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
// Public checker pixels only. These helper contracts are not registered parser proofs.
const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, origin, cache;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/frame-contract-"));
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
for (const mode of [
  "direct",
  "half",
  "multi",
  "odd",
  "closed-snapshot",
  "changed-original",
  "changed-scaled",
  "metadata",
  "bad-metadata",
  "dimensions",
  "closed",
  "getter-close",
  "forged",
  "proxy",
  "foreign",
  "shadow-display",
  "shadow-width",
  "shadow-safe-display",
  "wrong-direct-source",
  "smoothing",
  "rounding",
  "abort",
  "budget",
]) {
  test(`native VideoFrame resource (${mode})`, async () => {
    const page = await browser.newPage();
    try {
      await page.route("**/*", (route) => {
        const u = new URL(route.request().url());
        if (u.origin !== new URL(origin).origin) return route.abort();
        if (u.pathname === "/")
          return route.fulfill({
            contentType: "text/html",
            body: "<!doctype html><title>Public frame test</title>",
          });
        return route.continue();
      });
      await page.goto(origin);
      const out = await page.evaluate(async (mode) => {
        if (typeof VideoFrame !== "function") throw Error("NATIVE_VIDEOFRAME_REQUIRED");
        const I = await import("/lib/trace/record-extract/image-source-authority.ts");
        const draw = CanvasRenderingContext2D.prototype.drawImage;
        const frameWidth = Object.getOwnPropertyDescriptor(
          VideoFrame.prototype,
          "displayWidth",
        ).get;
        const frames = [],
          surfaces = [];
        let foreign,
          authority,
          accepted = false,
          revoked = false,
          ownsFrames = true,
          shadowReads = 0,
          directScaleSources = 0,
          error = null;
        const W = mode === "odd" ? 63 : 64,
          H = mode === "odd" ? 47 : 64,
          D = mode === "direct" || mode === "wrong-direct-source" ? 64 : mode === "multi" ? 8 : 16;
        const canvas = document.createElement("canvas");
        canvas.width = W;
        canvas.height = H;
        const c = canvas.getContext("2d", { willReadFrequently: true }),
          data = c.createImageData(W, H);
        for (let p = 0; p < W * H; p++) {
          data.data[p * 4] = p % 2 ? 220 : 20;
          data.data[p * 4 + 1] = Math.floor(p / W) % 2 ? 190 : 40;
          data.data[p * 4 + 2] = 100;
          data.data[p * 4 + 3] = 255;
        }
        c.putImageData(data, 0, 0);
        const frame = () => {
          const f = new VideoFrame(canvas, { timestamp: frames.length });
          frames.push(f);
          return f;
        };
        const original = frame();
        let resource = { bitmap: original, width: W, height: H, interpolate: false };
        const declaredW = mode === "shadow-display" ? W / 2 : W;
        if (mode === "shadow-display" || mode === "shadow-safe-display")
          Object.defineProperty(original, "displayWidth", {
            get() {
              shadowReads++;
              return W / 2;
            },
          });
        if (mode === "shadow-display") resource.width = declaredW;
        if (mode === "shadow-width")
          Object.defineProperty(original, "width", {
            get() {
              shadowReads++;
              return W / 2;
            },
          });
        if (mode === "dimensions") resource.width = W - 1;
        const OPS = { transform: 1, paintImageXObject: 2 };
        const source = {
          fnArray: [1, 2],
          argsArray: [
            [D, 0, 0, D, 0, 0],
            ["public-frame", declaredW, H],
          ],
        };
        const viewport = { width: 128, height: 128, transform: [1, 0, 0, -1, 0, 128] },
          controller = new AbortController();
        const target = document.createElement("canvas");
        target.width = target.height = 128;
        const ctx = target.getContext("2d", { willReadFrequently: true });
        ctx.setTransform(1, 0, 0, 1, 0, 128 - D);
        ctx.imageSmoothingEnabled = true;
        const call = (bitmap) => {
          const unit = document.createElement("canvas").getContext("2d");
          unit.setTransform(D, 0, 0, -D, 0, 128);
          unit.scale(1 / declaredW, -1 / H);
          const inv = unit.getTransform().invertSelf();
          let ws = Math.max(Math.hypot(inv.a, inv.b), 1),
            hs = Math.max(Math.hypot(inv.c, inv.d), 1),
            pw = declaredW,
            ph = H,
            input = bitmap;
          while ((ws > 2 && pw > 1) || (hs > 2 && ph > 1)) {
            let nw = pw,
              nh = ph;
            if (ws > 2 && pw > 1) {
              nw = Math.ceil(pw / 2);
              ws /= pw / nw;
            }
            if (hs > 2 && ph > 1) {
              nh = Math.ceil(ph / 2);
              hs /= ph / nh;
            }
            const next = document.createElement("canvas");
            next.width = nw;
            next.height = nh;
            surfaces.push(next);
            if (input === bitmap) directScaleSources++;
            Reflect.apply(draw, next.getContext("2d"), [input, 0, 0, pw, ph, 0, 0, nw, nh]);
            input = next;
            pw = nw;
            ph = nh;
          }
          return [input, 0, 0, pw, ph, 0, 0, D, D];
        };
        try {
          let args = call(original);
          if (mode === "closed") original.close();
          if (mode === "getter-close")
            Object.defineProperty(resource, "interpolate", {
              get() {
                original.close();
                return false;
              },
            });
          if (mode === "forged") resource.bitmap = Object.create(VideoFrame.prototype);
          if (mode === "proxy") resource.bitmap = new Proxy(original, {});
          if (mode === "foreign") {
            foreign = document.createElement("iframe");
            document.body.append(foreign);
            const ForeignFrame = foreign.contentWindow.VideoFrame;
            resource.bitmap = new ForeignFrame(canvas, { timestamp: 0 });
            frames.push(resource.bitmap);
          }
          if (mode === "wrong-direct-source") args[0] = frame();
          if (mode === "changed-scaled") {
            const sc = args[0].getContext("2d");
            const pixel = sc.getImageData(0, 0, 1, 1);
            pixel.data[0] ^= 1;
            sc.putImageData(pixel, 0, 0);
          }
          if (mode === "smoothing") ctx.imageSmoothingEnabled = false;
          if (mode === "rounding") ctx.setTransform(1, 0, 0, 1, 1, 128 - D);
          authority = I.createImageSourceAuthority({
            ownerDocument: document,
            source,
            OPS,
            viewport,
            resolveImage: () => resource,
            signal: controller.signal,
            ...(mode === "budget" ? { limits: { readBytes: 1, peakBytes: 1 } } : {}),
          });
          I.beginImagePass(authority, ctx, source, OPS, viewport);
          I.beforeImageOperation(authority, 0);
          I.beforeImageOperation(authority, 1);
          if (mode === "abort") controller.abort();
          const first = I.authorizeImageDraw(authority, ctx, args).ticket;
          Reflect.apply(draw, ctx, args);
          I.finishImagePass(authority);
          if (mode === "closed-snapshot") original.close();
          if (mode === "changed-original") {
            c.fillStyle = "#00ff00";
            c.fillRect(0, 0, 4, 4);
          }
          const second = frame();
          resource = {
            bitmap: second,
            width: W,
            height: H,
            interpolate: mode === "metadata" ? true : mode === "bad-metadata" ? "false" : undefined,
          };
          args = call(second);
          I.beginImagePass(authority, ctx, source, OPS, viewport);
          I.beforeImageOperation(authority, 0);
          I.beforeImageOperation(authority, 1);
          const ticket = I.authorizeImageDraw(authority, ctx, args).ticket;
          Reflect.apply(draw, ctx, args);
          I.finishImagePass(authority);
          accepted = I.sameImageResources(first, ticket);
          I.disposeImageSourceAuthority(authority);
          I.disposeImageSourceAuthority(authority);
          try {
            I.sameImageResources(first, ticket);
          } catch {
            revoked = true;
          }
          ownsFrames = Reflect.apply(frameWidth, second, []) === W;
        } catch (e) {
          error = /^PDF_[A-Z0-9_]+$/.test(e.message) ? e.message : "NATIVE_FRAME_REJECTED";
        } finally {
          if (authority) I.disposeImageSourceAuthority(authority);
          for (const f of frames) {
            if (f === original && ["closed", "getter-close", "closed-snapshot"].includes(mode))
              continue;
            if (Reflect.apply(frameWidth, f, []) !== W) ownsFrames = false;
          }
          for (const f of frames)
            try {
              f.close();
            } catch {}
          for (const s of surfaces) {
            s.width = s.height = 0;
          }
          foreign?.remove();
        }
        return { accepted, revoked, ownsFrames, shadowReads, directScaleSources, error };
      }, mode);
      if (
        ["direct", "half", "multi", "odd", "closed-snapshot", "shadow-safe-display"].includes(mode)
      ) {
        assert.equal(out.accepted, true, JSON.stringify(out));
        assert.equal(out.revoked, true);
        assert.equal(out.ownsFrames, true);
        assert.equal(out.shadowReads, 0);
        if (mode !== "direct") assert.equal(out.directScaleSources, 2);
      } else {
        assert.equal(out.ownsFrames, true, JSON.stringify(out));
        assert.equal(out.accepted, false, JSON.stringify(out));
        assert.ok(out.error);
      }
    } finally {
      await page.close();
    }
  });
}

test("native image owners retain Bitmap paths when VideoFrame constructor is absent", async () => {
  const page = await browser.newPage();
  try {
    await page.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== new URL(origin).origin) return route.abort();
      if (u.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public no-frame realm</title>",
        });
      return route.continue();
    });
    await page.goto(origin);
    const out = await page.evaluate(async () => {
      const descriptor = Object.getOwnPropertyDescriptor(window, "VideoFrame");
      Object.defineProperty(window, "VideoFrame", { value: undefined, configurable: true });
      let a, lease, bitmap, I;
      try {
        I = await import("/lib/trace/record-extract/image-source-authority.ts");
        const P = await import("/lib/trace/record-extract/page-support.ts");
        const image = document.createElement("canvas");
        image.width = image.height = 8;
        image.getContext("2d").fillRect(0, 0, 8, 8);
        bitmap = await createImageBitmap(image);
        const source = {
            fnArray: [1, 2],
            argsArray: [
              [8, 0, 0, 8, 0, 0],
              ["public-bitmap", 8, 8],
            ],
          },
          OPS = { transform: 1, paintImageXObject: 2 },
          viewport = { width: 8, height: 8, transform: [1, 0, 0, -1, 0, 8] };
        const target = document.createElement("canvas");
        target.width = target.height = 8;
        const ctx = target.getContext("2d");
        ctx.imageSmoothingEnabled = true;
        const args = [bitmap, 0, 0, 8, 8, 0, 0, 8, 8];
        a = I.createImageSourceAuthority({
          ownerDocument: document,
          source,
          OPS,
          viewport,
          resolveImage: () => ({ bitmap, width: 8, height: 8, interpolate: false }),
          signal: new AbortController().signal,
        });
        I.beginImagePass(a, ctx, source, OPS, viewport);
        I.beforeImageOperation(a, 0);
        I.beforeImageOperation(a, 1);
        I.authorizeImageDraw(a, ctx, args);
        I.finishImagePass(a);
        lease = P.createPageCapture({ width: 8, height: 8 });
        const token = lease.capture({ id: 0, method: "drawImage", args });
        bitmap.close();
        const support = P.observePageSupport({
          width: 8,
          height: 8,
          paints: [token],
          mode: "reference",
          limits: { readBytes: 1e6, peakBytes: 1e6 },
        });
        const count = support.paints[0].support.length;
        support.dispose();
        return count;
      } finally {
        if (a) I.disposeImageSourceAuthority(a);
        lease?.dispose();
        bitmap?.close();
        if (descriptor) Object.defineProperty(window, "VideoFrame", descriptor);
        else Reflect.deleteProperty(window, "VideoFrame");
      }
    });
    assert.equal(out, 64);
  } finally {
    await page.close();
  }
});
