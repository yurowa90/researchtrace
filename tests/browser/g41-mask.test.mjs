import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright";
import { createServer } from "vite";
import { mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { localReader } from "../../scripts/g37-local-reader.mjs";
test("G41 packed pixel runs match individually rasterized masks, collect exact reads and respect budgets", async (t) => {
  const root = process.cwd();
  const cacheDir = await mkdtemp(resolve(root, "node_modules/.g41-"));
  t.after(() => rm(cacheDir, { force: true, recursive: true }));
  const s = await createServer({
    root,
    cacheDir,
    configFile: false,
    envDir: false,
    logLevel: "silent",
    plugins: [await localReader(root)],
    optimizeDeps: { noDiscovery: true },
    server: {
      hmr: false,
      host: "127.0.0.1",
      port: 0,
      watch: null,
      fs: { deny: ["**/work/**", "**/.env*", "**/.git/**"] },
    },
  });
  t.after(() => s.close());
  await s.listen();
  const origin = new URL(s.resolvedUrls.local[0]).origin;
  const b = await chromium.launch();
  t.after(() => b.close());
  const p = await b.newPage({ serviceWorkers: "block" });
  await p.context().route("**/*", (r) => {
    const u = new URL(r.request().url());
    return u.origin !== origin
      ? r.abort()
      : u.pathname === "/"
        ? r.fulfill({ contentType: "text/html", body: "<!doctype html>" })
        : r.continue();
  });
  await p.goto(origin);
  const result = await p.evaluate(async () => {
    const P = await import("/lib/trace/record-extract/page-support.ts");
    const width = 256,
      height = 80,
      proto = CanvasRenderingContext2D.prototype,
      original = proto.getImageData;
    let calls = 0,
      bytes = 0;
    proto.getImageData = function (x, y, w, h) {
      calls++;
      bytes += 4 * w * h;
      return original.call(this, x, y, w, h);
    };
    const create = document.createElement;
    const surfaces = [];
    document.createElement = function (name, ...args) {
      const element = Reflect.apply(create, this, [name, ...args]);
      if (name === "canvas") surfaces.push(element);
      return element;
    };
    function run(mode, budget = 512 * 2 ** 20, account = false) {
      const lease = P.createPageCapture({ width, height });
      let out;
      try {
        const c = lease.context;
        const paints = Array.from({ length: 192 }, (_, id) => {
          c.save();
          if (id % 7 === 0) {
            const path = new Path2D();
            path.rect(15, 1, 199, 64);
            c.clip(path);
          }
          c.globalAlpha = id % 3 ? 1 : 0.5;
          const token = lease.capture({
            id,
            method: "fillRect",
            args: [(id % 64) * 4, 12 + (id % 3) * 6, 2.5, 4.5],
          });
          c.restore();
          return token;
        });
        surfaces.length = 0;
        calls = bytes = 0;
        out = P.observePageSupport({
          width,
          height,
          paints,
          mode,
          ...(mode === "partition" ? { partitionStrategy: "bounded-replay" } : {}),
          ...(account ? { accounting: { consumeVisits() {} } } : {}),
          limits: { readBytes: budget, peakBytes: 128 * 2 ** 20 },
        });
        return {
          rows: out.paints.map((p) => [
            p.support,
            p.clipped,
            p.opaqueOverwritePixels,
            p.fullyClearedPixels,
          ]),
          calls,
          bytes,
          charged: out.stats.readBytes,
          created: surfaces.length,
        };
      } finally {
        out?.dispose();
        lease.dispose();
        if (surfaces.some((s) => s.width || s.height)) throw Error("stale raster");
      }
    }
    const expected = run("reference"),
      prior = run("partition", undefined, true),
      fast = run("partition");
    const tight = run("partition", prior.bytes);
    const small = run("partition", 16 * 2 ** 20);
    if (
      JSON.stringify(expected.rows) !== JSON.stringify(small.rows) ||
      small.bytes !== small.charged
    )
      throw Error("small readback mismatch");
    // The entrance threshold is remaining bytes. The root has already
    // spent at least one full page before reaching the first child.
    const low = run("partition", 128 * 2 ** 20);
    const high = run("partition", 129 * 2 ** 20);
    for (const probe of [low, high]) {
      if (
        JSON.stringify(expected.rows) !== JSON.stringify(probe.rows) ||
        probe.bytes !== probe.charged
      )
        throw Error("threshold readback mismatch");
    }
    const clear = proto.clearRect;
    let changed;
    try {
      proto.clearRect = () => {};
      changed = run("partition");
    } finally {
      proto.clearRect = clear;
    }
    let refused = false;
    try {
      run("partition", 1);
    } catch (e) {
      refused = e.message === "PDF_RASTER_LIMIT";
    }
    return {
      tight: tight.bytes <= prior.bytes,
      captured: JSON.stringify(expected.rows) === JSON.stringify(changed.rows),
      same: JSON.stringify(expected.rows) === JSON.stringify(fast.rows),
      prior: prior.calls,
      small: small.calls,
      smallBytes: small.bytes,
      low: [low.bytes, low.calls],
      high: [high.bytes, high.calls],
      previous: prior.created,
      current: fast.created,
      now: fast.calls,
      bytes: fast.bytes,
      charged: fast.charged,
      refused,
    };
  });
  assert.equal(result.same, true);
  assert.equal(result.captured, true);
  assert.equal(result.tight, true);
  assert.equal(result.charged, result.bytes);
  assert.ok(result.refused);
  assert.deepEqual(result.low, [result.smallBytes, result.small]);
  assert.deepEqual(result.high, [result.bytes, result.now]);
  assert.ok(result.bytes > result.smallBytes && result.bytes - result.smallBytes <= 32 * 2 ** 20);
  assert.ok(result.now < 0.7 * result.small, JSON.stringify(result));
  assert.ok(result.now < result.prior, JSON.stringify(result));
  assert.ok(result.current < result.previous, JSON.stringify(result));
});
