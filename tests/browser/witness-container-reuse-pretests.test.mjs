// Public full-form normal PDF through original pinned native bridge.
// Sideband observes private receipt access; negative cases alone resize its native canvas.
// No source operators, limits, return values or proof booleans are substituted.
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
  assert.equal(source.split(anchor).length, 2, "WITNESS_OBSERVATION_ANCHOR_CHANGED");
  return source.replace(anchor, replacement);
};
async function run(mode) {
  const cache = await mkdtemp(resolve(tmpdir(), "p8-witness-reuse-"));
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
          name: "witness-receipt-observation-and-explicit-negative-fault",
          enforce: "pre",
          transform(source, id) {
            if (!id.split("?")[0].endsWith("/lib/trace/record-extract/page-support.ts")) return;
            const start = source.indexOf("export function beginCapturedGroupWitnessObservation(");
            assert.ok(start > 0, "WITNESS_FUNCTION_ANCHOR");
            const prefix = source.slice(0, start);
            source = source.slice(start);
            const emit = (stage, extra = "") =>
              `globalThis.__WITNESS_REUSE__?.("${stage}", { visits, ${extra} }, context);`;
            source = replaceOnce(
              source,
              '        phase = "finished";',
              '        phase = "finished";\n' +
                emit(
                  "finished",
                  "n: members.length, groups: groups.map(g => ({ id:g.id, members:[...g.members], count:g.witnesses.length })), readLimit, peakBytes, visitLimit",
                ),
            );
            for (const name of [
              "fullRGBAEqual",
              "groups",
              "groupId",
              "status",
              "differentWitnessPixels",
              "checkedWitnessPixels",
              "outsideWitness",
            ]) {
              const scalar = !["fullRGBAEqual", "groups"].includes(name);
              const indent = scalar ? "                " : "            ";
              const anchor = `get ${name}() {\n${indent}access();`;
              source = replaceOnce(
                source,
                anchor,
                `get ${name}() {\n${indent}` +
                  emit(name + ".before", scalar ? "id," : "") +
                  `\n${indent}access();\n${indent}` +
                  emit(name + ".after", scalar ? "id, count, difference," : ""),
              );
            }
            source = replaceOnce(
              source,
              "  const identity = (member: Member) => {",
              '  const identity = (member: Member) => {\n    if (phase === "finished") ' +
                emit("identity"),
            );
            source = replaceOnce(
              source,
              "  const pureIdentity = (member: Member) => {",
              '  const pureIdentity = (member: Member) => {\n    if (phase === "finished") ' +
                emit("pureIdentity"),
            );
            source = prefix + source;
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
      const report = { mode, accesses: [], identities: 0, pureIdentities: 0, injected: 0 };
      let arraySeen = false;
      globalThis.__WITNESS_REUSE__ = (stage, row, context) => {
        if (stage === "identity") {
          report.identities++;
          return;
        }
        if (stage === "pureIdentity") {
          report.pureIdentities++;
          return;
        }
        if (stage === "finished") {
          report.receipt = row;
          return;
        }
        if (stage === "groups.after") arraySeen = true;
        const scalar = row.id !== undefined;
        report.accesses.push({
          stage,
          ...row,
          identities: report.identities,
          pureIdentities: report.pureIdentities,
        });
        if (
          scalar &&
          stage.endsWith(".before") &&
          arraySeen &&
          !report.injected &&
          (mode === "first-resize" ||
            (mode === "last-resize" && row.id === report.receipt.groups.at(-1).id))
        ) {
          report.injected++;
          report.fault = { id: row.id, stage, widthBefore: context.canvas.width };
          context.canvas.width += 1; // Negative only: real native resize, no proof/boolean injection.
          report.fault.widthAfter = context.canvas.width;
        }
      };
      const result = { fixture: "synthetic-mode2-marker-consumer-normal.pdf", report };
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
            const task = replay.render({ canvas, context, operationsFilter });
            return {
              promise: task.promise.then(() => {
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
        result.proofs = report.receipt.groups.map((g) => ({
          id: g.id,
          values: g.members.map((id) => output.pixels.glyphGroupContribution(id)),
        }));
      } catch (error) {
        result.error = String(error?.message ?? error);
      } finally {
        bridge.dispose();
        bridge.dispose();
        if (output) {
          try {
            void output.pixels.assessments;
            result.revoked = false;
          } catch {
            result.revoked = true;
          }
        }
        result.retainedAfterBridge = getPixelRegionStats(budget).retainedBytes;
        outside.dispose();
        outside.dispose();
        result.retainedAfterOutside = getPixelRegionStats(budget).retainedBytes;
        disposePixelRegionBudget(budget);
        result.heldBytes = heldBytes;

        result.borrowedReleased =
          canvases.length > 0 && canvases.every((c) => c.width === 0 && c.height === 0);
        delete globalThis.__WITNESS_REUSE__;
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
    return report;
  } finally {
    await browser?.close();
    await server?.close();
    await rm(cache, { recursive: true, force: true });
  }
}

function premise(r) {
  console.log(
    "PUBLIC_WITNESS_CONTAINER=" +
      JSON.stringify({
        mode: r.report.mode,
        error: r.error,
        success: r.success,
        nativePremise: r.nativePremise,
        frames: r.frames,
        receipt: r.report.receipt,
        accessCount: r.report.accesses.length,
        groupsGetterCalls: r.report.accesses.filter((a) => a.stage === "groups.after").length,
        accessesTail: r.report.accesses.slice(-16),
        injected: r.report.injected,
        fault: r.report.fault,
        cleanup: [r.borrowedReleased, r.retainedAfterBridge, r.retainedAfterOutside],
      }),
  );
  assert.equal(
    r.nativePremise,
    true,
    "NATIVE_PREMISE: independent opaque full-form baseline with ink",
  );
  assert.ok(r.operators > 100 && r.nativeBytes > 1_000_000, "FULLFORM_PREMISE");
  assert.deepEqual(
    r.frames,
    [true, true],
    "NATIVE_PREMISE: both original native frames equal independent baseline before consumer faults",
  );
  assert.ok(
    r.report.receipt?.groups.length > 1,
    "RECEIPT_PREMISE: actual finish completed with multiple groups",
  );
  assert.ok(r.report.receipt.n > 100);
  assert.ok(r.report.receipt.readLimit >= r.nativeBytes * 3);
  assert.ok(r.report.receipt.peakBytes <= 128 * 2 ** 20);
  assert.ok(r.report.receipt.visitLimit <= 8_000_000);
  assert.equal(r.borrowedReleased, true);
  assert.equal(r.retainedAfterBridge, 0);
  assert.equal(r.retainedAfterOutside, 0);
}
function guarded(r, access) {
  const name = access.stage.slice(0, -6);
  const index = r.report.accesses.indexOf(access);
  const before = r.report.accesses[index - 1];
  assert.equal(before.stage, name + ".before");
  assert.equal(before.id, access.id);
  assert.equal(
    access.identities - before.identities,
    r.report.receipt.n,
    "actual deep native identity traversal remains",
  );
  assert.equal(
    access.pureIdentities - before.pureIdentities,
    r.report.receipt.n,
    "actual post-native pure identity traversal remains",
  );
  assert.ok(access.visits > before.visits);
}
test("full-form witness consumer reads immutable groups once and keeps scalar guards", async () => {
  const r = await run("normal");
  premise(r);
  const after = r.report.accesses.filter((a) => a.stage.endsWith(".after"));
  for (const a of after) guarded(r, a);
  for (const g of r.report.receipt.groups) {
    for (const key of [
      "groupId",
      "checkedWitnessPixels",
      "outsideWitness",
      "status",
      "differentWitnessPixels",
    ])
      assert.ok(
        after.some((a) => a.id === g.id && a.stage === key + ".after"),
        "SCALAR_PREMISE: original receipt evidence consumed",
      );
  }
  assert.equal(after.filter((a) => a.stage === "fullRGBAEqual.after").length, 1);
  const groupsCalls = after.filter((a) => a.stage === "groups.after").length;
  assert.equal(
    groupsCalls,
    1,
    "WITNESS_CONTAINER_REUSE_RED: repeated groups access repeats entire native manifest guard",
  );
  assert.equal(
    r.error,
    undefined,
    "FULLFORM_GATE: no budget or consumer failure hidden by lower getter count",
  );
  assert.equal(r.success, true);
  assert.ok(r.proofs.length > 1);
  const witnessed = after.filter(
    (a) => a.stage === "differentWitnessPixels.after" && a.difference > 0,
  );
  assert.ok(witnessed.length > 0, "PROOF_PREMISE: at least one actual native omission witness");
  for (const a of witnessed) assert.ok(r.proofs.find((p) => p.id === a.id).values.every(Boolean));
  assert.equal(r.revoked, true);
});
for (const mode of ["first-resize", "last-resize"])
  test(`${mode}: cached container cannot bypass next scalar guard or publish partial proof`, async () => {
    const r = await run(mode);
    premise(r);
    assert.equal(r.report.injected, 1, "FAULT_PREMISE: real resize after groups acquisition");
    assert.equal(r.report.fault.widthAfter, r.report.fault.widthBefore + 1);
    assert.ok(
      [
        "PDF_CAPTURED_GROUP_WITNESS_NOT_VERIFIED",
        "PDF_TWO_PASS_PIXELS_NOT_VERIFIED",
        "PDF_GLYPH_INK_NOT_VERIFIED",
      ].includes(r.error),
    );
    assert.notEqual(r.success, true);
    assert.equal(r.proofs, undefined, "no partial bridge proof published");
    const fault = r.report.fault;
    assert.ok(
      !r.report.accesses.some(
        (a) => a.id === fault.id && a.stage === fault.stage.replace(".before", ".after"),
      ),
      "faulting scalar never returned successfully",
    );
    if (mode === "last-resize") {
      const done = new Set(
        r.report.accesses
          .filter((a) => a.stage === "differentWitnessPixels.after")
          .map((a) => a.id),
      );
      assert.equal(
        done.size,
        r.report.receipt.groups.length - 1,
        "all earlier groups consumed before last-group revocation",
      );
      assert.equal(fault.id, r.report.receipt.groups.at(-1).id);
    }
  });
