// Public synthetic native observations only; chief owns browser execution.
// Witness equality is unknown. No source/font/reader authority is established.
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
  cache = await mkdtemp(resolve(root, "work/witness-budget-"));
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
    const u = new URL(route.request().url());
    if (u.origin !== new URL(origin).origin) {
      external.push(u.origin);
      return route.abort();
    }
    if (u.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Witness budget</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const result = await page.evaluate(async (mode) => {
      const W = 64,
        H = 48,
        P = W * H,
        proto = CanvasRenderingContext2D.prototype;
      const nativeRead = proto.getImageData,
        nativePut = proto.putImageData;
      const paints = [
        [2, 2, 8, 8],
        [32, 20, 8, 8],
      ];
      const groups = [
        { groupId: 0, paintIds: [0], witnessPixels: [2 * W + 2, 40 * W + 60] },
        { groupId: 1, paintIds: [1], witnessPixels: [20 * W + 32, 41 * W + 61] },
      ];
      const boxes = groups.map((g) => {
        const xs = g.witnessPixels.map((p) => p % W),
          ys = g.witnessPixels.map((p) => Math.floor(p / W));
        return [
          Math.min(...xs),
          Math.min(...ys),
          Math.max(...xs) - Math.min(...xs) + 1,
          Math.max(...ys) - Math.min(...ys) + 1,
        ];
      });
      const Q = boxes.map((b) => b[2] * b[3]),
        requiredRead = 12 * P + 4 * Q.reduce((a, b) => a + b, 0);
      const make = () => {
        const canvas = document.createElement("canvas");
        canvas.width = W;
        canvas.height = H;
        return canvas.getContext("2d", { willReadFrequently: true });
      };
      const white = (c) => {
        c.fillStyle = "#ffffff";
        c.fillRect(0, 0, W, H);
        c.fillStyle = "#000000";
      };
      const draw = (c, omit = -1) => {
        white(c);
        paints.forEach((args, i) => {
          if (i !== omit) c.fillRect(...args);
        });
      };
      const frame = (c) => Reflect.apply(nativeRead, c, [0, 0, W, H]).data;
      const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
      const oracle = make(),
        repeat = make();
      draw(oracle);
      draw(repeat);
      const F = new Uint8ClampedArray(frame(oracle));
      const premise = {
        controlEqual: eq(F, frame(repeat)),
        opaque: F.every((v, i) => i % 4 !== 3 || v === 255),
        groups: [],
      };
      const expectedGroups = [];
      for (const g of groups) {
        const c = make();
        draw(c, g.paintIds[0]);
        const f = frame(c);
        const differentWitnessPixels = g.witnessPixels.filter((p) =>
          [0, 1, 2, 3].some((k) => F[4 * p + k] !== f[4 * p + k]),
        ).length;
        premise.groups.push(differentWitnessPixels > 0);
        expectedGroups.push({
          groupId: g.groupId,
          status: differentWitnessPixels > 0 ? "witnessed" : "unknown",
          differentWitnessPixels,
          checkedWitnessPixels: g.witnessPixels.length,
          outsideWitness: "unknown",
        });
        c.canvas.width = 0;
        c.canvas.height = 0;
      }
      oracle.canvas.width = repeat.canvas.width = 0;
      oracle.canvas.height = repeat.canvas.height = 0;
      // Capture forwarding intrinsics only after the independent native oracle.
      const reads = [],
        puts = [];
      const rd = Object.getOwnPropertyDescriptor(proto, "getImageData"),
        pd = Object.getOwnPropertyDescriptor(proto, "putImageData");
      Object.defineProperty(proto, "getImageData", {
        ...rd,
        value: function (...args) {
          const attempt = {
            canvas: this.canvas,
            args: args.slice(0, 4),
            w: this.canvas.width,
            h: this.canvas.height,
            bytes: 0,
            completed: false,
          };
          reads.push(attempt);
          const f = Reflect.apply(nativeRead, this, args);
          attempt.completed = true;
          attempt.bytes = f.data.byteLength;
          return f;
        },
      });
      Object.defineProperty(proto, "putImageData", {
        ...pd,
        value: function (...args) {
          puts.push({
            canvas: this.canvas,
            w: this.canvas.width,
            h: this.canvas.height,
            imageWidth: args[0].width,
            imageHeight: args[0].height,
          });
          return Reflect.apply(nativePut, this, args);
        },
      });
      const Pmod = await import("/lib/trace/record-extract/page-support.ts");
      const out = {
        premise,
        expectedGroups,
        requiredRead,
        Q,
        boxes,
        P,
        capability: typeof Pmod.beginCapturedGroupWitnessObservation === "function",
      };
      if (!out.capability) {
        Object.defineProperty(proto, "getImageData", rd);
        Object.defineProperty(proto, "putImageData", pd);
        return out;
      }
      const owner = Pmod.createPageSupportOwner(document);
      const run = (limits) => {
        const actual = make();
        white(actual);
        const initial = new Uint8ClampedArray(frame(actual));
        const lease = Pmod.createPageCapture({ owner, width: W, height: H });
        const start = reads.length,
          putStart = puts.length;
        let observation, receipt, error, stats;
        try {
          observation = Pmod.beginCapturedGroupWitnessObservation({
            owner,
            context: actual,
            paintIds: [0, 1],
            groups,
            limits,
          });
          for (let id = 0; id < paints.length; id++) {
            actual.fillStyle = "#000000";
            const { paint } = lease.captureFrom(
              { id, method: "fillRect", args: paints[id] },
              actual,
            );
            observation.append(paint);
            actual.fillRect(...paints[id]);
          }
          receipt = observation.finish();
          stats = { ...observation.stats() };
        } catch (e) {
          error = String(e?.message ?? e);
        }
        const recorded = reads.slice(start),
          seeded = puts.slice(putStart);
        const value = {
          error,
          issued: !!receipt,
          stats,
          fullRGBAEqual: receipt?.fullRGBAEqual,
          groups: receipt?.groups.map((g) => ({
            groupId: g.groupId,
            status: g.status,
            differentWitnessPixels: g.differentWitnessPixels,
            checkedWitnessPixels: g.checkedWitnessPixels,
            outsideWitness: g.outsideWitness,
          })),
          readAttempts: recorded.length,
          actualEqual: eq(F, frame(actual)),
          actualUntouched: eq(initial, frame(actual)),
          nativeBytes: recorded.reduce((n, r) => n + r.bytes, 0),
          reads: recorded.map((r) => ({
            receiver: r.canvas === actual.canvas ? "actual" : "scratch",
            args: r.args,
            w: r.w,
            h: r.h,
            bytes: r.bytes,
            completed: r.completed,
          })),
          seeds: seeded.map((r) => ({
            receiver: r.canvas === actual.canvas ? "actual" : "scratch",
            w: r.w,
            h: r.h,
            imageWidth: r.imageWidth,
            imageHeight: r.imageHeight,
          })),
        };
        observation?.dispose();
        if (observation) value.disposedStats = { ...observation.stats() };
        lease.dispose();
        actual.canvas.width = 0;
        actual.canvas.height = 0;
        return value;
      };
      try {
        const limits = { readBytes: requiredRead, peakBytes: 64 * 1024 * 1024, visits: 8_000_000 };
        out.control = run(limits);
        if (out.control.error) return out;
        const fault = { ...limits };
        if (mode === "read-one-short") fault.readBytes = requiredRead - 1;
        if (mode === "witness-count-undercharge")
          fault.readBytes = 12 * P + 4 * groups.reduce((n, g) => n + g.witnessPixels.length, 0);
        if (mode === "cumulative-groups") fault.readBytes = 12 * P + 4 * Math.max(...Q);
        if (mode === "peak-full-frame-floor") fault.peakBytes = 20 * P - 1;
        // Q <= P: the full-frame 20P floor also covers 16P + 4max(Q).
        // This tests the reported logical reservation boundary, not JS heap size.
        if (mode === "reported-peak-boundary") fault.peakBytes = out.control.stats.peakBytes - 1;
        if (mode === "visits-short") fault.visits = 1;
        if (mode !== "control") out.fault = run(fault);
        return out;
      } finally {
        Object.defineProperty(proto, "getImageData", rd);
        Object.defineProperty(proto, "putImageData", pd);
      }
    }, mode);
    return { ...result, external, errors };
  } finally {
    await page.close();
  }
}
for (const mode of [
  "control",
  "read-one-short",
  "witness-count-undercharge",
  "cumulative-groups",
  "peak-full-frame-floor",
  "reported-peak-boundary",
  "visits-short",
]) {
  test(`captured group witness budget: ${mode}`, async () => {
    const v = await observe(mode);
    assert.deepEqual(v.external, []);
    assert.deepEqual(v.errors, []);
    assert.equal(v.premise.controlEqual, true);
    assert.equal(v.premise.opaque, true);
    assert.ok(v.premise.groups.every(Boolean));
    assert.ok(v.Q.every((q) => q > 2));
    assert.equal(
      v.capability,
      true,
      "CAPABILITY RED after independent native control and per-group omission premises",
    );
    const c = v.control;
    assert.equal(c.error, undefined, JSON.stringify(c));
    assert.equal(c.issued, true);
    assert.equal(c.fullRGBAEqual, true);
    assert.equal(c.actualEqual, true);
    assert.deepEqual(c.groups, v.expectedGroups);
    assert.ok(
      Number.isSafeInteger(c.stats.peakBytes) &&
        c.stats.peakBytes >= 20 * v.P &&
        c.stats.peakBytes <= 64 * 1024 * 1024,
    );
    assert.ok(
      Number.isSafeInteger(c.stats.visits) && c.stats.visits > 0 && c.stats.visits <= 8_000_000,
    );
    assert.equal(c.nativeBytes, v.requiredRead);
    assert.equal(c.stats.readBytes, v.requiredRead);
    assert.ok(
      c.reads.every(
        (r) => r.completed && r.w === 64 && r.h === 48 && r.bytes === 4 * r.args[2] * r.args[3],
      ),
    );
    const full = c.reads.filter((r) => r.args.join(",") === "0,0,64,48");
    assert.equal(full.length, 3);
    assert.equal(full.filter((r) => r.receiver === "actual").length, 2);
    for (const box of v.boxes)
      assert.equal(
        c.reads.filter((r) => r.receiver === "scratch" && r.args.join(",") === box.join(","))
          .length,
        1,
      );
    assert.ok(
      c.seeds.filter(
        (r) =>
          r.receiver === "scratch" &&
          r.w === 64 &&
          r.h === 48 &&
          r.imageWidth === 64 &&
          r.imageHeight === 48,
      ).length >= 3,
    );
    assert.equal(c.disposedStats.retainedBytes, 0);
    if (mode !== "control") {
      assert.equal(v.fault.error, "PDF_RASTER_LIMIT", JSON.stringify(v.fault));
      assert.equal(v.fault.issued, false);
      assert.equal(v.fault.actualUntouched, true);
      assert.equal(v.fault.nativeBytes, 0);
      assert.equal(
        v.fault.readAttempts,
        0,
        "budget must fail before the initial native read attempt",
      );
    }
  });
}
