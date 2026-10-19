// Public native PDF only. The sole fault is a LOWER bridge peak ceiling before
// paint 855. Hooks forward observations; they never supply paints/pixels/proof.
// Independent frozen fc80377 helper observations: 855->856 peak 6,300,212;
// 856->857 peak 6,300,304 (28/168 read bytes; 9/31 visits respectively).
// Shared document retained leases are deliberately a separate follow-up test.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
const hash = "45e667125973f594c9797da06cbd9577ecb10fd4bbb2836673c2dddaad7c2e5f";
// Bound-support fixed-field snapshots retain an additional 512 bytes per live probe.
const independentPeak = [6_300_212 + 512, 6_300_304 + 512];
// Independent actual helper observations on frozen fc80377, before canonical
// producer endpoints admitted more pairs. Never derive this retained baseline
// from current planner output/slot metadata. Entries are [earlier, later, pixels].
const genuineBaselinePairs = [
  [379, 380, 1],
  [410, 411, 3],
  [440, 441, 3],
  [485, 486, 3],
  [500, 501, 3],
  [532, 533, 1],
  [646, 647, 3],
  [712, 713, 2],
  [723, 724, 2],
  [733, 734, 1],
  [746, 747, 1],
  [780, 781, 1],
  [792, 793, 1],
  [797, 798, 1],
  [799, 800, 1],
  [802, 803, 7],
  [807, 808, 7],
  [815, 816, 2],
  [817, 818, 4],
  [819, 820, 1],
  [825, 826, 4],
  [827, 828, 2],
  [846, 847, 1],
  [852, 853, 1],
  [855, 856, 1],
  [856, 857, 4],
  [859, 860, 1],
  [864, 865, 1],
  [867, 868, 6],
  [874, 875, 4],
  [878, 879, 2],
  [882, 883, 1],
  [885, 886, 1],
];
function once(source, anchor, replacement) {
  assert.equal(
    source.split(anchor).length,
    2,
    `public budget observation anchor changed: ${anchor}`,
  );
  return source.replace(anchor, replacement);
}
const reservationObserver = {
  name: "public-native-composition-budget",
  enforce: "pre",
  transform(source, id) {
    if (id.split("?")[0] !== resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts"))
      return;
    let s = once(
      source,
      "      const maxPeak = PEAK_LIMIT + (imagesEnabled ? 128 * 2 ** 20 : 0);",
      "      let maxPeak = PEAK_LIMIT + (imagesEnabled ? 128 * 2 ** 20 : 0);\n      let publicBudgetPair: number | undefined;",
    );
    s = once(
      s,
      "      const reserve = (bytes: number) => {\n        if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > maxPeak - resident)\n          throw new Error(LIMIT);\n        resident += bytes;\n        peak = Math.max(peak, resident);\n      };",
      `      const reserve = (bytes: number) => {
        globalThis.__PUBLIC_BUDGET_EVENT__?.({type:'reserve-attempt', pair:publicBudgetPair, bytes, resident, maxPeak});
        if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > maxPeak - resident) {
          globalThis.__PUBLIC_BUDGET_EVENT__?.({type:'reserve-denied', pair:publicBudgetPair, bytes, resident, maxPeak, code:LIMIT});
          throw new Error(LIMIT);
        }
        resident += bytes;
        peak = Math.max(peak, resident);
        globalThis.__PUBLIC_BUDGET_EVENT__?.({type:'reserve-accepted', pair:publicBudgetPair, bytes, resident, maxPeak});
      };`,
    );
    s = once(
      s,
      "        const closeProbe = (pair: Pair) => {\n          pair.probe?.dispose();",
      `        const closeProbe = (pair: Pair) => {
          const publicWasLive = !!pair.probe;
          pair.probe?.dispose();
          if(publicWasLive) globalThis.__PUBLIC_BUDGET_EVENT__?.({type:'disposed',a:pair.earlierPaintId,b:pair.laterPaintId});`,
    );
    s = once(
      s,
      "          if (next) {\n            next.guardA = event.assertBoundFont;",
      `          if (next) {
            publicBudgetPair = next.earlierPaintId;
            if(next.earlierPaintId===855) {
              const priorMaxPeak = maxPeak;
              if(globalThis.__PUBLIC_BUDGET_LOWER__===true)
                maxPeak = Math.min(maxPeak, resident + 6_300_304 + 512 + 100_000);
              globalThis.__PUBLIC_BUDGET_EVENT__?.({type:'chain-start',resident,maxPeak,priorMaxPeak});
            }
            globalThis.__PUBLIC_BUDGET_EVENT__?.({type:'probe-before',a:next.earlierPaintId,b:next.laterPaintId,pixels:Array.from(next.pixels),resident,maxPeak});
            next.guardA = event.assertBoundFont;`,
    );
    s = once(
      s,
      "              next.probe = beginSupportBoundContributionProbe({",
      "              globalThis.__PUBLIC_BUDGET_EVENT__?.({type:'helper-enter',a:next.earlierPaintId,b:next.laterPaintId});\n              next.probe = beginSupportBoundContributionProbe({",
    );
    s = once(
      s,
      "            compositionVisits += visits;\n            charge(readBytes);\n            reserve(helperPeak);",
      `            const publicReadsBefore = reads, publicVisitsBefore = compositionVisits;
            compositionVisits += visits;
            charge(readBytes);
            globalThis.__PUBLIC_BUDGET_EVENT__?.({type:'probe-charge',a:next.earlierPaintId,b:next.laterPaintId,
              readBefore:publicReadsBefore,readAfter:reads,visitBefore:publicVisitsBefore,visitAfter:compositionVisits});
            reserve(helperPeak);`,
    );
    s = once(
      s,
      "                limits: { readBytes, peakBytes: helperPeak, visits },\n              });",
      "                limits: { readBytes, peakBytes: helperPeak, visits },\n              });\n              globalThis.__PUBLIC_BUDGET_EVENT__?.({type:'begun',a:next.earlierPaintId,b:next.laterPaintId});",
    );
    s = once(
      s,
      "            });\n            event.assertBoundFont();\n          }\n          prior?.guardA?.();\n          first.output.assertSourceFonts();\n        };\n        const probeAfter",
      "            });\n            publicBudgetPair = undefined;\n            event.assertBoundFont();\n          }\n          prior?.guardA?.();\n          first.output.assertSourceFonts();\n        };\n        const probeAfter",
    );
    s = once(
      s,
      "              prior.success = result.preserved;",
      "              prior.success = result.preserved;\n              globalThis.__PUBLIC_BUDGET_EVENT__?.({type:'finished',a:prior.earlierPaintId,b:prior.laterPaintId,success:result.preserved,stats:{...result.stats}});",
    );
    s = once(
      s,
      "        const verification = await run(1);",
      "        globalThis.__PUBLIC_BUDGET_EVENT__?.({type:'planned',pairs:plan.pairs.map(p=>({a:p.earlierPaintId,b:p.laterPaintId,pixels:Array.from(p.pixels)}))});\n        const verification = await run(1);",
    );
    s = once(
      s,
      "                beforeNative(event) {\n                  if (pass === 1) probeBefore(event, paintAt);",
      "                beforeNative(event) {\n                  globalThis.__PUBLIC_BUDGET_NATIVE__?.(pass,paintAt,event);\n                  if (pass === 1) probeBefore(event, paintAt);",
    );
    return { code: s, map: null };
  },
};
let server, browser, origin, cache;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/public-composition-budget-"));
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

for (const kind of ["control", "simultaneous-peak"]) {
  test(`actual bridge composition budget: ${kind}`, async () => {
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
      const value = await page.evaluate(async (kind) => {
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
          live = new Set(),
          nativeEvents = [],
          calls = [[], []],
          frames = [],
          canvases = [];
        let maxLive = 0,
          phase = 0,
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
        globalThis.__PUBLIC_BUDGET_LOWER__ = kind === "simultaneous-peak";
        globalThis.__PUBLIC_BUDGET_EVENT__ = (row) => {
          if (row.type === "begun") {
            live.add(row.a);
            maxLive = Math.max(maxLive, live.size);
          }
          if (row.type === "disposed") live.delete(row.a);
          if (!row.type.startsWith("reserve-") || row.pair === 855 || row.pair === 856)
            events.push({ ...row, live: [...live] });
        };
        globalThis.__PUBLIC_BUDGET_NATIVE__ = (pass, id, event) => {
          if (id >= 855 && id <= 857)
            nativeEvents.push({
              pass,
              id,
              key: callKey(event.context, event.args),
              source: {
                operatorOrder: event.operatorOrder,
                glyphOrdinal: event.glyphOrdinal,
                unicode: event.glyph.unicode,
              },
              nativeCountBefore: calls[pass].length,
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
                      new Uint8ClampedArray(
                        ctx.getImageData(0, 0, canvas.width, canvas.height).data,
                      ),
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
            maxLive,
            pending: live.size,
            sourceUnchanged: JSON.stringify(source) === sourceBefore,
            issued: !!output,
            failure: failure ?? null,
            frameLengths: frames.map((f) => f.length),
            wholeRGBA:
              frames.length === 2 &&
              frames[0].length === frames[1].length &&
              frames[0].every((v, i) => v === frames[1][i]),
            ...(output
              ? {
                  passes: output.pixels.passes,
                  finalFrameVerified: output.pixels.finalFrameVerified,
                  chain: [855, 856, 857].map((id) => ({
                    id,
                    source: output.pixels.assessments[id].source,
                    composed: output.pixels.composedText(id),
                  })),
                }
              : {}),
          };
        } finally {
          bridge?.dispose();
          await loading?.destroy();
          CanvasRenderingContext2D.prototype.fillText = nativeFill;
          delete globalThis.__PUBLIC_BUDGET_LOWER__;
          delete globalThis.__PUBLIC_BUDGET_EVENT__;
          delete globalThis.__PUBLIC_BUDGET_NATIVE__;
        }
        return {
          ...result,
          pendingAfterDispose: live.size,
          released: canvases.every((c) => c.width === 0 && c.height === 0),
        };
      }, kind);
      const pre = "NATIVE PREREQUISITE NOT ESTABLISHED";
      assert.deepEqual(external, [], pre);
      assert.deepEqual(errors, [], pre);
      assert.equal(value.sha256, hash, pre);
      assert.deepEqual(value.dimensions, [750, 1050], pre);
      assert.equal(value.phase, 2, pre);
      assert.equal(value.sourceUnchanged, true, pre);
      const select = (type) => value.events.filter((e) => e.type === type);
      const planned = select("planned");
      assert.equal(planned.length, 1, pre);
      const plannedPairs = planned[0].pairs;
      assert.equal(
        new Set(plannedPairs.map((p) => `${p.a}/${p.b}`)).size,
        plannedPairs.length,
        pre,
      );
      for (const [a, b, pixels] of genuineBaselinePairs) {
        const retained = plannedPairs.filter((p) => p.a === a && p.b === b);
        assert.equal(retained.length, 1, `${pre}: genuine baseline pair ${a}/${b} missing`);
        assert.equal(retained[0].pixels.length, pixels, pre);
      }
      const chain = planned[0].pairs.filter((p) => p.a === 855 || p.a === 856);
      assert.deepEqual(
        chain.map((p) => [p.a, p.b, p.pixels.length]),
        [
          [855, 856, 1],
          [856, 857, 4],
        ],
        pre,
      );
      const first = value.nativeEvents.filter((e) => e.pass === 0);
      assert.deepEqual(
        first.map((e) => e.id),
        [855, 856, 857],
        pre,
      );
      assert.equal(new Set(first.map((e) => e.source.operatorOrder)).size, 1, pre);
      assert.equal(first[1].source.glyphOrdinal, first[0].source.glyphOrdinal + 1, pre);
      assert.equal(first[2].source.glyphOrdinal, first[1].source.glyphOrdinal + 1, pre);
      assert.equal(value.frameLengths[0], 750 * 1050 * 4, pre);
      assert.equal(value.pending, 0);
      assert.equal(value.pendingAfterDispose, 0);
      assert.equal(value.released, true);
      if (kind === "control") {
        assert.equal(value.failure, null);
        assert.equal(value.issued, true);
        assert.equal(value.passes, 2);
        assert.equal(value.finalFrameVerified, true);
        assert.equal(value.wholeRGBA, true);
        assert.deepEqual(value.calls[0], value.calls[1], pre);
        assert.deepEqual(
          value.chain.map((r) => r.composed),
          [true, true, true],
        );
        const pairIDs = (rows) =>
          rows.map((row) => [row.a, row.b]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        for (const type of ["helper-enter", "begun", "finished", "disposed", "probe-charge"])
          assert.deepEqual(
            pairIDs(select(type)),
            pairIDs(plannedPairs),
            `every actual planned pair must have exactly one ${type} event`,
          );
        assert.ok(select("finished").every((p) => p.success === true));
        assert.equal(value.maxLive, 2);
        const charges = select("probe-charge"),
          finishes = select("finished");
        for (let i = 0; i < charges.length; i++) {
          const charge = charges[i],
            done = finishes.find((row) => row.a === charge.a);
          assert.ok(done);
          assert.equal(charge.readAfter - charge.readBefore, done.stats.readBytes);
          assert.equal(charge.visitAfter - charge.visitBefore, done.stats.visits);
          if (i) {
            assert.ok(charge.readBefore >= charges[i - 1].readAfter);
            assert.ok(charge.visitBefore >= charges[i - 1].visitAfter);
          }
        }
        assert.ok(
          select("begun").some((e) => e.a === 856 && e.live.includes(855) && e.live.includes(856)),
        );
        const results = select("finished").filter((e) => e.a === 855 || e.a === 856);
        assert.deepEqual(
          results.map((p) => p.stats),
          [
            { readBytes: 28, peakBytes: independentPeak[0], visits: 9 },
            { readBytes: 168, peakBytes: independentPeak[1], visits: 31 },
          ],
          pre,
        );
        assert.deepEqual(select("reserve-denied"), []);
      } else {
        const start = select("chain-start");
        assert.equal(start.length, 1, pre);
        assert.equal(start[0].maxPeak, start[0].resident + independentPeak[1] + 100_000, pre);
        assert.ok(start[0].maxPeak < start[0].priorMaxPeak, pre);
        assert.ok(start[0].resident + independentPeak[0] <= start[0].maxPeak, pre);
        assert.ok(start[0].resident + independentPeak[1] <= start[0].maxPeak, pre);
        const denied = select("reserve-denied");
        assert.equal(denied.length, 1);
        assert.equal(denied[0].pair, 856);
        assert.equal(denied[0].bytes, independentPeak[1]);
        assert.equal(denied[0].code, "PDF_RASTER_LIMIT");
        assert.deepEqual(denied[0].live, [855]);
        assert.ok(denied[0].resident + independentPeak[1] > denied[0].maxPeak);
        assert.ok(
          denied[0].resident - independentPeak[0] + independentPeak[1] <= denied[0].maxPeak,
          "B alone fits; only A+B coexistence exceeds the lowered ceiling",
        );
        assert.equal(select("helper-enter").filter((e) => e.a === 855).length, 1);
        assert.equal(select("begun").filter((e) => e.a === 855).length, 1);
        assert.equal(
          select("helper-enter").filter((e) => e.a === 856).length,
          0,
          "deny before B helper allocation/read",
        );
        assert.equal(
          select("reserve-accepted").filter((e) => e.pair === 856 && e.bytes === independentPeak[1])
            .length,
          0,
        );
        assert.equal(select("disposed").filter((e) => e.a === 855).length, 1);
        assert.equal(value.issued, false, "budget rejection must issue no successful capability");
        assert.ok(["PDF_RASTER_LIMIT", "PDF_TWO_PASS_PIXELS_NOT_VERIFIED"].includes(value.failure));
        // Existing observer policy may normalize the internal LIMIT, but must
        // still forward the original native B call exactly once and clean up.
        const b = value.nativeEvents.find((e) => e.pass === 1 && e.id === 856);
        assert.ok(b, pre);
        assert.equal(b.key, first[1].key, pre);
        assert.equal(value.calls[1][b.nativeCountBefore], b.key);
        assert.equal(value.calls[1].filter((key) => key === b.key).length, 1);
      }
    } finally {
      await page.close();
    }
  });
}
