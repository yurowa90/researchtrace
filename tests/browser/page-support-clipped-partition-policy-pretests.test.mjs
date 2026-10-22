// Direct real private producer; own accounting records actual work without
// replacing any source guard. Explicit legacy control restores private cutoff128
// while preserving the source full-support threshold (128 or 2).
// Successful direct-helper comparisons intentionally have no local visit cap:
// old policy can exceed 8M (observed ~41M). They do not prove the real witness
// component's 8M admission. The explicit 100k fault below is a separate budget.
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
  lowerings = [0, 0];
let browser;
before(async () => {
  for (const control of [false, true]) {
    const cache = await mkdtemp(resolve(tmpdir(), "p8-clipped-policy-"));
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
          name: "private-producer-export-and-old-cutoff-control",
          enforce: "pre",
          transform(source, id) {
            if (!id.split("?")[0].endsWith("/lib/trace/record-extract/page-support.ts")) return;
            const start = source.indexOf("function observePageSupportCore("),
              end = source.indexOf("/** Numeric native contribution observation", start);
            assert.ok(start >= 0 && end > start, "exact support core boundary");
            let core = source.slice(start, end);
            const predicate =
              /if\s*\(\s*(?:!clippedOnly\s*&&\s*)?partitionStrategy === "bounded-replay"\s*&&\s*(?:!clippedOnly\s*&&\s*)?count <= (128|2)\s*&&/g;
            const matches = [...core.matchAll(predicate)];
            assert.equal(matches.length, 1, "unique bounded direct-leaf predicate");
            const old = matches[0][0],
              conjuncts = [...old.matchAll(/!clippedOnly\s*&&\s*/g)];
            assert.ok(conjuncts.length <= 1);
            if (control) {
              lowerings[1] = conjuncts.length;
              // Historical private128 comparison; full-support keeps the current policy.
              const threshold = Number(matches[0][1]);
              const legacy = old
                .replace(/!clippedOnly\s*&&\s*/, "")
                .replace(`count <= ${threshold}`, `count <= (clippedOnly ? 128 : ${threshold})`);
              core = core.replace(old, legacy);
              source = source.slice(0, start) + core + source.slice(end);
            }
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
  control = false,
  {
    full = false,
    fault = "",
    readBytes = 512 * 2 ** 20,
    scene = "ordered",
    visitLimit = null,
  } = {},
) {
  const page = await browser.newPage(),
    origin = origins[Number(control)];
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
          N = 162,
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
          scene === "overlap" ? [3, 12] : [3 + (i % 18) * 14, 12 + Math.floor(i / 18) * 16],
        );
        const expected = [],
          seen = new Set();
        let disjoint = true;
        for (const [x, y] of points) {
          const c = fresh();
          style(c);
          Reflect.apply(nativeFill.value, c, ["M", x, y]);
          const data = Reflect.apply(nativeRead.value, c, [0, 0, W, H]).data,
            row = [];
          for (let p = 0; p < W * H; p++)
            if (data[4 * p + 3] > 0) {
              row.push(p);
              if (seen.has(p)) disjoint = false;
              seen.add(p);
            }
          expected.push(row);
          c.canvas.width = c.canvas.height = 0;
        }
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
          const paints = points.map(([x, y], id) =>
            lease.capture({ id, method: "fillText", args: ["M", x, y] }),
          );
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
          rows = result.paints.map((p) => [...p.clipped]);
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
  assert.equal(r.expected.length, 162);
  assert.ok(r.expected.every((p) => p.length > 0));
  assert.equal(
    r.disjoint,
    r.scene !== "overlap",
    "independent native support establishes scene overlap/disjoint premise",
  );
  assert.deepEqual(r.rows, r.expected);
  assert.equal(r.debt, r.physical);
  assert.equal(r.stats.readBytes, r.physical);
  assert.ok(r.readCalls > 0 && r.fillCalls > 162);
  assert.equal(r.released, true);
  assert.equal(r.revoked, true);
}
test("private ordered grid subdivision reduces actual reads and visits while honestly increasing native replay", async () => {
  const control = await run(true),
    production = await run();
  positive(control);
  positive(production);
  assert.deepEqual(production.rows, control.rows);
  assert.equal(lowerings[0], 0);
  assert.ok([0, 1].includes(lowerings[1]));
  const metric = (r) => ({
    reads: r.readCalls,
    bytes: r.physical,
    visits: r.visits,
    nativeFills: r.fillCalls,
    peak: r.stats.peakBytes,
  });
  console.log(
    JSON.stringify({
      clippedPolicyPublicLedger: {
        production: metric(production),
        oldCutoff: metric(control),
        controlConjunctRemovals: lowerings[1],
      },
    }),
  );
  assert.ok(
    production.readCalls < control.readCalls,
    "CLIPPED_POLICY_RED: actual native read calls decrease",
  );
  assert.ok(production.physical < control.physical, "actual byte debt decreases");
  assert.ok(production.visits < control.visits, "actual charged work decreases");
  assert.ok(
    production.fillCalls > control.fillCalls,
    "extra parent replay is performed and counted, not omitted",
  );
});
test("full-support keeps old cutoff native work and clipped oracle unchanged", async () => {
  const control = await run(true, { full: true }),
    production = await run(false, { full: true });
  positive(control);
  positive(production);
  for (const key of ["rows", "visits", "physical", "readCalls", "fillCalls", "stats"])
    assert.deepEqual(production[key], control[key], key);
});
test("private subdivision preserves whole-tile read admission and late callback cleanup", async () => {
  const short = await run(false, { readBytes: 256 * 160 * 4 - 1 });
  assert.equal(short.accepted, false);
  assert.equal(short.error, "PDF_RASTER_LIMIT");
  assert.equal(short.readCalls, 0);
  assert.equal(short.debt, 0);
  assert.equal(short.rows, undefined);
  assert.equal(short.released, true);
  const late = await run(false, { fault: "late" });
  assert.equal(late.accepted, false);
  assert.equal(late.error, "PDF_PIXEL_INK_NOT_VERIFIED");
  assert.ok(late.stopReads > 0);
  assert.equal(late.readCalls, late.stopReads);
  assert.equal(late.rows, undefined);
  assert.equal(late.debt, late.physical);
  assert.equal(late.released, true);
});

function sceneMetric(r) {
  return {
    reads: r.readCalls,
    bytes: r.physical,
    visits: r.visits,
    nativeFills: r.fillCalls,
    peak: r.stats?.peakBytes,
    error: r.error,
    visitFault: r.visitFault,
  };
}
test("overlap preserves exact support and honestly charges additional parent replay without claiming savings", async () => {
  const control = await run(true, { scene: "overlap" });
  const production = await run(false, { scene: "overlap" });
  positive(control);
  positive(production);
  assert.ok(
    production.expected.every((p) => JSON.stringify(p) === JSON.stringify(production.expected[0])),
  );
  assert.deepEqual(production.rows, control.rows);
  assert.ok(
    production.fillCalls > control.fillCalls,
    "overlap still pays for the new parent replays",
  );
  console.log(
    JSON.stringify({
      clippedOverlapPublicLedger: {
        production: sceneMetric(production),
        oldCutoff: sceneMetric(control),
      },
    }),
  );
});
test("deterministically shuffled native grid preserves order and rejects fixed insufficient own visit budget", async () => {
  const control = await run(true, { scene: "shuffled" });
  const production = await run(false, { scene: "shuffled" });
  positive(control);
  positive(production);
  assert.equal(
    new Set(production.order).size,
    162,
    "61 is coprime to 162: exact permutation, no dropped paints",
  );
  assert.ok(production.order.some((id, i) => id !== i));
  assert.deepEqual(production.rows, control.rows);
  const visitLimit = 100000;
  assert.ok(
    production.visits > visitLimit,
    "native positive actually exceeds the separate fixed fault budget",
  );
  const short = await run(false, { scene: "shuffled", visitLimit });
  assert.equal(short.accepted, false);
  assert.equal(short.error, "PDF_RASTER_LIMIT");
  assert.equal(short.rows, undefined);
  assert.ok(short.visitFault);
  assert.equal(short.visits, short.visitFault.before);
  assert.ok(short.visitFault.requested > visitLimit - short.visits);
  assert.equal(short.readCalls, short.visitFault.readCalls);
  assert.equal(short.fillCalls, short.visitFault.fillCalls);
  assert.equal(short.debt, short.physical);
  assert.equal(short.released, true);
  console.log(
    JSON.stringify({
      clippedShuffledPublicLedger: {
        production: sceneMetric(production),
        oldCutoff: sceneMetric(control),
        fixedVisitLimit: visitLimit,
        refused: sceneMetric(short),
      },
    }),
  );
});
