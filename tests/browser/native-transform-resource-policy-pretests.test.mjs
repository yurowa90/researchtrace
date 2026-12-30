// Public synthetic resource-policy boundary faults, not measured CPU work.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
test("native resource policy cumulative16M exact and next1 preserve original callback debt", async () => {
  const cache = await mkdtemp(resolve(root, "work/native-resource-policy-"));
  let server, browser;
  try {
    server = await createServer({
      configFile: false,
      root,
      cacheDir: cache,
      optimizeDeps: { noDiscovery: true },
      logLevel: "silent",
      server: { host: "127.0.0.1", port: 0 },
      plugins: [
        {
          name: "readonly-original-native-visit",
          enforce: "pre",
          transform(source, id) {
            if (!id.split("?")[0].endsWith("/lib/trace/record-extract/native-transform-recipe.ts"))
              return;
            const anchor = "  return Object.freeze({\n    stats() {";
            assert.equal(source.split(anchor).length, 2);
            return {
              code: source.replace(
                anchor,
                "  globalThis.__NATIVE_RESOURCE_TRACKER__?.(t);\n" + anchor,
              ),
              map: null,
            };
          },
        },
      ],
    });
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
          body: "<!doctype html><title>Native resource policy</title>",
        });
      return route.continue();
    });
    await page.goto(origin);
    const r = await page.evaluate(async () => {
      const P = await import("/lib/trace/record-extract/native-transform-recipe.ts");
      const make = () => {
        const c = document.createElement("canvas");
        c.width = 32;
        c.height = 24;
        return c.getContext("2d");
      };
      const attempt = (fn) => {
        try {
          return { value: fn() };
        } catch (e) {
          return { error: e.message };
        }
      };
      const opts = (context, visits, accounting) => ({
        context,
        limits: { nodes: 1000, depth: 100, bytes: 2 ** 20, visits },
        ...(accounting ? { accounting } : {}),
      });
      const control = make(),
        a = P.observeNativeTransforms(opts(control, 8_000_000));
      control.translate(1, 2);
      const controlOK = control.getTransform().e === 1 && a.stats().visits > 0;
      a.dispose();
      const context = make(),
        original = context.translate;
      const nativeGetTransform = CanvasRenderingContext2D.prototype.getTransform;
      const matrix = () => {
        const m = Reflect.apply(nativeGetTransform, context, []);
        return [m.a, m.b, m.c, m.d, m.e, m.f];
      };
      let privateTracker,
        sharedDebt = 0,
        held = 0;
      globalThis.__NATIVE_RESOURCE_TRACKER__ = (t) => {
        privateTracker = t;
      };
      const accounting = {
        consumeVisits(n) {
          sharedDebt += n;
        },
        retainBytes(n) {
          held += n;
        },
        releaseBytes(n) {
          held -= n;
        },
      };
      const created = attempt(() =>
        P.observeNativeTransforms(opts(context, 16_000_000, accounting)),
      );
      const report = { controlOK, created: !created.error, createError: created.error };
      if (created.value) {
        const tracker = created.value;
        try {
          context.translate(2, 3);
          const before = tracker.stats().visits;
          Reflect.apply(privateTracker.visit, privateTracker, [16_000_000 - before]);
          report.atExact = tracker.stats().visits;
          report.debtAtExact = sharedDebt;
          report.nextError = attempt(() =>
            Reflect.apply(privateTracker.visit, privateTracker, [1]),
          ).error;
          report.afterNext = tracker.stats().visits;
          report.debtAfterNext = sharedDebt;
          report.matrixBeforeNative = matrix();
          report.heldBeforeNative = held;
          const forwarded = attempt(() => context.translate(1, 0));
          report.nativeError = forwarded.error;
          report.nativeReturnedUndefined =
            Object.hasOwn(forwarded, "value") && forwarded.value === undefined;
          report.matrixAfterNative = matrix();
          report.visitsAfterNative = tracker.stats().visits;
          report.debtAfterNative = sharedDebt;
          report.heldAfterNative = held;
          const captured = attempt(() => P.captureNativeTransform(context));
          report.captureError = captured.error;
          report.captureReturned = Object.hasOwn(captured, "value");
          report.visitsAfterCapture = tracker.stats().visits;
          report.debtAfterCapture = sharedDebt;
          report.heldAfterCapture = held;
        } finally {
          tracker.dispose();
        }
      }
      report.heldAfter = held;
      report.restored = context.translate === original && !Object.hasOwn(context, "translate");
      // Constructor admission is distinct from the caller16M debt boundary above.
      // lifetime32 candidate also covers caller32M exhaustion and shared replay debt.
      report.constructorAllowed = [16_000_001, 32_000_000].map((limit) => {
        const target = make(),
          original = target.translate,
          created = attempt(() => P.observeNativeTransforms(opts(target, limit, accounting)));
        const result = { limit, created: !!created.value, error: created.error };
        try {
          return result;
        } finally {
          created.value?.dispose();
          result.heldAfter = held;
          result.restored = target.translate === original && !Object.hasOwn(target, "translate");
        }
      });
      const high = make(),
        rejected = attempt(() => P.observeNativeTransforms(opts(high, 32_000_001)));
      report.constructorHighError = rejected.error;
      rejected.value?.dispose();
      const replaySource = make(),
        replayTracker = P.observeNativeTransforms(opts(replaySource, 8_000_000));
      try {
        replaySource.translate(1, 1);
        const token = P.captureNativeTransform(replaySource);
        report.replayHighError = attempt(() =>
          P.replayNativeTransform(token, make(), { visits: 8_000_001 }),
        ).error;
      } finally {
        replayTracker.dispose();
      }
      delete globalThis.__NATIVE_RESOURCE_TRACKER__;
      return report;
    });
    assert.equal(external, 0);
    assert.equal(r.controlOK, true);
    assert.equal(r.created, true, r.createError);
    assert.equal(r.atExact, 16_000_000);
    assert.equal(r.afterNext, 16_000_000);
    assert.equal(r.debtAtExact, 16_000_000);
    assert.equal(r.debtAfterNext, r.debtAtExact);
    assert.equal(r.nextError, "PDF_RASTER_LIMIT");
    // The original wrapper forwards the finite translate even after a failed
    // precharge. Token capture must refuse; this is not a latch-identity proof.
    assert.equal(r.nativeError, undefined);
    assert.equal(r.nativeReturnedUndefined, true);
    assert.deepEqual(r.matrixBeforeNative, [1, 0, 0, 1, 2, 3]);
    assert.deepEqual(r.matrixAfterNative, [1, 0, 0, 1, 3, 3]);
    assert.equal(r.visitsAfterNative, 16_000_000);
    assert.equal(r.debtAfterNative, r.debtAtExact);
    assert.equal(r.heldAfterNative, r.heldBeforeNative);
    assert.equal(r.captureError, "PDF_RASTER_LIMIT");
    assert.equal(r.captureReturned, false);
    assert.equal(r.visitsAfterCapture, 16_000_000);
    assert.equal(r.debtAfterCapture, r.debtAtExact);
    assert.equal(r.heldAfterCapture, r.heldBeforeNative);
    assert.deepEqual(
      r.constructorAllowed,
      [16_000_001, 32_000_000].map((limit) => ({
        limit,
        created: true,
        error: undefined,
        heldAfter: 0,
        restored: true,
      })),
    );
    assert.equal(typeof r.constructorHighError, "string");
    assert.equal(typeof r.replayHighError, "string");
    assert.equal(r.heldAfter, 0);
    assert.equal(r.restored, true);
  } finally {
    await browser?.close();
    await server?.close();
    await rm(cache, { recursive: true, force: true });
  }
});
