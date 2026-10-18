// Public synthetic canvas fixtures only; no records. RED until pixel-observer.ts implements the P8 contract.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, cache, r;
let external = 0;

async function finiteSupportBody() {
  const P = await import("/lib/trace/record-extract/page-support.ts");
  const W = 96,
    H = 80,
    limits = { readBytes: 16 * 2 ** 20, peakBytes: 4 * 2 ** 20 };
  const fresh = () => {
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    return canvas.getContext("2d", { willReadFrequently: true });
  };
  const alpha = (c, erased = false) => {
    const d = c.getImageData(0, 0, W, H).data;
    return Array.from({ length: W * H }, (_, i) => i).filter((i) =>
      erased ? d[4 * i + 3] < 255 : d[4 * i + 3] > 0,
    );
  };
  const observe = (paints, mode = "reference") =>
    P.observePageSupport({ width: W, height: H, paints, mode, limits });
  const out = {},
    lease = P.createPageCapture({ width: W, height: H }),
    c = lease.context;
  try {
    c.fillStyle = "#000000";
    const path = new Path2D();
    path.rect(2, 2, 5, 5);
    path.rect(80, 60, 6, 6);
    const hidden = lease.capture({ id: 1, method: "fill", args: [path] });
    path.rect(40, 40, 4, 4);
    const expected = fresh(),
      original = new Path2D();
    original.rect(2, 2, 5, 5);
    original.rect(80, 60, 6, 6);
    expected.fill(original);
    const e = observe([hidden]);
    out.hidden = {
      actual: [...e.paints[0].support],
      expected: alpha(expected),
      outside: e.domain.outside,
      clipLoss: e.paints[0].clipLoss,
      remote: e.paints[0].support.includes(62 * W + 82),
      mutated: e.paints[0].support.includes(41 * W + 41),
    };
    e.dispose();
    const clip = new Path2D();
    clip.rect(0, 0, 16, H);
    c.save();
    c.clip(clip);
    const clipped = lease.capture({ id: 2, method: "fill", args: [original] });
    clip.rect(70, 50, 26, 30);
    c.restore();
    const restored = lease.capture({ id: 3, method: "fill", args: [original] }),
      ce = observe([clipped, restored]);
    out.clip = {
      clippedRemote: ce.paints[0].clipped.includes(62 * W + 82),
      restoredRemote: ce.paints[1].clipped.includes(62 * W + 82),
      loss: ce.paints[0].clipLoss,
      restoredLoss: ce.paints[1].clipLoss,
    };
    ce.dispose();
    const eraser = lease.capture({ id: 4, method: "clearRect", args: [12.25, 14.25, 9.5, 8.5] }),
      sentinel = fresh();
    sentinel.fillRect(0, 0, W, H);
    sentinel.clearRect(12.25, 14.25, 9.5, 8.5);
    const ee = observe([eraser]);
    out.erase = { actual: [...ee.paints[0].support], expected: alpha(sentinel, true) };
    ee.dispose();
    {
      c.save();
      const clip = new Path2D();
      clip.rect(0, 0, 18.5, H);
      c.clip(clip);
      const call = { method: "fillRect", args: [12.25, 14.25, 9.5, 8.5] };
      const solid = lease.capture({ id: 40, ...call });
      c.globalAlpha = 0.5;
      const partial = lease.capture({ id: 41, ...call });
      c.restore();
      c.save();
      c.globalCompositeOperation = "copy";
      const nonadditive = lease.capture({ id: 42, ...call });
      c.restore();
      const oracle = fresh();
      oracle.clip(clip);
      oracle.fillRect(...call.args);
      const bytes = oracle.getImageData(0, 0, W, H).data;
      const expected = [];
      for (let i = 0; i < W * H; i++) if (bytes[4 * i + 3] === 255) expected.push(i);
      const reference = observe([solid, partial, eraser, nonadditive]);
      const partition = observe([solid, partial, eraser, nonadditive], "partition");
      try {
        const eraseBytes = sentinel.getImageData(0, 0, W, H).data,
          cleared = [];
        for (let i = 0; i < W * H; i++) if (eraseBytes[4 * i + 3] === 0) cleared.push(i);
        const proofs = (value) =>
          value.paints.map((p) => ({
            opaque: p.opaqueOverwritePixels ? [...p.opaqueOverwritePixels] : null,
            cleared: p.fullyClearedPixels ? [...p.fullyClearedPixels] : null,
          }));
        out.coverage = {
          expected,
          cleared,
          reference: proofs(reference),
          partition: proofs(partition),
        };
      } finally {
        reference.dispose();
        partition.dispose();
      }
    }
    let one = null,
      oneExpected = null;
    for (let n = 1; n <= 512 && !one; n++) {
      const x = n / 512,
        ref = fresh();
      ref.fillRect(x, 20, 0.125, 8);
      const bytes = ref.getImageData(0, 0, W, H).data;
      if (!bytes.some((v, i) => i % 4 === 3 && v === 1)) continue;
      one = lease.capture({ id: 5, method: "fillRect", args: [x, 20, 0.125, 8] });
      oneExpected = alpha(ref);
    }
    out.alphaOneFound = !!one;
    if (one) {
      const ae = observe([one]);
      out.alphaOne = { actual: [...ae.paints[0].support], expected: oneExpected };
      ae.dispose();
    }
    const batch = [hidden, restored];
    for (let i = 0; i < 24; i++)
      batch.push(
        lease.capture({
          id: 10 + i,
          method: "fillRect",
          args: [((i * 13) % 90) + 0.25, ((i * 7) % 70) + 0.125, 5, 6],
        }),
      );
    const full = observe(batch),
      partition = observe(batch, "partition");
    out.partition = {
      reference: full.paints.map((p) => [p.id, [...p.support], [...p.clipped]]),
      actual: partition.paints.map((p) => [p.id, [...p.support], [...p.clipped]]),
    };
    full.dispose();
    partition.dispose();
    let budget = null;
    try {
      const unexpected = P.observePageSupport({
        width: W,
        height: H,
        paints: [hidden],
        mode: "reference",
        limits: { readBytes: 1, peakBytes: 4 * 2 ** 20 },
      });
      unexpected.dispose();
    } catch (error) {
      budget = error.message;
    }
    out.budget = budget;
    return out;
  } finally {
    lease.dispose();
  }
}
before(async () => {
  await mkdir(resolve(root, "work/p8-review"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/page-support-cache-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    server: { host: "127.0.0.1", port: 0 },
    logLevel: "silent",
  });
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      external++;
      return route.abort();
    }
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>P8 pixel pretest</title>",
      });
    return route.continue();
  });
  await page.goto(origin);
  r = await page.evaluate(finiteSupportBody);
  await writeFile(resolve(root, "work/p8-review/page-support-pretest.json"), JSON.stringify(r));
});
after(async () => {
  await browser?.close();
  await server?.close();
  if (cache) await rm(cache, { recursive: true, force: true });
});

test("finite page support includes disconnected components and owns the Path2D snapshot", () => {
  assert.deepEqual(r.hidden.actual, r.hidden.expected);
  assert.equal(r.hidden.outside, "unknown");
  assert.equal(r.hidden.clipLoss, 0);
  assert.equal(r.hidden.remote, true);
  assert.equal(r.hidden.mutated, false);
});
test("finite support clip snapshot survives mutation and restore", () => {
  assert.equal(r.clip.clippedRemote, false);
  assert.equal(r.clip.restoredRemote, true);
  assert.ok(r.clip.loss > 0);
  assert.equal(r.clip.restoredLoss, 0);
});
test("finite support clearRect uses opaque sentinel coverage", () => {
  assert.ok(r.erase.actual.length > 0);
  assert.deepEqual(r.erase.actual, r.erase.expected);
});
test("finite support retains alpha one exactly", () => {
  assert.equal(r.alphaOneFound, true);
  assert.deepEqual(r.alphaOne.actual, r.alphaOne.expected);
});
test("partition support equals complete independent reference probes", () => {
  assert.deepEqual(r.partition.actual, r.partition.reference);
});
test("finite support incomplete observation reports an explicit limit", () => {
  assert.equal(r.budget, "PDF_RASTER_LIMIT");
});
test("finite support pretests make no external requests", () => assert.equal(external, 0));
test("opaque overwrite coverage uses actual clipped source alpha", () => {
  assert.ok(r.coverage.expected.length > 0);
  assert.deepEqual(r.coverage.reference[0].opaque, r.coverage.expected);
  assert.deepEqual(r.coverage.reference[1].opaque, []);
  assert.deepEqual(r.coverage.reference[0].cleared, []);
});
test("complete clear coverage uses the sentinel deficit not final opacity", () => {
  assert.ok(r.coverage.cleared.length > 0);
  assert.deepEqual(r.coverage.reference[2].cleared, r.coverage.cleared);
  assert.deepEqual(r.coverage.reference[2].opaque, []);
});
test("partition preserves full source coverage sidebands", () => {
  assert.deepEqual(r.coverage.partition, r.coverage.reference);
  assert.notEqual(r.coverage.partition[0].opaque, null);
});
test("nonadditive alpha cannot certify a source-over opaque overwrite", () => {
  assert.deepEqual(r.coverage.reference[3].opaque, []);
  assert.deepEqual(r.coverage.partition[3].opaque, []);
});
