// Public synthetic fixtures. Accounting is a trusted synchronous bridge ledger,
// not authority over arbitrary JavaScript or native/source/font authenticity.
// releaseBytes is a nonthrowing, nonreentrant counter operation by contract.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, cache, origin;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/transform-shared-accounting-"));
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
async function run(fixture) {
  const page = await browser.newPage(),
    external = [],
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== new URL(origin).origin) {
      external.push(u.origin);
      return route.abort();
    }
    if (u.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Shared native accounting</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const report = await page.evaluate(async (fixture) => {
      const P = await import("/lib/trace/record-extract/native-transform-recipe.ts");
      const proto = CanvasRenderingContext2D.prototype;
      const keys = [
        "transform",
        "translate",
        "scale",
        "rotate",
        "setTransform",
        "resetTransform",
        "save",
        "restore",
        "getTransform",
      ];
      const descriptors = new Map(
        keys.map((key) => [key, Object.getOwnPropertyDescriptor(proto, key)]),
      );
      const native = Object.fromEntries([...descriptors].map(([key, d]) => [key, d.value]));
      const canvases = [],
        trackers = [],
        labels = new WeakMap(),
        checks = [],
        events = [],
        ledgers = [];
      let phase = "premise",
        capability = false;
      const check = (name, pass) => checks.push({ name, pass: Boolean(pass) });
      const attempt = (fn) => {
        try {
          return { value: fn() };
        } catch (error) {
          return { error: String(error?.message ?? error) };
        }
      };
      const make = (name) => {
        const c = document.createElement("canvas");
        c.width = 32;
        c.height = 24;
        canvases.push(c);
        const ctx = c.getContext("2d", { willReadFrequently: true });
        ctx.fillStyle = "#3179b2";
        ctx.fillRect(2, 3, 5, 4);
        labels.set(ctx, name);
        return ctx;
      };
      const matrix = (ctx) => {
        const m = Reflect.apply(native.getTransform, ctx, []);
        return [m.a, m.b, m.c, m.d, m.e, m.f];
      };
      const pixels = (ctx) => Array.from(ctx.getImageData(0, 0, 32, 24).data);
      const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const restored = (ctx) => keys.every((key) => !Object.hasOwn(ctx, key));
      const limits = { nodes: 100, depth: 100, bytes: 1000000, visits: 1000000 };
      const observe = (ctx, ledger, delegateState = false) => {
        const tracker = P.observeNativeTransforms({
          context: ctx,
          limits,
          delegateState,
          ...(ledger ? { accounting: ledger.api } : {}),
        });
        trackers.push(tracker);
        return tracker;
      };
      const ledger = ({ visits = 0, bytes = 0, visitCap = 1000000, byteCap = 1000000 } = {}) => {
        const l = {
          visits,
          bytes,
          peak: bytes,
          invalidRelease: false,
          hook: undefined,
          reject: undefined,
        };
        l.api = {};
        for (const key of ["consumeVisits", "retainBytes", "releaseBytes"])
          l.api[key] = (count) => {
            capability = true;
            const event = { type: key, phase, count, beforeVisits: l.visits, beforeBytes: l.bytes };
            events.push(event);
            if (key === "releaseBytes") {
              if (!Number.isSafeInteger(count) || count < 0 || count > l.bytes)
                l.invalidRelease = true;
              l.bytes -= count;
              event.accepted = true;
              return;
            }
            if (
              l.reject?.(key, count) ||
              (key === "consumeVisits" ? count > visitCap - l.visits : count > byteCap - l.bytes)
            ) {
              event.accepted = false;
              throw new Error("PDF_RASTER_LIMIT");
            }
            if (key === "consumeVisits") l.visits += count;
            else {
              l.bytes += count;
              l.peak = Math.max(l.peak, l.bytes);
            }
            event.accepted = true;
            l.hook?.(key, count);
          };
        ledgers.push(l);
        return l;
      };
      const nativeEvents = (name, method, at = phase) =>
        events.filter(
          (e) =>
            e.type === "native" &&
            e.context === name &&
            (!method || e.method === method) &&
            e.phase === at,
        );
      const chargedBeforeNative = (at, kind = "consumeVisits", method = "getTransform") => {
        const rows = events.filter((e) => e.phase === at);
        const charge = rows.findIndex((e) => e.type === kind && e.accepted);
        const call = rows.findIndex((e) => e.type === "native" && e.method === method);
        return charge >= 0 && call > charge;
      };
      const r = { fixture, checks };
      try {
        const oracle = make("oracle"),
          control = make("control");
        const originalPixels = pixels(control);
        Reflect.apply(native.translate, oracle, [7.25, 3.5]);
        const t = observe(control);
        control.translate(7.25, 3.5);
        const token = P.captureNativeTransform(control),
          target = make("control-target");
        P.replayNativeTransform(token, target, { visits: 100000 });
        t.dispose();
        r.nativePremise =
          equal(matrix(control), matrix(oracle)) &&
          equal(matrix(target), matrix(oracle)) &&
          equal(pixels(control), originalPixels) &&
          restored(control) &&
          t.stats().retainedBytes === 0;
        for (const [key, d] of descriptors)
          Object.defineProperty(proto, key, {
            ...d,
            value: function (...args) {
              events.push({ type: "native", phase, context: labels.get(this), method: key, args });
              return Reflect.apply(d.value, this, args);
            },
          });
        if (fixture === "optional-control") {
          const ctx = make("source"),
            before = pixels(ctx);
          phase = "optional";
          const tr = observe(ctx);
          ctx.translate(7.25, 3.5);
          const target = make("target"),
            token = P.captureNativeTransform(ctx);
          P.replayNativeTransform(token, target, { visits: 100000 });
          tr.dispose();
          tr.dispose();
          check("optional native exactly once", nativeEvents("source", "translate").length === 1);
          check(
            "optional exact matrix and pixels",
            equal(matrix(ctx), matrix(oracle)) &&
              equal(matrix(target), matrix(oracle)) &&
              equal(pixels(ctx), before),
          );
          check("optional cleanup", restored(ctx) && tr.stats().retainedBytes === 0);
        } else if (fixture === "lifecycle") {
          const ctx = make("source"),
            before = pixels(ctx),
            l = ledger();
          phase = "initial";
          const tr = observe(ctx, l, true);
          check("initial precharge", chargedBeforeNative(phase));
          const permanent = l.bytes;
          check("initial owned bytes", permanent > 0 && permanent === tr.stats().retainedBytes);
          phase = "translate";
          ctx.translate(7.25, 3.5);
          check("transform visit precharge", chargedBeforeNative(phase));
          check(
            "transform allocation before original native",
            chargedBeforeNative(phase, "retainBytes", "translate"),
          );
          const preSave = l.bytes;
          phase = "save";
          ctx.save();
          tr.afterNativeState("save");
          check("delegated native save once", nativeEvents("source", "save").length === 1);
          check("delegate precharge before CTM", chargedBeforeNative(phase));
          check("stack retained", l.bytes > preSave);
          phase = "restore";
          ctx.restore();
          tr.afterNativeState("restore");
          check("delegated native restore once", nativeEvents("source", "restore").length === 1);
          check("stack refund", l.bytes === preSave);
          phase = "capture";
          const token = P.captureNativeTransform(ctx);
          check("capture precharge", chargedBeforeNative(phase));
          check("token retained", l.bytes > preSave);
          const beforeReplay = l.bytes,
            beforePeak = l.peak,
            target = make("target");
          phase = "replay";
          P.replayNativeTransform(token, target, { visits: 100000 });
          check("replay visit precharge", chargedBeforeNative(phase));
          check(
            "replay reservation before target native",
            chargedBeforeNative(phase, "retainBytes", "resetTransform"),
          );
          check("replay temporary refund", l.bytes === beforeReplay && l.peak > beforePeak);
          check(
            "ledger stats and source state",
            l.bytes === tr.stats().retainedBytes &&
              l.visits === tr.stats().visits &&
              equal(matrix(ctx), matrix(target)) &&
              equal(pixels(ctx), before),
          );
          const visits = l.visits;
          phase = "dispose";
          tr.dispose();
          tr.dispose();
          check(
            "dispose zero, visits never refunded",
            l.bytes === 0 && l.visits === visits && tr.stats().retainedBytes === 0 && restored(ctx),
          );
          check(
            "disposed token revoked",
            Boolean(
              attempt(() => P.replayNativeTransform(token, target, { visits: 100000 })).error,
            ),
          );
        } else if (fixture === "shared-cap") {
          phase = "calibrate";
          const probe = ledger(),
            ctx = make("probe"),
            tr = observe(ctx, probe);
          const registrationBytes = probe.bytes;
          tr.dispose();
          const registrationVisits = probe.visits;
          check("external calibration available", registrationVisits > 0);
          if (registrationVisits > 0) {
            const priorVisits = 19,
              priorBytes = 31;
            const l = ledger({
              visits: priorVisits,
              bytes: priorBytes,
              visitCap: priorVisits + 2 * registrationVisits - 1,
            });
            phase = "first";
            const first = observe(make("first"), l);
            const firstBytes = l.bytes;
            phase = "second";
            const secondContext = make("second");
            const result = attempt(() => observe(secondContext, l));
            check(
              "two trackers share prior visits",
              result.error === "PDF_RASTER_LIMIT" &&
                l.visits <= priorVisits + 2 * registrationVisits - 1,
            );
            check(
              "failed registration returns own bytes only",
              l.bytes === firstBytes && restored(secondContext),
            );
            const consumed = l.visits;
            first.dispose();
            check(
              "other owner reservation preserved",
              l.bytes === priorBytes && l.visits === consumed && !l.invalidRelease,
            );
            const memory = ledger({
              bytes: priorBytes,
              byteCap: priorBytes + 2 * registrationBytes - 1,
            });
            phase = "memory-first";
            const memoryFirst = observe(make("memory-first"), memory);
            const memoryBefore = memory.bytes;
            phase = "memory-second";
            const memoryContext = make("memory-second");
            const memoryResult = attempt(() => observe(memoryContext, memory));
            check(
              "two trackers share prior retained bytes",
              memoryResult.error === "PDF_RASTER_LIMIT" &&
                memory.bytes === memoryBefore &&
                restored(memoryContext),
            );
            memoryFirst.dispose();
            check(
              "shared memory owner preserved",
              memory.bytes === priorBytes && !memory.invalidRelease,
            );
          }
        } else if (fixture === "visit-refusal" || fixture === "retain-refusal") {
          const rejectedKind = fixture === "visit-refusal" ? "consumeVisits" : "retainBytes";
          for (const operation of ["initial", "translate", "save", "capture", "replay"]) {
            const ctx = make(operation),
              before = pixels(ctx),
              target = make(`${operation}-target`),
              l = ledger();
            let tr, token;
            phase = `${operation}-setup`;
            if (operation !== "initial") {
              tr = observe(ctx, l, operation === "save");
              if (operation === "replay") token = P.captureNativeTransform(ctx);
            }
            const bytes = l.bytes,
              visits = l.visits;
            phase = `${operation}-refuse`;
            l.reject = (key) => key === rejectedKind;
            const result = attempt(() => {
              if (operation === "initial") tr = observe(ctx, l);
              else if (operation === "translate") ctx.translate(7.25, 3.5);
              else if (operation === "save") {
                ctx.save();
                tr.afterNativeState("save");
              } else if (operation === "capture") P.captureNativeTransform(ctx);
              else P.replayNativeTransform(token, target, { visits: 100000 });
            });
            const refused = events.filter(
              (e) => e.phase === phase && e.type === rejectedKind && e.accepted === false,
            );
            check(`${operation} refused shared charge`, refused.length === 1);
            check(`${operation} atomic bytes`, l.bytes === bytes);
            check(
              `${operation} cumulative visits`,
              rejectedKind === "consumeVisits" ? l.visits === visits : l.visits >= visits,
            );
            if (operation === "translate") {
              check(
                "refused transform forwards native once",
                !result.error &&
                  nativeEvents(operation, "translate").length === 1 &&
                  equal(matrix(ctx), matrix(oracle)),
              );
              check(
                "refused transform latched",
                Boolean(attempt(() => P.captureNativeTransform(ctx)).error),
              );
            } else check(`${operation} refuses API`, result.error === "PDF_RASTER_LIMIT");
            if (operation === "save")
              check(
                "refused delegated state native once",
                nativeEvents(operation, "save").length === 1,
              );
            if (operation === "replay")
              check(
                "refused replay target untouched",
                nativeEvents(`${operation}-target`).length === 0 &&
                  equal(matrix(target), [1, 0, 0, 1, 0, 0]),
              );
            if (rejectedKind === "consumeVisits")
              check(
                `${operation} no CTM after failed visit`,
                nativeEvents(operation, "getTransform").length === 0,
              );
            check(`${operation} source pixels preserved`, equal(pixels(ctx), before));
            if (operation !== "translate")
              check(`${operation} source CTM preserved`, equal(matrix(ctx), [1, 0, 0, 1, 0, 0]));
            tr?.dispose();
            tr?.dispose();
            check(
              `${operation} all owned reservations released`,
              l.bytes === 0 && restored(ctx) && (!tr || tr.stats().retainedBytes === 0),
            );
          }
        } else if (fixture === "initial-reentry") {
          const ctx = make("source"),
            l = ledger();
          let called = false,
            nested;
          l.hook = (key) => {
            if (key !== "consumeVisits" || called) return;
            called = true;
            phase = "nested";
            nested = attempt(() => observe(ctx));
            phase = "outer";
          };
          phase = "outer";
          const outer = attempt(() => observe(ctx, l));
          check("initial callback reached", called);
          check("same context nested registration refused", Boolean(nested?.error));
          check(
            "nested registration no native work",
            nativeEvents("source", undefined, "nested").length === 0,
          );
          outer.value?.dispose();
          nested?.value?.dispose();
          check("initial reentry cleanup", l.bytes === 0 && restored(ctx));
          for (const at of ["consumeVisits", "retainBytes"]) {
            const source = make(`reenter-${at}`),
              shared = ledger();
            phase = `${at}-setup`;
            const tracker = observe(source, shared);
            let entered = false,
              inside;
            shared.hook = (key) => {
              if (key !== at || entered) return;
              entered = true;
              phase = `${at}-nested`;
              inside = attempt(() => P.captureNativeTransform(source));
              phase = `${at}-outer`;
            };
            phase = `${at}-outer`;
            attempt(() => P.captureNativeTransform(source));
            check(`${at} same tracker capture reentry refused`, entered && Boolean(inside?.error));
            check(
              `${at} nested capture no native work`,
              nativeEvents(`reenter-${at}`, undefined, `${at}-nested`).length === 0,
            );
            tracker.dispose();
            check(`${at} reentry releases reservations`, shared.bytes === 0 && restored(source));
          }
        } else if (fixture === "callback-dispose") {
          for (const at of ["consumeVisits", "retainBytes"]) {
            const ctx = make(at),
              l = ledger();
            phase = `${at}-setup`;
            const tr = observe(ctx, l),
              token = P.captureNativeTransform(ctx),
              target = make(`${at}-target`);
            let called = false;
            l.hook = (key) => {
              if (key === at && !called) {
                called = true;
                tr.dispose();
              }
            };
            phase = `${at}-dispose`;
            const result = attempt(() =>
              P.replayNativeTransform(token, target, { visits: 100000 }),
            );
            check(`${at} dispose callback reached`, called);
            check(
              `${at} replay stops after dispose`,
              Boolean(result.error) && nativeEvents(`${at}-target`).length === 0,
            );
            tr.dispose();
            check(
              `${at} in-flight bytes released once`,
              l.bytes === 0 && !l.invalidRelease && tr.stats().retainedBytes === 0 && restored(ctx),
            );
            check(
              `${at} token revoked`,
              Boolean(
                attempt(() => P.replayNativeTransform(token, target, { visits: 100000 })).error,
              ),
            );
          }
        } else if (fixture === "snapshot") {
          const ctx = make("source"),
            l = ledger();
          phase = "snapshot";
          const tr = observe(ctx, l);
          let replacementCalls = 0;
          for (const key of Object.keys(l.api))
            l.api[key] = () => {
              replacementCalls++;
            };
          ctx.translate(7.25, 3.5);
          tr.dispose();
          check("function references snapshotted", replacementCalls === 0 && l.bytes === 0);
          for (const key of ["consumeVisits", "retainBytes", "releaseBytes"]) {
            const bad = ledger(),
              ctx = make(`accessor-${key}`);
            let getters = 0;
            Object.defineProperty(bad.api, key, {
              configurable: true,
              get() {
                getters++;
                return () => {};
              },
            });
            const result = attempt(() => observe(ctx, bad));
            result.value?.dispose();
            check(
              `${key} accessor refused without invoking`,
              getters === 0 && Boolean(result.error) && restored(ctx),
            );
          }
        }
      } catch (error) {
        r.error = String(error?.message ?? error);
      } finally {
        phase = "cleanup";
        for (const tr of trackers) {
          try {
            tr.dispose();
          } catch (error) {
            r.cleanupError = String(error);
          }
        }
        for (const [key, d] of descriptors) Object.defineProperty(proto, key, d);
        for (const c of canvases) c.width = c.height = 0;
        r.released = canvases.every((c) => c.width === 0 && c.height === 0);
      }
      r.capability = capability;
      r.events = events;
      r.invalidRelease = ledgers.some((l) => l.invalidRelease);
      return r;
    }, fixture);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    return report;
  } finally {
    await page.close();
  }
}
for (const fixture of [
  "optional-control",
  "lifecycle",
  "shared-cap",
  "visit-refusal",
  "retain-refusal",
  "initial-reentry",
  "callback-dispose",
  "snapshot",
])
  test(`native transform shared accounting: ${fixture}`, async () => {
    const r = await run(fixture);
    console.log("PUBLIC_TRANSFORM_SHARED_ACCOUNTING=" + JSON.stringify(r));
    assert.equal(r.nativePremise, true, "FIXTURE NATIVE PREMISE FAILED before accounting test");
    if (fixture !== "optional-control")
      assert.equal(
        r.capability,
        true,
        "CAPABILITY RED: shared accounting callbacks were never invoked",
      );
    assert.equal(r.error, undefined, "unexpected fixture/API error");
    assert.equal(r.cleanupError, undefined);
    assert.equal(r.released, true);
    assert.equal(r.invalidRelease, false);
    assert.ok(r.checks.length > 0);
    assert.deepEqual(
      r.checks.filter((row) => !row.pass),
      [],
      "shared accounting contract failed",
    );
  });
