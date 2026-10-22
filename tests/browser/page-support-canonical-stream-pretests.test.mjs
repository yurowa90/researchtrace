// Public native fixtures. Product source is neither transformed nor substituted.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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
  cache = await mkdtemp(resolve(tmpdir(), "p8-canonical-stream-"));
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
async function run(kind = "sparse", strategy = "bounded-replay", limits = {}, fault = "") {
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
        body: "<!doctype html><title>Canonical streaming native</title>",
      });
    if (u.pathname.startsWith("/work/")) return route.abort();
    return route.continue();
  });
  try {
    await page.goto(origin);
    const r = await page.evaluate(
      async ({ kind, strategy, limits, fault }) => {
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
        const scenes = ["sparse", "root-cutoff"].includes(kind)
          ? Array.from({ length: kind === "root-cutoff" ? 4 : 129 }, (_, i) => ({
              x: i % 2 ? 97 : 7,
              y: i % 2 ? 80 : 1,
              w: i % 2 ? 4 : 3,
              h: 2,
              method: "fillRect",
            }))
          : kind === "fragmented"
            ? Array.from({ length: 129 }, (_, i) => ({
                x: (i % 25) * 4,
                y: Math.floor(i / 25) * 4,
                w: 1,
                h: 1,
                method: "fillRect",
              }))
            : Array.from(
                { length: 129 },
                (_, i) =>
                  [
                    { x: 7.5, y: 15.5, w: 10, h: 3, method: "fillRect", alpha: 0.5, clip: true },
                    { x: 95.5, y: 79.5, w: 7, h: 5, method: "fillRect" },
                    { x: 7.5, y: 7.5, w: 3, h: 10, method: "clearRect", clip: true },
                    { x: 7.5, y: 7.5, w: 10, h: 10, method: "fillRect", composite: "copy" },
                  ][i % 4],
              );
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
        const sortDescriptor = Object.getOwnPropertyDescriptor(Array.prototype, "sort");
        const sortCalls = { numeric: 0, rows: 0 };
        const sliceDescriptor = Object.getOwnPropertyDescriptor(Array.prototype, "slice");
        let copyCalls = 0;
        let sortInstalled = false;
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
            mode: strategy === "reference" ? "reference" : "partition",
            ...(strategy === "bounded-replay" ? { partitionStrategy: strategy } : {}),
            limits: {
              readBytes: limits.readBytes ?? 512 * 2 ** 20,
              peakBytes: limits.peakBytes ?? 128 * 2 ** 20,
            },
            ...(limits.readbackRows === undefined ? {} : { readbackRows: limits.readbackRows }),
            accounting: {
              consumeVisits(n) {
                if (fault === "visits" && visits + n > limits.sharedVisits) {
                  faultAt = reads.length;
                  throw Error("PDF_RASTER_LIMIT");
                }
                visits += n;
              },
              consumeReadBytes(n) {
                attempts++;
                if (attempts === 2 && ["throw", "dispose", "reenter"].includes(fault)) {
                  faultAt = reads.length;
                  if (fault === "throw") throw Error("ROW_READ_FAULT");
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
          // Independent native-method observation; no source transform and no
          // replacement of comparator, array contents, return value or policy.
          Object.defineProperty(Array.prototype, "sort", {
            ...sortDescriptor,
            value: function (...args) {
              if (active && this.length > 0) {
                const first = Object.getOwnPropertyDescriptor(this, "0");
                if (first && "value" in first) {
                  if (typeof first.value === "number") sortCalls.numeric++;
                  else if (
                    first.value &&
                    typeof first.value === "object" &&
                    ["x", "y", "width", "height"].every((key) => {
                      const d = Object.getOwnPropertyDescriptor(first.value, key);
                      return d && "value" in d && typeof d.value === "number";
                    })
                  )
                    sortCalls.rows++;
                }
              }
              return Reflect.apply(sortDescriptor.value, this, args);
            },
          });
          Object.defineProperty(Array.prototype, "slice", {
            ...sliceDescriptor,
            value: function (...args) {
              const first = active ? Object.getOwnPropertyDescriptor(this, "0") : undefined;
              if (
                first &&
                "value" in first &&
                first.value &&
                typeof first.value === "object" &&
                ["x", "y", "width", "height"].every((key) => {
                  const d = Object.getOwnPropertyDescriptor(first.value, key);
                  return d && "value" in d && typeof d.value === "number";
                })
              )
                copyCalls++;
              return Reflect.apply(sliceDescriptor.value, this, args);
            },
          });
          sortInstalled = true;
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
          if (sortInstalled) {
            Object.defineProperty(Array.prototype, "sort", sortDescriptor);
            Object.defineProperty(Array.prototype, "slice", sliceDescriptor);
          }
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
          copyCalls,
          sortCalls,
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
      { kind, strategy, limits, fault },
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

function strictlyIncreasing(rows) {
  for (const row of rows)
    for (const channel of ["support", "clipped", "opaqueOverwritePixels", "fullyClearedPixels"])
      for (let i = 1; i < row[channel].length; i++)
        assert.ok(row[channel][i - 1] < row[channel][i], `${channel}: ordered and duplicate-free`);
}
test("bounded canonical streaming removes actual row and numeric sorts while adaptive preserves its sorting", async () => {
  const adaptive = await run("sparse", "adaptive"),
    r = await run();
  positive(adaptive);
  positive(r);
  const metrics = (v) => ({
    stats: v.stats,
    readDebt: v.debt,
    readCalls: v.reads.length,
    visits: v.visits,
    sortCalls: v.sortCalls,
    copyCalls: v.copyCalls,
    readRectanglesSha256: createHash("sha256")
      .update(JSON.stringify(v.reads.map(({ x, y, w, h }) => [x, y, w, h])))
      .digest("hex"),
  });
  console.log(
    JSON.stringify({
      canonicalStreamPublicLedger: { bounded: metrics(r), adaptive: metrics(adaptive) },
    }),
  );
  strictlyIncreasing(r.values);
  assert.deepEqual(r.values, adaptive.values);
  assert.deepEqual(
    [r.reads[0].x, r.reads[0].y, r.reads[0].w, r.reads[0].h],
    [0, 0, 101, 83],
    "native full-D parent was actually observed before inspecting work counts",
  );
  assert.ok(
    adaptive.sortCalls.numeric > 0,
    "the captured original sort meter is live in adaptive control",
  );
  assert.equal(r.copyCalls, 0, "actual raw-row reference copy is removed");
  assert.equal(r.sortCalls.rows, 0, "CANONICAL_STREAM_RED: actual raw row sorting is removed");
  assert.equal(
    r.sortCalls.numeric,
    0,
    "CANONICAL_STREAM_RED: ordered bounded leaf pixels need no sorting",
  );
});
test("canonical rows preserve strip transitions gaps recursive clip/clear and root cutoff", async () => {
  for (const [kind, readbackRows] of [
    ["sparse", 1],
    ["mixed", 16],
    ["root-cutoff", 16],
  ]) {
    const r = await run(kind, "bounded-replay", { readbackRows });
    positive(r);
    strictlyIncreasing(r.values);
    assert.ok(r.reads.every((b) => b.h <= readbackRows));
    if (kind === "mixed") {
      assert.equal(r.aa, true);
      assert.equal(r.clippedDifferent, true);
      assert.ok(
        r.values[3].clipped.length > 0,
        "nonempty copy forces nonadditive recursive probes",
      );
      assert.ok(r.values[2].fullyClearedPixels.length > 0);
    }
    if (kind === "sparse") {
      const partial = r.reads.filter((b) => b.w !== 101);
      const boxes = [...new Set(partial.map((b) => JSON.stringify([b.x, b.y, b.w, b.h])))].sort();
      assert.deepEqual(
        boxes,
        [
          [7, 1, 3, 1],
          [7, 2, 3, 1],
          [97, 80, 4, 1],
          [97, 81, 4, 1],
        ]
          .map(JSON.stringify)
          .sort(),
        "cross-grid adjacent pixels join, row transitions and same-row gap remain exact",
      );
    }
    assert.equal(r.sortCalls.rows, 0);
    assert.equal(r.sortCalls.numeric, 0);
  }
});
test("canonical streaming retains mandatory read admission and peak/shared-visit refusal", async () => {
  const good = await run();
  positive(good);
  for (const [limits, fault] of [
    [{ readBytes: 101 * 83 * 4 - 1 }, ""],
    [{ peakBytes: good.stats.peakBytes - 1 }, ""],
    [{ sharedVisits: good.visits - 1 }, "visits"],
  ]) {
    const r = await run("sparse", "bounded-replay", limits, fault);
    assert.equal(r.accepted, false);
    assert.equal(r.error, "PDF_RASTER_LIMIT");
    assert.equal(r.values, undefined);
    assert.equal(r.released, true);
    if (limits.readBytes) assert.equal(r.reads.length, 0);
    if (fault) assert.equal(r.reads.length, r.faultAt);
  }
});
test("canonical streaming preserves late callback/source/reentry rejection", async () => {
  for (const fault of ["throw", "dispose", "reenter"]) {
    const r = await run("sparse", "bounded-replay", {}, fault);
    assert.ok(r.faultAt > 0);
    assert.equal(r.accepted, false);
    assert.equal(r.values, undefined);
    assert.equal(r.reads.length, r.faultAt);
    assert.equal(r.released, true);
    if (fault === "throw") assert.equal(r.error, "PDF_PIXEL_INK_NOT_VERIFIED");
  }
});
