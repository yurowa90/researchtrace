// Candidate only: explicit lower-quota controls; production modes never lower quotas.
// Candidate shared32M/native lifetime32M; explicit lower-quota 16M/8M controls remain separate.
// Synthetic direct consume is an explicit budget-boundary fault, NOT measured work.
// Raising shared budget doubles its DoS work envelope; a 60s timer cannot hard-preempt synchronous JS.
// Existing mode2-marker-consumer-pretests + witness-container-reuse-pretests remain full consumer gates.
// Individual planner 8M+1: trace-extract-p8-planner-fused-validation / planner-subset-fusion.
// Native/witness 8M+1 standalone regression remains a separate gate, not established by observing limits.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
const replaceOnce = (source, anchor, replacement) => {
  assert.equal(source.split(anchor).length, 2, "peak diagnostic anchor changed");
  return source.replace(anchor, replacement);
};
const lowerModes = new Set(["exact-shared", "small-remainder", "normal"]);
function quotaControl(source, mode, audit) {
  const shared = /const COMPOSITION_VISIT_LIMIT = ([\d_]+),/g;
  const matches = [...source.matchAll(shared)];
  assert.equal(matches.length, 1, "unique shared constant");
  const originalShared = Number(matches[0][1].replaceAll("_", ""));
  assert.ok([16_000_000, 32_000_000].includes(originalShared), "unrecognized shared policy");
  const request =
    /(nativeTransformLifetime: \{\s+limits: \{\s+nodes: 8_000_000,\s+depth: 8_000_000,\s+bytes: Math\.min\(maxPeak, 128 \* 2 \*\* 20\),\s+visits: )([A-Z_]+|[\d_]+)(,)/g;
  const requests = [...source.matchAll(request)];
  assert.equal(requests.length, 1, "unique actual native lifetime request");
  const expr = requests[0][2];
  let originalNative;
  if (/^[\d_]+$/.test(expr)) originalNative = Number(expr.replaceAll("_", ""));
  else {
    const defs = [...source.matchAll(new RegExp("\\b" + expr + " = ([\\d_]+)[,;]", "g"))];
    assert.equal(defs.length, 1, "unique numeric native request definition");
    originalNative = Number(defs[0][1].replaceAll("_", ""));
  }
  assert.ok(
    [8_000_000, 16_000_000, 32_000_000].includes(originalNative),
    "unrecognized native request",
  );
  const lower = lowerModes.has(mode);
  audit.push({
    originalShared,
    originalNative,
    lower,
    changes: lower
      ? Number(originalShared !== 16_000_000) + Number(originalNative !== 8_000_000)
      : 0,
    effectiveShared: lower ? 16_000_000 : originalShared,
    effectiveNative: lower ? 8_000_000 : originalNative,
  });
  if (!lower) return source;
  if (originalShared !== 16_000_000)
    source = source.replace(shared, "const COMPOSITION_VISIT_LIMIT = 16_000_000,");
  if (originalNative !== 8_000_000)
    source = source.replace(request, (_, prefix, _value, suffix) => prefix + "8_000_000" + suffix);
  return source;
}
async function run(mode) {
  const quotaAudit = [];
  const cache = await mkdtemp(resolve(tmpdir(), "p8-composition-shared-"));
  let server, browser;
  try {
    server = await createServer({
      configFile: false,
      root,
      cacheDir: cache,
      optimizeDeps: { noDiscovery: true },
      server: { host: "127.0.0.1", port: 0 },
      logLevel: "error",
      plugins: [
        {
          name: "readonly-helper-reservation-accounting",
          enforce: "pre",
          transform(source, id) {
            const path = id.split("?")[0];
            const before = (anchor, extra) => {
              source = replaceOnce(source, anchor, extra + anchor);
            };
            if (
              mode === "resource-positive" &&
              path.endsWith("/lib/trace/record-extract/page-support.ts")
            ) {
              source = replaceOnce(
                source,
                "  const replay = (member: Member) => {",
                "  const replay = (member: Member) => {\n    globalThis.__PREFIX_COST__?.('attempt');",
              );
              source = replaceOnce(
                source,
                "    light(member);\n  };\n  const reset = () => {",
                "    light(member);\n    globalThis.__PREFIX_COST__?.('complete');\n  };\n  const reset = () => {",
              );
              before(
                "        for (const member of members) replay(member);",
                "        globalThis.__PREFIX_COST__?.('control');\n",
              );
              before(
                "          const batch = batches?.[workIndex];",
                "          globalThis.__PREFIX_COST__?.('batch',workIndex,members,batches?.[workIndex]?.omitted,groups[workIndex]?.members);\n",
              );
              source = replaceOnce(
                source,
                "  const light = (member: Member) => {",
                "  const light = (member: Member) => {\n    globalThis.__PREFIX_COST__?.('light');",
              );
              source = replaceOnce(
                source,
                "  const guard = (currentMember?: Member, deep = true) => {",
                "  const guard = (currentMember?: Member, deep = true) => {\n    globalThis.__PREFIX_COST__?.('guard');",
              );
              before(
                '        phase = "finished";\n        return Object.freeze({\n          get fullRGBAEqual()',
                "        globalThis.__PREFIX_COST__?.('finished',reads,peakBytes,retained,visits);\n",
              );
            } else if (path.endsWith("/lib/trace/record-extract/glyph-ink-observer.ts")) {
              before(
                "          if (!failed) {\n            firstFailure = error;",
                "          globalThis.__SHARED_GLYPH_FAILURE__?.(failed, error, new Error().stack);\n",
              );
            } else if (path.endsWith("/lib/trace/record-extract/native-transform-recipe.ts")) {
              before(
                "  return Object.freeze({\n    stats() {",
                "  globalThis.__SHARED_NATIVE_COUNTER__?.(context,()=>visits);\n",
              );
              before(
                '  const consumeVisits = accounting && data<(count: number) => void>(accounting, "consumeVisits");',
                "  globalThis.__SHARED_ACCOUNTING__?.(context, accounting, input);\n",
              );
            } else if (path.endsWith("/lib/trace/record-extract/sparse-pixel-provenance.ts")) {
              before(
                "    if (bytes > limits.peakBytes - resident)",
                "    globalThis.__SHARED_SPARSE_RESERVE__?.(bytes, resident, limits.peakBytes);\n",
              );
            } else if (path.endsWith("/lib/trace/record-extract/text-composition-plan.ts")) {
              before("  let resident = 0,", "  globalThis.__SHARED_PLANNER__?.(input);\n");
            } else if (path.endsWith("/lib/trace/record-extract/two-pass-pixel-bridge.ts")) {
              source = quotaControl(source, mode, quotaAudit);
              before(
                "                            return witnessPeakLimit + selectedFinishExtra;",
                "                            globalThis.__SHARED_FINISH_SELECTION__?.({extra:selectedFinishExtra,available,ceiling:finishExtraHint});\n",
              );
              before(
                "        if (error instanceof Error && error.message === LIMIT) throw new Error(LIMIT);",
                "        globalThis.__SHARED_CAUGHT__?.(error);\n",
              );
              source = source.replace(
                /throw (new Error\(LIMIT\)|createInternalResourceError\(\))/gu,
                (match, expression, offset) => {
                  const line = source.slice(0, offset).split("\n").length;
                  return `throw (globalThis.__SHARED_LIMIT_SITE__?.(${line}), ${expression})`;
                },
              );
              before("                  consumeVisits(count) {", "");
              source = source.replace(
                "                  consumeVisits(count) {",
                "                  consumeVisits(count) {\n                    globalThis.__SHARED_NATIVE_CONSUME__?.(count, compositionVisits);",
              );
              before(
                "        const visitComposition = () => {",
                "        globalThis.__SHARED_COUNTER__?.(() => compositionVisits);\n",
              );
              before(
                "            plan = planTextCompositions({",
                "            globalThis.__SHARED_BEFORE_PLAN__?.();\n",
              );
              before(
                "          if (!Number.isSafeInteger(witnessVisitLimit) || witnessVisitLimit <= 0)",
                "          globalThis.__SHARED_WITNESS_LIMIT__?.({ limit:witnessVisitLimit, counter:compositionVisits, future:futurePairVisits+paints.length*2+witnessGroups.length*4 });\n",
              );
            } else return;
            return { code: source, map: null };
          },
        },
      ],
    });
    await server.listen();
    const origin = server.resolvedUrls.local[0];
    browser = await chromium.launch({ headless: true });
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
          body: "<!doctype html><title>Peak accounting</title>",
        });
      if (url.pathname.startsWith("/work/")) return route.abort();
      return route.continue();
    });
    await page.goto(origin);
    const report = await page.evaluate(async (mode) => {
      const { createTwoPassPixelBridge } =
        await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts");
      const { createPinnedPageReplay } =
        await import("/lib/trace/record-extract/pinned-page-replay.ts");
      const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
      const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
      const {
        createPixelRegionBudget,
        reservePixelRegionRetained,
        getPixelRegionStats,
        disposePixelRegionBudget,
      } = await import("/lib/trace/record-extract/pixel-region-index.ts");
      const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs");
      const assets = "/trace-pdfjs/6.3.289/";
      pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
      const bridge = createTwoPassPixelBridge(document),
        canvases = [],
        budget = createPixelRegionBudget();
      const heldBytes = 0;
      const outside = reservePixelRegionRetained(budget, heldBytes);
      const trace = { mode, nativeLimits: [], plans: [], witness: [], snapshots: [] };
      // Observation-only host bookkeeping; never changes a member or omitted set.
      if (mode === "resource-positive") {
        const prefix = (trace.prefixCost = {
          controls: [],
          finishedSessions: [],
          batches: [],
          attempts: 0,
          completions: 0,
          lightCalls: 0,
          guardCalls: 0,
        });
        let active,
          sessionId = 0;
        globalThis.__PREFIX_COST__ = (event, ...args) => {
          if (event === "control") {
            sessionId++;
            active = { sessionId, attempts: 0, completions: 0 };
            prefix.controls.push(active);
          } else if (event === "batch") {
            const [index, members, omitted, groupMembers] = args;
            const ids = members.map((m) => m.paint.id);
            const omittedIds = omitted ? [...omitted] : [...groupMembers];
            const firstOmittedIndex = ids.findIndex((id) => omittedIds.includes(id));
            active = {
              sessionId,
              index,
              memberCount: ids.length,
              omittedIds,
              firstOmittedIndex,
              attempts: 0,
              completions: 0,
            };
            prefix.batches.push(active);
          } else if (event === "attempt" || event === "complete") {
            const key = event === "attempt" ? "attempts" : "completions";
            prefix[key]++;
            if (active) active[key]++;
          } else if (event === "light") prefix.lightCalls++;
          else if (event === "guard") prefix.guardCalls++;
          else if (event === "finished") {
            const [readBytes, peakBytes, retainedBytes, visits] = args;
            prefix.finishedSessions.push({
              sessionId,
              readBytes,
              peakBytes,
              retainedBytes,
              visits,
            });
            active = undefined;
          }
        };
      }
      globalThis.__SHARED_SPARSE_RESERVE__ = (bytes, resident, limit) => {
        if (bytes > limit - resident) trace.sparseDenied = { bytes, resident, limit };
      };
      globalThis.__SHARED_GLYPH_FAILURE__ = (failed, error, stack) => {
        if (!failed)
          trace.firstGlyphFailure = error instanceof Error ? error.stack : typeof error + stack;
      };
      globalThis.__SHARED_CAUGHT__ = (error) => {
        trace.caughtStack = typeof error?.stack === "string" ? error.stack : "UNKNOWN";
      };
      globalThis.__SHARED_LIMIT_SITE__ = (line) => {
        trace.limitSites ??= [];
        trace.limitSites.push(line);
      };
      globalThis.__SHARED_FINISH_SELECTION__ = (row) => (trace.finishSelection = row);
      const accountingByContext = new Map();
      const nativeVisitReaders = [];
      globalThis.__SHARED_NATIVE_COUNTER__ = (ctx, read) => {
        if (accountingByContext.has(ctx)) nativeVisitReaders.push(read);
      };
      let originalOperationStarted = false;
      globalThis.__SHARED_NATIVE_CONSUME__ = (count, counter) => {
        if (originalOperationStarted && ["exact-shared", "exact-shared32"].includes(mode)) {
          trace.realOperationAttempts ??= [];
          trace.realOperationAttempts.push({ count, counter });
        }
      };
      let readCounter,
        actualAccounting,
        injected = false;
      globalThis.__SHARED_COUNTER__ = (read) => {
        readCounter = read;
        trace.counterRegistrations = (trace.counterRegistrations ?? 0) + 1;
      };
      globalThis.__SHARED_ACCOUNTING__ = (ctx, accounting, input) => {
        if (accounting) {
          accountingByContext.set(ctx, accounting);
          trace.nativeLimits.push(input.limits.visits);
        }
      };
      const consumeTo = (value) => {
        trace.beforeFault = readCounter();
        const amount = value - trace.beforeFault;
        if (!Number.isSafeInteger(amount) || amount < 0) throw Error("SHARED_FAULT_PREMISE");
        try {
          actualAccounting.consumeVisits(amount);
          trace.exactAccepted = readCounter();
        } catch (e) {
          trace.faultError = e.message;
          throw e;
        }
      };
      globalThis.__SHARED_BEFORE_PLAN__ = () => {
        if (["small-remainder", "resource-small-remainder"].includes(mode) && !injected) {
          injected = true;
          consumeTo((mode === "resource-small-remainder" ? 32_000_000 : 16_000_000) - 100);
        }
      };
      globalThis.__SHARED_PLANNER__ = (input) =>
        trace.plans.push({ limit: input.limits.visits, counter: readCounter() });
      globalThis.__SHARED_WITNESS_LIMIT__ = (row) => trace.witness.push(row);
      const result = {
        fixture:
          mode === "resource-positive"
            ? "synthetic-resource-depth-24.pdf"
            : "synthetic-mode2-marker-consumer-normal.pdf",
        trace,
      };
      let loading, baselineLoading, baselineCanvas, output;
      try {
        const data = new Uint8Array(
          await (await fetch("/tests/fixtures/record-extract/pdf/" + result.fixture)).arrayBuffer(),
        );
        const options = {
          fontExtraProperties: true,
          isEvalSupported: false,
          verbosity: 0,
          standardFontDataUrl: assets + "standard_fonts/",
          cMapUrl: assets + "cmaps/",
          cMapPacked: true,
          wasmUrl: assets + "wasm/",
        };
        baselineLoading = pdfjs.getDocument({ ...options, data: data.slice() });
        loading = pdfjs.getDocument({ ...options, data: data.slice() });
        const baselinePage = await (await baselineLoading.promise).getPage(2);
        const baselineViewport = baselinePage.getViewport({ scale: 1 });
        baselineCanvas = document.createElement("canvas");
        baselineCanvas.width = baselineViewport.width;
        baselineCanvas.height = baselineViewport.height;
        const baselineContext = baselineCanvas.getContext("2d", { willReadFrequently: true });
        await baselinePage.render({
          canvas: baselineCanvas,
          canvasContext: baselineContext,
          viewport: baselineViewport,
        }).promise;
        const nativeRGBA = baselineContext.getImageData(
          0,
          0,
          baselineCanvas.width,
          baselineCanvas.height,
        ).data;
        result.nativePremise =
          nativeRGBA.some((v, i) => i % 4 !== 3 && v !== 255) &&
          nativeRGBA.every((v, i) => i % 4 !== 3 || v === 255);
        result.nativeBytes = nativeRGBA.length;
        result.frames = [];
        const pdf = await loading.promise,
          actualPage = await pdf.getPage(2);
        const viewport = actualPage.getViewport({ scale: 1 });
        const raw = await actualPage.getOperatorList(),
          source = snapshotPdfOperators(raw, pdfjs.OPS.constructPath);
        result.operators = raw.fnArray.length;
        const refs = new Set();
        raw.fnArray.forEach((op, i) => {
          if (op === pdfjs.OPS.setFont) refs.add(raw.argsArray[i][0]);
        });
        await Promise.all(
          [...refs].map((id) => new Promise((done) => actualPage.commonObjs.get(id, done))),
        );
        const signal = new AbortController().signal;
        const replay = createPinnedPageReplay({
          page: actualPage,
          source,
          OPS: pdfjs.OPS,
          viewport,
          signal,
        });
        output = await bridge.observePage({
          signal,
          regionBudget: budget,
          operators: source,
          OPS: pdfjs.OPS,
          viewport,
          supportedPaints: "fill-and-stroke",
          supportedClips: "rectangular-end-path",
          supportedGeometry: "source-paths",
          resolveFont: (id) => actualPage.commonObjs.get(id),
          render({ canvas, context, operationsFilter }) {
            canvases.push(canvas);
            actualAccounting = accountingByContext.get(context);
            if (!actualAccounting || !readCounter) throw Error("ORIGINAL_ACCOUNTING_PREMISE");
            trace.snapshots.push(readCounter());
            if (["exact-shared", "exact-shared32"].includes(mode) && !injected) {
              injected = true;
              consumeTo(mode === "exact-shared32" ? 32_000_000 : 16_000_000);
              try {
                actualAccounting.consumeVisits(1);
                trace.nextAccepted = true;
              } catch (e) {
                trace.nextError = e.message;
                trace.afterRefusal = readCounter();
              }
            }
            originalOperationStarted = true;
            let task;
            try {
              task = replay.render({ canvas, context, operationsFilter });
            } catch (e) {
              trace.nativeRenderError = e.message;
              throw e;
            }
            return {
              promise: task.promise
                .catch((e) => {
                  trace.nativeRenderError = e.message;
                  throw e;
                })
                .then(() => {
                  const actual = context.getImageData(0, 0, canvas.width, canvas.height).data;
                  result.frames.push(
                    actual.length === nativeRGBA.length &&
                      actual.every((v, i) => v === nativeRGBA[i]),
                  );
                }),
              cancel: () => task.cancel(),
            };
          },
          getTextPaints: () =>
            collectPageStructure(
              source,
              {
                page: 2,
                width: viewport.width,
                height: viewport.height,
                transform: viewport.transform,
              },
              pdfjs.OPS,
              replay.getRecordedBBoxes(),
              { sourceRules: true },
            ).textPaints ?? [],
        });
        result.success = output.pixels.finalFrameVerified;
        result.assessments = output.pixels.assessments.length;
        result.contributing = output.pixels.assessments.filter((a) =>
          output.pixels.glyphGroupContribution(a.paintId),
        ).length;
      } catch (error) {
        result.error = String(error?.message ?? error);
      } finally {
        trace.nativeVisits = nativeVisitReaders.map((read) => read());
        bridge.dispose();
        bridge.dispose();
        result.retainedAfterBridge = getPixelRegionStats(budget).retainedBytes;
        outside.dispose();
        outside.dispose();
        result.retainedAfterOutside = getPixelRegionStats(budget).retainedBytes;
        disposePixelRegionBudget(budget);
        result.heldBytes = heldBytes;
        trace.finalCounter = readCounter?.();
        result.borrowedReleased =
          canvases.length > 0 && canvases.every((c) => c.width === 0 && c.height === 0);
        for (const key of [
          "__PREFIX_COST__",
          "__SHARED_ACCOUNTING__",
          "__SHARED_COUNTER__",
          "__SHARED_BEFORE_PLAN__",
          "__SHARED_PLANNER__",
          "__SHARED_WITNESS_LIMIT__",
          "__SHARED_NATIVE_CONSUME__",
          "__SHARED_NATIVE_COUNTER__",
        ])
          delete globalThis[key];
        await loading?.destroy();
        await baselineLoading?.destroy();
        if (baselineCanvas) {
          baselineCanvas.width = 0;
          baselineCanvas.height = 0;
        }
      }
      return result;
    }, mode);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    assert.equal(quotaAudit.length, 1, "one bridge transform in this isolated Vite graph");
    report.quotaAudit = quotaAudit[0];
    assert.equal(report.quotaAudit.lower, lowerModes.has(mode));
    if (!lowerModes.has(mode)) assert.equal(report.quotaAudit.changes, 0);
    return report;
  } finally {
    await browser?.close();
    await server?.close();
    await rm(cache, { recursive: true, force: true });
  }
}

function productionPolicy(r) {
  assert.equal(r.quotaAudit.lower, false);
  assert.equal(r.quotaAudit.changes, 0);
  assert.equal(r.quotaAudit.effectiveShared, 32_000_000);
  assert.equal(r.quotaAudit.originalNative, 32_000_000);
  assert.equal(r.quotaAudit.effectiveNative, 32_000_000);
  assert.ok(r.trace.nativeLimits.length > 0);
  assert.ok(r.trace.nativeLimits.every((n) => n === 32_000_000));
}
function base(r) {
  assert.equal(r.quotaAudit.lower, true);
  assert.equal(r.quotaAudit.effectiveShared, 16_000_000);
  assert.equal(r.quotaAudit.effectiveNative, 8_000_000);
  console.log("PUBLIC_SHARED_COMPOSITION=" + JSON.stringify(r));
  assert.equal(r.nativePremise, true, "original opaque full-form native baseline");
  assert.ok(r.operators > 100 && r.nativeBytes > 1_000_000);
  assert.equal(r.trace.counterRegistrations, 1, "same bridge counter across both passes/phases");
  assert.equal(r.borrowedReleased, true);
  assert.equal(r.retainedAfterBridge, 0);
  assert.equal(r.retainedAfterOutside, 0);
  assert.ok(r.trace.nativeLimits.length > 0);
  assert.ok(
    r.trace.nativeLimits.every((n) => n === 8_000_000),
    "individual native tracker cap unchanged",
  );
  for (let i = 1; i < r.trace.snapshots.length; i++)
    assert.ok(r.trace.snapshots[i] >= r.trace.snapshots[i - 1], "no phase reset/refund");
}
test("lower-quota 16M/8M control: shared exact16M allows original consume; next1 refuses and actual render propagates failure", async () => {
  const r = await run("exact-shared");
  base(r);
  assert.equal(
    r.trace.faultError,
    undefined,
    "SHARED_16M_POLICY_RED: original bridge consume rejects proposed exact16M boundary",
  );
  assert.equal(r.trace.exactAccepted, 16_000_000);
  assert.equal(r.trace.nextAccepted, undefined);
  assert.equal(r.trace.nextError, "PDF_RASTER_LIMIT");
  assert.equal(r.trace.afterRefusal, 16_000_000);
  assert.equal(
    typeof r.trace.nativeRenderError,
    "string",
    "original replay task must propagate subsequent exhausted-budget failure",
  );
  assert.ok(
    r.trace.realOperationAttempts?.some((a) => a.counter === 16_000_000 && a.count > 0),
    "original native operation reaches the exhausted shared callback",
  );
  assert.equal(r.trace.finalCounter, 16_000_000);
  assert.notEqual(r.success, true);
  assert.equal(r.assessments, undefined);
});
test("lower-quota 16M/8M control: planner receives actual smaller shared remainder with no partial result", async () => {
  const r = await run("small-remainder");
  base(r);
  assert.equal(r.trace.faultError, undefined, "SHARED_16M_POLICY_RED");
  assert.equal(r.trace.exactAccepted, 15_999_900);
  assert.equal(r.trace.plans.length, 1);
  assert.equal(r.trace.plans[0].counter, 15_999_900);
  assert.equal(r.trace.plans[0].limit, 100);
  assert.ok(["PDF_RASTER_LIMIT", "PDF_TWO_PASS_PIXELS_NOT_VERIFIED"].includes(r.error));
  assert.notEqual(r.success, true);
  assert.equal(r.assessments, undefined);
});
test("lower-quota 16M/8M control: full-form native integration retains individual planner/witness clamp and actual contribution", async () => {
  const r = await run("normal");
  base(r);
  assert.ok(r.trace.plans.length > 0, "PLANNER_REACHABILITY");
  for (const p of r.trace.plans)
    assert.equal(
      p.limit,
      Math.min(8_000_000, 16_000_000 - p.counter),
      "individual planner clamp uses shared remaining",
    );
  assert.ok(r.trace.witness.length > 0, "WITNESS_REACHABILITY");
  for (const w of r.trace.witness)
    assert.equal(
      w.limit,
      Math.min(8_000_000, 16_000_000 - w.counter - w.future),
      "future pair/consumer work excluded before witness individual clamp",
    );
  assert.ok(r.trace.finishSelection, "FINISH_SELECTION_REACHABILITY");
  assert.equal(
    r.trace.finishSelection.extra,
    Math.min(r.trace.finishSelection.ceiling, Math.floor(r.trace.finishSelection.available / 2)),
    "selection splits actual current headroom without treating past image retention as future workspace",
  );
  assert.equal(r.error, undefined);
  assert.equal(r.success, true);
  assert.deepEqual(r.frames, [true, true]);
  assert.ok(r.assessments > 100);
  assert.ok(r.contributing > 0);
  assert.ok(r.trace.finalCounter <= 16_000_000);
});

// This preserves the old8M work premise; actual work >16M remains a separate pending positive.
test("resource policy native32M supports public depth24 full native oracle", async () => {
  const r = await run("resource-positive");
  productionPolicy(r);
  assert.equal(r.nativePremise, true);
  assert.equal(r.success, true, r.error);
  assert.deepEqual(r.frames, [true, true]);
  assert.ok(r.trace.finalCounter > 16_000_000 && r.trace.finalCounter <= 32_000_000);
  assert.ok(r.trace.nativeLimits.length > 0 && r.trace.nativeLimits.every((n) => n === 32_000_000));
  assert.ok(r.contributing > 0);
  assert.ok(
    r.trace.nativeVisits.some((n) => n > 8_000_000 && n <= 32_000_000),
    "actual native cumulative work must exceed old cap",
  );
  assert.ok(r.trace.plans.length > 0);
  assert.ok(r.trace.witness.length > 0);
  for (const p of r.trace.plans) assert.equal(p.limit, Math.min(8_000_000, 32_000_000 - p.counter));
  for (const w of r.trace.witness)
    assert.equal(w.limit, Math.min(8_000_000, 32_000_000 - w.counter - w.future));
  assert.equal(r.borrowedReleased, true);
  assert.equal(r.retainedAfterBridge, 0);
  assert.equal(r.retainedAfterOutside, 0);
  const p = r.trace.prefixCost;
  assert.ok(
    p.finishedSessions.length > 0 && p.batches.length > 0,
    "completed real witness batches required",
  );
  assert.deepEqual(
    p.finishedSessions.map((s) => s.sessionId),
    p.controls.map((s) => s.sessionId),
  );
  assert.equal(p.attempts, p.completions);
  for (const control of p.controls) assert.equal(control.attempts, control.completions);
  let repeatedPrefix = 0,
    incrementalPrefix = 0,
    previous = 0,
    previousSession = 0;
  for (const b of p.batches) {
    if (b.sessionId !== previousSession) {
      previous = 0;
      previousSession = b.sessionId;
    }
    assert.ok(b.firstOmittedIndex >= 0 && b.firstOmittedIndex < b.memberCount);
    assert.equal(b.attempts, b.completions);
    assert.equal(b.completions, b.memberCount - b.omittedIds.length);
    repeatedPrefix += b.firstOmittedIndex;
    incrementalPrefix +=
      b.firstOmittedIndex >= previous ? b.firstOmittedIndex - previous : b.firstOmittedIndex;
    previous = b.firstOmittedIndex;
  }
  console.log(
    JSON.stringify({
      publicPrefixCostObservation: p,
      estimateOnly: {
        repeatedPrefix,
        incrementalPrefix,
        removableReplayCount: repeatedPrefix - incrementalPrefix,
        excludesCheckpointReadPutGuardsAndPeak: true,
      },
      improvementClaim: false,
    }),
  );
});

test("resource policy exact shared32M admits boundary and rejects next native work", async () => {
  const r = await run("exact-shared32");
  productionPolicy(r);
  assert.equal(r.nativePremise, true);
  assert.equal(r.trace.faultError, undefined);
  assert.equal(r.trace.exactAccepted, 32_000_000);
  assert.equal(r.trace.nextAccepted, undefined);
  assert.equal(r.trace.nextError, "PDF_RASTER_LIMIT");
  assert.equal(r.trace.afterRefusal, 32_000_000);
  assert.ok(r.trace.realOperationAttempts?.some((a) => a.counter === 32_000_000 && a.count > 0));
  assert.equal(r.trace.finalCounter, 32_000_000);
  assert.equal(
    r.error,
    "PDF_RASTER_LIMIT",
    "real native shared failure survives glyph normalization: " +
      r.trace.caughtStack +
      " FIRST=" +
      r.trace.firstGlyphFailure,
  );
  assert.notEqual(r.success, true);
  assert.equal(r.assessments, undefined);
  assert.equal(r.borrowedReleased, true);
  assert.equal(r.retainedAfterBridge, 0);
  assert.equal(r.retainedAfterOutside, 0);
});

test("production shared32M smaller remainder preserves original planner refusal", async () => {
  const r = await run("resource-small-remainder");
  productionPolicy(r);
  assert.equal(r.nativePremise, true);
  assert.equal(r.trace.counterRegistrations, 1);
  assert.equal(r.trace.faultError, undefined);
  assert.equal(r.trace.exactAccepted, 31_999_900);
  assert.equal(r.trace.plans.length, 1);
  assert.equal(r.trace.plans[0].counter, 31_999_900);
  assert.equal(r.trace.plans[0].limit, 100);
  assert.ok(["PDF_RASTER_LIMIT", "PDF_TWO_PASS_PIXELS_NOT_VERIFIED"].includes(r.error));
  assert.notEqual(r.success, true);
  assert.equal(r.assessments, undefined);
  assert.ok(r.trace.finalCounter >= 31_999_900 && r.trace.finalCounter <= 32_000_000);
  assert.equal(r.borrowedReleased, true);
  assert.equal(r.retainedAfterBridge, 0);
  assert.equal(r.retainedAfterOutside, 0);
});
