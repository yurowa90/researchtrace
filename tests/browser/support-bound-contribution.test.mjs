import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
const ERROR = "PDF_PIXEL_INK_NOT_VERIFIED";
let server, browser, origin, cache;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/public-contribution-"));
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

// System-font native pixels only: NOT PDF font/source authentication, slot
// admission, whole paint history, or parser proof. The support result must be
// the actual live identity issued for these owner/token/domain values.
const cases = [
  "preserved",
  "owned-capture-input",
  "roi-reuse",
  "foreign-owner",
  "foreign-token",
  "foreign-domain",
  "disposed-result",
  "disposed-capture",
  "copied-result",
  "disposed-after-begin",
  "disposed-capture-after-begin",
  "token-getter-swap",
  "owner-getter-swap",
];
for (const kind of cases) {
  test("support-bound native contribution: " + kind, async () => {
    const page = await browser.newPage(),
      external = [],
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(origin).origin) {
        external.push(url.origin);
        return route.abort();
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public support receipt</title>",
        });
      return route.continue();
    });
    try {
      await page.goto(origin);
      const value = await page.evaluate(async (kind) => {
        const P = await import("/lib/trace/record-extract/page-support.ts");
        const width = 48,
          height = 40,
          surfaces = [],
          leases = [],
          results = [];
        const fresh = (white) => {
          const c = document.createElement("canvas");
          c.width = width;
          c.height = height;
          surfaces.push(c);
          const context = c.getContext("2d", { willReadFrequently: true });
          if (white) {
            context.fillStyle = "#fff";
            context.fillRect(0, 0, width, height);
          }
          return context;
        };
        const state = (context, x) => {
          context.setTransform(1, 0, 0, 1, 0, 0);
          context.font = "28px monospace";
          context.direction = "ltr";
          context.textAlign = "left";
          context.textBaseline = "alphabetic";
          context.fillStyle = "#000";
          context.globalCompositeOperation = "source-over";
          context.globalAlpha = 0.375;
          return ["H", x, 29];
        };
        const draw = (context, x) => context.fillText(...state(context, x));
        const raster = (xs, white) => {
          const c = fresh(white);
          for (const x of xs) draw(c, x);
          return c.getImageData(0, 0, width, height).data;
        };
        const maskA = raster([4.25], false),
          maskB = raster([14.25], false),
          ca = raster([4.25], true),
          cb = raster([14.25], true),
          cab = raster([4.25, 14.25], true);
        const supportOf = (rgba) =>
          Array.from({ length: width * height }, (_, i) => i).filter((i) => rgba[i * 4 + 3] > 0);
        const oracleA = supportOf(maskA),
          oracleB = supportOf(maskB);
        const same = (a, b, p) => [0, 1, 2, 3].every((c) => a[p * 4 + c] === b[p * 4 + c]);
        const candidates = oracleA.filter(
          (p) =>
            maskB[p * 4 + 3] > 0 &&
            maskA[p * 4 + 3] < 255 &&
            maskB[p * 4 + 3] < 255 &&
            !same(cab, ca, p) &&
            !same(cab, cb, p),
        );
        const pixels = candidates.slice(0, 3);
        const native = {
          candidates: candidates.length,
          privateA: oracleA.filter((p) => !maskB[p * 4 + 3]).length,
          privateB: oracleB.filter((p) => !maskA[p * 4 + 3]).length,
          samples: pixels.map((p) => ({
            p,
            ca: Array.from(ca.slice(p * 4, p * 4 + 4)),
            cb: Array.from(cb.slice(p * 4, p * 4 + 4)),
            cab: Array.from(cab.slice(p * 4, p * 4 + 4)),
          })),
        };
        const read = CanvasRenderingContext2D.prototype.getImageData,
          reads = [];
        let observeReads = false,
          probe;
        // Capture the forwarding intrinsic BEFORE issuing the owner, then count
        // only the helper phase, not the already-required whole-support observation.
        CanvasRenderingContext2D.prototype.getImageData = function (...args) {
          if (observeReads)
            reads.push({
              x: args[0],
              y: args[1],
              w: args[2],
              h: args[3],
              cw: this.canvas.width,
              ch: this.canvas.height,
            });
          return Reflect.apply(read, this, args);
        };
        try {
          const owner = P.createPageSupportOwner(document);
          const capture = (owner, w = width, h = height) => {
            const lease = P.createPageCapture({ owner, width: w, height: h });
            leases.push(lease);
            const argsA = state(lease.context, 4.25),
              a = lease.capture({ id: 10, method: "fillText", args: argsA });
            const argsB = state(lease.context, 14.25),
              b = lease.capture({ id: 11, method: "fillText", args: argsB });
            return { lease, a, b, argsA, argsB };
          };
          const original = capture(owner);
          if (kind === "owned-capture-input") {
            original.argsA[0] = "W";
            original.argsA[1] = 30;
            original.argsB[0] = "W";
            original.argsB[1] = 0;
            original.lease.context.font = "8px serif";
            original.lease.context.globalAlpha = 1;
            original.lease.context.setTransform(2, 0, 0, 2, 5, 5);
          }
          const supportFor = (owner, c, w = width, h = height) => {
            const result = P.observePageSupport({
              owner,
              width: w,
              height: h,
              paints: [c.a, c.b],
              mode: "partition",
              limits: { readBytes: 16 * 2 ** 20, peakBytes: 4 * 2 ** 20 },
            });
            results.push(result);
            return result;
          };
          const actual = supportFor(owner, original);
          const nativeSupport = {
            a: [...actual.paints[0].support],
            ac: [...actual.paints[0].clipped],
            b: [...actual.paints[1].support],
            bc: [...actual.paints[1].clipped],
          };
          const out = {
            native,
            oracleA,
            oracleB,
            nativeSupport,
            available: typeof P.beginSupportBoundContributionProbe === "function",
          };
          if (!out.available || !pixels.length) return out;
          let support = actual;
          if (kind === "foreign-owner") {
            const foreign = P.createPageSupportOwner(document),
              c = capture(foreign);
            support = supportFor(foreign, c);
          } else if (kind === "foreign-token") support = supportFor(owner, capture(owner));
          else if (kind === "foreign-domain")
            support = supportFor(owner, capture(owner, width + 1, height), width + 1, height);
          else if (kind === "copied-result") support = { ...actual };
          else if (kind === "disposed-result") actual.dispose();
          else if (kind === "disposed-capture") original.lease.dispose();
          const context = fresh(true);
          const xs = pixels.map((p) => p % width),
            ys = pixels.map((p) => Math.floor(p / width));
          const roi = {
            x: Math.min(...xs),
            y: Math.min(...ys),
            w: Math.max(...xs) - Math.min(...xs) + 1,
            h: Math.max(...ys) - Math.min(...ys) + 1,
          };
          out.roi = roi;
          out.readLimit = 7 * roi.w * roi.h * 4;
          const probeInput = {
            owner,
            earlier: original.a,
            later: original.b,
            support,
            context,
            pixels,
            limits: { readBytes: out.readLimit, peakBytes: 4 * 2 ** 20, visits: 1_000_000 },
          };
          if (kind.endsWith("getter-swap")) {
            const replacementOwner =
              kind === "owner-getter-swap" ? P.createPageSupportOwner(document) : owner;
            const replacement = capture(replacementOwner);
            out.distinctTokens = replacement.a !== original.a && replacement.b !== original.b;
            out.distinctOwner = replacementOwner !== owner;
            out.getterReads = { earlier: 0, later: 0, owner: 0 };
            // Only A/B have an actual support receipt. C/D draw the same glyphs,
            // so native pixels alone cannot expose a receipt/token mismatch.
            for (const [key, first, second] of [
              ["earlier", original.a, replacement.a],
              ["later", original.b, replacement.b],
              ...(kind === "owner-getter-swap" ? [["owner", owner, replacementOwner]] : []),
            ])
              Object.defineProperty(probeInput, key, {
                enumerable: true,
                get() {
                  return ++out.getterReads[key] === 1 ? first : second;
                },
              });
          }
          try {
            observeReads = true;
            probe = P.beginSupportBoundContributionProbe(probeInput);
            out.began = true;
            if (kind === "disposed-after-begin") actual.dispose();
            if (kind === "disposed-capture-after-begin") original.lease.dispose();
            draw(context, 4.25);
            probe.afterEarlier(context);
            draw(context, 14.25);
            out.result = probe.finish(context);
          } catch (e) {
            out.error = e.message;
          } finally {
            observeReads = false;
            out.reads = reads;
          }
          return out;
        } finally {
          probe?.dispose();
          for (const result of results) result.dispose();
          for (const lease of leases) lease.dispose();
          CanvasRenderingContext2D.prototype.getImageData = read;
          for (const c of surfaces) {
            c.width = 0;
            c.height = 0;
          }
        }
      }, kind);
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
      assert.ok(
        value.native.candidates > 0 && value.native.privateA > 0 && value.native.privateB > 0,
        "genuine native pair prerequisite",
      );
      for (const s of value.native.samples) {
        assert.notDeepEqual(s.cab, s.ca);
        assert.notDeepEqual(s.cab, s.cb);
      }
      assert.deepEqual(
        value.nativeSupport.a,
        value.oracleA,
        "whole isolated support A matches native oracle",
      );
      assert.deepEqual(value.nativeSupport.ac, value.oracleA);
      assert.deepEqual(
        value.nativeSupport.b,
        value.oracleB,
        "whole isolated support B matches native oracle",
      );
      assert.deepEqual(value.nativeSupport.bc, value.oracleB);
      assert.equal(value.available, true, "SUPPORT_BOUND_CONTRIBUTION_API_MISSING");
      if (["preserved", "owned-capture-input", "roi-reuse"].includes(kind)) {
        assert.equal(value.error, undefined);
        assert.equal(value.result.preserved, true);
        assert.equal(value.result.pixelCount, value.native.samples.length);
        assert.equal(value.result.stats.readBytes, value.readLimit);
        assert.equal(
          value.reads.length,
          7,
          "reuse whole-support receipt without extra full-D reads",
        );
        assert.ok(value.readLimit < 48 * 40 * 4);
        for (const r of value.reads) {
          assert.deepEqual([r.cw, r.ch], [48, 40]);
          assert.deepEqual(
            [r.x, r.y, r.w, r.h],
            [value.roi.x, value.roi.y, value.roi.w, value.roi.h],
          );
        }
      } else if (kind.endsWith("getter-swap")) {
        assert.equal(value.distinctTokens, true);
        assert.equal(value.distinctOwner, kind === "owner-getter-swap");
        // Either reject accessor descriptors without invocation or use one
        // owned input snapshot for BOTH receipt validation and native replay.
        for (const count of Object.values(value.getterReads))
          assert.ok(count <= 1, "receipt and helper must not re-read caller identity fields");
        if (value.error !== undefined) {
          assert.equal(value.error, ERROR);
          assert.equal(value.result, undefined);
        } else {
          assert.equal(value.result?.preserved, true);
          assert.equal(value.result.pixelCount, value.native.samples.length);
        }
      } else {
        assert.equal(value.error, ERROR);
        assert.equal(value.result, undefined);
        if (!kind.endsWith("after-begin")) {
          assert.equal(value.began, undefined);
          assert.deepEqual(value.reads, [], "invalid receipt rejected before native helper reads");
        }
      }
    } finally {
      await page.close();
    }
  });
}
