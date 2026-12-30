// Public native state regression only. No renderer/source/reader authority.
// Chief runs browsers. A missing native premise is not a product RED.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

import { orderedHeaderCandidate } from "../../scripts/p8-ordered-header-candidate.mjs";
const full = process.env.P8_TEST_LOCAL_BACKDROP === "3";
const tight = full || process.env.P8_TEST_LOCAL_BACKDROP === "2";
const packed = tight || process.env.P8_TEST_LOCAL_BACKDROP === "1";
const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, cache, origin;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/native-backdrop-state-pretests-"));
  server = await createServer({
    configFile: false,
    envDir: false,
    plugins: packed
      ? [
          orderedHeaderCandidate({
            root,
            enabled: true,
            bindHeader: true,
            packBackdrop: true,
            tightBackdrop: tight,
          }),
        ]
      : [],
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    server: { host: "127.0.0.1", port: 0, hmr: false },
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

async function observe(mode = "normal") {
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
    const options = { mode, tight, full };
    const result = await page.evaluate(async ({ mode, tight, full }) => {
      const proto = CanvasRenderingContext2D.prototype;
      const native = Object.fromEntries(
        [
          "save",
          "restore",
          "stroke",
          "getImageData",
          "putImageData",
          "getTransform",
          "setTransform",
        ].map((k) => [k, proto[k]]),
      );
      const descriptors = new Map(
        ["font", "letterSpacing", "wordSpacing", "strokeStyle", "lineWidth"].map((k) => [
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
        c.direction = "ltr";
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
      const mixedKey =
        mode === "mixed-letter" ? "letterSpacing" : mode === "mixed-word" ? "wordSpacing" : null;
      const applyMixed = (c) => {
        if (!mixedKey) return;
        const setter = descriptors.get(mixedKey).set;
        Reflect.apply(setter, c, ["1px"]);
        const intermediate = getter(c, mixedKey);
        Reflect.apply(setter, c, ["0px"]);
        return { intermediate, final: getter(c, mixedKey) };
      };
      const expectedLetter = mixedKey === "letterSpacing" ? "0px" : "";
      const expectedWord = mixedKey === "wordSpacing" ? "0px" : "";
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
        if (mixedKey) {
          out.mixedSequence = applyMixed(saved);
          snapshot("active-save-after-one-to-zero", saved);
          out.mixedPremise =
            out.mixedSequence.intermediate === "1px" &&
            getter(saved, "letterSpacing") === expectedLetter &&
            getter(saved, "wordSpacing") === expectedWord;
          if (!out.mixedPremise) return out;
        }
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
        if (mixedKey) {
          out.actualMixedSequence = applyMixed(actual);
          out.mirrorMixedSequence = applyMixed(lease.context);
        }
        out.actualSpacing = getter(actual, "letterSpacing");
        out.mirrorSpacing = getter(lease.context, "letterSpacing");
        out.actualWordSpacing = getter(actual, "wordSpacing");
        out.mirrorWordSpacing = getter(lease.context, "wordSpacing");
        if (out.actualSpacing !== expectedLetter || out.mirrorSpacing !== expectedLetter)
          return out;
        if (
          mixedKey &&
          (out.actualWordSpacing !== expectedWord || out.mirrorWordSpacing !== expectedWord)
        )
          return out;
        let { paint } = lease.captureFrom({ id: 0, method: "stroke", args: [path] }, actual);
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
        const input = () => ({
          owner,
          support,
          paint,
          context: actual,
          limits: {
            ...limits,
            peakBytes: tight ? width * height * 4 * (full ? 11.25 : 6) + 4096 : limits.peakBytes,
            visits: width * height,
          },
        });
        if (mode !== "normal" && !mixedKey) {
          // Prove this exact context/capture can complete before injecting the fault.
          out.phase = "control-begin";
          observation = P.beginActualBackdropObservation(input());
          draw(actual);
          out.phase = "control-finish";
          const control = observation.finish();
          out.controlFullRGBA = control.fullRGBAEqual && equal(frame(actual), expected);
          observation.dispose();
          observation = undefined;
          Reflect.apply(native.putImageData, actual, [
            new ImageData(new Uint8ClampedArray(before), width, height),
            0,
            0,
          ]);
          out.controlBackdropReset = equal(frame(actual), before);
          if (!out.controlFullRGBA || !out.controlBackdropReset) return out;
        }
        const mutate = (key, value) => {
          const previous = getter(actual, key);
          Reflect.apply(descriptors.get(key).set, actual, [value]);
          const next = getter(actual, key);
          out.mutation = { key, previous, next, changed: previous !== next, requested: value };
        };
        if (mode === "spacing-before") mutate("letterSpacing", "2px");
        if (mode === "stroke-style") mutate("strokeStyle", "#345678");
        if (mode === "line-width") mutate("lineWidth", 2);
        if (mode === "transform") {
          const matrix = () => {
            const t = Reflect.apply(native.getTransform, actual, []);
            return [t.a, t.b, t.c, t.d, t.e, t.f];
          };
          const previous = matrix();
          Reflect.apply(native.setTransform, actual, [1, 0, 0, 1, 1, 0]);
          const next = matrix();
          out.mutation = {
            key: "transform",
            previous,
            next,
            changed: previous.some((v, i) => v !== next[i]),
          };
        }
        if (mode === "own-shadow" || mode === "text-paint") {
          out.phase = "adversarial-capture";
          if (mode === "own-shadow") {
            Object.defineProperty(actual, "letterSpacing", { configurable: true, value: "2px" });
            out.shadow = {
              own: Object.getOwnPropertyDescriptor(actual, "letterSpacing").value,
              native: getter(actual, "letterSpacing"),
            };
          }
          const method = mode === "text-paint" ? "fillText" : "stroke";
          out.captureMethod = method;
          ({ paint } = lease.captureFrom(
            {
              id: 1,
              method,
              args: method === "fillText" ? ["A", 20, 20] : [path],
            },
            actual,
          ));
          out.capturedMirrorSpacing = getter(lease.context, "letterSpacing");
          support.dispose();
          support = P.observePageSupport({
            owner,
            width,
            height,
            paints: [paint],
            mode: "reference",
            limits,
          });
          out.adversarialSupportCount = support.paints[0].support.length;
        }
        out.phase = "begin";
        observation = P.beginActualBackdropObservation(input());
        out.beginSucceeded = true;
        draw(actual);
        if (mode === "spacing-after") mutate("letterSpacing", "2px");
        if (mode === "wrong-rgba") {
          const changedFrame = new Uint8ClampedArray(frame(actual));
          out.rgbaBeforeTamperEqual = equal(changedFrame, expected);
          changedFrame[0] = 0;
          Reflect.apply(native.putImageData, actual, [
            new ImageData(changedFrame, width, height),
            0,
            0,
          ]);
          out.rgbaTamperObserved = !equal(frame(actual), expected);
        }
        out.phase = "finish";
        const receipt = observation.finish();
        out.fullRGBAEqual = receipt.fullRGBAEqual;
        out.actualFullRGBAEqual = equal(frame(actual), expected);
        out.actualChanges = [...receipt.actualChanges];
        out.peakUnits = (observation.stats().peakBytes - 4096) / (width * height * 4);
        out.fixed = [receipt.actualChanges, receipt.unclippedChanges, receipt.clipAffected].every(
          (a) => Object.isFrozen(a) && a.every((x, i) => !i || x > a[i - 1]),
        );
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
    }, options);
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
  assert.equal(value.peakUnits, full ? 11.25 : tight ? 6 : packed ? 14 : 19);
  assert.equal(value.fixed, true);
  assert.deepEqual(value.actualChanges, value.expectedChanges);
  assert.deepEqual(value.alphaAfter, value.alphaBefore);
  assert.equal(value.retainedAfterDispose, 0);
  assert.equal(value.released, true);
});

for (const mode of ["mixed-letter", "mixed-word"]) {
  test(`native active-save ${mode} spacing permits exact stroke backdrop replay`, async () => {
    const value = await observe(mode);
    console.log("PUBLIC_NATIVE_BACKDROP_MIXED_STATE=" + JSON.stringify({ mode, ...value }));
    assert.equal(value.nativePremise, true, "NATIVE PREMISE failure is not product RED");
    assert.equal(value.mixedPremise, true, "mixed native getter premise is required");
    for (const sequence of [
      value.mixedSequence,
      value.actualMixedSequence,
      value.mirrorMixedSequence,
    ])
      assert.deepEqual(sequence, { intermediate: "1px", final: "0px" });
    const letter = mode === "mixed-letter" ? "0px" : "";
    const word = mode === "mixed-word" ? "0px" : "";
    assert.equal(value.actualSpacing, letter);
    assert.equal(value.mirrorSpacing, letter);
    assert.equal(value.actualWordSpacing, word);
    assert.equal(value.mirrorWordSpacing, word);
    assert.equal(value.beforeEqual, true);
    assert.equal(value.nativeFullRGBAEqual, true);
    assert.ok(value.expectedChanges.length > 0);
    assert.equal(
      value.error,
      undefined,
      `MIXED STROKE REPLAY RED at ${value.phase}: ${value.error}`,
    );
    assert.equal(value.fullRGBAEqual, true);
    assert.equal(value.actualFullRGBAEqual, true);
    assert.deepEqual(value.actualChanges, value.expectedChanges);
    assert.deepEqual(value.alphaAfter, value.alphaBefore);
    assert.equal(value.retainedAfterDispose, 0);
    assert.equal(value.released, true);
  });
}

for (const mode of [
  "spacing-before",
  "spacing-after",
  "stroke-style",
  "line-width",
  "transform",
  "text-paint",
  "own-shadow",
  "wrong-rgba",
]) {
  test(`native active-save backdrop rejects ${mode} after an exact successful control`, async () => {
    const value = await observe(mode);
    console.log("PUBLIC_NATIVE_BACKDROP_STATE_REFUSAL=" + JSON.stringify({ mode, ...value }));
    assert.equal(value.nativePremise, true, "NATIVE PREMISE failure is not product RED");
    assert.equal(value.beforeEqual, true);
    assert.equal(value.nativeFullRGBAEqual, true);
    assert.equal(value.actualSpacing, "");
    assert.equal(value.mirrorSpacing, "");
    assert.equal(
      value.controlFullRGBA,
      true,
      "unmodified identical context/capture must first finish",
    );
    assert.equal(value.controlBackdropReset, true);
    if (
      ["spacing-before", "spacing-after", "stroke-style", "line-width", "transform"].includes(mode)
    ) {
      assert.equal(value.mutation?.changed, true, "native getter must prove the injected change");
      if (mode !== "transform") assert.equal(value.mutation.next, value.mutation.requested);
    }
    if (mode === "own-shadow") {
      assert.deepEqual(value.shadow, { own: "2px", native: "" });
      assert.equal(value.capturedMirrorSpacing, "2px");
    }
    if (mode === "text-paint") {
      assert.equal(value.captureMethod, "fillText");
      assert.ok(
        value.adversarialSupportCount > 0,
        "actual text capture/support must precede method refusal",
      );
    }
    if (mode === "wrong-rgba") {
      assert.equal(value.rgbaBeforeTamperEqual, true);
      assert.equal(value.rgbaTamperObserved, true);
    }
    const afterBegin = mode === "spacing-after" || mode === "wrong-rgba";
    assert.equal(
      value.phase,
      afterBegin ? "finish" : "begin",
      "reject only at the intended guard stage",
    );
    if (afterBegin) assert.equal(value.beginSucceeded, true);
    assert.equal(value.error, "PDF_PIXEL_INK_NOT_VERIFIED");
    assert.equal(value.fullRGBAEqual, undefined, "no receipt after refusal");
    assert.equal(value.released, true);
    if (afterBegin) assert.equal(value.retainedAfterDispose, 0);
  });
}
