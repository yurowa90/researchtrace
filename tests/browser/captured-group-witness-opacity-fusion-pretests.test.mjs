// Public synthetic opacity-fusion contract; independent opaque native controls.
// The real witness API is exercised. Sideband observes visit attempts only.
// Native reads cannot reveal JS scalar/word comparison counts; preflight tests
// establish the charge boundary, no omission read and no receipt after refusal.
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
  cache = await mkdtemp(resolve(root, "work/witness-opacity-fusion-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
    plugins: [
      {
        name: "witness-visit-observation",
        enforce: "pre",
        transform(source, id) {
          if (!id.split("?")[0].endsWith("/lib/trace/record-extract/page-support.ts")) return;
          const boundary = "export function beginCapturedGroupWitnessObservation(input:";
          assert.equal(source.split(boundary).length, 2, "witness function anchor changed");
          const start = source.indexOf(boundary),
            head = source.slice(0, start),
            tail = source.slice(start);
          const anchor = "  const visit = (amount = 1) => {";
          assert.equal(tail.split(anchor).length, 2, "witness visit anchor changed");
          return {
            code:
              head +
              tail.replace(
                anchor,
                anchor + "\n    globalThis.__PUBLIC_WORD_VISIT__?.({ amount, visits, reads });",
              ),
            map: null,
          };
        },
      },
    ],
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
    const u = new URL(route.request().url());
    if (u.origin !== new URL(origin).origin) {
      external.push(u.origin);
      return route.abort();
    }
    if (u.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Witness word comparison</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const report = await page.evaluate(async (mode) => {
      const proto = CanvasRenderingContext2D.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(proto, "getImageData");
      const nativeRead = descriptor.value,
        nativeFill = proto.fillRect,
        nativeMatrix = proto.getTransform;
      const canvases = [];
      let active;
      const make = (W, H) => {
        const canvas = document.createElement("canvas");
        canvas.width = W;
        canvas.height = H;
        canvases.push(canvas);
        return canvas.getContext("2d", { willReadFrequently: true });
      };
      const white = (ctx, W, H) => {
        ctx.fillStyle = "#ffffff";
        Reflect.apply(nativeFill, ctx, [0, 0, W, H]);
        ctx.fillStyle = "#000000";
      };
      const draw = (ctx) => Reflect.apply(nativeFill, ctx, [1, 1, 2, 2]);
      const frame = (ctx, W, H) =>
        new Uint8ClampedArray(Reflect.apply(nativeRead, ctx, [0, 0, W, H]).data);
      const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
      const premises = [];
      for (const H of [16, 24]) {
        const a = make(16, H),
          b = make(16, H);
        white(a, 16, H);
        white(b, 16, H);
        const before = frame(a, 16, H);
        draw(a);
        draw(b);
        const expected = frame(a, 16, H);
        premises.push({
          H,
          same: equal(expected, frame(b, 16, H)),
          opaque: expected.every((v, i) => i % 4 !== 3 || v === 255),
          witnessChanged: [0, 1, 2, 3].some((c) => before[17 * 4 + c] !== expected[17 * 4 + c]),
        });
      }
      Object.defineProperty(proto, "getImageData", {
        ...descriptor,
        value: function (...args) {
          const image = Reflect.apply(nativeRead, this, args);
          if (!active) return image;
          const row = {
            receiver: this === active.actual ? "actual" : "scratch",
            box: args.slice(0, 4),
            bytes: image.data.byteLength,
          };
          active.reads.push(row);
          const readIndex = active.reads.length;
          const alphaReads = {
            "alpha-before": [1],
            "alpha-final": [2],
            "alpha-control": [3],
            "alpha-both": [2, 3],
            "alpha-omission": [4],
          };
          if (alphaReads[active.mode]?.includes(readIndex)) {
            image.data[3] = 254;
            active.injected++;
            active.alphaFaults.push({ readIndex, alpha: image.data[3] });
          }
          if (readIndex === 3 && active.mode === "dispose-at-control-read") {
            active.injected++;
            active.observation.dispose();
          }
          if (readIndex === 3 && active.mode === "revoke-at-control-read") {
            active.injected++;
            active.lease.dispose();
          }
          return image;
        },
      });
      globalThis.__PUBLIC_WORD_VISIT__ = (row) => {
        active?.visits.push({ ...row });
      };
      const P = await import("/lib/trace/record-extract/page-support.ts");
      const owner = P.createPageSupportOwner(document);
      const observe = (H, variant = "control", visitLimit = 8000000) => {
        const W = 16,
          pixels = W * H,
          actual = make(W, H),
          oracle = make(W, H);
        white(actual, W, H);
        white(oracle, W, H);
        draw(oracle);
        const expected = frame(oracle, W, H),
          initial = frame(actual, W, H);
        const lease = P.createPageCapture({ owner, width: W, height: H });
        const state = {
          W,
          H,
          actual,
          lease,
          mode: variant,
          reads: [],
          visits: [],
          offsets: [],
          injected: 0,
          alphaFaults: [],
        };
        let observation, receipt, stats, error, decoded;
        active = state;
        try {
          observation = P.beginCapturedGroupWitnessObservation({
            owner,
            context: actual,
            paintIds: [0],
            groups: [{ groupId: 7, paintIds: [0], witnessPixels: [17] }],
            limits: { readBytes: 12 * pixels + 4, peakBytes: 1024 * 1024, visits: visitLimit },
          });
          state.observation = observation;
          const { paint } = lease.captureFrom(
            { id: 0, method: "fillRect", args: [1, 1, 2, 2] },
            actual,
          );
          observation.append(paint);
          draw(actual);
          receipt = observation.finish();
          stats = { ...observation.stats() }; // Before receipt getters' guards.
          decoded = {
            fullRGBAEqual: receipt.fullRGBAEqual,
            groups: receipt.groups.map((g) => ({
              id: g.groupId,
              status: g.status,
              different: g.differentWitnessPixels,
              checked: g.checkedWitnessPixels,
              outside: g.outsideWitness,
            })),
          };
        } catch (e) {
          error = String(e?.message ?? e);
          stats = observation?.stats();
        }
        active = undefined;
        const m = Reflect.apply(nativeMatrix, actual, []);
        const result = {
          H,
          pixels,
          error,
          issued: Boolean(receipt),
          decoded,
          stats,
          injected: state.injected,
          alphaFaults: state.alphaFaults,
          changedOffset: state.changedOffset,
          offsets: state.offsets,
          reads: state.reads,
          visits: state.visits,
          sourceEqual: equal(frame(actual, W, H), variant === "alpha-before" ? initial : expected),
          sourceIdentity: [m.a, m.b, m.c, m.d, m.e, m.f].every(
            (v, i) => v === [1, 0, 0, 1, 0, 0][i],
          ),
        };
        observation?.dispose();
        lease.dispose();
        result.retained = observation?.stats().retainedBytes ?? 0;
        if (receipt) {
          try {
            void receipt.fullRGBAEqual;
            result.revoked = false;
          } catch {
            result.revoked = true;
          }
        }
        actual.canvas.width = actual.canvas.height = 0;
        oracle.canvas.width = oracle.canvas.height = 0;
        return result;
      };
      const report = { mode, premises };
      try {
        report.control = observe(16);
        if (mode === "pixel-slope") report.larger = observe(24);
        else if (mode === "comparison-cap") {
          const pixels = report.control.pixels;
          // At 12P read bytes, the last bulk charge precedes full-frame
          // equality. This selects the actual comparison boundary with either
          // separate or fused opacity validation, without copying its cost.
          const bulk = report.control.visits.filter(
            (v) => v.reads === 12 * pixels && v.amount >= pixels,
          );
          report.comparison = bulk.at(-1);
          if (report.comparison) {
            report.cap = report.comparison.visits + pixels - 1;
            report.fault = observe(16, "control", report.cap);
          }
        } else report.fault = observe(16, mode);
      } finally {
        active = undefined;
        Object.defineProperty(proto, "getImageData", descriptor);
        delete globalThis.__PUBLIC_WORD_VISIT__;
        for (const c of canvases) c.width = c.height = 0;
      }
      return report;
    }, mode);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    return report;
  } finally {
    await page.close();
  }
}
const success = (r) => {
  assert.equal(r.error, undefined, JSON.stringify(r));
  assert.equal(r.issued, true);
  assert.deepEqual(r.decoded, {
    fullRGBAEqual: true,
    groups: [{ id: 7, status: "witnessed", different: 1, checked: 1, outside: "unknown" }],
  });
  assert.equal(r.sourceEqual, true);
  assert.equal(r.sourceIdentity, true);
  assert.equal(r.retained, 0);
  assert.equal(r.revoked, true);
  assert.equal(r.stats.readBytes, 12 * r.pixels + 4);
  assert.ok(r.stats.visits <= 8000000);
  assert.deepEqual(
    r.reads.map((row) => [row.receiver, row.box]),
    [
      ["actual", [0, 0, 16, r.H]],
      ["actual", [0, 0, 16, r.H]],
      ["scratch", [0, 0, 16, r.H]],
      ["scratch", [1, 1, 1, 1]],
    ],
  );
};
for (const mode of [
  "pixel-slope",
  "comparison-cap",
  "alpha-before",
  "alpha-final",
  "alpha-control",
  "alpha-both",
  "alpha-omission",
  "dispose-at-control-read",
  "revoke-at-control-read",
])
  test(`captured witness fused opacity and RGBA: ${mode}`, async () => {
    const r = await run(mode);
    console.log(
      "PUBLIC_WITNESS_OPACITY_FUSION=" +
        JSON.stringify({
          ...r,
          control: { ...r.control, visits: undefined },
          larger: r.larger && { ...r.larger, visits: undefined },
          fault: r.fault && { ...r.fault, visits: undefined },
        }),
    );
    assert.ok(
      r.premises.every((p) => p.same && p.opaque && p.witnessChanged),
      "NATIVE PREMISE FAILED: independent full/omission controls",
    );
    success(r.control);
    if (mode === "pixel-slope") {
      success(r.larger);
      assert.equal(
        r.larger.stats.visits - r.control.stats.visits,
        2 * (r.larger.pixels - r.control.pixels),
        "FUSION RED: B opacity plus fused F/control scan must cost 2P",
      );
      for (const result of [r.control, r.larger]) {
        const bulk = result.visits.filter(
          (v) => v.reads === 12 * result.pixels && v.amount >= result.pixels,
        );
        assert.equal(bulk.length, 1, "control read and comparison use one fused full-page scan");
        assert.equal(bulk[0].amount, result.pixels);
      }
      return;
    }
    const f = r.fault;
    assert.ok(f, "real comparison boundary must be observed");
    assert.equal(f.sourceEqual, true);
    assert.equal(f.sourceIdentity, true);
    assert.equal(f.retained, 0);
    assert.equal(f.issued, false, "nonopaque or invalid frames must not issue a receipt");
    assert.equal(
      f.error,
      mode === "comparison-cap" ? "PDF_RASTER_LIMIT" : "PDF_CAPTURED_GROUP_WITNESS_NOT_VERIFIED",
    );
    const expectedReads = mode === "alpha-before" ? 1 : mode === "alpha-omission" ? 4 : 3;
    assert.equal(
      f.reads.length,
      expectedReads,
      "B and omission reject immediately; deferred F/control reject before omission",
    );
    if (mode === "comparison-cap") {
      assert.equal(r.comparison.amount, r.control.pixels);
      assert.ok(f.stats.visits <= r.cap);
    } else {
      assert.equal(f.injected, mode === "alpha-both" ? 2 : 1);
      if (mode.startsWith("alpha-")) {
        const expected =
          mode === "alpha-before"
            ? [1]
            : mode === "alpha-final"
              ? [2]
              : mode === "alpha-control"
                ? [3]
                : mode === "alpha-both"
                  ? [2, 3]
                  : [4];
        assert.deepEqual(
          f.alphaFaults,
          expected.map((readIndex) => ({ readIndex, alpha: 254 })),
        );
      }
    }
  });
