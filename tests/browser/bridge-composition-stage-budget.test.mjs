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
        "  const counts = new Uint8Array(area),\n    first = new Int32Array(area),\n    second = new Int32Array(area);",
        `  const counts = new Uint8Array(area),
    first = new Int32Array(area),
    second = new Int32Array(area);
    globalThis.__PUBLIC_STAGE_EVENT__?.({type:'planner-arrays',bytes:counts.byteLength+first.byteLength+second.byteLength});`,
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
      "      const reserve = (bytes: number) => {\n        if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > maxPeak - resident)\n          throw new Error(LIMIT);\n        resident += bytes;\n        peak = Math.max(peak, resident);\n      };",
      `      const reserve = (bytes: number) => {
        if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > maxPeak - resident) {
          globalThis.__PUBLIC_STAGE_EVENT__?.({type:'reserve-denied',stage:publicStage,bytes,resident,maxPeak,code:LIMIT});
          throw new Error(LIMIT);
        }
        resident += bytes;
        peak = Math.max(peak,resident);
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
      "        reserve(textBitBytes + paints.length * 32);\n        textSupport = new Uint8Array(textBitBytes);",
      `        publicStage='text-support';
        reserve(textBitBytes + paints.length * 32);
        publicStage='ordinary';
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
        CanvasRenderingContext2D.prototype.fillText = nativeFill;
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
function successful(value) {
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
  assert.ok(pairs?.length >= 33, pre);
  assert.deepEqual(
    pairs.filter((p) => p.a === 855 || p.a === 856).map((p) => [p.a, p.b, p.pixels.length]),
    [
      [855, 856, 1],
      [856, 857, 4],
    ],
    pre,
  );
  const finished = eventsOf(value, "finished");
  assert.deepEqual(
    finished.map((p) => [p.a, p.b]),
    pairs.map((p) => [p.a, p.b]),
  );
  assert.ok(finished.every((p) => p.preserved === true));
  for (const id of [855, 856, 857]) assert.equal(value.compositions[id].composed, true);
  assert.equal(eventsOf(value, "planner-denied").length, 0);
  assert.equal(eventsOf(value, "reserve-denied").length, 0);
  const a = value.allocations;
  assert.deepEqual(a.ceilings, [128 * 2 ** 20], "ordinary bridge cap is unchanged");
  assert.ok(a.plannerCharges > 1, pre);
  assert.equal(a.plannerChargedBytes, a.plannerPeak, pre);
  assert.equal(eventsOf(value, "planner-arrays").length, 1, pre);
  assert.equal(eventsOf(value, "planner-arrays")[0].bytes, 750 * 1050 * 9, pre);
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
test("stage budget: genuine control observes allocations, release and unchanged native frames", async () => {
  control = await run();
  successful(control);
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
