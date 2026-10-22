// Public comparison only; no adoption or witness/DoS budget success claim.
// Candidate admits private count<=2 only after an observed parent (tiles!==full).
// Full-support128/quota/caps/guards are unchanged. Direct counters have no extra
// visit cap except named faults; no deep native-recipe integration is claimed.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
const servers = [],
  caches = [],
  origins = [],
  candidateChanges = [0, 0];
let browser;
before(async () => {
  for (const candidate of [false, true]) {
    const cache = await mkdtemp(resolve(tmpdir(), "p8-observed-private-pair-"));
    caches.push(cache);
    const server = await createServer({
      root,
      configFile: false,
      cacheDir: cache,
      optimizeDeps: { noDiscovery: true },
      logLevel: "error",
      server: { host: "127.0.0.1", port: 0 },
      plugins: [
        {
          name: "private-producer-export-and-explicit-pair-candidate",
          enforce: "pre",
          transform(source, id) {
            if (!id.split("?")[0].endsWith("/lib/trace/record-extract/page-support.ts")) return;
            const start = source.indexOf("function observePageSupportCore("),
              end = source.indexOf("/** Numeric native contribution observation", start);
            assert.ok(start >= 0 && end > start, "exact support core boundary");
            let core = source.slice(start, end);
            const predicate =
              /if\s*\(\s*!clippedOnly\s*&&\s*partitionStrategy === "bounded-replay"\s*&&\s*count <= 128\s*&&/g;
            const matches = [...core.matchAll(predicate)];
            assert.equal(matches.length, 1, "unique current count-one private policy");
            if (candidate) {
              candidateChanges[1] = 1;
              core = core.replace(
                matches[0][0],
                matches[0][0].replace(
                  "!clippedOnly",
                  "(!clippedOnly || (count <= 2 && tiles !== full))",
                ),
              );
            }
            const selected = "              selected += leafReadBytes;";
            assert.equal(core.split(selected).length, 2, "unique successful direct-leaf admission");
            core = core.replace(
              selected,
              "              globalThis.__OBSERVED_PAIR_SELECTED__?.(clippedOnly,count,tiles===full);\n" +
                selected,
            );
            source = source.slice(0, start) + core + source.slice(end);
            return {
              code: source + "\nexport { observeClippedTextSupport as __testClippedSupport };",
              map: null,
            };
          },
        },
      ],
    });
    await server.listen();
    servers.push(server);
    origins.push(server.resolvedUrls.local[0]);
  }
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  await browser?.close();
  for (const s of servers) await s.close();
  for (const c of caches) await rm(c, { recursive: true, force: true });
});
async function run(
  candidate = false,
  {
    full = false,
    fault = "",
    readBytes = 512 * 2 ** 20,
    scene = "ordered",
    visitLimit = null,
  } = {},
) {
  const page = await browser.newPage(),
    origin = origins[Number(candidate)];
  let external = 0;
  await page.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.origin !== new URL(origin).origin) {
      external++;
      return r.abort();
    }
    if (u.pathname.startsWith("/work/")) return r.abort();
    if (u.pathname === "/")
      return r.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Clipped partition policy</title>",
      });
    return r.continue();
  });
  try {
    await page.goto(origin);
    const report = await page.evaluate(
      async ({ full, fault, readBytes, scene, visitLimit }) => {
        const W = 256,
          H = 160,
          N = /^root[123]-/.test(scene) ? Number(scene[4]) : 162,
          proto = CanvasRenderingContext2D.prototype;
        const nativeRead = Object.getOwnPropertyDescriptor(proto, "getImageData"),
          nativeFill = Object.getOwnPropertyDescriptor(proto, "fillText"),
          create = document.createElement;
        const fresh = () => {
          const c = Reflect.apply(create, document, ["canvas"]);
          c.width = W;
          c.height = H;
          return c.getContext("2d", { willReadFrequently: true });
        };
        const style = (c) => {
          c.font = "8px sans-serif";
          c.direction = "ltr";
          c.fillStyle = "#000";
        };
        const order = Array.from({ length: N }, (_, i) =>
          scene === "shuffled" ? (i * 61) % N : i,
        );
        const points = order.map((i) =>
          scene.endsWith("-same") || scene === "overlap"
            ? [3, 12]
            : scene === "partial"
              ? [3 + (i % 2) * 2, 12]
              : scene.endsWith("-far")
                ? [3 + i * 100, 12 + i * 60]
                : [3 + (i % 18) * 14, 12 + Math.floor(i / 18) * 16],
        );
        const applyClip = (c, x, y) => {
          if (scene !== "clip-aa" && scene !== "empty") return;
          const path = new Path2D();
          if (scene === "empty") path.rect(W + 10, H + 10, 2, 2);
          else path.rect(x + 2.25, y - 6.5, 3.5, 5.25);
          c.clip(path);
        };
        const expected = [],
          expectedFull = [],
          seen = new Set();
        let disjoint = true,
          antialiased = false;
        for (const [x, y] of points) {
          const channels = [];
          for (const clipped of [false, true]) {
            const c = fresh();
            style(c);
            if (clipped) applyClip(c, x, y);
            Reflect.apply(nativeFill.value, c, ["M", x, y]);
            const data = Reflect.apply(nativeRead.value, c, [0, 0, W, H]).data,
              ink = [],
              opaque = [];
            for (let p = 0; p < W * H; p++) {
              const alpha = data[4 * p + 3];
              if (alpha > 0) ink.push(p);
              if (alpha === 255) opaque.push(p);
              if (clipped && alpha > 0 && alpha < 255) antialiased = true;
            }
            channels.push({ ink, opaque });
            c.canvas.width = c.canvas.height = 0;
          }
          expected.push(channels[1].ink);
          expectedFull.push({
            id: expectedFull.length,
            support: channels[0].ink,
            clipped: channels[1].ink,
            opaqueOverwritePixels: channels[1].opaque,
            fullyClearedPixels: [],
          });
          for (const p of channels[1].ink) {
            if (seen.has(p)) disjoint = false;
            seen.add(p);
          }
        }
        const selections = { private: 0, privateRoot: 0, full: 0, maxPrivateCount: 0 };
        globalThis.__OBSERVED_PAIR_SELECTED__ = (clipped, count, root) => {
          if (clipped) {
            selections.private++;
            selections.privateRoot += Number(root);
            selections.maxPrivateCount = Math.max(selections.maxPrivateCount, count);
          } else selections.full++;
        };
        let active = false,
          visits = 0,
          debt = 0,
          physical = 0,
          readCalls = 0,
          fillCalls = 0,
          attempts = 0,
          stopReads,
          visitFault,
          lease,
          result;
        const surfaces = [];
        let accepted = false,
          error,
          rows,
          stats,
          revoked = false;
        Object.defineProperty(proto, "getImageData", {
          ...nativeRead,
          value: function (...args) {
            if (active) {
              readCalls++;
              physical += args[2] * args[3] * 4;
              if (debt < physical) throw Error("UNPRECHARGED_NATIVE_READ");
            }
            return Reflect.apply(nativeRead.value, this, args);
          },
        });
        Object.defineProperty(proto, "fillText", {
          ...nativeFill,
          value: function (...args) {
            if (active) fillCalls++;
            return Reflect.apply(nativeFill.value, this, args);
          },
        });
        document.createElement = function (...args) {
          const c = Reflect.apply(create, this, args);
          if (active && args[0] === "canvas") surfaces.push(c);
          return c;
        };
        try {
          const P = await import("/lib/trace/record-extract/page-support.ts");
          lease = P.createPageCapture({ width: W, height: H });
          style(lease.context);
          const paints = points.map(([x, y], id) => {
            lease.context.save();
            applyClip(lease.context, x, y);
            const token = lease.capture({ id, method: "fillText", args: ["M", x, y] });
            lease.context.restore();
            return token;
          });
          const input = {
            width: W,
            height: H,
            paints,
            mode: "partition",
            partitionStrategy: "bounded-replay",
            readbackRows: 16,
            limits: { readBytes, peakBytes: 128 * 2 ** 20 },
            accounting: {
              consumeVisits(n) {
                if (visitLimit !== null && n > visitLimit - visits) {
                  visitFault = { before: visits, requested: n, readCalls, fillCalls };
                  throw Error("PDF_RASTER_LIMIT");
                }
                visits += n;
              },
              consumeReadBytes(n) {
                attempts++;
                if (fault === "late" && attempts === 2) {
                  stopReads = readCalls;
                  throw Error("POLICY_READ_FAULT");
                }
                debt += n;
              },
            },
          };
          active = true;
          result = full ? P.observePageSupport(input) : P.__testClippedSupport(input);
          rows = result.paints.map((p) =>
            full
              ? {
                  id: p.id,
                  support: [...p.support],
                  clipped: [...p.clipped],
                  opaqueOverwritePixels: [...p.opaqueOverwritePixels],
                  fullyClearedPixels: [...p.fullyClearedPixels],
                }
              : [...p.clipped],
          );
          stats = result.stats;
          accepted = true;
        } catch (e) {
          error = e.message;
        } finally {
          result?.dispose();
          lease?.dispose();
          active = false;
          Object.defineProperty(proto, "getImageData", nativeRead);
          Object.defineProperty(proto, "fillText", nativeFill);
          document.createElement = create;
        }
        if (result)
          try {
            void result.stats;
          } catch {
            revoked = true;
          }
        return {
          scene,
          full,
          count: N,
          selections,
          antialiased,
          expectedFull,
          order,
          visitFault,
          accepted,
          error,
          rows,
          stats,
          expected,
          disjoint,
          visits,
          debt,
          physical,
          readCalls,
          fillCalls,
          stopReads,
          revoked,
          released: surfaces.length > 0 && surfaces.every((c) => c.width === 0 && c.height === 0),
        };
      },
      { full, fault, readBytes, scene, visitLimit },
    );
    assert.equal(external, 0);
    return report;
  } finally {
    await page.close();
  }
}
function positive(r) {
  assert.equal(r.accepted, true, r.error);
  assert.equal(r.expected.length, r.count);
  assert.ok(r.expected.every((p) => (r.scene === "empty" ? p.length === 0 : p.length > 0)));
  assert.deepEqual(r.rows, r.full ? r.expectedFull : r.expected);
  assert.equal(r.debt, r.physical);
  assert.equal(r.stats.readBytes, r.physical);
  assert.ok(r.readCalls > 0 && r.fillCalls >= r.count);
  assert.equal(r.released, true);
  assert.equal(r.revoked, true);
  if (r.scene === "clip-aa") {
    assert.equal(r.antialiased, true);
    assert.ok(r.expectedFull.some((p) => p.clipped.length < p.support.length));
  }
}
function metrics(r) {
  return {
    reads: r.readCalls,
    bytes: r.physical,
    debt: r.debt,
    visits: r.visits,
    fills: r.fillCalls,
    peak: r.stats?.peakBytes,
  };
}
function compare(scene, a, b) {
  positive(a);
  positive(b);
  assert.deepEqual(a.rows, b.rows);
  assert.equal(candidateChanges[0], 0);
  assert.equal(candidateChanges[1], 1);
  assert.equal(a.selections.private, 0);
  assert.equal(b.selections.privateRoot, 0);
  assert.ok(b.selections.maxPrivateCount <= 2);
  console.log(
    JSON.stringify({
      observedPrivatePairExperiment: {
        scene,
        current: metrics(a),
        candidate: metrics(b),
        selections: b.selections,
        delta: Object.fromEntries(
          Object.keys(metrics(a)).map((k) => [k, metrics(b)[k] - metrics(a)[k]]),
        ),
        adoptionClaim: false,
      },
    }),
  );
}
test("root one/two retain identical cost; root three may select only its observed child pair", async () => {
  for (const n of [1, 2, 3])
    for (const shape of ["same", "far"]) {
      const scene = `root${n}-${shape}`,
        a = await run(false, { scene }),
        b = await run(true, { scene });
      compare(scene, a, b);
      if (n <= 2) {
        assert.equal(b.selections.private, 0);
        assert.deepEqual(metrics(a), metrics(b));
      } else assert.ok(b.selections.private > 0, "observed child pair actually reached");
    }
});
for (const scene of ["ordered", "shuffled", "overlap", "partial", "empty", "clip-aa"]) {
  test(`observed private pairs: ${scene} exact native oracle and honest signed costs`, async () => {
    const a = await run(false, { scene }),
      b = await run(true, { scene });
    compare(scene, a, b);
    if (scene !== "empty")
      assert.ok(b.selections.private > 0, "actual observed parent-pair admission premise");
    if (["ordered", "shuffled", "clip-aa"].includes(scene)) assert.equal(b.disjoint, true);
    if (["overlap", "partial"].includes(scene)) assert.equal(b.disjoint, false);
    if (scene === "shuffled") {
      assert.equal(new Set(b.order).size, 162);
      assert.ok(b.order.some((x, i) => x !== i));
    }
  });
}
test("full-support four channels and policy stay identical", async () => {
  for (const scene of ["ordered", "clip-aa", "empty"]) {
    const a = await run(false, { scene, full: true }),
      b = await run(true, { scene, full: true });
    positive(a);
    positive(b);
    assert.deepEqual(a.rows, b.rows);
    assert.deepEqual(metrics(a), metrics(b));
    assert.equal(b.selections.private, 0);
  }
});
test("original whole-read admission and late shared read refusal clean scratch", async () => {
  for (const candidate of [false, true]) {
    const short = await run(candidate, { readBytes: 256 * 160 * 4 - 1 });
    assert.equal(short.accepted, false);
    assert.equal(short.error, "PDF_RASTER_LIMIT");
    assert.equal(short.readCalls, 0);
    assert.equal(short.debt, 0);
    assert.equal(short.rows, undefined);
    assert.equal(short.released, true);
    const late = await run(candidate, { fault: "late" });
    assert.equal(late.accepted, false);
    assert.equal(late.error, "PDF_PIXEL_INK_NOT_VERIFIED");
    assert.ok(late.stopReads > 0);
    assert.equal(late.readCalls, late.stopReads);
    assert.equal(late.debt, late.physical);
    assert.equal(late.rows, undefined);
    assert.equal(late.released, true);
  }
});
