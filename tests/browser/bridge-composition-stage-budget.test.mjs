// Public synthetic PDF only; no source/proof/pixel mutation.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
const hash = "45e667125973f594c9797da06cbd9577ecb10fd4bbb2836673c2dddaad7c2e5f";

// The focused case lowers only planner-stage available workspace; the ordinary
// bridge ceiling remains 128 MiB. A separate whole-cap case still rejects.
// Public pages 1/2/3 had no whole-pipeline sequential/concurrent cap interval:
// that unsuccessful fixture prerequisite is NOT a product regression result.
// This demonstrates simultaneous planner/pool retention cost, not that a real
// document now fits a smaller global cap or that private-document failures clear.
// All other hooks forward real reserve/release, planner allocation accounting,
// native paints and pair results. Accounting release is not JavaScript GC timing.
function once(source, anchor, replacement) {
  assert.equal(
    source.split(anchor).length,
    2,
    `stage-budget observation anchor changed: ${anchor}`,
  );
  return source.replace(anchor, replacement);
}
const reservationObserver = {
  name: "public-composition-stage-budget",
  enforce: "pre",
  transform(source, id) {
    const path = id.split("?")[0];
    if (path === resolve(root, "lib/trace/record-extract/pdf-text-layout.ts"))
      return {
        code: once(
          source,
          "              onExpectedGlyph(event);",
          "              globalThis.__PUBLIC_STAGE_SLOT__?.(event);\n              onExpectedGlyph(event);",
        ),
        map: null,
      };
    if (path === resolve(root, "lib/trace/record-extract/text-composition-plan.ts")) {
      let s = once(
        source,
        "    if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > peakLimit - resident)\n      throw new Error(LIMIT);\n    resident += bytes;\n    peak = Math.max(peak, resident);",
        `    if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > peakLimit - resident) {
          globalThis.__PUBLIC_STAGE_EVENT__?.({type:'planner-denied', bytes,resident,peakLimit,visits,code:LIMIT});
          throw new Error(LIMIT);
        }
        resident += bytes;
        peak = Math.max(peak, resident);
        globalThis.__PUBLIC_STAGE_CHARGE__?.(bytes,resident);`,
      );
      s = once(
        s,
        "  if (area * 13 <= available) {\n    charge(area * 13);\n    counts = new Uint8Array(area);\n    const first = new Int32Array(area),\n      second = new Int32Array(area),\n      latestNontext = new Uint32Array(area);\n    privateCount = new Uint32Array(n);",
        `  if (area * 13 <= available) {
    charge(area * 13);
    counts = new Uint8Array(area);
    const first = new Int32Array(area),
      second = new Int32Array(area),
      latestNontext = new Uint32Array(area);
    privateCount = new Uint32Array(n);
    globalThis.__PUBLIC_STAGE_EVENT__?.({type:'planner-arrays',
      arrays:[counts,first,second,latestNontext].map(a=>({length:a.length,byteLength:a.byteLength})),
      bytes:counts.byteLength+first.byteLength+second.byteLength+latestNontext.byteLength,
      privateCounts:{length:privateCount.length,byteLength:privateCount.byteLength}});`,
      );
      return { code: s, map: null };
    }
    if (path !== resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts")) return;
    let s = once(
      source,
      "      const maxPeak = PEAK_LIMIT + (imagesEnabled ? 128 * 2 ** 20 : 0);",
      `      const maxPeak = Math.min(PEAK_LIMIT + (imagesEnabled ? 128 * 2 ** 20 : 0), globalThis.__PUBLIC_STAGE_WHOLE_CAP__ ?? Infinity);
      let publicStage = 'ordinary';`,
    );
    s = once(
      s,
      "      const reserve = (bytes: number) => {\n        if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > maxPeak - resident)\n          throw resourceError();\n        resident += bytes;\n        peak = Math.max(peak, resident);\n        if (measuringPrelude) preludePeak = Math.max(preludePeak, resident);\n      };",
      `      const reserve = (bytes: number) => {
        if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > maxPeak - resident) {
          globalThis.__PUBLIC_STAGE_EVENT__?.({type:'reserve-denied',stage:publicStage,bytes,resident,maxPeak,code:LIMIT});
          throw resourceError();
        }
        resident += bytes;
        peak = Math.max(peak, resident);
        if (measuringPrelude) preludePeak = Math.max(preludePeak, resident);
        globalThis.__PUBLIC_STAGE_RESERVE__?.({stage:publicStage,bytes,resident,maxPeak});
      };`,
    );
    s = once(
      s,
      "      const release = (bytes: number) => {\n        resident -= bytes;\n      };",
      `      const release = (bytes: number) => {
        resident -= bytes;
        globalThis.__PUBLIC_STAGE_RELEASE__?.({stage:publicStage,bytes,resident,maxPeak});
      };`,
    );
    s = once(
      s,
      "        reserve(sparsePool);",
      `        publicStage='sparse';
        reserve(sparsePool);
        publicStage='ordinary';`,
    );
    s = once(
      s,
      "        const textBitBytes = Math.ceil((width * height) / 8);",
      `        globalThis.__PUBLIC_STAGE_EVENT__?.({type:'sparse-created',resident,pool:sparsePool,alive:!!sparse});
        const textBitBytes = Math.ceil((width * height) / 8);`,
    );
    s = once(
      s,
      "        reserve(textBitBytes + paints.length * 32);\n        // One additional owned temporal-sideband scalar per effect row.\n        reserve(paints.length * 8);\n        textSupport = new Uint8Array(textBitBytes);",
      `        publicStage='text-support';
        reserve(textBitBytes + paints.length * 32);
        publicStage='ordinary';
        // One additional owned temporal-sideband scalar per effect row.
        reserve(paints.length * 8);
        textSupport = new Uint8Array(textBitBytes);
        globalThis.__PUBLIC_STAGE_EVENT__?.({type:'text-created',bytes:textSupport.byteLength,resident});`,
    );
    s = once(
      s,
      "          const workspace = Math.min(PEAK_LIMIT, maxPeak - resident);",
      "          const workspace = Math.min(PEAK_LIMIT, maxPeak - resident, (globalThis.__PUBLIC_STAGE_PLANNER_CAP__ ?? maxPeak) - resident);",
    );
    s = once(
      s,
      "          reserve(workspace);",
      `          globalThis.__PUBLIC_STAGE_EVENT__?.({type:'planner-start',resident,workspace,maxPeak,stageCap:globalThis.__PUBLIC_STAGE_PLANNER_CAP__??maxPeak,sparseLive:!!sparse,textLive:!!textSupport});
          publicStage='planner-workspace';
          reserve(workspace);`,
    );
    s = once(
      s,
      "            release(workspace);",
      `            release(workspace);
            globalThis.__PUBLIC_STAGE_EVENT__?.({type:'planner-released',resident,workspace});
            publicStage='ordinary';`,
    );
    s = once(
      s,
      "          compositionVisits += plan.stats.visits;",
      `          globalThis.__PUBLIC_STAGE_EVENT__?.({type:'planner-returned',stats:{...plan.stats}});
          compositionVisits += plan.stats.visits;`,
    );
    s = once(
      s,
      "        const verification = await run(1);",
      `        globalThis.__PUBLIC_STAGE_EVENT__?.({type:'planned',pairs:plan.pairs.map(p=>({a:p.earlierPaintId,b:p.laterPaintId,pixels:Array.from(p.pixels)}))});
        const verification = await run(1);`,
    );
    s = once(
      s,
      "              prior.success = result.preserved;",
      `              prior.success = result.preserved;
              globalThis.__PUBLIC_STAGE_EVENT__?.({type:'finished',a:prior.earlierPaintId,b:prior.laterPaintId,preserved:result.preserved,stats:{...result.stats}});`,
    );
    s = once(
      s,
      "                beforeNative(event) {\n                  if (pass === 1) probeBefore(event, paintAt);",
      `                beforeNative(event) {
                  globalThis.__PUBLIC_STAGE_NATIVE__?.(pass,paintAt,event);
                  if (pass === 1) probeBefore(event, paintAt);`,
    );
    s = once(
      s,
      "                beforeGeometry(event) {",
      "                beforeGeometry(event) {\n                  globalThis.__PUBLIC_STAGE_GEOMETRY__?.(pass,paintAt,event);",
    );
    s = once(
      s,
      "                  if (pass === 1) probeBefore(event, paintAt);",
      "                  if (pass === 1) probeBefore(event, paintAt);\n                  if(pass===1)globalThis.__PUBLIC_STAGE_EVENT__?.({type:'live-probes',pairs:pairs.filter(p=>p.probe).map(p=>[p.earlierPaintId,p.laterPaintId])});",
    );
    return { code: s, map: null };
  },
};
let server, browser, origin, cache;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/public-composition-stage-budget-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    plugins: [reservationObserver],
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

async function run(limits = {}) {
  const page = await browser.newPage(),
    external = [],
    errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(origin).origin) {
      external.push(url.origin);
      return route.abort();
    }
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Public composition peak budget</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const value = await page.evaluate(async ({ wholeCap, stageCap }) => {
      const { createTwoPassPixelBridge } =
        await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts");
      const { createPinnedPageReplay } =
        await import("/lib/trace/record-extract/pinned-page-replay.ts");
      const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
      const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
      const assets = "/trace-pdfjs/6.3.289/",
        pdfjs = await import(assets + "pdf.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
      const events = [],
        nativeEvents = [],
        calls = [[], []],
        frames = [],
        canvases = [];
      let phase = 0,
        context,
        bridge,
        loading,
        result;
      const nativeFill = CanvasRenderingContext2D.prototype.fillText;
      const callKey = (ctx, args) => {
        const t = ctx.getTransform();
        return JSON.stringify({
          args: Array.from(args),
          font: ctx.font,
          alpha: ctx.globalAlpha,
          fill: ctx.fillStyle,
          transform: [t.a, t.b, t.c, t.d, t.e, t.f],
        });
      };
      CanvasRenderingContext2D.prototype.fillText = function (...args) {
        if (this === context) calls[phase - 1].push(callKey(this, args));
        return Reflect.apply(nativeFill, this, args);
      };
      // Test-owned raster oracle: no production support/plan supplies expected pixels.
      const slots = new Map(),
        oracleHooks = [],
        allNative = [],
        raster = [],
        nativeMethods = new Map();
      let currentPaint,
        nativeClips = 0,
        scratch;
      const rgba = (d, i) => d[i] + d[i + 1] * 256 + d[i + 2] * 65536 + d[i + 3] * 16777216;
      globalThis.__PUBLIC_STAGE_SLOT__ = (event) => {
        const key = event.operatorOrder + "/" + event.glyphOrdinal;
        if (!slots.has(key)) slots.set(key, JSON.parse(JSON.stringify(event.slot)));
      };
      globalThis.__PUBLIC_STAGE_GEOMETRY__ = (pass, id, event) => {
        if (pass === 0) {
          if (currentPaint) throw Error("ORACLE_UNCONSUMED_HOOK");
          currentPaint = { id, event, method: event.method, geometry: true };
          if (event.source !== null) oracleHooks.push({ id, method: event.method });
        }
      };
      function measuredNative(ctx, method, args, original) {
        if (ctx !== context || phase !== 1) return Reflect.apply(original, ctx, args);
        const p = currentPaint;
        allNative.push({
          method,
          id: p?.id ?? null,
          bootstrap: p?.event.source === null,
          hook: !!p,
        });
        currentPaint = undefined;
        if (!p) {
          Reflect.apply(original, ctx, args);
          throw Error("ORACLE_UNHOOKED_NATIVE_PAINT");
        }
        if (p.method !== method) throw Error("ORACLE_NATIVE_METHOD_MISMATCH");
        if (p.event.source === null) {
          const t = ctx.getTransform();
          if (
            allNative.length !== 1 ||
            method !== "fillRect" ||
            args.length !== 4 ||
            args[0] !== 0 ||
            args[1] !== 0 ||
            args[2] !== ctx.canvas.width ||
            args[3] !== ctx.canvas.height ||
            t.a !== 1 ||
            t.b !== 0 ||
            t.c !== 0 ||
            t.d !== 1 ||
            t.e !== 0 ||
            t.f !== 0 ||
            ctx.globalAlpha !== 1 ||
            ctx.globalCompositeOperation !== "source-over"
          )
            throw Error("ORACLE_BOOTSTRAP_MISMATCH");
          const result = Reflect.apply(original, ctx, args);
          const pixels = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data;
          if (!pixels.every((v) => v === 255)) throw Error("ORACLE_BOOTSTRAP_NOT_OPAQUE_WHITE");
          return result;
        }
        p.event.assertBoundFont?.();
        if (!scratch) {
          scratch = document.createElement("canvas");
          scratch.width = ctx.canvas.width;
          scratch.height = ctx.canvas.height;
        }
        const sc = scratch.getContext("2d", { willReadFrequently: true });
        const W = scratch.width,
          H = scratch.height;
        sc.reset();
        const keys = [
          "font",
          "fontKerning",
          "fontStretch",
          "fontVariantCaps",
          "letterSpacing",
          "wordSpacing",
          "textAlign",
          "textBaseline",
          "direction",
          "fillStyle",
          "strokeStyle",
          "globalAlpha",
          "globalCompositeOperation",
          "lineWidth",
          "lineCap",
          "lineJoin",
          "miterLimit",
          "lineDashOffset",
          "filter",
          "shadowBlur",
          "shadowColor",
          "shadowOffsetX",
          "shadowOffsetY",
        ];
        for (const key of keys) if (key in ctx) sc[key] = ctx[key];
        sc.setLineDash(ctx.getLineDash());
        sc.setTransform(ctx.getTransform());
        if (
          ctx.globalCompositeOperation !== "source-over" ||
          ctx.filter !== "none" ||
          ctx.shadowBlur !== 0
        )
          throw Error("ORACLE_UNSUPPORTED_STATE");
        Reflect.apply(original, sc, args);
        const mask = sc.getImageData(0, 0, W, H).data,
          support = [],
          alpha = [];
        let x0 = W,
          y0 = H,
          x1 = 0,
          y1 = 0;
        for (let pixel = 0; pixel < W * H; pixel++)
          if (mask[4 * pixel + 3]) {
            support.push(pixel);
            alpha.push(mask[4 * pixel + 3]);
            const x = pixel % W,
              y = Math.floor(pixel / W);
            x0 = Math.min(x0, x);
            y0 = Math.min(y0, y);
            x1 = Math.max(x1, x + 1);
            y1 = Math.max(y1, y + 1);
          }
        // B-only on opaque white is independently rasterized, not alpha arithmetic.
        sc.reset();
        sc.fillStyle = "#fff";
        sc.fillRect(0, 0, W, H);
        for (const key of keys) if (key in ctx) sc[key] = ctx[key];
        sc.setLineDash(ctx.getLineDash());
        sc.setTransform(ctx.getTransform());
        Reflect.apply(original, sc, args);
        const solo = sc.getImageData(0, 0, W, H).data;
        const before = support.length ? ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data : [];
        const result = Reflect.apply(original, ctx, args);
        const after = support.length ? ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data : [];
        const values = support.map((pixel, i) => {
          const offset = ((Math.floor(pixel / W) - y0) * (x1 - x0) + (pixel % W) - x0) * 4;
          return [
            pixel,
            alpha[i],
            rgba(before, offset),
            rgba(after, offset),
            rgba(solo, pixel * 4),
          ];
        });
        const event = p.event;
        raster.push({
          id: p.id,
          method,
          geometry: p.geometry,
          op: event.operatorOrder ?? event.source?.operatorOrder,
          glyph: event.glyphOrdinal,
          slot: slots.get(event.operatorOrder + "/" + event.glyphOrdinal),
          values,
        });
        p.event.assertBoundFont?.();
        return result;
      }
      for (const method of [
        "fillText",
        "strokeText",
        "fill",
        "stroke",
        "fillRect",
        "strokeRect",
        "clearRect",
        "drawImage",
        "putImageData",
      ]) {
        const original = CanvasRenderingContext2D.prototype[method];
        nativeMethods.set(method, original);
        CanvasRenderingContext2D.prototype[method] = function (...args) {
          return measuredNative(this, method, args, original);
        };
      }
      const nativeClip = CanvasRenderingContext2D.prototype.clip;
      CanvasRenderingContext2D.prototype.clip = function (...args) {
        if (this === context) nativeClips++;
        return Reflect.apply(nativeClip, this, args);
      };
      function independentPairs() {
        // The real source collector publishes expected slots after the native
        // render. Join now, not inside fillText before those callbacks exist.
        for (const paint of raster)
          if (!paint.geometry) paint.slot = slots.get(paint.op + "/" + paint.glyph);
        const participants = new Map();
        for (const paint of raster)
          for (const v of paint.values) {
            const rows = participants.get(v[0]) ?? [];
            rows.push(paint.id);
            participants.set(v[0], rows);
          }
        const focused = [];
        for (const candidate of raster) {
          const aid = candidate.id;
          if (candidate.geometry) continue;
          const a = raster.find((p) => p.id === aid),
            b = raster.find((p) => p.id === aid + 1);
          if (!a.slot)
            throw Error(
              "ORACLE_SLOT_MISSING " +
                JSON.stringify({
                  id: aid,
                  op: a.op,
                  glyph: a.glyph,
                  slots: slots.size,
                  paints: raster.length,
                }),
            );
          if (!b || b.geometry) continue;
          if (!b.slot) throw Error("ORACLE_SLOT_MISSING_NEXT");
          if (a.op !== b.op || b.glyph !== a.glyph + 1 || b.slot.rawIndex !== a.slot.rawIndex + 1)
            continue;
          const bm = new Map(b.values.map((v) => [v[0], v])),
            shared = a.values.filter((v) => bm.has(v[0]));
          const edge = a.slot.end[0],
            exact = a.slot.end[0] === b.slot.origin[0] && a.slot.end[1] === b.slot.origin[1];
          const privateA = a.values.filter((v) => participants.get(v[0]).length === 1).length;
          const privateB = b.values.filter((v) => participants.get(v[0]).length === 1).length;
          const participantsTwo = shared.every((v) => participants.get(v[0]).length === 2);
          const preserved = shared.every((v) => {
            const w = bm.get(v[0]);
            return (
              v[1] < 255 &&
              w[1] < 255 &&
              v[2] === 4294967295 &&
              w[2] === v[3] &&
              w[3] !== w[4] &&
              w[3] !== v[3]
            );
          });
          focused.push({
            a: aid,
            b: aid + 1,
            pixels: shared.map((v) => v[0]),
            // Public native evidence only. Retain the failing predicate inputs,
            // not production support or planner results, for Linux diagnostics.
            pixelEvidence: shared.map((v) => {
              const w = bm.get(v[0]);
              return {
                pixel: v[0],
                alphaA: v[1],
                alphaB: w[1],
                C0: v[2],
                A: v[3],
                beforeB: w[2],
                AB: w[3],
                B: w[4],
                participants: participants.get(v[0]),
              };
            }),
            exact,
            privateA,
            privateB,
            participantsTwo,
            preserved,
            overhang: shared.some((v) => v[0] % 750 > edge),
            sameSource: a.op === b.op && b.glyph === a.glyph + 1,
            sameState: JSON.stringify(a.slot.state) === JSON.stringify(b.slot.state),
            positive:
              a.slot.advance[0] > 0 &&
              b.slot.advance[0] > 0 &&
              a.slot.advance[1] === 0 &&
              b.slot.advance[1] === 0,
            noTJ: b.slot.tjBefore.every((t) => t.value === 0),
          });
        }
        const valid = focused.filter(
          (p) =>
            p.pixels.length &&
            p.exact &&
            p.sameSource &&
            p.sameState &&
            p.positive &&
            p.noTJ &&
            p.privateA > 0 &&
            p.privateB > 0 &&
            p.participantsTwo,
        );
        // Every shared pixel of a planned glyph must be explained by qualifying edges.
        let eligible = new Set(valid.flatMap((p) => [p.a, p.b]));
        const exclusions = [];
        let changed = true;
        while (changed) {
          changed = false;
          for (const id of [...eligible]) {
            const permitted = new Set(
              valid
                .filter((p) => (p.a === id || p.b === id) && eligible.has(p.a) && eligible.has(p.b))
                .flatMap((p) => p.pixels),
            );
            const unexplained = raster
              .find((p) => p.id === id)
              .values.filter((v) => participants.get(v[0]).length > 1 && !permitted.has(v[0]))
              .map((v) => ({ pixel: v[0], participants: participants.get(v[0]) }));
            if (unexplained.length) {
              exclusions.push({ id, unexplained });
              eligible.delete(id);
              changed = true;
            }
          }
        }
        const qualified = valid.filter((p) => eligible.has(p.a) && eligible.has(p.b));
        // Planning has no before/after RGBA. Native contribution rejection is a
        // separate phase, propagated through the structurally planned graph.
        const contributionIds = new Set(qualified.flatMap((p) => [p.a, p.b]));
        const failedIds = qualified.filter((p) => !p.preserved).flatMap((p) => [p.a, p.b]);
        for (const id of failedIds) contributionIds.delete(id);
        for (let at = 0; at < failedIds.length; at++)
          for (const p of qualified)
            if (p.a === failedIds[at] || p.b === failedIds[at])
              for (const id of [p.a, p.b]) if (contributionIds.delete(id)) failedIds.push(id);
        const contributions = qualified.filter(
          (p) => contributionIds.has(p.a) && contributionIds.has(p.b),
        );
        const chain = contributions.find((p) => contributions.some((q) => q.a === p.b));
        return {
          focused: qualified,
          contributions,
          contributionIds: [...contributionIds],
          candidates: focused,
          exclusions,
          allNative,
          pendingHook: !!currentPaint,
          nativeClips,
          paints: raster.length,
          hooks: oracleHooks,
          consumed: raster.map((p) => ({ id: p.id, method: p.method })),
          chain: chain ? [chain.a, chain.b, contributions.find((q) => q.a === chain.b).b] : null,
        };
      }
      const allocations = {
        peakOutsideWorkspace: 0,
        plannerPeak: 0,
        plannerCharges: 0,
        plannerChargedBytes: 0,
        reserves: [],
        releases: [],
        ceilings: [],
      };
      globalThis.__PUBLIC_STAGE_WHOLE_CAP__ = wholeCap;
      globalThis.__PUBLIC_STAGE_PLANNER_CAP__ = stageCap;
      globalThis.__PUBLIC_STAGE_EVENT__ = (row) => events.push(row);
      globalThis.__PUBLIC_STAGE_CHARGE__ = (bytes, resident) => {
        allocations.plannerCharges++;
        allocations.plannerChargedBytes += bytes;
        allocations.plannerPeak = Math.max(allocations.plannerPeak, resident);
      };
      globalThis.__PUBLIC_STAGE_RESERVE__ = (row) => {
        if (!allocations.ceilings.includes(row.maxPeak)) allocations.ceilings.push(row.maxPeak);
        if (row.stage !== "planner-workspace")
          allocations.peakOutsideWorkspace = Math.max(
            allocations.peakOutsideWorkspace,
            row.resident,
          );
        if (row.stage !== "ordinary") allocations.reserves.push(row);
      };
      globalThis.__PUBLIC_STAGE_RELEASE__ = (row) => {
        if (row.stage === "planner-workspace") allocations.releases.push(row);
      };
      globalThis.__PUBLIC_STAGE_NATIVE__ = (pass, id, event) => {
        if (pass === 0) {
          if (currentPaint) throw Error("ORACLE_UNCONSUMED_HOOK");
          currentPaint = {
            id,
            event,
            method: event.kind === "fill" ? "fillText" : "strokeText",
            geometry: false,
          };
          oracleHooks.push({ id, method: currentPaint.method });
        }
        nativeEvents.push({
          pass,
          id,
          operatorOrder: event.operatorOrder,
          glyphOrdinal: event.glyphOrdinal,
          unicode: event.glyph.unicode,
        });
      };
      try {
        bridge = createTwoPassPixelBridge(document);
        const bytes = await (
          await fetch("/tests/fixtures/record-extract/pdf/synthetic-native-2022.pdf")
        ).arrayBuffer();
        const sha256 = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
          .map((v) => v.toString(16).padStart(2, "0"))
          .join("");
        loading = pdfjs.getDocument({
          data: new Uint8Array(bytes),
          fontExtraProperties: true,
          isEvalSupported: false,
          verbosity: 0,
          cMapUrl: assets + "cmaps/",
          cMapPacked: true,
          standardFontDataUrl: assets + "standard_fonts/",
          wasmUrl: assets + "wasm/",
        });
        const pdf = await loading.promise,
          pdfPage = await pdf.getPage(1);
        const source = snapshotPdfOperators(
          await pdfPage.getOperatorList(),
          pdfjs.OPS.constructPath,
        );
        if (source.fnArray.some((op) => op === pdfjs.OPS.clip || op === pdfjs.OPS.eoClip))
          throw Error("ORACLE_SOURCE_CLIP_PRESENT");
        const sourceBefore = JSON.stringify(source),
          viewport = pdfPage.getViewport({ scale: 1 });
        const refs = [
          ...new Set(
            source.fnArray.flatMap((op, i) =>
              op === pdfjs.OPS.setFont ? [source.argsArray[i][0]] : [],
            ),
          ),
        ];
        await Promise.all(
          refs.map((id) => new Promise((done) => pdfPage.commonObjs.get(id, done))),
        );
        const signal = new AbortController().signal;
        const replay = createPinnedPageReplay({
          page: pdfPage,
          source,
          OPS: pdfjs.OPS,
          viewport,
          signal,
        });
        let output, failure;
        try {
          output = await bridge.observePage({
            operators: source,
            OPS: pdfjs.OPS,
            viewport,
            signal,
            supportedPaints: "fill-and-stroke",
            supportedClips: "rectangular-end-path",
            supportedGeometry: "source-paths",
            resolveFont: (id) => pdfPage.commonObjs.get(id),
            render({ canvas, context: ctx, operationsFilter }) {
              phase++;
              context = ctx;
              canvases.push(canvas);
              const task = replay.render({ canvas, context: ctx, operationsFilter });
              return {
                cancel: () => task.cancel(),
                promise: task.promise.then(() => {
                  frames.push(
                    new Uint8ClampedArray(ctx.getImageData(0, 0, canvas.width, canvas.height).data),
                  );
                  context = undefined;
                }),
              };
            },
            getTextPaints: () =>
              collectPageStructure(
                source,
                {
                  page: 1,
                  width: viewport.width,
                  height: viewport.height,
                  transform: viewport.transform,
                },
                pdfjs.OPS,
                replay.getRecordedBBoxes(),
              ).textPaints ?? [],
          });
        } catch (error) {
          failure = error instanceof Error ? error.message : String(error);
        }
        result = {
          oracle: independentPairs(),
          sha256,
          dimensions: [viewport.width, viewport.height],
          phase,
          events,
          nativeEvents,
          calls,
          allocations,
          sourceUnchanged: JSON.stringify(source) === sourceBefore,
          issued: !!output,
          failure: failure ?? null,
          frameLengths: frames.map((f) => f.length),
          frameHashes: await Promise.all(
            frames.map(async (f) =>
              [...new Uint8Array(await crypto.subtle.digest("SHA-256", f))]
                .map((v) => v.toString(16).padStart(2, "0"))
                .join(""),
            ),
          ),
          wholeRGBA:
            frames.length === 2 &&
            frames[0].length === frames[1].length &&
            frames[0].every((v, i) => v === frames[1][i]),
          ...(output
            ? {
                passes: output.pixels.passes,
                finalFrameVerified: output.pixels.finalFrameVerified,
                compositions: output.pixels.assessments.map((assessment, id) => ({
                  id,
                  source: assessment.source,
                  composed: output.pixels.composedText(id),
                })),
              }
            : {}),
        };
      } finally {
        bridge?.dispose();
        await loading?.destroy();
        for (const [method, original] of nativeMethods)
          CanvasRenderingContext2D.prototype[method] = original;
        CanvasRenderingContext2D.prototype.fillText = nativeFill;
        CanvasRenderingContext2D.prototype.clip = nativeClip;
        if (scratch) scratch.width = scratch.height = 0;
        delete globalThis.__PUBLIC_STAGE_SLOT__;
        delete globalThis.__PUBLIC_STAGE_GEOMETRY__;
        delete globalThis.__PUBLIC_STAGE_WHOLE_CAP__;
        delete globalThis.__PUBLIC_STAGE_PLANNER_CAP__;
        delete globalThis.__PUBLIC_STAGE_EVENT__;
        delete globalThis.__PUBLIC_STAGE_CHARGE__;
        delete globalThis.__PUBLIC_STAGE_RESERVE__;
        delete globalThis.__PUBLIC_STAGE_RELEASE__;
        delete globalThis.__PUBLIC_STAGE_NATIVE__;
      }
      return {
        ...result,
        released: canvases.every((c) => c.width === 0 && c.height === 0),
      };
    }, limits);
    assert.deepEqual(external, [], "public fixture requested an external origin");
    assert.deepEqual(errors, [], "browser page error");
    return value;
  } finally {
    await page.close();
  }
}

const pre = "NATIVE PREREQUISITE NOT ESTABLISHED";
const eventsOf = (value, type) => value.events.filter((e) => e.type === type);
function sourcePrerequisites(value) {
  assert.equal(value.sha256, hash, pre);
  assert.deepEqual(value.dimensions, [750, 1050], pre);
  assert.equal(value.sourceUnchanged, true, pre);
  assert.equal(value.frameLengths[0], 750 * 1050 * 4, pre);
  assert.ok(value.calls[0].length > 0, pre);
  assert.equal(value.released, true, "all genuine render canvases released");
}
function diagnosePairMismatches(value) {
  const planned = eventsOf(value, "planned")[0]?.pairs ?? [];
  const qualified = value.oracle.focused;
  const key = (p) => `${p.a}/${p.b}`;
  const finished = eventsOf(value, "finished");
  const predicateFailures = (p) => [
    ...(!p.pixels.length ? ["zero-overlap"] : []),
    ...["exact", "sameSource", "sameState", "positive", "noTJ", "participantsTwo"].filter(
      (name) => !p[name],
    ),
    ...(p.privateA <= 0 ? ["privateA"] : []),
    ...(p.privateB <= 0 ? ["privateB"] : []),
  ];
  const mismatches = value.oracle.candidates.filter((p) => {
    const actual = planned.find((q) => key(q) === key(p));
    const expected = qualified.some((q) => key(q) === key(p));
    return (
      !!actual !== expected ||
      (actual && JSON.stringify(actual.pixels) !== JSON.stringify(p.pixels))
    );
  });
  // Include planned edges absent from the complete adjacent native census too.
  const uncensused = planned.filter((p) => !value.oracle.candidates.some((q) => key(q) === key(p)));
  if (!mismatches.length && !uncensused.length) return;
  const related = new Set(mismatches.flatMap((p) => [p.a, p.b]));
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of value.oracle.candidates)
      if (p.pixels.length && (related.has(p.a) || related.has(p.b)))
        for (const id of [p.a, p.b])
          if (!related.has(id)) {
            related.add(id);
            changed = true;
          }
  }
  console.log(
    "PUBLIC_STAGE_PAIR_MISMATCH",
    JSON.stringify({
      // Structural planning and native RGBA contribution have separate oracles.
      // A planned edge can fail contribution without becoming a planning mismatch.
      mismatches: mismatches.map((p) => key(p)),
      uncensused,
      relatedCandidates: value.oracle.candidates
        .filter((p) => related.has(p.a) || related.has(p.b))
        .map((p) => ({
          ...p,
          predicateFailures: predicateFailures(p),
          contributionFailures: p.preserved ? [] : ["preserved"],
          contributionQualified: value.oracle.contributions.some((q) => key(q) === key(p)),
          qualified: qualified.some((q) => key(q) === key(p)),
          planned: planned.find((q) => key(q) === key(p)) ?? null,
          finished: finished.filter((q) => key(q) === key(p)),
          composed: [p.a, p.b].map((id) => ({
            id,
            value: value.compositions?.find((q) => q.id === id)?.composed ?? null,
          })),
        })),
      propagation: value.oracle.exclusions.filter((row) => related.has(row.id)),
    }),
  );
}
function successful(value) {
  diagnosePairMismatches(value);
  sourcePrerequisites(value);
  assert.equal(
    value.failure,
    null,
    JSON.stringify({
      failure: value.failure,
      events: value.events,
      allocations: value.allocations,
    }),
  );
  assert.equal(value.issued, true);
  assert.equal(value.phase, 2);
  assert.equal(value.passes, 2);
  assert.equal(value.finalFrameVerified, true);
  assert.equal(value.wholeRGBA, true);
  assert.deepEqual(value.calls[0], value.calls[1], pre);
  assert.deepEqual(
    value.nativeEvents
      .filter((e) => e.pass === 0)
      .map((e) => [e.id, e.operatorOrder, e.glyphOrdinal, e.unicode]),
    value.nativeEvents
      .filter((e) => e.pass === 1)
      .map((e) => [e.id, e.operatorOrder, e.glyphOrdinal, e.unicode]),
    pre,
  );
  const pairs = eventsOf(value, "planned")[0]?.pairs;
  assert.ok(pairs?.length > 0, pre);
  assert.equal(value.oracle.nativeClips, 0, pre);
  assert.ok(value.oracle.paints > 0, pre);
  const independent = value.oracle.focused;
  assert.ok(
    value.oracle.contributions.some((p) => p.pixels.length > 0 && p.overhang && p.preserved),
    pre + ": genuine overhang absent",
  );
  for (const p of independent) {
    assert.equal(p.exact, true, pre);
    assert.equal(p.sameSource, true, pre);
    assert.equal(p.sameState, true, pre);
    assert.equal(p.positive, true, pre);
    assert.equal(p.noTJ, true, pre);
    assert.ok(p.privateA > 0 && p.privateB > 0, pre);
    assert.equal(p.participantsTwo, true, pre);
    const actual = pairs.filter((q) => q.a === p.a && q.b === p.b);
    assert.deepEqual(actual, p.pixels.length ? [{ a: p.a, b: p.b, pixels: p.pixels }] : [], pre);
  }
  assert.ok(
    value.oracle.candidates.some((p) => p.pixels.length === 0),
    pre + ": zero-overlap candidates must be measured",
  );
  for (const p of value.oracle.candidates) {
    const admitted = independent.some((q) => q.a === p.a && q.b === p.b);
    if (!admitted)
      assert.deepEqual(
        pairs.filter((q) => q.a === p.a && q.b === p.b),
        [],
        pre + ": independently excluded pair must remain absent",
      );
  }
  assert.equal(value.oracle.pendingHook, false, pre);
  assert.equal(value.oracle.allNative.length, value.oracle.paints + 1, pre);
  assert.deepEqual(
    value.oracle.allNative[0],
    { method: "fillRect", id: 0, bootstrap: true, hook: true },
    pre,
  );
  assert.ok(
    value.oracle.allNative.every((p) => p.hook),
    pre,
  );
  assert.ok(
    value.oracle.allNative.slice(1).every((p) => !p.bootstrap),
    pre,
  );
  assert.deepEqual(
    value.oracle.allNative.slice(1).map(({ id, method }) => ({ id, method })),
    value.oracle.consumed,
    pre,
  );
  // Independent chain and simultaneous real probes are mandatory prerequisites.
  assert.ok(value.oracle.chain, pre + ": actual independent two-edge native chain absent");
  const [chainA, chainB, chainC] = value.oracle.chain;
  assert.ok(
    eventsOf(value, "live-probes").some(
      (e) =>
        e.pairs.some((p) => p[0] === chainA && p[1] === chainB) &&
        e.pairs.some((p) => p[0] === chainB && p[1] === chainC),
    ),
    pre + ": two actual probes must coexist",
  );
  assert.deepEqual(
    value.oracle.consumed,
    value.oracle.hooks,
    pre + ": native/hook 1:1 consumption",
  );
  assert.equal(
    value.oracle.paints,
    value.compositions.length,
    pre + ": complete native paint census",
  );
  assert.deepEqual(
    value.oracle.consumed.map((p) => p.id),
    Array.from({ length: value.oracle.paints }, (_, i) => i),
    pre,
  );
  const finished = eventsOf(value, "finished");
  assert.deepEqual(
    finished.map((p) => [p.a, p.b]),
    independent.filter((p) => p.preserved).map((p) => [p.a, p.b]),
  );
  assert.ok(finished.every((p) => p.preserved === true));
  for (const row of value.compositions)
    assert.equal(
      row.composed,
      value.oracle.contributionIds.includes(row.id),
      `independent native contribution and failure propagation for paint ${row.id}`,
    );
  const nativeNegatives = independent.filter((p) => !p.preserved);
  if (process.platform === "linux")
    assert.ok(nativeNegatives.length > 0, pre + ": genuine Linux native negative absent");
  for (const p of nativeNegatives) {
    assert.deepEqual(
      pairs.filter((q) => q.a === p.a && q.b === p.b),
      [{ a: p.a, b: p.b, pixels: p.pixels }],
    );
    assert.deepEqual(
      finished.filter((q) => q.a === p.a && q.b === p.b),
      [],
    );
    for (const id of [p.a, p.b]) assert.equal(value.compositions[id].composed, false);
  }
  assert.equal(eventsOf(value, "planner-denied").length, 0);
  assert.equal(eventsOf(value, "reserve-denied").length, 0);
  const a = value.allocations;
  assert.deepEqual(a.ceilings, [128 * 2 ** 20], "ordinary bridge cap is unchanged");
  assert.ok(a.plannerCharges > 1, pre);
  assert.equal(a.plannerChargedBytes, a.plannerPeak, pre);
  assert.equal(eventsOf(value, "planner-arrays").length, 1, pre);
  const dense = eventsOf(value, "planner-arrays")[0];
  assert.deepEqual(
    dense.arrays,
    [1, 4, 4, 4].map((bytesPerPixel) => ({
      length: 750 * 1050,
      byteLength: 750 * 1050 * bytesPerPixel,
    })),
    pre,
  );
  assert.equal(
    dense.bytes,
    dense.arrays.reduce((sum, array) => sum + array.byteLength, 0),
    pre,
  );
  assert.ok(a.plannerChargedBytes >= dense.bytes, pre);
  assert.equal(eventsOf(value, "planner-returned")[0].stats.peakBytes, a.plannerPeak);
  const workspace = a.reserves.filter((e) => e.stage === "planner-workspace");
  assert.equal(workspace.length, 1, pre);
  assert.equal(a.releases.length, 1, pre);
  assert.equal(a.releases[0].bytes, workspace[0].bytes);
  assert.equal(a.releases[0].resident, workspace[0].resident - workspace[0].bytes);
  assert.equal(eventsOf(value, "sparse-created")[0].alive, true, pre);
  const actualPool = eventsOf(value, "sparse-created")[0].pool;
  assert.equal(actualPool, a.reserves.find((e) => e.stage === "sparse").bytes, pre);
  assert.ok(actualPool > 0 && actualPool <= 64 * 2 ** 20, pre);
  assert.equal(eventsOf(value, "text-created")[0].bytes, Math.ceil((750 * 1050) / 8), pre);
}
let control, bounds;
test("stage budget: genuine control observes allocations, release and unchanged native frames", async (t) => {
  control = await run();
  successful(control);
  t.diagnostic(
    `Independent native two-edge chain established: ${control.oracle.chain}; actual chain must have two simultaneous native probes.`,
  );
  const a = control.allocations;
  const start = eventsOf(control, "planner-start")[0];
  const sparse = a.reserves.find((e) => e.stage === "sparse");
  const text = a.reserves.find((e) => e.stage === "text-support");
  assert.ok(sparse && text && start, pre);
  const S = sparse.bytes + text.bytes;
  // Derive both schedules from genuine allocations, including whether this HEAD
  // already moved the pool. Nominal reserve(workspace) must NOT masquerade as
  // actual planner allocation; its allowance deliberately fills remaining cap.
  const R =
    start.resident - (start.sparseLive ? sparse.bytes : 0) - (start.textLive ? text.bytes : 0);
  const sequentialPlanner = R + a.plannerPeak;
  const concurrentPlanner = R + S + a.plannerPeak;
  // Keep positive old workspace so failure originates in the planner charge,
  // not in reserve(negative). Also leave enough for the sequential planner.
  const stageLower = Math.max(sequentialPlanner, R + S);
  bounds = {
    sequentialPlanner,
    concurrentPlanner,
    stageLower,
    stageCap: Math.floor((stageLower + concurrentPlanner) / 2),
    wholeObservedPeak: Math.max(a.peakOutsideWorkspace, sequentialPlanner),
    // The adaptive pool is not a mandatory 64MiB allocation. The measured
    // planner workspace remains mandatory before any pool is constructed.
    lower: sequentialPlanner - 1,
    R,
    S,
    plannerPeak: a.plannerPeak,
  };
  console.log("PUBLIC_STAGE_BUDGET_OBSERVATION", JSON.stringify(bounds));
});
test("stage budget: constrained planner workspace permits sequential planning at unchanged global cap", async () => {
  assert.ok(control && bounds, pre);
  assert.ok(
    bounds.stageLower < bounds.stageCap &&
      bounds.stageCap < bounds.concurrentPlanner &&
      bounds.stageCap < 128 * 2 ** 20,
    `${pre}: no genuine planner-stage workspace interval: ${JSON.stringify(bounds)}`,
  );
  const value = await run({ stageCap: bounds.stageCap });
  sourcePrerequisites(value);
  assert.deepEqual(value.calls[0], control.calls[0]);
  assert.equal(value.frameHashes[0], control.frameHashes[0]);
  assert.deepEqual(
    value.nativeEvents.filter((e) => e.pass === 0),
    control.nativeEvents.filter((e) => e.pass === 0),
  );
  assert.deepEqual(value.allocations.ceilings, [128 * 2 ** 20]);
  const start = eventsOf(value, "planner-start")[0];
  assert.equal(start.maxPeak, 128 * 2 ** 20);
  assert.equal(start.stageCap, bounds.stageCap);
  assert.ok(start.workspace > 0, "must reach real planner allocation guard");
  assert.equal(start.workspace, Math.min(128 * 2 ** 20, bounds.stageCap - start.resident));
  assert.equal(eventsOf(value, "reserve-denied").length, 0);
  // The old concurrent order must hit its real planner charge guard. Record the
  // original failure, then require success: this is the functional RED assertion.
  if (!value.issued) {
    const denial = eventsOf(value, "planner-denied");
    assert.equal(denial.length, 1, "expected genuine planner allocation rejection");
    assert.equal(denial[0].code, "PDF_RASTER_LIMIT");
    assert.ok(denial[0].resident + denial[0].bytes > denial[0].peakLimit);
    assert.equal(start.sparseLive, true);
    assert.equal(start.textLive, true);
    assert.ok(start.workspace < bounds.plannerPeak);
    assert.equal(denial[0].peakLimit, start.workspace);
    const released = eventsOf(value, "planner-released");
    assert.equal(released.length, 1);
    assert.equal(released[0].workspace, start.workspace);
    assert.equal(released[0].resident, start.resident);
    console.log("PUBLIC_CONCURRENT_STAGE_LIMIT", JSON.stringify(denial[0]));
  }
  successful(value);
  assert.equal(start.sparseLive, false);
  assert.equal(start.textLive, false);
  assert.ok(
    value.events.findIndex((e) => e.type === "planner-released") <
      value.events.findIndex((e) => e.type === "sparse-created"),
    "actual planner workspace release precedes actual sparse construction",
  );
  assert.deepEqual(value.calls, control.calls);
  assert.deepEqual(value.nativeEvents, control.nativeEvents);
  assert.deepEqual(value.frameHashes, control.frameHashes);
  assert.deepEqual(value.compositions, control.compositions);
  assert.deepEqual(eventsOf(value, "planned"), eventsOf(control, "planned"));
  assert.deepEqual(eventsOf(value, "finished"), eventsOf(control, "finished"));
  assert.equal(value.allocations.plannerPeak, control.allocations.plannerPeak);
});
test("stage budget: below actual mandatory planner workspace remains rejected", async () => {
  assert.ok(control && bounds, pre);
  assert.ok(bounds.lower > 0 && bounds.lower < bounds.wholeObservedPeak, pre);
  const value = await run({ wholeCap: bounds.lower });
  sourcePrerequisites(value);
  assert.equal(value.issued, false);
  assert.equal(value.failure, "PDF_RASTER_LIMIT");
  const denied = [...eventsOf(value, "reserve-denied"), ...eventsOf(value, "planner-denied")];
  assert.equal(denied.length, 1);
  assert.equal(denied[0].code, "PDF_RASTER_LIMIT");
  assert.ok(denied[0].resident + denied[0].bytes > (denied[0].maxPeak ?? denied[0].peakLimit));
  assert.equal(eventsOf(value, "finished").length, 0);
});
