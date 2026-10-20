// Public native primitive only. Chief executes browsers; this file grants no authority.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import { markerObservationFixture } from "../fixtures/record-extract/marker-observation-corpus.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const marker = markerObservationFixture("cell-down").pages[1].publicMarker;
// Same public reportlab source transform as the generated fixture, not private data.
const points = [marker.p, marker.q].map(([x, y]) => [x * 750, (1 - y) * 1050]);
let server, browser, cache, origin;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/native-backdrop-pretests-"));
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
        body: "<!doctype html><title>Native backdrop pretest</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const result = await page.evaluate(
      async ({ mode, points }) => {
        // Capture real intrinsics before creating any owner/capture.
        const NativePath = Path2D,
          proto = CanvasRenderingContext2D.prototype;
        const stroke = proto.stroke,
          read = proto.getImageData,
          nativeClip = proto.clip;
        const P = await import("/lib/trace/record-extract/page-support.ts");
        const W = 750,
          H = 1050,
          watched = 384944;
        const limits = { readBytes: 128 * 2 ** 20, peakBytes: 128 * 2 ** 20 };
        const canvases = [];
        const partialClip = mode === "partial-clip";
        const nonuniform = mode === "nonuniform-backdrop";
        const visitMode = mode.startsWith("visit-");
        const make = (opaque) => {
          const canvas = document.createElement("canvas");
          canvas.width = W;
          canvas.height = H;
          canvases.push(canvas);
          const c = canvas.getContext("2d", { willReadFrequently: true });
          if (opaque) {
            c.fillStyle = "#ffffff";
            c.fillRect(0, 0, W, H);
            if (nonuniform) {
              // Keep watched x=194 on white; the same stroke also crosses
              // several real opaque colored patches in all backdrop copies.
              c.fillStyle = "#9a7843";
              c.fillRect(250, 0, 60, H);
              c.fillStyle = "#255b93";
              c.fillRect(310, 0, 70, H);
              c.fillStyle = "#858585";
              c.fillRect(260, 536, 110, 10);
            }
          }
          c.setTransform(1, 0, 0, -1, 0, H);
          c.lineWidth = 1;
          c.lineCap = "round";
          c.lineJoin = "miter";
          c.miterLimit = 10;
          c.strokeStyle = "#121212";
          c.setLineDash([]);
          c.lineDashOffset = 0;
          c.globalAlpha = 1;
          c.globalCompositeOperation = "source-over";
          c.filter = "none";
          c.shadowColor = "rgba(0, 0, 0, 0)";
          c.shadowBlur = 0;
          c.shadowOffsetX = 0;
          c.shadowOffsetY = 0;
          return c;
        };
        const path = new NativePath();
        path.moveTo(...points[0]);
        path.lineTo(...points[1]);
        const frame = (c) => Reflect.apply(read, c, [0, 0, W, H]).data;
        const draw = (c) => Reflect.apply(stroke, c, [path]);
        const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
        const changed = (a, b) => {
          const result = [];
          for (let i = 0; i < a.length; i += 4)
            if ([0, 1, 2, 3].some((k) => a[i + k] !== b[i + k])) result.push(i / 4);
          return result;
        };
        const out = { mode };
        let lease, support, observation, receipt;
        try {
          const transparent = make(false),
            oracle = make(true),
            clippedOracle = make(true),
            actual = make(true);
          const before = frame(oracle);
          const oracleBackdropsMatch = equal(before, frame(clippedOracle));
          const clip = new NativePath();
          clip.rect(0, 0, 285.25, H);
          if (partialClip) Reflect.apply(nativeClip, clippedOracle, [clip]);
          draw(transparent);
          draw(oracle);
          draw(clippedOracle);
          const alphaFrame = frame(transparent),
            uncutExpected = frame(oracle),
            expected = frame(clippedOracle);
          const alpha = [];
          for (let p = 0; p < W * H; p++) if (alphaFrame[p * 4 + 3] > 0) alpha.push(p);
          const diff = changed(before, expected),
            alphaSet = new Set(alpha);
          out.native = {
            actualChanges: diff,
            unclippedChanges: changed(before, uncutExpected),
            clipAffected: changed(uncutExpected, expected),
            actualBeforeMatches: equal(before, frame(actual)),
            oracleBackdropsMatch,
            beforeOpaque: before.every((value, index) => index % 4 !== 3 || value === 255),
            backgroundSamples: [194, 270, 330].map((x) =>
              Array.from(before.slice((525 * W + x) * 4, (525 * W + x) * 4 + 4)),
            ),
            alphaSupportCount: alpha.length,
            missingFromAlpha: diff.filter((p) => !alphaSet.has(p)),
            alphaPixel: Array.from(alphaFrame.slice(watched * 4, watched * 4 + 4)),
            actualPixel: Array.from(expected.slice(watched * 4, watched * 4 + 4)),
            nativeState: {
              lineWidth: actual.lineWidth,
              lineCap: actual.lineCap,
              strokeStyle: actual.strokeStyle,
              transform: Array.from(
                ["a", "b", "c", "d", "e", "f"],
                (key) => actual.getTransform()[key],
              ),
            },
          };
          // No named import failure can masquerade as a tested native prerequisite.
          out.hasCapability = typeof P.beginActualBackdropObservation === "function";
          if (!out.hasCapability) return out;
          const owner = P.createPageSupportOwner(document);
          lease = P.createPageCapture({ owner, width: W, height: H });
          if (partialClip) {
            Reflect.apply(nativeClip, actual, [clip]);
            lease.mirrorState("clip", [clip], actual, 0);
          }
          const { paint } = lease.captureFrom({ id: 0, method: "stroke", args: [path] }, actual);
          support = P.observePageSupport({
            owner,
            width: W,
            height: H,
            paints: [paint],
            mode: "reference",
            limits,
          });
          out.originalAlpha = {
            support: [...support.paints[0].support],
            clipped: [...support.paints[0].clipped],
            clipLoss: support.paints[0].clipLoss,
            overwrite: [...support.paints[0].opaqueOverwritePixels],
          };
          const input = {
            owner,
            support,
            paint,
            context: actual,
            limits: {
              ...limits,
              visits:
                mode === "visit-zero-budget"
                  ? 0
                  : mode === "visit-repeat-budget"
                    ? diff.length + 1
                    : W * H,
            },
          };
          if (mode === "copied-support") input.support = { ...support };
          if (mode === "copied-paint") input.paint = { ...paint };
          if (mode === "foreign-owner") input.owner = P.createPageSupportOwner(document);
          if (mode === "disposed-support") support.dispose();
          if (mode === "low-read") input.limits = { ...input.limits, readBytes: 0 };
          if (mode === "low-peak") input.limits = { ...input.limits, peakBytes: 0 };
          const scratchFailure =
            mode === "scratch-context-null" || mode === "scratch-context-throw";
          const reentry = mode === "scratch-support-dispose";
          const budgetProbe = mode === "low-read" || mode === "low-peak";
          const watchFactory = scratchFailure || reentry || budgetProbe;
          let restoreFactory = () => {};
          let scratch,
            restoreContext = () => {};
          if (watchFactory) {
            // Install only after actual context/capture/support creation. Keep
            // the real canvas so cleanup assertions cannot be satisfied by a mock.
            const ownFactory = Object.getOwnPropertyDescriptor(document, "createElement");
            const nativeFactory = document.createElement;
            out.scratchContextCalls = 0;
            out.scratchFactoryCalls = 0;
            Object.defineProperty(document, "createElement", {
              configurable: true,
              value(...args) {
                if (String(args[0]).toLowerCase() === "canvas") out.scratchFactoryCalls++;
                const canvas = Reflect.apply(nativeFactory, this, args);
                if (!scratch && String(args[0]).toLowerCase() === "canvas") {
                  scratch = canvas;
                  canvases.push(canvas);
                  if (reentry) {
                    support.dispose();
                    out.supportDisposedInsideFactory = true;
                  }
                  if (scratchFailure) {
                    const ownContext = Object.getOwnPropertyDescriptor(canvas, "getContext");
                    Object.defineProperty(canvas, "getContext", {
                      configurable: true,
                      value() {
                        out.scratchContextCalls++;
                        out.scratchSizeAtFailure = [canvas.width, canvas.height];
                        if (mode === "scratch-context-throw")
                          throw Error("PUBLIC_SCRATCH_CONTEXT_FAILURE");
                        return null;
                      },
                    });
                    restoreContext = () => {
                      if (ownContext) Object.defineProperty(canvas, "getContext", ownContext);
                      else delete canvas.getContext;
                    };
                  }
                }
                return canvas;
              },
            });
            restoreFactory = () => {
              if (ownFactory) Object.defineProperty(document, "createElement", ownFactory);
              else delete document.createElement;
              out.scratchFactoryRestored = document.createElement === nativeFactory;
            };
          }
          try {
            try {
              observation = P.beginActualBackdropObservation(input);
            } finally {
              restoreFactory();
            }
            out.began = true;
            if (mode === "disposed-observation") {
              observation.dispose();
              try {
                observation.finish();
                out.disposedFinishAccepted = true;
              } catch (error) {
                out.expectedError = error.message;
              }
              out.disposedStats = observation.stats();
              return out;
            }
            if (mode === "changed-native-state") actual.lineWidth = 2;
            draw(actual); // Exactly one original native call between begin and finish.
            const after = frame(actual);
            receipt = observation.finish();
            out.finished = true;
            out.actualMatchesIndependentNative = equal(after, expected);
            out.receipt = {
              fullRGBAEqual: receipt.fullRGBAEqual,
              actualChanges: [...receipt.actualChanges],
              unclippedChanges: [...receipt.unclippedChanges],
              clipAffected: [...receipt.clipAffected],
            };
            out.alphaUnchanged =
              equal(support.paints[0].support, out.originalAlpha.support) &&
              equal(support.paints[0].clipped, out.originalAlpha.clipped) &&
              support.paints[0].clipLoss === out.originalAlpha.clipLoss &&
              equal(support.paints[0].opaqueOverwritePixels, out.originalAlpha.overwrite);
            out.stats = observation.stats();
            if (visitMode) {
              // Check capability only AFTER authentic begin/native/finish and
              // obtaining the native full-RGBA/alpha prerequisites above.
              out.hasVisitCapability = typeof P.visitActualBackdropChanges === "function";
              out.pageBytes = W * H * 4;
              const packed = (frame, p) =>
                frame[p * 4] +
                frame[p * 4 + 1] * 256 +
                frame[p * 4 + 2] * 65536 +
                frame[p * 4 + 3] * 16777216;
              out.expectedVisits = diff.map((p) => [p, packed(before, p), packed(expected, p)]);
              if (!out.hasVisitCapability) return out;
              const binding = { owner, support, paint, context: actual };
              let selected = receipt;
              if (mode === "visit-copied-receipt") selected = { ...receipt };
              if (mode === "visit-inherited-receipt") selected = Object.create(receipt);
              if (mode === "visit-foreign-binding") binding.context = make(true);
              if (mode === "visit-after-dispose") observation.dispose();
              out.visitCalls = [];
              out.nestedCalls = 0;
              const callback = (p, b, a) => {
                out.visitCalls.push([p, b, a]);
                if (mode === "visit-callback-dispose") observation.dispose();
                if (mode === "visit-callback-support-dispose") support.dispose();
                if (mode === "visit-reentry") {
                  try {
                    P.visitActualBackdropChanges(receipt, binding, () => {
                      out.nestedCalls++;
                    });
                  } catch (error) {
                    out.nestedError = error.message;
                  }
                  // Deliberately swallow nested failure: outer visitation must
                  // still see revocation and stop after this first callback.
                }
                if (mode === "visit-callback-throw") throw Error("PUBLIC_VISITOR_FAILURE");
              };
              try {
                P.visitActualBackdropChanges(selected, binding, callback);
                out.firstVisitReturned = true;
                out.statsAfterFirstVisit = observation.stats();
                if (mode === "visit-repeat-budget")
                  P.visitActualBackdropChanges(selected, binding, callback);
                out.visitReturned = true;
              } catch (error) {
                out.visitError = error.message;
              }
              out.statsAfterVisit = observation.stats();
              try {
                void receipt.actualChanges;
                out.receiptAliveAfterVisit = true;
              } catch {
                out.receiptAliveAfterVisit = false;
              }
            }
            observation.dispose();
            out.disposedStats = observation.stats(); // Administrative costs only remain readable.
            try {
              void receipt.actualChanges;
              out.disposedReceiptAccepted = true;
            } catch {
              out.disposedReceiptAccepted = false;
            }
          } catch (error) {
            out.expectedError = error.message;
          } finally {
            if (watchFactory) {
              // Read BEFORE harness cleanup; a leaked scratch must fail even
              // though the test itself releases it in the outer finally.
              out.scratchSizeAfterBegin = scratch ? [scratch.width, scratch.height] : null;
              restoreContext();
            }
          }
        } finally {
          observation?.dispose();
          support?.dispose();
          lease?.dispose();
          for (const c of canvases) c.width = c.height = 0;
          out.released = canvases.every((c) => c.width === 0 && c.height === 0);
        }
        return out;
      },
      { mode, points },
    );
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    return result;
  } finally {
    await page.close();
  }
}

const modes = [
  "normal",
  "copied-support",
  "copied-paint",
  "foreign-owner",
  "disposed-support",
  "low-read",
  "low-peak",
  "changed-native-state",
  "disposed-observation",
  "scratch-context-null",
  "scratch-context-throw",
  "partial-clip",
  "nonuniform-backdrop",
  "scratch-support-dispose",
];
for (const mode of modes)
  test(`native backdrop observation: ${mode}`, async () => {
    const r = await observe(mode);
    assert.deepEqual(r.native.nativeState, {
      lineWidth: 1,
      lineCap: "round",
      strokeStyle: "#121212",
      transform: [1, 0, 0, -1, 0, 1050],
    });
    assert.deepEqual(
      r.native.alphaPixel,
      [0, 0, 0, 0],
      "NATIVE PREREQUISITE: public transparent AA counterexample",
    );
    assert.deepEqual(
      r.native.actualPixel,
      [254, 254, 254, 255],
      "NATIVE PREREQUISITE: actual white backdrop changes",
    );
    assert.ok(
      r.native.missingFromAlpha.includes(384944),
      "NATIVE PREREQUISITE: actual contribution is outside alpha support",
    );
    assert.equal(r.released, true);
    console.log(
      "BACKDROP_NATIVE_PREREQUISITE=" +
        JSON.stringify({
          mode,
          alpha: r.native.alphaSupportCount,
          actual: r.native.actualChanges.length,
          missing: r.native.missingFromAlpha.length,
        }),
    );
    assert.equal(
      r.hasCapability,
      true,
      "CAPABILITY RED after actual native prerequisite: beginActualBackdropObservation export missing",
    );
    const positive = ["normal", "partial-clip", "nonuniform-backdrop"].includes(mode);
    if (!positive) {
      assert.equal(
        typeof r.expectedError,
        "string",
        "owned input/lifetime/state/budget rejection required",
      );
      if (mode === "scratch-context-null" || mode === "scratch-context-throw") {
        assert.match(
          r.expectedError,
          /^(PDF_PIXEL_INK_NOT_VERIFIED|PUBLIC_SCRATCH_CONTEXT_FAILURE)$/,
        );
        assert.notEqual(r.began, true, "scratch allocation failure must reject begin");
        assert.equal(r.scratchContextCalls, 1, "inject only the first real scratch context");
        assert.deepEqual(r.scratchSizeAtFailure, [750, 1050]);
        assert.equal(r.scratchFactoryRestored, true);
        assert.deepEqual(
          r.scratchSizeAfterBegin,
          [0, 0],
          "begin must release scratch backing before throwing, not rely on harness cleanup",
        );
      } else assert.match(r.expectedError, /^PDF_(PIXEL_INK_NOT_VERIFIED|RASTER_LIMIT)$/);
      if (mode === "low-read" || mode === "low-peak") {
        assert.equal(r.expectedError, "PDF_RASTER_LIMIT");
        assert.equal(
          r.scratchFactoryCalls,
          0,
          "budget rejection must precede the first scratch factory",
        );
        assert.equal(r.scratchSizeAfterBegin, null);
        assert.equal(r.scratchFactoryRestored, true);
      }
      if (mode === "scratch-support-dispose") {
        assert.equal(r.supportDisposedInsideFactory, true);
        assert.equal(r.scratchFactoryCalls, 1);
        assert.notEqual(
          r.began,
          true,
          "support invalidation during scratch construction revokes begin",
        );
        assert.equal(r.scratchFactoryRestored, true);
        assert.deepEqual(
          r.scratchSizeAfterBegin,
          [0, 0],
          "reentrant support disposal must release scratch",
        );
      }
      assert.notEqual(r.finished, true);
      if (mode === "disposed-observation") {
        assert.notEqual(r.disposedFinishAccepted, true);
        assert.equal(r.disposedStats.retainedBytes, 0);
      }
      return;
    }
    assert.equal(r.expectedError, undefined);
    assert.equal(
      r.native.actualBeforeMatches,
      true,
      "independent oracle and original share the same actual B",
    );
    assert.equal(
      r.native.oracleBackdropsMatch,
      true,
      "unclipped and clipped native oracles start from identical B",
    );
    assert.equal(r.native.beforeOpaque, true);
    assert.equal(
      r.actualMatchesIndependentNative,
      true,
      "original actual call agrees with independent full-page oracle",
    );
    assert.equal(
      r.receipt.fullRGBAEqual,
      true,
      "finish must independently compare actual post against clipped replay full RGBA",
    );
    assert.deepEqual(r.receipt.actualChanges, r.native.actualChanges);
    assert.deepEqual(r.receipt.unclippedChanges, r.native.unclippedChanges);
    assert.deepEqual(r.receipt.clipAffected, r.native.clipAffected);
    if (mode === "partial-clip") {
      assert.ok(
        r.native.clipAffected.length > 0,
        "partial clip must create measured U/C RGBA differences",
      );
      assert.ok(
        r.native.actualChanges.includes(384944),
        "clip retains the fixed alpha-missing witness",
      );
      assert.ok(r.native.unclippedChanges.length > r.native.actualChanges.length);
      assert.ok(
        r.originalAlpha.clipLoss > 0,
        "source alpha clip loss remains an independent nonzero fact",
      );
    } else assert.equal(r.originalAlpha.clipLoss, 0);
    if (mode === "nonuniform-backdrop")
      assert.equal(
        new Set(r.native.backgroundSamples.map((p) => JSON.stringify(p))).size,
        3,
        "stroke crosses three distinct actual opaque backdrop colors",
      );
    assert.equal(new Set(r.receipt.actualChanges).size, r.receipt.actualChanges.length);
    assert.equal(
      r.alphaUnchanged,
      true,
      "actual changes cannot replace alpha support/clipLoss/alpha255 overwrite evidence",
    );
    assert.equal(
      r.originalAlpha.overwrite.includes(384944),
      false,
      "backdrop alpha255 cannot mint paint alpha255 overwrite",
    );
    assert.ok(r.stats.readBytes > 0);
    assert.ok(r.stats.peakBytes > 0);
    assert.equal(r.disposedStats.retainedBytes, 0);
    assert.equal(r.disposedReceiptAccepted, false, "dispose revokes receipt data getters");
  });

const visitModes = [
  "visit-normal",
  "visit-copied-receipt",
  "visit-inherited-receipt",
  "visit-foreign-binding",
  "visit-after-dispose",
  "visit-callback-dispose",
  "visit-callback-support-dispose",
  "visit-reentry",
  "visit-callback-throw",
  "visit-zero-budget",
  "visit-repeat-budget",
];
for (const mode of visitModes)
  test(`native backdrop visitation: ${mode}`, async () => {
    const r = await observe(mode);
    assert.equal(
      r.expectedError,
      undefined,
      "PREREQUISITE: actual owned begin/native/finish must complete",
    );
    assert.equal(r.hasCapability, true);
    assert.equal(r.finished, true);
    assert.equal(r.released, true);
    assert.deepEqual(r.native.alphaPixel, [0, 0, 0, 0]);
    assert.deepEqual(r.native.actualPixel, [254, 254, 254, 255]);
    assert.ok(r.native.missingFromAlpha.includes(384944));
    assert.equal(r.native.actualBeforeMatches, true);
    assert.equal(r.native.oracleBackdropsMatch, true);
    assert.equal(r.native.beforeOpaque, true);
    assert.equal(
      r.actualMatchesIndependentNative,
      true,
      "actual original native result equals independent full-page oracle",
    );
    assert.equal(
      r.receipt.fullRGBAEqual,
      true,
      "finish has proved actual A equals clipped replay C in full RGBA",
    );
    assert.deepEqual(r.receipt.actualChanges, r.native.actualChanges);
    assert.deepEqual(r.receipt.unclippedChanges, r.native.unclippedChanges);
    assert.deepEqual(r.receipt.clipAffected, r.native.clipAffected);
    assert.equal(r.alphaUnchanged, true);
    console.log("BACKDROP_VISIT_PREREQUISITES_VERIFIED=" + mode);
    assert.equal(
      r.hasVisitCapability,
      true,
      "CAPABILITY RED after native owned finish/fullRGBA prerequisites: visitActualBackdropChanges export missing",
    );
    assert.equal(r.stats.visits, 0, "begin/finish does not spend visitor callbacks");
    assert.ok(
      r.stats.retainedBytes >= 2 * r.pageBytes,
      "finish retains authentic B/C frames, charged before returning",
    );
    assert.equal(r.disposedStats.retainedBytes, 0);
    assert.equal(r.disposedReceiptAccepted, false);
    if (mode === "visit-normal") {
      assert.equal(r.visitError, undefined);
      assert.equal(r.visitReturned, true);
      assert.deepEqual(
        r.visitCalls,
        r.expectedVisits,
        "every callback returns the authentic B/C packed RGBA for exactly actualChanges",
      );
      assert.equal(r.statsAfterVisit.visits, r.expectedVisits.length);
      assert.equal(
        r.statsAfterVisit.readBytes,
        r.stats.readBytes,
        "visitation reads retained private B/C, not a fresh canvas",
      );
      assert.equal(r.statsAfterVisit.retainedBytes, r.stats.retainedBytes);
      assert.equal(r.receiptAliveAfterVisit, true);
      assert.deepEqual(
        r.visitCalls.find(([p]) => p === 384944),
        [384944, 4294967295, 4294901502],
      );
      for (const [p, b, a] of r.visitCalls) {
        assert.ok(Number.isSafeInteger(p) && p >= 0);
        assert.ok(Number.isSafeInteger(b) && b >= 0 && b <= 4294967295);
        assert.ok(Number.isSafeInteger(a) && a >= 0 && a <= 4294967295);
      }
      return;
    }
    assert.notEqual(r.visitReturned, true);
    if (mode === "visit-repeat-budget") {
      assert.equal(r.firstVisitReturned, true);
      assert.equal(r.statsAfterFirstVisit.visits, r.expectedVisits.length);
      assert.equal(r.visitError, "PDF_RASTER_LIMIT");
      assert.deepEqual(
        r.visitCalls,
        [...r.expectedVisits, r.expectedVisits[0]],
        "repeat visit spends cumulative budget and stops before the next callback",
      );
      assert.equal(r.statsAfterVisit.visits, r.expectedVisits.length + 1);
    } else if (mode === "visit-zero-budget") {
      assert.equal(r.visitError, "PDF_RASTER_LIMIT");
      assert.deepEqual(r.visitCalls, []);
      assert.equal(r.statsAfterVisit.visits, 0);
    } else {
      assert.match(r.visitError, /^(PDF_PIXEL_INK_NOT_VERIFIED|PUBLIC_VISITOR_FAILURE)$/);
      const entered = [
        "visit-callback-dispose",
        "visit-callback-support-dispose",
        "visit-reentry",
        "visit-callback-throw",
      ].includes(mode);
      assert.deepEqual(
        r.visitCalls,
        entered ? [r.expectedVisits[0]] : [],
        "failed callback/lifetime check must not continue visitation",
      );
      assert.equal(r.statsAfterVisit.visits, entered ? 1 : 0);
      if (mode === "visit-reentry") {
        assert.equal(r.nestedCalls, 0);
        assert.equal(r.nestedError, "PDF_PIXEL_INK_NOT_VERIFIED");
      }
    }
    if (!["visit-copied-receipt", "visit-inherited-receipt"].includes(mode)) {
      assert.equal(r.receiptAliveAfterVisit, false);
      assert.equal(
        r.statsAfterVisit.retainedBytes,
        0,
        "failure revokes the original observation and releases B/C",
      );
    }
  });
