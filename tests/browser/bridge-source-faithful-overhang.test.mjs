import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));

let server, browser, origin, cache;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/public-contribution-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    plugins: [observe],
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

// Observation-only source taps: original functions, arguments and return values
// are preserved. No manufactured receipt, guard, source or probe result.
const observe = {
  name: "public-overhang-observation",
  enforce: "pre",
  transform(code, id) {
    const file = id.split("?")[0];
    const put = (anchor, extra, before = false) => {
      assert.equal(code.split(anchor).length, 2, "observation anchor changed: " + anchor);
      code = code.replace(anchor, before ? extra + anchor : anchor + extra);
    };
    if (file === resolve(root, "lib/trace/record-extract/page-support.ts")) {
      put(
        "  const owner = resolveOwner(input.owner);\n  dimensions(input.width, input.height);",
        "\n  globalThis.__OH__?.('support-start');",
      );
      put(
        "    supportReceipts.set(result, {",
        "    globalThis.__OH__?.('support-result', result);\n",
        true,
      );
      put("export function beginSupportBoundContributionProbe(\n", "");
      const start = code.indexOf("export function beginSupportBoundContributionProbe(");
      const at = code.indexOf('  if (!input || typeof input !== "object") fail();', start);
      assert.ok(at > start);
      code = code.slice(0, at) + "  globalThis.__OH__?.('bound-begin', input);\n" + code.slice(at);
      put(
        "        const stats = Object.freeze({ readBytes: reads, peakBytes: peak, visits });",
        "\n        globalThis.__OH__?.('probe-finish', {earlier:earlierToken,later:laterToken,bound:!!supportCheck});",
      );
    } else if (file === resolve(root, "lib/trace/record-extract/glyph-ink-observer.ts")) {
      put(
        '            Object.defineProperty(output, "assertSourceFonts", { value: assertSourceFonts });',
        "\n            globalThis.__OH__?.('guard-issued', assertSourceFonts);",
      );
      put(
        "                  !checkingSourceFonts ||\n                  sourceSignal.aborted\n                )\n                  reject();",
        "\n                globalThis.__OH__?.('guard-ok', assertSourceFonts);",
      );
    } else if (file === resolve(root, "lib/trace/record-extract/pdf-text-layout.ts")) {
      put(
        "              onExpectedGlyph(event);",
        "\n              globalThis.__OH__?.('slot', event);",
      );
    } else return;
    return { code, map: null };
  },
};

// Approved source-faithful contribution criterion; not natural spacing,
// readability or original-font-metric authentication. Negative companion suites:
// support-bound-contribution, observer-source-font-lifetime,
// bridge-text-composition, bridge-composition-source-guard, protected-pixel-parser.
test("public overhang uses live whole-support receipt and source-font guards", async () => {
  const tab = await browser.newPage(),
    external = [],
    errors = [];
  tab.on("pageerror", (e) => errors.push(e.message));
  await tab.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.origin !== new URL(origin).origin) {
      external.push(u.origin);
      return r.abort();
    }
    if (u.pathname === "/")
      return r.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Public source-faithful overhang</title>",
      });
    return r.continue();
  });
  try {
    await tab.goto(origin);
    const v = await tab.evaluate(async () => {
      const { createTwoPassPixelBridge } =
        await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts");
      const { createPinnedPageReplay } =
        await import("/lib/trace/record-extract/pinned-page-replay.ts");
      const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
      const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
      const assets = "/trace-pdfjs/6.3.289/",
        pdfjs = await import(assets + "pdf.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
      const bytes = new Uint8Array(
        await (
          await fetch("/tests/fixtures/record-extract/pdf/synthetic-native-2022.pdf")
        ).arrayBuffer(),
      );
      const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
        .map((x) => x.toString(16).padStart(2, "0"))
        .join("");
      const options = {
        fontExtraProperties: true,
        isEvalSupported: false,
        verbosity: 0,
        cMapUrl: assets + "cmaps/",
        cMapPacked: true,
        standardFontDataUrl: assets + "standard_fonts/",
        wasmUrl: assets + "wasm/",
      };
      const events = [],
        guards = [],
        slots = [],
        supports = [],
        calls = [[], [], []],
        frames = [];
      let phase = 0,
        active,
        bridge,
        loading,
        baselineLoading;
      const native = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (...args) {
        if (this === active) {
          const t = this.getTransform();
          calls[phase].push({ args, m: [t.a, t.b, t.c, t.d, t.e, t.f] });
        }
        return Reflect.apply(native, this, args);
      };
      globalThis.__OH__ = (kind, value) => {
        if (kind === "guard-issued") {
          guards.push(value);
          events.push({ kind, guard: guards.length - 1 });
        } else if (kind === "guard-ok") events.push({ kind, guard: guards.indexOf(value) });
        else if (kind === "slot") {
          if (value.operatorOrder === 1321 && [10, 11].includes(value.glyphOrdinal))
            slots.push({
              phase,
              ordinal: value.glyphOrdinal,
              slot: JSON.parse(JSON.stringify(value.slot)),
            });
        } else if (kind === "support-result") {
          supports.push(value);
          const rows = value.paints;
          const a = rows.find((x) => x.id === 762),
            b = rows.find((x) => x.id === 763);
          events.push({
            kind,
            a: a
              ? {
                  support: [...a.support],
                  clipped: [...a.clipped],
                  opaque: [...a.opaqueOverwritePixels],
                }
              : null,
            b: b
              ? {
                  support: [...b.support],
                  clipped: [...b.clipped],
                  opaque: [...b.opaqueOverwritePixels],
                }
              : null,
            others: rows
              .filter((x) => x.id !== 762 && x.id !== 763)
              .flatMap((x) =>
                x.support.filter((p) => p === 803 * 750 + 313 || p === 804 * 750 + 313),
              ),
          });
        } else if (kind === "bound-begin")
          events.push({
            kind,
            a: value.earlier.id,
            b: value.later.id,
            receipt: supports.includes(value.support),
            pixels: [...value.pixels],
          });
        else if (kind === "probe-finish")
          events.push({ kind, a: value.earlier.id, b: value.later.id, bound: value.bound });
        else events.push({ kind });
      };
      const canvases = [];
      try {
        bridge = createTwoPassPixelBridge(document);
        loading = pdfjs.getDocument({ ...options, data: new Uint8Array(bytes) });
        const page = await (await loading.promise).getPage(1),
          viewport = page.getViewport({ scale: 1 });
        const source = snapshotPdfOperators(await page.getOperatorList(), pdfjs.OPS.constructPath),
          sourceBefore = JSON.stringify(source);
        baselineLoading = pdfjs.getDocument({ ...options, data: new Uint8Array(bytes) });
        const bp = await (await baselineLoading.promise).getPage(1),
          bc = document.createElement("canvas");
        bc.width = 750;
        bc.height = 1050;
        canvases.push(bc);
        const ctx = bc.getContext("2d", { willReadFrequently: true });
        ctx.direction = "ltr";
        ctx.textAlign = "left";
        active = ctx;
        await bp.render({ canvas: bc, canvasContext: ctx, viewport }).promise;
        const baseline = ctx.getImageData(0, 0, 750, 1050).data;
        active = undefined;
        const signal = new AbortController().signal,
          replay = createPinnedPageReplay({ page, source, OPS: pdfjs.OPS, viewport, signal });
        const output = await bridge.observePage({
          operators: source,
          OPS: pdfjs.OPS,
          viewport,
          signal,
          supportedPaints: "fill-and-stroke",
          supportedClips: "rectangular-end-path",
          supportedGeometry: "source-paths",
          resolveFont: (id) => page.commonObjs.get(id),
          render({ canvas, context, operationsFilter }) {
            phase++;
            active = context;
            canvases.push(canvas);
            const task = replay.render({ canvas, context, operationsFilter });
            return {
              cancel: () => task.cancel(),
              promise: task.promise.then(() => {
                const rgba = context.getImageData(0, 0, 750, 1050).data;
                frames.push(
                  rgba.length === baseline.length && rgba.every((x, i) => x === baseline[i]),
                );
                active = undefined;
              }),
            };
          },
          getTextPaints: () =>
            collectPageStructure(
              source,
              { page: 1, ...viewport },
              pdfjs.OPS,
              replay.getRecordedBBoxes(),
            ).textPaints ?? [],
        });
        const result = {
          hash,
          events,
          slots,
          frames,
          calls,
          sourceUnchanged: JSON.stringify(source) === sourceBefore,
          guardCount: guards.length,
          paintCount: output.pixels.paintCount,
          final: output.pixels.finalFrameVerified,
          composed: [output.pixels.composedText(762), output.pixels.composedText(763)],
          sources: output.pixels.assessments
            .filter((x) => [762, 763].includes(x.source.paintId))
            .map((x) => x.source),
        };
        return result;
      } finally {
        bridge?.dispose();
        await loading?.destroy();
        await baselineLoading?.destroy();
        CanvasRenderingContext2D.prototype.fillText = native;
        delete globalThis.__OH__;
        for (const c of canvases) {
          c.width = 0;
          c.height = 0;
        }
      }
    });
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    assert.equal(v.hash, "45e667125973f594c9797da06cbd9577ecb10fd4bbb2836673c2dddaad7c2e5f");
    assert.deepEqual(v.frames, [true, true], "native full-frame baseline prerequisite");
    assert.ok(v.calls[0].length > 0);
    assert.deepEqual(v.calls[1], v.calls[0]);
    assert.deepEqual(v.calls[2], v.calls[0]);
    assert.equal(v.sourceUnchanged, true);
    assert.equal(v.final, true);
    assert.equal(v.guardCount, 2, "SOURCE_FONT_GUARD_PREREQUISITE_MISSING");
    assert.deepEqual(
      v.sources.map((s) => [s.paintId, s.operatorOrder, s.glyphOrdinal, s.callOrdinal]),
      [
        [762, 1321, 10, 9],
        [763, 1321, 11, 10],
      ],
    );
    const a = v.slots.find((s) => s.phase === 1 && s.ordinal === 10)?.slot,
      b = v.slots.find((s) => s.phase === 1 && s.ordinal === 11)?.slot;
    assert.ok(a?.end && b?.origin, "SOURCE_ENDPOINT_PREREQUISITE_MISSING");
    assert.equal(a.end[0], 312.999996);
    assert.deepEqual(a.end, b.origin);
    assert.ok(313 > a.end[0]);
    const support = v.events.find((e) => e.kind === "support-result");
    assert.ok(support?.a && support.b);
    const pixels = [803 * 750 + 313, 804 * 750 + 313];
    assert.deepEqual(
      support.a.support.filter((p) => support.b.support.includes(p)),
      pixels,
    );
    assert.deepEqual(support.a.support, support.a.clipped);
    assert.deepEqual(support.b.support, support.b.clipped);
    assert.ok(
      support.a.support.some((p) => !support.b.support.includes(p)) &&
        support.b.support.some((p) => !support.a.support.includes(p)),
    );
    assert.deepEqual(support.others, []);
    for (const p of pixels)
      assert.ok(!support.a.opaque.includes(p) && !support.b.opaque.includes(p));
    // Functional RED starts only after the genuine source/native prerequisites.
    assert.deepEqual(
      v.composed,
      [true, true],
      "source-faithful overhang must be admitted after real bound probes",
    );
    const begin = v.events.findIndex((e) => e.kind === "bound-begin" && e.a === 762 && e.b === 763);
    const finish = v.events.findIndex(
      (e) => e.kind === "probe-finish" && e.a === 762 && e.b === 763 && e.bound,
    );
    assert.ok(begin >= 0 && finish > begin);
    assert.equal(v.events[begin].receipt, true);
    assert.deepEqual(v.events[begin].pixels, pixels);
    const ss = v.events.findIndex((e) => e.kind === "support-start"),
      se = v.events.findIndex((e) => e.kind === "support-result");
    const guardBetween = (lo, hi) =>
      v.events.slice(lo + 1, hi).some((e) => e.kind === "guard-ok" && e.guard === 0);
    assert.ok(guardBetween(-1, ss), "first source guard before whole-support");
    assert.ok(guardBetween(se, begin), "first source guard after support and before probe");
    assert.ok(guardBetween(finish, v.events.length), "first source guard after probe");
  } finally {
    await tab.close();
  }
});
