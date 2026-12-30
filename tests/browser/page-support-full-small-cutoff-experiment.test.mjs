// Three isolated graphs: historical legacy128, explicit candidate2, and production
// with zero threshold substitutions. Historical comparisons never label legacy as
// current production. Candidate2 adoption was withdrawn; prior cost RED evidence
// is historical, not a requirement on the restored production128 policy.
// Both passes/frontier/quota/read/peak/guards remain original; direct visit counters
// do not establish witness 8M admission or whole-document completion.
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
  candidateChanges = [0, 0, 0],
  thresholds = [],
  graphs = ["legacy", "candidate", "production"];
let browser;
before(async () => {
  for (const graph of graphs) {
    const cache = await mkdtemp(resolve(tmpdir(), "p8-full-small-cutoff-"));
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
          name: "explicit-full-small-cutoff-candidate",
          enforce: "pre",
          transform(source, id) {
            if (!id.split("?")[0].endsWith("/lib/trace/record-extract/page-support.ts")) return;
            const start = source.indexOf("function observePageSupportCore("),
              end = source.indexOf("/** Numeric native contribution observation", start);
            assert.ok(start >= 0 && end > start, "exact support core boundary");
            let core = source.slice(start, end);
            const predicate =
              /if\s*\(\s*!clippedOnly\s*&&\s*partitionStrategy === "bounded-replay"\s*&&\s*count <= (128|2)\s*&&/g;
            const matches = [...core.matchAll(predicate)];
            assert.equal(matches.length, 1, "unique current full-support cutoff policy");
            const index = graphs.indexOf(graph),
              old = Number(matches[0][1]);
            const selected = graph === "legacy" ? 128 : graph === "candidate" ? 2 : old;
            thresholds[index] = selected;
            if (graph !== "production") {
              candidateChanges[index] = Number(selected !== old);
              core = core.replace(
                matches[0][0],
                matches[0][0].replace(`count <= ${old}`, `count <= ${selected}`),
              );
              source = source.slice(0, start) + core + source.slice(end);
            }
            return {
              code: source,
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
  graph = "production",
  { full = true, fault = "", readBytes = 512 * 2 ** 20, scene = "ordered", visitLimit = null } = {},
) {
  const page = await browser.newPage(),
    origin = origins[graphs.indexOf(graph)];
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
          N = scene === "same-triple" ? 3 : scene === "same-pair" || scene === "far-pair" ? 2 : 162,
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
          scene === "same-pair" || scene === "same-triple" || scene === "overlap"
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
            row = [],
            opaque = [];
          for (let p = 0; p < W * H; p++)
            if (data[4 * p + 3] > 0) {
              row.push(p);
              if (data[4 * p + 3] === 255) opaque.push(p);
              if (seen.has(p)) disjoint = false;
              seen.add(p);
            }
          expected.push({
            id: expected.length,
            support: row,
            clipped: row,
            opaqueOverwritePixels: opaque,
            fullyClearedPixels: [],
          });
          c.canvas.width = c.canvas.height = 0;
        }
        let active = false,
          visits = 0,
          debt = 0,
          physical = 0,
          successfulReadBytes = 0,
          lastReadCharge,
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
            const value = Reflect.apply(nativeRead.value, this, args);
            if (active) successfulReadBytes += args[2] * args[3] * 4;
            return value;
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
                  visitFault = {
                    before: visits,
                    requested: n,
                    readCalls,
                    fillCalls,
                    debt,
                    physical,
                    successfulReadBytes,
                    lastReadCharge,
                  };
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
                lastReadCharge = { beforeDebt: debt, beforePhysical: physical, amount: n };
                debt += n;
              },
            },
          };
          active = true;
          if (!full) throw Error("FULL_SUPPORT_ONLY_EXPERIMENT");
          result = P.observePageSupport(input);
          rows = result.paints.map((p) => ({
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
          successfulReadBytes,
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
  assert.equal(
    r.expected.length,
    r.scene === "same-triple" ? 3 : r.scene.endsWith("-pair") ? 2 : 162,
  );
  assert.ok(r.expected.every((p) => p.support.length > 0));
  assert.equal(
    r.disjoint,
    r.scene !== "same-pair" && r.scene !== "same-triple" && r.scene !== "overlap",
    "independent native support establishes scene overlap/disjoint premise",
  );
  assert.deepEqual(r.rows, r.expected);
  assert.equal(r.debt, r.physical);
  assert.equal(r.stats.readBytes, r.physical);
  assert.ok(r.readCalls > 0 && r.fillCalls >= 2 * r.expected.length);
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
for (const scene of ["ordered", "shuffled", "same-pair", "far-pair", "overlap"]) {
  test(`public full-support small-cutoff comparison: ${scene}, exact native oracle without universal savings claim`, async () => {
    const legacy = await run("legacy", { scene }),
      candidate = await run("candidate", { scene });
    positive(legacy);
    positive(candidate);
    assert.deepEqual(candidate.rows, legacy.rows);
    assert.equal(thresholds[0], 128);
    assert.equal(thresholds[1], 2);
    if (scene === "shuffled") {
      assert.equal(new Set(candidate.order).size, 162);
      assert.ok(candidate.order.some((id, i) => id !== i));
    }
    if (scene === "same-pair")
      assert.deepEqual(candidate.expected[0].clipped, candidate.expected[1].clipped);
    console.log(
      JSON.stringify({
        publicFullSmallCutoffExperiment: {
          scene,
          legacy128: metrics(legacy),
          candidate: metrics(candidate),
          delta: Object.fromEntries(
            Object.keys(metrics(legacy)).map((k) => [
              k,
              metrics(candidate)[k] - metrics(legacy)[k],
            ]),
          ),
          adoptionClaim: false,
        },
      }),
    );
  });
}
test("full-support experiment preserves original read admission and late-failure cleanup", async () => {
  for (const experimental of graphs) {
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

for (const scene of ["ordered", "shuffled"]) {
  test(`production ${scene} native oracle and cost comparison evidence for withdrawn candidate2`, async () => {
    const candidate = await run("candidate", { scene });
    const production = await run("production", { scene });
    positive(candidate);
    positive(production);
    assert.equal(candidateChanges[2], 0, "production threshold never substituted");
    assert.ok([128, 2].includes(thresholds[2]), "actual frozen source threshold observed");
    assert.deepEqual(production.rows, candidate.rows);
    console.log(
      JSON.stringify({
        productionSmallCutoffEvidence: {
          scene,
          threshold: thresholds[2],
          substitutions: candidateChanges[2],
          production: metrics(production),
          candidate2: metrics(candidate),
          candidateMinusProduction: Object.fromEntries(
            Object.keys(metrics(production)).map((key) => [
              key,
              metrics(candidate)[key] - metrics(production)[key],
            ]),
          ),
          adoptionClaim: false,
        },
      }),
    );
  });
}

test("fixed 5MiB public budget diagnostic records each policy outcome without assuming legacy refusal", async () => {
  const readBytes = 5 * 2 ** 20,
    reports = {};
  for (const graph of graphs) {
    const r = await run(graph, { readBytes });
    assert.ok(r.debt <= readBytes);
    assert.equal(r.successfulReadBytes, r.physical);
    if (r.accepted) positive(r);
    else {
      assert.equal(r.error, "PDF_RASTER_LIMIT");
      assert.equal(r.rows, undefined);
      assert.ok(r.debt >= r.physical, "admitted but unexecuted read debt is not refunded");
      assert.equal(r.released, true);
    }
    reports[graph] = {
      accepted: r.accepted,
      error: r.error,
      ...metrics(r),
      unexecutedReadDebt: r.debt - r.physical,
    };
  }
  console.log(
    JSON.stringify({
      fixedReadBudgetDiagnostic: { readBytes, reports, oldFailNewPassClaim: false },
    }),
  );
});
test("two-paint boundary is unchanged while three overlapping paints pay for additional parent replay", async () => {
  for (const scene of ["same-pair", "same-triple"]) {
    const legacy = await run("legacy", { scene }),
      candidate = await run("candidate", { scene });
    positive(legacy);
    positive(candidate);
    assert.deepEqual(candidate.rows, legacy.rows);
    if (scene === "same-pair") assert.deepEqual(metrics(candidate), metrics(legacy));
    else
      assert.ok(
        candidate.fillCalls > legacy.fillCalls,
        "count three executes additional parent paint work",
      );
    console.log(
      JSON.stringify({
        cutoffBoundary: { scene, legacy: metrics(legacy), candidate: metrics(candidate) },
      }),
    );
  }
});
test("overlap fixed visit fault preserves completed debt and stops before further native work", async () => {
  const visitLimit = 100000;
  for (const graph of graphs) {
    const r = await run(graph, { scene: "overlap", visitLimit });
    assert.equal(r.accepted, false);
    assert.equal(r.error, "PDF_RASTER_LIMIT");
    assert.equal(r.rows, undefined);
    assert.ok(r.visitFault && r.visits > 0);
    assert.ok(r.fillCalls > 0, "late fault follows real native work");
    assert.equal(r.visits, r.visitFault.before);
    assert.ok(r.visitFault.requested > visitLimit - r.visits);
    assert.equal(r.readCalls, r.visitFault.readCalls);
    assert.equal(r.fillCalls, r.visitFault.fillCalls);
    assert.equal(
      r.successfulReadBytes,
      r.physical,
      "completed native prefix is measured independently",
    );
    assert.equal(r.debt, r.visitFault.debt, "cleanup does not refund charged read debt");
    assert.equal(r.physical, r.visitFault.physical);
    assert.ok(r.debt >= r.physical);
    if (r.debt > r.physical) {
      const charge = r.visitFault.lastReadCharge;
      assert.equal(
        charge.beforeDebt,
        charge.beforePhysical,
        "prior successful prefix fully consumed its read charges",
      );
      assert.equal(charge.beforePhysical, r.physical, "last charged read never entered native");
      assert.equal(r.debt - r.physical, charge.amount);
    }
    console.log(
      JSON.stringify({
        overlapVisitRefusal: {
          graph,
          visits: r.visits,
          successfulReadBytes: r.successfulReadBytes,
          debt: r.debt,
          admittedUnexecutedReadBytes: r.debt - r.physical,
        },
      }),
    );
    assert.equal(r.released, true);
  }
});
