// Public native transform-only pretests. No source/font/clip/reader authority.
// Chief runs Chromium. Numeric DOMMatrix snapshots are comparison data, not tokens.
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
  cache = await mkdtemp(resolve(root, "work/native-transform-recipe-"));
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
async function run(branch) {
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
        body: "<!doctype html><title>Native transform recipe</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const r = await page.evaluate(async (branch) => {
      const canvases = [],
        proto = CanvasRenderingContext2D.prototype;
      const names = [
        "translate",
        "scale",
        "save",
        "restore",
        "getTransform",
        "setTransform",
        "strokeRect",
        "getImageData",
      ];
      const native = Object.fromEntries(names.map((k) => [k, proto[k]]));
      const make = () => {
        const c = document.createElement("canvas");
        c.width = 240;
        c.height = 240;
        canvases.push(c);
        return c.getContext("2d", { willReadFrequently: true });
      };
      const call = (c, k, args = []) => Reflect.apply(native[k], c, args);
      const matrix = (c) => {
        const m = call(c, "getTransform");
        return [m.a, m.b, m.c, m.d, m.e, m.f];
      };
      const ops = [
        ["translate", [48, 142.2750244140625]],
        ["scale", [0.4285714030265808, 1]],
        ["scale", [0.65625, 0.65625]],
      ];
      const apply = (c) => {
        for (const [k, args] of ops) call(c, k, args);
      };
      const draw = (c) => {
        c.strokeStyle = "#121212";
        c.lineWidth = 1;
        call(c, "strokeRect", [0, -80, 190, 90]);
        return call(c, "getImageData", [0, 0, 240, 240]).data;
      };
      const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
      const r = { branch };
      let tracker;
      try {
        const actual = make(),
          copy = make(),
          dom = make(),
          replayed = make();
        apply(actual);
        apply(replayed);
        r.original = matrix(actual);
        call(copy, "setTransform", r.original);
        call(dom, "setTransform", [call(actual, "getTransform")]);
        r.tuple = matrix(copy);
        r.dom = matrix(dom);
        r.replayed = matrix(replayed);
        const a = draw(actual),
          b = draw(replayed);
        r.nativeRGBAEqual = equal(a, b);
        r.alphaPixels = 0;
        for (let i = 3; i < a.length; i += 4) if (a[i]) r.alphaPixels++;
        if (branch) {
          const c = make(),
            independent = make();
          apply(c);
          apply(independent);
          call(c, "save");
          call(c, "translate", [7.125, -9.75]);
          call(independent, "translate", [7.125, -9.75]);
          r.child = matrix(c);
          r.childOracle = matrix(independent);
          r.childRGBAEqual = equal(draw(c), draw(independent));
          call(c, "restore");
          r.restored = matrix(c);
        }
        // Native premises precede even the module existence/capability probe.
        r.premise =
          r.original[0] === 0.28124998323619366 &&
          r.tuple[0] === 0.2812499701976776 &&
          r.dom[0] === r.tuple[0] &&
          equal(r.original, r.replayed) &&
          r.nativeRGBAEqual &&
          r.alphaPixels > 0 &&
          (!branch ||
            (equal(r.child, r.childOracle) && equal(r.restored, r.original) && r.childRGBAEqual));
        if (!r.premise) return r;
        const url = "/lib/trace/record-extract/native-transform-recipe.ts";
        const response = await fetch(url);
        r.modulePresent =
          response.ok && !(await response.clone().text()).startsWith("<!doctype html>");
        if (!r.modulePresent) return r;
        const api = await import(url);
        r.capability = [
          "observeNativeTransforms",
          "captureNativeTransform",
          "replayNativeTransform",
        ].every((k) => typeof api[k] === "function");
        if (!r.capability) return r;
        const source = make(),
          target = make();
        tracker = api.observeNativeTransforms({
          context: source,
          limits: { nodes: 128, depth: 32, bytes: 65536, visits: 10000 },
        });
        // Use the observed own wrappers; bypassing them with captured intrinsics
        // would not establish an authenticated operation history.
        for (const [k, args] of ops) source[k](...args);
        const parent = api.captureNativeTransform(source);
        let token = parent;
        if (branch) {
          source.save();
          source.translate(7.125, -9.75);
          token = api.captureNativeTransform(source);
          source.restore();
        }
        api.replayNativeTransform(token, target, { visits: 10000 });
        r.helperMatrix = matrix(target);
        const reference = make();
        apply(reference);
        if (branch) call(reference, "translate", [7.125, -9.75]);
        r.helperRGBAEqual = equal(draw(target), draw(reference));
        if (branch) {
          const parentTarget = make();
          api.replayNativeTransform(parent, parentTarget, { visits: 10000 });
          r.parentMatrix = matrix(parentTarget);
          r.sourceRestored = matrix(source);
        }
        r.stats = { ...tracker.stats() };
      } catch (e) {
        r.error = e.message;
      } finally {
        tracker?.dispose();
        for (const c of canvases) {
          c.width = 0;
          c.height = 0;
        }
        r.released = canvases.every((c) => c.width === 0 && c.height === 0);
      }
      return r;
    }, branch);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    return r;
  } finally {
    await page.close();
  }
}
for (const branch of [false, true])
  test(`native transform recipe ${branch ? "save branch retains parent and child" : "preserves lossy CTM and transparent alpha"}`, async () => {
    const r = await run(branch);
    assert.equal(r.premise, true, "NATIVE PREREQUISITE: " + JSON.stringify(r));
    assert.equal(r.released, true);
    assert.equal(
      r.modulePresent,
      true,
      "CAPABILITY RED: native-transform-recipe module missing after native premises",
    );
    assert.equal(r.capability, true, "CAPABILITY RED: transform recipe exports missing");
    assert.equal(r.error, undefined, JSON.stringify(r));
    assert.deepEqual(r.helperMatrix, branch ? r.childOracle : r.original);
    assert.equal(r.helperRGBAEqual, true);
    if (branch) {
      assert.deepEqual(r.parentMatrix, r.original);
      assert.deepEqual(r.sourceRestored, r.original);
    }
  });

// Five additional groups; normal native/control evidence precedes hostile actions.
async function adversarial(kind) {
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
        body: "<!doctype html><title>Transform guards</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const r = await page.evaluate(async (kind) => {
      const canvases = [],
        trackers = [],
        p = CanvasRenderingContext2D.prototype;
      const native = Object.fromEntries(
        [
          "translate",
          "scale",
          "save",
          "restore",
          "getTransform",
          "setTransform",
          "beginPath",
          "rect",
          "clip",
          "fillRect",
          "getImageData",
        ].map((k) => [k, p[k]]),
      );
      const invoke = (c, k, args = []) => Reflect.apply(native[k], c, args);
      const make = () => {
        const canvas = document.createElement("canvas");
        canvas.width = 96;
        canvas.height = 64;
        canvases.push(canvas);
        return canvas.getContext("2d");
      };
      const matrix = (c) => {
        const m = invoke(c, "getTransform");
        return [m.a, m.b, m.c, m.d, m.e, m.f];
      };
      const frame = (c) => invoke(c, "getImageData", [0, 0, 96, 64]).data;
      const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
      const err = (fn) => {
        try {
          fn();
          return null;
        } catch (e) {
          return e.message;
        }
      };
      const limits = { nodes: 128, depth: 32, bytes: 65536, visits: 10000 },
        r = { kind };
      try {
        const a = make(),
          b = make();
        for (const c of [a, b]) {
          invoke(c, "translate", [11.25, 8.5]);
          invoke(c, "scale", [0.75, 1]);
          invoke(c, "fillRect", [0, 0, 20, 16]);
        }
        r.nativeControl =
          same(matrix(a), matrix(b)) && same(frame(a), frame(b)) && frame(a).some((v) => v > 0);
        if (!r.nativeControl) return r;
        const url = "/lib/trace/record-extract/native-transform-recipe.ts",
          response = await fetch(url);
        r.modulePresent = response.ok;
        if (!r.modulePresent) return r;
        const api = await import(url);
        r.capability = [
          "observeNativeTransforms",
          "captureNativeTransform",
          "replayNativeTransform",
        ].every((k) => typeof api[k] === "function");
        if (!r.capability) return r;
        const observe = (c, l = limits) => {
          const t = api.observeNativeTransforms({ context: c, limits: l });
          trackers.push(t);
          return t;
        };
        const capture = api.captureNativeTransform,
          replay = api.replayNativeTransform;
        const c = make(),
          scratch = make();
        observe(c);
        c.translate(11.25, 8.5);
        c.scale(0.75, 1);
        const token = capture(c);
        replay(token, scratch, { visits: 10000 });
        invoke(scratch, "fillRect", [0, 0, 20, 16]);
        r.ownedControl = same(matrix(scratch), matrix(a)) && same(frame(scratch), frame(a));
        if (!r.ownedControl) return r;
        if (kind === "nested-clip") {
          const source = make(),
            reference = make(),
            target = make();
          observe(source);
          const clip = (ctx) => {
            invoke(ctx, "beginPath");
            invoke(ctx, "rect", [0, 0, 20, 20]);
            invoke(ctx, "clip");
          };
          source.translate(12.25, 9.5);
          const first = capture(source);
          source.save();
          source.scale(0.625, 0.75);
          const second = capture(source);
          // Clip is deliberately recreated by native operations; tokens do NOT
          // claim to contain clip state. Full-canvas output is an independent oracle.
          invoke(reference, "translate", [12.25, 9.5]);
          clip(reference);
          invoke(reference, "scale", [0.625, 0.75]);
          clip(reference);
          invoke(reference, "fillRect", [-20, -20, 80, 80]);
          replay(first, target, { visits: 10000 });
          clip(target);
          replay(second, target, { visits: 10000 });
          clip(target);
          invoke(target, "fillRect", [-20, -20, 80, 80]);
          r.clipEqual = same(frame(reference), frame(target));
          r.clipNonempty = frame(reference).some((v) => v > 0);
          source.restore();
          r.parentEqual = same(matrix(source), [1, 0, 0, 1, 12.25, 9.5]);
        } else if (kind === "overload-native-preservation") {
          const original = make(),
            subject = make();
          observe(subject);
          const counts = [0, 0];
          const arg = (i) => ({
            get a() {
              counts[i]++;
              return 0.75;
            },
            get e() {
              counts[i]++;
              return 3.25;
            },
          });
          const before = invoke(original, "setTransform", [arg(0)]),
            after = subject.setTransform(arg(1));
          r.returnEqual = before === after;
          r.getterCounts = counts;
          r.matrixEqual = same(matrix(original), matrix(subject));
          r.invalid = err(() => capture(subject));
          const thrown = {},
            x = make(),
            y = make();
          observe(y);
          let originalThrown,
            observedThrown,
            ng = 0,
            og = 0;
          try {
            invoke(x, "setTransform", [
              {
                get a() {
                  ng++;
                  throw thrown;
                },
              },
            ]);
          } catch (e) {
            originalThrown = e;
          }
          try {
            y.setTransform({
              get a() {
                og++;
                throw thrown;
              },
            });
          } catch (e) {
            observedThrown = e;
          }
          r.throwIdentity = originalThrown === thrown && observedThrown === thrown;
          r.throwCounts = [ng, og];
          r.throwInvalid = err(() => capture(y));
          const underflow = make();
          observe(underflow);
          const control = make();
          r.underflowReturn = underflow.restore() === invoke(control, "restore");
          r.underflowInvalid = err(() => capture(underflow));
        } else if (kind === "ownership-and-disposal") {
          r.duplicate = err(() => observe(c));
          const selfSource = make();
          observe(selfSource);
          selfSource.translate(1, 2);
          const selfToken = capture(selfSource);
          replay(selfToken, make(), { visits: 10000 });
          r.sourceTarget = err(() => replay(selfToken, selfSource, { visits: 10000 }));
          const foreignSource = make();
          observe(foreignSource);
          foreignSource.translate(3, 4);
          const foreignToken = capture(foreignSource),
            other = make();
          observe(other);
          replay(foreignToken, make(), { visits: 10000 });
          r.otherTarget = err(() => replay(foreignToken, other, { visits: 10000 }));
          r.copy = err(() => replay({}, make(), { visits: 10000 }));
          r.untracked = err(() => capture(make()));
          const disposable = make(),
            disposedTracker = observe(disposable);
          disposable.translate(5, 6);
          const disposableToken = capture(disposable);
          replay(disposableToken, make(), { visits: 10000 });
          disposedTracker.dispose();
          r.stale = err(() => replay(disposableToken, make(), { visits: 10000 }));
          r.disposedCapture = err(() => capture(disposable));
          r.retained = disposedTracker.stats().retainedBytes;
        } else if (kind === "descriptor-and-reentry") {
          const source = make();
          observe(source);
          source.translate(1, 2);
          let getters = 0;
          Object.defineProperty(source, "translate", {
            configurable: true,
            get() {
              getters++;
              return native.translate;
            },
          });
          r.descriptor = err(() => capture(source));
          r.descriptorAgain = err(() => capture(source));
          r.descriptorGetterCalls = getters;
          const nested = make();
          observe(nested);
          let inner,
            coercions = 0;
          nested.setTransform({
            get a() {
              coercions++;
              inner = err(() => capture(nested));
              return 1;
            },
          });
          r.inner = inner;
          r.coercions = coercions;
          r.outer = err(() => capture(nested));
        } else if (kind === "budgets") {
          r.zeroReplay = err(() => replay(token, make(), { visits: 0 }));
          const limited = make();
          observe(limited, { ...limits, nodes: 1, depth: 1 });
          // Observation failure must not suppress the original native operation.
          let nativeError;
          try {
            limited.translate(2, 3);
            limited.scale(2, 2);
            limited.save();
            limited.save();
          } catch (e) {
            nativeError = e.message;
          }
          r.nativeError = nativeError;
          r.nativeMatrix = matrix(limited);
          r.limitCapture = err(() => capture(limited));
          const small = make();
          r.byteLimit = err(() => observe(small, { ...limits, bytes: 0 }));
          // Actual replay accounting establishes a call cost; no timer or invented
          // O(N) threshold substitutes for the cumulative visits contract.
          const measured = make(),
            mt = observe(measured);
          measured.translate(4, 5);
          const mtoken = capture(measured),
            s0 = mt.stats().visits;
          const result = replay(mtoken, make(), { visits: 10000 });
          r.replayVisits = result.visits;
          r.charged = mt.stats().visits - s0;
          r.callBoundary = err(() =>
            replay(mtoken, make(), { visits: Math.max(0, result.visits - 1) }),
          );
        }
      } catch (e) {
        r.error = e.message;
      } finally {
        for (const t of trackers) t.dispose();
        for (const c of canvases) {
          c.width = 0;
          c.height = 0;
        }
        r.released = canvases.every((c) => c.width === 0 && c.height === 0);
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
for (const kind of [
  "nested-clip",
  "overload-native-preservation",
  "ownership-and-disposal",
  "descriptor-and-reentry",
  "budgets",
])
  test("native transform recipe guards: " + kind, async () => {
    const r = await adversarial(kind),
      invalid = "PDF_NATIVE_TRANSFORM_NOT_VERIFIED",
      budget = "PDF_RASTER_LIMIT";
    assert.equal(r.nativeControl, true, JSON.stringify(r));
    assert.equal(r.released, true);
    assert.equal(r.modulePresent, true, "CAPABILITY RED after native control");
    assert.equal(r.capability, true);
    assert.equal(r.error, undefined, JSON.stringify(r));
    assert.equal(r.ownedControl, true, JSON.stringify(r));
    if (kind === "nested-clip") {
      assert.equal(r.clipEqual, true);
      assert.equal(r.clipNonempty, true);
      assert.equal(r.parentEqual, true);
    }
    if (kind === "overload-native-preservation") {
      assert.equal(r.returnEqual, true);
      assert.ok(r.getterCounts[0] > 0);
      assert.equal(r.getterCounts[0], r.getterCounts[1]);
      assert.equal(r.matrixEqual, true);
      assert.equal(r.invalid, invalid);
      assert.equal(r.throwIdentity, true);
      assert.deepEqual(r.throwCounts, [1, 1]);
      assert.equal(r.throwInvalid, invalid);
      assert.equal(r.underflowReturn, true);
      assert.equal(r.underflowInvalid, invalid);
    }
    if (kind === "ownership-and-disposal") {
      for (const k of [
        "duplicate",
        "sourceTarget",
        "otherTarget",
        "copy",
        "untracked",
        "stale",
        "disposedCapture",
      ])
        assert.equal(r[k], invalid, k);
      assert.equal(r.retained, 0);
    }
    if (kind === "descriptor-and-reentry") {
      for (const k of ["descriptor", "descriptorAgain", "inner", "outer"])
        assert.equal(r[k], invalid, k);
      assert.equal(r.descriptorGetterCalls, 0);
      assert.equal(r.coercions, 1);
    }
    if (kind === "budgets") {
      assert.equal(r.zeroReplay, budget);
      assert.equal(r.nativeError, undefined);
      assert.deepEqual(r.nativeMatrix, [2, 0, 0, 2, 2, 3]);
      assert.equal(r.limitCapture, budget);
      assert.equal(r.byteLimit, budget);
      assert.ok(Number.isSafeInteger(r.replayVisits) && r.replayVisits > 0);
      assert.ok(r.charged >= r.replayVisits);
      assert.equal(r.callBoundary, budget);
    }
  });

async function countedReplay(kind) {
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
        body: "<!doctype html><title>Counted native recipes</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const r = await page.evaluate(async (kind) => {
      const proto = CanvasRenderingContext2D.prototype,
        names = [
          "transform",
          "translate",
          "scale",
          "rotate",
          "setTransform",
          "resetTransform",
          "save",
          "restore",
        ];
      const descriptors = Object.fromEntries(
        names.map((k) => [k, Object.getOwnPropertyDescriptor(proto, k)]),
      );
      const canvases = [],
        trackers = [],
        calls = [],
        labels = new WeakMap();
      let armed = false,
        controller,
        faultTarget;
      const r = { kind };
      const make = (label) => {
        const c = document.createElement("canvas");
        c.width = 96;
        c.height = 64;
        canvases.push(c);
        const ctx = c.getContext("2d");
        labels.set(ctx, label);
        return ctx;
      };
      const native = (c, k, args = []) => Reflect.apply(descriptors[k].value, c, args);
      const matrix = (c) => {
        const m = c.getTransform();
        return [m.a, m.b, m.c, m.d, m.e, m.f];
      };
      const frame = (c) => c.getImageData(0, 0, 96, 64).data;
      const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
      const draw = (c) => {
        c.fillRect(0, 0, 19, 21);
        return frame(c);
      };
      const error = (fn) => {
        try {
          fn();
          return null;
        } catch (e) {
          return e.message;
        }
      };
      // Install forwarding before API import/factory. Source and scratch receivers
      // are distinguished; getTransform administrative checks are not counted.
      for (const key of names)
        Object.defineProperty(proto, key, {
          ...descriptors[key],
          value: function (...args) {
            calls.push({ receiver: labels.get(this) ?? "other", method: key, args: [...args] });
            const value = Reflect.apply(descriptors[key].value, this, args);
            if (armed && this === faultTarget && key === "resetTransform") {
              armed = false;
              r.faults = (r.faults ?? 0) + 1;
              try {
                controller.dispose();
              } catch (e) {
                r.disposeError = e.message;
              }
            }
            return value;
          },
        });
      try {
        const oracle = make("oracle"),
          independent = make("independent");
        for (const c of [oracle, independent]) {
          native(c, "translate", [13.25, 9.5]);
          native(c, "scale", [0.75, 0.625]);
        }
        const expected = matrix(oracle),
          rgba = draw(oracle);
        r.nativeControl =
          same(expected, matrix(independent)) &&
          same(rgba, draw(independent)) &&
          rgba.some((v) => v > 0);
        if (!r.nativeControl) return r;
        const api = await import("/lib/trace/record-extract/native-transform-recipe.ts");
        const observe = (source, visits) => {
          const t = api.observeNativeTransforms({
            context: source,
            limits: { nodes: 128, depth: 32, bytes: 65536, visits },
          });
          trackers.push(t);
          return t;
        };
        const source = make("source");
        controller = observe(source, kind === "cumulative-budget" ? 12000 : 100000);
        source.translate(13.25, 9.5);
        source.scale(0.75, 0.625);
        source.save();
        source.rotate(0.25);
        source.restore();
        const token = api.captureNativeTransform(source),
          sourceBefore = matrix(source),
          sourceRGBA = frame(source),
          sourceCallsBefore = calls.filter((c) => c.receiver === "source");
        r.sourceCalls = sourceCallsBefore;
        r.initialStats = { ...controller.stats() };
        const target = make("control");
        const first = api.replayNativeTransform(token, target, { visits: 100000 });
        r.controlCost = first.visits;
        r.controlCalls = calls.filter((c) => c.receiver === "control");
        r.ownedControl = same(matrix(target), expected) && same(draw(target), rgba);
        if (!r.ownedControl) return r;
        if (kind === "cumulative-budget") {
          let returned = first.visits,
            successes = 1;
          for (let i = 0; i < 64; i++) {
            const label = "repeat" + i,
              scratch = make(label),
              before = calls.length;
            try {
              const receipt = api.replayNativeTransform(token, scratch, { visits: 100000 });
              returned += receipt.visits;
              successes++;
              if (!same(matrix(scratch), expected) || !same(draw(scratch), rgba))
                throw Error("NATIVE_REPLAY_MISMATCH");
              const row = calls.slice(before).filter((c) => c.receiver === label);
              if (
                JSON.stringify(row.map((c) => c.method)) !==
                JSON.stringify(["resetTransform", "translate", "scale"])
              )
                throw Error("NATIVE_REPLAY_CALL_MISMATCH");
            } catch (e) {
              r.limit = e.message;
              r.failedCalls = calls.slice(before).filter((c) => c.receiver === label);
              break;
            }
          }
          r.successes = successes;
          r.returned = returned;
          r.finalStats = { ...controller.stats() };
          // Separate fresh tracker prevents an already exhausted receipt from
          // making the per-call ceiling check vacuously succeed.
          const separate = make("ceilingSource"),
            ct = observe(separate, 100000);
          separate.translate(13.25, 9.5);
          separate.scale(0.75, 0.625);
          const ctok = api.captureNativeTransform(separate),
            good = make("ceilingControl");
          const cost = api.replayNativeTransform(ctok, good, { visits: 100000 }).visits;
          r.ceilingControl = same(matrix(good), expected);
          const noCalls = make("ceilingFault");
          r.ceiling = error(() => api.replayNativeTransform(ctok, noCalls, { visits: cost - 1 }));
          r.ceilingCalls = calls.filter((c) => c.receiver === "ceilingFault");
          ct.dispose();
        } else if (kind === "dispose-in-first-native") {
          faultTarget = make("fault");
          armed = true;
          r.firstError = error(() =>
            api.replayNativeTransform(token, faultTarget, { visits: 100000 }),
          );
          r.faultCalls = calls.filter((c) => c.receiver === "fault");
          const retry = make("retry");
          r.retryError = error(() => api.replayNativeTransform(token, retry, { visits: 100000 }));
          r.retryCalls = calls.filter((c) => c.receiver === "retry");
        }
        r.sourceUnchanged =
          same(matrix(source), sourceBefore) &&
          same(frame(source), sourceRGBA) &&
          calls.filter((c) => c.receiver === "source").length === sourceCallsBefore.length;
        controller.dispose();
        r.retained = controller.stats().retainedBytes;
      } catch (e) {
        r.error = e.message;
      } finally {
        for (const t of trackers) t.dispose();
        for (const key of names) Object.defineProperty(proto, key, descriptors[key]);
        for (const c of canvases) {
          c.width = 0;
          c.height = 0;
        }
        r.released = canvases.every((c) => c.width === 0 && c.height === 0);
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
for (const kind of ["forwarded-native-calls", "cumulative-budget", "dispose-in-first-native"])
  test("native transform recipe counted replay: " + kind, async () => {
    const r = await countedReplay(kind);
    assert.equal(r.nativeControl, true, JSON.stringify(r));
    assert.equal(r.error, undefined, JSON.stringify(r));
    assert.equal(r.ownedControl, true);
    assert.deepEqual(
      r.sourceCalls.map((c) => [c.method, c.args]),
      [
        ["translate", [13.25, 9.5]],
        ["scale", [0.75, 0.625]],
        ["save", []],
        ["rotate", [0.25]],
        ["restore", []],
      ],
    );
    assert.deepEqual(
      r.controlCalls.map((c) => [c.method, c.args]),
      [
        ["resetTransform", []],
        ["translate", [13.25, 9.5]],
        ["scale", [0.75, 0.625]],
      ],
    );
    assert.equal(r.sourceUnchanged, true);
    assert.equal(r.retained, 0);
    assert.equal(r.released, true);
    if (kind === "cumulative-budget") {
      assert.ok(r.successes > 1 && r.successes <= 64);
      assert.equal(r.limit, "PDF_RASTER_LIMIT");
      assert.deepEqual(r.failedCalls, []);
      assert.ok(r.finalStats.visits <= 12000);
      assert.ok(r.returned <= r.finalStats.visits - r.initialStats.visits);
      assert.equal(r.ceilingControl, true);
      assert.equal(r.ceiling, "PDF_RASTER_LIMIT");
      assert.deepEqual(r.ceilingCalls, []);
    }
    if (kind === "dispose-in-first-native") {
      assert.equal(r.faults, 1);
      assert.equal(r.disposeError, undefined);
      assert.equal(r.firstError, "PDF_NATIVE_TRANSFORM_NOT_VERIFIED");
      assert.deepEqual(
        r.faultCalls.map((c) => [c.method, c.args]),
        [["resetTransform", []]],
      );
      assert.equal(r.retryError, "PDF_NATIVE_TRANSFORM_NOT_VERIFIED");
      assert.deepEqual(r.retryCalls, []);
    }
  });
