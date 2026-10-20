// Public synthetic native calls only. No PDF/source/font/reader authority.
// Height checks cover changed dimension attributes, not arbitrary bitmap mutation.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
const ERROR = "PDF_CAPTURED_GROUP_WITNESS_NOT_VERIFIED";
let server, browser, cache, origin;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/witness-amortized-lifetime-"));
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

async function run(mode) {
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
        body: "<!doctype html><title>Public lifetime boundary</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const r = await page.evaluate(async (mode) => {
      const W = 96,
        H = 48;
      const proto = CanvasRenderingContext2D.prototype,
        canvasProto = HTMLCanvasElement.prototype;
      const drawing = [
        "fill",
        "stroke",
        "fillText",
        "strokeText",
        "fillRect",
        "strokeRect",
        "clearRect",
        "drawImage",
        "putImageData",
      ];
      const descriptors = new Map(
        [
          ...drawing,
          "getImageData",
          "getTransform",
          "getLineDash",
          "setTransform",
          "save",
          "restore",
        ].map((k) => [k, Object.getOwnPropertyDescriptor(proto, k)]),
      );
      const stateDescriptors = new Map(
        Object.entries(Object.getOwnPropertyDescriptors(proto)).filter(
          ([, d]) => typeof d.get === "function" && typeof d.set === "function",
        ),
      );
      const native = Object.fromEntries([...descriptors].map(([k, d]) => [k, d.value]));
      const heightDescriptor = Object.getOwnPropertyDescriptor(canvasProto, "height");
      const widthDescriptor = Object.getOwnPropertyDescriptor(canvasProto, "width");
      const nativeGetAttribute = Element.prototype.getAttribute;
      const args = [
        ["H", 8, 30],
        ["B", 52, 30],
      ];
      const canvases = [],
        leases = [],
        observations = [],
        actualCalls = [];
      const labels = new WeakMap();
      let activity,
        heightWatch,
        stage = "native-prerequisite";
      const out = { mode };
      const invoke = (k, c, a = []) => Reflect.apply(native[k], c, a);
      const frame = (c) =>
        new Uint8ClampedArray(
          invoke("getImageData", c, [0, 0, c.canvas.width, c.canvas.height]).data,
        );
      const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
      const snapshotState = (c) => ({
        size: [c.canvas.width, c.canvas.height],
        matrix: [...invoke("getTransform", c).toFloat64Array()],
        dash: [...invoke("getLineDash", c)],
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
      const stateEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const clip = (c) => {
        const before = frame(c),
          state = snapshotState(c);
        invoke("save", c);
        let result;
        try {
          invoke("setTransform", c, [1, 0, 0, 1, 0, 0]);
          c.globalAlpha = 1;
          c.globalCompositeOperation = "source-over";
          c.filter = "none";
          c.shadowColor = "rgba(0, 0, 0, 0)";
          c.fillStyle = "#ff00ff";
          invoke("fillRect", c, [0, 0, c.canvas.width, c.canvas.height]);
          result = frame(c);
        } finally {
          invoke("restore", c);
          invoke("putImageData", c, [new ImageData(before, c.canvas.width, c.canvas.height), 0, 0]);
        }
        if (!equal(before, frame(c)) || !stateEqual(state, snapshotState(c)))
          throw Error("NATIVE_CLIP_PROBE_NOT_REVERSIBLE");
        return result;
      };
      const snapshot = (c) => ({ rgba: frame(c), state: snapshotState(c), clip: clip(c) });
      const preserved = (c, s) =>
        equal(frame(c), s.rgba) && stateEqual(snapshotState(c), s.state) && equal(clip(c), s.clip);
      const make = () => {
        const canvas = document.createElement("canvas");
        canvas.width = W;
        canvas.height = H;
        canvases.push(canvas);
        const c = canvas.getContext("2d", { willReadFrequently: true });
        if (!c) throw Error("NATIVE_CONTEXT_MISSING");
        c.fillStyle = "#ffffff";
        invoke("fillRect", c, [0, 0, W, H]);
        c.fillStyle = "#121212";
        c.font = "20px serif";
        c.letterSpacing = "1px";
        c.wordSpacing = "1px";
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
      try {
        // Owner captures these forwarding intrinsics. The native getAttribute
        // remains untouched; the resize contract assumes that trusted boundary.
        Object.defineProperty(canvasProto, "height", {
          ...heightDescriptor,
          get() {
            const value = Reflect.apply(heightDescriptor.get, this, []);
            if (heightWatch && this === heightWatch.canvas) {
              heightWatch.count++;
              if (heightWatch.action && heightWatch.count === heightWatch.trigger) {
                const action = heightWatch.action;
                heightWatch.action = undefined;
                heightWatch.fired++;
                action();
              }
            }
            return value;
          },
        });
        for (const method of drawing)
          Object.defineProperty(proto, method, {
            ...descriptors.get(method),
            value: function (...callArgs) {
              const label = labels.get(this);
              const call = label ? { label, method, args: [...callArgs], completed: false } : null;
              if (call) actualCalls.push(call);
              const value = Reflect.apply(native[method], this, callArgs);
              if (call) call.completed = true;
              if (activity && this !== activity.actual && !label) {
                if (method === "putImageData") {
                  activity.seeds++;
                  activity.currentScratch = this;
                  activity.runs.push({ seed: activity.seeds, paints: [] });
                } else if (method === "fillText" && this === activity.currentScratch) {
                  activity.runs.at(-1).paints.push([...callArgs]);
                  if (
                    activity.action &&
                    activity.seeds === activity.triggerSeed &&
                    JSON.stringify(callArgs) === JSON.stringify(args[1])
                  ) {
                    const action = activity.action;
                    activity.action = undefined;
                    activity.fired++;
                    action();
                  }
                }
              }
              return value;
            },
          });
        for (const [key, descriptor] of stateDescriptors) {
          const forward = (operation, receiver, callArgs) => {
            const value = Reflect.apply(descriptor[operation], receiver, callArgs);
            if (activity && receiver === activity.currentScratch) {
              const event = {
                seed: activity.seeds,
                key,
                operation,
                value: operation === "set" ? callArgs[0] : value,
              };
              activity.stateEvents.push(event);
              if (key === "font" && activity.stateFault === operation) {
                activity.stateFault = undefined;
                activity.fired++;
                activity.faultIndex = activity.stateEvents.length - 1;
                activity.stateAction();
              }
            }
            return value;
          };
          Object.defineProperty(proto, key, {
            ...descriptor,
            get() {
              return forward("get", this, []);
            },
            set(value) {
              return forward("set", this, [value]);
            },
          });
        }
        const P = await import("/lib/trace/record-extract/page-support.ts");
        const owner = P.createPageSupportOwner(document);
        const oracle = make(),
          oracleInitial = frame(oracle);
        for (const a of args) invoke("fillText", oracle, a);
        const F = frame(oracle),
          witnesses = [];
        const resizeOracle = make();
        Reflect.apply(widthDescriptor.set, resizeOracle.canvas, [W + 1]);
        const nativeResize = snapshot(resizeOracle);
        const resizeProbePreserved = preserved(resizeOracle, nativeResize);
        let firstPaintFrame;
        for (let omitted = 0; omitted < 2; omitted++) {
          const c = make();
          invoke("fillText", c, args[1 - omitted]);
          const minus = frame(c);
          if (omitted === 1) firstPaintFrame = minus;
          witnesses.push(
            Array.from({ length: W * H }, (_, p) => p).find((p) =>
              [0, 1, 2, 3].some((k) => F[4 * p + k] !== minus[4 * p + k]),
            ),
          );
        }
        const owned = make(),
          preLeases = [0, 1].map(() => {
            const lease = P.createPageCapture({ owner, width: W, height: H });
            leases.push(lease);
            return lease;
          });
        labels.set(owned, "prerequisite");
        let capturePreserved = true;
        for (let id = 0; id < 2; id++) {
          const previous = snapshot(owned),
            count = actualCalls.length;
          preLeases[id].captureFrom({ id, method: "fillText", args: args[id] }, owned);
          capturePreserved &&= count === actualCalls.length && preserved(owned, previous);
          Reflect.apply(proto.fillText, owned, args[id]);
        }
        out.nativePrerequisite = {
          witnesses: witnesses.every(Number.isSafeInteger),
          distinctWitnesses: witnesses[0] !== witnesses[1],
          initialWhite: oracleInitial.every((v) => v === 255),
          opaqueFinal: F.every((v, i) => i % 4 !== 3 || v === 255),
          resizeProbePreserved,
          capturePreserved,
          ownedEqualsIndependent: equal(frame(owned), F),
          calls: actualCalls.filter((c) => c.label === "prerequisite"),
        };
        for (const lease of preLeases) lease.dispose();
        out.capability = typeof P.beginCapturedGroupWitnessObservation === "function";
        if (!out.capability) return out;
        const setup = (label, pendingB = false) => {
          const actual = make();
          labels.set(actual, label);
          const pair = [0, 1].map(() => {
            const lease = P.createPageCapture({ owner, width: W, height: H });
            leases.push(lease);
            return lease;
          });
          const observation = P.beginCapturedGroupWitnessObservation({
            owner,
            context: actual,
            paintIds: [0, 1],
            groups: [0, 1].map((groupId) => ({
              groupId,
              paintIds: [groupId],
              witnessPixels: [witnesses[groupId]],
            })),
            limits: { readBytes: 4 * 1024 * 1024, peakBytes: 8 * 1024 * 1024, visits: 8_000_000 },
          });
          observations.push(observation);
          for (let id = 0; id < 2; id++) {
            const { paint } = pair[id].captureFrom(
              { id, method: "fillText", args: args[id] },
              actual,
            );
            if (pendingB && id === 1) {
              if (!equal(frame(actual), firstPaintFrame))
                throw Error("FIRST_NATIVE_PAINT_BASELINE_MISMATCH");
              return { actual, pair, observation, pending: paint };
            }
            if (id === 1) heightWatch = { canvas: actual.canvas, count: 0, fired: 0 };
            observation.append(paint);
            if (id === 1) {
              out.normalAppendHeightReads = heightWatch.count;
              heightWatch = undefined;
            }
            Reflect.apply(proto.fillText, actual, args[id]);
          }
          if (!equal(frame(actual), F)) throw Error("ACTUAL_NATIVE_CONTROL_MISMATCH");
          return { actual, pair, observation };
        };
        const trace = (target) => ({
          actual: target.actual,
          seeds: 0,
          fired: 0,
          runs: [],
          stateEvents: [],
        });
        const summary = (receipt) => ({
          fullRGBAEqual: receipt.fullRGBAEqual,
          groups: receipt.groups.map((g) => ({
            groupId: g.groupId,
            status: g.status,
            differentWitnessPixels: g.differentWitnessPixels,
            checkedWitnessPixels: g.checkedWitnessPixels,
            outsideWitness: g.outsideWitness,
          })),
        });
        stage = "normal-control";
        const normal = setup("control"),
          normalSnapshot = snapshot(normal.actual);
        activity = trace(normal);
        const normalReceipt = normal.observation.finish();
        const normalRuns = activity.runs;
        const normalStateEvents = activity.stateEvents;
        activity = undefined;
        out.control = summary(normalReceipt);
        const fullRun = normalRuns.find((r) => JSON.stringify(r.paints) === JSON.stringify(args));
        const omitARun = normalRuns.find(
          (r) => JSON.stringify(r.paints) === JSON.stringify([args[1]]),
        );
        if (!fullRun || !omitARun || fullRun.seed === omitARun.seed)
          throw Error("NATIVE_REPLAY_PHASE_PREMISE_MISSING");
        out.nativeRuns = normalRuns;
        out.controlPreserved = preserved(normal.actual, normalSnapshot);
        normal.observation.dispose();
        out.controlDisposePreserved = preserved(normal.actual, normalSnapshot);
        out.controlRetained = normal.observation.stats().retainedBytes;
        for (const lease of normal.pair) lease.dispose();

        stage = "fault-target";
        const appendMode = mode.startsWith("append-");
        const target = setup("fault", appendMode);
        let expectedAfterFault = snapshot(target.actual);
        out.receiptIssued = false;
        if (appendMode) {
          activity = trace(target);
          let fired = 0;
          if (mode === "append-earlier-lease-dispose") {
            if (out.normalAppendHeightReads < 1) throw Error("APPEND_HEIGHT_PREMISE_MISSING");
            heightWatch = {
              canvas: target.actual.canvas,
              count: 0,
              fired: 0,
              trigger: out.normalAppendHeightReads,
              action() {
                target.pair[0].dispose();
              },
            };
          } else if (mode === "append-earlier-descriptor") {
            const context = target.pair[0].context;
            const original = Object.getOwnPropertyDescriptor(context, "save");
            if (!original || typeof original.value !== "function")
              throw Error("INSTALLED_DESCRIPTOR_PREMISE_MISSING");
            Object.defineProperty(context, "save", {
              ...original,
              value: function (...a) {
                return Reflect.apply(original.value, this, a);
              },
            });
            fired++;
          } else {
            const previousStyle = target.actual.fillStyle;
            target.actual.fillStyle = "#345678";
            if (target.actual.fillStyle === previousStyle)
              throw Error("STYLE_FAULT_PREMISE_MISSING");
            fired++;
            expectedAfterFault = snapshot(target.actual);
          }
          stage = "fault-append";
          out.appendError = caught(() => target.observation.append(target.pending));
          if (heightWatch) {
            fired = heightWatch.fired;
            out.appendHeightObserved = heightWatch.count;
            heightWatch = undefined;
          }
          out.fault = { fired };
          out.originalBExecuted = out.appendError === null;
          if (out.originalBExecuted) {
            Reflect.apply(proto.fillText, target.actual, args[1]);
            if (!equal(frame(target.actual), F)) throw Error("FAULT_NATIVE_B_BASELINE_MISMATCH");
            expectedAfterFault = snapshot(target.actual);
          }
          stage = "fault-finish";
          out.finishError = caught(() => {
            target.observation.finish();
            out.receiptIssued = true;
          });
          out.operationError =
            mode === "append-earlier-descriptor" ? out.finishError : out.appendError;
          out.scratchSeeds = activity.seeds;
          out.scratchRuns = activity.runs;
          activity = undefined;
        } else if (mode.startsWith("boundary-")) {
          const operation = mode === "boundary-font-set-dispose" ? "set" : "get";
          const expectedIndex = normalStateEvents.findIndex(
            (event) =>
              event.seed === fullRun.seed && event.key === "font" && event.operation === operation,
          );
          if (expectedIndex < 0) throw Error("NATIVE_FONT_BOUNDARY_PREMISE_MISSING");
          out.normalBoundaryPrefix = normalStateEvents.slice(0, expectedIndex + 1);
          activity = trace(target);
          activity.stateFault = operation;
          activity.stateAction = () => {
            if (operation === "set") target.pair[0].dispose();
            else out.swallowedReentryError = caught(() => target.observation.finish());
          };
          stage = "fault-native-state-boundary";
          out.operationError = caught(() => {
            target.observation.finish();
            out.receiptIssued = true;
          });
          out.fault = { fired: activity.fired, index: activity.faultIndex };
          out.stateEvents = activity.stateEvents;
          out.scratchSeeds = activity.seeds;
          out.scratchRuns = activity.runs;
          activity = undefined;
        } else if (mode === "control-other-lease" || mode === "omission-excluded-lease") {
          activity = trace(target);
          activity.triggerSeed = mode === "control-other-lease" ? fullRun.seed : omitARun.seed;
          activity.action = () => target.pair[0].dispose();
          stage = "fault-finish";
          out.operationError = caught(() => {
            target.observation.finish();
            out.receiptIssued = true;
          });
          out.fault = {
            fired: activity.fired,
            triggerSeed: activity.triggerSeed,
            runs: activity.runs,
          };
          activity = undefined;
        } else {
          // Measure the SAME target receipt's genuine successful getter first.
          const receipt = target.observation.finish();
          out.liveReceipt = receipt.fullRGBAEqual;
          const watchedCanvas =
            mode === "last-scan-earlier-lease"
              ? target.pair[1].context.canvas
              : target.actual.canvas;
          heightWatch = { canvas: watchedCanvas, count: 0, fired: 0 };
          out.measuredGetter = receipt.fullRGBAEqual;
          const measured = heightWatch.count;
          heightWatch = undefined;
          if (measured < 1) throw Error("NATIVE_HEIGHT_GETTER_PREMISE_MISSING");
          heightWatch = {
            canvas: watchedCanvas,
            count: 0,
            fired: 0,
            trigger: measured,
            action() {
              if (mode === "last-scan-earlier-lease") target.pair[0].dispose();
              else {
                Reflect.apply(widthDescriptor.set, target.actual.canvas, [W + 1]);
                // Intentional fault includes the native resize state reset.
                // Snapshot without a clip probe so no state is altered by injection.
                expectedAfterFault = {
                  rgba: frame(target.actual),
                  state: snapshotState(target.actual),
                  clip: null,
                };
                out.resizeAttributes = ["width", "height"].map((name) =>
                  Reflect.apply(nativeGetAttribute, target.actual.canvas, [name]),
                );
              }
            },
          };
          stage = "fault-receipt-getter";
          out.operationError = caught(() => {
            out.firstGetterValue = receipt.fullRGBAEqual;
          });
          out.fault = { fired: heightWatch.fired, measured, observed: heightWatch.count };
          heightWatch = undefined;
          out.retryGetterError = caught(() => receipt.fullRGBAEqual);
        }
        out.retryError = caught(() => target.observation.finish());
        if (mode === "last-actual-height-resize") {
          // No ordinary state/clip mutation is permitted here. A freshly resized
          // native canvas has the same full clip as an independent resize.
          expectedAfterFault.clip = nativeResize.clip;
          out.resizeNativeExpected =
            equal(expectedAfterFault.rgba, new Uint8ClampedArray((W + 1) * H * 4)) &&
            stateEqual(expectedAfterFault.state, nativeResize.state);
        }
        out.afterOperationPreserved = preserved(target.actual, expectedAfterFault);
        target.observation.dispose();
        out.afterDisposePreserved = preserved(target.actual, expectedAfterFault);
        out.retained = target.observation.stats().retainedBytes;
        out.calls = actualCalls;
      } catch (e) {
        out.error = String(e?.message ?? e);
        out.failureStage = stage;
        out.stack = String(e?.stack ?? "")
          .split("\n")
          .slice(0, 12)
          .join("\n");
      } finally {
        activity = undefined;
        heightWatch = undefined;
        try {
          for (const o of observations) o.dispose();
        } finally {
          try {
            for (const lease of leases) lease.dispose();
          } finally {
            for (const [k, d] of stateDescriptors) Object.defineProperty(proto, k, d);
            for (const [k, d] of descriptors) Object.defineProperty(proto, k, d);
            Object.defineProperty(canvasProto, "height", heightDescriptor);
            for (const canvas of canvases) canvas.width = canvas.height = 0;
            out.released = canvases.every((c) => c.width === 0 && c.height === 0);
          }
        }
      }
      return out;
    }, mode);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    return r;
  } finally {
    await page.close();
  }
}

for (const mode of [
  "control-other-lease",
  "omission-excluded-lease",
  "last-scan-earlier-lease",
  "last-actual-height-resize",
  "append-earlier-lease-dispose",
  "append-earlier-descriptor",
  "append-current-state-mismatch",
  "boundary-font-set-dispose",
  "boundary-font-get-reentry",
]) {
  test(`captured group witness amortized lifetime: ${mode}`, async () => {
    const r = await run(mode);
    console.log("PUBLIC_WITNESS_AMORTIZED_LIFETIME=" + JSON.stringify(r));
    const calls = (label) =>
      [
        ["H", 8, 30],
        ["B", 52, 30],
      ].map((args) => ({
        label,
        method: "fillText",
        args,
        completed: true,
      }));
    assert.deepEqual(r.nativePrerequisite, {
      witnesses: true,
      distinctWitnesses: true,
      initialWhite: true,
      opaqueFinal: true,
      resizeProbePreserved: true,
      capturePreserved: true,
      ownedEqualsIndependent: true,
      calls: calls("prerequisite"),
    });
    assert.equal(r.released, true);
    assert.equal(
      r.capability,
      true,
      "CAPABILITY RED only after independent native/owned-capture prerequisite",
    );
    assert.equal(r.error, undefined);
    assert.deepEqual(r.control, {
      fullRGBAEqual: true,
      groups: [0, 1].map((groupId) => ({
        groupId,
        status: "witnessed",
        differentWitnessPixels: 1,
        checkedWitnessPixels: 1,
        outsideWitness: "unknown",
      })),
    });
    assert.equal(r.controlPreserved, true);
    assert.equal(r.controlDisposePreserved, true);
    assert.equal(r.controlRetained, 0);
    assert.equal(r.fault.fired, 1, "fault must execute once at the measured native boundary");
    assert.equal(r.operationError, ERROR);
    if (mode.startsWith("last-")) {
      assert.equal(r.liveReceipt, true);
      assert.equal(r.measuredGetter, true);
      assert.ok(r.fault.measured > 0);
      assert.ok(r.fault.observed >= r.fault.measured);
      assert.equal(r.firstGetterValue, undefined, "first invalid getter must not return a value");
      assert.equal(r.retryGetterError, ERROR);
    } else assert.equal(r.receiptIssued, false);
    if (mode === "last-actual-height-resize") {
      assert.deepEqual(r.resizeAttributes, ["97", "48"]);
      assert.equal(r.resizeNativeExpected, true);
    }
    assert.equal(r.retryError, ERROR);
    assert.equal(r.afterOperationPreserved, true);
    assert.equal(r.afterDisposePreserved, true);
    assert.equal(r.retained, 0);
    if (mode.startsWith("boundary-")) {
      assert.equal(r.scratchSeeds, 1);
      assert.deepEqual(r.scratchRuns, [{ seed: 1, paints: [] }]);
      assert.deepEqual(
        r.stateEvents,
        r.normalBoundaryPrefix,
        "faulting native forward completes, but no subsequent state getter/setter may execute",
      );
      assert.equal(r.fault.index, r.stateEvents.length - 1);
      const last = r.stateEvents.at(-1);
      assert.equal(last.key, "font");
      assert.equal(last.operation, mode === "boundary-font-set-dispose" ? "set" : "get");
      if (mode === "boundary-font-get-reentry") assert.equal(r.swallowedReentryError, ERROR);
    }
    if (mode.startsWith("append-")) {
      assert.equal(r.finishError, ERROR);
      assert.equal(r.scratchSeeds, 0);
      assert.deepEqual(r.scratchRuns, []);
      if (mode !== "append-earlier-descriptor") {
        assert.equal(r.appendError, ERROR);
        assert.equal(r.originalBExecuted, false);
      }
      if (mode === "append-earlier-lease-dispose") {
        assert.ok(r.normalAppendHeightReads > 0);
        assert.ok(r.appendHeightObserved >= r.normalAppendHeightReads);
      }
      assert.deepEqual(r.calls, [
        ...calls("prerequisite"),
        ...calls("control"),
        ...calls("fault").slice(0, r.originalBExecuted ? 2 : 1),
      ]);
    } else assert.deepEqual(r.calls, ["prerequisite", "control", "fault"].flatMap(calls));
  });
}
