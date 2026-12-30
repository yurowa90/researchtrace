// Explicit public comparison experiment, not a production feature RED or adoption gate.
// Candidate changes only the private direct-leaf eligibility to count <= 2;
// actual quota/read/peak/guards remain original. Direct-helper visit counters have
// no extra local cap and do not establish witness 8M admission or bridge success.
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
    const cache = await mkdtemp(resolve(tmpdir(), "p8-private-pair-"));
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
              /if\s*\(\s*!clippedOnly\s*&&\s*partitionStrategy === "bounded-replay"\s*&&\s*count <= (?:128|2)\s*&&/g;
            const matches = [...core.matchAll(predicate)];
            assert.equal(matches.length, 1, "unique current count-one private policy");
            if (candidate) {
              candidateChanges[1] = 1;
              core = core.replace(
                matches[0][0],
                matches[0][0].replace("!clippedOnly", "(!clippedOnly || count <= 2)"),
              );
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
          N = scene === "same-pair" || scene === "far-pair" ? 2 : 162,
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
          scene === "same-pair"
            ? [3, 12]
            : scene === "far-pair"
              ? i === 0
                ? [3, 12]
                : [241, 140]
              : [3 + (i % 18) * 14, 12 + Math.floor(i / 18) * 16],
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
  assert.equal(r.expected.length, r.scene.endsWith("-pair") ? 2 : 162);
  assert.ok(r.expected.every((p) => p.length > 0));
  assert.equal(
    r.disjoint,
    r.scene !== "same-pair",
    "independent native support establishes scene overlap/disjoint premise",
  );
  assert.deepEqual(r.rows, r.expected);
  assert.equal(r.debt, r.physical);
  assert.equal(r.stats.readBytes, r.physical);
  assert.ok(r.readCalls > 0 && r.fillCalls >= r.expected.length);
  assert.equal(r.released, true);
  assert.equal(r.revoked, true);
}

function metrics(r) {
  return {
    readCalls: r.readCalls,
    physicalBytes: r.physical,
    chargedReadBytes: r.debt,
    visits: r.visits,
    nativeFills: r.fillCalls,
    peakBytes: r.stats?.peakBytes,
  };
}
for (const scene of ["ordered", "shuffled", "same-pair", "far-pair"]) {
  test(`public pair-cutoff comparison: ${scene}, exact native oracle without universal savings claim`, async () => {
    const current = await run(false, { scene }),
      candidate = await run(true, { scene });
    positive(current);
    positive(candidate);
    assert.deepEqual(candidate.rows, current.rows);
    assert.equal(candidateChanges[0], 0, "production graph has no policy substitution");
    assert.equal(candidateChanges[1], 1, "only explicit private count-two condition changes");
    if (scene === "shuffled") {
      assert.equal(new Set(candidate.order).size, 162);
      assert.ok(candidate.order.some((id, i) => id !== i));
    }
    if (scene === "same-pair") assert.deepEqual(candidate.expected[0], candidate.expected[1]);
    console.log(
      JSON.stringify({
        publicPairCutoffExperiment: {
          scene,
          current: metrics(current),
          candidate: metrics(candidate),
          delta: Object.fromEntries(
            Object.keys(metrics(current)).map((k) => [
              k,
              metrics(candidate)[k] - metrics(current)[k],
            ]),
          ),
          adoptionClaim: false,
        },
      }),
    );
  });
}
test("pair candidate leaves full-support unchanged and preserves original read fault cleanup", async () => {
  const current = await run(false, { full: true, scene: "far-pair" });
  const candidate = await run(true, { full: true, scene: "far-pair" });
  positive(current);
  positive(candidate);
  for (const key of ["rows", "visits", "physical", "readCalls", "fillCalls", "stats"])
    assert.deepEqual(candidate[key], current[key], key);
  for (const experimental of [false, true]) {
    const short = await run(experimental, { readBytes: 256 * 160 * 4 - 1 });
    assert.equal(short.accepted, false);
    assert.equal(short.error, "PDF_RASTER_LIMIT");
    assert.equal(short.readCalls, 0);
    assert.equal(short.debt, 0);
    assert.equal(short.rows, undefined);
    assert.equal(short.released, true);
    const late = await run(experimental, { fault: "late" });
    assert.equal(late.accepted, false);
    assert.equal(late.error, "PDF_PIXEL_INK_NOT_VERIFIED");
    assert.ok(late.stopReads > 0);
    assert.equal(late.readCalls, late.stopReads);
    assert.equal(late.debt, late.physical);
    assert.equal(late.rows, undefined);
    assert.equal(late.released, true);
  }
});
