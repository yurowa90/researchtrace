// Public native forwarding faults only; no source/font/clip/reader authority.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
const ERROR = "PDF_NATIVE_TRANSFORM_NOT_VERIFIED";
let server, browser, cache, origin;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/transform-final-boundary-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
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
async function run(kind) {
  const page = await browser.newPage(),
    external = [],
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== new URL(origin).origin) {
      external.push(u.origin);
      return route.abort();
    }
    if (u.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Native final boundary</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const r = await page.evaluate(async (kind) => {
      const proto = CanvasRenderingContext2D.prototype;
      const names = [
        "transform",
        "translate",
        "scale",
        "rotate",
        "setTransform",
        "resetTransform",
        "save",
        "restore",
        "getTransform",
      ];
      const descriptors = new Map(names.map((k) => [k, Object.getOwnPropertyDescriptor(proto, k)]));
      const native = Object.fromEntries([...descriptors].map(([k, d]) => [k, d.value]));
      const nativeRead = proto.getImageData,
        nativeFill = proto.fillRect;
      const canvases = [],
        labels = new WeakMap(),
        events = [];
      let tracker,
        source,
        target,
        watch,
        phase = "native-premise",
        replacement;
      const r = { kind };
      const call = (c, k, args = []) => Reflect.apply(native[k], c, args);
      const matrix = (c) => {
        const m = call(c, "getTransform");
        return [m.a, m.b, m.c, m.d, m.e, m.f];
      };
      const frame = (c) => Array.from(Reflect.apply(nativeRead, c, [0, 0, 64, 48]).data);
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const make = () => {
        const canvas = document.createElement("canvas");
        canvas.width = 64;
        canvas.height = 48;
        canvases.push(canvas);
        const c = canvas.getContext("2d", { willReadFrequently: true });
        c.fillStyle = "#ffffff";
        Reflect.apply(nativeFill, c, [0, 0, 64, 48]);
        c.fillStyle = "#123456";
        return c;
      };
      const caught = (fn) => {
        try {
          fn();
          return null;
        } catch (e) {
          return String(e?.message ?? e);
        }
      };
      const ops = [
        ["translate", [13.25, 9.5]],
        ["scale", [0.75, 0.625]],
      ];
      try {
        const oracle = make(),
          changed = make();
        for (const [k, a] of ops) {
          call(oracle, k, a);
          call(changed, k, a);
        }
        call(changed, "translate", [1, 0]);
        const expected = matrix(oracle),
          changedExpected = matrix(changed);
        r.nativePremise = !same(expected, changedExpected) && same(frame(oracle), frame(changed));
        source = make();
        target = make();
        labels.set(source, "source");
        labels.set(target, "target");
        const sourceInitial = frame(source),
          targetInitial = frame(target);
        for (const [key, d] of descriptors)
          Object.defineProperty(proto, key, {
            ...d,
            value: function (...args) {
              const label = labels.get(this);
              const value = Reflect.apply(d.value, this, args);
              if (label)
                events.push({
                  phase,
                  receiver: label,
                  method: key,
                  args: [...args],
                  completed: true,
                });
              if (key === "getTransform" && this === source && watch) {
                watch.count++;
                if (watch.action && watch.count === watch.trigger) {
                  const action = watch.action;
                  watch.action = undefined;
                  watch.fired++;
                  watch.eventIndex = events.length - 1;
                  action();
                }
              }
              return value;
            },
          });
        const P = await import("/lib/trace/record-extract/native-transform-recipe.ts");
        phase = "observe";
        tracker = P.observeNativeTransforms({
          context: source,
          limits: { nodes: 64, depth: 64, bytes: 1024 * 1024, visits: 100000 },
        });
        phase = "source-paints";
        for (const [k, a] of ops) Reflect.apply(source[k], source, a);
        const token = P.captureNativeTransform(source);
        phase = "control";
        watch = { count: 0, fired: 0 };
        if (kind === "replay-final-source-getter")
          P.replayNativeTransform(token, target, { visits: 10000 });
        else {
          P.captureNativeTransform(source);
          P.replayNativeTransform(token, target, { visits: 10000 });
        }
        // Capture control must be calibrated separately from its replay.
        if (kind === "capture-final-descriptor") {
          phase = "capture-calibration";
          watch = { count: 0, fired: 0 };
          P.captureNativeTransform(source);
        }
        const measured = watch.count;
        watch = undefined;
        r.control =
          measured > 0 &&
          same(matrix(source), expected) &&
          same(matrix(target), expected) &&
          same(frame(source), sourceInitial) &&
          same(frame(target), targetInitial);
        r.measured = measured;
        if (!r.control) throw Error("NORMAL_NATIVE_CONTROL_NOT_ESTABLISHED");
        phase = "fault";
        watch = {
          count: 0,
          fired: 0,
          trigger: measured,
          action() {
            r.faultBoundary = {
              event: events.at(-1),
              targetCalls: events.filter(
                (e) =>
                  e.phase === "fault" && e.receiver === "target" && e.method !== "getTransform",
              ),
            };
            if (kind === "replay-final-source-getter") {
              // Native operation occurs after the source getter acquired its return value.
              Reflect.apply(proto.translate, target, [1, 0]);
            } else {
              replacement = function (...args) {
                return Reflect.apply(native.transform, this, args);
              };
              Object.defineProperty(source, "transform", {
                configurable: true,
                writable: true,
                value: replacement,
              });
            }
          },
        };
        r.returned = false;
        r.firstError = caught(() => {
          if (kind === "replay-final-source-getter")
            P.replayNativeTransform(token, target, { visits: 10000 });
          else P.captureNativeTransform(source);
          r.returned = true;
        });
        r.fault = { fired: watch.fired, observed: watch.count, eventIndex: watch.eventIndex };
        watch = undefined;
        r.faultEvents = events.filter((e) => e.phase === "fault");
        r.sourceUnchanged =
          same(matrix(source), expected) &&
          same(frame(source), sourceInitial) &&
          source.fillStyle === "#123456";
        r.targetExpected =
          same(
            matrix(target),
            kind === "replay-final-source-getter" ? changedExpected : expected,
          ) &&
          same(frame(target), targetInitial) &&
          target.fillStyle === "#123456";
        phase = "retry";
        r.retryCaptureError = caught(() => P.captureNativeTransform(source));
        r.retryReplayError = caught(() =>
          P.replayNativeTransform(token, target, { visits: 10000 }),
        );
        r.retryEvents = events.filter((e) => e.phase === "retry");
        phase = "dispose";
        tracker.dispose();
        r.retained = tracker.stats().retainedBytes;
        r.foreignPreserved =
          kind !== "capture-final-descriptor" ||
          Object.getOwnPropertyDescriptor(source, "transform")?.value === replacement;
        r.dimensionsPreserved = [source, target].every(
          (c) => c.canvas.width === 64 && c.canvas.height === 48,
        );
        r.disposePreserved =
          same(matrix(source), expected) &&
          same(
            matrix(target),
            kind === "replay-final-source-getter" ? changedExpected : expected,
          ) &&
          same(frame(source), sourceInitial) &&
          same(frame(target), targetInitial);
        r.sourceCalls = events.filter(
          (e) => e.phase === "source-paints" && e.method !== "getTransform",
        );
        r.controlCalls = events.filter(
          (e) => e.phase === "control" && e.receiver === "target" && e.method !== "getTransform",
        );
      } catch (e) {
        r.error = String(e?.message ?? e);
        r.stage = phase;
      } finally {
        watch = undefined;
        try {
          tracker?.dispose();
        } finally {
          for (const [k, d] of descriptors) Object.defineProperty(proto, k, d);
          for (const c of canvases) c.width = c.height = 0;
          r.released = canvases.every((c) => c.width === 0 && c.height === 0);
        }
      }
      return r;
    }, kind);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    return r;
  } finally {
    await page.close();
  }
}
for (const kind of ["replay-final-source-getter", "capture-final-descriptor"])
  test(`native transform final boundary: ${kind}`, async () => {
    const r = await run(kind);
    console.log("PUBLIC_TRANSFORM_FINAL_BOUNDARY=" + JSON.stringify(r));
    assert.equal(r.nativePremise, true);
    assert.equal(r.error, undefined);
    assert.equal(r.control, true);
    assert.ok(r.measured > 0);
    assert.equal(r.fault.fired, 1);
    assert.ok(r.fault.observed >= r.measured);
    assert.deepEqual(
      r.sourceCalls.map((e) => [e.receiver, e.method, e.args]),
      [
        ["source", "translate", [13.25, 9.5]],
        ["source", "scale", [0.75, 0.625]],
      ],
    );
    assert.deepEqual(
      r.controlCalls.map((e) => [e.method, e.args]),
      [
        ["resetTransform", []],
        ["translate", [13.25, 9.5]],
        ["scale", [0.75, 0.625]],
      ],
    );
    assert.equal(r.faultBoundary.event.receiver, "source");
    assert.equal(r.faultBoundary.event.method, "getTransform");
    assert.equal(r.faultBoundary.event.completed, true);
    assert.deepEqual(
      r.faultBoundary.targetCalls.map((e) => [e.method, e.args]),
      kind === "replay-final-source-getter"
        ? [
            ["resetTransform", []],
            ["translate", [13.25, 9.5]],
            ["scale", [0.75, 0.625]],
          ]
        : [],
    );
    assert.equal(r.firstError, ERROR);
    assert.equal(r.returned, false);
    assert.equal(r.retryCaptureError, ERROR);
    assert.equal(r.retryReplayError, ERROR);
    assert.deepEqual(r.retryEvents, []);
    assert.equal(r.sourceUnchanged, true);
    assert.equal(r.targetExpected, true);
    assert.equal(r.foreignPreserved, true);
    assert.equal(r.dimensionsPreserved, true);
    assert.equal(r.disposePreserved, true);
    assert.equal(r.retained, 0);
    assert.equal(r.released, true);
  });
