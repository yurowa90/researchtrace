// Public native group equivalence only. No marker, boundary-existence, source
// chronology, intermediate-interference, outside-ROI or glyph authority.
// Chief runs browsers; this suite never reads real records.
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
  cache = await mkdtemp(resolve(root, "work/native-group-pretests-"));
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

async function observe(mode) {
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
        body: "<!doctype html><title>Public captured group</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const result = await page.evaluate(async (mode) => {
      const proto = CanvasRenderingContext2D.prototype;
      const native = Object.fromEntries(
        ["save", "restore", "clip", "stroke", "getImageData", "getContextAttributes"].map((k) => [
          k,
          proto[k],
        ]),
      );
      const readDescriptor = Object.getOwnPropertyDescriptor(proto, "getImageData");
      const attributesDescriptor = Object.getOwnPropertyDescriptor(proto, "getContextAttributes");
      let armedAccess;
      const NativePath = Path2D,
        W = 32,
        H = 24,
        A = 480,
        R = 15,
        N = 2;
      const ranges = Array.from({ length: R }, (_, i) => [(i + 4) * W, W]);
      const peak = 8 * W * H + 16 * A + 32 * R + 256 * N + 4096;
      const requiredRead = 12 * A,
        visitLimit = 10_000;
      const allCanvases = [],
        leases = [];
      const positive = ["normal", "black-nochange", "different-colors"].includes(mode);
      const black = mode === "black-nochange";
      const colors =
        mode === "different-colors"
          ? ["#121212", "#2367ab"]
          : black
            ? ["#000000", "#000000"]
            : ["#121212", "#121212"];
      const paths = [new NativePath(), new NativePath()];
      paths[0].moveTo(3, 6);
      paths[0].lineTo(27, 6);
      paths[1].moveTo(16, 2);
      paths[1].lineTo(16, 21);
      const clips = [new NativePath(), new NativePath()];
      clips[0].rect(0, 0, 18, H);
      clips[1].rect(0, 8, W, H - 8);
      const make = () => {
        const canvas = document.createElement("canvas");
        canvas.width = W;
        canvas.height = H;
        allCanvases.push(canvas);
        const c = canvas.getContext("2d", { willReadFrequently: true });
        if (!c) throw Error("NATIVE PREREQUISITE: no context");
        c.fillStyle = black ? "#000000" : "#ffffff";
        c.fillRect(0, 0, W, H);
        return c;
      };
      const frame = (c) => Reflect.apply(native.getImageData, c, [0, 0, W, H]).data;
      const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
      const active = (c, lease, i) => {
        Reflect.apply(native.save, c, []);
        lease?.mirrorState("save", [], c, 10 * i);
        c.strokeStyle = colors[i];
        c.lineWidth = i + 1;
        c.lineCap = "round";
        Reflect.apply(native.clip, c, [clips[i]]);
        // Actual native clip and the owned chain are registered together.
        lease?.mirrorState("clip", [clips[i]], c, 10 * i + 1);
      };
      const restore = (c, lease, i) => {
        Reflect.apply(native.restore, c, []);
        lease?.mirrorState("restore", [], c, 10 * i + 2);
      };
      const draw = (c, i) => Reflect.apply(native.stroke, c, [paths[i]]);
      let reads = 0,
        readBytes = 0;
      const out = { mode, A, R, N, peak, requiredRead };
      try {
        const oracle = make(),
          unclipped = make();
        const before = frame(oracle);
        for (let i = 0; i < N; i++) {
          active(oracle, null, i);
          draw(oracle, i);
          restore(oracle, null, i);
          Reflect.apply(native.save, unclipped, []);
          unclipped.strokeStyle = colors[i];
          unclipped.lineWidth = i + 1;
          unclipped.lineCap = "round";
          draw(unclipped, i);
          Reflect.apply(native.restore, unclipped, []);
        }
        const expected = frame(oracle);
        out.oracleOpaque = expected.every((v, i) => i % 4 !== 3 || v === 255);
        out.oracleChanged = !equal(before, expected);
        out.clipAffectsNative = !equal(frame(unclipped), expected);
        out.colors = colors;
        // Geometric clip membership has independent native witnesses.
        out.samples = [
          frame(oracle)[(6 * W + 24) * 4],
          frame(oracle)[(4 * W + 16) * 4],
          frame(oracle)[(6 * W + 10) * 4],
          frame(oracle)[(12 * W + 16) * 4],
        ];
        if (
          !out.oracleOpaque ||
          (black ? out.oracleChanged : !out.oracleChanged || !out.clipAffectsNative)
        )
          return out;
        const P = await import("/lib/trace/record-extract/page-support.ts");
        out.capability = typeof P.beginCapturedGroupObservation === "function";
        if (!out.capability) return out;
        // Forwarding counters retain native receiver, arguments and return value.
        Object.defineProperty(proto, "getImageData", {
          ...readDescriptor,
          value(...args) {
            reads++;
            readBytes += args[2] * args[3] * 4;
            return Reflect.apply(native.getImageData, this, args);
          },
        });
        if (
          mode === "receipt-reentry" ||
          mode === "receipt-access-dispose" ||
          mode.startsWith("final-")
        ) {
          Object.defineProperty(proto, "getContextAttributes", {
            ...attributesDescriptor,
            value(...args) {
              const result = Reflect.apply(native.getContextAttributes, this, args);
              const once = armedAccess;
              armedAccess = undefined;
              once?.(this, args, result);
              return result;
            },
          });
        }
        const owner = P.createPageSupportOwner(document);
        const run = (fault) => {
          const value = { fault },
            actual = make(),
            finalOracle = fault.startsWith("final-") ? make() : null;
          const lease = P.createPageCapture({ owner, width: W, height: H });
          leases.push(lease);
          let observation, receipt;
          const scratches = [];
          const ownFactory = Object.getOwnPropertyDescriptor(document, "createElement");
          const factory = document.createElement;
          const finalMode = fault.startsWith("final-");
          const limits = {
            readBytes: finalMode ? 16 * A : requiredRead,
            peakBytes: peak,
            visits: finalMode ? 50_000 : visitLimit,
          };
          try {
            active(actual, lease, 0);
            if (fault === "unsupported-composite") actual.globalCompositeOperation = "multiply";
            value.firstState = {
              width: actual.lineWidth,
              composite: actual.globalCompositeOperation,
            };
            const firstMethod = fault === "unsupported-method" ? "fillRect" : "stroke";
            value.firstMethod = firstMethod;
            const first = lease.captureFrom(
              {
                id: 0,
                method: firstMethod,
                args: firstMethod === "stroke" ? [paths[0]] : [1, 1, 1, 1],
              },
              actual,
            ).paint;
            value.beforeEqual = equal(frame(actual), before);
            if (!value.beforeEqual) return value;
            Object.defineProperty(document, "createElement", {
              configurable: true,
              value(...args) {
                const c = Reflect.apply(factory, this, args);
                if (String(args[0]).toLowerCase() === "canvas") scratches.push(c);
                return c;
              },
            });
            reads = 0;
            readBytes = 0;
            if (fault === "low-read") limits.readBytes = requiredRead - 1;
            if (fault === "low-peak") limits.peakBytes = peak - 1;
            if (fault === "low-visits") limits.visits = A + N - 1;
            if (fault === "final-low-read") limits.readBytes = 16 * A - 1;
            value.phase = "begin";
            observation = P.beginCapturedGroupObservation({
              owner,
              firstPaint: first,
              context: actual,
              ...(finalMode ? { finalReference: true } : {}),
              memberIds: fault === "reverse-plan" ? [1, 0] : [0, 1],
              ranges,
              limits,
            });
            if (fault === "final-early") {
              value.phase = "verify-early";
              value.finalCapability = typeof observation.verifyFinal === "function";
              if (!value.finalCapability) return value;
              observation.verifyFinal();
              value.unexpectedSuccess = true;
              return value;
            }
            value.originalCalls = 0;
            draw(actual, 0);
            value.originalCalls++;
            if (fault === "early-finish") {
              value.phase = "finish";
              observation.finish();
              value.unexpectedSuccess = true;
              return value;
            }
            restore(actual, lease, 0);
            active(actual, lease, 1);
            const second = lease.captureFrom(
              { id: 1, method: "stroke", args: [paths[1]] },
              actual,
            ).paint;
            value.stateWitness = {
              firstWidth: value.firstState.width,
              currentWidth: actual.lineWidth,
              currentStyle: actual.strokeStyle,
            };
            if (fault === "append-state") {
              actual.lineWidth = 3;
              value.changedState = actual.lineWidth === 3;
            }
            value.phase = "append";
            if (fault === "dispose") observation.dispose();
            let appendPaint = second;
            if (fault === "foreign") {
              const foreignOwner = P.createPageSupportOwner(document);
              const foreign = P.createPageCapture({ owner: foreignOwner, width: W, height: H });
              leases.push(foreign);
              appendPaint = foreign.captureFrom(
                { id: 1, method: "stroke", args: [paths[1]] },
                actual,
              ).paint;
            }
            if (fault !== "missing-append") observation.append(appendPaint);
            if (fault === "duplicate-append") observation.append(second);
            draw(actual, 1);
            value.originalCalls++;
            if (fault === "finish-state") {
              actual.lineWidth = 3;
              value.changedState = actual.lineWidth === 3;
            }
            if (fault === "stale") lease.dispose();
            value.phase = "finish";
            receipt = observation.finish();
            if (finalMode) {
              value.atFinishEqual = equal(frame(actual), expected);
              value.finalCapability = typeof observation.verifyFinal === "function";
              if (!value.atFinishEqual) return value;
              restore(actual, lease, 1);
              const roiEqual = (a, b) =>
                ranges.every(([start, length]) => {
                  for (let k = start * 4; k < (start + length) * 4; k++)
                    if (a[k] !== b[k]) return false;
                  return true;
                });
              // Independent native branch, never passed as reference/authority.
              const post = finalOracle;
              for (let i = 0; i < N; i++) {
                active(post, null, i);
                draw(post, i);
                restore(post, null, i);
              }
              const change = (c) => {
                if (fault === "final-outside") {
                  c.strokeStyle = "#aa0000";
                  c.lineWidth = 7;
                  c.fillStyle = "#2367ab";
                  c.fillRect(0, 0, 2, 2);
                  c.translate(2, 3);
                }
                if (fault === "final-restore") {
                  c.fillStyle = "#ffffff";
                  for (const [start, length] of ranges)
                    c.fillRect(start % W, Math.floor(start / W), length, 1);
                }
                if (fault === "final-erase" || fault === "final-residual") {
                  c.fillStyle = "#ffffff";
                  c.fillRect(8, 5, 3, 2);
                }
                if (fault === "final-restore" || fault === "final-residual") {
                  for (let i = 0; i < N; i++) {
                    active(c, null, i);
                    draw(c, i);
                    restore(c, null, i);
                  }
                }
              };
              change(post);
              change(actual);
              value.independentPostEqual = equal(frame(actual), frame(post));
              value.oracleFinalEqual = roiEqual(frame(post), expected);
              value.postWholeChanged = !equal(frame(post), expected);
              if (!value.finalCapability) return value;
              value.phase = "verify-final";
              if (fault === "final-reentry" || fault === "final-access-dispose") {
                value.hookCalls = 0;
                armedAccess = (receiver) => {
                  value.hookCalls++;
                  value.hookActualReceiver = receiver === actual;
                  if (fault === "final-reentry") {
                    try {
                      observation.verifyFinal();
                      value.innerReturned = true;
                    } catch {
                      value.innerRejected = true;
                    }
                  } else {
                    observation.dispose();
                    value.disposedInsideAccess = true;
                  }
                  value.hookCompleted = true;
                };
              }
              try {
                observation.verifyFinal();
                value.firstVerifyReturned = true;
              } catch (error) {
                value.firstVerifyRejected = true;
                throw error;
              }
              if (fault === "final-duplicate") {
                value.phase = "verify-duplicate";
                observation.verifyFinal();
                value.unexpectedSuccess = true;
              }
              value.stats = observation.stats();
              return value;
            }
            if (fault === "receipt-reentry" || fault === "receipt-access-dispose") {
              // Arm only after real finish. The hook forwards the actual native
              // attribute result, never invents a token or forces an exception.
              value.phase = "receipt-access";
              value.baselineBeforeAccess = equal(frame(actual), expected);
              value.hookCalls = 0;
              armedAccess = (receiver, args, nativeResult) => {
                value.hookCalls++;
                value.hookActualReceiver = receiver === actual;
                value.hookArgumentCount = args.length;
                value.hookColorSpace = nativeResult.colorSpace;
                if (fault === "receipt-reentry") {
                  try {
                    value.innerReturned = receipt.rgbaEqual;
                  } catch {
                    value.innerRejected = true;
                  }
                } else {
                  observation.dispose();
                  value.disposedInsideAccess = true;
                }
                value.hookCompleted = true;
              };
              // Isolate the FIRST getter. A later summary getter throwing must
              // not hide an incorrectly returned true from this access.
              try {
                value.firstAccessReturned = receipt.rgbaEqual;
              } catch (error) {
                value.firstAccessRejected = true;
                throw error;
              }
            }
            value.receipt = {
              rgbaEqual: receipt.rgbaEqual,
              observedPixels: receipt.observedPixels,
              memberCount: receipt.memberCount,
              outsideRegion: receipt.outsideRegion,
            };
            value.getters = ["rgbaEqual", "observedPixels", "memberCount", "outsideRegion"].every(
              (k) => {
                const d = Object.getOwnPropertyDescriptor(receipt, k);
                return typeof d?.get === "function" && d.set === undefined;
              },
            );
            value.noAuthority = ["verified", "survives", "marker", "beforeRGBA", "afterRGBA"].every(
              (k) => !(k in receipt),
            );
            value.nativeFullBaselineEqual = equal(frame(actual), expected);
            value.stats = observation.stats();
          } catch (error) {
            value.error = String(error?.message ?? error);
          } finally {
            value.nativeReads = reads;
            value.nativeReadBytes = readBytes;
            if (fault === "receipt-reentry" || fault === "receipt-access-dispose") {
              armedAccess = undefined;
              // Crucially measured BEFORE ordinary harness disposal can revoke it.
              value.revokedBeforeCleanup = [
                "rgbaEqual",
                "observedPixels",
                "memberCount",
                "outsideRegion",
              ].every((key) => {
                try {
                  void receipt[key];
                  return false;
                } catch {
                  return true;
                }
              });
            }
            if (finalMode && observation && value.finalCapability && value.error) {
              armedAccess = undefined;
              try {
                observation.verifyFinal();
                value.retryReturned = true;
              } catch {
                value.revokedBeforeCleanup = true;
              }
            }
            observation?.dispose();
            if (observation) value.disposedStats = observation.stats();
            if (receipt) {
              try {
                void receipt.rgbaEqual;
              } catch {
                value.receiptRevoked = true;
              }
            }
            // Foreign capture canvases are also released before the cleanup witness.
            for (const l of leases) l.dispose();
            value.scratchCount = scratches.length;
            value.scratchesReleased = scratches.every((c) => c.width === 0 && c.height === 0);
            value.actualSize = [actual.canvas.width, actual.canvas.height];
            if (ownFactory) Object.defineProperty(document, "createElement", ownFactory);
            else delete document.createElement;
          }
          return value;
        };
        if (!positive) {
          out.control = run("normal");
          if (out.control.error || !out.control.nativeFullBaselineEqual) return out;
        }
        out.result = run(positive ? "normal" : mode);
      } finally {
        armedAccess = undefined;
        Object.defineProperty(proto, "getImageData", readDescriptor);
        Object.defineProperty(proto, "getContextAttributes", attributesDescriptor);
        for (const l of leases) l.dispose();
        for (const c of allCanvases) c.width = c.height = 0;
        out.released = allCanvases.every((c) => c.width === 0 && c.height === 0);
      }
      return out;
    }, mode);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    return result;
  } finally {
    await page.close();
  }
}

function premise(v) {
  assert.equal(v.oracleOpaque, true);
  if (v.mode === "black-nochange") assert.equal(v.oracleChanged, false);
  else {
    assert.equal(v.oracleChanged, true);
    assert.equal(v.clipAffectsNative, true);
    assert.equal(v.samples[0], 255, "first member clip excludes its right endpoint");
    assert.equal(v.samples[1], 255, "second member independently excludes its upper segment");
    assert.ok(v.samples[2] < 255);
    assert.ok(v.samples[3] < 255);
  }
  assert.equal(
    v.capability,
    true,
    "CAPABILITY RED after native clipped-group oracle: beginCapturedGroupObservation missing",
  );
}
function success(v, r) {
  assert.equal(r?.error, undefined);
  assert.equal(r.beforeEqual, true);
  assert.deepEqual(r.receipt, {
    rgbaEqual: true,
    observedPixels: 480,
    memberCount: 2,
    outsideRegion: "unknown",
  });
  assert.equal(r.getters, true);
  assert.equal(r.noAuthority, true);
  assert.equal(r.nativeFullBaselineEqual, true);
  assert.equal(r.originalCalls, 2);
  assert.equal(r.stateWitness.firstWidth, 1);
  assert.equal(r.stateWitness.currentWidth, 2);
  assert.equal(r.nativeReadBytes, v.requiredRead);
  assert.equal(r.stats.readBytes, v.requiredRead);
  assert.ok(r.stats.peakBytes <= v.peak);
  assert.ok(r.stats.visits >= v.A + v.N && r.stats.visits <= 10_000);
  assert.equal(r.disposedStats.retainedBytes, 0);
  assert.equal(r.receiptRevoked, true);
  assert.ok(r.scratchCount > 0);
  assert.equal(r.scratchesReleased, true);
  assert.deepEqual(r.actualSize, [32, 24]);
}
for (const mode of ["normal", "black-nochange", "different-colors"]) {
  test(`captured native group equivalence: ${mode}`, async () => {
    const v = await observe(mode);
    premise(v);
    success(v, v.result);
    if (mode === "different-colors") assert.notEqual(v.colors[0], v.colors[1]);
    assert.equal(v.released, true);
  });
}
const faults = {
  "missing-append": "finish",
  "duplicate-append": "append",
  "reverse-plan": "begin",
  foreign: "append",
  "append-state": "append",
  "finish-state": "finish",
  "early-finish": "finish",
  stale: "finish",
  dispose: "append",
  "low-read": "begin",
  "low-peak": "begin",
  "low-visits": "begin",
  "unsupported-method": "begin",
  "unsupported-composite": "begin",
  "receipt-reentry": "receipt-access",
  "receipt-access-dispose": "receipt-access",
};
for (const [mode, phase] of Object.entries(faults)) {
  test(`captured native group refuses ${mode} after successful control`, async () => {
    const v = await observe(mode);
    premise(v);
    success(v, v.control);
    const r = v.result;
    if (mode === "receipt-reentry" || mode === "receipt-access-dispose")
      console.log("PUBLIC_GROUP_RECEIPT_ACCESS=" + JSON.stringify({ mode, result: r }));
    assert.equal(r.phase, phase);
    assert.ok(r.error, "injected fault must refuse at the intended stage");
    assert.equal(r.receipt, undefined);
    assert.equal(r.unexpectedSuccess, undefined);
    if (mode === "receipt-reentry" || mode === "receipt-access-dispose") {
      assert.equal(r.baselineBeforeAccess, true);
      assert.equal(r.originalCalls, 2);
      assert.equal(r.hookCalls, 1);
      assert.equal(r.hookActualReceiver, true);
      assert.equal(r.hookArgumentCount, 0);
      assert.equal(r.hookColorSpace, "srgb");
      assert.equal(r.hookCompleted, true, "forwarded native hook must complete normally");
      assert.equal(r.firstAccessRejected, true, "the first single getter call must throw");
      assert.equal(
        r.firstAccessReturned,
        undefined,
        "a true return followed by later rejection is still a leak",
      );
      assert.equal(
        r.revokedBeforeCleanup,
        true,
        "failed outer access must permanently revoke before harness disposal",
      );
      if (mode === "receipt-reentry") {
        assert.equal(r.innerRejected, true);
        assert.equal(r.innerReturned, undefined);
      } else assert.equal(r.disposedInsideAccess, true);
    }
    if (mode.endsWith("-state")) assert.equal(r.changedState, true);
    if (mode === "unsupported-method") assert.equal(r.firstMethod, "fillRect");
    if (mode === "unsupported-composite") assert.equal(r.firstState.composite, "multiply");
    if (mode.startsWith("low-")) {
      assert.equal(r.error, "PDF_RASTER_LIMIT");
      assert.equal(r.nativeReads, 0);
      assert.equal(r.scratchCount, 0);
    }
    if (r.disposedStats) assert.equal(r.disposedStats.retainedBytes, 0);
    assert.equal(r.scratchesReleased, true);
    assert.deepEqual(r.actualSize, [32, 24]);
    assert.equal(v.released, true);
  });
}

// These compare a fixed historical snapshot only: no source-history, surviving
// contribution, marker existence or reader authority is inferred from equality.
const finalGroups = [
  ["outside state and paint", ["final-outside"]],
  ["restore original backdrop then replay", ["final-restore"]],
  ["partial erasure", ["final-erase"]],
  ["partial erasure then AA redraw residual", ["final-residual"]],
  ["early and duplicate", ["final-early", "final-duplicate"]],
  ["reserved final read budget", ["final-low-read"]],
  ["forwarded native reentry and disposal", ["final-reentry", "final-access-dispose"]],
];
for (const [label, modes] of finalGroups) {
  test(`captured native group final reference: ${label}`, async () => {
    for (const mode of modes) {
      const v = await observe(mode);
      premise(v);
      success(v, v.control);
      const r = v.result;
      console.log("PUBLIC_GROUP_FINAL_REFERENCE=" + JSON.stringify({ mode, result: r }));
      assert.equal(r.beforeEqual, true);
      if (mode === "final-low-read") {
        assert.equal(r.phase, "begin");
        assert.equal(r.error, "PDF_RASTER_LIMIT");
        assert.equal(r.nativeReads, 0);
        assert.equal(r.scratchCount, 0);
      } else {
        if (mode !== "final-early") {
          assert.equal(r.atFinishEqual, true);
          assert.equal(r.originalCalls, 2);
          assert.equal(r.independentPostEqual, true);
          assert.equal(
            r.oracleFinalEqual,
            !["final-erase", "final-residual"].includes(mode),
            "NATIVE PREMISE: independent final ROI oracle (failure is not product RED)",
          );
        }
        assert.equal(
          r.finalCapability,
          true,
          "CAPABILITY RED after native group control: verifyFinal missing",
        );
        if (["final-outside", "final-restore"].includes(mode)) {
          assert.equal(r.error, undefined);
          assert.equal(r.firstVerifyReturned, true);
          assert.equal(r.nativeReadBytes, 16 * v.A);
          assert.equal(r.stats.readBytes, 16 * v.A);
          assert.ok(r.stats.peakBytes <= v.peak);
          assert.ok(r.stats.visits >= 2 * v.A + v.N && r.stats.visits <= 50_000);
          if (mode === "final-outside") assert.equal(r.postWholeChanged, true);
        } else {
          assert.ok(r.error, "final observation must reject");
          assert.equal(r.unexpectedSuccess, undefined);
          assert.equal(r.revokedBeforeCleanup, true);
          assert.equal(r.retryReturned, undefined);
          if (mode === "final-duplicate") {
            assert.equal(r.firstVerifyReturned, true);
            assert.equal(r.phase, "verify-duplicate");
          } else if (mode !== "final-early") {
            assert.equal(r.firstVerifyRejected, true);
            assert.equal(r.firstVerifyReturned, undefined);
          }
          if (["final-reentry", "final-access-dispose"].includes(mode)) {
            assert.equal(r.hookCalls, 1);
            assert.equal(r.hookActualReceiver, true);
            assert.equal(r.hookCompleted, true);
            if (mode === "final-reentry") {
              assert.equal(r.innerRejected, true);
              assert.equal(r.innerReturned, undefined);
            } else assert.equal(r.disposedInsideAccess, true);
          }
        }
      }
      if (r.disposedStats) assert.equal(r.disposedStats.retainedBytes, 0);
      assert.equal(r.scratchesReleased, true);
      assert.deepEqual(r.actualSize, [32, 24]);
      assert.equal(v.released, true);
    }
  });
}
