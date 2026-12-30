// Public native fixtures. Product source is neither transformed nor substituted.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, cache, origin;
before(async () => {
  cache = await mkdtemp(resolve(tmpdir(), "p8-fine-mask-"));
  server = await createServer({
    root,
    configFile: false,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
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
async function run(
  kind = "sparse",
  strategy = "bounded-replay",
  limits = {},
  fault = "",
  readbackRows,
) {
  const page = await browser.newPage();
  let external = 0;
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== new URL(origin).origin) {
      external++;
      return route.abort();
    }
    if (u.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Fine mask native</title>",
      });
    if (u.pathname.startsWith("/work/")) return route.abort();
    return route.continue();
  });
  try {
    await page.goto(origin);
    const r = await page.evaluate(
      async ({ kind, strategy, limits, fault, readbackRows }) => {
        const W = 101,
          H = 83,
          proto = CanvasRenderingContext2D.prototype;
        const read = Object.getOwnPropertyDescriptor(proto, "getImageData"),
          create = document.createElement;
        const nativeRead = (c) => Reflect.apply(read.value, c, [0, 0, W, H]).data;
        const fresh = () => {
          const c = Reflect.apply(create, document, ["canvas"]);
          c.width = W;
          c.height = H;
          return c.getContext("2d", { willReadFrequently: true });
        };
        const scenes =
          kind === "sparse"
            ? Array.from({ length: 129 }, (_, i) => ({
                x: i % 2 ? 97 : 1,
                y: i % 2 ? 80 : 1,
                w: 2,
                h: 2,
                method: "fillRect",
              }))
            : [
                { x: 7.5, y: 15.5, w: 10, h: 3, method: "fillRect", alpha: 0.5, clip: true },
                { x: 95.5, y: 79.5, w: 7, h: 5, method: "fillRect" },
                { x: 15.5, y: 7.5, w: 3, h: 10, method: "clearRect", clip: true },
                { x: 7.5, y: 7.5, w: 10, h: 10, method: "fillRect", composite: "destination-out" },
              ];
        const state = (c, s, clipped) => {
          c.fillStyle = "#000000";
          c.globalAlpha = s.alpha ?? 1;
          c.globalCompositeOperation = s.composite ?? "source-over";
          if (clipped && s.clip) {
            const p = new Path2D();
            p.rect(8, 8, 8, 12);
            c.clip(p);
          }
          // Clip at identity, paint at a distinct exact native CTM.
          if (s.clip) c.translate(1, 0);
        };
        const pixels = (data, predicate) => {
          const out = [];
          for (let i = 0; i < W * H; i++) if (predicate(data[4 * i + 3])) out.push(i);
          return out;
        };
        const expected = scenes.map((s, id) => {
          const observe = (clipped) => {
            const c = fresh();
            if (s.method === "clearRect") {
              c.fillStyle = "#000";
              c.fillRect(0, 0, W, H);
            }
            state(c, s, clipped);
            c[s.method](s.x, s.y, s.w, s.h);
            const data = nativeRead(c),
              v = {
                ink: pixels(data, (a) => (s.method === "clearRect" ? a < 255 : a > 0)),
                opaque: pixels(data, (a) => a === 255),
                clear: pixels(data, (a) => a === 0),
                aa: pixels(data, (a) => a > 0 && a < 255).length,
              };
            c.canvas.width = c.canvas.height = 0;
            return v;
          };
          const u = observe(false),
            c = observe(true);
          return {
            id,
            support: u.ink,
            clipped: c.ink,
            opaqueOverwritePixels: s.method !== "clearRect" && !s.composite ? c.opaque : [],
            fullyClearedPixels: s.method === "clearRect" ? c.clear : [],
            aa: c.aa,
          };
        });
        const P = await import("/lib/trace/record-extract/page-support.ts");
        let active = false,
          debt = 0,
          visits = 0,
          attempts = 0,
          faultAt,
          lease,
          result,
          input;
        const reads = [],
          surfaces = [];
        let accepted = false,
          error,
          values,
          stats,
          revoked = false;
        Object.defineProperty(proto, "getImageData", {
          ...read,
          value: function (...args) {
            if (active)
              reads.push({
                x: args[0],
                y: args[1],
                w: args[2],
                h: args[3],
                debt,
                canvas: [this.canvas.width, this.canvas.height],
              });
            return Reflect.apply(read.value, this, args);
          },
        });
        document.createElement = function (...args) {
          const c = Reflect.apply(create, this, args);
          if (active && args[0] === "canvas") surfaces.push(c);
          return c;
        };
        try {
          lease = P.createPageCapture({ width: W, height: H });
          const c = lease.context,
            paints = scenes.map((s, id) => {
              c.save();
              state(c, s, true);
              const token = lease.capture({ id, method: s.method, args: [s.x, s.y, s.w, s.h] });
              c.restore();
              return token;
            });
          input = {
            width: W,
            height: H,
            paints,
            ...(readbackRows === undefined ? {} : { readbackRows }),
            mode: strategy === "reference" ? "reference" : "partition",
            ...(strategy === "bounded-replay" ? { partitionStrategy: strategy } : {}),
            limits: { readBytes: 512 * 2 ** 20, peakBytes: 128 * 2 ** 20, ...limits },
            accounting: {
              consumeVisits(n) {
                visits += n;
              },
              consumeReadBytes(n) {
                attempts++;
                if (attempts === 2 && fault) {
                  faultAt = reads.length;
                  if (fault === "throw") throw Error("FINE_READ_FAULT");
                  if (fault === "dispose") lease.dispose();
                  if (fault === "reenter") {
                    try {
                      P.observePageSupport(input);
                    } catch {}
                  }
                }
                debt += n;
              },
            },
          };
          active = true;
          result = P.observePageSupport(input);
          values = result.paints.map((p) => ({
            id: p.id,
            support: [...p.support],
            clipped: [...p.clipped],
            opaqueOverwritePixels: [...p.opaqueOverwritePixels],
            fullyClearedPixels: [...p.fullyClearedPixels],
          }));
          stats = result.stats;
          accepted = true;
        } catch (e) {
          error = e.message;
        } finally {
          result?.dispose();
          lease?.dispose();
          active = false;
          Object.defineProperty(proto, "getImageData", read);
          document.createElement = create;
        }
        if (result) {
          try {
            void result.stats;
          } catch {
            revoked = true;
          }
        }
        return {
          accepted,
          error,
          values,
          stats,
          expected: expected.map((row) => ({
            id: row.id,
            support: row.support,
            clipped: row.clipped,
            opaqueOverwritePixels: row.opaqueOverwritePixels,
            fullyClearedPixels: row.fullyClearedPixels,
          })),
          aa: expected.some((p) => p.aa > 0),
          clippedDifferent: expected.some(
            (p) => JSON.stringify(p.support) !== JSON.stringify(p.clipped),
          ),
          reads,
          debt,
          visits,
          faultAt,
          released: surfaces.length > 0 && surfaces.every((c) => c.width === 0 && c.height === 0),
          revoked,
        };
      },
      { kind, strategy, limits, fault, readbackRows },
    );
    assert.equal(external, 0);
    return r;
  } finally {
    await page.close();
  }
}
function positive(r) {
  assert.equal(r.accepted, true, r.error);
  assert.deepEqual(r.values, r.expected);
  assert.equal(
    r.debt,
    r.reads.reduce((n, b) => n + 4 * b.w * b.h, 0),
  );
  assert.equal(r.stats.readBytes, r.debt);
  assert.ok(Number.isSafeInteger(r.visits) && r.visits > 0);
  assert.ok(r.reads.every((b) => b.canvas[0] === 101 && b.canvas[1] === 83));
  let used = 0;
  for (const b of r.reads) {
    used += 4 * b.w * b.h;
    assert.ok(b.debt >= used);
  }
  assert.equal(r.released, true);
  assert.equal(r.revoked, true);
}
test("bounded fine masks preserve four native channels and reduce actual sparse reads", async () => {
  const ref = await run("sparse", "reference"),
    adaptive = await run("sparse", "adaptive"),
    fine = await run();
  positive(ref);
  positive(adaptive);
  positive(fine);
  assert.deepEqual(fine.values, ref.values);
  assert.deepEqual(adaptive.values, ref.values);
  assert.deepEqual(fine.reads[0].canvas, [101, 83]);
  assert.deepEqual(
    [fine.reads[0].x, fine.reads[0].y, fine.reads[0].w, fine.reads[0].h],
    [0, 0, 101, 83],
    "129 paints force a genuine full-D root parent read before cutoff",
  );
  // The bounded leaf batches adjacent equal horizontal runs. Check the real
  // rectangles and their order; also force row-by-row reads of the same mask.
  const single = await run("sparse", "bounded-replay", {}, "", 1);
  positive(single);
  assert.deepEqual(single.values, ref.values);
  const pass = [[0, 0, 101, 83]];
  for (let paint = 0; paint < 129; paint++) pass.push([1, 1, 2, 2], [97, 80, 2, 2]);
  const batches = [...pass, ...pass];
  const rows = batches.flatMap(([x, y, w, h]) =>
    Array.from({ length: h }, (_, i) => [x, y + i, w, 1]),
  );
  const bounds = ({ x, y, w, h }) => [x, y, w, h];
  assert.deepEqual(fine.reads.map(bounds), batches);
  assert.deepEqual(single.reads.map(bounds), rows);
  assert.equal(fine.debt, 2 * 4 * (101 * 83 + 129 * 2 * 2 * 2));
  assert.equal(single.debt, fine.debt);
  const tiles = single.reads.filter((b) => b.w !== 101);
  assert.ok(
    adaptive.reads.some((b) => b.w === 16 && b.h === 16),
    "default adaptive keeps 16 grid",
  );
  assert.ok(fine.debt < adaptive.debt);
  assert.ok(fine.debt < ref.debt);
  for (const y of [80, 81])
    assert.ok(tiles.some((b) => b.x === 97 && b.y === y && b.w === 2 && b.h === 1));
});
test("fine masks retain incomplete edges AA clip-time clear and nonadditive native support", async () => {
  const ref = await run("mixed", "reference"),
    fine = await run("mixed");
  positive(ref);
  positive(fine);
  assert.equal(ref.aa, true);
  assert.equal(ref.clippedDifferent, true);
  assert.deepEqual(fine.values, ref.values);
});
test("fine mask peak boundary and first parent read boundary retain original refusal and cleanup", async () => {
  const r = await run();
  positive(r);
  for (const key of ["peakBytes"]) {
    const exact = await run("sparse", "bounded-replay", { [key]: r.stats[key] });
    positive(exact);
    const short = await run("sparse", "bounded-replay", { [key]: r.stats[key] - 1 });
    assert.equal(short.accepted, false, key);
    assert.equal(short.error, "PDF_RASTER_LIMIT");
    assert.equal(short.values, undefined);
    assert.equal(short.released, true);
  }
  // Full-call read totals can change cutoff selection; pin the mandatory root
  // read instead of pretending a measured total remains an exact quota boundary.
  const rootBytes = 101 * 83 * 4;
  for (const [limit, count] of [
    [rootBytes - 1, 0],
    [rootBytes, 1],
  ]) {
    const short = await run("sparse", "bounded-replay", { readBytes: limit });
    assert.equal(short.accepted, false);
    assert.equal(short.error, "PDF_RASTER_LIMIT");
    assert.equal(short.reads.length, count);
    assert.equal(short.debt, count * rootBytes);
    assert.equal(short.values, undefined);
    assert.equal(short.released, true);
  }
});
for (const fault of ["throw", "dispose", "reenter"])
  test(`fine mask late read ${fault} refuses before another native read`, async () => {
    const r = await run("mixed", "bounded-replay", {}, fault);
    assert.equal(typeof r.faultAt, "number");
    assert.ok(r.faultAt > 0);
    assert.equal(r.accepted, false);
    assert.equal(r.values, undefined);
    assert.equal(r.reads.length, r.faultAt);
    assert.equal(r.released, true);
    if (fault === "throw") assert.equal(r.error, "PDF_PIXEL_INK_NOT_VERIFIED");
  });
