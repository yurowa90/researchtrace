// Source/native pen binding ONLY. A faithful thick stroke is not a readable
// table-border authorization. Existing parser thick/mixed/extended/marker/cover
// negatives remain separate and unchanged. No epsilon or AA acceptance radius.
// Proposed readonly geometry.pen contract:
// { sourceLineWidth, nativeLineWidth, sourceTransform, nativeTransform,
//   lineCap, lineJoin, miterLimit, dash, dashOffset, minimumDeviceStroke }
// Matrices/dash are owned frozen arrays. This initial contract exercises uniform
// axis-aligned CTM and butt/miter strokes; anisotropic rescaleAndStroke's
// replacement Path2D, arbitrary joins, and reader legibility remain UNKNOWN.
// GState D exercises the bounded source schema, including a real solid reset.
// A hostile custom renderer's arbitrarily large native dash-return allocation
// remains unproved; this is not a demonstrated normal pinned-replay budget bug.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
const ERROR = "PDF_GLYPH_INK_NOT_VERIFIED";
// Diagnostic only: record the earliest product rejection stack before its
// existing catch/latch generalizes it. No catch, return, decision or native
// argument is changed. Only public fixture execution enables the callback.
const publicRejectionDiagnostic = {
  name: "public-stroke-pen-rejection-diagnostic",
  enforce: "pre",
  transform(source, id) {
    const file = id.split("?")[0];
    const entries = [
      ["glyph-ink-observer.ts", "function reject(): never {"],
      ["rect-clip-observer.ts", "function reject(): never {"],
      ["pdf-text-layout.ts", "function fail(): never {"],
      ["native-geometry-owner.ts", "const reject = (): never => {"],
    ];
    const entry = entries.find(
      ([name]) => file === resolve(root, "lib/trace/record-extract", name),
    );
    if (!entry) return;
    const [name, anchor] = entry;
    assert.equal(source.split(anchor).length, 2, `public diagnostic anchor: ${name}`);
    return {
      code: source.replace(
        anchor,
        anchor +
          `\n  globalThis.__PUBLIC_PEN_REJECTION__?.(${JSON.stringify(name)}, new Error("PUBLIC_PEN_REJECTION").stack);`,
      ),
      map: null,
    };
  },
};
let browser, server, cache, origin, report;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/public-stroke-pen-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    plugins: [publicRejectionDiagnostic],
    optimizeDeps: { noDiscovery: true },
    server: { host: "127.0.0.1", port: 0 },
    logLevel: "error",
  });
  await server.listen();
  origin = server.resolvedUrls.local[0];
  browser = await chromium.launch({ headless: true });
  const tab = await browser.newPage();
  try {
    await tab.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(origin).origin) return route.abort();
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public stroke pen contract</title>",
        });
      return route.continue();
    });
    await tab.goto(origin);
    report = await tab.evaluate(async () => {
      const { createGlyphCandidateDocument } =
        await import("/lib/trace/record-extract/glyph-ink-observer.ts");
      const { createRectClipObserver } =
        await import("/lib/trace/record-extract/rect-clip-observer.ts");
      const { createNativeGeometryOwner } =
        await import("/lib/trace/record-extract/native-geometry-owner.ts");
      const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
      const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
      const { createPinnedPageReplay } =
        await import("/lib/trace/record-extract/pinned-page-replay.ts");
      const assets = "/trace-pdfjs/6.3.289/";
      const pdfjs = await import(assets + "pdf.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
      const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
      const frozen = (v) =>
        !v || typeof v !== "object" || (Object.isFrozen(v) && Object.values(v).every(frozen));
      const copy = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
      const matrix = (c) => {
        const t = c.getTransform();
        return [t.a, t.b, t.c, t.d, t.e, t.f];
      };
      const nativePen = (c) => ({
        nativeLineWidth: c.lineWidth,
        nativeTransform: matrix(c),
        lineCap: c.lineCap,
        lineJoin: c.lineJoin,
        miterLimit: c.miterLimit,
        dash: c.getLineDash(),
        dashOffset: c.lineDashOffset,
      });
      const fresh = (w, h) => {
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        return canvas.getContext("2d", { willReadFrequently: true });
      };
      const frame = (c) => c.getImageData(0, 0, c.canvas.width, c.canvas.height).data;
      const originalStroke = CanvasRenderingContext2D.prototype.stroke;
      const publicRows = [],
        calls = [];
      const rejections = [];
      globalThis.__PUBLIC_PEN_REJECTION__ = (module, stack) => {
        if (rejections.length < 8) rejections.push({ module, stack });
      };
      let phase, observedContext, baseline;
      // Must precede public PDF FontFace loading.
      const observer = createGlyphCandidateDocument(document);
      const bytes = new Uint8Array(
        await (
          await fetch("/tests/fixtures/record-extract/pdf/synthetic-protected-pixel-base.pdf")
        ).arrayBuffer(),
      );
      const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
        .map((v) => v.toString(16).padStart(2, "0"))
        .join("");
      const loading = pdfjs.getDocument({
        data: bytes,
        fontExtraProperties: true,
        isEvalSupported: false,
        verbosity: 0,
        standardFontDataUrl: assets + "standard_fonts/",
        cMapUrl: assets + "cmaps/",
        cMapPacked: true,
        wasmUrl: assets + "wasm/",
      });
      CanvasRenderingContext2D.prototype.stroke = function (...args) {
        if (this === observedContext || this === baseline)
          calls.push({ phase, ...nativePen(this) });
        return Reflect.apply(originalStroke, this, args);
      };
      let publicResult;
      try {
        const page = await (await loading.promise).getPage(1);
        const raw = await page.getOperatorList();
        const source = snapshotPdfOperators(raw, pdfjs.OPS.constructPath);
        const viewport = page.getViewport({ scale: 1 });
        const signal = new AbortController().signal;
        const replay = createPinnedPageReplay({ page, source, OPS: pdfjs.OPS, viewport, signal });
        const refs = source.fnArray.flatMap((op, i) =>
          op === pdfjs.OPS.setFont ? [source.argsArray[i][0]] : [],
        );
        await Promise.all(
          [...new Set(refs)].map((ref) => new Promise((done) => page.commonObjs.get(ref, done))),
        );
        // Independently read the first source stroke's declared pen width.
        let sourceWidth = 1,
          firstSourceWidth;
        const stack = [];
        for (let i = 0; i < source.fnArray.length; i++) {
          const op = source.fnArray[i],
            a = source.argsArray[i];
          if (op === pdfjs.OPS.save) stack.push(sourceWidth);
          else if (op === pdfjs.OPS.restore) sourceWidth = stack.pop();
          else if (op === pdfjs.OPS.setLineWidth) sourceWidth = a[0];
          else if (op === pdfjs.OPS.setGState) {
            for (const [key, value] of a[0]) if (key === "LW") sourceWidth = value;
          } else if (op === pdfjs.OPS.constructPath && a[0] === pdfjs.OPS.stroke) {
            firstSourceWidth = sourceWidth;
            break;
          }
        }
        baseline = fresh(Math.ceil(viewport.width), Math.ceil(viewport.height));
        baseline.direction = "ltr";
        baseline.textAlign = "left";
        phase = "baseline";
        // Both real renders use the production replay lifecycle. Its second
        // render refreshes PDF.js mutable Path2D caches while preserving the
        // source snapshot; paths are then constructed under the observer lease.
        await replay.render({
          canvas: baseline.canvas,
          context: baseline,
          operationsFilter: () => true,
        }).promise;
        const baselineRGBA = frame(baseline);
        let observedRGBA, failure, output;
        phase = "observed";
        try {
          output = await observer.observeCandidatePage({
            operators: source,
            OPS: pdfjs.OPS,
            viewport,
            supportedGeometry: "source-paths",
            supportedClips: "rectangular-end-path",
            signal,
            resolveFont: (ref) => page.commonObjs.get(ref),
            nativeHooks: {
              beforeNative(e) {
                e.assertBoundFont();
              },
              afterNative(e) {
                e.assertBoundFont();
              },
              beforeGeometry(e) {
                if (e.source?.kind === "geometry-stroke")
                  publicRows.push({
                    source: copy(e.source),
                    geometry: copy(e.geometry),
                    frozen: frozen(e.geometry) && frozen(e.geometry?.pen),
                    native: nativePen(e.context),
                  });
              },
            },
            render({ canvas, context, operationsFilter }) {
              observedContext = context;
              const task = replay.render({ canvas, context, operationsFilter });
              return {
                cancel: () => task.cancel(),
                promise: task.promise.then(() => {
                  observedRGBA = frame(context);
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
          output.assertSourceFonts();
        } catch (error) {
          failure = error.message;
        }
        const withoutPhase = (row) => {
          const result = { ...row };
          delete result.phase;
          return result;
        };
        const b = calls.filter((r) => r.phase === "baseline").map(withoutPhase);
        const a = calls.filter((r) => r.phase === "observed").map(withoutPhase);
        publicResult = {
          digest,
          firstSourceWidth,
          failure,
          rejections,
          ok: !!output,
          glyphCount: output?.glyphCandidates.length ?? 0,
          rows: publicRows,
          nativeCount: a.length,
          nativeExact: JSON.stringify(a) === JSON.stringify(b),
          rgbaExact: !!observedRGBA && same(baselineRGBA, observedRGBA),
          released: observedContext?.canvas.width === 0 && observedContext?.canvas.height === 0,
        };
      } finally {
        delete globalThis.__PUBLIC_PEN_REJECTION__;
        CanvasRenderingContext2D.prototype.stroke = originalStroke;
        observer.dispose();
        await loading.destroy();
        if (baseline) baseline.canvas.width = baseline.canvas.height = 0;
      }

      // Separate typed-source boundary tests. The source is explicitly synthetic,
      // never represented as parsed PDF evidence. Path2D/native strokes are real.
      // Native replay uses an independent snapshot so source-only mutations leave
      // the intended native call/frame unchanged (including .75 -> .5 clamping).
      const run = (mode) => {
        const O = pdfjs.OPS;
        const ops = [],
          args = [];
        const add = (name, a) => {
          ops.push(O[name]);
          args.push(a);
        };
        if (mode !== "default")
          add("setLineWidth", [mode === "thick" ? 8 : mode === "hairline" ? 0 : 0.75]);
        if (mode === "restore") {
          add("save", null);
          add("setLineWidth", [8]);
          add("restore", null);
        }
        if (mode === "gstate" || mode === "mutate-gstate") add("setGState", [[["LW", 0.75]]]);
        const gstateD = ["gstate-d-solid", "gstate-d-valid", "mutate-gstate-d"].includes(mode);
        if (mode === "gstate-d-solid") add("setDash", [[3, 2], 1]);
        if (gstateD)
          add("setGState", [[["D", mode === "gstate-d-solid" ? [[], 0] : [[2, 3], 0.5]]]]);
        if (mode === "scale" || mode === "hairline") add("transform", [2, 0, 0, 2, 0, 0]);
        add("constructPath", [
          O.stroke,
          [new Float32Array([0, 10, 20, 1, 50, 20])],
          new Float32Array([10, 20, 50, 20]),
        ]);
        const source = { fnArray: ops, argsArray: args };
        const replay = structuredClone(source);
        const context = fresh(128, 96),
          control = fresh(128, 96);
        for (const c of [context, control]) {
          c.fillStyle = "#ffffff";
          c.fillRect(0, 0, 128, 96);
          c.strokeStyle = "#000000";
        }
        let failed = false,
          failure,
          clip,
          owner,
          bound,
          drawCount = 0,
          sourceMutated = false;
        const nativeCalls = [];
        const dashTransitions = { control: [], observed: [] };
        const native = context.stroke;
        const observedNative = function (...a) {
          drawCount++;
          nativeCalls.push(nativePen(this));
          return Reflect.apply(native, this, a);
        };
        Object.defineProperty(context, "stroke", {
          configurable: true,
          writable: true,
          value: observedNative,
        });
        const originalPath = globalThis.Path2D;
        const issue = (error) => {
          failed = true;
          failure ??= error.message;
        };
        const render = (c, instrumented) => {
          let width = 1;
          const widths = [];
          for (let i = 0; i < replay.fnArray.length; i++) {
            if (instrumented) {
              try {
                clip.beforeOperation(i);
                owner.beforeOperation(i);
              } catch (error) {
                issue(error);
              }
            }
            const op = replay.fnArray[i],
              a = replay.argsArray[i];
            if (op === O.setLineWidth) {
              width = a[0];
              c.lineWidth = width;
            } else if (op === O.save) {
              widths.push(width);
              c.save();
            } else if (op === O.restore) {
              width = widths.pop();
              c.restore();
            } else if (op === O.transform) c.transform(...a);
            else if (op === O.setDash) {
              c.setLineDash(a[0]);
              c.lineDashOffset = a[1];
              dashTransitions[instrumented ? "observed" : "control"].push({
                dash: c.getLineDash(),
                offset: c.lineDashOffset,
              });
            } else if (op === O.setGState)
              for (const [key, value] of a[0]) {
                if (key === "LW") {
                  width = value;
                  c.lineWidth = width;
                } else if (key === "D") {
                  c.setLineDash(value[0]);
                  c.lineDashOffset = value[1];
                  dashTransitions[instrumented ? "observed" : "control"].push({
                    dash: c.getLineDash(),
                    offset: c.lineDashOffset,
                  });
                } else throw Error("SYNTHETIC_UNSUPPORTED_GSTATE");
              }
            else if (op === O.constructPath) {
              const path = new Path2D();
              path.moveTo(10, 20);
              path.lineTo(50, 20);
              const scale = Math.abs(c.getTransform().a);
              // Literal pinned uniform branch, independent of proposed pen DTO.
              c.lineWidth = width === 0 ? 1 / scale : Math.max(width, 1 / scale);
              if (mode === "native-width") c.lineWidth = 3;
              if (mode === "native-cap") c.lineCap = "round";
              if (mode === "native-join") c.lineJoin = "round";
              if (mode === "native-dash") c.setLineDash([2, 2]);
              if (instrumented && mode === "mutate-width") {
                args[0][0] = 0.5;
                sourceMutated = true;
              }
              if (instrumented && mode === "mutate-gstate") {
                args[1][0][0][1] = 0.5;
                sourceMutated = true;
              }
              if (instrumented && mode === "mutate-gstate-d") {
                // Mutate only the caller-owned nested source dash scalar after
                // beforeOperation. The independent native replay still uses 2.
                args[1][0][0][1][0][0] = 5;
                sourceMutated = true;
              }
              c.stroke(path);
            }
          }
        };
        let actual, expected, cleanup;
        // Control first: no owner/path wrappers, with the same deliberate native
        // perturbation. Rejection must not alter or suppress that native call.
        render(control, false);
        expected = frame(control);
        const baselineInk = expected.some((v, i) => i % 4 !== 3 && v !== 255);
        try {
          clip = createRectClipObserver({
            source,
            OPS: O,
            viewport: { width: 128, height: 96, transform: [1, 0, 0, 1, 0, 0] },
            ownerDocument: document,
            context,
            supportedGeometry: "source-paths",
            fail: () => {
              failed = true;
            },
            restorationFailed: () => {
              failed = true;
            },
          });
          owner = createNativeGeometryOwner({
            context,
            fail: () => {
              failed = true;
            },
            active: () => !failed,
            verify: (method, a) => clip.verifyGeometryCall(method, a),
            beforeGeometry(e) {
              bound = {
                source: copy(e.source),
                geometry: copy(e.geometry),
                frozen: frozen(e.geometry) && frozen(e.geometry?.pen),
                native: nativePen(e.context),
              };
            },
          });
          render(context, true);
          actual = frame(context);
          clip.finish();
          owner.assertStable();
        } catch (error) {
          issue(error);
        } finally {
          const ownerRestored = owner?.restore() ?? true;
          const clipRestored = clip?.restore() ?? true;
          cleanup =
            ownerRestored &&
            globalThis.Path2D === originalPath &&
            context.stroke === observedNative &&
            !Object.hasOwn(context, "save") &&
            !Object.hasOwn(context, "restore");
          // A failed observer may report false from restore after restoring all
          // descriptors. Record that separately, without turning it into success.
          if (!failed && !clipRestored) failed = true;
          delete context.stroke;
          context.canvas.width = context.canvas.height = 0;
          control.canvas.width = control.canvas.height = 0;
        }
        return {
          ok: !failed,
          failure,
          bound,
          nativeCalls,
          drawCount,
          sourceMutated,
          dashTransitions,
          baselineInk,
          declaredD: gstateD
            ? copy(replay.argsArray[replay.fnArray.indexOf(O.setGState)][0][0][1])
            : null,
          sourceDNow: gstateD ? copy(source.argsArray[ops.indexOf(O.setGState)][0][0][1]) : null,
          nativeExact: !!actual && same(actual, expected),
          cleanup,
        };
      };
      const cases = {};
      for (const mode of [
        "default",
        "thin",
        "hairline",
        "restore",
        "gstate",
        "scale",
        "thick",
        "mutate-width",
        "mutate-gstate",
        "native-width",
        "native-cap",
        "native-join",
        "native-dash",
        "gstate-d-solid",
        "gstate-d-valid",
        "mutate-gstate-d",
      ])
        cases[mode] = run(mode);
      return { public: publicResult, cases };
    });
  } finally {
    await tab.close();
  }
});
after(async () => {
  await browser?.close();
  await server?.close();
  if (cache) await rm(cache, { recursive: true, force: true });
});

function publicPrerequisite() {
  const p = report.public;
  assert.equal(p.digest, "a14050a81de63e4844c5c611fdcc453d50ac544f98d4ed86254a52b6350509ab");
  assert.equal(
    p.ok,
    true,
    `PUBLIC NATIVE PREREQUISITE: ${p.failure}\n${JSON.stringify(
      {
        rejections: p.rejections,
        nativeCount: p.nativeCount,
        nativeExact: p.nativeExact,
        rgbaExact: p.rgbaExact,
        sourceWidth: p.firstSourceWidth,
        geometryRows: p.rows.length,
      },
      null,
      2,
    )}`,
  );
  assert.ok(p.glyphCount > 0);
  assert.ok(p.nativeCount > 0);
  assert.equal(p.nativeExact, true);
  assert.equal(p.rgbaExact, true);
  assert.equal(p.released, true);
  // Independent fixture generator literal: setLineWidth(.525), not .75.
  // At scale 1, PDF.js's minimum-device-stroke branch raises this to native 1.
  assert.equal(p.firstSourceWidth, 0.525);
  assert.equal(p.rows[0].native.nativeLineWidth, 1);
  assert.equal(p.rows[0].source.operatorOrder, 4);
  assert.deepEqual(p.rows[0].geometry.segments[0], {
    segmentOrdinal: 0,
    x0: 0.04,
    y0: 0.075,
    x1: 0.16,
    y1: 0.075,
  });
  return p;
}
function penMatches(row, width, minimum, transform) {
  const pen = row.geometry.pen;
  assert.ok(pen, "SOURCE_PEN_API_MISSING: geometry.pen after native/source prerequisites");
  assert.equal(row.frozen, true);
  assert.equal(pen.sourceLineWidth, width);
  assert.equal(pen.minimumDeviceStroke, minimum);
  assert.deepEqual(pen.sourceTransform, transform);
  for (const [key, value] of Object.entries(row.native)) assert.deepEqual(pen[key], value, key);
}
test("source pen: genuine public .525 source / native 1 minimum-stroke branch", () => {
  const p = publicPrerequisite();
  penMatches(p.rows[0], 0.525, true, p.rows[0].native.nativeTransform);
});
for (const [mode, width, minimum, scale, nativeWidth] of [
  ["default", 1, false, 1, 1],
  ["thin", 0.75, true, 1, 1],
  // Hairline width is in native user-space units: .5 * CTM scale 2 = device 1.
  ["hairline", 0, true, 2, 0.5],
  ["restore", 0.75, true, 1, 1],
  ["gstate", 0.75, true, 1, 1],
  ["scale", 0.75, false, 2, 0.75],
  ["thick", 8, false, 1, 8],
])
  test(`source pen typed-source boundary: ${mode}`, () => {
    publicPrerequisite();
    const c = report.cases[mode];
    assert.equal(c.ok, true, `TYPED SOURCE PREREQUISITE: ${c.failure}`);
    assert.equal(c.drawCount, 1);
    assert.equal(c.nativeExact, true);
    assert.equal(c.cleanup, true);
    assert.equal(c.nativeCalls[0].nativeLineWidth, nativeWidth);
    penMatches(c.bound, width, minimum, [scale, 0, 0, scale, 0, 0]);
  });
for (const mode of [
  "mutate-width",
  "mutate-gstate",
  "native-width",
  "native-cap",
  "native-join",
  "native-dash",
])
  test(`source pen rejects ${mode} while preserving the real native stroke`, () => {
    publicPrerequisite();
    const control = report.cases[mode === "mutate-gstate" ? "gstate" : "thin"];
    assert.equal(control.ok, true, `TYPED SOURCE CONTROL: ${control.failure}`);
    assert.equal(control.drawCount, 1);
    assert.equal(control.nativeExact, true);
    const c = report.cases[mode];
    assert.equal(c.drawCount, 1, "fault must reach the genuine native stroke exactly once");
    assert.equal(c.nativeExact, true);
    assert.equal(c.cleanup, true);
    if (mode.startsWith("mutate-")) assert.equal(c.sourceMutated, true);
    assert.equal(c.ok, false, "source/native pen mismatch must withhold observer admission");
    assert.equal(c.failure, ERROR);
  });

function gstateDNative(c, solid) {
  assert.equal(c.baselineInk, true, "independent real native D control must draw visible ink");
  const expected = solid ? [[], 0] : [[2, 3], 0.5];
  assert.deepEqual(c.declaredD, expected, "independent typed-source D operands");
  const transitions = solid
    ? [
        { dash: [3, 2], offset: 1 },
        { dash: [], offset: 0 },
      ]
    : [{ dash: [2, 3], offset: 0.5 }];
  assert.deepEqual(c.dashTransitions.control, transitions);
  assert.equal(c.ok, true, `GSTATE_D_OBSERVER_ADMISSION: ${c.failure}`);
  assert.equal(c.drawCount, 1);
  assert.equal(c.nativeExact, true);
  assert.equal(c.cleanup, true);
  assert.deepEqual(c.dashTransitions.observed, transitions);
  assert.deepEqual(c.nativeCalls[0].dash, expected[0]);
  assert.equal(c.nativeCalls[0].dashOffset, expected[1]);
  assert.equal(c.nativeCalls[0].nativeLineWidth, 1);
  penMatches(c.bound, 0.75, true, [1, 0, 0, 1, 0, 0]);
}
for (const mode of ["gstate-d-solid", "gstate-d-valid"])
  test(`source pen admits native GState D schema: ${mode}`, () => {
    publicPrerequisite();
    gstateDNative(report.cases[mode], mode === "gstate-d-solid");
  });
test("source pen rejects nested GState D scalar mutation after native state setup", () => {
  publicPrerequisite();
  // Unsupported D cannot masquerade as successful mutation detection.
  gstateDNative(report.cases["gstate-d-valid"], false);
  const c = report.cases["mutate-gstate-d"];
  assert.equal(c.baselineInk, true);
  assert.deepEqual(c.declaredD, [[2, 3], 0.5]);
  assert.equal(c.sourceMutated, true);
  assert.deepEqual(c.sourceDNow, [[5, 3], 0.5]);
  assert.equal(c.drawCount, 1);
  assert.equal(c.nativeExact, true);
  assert.equal(c.cleanup, true);
  assert.deepEqual(c.dashTransitions.observed, [{ dash: [2, 3], offset: 0.5 }]);
  assert.deepEqual(c.nativeCalls[0].dash, [2, 3]);
  assert.equal(c.nativeCalls[0].dashOffset, 0.5);
  assert.equal(c.ok, false, "nested D source mutation must withhold admission");
  assert.equal(c.failure, ERROR);
});
