// Native contribution-helper pretests, NOT source-slot/owner authorization.
// Genuine createPageCapture tokens + independent native CA/CB/CAB oracles.
// Third-paint history, exact source slots, PDF FontFace binding, and final
// parser admission belong to the bridge and are deliberately not certified here.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
const ERROR = "PDF_PIXEL_INK_NOT_VERIFIED",
  LIMIT = "PDF_RASTER_LIMIT";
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

const cases = [
  "preserved",
  "preserved-source-alpha-one",
  "transparent-background",
  "roi-read-budget",
  "earlier-rounded-away",
  "later-no-contribution",
  "opaque-earlier",
  "opaque-later",
  "foreign-token",
  "disposed-token",
  "foreign-context",
  "missing-afterEarlier",
  "duplicate-afterEarlier",
  "duplicate-finish",
  "disposed-probe",
  "read-cap",
  "peak-cap",
  "visit-cap",
];
for (const kind of cases) {
  test(`native adjacent-text contribution: ${kind}`, async () => {
    const page = await browser.newPage();
    const external = [],
      errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(origin).origin) {
        external.push(url.origin);
        return route.abort();
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public native contribution helper</title>",
        });
      return route.continue();
    });
    try {
      await page.goto(origin);
      const value = await page.evaluate(async (kind) => {
        const P = await import("/lib/trace/record-extract/page-support.ts");
        const width = 48,
          height = 40,
          surfaces = [];
        const fresh = (white = false) => {
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          surfaces.push(canvas);
          const context = canvas.getContext("2d", { willReadFrequently: true });
          if (white) {
            context.fillStyle = "#fff";
            context.fillRect(0, 0, width, height);
          }
          return context;
        };
        const lossA = kind === "earlier-rounded-away",
          lossB = kind === "later-no-contribution";
        const opaqueA = kind === "opaque-earlier",
          opaqueB = kind === "opaque-later";
        const sameOrigin = lossA || lossB || opaqueA || opaqueB;
        const a = { x: 4.25, alpha: lossA ? 1 / 255 : lossB ? 0.5 : opaqueA ? 1 : 0.375 };
        const b = {
          x: sameOrigin ? 4.25 : 14.25,
          alpha: lossA ? 254 / 255 : lossB ? 0.5 : opaqueB ? 1 : 0.375,
        };
        const sourceAlphaOne = kind === "preserved-source-alpha-one";
        if (sourceAlphaOne) {
          a.alpha = 1;
          b.alpha = 1;
        }
        const state = (context, spec) => {
          context.setTransform(1, 0, 0, 1, 0, 0);
          context.font = "28px monospace";
          context.direction = "ltr";
          context.textAlign = "left";
          context.textBaseline = "alphabetic";
          context.fillStyle = spec.color ?? "#000";
          context.globalCompositeOperation = "source-over";
          context.globalAlpha = spec.alpha;
        };
        const draw = (context, spec) => {
          state(context, spec);
          context.fillText("H", spec.x, 29);
        };
        const raster = (specs, white) => {
          const c = fresh(white);
          for (const spec of specs) draw(c, spec);
          return c.getImageData(0, 0, width, height).data;
        };
        let laterColorBinding;
        if (lossB) {
          // A black/black rounding loss for B was NOT established. This is a
          // separate no-contribution case: bind B's solid color to A's actual
          // native gray, retaining nonzero, nonopaque source alpha for B.
          const mask = raster([a], false),
            onlyA = raster([a], true);
          let pixel = 0;
          for (let p = 1; p < width * height; p++)
            if (mask[4 * p + 3] > mask[4 * pixel + 3]) pixel = p;
          const color = Array.from(onlyA.slice(4 * pixel, 4 * pixel + 3));
          b.color = `rgb(${color.join(",")})`;
          laterColorBinding = { pixel, color, alpha: b.alpha };
        }
        // These are independent native draws, before looking for the new export.
        const alphaA = raster([a], false),
          alphaB = raster([b], false);
        const ca = raster([a], true),
          cb = raster([b], true),
          cab = raster([a, b], true);
        const equal = (left, right, pixel) =>
          [0, 1, 2, 3].every((c) => left[4 * pixel + c] === right[4 * pixel + c]);
        const candidates = [];
        let privateA = 0,
          privateB = 0,
          shared = 0,
          sharedOpaque = 0;
        for (let pixel = 0; pixel < width * height; pixel++) {
          const aa = alphaA[4 * pixel + 3],
            ab = alphaB[4 * pixel + 3];
          if (aa && !ab) privateA++;
          if (ab && !aa) privateB++;
          if (!aa || !ab) continue;
          shared++;
          if (aa === 255 || ab === 255) sharedOpaque++;
          const keepA = !equal(cab, cb, pixel),
            keepB = !equal(cab, ca, pixel);
          const eligible = sourceAlphaOne
            ? aa > 0 && aa < 255 && ab > 0 && ab < 255 && keepA && keepB
            : lossA
              ? aa > 0 && aa < 255 && ab > 0 && ab < 255 && !keepA && keepB
              : lossB
                ? aa > 0 && aa < 255 && ab > 0 && ab < 255 && keepA && !keepB
                : opaqueA
                  ? aa === 255
                  : opaqueB
                    ? ab === 255
                    : aa >= 16 && aa < 255 && ab >= 16 && ab < 255 && keepA && keepB;
          if (eligible) candidates.push(pixel);
        }
        const pixels = candidates.slice(0, 3);
        const native = {
          ...(lossB ? { laterColorBinding } : {}),
          ...(sourceAlphaOne ? { sourceAlpha: [a.alpha, b.alpha], sharedOpaque } : {}),
          candidates: candidates.length,
          shared,
          privateA,
          privateB,
          samples: pixels.map((pixel) => ({
            pixel,
            alphaA: alphaA[4 * pixel + 3],
            alphaB: alphaB[4 * pixel + 3],
            ca: Array.from(ca.slice(4 * pixel, 4 * pixel + 4)),
            cb: Array.from(cb.slice(4 * pixel, 4 * pixel + 4)),
            cab: Array.from(cab.slice(4 * pixel, 4 * pixel + 4)),
          })),
        };
        let initialContext;
        if (pixels.length && (kind === "transparent-background" || kind === "roi-read-budget")) {
          // The pair oracle above stays on white. This separate real C0 is the
          // exact context supplied to the helper, not caller-provided RGBA.
          initialContext = fresh(kind !== "transparent-background");
          const xs = pixels.map((p) => p % width),
            ys = pixels.map((p) => Math.floor(p / width));
          const roi = {
            x: Math.min(...xs),
            y: Math.min(...ys),
            width: Math.max(...xs) - Math.min(...xs) + 1,
            height: Math.max(...ys) - Math.min(...ys) + 1,
          };
          const initial = initialContext.getImageData(roi.x, roi.y, roi.width, roi.height);
          native.initialBackground = {
            roi,
            alpha: [...new Set(Array.from(initial.data).filter((_, i) => i % 4 === 3))],
            colorSpace: initial.colorSpace,
            unorm8: initial.data instanceof Uint8ClampedArray,
            sevenROIReadBytes: roi.width * roi.height * 4 * 7,
            fullReadBytes: width * height * 4,
          };
        }
        const out = { native, available: typeof P.beginContributionProbe === "function" };
        if (!pixels.length || !out.available) {
          for (const canvas of surfaces) {
            canvas.width = 0;
            canvas.height = 0;
          }
          return out;
        }
        const getImageData = CanvasRenderingContext2D.prototype.getImageData;
        const counts = { allocations: 0, reads: 0 };
        const roiReads = [];
        let observingHelper = false;
        const observeNativeRead = function (...args) {
          if (observingHelper) {
            counts.reads++;
            if (kind === "roi-read-budget")
              roiReads.push({
                canvasWidth: this.canvas.width,
                canvasHeight: this.canvas.height,
                x: args[0],
                y: args[1],
                width: args[2],
                height: args[3],
              });
          }
          return Reflect.apply(getImageData, this, args);
        };
        // Explicit owners capture their native reader at construction. Install
        // the forwarding ROI observer after oracle reads but before that capture;
        // the gate excludes all owner/lease/context preparation from the count.
        if (kind === "roi-read-budget")
          CanvasRenderingContext2D.prototype.getImageData = observeNativeRead;
        const owner = P.createPageSupportOwner(document);
        const lease = P.createPageCapture({ owner, width, height });
        let foreignLease, probe;
        state(lease.context, a);
        const earlier = lease.capture({ id: 10, method: "fillText", args: ["H", a.x, 29] });
        state(lease.context, b);
        let later = lease.capture({ id: 11, method: "fillText", args: ["H", b.x, 29] });
        if (kind === "foreign-token") {
          const otherOwner = P.createPageSupportOwner(document);
          foreignLease = P.createPageCapture({ owner: otherOwner, width, height });
          state(foreignLease.context, b);
          later = foreignLease.capture({ id: 11, method: "fillText", args: ["H", b.x, 29] });
        }
        const context = initialContext ?? fresh(true),
          otherContext = fresh(true);
        state(context, a);
        const limits = {
          readBytes: 16 * 1024 * 1024,
          peakBytes: 4 * 1024 * 1024,
          visits: 1_000_000,
        };
        if (kind === "read-cap") limits.readBytes = 0;
        if (kind === "roi-read-budget") limits.readBytes = 4096;
        if (kind === "peak-cap") limits.peakBytes = 0;
        if (kind === "visit-cap") limits.visits = 0;
        if (kind === "disposed-token") lease.dispose();
        // Observable preflight: the zero-cap requests may neither allocate a
        // native canvas nor read native pixels before reporting the limit.
        const create = document.createElement;
        document.createElement = function (...args) {
          if (String(args[0]).toLowerCase() === "canvas") counts.allocations++;
          return Reflect.apply(create, this, args);
        };
        if (kind !== "roi-read-budget")
          CanvasRenderingContext2D.prototype.getImageData = observeNativeRead;
        try {
          observingHelper = true;
          probe = P.beginContributionProbe({ owner, earlier, later, context, pixels, limits });
          out.began = true;
          if (kind === "disposed-probe") {
            probe.dispose();
            probe.dispose();
          }
          draw(context, a);
          if (kind !== "missing-afterEarlier")
            probe.afterEarlier(kind === "foreign-context" ? otherContext : context);
          if (kind === "duplicate-afterEarlier") probe.afterEarlier(context);
          draw(context, b);
          const result = probe.finish(context);
          out.result = { ...result, stats: { ...result.stats } };
          out.frozen = Object.isFrozen(result) && Object.isFrozen(result.stats);
          if (kind === "duplicate-finish") probe.finish(context);
        } catch (error) {
          out.error = error.message;
        } finally {
          observingHelper = false;
          out.counts = { ...counts };
          if (kind === "roi-read-budget") out.roiReads = roiReads;
          document.createElement = create;
          CanvasRenderingContext2D.prototype.getImageData = getImageData;
          probe?.dispose();
          probe?.dispose();
          lease.dispose();
          foreignLease?.dispose();
          for (const canvas of surfaces) {
            canvas.width = 0;
            canvas.height = 0;
          }
        }
        return out;
      }, kind);
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
      // An unavailable API is RED only after genuine native prerequisites pass.
      assert.ok(value.native.shared > 0, "native glyph supports must actually intersect");
      assert.ok(
        value.native.candidates > 0,
        `NATIVE PREREQUISITE NOT ESTABLISHED: ${kind}${kind === "later-no-contribution" ? " " + JSON.stringify(value.native.laterColorBinding) : ""}`,
      );
      assert.ok(value.native.samples.length > 0);
      for (const s of value.native.samples) {
        if (kind === "earlier-rounded-away") {
          assert.ok(s.alphaA > 0 && s.alphaA < 255 && s.alphaB > 0 && s.alphaB < 255);
          assert.deepEqual(s.cab, s.cb, "A must really disappear under native rounding");
          assert.notDeepEqual(s.cab, s.ca);
        } else if (kind === "later-no-contribution") {
          assert.ok(s.alphaA > 0 && s.alphaA < 255 && s.alphaB > 0 && s.alphaB < 255);
          assert.equal(value.native.laterColorBinding.alpha, 0.5);
          assert.ok(value.native.laterColorBinding.color.every((c) => c > 0 && c < 255));
          assert.deepEqual(s.ca.slice(0, 3), value.native.laterColorBinding.color);
          assert.notDeepEqual(s.cab, s.cb);
          assert.deepEqual(s.cab, s.ca, "B must really have no observable contribution");
        } else if (kind === "opaque-earlier") assert.equal(s.alphaA, 255);
        else if (kind === "opaque-later") assert.equal(s.alphaB, 255);
        else {
          assert.ok(s.alphaA > 0 && s.alphaA < 255 && s.alphaB > 0 && s.alphaB < 255);
          assert.notDeepEqual(s.cab, s.cb);
          assert.notDeepEqual(s.cab, s.ca);
          assert.ok(value.native.privateA > 0 && value.native.privateB > 0);
        }
      }
      if (kind === "preserved-source-alpha-one") {
        assert.deepEqual(value.native.sourceAlpha, [1, 1]);
        assert.ok(
          value.native.sharedOpaque > 0,
          "native shared core must include opaque pixels outside the requested AA subset",
        );
      }
      if (kind === "transparent-background" || kind === "roi-read-budget") {
        assert.equal(value.native.initialBackground.colorSpace, "srgb");
        assert.equal(value.native.initialBackground.unorm8, true);
        assert.deepEqual(value.native.initialBackground.alpha, [
          kind === "transparent-background" ? 0 : 255,
        ]);
      }
      if (kind === "roi-read-budget") {
        assert.equal(value.native.samples.length, 3);
        assert.ok(
          value.native.initialBackground.sevenROIReadBytes <= 4096,
          "actual requested pixel ROI must fit seven native reads",
        );
        assert.ok(
          value.native.initialBackground.fullReadBytes > 4096,
          "one full-page native read must exceed this test budget",
        );
      }
      assert.equal(
        value.available,
        true,
        "RED: page-support.beginContributionProbe is not implemented",
      );
      if (
        kind === "preserved" ||
        kind === "preserved-source-alpha-one" ||
        kind === "roi-read-budget" ||
        kind === "duplicate-finish"
      ) {
        assert.equal(value.result?.preserved, true);
        assert.equal(value.result.pixelCount, value.native.samples.length);
        assert.equal(value.frozen, true);
        for (const name of ["readBytes", "peakBytes", "visits"]) {
          assert.ok(Number.isSafeInteger(value.result.stats[name]) && value.result.stats[name] > 0);
        }
      }
      if (kind === "roi-read-budget") {
        assert.ok(value.result.stats.readBytes <= 4096);
        assert.ok(value.roiReads.length > 0);
        for (const read of value.roiReads) {
          assert.deepEqual(
            [read.canvasWidth, read.canvasHeight],
            [48, 40],
            "native replay must keep the original full-page origin and dimensions",
          );
          assert.ok(read.width > 0 && read.height > 0);
        }
        assert.ok(
          value.roiReads.reduce((n, read) => n + read.width * read.height * 4, 0) <= 4096,
          "observed native reads, not only returned counters, must fit the ROI budget",
        );
      }
      if (kind === "transparent-background")
        assert.equal(
          value.began,
          undefined,
          "transparent C0 must be rejected at begin, before either actual source draw",
        );
      if (
        kind === "preserved" ||
        kind === "preserved-source-alpha-one" ||
        kind === "roi-read-budget"
      )
        assert.equal(value.error, undefined);
      else if (kind.endsWith("-cap")) {
        assert.equal(value.error, LIMIT);
        assert.deepEqual(
          value.counts,
          { allocations: 0, reads: 0 },
          "budget must be reserved before native allocation/read",
        );
      } else assert.equal(value.error, ERROR);
    } finally {
      await page.close();
    }
  });
}
