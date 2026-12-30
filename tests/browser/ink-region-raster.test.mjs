import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";

// Both modes retain the full native census. Only frequent/CPU cases certify
// owned support. Capsule containment is diagnostic, not a universal raster law
// or graphics/marker approval; the former assertion remains in Git history.
test("P8 CPU owned line support matches native alpha across the full raster census", async () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  await mkdir(resolve(root, "work/p8-review"), { recursive: true });
  const cache = await mkdtemp(resolve(root, "work/raster-browser-cache-"));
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
      if (new URL(route.request().url()).origin !== origin) {
        external++;
        return route.abort();
      }
      if (new URL(route.request().url()).pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public raster model gate</title>",
        });
      return route.continue();
    });
    await page.goto(origin);
    const result = await page.evaluate(async () => {
      const { mayShareCapsuleBox } = await import("/lib/trace/record-extract/ink-region.ts");
      const P = await import("/lib/trace/record-extract/page-support.ts");
      const nativeStroke = CanvasRenderingContext2D.prototype.stroke;
      const nativeRead = CanvasRenderingContext2D.prototype.getImageData;
      const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
      const state = (c) => {
        const t = c.getTransform();
        return JSON.stringify([
          t.a,
          t.b,
          t.c,
          t.d,
          t.e,
          t.f,
          c.getLineDash(),
          ...[
            "lineWidth",
            "lineCap",
            "lineJoin",
            "miterLimit",
            "lineDashOffset",
            "strokeStyle",
            "fillStyle",
            "globalAlpha",
            "globalCompositeOperation",
            "filter",
            "shadowColor",
            "shadowBlur",
            "shadowOffsetX",
            "shadowOffsetY",
            "font",
            "letterSpacing",
            "wordSpacing",
          ].map((key) => c[key]),
        ]);
      };
      const ownedFailures = [];
      const canvases = [];
      let ownedCases = 0,
        nativeCalls = 0,
        releasedScratches = 0,
        observedEscapes = 0;
      const failures = [];
      const violationsByMode = { default: 0, frequent: 0 };
      let violations = 0;
      let cases = 0,
        inkPixels = 0;
      for (const willReadFrequently of [false, true]) {
        const canvas = Object.assign(document.createElement("canvas"), { width: 64, height: 64 });
        canvases.push(canvas);
        const context = canvas.getContext("2d", { willReadFrequently });
        if (!context) throw new Error("NATIVE_CONTEXT_MISSING");
        for (const width of [0.5, 1, 1.5, 2.4, 6])
          for (const [dx, dy] of [
            [1, 0.1],
            [1, 0.5],
            [1, 1],
            [0.2, 1],
          ])
            for (const offset of [0, 0.25, 0.5, 0.75]) {
              cases++;
              context.clearRect(0, 0, 64, 64);
              const p = [20 + offset, 20 + offset / 3];
              const q = [p[0] + 20 * dx, p[1] + 20 * dy];
              const path = new Path2D();
              path.moveTo(...p);
              path.lineTo(...q);
              Object.assign(context, { lineWidth: width, lineCap: "round", strokeStyle: "#000" });
              const nativeReturn = Reflect.apply(nativeStroke, context, [path]);
              const capsule = { p, q, r: Math.max(width, 1) / 2 };
              const { data } = context.getImageData(0, 0, 64, 64);
              const support = [],
                escapes = [];
              for (let y = 0; y < 64; y++)
                for (let x = 0; x < 64; x++) {
                  if (!data[(y * 64 + x) * 4 + 3]) continue;
                  inkPixels++;
                  support.push(y * 64 + x);
                  if (!mayShareCapsuleBox(capsule, [x + 0.5, y + 0.5, x + 0.5, y + 0.5])) {
                    violations++;
                    violationsByMode[willReadFrequently ? "frequent" : "default"]++;
                    escapes.push(y * 64 + x);
                    if (failures.length < 20)
                      failures.push({
                        willReadFrequently,
                        width,
                        dx,
                        dy,
                        offset,
                        x,
                        y,
                        alpha: data[(y * 64 + x) * 4 + 3],
                      });
                  }
                }
              if (willReadFrequently) {
                ownedCases++;
                const actualCanvas = Object.assign(document.createElement("canvas"), {
                  width: 64,
                  height: 64,
                });
                canvases.push(actualCanvas);
                const actual = actualCanvas.getContext("2d", { willReadFrequently: true });
                if (!actual) throw new Error("OWNED_CONTEXT_MISSING");
                Object.assign(actual, { lineWidth: width, lineCap: "round", strokeStyle: "#000" });
                const beforeState = state(actual),
                  originalOwn = Object.getOwnPropertyDescriptor(actual, "stroke");
                let calls = 0,
                  returned,
                  exactArgs = false,
                  lease,
                  observed;
                const scratches = [];
                const factory = document.createElement;
                const factoryOwn = Object.getOwnPropertyDescriptor(document, "createElement");
                try {
                  Object.defineProperty(actual, "stroke", {
                    configurable: true,
                    writable: true,
                    value(...args) {
                      calls++;
                      exactArgs = this === actual && args.length === 1 && args[0] === path;
                      returned = Reflect.apply(nativeStroke, this, args);
                      return returned;
                    },
                  });
                  const wrapper = actual.stroke;
                  Object.defineProperty(document, "createElement", {
                    configurable: true,
                    value(...args) {
                      const c = Reflect.apply(factory, this, args);
                      if (String(args[0]).toLowerCase() === "canvas") scratches.push(c);
                      return c;
                    },
                  });
                  lease = P.createPageCapture({ width: 64, height: 64 });
                  const paint = lease.captureFrom(
                    { id: 0, method: "stroke", args: [path] },
                    actual,
                  ).paint;
                  const captureKept =
                    calls === 0 &&
                    state(actual) === beforeState &&
                    Reflect.apply(nativeRead, actual, [0, 0, 64, 64]).data.every((v) => v === 0);
                  const actualReturn = actual.stroke(path);
                  observed = P.observePageSupport({
                    width: 64,
                    height: 64,
                    paints: [paint],
                    mode: "reference",
                    limits: { readBytes: 4 * 2 ** 20, peakBytes: 4 * 2 ** 20 },
                  });
                  const ink = observed.paints[0];
                  const checks = {
                    captureKept,
                    exactSupport:
                      observed.paints.length === 1 && ink.id === 0 && equal(ink.support, support),
                    exactClipped: equal(ink.clipped, support) && ink.clipLoss === 0,
                    fullRGBA: equal(Reflect.apply(nativeRead, actual, [0, 0, 64, 64]).data, data),
                    nativeCall:
                      calls === 1 &&
                      exactArgs &&
                      actualReturn === nativeReturn &&
                      returned === nativeReturn,
                    state: state(actual) === beforeState && state(context) === beforeState,
                    wrapper: actual.stroke === wrapper,
                    escapes: escapes.every((pixel) => ink.support.includes(pixel)),
                  };
                  nativeCalls += calls;
                  observedEscapes += escapes.length;
                  if (Object.values(checks).some((ok) => !ok))
                    ownedFailures.push({ width, dx, dy, offset, checks });
                } finally {
                  try {
                    observed?.dispose();
                  } finally {
                    try {
                      lease?.dispose();
                    } finally {
                      if (factoryOwn) Object.defineProperty(document, "createElement", factoryOwn);
                      else delete document.createElement;
                      if (originalOwn) Object.defineProperty(actual, "stroke", originalOwn);
                      else delete actual.stroke;
                      if (scratches.some((c) => c.width !== 0 || c.height !== 0))
                        ownedFailures.push({ width, dx, dy, offset, cleanup: false });
                      releasedScratches += scratches.length;
                      if (actual.stroke !== nativeStroke)
                        ownedFailures.push({ width, dx, dy, offset, restored: false });
                      actualCanvas.width = actualCanvas.height = 0;
                    }
                  }
                }
              }
            }
        canvas.width = canvas.height = 0;
      }
      return {
        cases,
        inkPixels,
        violations,
        violationsByMode,
        failures,
        ownedCases,
        nativeCalls,
        ownedFailures,
        observedEscapes,
        releasedScratches,
        released: canvases.every((c) => c.width === 0 && c.height === 0),
      };
    });
    await writeFile(
      resolve(root, "work/p8-review/line-raster-model-result.json"),
      JSON.stringify(result),
    );
    assert.equal(external, 0);
    assert.equal(result.cases, 160);
    assert.ok(result.inkPixels > 0);
    assert.equal(result.ownedCases, 80);
    assert.equal(result.nativeCalls, 80);
    assert.deepEqual(result.ownedFailures, []);
    assert.equal(result.observedEscapes, result.violationsByMode.frequent);
    assert.ok(result.releasedScratches >= 80);
    assert.equal(result.released, true);
  } finally {
    await browser?.close();
    await server?.close();
    await rm(cache, { recursive: true, force: true });
  }
});
