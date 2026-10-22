// Public synthetic source only. Export exposes the existing private producer,
// never its intermediate table. Hooks receive only phase names and numbers.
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
  cache = await mkdtemp(resolve(tmpdir(), "p8-clipped-table-"));
  server = await createServer({
    root,
    configFile: false,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
    plugins: [
      {
        name: "private-clipped-numeric-observation",
        enforce: "pre",
        transform(source, id) {
          if (!id.split("?")[0].endsWith("/lib/trace/record-extract/page-support.ts")) return;
          const once = (a, b) => {
            assert.equal(source.split(a).length, 2, a);
            source = source.replace(a, b);
          };
          const full = "  const full: Tile[] = [{ x: 0, y: 0, width, height }];";
          once(full, full + '\n globalThis.__tablePhase?.("init");');
          const allocation =
            "    if (clippedOnly) {\n      visit(2);\n      const temporary = 64 + paintCount * 8;";
          once(
            allocation,
            '    if (clippedOnly) {\n      globalThis.__tablePhase?.("allocation");\n      visit(2);\n      const temporary = 64 + paintCount * 8;',
          );
          const ready = "    receiptCaptures = new Map();";
          once(ready, '  globalThis.__tablePhase?.("ready");\n' + ready);
          const reserve =
            "  const reserve = (bytes: number) => {\n    if (bytes > peakBytes - resident) throw new Error(LIMIT);";
          once(
            reserve,
            "  const reserve = (bytes: number) => {\n globalThis.__tableReserve?.(bytes,resident,peakBytes);\n    if (bytes > peakBytes - resident) throw new Error(LIMIT);",
          );
          const release = "  const unreserve = (bytes: number) => {\n    resident -= bytes;\n  };";
          once(
            release,
            "  const unreserve = (bytes: number) => {\n    resident -= bytes;\n globalThis.__tableRelease?.(bytes,resident);\n  };",
          );
          return {
            code: source + "\nexport { observeClippedTextSupport as __testClippedSupport };",
            map: null,
          };
        },
      },
    ],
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
async function run({ full = false, fault = "", peakBytes = 16 * 2 ** 20 } = {}) {
  const page = await browser.newPage();
  let external = 0;
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== new URL(origin).origin) {
      external++;
      return route.abort();
    }
    if (u.pathname.startsWith("/work/")) return route.abort();
    if (u.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Private clipped table</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const report = await page.evaluate(
      async ({ full, fault, peakBytes }) => {
        const W = 64,
          H = 32,
          N = 2,
          proto = CanvasRenderingContext2D.prototype;
        const nativeRead = Object.getOwnPropertyDescriptor(proto, "getImageData"),
          nativeFill = proto.fillText,
          create = document.createElement;
        const from = Object.getOwnPropertyDescriptor(Array, "from"),
          map = Object.getOwnPropertyDescriptor(Array.prototype, "map"),
          push = Object.getOwnPropertyDescriptor(Array.prototype, "push");
        const fresh = () => {
          const c = Reflect.apply(create, document, ["canvas"]);
          c.width = W;
          c.height = H;
          return c.getContext("2d", { willReadFrequently: true });
        };
        const style = (c) => {
          c.font = "12px sans-serif";
          c.fillStyle = "#000";
        };
        const clip = (c) => {
          const p = new Path2D();
          p.rect(0, 0, 40, H);
          c.clip(p);
          return p;
        };
        const expected = [];
        for (let i = 0; i < N; i++) {
          const c = fresh();
          style(c);
          clip(c);
          Reflect.apply(nativeFill, c, ["M", 6 + i * 28, 20]);
          const d = Reflect.apply(nativeRead.value, c, [0, 0, W, H]).data,
            row = [];
          for (let p = 0; p < W * H; p++) if (d[4 * p + 3] > 0) row.push(p);
          expected.push(row);
          c.canvas.width = c.canvas.height = 0;
        }
        let active = false,
          phase = "",
          fromCalls = 0,
          mapCalls = 0,
          visits = 0,
          callbacks = 0,
          debt = 0,
          physical = 0,
          reads = 0,
          injected = false,
          faultReads,
          lease,
          result,
          input,
          api,
          P;
        const maxDescriptor = Object.getOwnPropertyDescriptor(Math, "max");
        let initAllocation = false;
        let maxForward = 0,
          maxFault,
          initFaultVisits;
        const events = [],
          surfaces = [];
        let error,
          accepted = false,
          rows,
          keys,
          stats,
          revoked = false;
        const numericDescriptor = Object.getOwnPropertyDescriptor(Object.prototype, "0");
        let numericInstalled = false,
          numericGets = 0,
          numericSets = 0;
        let numericControl;
        const restoreNumeric = () => {
          if (!numericInstalled) return;
          if (numericDescriptor) Object.defineProperty(Object.prototype, "0", numericDescriptor);
          else delete Object.prototype["0"];
          numericInstalled = false;
        };
        const appendEvent = (event) => {
          // Observer bookkeeping creates an own slot; it must not trigger the
          // deliberately installed inherited numeric accessor.
          Object.defineProperty(events, String(events.length), {
            value: event,
            writable: true,
            enumerable: true,
            configurable: true,
          });
        };
        globalThis.__tablePhase = (p) => {
          if (p === "allocation") {
            initAllocation = true;
            return;
          }
          if (p === "init") initAllocation = false;
          phase = p;
          if (fault !== "numeric-prototype") return;
          if (p === "init") {
            Object.defineProperty(Object.prototype, "0", {
              configurable: true,
              get() {
                numericGets++;
                return undefined;
              },
              set(value) {
                numericSets++;
                Object.defineProperty(this, "0", {
                  value,
                  writable: true,
                  enumerable: true,
                  configurable: true,
                });
              },
            });
            numericInstalled = true;
            const ordinary = [];
            const missing = ordinary[0];
            ordinary[0] = 7;
            numericControl = {
              gets: numericGets,
              sets: numericSets,
              missing: missing === undefined,
              ownValue: ordinary[0],
            };
            numericGets = numericSets = 0;
          } else if (p === "ready") restoreNumeric();
        };
        globalThis.__tableReserve = (bytes, resident, limit) => {
          if (active) appendEvent({ type: "reserve", phase, bytes, resident, limit });
          const target = fault === "max-table" ? 64 + 8 * N : fault === "max-header" ? 64 : -1;
          if (active && phase === "init" && !maxFault && bytes === target) {
            Object.defineProperty(Math, "max", {
              ...maxDescriptor,
              value: function (...args) {
                const forwarded = Reflect.apply(maxDescriptor.value, this, args);
                maxForward++;
                maxFault = {
                  requested: bytes,
                  before: resident,
                  observedResident: args[1],
                  forwarded,
                };
                Object.defineProperty(Math, "max", maxDescriptor);
                throw Error("INIT_MAX_FAULT");
              },
            });
          }
        };
        globalThis.__tableRelease = (bytes, resident) => {
          if (active) appendEvent({ type: "release", phase, bytes, resident });
        };
        Object.defineProperty(Array, "from", {
          ...from,
          value: function (...args) {
            if (active && phase === "init") fromCalls++;
            return Reflect.apply(from.value, this, args);
          },
        });
        Object.defineProperty(Array.prototype, "map", {
          ...map,
          value: function (...args) {
            if (active && phase === "init") mapCalls++;
            return Reflect.apply(map.value, this, args);
          },
        });
        Object.defineProperty(Array.prototype, "push", {
          ...push,
          value: function (...args) {
            if (
              active &&
              reads > 0 &&
              !injected &&
              ["dispose", "reenter"].includes(fault) &&
              args.length === 1 &&
              Number.isInteger(args[0])
            ) {
              injected = true;
              faultReads = reads;
              if (fault === "dispose") lease.dispose();
              if (fault === "reenter")
                try {
                  api(input);
                } catch {}
            }
            return Reflect.apply(push.value, this, args);
          },
        });
        Object.defineProperty(proto, "getImageData", {
          ...nativeRead,
          value: function (...args) {
            if (active) {
              reads++;
              physical += args[2] * args[3] * 4;
            }
            return Reflect.apply(nativeRead.value, this, args);
          },
        });
        document.createElement = function (...args) {
          const c = Reflect.apply(create, this, args);
          if (active && args[0] === "canvas") Reflect.apply(push.value, surfaces, [c]);
          return c;
        };
        const meterRead = Object.getOwnPropertyDescriptor(proto, "getImageData");
        const meterCreate = document.createElement;
        try {
          P = await import("/lib/trace/record-extract/page-support.ts");
          api = full ? P.observePageSupport : P.__testClippedSupport;
          lease = P.createPageCapture({ width: W, height: H });
          style(lease.context);
          const paints = [];
          for (let i = 0; i < N; i++) {
            lease.context.save();
            clip(lease.context);
            paints.push(lease.capture({ id: i, method: "fillText", args: ["M", 6 + i * 28, 20] }));
            lease.context.restore();
          }
          input = {
            width: W,
            height: H,
            paints,
            mode: "reference",
            limits: { readBytes: 512 * 2 ** 20, peakBytes },
            accounting: {
              consumeVisits(n) {
                callbacks++;
                visits += n;
                if (phase === "init" && initAllocation && !injected && fault.startsWith("init-")) {
                  injected = true;
                  initFaultVisits = visits;
                  if (fault === "init-throw") throw Error("INIT_ACCOUNTING_FAULT");
                  if (fault === "init-dispose") lease.dispose();
                  if (fault === "init-reenter")
                    try {
                      api(input);
                    } catch {}
                }
              },
              consumeReadBytes(n) {
                debt += n;
              },
            },
          };
          active = true;
          result = api(input);
          rows = result.paints.map((p) => [...p.clipped]);
          keys = result.paints.map((p) => Object.keys(p).sort());
          stats = result.stats;
          accepted = true;
        } catch (e) {
          error = e.message;
        } finally {
          Object.defineProperty(Math, "max", maxDescriptor);
          restoreNumeric();
          result?.dispose();
          lease?.dispose();
          active = false;
          Object.defineProperty(Array, "from", from);
          Object.defineProperty(Array.prototype, "map", map);
          Object.defineProperty(Array.prototype, "push", push);
          Object.defineProperty(proto, "getImageData", nativeRead);
          document.createElement = create;
        }
        if (result)
          try {
            void result.stats;
          } catch {
            revoked = true;
          }
        const report = {
          maxForward,
          maxFault,
          initFaultVisits,
          maxRestored: Object.getOwnPropertyDescriptor(Math, "max").value === maxDescriptor.value,
          scratchCount: surfaces.length,
          numericControl,
          numericGets,
          numericSets,
          numericRestored: !numericInstalled,
          accepted,
          error,
          rows,
          keys,
          stats,
          expected,
          fromCalls,
          mapCalls,
          visits,
          callbacks,
          debt,
          physical,
          reads,
          events: events.slice(),
          injected,
          faultReads,
          revoked,
          released: surfaces.every((c) => c.width === 0 && c.height === 0),
        };
        if (fault.startsWith("max-") || fault.startsWith("init-")) {
          // Same page, cached module and source owner: no fresh-page reset can
          // conceal a latched observation or failed restoration.
          fault = "";
          phase = "";
          const beforeDebt = debt,
            beforePhysical = physical;
          let recovered, recoveredLease;
          Object.defineProperty(proto, "getImageData", meterRead);
          document.createElement = meterCreate;
          try {
            recoveredLease = P.createPageCapture({ width: W, height: H });
            style(recoveredLease.context);
            const paints = [];
            for (let i = 0; i < N; i++) {
              recoveredLease.context.save();
              clip(recoveredLease.context);
              paints.push(
                recoveredLease.capture({ id: i, method: "fillText", args: ["M", 6 + i * 28, 20] }),
              );
              recoveredLease.context.restore();
            }
            active = true;
            recovered = api({ ...input, paints });
            report.recovery = {
              rows: recovered.paints.map((p) => [...p.clipped]),
              stats: recovered.stats,
              debt: debt - beforeDebt,
              physical: physical - beforePhysical,
            };
          } catch (e) {
            report.recoveryError = e.message;
          } finally {
            recovered?.dispose();
            recoveredLease?.dispose();
            active = false;
            Object.defineProperty(proto, "getImageData", nativeRead);
            document.createElement = create;
          }
          report.recoveryReleased = surfaces.every((c) => c.width === 0 && c.height === 0);
          report.recoveryResident = events.at(-1)?.resident;
        }
        return report;
      },
      { full, fault, peakBytes },
    );
    assert.equal(external, 0);
    return report;
  } finally {
    await page.close();
  }
}
function positive(r) {
  assert.equal(r.accepted, true, r.error);
  assert.ok(r.expected.every((p) => p.length > 0));
  assert.deepEqual(r.rows, r.expected);
  assert.equal(r.debt, r.physical);
  assert.equal(r.stats.readBytes, r.physical);
  assert.ok(r.reads > 0 && r.visits > 0);
  assert.equal(r.released, true);
  assert.equal(r.revoked, true);
}
test("private clipped table removes dynamic plane factories after genuine native producer observation", async () => {
  const r = await run();
  positive(r);
  console.log(
    JSON.stringify({
      clippedStoragePublicLedger: {
        stats: r.stats,
        callbacks: r.callbacks,
        visits: r.visits,
        readCalls: r.reads,
        readBytes: r.physical,
        storedPixels: r.rows.reduce((n, row) => n + row.length, 0),
        fromCalls: r.fromCalls,
        mapCalls: r.mapCalls,
      },
    }),
  );
  assert.ok(r.keys.every((k) => JSON.stringify(k) === JSON.stringify(["clipped", "id"])));
  assert.equal(
    r.fromCalls,
    0,
    "PRIVATE_TABLE_RED: clipped output plane must not use dynamic Array.from",
  );
  assert.equal(r.mapCalls, 0);
  const temp = 64 + 8 * 2,
    headers = 64 * 2,
    association = 128 + 64 * 2;
  assert.equal(
    r.stats.retainedBytes,
    association + headers + r.rows.reduce((n, row) => n + row.length * 8, 0),
  );
  assert.ok(r.events.some((e) => e.type === "reserve" && e.phase === "init" && e.bytes === temp));
  assert.equal(r.events.filter((e) => e.type === "release" && e.bytes === temp).length, 1);
  assert.equal(r.events.at(-1).resident, 0);
});
test("private table header and slots are admitted before allocation and native raster", async () => {
  const temp = 64 + 8 * 2,
    association = 128 + 64 * 2;
  const r = await run({ peakBytes: association + temp - 1 });
  assert.equal(r.accepted, false);
  assert.equal(r.error, "PDF_RASTER_LIMIT");
  assert.equal(r.reads, 0);
  assert.equal(r.rows, undefined);
  assert.equal(r.released, true);
  assert.ok(
    r.events.some(
      (e) =>
        e.type === "reserve" &&
        e.phase === "init" &&
        e.bytes === temp &&
        e.bytes > e.limit - e.resident,
    ),
    "actual table reservation must reject first",
  );
  assert.equal(
    r.events.filter((e) => e.type === "release" && e.bytes === temp).length,
    0,
    "failed lease is never refunded",
  );
});
for (const fault of ["dispose", "reenter"])
  test(`late dynamic numeric push ${fault} cannot publish a clipped capability`, async () => {
    const r = await run({ fault });
    assert.equal(r.injected, true);
    assert.ok(r.faultReads > 0);
    assert.equal(r.accepted, false);
    assert.equal(r.rows, undefined);
    assert.equal(r.reads, r.faultReads);
    assert.equal(r.released, true);
  });
test("nonclipped public control retains dynamic planes and complete original output", async () => {
  const r = await run({ full: true });
  positive(r);
  assert.ok(r.fromCalls > 0 && r.mapCalls > 0);
  assert.ok(
    r.keys.every(
      (k) =>
        k.includes("support") &&
        k.includes("opaqueOverwritePixels") &&
        k.includes("fullyClearedPixels"),
    ),
  );
});

test("private table initialization does not consult inherited numeric accessors", async () => {
  const r = await run({ fault: "numeric-prototype" });
  assert.deepEqual(
    r.numericControl,
    { gets: 1, sets: 1, missing: true, ownValue: 7 },
    "ordinary array control proves both original prototype accessors actually ran",
  );
  assert.equal(r.numericGets, 0);
  assert.equal(r.numericSets, 0);
  assert.equal(r.numericRestored, true);
  positive(r);
});

function initFailureAndRecovery(r) {
  assert.equal(r.accepted, false);
  assert.equal(r.error, "PDF_PIXEL_INK_NOT_VERIFIED");
  assert.equal(r.rows, undefined);
  assert.equal(r.reads, 0, "no raster read; prior source getters are not excluded");
  assert.equal(r.scratchCount, 0);
  assert.equal(r.released, true);
  assert.equal(r.events.at(-1).resident, 0);
  assert.equal(r.maxRestored, true);
  assert.equal(r.recoveryError, undefined);
  assert.deepEqual(r.recovery.rows, r.expected);
  assert.ok(r.recovery.physical > 0);
  assert.equal(r.recovery.debt, r.recovery.physical);
  assert.equal(r.recovery.stats.readBytes, r.recovery.physical);
  assert.equal(r.recoveryReleased, true);
  assert.equal(r.recoveryResident, 0);
}
for (const fault of ["max-table", "max-header"])
  test(`init ${fault} forwards original Math.max once and recovers every resident byte`, async () => {
    const r = await run({ fault });
    initFailureAndRecovery(r);
    assert.equal(r.maxForward, 1);
    assert.equal(r.maxFault.requested, fault === "max-table" ? 80 : 64);
    assert.equal(r.maxFault.observedResident, r.maxFault.before + r.maxFault.requested);
    assert.ok(r.maxFault.forwarded >= r.maxFault.observedResident);
    assert.equal(
      r.events.filter((e) => e.type === "release" && e.bytes === 80).length,
      fault === "max-table" ? 0 : 1,
      "only an established temporary lease is released separately",
    );
  });
for (const fault of ["init-throw", "init-dispose", "init-reenter"])
  test(`${fault} rejects before private allocation and same-page subsequent observation recovers`, async () => {
    const r = await run({ fault });
    initFailureAndRecovery(r);
    assert.equal(r.injected, true);
    assert.ok(r.initFaultVisits > 0);
    assert.equal(r.visits, r.initFaultVisits, "already charged visits are not refunded");
    assert.ok(!r.events.some((e) => e.type === "reserve" && e.phase === "init"));
    assert.ok(!r.events.some((e) => e.type === "release" && e.bytes === 80));
  });
