// Synthetic native input/lifetime controls only. No PDF/source completeness or
// glyph authority. Chief runs browsers; this file never reads private records.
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
  cache = await mkdtemp(resolve(root, "work/group-witness-input-"));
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
        body: "<!doctype html><title>Public witness inputs</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const r = await page.evaluate(async (mode) => {
      const W = 32,
        H = 24,
        proto = CanvasRenderingContext2D.prototype;
      const native = Object.fromEntries(
        ["fillText", "fillRect", "getImageData"].map((k) => [k, proto[k]]),
      );
      const canvases = [],
        leases = [],
        observations = [];
      const make = () => {
        const canvas = document.createElement("canvas");
        canvas.width = W;
        canvas.height = H;
        canvases.push(canvas);
        const c = canvas.getContext("2d", { willReadFrequently: true });
        if (!c) throw Error("NATIVE_PREREQUISITE_NO_CONTEXT");
        c.fillStyle = "#ffffff";
        Reflect.apply(native.fillRect, c, [0, 0, W, H]);
        c.fillStyle = "#121212";
        c.font = "16px monospace";
        c.textBaseline = "alphabetic";
        c.globalCompositeOperation = "source-over";
        c.globalAlpha = 1;
        c.filter = "none";
        return c;
      };
      const args = [
        ["H", 2, 18],
        ["I", 18, 18],
      ];
      const draw = (c, id) => Reflect.apply(native.fillText, c, args[id]);
      const frame = (c) =>
        new Uint8ClampedArray(Reflect.apply(native.getImageData, c, [0, 0, W, H]).data);
      const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
      const differs = (a, b, p) => [0, 1, 2, 3].some((k) => a[4 * p + k] !== b[4 * p + k]);
      const r = { mode };
      try {
        const original = make(),
          omitted = make();
        const B = frame(original);
        draw(original, 0);
        draw(original, 1);
        draw(omitted, 1);
        const F = frame(original),
          M = frame(omitted);
        let witness = -1;
        for (let p = 0; p < W * H; p++)
          if (differs(F, M, p)) {
            witness = p;
            break;
          }
        r.oracle = {
          white: B.every((v) => v === 255),
          opaque: F.every((v, i) => i % 4 !== 3 || v === 255),
          witness,
          wholeDifferent: !equal(F, M),
        };
        // No capability check is allowed before the independent native oracle.
        const P = await import("/lib/trace/record-extract/page-support.ts");
        r.capability = typeof P.beginCapturedGroupWitnessObservation === "function";
        if (!r.capability) return r;
        const limits = { readBytes: 1024 * 1024, peakBytes: 1024 * 1024, visits: 100000 };
        const setup = () => {
          const context = make(),
            owner = P.createPageSupportOwner(document);
          const lease = P.createPageCapture({ owner, width: W, height: H });
          leases.push(lease);
          const input = {
            owner,
            context,
            paintIds: [0, 1],
            groups: [{ groupId: 7, paintIds: [0], witnessPixels: [witness] }],
            limits: { ...limits },
          };
          const capture = (id) =>
            lease.captureFrom({ id, method: "fillText", args: args[id] }, context).paint;
          return { context, owner, lease, input, capture };
        };
        const begin = (input) => {
          const observation = P.beginCapturedGroupWitnessObservation(input);
          observations.push(observation);
          return observation;
        };
        // Genuine owned positive control precedes every malformed-input case.
        const control = setup();
        if (mode.startsWith("huge-")) control.input.limits.peakBytes = 262144;
        const ok = begin(control.input);
        for (let id = 0; id < 2; id++) {
          ok.append(control.capture(id));
          draw(control.context, id);
        }
        const receipt = ok.finish();
        r.control = {
          nativeEqual: equal(frame(control.context), F),
          fullRGBAEqual: receipt.fullRGBAEqual,
          groups: receipt.groups.map((g) => ({
            groupId: g.groupId,
            status: g.status,
            differentWitnessPixels: g.differentWitnessPixels,
            checkedWitnessPixels: g.checkedWitnessPixels,
            outsideWitness: g.outsideWitness,
          })),
        };
        ok.dispose();
        const target = setup();
        r.accessorCalls = 0;
        r.elementDescriptors = 0;
        const accessor = (object, key) =>
          Object.defineProperty(object, key, {
            configurable: true,
            enumerable: true,
            get() {
              r.accessorCalls++;
              throw Error("INPUT_GETTER_MUST_NOT_EXECUTE");
            },
          });
        const huge = (length) =>
          new Proxy(new Array(length), {
            getOwnPropertyDescriptor(object, key) {
              if (typeof key === "string" && /^(0|[1-9][0-9]*)$/.test(key)) r.elementDescriptors++;
              return Reflect.getOwnPropertyDescriptor(object, key);
            },
          });
        let issued = false;
        try {
          if (mode === "accessor-root") accessor(target.input, "paintIds");
          if (mode === "accessor-group") accessor(target.input.groups[0], "witnessPixels");
          if (mode === "accessor-element") accessor(target.input.groups[0].witnessPixels, "0");
          if (mode === "huge-paint-manifest") {
            target.input.paintIds = huge(50000);
            target.input.limits.peakBytes = 262144;
          }
          if (mode === "huge-group-manifest") {
            target.input.groups = huge(50000);
            target.input.limits.peakBytes = 262144;
          }
          if (mode === "group-unknown-paint") target.input.groups[0].paintIds = [2];
          if (mode === "duplicate-paint-id") target.input.paintIds = [0, 0];
          if (mode === "duplicate-group-id")
            target.input.groups.push({ ...target.input.groups[0], paintIds: [1] });
          if (mode === "duplicate-member-id") target.input.groups[0].paintIds = [0, 0];
          if (mode === "duplicate-witness")
            target.input.groups[0].witnessPixels = [witness, witness];
          if (mode === "outside-witness") target.input.groups[0].witnessPixels = [W * H];
          r.refusalStage = "begin";
          const observation = begin(target.input);
          r.refusalStage = "append";
          if (mode === "capture-missing") {
            observation.append(target.capture(0));
            draw(target.context, 0);
            draw(target.context, 1);
          } else if (mode === "capture-duplicate") {
            const p = target.capture(0);
            observation.append(p);
            draw(target.context, 0);
            observation.append(p);
          } else if (mode === "capture-reversed") {
            observation.append(target.capture(1));
            draw(target.context, 1);
            observation.append(target.capture(0));
            draw(target.context, 0);
          } else if (mode === "capture-foreign-owner" || mode === "capture-foreign-context") {
            const foreignContext = mode === "capture-foreign-owner" ? target.context : make();
            const foreignOwner =
              mode === "capture-foreign-owner" ? P.createPageSupportOwner(document) : target.owner;
            const foreignLease = P.createPageCapture({ owner: foreignOwner, width: W, height: H });
            leases.push(foreignLease);
            const foreign = foreignLease.captureFrom(
              { id: 0, method: "fillText", args: args[0] },
              foreignContext,
            ).paint;
            r.foreignCaptured = true;
            r.foreignBinding = {
              sameContext: foreignContext === target.context,
              sameOwner: foreignOwner === target.owner,
            };
            observation.append(foreign);
            draw(target.context, 0);
            observation.append(target.capture(1));
            draw(target.context, 1);
          } else {
            for (let id = 0; id < 2; id++) {
              observation.append(target.capture(id));
              draw(target.context, id);
            }
          }
          r.refusalStage = "finish";
          observation.finish();
          issued = true;
        } catch (error) {
          r.refusal = String(error?.message ?? error);
        }
        r.receiptIssued = issued;
      } catch (error) {
        r.error = String(error?.message ?? error);
      } finally {
        try {
          for (const o of observations) o.dispose();
        } finally {
          try {
            for (const l of leases) l.dispose();
          } finally {
            for (const c of canvases) c.width = c.height = 0;
            r.released = canvases.every((c) => c.width === 0 && c.height === 0);
          }
        }
      }
      return r;
    }, mode);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    return r;
  } finally {
    await page.close();
  }
}
for (const mode of [
  "accessor-root",
  "accessor-group",
  "accessor-element",
  "huge-paint-manifest",
  "huge-group-manifest",
  "group-unknown-paint",
  "duplicate-paint-id",
  "duplicate-group-id",
  "duplicate-member-id",
  "duplicate-witness",
  "outside-witness",
  "capture-missing",
  "capture-duplicate",
  "capture-reversed",
  "capture-foreign-owner",
  "capture-foreign-context",
]) {
  test(`captured group witness rejects input: ${mode}`, async () => {
    const r = await run(mode);
    console.log("PUBLIC_GROUP_WITNESS_INPUT=" + JSON.stringify(r));
    assert.ok(r.oracle, "NATIVE PREMISE: independent control did not complete");
    assert.equal(r.oracle.white, true);
    assert.equal(r.oracle.opaque, true);
    assert.ok(r.oracle.witness >= 0);
    assert.equal(r.oracle.wholeDifferent, true);
    assert.equal(r.released, true);
    assert.equal(
      r.capability,
      true,
      "CAPABILITY RED after native oracle: beginCapturedGroupWitnessObservation missing",
    );
    assert.equal(r.error, undefined);
    assert.deepEqual(r.control, {
      nativeEqual: true,
      fullRGBAEqual: true,
      groups: [
        {
          groupId: 7,
          status: "witnessed",
          differentWitnessPixels: 1,
          checkedWitnessPixels: 1,
          outsideWitness: "unknown",
        },
      ],
    });
    assert.equal(r.receiptIssued, false);
    assert.equal(
      r.refusal,
      mode.startsWith("huge-") ? "PDF_RASTER_LIMIT" : "PDF_CAPTURED_GROUP_WITNESS_NOT_VERIFIED",
    );
    assert.equal(r.accessorCalls, 0);
    assert.equal(
      r.refusalStage,
      mode === "capture-missing" ? "finish" : mode.startsWith("capture-") ? "append" : "begin",
    );
    if (mode.startsWith("capture-foreign-")) {
      assert.equal(r.foreignCaptured, true);
      assert.deepEqual(r.foreignBinding, {
        sameContext: mode === "capture-foreign-owner",
        sameOwner: mode === "capture-foreign-context",
      });
    }
    if (mode.startsWith("huge-"))
      assert.equal(
        r.elementDescriptors,
        0,
        "reserve declaration metadata before traversing elements",
      );
  });
}
