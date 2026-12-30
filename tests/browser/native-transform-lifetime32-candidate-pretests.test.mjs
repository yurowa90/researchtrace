// Candidate lifetime32M and caller-requested16M boundary faults, not measured CPU work.
// Original source wrapper forwards native exactly once after precharge failure;
// subsequent authenticated capture must refuse. No native forwarding is suppressed.
// Original private visit is exposed only for explicit numeric boundary faults.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import ts from "typescript";
import { mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
for (const lifetimeLimit of [32_000_000, 16_000_000])
  test(`native lifetime candidate caller limit ${lifetimeLimit} exact and next1 preserve debt`, async () => {
    const cache = await mkdtemp(resolve(tmpdir(), "p8-native-lifetime32-"));
    let server, browser;
    try {
      server = await createServer({
        configFile: false,
        root,
        cacheDir: cache,
        optimizeDeps: { noDiscovery: true },
        logLevel: "silent",
        server: { host: "127.0.0.1", port: 0 },
        plugins: [
          {
            name: "readonly-original-native-visit",
            enforce: "pre",
            transform(source, id) {
              if (
                !id.split("?")[0].endsWith("/lib/trace/record-extract/native-transform-recipe.ts")
              )
                return;
              const anchor = "  return Object.freeze({\n    stats() {";
              assert.equal(source.split(anchor).length, 2);
              const nativeCall = "      Reflect.apply(method, target, args);";
              assert.equal(
                source.split(nativeCall).length,
                2,
                "unique original replay native call",
              );
              source = source.replace(
                nativeCall,
                "      globalThis.__NATIVE_REPLAY_COMMAND__?.();\n" + nativeCall,
              );
              return {
                code: source.replace(
                  anchor,
                  "  globalThis.__NATIVE_RESOURCE_TRACKER__?.(t);\n" + anchor,
                ),
                map: null,
              };
            },
          },
        ],
      });
      await server.listen();
      const origin = server.resolvedUrls.local[0];
      browser = await chromium.launch({ headless: true });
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
            body: "<!doctype html><title>Native resource policy</title>",
          });
        return route.continue();
      });
      await page.goto(origin);
      const r = await page.evaluate(async (lifetimeLimit) => {
        const P = await import("/lib/trace/record-extract/native-transform-recipe.ts");
        const canvases = [];
        const make = () => {
          const c = document.createElement("canvas");
          canvases.push(c);
          c.width = 32;
          c.height = 24;
          return c.getContext("2d");
        };
        const attempt = (fn) => {
          try {
            return { value: fn() };
          } catch (e) {
            return { error: e.message };
          }
        };
        const opts = (context, visits, accounting) => ({
          context,
          limits: { nodes: 1000, depth: 100, bytes: 2 ** 20, visits },
          ...(accounting ? { accounting } : {}),
        });
        const control = make(),
          a = P.observeNativeTransforms(opts(control, 8_000_000));
        control.translate(1, 2);
        const cm = control.getTransform();
        const controlOK =
          JSON.stringify([cm.a, cm.b, cm.c, cm.d, cm.e, cm.f]) ===
            JSON.stringify([1, 0, 0, 1, 1, 2]) && a.stats().visits > 0;
        a.dispose();
        const context = make(),
          original = context.translate;
        const nativeGetTransform = CanvasRenderingContext2D.prototype.getTransform;
        const matrix = (target = context) => {
          const m = Reflect.apply(nativeGetTransform, target, []);
          return [m.a, m.b, m.c, m.d, m.e, m.f];
        };
        let privateTracker,
          sharedDebt = 0,
          held = 0;
        globalThis.__NATIVE_RESOURCE_TRACKER__ = (t) => {
          privateTracker = t;
        };
        const accounting = {
          consumeVisits(n) {
            sharedDebt += n;
          },
          retainBytes(n) {
            held += n;
          },
          releaseBytes(n) {
            held -= n;
          },
        };
        const created = attempt(() =>
          P.observeNativeTransforms(opts(context, lifetimeLimit, accounting)),
        );
        const report = { controlOK, created: !created.error, createError: created.error };
        if (created.value) {
          const tracker = created.value;
          try {
            context.translate(2, 3);
            const before = tracker.stats().visits;
            Reflect.apply(privateTracker.visit, privateTracker, [lifetimeLimit - before]);
            report.atExact = tracker.stats().visits;
            report.debtAtExact = sharedDebt;
            report.nextError = attempt(() =>
              Reflect.apply(privateTracker.visit, privateTracker, [1]),
            ).error;
            report.afterNext = tracker.stats().visits;
            report.debtAfterNext = sharedDebt;
            report.matrixBeforeNative = matrix();
            report.heldBeforeNative = held;
            const forwarded = attempt(() => context.translate(1, 0));
            report.nativeError = forwarded.error;
            report.nativeReturnedUndefined =
              Object.hasOwn(forwarded, "value") && forwarded.value === undefined;
            report.matrixAfterNative = matrix();
            report.visitsAfterNative = tracker.stats().visits;
            report.debtAfterNative = sharedDebt;
            report.heldAfterNative = held;
            const captured = attempt(() => P.captureNativeTransform(context));
            report.captureError = captured.error;
            report.captureReturned = Object.hasOwn(captured, "value");
            report.visitsAfterCapture = tracker.stats().visits;
            report.debtAfterCapture = sharedDebt;
            report.heldAfterCapture = held;
          } finally {
            tracker.dispose();
          }
        }
        report.heldAfter = held;
        report.restored = context.translate === original && !Object.hasOwn(context, "translate");
        const high = make();
        report.constructorHighError = attempt(() =>
          P.observeNativeTransforms(opts(high, 32_000_001)),
        ).error;
        const replaySource = make(),
          replayTracker = P.observeNativeTransforms(opts(replaySource, 8_000_000));
        try {
          replaySource.translate(1, 1);
          const token = P.captureNativeTransform(replaySource);
          const target = make();
          P.replayNativeTransform(token, target, { visits: 8_000_000 });
          report.replayPremise = matrix(target);
          const before = matrix(target);
          report.replayHighError = attempt(() =>
            P.replayNativeTransform(token, target, { visits: 8_000_001 }),
          ).error;
          report.replayHighUnchanged = JSON.stringify(matrix(target)) === JSON.stringify(before);
        } finally {
          replayTracker.dispose();
        }
        if (created.value) {
          const sharedSource = make(),
            sharedTarget = make(),
            sharedCap = 100000;
          const sharedOriginal = sharedSource.translate;
          let limitedDebt = 0,
            limitedHeld = 0,
            targetCalls = 0,
            rejectedAmount;
          const limitedAccounting = {
            consumeVisits(n) {
              if (n > sharedCap - limitedDebt) {
                rejectedAmount = n;
                throw Error("PDF_RASTER_LIMIT");
              }
              limitedDebt += n;
            },
            retainBytes(n) {
              limitedHeld += n;
            },
            releaseBytes(n) {
              limitedHeld -= n;
            },
          };
          let sharedTracker;
          try {
            sharedTracker = P.observeNativeTransforms(
              opts(sharedSource, lifetimeLimit, limitedAccounting),
            );
            const originalPrivate = privateTracker;
            sharedSource.translate(4, 5);
            const token = P.captureNativeTransform(sharedSource);
            globalThis.__NATIVE_REPLAY_COMMAND__ = () => {
              targetCalls++;
            };
            P.replayNativeTransform(token, sharedTarget, { visits: 8_000_000 });
            report.sharedReplayPremise = matrix(sharedTarget);
            report.sharedReplayControlCalls = targetCalls;
            Reflect.apply(originalPrivate.visit, originalPrivate, [sharedCap - limitedDebt]);
            const before = sharedTracker.stats().visits,
              beforeMatrix = matrix(sharedTarget);
            targetCalls = 0;
            report.sharedLocalRemaining = lifetimeLimit - before;
            report.sharedRefusal = attempt(() =>
              P.replayNativeTransform(token, sharedTarget, { visits: 8_000_000 }),
            ).error;
            report.sharedRejectedAmount = rejectedAmount;
            report.sharedDebtAfter = limitedDebt;
            report.sharedVisitsBefore = before;
            report.sharedVisitsAfter = sharedTracker.stats().visits;
            report.sharedTargetCalls = targetCalls;
            report.sharedTargetUnchanged =
              JSON.stringify(matrix(sharedTarget)) === JSON.stringify(beforeMatrix);
          } finally {
            sharedTracker?.dispose();
          }
          report.sharedHeldAfter = limitedHeld;
          report.sharedRestored =
            sharedSource.translate === sharedOriginal && !Object.hasOwn(sharedSource, "translate");
        }
        delete globalThis.__NATIVE_REPLAY_COMMAND__;
        delete globalThis.__NATIVE_RESOURCE_TRACKER__;
        for (const c of canvases) c.width = c.height = 0;
        report.canvasesReleased = canvases.every((c) => c.width === 0 && c.height === 0);
        return report;
      }, lifetimeLimit);
      assert.equal(external, 0);
      assert.equal(r.controlOK, true);
      assert.equal(r.created, true, r.createError);
      assert.equal(r.atExact, lifetimeLimit);
      assert.equal(r.afterNext, lifetimeLimit);
      assert.equal(r.debtAtExact, lifetimeLimit);
      assert.equal(r.debtAfterNext, r.debtAtExact);
      assert.equal(r.nextError, "PDF_RASTER_LIMIT");
      // The original wrapper forwards the finite translate even after a failed
      // precharge. Token capture must refuse; this is not a latch-identity proof.
      assert.equal(r.nativeError, undefined);
      assert.equal(r.nativeReturnedUndefined, true);
      assert.deepEqual(r.matrixBeforeNative, [1, 0, 0, 1, 2, 3]);
      assert.deepEqual(r.matrixAfterNative, [1, 0, 0, 1, 3, 3]);
      assert.equal(r.visitsAfterNative, lifetimeLimit);
      assert.equal(r.debtAfterNative, r.debtAtExact);
      assert.equal(r.heldAfterNative, r.heldBeforeNative);
      assert.equal(r.captureError, "PDF_RASTER_LIMIT");
      assert.equal(r.captureReturned, false);
      assert.equal(r.visitsAfterCapture, lifetimeLimit);
      assert.equal(r.debtAfterCapture, r.debtAtExact);
      assert.equal(r.heldAfterCapture, r.heldBeforeNative);
      assert.equal(r.constructorHighError, "PDF_NATIVE_TRANSFORM_NOT_VERIFIED");
      assert.equal(r.replayHighError, "PDF_NATIVE_TRANSFORM_NOT_VERIFIED");
      assert.deepEqual(r.replayPremise, [1, 0, 0, 1, 1, 1]);
      assert.equal(r.replayHighUnchanged, true);
      assert.equal(r.canvasesReleased, true);
      assert.deepEqual(r.sharedReplayPremise, [1, 0, 0, 1, 4, 5]);
      assert.ok(r.sharedReplayControlCalls > 0, "original replay native path reached before fault");
      assert.ok(r.sharedRejectedAmount > 0 && r.sharedRejectedAmount < r.sharedLocalRemaining);
      assert.equal(r.sharedRefusal, "PDF_RASTER_LIMIT");
      assert.equal(r.sharedDebtAfter, 100000);
      assert.equal(r.sharedVisitsBefore, 100000);
      assert.equal(r.sharedVisitsAfter, r.sharedVisitsBefore);
      assert.equal(r.sharedTargetCalls, 0);
      assert.equal(r.sharedTargetUnchanged, true);
      assert.equal(r.sharedHeldAfter, 0);
      assert.equal(r.sharedRestored, true);
      assert.equal(r.heldAfter, 0);
      assert.equal(r.restored, true);
    } finally {
      await browser?.close();
      await server?.close();
      await rm(cache, { recursive: true, force: true });
    }
  });

test("candidate source wiring raises only native lifetime admission/request and retains other ceilings", () => {
  const load = (name) =>
    ts.createSourceFile(
      name,
      readFileSync(new URL(`../../lib/trace/record-extract/${name}`, import.meta.url), "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
  const native = load("native-transform-recipe.ts"),
    bridge = load("two-pass-pixel-bridge.ts");
  function find(tree, predicate) {
    const out = [];
    function visit(n) {
      if (predicate(n)) out.push(n);
      ts.forEachChild(n, visit);
    }
    visit(tree);
    return out;
  }
  function declaration(tree, name) {
    const rows = find(
      tree,
      (n) => ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name,
    );
    assert.equal(rows.length, 1, `unique ${name}`);
    return rows[0].initializer;
  }
  function number(n) {
    assert.ok(ts.isNumericLiteral(n));
    return Number(n.getText().replaceAll("_", ""));
  }
  function integerCap(name) {
    const n = declaration(native, name);
    assert.ok(ts.isCallExpression(n));
    assert.equal(n.expression.getText(native), "integer");
    return n.arguments[n.arguments.length - 1];
  }
  assert.equal(
    number(integerCap("visitLimit")),
    32_000_000,
    "LIFETIME32_SOURCE_RED: original constructor ceiling",
  );
  assert.equal(number(integerCap("ceiling")), 8_000_000, "single replay ceiling unchanged");
  assert.equal(number(integerCap("nodeLimit")), 8_000_000);
  assert.equal(number(integerCap("depthLimit")), 8_000_000);
  assert.equal(integerCap("byteLimit").getText(native), "128 * 2 ** 20");
  const lifetimes = find(
    bridge,
    (n) => ts.isPropertyAssignment(n) && n.name.getText(bridge) === "nativeTransformLifetime",
  );
  assert.equal(lifetimes.length, 1, "one actual observer lifetime request");
  function prop(obj, key) {
    assert.ok(ts.isObjectLiteralExpression(obj));
    const rows = obj.properties.filter((p) => p.name?.getText(bridge) === key);
    assert.equal(rows.length, 1, key);
    return rows[0].initializer;
  }
  const limits = prop(lifetimes[0].initializer, "limits");
  assert.equal(number(prop(limits, "visits")), 32_000_000, "actual bridge constructor request");
  assert.equal(number(prop(limits, "nodes")), 8_000_000);
  assert.equal(number(prop(limits, "depth")), 8_000_000);
  assert.equal(prop(limits, "bytes").getText(bridge), "Math.min(maxPeak, 128 * 2 ** 20)");
  assert.equal(number(declaration(bridge, "COMPOSITION_VISIT_LIMIT")), 32_000_000);
  assert.equal(number(declaration(bridge, "COMPOSITION_CALL_VISIT_LIMIT")), 8_000_000);
  for (const [name, expression] of [
    ["READ_LIMIT", "768 * 2 ** 20"],
    ["LOCAL_READ_LIMIT", "512 * 2 ** 20"],
    ["PEAK_LIMIT", "128 * 2 ** 20"],
  ])
    assert.equal(declaration(bridge, name).getText(bridge), expression);
});
