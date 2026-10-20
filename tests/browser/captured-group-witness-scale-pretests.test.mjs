import test from "node:test";
import assert from "node:assert/strict";
// Fixed public scale regression. No PDF, records, source/reader authority or cap changes.
// Native omission oracles precede helper assertions. A resource limit is RED.
// No wall-clock threshold or inferred asymptotic complexity requirement.
import { createServer } from "vite";
import { chromium } from "playwright";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
const root = fileURLToPath(new URL("../../", import.meta.url));
for (const paintCount of [500, 634]) {
  // 634 matches a public synthetic marker fixture count, not private data.
  test(`captured group witness handles ${paintCount} paints and 19 groups within fixed caps`, async () => {
    let server, browser, cache;
    const external = [],
      browserErrors = [];
    let result;
    try {
      await mkdir(resolve(root, "work"), { recursive: true });
      cache = await mkdtemp(resolve(root, "work/witness-scale-cache-"));
      server = await createServer({
        configFile: false,
        root,
        cacheDir: cache,
        optimizeDeps: { noDiscovery: true },
        server: { host: "127.0.0.1", port: 0 },
        logLevel: "error",
      });
      await server.listen();
      const origin = server.resolvedUrls.local[0];
      browser = await chromium.launch({ headless: true });
      const page = await browser.newPage();
      page.on("pageerror", (e) => browserErrors.push(e.message));
      await page.route("**/*", (route) => {
        const u = new URL(route.request().url());
        if (u.origin !== new URL(origin).origin) {
          external.push(u.origin);
          return route.abort();
        }
        if (u.pathname === "/")
          return route.fulfill({
            contentType: "text/html",
            body: "<!doctype html><title>Public group scale</title>",
          });
        return route.continue();
      });
      await page.goto(origin);
      result = await page.evaluate(async (N) => {
        const W = 744,
          H = 1053,
          G = 19;
        const limits = {
          visits: 8_000_000,
          peakBytes: 128 * 1024 * 1024,
          readBytes: 512 * 1024 * 1024,
        };
        const out = {
          syntheticOnly: true,
          diagnosticBuffersExcludedFromHelperStats: true,
          sourceAuthority: false,
          width: W,
          height: H,
          groupCount: G,
          paintCount: N,
          limits,
        };
        const proto = CanvasRenderingContext2D.prototype;
        const native = Object.fromEntries(
          [
            "fillText",
            "strokeText",
            "fillRect",
            "clearRect",
            "getImageData",
            "putImageData",
            "save",
            "restore",
            "setTransform",
            "getTransform",
            "getLineDash",
          ].map((k) => [k, proto[k]]),
        );
        const canvases = [];
        const make = () => {
          const canvas = document.createElement("canvas");
          canvas.width = W;
          canvas.height = H;
          canvases.push(canvas);
          const c = canvas.getContext("2d", { willReadFrequently: true });
          if (!c) throw Error("NATIVE_CONTEXT_MISSING");
          return c;
        };
        const invoke = (k, c, args = []) => Reflect.apply(native[k], c, args);
        const white = (c) => {
          invoke("setTransform", c, [1, 0, 0, 1, 0, 0]);
          c.globalAlpha = 1;
          c.globalCompositeOperation = "source-over";
          c.filter = "none";
          c.shadowColor = "rgba(0,0,0,0)";
          c.fillStyle = "#ffffff";
          invoke("fillRect", c, [0, 0, W, H]);
        };
        const state = (c) => {
          invoke("setTransform", c, [1, 0, 0, 1, 0, 0]);
          c.globalAlpha = 1;
          c.globalCompositeOperation = "source-over";
          c.filter = "none";
          c.shadowColor = "rgba(0,0,0,0)";
          c.fillStyle = c.strokeStyle = "#121212";
          c.font = "bold 24px monospace";
          c.textBaseline = "alphabetic";
          c.textAlign = "left";
          c.lineWidth = 0.5;
          c.letterSpacing = "1px";
          c.wordSpacing = "1px";
        };
        const snapshot = (c) => ({
          size: [c.canvas.width, c.canvas.height],
          matrix: [...invoke("getTransform", c).toFloat64Array()],
          dash: invoke("getLineDash", c),
          properties: Object.fromEntries(
            [
              "font",
              "fontKerning",
              "fontStretch",
              "fontVariantCaps",
              "letterSpacing",
              "wordSpacing",
              "textAlign",
              "textBaseline",
              "direction",
              "textRendering",
              "fillStyle",
              "strokeStyle",
              "globalAlpha",
              "globalCompositeOperation",
              "filter",
              "shadowColor",
              "shadowBlur",
              "shadowOffsetX",
              "shadowOffsetY",
              "lineWidth",
              "lineCap",
              "lineJoin",
              "miterLimit",
              "lineDashOffset",
              "imageSmoothingEnabled",
              "imageSmoothingQuality",
            ].map((k) => [k, c[k]]),
          ),
        });
        const frame = (c) => new Uint8ClampedArray(invoke("getImageData", c, [0, 0, W, H]).data);
        const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
        const pixelDifferent = (a, b, p) => [0, 1, 2, 3].some((k) => a[4 * p + k] !== b[4 * p + k]);
        const paints = [],
          groups = [];
        for (let g = 0; g < G; g++) {
          const ids = [];
          for (const method of ["fillText", "strokeText"]) {
            ids.push(paints.length);
            paints.push({ method, args: ["H", 20 + (g % 9) * 75, 60 + Math.floor(g / 9) * 75] });
          }
          groups.push({ groupId: g, paintIds: ids, witnessPixels: [] });
        }
        for (let i = 0; paints.length < N; i++)
          paints.push({
            method: "fillRect",
            args: [20 + (i % 44) * 12, 400 + Math.floor(i / 44) * 12, 1, 1],
          });
        const render = (c, omit = -1, count = N) => {
          white(c);
          state(c);
          for (let id = 0; id < count; id++) {
            if (omit >= 0 && groups[omit].paintIds.includes(id)) continue;
            const p = paints[id];
            invoke(p.method, c, p.args);
          }
        };
        let observation,
          lease,
          actual,
          reference,
          finalF,
          executed = 0,
          expectedState;
        let stage = "native-oracle",
          helperStart;
        try {
          reference = make();
          const second = make();
          const started = performance.now();
          render(reference);
          finalF = frame(reference);
          render(second);
          out.native = {
            fullControlEqual: equal(finalF, frame(second)),
            opaque: finalF.every((v, i) => i % 4 !== 3 || v === 255),
            groups: [],
          };
          for (const g of groups) {
            render(second, g.groupId);
            // One omission frame at a time; never retain G full-frame arrays.
            const omitted = frame(second);
            let witness = -1;
            for (let p = 0; p < W * H; p++)
              if (pixelDifferent(finalF, omitted, p)) {
                witness = p;
                break;
              }
            if (witness >= 0) g.witnessPixels = [witness];
            out.native.groups.push({
              groupId: g.groupId,
              wholeGroupOmitted: g.paintIds.length === 2,
              witnessFound: witness >= 0,
            });
          }
          out.native.elapsedMs = performance.now() - started;
          second.canvas.width = second.canvas.height = 0;
          if (
            !out.native.fullControlEqual ||
            !out.native.opaque ||
            out.native.groups.some((g) => !g.witnessFound)
          ) {
            out.status = "native-prerequisite-incomplete";
            return out;
          }
          stage = "capability";
          const P = await import("/lib/trace/record-extract/page-support.ts");
          if (typeof P.beginCapturedGroupWitnessObservation !== "function") {
            out.status = "missing-capability";
            return out;
          }
          const owner = P.createPageSupportOwner(document);
          actual = make();
          white(actual);
          state(actual);
          out.actualInitiallyWhite = frame(actual).every((v) => v === 255);
          expectedState = snapshot(actual);
          lease = P.createPageCapture({ owner, width: W, height: H });
          helperStart = performance.now();
          stage = "begin";
          observation = P.beginCapturedGroupWitnessObservation({
            owner,
            context: actual,
            paintIds: paints.map((_, i) => i),
            groups,
            limits,
          });
          for (let id = 0; id < N; id++) {
            stage = "capture";
            const p = paints[id];
            const { paint } = lease.captureFrom({ id, method: p.method, args: p.args }, actual);
            stage = "append";
            observation.append(paint);
            invoke(p.method, actual, p.args);
            executed++;
          }
          stage = "finish";
          const receipt = observation.finish();
          out.receipt = {
            fullRGBAEqual: receipt.fullRGBAEqual,
            groups: receipt.groups.map((g) => ({
              groupId: g.groupId,
              status: g.status,
              differentWitnessPixels: g.differentWitnessPixels,
              checkedWitnessPixels: g.checkedWitnessPixels,
              outsideWitness: g.outsideWitness,
            })),
          };
          out.stats = observation.stats();
          out.status =
            out.receipt.fullRGBAEqual &&
            out.receipt.groups.length === G &&
            out.receipt.groups.every(
              (g, i) =>
                g.groupId === i &&
                g.status === "witnessed" &&
                g.differentWitnessPixels === 1 &&
                g.checkedWitnessPixels === 1 &&
                g.outsideWitness === "unknown",
            )
              ? "observed-public-scale"
              : "observation-incomplete";
        } catch (e) {
          out.error = String(e?.message ?? e);
          out.failedStage = stage;
          out.status =
            out.error === "PDF_RASTER_LIMIT"
              ? "practicality-incomplete-limit"
              : "observation-error";
        } finally {
          out.executedNativePaints = executed;
          if (helperStart !== undefined) out.helperElapsedMs = performance.now() - helperStart;
          try {
            if (observation) out.stats = observation.stats();
            if (actual) {
              render(reference, -1, executed);
              const expected = frame(reference);
              out.borrowedBeforeDispose = {
                size: [actual.canvas.width, actual.canvas.height],
                rgbaEqual: equal(frame(actual), expected),
                stateEqual: JSON.stringify(snapshot(actual)) === JSON.stringify(expectedState),
              };
              observation?.dispose();
              out.borrowedAfterDispose = {
                size: [actual.canvas.width, actual.canvas.height],
                rgbaEqual: equal(frame(actual), expected),
                stateEqual: JSON.stringify(snapshot(actual)) === JSON.stringify(expectedState),
              };
            } else observation?.dispose();
            if (observation) out.disposedStats = observation.stats();
          } catch (e) {
            out.cleanupError = String(e?.message ?? e);
          } finally {
            try {
              lease?.dispose();
            } finally {
              for (const c of canvases) c.width = c.height = 0;
              out.released = canvases.every((c) => c.width === 0 && c.height === 0);
            }
          }
        }
        return out;
      }, paintCount);
    } catch (e) {
      result = { status: "harness-error", error: String(e?.message ?? e) };
    } finally {
      await browser?.close();
      await server?.close();
      if (cache) await rm(cache, { recursive: true, force: true });
    }
    result.externalRequests = external.length;
    result.browserErrors = browserErrors;
    console.log("PUBLIC_GROUP_WITNESS_SCALE=" + JSON.stringify(result));
    // Do not count missing native premises, harness errors or LIMIT as a pass.
    assert.ok(result.native, "NATIVE PREMISE: independent full-page and omission oracles missing");
    assert.equal(result.native.fullControlEqual, true);
    assert.equal(result.native.opaque, true);
    assert.equal(result.native.groups.length, 19);
    assert.deepEqual(
      result.native.groups,
      Array.from({ length: 19 }, (_, groupId) => ({
        groupId,
        wholeGroupOmitted: true,
        witnessFound: true,
      })),
    );
    assert.equal(result.externalRequests, 0);
    assert.deepEqual(result.browserErrors, []);
    assert.deepEqual(result.limits, {
      visits: 8_000_000,
      peakBytes: 128 * 1024 * 1024,
      readBytes: 512 * 1024 * 1024,
    });
    assert.equal(result.width, 744);
    assert.equal(result.height, 1053);
    assert.equal(result.paintCount, paintCount);
    assert.equal(result.groupCount, 19);
    assert.equal(
      result.status,
      "observed-public-scale",
      `FIXED-CAP RED after native prerequisites: ${result.error ?? result.status} at ${result.failedStage ?? "unknown"}`,
    );
    assert.equal(result.error, undefined);
    assert.equal(result.actualInitiallyWhite, true);
    assert.equal(result.executedNativePaints, paintCount);
    assert.equal(result.receipt.fullRGBAEqual, true);
    assert.deepEqual(
      result.receipt.groups,
      Array.from({ length: 19 }, (_, groupId) => ({
        groupId,
        status: "witnessed",
        differentWitnessPixels: 1,
        checkedWitnessPixels: 1,
        outsideWitness: "unknown",
      })),
    );
    for (const name of ["borrowedBeforeDispose", "borrowedAfterDispose"])
      assert.deepEqual(result[name], { size: [744, 1053], rgbaEqual: true, stateEqual: true });
    for (const [stat, cap] of [
      ["visits", 8_000_000],
      ["peakBytes", 128 * 1024 * 1024],
      ["readBytes", 512 * 1024 * 1024],
    ]) {
      assert.ok(
        Number.isSafeInteger(result.stats[stat]) &&
          result.stats[stat] > 0 &&
          result.stats[stat] <= cap,
        stat,
      );
    }
    assert.equal(result.cleanupError, undefined);
    assert.equal(result.disposedStats.retainedBytes, 0);
    assert.equal(result.released, true);
  });
}
