// Public native PDF, one bridge, two live pages sharing a real region budget.
// A third actual page uses another budget to check failure isolation. Hooks
// observe allocations/clears only; they supply no proof, pixels, or authority.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
const hash = "45e667125973f594c9797da06cbd9577ecb10fd4bbb2836673c2dddaad7c2e5f";
function once(source, anchor, replacement) {
  assert.equal(
    source.split(anchor).length,
    2,
    "composition retained observation anchor changed: " + anchor,
  );
  return source.replace(anchor, replacement);
}
const retainedObserver = {
  name: "public-composition-retained-observer",
  enforce: "pre",
  transform(source, id) {
    if (id.split("?")[0] !== resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts"))
      return;
    let s = once(
      source,
      "      let composedFlags: Uint8Array | undefined;",
      "      const publicRetainedKey = globalThis.__PUBLIC_COMPOSITION_RETAINED_KEY__;\n      let composedFlags: Uint8Array | undefined;",
    );
    s = once(
      s,
      "      const releaseStrokeBuffers = () => {",
      "      const releaseStrokeBuffers = () => {\n        const publicFlagBytes = composedFlags?.byteLength ?? 0;\n        const publicHadLease = !!compositionRetained;",
    );
    s = once(
      s,
      "        compositionRetained = undefined;",
      "        compositionRetained = undefined;\n        globalThis.__PUBLIC_COMPOSITION_RETAINED__?.({kind:'clear',key:publicRetainedKey,bytes:publicFlagBytes,hadLease:publicHadLease,flagsUndefined:composedFlags===undefined,leaseUndefined:compositionRetained===undefined});",
    );
    s = once(
      s,
      "        composedFlags = new Uint8Array(paints.length);",
      "        composedFlags = new Uint8Array(paints.length);\n        globalThis.__PUBLIC_COMPOSITION_RETAINED__?.({kind:'flags',key:publicRetainedKey,bytes:composedFlags.byteLength,charged:compositionRetained.stats.retainedBytes,paintCount:paints.length});",
    );
    s = once(
      s,
      "              strokeOffLine.set(paint.source.paintId, retained);",
      "              strokeOffLine.set(paint.source.paintId, retained);\n              globalThis.__PUBLIC_COMPOSITION_RETAINED__?.({kind:'stroke',key:publicRetainedKey,bytes:retained.byteLength,charged:retainedLease.stats.retainedBytes});",
    );
    s = once(
      s,
      "          release(regionExtra - region.stats.retainedBytes);",
      "          release(regionExtra - region.stats.retainedBytes);\n          globalThis.__PUBLIC_COMPOSITION_RETAINED__?.({kind:'numeric',key:publicRetainedKey,charged:region.stats.retainedBytes});",
    );
    return { code: s, map: null };
  },
};
let server, browser, origin, cache;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/public-composition-retained-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    plugins: [retainedObserver],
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

for (const mode of ["live-retained-control", "shared-query-failure"]) {
  test(`composition flags retained across actual pages: ${mode}`, async () => {
    const tab = await browser.newPage(),
      external = [],
      errors = [];
    tab.on("pageerror", (error) => errors.push(error.message));
    await tab.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(origin).origin) {
        external.push(url.origin);
        return route.abort();
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public composition retained lifetime</title>",
        });
      return route.continue();
    });
    try {
      await tab.goto(origin);
      const value = await tab.evaluate(async (mode) => {
        const { createTwoPassPixelBridge } =
          await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts");
        const { createPinnedPageReplay } =
          await import("/lib/trace/record-extract/pinned-page-replay.ts");
        const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
        const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
        const B = await import("/lib/trace/record-extract/pixel-region-index.ts");
        const assets = "/trace-pdfjs/6.3.289/",
          pdfjs = await import(assets + "pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
        const shared = B.createPixelRegionBudget(
          mode === "shared-query-failure" ? { queries: 1 } : undefined,
        );
        const independent = B.createPixelRegionBudget();
        const allocations = [],
          pages = [],
          held = [],
          snapshots = [],
          canvases = [],
          contexts = [];
        const clone = (value) => JSON.parse(JSON.stringify(value));
        const errorCode = (fn) => {
          try {
            fn();
            return null;
          } catch (error) {
            return error instanceof Error ? error.message : String(error);
          }
        };
        let loading, bridge, activeContext, currentCalls, report;
        const nativeFill = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function (...args) {
          if (this === activeContext) {
            const t = this.getTransform();
            currentCalls.push({
              args: Array.from(args),
              font: this.font,
              transform: [t.a, t.b, t.c, t.d, t.e, t.f],
            });
          }
          return Reflect.apply(nativeFill, this, args);
        };
        globalThis.__PUBLIC_COMPOSITION_RETAINED__ = (row) => allocations.push({ ...row });
        const charges = (keys) => {
          const rows = allocations.filter((row) => keys.includes(row.key));
          const sum = (kind) =>
            rows.filter((r) => r.kind === kind).reduce((total, r) => total + r.charged, 0);
          return {
            flags: sum("flags"),
            stroke: sum("stroke"),
            numeric: sum("numeric"),
            flagRows: clone(rows.filter((r) => r.kind === "flags")),
            numericCount: rows.filter((r) => r.kind === "numeric").length,
          };
        };
        const liveSnapshot = () => ({
          shared: B.getPixelRegionStats(shared),
          independent: B.getPixelRegionStats(independent),
          sharedCharges: charges(["shared-1", "shared-2"]),
          independentCharges: charges(["independent-3"]),
          clears: clone(allocations.filter((r) => r.kind === "clear" && r.bytes > 0)),
        });
        try {
          // Owner must be issued before this document registers PDF FontFaces.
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
          const pdf = await loading.promise;
          for (let number = 1; number <= 3; number++) {
            const key = number <= 2 ? `shared-${number}` : "independent-3",
              budget = number <= 2 ? shared : independent;
            globalThis.__PUBLIC_COMPOSITION_RETAINED_KEY__ = key;
            const page = await pdf.getPage(number),
              viewport = page.getViewport({ scale: 1 });
            const source = snapshotPdfOperators(
              await page.getOperatorList(),
              pdfjs.OPS.constructPath,
            );
            const sourceBefore = JSON.stringify(source);
            const refs = [
              ...new Set(
                source.fnArray.flatMap((op, i) =>
                  op === pdfjs.OPS.setFont ? [source.argsArray[i][0]] : [],
                ),
              ),
            ];
            await Promise.all(
              refs.map((id) => new Promise((done) => page.commonObjs.get(id, done))),
            );
            const fonts = refs.map((id) => ({
              id,
              bytes: Array.from(page.commonObjs.get(id).data ?? []),
            }));
            const signal = new AbortController().signal,
              replay = createPinnedPageReplay({ page, source, OPS: pdfjs.OPS, viewport, signal });
            const frames = [],
              calls = [];
            const output = await bridge.observePage({
              regionBudget: budget,
              operators: source,
              OPS: pdfjs.OPS,
              viewport,
              signal,
              supportedPaints: "fill-and-stroke",
              supportedClips: "rectangular-end-path",
              supportedGeometry: "source-paths",
              resolveFont: (id) => page.commonObjs.get(id),
              render({ canvas, context, operationsFilter }) {
                canvases.push(canvas);
                contexts.push(context);
                activeContext = context;
                currentCalls = [];
                calls.push(currentCalls);
                const task = replay.render({ canvas, context, operationsFilter });
                return {
                  cancel: () => task.cancel(),
                  promise: task.promise.then(() => {
                    frames.push(
                      new Uint8ClampedArray(
                        context.getImageData(0, 0, canvas.width, canvas.height).data,
                      ),
                    );
                    activeContext = undefined;
                  }),
                };
              },
              getTextPaints: () =>
                collectPageStructure(
                  source,
                  {
                    page: number,
                    width: viewport.width,
                    height: viewport.height,
                    transform: viewport.transform,
                  },
                  pdfjs.OPS,
                  replay.getRecordedBBoxes(),
                ).textPaints ?? [],
            });
            const pixels = output.pixels,
              rows = pixels.assessments;
            const texts = rows.filter((row) => row.source.kind === "text-fill");
            const composed = texts.filter((row) => pixels.composedText(row.source.paintId));
            const id = (composed[0] ?? texts[0])?.source.paintId;
            if (id === undefined) throw Error("NATIVE PREREQUISITE: real text paint missing");
            const nativeSource = rows.find((row) => row.source.paintId === id).source;
            const glyph = output.glyphs.find(
              (g) =>
                g.operatorOrder === nativeSource.operatorOrder &&
                g.glyphOrdinal === nativeSource.glyphOrdinal,
            );
            held.push({ output, pixels, id, composed: pixels.composedText(id) });
            pages.push({
              key,
              number,
              dimensions: [viewport.width, viewport.height],
              passes: pixels.passes,
              finalFrameVerified: pixels.finalFrameVerified,
              composedCount: composed.length,
              chosenComposed: pixels.composedText(id),
              chosenSource: clone(nativeSource),
              glyph: clone(glyph),
              sourceUnchanged: JSON.stringify(source) === sourceBefore,
              fontUnchanged: fonts.every((f) => {
                const now = page.commonObjs.get(f.id).data;
                return (
                  (now?.length ?? 0) === f.bytes.length && f.bytes.every((v, i) => now[i] === v)
                );
              }),
              frameLengths: frames.map((f) => f.length),
              wholeRGBA:
                frames.length === 2 &&
                frames[0].length === frames[1].length &&
                frames[0].every((v, i) => v === frames[1][i]),
              callCounts: calls.map((c) => c.length),
              sameNativeCalls: JSON.stringify(calls[0]) === JSON.stringify(calls[1]),
              paintCount: pixels.paintCount,
            });
            snapshots.push(liveSnapshot());
          }
          const before = liveSnapshot();
          let firstHits = 0;
          held[0].pixels.visit([0, 0, 1, 1], "support", () => firstHits++);
          const afterFirst = B.getPixelRegionStats(shared);
          let failure = null,
            secondHits = 0;
          if (mode === "shared-query-failure")
            failure = errorCode(() =>
              held[1].pixels.visit([0, 0, 1, 1], "support", () => secondHits++),
            );
          else held[1].pixels.visit([0, 0, 1, 1], "support", () => secondHits++);
          // Capture immediate release BEFORE querying either failed page or
          // disposing the bridge; later access must not repair missing cleanup.
          const afterQuery = liveSnapshot();
          const sharedCapabilities = held.slice(0, 2).map((h) => ({
            composedError: errorCode(() => h.pixels.composedText(h.id)),
            getterError: errorCode(() => h.output.pixels),
            assessmentError: errorCode(() => h.pixels.assessments),
          }));
          let otherHits = 0;
          const otherBefore = held[2].pixels.composedText(held[2].id);
          held[2].pixels.visit([0, 0, 1, 1], "support", () => otherHits++);
          const otherAfter = held[2].pixels.composedText(held[2].id);
          const afterOther = liveSnapshot();
          bridge.dispose();
          const afterDispose = liveSnapshot();
          const disposed = held.map((h) => ({
            composed: errorCode(() => h.pixels.composedText(h.id)),
            getter: errorCode(() => h.output.pixels),
          }));
          report = {
            sha256,
            pages,
            snapshots,
            before,
            firstHits,
            afterFirst,
            failure,
            secondHits,
            afterQuery,
            sharedCapabilities,
            otherHits,
            otherBefore,
            otherAfter,
            afterOther,
            afterDispose,
            disposed,
          };
        } finally {
          bridge?.dispose();
          B.disposePixelRegionBudget(shared);
          B.disposePixelRegionBudget(independent);
          await loading?.destroy();
          CanvasRenderingContext2D.prototype.fillText = nativeFill;
          delete globalThis.__PUBLIC_COMPOSITION_RETAINED__;
          delete globalThis.__PUBLIC_COMPOSITION_RETAINED_KEY__;
        }
        return {
          ...report,
          released: canvases.length === 6 && canvases.every((c) => c.width === 0 && c.height === 0),
          restored: contexts.every((c) =>
            ["fillText", "strokeText", "clip", "save", "restore"].every(
              (k) => !Object.hasOwn(c, k),
            ),
          ),
        };
      }, mode);
      const pre = "NATIVE PREREQUISITE NOT ESTABLISHED";
      assert.deepEqual(external, [], pre);
      assert.deepEqual(errors, [], pre);
      assert.equal(value.sha256, hash, pre);
      assert.equal(value.pages.length, 3, pre);
      assert.ok(value.pages[0].composedCount > 0, pre);
      assert.equal(value.pages[0].chosenComposed, true, pre);
      for (const page of value.pages) {
        assert.deepEqual(page.dimensions, [750, 1050], pre);
        assert.equal(page.passes, 2, pre);
        assert.equal(page.finalFrameVerified, true, pre);
        assert.equal(page.wholeRGBA, true, pre);
        assert.deepEqual(page.frameLengths, [750 * 1050 * 4, 750 * 1050 * 4], pre);
        assert.equal(page.sourceUnchanged, true, pre);
        assert.equal(page.fontUnchanged, true, pre);
        assert.equal(page.sameNativeCalls, true, pre);
        assert.ok(page.callCounts[0] > 0, pre);
        assert.equal(page.callCounts[0], page.callCounts[1], pre);
        assert.equal(page.chosenSource.kind, "text-fill", pre);
        assert.equal(page.glyph.operatorOrder, page.chosenSource.operatorOrder, pre);
        assert.equal(page.glyph.glyphOrdinal, page.chosenSource.glyphOrdinal, pre);
        assert.ok(
          page.glyph.paints.some(
            (p) => p.kind === "fill" && p.callOrdinal === page.chosenSource.callOrdinal,
          ),
          pre,
        );
      }
      for (let i = 0; i < value.snapshots.length; i++) {
        const snapshot = value.snapshots[i],
          n = Math.min(i + 1, 2),
          parts = snapshot.sharedCharges;
        assert.equal(parts.flagRows.length, n);
        assert.equal(parts.numericCount, n);
        assert.ok(parts.stroke > 0 && parts.numeric > 0);
        for (const flag of parts.flagRows) {
          const page = value.pages.find((p) => p.key === flag.key);
          assert.equal(flag.bytes, page.paintCount);
          assert.equal(flag.charged, flag.bytes + 32);
        }
        assert.equal(
          snapshot.shared.retainedBytes,
          parts.flags + parts.stroke + parts.numeric,
          "composition flags must be charged in addition to stroke arrays and region runs",
        );
        assert.deepEqual(snapshot.clears, []);
      }
      const otherParts = value.before.independentCharges;
      assert.equal(otherParts.flagRows.length, 1);
      assert.equal(otherParts.numericCount, 1);
      assert.equal(
        value.before.independent.retainedBytes,
        otherParts.flags + otherParts.stroke + otherParts.numeric,
      );
      assert.equal(value.before.shared.queries, 0);
      assert.equal(value.afterFirst.queries, 1);
      assert.ok(value.firstHits > 0);
      assert.ok(value.otherHits > 0);
      assert.equal(value.otherBefore, value.otherAfter);
      assert.equal(
        value.afterQuery.independent.retainedBytes,
        value.before.independent.retainedBytes,
      );
      assert.equal(
        value.afterOther.independent.retainedBytes,
        value.before.independent.retainedBytes,
      );
      assert.equal(value.afterOther.independent.queries, 1);
      if (mode === "shared-query-failure") {
        assert.equal(value.failure, "PDF_RASTER_LIMIT");
        assert.equal(value.secondHits, 0);
        assert.equal(value.afterQuery.shared.retainedBytes, 0);
        assert.equal(value.afterQuery.shared.queries, 1);
        assert.deepEqual(value.afterQuery.clears.map((c) => c.key).sort(), [
          "shared-1",
          "shared-2",
        ]);
        for (const clear of value.afterQuery.clears) {
          const flag = value.before.sharedCharges.flagRows.find((f) => f.key === clear.key);
          assert.equal(clear.bytes, flag.bytes);
          assert.equal(clear.hadLease, true);
          assert.equal(clear.flagsUndefined, true);
          assert.equal(clear.leaseUndefined, true);
        }
        for (const cap of value.sharedCapabilities)
          for (const code of Object.values(cap))
            assert.ok(code, "failed shared page capability must reject");
      } else {
        assert.equal(value.failure, null);
        assert.ok(value.secondHits > 0);
        assert.deepEqual(value.afterQuery.clears, []);
        assert.equal(value.afterQuery.shared.retainedBytes, value.before.shared.retainedBytes);
        for (const cap of value.sharedCapabilities)
          assert.deepEqual(Object.values(cap), [null, null, null]);
      }
      assert.equal(value.afterDispose.shared.retainedBytes, 0);
      assert.equal(value.afterDispose.independent.retainedBytes, 0);
      assert.deepEqual(value.afterDispose.clears.map((c) => c.key).sort(), [
        "independent-3",
        "shared-1",
        "shared-2",
      ]);
      for (const cap of value.disposed) {
        assert.ok(cap.composed);
        assert.ok(cap.getter);
      }
      assert.equal(value.released, true);
      assert.equal(value.restored, true);
    } finally {
      await tab.close();
    }
  });
}
