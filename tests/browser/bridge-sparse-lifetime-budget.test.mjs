import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
const hash = "45e667125973f594c9797da06cbd9577ecb10fd4bbb2836673c2dddaad7c2e5f";

// Public-only stage faults LOWER available bridge budget; no source/native/RGBA
// or proof changes. Working-buffer accounting is not heap/RSS/GC measurement.
// Frame, trace and capture refund policies are outside this regression.
function once(source, anchor, replacement) {
  assert.equal(source.split(anchor).length, 2, `sparse lifetime anchor changed: ${anchor}`);
  return source.replace(anchor, replacement);
}
const lifetimeObserver = {
  name: "public-sparse-lifetime",
  enforce: "pre",
  transform(source, id) {
    const path = id.split("?")[0];
    if (path === resolve(root, "lib/trace/record-extract/sparse-pixel-provenance.ts")) {
      const s = once(
        source,
        '      state = "disposed";\n      revoke();',
        `      state = "disposed";
      revoke();
      globalThis.__SPARSE_LIFE_EVENT__?.({type:'sparse-disposed',latest:latest.size,origins:origins.size,assessments:assessments.length,resident,state});`,
      );
      return { code: s, map: null };
    }
    if (path !== resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts")) return;
    let s = once(
      source,
      "      const maxPeak = PEAK_LIMIT + (imagesEnabled ? 128 * 2 ** 20 : 0);",
      `      let maxPeak = PEAK_LIMIT + (imagesEnabled ? 128 * 2 ** 20 : 0);
      let publicLifePhase='render';`,
    );
    s = once(
      s,
      "      const reserve = (bytes: number) => {\n        if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > maxPeak - resident)\n          throw resourceError();\n        resident += bytes;\n        peak = Math.max(peak, resident);\n        if (measuringPrelude) preludePeak = Math.max(preludePeak, resident);\n      };",
      `      const reserve = (bytes: number) => {
        if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > maxPeak-resident) {
          globalThis.__SPARSE_LIFE_EVENT__?.({type:'reserve-denied',phase:publicLifePhase,bytes,resident,maxPeak,peak,reads,code:LIMIT});
          throw resourceError();
        }
        resident += bytes;
        peak = Math.max(peak, resident);
        if (measuringPrelude) preludePeak = Math.max(preludePeak, resident);
        if(publicLifePhase!=='render')globalThis.__SPARSE_LIFE_EVENT__?.({type:'reserve',phase:publicLifePhase,bytes,resident,maxPeak,peak,reads});
      };`,
    );
    s = once(
      s,
      "      const release = (bytes: number) => {\n        resident -= bytes;\n      };",
      `      const release = (bytes: number) => {
        const before=resident,peakBefore=peak,readsBefore=reads;
        resident -= bytes;
        if(publicLifePhase!=='render')globalThis.__SPARSE_LIFE_EVENT__?.({type:'release',phase:publicLifePhase,bytes,before,resident,maxPeak,peak,peakBefore,reads,readsBefore,sparsePresent:sparse!==undefined});
      };`,
    );
    s = once(
      s,
      "        if (!provenance.finalFrameVerified) reject();",
      `        if (!provenance.finalFrameVerified) reject();
        publicLifePhase='copy';
        globalThis.__SPARSE_LIFE_RAW__?.(provenance);
        globalThis.__SPARSE_LIFE_EVENT__?.({type:'final-verified',resident,maxPeak,peak,reads,compositionVisits,effectVisits,pool:sparsePool});
        if(globalThis.__SPARSE_LIFE_MODE__==='copy-limit') maxPeak=resident;`,
    );
    s = once(
      s,
      "        const assessments = copyOwned(provenance.paints);",
      `        globalThis.__SPARSE_LIFE_EVENT__?.({type:'copy-start',resident,maxPeak,peak,reads,sparsePresent:sparse!==undefined});
        const assessments = copyOwned(provenance.paints);
        globalThis.__SPARSE_LIFE_COPY__?.(assessments,provenance.paints);
        globalThis.__SPARSE_LIFE_EVENT__?.({type:'copy-complete',resident,maxPeak,peak,reads,compositionVisits,effectVisits,rows:assessments.length});
        publicLifePhase='copied';`,
    );
    s = once(
      s,
      "          reserve(regionExtra);",
      `          publicLifePhase='region';
          globalThis.__SPARSE_LIFE_EVENT__?.({type:'region-before',resident,bytes:regionExtra,maxPeak,peak,reads,compositionVisits,effectVisits,sparsePresent:sparse!==undefined,provenancePresent:provenance!==undefined});
          if(globalThis.__SPARSE_LIFE_MODE__==='region-pressure') maxPeak=Math.min(maxPeak,globalThis.__SPARSE_LIFE_CAP__);
          reserve(regionExtra);`,
    );
    s = once(
      s,
      "          release(regionExtra - region.stats.retainedBytes);",
      `          release(regionExtra - region.stats.retainedBytes);
          globalThis.__SPARSE_LIFE_EVENT__?.({type:'region-created',resident,maxPeak,peak,reads,retained:region.stats.retainedBytes});`,
    );
    s = once(
      s,
      "              prior.success = result.preserved;",
      `              prior.success = result.preserved;
              globalThis.__SPARSE_LIFE_EVENT__?.({type:'pair',a:prior.earlierPaintId,b:prior.laterPaintId,preserved:result.preserved,stats:{...result.stats}});`,
    );
    return { code: s, map: null };
  },
};
let server, browser, origin, cache;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/public-sparse-lifetime-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    plugins: [lifetimeObserver],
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

async function run(options = {}) {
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
    const value = await page.evaluate(async ({ mode = "control", cap }) => {
      const { createTwoPassPixelBridge } =
        await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts");
      const { createPinnedPageReplay } =
        await import("/lib/trace/record-extract/pinned-page-replay.ts");
      const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
      const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
      const B = await import("/lib/trace/record-extract/pixel-region-index.ts");
      const budget = B.createPixelRegionBudget();
      const errorCode = (fn) => {
        try {
          fn();
          return null;
        } catch (error) {
          return error.message;
        }
      };
      const assets = "/trace-pdfjs/6.3.289/",
        pdfjs = await import(assets + "pdf.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
      const events = [],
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
      let rawWeak, copyObservation, savedPixels;
      globalThis.__SPARSE_LIFE_MODE__ = mode;
      globalThis.__SPARSE_LIFE_CAP__ = cap;
      globalThis.__SPARSE_LIFE_RAW__ = (provenance) => {
        rawWeak = new WeakRef(provenance);
      };
      globalThis.__SPARSE_LIFE_COPY__ = (owned, raw) => {
        const independent = (a, b) => {
          if (a === null || typeof a !== "object") return Object.is(a, b);
          return (
            a !== b &&
            Object.isFrozen(a) &&
            Object.keys(a).length === Object.keys(b).length &&
            Object.keys(a).every((k) => independent(a[k], b[k]))
          );
        };
        copyObservation = { ownedDeepFrozen: independent(owned, raw), json: JSON.stringify(owned) };
      };
      globalThis.__SPARSE_LIFE_EVENT__ = (row) => {
        if (row.type === "sparse-disposed") {
          // Weak observation does not create a product-owned provenance reference.
          // Dereference only at disposal to verify the old capability is revoked.
          const old = rawWeak?.deref();
          row = {
            ...row,
            oldFound: !!old,
            oldGetterError: old ? errorCode(() => old.paints) : null,
          };
          rawWeak = undefined;
        }
        events.push(row);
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
            regionBudget: budget,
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
        if (output) savedPixels = output.pixels;
        let hits = 0;
        if (savedPixels) savedPixels.visit([0, 0, 1, 1], "support", () => hits++);
        result = {
          copyObservation,
          retainedBeforeDispose: B.getPixelRegionStats(budget).retainedBytes,
          regionHits: hits,
          sha256,
          dimensions: [viewport.width, viewport.height],
          phase,
          events,
          calls,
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
                assessmentJSON: JSON.stringify(output.pixels.assessments),
                layoutJSON: JSON.stringify(output.layoutItems),
                glyphJSON: JSON.stringify(output.glyphs),
                bridgeStats: output.pixels.stats,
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
        delete globalThis.__SPARSE_LIFE_MODE__;
        delete globalThis.__SPARSE_LIFE_CAP__;
        delete globalThis.__SPARSE_LIFE_EVENT__;
        delete globalThis.__SPARSE_LIFE_RAW__;
        delete globalThis.__SPARSE_LIFE_COPY__;
      }
      return {
        ...result,
        retainedAfterDispose: B.getPixelRegionStats(budget).retainedBytes,
        disposedQuery: savedPixels ? errorCode(() => savedPixels.composedText(855)) : null,
        released: canvases.every((c) => c.width === 0 && c.height === 0),
      };
    }, options);
    assert.deepEqual(external, [], "public fixture requested an external origin");
    assert.deepEqual(errors, [], "browser page error");
    return value;
  } finally {
    await page.close();
  }
}

const select = (value, type) => value.events.filter((e) => e.type === type);
const pre = "NATIVE PREREQUISITE NOT ESTABLISHED";
function poolOf(v) {
  const pool = select(v, "final-verified")[0]?.pool;
  assert.ok(Number.isSafeInteger(pool) && pool > 0 && pool <= 64 * 2 ** 20, pre);
  return pool;
}
function nativePrerequisites(v) {
  assert.equal(v.sha256, hash, pre);
  assert.deepEqual(v.dimensions, [750, 1050], pre);
  assert.equal(v.sourceUnchanged, true, pre);
  assert.equal(v.phase, 2, pre);
  assert.deepEqual(v.frameLengths, [750 * 1050 * 4, 750 * 1050 * 4], pre);
  assert.equal(v.wholeRGBA, true, pre);
  assert.ok(v.calls[0].length > 0, pre);
  assert.deepEqual(v.calls[0], v.calls[1], pre);
  assert.equal(v.released, true);
  assert.equal(v.retainedAfterDispose, 0);
  assert.equal(select(v, "final-verified").length, 1, pre);
  assert.ok(select(v, "pair").length >= 33, pre);
  assert.ok(
    select(v, "pair").every((p) => p.preserved === true),
    pre,
  );
}
function successful(v) {
  nativePrerequisites(v);
  assert.equal(v.failure, null, JSON.stringify(select(v, "reserve-denied")));
  assert.equal(v.issued, true);
  assert.equal(v.passes, 2);
  assert.equal(v.finalFrameVerified, true);
  assert.ok(v.regionHits > 0);
  assert.ok(v.retainedBeforeDispose > 0);
  assert.ok(v.disposedQuery);
  assert.equal(v.copyObservation.ownedDeepFrozen, true);
  assert.equal(v.assessmentJSON, v.copyObservation.json);
  assert.deepEqual(
    [855, 856, 857].map((id) => v.compositions[id].composed),
    [true, true, true],
  );
}
function reclaimed(v) {
  const pool = poolOf(v);
  const final = select(v, "final-verified")[0];
  const start = select(v, "copy-start")[0],
    done = select(v, "copy-complete")[0];
  const region = select(v, "region-before")[0];
  assert.ok(start && done && region, pre);
  const index = (type) => v.events.findIndex((e) => e.type === type);
  assert.ok(index("final-verified") < index("copy-start"));
  assert.ok(index("copy-complete") < index("sparse-disposed"));
  assert.ok(index("sparse-disposed") < index("region-before"));
  assert.equal(start.sparsePresent, true, "sparse must remain live during owned copy");
  const prepaid = v.events
    .slice(index("final-verified") + 1, index("copy-start"))
    .filter((e) => e.type === "reserve");
  assert.ok(prepaid.length > 0, "OWNED_ASSESSMENT_COPY_NOT_PREFLIGHTED");
  // A lower bound for output array references only; the implementation must
  // declare its conservative object/scalar/string envelope, not infer heap RSS.
  assert.ok(prepaid.reduce((n, e) => n + e.bytes, 0) >= done.rows * 8);
  const disposal = select(v, "sparse-disposed");
  assert.equal(disposal.length, 1, "sparse owns exactly one successful disposal");
  assert.deepEqual(
    [disposal[0].latest, disposal[0].origins, disposal[0].assessments, disposal[0].resident],
    [0, 0, 0, 0],
  );
  assert.equal(disposal[0].oldFound, true);
  assert.ok(disposal[0].oldGetterError, "original provenance capability must revoke");
  const refunds = select(v, "release").filter((e) => e.bytes === pool);
  assert.equal(refunds.length, 1, "SPARSE_POOL_MUST_BE_REFUNDED_ONCE");
  const refund = refunds[0];
  assert.ok(v.events.indexOf(refund) > index("sparse-disposed"));
  assert.ok(v.events.indexOf(refund) < index("region-before"));
  assert.equal(refund.sparsePresent, false, "drop bridge sparse reference before refund");
  assert.equal(region.sparsePresent, false);
  assert.equal(
    region.provenancePresent,
    false,
    "drop original provenance before region allocation",
  );
  assert.equal(refund.before - refund.resident, pool);
  assert.equal(refund.peak, refund.peakBefore);
  assert.equal(refund.reads, refund.readsBefore);
  for (const e of select(v, "release")) assert.ok(e.resident >= 0);
  assert.ok(region.peak >= final.peak, "historical peak cannot be refunded");
  assert.ok(region.reads >= final.reads);
  assert.ok(region.compositionVisits >= final.compositionVisits);
  assert.ok(region.effectVisits >= final.effectVisits);
}
let control, regionCap;
test("sparse lifetime: genuine final verification and owned copy precede early disposal/refund", async () => {
  control = await run();
  successful(control);
  const region = select(control, "region-before")[0];
  assert.ok(region, pre);
  // Reconstruct the old overlap from actual allocation observation on either
  // implementation. Only this later stage receives a LOWER test ceiling.
  const pool = poolOf(control);
  const concurrent = region.resident + (region.sparsePresent ? 0 : pool) + region.bytes;
  const sequential = concurrent - pool;
  regionCap = Math.floor((sequential + concurrent) / 2);
  assert.ok(sequential < regionCap && regionCap < concurrent && regionCap < 128 * 2 ** 20, pre);
  console.log(
    "PUBLIC_SPARSE_LIFETIME_STAGE",
    JSON.stringify({ concurrent, sequential, regionCap, regionBytes: region.bytes }),
  );
  reclaimed(control);
});
test("sparse lifetime: no owned assessment copy is allocated without prepaid budget", async () => {
  const value = await run({ mode: "copy-limit" });
  nativePrerequisites(value);
  assert.equal(value.issued, false);
  assert.equal(value.failure, "PDF_RASTER_LIMIT");
  const denied = select(value, "reserve-denied");
  assert.equal(denied.length, 1);
  assert.equal(denied[0].maxPeak, denied[0].resident);
  assert.ok(denied[0].bytes > 0);
  assert.equal(
    select(value, "copy-start").length,
    0,
    "OWNED_ASSESSMENT_COPY_RAN_BEFORE_BUDGET_CHECK",
  );
  assert.equal(select(value, "copy-complete").length, 0);
  assert.equal(denied[0].phase, "copy");
  assert.equal(select(value, "region-before").length, 0);
  assert.equal(select(value, "sparse-disposed").length, 1);
  assert.ok(select(value, "sparse-disposed")[0].oldGetterError);
  assert.equal(
    value.retainedBeforeDispose,
    0,
    "failed page must release retained leases before bridge.dispose",
  );
});
test("sparse lifetime: released pool makes room for genuine region allocation at lower stage cap", async () => {
  assert.ok(control && regionCap, pre);
  const value = await run({ mode: "region-pressure", cap: regionCap });
  nativePrerequisites(value);
  assert.deepEqual(value.calls, control.calls);
  assert.deepEqual(value.frameHashes, control.frameHashes);
  if (!value.issued) {
    const denied = select(value, "reserve-denied");
    assert.equal(denied.length, 1, "expected the real region reserve to reject");
    assert.equal(denied[0].phase, "region");
    assert.equal(denied[0].maxPeak, regionCap);
    assert.ok(denied[0].resident + denied[0].bytes > regionCap);
    assert.equal(select(value, "region-before")[0].sparsePresent, true);
    console.log("PUBLIC_SPARSE_REGION_LIMIT", JSON.stringify(denied[0]));
  }
  successful(value);
  reclaimed(value);
  assert.deepEqual(value.compositions, control.compositions);
  assert.equal(value.assessmentJSON, control.assessmentJSON);
  assert.equal(value.layoutJSON, control.layoutJSON);
  assert.equal(value.glyphJSON, control.glyphJSON);
  assert.deepEqual(select(value, "pair"), select(control, "pair"));
  assert.equal(value.bridgeStats.readBytes, control.bridgeStats.readBytes);
  assert.equal(value.bridgeStats.peakBytes, control.bridgeStats.peakBytes);
  assert.equal(
    select(value, "final-verified")[0].maxPeak,
    128 * 2 ** 20,
    "ordinary cap was not changed",
  );
  assert.equal(select(value, "region-created")[0].maxPeak, regionCap);
});
