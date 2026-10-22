// Real public PDF -> pinned replay -> native candidate -> bridge. Readonly sideband.
// Negative cases alone omit a physical stroke or mismatch a source Unicode field.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
const once = (s, a, extra) => {
  assert.equal(s.split(a).length, 2, "OBSERVATION_ANCHOR_CHANGED");
  return s.replace(a, extra + a);
};
let server, browser, cache, origin;
before(async () => {
  cache = await mkdtemp(resolve(tmpdir(), "p8-nodraw-bridge-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
    plugins: [
      {
        name: "readonly-nodraw-boundaries",
        enforce: "pre",
        transform(s, id) {
          if (id.split("?")[0].endsWith("/lib/trace/record-extract/glyph-ink-observer.ts"))
            return {
              code: once(
                s,
                '            if (event.kind === "no-draw-whitespace") {',
                '            if (event.kind === "no-draw-whitespace") globalThis.__NODRAW_CHECKED__?.({unicode:event.unicode,ordinal:event.glyphOrdinal,call:event.callOrdinal,reason:event.reason,mode:event.slot.state.mode});\n',
              ),
              map: null,
            };
          if (id.split("?")[0].endsWith("/lib/trace/record-extract/two-pass-pixel-bridge.ts"))
            return {
              code: once(
                s,
                '            if (!("paints" in glyph) || glyph.sourceSlot?.state.mode !== 2) continue;',
                "            globalThis.__NODRAW_WITNESS__?.({unicode:glyph.unicode,count:glyph.paints?.length,mode:glyph.sourceSlot?.state.mode});\n",
              ),
              map: null,
            };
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
async function run(kind) {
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
        body: "<!doctype html><title>No-draw bridge</title>",
      });
    if (u.pathname.startsWith("/work/")) return route.abort();
    return route.continue();
  });
  try {
    await page.goto(origin);
    const r = await page.evaluate(async (kind) => {
      const { createTwoPassPixelBridge } =
        await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts");
      const { createPinnedPageReplay } =
        await import("/lib/trace/record-extract/pinned-page-replay.ts");
      const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
      const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
      const { createPixelRegionBudget, getPixelRegionStats, disposePixelRegionBudget } =
        await import("/lib/trace/record-extract/pixel-region-index.ts");
      const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs"),
        assets = "/trace-pdfjs/6.3.289/";
      pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
      const bridge = createTwoPassPixelBridge(document),
        budget = createPixelRegionBudget();
      const suffix = kind.startsWith("drawn-space")
        ? "drawn-space"
        : kind === "only" || kind === "unexpected-space-draw"
          ? "only"
          : kind === "draw-control" || kind === "missing-stroke"
            ? "draw-only"
            : "mixed";
      const data = new Uint8Array(
        await (
          await fetch(`/tests/fixtures/record-extract/pdf/synthetic-mode2-nodraw-${suffix}.pdf`)
        ).arrayBuffer(),
      );
      const opts = {
        fontExtraProperties: true,
        isEvalSupported: false,
        verbosity: 0,
        standardFontDataUrl: assets + "standard_fonts/",
        cMapUrl: assets + "cmaps/",
        cMapPacked: true,
        wasmUrl: assets + "wasm/",
      };
      const baselineLoad = pdfjs.getDocument({ ...opts, data: data.slice() }),
        load = pdfjs.getDocument({ ...opts, data: data.slice() });
      const proto = CanvasRenderingContext2D.prototype,
        originals = new Map(
          ["fillText", "strokeText"].map((n) => [n, Object.getOwnPropertyDescriptor(proto, n)]),
        );
      let baselineCtx,
        actualCtx,
        baselineCalls = [],
        actualCalls = [],
        output,
        injected = 0;
      const borrowed = [],
        frames = [],
        calls = [],
        report = { kind, checked: [], witness: [] };
      globalThis.__NODRAW_CHECKED__ = (r) => report.checked.push(r);
      globalThis.__NODRAW_WITNESS__ = (r) => report.witness.push(r);
      for (const [name, d] of originals)
        Object.defineProperty(proto, name, {
          ...d,
          value: function (...args) {
            const m = this.getTransform();
            const row = { method: name, args: [...args], ctm: [m.a, m.b, m.c, m.d, m.e, m.f] };
            if (this === baselineCtx) baselineCalls.push(row);
            if (this === actualCtx) {
              actualCalls.push(row);
              if (
                (kind === "missing-stroke" && name === "strokeText" && injected === 0) ||
                (kind === "drawn-space-missing-one" && name === "strokeText" && injected === 0) ||
                (kind === "drawn-space-missing-both" && injected < 2)
              ) {
                injected++;
                return;
              }
            }
            return Reflect.apply(d.value, this, args);
          },
        });
      const native = document.createElement("canvas");
      try {
        const baseline = await (await baselineLoad.promise).getPage(1),
          p = await (await load.promise).getPage(1),
          viewport = p.getViewport({ scale: 1 });
        native.width = viewport.width;
        native.height = viewport.height;
        baselineCtx = native.getContext("2d", { willReadFrequently: true });
        await baseline.render({ canvas: native, canvasContext: baselineCtx, viewport }).promise;
        const rgba = new Uint8ClampedArray(
          baselineCtx.getImageData(0, 0, native.width, native.height).data,
        );
        report.baselineCalls = baselineCalls;
        report.opaque = rgba.every((v, i) => i % 4 !== 3 || v === 255);
        report.baselineInk = rgba.some((v, i) => i % 4 !== 3 && v !== 255);
        baselineCtx = undefined;
        const raw = await p.getOperatorList(),
          refs = new Set();
        report.raw = [];
        raw.fnArray.forEach((op, i) => {
          if (op === pdfjs.OPS.setFont) refs.add(raw.argsArray[i][0]);
          if (op === pdfjs.OPS.showText)
            raw.argsArray[i][0].forEach((g) => {
              if (typeof g !== "number")
                report.raw.push({
                  unicode: g.unicode,
                  isInFont: g.isInFont,
                  fontChar: g.fontChar,
                  width: g.width,
                });
            });
        });
        await Promise.all([...refs].map((id) => new Promise((done) => p.commonObjs.get(id, done))));
        report.fonts = [...refs].map((id) => {
          const f = p.commonObjs.get(id);
          return {
            embedded: f.data instanceof Uint8Array && f.data.length > 0,
            missing: f.missingFile === true,
          };
        });
        let input = raw;
        if (kind === "nonblank-source-fault") {
          input = { fnArray: [...raw.fnArray], argsArray: structuredClone(raw.argsArray) };
          input.fnArray.forEach((op, i) => {
            if (op === pdfjs.OPS.showText)
              for (const g of input.argsArray[i][0])
                if (typeof g !== "number" && g.unicode === " " && g.isInFont === false) {
                  g.unicode = "X";
                  injected++;
                }
          });
        }
        const source = snapshotPdfOperators(input, pdfjs.OPS.constructPath),
          signal = new AbortController().signal;
        const replay = createPinnedPageReplay({
          page: p,
          source,
          OPS: pdfjs.OPS,
          viewport,
          signal,
        });
        try {
          output = await bridge.observePage({
            signal,
            operators: source,
            OPS: pdfjs.OPS,
            viewport,
            supportedPaints: "fill-and-stroke",
            supportedClips: "rectangular-end-path",
            supportedGeometry: "source-paths",
            regionBudget: budget,
            resolveFont: (id) => p.commonObjs.get(id),
            render({ canvas, context, operationsFilter }) {
              borrowed.push(canvas);
              actualCtx = context;
              actualCalls = [];
              const task = replay.render({ canvas, context, operationsFilter });
              return {
                cancel: () => task.cancel(),
                promise: task.promise
                  .then(() => {
                    if (kind === "unexpected-space-draw" && injected === 0) {
                      injected++;
                      // Negative only. The source hook may reject before forwarding.
                      context.fillText(report.raw[0].fontChar, 0, 0);
                      context.strokeText(report.raw[0].fontChar, 0, 0);
                    }
                    frames.push(
                      new Uint8ClampedArray(
                        context.getImageData(0, 0, canvas.width, canvas.height).data,
                      ),
                    );
                    calls.push(actualCalls);
                  })
                  .finally(() => {
                    actualCtx = undefined;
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
          report.glyphs = output.glyphs.map((g) => ({
            unicode: g.unicode,
            ordinal: g.glyphOrdinal,
            paints: g.paints.map((p) => ({ kind: p.kind, call: p.callOrdinal })),
          }));
          report.assessmentCount = output.pixels.assessments.length;
          report.group = output.pixels.assessments
            .filter((r) => r.source.kind === "text-fill" || r.source.kind === "text-stroke")
            .map((r) => output.pixels.glyphGroupContribution(r.paintId));
        } catch (e) {
          report.error = e.message;
        }
        report.passes = frames.length;
        report.nativeEqual = frames.every(
          (f) => f.length === rgba.length && f.every((v, i) => v === rgba[i]),
        );
        report.callsEqual = calls.every((c) => JSON.stringify(c) === JSON.stringify(baselineCalls));
      } catch (e) {
        report.preflightError = e.message;
      } finally {
        bridge.dispose();
        bridge.dispose();
        report.retained = getPixelRegionStats(budget).retainedBytes;
        report.cleaned = borrowed.every((c) => c.width * c.height === 0);
        report.borrowed = borrowed.length;
        report.injected = injected;
        if (output) {
          try {
            void output.pixels.assessments;
            report.revoked = false;
          } catch {
            report.revoked = true;
          }
        }
        disposePixelRegionBudget(budget);
        native.width = native.height = 0;
        for (const [n, d] of originals) Object.defineProperty(proto, n, d);
        delete globalThis.__NODRAW_CHECKED__;
        delete globalThis.__NODRAW_WITNESS__;
        await baselineLoad.destroy();
        await load.destroy();
      }
      return report;
    }, kind);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    return r;
  } finally {
    await page.close();
  }
}
function premise(r) {
  assert.equal(r.preflightError, undefined, "FIXTURE_PREMISE: source/native setup");
  assert.equal(r.opaque, true);
  assert.ok(r.fonts.length > 0 && r.fonts.every((f) => f.embedded && !f.missing));
  assert.equal(r.cleaned, true);
  assert.equal(r.retained, 0);
}
for (const kind of ["mixed", "only"])
  test(`${kind}: source-verified no-draw row survives bridge without fabricated group`, async (t) => {
    const r = await run(kind);
    t.diagnostic(JSON.stringify(r));
    premise(r);
    const space = r.raw.filter((g) => g.unicode === " " && g.isInFont === false);
    assert.equal(space.length, 1, "NATIVE_PREMISE: real no-draw operator");
    assert.equal(r.baselineCalls.length, kind === "only" ? 0 : 4);
    assert.equal(r.injected, 0);
    assert.ok(
      r.checked.length >= 1 &&
        r.checked.every(
          (g) =>
            g.unicode === " " &&
            g.call === null &&
            g.reason === "pdfjs-isInFont-false" &&
            g.mode === 2,
        ),
      "NATIVE_PREMISE: candidate authenticated no-draw event",
    );
    assert.ok(
      r.witness.some((g) => g.unicode === " " && g.count === 0 && g.mode === 2),
      "REACH_PREMISE: no-draw reached actual witness selector",
    );
    assert.equal(r.nativeEqual, true);
    assert.equal(r.callsEqual, true);
    assert.ok(r.passes >= 1);
    assert.equal(
      r.error,
      undefined,
      "NODRAW_BRIDGE_RED: source-verified absence is not a missing fill/stroke pair",
    );
    assert.equal(r.passes, 2);
    assert.equal(r.revoked, true);
    const empty = r.glyphs.filter((g) => g.unicode === " ");
    assert.equal(empty.length, 1);
    assert.deepEqual(empty[0].paints, []);
    assert.equal(r.assessmentCount, kind === "only" ? 0 : 4);
    assert.deepEqual(r.group, kind === "only" ? [] : [true, true, true, true]);
    if (kind === "mixed") {
      assert.deepEqual(
        r.glyphs.map((g) => g.ordinal),
        [0, 1, 2],
      );
      assert.deepEqual(
        r.glyphs[2].paints.map((p) => p.call),
        [2, 3],
      );
    }
  });
test("draw-only native positive distinguishes a bridge setup failure from no-draw rejection", async (t) => {
  const r = await run("draw-control");
  t.diagnostic(JSON.stringify(r));
  premise(r);
  assert.equal(r.error, undefined);
  assert.equal(r.passes, 2);
  assert.equal(r.nativeEqual, true);
  assert.equal(r.callsEqual, true);
  assert.equal(r.checked.length, 0);
  assert.equal(r.revoked, true);
});
for (const kind of ["missing-stroke", "nonblank-source-fault"])
  test(`${kind}: failed source/native contract cannot use empty-paint exemption`, async (t) => {
    const r = await run(kind);
    t.diagnostic(JSON.stringify(r));
    premise(r);
    assert.equal(r.injected, 1, "negative fault must actually execute");
    assert.ok(
      [
        "PDF_GLYPH_INK_NOT_VERIFIED",
        "PDF_PINNED_PAGE_REPLAY_NOT_VERIFIED",
        "PDF_TWO_PASS_PIXELS_NOT_VERIFIED",
      ].includes(r.error),
      "reject source/native contract, not unrelated error",
    );
    assert.equal(r.glyphs, undefined);
    assert.equal(r.group, undefined);
    if (kind === "missing-stroke")
      assert.equal(
        r.raw.some((g) => g.isInFont === false),
        false,
        "negative has no legitimate no-draw slot",
      );
    else
      assert.ok(
        r.raw.some((g) => g.unicode === " " && g.isInFont === false),
        "original source stays a genuine no-draw positive; only negative snapshot is changed",
      );
  });

// U+0020 intentionally owns a visible embedded outline in this public font.
// This is a native-call contract, never reader approval of a blank cell.
test("drawn-space actual source has a required native pair, not a no-draw exemption", async (t) => {
  const r = await run("drawn-space-control");
  t.diagnostic(JSON.stringify(r));
  premise(r);
  assert.deepEqual(
    r.raw.map((g) => [g.unicode, g.isInFont]),
    [[" ", true]],
    "DRAWN_SPACE_PREMISE: original PDF.js source flag",
  );
  assert.equal(r.baselineCalls.length, 2);
  assert.equal(r.baselineInk, true);
  assert.deepEqual(
    r.baselineCalls.map((c) => c.args[0]),
    [r.raw[0].fontChar, r.raw[0].fontChar],
  );
  assert.equal(
    r.error,
    undefined,
    "DRAWN_SPACE_PREMISE: unmodified bridge accepts required native pair",
  );
  assert.equal(r.nativeEqual, true);
  assert.equal(r.callsEqual, true);
  assert.equal(r.passes, 2);
  assert.equal(r.checked.length, 0);
  assert.equal(r.assessmentCount, 2);
  assert.equal(r.revoked, true);
});
for (const kind of ["drawn-space-missing-one", "drawn-space-missing-both", "unexpected-space-draw"])
  test(`${kind}: whitespace cannot conceal a native call contract violation`, async (t) => {
    const r = await run(kind);
    t.diagnostic(JSON.stringify(r));
    premise(r);
    const unexpected = kind === "unexpected-space-draw";
    assert.deepEqual(
      r.raw.map((g) => [g.unicode, g.isInFont]),
      [[" ", !unexpected]],
      "unaltered native source determines whether draws are required",
    );
    assert.equal(r.baselineCalls.length, unexpected ? 0 : 2);
    assert.equal(
      r.injected,
      kind === "drawn-space-missing-both" ? 2 : 1,
      "negative fault actually executed",
    );
    assert.ok(
      [
        "PDF_GLYPH_INK_NOT_VERIFIED",
        "PDF_PINNED_PAGE_REPLAY_NOT_VERIFIED",
        "PDF_TWO_PASS_PIXELS_NOT_VERIFIED",
      ].includes(r.error),
      "exact source/native failure family",
    );
    assert.equal(r.glyphs, undefined);
    assert.equal(r.group, undefined);
  });
