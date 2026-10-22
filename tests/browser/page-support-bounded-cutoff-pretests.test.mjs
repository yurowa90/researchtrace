// Public synthetic native fixtures. No product transformation or new API.
// Browser execution belongs to the chief; exact pixels and native calls are independent oracles.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, cache, origin;
before(async () => {
  cache = await mkdtemp(resolve(root, "work/support-cutoff-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
    plugins: [
      {
        name: "readonly-support-receipt",
        enforce: "pre",
        transform(source, id) {
          if (!id.split("?")[0].endsWith("/lib/trace/record-extract/page-support.ts")) return;
          // Observation only: no branch, recipe, budget or raster behavior is changed.
          assert.equal(source.split("const supportReceipts =").length, 2, "receipt anchor changed");
          return {
            code:
              source +
              `
export function __cutoffReceiptObservation(result, tokens) {
        const receipt = supportReceipts.get(result);
        if (!receipt) return { present: false, exact: false };
        receipt.check();
        return { present: true, exact: tokens.every(token => captures.has(token) && receipt.captures.get(token) === captures.get(token)) };
      }`,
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
async function run(kind) {
  const page = await browser.newPage();
  const external = [];
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(origin).origin) {
      external.push(url.origin);
      return route.abort();
    }
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Cutoff native pretest</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const result = await page.evaluate(async (kind) => {
      const W = 48,
        H = 32,
        proto = CanvasRenderingContext2D.prototype;
      const names = ["fillRect", "clearRect", "drawImage", "resetTransform", "getImageData"];
      const saved = new Map(names.map((n) => [n, Object.getOwnPropertyDescriptor(proto, n)]));
      const nativeRead = saved.get("getImageData").value;
      const nativeFill = saved.get("fillRect").value;
      const create = document.createElement;
      let active, tracker, lease;
      const native = (name, context, args) => Reflect.apply(saved.get(name).value, context, args);
      const fresh = () => {
        const c = Reflect.apply(create, document, ["canvas"]);
        c.width = W;
        c.height = H;
        return c.getContext("2d", { willReadFrequently: true });
      };
      const tuple = (c) => {
        const m = c.getTransform();
        return [m.a, m.b, m.c, m.d, m.e, m.f];
      };
      const oracle = (c) => {
        const d = Reflect.apply(nativeRead, c, [0, 0, W, H]).data;
        return {
          support: Array.from({ length: W * H }, (_, i) => i).filter((i) => d[4 * i + 3] > 0),
          opaque: Array.from({ length: W * H }, (_, i) => i).filter((i) => d[4 * i + 3] === 255),
        };
      };
      const out = { kind, nativePremise: false };
      let retained = 0,
        visits = 0;
      const baseline = fresh();
      Reflect.apply(nativeFill, baseline, [0, 0, 2, 2]);
      out.nativePremise = oracle(baseline).support.length === 4;
      baseline.canvas.width = baseline.canvas.height = 0;
      for (const name of names)
        Object.defineProperty(proto, name, {
          ...saved.get(name),
          value: function (...args) {
            if (active) {
              active.calls[name]++;
              if (name === "getImageData") active.readBytes += args[2] * args[3] * 4;
            }
            return native(name, this, args);
          },
        });
      document.createElement = function (...args) {
        const node = Reflect.apply(create, this, args);
        if (active && String(args[0]).toLowerCase() === "canvas") active.canvases.push(node);
        return node;
      };
      const source = fresh();
      try {
        const P = await import("/lib/trace/record-extract/page-support.ts");
        const N = await import("/lib/trace/record-extract/native-transform-recipe.ts");
        tracker = N.observeNativeTransforms({
          context: source,
          limits: { nodes: 1000, depth: 1000, bytes: 8_000_000, visits: 8_000_000 },
          accounting: {
            consumeVisits(n) {
              if (visits + n > 8_000_000) throw Error("PDF_RASTER_LIMIT");
              visits += n;
            },
            retainBytes(n) {
              retained += n;
            },
            releaseBytes(n) {
              retained -= n;
            },
          },
        });
        lease = P.createPageCapture({ width: W, height: H, nativeTransforms: true });
        const paints = [],
          expected = [];
        const args = [
          [-2, 0, 24, 18],
          [0, 0, 24, 18],
          [38, 22, 16, 16],
          [80, 80, 2, 2],
        ];
        for (let i = 0; i < 4; i++) {
          source.save();
          lease.mirrorState("save", [], source, i * 3);
          source.translate(0.125, 0.25);
          const clip = new Path2D();
          clip.rect(0, 0, 20, 30);
          clip.rect(4, 4, 3, 3); // evenodd hole makes path/rule observable in clipped support.
          if (i < 2) {
            source.clip(clip, "evenodd");
            lease.mirrorState("clip", [clip, "evenodd"], source, i * 3 + 1);
          }
          source.translate(1.25, 0.5); // clip-time differs from paint-time.
          source.globalAlpha = i === 1 ? 0.5 : 1;
          if (kind === "nonadditive") source.globalCompositeOperation = "copy";
          const method = kind === "nonadditive" && i === 3 ? "clearRect" : "fillRect";
          paints.push(lease.captureFrom({ id: i + 1, method, args: args[i] }, source).paint);
          const row = {};
          for (const clipped of [false, true]) {
            const c = fresh();
            if (method === "clearRect") Reflect.apply(nativeFill, c, [0, 0, W, H]);
            c.translate(0.125, 0.25);
            if (clipped && i < 2) c.clip(clip, "evenodd");
            c.translate(1.25, 0.5);
            c.globalAlpha = i === 1 ? 0.5 : 1;
            if (kind === "nonadditive") c.globalCompositeOperation = "copy";
            native(method, c, args[i]);
            row[clipped ? "clipped" : "support"] = oracle(c);
            c.canvas.width = c.canvas.height = 0;
          }
          expected.push(row);
          source.restore();
          lease.mirrorState("restore", [], source, i * 3 + 2);
        }
        out.sourceBefore = tuple(source);
        const snapshot = (r) =>
          r.paints.map((p) => ({
            id: p.id,
            support: [...p.support],
            clipped: [...p.clipped],
            opaque: [...p.opaqueOverwritePixels],
            cleared: [...p.fullyClearedPixels],
            clipLoss: p.clipLoss,
            boundary: p.pageBoundaryContact,
          }));
        const limits = { readBytes: 16 * 2 ** 20, peakBytes: 4 * 2 ** 20 };
        const observe = (mode, overrides = {}) => {
          const meter = {
            calls: Object.fromEntries(names.map((n) => [n, 0])),
            readBytes: 0,
            canvases: [],
          };
          const before = visits;
          let r, error, data, stats;
          active = meter;
          try {
            r = P.observePageSupport({
              width: W,
              height: H,
              paints,
              mode,
              ...(mode === "partition" ? { partitionStrategy: "bounded-replay" } : {}),
              limits: { ...limits, ...overrides },
            });
            data = snapshot(r);
            stats = r.stats;
          } catch (e) {
            error = e.message;
          } finally {
            active = undefined;
          }
          const clean = meter.canvases.every((c) => c.width * c.height === 0);
          return {
            r,
            report: {
              error,
              data,
              stats,
              calls: meter.calls,
              readBytes: meter.readBytes,
              clean,
              visits: visits - before,
            },
          };
        };
        const reference = observe("reference"),
          partition = observe("partition");
        out.reference = reference.report;
        out.partition = partition.report;
        try {
          out.expected = expected;
          if (reference.r && partition.r) {
            const receipt = (support) => P.__cutoffReceiptObservation(support, paints);
            out.receiptReference = receipt(reference.r);
            out.receiptPartition = receipt(partition.r);
            out.forgedReceipt = P.__cutoffReceiptObservation(
              partition.r,
              paints.map((p) => ({ ...p })),
            );
            partition.r.dispose();
            out.disposedReceipt = receipt(partition.r);
            try {
              void partition.r.paints;
              out.disposedGetter = false;
            } catch {
              out.disposedGetter = true;
            }
          }
          if (kind === "read-limit" || kind === "peak-limit") {
            const limited = observe(
              "partition",
              kind === "read-limit" ? { readBytes: 1 } : { peakBytes: W * H * 4 - 1 },
            );
            out.limited = limited.report;
            limited.r?.dispose();
          }
          if (kind === "revoked") {
            tracker.dispose();
            const revoked = observe("partition");
            out.revoked = revoked.report;
            revoked.r?.dispose();
          }
          out.sourceAfter = tuple(source);
        } finally {
          reference.r?.dispose();
          partition.r?.dispose();
        }
      } finally {
        active = undefined;
        lease?.dispose();
        tracker?.dispose();
        out.retainedAfterDispose = retained;
        out.sourceAfterDispose = tuple(source);
        source.canvas.width = source.canvas.height = 0;
        document.createElement = create;
        for (const name of names) Object.defineProperty(proto, name, saved.get(name));
      }
      return out;
    }, kind);
    assert.deepEqual(external, [], "no external request");
    assert.equal(result.nativePremise, true, "NATIVE_PREMISE: original fill/read control failed");
    assert.equal(
      result.reference.error,
      undefined,
      "NATIVE_PREMISE: exact recipe reference failed",
    );
    assert.equal(result.partition.error, undefined, "partition must return a complete result");
    assert.deepEqual(result.partition.data, result.reference.data);
    assert.equal(result.reference.clean, true);
    assert.equal(result.partition.clean, true);
    assert.equal(
      result.reference.readBytes,
      result.reference.stats.readBytes,
      "native reads corroborate read ledger",
    );
    assert.equal(
      result.partition.readBytes,
      result.partition.stats.readBytes,
      "native reads corroborate read ledger",
    );
    assert.equal(result.retainedAfterDispose, 0);
    assert.deepEqual(result.sourceAfter, result.sourceBefore);
    assert.deepEqual(result.sourceAfterDispose, result.sourceBefore);
    return result;
  } finally {
    await page.close();
  }
}
test("four additive paints remove intermediate native replay, retaining independent leaves", async () => {
  const r = await run("additive");
  assert.equal(r.reference.calls.fillRect, 8, "two passes of four actual native leaves");
  assert.equal(r.reference.calls.resetTransform > 0, true, "native recipes really replayed");
  assert.equal(
    r.partition.calls.fillRect,
    8,
    "COST_RED: partition must eliminate parent paint replays for bounded four-paint fixture",
  );
  assert.equal(
    r.partition.calls.resetTransform,
    r.reference.calls.resetTransform,
    "no parent recipe replays",
  );
  assert.equal(r.partition.calls.drawImage, 0);
});
test("clip-time, paint-time, partial alpha, empty and page-edge supports match original native oracle", async () => {
  const r = await run("additive");
  for (let i = 0; i < 4; i++) {
    assert.deepEqual(r.partition.data[i].support, r.expected[i].support.support);
    assert.deepEqual(r.partition.data[i].clipped, r.expected[i].clipped.support);
    assert.deepEqual(r.partition.data[i].opaque, r.expected[i].clipped.opaque);
    assert.deepEqual(r.partition.data[i].cleared, []);
  }
  assert.ok(r.partition.data[0].clipLoss > 0);
  assert.deepEqual(r.partition.data[1].opaque, []);
  assert.deepEqual(r.partition.data[3].support, []);
  assert.equal(r.partition.data[2].boundary, true);
});
test("support receipt preserves private capture identity and revokes on disposal", async () => {
  const r = await run("additive");
  assert.deepEqual(r.receiptPartition, { present: true, exact: true });
  assert.deepEqual(r.receiptPartition, r.receiptReference);
  assert.deepEqual(r.forgedReceipt, { present: true, exact: false });
  assert.deepEqual(r.disposedReceipt, { present: false, exact: false });
  assert.equal(r.disposedGetter, true);
});
test("nonadditive and clearRect keep independent fallback probes", async () => {
  const r = await run("nonadditive");
  assert.ok(
    r.partition.calls.fillRect + r.partition.calls.clearRect >
      r.reference.calls.fillRect + r.reference.calls.clearRect,
  );
  assert.ok(r.partition.calls.drawImage > 0, "native union fallback remains exercised");
  for (const paint of r.partition.data) assert.deepEqual(paint.opaque, []);
});
for (const kind of ["read-limit", "peak-limit"])
  test(`${kind} refuses without leaking scratch or partial result`, async () => {
    const r = await run(kind);
    assert.equal(r.limited.error, "PDF_RASTER_LIMIT");
    assert.equal(r.limited.data, undefined);
    assert.equal(r.limited.clean, true);
    assert.equal(r.limited.calls.getImageData, 0, "refuse before native read");
  });
test("revoked native source cannot become a tuple fallback and frees scratch", async () => {
  const r = await run("revoked");
  assert.equal(r.revoked.error, "PDF_PIXEL_INK_NOT_VERIFIED");
  assert.equal(r.revoked.data, undefined);
  assert.equal(r.revoked.calls.fillRect, 0);
  assert.equal(r.revoked.clean, true);
});
