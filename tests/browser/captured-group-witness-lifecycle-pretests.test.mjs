// Public native numeric lifecycle pretests only; no PDF/font/reader authority.
// Native and owned-capture prerequisites precede the proposed API assertion.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
const ERROR = "PDF_CAPTURED_GROUP_WITNESS_NOT_VERIFIED";
let server, browser, cache, origin;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/group-witness-lifecycle-"));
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
        body: "<!doctype html><title>Public lifecycle oracle</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const value = await page.evaluate(async (mode) => {
      const W = 64,
        H = 48;
      const proto = CanvasRenderingContext2D.prototype;
      const canvasProto = HTMLCanvasElement.prototype;
      const heightDescriptor = Object.getOwnPropertyDescriptor(canvasProto, "height");
      const methods = [
        "fill",
        "stroke",
        "fillText",
        "strokeText",
        "fillRect",
        "strokeRect",
        "clearRect",
        "drawImage",
        "putImageData",
        "getImageData",
        "save",
        "restore",
        "setTransform",
        "getTransform",
        "getLineDash",
      ];
      const descriptors = new Map(
        methods.map((k) => [k, Object.getOwnPropertyDescriptor(proto, k)]),
      );
      const native = Object.fromEntries([...descriptors].map(([k, d]) => [k, d.value]));
      const canvases = [],
        leases = [],
        observations = [];
      const labels = new WeakMap(),
        calls = [],
        reads = [];
      let arm,
        heightArm,
        faultCount = 0;
      const result = { mode };
      let stage = "native-prerequisite";
      const invoke = (method, c, args = []) => Reflect.apply(native[method], c, args);
      const frame = (c) =>
        new Uint8ClampedArray(
          invoke("getImageData", c, [0, 0, c.canvas.width, c.canvas.height]).data,
        );
      const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
      const state = (c) => ({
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
      const sameState = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const clip = (c) => {
        const before = frame(c),
          beforeState = state(c);
        invoke("save", c);
        let evidence;
        try {
          invoke("setTransform", c, [1, 0, 0, 1, 0, 0]);
          c.globalAlpha = 1;
          c.globalCompositeOperation = "source-over";
          c.filter = "none";
          c.shadowColor = "rgba(0, 0, 0, 0)";
          c.fillStyle = "#ff00ff";
          invoke("fillRect", c, [0, 0, c.canvas.width, c.canvas.height]);
          evidence = frame(c);
        } finally {
          invoke("restore", c);
          invoke("putImageData", c, [new ImageData(before, c.canvas.width, c.canvas.height), 0, 0]);
        }
        if (!equal(frame(c), before) || !sameState(state(c), beforeState))
          throw Error("NATIVE_CLIP_PROBE_NOT_REVERSIBLE");
        return evidence;
      };
      const snapshot = (c) => ({ rgba: frame(c), state: state(c), clip: clip(c) });
      const preserved = (c, expected) =>
        equal(frame(c), expected.rgba) &&
        sameState(state(c), expected.state) &&
        equal(clip(c), expected.clip);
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
        // Explicit nonempty spacing avoids relying on a default-value cache.
        c.letterSpacing = "1px";
        c.wordSpacing = "1px";
        return c;
      };
      const args = ["H", 12, 30];
      const errorOf = (fn) => {
        try {
          fn();
          return null;
        } catch (e) {
          result.caughtErrors ??= [];
          if (result.caughtErrors.length < 8)
            result.caughtErrors.push({
              stage,
              message: String(e?.message ?? e),
              stack: String(e?.stack ?? "")
                .split("\n")
                .slice(0, 12)
                .join("\n"),
            });
          return String(e?.message ?? e);
        }
      };
      try {
        // Capture a forwarding height getter in Owner.imageSize. Activate only
        // for the already-finished target receipt, never during setup/capture.
        Object.defineProperty(canvasProto, "height", {
          ...heightDescriptor,
          get() {
            const returned = Reflect.apply(heightDescriptor.get, this, []);
            if (heightArm && this === heightArm.canvas) {
              heightArm.reads++;
              if (heightArm.reads === 2) {
                const action = heightArm.action;
                heightArm.fired = true;
                heightArm.action = () => {};
                action();
              }
            }
            return returned;
          },
        });
        // Instrument before the helper/owner captures intrinsics. Actual test
        // paints go through these wrappers; independent oracle/probes do not.
        for (const method of methods.slice(0, 9)) {
          Object.defineProperty(proto, method, {
            ...descriptors.get(method),
            value: function (...args) {
              const label = labels.get(this);
              const call = label ? { label, method, args: [...args], completed: false } : null;
              if (call) calls.push(call);
              const returned = Reflect.apply(native[method], this, args);
              if (call) call.completed = true;
              return returned;
            },
          });
        }
        Object.defineProperty(proto, "getImageData", {
          ...descriptors.get("getImageData"),
          value: function (...args) {
            const returned = Reflect.apply(native.getImageData, this, args);
            reads.push({ label: labels.get(this) ?? "scratch", args: [...args] });
            if (arm && this === arm.context) {
              const action = arm.action;
              arm = undefined; // One native read, one fault, no recursive injector.
              faultCount++;
              action();
            }
            return returned;
          },
        });
        const P = await import("/lib/trace/record-extract/page-support.ts");
        const owner = P.createPageSupportOwner(document);
        const oracle = make(),
          owned = make();
        const initial = frame(oracle);
        invoke("fillText", oracle, args);
        const expected = frame(oracle);
        const witness = Array.from({ length: W * H }, (_, p) => p).find((p) =>
          [0, 1, 2, 3].some((k) => initial[4 * p + k] !== expected[4 * p + k]),
        );
        const prerequisiteLease = P.createPageCapture({ owner, width: W, height: H });
        leases.push(prerequisiteLease);
        labels.set(owned, "prerequisite");
        const beforeCapture = snapshot(owned),
          callStart = calls.length;
        const capture = prerequisiteLease.captureFrom({ id: 0, method: "fillText", args }, owned);
        result.nativePrerequisite = {
          witness: Number.isSafeInteger(witness),
          opaque: expected.every((v, i) => i % 4 !== 3 || v === 255),
          captureDoesNotPaint: calls.length === callStart && preserved(owned, beforeCapture),
          capturedId: capture.paint.id,
        };
        Reflect.apply(proto.fillText, owned, args);
        result.nativePrerequisite.ownedEqualsIndependent = equal(frame(owned), expected);
        result.nativePrerequisite.calls = calls.filter((c) => c.label === "prerequisite");
        prerequisiteLease.dispose();
        result.capability = typeof P.beginCapturedGroupWitnessObservation === "function";
        if (!result.capability) return result;

        const setup = (label) => {
          stage = `${label}:make-context`;
          const context = make();
          labels.set(context, label);
          stage = `${label}:create-capture`;
          const lease = P.createPageCapture({ owner, width: W, height: H });
          leases.push(lease);
          stage = `${label}:begin`;
          const observation = P.beginCapturedGroupWitnessObservation({
            owner,
            context,
            paintIds: [0],
            groups: [{ groupId: 0, paintIds: [0], witnessPixels: [witness] }],
            limits: { readBytes: 4 * 1024 * 1024, peakBytes: 8 * 1024 * 1024, visits: 8_000_000 },
          });
          observations.push(observation);
          if (label === "fault" && mode === "post-paint-state") {
            stage = `${label}:native-save`;
            const beforeSave = state(context);
            const spacing = (c) => [c.letterSpacing, c.wordSpacing];
            result.saveDiagnostic = { beforeSpacing: spacing(context) };
            invoke("save", context);
            result.saveDiagnostic.afterSaveSpacing = spacing(context);
            // Chief's original run failed at append: native save exposed empty
            // spacing while the capture mirror held 0px. That was NOT a
            // reproduction of the later finish-state failure. Restore the
            // explicit baseline spacing before capture; keep the save/restore.
            stage = `${label}:explicit-spacing-prerequisite`;
            // Reassigning the cached value is a native no-op after save; force
            // an actual pre-paint transition, then require the exact known state.
            context.letterSpacing = "2px";
            context.wordSpacing = "2px";
            context.letterSpacing = "1px";
            context.wordSpacing = "1px";
            result.saveDiagnostic.afterExplicitSpacing = spacing(context);
            result.saveDiagnostic.stateRestored = sameState(state(context), beforeSave);
            if (!result.saveDiagnostic.stateRestored)
              throw Error("NATIVE_SAVE_SPACING_SETUP_MISMATCH");
          }
          stage = `${label}:capture-from`;
          const { paint } = lease.captureFrom({ id: 0, method: "fillText", args }, context);
          if (label === "fault" && mode === "post-paint-state")
            result.captureDiagnostic = {
              actualSpacing: [context.letterSpacing, context.wordSpacing],
              mirrorSpacing: [lease.context.letterSpacing, lease.context.wordSpacing],
              statesEqual: sameState(state(context), state(lease.context)),
            };
          stage = `${label}:append`;
          observation.append(paint);
          stage = `${label}:original-fillText`;
          Reflect.apply(proto.fillText, context, args);
          stage = `${label}:native-frame-comparison`;
          if (!equal(frame(context), expected)) throw Error("ACTUAL_NATIVE_CONTROL_MISMATCH");
          return { context, lease, observation };
        };
        // Successful helper control must precede every adversarial lifecycle case.
        const normal = setup("control");
        stage = "control:pre-finish-snapshot";
        const normalBefore = snapshot(normal.context);
        stage = "control:finish";
        const receipt = normal.observation.finish();
        stage = "control:receipt-and-preservation";
        result.control = {
          fullRGBAEqual: receipt.fullRGBAEqual,
          groups: receipt.groups.map((g) => ({
            groupId: g.groupId,
            status: g.status,
            differentWitnessPixels: g.differentWitnessPixels,
            checkedWitnessPixels: g.checkedWitnessPixels,
            outsideWitness: g.outsideWitness,
          })),
          preserved: preserved(normal.context, normalBefore),
        };
        stage = "control:dispose";
        normal.observation.dispose();
        result.control.disposedPreserved = preserved(normal.context, normalBefore);
        result.control.retained = normal.observation.stats().retainedBytes;
        normal.lease.dispose();

        const target = setup("fault");
        stage = "fault:pre-finish-snapshot";
        let expectedAfterFault = snapshot(target.context);
        if (mode === "post-paint-state") {
          stage = "fault:post-paint-native-state";
          const paintedState = state(target.context);
          invoke("restore", target.context);
          invoke("setTransform", target.context, [1, 0, 0, 1, 3, 2]);
          target.context.fillStyle = "#0088cc";
          target.context.strokeStyle = "#cc8800";
          target.context.lineWidth = 2;
          stage = "fault:post-state-snapshot";
          expectedAfterFault = snapshot(target.context);
          result.postPaintNativePremise = {
            pixelsUnchanged: equal(expectedAfterFault.rgba, expected),
            stateChanged: !sameState(expectedAfterFault.state, paintedState),
          };
          stage = "fault:historical-finish";
          result.finishError = errorOf(() => {
            const historical = target.observation.finish();
            result.historicalReceipt = {
              fullRGBAEqual: historical.fullRGBAEqual,
              status: historical.groups[0].status,
              differentWitnessPixels: historical.groups[0].differentWitnessPixels,
            };
          });
          result.retryError = errorOf(() => target.observation.finish());
        } else if (mode.startsWith("read-")) {
          arm = {
            context: target.context,
            action() {
              if (mode === "read-reentry") {
                result.innerError = errorOf(() => target.observation.finish());
              } else if (mode === "read-dispose") {
                target.observation.dispose();
              } else if (mode === "read-resize") {
                target.context.canvas.width = W + 1;
                // The intentional resize, including native state reset, is the
                // new expected borrowed state; helper must not repair/mutate it.
                target.context.letterSpacing = "1px";
                target.context.wordSpacing = "1px";
                expectedAfterFault = snapshot(target.context);
              } else if (mode === "read-lease-dispose") {
                target.lease.dispose();
              }
            },
          };
          result.finishError = errorOf(() => target.observation.finish());
          result.faultCount = faultCount;
          result.retryError = errorOf(() => target.observation.finish());
        } else {
          const stale = target.observation.finish();
          result.liveReceipt = stale.fullRGBAEqual;
          if (mode === "getter-height-lease-dispose") {
            heightArm = {
              canvas: target.context.canvas,
              reads: 0,
              fired: false,
              action: () => target.lease.dispose(),
            };
            result.getterError = errorOf(() => {
              result.firstGetterValue = stale.fullRGBAEqual;
            });
            result.heightFault = { reads: heightArm.reads, fired: heightArm.fired };
            heightArm = undefined;
            result.staleRetryGetterError = errorOf(() => stale.fullRGBAEqual);
          } else {
            if (mode === "stale-lease") target.lease.dispose();
            else target.observation.dispose();
            result.getterError = errorOf(() => stale.fullRGBAEqual);
          }
          result.retryError = errorOf(() => target.observation.finish());
        }
        arm = undefined;
        result.afterOperationPreserved = preserved(target.context, expectedAfterFault);
        target.observation.dispose();
        result.afterDisposePreserved = preserved(target.context, expectedAfterFault);
        result.retainedAfterDispose = target.observation.stats().retainedBytes;
        result.calls = calls;
        result.reads = reads;
      } catch (e) {
        result.error = String(e?.message ?? e);
        result.failureStage = stage;
        result.failureStack = String(e?.stack ?? "")
          .split("\n")
          .slice(0, 12)
          .join("\n");
      } finally {
        arm = undefined;
        heightArm = undefined;
        try {
          for (const observation of observations) observation.dispose();
        } finally {
          try {
            for (const lease of leases) lease.dispose();
          } finally {
            for (const [method, descriptor] of descriptors)
              Object.defineProperty(proto, method, descriptor);
            Object.defineProperty(canvasProto, "height", heightDescriptor);
            for (const canvas of canvases) canvas.width = canvas.height = 0;
            result.released = canvases.every((c) => c.width === 0 && c.height === 0);
          }
        }
      }
      return result;
    }, mode);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    return value;
  } finally {
    await page.close();
  }
}

for (const mode of [
  "read-reentry",
  "read-dispose",
  "read-resize",
  "read-lease-dispose",
  "stale-lease",
  "stale-dispose",
  "post-paint-state",
  "getter-height-lease-dispose",
]) {
  test(`captured group witness lifecycle: ${mode}`, async () => {
    const r = await run(mode);
    console.log("PUBLIC_GROUP_WITNESS_LIFECYCLE=" + JSON.stringify(r));
    assert.deepEqual(
      r.nativePrerequisite,
      {
        witness: true,
        opaque: true,
        captureDoesNotPaint: true,
        capturedId: 0,
        ownedEqualsIndependent: true,
        calls: [
          { label: "prerequisite", method: "fillText", args: ["H", 12, 30], completed: true },
        ],
      },
      "NATIVE PREMISE: owned capture must preserve the actual context and native original",
    );
    assert.equal(r.released, true);
    assert.equal(
      r.capability,
      true,
      "CAPABILITY RED after native/owned-capture prerequisite: beginCapturedGroupWitnessObservation missing",
    );
    assert.equal(r.error, undefined);
    assert.deepEqual(r.control, {
      fullRGBAEqual: true,
      groups: [
        {
          groupId: 0,
          status: "witnessed",
          differentWitnessPixels: 1,
          checkedWitnessPixels: 1,
          outsideWitness: "unknown",
        },
      ],
      preserved: true,
      disposedPreserved: true,
      retained: 0,
    });
    if (mode === "post-paint-state") {
      assert.equal(r.saveDiagnostic.stateRestored, true);
      assert.deepEqual(r.saveDiagnostic.afterExplicitSpacing, ["1px", "1px"]);
      assert.equal(r.captureDiagnostic.statesEqual, true);
      assert.deepEqual(r.postPaintNativePremise, { pixelsUnchanged: true, stateChanged: true });
      assert.equal(r.finishError, null);
      assert.deepEqual(r.historicalReceipt, {
        fullRGBAEqual: true,
        status: "witnessed",
        differentWitnessPixels: 1,
      });
    } else if (mode.startsWith("read-")) {
      assert.equal(
        r.faultCount,
        1,
        "fault must run in an actual finish read, never begin's B read",
      );
      assert.equal(r.finishError, ERROR);
      if (mode === "read-reentry") assert.equal(r.innerError, ERROR);
    } else {
      assert.equal(r.liveReceipt, true);
      assert.equal(r.getterError, ERROR);
      if (mode === "getter-height-lease-dispose") {
        assert.equal(
          r.heightFault.fired,
          true,
          "last native actual size read must expire the lease",
        );
        assert.ok(r.heightFault.reads >= 2);
        assert.equal(r.firstGetterValue, undefined, "the FIRST stale getter must not return true");
        assert.equal(r.staleRetryGetterError, ERROR);
      }
    }
    assert.equal(r.retryError, ERROR);
    assert.equal(r.afterOperationPreserved, true);
    assert.equal(r.afterDisposePreserved, true);
    assert.equal(r.retainedAfterDispose, 0);
    assert.deepEqual(
      r.calls,
      ["prerequisite", "control", "fault"].map((label) => ({
        label,
        method: "fillText",
        args: ["H", 12, 30],
        completed: true,
      })),
    );
  });
}
