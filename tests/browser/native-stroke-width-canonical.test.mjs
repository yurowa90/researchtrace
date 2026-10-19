// Synthetic source/native width contract, not parser border authorization.
// No tolerance, fround model, or caller-provided expected native width.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, origin, cache;
before(async () => {
  cache = await mkdtemp(resolve(tmpdir(), "p8-native-width-"));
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
  "minimum",
  "ordinary",
  "wrong-native",
  "own-getter",
  "mutated-source",
  "create-element-restore",
  "get-context-restore",
  "factory-mutates-native-width",
])
  test(`intrinsic native width canonicalization: ${mode}`, async () => {
    const tab = await browser.newPage(),
      external = [];
    await tab.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== new URL(origin).origin) {
        external.push(u.origin);
        return route.abort();
      }
      if (u.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Native width normalization</title>",
        });
      return route.continue();
    });
    try {
      await tab.goto(origin);
      const r = await tab.evaluate(async (mode) => {
        const { createRectClipObserver } =
          await import("/lib/trace/record-extract/rect-clip-observer.ts");
        const { createNativeGeometryOwner } =
          await import("/lib/trace/record-extract/native-geometry-owner.ts");
        const { OPS } = await import("/trace-pdfjs/6.3.289/pdf.mjs");
        const descriptor = Object.getOwnPropertyDescriptor(
          CanvasRenderingContext2D.prototype,
          "lineWidth",
        );
        const fresh = () => {
          const c = document.createElement("canvas");
          c.width = 128;
          c.height = 96;
          return c.getContext("2d", { willReadFrequently: true });
        };
        const oracle = fresh(),
          ctx = fresh(),
          control = fresh();
        const sourceWidth = mode === "ordinary" ? 1.1 : 0.525,
          scale = 1.25;
        // Pinned uniform minimum branch arithmetic, then real platform conversion.
        const multiplier = scale * sourceWidth < 1 ? 1 / (scale * sourceWidth) : 1;
        const requested = sourceWidth * multiplier;
        Reflect.apply(descriptor.set, oracle, [requested]);
        const canonical = Reflect.apply(descriptor.get, oracle, []);
        const actualInput = ["wrong-native", "own-getter"].includes(mode) ? 1.6 : requested;
        const source = {
          fnArray: [OPS.setLineWidth, OPS.constructPath],
          argsArray: [
            [sourceWidth],
            [
              OPS.stroke,
              [new Float32Array([0, 10, 20, 1, 50, 20])],
              new Float32Array([10, 20, 50, 20]),
            ],
          ],
        };
        const sourceBefore = JSON.stringify(source),
          viewport = { width: 128, height: 96, transform: [scale, 0, 0, -scale, 0, 96] };
        const frame = (c) => new Uint8ClampedArray(c.getImageData(0, 0, 128, 96).data);
        const init = (c) => {
          c.fillStyle = "#fff";
          c.fillRect(0, 0, 128, 96);
          c.setTransform(...viewport.transform);
          c.strokeStyle = "#000";
        };
        init(ctx);
        init(control);
        const nativeStroke = CanvasRenderingContext2D.prototype.stroke;
        const pathOriginal = globalThis.Path2D;
        let clip,
          owner,
          failed = false,
          error,
          geometry,
          nativeCount = 0,
          actualWidth;
        const original = function (...args) {
          nativeCount++;
          actualWidth = Reflect.apply(descriptor.get, this, []);
          return Reflect.apply(nativeStroke, this, args);
        };
        Object.defineProperty(ctx, "stroke", {
          value: original,
          configurable: true,
          writable: true,
        });
        const createDescriptor = Object.getOwnPropertyDescriptor(document, "createElement");
        const createElement = document.createElement;
        const scratches = [];
        let restoreCalls = 0,
          widthMutations = 0;
        const reentry = mode === "create-element-restore" || mode === "get-context-restore";
        const fail = () => {
          failed = true;
        };
        try {
          // Baseline uses precisely the same actual native width, including negatives.
          Reflect.apply(descriptor.set, control, [
            mode === "factory-mutates-native-width" ? 8 : actualInput,
          ]);
          const p = new Path2D();
          p.moveTo(10, 20);
          p.lineTo(50, 20);
          Reflect.apply(nativeStroke, control, [p]);
          clip = createRectClipObserver({
            source,
            OPS,
            viewport,
            ownerDocument: document,
            context: ctx,
            supportedGeometry: "source-paths",
            fail,
            restorationFailed: fail,
          });
          owner = createNativeGeometryOwner({
            context: ctx,
            fail,
            active: () => !failed,
            verify: (method, args) => clip.verifyGeometryCall(method, args),
            beforeGeometry: (e) => {
              geometry = e.geometry;
            },
          });
          clip.beforeOperation(0);
          owner.beforeOperation(0);
          Reflect.apply(descriptor.set, ctx, [sourceWidth]);
          clip.beforeOperation(1);
          owner.beforeOperation(1);
          const path = new Path2D();
          path.moveTo(10, 20);
          path.lineTo(50, 20);
          Reflect.apply(descriptor.set, ctx, [actualInput]);
          if (mode === "own-getter")
            Object.defineProperty(ctx, "lineWidth", { get: () => canonical, configurable: true });
          if (mode === "mutated-source") source.argsArray[0][0] = 0.526;
          if (reentry || mode === "factory-mutates-native-width")
            Object.defineProperty(document, "createElement", {
              configurable: true,
              writable: true,
              value: function (...args) {
                const element = Reflect.apply(createElement, this, args);
                if (args[0] === "canvas") {
                  scratches.push(element);
                  if (mode === "factory-mutates-native-width") {
                    widthMutations++;
                    Reflect.apply(descriptor.set, ctx, [8]);
                  } else if (mode === "create-element-restore") {
                    restoreCalls++;
                    clip.restore();
                  } else {
                    const getContext = element.getContext;
                    Object.defineProperty(element, "getContext", {
                      configurable: true,
                      value: function (...args) {
                        restoreCalls++;
                        clip.restore();
                        return Reflect.apply(getContext, this, args);
                      },
                    });
                  }
                }
                return element;
              },
            });
          ctx.stroke(path);
          clip.finish();
          owner.assertStable();
        } catch (e) {
          failed = true;
          error = e.message;
        } finally {
          owner?.restore();
          clip?.restore();
          if (createDescriptor) Object.defineProperty(document, "createElement", createDescriptor);
          else delete document.createElement;
        }
        const actual = frame(ctx),
          expected = frame(control);
        const result = {
          failed,
          scratchSizes: scratches.map((c) => [c.width, c.height]),
          restoreCalls,
          widthMutations,
          factoryRestored: document.createElement === createElement,
          error,
          requested,
          canonical,
          sourceWidth,
          actualWidth,
          nativeCount,
          geometry: geometry ? JSON.parse(JSON.stringify(geometry)) : null,
          frozen:
            !!geometry &&
            Object.isFrozen(geometry.pen) &&
            Object.isFrozen(geometry.pen.sourceTransform) &&
            Object.isFrozen(geometry.pen.nativeTransform),
          nativeEqual: actual.every((v, i) => v === expected[i]),
          sourceUnchanged: sourceBefore === JSON.stringify(source),
          restored:
            Path2D === pathOriginal &&
            ctx.stroke === original &&
            !Object.hasOwn(ctx, "save") &&
            !Object.hasOwn(ctx, "restore"),
        };
        delete ctx.lineWidth;
        delete ctx.stroke;
        // Observe product cleanup first; this cleanup cannot satisfy the assertion.
        for (const canvas of scratches) {
          delete canvas.getContext;
          canvas.width = canvas.height = 0;
        }
        for (const c of [ctx, control, oracle]) c.canvas.width = c.canvas.height = 0;
        return result;
      }, mode);
      assert.deepEqual(external, []);
      assert.equal(r.nativeCount, 1, "source rejection must preserve the one real native paint");
      assert.equal(r.nativeEqual, true);
      assert.equal(r.restored, true);
      if (mode === "create-element-restore" || mode === "get-context-restore") {
        assert.equal(r.restoreCalls, 1, "real scratch creation must execute the reentrant restore");
        assert.deepEqual(
          r.scratchSizes,
          [[0, 0]],
          "product must clear scratch even when restore precedes publication",
        );
        assert.equal(r.factoryRestored, true);
      }
      if (mode === "factory-mutates-native-width") {
        assert.equal(r.widthMutations, 1, "real factory must mutate the actual source context");
        assert.equal(r.actualWidth, 8, "original native stroke must see the changed width");
        assert.equal(r.sourceUnchanged, true);
        assert.equal(r.factoryRestored, true);
        assert.deepEqual(r.scratchSizes, [[0, 0]]);
      }
      if (mode === "minimum")
        assert.notEqual(
          r.canonical,
          r.requested,
          "PREREQUISITE: platform setter normalization must actually be exercised",
        );
      if (["minimum", "ordinary"].includes(mode)) {
        assert.equal(r.failed, false, JSON.stringify(r));
        assert.equal(r.sourceUnchanged, true);
        assert.equal(r.frozen, true);
        assert.equal(r.geometry.pen.sourceLineWidth, r.sourceWidth);
        assert.equal(r.geometry.pen.nativeLineWidth, r.canonical);
        assert.equal(r.actualWidth, r.canonical);
        assert.deepEqual(r.geometry.pen.sourceTransform, [1.25, 0, 0, -1.25, 0, 96]);
        assert.deepEqual(r.geometry.pen.nativeTransform, r.geometry.pen.sourceTransform);
        assert.equal(r.geometry.pen.minimumDeviceStroke, mode === "minimum");
      } else {
        assert.equal(r.failed, true);
        assert.equal(r.geometry, null, "invalid native/source pen must not reach normal callback");
      }
    } finally {
      await tab.close();
    }
  });
