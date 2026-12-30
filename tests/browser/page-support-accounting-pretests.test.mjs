// Public native canvas fixtures only. Chief runs the browser; no product transform.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
let cache, server, browser, origin;
before(async () => {
  cache = await mkdtemp(resolve(root, "work/support-accounting-"));
  server = await createServer({
    configFile: false,
    root,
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
async function run(kind, mode = "reference", strategy, allowance, fixture) {
  const page = await browser.newPage();
  let external = 0;
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(origin).origin) {
      external++;
      return route.abort();
    }
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Support accounting</title>",
      });
    if (url.pathname.startsWith("/work/")) return route.abort();
    return route.continue();
  });
  try {
    await page.goto(origin);
    const result = await page.evaluate(
      async ({ kind, mode, strategy, allowance, fixture }) => {
        const W = 32,
          H = 24,
          proto = CanvasRenderingContext2D.prototype;
        const readDescriptor = Object.getOwnPropertyDescriptor(proto, "getImageData");
        const originalCreate = document.createElement;
        let active = false,
          reads = 0,
          getters = 0,
          callbacks = 0,
          total = 0,
          firstReadDebt,
          firstReadLargestCharge = 0,
          largestCharge = 0,
          reentered = false,
          mutated = false;
        const created = [];
        Object.defineProperty(proto, "getImageData", {
          ...readDescriptor,
          value: function (...args) {
            if (active) {
              reads++;
              if (firstReadDebt === undefined) {
                firstReadDebt = total;
                firstReadLargestCharge = largestCharge;
              }
            }
            return Reflect.apply(readDescriptor.value, this, args);
          },
        });
        document.createElement = function (...args) {
          const node = Reflect.apply(originalCreate, this, args);
          if (active && args[0] === "canvas") created.push(node);
          return node;
        };
        const P = await import("/lib/trace/record-extract/page-support.ts");
        const lease = P.createPageCapture({ width: W, height: H });
        const paints = [lease.capture({ id: 1, method: "fillRect", args: [2, 3, 2, 2] })];
        const previousLease =
          kind === "past-dispose" ? P.createPageCapture({ width: W, height: H }) : undefined;
        if (previousLease)
          paints.unshift(
            previousLease.capture({ id: 0, method: "fillRect", args: [12, 10, 2, 2] }),
          );
        if (mode === "partition")
          for (let i = 0; i < 16; i++) {
            lease.context.globalAlpha = i % 2 ? 0.5 : 1;
            if (fixture === "nonadditive" && i === 5)
              lease.context.globalCompositeOperation = "copy";
            paints.push(
              lease.capture({
                id: i + 2,
                method: fixture === "nonadditive" && i === 7 ? "clearRect" : "fillRect",
                args: [(i % 8) * 3 + 0.25, Math.floor(i / 8) * 8 + 0.5, 2.5, 3],
              }),
            );
            lease.context.globalCompositeOperation = "source-over";
          }
        const input = {
          width: W,
          height: H,
          paints,
          mode,
          limits: { readBytes: 8 * 2 ** 20, peakBytes: 4 * 2 ** 20 },
        };
        if (strategy) input.partitionStrategy = strategy;
        const snapshot = (r) =>
          r.paints.map((p) => ({
            id: p.id,
            support: [...p.support],
            clipped: [...p.clipped],
            opaque: [...p.opaqueOverwritePixels],
            cleared: [...p.fullyClearedPixels],
            clipLoss: p.clipLoss,
          }));
        let receipt,
          accepted = false,
          error,
          stats,
          actual;
        const accounting = {
          consumeVisits(n) {
            callbacks++;
            if (!Number.isSafeInteger(n) || n < 0) throw Error("INVALID_COUNTER");
            if (kind === "zero" || (kind === "post-create" && created.length > 0))
              throw Error("PDF_RASTER_LIMIT");
            if (kind === "descriptor-last" && callbacks === allowance) {
              Object.defineProperty(lease.context, "save", {
                configurable: true,
                writable: true,
                value() {},
              });
              mutated = true;
            }
            if (!mutated && reads > 0) {
              if (kind === "replace-input") {
                input.paints = [{ id: 999 }];
                mutated = true;
              }
              if (kind === "reverse-input") {
                paints.reverse();
                mutated = true;
              }
              if (kind === "shrink-input") {
                paints.length = 1;
                mutated = true;
              }
            }
            if (kind === "dispose") lease.dispose();
            if (kind === "past-dispose" && reads > 1) previousLease.dispose();
            if (kind === "late-fail" && reads > 0) throw Error("PDF_RASTER_LIMIT");
            if ((kind === "reenter" || (kind === "late-reenter" && reads > 0)) && !reentered) {
              reentered = true;
              try {
                const nested = P.observePageSupport({ ...input, accounting: undefined });
                nested.dispose();
              } catch {}
            }
            if (kind === "budget" && allowance !== undefined && n > allowance - total)
              throw Error("PDF_RASTER_LIMIT");
            largestCharge = Math.max(largestCharge, n);
            total += n;
            if (kind === "fixed")
              accounting.consumeVisits = () => {
                throw Error("REPLACED_METHOD");
              };
          },
        };
        accounting.consumeVisits.call = () => {
          throw Error("OWN_CALL_POISON");
        };
        if (kind !== "none") input.accounting = accounting;
        if (kind === "accessor")
          Object.defineProperty(input, "accounting", {
            get() {
              getters++;
              return accounting;
            },
          });
        if (kind === "inherited") input.accounting = Object.create(accounting);
        if (kind === "malformed") input.accounting = { consumeVisits: 3 };
        if (kind === "method-accessor")
          input.accounting = Object.defineProperty({}, "consumeVisits", {
            get() {
              getters++;
              return accounting.consumeVisits;
            },
          });
        try {
          active = true;
          receipt = P.observePageSupport(input);
          accepted = true;
          actual = snapshot(receipt);
          stats = receipt.stats;
        } catch (e) {
          error = e?.message;
        } finally {
          receipt?.dispose();
          active = false;
          lease.dispose();
          previousLease?.dispose();
          Object.defineProperty(proto, "getImageData", readDescriptor);
          document.createElement = originalCreate;
        }
        return {
          kind,
          accepted,
          error,
          actual,
          stats,
          reads,
          getters,
          callbacks,
          total,
          firstReadDebt,
          firstReadLargestCharge,
          reentered,
          mutated,
          surfacesReleased: created.every((c) => c.width === 0 && c.height === 0),
          created: created.length,
        };
      },
      { kind, mode, strategy, allowance, fixture },
    );
    assert.equal(external, 0);
    return result;
  } finally {
    await page.close();
  }
}
test("callback-free native reference preserves literal finite support", async () => {
  const r = await run("none");
  assert.equal(r.accepted, true);
  assert.deepEqual(r.actual, [
    {
      id: 1,
      support: [98, 99, 130, 131],
      clipped: [98, 99, 130, 131],
      opaque: [98, 99, 130, 131],
      cleared: [],
      clipLoss: 0,
    },
  ]);
  assert.equal(r.surfacesReleased, true);
});
for (const [mode, strategy] of [
  ["reference", undefined],
  ["partition", undefined],
  ["partition", "bounded-replay"],
])
  test(`native ${mode}/${strategy ?? "adaptive"} freezes accounting method and preserves oracle`, async () => {
    const old = await run("none", mode, strategy),
      r = await run("fixed", mode, strategy);
    assert.equal(old.accepted, true);
    assert.equal(r.accepted, true);
    assert.deepEqual(r.actual, old.actual);
    assert.ok(r.callbacks > 1, "original consumeVisits must execute before repeated work");
    assert.ok(r.total > 0);
    assert.equal(r.surfacesReleased, true);
  });
test("atomic zero allowance refuses before native read and releases surfaces", async () => {
  const r = await run("zero");
  assert.equal(r.accepted, false);
  assert.equal(r.error, "PDF_RASTER_LIMIT");
  assert.equal(r.callbacks, 1);
  assert.equal(r.total, 0);
  assert.equal(r.reads, 0);
  assert.equal(r.surfacesReleased, true);
});
test("alpha scan exact allowance reaches one read; one short reaches none", async () => {
  const calibration = await run("calibrate");
  assert.equal(calibration.accepted, true);
  assert.ok(calibration.firstReadDebt >= 32 * 24);
  assert.ok(
    calibration.firstReadLargestCharge >= 32 * 24,
    "alpha scan must be precharged before first native read",
  );
  const exact = await run("budget", "reference", undefined, calibration.firstReadDebt);
  const short = await run("budget", "reference", undefined, calibration.firstReadDebt - 1);
  assert.equal(exact.accepted, false);
  assert.equal(exact.error, "PDF_RASTER_LIMIT");
  assert.equal(exact.reads, 1);
  assert.equal(short.accepted, false);
  assert.equal(short.error, "PDF_RASTER_LIMIT");
  assert.equal(short.reads, 0);
  assert.equal(exact.total, calibration.firstReadDebt);
  assert.ok(short.total < calibration.firstReadDebt);
  assert.equal(exact.surfacesReleased, true);
  assert.equal(short.surfacesReleased, true);
  assert.ok(exact.created > 0);
});
test("accounting accessor/inherited/malformed inputs refuse without getter or native read", async () => {
  for (const kind of ["accessor", "method-accessor", "inherited", "malformed"]) {
    const r = await run(kind);
    assert.equal(r.accepted, false, kind);
    assert.equal(r.getters, 0);
    assert.equal(r.reads, 0);
    assert.equal(r.surfacesReleased, true);
  }
});
test("swallowed same-owner reentry latches outer failure without receipt", async () => {
  const r = await run("reenter");
  assert.equal(r.reentered, true);
  assert.equal(r.accepted, false);
  assert.equal(r.reads, 0);
  assert.equal(r.surfacesReleased, true);
});
test("accounting source lease disposal prevents native read and receipt", async () => {
  const r = await run("dispose");
  assert.ok(r.callbacks > 0);
  assert.equal(r.accepted, false);
  assert.equal(r.reads, 0);
  assert.equal(r.surfacesReleased, true);
});

test("multiple-paint native partition and cutoff actually execute distinct parent paths", async () => {
  const adaptive = await run("none", "partition"),
    bounded = await run("none", "partition", "bounded-replay");
  assert.equal(adaptive.accepted, true);
  assert.equal(bounded.accepted, true);
  assert.equal(adaptive.actual.length, 17);
  assert.deepEqual(adaptive.actual, bounded.actual);
  assert.notEqual(
    adaptive.stats.drawCalls,
    bounded.stats.drawCalls,
    "fixture must reach parent versus bounded cutoff paths",
  );
});
test("late failure, swallowed reentry and another lease disposal clean actual surfaces", async () => {
  for (const kind of ["late-fail", "late-reenter", "past-dispose"]) {
    const r = await run(kind);
    assert.equal(r.accepted, false, kind);
    assert.ok(r.callbacks > 0);
    assert.ok(r.reads > 0);
    assert.ok(r.created > 0);
    assert.equal(r.surfacesReleased, true);
    if (kind === "late-reenter") assert.equal(r.reentered, true);
  }
});

test("partition allocation followed by accounting rejection releases the parent canvas", async () => {
  const r = await run("post-create", "partition");
  assert.equal(r.accepted, false);
  assert.equal(r.error, "PDF_RASTER_LIMIT");
  assert.ok(r.created > 0);
  assert.equal(r.reads, 0);
  assert.equal(r.surfacesReleased, true);
});

test("nonadditive partition keeps native independent oracle and charges union work", async () => {
  const oracle = await run("none", "partition", undefined, undefined, "nonadditive");
  const r = await run("fixed", "partition", undefined, undefined, "nonadditive");
  const additive = await run("none", "partition");
  assert.equal(oracle.accepted, true);
  assert.equal(r.accepted, true);
  assert.deepEqual(r.actual, oracle.actual);
  assert.ok(
    oracle.stats.drawCalls > additive.stats.drawCalls,
    "fixture must reach nonadditive union",
  );
  assert.ok(
    r.actual.some((p) => p.cleared.length > 0),
    "fixture must include actual native clear support",
  );
  assert.ok(r.callbacks > 1);
  assert.equal(r.surfacesReleased, true);
});

test("last accounting callback descriptor replacement cannot publish a receipt", async () => {
  const calibration = await run("calibrate");
  assert.equal(calibration.accepted, true);
  assert.ok(calibration.callbacks > 0);
  const r = await run("descriptor-last", "reference", undefined, calibration.callbacks);
  assert.equal(r.mutated, true);
  assert.equal(r.accepted, false);
  assert.equal(r.surfacesReleased, true);
});
test("accounting cannot relabel or truncate validated captures through mutable input", async () => {
  const oracle = await run("none", "partition");
  assert.equal(oracle.accepted, true);
  for (const kind of ["replace-input", "reverse-input", "shrink-input"]) {
    const r = await run(kind, "partition");
    assert.equal(r.mutated, true, kind);
    if (r.accepted) assert.deepEqual(r.actual, oracle.actual, kind);
    assert.equal(r.surfacesReleased, true);
  }
});
