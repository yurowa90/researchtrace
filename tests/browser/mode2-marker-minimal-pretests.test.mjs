// Minimal C3-only source/native pretests. Original full-form failure test is preserved.
// C3 only: real closed marker tiles with exact mode2 member evidence outside.
// Independent native omission is retained; no success flag or receipt is injected.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, cache, origin;
const once = (source, anchor, extra) => {
  assert.equal(source.split(anchor).length, 2, "mode2 observation anchor changed");
  return source.replace(anchor, extra + anchor);
};
// Read-only diagnostics: preserve every original catch, latch and rejection.
// Calls ending in semicolons are matched; declarations are never rewritten.
function observeGlyphFailures(source) {
  let rejectSites = 0,
    catchSites = 0;
  const code = source
    .split("\n")
    .map((original, index) => {
      const location = `glyph-ink-observer.ts:${index + 1}`;
      let line = original.replaceAll("reject();", () => {
        rejectSites++;
        return `(globalThis.__C3_DIAGNOSTIC__?.("${location}:reject", new Error("C3_GLYPH_REJECT_SITE")), reject());`;
      });
      line = line.replace(/catch(?:\s*\((\w+)\))?\s*\{/g, (_, binding) => {
        catchSites++;
        const name = binding ?? "c3ObservedCaughtError";
        return `catch (${name}) { globalThis.__C3_DIAGNOSTIC__?.("${location}:catch", ${name});`;
      });
      return line.replaceAll(
        "latch();",
        `(globalThis.__C3_DIAGNOSTIC__?.("${location}:latch", new Error("C3_GLYPH_LATCH")), latch());`,
      );
    })
    .join("\n");
  assert.ok(rejectSites > 0 && catchSites > 0, "glyph diagnostic anchors disappeared");
  assert.ok(code.includes("function reject(): never {"), "reject declaration must stay intact");
  return code;
}
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/mode2-marker-minimal-cache-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    server: { host: "127.0.0.1", port: 0 },
    logLevel: "error",
    plugins: [
      {
        name: "public-mode2-source-native-sideband",
        enforce: "pre",
        transform(source, id) {
          if (id.split("?")[0].endsWith("/lib/trace/record-extract/glyph-ink-observer.ts")) {
            return { code: observeGlyphFailures(source), map: null };
          }
          if (id.split("?")[0].endsWith("/lib/trace/record-extract/page-support.ts")) {
            // Only record the original refusal; never replace or swallow it.
            source = source.replaceAll(
              "throw new Error(errorCode);",
              'globalThis.__C3_DIAGNOSTIC__?.("support-refuse", new Error(errorCode)); throw new Error(errorCode);',
            );
            let code = once(
              source,
              "      syncFrom(actual);\n      const paint = lease.capture(call);",
              `
      globalThis.__PUBLIC_MODE2_CTM__?.("before-sync", actual, context, call);
`,
            );
            code = once(
              code,
              "      const paint = lease.capture(call);",
              `
      globalThis.__PUBLIC_MODE2_CTM__?.("after-sync", actual, context, call);
`,
            );
            code = once(
              code,
              "      captured.nativeContext = actual;",
              `
      globalThis.__PUBLIC_MODE2_CTM_CAPTURE__?.(captured, actual, call);
`,
            );
            code = once(
              code,
              `  Reflect.apply(
    capture.method === "fillText" ? owner.fillText : context[capture.method],`,
              `
  globalThis.__PUBLIC_MODE2_CTM_SUPPORT__?.(capture, context, clipped);
`,
            );
            return { code, map: null };
          }
          if (!id.split("?")[0].endsWith("/lib/trace/record-extract/two-pass-pixel-bridge.ts"))
            return;
          // Original source line numbers remain in the diagnostic even though
          // Vite adds instrumentation lines. No predicate/result is changed.
          source = source
            .split("\n")
            .map((line, index) =>
              line.includes("function reject()")
                ? line
                : line.replaceAll(
                    "reject()",
                    `(globalThis.__C3_DIAGNOSTIC__?.("bridge-reject-line-${index + 1}", new Error("C3_REJECT_SITE")), reject())`,
                  ),
            )
            .join("\n");
          source = once(
            source,
            "        revokeClosedBudget(regionBudget);\n        regionLifetime?.dispose();",
            '        globalThis.__C3_DIAGNOSTIC__?.("bridge-outer-catch", error);\n',
          );
          let s = once(
            source,
            '            if (source.kind === "image") {\n              if (!paint.imageTicket',
            `
            globalThis.__PUBLIC_MODE2_HALF_ORDER__?.(pass,{
              order:paint.source.operatorOrder,kind:paint.source.kind,method:paint.method
            });
            if (paint.glyph) globalThis.__PUBLIC_MODE2_NATIVE__?.(pass,{
              source:{...paint.source},method:paint.method,args:[...paint.args],
              glyph:{fontRef:paint.glyph.fontRef,fontChar:paint.glyph.fontChar,unicode:paint.glyph.unicode}
            });
`,
          );
          s = once(
            s,
            "        const glyphs = verification.output.glyphCandidates.map((glyph) => {",
            `
        globalThis.__PUBLIC_MODE2_JOIN__?.([first.output,verification.output].map(output=>
          output.glyphCandidates.filter(g=>g.sourceSlot?.state.mode===2).map(g=>({
            operatorOrder:g.operatorOrder,glyphOrdinal:g.glyphOrdinal,fontRef:g.fontRef,
            fontChar:g.fontChar,unicode:g.unicode,mode:g.sourceSlot.state.mode,
            paints:g.paints.map(p=>({kind:p.kind,callOrdinal:p.callOrdinal}))
          }))));
`,
          );
          s = once(
            s,
            "              for (const row of assessments) {",
            `
              globalThis.__MODE2_MARKER_GATE__?.({
                paintId, complete: group.complete, textOverlap: group.textOverlap,
                rect: [...group.rect], tiles: tiles.map(t=>[...t])
              });
`,
          );
          return { code: s, map: null };
        },
      },
    ],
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
async function run(mode) {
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
        body: "<!doctype html><title>Public mode2 source/native</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const result = await page.evaluate(async (mode) => {
      const { createTwoPassPixelBridge } =
        await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts");
      const { createPinnedPageReplay } =
        await import("/lib/trace/record-extract/pinned-page-replay.ts");
      const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
      const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
      const { closedCells, cellBox } = await import("/lib/trace/record-extract/ruled-layout.ts");
      const { createPixelRegionBudget, getPixelRegionStats, disposePixelRegionBudget } =
        await import("/lib/trace/record-extract/pixel-region-index.ts");
      const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs");
      const assets = "/trace-pdfjs/6.3.289/";
      pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
      const name = `synthetic-mode2-marker-minimal-${mode}.pdf`;
      const data = new Uint8Array(
        await (await fetch("/tests/fixtures/record-extract/pdf/" + name)).arrayBuffer(),
      );
      const requireHash = async (bytes, expected) => {
        const actual = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
          .map((byte) => byte.toString(16).padStart(2, "0"))
          .join("");
        if (actual !== expected) throw Error("HALF_COVER_FROZEN_SOURCE_SHA");
      };
      if (mode === "half-covered")
        await requireHash(data, "18f698fd6b6fe64be08b3a1b6a1b1735b560385fa70fadfe2cd865ff8776a95f");
      // Font owner boundary precedes BOTH independent and observed PDF documents.
      const bridge = createTwoPassPixelBridge(document),
        budget = createPixelRegionBudget();
      const options = {
        fontExtraProperties: true,
        isEvalSupported: false,
        verbosity: 0,
        standardFontDataUrl: assets + "standard_fonts/",
        cMapUrl: assets + "cmaps/",
        cMapPacked: true,
        wasmUrl: assets + "wasm/",
      };
      const baselineLoading = pdfjs.getDocument({ ...options, data: data.slice() }),
        loading = pdfjs.getDocument({ ...options, data: data.slice() });
      const proto = CanvasRenderingContext2D.prototype,
        originals = new Map();
      const contexts = new Map(),
        calls = [[], []],
        events = [[], []],
        frames = [],
        borrowed = [];
      let baselineContext,
        baselineCalls = [],
        omit = new Set(),
        skipped = 0,
        sourceGroups;
      const native = document.createElement("canvas");
      const report = { mode };
      report.diagnostics = [];
      globalThis.__C3_DIAGNOSTIC__ = (where, error) => {
        if (report.diagnostics.length < 20)
          report.diagnostics.push({
            where,
            message: String(error?.message ?? error),
            stack: String(error?.stack ?? "").slice(0, 3000),
            nativeCalls: calls.map((rows) => rows.length),
            events: events.map((rows) => rows.length),
          });
      };
      let structure, inspection;
      globalThis.__MODE2_MARKER_GATE__ = (row) => {
        report.gate = row;
      };
      const nativeGetTransform = proto.getTransform,
        captureMatrices = new WeakMap();
      const ctm = (c) => {
        const m = Reflect.apply(nativeGetTransform, c, []);
        return [m.a, m.b, m.c, m.d, m.e, m.f];
      };
      const trace = {
        before: [0, 0],
        mirrors: [0, 0],
        support: [0, 0],
        mismatches: [],
        missingBinding: 0,
      };
      const mismatch = (stage, pass, id, expected, actual) => {
        if (expected.some((v, i) => v !== actual[i]) && trace.mismatches.length < 8)
          trace.mismatches.push({ stage, pass, id, expected, actual });
      };
      globalThis.__PUBLIC_MODE2_CTM__ = (stage, actual, mirror, call) => {
        const pass = contexts.get(actual);
        if (pass === undefined) return;
        if (stage === "before-sync") trace.before[pass]++;
        else {
          trace.mirrors[pass]++;
          mismatch(stage, pass, call.id, ctm(actual), ctm(mirror));
        }
      };
      globalThis.__PUBLIC_MODE2_CTM_CAPTURE__ = (capture, actual, call) => {
        const pass = contexts.get(actual);
        if (pass !== undefined)
          captureMatrices.set(capture, { pass, id: call.id, matrix: ctm(actual) });
      };
      globalThis.__PUBLIC_MODE2_CTM_SUPPORT__ = (capture, scratch) => {
        const bound = captureMatrices.get(capture);
        if (!bound) {
          trace.missingBinding++;
          return;
        }
        trace.support[bound.pass]++;
        mismatch("support-replay", bound.pass, bound.id, bound.matrix, ctm(scratch));
      };
      let pixels,
        normalLoading,
        halfReference,
        stage = "independent-baseline";
      const halfPaintOrder = [[], []];
      if (mode === "half-covered")
        globalThis.__PUBLIC_MODE2_HALF_ORDER__ = (pass, row) => {
          if (halfPaintOrder[pass].length >= 64) throw Error("HALF_COVER_ORDER_LIMIT");
          halfPaintOrder[pass].push(row);
        };
      globalThis.__PUBLIC_MODE2_NATIVE__ = (pass, row) => events[pass].push(row);
      globalThis.__PUBLIC_MODE2_JOIN__ = (groups) => {
        sourceGroups = groups;
      };
      for (const method of ["fillText", "strokeText"]) {
        const descriptor = Object.getOwnPropertyDescriptor(proto, method);
        originals.set(method, descriptor);
        Object.defineProperty(proto, method, {
          ...descriptor,
          value: function (...args) {
            if (this === baselineContext) {
              const index = baselineCalls.length;
              baselineCalls.push({ method, args: [...args] });
              if (omit.has(index)) {
                skipped++;
                return;
              }
            }
            const result = Reflect.apply(descriptor.value, this, args);
            if (contexts.has(this)) calls[contexts.get(this)].push({ method, args: [...args] });
            return result;
          },
        });
      }
      const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      try {
        if (
          (await loading.promise).numPages !== 1 ||
          (await baselineLoading.promise).numPages !== 1
        )
          throw Error("C3_MINIMAL_SINGLE_PAGE_REQUIRED");
        const actualPage = await (await loading.promise).getPage(1),
          baselinePage = await (await baselineLoading.promise).getPage(1);
        const viewport = actualPage.getViewport({ scale: 1 });
        if (viewport.width !== 750 || viewport.height !== 1050)
          throw Error("C3_ORIGINAL_PAGE_DIMENSIONS_REQUIRED");
        const raster = async (ids) => {
          native.width = Math.ceil(viewport.width);
          native.height = Math.ceil(viewport.height);
          baselineContext = native.getContext("2d", { willReadFrequently: true });
          baselineCalls = [];
          omit = new Set(ids);
          skipped = 0;
          await baselinePage.render({ canvas: native, canvasContext: baselineContext, viewport })
            .promise;
          return {
            rgba: new Uint8ClampedArray(
              baselineContext.getImageData(0, 0, native.width, native.height).data,
            ),
            calls: baselineCalls,
            skipped,
          };
        };
        const baseline = await raster([]);
        report.baseline = {
          bytes: baseline.rgba.length,
          opaque: baseline.rgba.every((v, i) => i % 4 !== 3 || v === 255),
          nativeTextCalls: baseline.calls.length,
        };
        const raw = await actualPage.getOperatorList(),
          source = snapshotPdfOperators(raw, pdfjs.OPS.constructPath);
        if (mode === "half-covered") {
          stage = "independent-normal-reference";
          // Independent normal reference. The existing raster/omission body stays intact.
          const normalBytes = new Uint8Array(
            await (
              await fetch(
                "/tests/fixtures/record-extract/pdf/synthetic-mode2-marker-minimal-normal.pdf",
              )
            ).arrayBuffer(),
          );
          await requireHash(
            normalBytes,
            "79b18c839e08b808b07c416cfadb8b071efb1e18c12a56a35a441491e96ac870",
          );
          normalLoading = pdfjs.getDocument({ ...options, data: normalBytes });
          const normalPdf = await normalLoading.promise;
          if (normalPdf.numPages !== 1) throw Error("HALF_COVER_NORMAL_PAGE_COUNT");
          const normalPage = await normalPdf.getPage(1),
            normalViewport = normalPage.getViewport({ scale: 1 });
          if (normalViewport.width !== 750 || normalViewport.height !== 1050)
            throw Error("HALF_COVER_NORMAL_GRID");
          const normalRaster = async (ids, transparent = false) => {
            native.width = 750;
            native.height = 1050;
            baselineContext = native.getContext("2d", { willReadFrequently: true });
            baselineCalls = [];
            omit = new Set(ids);
            skipped = 0;
            await normalPage.render({
              canvas: native,
              canvasContext: baselineContext,
              viewport: normalViewport,
              background: transparent ? "rgba(0,0,0,0)" : "rgb(255,255,255)",
            }).promise;
            return {
              rgba: new Uint8ClampedArray(baselineContext.getImageData(0, 0, 750, 1050).data),
              calls: baselineCalls,
              skipped,
            };
          };
          const textRows = (operators) => {
            let matrix, mode, size;
            const rows = [];
            operators.fnArray.forEach((op, order) => {
              const args = operators.argsArray[order];
              if (op === pdfjs.OPS.setTextMatrix) {
                // Pinned PDF.js stores the PDF's six matrix numbers in one Float32Array.
                if (args.length !== 1 || !(args[0] instanceof Float32Array) || args[0].length !== 6)
                  throw Error("HALF_COVER_SOURCE_MATRIX_SHAPE");
                matrix = Array.from(args[0]);
              }
              if (op === pdfjs.OPS.setTextRenderingMode) mode = args[0];
              if (op === pdfjs.OPS.setFont) size = args[1];
              if (op === pdfjs.OPS.showText)
                rows.push({
                  order,
                  matrix,
                  mode,
                  size,
                  glyphs: args[0].map((glyph) =>
                    typeof glyph === "number"
                      ? glyph
                      : { unicode: glyph.unicode, fontChar: glyph.fontChar, width: glyph.width },
                  ),
                });
            });
            return rows;
          };
          const texts = textRows(raw),
            normalTexts = textRows(await normalPage.getOperatorList());
          if (
            !same(texts, normalTexts) ||
            texts.length !== 3 ||
            texts.map((row) => row.glyphs.map((glyph) => glyph.unicode ?? "").join("")).join("") !==
              "11A" ||
            !texts.slice(0, 2).every((row) => row.mode === 2 && row.size === 10.5) ||
            !same(texts[0].matrix, [1, 0, 0, 1, 30, 960.75]) ||
            !same(texts[1].matrix, [1, 0, 0, 1, 34.5, Math.fround(650.475)])
          )
            throw Error("HALF_COVER_SOURCE_TEXT_CHANGED");
          const covers = raw.fnArray.flatMap((op, order) =>
            op === pdfjs.OPS.constructPath &&
            raw.argsArray[order][0] === pdfjs.OPS.eoFill &&
            same(Array.from(raw.argsArray[order][2] ?? []), [26, 966, 49, 975.25])
              ? [order]
              : [],
          );
          if (covers.length !== 1 || covers[0] <= texts[2].order)
            throw Error("HALF_COVER_SOURCE_RECT_ORDER");
          halfReference = {
            raster: normalRaster,
            baseline: await normalRaster([]),
            texts,
            coverOrder: covers[0],
          };
          if (!same(halfReference.baseline.calls, baseline.calls))
            throw Error("HALF_COVER_NORMAL_CALLS_CHANGED");
        }
        const refs = new Set();
        raw.fnArray.forEach((op, i) => {
          if (op === pdfjs.OPS.setFont) refs.add(raw.argsArray[i][0]);
        });
        await Promise.all(
          [...refs].map((id) => new Promise((done) => actualPage.commonObjs.get(id, done))),
        );
        const controller = new AbortController();
        const replay = createPinnedPageReplay({
          signal: controller.signal,
          page: actualPage,
          source,
          OPS: pdfjs.OPS,
          viewport,
        });
        let passes = 0;
        stage = "observed-source-native";
        const output = await bridge.observePage({
          signal: controller.signal,
          operators: source,
          OPS: pdfjs.OPS,
          viewport,
          supportedPaints: "fill-and-stroke",
          supportedClips: "rectangular-end-path",
          supportedGeometry: "source-paths",
          regionBudget: budget,
          resolveFont: (id) => actualPage.commonObjs.get(id),
          render({ canvas, context, operationsFilter }) {
            const pass = passes++;
            contexts.set(context, pass);
            borrowed.push(canvas);
            const task = replay.render({ canvas, context, operationsFilter });
            return {
              cancel: () => Reflect.apply(task.cancel, task, []),
              promise: task.promise
                .then(() => {
                  frames.push(
                    new Uint8ClampedArray(
                      context.getImageData(0, 0, canvas.width, canvas.height).data,
                    ),
                  );
                })
                .finally(() => contexts.delete(context)),
            };
          },
          getTextPaints: () =>
            (structure = collectPageStructure(
              source,
              {
                page: 1,
                width: viewport.width,
                height: viewport.height,
                transform: viewport.transform,
              },
              pdfjs.OPS,
              replay.getRecordedBBoxes(),
              { sourceRules: true },
            )).textPaints ?? [],
        });
        pixels = output.pixels;
        report.passes = passes;
        report.finalFrameVerified = pixels.finalFrameVerified;
        report.nativeEqual = frames.length === 2 && frames.every((f) => equal(f, baseline.rgba));
        report.originalCallsExact = calls.every((c) => same(c, baseline.calls));
        report.eventCallsExact = events.every((rows, i) =>
          same(
            rows.map((r) => ({ method: r.method, args: r.args })),
            calls[i],
          ),
        );
        report.sourceGroups = sourceGroups;
        report.sourcePassesEqual = same(sourceGroups?.[0], sourceGroups?.[1]);
        stage = "mode2-exact-join";
        const assessments = pixels.assessments;
        const joined = sourceGroups[1].map((g) => {
          const pair = g.paints.map((p) => {
            const matches = events[1]
              .map((row, index) => ({ row, index }))
              .filter(
                ({ row }) =>
                  row.source.operatorOrder === g.operatorOrder &&
                  row.source.glyphOrdinal === g.glyphOrdinal &&
                  row.source.callOrdinal === p.callOrdinal &&
                  row.source.kind === `text-${p.kind}`,
              );
            if (matches.length !== 1) throw Error("MODE2_NATIVE_JOIN_NOT_UNIQUE");
            const { row, index } = matches[0];
            if (
              row.glyph.fontRef !== g.fontRef ||
              row.glyph.fontChar !== g.fontChar ||
              row.glyph.unicode !== g.unicode
            )
              throw Error("MODE2_NATIVE_FONT_JOIN_MISMATCH");
            const assessment = assessments.find((a) => a.paintId === row.source.paintId);
            if (
              !assessment ||
              !["paintId", "operatorOrder", "glyphOrdinal", "callOrdinal", "kind"].every(
                (key) => assessment.source[key] === row.source[key],
              )
            )
              throw Error("MODE2_ASSESSMENT_JOIN_MISMATCH");
            return {
              paintId: row.source.paintId,
              nativeCallIndex: index,
              kind: p.kind,
              assessment: { ...assessment, source: { ...assessment.source } },
            };
          });
          return { ...g, pair };
        });
        report.joined = joined;
        const intersects = (a, b) =>
          a[0] < b[0] + b[2] && a[0] + a[2] > b[0] && a[1] < b[1] + b[3] && a[1] + a[3] > b[1];
        const cells = closedCells(1, structure.rules, output.layoutItems);
        if (!cells) throw Error("C3_SOURCE_CLOSED_CELLS_MISSING");
        const tiles = cells.filter(
          (c) => c.x0 === 0.24 && c.x1 === 0.52 && c.y0 === 0.485 && c.y1 === 0.53,
        );
        if (tiles.length !== 1) throw Error("C3_SOURCE_TILE_NOT_UNIQUE");
        report.tiles = tiles.map((c) => ({
          box: cellBox(c),
          text: c.items.map((i) => i.text).join(""),
        }));
        const boxes = tiles.map(cellBox);
        const diagonals = pixels
          .geometry()
          .filter((g) => g.segments.some((s) => s.x0 !== s.x1 && s.y0 !== s.y1));
        if (diagonals.length !== 1) throw Error("C3_MARKER_NOT_UNIQUE");
        report.markerPaintId = diagonals[0].paintId;
        report.sourceTextInTarget = (structure.textPaints ?? []).filter((p) =>
          boxes.some((b) => intersects(p.bbox, b)),
        ).length;
        report.selfStrokeDisturbances = joined.filter(
          (g) =>
            g.pair.length === 2 &&
            !g.pair[0].assessment.verified &&
            g.pair[0].assessment.disturbedAt === g.pair[1].paintId,
        ).length;
        // Independent original PDF renderer: omit exactly the TWO matched native
        // calls only; PDF.js retains text advance, state, clip and later paints.
        // Baseline call sequence equality above is mandatory for this index join.
        stage = "independent-whole-group-omission";
        report.omissions = [];
        for (const g of joined) {
          const counter = await raster(g.pair.map((p) => p.nativeCallIndex));
          let different = 0;
          for (let i = 0; i < baseline.rgba.length; i += 4)
            if ([0, 1, 2, 3].some((k) => baseline.rgba[i + k] !== counter.rgba[i + k])) different++;
          report.omissions.push({
            operatorOrder: g.operatorOrder,
            glyphOrdinal: g.glyphOrdinal,
            unicode: g.unicode,
            callsExact: same(counter.calls, baseline.calls),
            skipped: counter.skipped,
            differentPixels: different,
          });
        }
        const repeated = await raster([]);
        report.repeatedBaselineEqual =
          equal(repeated.rgba, baseline.rgba) && same(repeated.calls, baseline.calls);
        if (mode === "half-covered") {
          stage = "independent-partial-cover-premise";
          const difference = (left, right) => {
            if (left.length !== 750 * 1050 * 4 || right.length !== left.length)
              throw Error("HALF_COVER_RGBA_LENGTH");
            let pixels = 0;
            for (let at = 0; at < left.length; at += 4)
              if ([0, 1, 2, 3].some((channel) => left[at + channel] !== right[at + channel]))
                pixels++;
            return pixels;
          };
          const members = halfReference.texts.slice(0, 2).map((text) => {
            const matches = joined.filter(
              (g) => g.operatorOrder === text.order && g.glyphOrdinal === 0 && g.unicode === "1",
            );
            if (matches.length !== 1 || matches[0].pair.length !== 2)
              throw Error("HALF_COVER_TWIN_SOURCE_JOIN");
            return matches[0];
          });
          const comparisons = [];
          for (const member of members) {
            const counter = await halfReference.raster(
              member.pair.map((paint) => paint.nativeCallIndex),
            );
            if (!same(counter.calls, halfReference.baseline.calls) || counter.skipped !== 2)
              throw Error("HALF_COVER_NORMAL_OMISSION_CALLS");
            const omission = report.omissions.find(
              (row) =>
                row.operatorOrder === member.operatorOrder &&
                row.glyphOrdinal === member.glyphOrdinal,
            );
            comparisons.push({
              operatorOrder: member.operatorOrder,
              glyphOrdinal: member.glyphOrdinal,
              normalDifferentPixels: difference(halfReference.baseline.rgba, counter.rgba),
              halfDifferentPixels: omission.differentPixels,
            });
          }
          const originalDifferentPixels = difference(baseline.rgba, halfReference.baseline.rgba);
          let originalOutsideCoverPixels = 0;
          for (let at = 0; at < baseline.rgba.length; at += 4)
            if (
              [0, 1, 2, 3].some(
                (channel) =>
                  baseline.rgba[at + channel] !== halfReference.baseline.rgba[at + channel],
              )
            ) {
              const pixel = at / 4,
                x = pixel % 750,
                y = Math.floor(pixel / 750);
              if (!(x < 49 && x + 1 > 26 && y < 84 && y + 1 > 74.75)) originalOutsideCoverPixels++;
            }
          const [covered, twin] = comparisons;
          // Transparent original rendering checks the fixed halves independently of
          // the bridge's assessment. Omitting the first glyph pair leaves both
          // halves empty, so no other source paint supplies these alpha pixels.
          const alpha = await halfReference.raster([], true),
            noFirst = await halfReference.raster(
              members[0].pair.map((p) => p.nativeCallIndex),
              true,
            );
          if (
            !same(alpha.calls, halfReference.baseline.calls) ||
            alpha.skipped !== 0 ||
            !same(noFirst.calls, halfReference.baseline.calls) ||
            noFirst.skipped !== 2
          )
            throw Error("HALF_COVER_ALPHA_SOURCE_CALLS");
          const alphaHalves = [0, 0];
          for (let y = 74; y <= 93; y++)
            for (let x = 26; x < 49; x++) {
              const at = (y * 750 + x) * 4 + 3;
              if (noFirst.rgba[at] !== 0) throw Error("HALF_COVER_ALPHA_OTHER_SOURCE");
              if (alpha.rgba[at] !== 0) alphaHalves[y < 84 ? 0 : 1]++;
            }
          if (
            alphaHalves.some((count) => count === 0) ||
            alphaHalves[0] + alphaHalves[1] !== covered.normalDifferentPixels
          )
            throw Error("HALF_COVER_ALPHA_NOT_BOTH_HALVES");
          if (!(
            covered.halfDifferentPixels > 0 &&
            covered.halfDifferentPixels < covered.normalDifferentPixels &&
            originalDifferentPixels > 0 &&
            originalOutsideCoverPixels === 0 &&
            twin.halfDifferentPixels === twin.normalDifferentPixels &&
            twin.normalDifferentPixels > 0
          ))
            throw Error("HALF_COVER_NOT_PARTIAL");
          const normalRepeated = await halfReference.raster([]);
          if (
            !equal(normalRepeated.rgba, halfReference.baseline.rgba) ||
            !same(normalRepeated.calls, halfReference.baseline.calls)
          )
            throw Error("HALF_COVER_NORMAL_NOT_REPEATABLE");
          for (const rows of halfPaintOrder) {
            const cover = rows
              .map((row, index) => ({ row, index }))
              .filter(({ row }) => row.order === halfReference.coverOrder);
            const marker = rows.findIndex(
              (row) => row.order > halfReference.coverOrder && row.kind === "geometry-stroke",
            );
            if (
              cover.length !== 1 ||
              cover[0].row.kind !== "geometry-fill" ||
              !["fill", "fillRect"].includes(cover[0].row.method) ||
              marker <= cover[0].index ||
              !members.every((member) => {
                const pair = rows
                  .map((row, index) => ({ row, index }))
                  .filter(({ row }) => row.order === member.operatorOrder);
                return (
                  pair.length === 2 &&
                  pair[0].row.kind === "text-fill" &&
                  pair[1].row.kind === "text-stroke" &&
                  pair[1].index === pair[0].index + 1 &&
                  pair[1].index < cover[0].index
                );
              })
            )
              throw Error("HALF_COVER_NATIVE_PAINT_ORDER");
          }
          if (!same(halfPaintOrder[0], halfPaintOrder[1]))
            throw Error("HALF_COVER_NATIVE_PASSES_DIFFER");
          report.halfCover = {
            pdfRect: [26, 966, 23, 9.25],
            originalDifferentPixels,
            originalOutsideCoverPixels,
            comparisons,
            alphaHalves,
            nativeOrder: halfPaintOrder,
          };
        }
        // No test receipt or numeric DTO authorizes the production bridge query.
        stage = "group-contribution-api";
        report.capability = typeof pixels.glyphGroupContribution === "function";
        if (report.capability) {
          const originalAssessments = JSON.stringify(assessments);
          report.groupResults = joined.map((g) => ({
            operatorOrder: g.operatorOrder,
            glyphOrdinal: g.glyphOrdinal,
            values: g.pair.map((p) => pixels.glyphGroupContribution(p.paintId)),
          }));
          const memberIds = new Set(joined.flatMap((g) => g.pair.map((p) => p.paintId)));
          report.nonmemberTextResults = events[1]
            .filter((row) => !memberIds.has(row.source.paintId))
            .map((row) => ({
              paintId: row.source.paintId,
              kind: row.source.kind,
              value: pixels.glyphGroupContribution(row.source.paintId),
            }));
          report.assessmentsUnchanged = originalAssessments === JSON.stringify(pixels.assessments);
          report.memberEvidence = joined.flatMap((g) =>
            g.pair.map((p) => ({
              paintId: p.paintId,
              unicode: g.unicode,
              kind: p.kind,
              group: pixels.glyphGroupContribution(p.paintId),
              composed: pixels.composedText(p.paintId),
              verified: p.assessment.verified,
              disturbedAt: p.assessment.disturbedAt,
              clipLoss: p.assessment.clipLoss,
              occludedSameColor: p.assessment.occludedSameColor,
              boundaryContact: p.assessment.boundaryContact,
            })),
          );
        }
        stage = "marker-consumer";
        inspection = pixels.inspectMarker(report.markerPaintId, boxes);
        report.inspection = { status: inspection.status };
        if (inspection.status !== "verified") {
          report.inspection.reason = inspection.reason;
          report.inspection.observedStage = report.gate
            ? "global-glyph-gate-reached"
            : "before-global-glyph-gate";
        } else {
          report.inspection.markerPaintIds = [...inspection.markerPaintIds];
          report.inspection.boundaryPaintIds = [...inspection.boundaryPaintIds];
          report.inspection.tiles = inspection.tiles.map((t) => [...t]);
        }
      } catch (error) {
        report.error = String(error?.message ?? error);
        report.failedStage = stage;
      } finally {
        bridge.dispose();
        if (inspection) {
          try {
            void inspection.status;
            report.inspectionRevoked = false;
          } catch {
            report.inspectionRevoked = true;
          }
        }
        report.borrowedReleased =
          borrowed.length === 2 && borrowed.every((c) => c.width === 0 && c.height === 0);
        report.retained = getPixelRegionStats(budget).retainedBytes;
        if (pixels) {
          try {
            void pixels.assessments;
            report.revoked = false;
          } catch {
            report.revoked = true;
          }
        }
        if (report.capability && report.joined?.[0]?.pair?.[0]) {
          try {
            pixels.glyphGroupContribution(report.joined[0].pair[0].paintId);
            report.groupQueryRevoked = false;
          } catch {
            report.groupQueryRevoked = true;
          }
        }
        disposePixelRegionBudget(budget);
        for (const [method, d] of originals) Object.defineProperty(proto, method, d);
        report.transformTrace = trace;
        delete globalThis.__PUBLIC_MODE2_CTM__;
        delete globalThis.__PUBLIC_MODE2_CTM_CAPTURE__;
        delete globalThis.__PUBLIC_MODE2_CTM_SUPPORT__;
        delete globalThis.__PUBLIC_MODE2_NATIVE__;
        delete globalThis.__PUBLIC_MODE2_JOIN__;
        delete globalThis.__MODE2_MARKER_GATE__;
        delete globalThis.__PUBLIC_MODE2_HALF_ORDER__;
        delete globalThis.__C3_DIAGNOSTIC__;
        native.width = native.height = 0;
        try {
          await normalLoading?.destroy();
        } finally {
          await loading.destroy();
          await baselineLoading.destroy();
        }
      }
      return report;
    }, mode);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    return result;
  } finally {
    await page.close();
  }
}
for (const mode of ["control", "normal", "covered", "blank-target"])
  test("C3 minimal exact mode2 marker consumer: " + mode, async () => {
    const r = await run(mode);
    console.log("PUBLIC_MODE2_MARKER_MINIMAL=" + JSON.stringify(r));
    assert.equal(r.error, undefined, "C3 PREREQUISITE FAILED at " + r.failedStage + ": " + r.error);
    assert.equal(r.baseline.opaque, true);
    assert.equal(r.passes, 2);
    assert.equal(r.nativeEqual, true);
    assert.equal(r.finalFrameVerified, true);
    assert.equal(r.originalCallsExact, true);
    assert.equal(r.eventCallsExact, true);
    assert.equal(r.sourcePassesEqual, true);
    assert.equal(r.repeatedBaselineEqual, true);
    assert.equal(r.transformTrace.missingBinding, 0);
    assert.deepEqual(r.transformTrace.mismatches, []);
    assert.ok(r.transformTrace.before.every((n) => n > 0));
    assert.deepEqual(r.transformTrace.mirrors, r.transformTrace.before);
    assert.ok(r.transformTrace.support[0] > 0);
    assert.equal(r.capability, true);
    assert.equal(r.assessmentsUnchanged, true);
    assert.equal(r.borrowedReleased, true);
    assert.equal(r.retained, 0);
    assert.equal(r.revoked, true);
    assert.equal(r.inspectionRevoked, true);
    assert.equal(r.tiles.length, 1);
    if (mode === "control") {
      assert.equal(r.joined.length, 0);
      assert.equal(r.sourceTextInTarget, 0);
      assert.equal(r.gate?.complete, true, "control must have completed marker reference");
      assert.equal(
        r.inspection.status,
        "verified",
        "matching minimal mode0 page is the native marker control",
      );
      assert.ok(r.inspection.boundaryPaintIds.length >= 4);
      return;
    }
    assert.equal(r.joined.length, mode === "blank-target" ? 3 : 2);
    assert.equal(r.groupQueryRevoked, true);
    for (const g of r.joined) {
      assert.equal(g.mode, 2);
      assert.deepEqual(
        g.pair.map((p) => p.kind),
        ["fill", "stroke"],
      );
      assert.equal(g.pair[1].nativeCallIndex, g.pair[0].nativeCallIndex + 1);
    }
    assert.ok(r.omissions.every((o) => o.callsExact && o.skipped === 2));
    assert.deepEqual(
      r.groupResults,
      r.omissions.map((o) => ({
        operatorOrder: o.operatorOrder,
        glyphOrdinal: o.glyphOrdinal,
        values: [o.differentPixels > 0, o.differentPixels > 0],
      })),
    );
    assert.ok(r.nonmemberTextResults.length > 0);
    assert.ok(r.nonmemberTextResults.every((p) => p.value === false));
    if (mode === "blank-target") {
      assert.ok(r.sourceTextInTarget > 0, "negative must really contain target source text");
      assert.ok(
        r.memberEvidence.every((p) => p.group),
        "blank negative must not depend on missing mode2 authority",
      );
      assert.equal(r.inspection.status, "refuse");
      // This fixture's target text invalidates native group verification first.
      // It verifies refusal despite live glyph authority, not the later
      // source-text-in-target-tiles predicate (which this execution never reaches).
      assert.equal(r.inspection.reason, "native-group-not-verified");
      assert.equal(r.inspection.observedStage, "before-global-glyph-gate");
      assert.equal(r.gate, undefined, "native group refusal precedes the global glyph gate");
      return;
    }
    assert.equal(r.sourceTextInTarget, 0);
    assert.equal(r.tiles[0].text, "");
    assert.equal(
      r.gate?.paintId,
      r.markerPaintId,
      "must reach this exact marker global glyph gate",
    );
    assert.equal(r.gate.complete, true);
    assert.ok(r.gate.textOverlap === undefined || r.gate.textOverlap === false);
    if (mode === "covered") {
      assert.equal(r.omissions.filter((o) => o.differentPixels === 0).length, 1);
      const ones = r.omissions.filter((o) => o.unicode === "1");
      assert.equal(ones.length, 2);
      assert.deepEqual(ones.map((o) => o.differentPixels > 0).sort(), [false, true]);
      assert.equal(r.inspection.status, "refuse");
      assert.equal(r.inspection.reason, "glyph-contribution-not-verified");
      return;
    }
    assert.ok(r.omissions.every((o) => o.differentPixels > 0));
    assert.ok(r.selfStrokeDisturbances > 0);
    assert.ok(r.memberEvidence.every((p) => p.group === true && p.composed === false));
    assert.ok(
      r.memberEvidence.every((p) => !p.clipLoss && !p.occludedSameColor && !p.boundaryContact),
    );
    assert.ok(r.memberEvidence.some((p) => !p.verified && p.disturbedAt !== null));
    // On the unmodified gate this is the sole permitted genuine C3 failure.
    // Earlier marker/tiles/font/budget failures cannot satisfy these premises.
    assert.ok(
      r.inspection.status === "verified" ||
        r.inspection.reason === "glyph-contribution-not-verified",
      "C3 PREREQUISITE: refusal must be the missing member consumer, not another marker gate",
    );
    assert.equal(
      r.inspection.status,
      "verified",
      "C3 RED: exact live mode2 members outside closed marker tiles must satisfy global glyph contribution",
    );
    assert.ok(r.inspection.boundaryPaintIds.length >= 4);
  });

// Public partial-cover characterization. No marker-acceptance expectation is selected.
test("C3 minimal partial cover: fixed source rectangle and independent whole-group omission", async () => {
  const r = await run("half-covered");
  assert.equal(r.error, undefined, "HALF COVER PREREQUISITE at " + r.failedStage + ": " + r.error);
  assert.equal(r.passes, 2);
  assert.equal(r.nativeEqual, true);
  assert.equal(r.finalFrameVerified, true);
  assert.equal(r.originalCallsExact, true);
  assert.equal(r.eventCallsExact, true);
  assert.equal(r.sourcePassesEqual, true);
  assert.equal(r.repeatedBaselineEqual, true);
  assert.equal(r.joined.length, 2);
  assert.ok(r.omissions.every((row) => row.callsExact && row.skipped === 2));
  const [covered, twin] = r.halfCover.comparisons;
  assert.ok(
    covered.halfDifferentPixels > 0 && covered.halfDifferentPixels < covered.normalDifferentPixels,
  );
  assert.ok(r.halfCover.originalDifferentPixels > 0);
  assert.equal(r.halfCover.originalOutsideCoverPixels, 0);
  assert.equal(twin.halfDifferentPixels, twin.normalDifferentPixels);
  assert.ok(twin.normalDifferentPixels > 0);
  assert.notEqual(
    covered.operatorOrder,
    twin.operatorOrder,
    "same Unicode never selects another source glyph",
  );
  assert.deepEqual(
    r.groupResults,
    r.omissions.map((row) => ({
      operatorOrder: row.operatorOrder,
      glyphOrdinal: row.glyphOrdinal,
      values: [row.differentPixels > 0, row.differentPixels > 0],
    })),
  );
  assert.equal(r.sourceTextInTarget, 0);
  assert.equal(r.tiles.length, 1);
  assert.equal(r.tiles[0].text, "");
  assert.equal(r.gate?.paintId, r.markerPaintId);
  assert.equal(r.gate.complete, true);
  assert.ok(r.gate.textOverlap === undefined || r.gate.textOverlap === false);
  assert.equal(r.assessmentsUnchanged, true);
  assert.equal(r.borrowedReleased, true);
  assert.equal(r.retained, 0);
  assert.equal(r.revoked, true);
  assert.equal(r.inspectionRevoked, true);
  assert.equal(r.groupQueryRevoked, true);
  assert.equal(r.transformTrace.missingBinding, 0);
  assert.deepEqual(r.transformTrace.mismatches, []);
  assert.ok(r.transformTrace.before.every((count) => count > 0));
  assert.deepEqual(r.transformTrace.mirrors, r.transformTrace.before);
  assert.ok(r.transformTrace.support[0] > 0);
  assert.equal(r.baseline.opaque, true);
  assert.equal(r.capability, true);
  assert.ok(["verified", "refuse", "unknown"].includes(r.inspection.status));
  console.log(
    "PUBLIC_MODE2_HALF_COVER_CHARACTERIZATION=" +
      JSON.stringify({
        halfCover: r.halfCover,
        inspection: r.inspection,
        groupResults: r.groupResults,
      }),
  );
});
