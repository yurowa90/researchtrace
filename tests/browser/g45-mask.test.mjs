import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright";
import { createServer } from "vite";
import { mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { localReader } from "../../scripts/g37-local-reader.mjs";
test("G45 skips redundant unclipped rasters without losing clip, opacity or clear evidence", async (t) => {
  const root = process.cwd();
  const cacheDir = await mkdtemp(resolve(root, "node_modules/.g45-"));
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
    const width = 64,
      height = 48,
      pageBytes = width * height * 4,
      proto = CanvasRenderingContext2D.prototype,
      original = proto.getImageData;
    let calls = 0,
      bytes = 0;
    proto.getImageData = function (...args) {
      const image = Reflect.apply(original, this, args);
      calls++;
      bytes += image.data.byteLength;
      return image;
    };
    const owner = P.createPageSupportOwner(document);
    const create = document.createElement;
    const surfaces = [];
    document.createElement = function (name, ...args) {
      const element = Reflect.apply(create, this, [name, ...args]);
      if (name === "canvas") surfaces.push(element);
      return element;
    };
    function run(fixture, variant, readBytes = 16 * 2 ** 20) {
      surfaces.length = 0;
      const lease = P.createPageCapture({ width, height, owner });
      let out;
      try {
        const c = lease.context;
        const paints = [];
        const paint = (method, ...args) =>
          paints.push(lease.capture({ id: paints.length, method, args }));
        c.globalCompositeOperation = "source-over";
        if (fixture === "strips") {
          // Two 22-row strips separated by a gap. Each child of the root
          // still needs a parent probe. Never read or fill the gap.
          for (let i = 0; i < 144; i++) paint("fillRect", 0, (i % 2) * 26, 1, 22);
        } else if (fixture === "mixed") {
          paint("fillRect", 0, 2, 12, 8);
          c.save();
          const clip = new Path2D();
          clip.rect(4, 4, 12, 12);
          c.clip(clip);
          paint("fillRect", 2, 1, 24, 16);
          c.globalAlpha = 0.5;
          paint("fillRect", 3, 6, 8, 8);
          c.restore();
          paint("clearRect", 14.25, 6, 12.5, 8);
        } else {
          c.lineWidth = 2;
          for (let i = 0; i < (fixture === "one" ? 1 : 8); i++) {
            const path = new Path2D();
            path.moveTo(0, 3 + 5 * i);
            path.lineTo(56, 3 + 5 * i);
            c.globalAlpha = i % 2 ? 0.5 : 1;
            paint("stroke", path);
          }
        }
        let charged = 0;
        calls = bytes = 0;
        out = P.observePageSupport({
          width,
          height,
          owner,
          paints,
          ...(variant === "reference"
            ? { mode: "reference" }
            : { mode: "partition", partitionStrategy: "bounded-replay" }),
          ...(variant === "metered"
            ? {
                accounting: {
                  consumeVisits() {},
                  consumeReadBytes(n) {
                    charged += n;
                  },
                },
              }
            : {}),
          limits: { readBytes, peakBytes: 8 * 2 ** 20 },
        });
        if (bytes !== out.stats.readBytes || (variant === "metered" && charged !== bytes))
          throw Error("read ledger mismatch");
        return {
          rows: out.paints.map((row) => ({ ...row })),
          draws: out.stats.drawCalls,
          calls,
          bytes,
        };
      } finally {
        out?.dispose();
        lease.dispose();
        if (surfaces.some((s) => s.width || s.height)) throw Error("stale raster");
      }
    }
    const { planTextCompositions } =
      await import("/lib/trace/record-extract/text-composition-plan.ts");
    const own = P.isLocalPixelRow;
    const lease = P.createPageCapture({ width, height, owner });
    const paint = lease.capture({ id: 0, method: "fillRect", args: [1, 2, 20, 16] });
    const receipt = P.observePageSupport({
      width,
      height,
      paints: [paint],
      owner,
      mode: "partition",
      partitionStrategy: "bounded-replay",
      limits: { readBytes: 1 << 20, peakBytes: 1 << 20 },
    });
    const pixels = receipt.paints[0].support;
    const plan = (support, visits = 8_000_000) =>
      planTextCompositions({
        width,
        height,
        paints: [
          {
            source: {
              paintId: 0,
              operatorOrder: 0,
              callOrdinal: 0,
              glyphOrdinal: null,
              kind: "geometry-fill",
            },
            signature: "synthetic",
            support,
            clipped: pixels,
            opaqueOverwritePixels: pixels,
            fullyClearedPixels: [],
            boundaryContact: false,
          },
        ],
        limits: { peakBytes: 1 << 20, visits },
      });
    const plain = Object.freeze([...pixels]);
    const trusted = plan(pixels);
    if (!own(pixels) || own(plain) || own(new Proxy(pixels, {})) || !Object.isFrozen(pixels))
      throw Error("private row identity");
    if (JSON.stringify(trusted) !== JSON.stringify(plan(plain))) throw Error("projection differs");
    let rejected = 0,
      callsToGetter = 0;
    const bad = [...plain];
    Object.defineProperty(bad, "1", {
      get() {
        callsToGetter++;
        return 42;
      },
    });
    for (const work of [
      () => plan(Object.freeze(bad)),
      () => plan(pixels, trusted.stats.visits - 1),
    ]) {
      try {
        work();
      } catch {
        rejected++;
      }
    }
    if (rejected !== 2 || callsToGetter) throw Error("external array or budget bypass");
    const before = receipt.stats;
    const released = P.retireProjectionRows(receipt);
    // One full rectangle produces support, clipped and opaque rows. The
    // fourth (cleared) row is empty, so it has no registration charge.
    if (
      released !== 3 * 64 ||
      receipt.stats.retainedBytes !== before.retainedBytes - released ||
      before.peakBytes !== receipt.stats.peakBytes ||
      own(pixels) ||
      P.retireProjectionRows(receipt) !== 0 ||
      JSON.stringify(plan(pixels)) !== JSON.stringify(trusted)
    )
      throw Error("projection lifetime mismatch");
    if (P.retireProjectionRows({}) !== 0) throw Error("unowned receipt credited");
    receipt.dispose();
    if (P.retireProjectionRows(receipt) !== 0) throw Error("disposed receipt credited");
    lease.dispose();
    if (own(pixels)) throw Error("stale receipt");
    const cases = ["one", "lines", "mixed", "strips"].map((fixture) => ({
      fixture,
      reference: run(fixture, "reference"),
      metered: run(fixture, "metered"),
      fast: run(fixture, "fast"),
    }));
    function limit(readBytes) {
      try {
        return run("one", "fast", readBytes).bytes;
      } catch (e) {
        if (e.message !== "PDF_RASTER_LIMIT") throw e;
        return { refused: true, calls, bytes };
      }
    }
    return { cases, pageBytes, below: limit(pageBytes - 1), exact: limit(pageBytes) };
  });
  for (const { fixture, reference, metered, fast } of result.cases) {
    assert.deepEqual(fast.rows, reference.rows, fixture);
    assert.deepEqual(metered.rows, reference.rows, fixture);
    assert.ok(fast.calls > 0 && fast.bytes > 0);
    const [first, second, partial, erased] = fast.rows;
    assert.ok(first.pageBoundaryContact && first.opaqueOverwritePixels.length);
    if (fixture === "strips") {
      const [a, b] = fast.rows;
      assert.equal(a.support.length, 22);
      assert.equal(b.support[0], 26 * 64);
      assert.equal(fast.bytes, 40192);
      assert.ok(
        fast.calls < 6500,
        "continuous mask rows read separately: " + [fast.calls, fast.bytes, fast.draws],
      );
    } else if (fixture === "mixed") {
      assert.ok(second.clipLoss > 0 && second.clipped.length > 0);
      assert.ok(partial.clipped.length > 0 && partial.opaqueOverwritePixels.length === 0);
      assert.ok(erased.fullyClearedPixels.length > 0 && erased.clipLoss === 0);
    } else {
      assert.equal(metered.calls, 2 * fast.rows.length);
      assert.ok(fast.calls < metered.calls, fixture);
      assert.ok(fast.draws < metered.draws && fast.bytes < metered.bytes, fixture);
    }
  }
  assert.equal(result.exact, result.pageBytes);
  assert.deepEqual(result.below, { refused: true, calls: 0, bytes: 0 });
});
