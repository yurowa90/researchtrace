// Public actual-ROI arithmetic/evidence primitive only. No source, outside-ROI,
// alpha, clip, survival, final-page RGBA or reader authority is established here.
// Chief executes browsers. Both observed B and A must be opaque in this version.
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
  cache = await mkdtemp(resolve(root, "work/native-region-pretests-"));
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
        body: "<!doctype html><title>Public native ROI pretest</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const value = await page.evaluate(async (mode) => {
      const proto = CanvasRenderingContext2D.prototype;
      const methods = Object.fromEntries(
        ["stroke", "getImageData", "putImageData", "clearRect"].map((k) => [k, proto[k]]),
      );
      const nativeReadDescriptor = Object.getOwnPropertyDescriptor(proto, "getImageData");
      const NativePath = Path2D,
        W = 32,
        H = 16;
      const canvases = [],
        out = { mode };
      let lease,
        observation,
        issuedReceipt,
        retryVisit,
        reads = 0,
        readBytes = 0;
      const make = () => {
        const canvas = document.createElement("canvas");
        canvas.width = W;
        canvas.height = H;
        canvases.push(canvas);
        const c = canvas.getContext("2d", { willReadFrequently: true });
        if (!c) throw Error("NATIVE PREREQUISITE: missing context");
        c.fillStyle = "#ffffff";
        c.fillRect(0, 0, W, H);
        c.fillStyle = "#789abc";
        c.fillRect(16, 0, 16, H);
        c.strokeStyle = "#121212";
        c.lineWidth = 1;
        c.lineCap = "round";
        return c;
      };
      const frame = (c) => Reflect.apply(methods.getImageData, c, [0, 0, W, H]).data;
      const pack = (a, p) =>
        (a[p * 4] + a[p * 4 + 1] * 256 + a[p * 4 + 2] * 65536 + a[p * 4 + 3] * 16777216) >>> 0;
      const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
      const path = new NativePath();
      path.moveTo(2, 2);
      path.lineTo(28, 14);
      const draw = (c) => Reflect.apply(methods.stroke, c, [path]);
      // Adjacent spans are legal. The other observed row is deliberately separate.
      const ranges = [
          [128, 16],
          [144, 16],
          [256, 32],
        ],
        A = 64,
        R = 3;
      const selected = new Set(
        ranges.flatMap(([p, n]) => Array.from({ length: n }, (_, i) => p + i)),
      );
      const peak = 4 * W * H + 8 * A + 4 * A + 32 * R + 4 * W + 4096;
      try {
        const actual = make(),
          oracle = make();
        const before = frame(oracle);
        out.beforeEqual = equal(before, frame(actual));
        draw(oracle);
        const after = frame(oracle);
        const changes = [];
        for (let p = 0; p < W * H; p++) if (pack(before, p) !== pack(after, p)) changes.push(p);
        out.oracle = changes
          .filter((p) => selected.has(p))
          .map((p) => [p, pack(before, p), pack(after, p)]);
        out.outsideChanges = changes.filter((p) => !selected.has(p)).length;
        out.opaque =
          before.every((v, i) => i % 4 !== 3 || v === 255) &&
          after.every((v, i) => i % 4 !== 3 || v === 255);
        out.nonuniform = pack(before, 0) !== pack(before, 31);
        if (
          !out.beforeEqual ||
          !out.oracle.length ||
          !out.outsideChanges ||
          !out.opaque ||
          !out.nonuniform
        )
          return out;

        const P = await import("/lib/trace/record-extract/page-support.ts");
        out.capability =
          typeof P.beginActualRegionObservation === "function" &&
          typeof P.visitActualRegionChanges === "function";
        if (!out.capability) return out;
        // A forwarding read counter only: the owner's captured operation still
        // executes the real intrinsic with identical receiver/arguments/results.
        Object.defineProperty(proto, "getImageData", {
          ...nativeReadDescriptor,
          value(...args) {
            reads++;
            readBytes += args[2] * args[3] * 4;
            return Reflect.apply(methods.getImageData, this, args);
          },
        });
        const owner = P.createPageSupportOwner(document);
        lease = P.createPageCapture({ owner, width: W, height: H });
        const { paint } = lease.captureFrom({ id: 0, method: "stroke", args: [path] }, actual);
        const binding = { owner, paint, context: actual };
        const input = {
          ...binding,
          ranges,
          limits: { readBytes: 8 * A, peakBytes: peak, visits: 2 * out.oracle.length },
        };
        const visit = (
          receipt,
          bound = binding,
          callback = (p, b, a) => out.visited.push([p, b, a]),
        ) => P.visitActualRegionChanges(receipt, bound, callback);

        // Same owned binding succeeds before each injected fault. Failure here
        // is a control failure, never evidence for the negative being tested.
        if (mode !== "normal" && mode !== "range-mutation" && mode !== "unknown-extra") {
          out.phase = "control";
          observation = P.beginActualRegionObservation(input);
          draw(actual);
          const receipt = observation.finish();
          out.visited = [];
          visit(receipt);
          out.control = JSON.stringify(out.visited) === JSON.stringify(out.oracle);
          observation.dispose();
          observation = undefined;
          Reflect.apply(methods.putImageData, actual, [
            new ImageData(new Uint8ClampedArray(before), W, H),
            0,
            0,
          ]);
          out.reset = equal(frame(actual), before);
          if (!out.control || !out.reset) return out;
        }
        reads = 0;
        readBytes = 0;
        const badRanges = {
          empty: [],
          negative: [[-1, 1]],
          fractional: [[128.5, 1]],
          zero: [[128, 0]],
          "row-crossing": [[159, 2]],
          "out-of-range": [[512, 1]],
          overlap: [
            [128, 17],
            [144, 16],
          ],
          duplicate: [
            [128, 16],
            [128, 16],
          ],
          unsorted: [
            [256, 32],
            [128, 16],
          ],
          overflow: [[Number.MAX_SAFE_INTEGER, 2]],
        };
        if (mode in badRanges) input.ranges = badRanges[mode];
        out.getterCalls = 0;
        if (mode === "tuple-accessor") {
          const tuple = [128, 16];
          Object.defineProperty(tuple, "0", {
            get() {
              out.getterCalls++;
              return 128;
            },
          });
          input.ranges = [tuple];
        }
        if (mode === "unknown-extra")
          Object.defineProperty(input, "unrelated", {
            get() {
              out.getterCalls++;
              throw Error("UNKNOWN FIELD MUST NOT BE READ");
            },
          });
        if (mode === "low-read") input.limits.readBytes = 8 * A - 1;
        if (mode === "low-peak") input.limits.peakBytes = peak - 1;
        if (mode === "foreign-owner") input.owner = P.createPageSupportOwner(document);
        if (mode === "copied-paint") input.paint = { ...paint };
        if (mode === "foreign-context") input.context = make();
        if (mode === "disposed-capture") lease.dispose();
        if (mode === "state-before") {
          actual.lineWidth = 2;
          out.nativeChanged = actual.lineWidth === 2;
        }
        if (mode === "transparent-before") {
          Reflect.apply(methods.clearRect, actual, [0, 4, W, 1]);
          out.transparentObserved = frame(actual)[128 * 4 + 3] === 0;
        }
        if (mode === "visit-zero") input.limits.visits = 0;
        if (mode === "visit-repeat") input.limits.visits = out.oracle.length + 1;
        out.phase = "begin";
        observation = P.beginActualRegionObservation(input);
        out.beginSucceeded = true;
        if (mode === "range-mutation") {
          ranges[0][0] = 0;
          ranges[1][1] = 1;
          ranges.splice(2, 1);
        }
        draw(actual);
        if (mode === "state-after") {
          actual.lineWidth = 2;
          out.nativeChanged = actual.lineWidth === 2;
        }
        if (mode === "resize") {
          actual.canvas.width = W + 1;
          out.resizeObserved = actual.canvas.width === W + 1;
        }
        if (mode === "transparent-after") {
          Reflect.apply(methods.clearRect, actual, [0, 4, W, 1]);
          out.transparentObserved = frame(actual)[128 * 4 + 3] === 0;
        }
        out.phase = "finish";
        const receipt = observation.finish();
        issuedReceipt = receipt;
        retryVisit = () =>
          visit(receipt, binding, () => {
            out.retryCallbacks++;
          });
        out.receiptIssued = true;
        out.summary = {
          observedPixels: receipt.observedPixels,
          changedPixels: receipt.changedPixels,
          outsideRegion: receipt.outsideRegion,
        };
        out.summaryGetters = ["observedPixels", "changedPixels", "outsideRegion"].every((key) => {
          const descriptor = Object.getOwnPropertyDescriptor(receipt, key);
          return typeof descriptor?.get === "function" && descriptor.set === undefined;
        });
        out.noRawFrames = ["actualChanges", "beforeRGBA", "afterRGBA"].every(
          (key) => !(key in receipt),
        );
        out.reads = reads;
        out.readBytes = readBytes;
        out.statsAfterFinish = observation.stats();
        out.visited = [];
        out.phase = "visit";
        if (mode === "copied-receipt") visit({ ...receipt });
        else if (mode === "inherited-receipt") visit(Object.create(receipt));
        else if (mode === "foreign-binding") visit(receipt, { ...binding, context: make() });
        else if (mode === "disposed-receipt") {
          observation.dispose();
          visit(receipt);
        } else if (
          mode === "callback-dispose" ||
          mode === "callback-throw" ||
          mode === "callback-reentry"
        ) {
          visit(receipt, binding, (p, b, a) => {
            out.visited.push([p, b, a]);
            if (mode === "callback-dispose") observation.dispose();
            if (mode === "callback-throw") throw Error("PUBLIC_CALLBACK_SENTINEL");
            if (mode === "callback-reentry") {
              try {
                visit(receipt, binding, () => {
                  out.nestedCallback = true;
                });
              } catch {
                out.innerRejected = true;
              }
            }
          });
        } else {
          visit(receipt);
          if (mode === "visit-repeat") visit(receipt);
        }
        out.statsAfterVisit = observation.stats();
      } catch (error) {
        out.error = String(error?.message ?? error);
        out.reads = reads;
        out.readBytes = readBytes;
        if (issuedReceipt && (mode.startsWith("callback-") || mode.startsWith("visit-"))) {
          out.retryCallbacks = 0;
          try {
            retryVisit();
          } catch {
            out.retryRejected = true;
          }
        }
      } finally {
        observation?.dispose();
        if (observation) out.disposedStats = observation.stats();
        lease?.dispose();
        // Record borrowed actual canvas dimensions before harness cleanup.
        out.actualSizeBeforeCleanup = canvases[0] ? [canvases[0].width, canvases[0].height] : null;
        Object.defineProperty(proto, "getImageData", nativeReadDescriptor);
        for (const c of canvases) c.width = c.height = 0;
        out.released = canvases.every((c) => c.width === 0 && c.height === 0);
      }
      return out;
    }, mode);
    assert.deepEqual(external, [], "no external requests");
    assert.deepEqual(errors, [], "no page errors");
    return value;
  } finally {
    await page.close();
  }
}

function premise(v) {
  assert.equal(v.beforeEqual, true, "native same-B prerequisite");
  assert.equal(v.opaque, true);
  assert.equal(v.nonuniform, true);
  assert.ok(v.oracle.length > 0, "native stroke must change selected pixels");
  assert.ok(v.outsideChanges > 0, "native stroke also changes excluded pixels");
  assert.equal(
    v.capability,
    true,
    "CAPABILITY RED after independent native ROI oracle: region observation exports missing",
  );
}
for (const mode of ["normal", "range-mutation", "unknown-extra"]) {
  test(`actual region native observation: ${mode}`, async () => {
    const v = await observe(mode);
    premise(v);
    assert.equal(v.error, undefined);
    assert.deepEqual(v.visited, v.oracle);
    assert.deepEqual(v.summary, {
      observedPixels: 64,
      changedPixels: v.oracle.length,
      outsideRegion: "unknown",
    });
    assert.equal(v.summaryGetters, true);
    assert.equal(v.noRawFrames, true);
    assert.equal(v.readBytes, 512);
    assert.equal(v.statsAfterFinish.readBytes, 512);
    assert.equal(v.statsAfterVisit.visits, v.oracle.length);
    assert.equal(v.getterCalls, 0);
    assert.equal(v.disposedStats.retainedBytes, 0);
    assert.deepEqual(v.actualSizeBeforeCleanup, [32, 16], "dispose must preserve borrowed canvas");
    assert.equal(v.released, true);
  });
}

const beginFailures = [
  "empty",
  "negative",
  "fractional",
  "zero",
  "row-crossing",
  "out-of-range",
  "overlap",
  "duplicate",
  "unsorted",
  "overflow",
  "tuple-accessor",
  "low-read",
  "low-peak",
  "foreign-owner",
  "copied-paint",
  "foreign-context",
  "disposed-capture",
  "state-before",
  "transparent-before",
];
const finishFailures = ["state-after", "resize", "transparent-after"];
const visitFailures = [
  "copied-receipt",
  "inherited-receipt",
  "foreign-binding",
  "disposed-receipt",
  "callback-dispose",
  "callback-throw",
  "callback-reentry",
  "visit-zero",
  "visit-repeat",
];
for (const mode of [...beginFailures, ...finishFailures, ...visitFailures]) {
  test(`actual region refuses ${mode} after successful owned control`, async () => {
    const v = await observe(mode);
    premise(v);
    assert.equal(v.control, true, "unmodified identical owned control must succeed");
    assert.equal(v.reset, true);
    assert.equal(
      v.phase,
      beginFailures.includes(mode) ? "begin" : finishFailures.includes(mode) ? "finish" : "visit",
    );
    assert.ok(v.error, "the injected fault must refuse");
    if (mode === "low-read" || mode === "low-peak") assert.equal(v.error, "PDF_RASTER_LIMIT");
    if (
      [
        "empty",
        "negative",
        "fractional",
        "zero",
        "row-crossing",
        "out-of-range",
        "overlap",
        "duplicate",
        "unsorted",
        "overflow",
        "tuple-accessor",
        "low-read",
        "low-peak",
      ].includes(mode)
    )
      assert.equal(v.reads, 0, "invalid spans/budget refuse before native read");
    if (mode === "tuple-accessor") assert.equal(v.getterCalls, 0);
    if (mode.startsWith("state-")) assert.equal(v.nativeChanged, true);
    if (mode.startsWith("transparent-")) assert.equal(v.transparentObserved, true);
    if (mode === "resize") assert.equal(v.resizeObserved, true);
    if (beginFailures.includes(mode) || finishFailures.includes(mode))
      assert.equal(
        v.receiptIssued,
        undefined,
        "including transparent clear: no receipt, never an empty-change success",
      );
    if (mode === "visit-zero") assert.equal(v.visited.length, 0);
    if (mode === "visit-repeat") assert.equal(v.visited.length, v.oracle.length + 1);
    if (mode.startsWith("callback-")) assert.equal(v.visited.length, 1);
    if (mode.startsWith("callback-") || mode.startsWith("visit-")) {
      assert.equal(v.retryRejected, true);
      assert.equal(v.retryCallbacks, 0);
    }
    if (mode === "callback-reentry") {
      assert.equal(v.innerRejected, true);
      assert.equal(v.nestedCallback, undefined);
    }
    if (v.disposedStats) assert.equal(v.disposedStats.retainedBytes, 0);
    assert.deepEqual(v.actualSizeBeforeCleanup, mode === "resize" ? [33, 16] : [32, 16]);
    assert.equal(v.released, true);
  });
}
