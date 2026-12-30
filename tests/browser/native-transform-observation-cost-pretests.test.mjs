// Independent lower bound: actual descriptor rows and native CTM reads.
// Six exact component comparisons per required source-state validation are
// contract work, not observable JS scalar operators. Other work is omitted.
// Dispose is outside the measured cap window; only preservation/retained=0 is checked.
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
  cache = await mkdtemp(resolve(root, "work/transform-observation-cost-"));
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
async function run(delegated, initialCap) {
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
        body: "<!doctype html><title>Native observation cost</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const options = { delegated, initialCap };
    const r = await page.evaluate(async ({ delegated, initialCap }) => {
      const proto = CanvasRenderingContext2D.prototype;
      const own = Object.getOwnPropertyDescriptor;
      const ownDescriptor = own(Object, "getOwnPropertyDescriptor");
      const matrixDescriptor = own(proto, "getTransform"),
        translateDescriptor = own(proto, "translate"),
        saveDescriptor = own(proto, "save");
      const nativeMatrix = matrixDescriptor.value,
        nativeTranslate = translateDescriptor.value,
        nativeSave = saveDescriptor.value,
        nativeRestore = proto.restore,
        nativeRead = proto.getImageData;
      const keys = new Set([
        "transform",
        "translate",
        "scale",
        "rotate",
        "setTransform",
        "resetTransform",
        "save",
        "restore",
        "getTransform",
      ]);
      const canvases = [];
      let source,
        tracker,
        active = false,
        rows = [],
        matrixCalls = 0,
        firstMatrixRows,
        sourceCalls = [];
      const r = { delegated };
      const make = () => {
        const c = document.createElement("canvas");
        c.width = 32;
        c.height = 24;
        canvases.push(c);
        return c.getContext("2d", { willReadFrequently: true });
      };
      const matrix = (c) => {
        const m = Reflect.apply(nativeMatrix, c, []);
        return [m.a, m.b, m.c, m.d, m.e, m.f];
      };
      const frame = (c) => Array.from(Reflect.apply(nativeRead, c, [0, 0, 32, 24]).data);
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      try {
        const oracle = make();
        source = make();
        const initial = frame(source);
        Reflect.apply(nativeTranslate, oracle, [7.25, 3.5]);
        const expected = matrix(oracle);
        Reflect.apply(nativeSave, oracle, []);
        Reflect.apply(nativeRestore, oracle, []);
        r.nativePremise = same(matrix(oracle), expected) && same(frame(oracle), initial);
        Object.defineProperty(Object, "getOwnPropertyDescriptor", {
          ...ownDescriptor,
          value: function (object, key) {
            const result = Reflect.apply(own, this, [object, key]);
            if (active && (object === source || object === proto) && keys.has(key))
              rows.push({ receiver: object === source ? "source" : "prototype", key });
            return result;
          },
        });
        Object.defineProperty(proto, "getTransform", {
          ...matrixDescriptor,
          value: function (...args) {
            const result = Reflect.apply(nativeMatrix, this, args);
            if (active && this === source) {
              firstMatrixRows ??= rows.slice();
              matrixCalls++;
            }
            return result;
          },
        });
        for (const [key, d] of [
          ["translate", translateDescriptor],
          ["save", saveDescriptor],
        ])
          Object.defineProperty(proto, key, {
            ...d,
            value: function (...args) {
              const value = Reflect.apply(d.value, this, args);
              if (this === source)
                sourceCalls.push({
                  key,
                  args: [...args],
                  completed: true,
                  valueIsUndefined: value === undefined,
                });
              return value;
            },
          });
        const P = await import("/lib/trace/record-extract/native-transform-recipe.ts");
        if (initialCap !== undefined) {
          const beforeDescriptors = [...keys].map((key) => own(source, key));
          active = true;
          try {
            tracker = P.observeNativeTransforms({
              context: source,
              delegateState: delegated,
              limits: { nodes: 32, depth: 16, bytes: 65536, visits: initialCap },
            });
            r.charged = tracker.stats().visits;
          } catch (error) {
            r.registrationError = String(error?.message ?? error);
          } finally {
            active = false;
          }
          r.descriptorRows = rows;
          r.firstMatrixRows = firstMatrixRows;
          r.nativeMatrixReads = matrixCalls;
          // Each successful identity check compares all six components. The
          // first comparison is registration's identity premise; the second
          // is the completed full source check. Descriptor counts include
          // installation reads on source, not just the prototype snapshot.
          r.contractComponents = {
            descriptorRows: rows.length,
            nativeMatrixBoundaries: matrixCalls,
            finiteMatrixComponents: 6 * matrixCalls,
            initialIdentityExactComponents: 6,
            completedSourceExactComponents: tracker ? 6 : 0,
          };
          r.lowerBound = Object.values(r.contractComponents).reduce((a, b) => a + b, 0);
          r.sourceExpected =
            same(matrix(source), [1, 0, 0, 1, 0, 0]) && same(frame(source), initial);
          tracker?.dispose();
          r.retained = tracker?.stats().retainedBytes;
          r.disposePreserved =
            same(matrix(source), [1, 0, 0, 1, 0, 0]) && same(frame(source), initial);
          r.descriptorsRestored = [...keys].every((key, i) => {
            const before = beforeDescriptors[i],
              after = own(source, key);
            return before === undefined
              ? after === undefined
              : after && Reflect.ownKeys(before).every((field) => before[field] === after[field]);
          });
          // A refusal must leave no stale registration or owned wrappers.
          if (!tracker) {
            tracker = P.observeNativeTransforms({
              context: source,
              delegateState: delegated,
              limits: { nodes: 32, depth: 16, bytes: 65536, visits: 100000 },
            });
            r.retrySucceeded = true;
            tracker.dispose();
            r.retained = tracker.stats().retainedBytes;
            r.retryPreserved =
              same(matrix(source), [1, 0, 0, 1, 0, 0]) && same(frame(source), initial);
          }
          return r;
        }
        tracker = P.observeNativeTransforms({
          context: source,
          delegateState: delegated,
          limits: { nodes: 32, depth: 16, bytes: 65536, visits: 100000 },
        });
        // Establish a successful owned native control before measuring either path.
        source.translate(7.25, 3.5);
        const target = make(),
          token = P.captureNativeTransform(source);
        P.replayNativeTransform(token, target, { visits: 10000 });
        r.control =
          same(matrix(source), expected) &&
          same(matrix(target), expected) &&
          same(frame(source), initial);
        r.controlCall = sourceCalls.slice();
        sourceCalls = [];
        if (delegated) source.save(); // external single state wrapper has forwarded native save
        const before = tracker.stats().visits;
        active = true;
        try {
          if (delegated) tracker.afterNativeState("save");
          else source.translate(7.25, 3.5);
        } finally {
          active = false;
        }
        const after = tracker.stats().visits;
        if (!delegated) Reflect.apply(nativeTranslate, oracle, [7.25, 3.5]);
        r.operationCalls = sourceCalls;
        r.descriptorRows = rows;
        r.nativeMatrixReads = matrixCalls;
        // Wrapper: pre-operation expected CTM comparison. Delegated state:
        // completed save must preserve expected CTM, plus post-state full guard.
        r.requiredExactComponents = 6 * (delegated ? 2 : 1);
        r.lowerBound = rows.length + 7 * matrixCalls + r.requiredExactComponents;
        r.charged = after - before;
        r.sourceExpected = same(matrix(source), matrix(oracle)) && same(frame(source), initial);
        tracker.dispose();
        r.retained = tracker.stats().retainedBytes;
        r.disposePreserved = same(matrix(source), matrix(oracle)) && same(frame(source), initial);
      } catch (e) {
        r.error = String(e?.message ?? e);
      } finally {
        active = false;
        try {
          tracker?.dispose();
        } finally {
          Object.defineProperty(Object, "getOwnPropertyDescriptor", ownDescriptor);
          Object.defineProperty(proto, "getTransform", matrixDescriptor);
          Object.defineProperty(proto, "translate", translateDescriptor);
          Object.defineProperty(proto, "save", saveDescriptor);
          for (const c of canvases) c.width = c.height = 0;
          r.released = canvases.every((c) => c.width === 0 && c.height === 0);
        }
      }
      return r;
    }, options);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    return r;
  } finally {
    await page.close();
  }
}
for (const delegated of [false, true])
  test(`native transform observation cost: ${delegated ? "delegated-state" : "native-wrapper"}`, async () => {
    const r = await run(delegated);
    console.log("PUBLIC_TRANSFORM_OBSERVATION_COST=" + JSON.stringify(r));
    assert.equal(r.nativePremise, true);
    assert.equal(r.error, undefined);
    assert.equal(r.control, true);
    const call = (key, args) => ({ key, args, completed: true, valueIsUndefined: true });
    assert.deepEqual(r.controlCall, [call("translate", [7.25, 3.5])]);
    assert.deepEqual(r.operationCalls, [
      delegated ? call("save", []) : call("translate", [7.25, 3.5]),
    ]);
    assert.ok(r.descriptorRows.some((row) => row.receiver === "source"));
    assert.ok(r.descriptorRows.some((row) => row.receiver === "prototype"));
    assert.ok(r.nativeMatrixReads > 0);
    assert.equal(r.sourceExpected, true);
    assert.equal(r.disposePreserved, true);
    assert.equal(r.retained, 0);
    assert.equal(r.released, true);
    assert.ok(
      r.charged >= r.lowerBound,
      `charged ${r.charged} below independent required work ${r.lowerBound}`,
    );
  });

for (const delegated of [false, true])
  for (const cap of [21, 22, 100000])
    test(`native transform initial cost: ${delegated ? "delegated-state" : "native-wrapper"} cap=${cap}`, async () => {
      const r = await run(delegated, cap);
      console.log("PUBLIC_TRANSFORM_INITIAL_COST=" + JSON.stringify({ cap, ...r }));
      assert.equal(r.nativePremise, true);
      assert.equal(r.error, undefined);
      assert.equal(r.sourceExpected, true);
      assert.equal(r.disposePreserved, true);
      assert.equal(r.descriptorsRestored, true);
      assert.equal(r.retained, 0);
      assert.equal(r.released, true);
      if (cap < 100000) {
        assert.equal(r.registrationError, "PDF_RASTER_LIMIT");
        assert.equal(r.retrySucceeded, true);
        assert.equal(r.retryPreserved, true);
        // Nine prototype rows + one native CTM boundary + six finite
        // components + six exact identity components must be reserved before
        // entering the first native matrix read. Full setup needs more work.
        if (cap === 21) assert.equal(r.nativeMatrixReads, 0);
        else assert.ok(r.nativeMatrixReads <= 1);
        if (cap === 21) assert.equal(r.firstMatrixRows, undefined);
      } else {
        assert.equal(r.registrationError, undefined);
        assert.equal(r.nativeMatrixReads, 2);
        assert.ok(r.descriptorRows.some((row) => row.receiver === "source"));
        assert.equal(r.contractComponents.initialIdentityExactComponents, 6);
        assert.equal(r.contractComponents.completedSourceExactComponents, 6);
        assert.ok(
          r.charged >= r.lowerBound,
          `initial charged ${r.charged} below independently measured work ${r.lowerBound}`,
        );
      }
      if (r.firstMatrixRows !== undefined) {
        assert.equal(r.firstMatrixRows.length, 9);
        assert.ok(r.firstMatrixRows.every((row) => row.receiver === "prototype"));
        assert.equal(new Set(r.firstMatrixRows.map((row) => row.key)).size, 9);
      }
    });
