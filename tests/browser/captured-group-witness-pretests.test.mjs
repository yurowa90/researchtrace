// Public native group-witness observations only. No PDF source/font/reader authority.
// A matching witness is unknown, never proof of zero contribution elsewhere.
// Entire canvas replays preserve phase; only the helper read region may be reduced.
// Fixed groups, entire final page; chief owns browser execution.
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
  cache = await mkdtemp(resolve(root, "work/group-witness-pretests-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    server: { host: "127.0.0.1", port: 0 },
    logLevel: "error",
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

async function observe(mode) {
  const page = await browser.newPage(),
    external = [],
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(origin).origin) {
      external.push(url.origin);
      return route.abort();
    }
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Public group witness oracle</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const out = await page.evaluate(async (mode) => {
      const W = 96,
        H = 64,
        pageBytes = W * H * 4;
      const proto = CanvasRenderingContext2D.prototype;
      const native = Object.fromEntries(
        [
          "fillText",
          "strokeText",
          "fillRect",
          "clearRect",
          "getImageData",
          "setTransform",
          "save",
          "restore",
          "putImageData",
          "getTransform",
          "getLineDash",
        ].map((k) => [k, proto[k]]),
      );
      const canvases = [];
      const make = () => {
        const canvas = document.createElement("canvas");
        canvas.width = W;
        canvas.height = H;
        canvases.push(canvas);
        const c = canvas.getContext("2d", { willReadFrequently: true });
        if (!c) throw Error("NATIVE_PREREQUISITE_NO_CONTEXT");
        return c;
      };
      const white = (c, transparent = false) => {
        Reflect.apply(native.setTransform, c, [1, 0, 0, 1, 0, 0]);
        c.globalAlpha = 1;
        c.globalCompositeOperation = "source-over";
        Reflect.apply(native.clearRect, c, [0, 0, W, H]);
        if (!transparent) {
          c.fillStyle = "#ffffff";
          Reflect.apply(native.fillRect, c, [0, 0, W, H]);
        }
      };
      const frame = (c) =>
        new Uint8ClampedArray(Reflect.apply(native.getImageData, c, [0, 0, W, H]).data);
      const diff = (a, b) => {
        let n = 0;
        for (let i = 0; i < a.length; i += 4)
          if ([0, 1, 2, 3].some((k) => a[i + k] !== b[i + k])) n++;
        return n;
      };
      const pixelEqual = (a, b, p) => [0, 1, 2, 3].every((k) => a[4 * p + k] === b[4 * p + k]);
      const differentPixels = (a, b) => {
        const out = [];
        for (let p = 0; p < W * H; p++) if (!pixelEqual(a, b, p)) out.push(p);
        return out;
      };
      const glyph = (x, alpha = 1, method = "fillText", text = "H") => ({
        method,
        args: [text, x, 38],
        alpha,
        color: "#121212",
      });
      const erase = { method: "fillRect", args: [0, 0, W, H], alpha: 1, color: "#ffffff" };
      const state = (c, p) => {
        Reflect.apply(native.setTransform, c, [1, 0, 0, 1, 0, 0]);
        c.globalAlpha = p.alpha;
        c.globalCompositeOperation = "source-over";
        c.filter = "none";
        c.shadowColor = "rgba(0, 0, 0, 0)";
        c.shadowBlur = 0;
        c.shadowOffsetX = 0;
        c.shadowOffsetY = 0;
        c.font = p.font ?? "24px serif";
        c.textAlign = "left";
        c.textBaseline = "alphabetic";
        c.fillStyle = p.color;
        c.strokeStyle = p.color;
        c.lineWidth = p.lineWidth ?? 0.5;
      };
      const draw = (c, p) => {
        state(c, p);
        Reflect.apply(native[p.method], c, p.args);
      };
      const scratch = make();
      const render = (paints, omit = [], transparent = false) => {
        white(scratch, transparent);
        const excluded = new Set(omit);
        paints.forEach((p, i) => {
          if (!excluded.has(i)) draw(scratch, p);
        });
        return frame(scratch);
      };
      const snapshot = (c) => ({
        width: c.canvas.width,
        height: c.canvas.height,
        transform: [...Reflect.apply(native.getTransform, c, []).toFloat64Array()],
        dash: [...Reflect.apply(native.getLineDash, c, [])],
        properties: Object.fromEntries(
          [
            "globalAlpha",
            "globalCompositeOperation",
            "filter",
            "shadowColor",
            "shadowBlur",
            "shadowOffsetX",
            "shadowOffsetY",
            "fillStyle",
            "strokeStyle",
            "lineWidth",
            "lineCap",
            "lineJoin",
            "miterLimit",
            "lineDashOffset",
            "font",
            "fontKerning",
            "fontStretch",
            "fontVariantCaps",
            "letterSpacing",
            "wordSpacing",
            "textAlign",
            "textBaseline",
            "direction",
            "textRendering",
            "imageSmoothingEnabled",
            "imageSmoothingQuality",
          ].map((key) => [key, c[key]]),
        ),
      });
      // Test-owned reversible native probe, outside the helper draw counter.
      // putImageData restores pixels independently of the current clip.
      const clipEvidence = (c) => {
        const before = frame(c),
          stateBefore = snapshot(c);
        Reflect.apply(native.save, c, []);
        let probe;
        try {
          Reflect.apply(native.setTransform, c, [1, 0, 0, 1, 0, 0]);
          c.globalAlpha = 1;
          c.globalCompositeOperation = "source-over";
          c.filter = "none";
          c.shadowColor = "rgba(0, 0, 0, 0)";
          c.fillStyle = "#ff00ff";
          Reflect.apply(native.fillRect, c, [0, 0, W, H]);
          probe = frame(c);
        } finally {
          Reflect.apply(native.restore, c, []);
          Reflect.apply(native.putImageData, c, [new ImageData(before, W, H), 0, 0]);
        }
        if (
          diff(before, frame(c)) !== 0 ||
          JSON.stringify(stateBefore) !== JSON.stringify(snapshot(c))
        )
          throw Error("NATIVE_CLIP_PROBE_RESTORE_FAILED");
        return probe;
      };
      let observation, lease, actual, finalFrame, finalState, finalClip;
      const drawDescriptors = new Map();
      const result = { mode, W, H, pageBytes };
      try {
        let paints, groups;
        if (mode === "partial-quantization") {
          // Bounded native search, not an assumed browser/font raster result.
          // Both overlapping masks must be strictly translucent: opaque coverage
          // cannot masquerade as the quantization counterexample.
          let found;
          outer: for (const a of [0.03, 0.08, 0.2, 0.5])
            for (const b of [0.25, 0.5, 0.75])
              for (const dx of [0.125, 0.25, 0.5, 1, 3, 6, 10]) {
                const candidate = [glyph(10, a), glyph(10 + dx, b)];
                const A = render([candidate[0]]),
                  B = render([candidate[1]]),
                  F = render(candidate);
                const ma = render([candidate[0]], [], true),
                  mb = render([candidate[1]], [], true);
                let shared = 0,
                  equalAtShared = 0,
                  opaqueShared = 0,
                  privateA = 0,
                  privateB = 0;
                for (let i = 0; i < F.length; i += 4) {
                  const aa = ma[i + 3],
                    ab = mb[i + 3];
                  if (aa > 0 && ab > 0) {
                    shared++;
                    if (aa === 255 || ab === 255) opaqueShared++;
                    if (
                      [0, 1, 2, 3].every((k) => F[i + k] === A[i + k]) ||
                      [0, 1, 2, 3].every((k) => F[i + k] === B[i + k])
                    )
                      equalAtShared++;
                  } else if (aa > 0) privateA++;
                  else if (ab > 0) privateB++;
                }
                if (
                  shared &&
                  equalAtShared &&
                  !opaqueShared &&
                  privateA &&
                  privateB &&
                  diff(F, A) &&
                  diff(F, B)
                ) {
                  found = { a, b, dx, shared, equalAtShared, opaqueShared, privateA, privateB };
                  paints = candidate;
                  break outer;
                }
              }
          result.quantization = found ?? null;
          if (!found) return result;
          groups = [
            { groupId: 0, paintIds: [0] },
            { groupId: 1, paintIds: [1] },
          ];
        } else if (mode === "positive-multi-paint") {
          // Earlier serif24/alpha.7 full-vs-partial count premise failed on chief's
          // browser. This is a NEW bounded actual raster search, not a fallback PASS.
          let found;
          outerMulti: for (const font of [
            "bold 48px serif",
            "bold 64px serif",
            "bold 48px sans-serif",
            "bold 64px sans-serif",
          ])
            for (const lineWidth of [0.25, 0.5, 1, 2]) {
              const candidate = ["fillText", "strokeText"].map((method) => ({
                ...glyph(8, 1, method),
                args: ["H", 8, 54],
                font,
                lineWidth,
              }));
              const full = render(candidate),
                empty = render([]),
                onlyFill = render(candidate, [1]),
                onlyStroke = render(candidate, [0]);
              const changed = differentPixels(full, empty);
              const a = changed.find((p) => pixelEqual(full, onlyFill, p));
              const b = changed.find((p) => p !== a && pixelEqual(full, onlyStroke, p));
              if (
                a !== undefined &&
                b !== undefined &&
                diff(full, onlyFill) > 0 &&
                diff(full, onlyStroke) > 0
              ) {
                const witnesses = [a, b].sort((x, y) => x - y);
                found = {
                  font,
                  lineWidth,
                  witnesses,
                  whole: witnesses.filter((p) => !pixelEqual(full, empty, p)).length,
                  partial: [onlyFill, onlyStroke].map(
                    (f) => witnesses.filter((p) => !pixelEqual(full, f, p)).length,
                  ),
                  fillChanges: diff(onlyFill, empty),
                  strokeChanges: diff(full, onlyFill),
                };
                paints = candidate;
                groups = [{ groupId: 0, paintIds: [0, 1], witnessPixels: witnesses }];
                break outerMulti;
              }
            }
          result.multiPaintSearch = found ?? null;
          if (!found) return result;
        } else if (
          mode === "unknown-outside-witness" ||
          mode === "control-mismatch-outside-witness"
        ) {
          paints = [glyph(10, 0.7)];
          groups = [{ groupId: 0, paintIds: [0], witnessPixels: [0] }];
        } else if (mode === "fully-covered") {
          paints = [glyph(10, 0.7), glyph(10, 0.7, "strokeText"), erase];
          groups = [{ groupId: 0, paintIds: [0, 1] }];
          result.beforeCoverDifferentPixels = diff(render(paints.slice(0, 2)), render([]));
        } else if (mode === "later-C-removes-contribution") {
          paints = [
            glyph(10, 0.7),
            glyph(10, 0.7, "strokeText"),
            glyph(60, 0.8),
            { ...erase, args: [0, 0, 45, H] },
          ];
          groups = [
            { groupId: 0, paintIds: [0, 1] },
            { groupId: 1, paintIds: [2] },
          ];
          const AB = render(paints.slice(0, 3));
          result.beforeC = groups.map((g) => diff(AB, render(paints.slice(0, 3), g.paintIds)));
        } else {
          // Repeated actual source-over glyphs can reach an 8-bit fixed point.
          // A later duplicate then has no final effect while a separate glyph in
          // the same request remains visible. Aggregated request difference must
          // never certify that redundant individual glyph.
          const p = glyph(10);
          white(scratch);
          let previous = frame(scratch),
            warmups = 0;
          for (let n = 1; n <= 512; n++) {
            draw(scratch, p);
            const next = frame(scratch);
            if (diff(previous, next) === 0) {
              warmups = n;
              break;
            }
            previous = next;
          }
          result.fixedPointWarmups = warmups;
          if (!warmups) return result;
          paints = Array.from({ length: warmups + 1 }, () => ({ ...p, args: [...p.args] }));
          paints.push(glyph(60, 0.8, "fillText", "B"));
          groups = [
            { groupId: 0, paintIds: [warmups] },
            { groupId: 1, paintIds: [warmups + 1] },
          ];
        }
        const empty = render([]),
          F = render(paints);
        const contributions = groups.map((g) => ({
          groupId: g.groupId,
          differentPixels: diff(F, render(paints, g.paintIds)),
        }));
        groups = groups.map((g) => {
          if (g.witnessPixels) return g;
          const omitted = render(paints, g.paintIds);
          const differing = differentPixels(F, omitted);
          // For a zero final delta, choose a real native target ink pixel; this
          // selection is an independent test oracle, not a source authority.
          const isolated = render(paints.filter((_, i) => g.paintIds.includes(i)));
          const target = differentPixels(isolated, empty);
          return { ...g, witnessPixels: [differing[0] ?? target[0] ?? 0] };
        });
        const expectedGroups = groups.map((g) => {
          const omitted = render(paints, g.paintIds);
          const differentWitnessPixels = g.witnessPixels.filter(
            (p) => !pixelEqual(F, omitted, p),
          ).length;
          return {
            groupId: g.groupId,
            status: differentWitnessPixels > 0 ? "witnessed" : "unknown",
            differentWitnessPixels,
            checkedWitnessPixels: g.witnessPixels.length,
            outsideWitness: "unknown",
          };
        });
        result.expectedGroups = expectedGroups;
        if (mode === "control-mismatch-outside-witness") {
          // Independent native oracle: keep fixed witness 0 unchanged, alter only
          // pixel 1 using an actual native paint absent from the capture manifest.
          render(paints);
          const pixel = 1,
            rgba = [255 - F[4 * pixel], 255 - F[4 * pixel + 1], 255 - F[4 * pixel + 2], 255];
          Reflect.apply(native.putImageData, scratch, [
            new ImageData(new Uint8ClampedArray(rgba), 1, 1),
            pixel,
            0,
          ]);
          const altered = frame(scratch);
          result.controlMismatch = {
            pixel,
            rgba,
            wholeDifferentPixels: diff(F, altered),
            witnessesUnchanged: groups.every((g) =>
              g.witnessPixels.every((p) => pixelEqual(F, altered, p)),
            ),
          };
        }
        result.oracle = {
          white: empty.every((v) => v === 255),
          opaque: F.every((v, i) => i % 4 !== 3 || v === 255),
          visiblePixels: diff(F, empty),
          contributions,
          groupDifference: diff(
            F,
            render(
              paints,
              groups.flatMap((g) => g.paintIds),
            ),
          ),
          repeatedControlEqual: diff(F, render(paints)) === 0,
        };
        result.groups = groups;
        result.paintCount = paints.length;
        // Install forwarding wrappers before module/owner intrinsic capture. Only
        // the actual context is counted; scratch native calls retain their behavior.
        actual = make();
        white(actual);
        result.actualInitialWhite = frame(actual).every((v) => v === 255);
        const actualCalls = [];
        for (const method of [
          "fill",
          "stroke",
          "fillText",
          "strokeText",
          "fillRect",
          "strokeRect",
          "clearRect",
          "drawImage",
          "putImageData",
        ]) {
          const descriptor = Object.getOwnPropertyDescriptor(proto, method);
          drawDescriptors.set(method, descriptor);
          Object.defineProperty(proto, method, {
            ...descriptor,
            value: function (...args) {
              const call = this === actual ? { method, args: [...args], completed: false } : null;
              if (call) actualCalls.push(call);
              const value = Reflect.apply(descriptor.value, this, args);
              if (call) call.completed = true;
              return value;
            },
          });
        }
        result.expectedCalls = paints.map((p) => ({
          method: p.method,
          args: p.args,
          completed: true,
        }));
        // Native oracle completes before discovering the proposed API.
        const P = await import("/lib/trace/record-extract/page-support.ts");
        result.capability = typeof P.beginCapturedGroupWitnessObservation === "function";
        if (!result.capability) return result;
        const owner = P.createPageSupportOwner(document);
        lease = P.createPageCapture({ owner, width: W, height: H });
        const limits = {
          readBytes: 32 * 1024 * 1024,
          peakBytes: 64 * 1024 * 1024,
          visits: 8_000_000,
        };
        observation = P.beginCapturedGroupWitnessObservation({
          owner,
          context: actual,
          paintIds: paints.map((_, i) => i),
          groups,
          limits,
        });
        for (let id = 0; id < paints.length; id++) {
          const p = paints[id];
          state(actual, p);
          const { paint } = lease.captureFrom({ id, method: p.method, args: p.args }, actual);
          observation.append(paint);
          Reflect.apply(proto[p.method], actual, p.args);
        }
        result.actualControlEqual = diff(frame(actual), F) === 0;
        finalFrame = F;
        if (mode === "control-mismatch-outside-witness") {
          const { pixel, rgba } = result.controlMismatch;
          const args = [new ImageData(new Uint8ClampedArray(rgba), 1, 1), pixel, 0];
          Reflect.apply(proto.putImageData, actual, args);
          result.expectedCalls.push({ method: "putImageData", args, completed: true });
          finalFrame = frame(actual);
          result.actualMismatch = {
            wholeDifferentPixels: diff(F, finalFrame),
            witnessesUnchanged: groups.every((g) =>
              g.witnessPixels.every((p) => pixelEqual(F, finalFrame, p)),
            ),
          };
        }
        finalState = snapshot(actual);
        finalClip = clipEvidence(actual);
        let receipt;
        if (mode === "control-mismatch-outside-witness") {
          result.receiptIssued = false;
          try {
            receipt = observation.finish();
            result.receiptIssued = true;
          } catch (error) {
            result.finishError = String(error?.message ?? error);
          }
        } else receipt = observation.finish();
        result.actualControlEqualAfterFinish = diff(frame(actual), finalFrame) === 0;
        result.stateEqualAfterFinish =
          JSON.stringify(snapshot(actual)) === JSON.stringify(finalState);
        result.clipEqualAfterFinish = diff(clipEvidence(actual), finalClip) === 0;
        result.actualCalls = actualCalls;
        if (receipt) {
          result.summary = {
            fullRGBAEqual: receipt.fullRGBAEqual,
            groups: receipt.groups.map((r) => ({
              groupId: r.groupId,
              status: r.status,
              differentWitnessPixels: r.differentWitnessPixels,
              checkedWitnessPixels: r.checkedWitnessPixels,
              outsideWitness: r.outsideWitness,
            })),
          };
          result.noAuthority = ![
            "verified",
            "survives",
            "reader",
            "source",
            "beforeRGBA",
            "afterRGBA",
          ].some((k) => k in receipt);
          result.readonly =
            Object.isFrozen(receipt) &&
            Object.isFrozen(receipt.groups) &&
            receipt.groups.every(Object.isFrozen);
        }
        if (mode !== "control-mismatch-outside-witness") result.stats = observation.stats();
      } catch (error) {
        result.error = String(error?.message ?? error);
      } finally {
        try {
          observation?.dispose();
          if (observation) {
            result.disposedStats = observation.stats();
            // Before lease disposal, hook restoration or test canvas release.
            result.borrowedSizeAfterDispose = [actual.canvas.width, actual.canvas.height];
            result.actualEqualAfterDispose = !!finalFrame && diff(frame(actual), finalFrame) === 0;
            result.stateEqualAfterDispose =
              !!finalState && JSON.stringify(snapshot(actual)) === JSON.stringify(finalState);
            result.clipEqualAfterDispose =
              !!finalClip && diff(clipEvidence(actual), finalClip) === 0;
          }
        } catch (error) {
          result.disposePreservationError = String(error?.message ?? error);
        } finally {
          try {
            lease?.dispose();
          } finally {
            for (const [method, descriptor] of drawDescriptors)
              Object.defineProperty(proto, method, descriptor);
            for (const c of canvases) c.width = c.height = 0;
            result.released = canvases.every((c) => c.width === 0 && c.height === 0);
          }
        }
      }
      return result;
    }, mode);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    return out;
  } finally {
    await page.close();
  }
}

for (const mode of [
  "partial-quantization",
  "positive-multi-paint",
  "fully-covered",
  "later-C-removes-contribution",
  "individual-duplicate-in-group",
  "unknown-outside-witness",
  "control-mismatch-outside-witness",
]) {
  test(`captured group witness native pretest: ${mode}`, async () => {
    const v = await observe(mode);
    console.log("PUBLIC_CAPTURED_GROUP_WITNESS_ORACLE=" + JSON.stringify(v));
    if (mode === "partial-quantization") {
      assert.ok(
        v.quantization,
        "NATIVE PREMISE: bounded search did not establish the quantization counterexample",
      );
      assert.ok(v.quantization.equalAtShared > 0);
      assert.equal(v.quantization.opaqueShared, 0);
    }
    if (mode === "individual-duplicate-in-group")
      assert.ok(v.fixedPointWarmups > 0, "NATIVE PREMISE: duplicate fixed point not established");
    if (mode === "positive-multi-paint")
      assert.ok(
        v.multiPaintSearch,
        "NATIVE PREMISE: bounded bold fill/stroke witness search failed",
      );
    assert.ok(v.oracle, "NATIVE PREMISE: full-page oracle must complete before API checks");
    assert.equal(v.oracle.white, true);
    assert.equal(v.oracle.opaque, true);
    assert.equal(v.oracle.repeatedControlEqual, true);
    const counts = v.oracle.contributions.map((g) => g.differentPixels);
    if (mode === "partial-quantization") assert.ok(counts.every((n) => n > 0));
    if (mode === "positive-multi-paint") {
      assert.ok(
        v.multiPaintSearch,
        "NATIVE PREMISE: bounded bold fill/stroke witness search failed",
      );
      assert.equal(v.groups[0].paintIds.length, 2);
      assert.equal(v.multiPaintSearch.whole, 2);
      assert.ok(v.multiPaintSearch.partial.every((n) => n < 2));
      assert.ok(v.multiPaintSearch.fillChanges > 0);
      assert.ok(v.multiPaintSearch.strokeChanges > 0);
    }
    if (mode === "unknown-outside-witness") {
      assert.ok(
        counts[0] > 0,
        "NATIVE PREMISE: contribution must exist outside the selected witness",
      );
      assert.equal(v.expectedGroups[0].status, "unknown");
      assert.equal(v.expectedGroups[0].differentWitnessPixels, 0);
      assert.equal(v.expectedGroups[0].checkedWitnessPixels, 1);
    }
    if (mode === "fully-covered") {
      assert.ok(v.beforeCoverDifferentPixels > 0);
      assert.deepEqual(counts, [0]);
      assert.equal(v.oracle.visiblePixels, 0);
      assert.equal(v.groups[0].paintIds.length, 2, "omit both fill and stroke of the entire glyph");
    }
    if (mode === "later-C-removes-contribution") {
      assert.ok(v.beforeC.every((n) => n > 0));
      assert.equal(counts[0], 0);
      assert.ok(counts[1] > 0);
      assert.equal(v.groups[0].paintIds.length, 2);
    }
    if (mode === "individual-duplicate-in-group") {
      assert.equal(counts[0], 0);
      assert.ok(counts[1] > 0);
      assert.ok(v.oracle.groupDifference > 0);
    }
    for (const g of v.expectedGroups) {
      assert.ok(g.checkedWitnessPixels > 0);
      assert.equal(g.outsideWitness, "unknown");
      assert.equal(g.status, g.differentWitnessPixels > 0 ? "witnessed" : "unknown");
    }
    if (mode === "control-mismatch-outside-witness") {
      assert.equal(v.controlMismatch.wholeDifferentPixels, 1);
      assert.equal(v.controlMismatch.witnessesUnchanged, true);
      assert.ok(v.groups.every((g) => !g.witnessPixels.includes(v.controlMismatch.pixel)));
    }
    assert.equal(v.released, true);
    assert.equal(
      v.capability,
      true,
      "CAPABILITY RED after independent native final-page oracles: beginCapturedGroupWitnessObservation missing",
    );
    assert.equal(v.error, undefined);
    assert.equal(v.actualInitialWhite, true);
    assert.equal(v.actualControlEqual, true);
    assert.equal(v.actualControlEqualAfterFinish, true);
    assert.equal(v.stateEqualAfterFinish, true);
    assert.equal(v.clipEqualAfterFinish, true);
    assert.deepEqual(v.borrowedSizeAfterDispose, [v.W, v.H]);
    assert.equal(v.disposePreservationError, undefined);
    assert.equal(v.actualEqualAfterDispose, true);
    assert.equal(v.stateEqualAfterDispose, true);
    assert.equal(v.clipEqualAfterDispose, true);
    assert.equal(
      v.actualCalls.length,
      v.paintCount + (mode === "control-mismatch-outside-witness" ? 1 : 0),
    );
    assert.deepEqual(v.actualCalls, v.expectedCalls);
    if (mode === "control-mismatch-outside-witness") {
      assert.deepEqual(v.actualMismatch, { wholeDifferentPixels: 1, witnessesUnchanged: true });
      assert.equal(v.receiptIssued, false);
      assert.equal(v.finishError, "PDF_CAPTURED_GROUP_WITNESS_NOT_VERIFIED");
      assert.equal(v.summary, undefined);
      assert.equal(v.disposedStats.retainedBytes, 0);
      return;
    }
    assert.deepEqual(v.summary, { fullRGBAEqual: true, groups: v.expectedGroups });
    assert.equal(v.noAuthority, true);
    assert.equal(v.readonly, true);
    assert.ok(v.stats.readBytes > 0 && v.stats.readBytes <= 32 * 1024 * 1024);
    assert.ok(v.stats.peakBytes <= 64 * 1024 * 1024);
    assert.ok(v.stats.visits <= 8_000_000);
    assert.equal(v.disposedStats.retainedBytes, 0);
  });
}
