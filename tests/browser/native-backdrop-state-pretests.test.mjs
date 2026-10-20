// Public native state regression only. No renderer/source/reader authority.
// Chief runs browsers. A missing native premise is not a product RED.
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
  cache = await mkdtemp(resolve(root, "work/native-backdrop-state-pretests-"));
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

async function observe() {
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
        body: "<!doctype html><title>Public native state pretest</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const result = await page.evaluate(async () => {
      const proto = CanvasRenderingContext2D.prototype;
      const native = Object.fromEntries(
        ["save", "restore", "stroke", "getImageData"].map((k) => [k, proto[k]]),
      );
      const descriptors = new Map(
        ["font", "letterSpacing", "wordSpacing"].map((k) => [
          k,
          Object.getOwnPropertyDescriptor(proto, k),
        ]),
      );
      const Path = Path2D,
        width = 128,
        height = 96;
      const canvases = [],
        sequence = [],
        out = {};
      let lease, support, observation;
      const getter = (c, k) => Reflect.apply(descriptors.get(k).get, c, []);
      const snapshot = (stage, c) =>
        sequence.push({
          stage,
          ...Object.fromEntries([...descriptors.keys()].map((k) => [k, getter(c, k)])),
        });
      const make = () => {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        canvases.push(canvas);
        const c = canvas.getContext("2d", { willReadFrequently: true });
        if (!c) throw Error("NATIVE PREREQUISITE: no context");
        c.fillStyle = "#ffffff";
        c.fillRect(0, 0, width, height);
        c.font = "16px sans-serif";
        c.strokeStyle = "#121212";
        c.lineWidth = 1;
        c.lineCap = "round";
        return c;
      };
      const frame = (c) => Reflect.apply(native.getImageData, c, [0, 0, width, height]).data;
      const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
      const changes = (a, b) => {
        const pixels = [];
        for (let p = 0; p < width * height; p++)
          if ([0, 1, 2, 3].some((k) => a[p * 4 + k] !== b[p * 4 + k])) pixels.push(p);
        return pixels;
      };
      const path = new Path();
      path.moveTo(20, 20);
      path.lineTo(100, 70);
      const draw = (c) => Reflect.apply(native.stroke, c, [path]);
      try {
        const saved = make(),
          plain = make();
        snapshot("initial", saved);
        Reflect.apply(native.save, saved, []);
        snapshot("active-save", saved);
        out.sequence = sequence;
        out.nativePremise =
          getter(saved, "letterSpacing") === "" && sequence[0].letterSpacing === "0px";
        if (!out.nativePremise) return out;
        const before = frame(saved);
        out.beforeEqual = equal(before, frame(plain));
        draw(saved);
        draw(plain);
        const expected = frame(saved);
        out.nativeFullRGBAEqual = equal(expected, frame(plain));
        out.expectedChanges = changes(before, expected);
        if (!out.beforeEqual || !out.nativeFullRGBAEqual || !out.expectedChanges.length) return out;

        const P = await import("/lib/trace/record-extract/page-support.ts");
        const owner = P.createPageSupportOwner(document),
          actual = make();
        lease = P.createPageCapture({ owner, width, height });
        // Keep actual and mirror in active-save state through native drawing.
        // Do not inject an empty string or shadow the native getter.
        Reflect.apply(native.save, actual, []);
        lease.mirrorState("save", [], actual, 0);
        out.actualSpacing = getter(actual, "letterSpacing");
        out.mirrorSpacing = getter(lease.context, "letterSpacing");
        out.actualWordSpacing = getter(actual, "wordSpacing");
        out.mirrorWordSpacing = getter(lease.context, "wordSpacing");
        if (out.actualSpacing !== "" || out.mirrorSpacing !== "") return out;
        const { paint } = lease.captureFrom({ id: 0, method: "stroke", args: [path] }, actual);
        const limits = { readBytes: 8 * 2 ** 20, peakBytes: 8 * 2 ** 20 };
        support = P.observePageSupport({
          owner,
          width,
          height,
          paints: [paint],
          mode: "reference",
          limits,
        });
        out.alphaBefore = {
          support: [...support.paints[0].support],
          clipped: [...support.paints[0].clipped],
          clipLoss: support.paints[0].clipLoss,
          overwrite: [...support.paints[0].opaqueOverwritePixels],
        };
        out.phase = "begin";
        observation = P.beginActualBackdropObservation({
          owner,
          support,
          paint,
          context: actual,
          limits: { ...limits, visits: width * height },
        });
        draw(actual);
        out.phase = "finish";
        const receipt = observation.finish();
        out.fullRGBAEqual = receipt.fullRGBAEqual;
        out.actualFullRGBAEqual = equal(frame(actual), expected);
        out.actualChanges = [...receipt.actualChanges];
        out.alphaAfter = {
          support: [...support.paints[0].support],
          clipped: [...support.paints[0].clipped],
          clipLoss: support.paints[0].clipLoss,
          overwrite: [...support.paints[0].opaqueOverwritePixels],
        };
      } catch (error) {
        out.error = String(error?.message ?? error);
      } finally {
        observation?.dispose();
        if (observation) out.retainedAfterDispose = observation.stats().retainedBytes;
        support?.dispose();
        lease?.dispose();
        for (const canvas of canvases) canvas.width = canvas.height = 0;
        out.released = canvases.every((c) => c.width === 0 && c.height === 0);
      }
      return out;
    });
    assert.deepEqual(external, [], "no external requests");
    assert.deepEqual(errors, [], "no browser page errors");
    return result;
  } finally {
    await page.close();
  }
}

test("native active-save letterSpacing state permits exact stroke backdrop replay", async () => {
  const value = await observe();
  console.log("PUBLIC_NATIVE_BACKDROP_STATE=" + JSON.stringify(value));
  assert.equal(
    value.nativePremise,
    true,
    "NATIVE PREMISE NOT REPRODUCED (not product RED): active native save must produce empty letterSpacing",
  );
  assert.equal(value.beforeEqual, true);
  assert.equal(value.nativeFullRGBAEqual, true);
  assert.ok(value.expectedChanges.length > 0);
  assert.equal(value.actualSpacing, "", "actual native state premise");
  assert.equal(value.mirrorSpacing, "", "owned mirror state premise");
  assert.equal(value.error, undefined, `STROKE REPLAY RED at ${value.phase}: ${value.error}`);
  assert.equal(value.fullRGBAEqual, true);
  assert.equal(value.actualFullRGBAEqual, true);
  assert.deepEqual(value.actualChanges, value.expectedChanges);
  assert.deepEqual(value.alphaAfter, value.alphaBefore);
  assert.equal(value.retainedAfterDispose, 0);
  assert.equal(value.released, true);
});
