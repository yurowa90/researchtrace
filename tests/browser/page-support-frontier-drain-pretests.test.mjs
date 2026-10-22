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
  cache = await mkdtemp(resolve(tmpdir(), "p8-frontier-drain-"));
  server = await createServer({
    root,
    configFile: false,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    plugins: [
      {
        name: "frontier-readonly-observations",
        enforce: "pre",
        transform(source, id) {
          if (!id.split("?")[0].endsWith("/lib/trace/record-extract/page-support.ts")) return;
          const anchors = [
            [
              "if (start === end || tiles.length === 0) return;",
              `globalThis.__frontierEvents?.push({ kind: "enter", start, end, pass, clippedOnly, reads, selected, quota: selectionQuota, readLimit: readBytes, area: tiles.reduce((n, t) => n + t.width * t.height, 0) });`,
            ],
            [
              "visit(); // mask construction, before acquiring the parent",
              `globalThis.__frontierEvents?.push({ kind: "parent", start, end, pass });`,
            ],
          ];
          for (const [anchor, observation] of anchors) {
            if (source.split(anchor).length !== 2)
              throw Error("FRONTIER_OBSERVATION_ANCHOR: " + anchor);
            source = source.replace(anchor, observation + "\n" + anchor);
          }
          return { code: source, map: null };
        },
      },
    ],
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
        body: "<!doctype html><title>Frontier drain native</title>",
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
        globalThis.__frontierEvents = [];
        const scenes =
          kind === "frontier"
            ? Array.from({ length: 516 }, (_, i) => ({
                x: i < 258 ? 1 : 4 * ((i - 258) % 20),
                y: i < 258 ? 75 : 4 * Math.floor((i - 258) / 20),
                w: 2,
                h: 2,
                method: "fillRect",
              }))
            : kind === "sparse"
              ? Array.from({ length: 258 }, (_, i) => ({
                  x: i % 2 ? 97 : 7,
                  y: i % 2 ? 80 : 1,
                  w: i % 2 ? 4 : 3,
                  h: 2,
                  method: "fillRect",
                }))
              : kind === "fragmented"
                ? Array.from({ length: 258 }, (_, i) => ({
                    x: (i % 25) * 4,
                    y: Math.floor(i / 25) * 4,
                    w: 1,
                    h: 1,
                    method: "fillRect",
                  }))
                : Array.from(
                    { length: 258 },
                    (_, i) =>
                      [
                        {
                          x: 7.5,
                          y: 15.5,
                          w: 10,
                          h: 3,
                          method: "fillRect",
                          alpha: 0.5,
                          clip: true,
                        },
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
        const negativeIndexDescriptor = Object.getOwnPropertyDescriptor(Array.prototype, "-1");
        const poison = { x: 7, y: 1, width: 1, height: 1 };
        let poisonCalls = 0,
          poisonInstalled = false;
        const fill = Object.getOwnPropertyDescriptor(proto, "fillRect");
        let nativeFills = 0,
          fullReads = 0;
        const reads = [],
          surfaces = [];
        let accepted = false,
          error,
          values,
          stats,
          revoked = false;
        Object.defineProperty(proto, "fillRect", {
          ...fill,
          value: function (...args) {
            if (active) nativeFills++;
            return Reflect.apply(fill.value, this, args);
          },
        });
        Object.defineProperty(proto, "getImageData", {
          ...read,
          value: function (...args) {
            if (active) {
              if (args[0] === 0 && args[1] === 0 && args[2] === W && args[3] === H) fullReads++;
              reads.push({
                x: args[0],
                y: args[1],
                w: args[2],
                h: args[3],
                debt,
                nativeFills,
                canvas: [this.canvas.width, this.canvas.height],
              });
            }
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
              readBytes: limits.readBytes ?? 200000,
              peakBytes: limits.peakBytes ?? 128 * 2 ** 20,
            },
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
                if (fault === "late" && fullReads === 2) {
                  faultAt = reads.length;
                  throw Error("ROW_READ_FAULT");
                }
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
          // Install only after independent oracle, module, capture and input setup.
          if (fault === "negative-index") {
            Object.defineProperty(Array.prototype, "-1", {
              configurable: true,
              get() {
                poisonCalls++;
                return poison;
              },
            });
            poisonInstalled = true;
          }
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
          if (poisonInstalled) {
            if (negativeIndexDescriptor)
              Object.defineProperty(Array.prototype, "-1", negativeIndexDescriptor);
            else delete Array.prototype["-1"];
          }
          result?.dispose();
          lease?.dispose();
          active = false;
          Object.defineProperty(proto, "getImageData", read);
          Object.defineProperty(proto, "fillRect", fill);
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
          frontierEvents: globalThis.__frontierEvents,
          nativeFills,
          poisonCalls,
          poison: { ...poison },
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
// Only the final pass may drain. First-pass quota/128 policy and default
// adaptive remain unchanged. No product substitution or new input API.
test("final frontier drains 129-paint children only after actual full-D root observation", async () => {
  const ref = await run("sparse", "reference", { readBytes: 512 * 2 ** 20 });
  const r = await run();
  positive(ref);
  positive(r);
  assert.deepEqual(r.values, ref.values);
  const full = r.reads.filter((b) => b.w === 101 && b.h === 83);
  assert.equal(full.length, 2, "both passes must actually probe their root");
  assert.equal(full[0].nativeFills, 258);
  assert.equal(
    full[1].nativeFills - 258,
    774,
    "first pass keeps root + two 129-child probes + 258 independent leaves",
  );
  const union = new Set(r.expected.flatMap((p) => p.clipped));
  assert.equal(union.size, 14, "native oracle establishes the inherited mask area");
  const remainingLeafBound = 4 * 258 * union.size;
  assert.ok(
    remainingLeafBound <= 200000 - full[1].debt,
    "REACHABILITY: all pending leaves fit the actual remaining read ledger",
  );
  assert.ok(
    4 * 258 * 101 * 83 > 200000,
    "root cannot drain before observing its full-D alpha mask",
  );
  assert.equal(
    r.nativeFills,
    774 + 258 + 258,
    "FRONTIER_DRAIN_RED: final pass eliminates both 129-child parent replays",
  );
});
test("default adaptive keeps native semantics and final drain cannot spend an empty read ledger", async () => {
  const adaptive = await run("sparse", "adaptive", { readBytes: 512 * 2 ** 20 });
  positive(adaptive);
  assert.ok(adaptive.reads.some((b) => b.w === 16 && b.h === 16));
  const rootBytes = 101 * 83 * 4;
  for (const [readBytes, count] of [
    [rootBytes - 1, 0],
    [rootBytes, 1],
  ]) {
    const r = await run("sparse", "bounded-replay", { readBytes });
    assert.equal(r.accepted, false);
    assert.equal(r.error, "PDF_RASTER_LIMIT");
    assert.equal(r.reads.length, count);
    assert.equal(r.values, undefined);
    assert.equal(r.released, true);
  }
});
test("nonadditive copy clear and clipped AA keep independent full-D four-channel oracle", async () => {
  const ref = await run("mixed", "reference", { readBytes: 512 * 2 ** 20 });
  const r = await run("mixed", "bounded-replay", { readBytes: 512 * 2 ** 20 });
  positive(ref);
  positive(r);
  assert.equal(ref.aa, true);
  assert.equal(ref.clippedDifferent, true);
  assert.ok(ref.values[3].clipped.length > 0);
  assert.deepEqual(r.values, ref.values);
});
test("final-pass late read failure returns no capability and destroys all native scratch", async () => {
  const r = await run("sparse", "bounded-replay", {}, "late");
  assert.equal(r.reads.filter((b) => b.w === 101 && b.h === 83).length, 2);
  assert.equal(r.error, "PDF_PIXEL_INK_NOT_VERIFIED");
  assert.equal(r.accepted, false);
  assert.equal(r.values, undefined);
  assert.equal(r.reads.length, r.faultAt);
  assert.equal(r.released, true);
});
test("frontier peak and actual shared visit insufficiency preserve refusal and cleanup", async () => {
  const r = await run();
  positive(r);
  const exact = await run("sparse", "bounded-replay", { peakBytes: r.stats.peakBytes });
  positive(exact);
  for (const [limits, fault] of [
    [{ peakBytes: r.stats.peakBytes - 1 }, ""],
    [{ sharedVisits: r.visits - 1 }, "visits"],
  ]) {
    const failed = await run("sparse", "bounded-replay", limits, fault);
    assert.equal(
      failed.accepted,
      false,
      JSON.stringify({
        limits,
        fault,
        baselinePeak: r.stats.peakBytes,
        baselineVisits: r.visits,
        actualPeak: failed.stats?.peakBytes,
        actualVisits: failed.visits,
      }),
    );
    assert.equal(failed.error, "PDF_RASTER_LIMIT");
    assert.equal(failed.values, undefined);
    assert.equal(failed.released, true);
    if (fault) assert.equal(failed.reads.length, failed.faultAt);
  }
});

// Reconstruct pending right siblings from observed call nesting and each
// child's actual inherited mask. Never use the implementation's deferred sum.
function annotatedFrontier(events) {
  const stack = [],
    out = [];
  for (const e of events) {
    if (e.kind !== "enter") continue;
    while (
      stack.length &&
      !(
        stack.at(-1).pass === e.pass &&
        stack.at(-1).start <= e.start &&
        stack.at(-1).end >= e.end &&
        stack.at(-1).end - stack.at(-1).start > e.end - e.start
      )
    )
      stack.pop();
    const parent = stack.at(-1);
    const deferred =
      (parent?.deferred ?? 0) +
      (parent && e.start === parent.start ? 4 * (parent.end - e.end) * e.area : 0);
    const row = { ...e, deferred, own: 4 * (e.end - e.start) * e.area };
    stack.push(row);
    out.push(row);
  }
  return out;
}
test("far ancestor pending right work prevents a locally affordable final-pass drain", async () => {
  const r = await run("frontier", "bounded-replay", { readBytes: 1000000 });
  positive(r);
  const nodes = annotatedFrontier(r.frontierEvents);
  const blocked = nodes.filter(
    (e) =>
      e.pass === 1 &&
      e.end - e.start > 128 &&
      e.own <= e.readLimit - e.reads &&
      e.own + e.deferred > e.readLimit - e.reads,
  );
  assert.ok(
    blocked.length > 0,
    "REACHABILITY_REQUIRED: actual node fits but pending ancestor work does not; failure here is not a product RED",
  );
  for (const e of blocked)
    assert.ok(
      r.frontierEvents.some(
        (p) => p.kind === "parent" && p.pass === e.pass && p.start === e.start && p.end === e.end,
      ),
      "must retain parent probing when the full pending frontier cannot fit",
    );
});
test("right sibling uses actual spent reads and excludes its already completed left sibling", async () => {
  const r = await run();
  positive(r);
  const nodes = annotatedFrontier(r.frontierEvents);
  const left = nodes.find((e) => e.pass === 1 && e.start === 0 && e.end === 129);
  const right = nodes.find((e) => e.pass === 1 && e.start === 129 && e.end === 258);
  assert.ok(left && right, "both real child invocations must be observed");
  assert.equal(left.deferred, 129 * 14 * 4);
  assert.equal(right.deferred, 0);
  assert.equal(
    right.reads - left.reads,
    129 * 14 * 4,
    "completed left leaf reads remain spent; no refund or old headroom reuse",
  );
  assert.ok(
    !r.frontierEvents.some(
      (e) => e.kind === "parent" && e.pass === 1 && e.start === 129 && e.end === 258,
    ),
    "right child drains without double-counting the completed sibling",
  );
});
