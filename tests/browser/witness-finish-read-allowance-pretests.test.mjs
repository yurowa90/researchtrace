// Synthetic standalone witness only. Other-consumer debt is an explicit numeric
// boundary fault, never presented as physical native work or bridge integration.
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
  cache = await mkdtemp(resolve(tmpdir(), "p8-finish-read-selector-"));
  server = await createServer({
    root,
    configFile: false,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
    plugins: [
      {
        name: "alpha-limit-number-only",
        enforce: "pre",
        transform(source, id) {
          if (!id.split("?")[0].endsWith("/lib/trace/record-extract/page-support.ts")) return;
          const a = "alphaReceipt = observeClippedTextSupport({";
          assert.equal(source.split(a).length, 2);
          return {
            code: source.replace(
              a,
              "alphaReceipt = ((args)=>{globalThis.__finishReadAlpha?.(args.limits.readBytes);return observeClippedTextSupport(args);})({",
            ),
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
async function run(mode = "omitted") {
  const page = await browser.newPage();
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
        body: "<!doctype html><title>Finish read allowance</title>",
      });
    return r.continue();
  });
  try {
    await page.goto(origin);
    const r = await page.evaluate(async (mode) => {
      const W = 64,
        H = 32,
        P = W * H * 4,
        limit = 16 * 2 ** 20,
        terminalFloor = 2 ** 20;
      const proto = CanvasRenderingContext2D.prototype,
        rd = Object.getOwnPropertyDescriptor(proto, "getImageData"),
        fill = proto.fillText,
        create = document.createElement;
      const fresh = () => {
        const c = Reflect.apply(create, document, ["canvas"]);
        c.width = W;
        c.height = H;
        return c.getContext("2d", { willReadFrequently: true });
      };
      const style = (c) => {
        c.font = "12px sans-serif";
        c.fillStyle = "#000";
        c.direction = "ltr";
      };
      const points = [
          [8, 20],
          [36, 20],
        ],
        supports = points.map(([x, y]) => {
          const c = fresh();
          style(c);
          Reflect.apply(fill, c, ["M", x, y]);
          const d = Reflect.apply(rd.value, c, [0, 0, W, H]).data,
            p = [];
          for (let i = 0; i < W * H; i++) if (d[4 * i + 3] > 0) p.push(i);
          c.canvas.width = c.canvas.height = 0;
          return p;
        });
      const roiBytes = supports.reduce((total, pixels) => {
        const xs = pixels.map((p) => p % W),
          ys = pixels.map((p) => Math.floor(p / W));
        return (
          total +
          4 * (Math.max(...xs) - Math.min(...xs) + 1) * (Math.max(...ys) - Math.min(...ys) + 1)
        );
      }, 0);
      const actual = fresh();
      actual.fillStyle = "#fff";
      actual.fillRect(0, 0, W, H);
      style(actual);
      let active = false,
        nativeReads = 0,
        physical = 0,
        debt = 0,
        sharedRemaining = limit,
        otherDebt = 0,
        selectorCalls = 0,
        getters = 0,
        wrongReceiver = false,
        selected,
        beforeFinish,
        afterConstructor,
        alphaLimit,
        alphaEntryReads,
        visits = 0;
      let lease,
        tracker,
        observation,
        receipt,
        error,
        decoded,
        stats,
        constructed = false,
        accepted = false,
        revoked = false;
      const surfaces = [];
      globalThis.__finishReadAlpha = (value) => {
        alphaLimit = value;
        alphaEntryReads = nativeReads;
      };
      Object.defineProperty(proto, "getImageData", {
        ...rd,
        value: function (...args) {
          if (active) {
            nativeReads++;
            physical += args[2] * args[3] * 4;
            if (physical > debt) throw Error("UNPRECHARGED_READ");
          }
          return Reflect.apply(rd.value, this, args);
        },
      });
      document.createElement = function (...args) {
        const c = Reflect.apply(create, this, args);
        if (active && args[0] === "canvas") surfaces.push(c);
        return c;
      };
      const accounting = {
        consumeReadBytes(bytes) {
          if (bytes > sharedRemaining) throw Error("PDF_RASTER_LIMIT");
          sharedRemaining -= bytes;
          debt += bytes;
        },
        consumeVisits(n) {
          visits += n;
        },
      };
      const select = function () {
        selectorCalls++;
        wrongReceiver ||= this !== accounting;
        if (mode === "throw") throw Error("SELECT_READ_FAULT");
        if (mode === "dispose") lease.dispose();
        if (mode === "reenter")
          try {
            observation.finish();
          } catch {}
        const invalid = {
          negative: -1,
          fraction: 0.5,
          nan: NaN,
          infinite: Infinity,
          unsafe: Number.MAX_SAFE_INTEGER + 1,
        };
        selected = Object.hasOwn(invalid, mode) ? invalid[mode] : sharedRemaining - terminalFloor;
        if (mode === "expanded") selected = 2 * limit;
        if (mode === "alpha-short") selected = 2 * P + roiBytes + P - 1;
        return selected;
      };
      if (mode !== "omitted") accounting.selectReadAllowance = select;
      if (mode === "accessor")
        Object.defineProperty(accounting, "selectReadAllowance", {
          get() {
            getters++;
            return select;
          },
        });
      if (mode === "inherited") {
        delete accounting.selectReadAllowance;
        Object.setPrototypeOf(accounting, { selectReadAllowance: select });
      }
      if (mode === "nonfunction") accounting.selectReadAllowance = 7;
      if (mode === "call-poison")
        Object.defineProperty(select, "call", {
          get() {
            getters++;
            throw Error("CALL_POISON");
          },
        });
      try {
        const M = await import("/lib/trace/record-extract/page-support.ts"),
          N = await import("/lib/trace/record-extract/native-transform-recipe.ts");
        tracker = N.observeNativeTransforms({
          context: actual,
          limits: { nodes: 1000, depth: 100, bytes: 2 ** 20, visits: 8000000 },
        });
        lease = M.createPageCapture({ width: W, height: H, nativeTransforms: true });
        active = true;
        observation = M.beginCapturedGroupWitnessObservation({
          context: actual,
          paintIds: [0, 1, 2, 3],
          groups: points.map((_, i) => ({
            groupId: i,
            paintIds: [2 * i, 2 * i + 1],
            witnessPixels: supports[i],
          })),
          strategy: "same-pass-batched",
          limits: { readBytes: limit, peakBytes: 16 * 2 ** 20, visits: 8000000 },
          accounting,
        });
        constructed = true;
        afterConstructor = { nativeReads, debt };
        active = false;
        for (let i = 0; i < 2; i++)
          for (let part = 0; part < 2; part++) {
            const args = ["M", ...points[i]],
              paint = lease.captureFrom(
                { id: 2 * i + part, method: "fillText", args },
                actual,
              ).paint;
            Reflect.apply(fill, actual, args);
            observation.append(paint);
          }
        if (mode !== "omitted" && mode !== "expanded") {
          const allowance = mode === "zero" ? 0 : 2 ** 20;
          otherDebt = sharedRemaining - terminalFloor - allowance;
          if (otherDebt < 0) throw Error("SYNTHETIC_DEBT_PREMISE");
          sharedRemaining -= otherDebt;
        }
        if (mode === "replace")
          accounting.selectReadAllowance = () => {
            throw Error("REPLACED_SELECTOR_CALLED");
          };
        beforeFinish = { nativeReads, debt, sharedRemaining };
        active = true;
        receipt = observation.finish();
        decoded = {
          full: receipt.fullRGBAEqual,
          groups: receipt.groups.map((g) => ({
            id: g.groupId,
            status: g.status,
            checked: g.checkedWitnessPixels,
            different: g.differentWitnessPixels,
            outside: g.outsideWitness,
          })),
        };
        stats = observation.stats();
        accepted = true;
      } catch (e) {
        error = e.message;
      } finally {
        observation?.dispose();
        lease?.dispose();
        tracker?.dispose();
        actual.canvas.width = actual.canvas.height = 0;
        active = false;
        Object.defineProperty(proto, "getImageData", rd);
        document.createElement = create;
      }
      if (receipt)
        try {
          void receipt.groups;
        } catch {
          revoked = true;
        }
      return {
        constructed,
        accepted,
        error,
        decoded,
        stats,
        supports,
        P,
        limit,
        terminalFloor,
        nativeReads,
        physical,
        debt,
        sharedRemaining,
        otherDebt,
        selectorCalls,
        getters,
        wrongReceiver,
        selected,
        beforeFinish,
        afterConstructor,
        alphaLimit,
        alphaEntryReads,
        roiBytes,
        visits,
        revoked,
        released: surfaces.every((c) => c.width === 0 && c.height === 0),
      };
    }, mode);
    assert.equal(external, 0);
    return r;
  } finally {
    await page.close();
  }
}
function positive(r) {
  assert.equal(r.accepted, true, r.error);
  assert.ok(r.supports.every((s) => s.length > 0));
  assert.equal(r.decoded.full, true);
  assert.equal(r.physical, r.debt);
  assert.equal(r.limit - r.sharedRemaining, r.debt + r.otherDebt);
  assert.ok(r.nativeReads > 1 && r.visits > 0);
  assert.equal(r.released, true);
  assert.equal(r.revoked, true);
}
test("finish selector zero shrinks stale constructor budget before the next native read", async () => {
  const legacy = await run();
  positive(legacy);
  assert.equal(legacy.selectorCalls, 0);
  const r = await run("zero");
  assert.equal(r.constructed, true);
  assert.ok(r.afterConstructor.nativeReads > 0);
  assert.ok(r.otherDebt > 0);
  assert.equal(
    r.selectorCalls,
    1,
    "FINISH_READ_ALLOWANCE_RED: real optional selector must be called",
  );
  assert.equal(r.accepted, false);
  assert.equal(r.decoded, undefined);
  assert.equal(r.selected, 0);
  assert.equal(r.nativeReads, r.beforeFinish.nativeReads);
  assert.equal(r.debt, r.beforeFinish.debt);
  assert.equal(r.sharedRemaining, r.beforeFinish.sharedRemaining);
  assert.equal(r.released, true);
});
test("finish allowance shrinks alpha plan and preserves native result without resetting read debt", async () => {
  const legacy = await run(),
    r = await run("positive");
  positive(legacy);
  positive(r);
  assert.deepEqual(r.decoded, legacy.decoded);
  assert.equal(r.selectorCalls, 1);
  assert.equal(r.selected, 2 ** 20);
  assert.equal(r.wrongReceiver, false);
  const roiBytes = r.supports.reduce((n, s) => {
    const xs = s.map((p) => p % 64),
      ys = s.map((p) => Math.floor(p / 64));
    return (
      n + 4 * (Math.max(...xs) - Math.min(...xs) + 1) * (Math.max(...ys) - Math.min(...ys) + 1)
    );
  }, 0);
  assert.equal(
    r.alphaLimit,
    r.selected - 2 * r.P - roiBytes,
    "alpha receives selected remaining after final/control plus protected ROI bytes",
  );
  assert.ok(r.debt - r.beforeFinish.debt <= r.selected);
  assert.ok(r.sharedRemaining >= r.terminalFloor);
});
test("selector own descriptor and returned numeric domain are validated without getters", async () => {
  for (const mode of ["accessor", "inherited", "nonfunction"]) {
    const r = await run(mode);
    assert.equal(r.constructed, false, mode);
    assert.equal(r.nativeReads, 0);
    assert.equal(r.getters, 0);
    assert.equal(r.accepted, false);
    assert.equal(r.released, true);
  }
  for (const mode of ["negative", "fraction", "nan", "infinite", "unsafe"]) {
    const r = await run(mode);
    assert.equal(r.selectorCalls, 1, mode);
    assert.equal(r.accepted, false);
    assert.equal(r.nativeReads, r.beforeFinish.nativeReads);
    assert.equal(r.debt, r.beforeFinish.debt);
    assert.equal(r.released, true);
  }
});
test("selector retains original function and receiver despite replacement or call poison", async () => {
  const legacy = await run();
  positive(legacy);
  for (const mode of ["replace", "call-poison"]) {
    const r = await run(mode);
    positive(r);
    assert.equal(r.selectorCalls, 1);
    assert.equal(r.getters, 0);
    assert.equal(r.wrongReceiver, false);
    assert.deepEqual(r.decoded, legacy.decoded);
  }
});
test("selector throw source disposal and reentry refuse before finish read and clean all scratch", async () => {
  for (const mode of ["throw", "dispose", "reenter"]) {
    const r = await run(mode);
    assert.equal(r.constructed, true);
    assert.equal(r.selectorCalls, 1, mode);
    assert.equal(r.accepted, false);
    assert.equal(r.decoded, undefined);
    assert.equal(r.nativeReads, r.beforeFinish.nativeReads);
    assert.equal(r.debt, r.beforeFinish.debt);
    assert.equal(r.released, true);
  }
});

test("selector cannot expand original remaining allowance or erase the B-frame debt", async () => {
  const legacy = await run(),
    r = await run("expanded");
  positive(legacy);
  positive(r);
  assert.deepEqual(r.decoded, legacy.decoded);
  assert.equal(r.selectorCalls, 1);
  assert.equal(r.afterConstructor.debt, r.P, "actual B frame was charged before selection");
  assert.ok(r.selected > r.limit - r.beforeFinish.debt);
  assert.equal(r.otherDebt, 0);
  assert.equal(r.alphaLimit, r.limit - r.beforeFinish.debt - 2 * r.P - r.roiBytes);
  assert.equal(r.alphaLimit, legacy.alphaLimit);
  assert.equal(r.physical, legacy.physical);
  assert.equal(r.debt, legacy.debt);
  assert.equal(r.nativeReads, legacy.nativeReads);
});
test("after F/control, insufficient alpha allowance refuses before its physical read", async () => {
  const legacy = await run(),
    r = await run("alpha-short");
  positive(legacy);
  assert.equal(r.constructed, true);
  assert.equal(r.selectorCalls, 1);
  assert.equal(r.selected, 3 * r.P + r.roiBytes - 1);
  assert.equal(r.alphaLimit, r.P - 1, "protected omission ROI remains excluded");
  assert.equal(
    r.alphaEntryReads,
    r.beforeFinish.nativeReads + 2,
    "actual F and control reads completed before alpha admission",
  );
  assert.equal(r.nativeReads, r.alphaEntryReads, "whole-tile admission refuses before alpha read");
  assert.equal(r.error, "PDF_RASTER_LIMIT");
  assert.equal(r.accepted, false);
  assert.equal(r.decoded, undefined);
  assert.equal(r.debt, r.beforeFinish.debt + 2 * r.P);
  assert.equal(r.physical, r.debt);
  assert.equal(r.limit - r.sharedRemaining, r.otherDebt + r.debt);
  assert.equal(r.released, true);
});
