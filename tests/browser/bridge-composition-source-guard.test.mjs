// Adversarial producer seam over a genuine public PDF/native two-pass bridge.
// Only the second pass's immutable slot sideband is replaced. PDF bytes,
// operators, native arguments, canvas state, and pixels are never mutated.
// A successful synthetic capability or registry entry is never manufactured.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
const hash = "45e667125973f594c9797da06cbd9577ecb10fd4bbb2836673c2dddaad7c2e5f";
const producerSeam = {
  name: "public-adversarial-source-slot-producer",
  enforce: "pre",
  transform(source, id) {
    const file = id.split("?")[0];
    if (file === resolve(root, "lib/trace/record-extract/pdf-text-layout.ts")) {
      const anchor =
        '              Object.defineProperty(event, "slot", {\n                value: slot,';
      assert.equal(source.split(anchor).length, 2, "source slot producer seam changed");
      return {
        code: source.replace(
          anchor,
          '              Object.defineProperty(event, "slot", {\n                value: globalThis.__PUBLIC_SLOT_GUARD_SEAM__?.(event, slot) ?? slot,',
        ),
        map: null,
      };
    }
    if (file === resolve(root, "lib/trace/record-extract/glyph-ink-observer.ts")) {
      const anchor =
        "        } catch (error) {\n          latch(error);\n          cancel();\n          return rejectFailure();\n        } finally {\n          pageOpen = false;";
      assert.equal(source.split(anchor).length, 2, "observer failure diagnostic seam changed");
      const diagnostic = `const reportPublicSlotGuardError = (() => {
  let active = false;
  return (error: unknown) => {
    if (active) return;
    active = true;
    try {
      globalThis.__PUBLIC_SLOT_GUARD_ERROR__?.(error);
    } catch {
      // Only test diagnostic errors are isolated; the original failure is already latched.
    } finally {
      active = false;
    }
  };
})();\n`;
      return {
        code:
          diagnostic +
          source.replace(
            anchor,
            "        } catch (error) {\n          latch(error);\n          reportPublicSlotGuardError(error);\n          cancel();\n          return rejectFailure();\n        } finally {\n          pageOpen = false;",
          ),
        map: null,
      };
    }
  },
};
let server, browser, origin, cache;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/public-bridge-slot-guard-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    plugins: [producerSeam],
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

for (const kind of ["control", "second-pass-advance"]) {
  test(`actual bridge source slot guard: ${kind}`, async () => {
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
          body: "<!doctype html><title>Public bridge source slot guard</title>",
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
        const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
        const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
        const assets = "/trace-pdfjs/6.3.289/",
          pdfjs = await import(assets + "pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
        const nativeFill = CanvasRenderingContext2D.prototype.fillText;
        let loading,
          bridge,
          activeContext,
          phase = 0,
          targetOrder,
          mutations = 0;
        const calls = [[], []],
          operations = [[], []],
          frames = [],
          slots = [],
          observerErrors = [];
        const canvases = [],
          contexts = [];
        const clone = (value) => JSON.parse(JSON.stringify(value));
        const freeze = (value) => {
          if (value && typeof value === "object") {
            Object.values(value).forEach(freeze);
            Object.freeze(value);
          }
          return value;
        };
        const frozen = (value) =>
          !value ||
          typeof value !== "object" ||
          (Object.isFrozen(value) && Object.values(value).every(frozen));
        CanvasRenderingContext2D.prototype.fillText = function (...args) {
          if (this === activeContext) {
            const t = this.getTransform();
            calls[phase - 1].push({
              args,
              font: this.font,
              fill: this.fillStyle,
              alpha: this.globalAlpha,
              composite: this.globalCompositeOperation,
              transform: [t.a, t.b, t.c, t.d, t.e, t.f],
            });
          }
          return Reflect.apply(nativeFill, this, args);
        };
        globalThis.__PUBLIC_SLOT_GUARD_ERROR__ = (error) =>
          observerErrors.push(
            error instanceof Error
              ? { message: error.message, stack: error.stack }
              : { message: String(error) },
          );
        globalThis.__PUBLIC_SLOT_GUARD_SEAM__ = (event, original) => {
          if (event.operatorOrder !== targetOrder || event.glyphOrdinal !== 0) return original;
          let delivered = original;
          if (kind === "second-pass-advance" && phase === 2) {
            delivered = clone(original);
            delivered.advance[0] += 1e-6;
            freeze(delivered);
            mutations++;
          }
          slots.push({
            phase,
            operatorOrder: event.operatorOrder,
            glyphOrdinal: event.glyphOrdinal,
            unicode: event.unicode,
            original: clone(original),
            delivered: clone(delivered),
            originalFrozen: frozen(original),
            deliveredFrozen: frozen(delivered),
            separateOwned:
              delivered !== original &&
              delivered.advance !== original.advance &&
              delivered.state !== original.state &&
              delivered.state.fontMatrix !== original.state.fontMatrix &&
              delivered.state.deviceTextMatrix !== original.state.deviceTextMatrix &&
              delivered.tjBefore !== original.tjBefore,
          });
          return delivered;
        };
        let result;
        try {
          // Must precede getDocument/FontFace registration: the observer owns
          // this actual font load and rejects inherited faces by design.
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
          const targets = source.fnArray.flatMap((op, i) =>
            op === pdfjs.OPS.showText &&
            source.argsArray[i][0]
              .filter((v) => typeof v === "object")
              .map((v) => v.unicode)
              .join("") === "담임성명"
              ? [i]
              : [],
          );
          if (targets.length !== 1)
            throw Error("NATIVE PREREQUISITE: unique public 담임성명 source missing");
          targetOrder = targets[0];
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
          const fontData = refs.map((id) => ({
            id,
            bytes: Array.from(pdfPage.commonObjs.get(id).data ?? []),
          }));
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
              render({ canvas, context, operationsFilter }) {
                const pass = ++phase;
                activeContext = context;
                canvases.push(canvas);
                contexts.push(context);
                const task = replay.render({
                  canvas,
                  context,
                  operationsFilter(index) {
                    operations[pass - 1].push(index);
                    return operationsFilter(index);
                  },
                });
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
          const frameHashes = await Promise.all(
            frames.map(async (frame) =>
              [...new Uint8Array(await crypto.subtle.digest("SHA-256", frame))]
                .map((v) => v.toString(16).padStart(2, "0"))
                .join(""),
            ),
          );
          result = {
            sha256,
            dimensions: [viewport.width, viewport.height],
            phase,
            calls,
            operations,
            slots,
            mutations,
            observerErrors,
            failure: failure ?? null,
            issued: !!output,
            frameLengths: frames.map((f) => f.length),
            frameHashes,
            fullRGBAEqual:
              frames.length === 2 &&
              frames[0].length === frames[1].length &&
              frames[0].every((v, i) => v === frames[1][i]),
            sourceUnchanged: JSON.stringify(source) === sourceBefore,
            fontDataUnchanged: fontData.every((f) => {
              const now = pdfPage.commonObjs.get(f.id).data;
              return (now?.length ?? 0) === f.bytes.length && f.bytes.every((v, i) => now[i] === v);
            }),
            ...(output
              ? {
                  passes: output.pixels.passes,
                  finalFrameVerified: output.pixels.finalFrameVerified,
                  glyphCount: output.glyphs.length,
                  nativeTextPaintCount: output.pixels.assessments.filter(
                    (row) => row.source.kind === "text-fill",
                  ).length,
                }
              : {}),
          };
        } finally {
          bridge?.dispose();
          await loading?.destroy();
          CanvasRenderingContext2D.prototype.fillText = nativeFill;
          delete globalThis.__PUBLIC_SLOT_GUARD_SEAM__;
          delete globalThis.__PUBLIC_SLOT_GUARD_ERROR__;
        }
        return {
          ...result,
          released: canvases.every((c) => c.width === 0 && c.height === 0),
          restored: contexts.every((c) =>
            ["fillText", "strokeText", "clip", "save", "restore"].every(
              (k) => !Object.hasOwn(c, k),
            ),
          ),
        };
      }, kind);
      const pre = "NATIVE PREREQUISITE NOT ESTABLISHED";
      assert.deepEqual(external, [], pre);
      assert.deepEqual(errors, [], pre);
      assert.equal(value.sha256, hash, pre);
      assert.deepEqual(value.dimensions, [750, 1050], pre);
      assert.equal(value.phase, 2, pre);
      assert.deepEqual(value.frameLengths, [750 * 1050 * 4, 750 * 1050 * 4], pre);
      assert.equal(value.fullRGBAEqual, true, pre);
      assert.equal(value.frameHashes[0], value.frameHashes[1], pre);
      assert.equal(value.sourceUnchanged, true, pre);
      assert.equal(value.fontDataUnchanged, true, pre);
      assert.ok(value.calls[0].length > 2, pre);
      assert.deepEqual(value.calls[0], value.calls[1], pre);
      assert.ok(value.operations[0].length > value.calls[0].length, pre);
      assert.deepEqual(value.operations[0], value.operations[1], pre);
      assert.equal(value.slots.length, 2, pre);
      assert.deepEqual(
        value.slots.map((s) => [s.phase, s.glyphOrdinal, s.unicode]),
        [
          [1, 0, "담"],
          [2, 0, "담"],
        ],
        pre,
      );
      assert.deepEqual(value.slots[0].original, value.slots[1].original, pre);
      assert.ok(
        value.slots.every((s) => s.originalFrozen && s.deliveredFrozen),
        pre,
      );
      assert.deepEqual(value.slots[0].delivered, value.slots[0].original, pre);
      assert.equal(value.released, true);
      assert.equal(value.restored, true);
      if (kind === "control") {
        assert.equal(value.mutations, 0, pre);
        assert.deepEqual(value.slots[1].delivered, value.slots[1].original, pre);
        assert.deepEqual(value.observerErrors, []);
        assert.equal(value.failure, null);
        assert.equal(value.issued, true);
        assert.equal(value.passes, 2);
        assert.equal(value.finalFrameVerified, true);
        assert.ok(value.glyphCount > 2);
        assert.equal(value.nativeTextPaintCount, value.calls[0].length);
      } else {
        assert.equal(value.mutations, 1, pre);
        assert.equal(value.slots[1].separateOwned, true, pre);
        const expected = structuredClone(value.slots[1].original);
        expected.advance[0] += 1e-6;
        assert.deepEqual(
          value.slots[1].delivered,
          expected,
          "only owned second-pass advance[0] may differ",
        );
        assert.equal(
          value.issued,
          false,
          "RED: actual two-pass native/RGBA unchanged but mismatching sourceSlot was admitted",
        );
        assert.equal(value.failure, "PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
        // An earlier genuine observer guard is also safe rejection. Its cause
        // is returned separately instead of claiming new bridge enforcement.
        if (value.observerErrors.length)
          console.info("source slot rejected by existing observer:", value.observerErrors);
      }
    } finally {
      await page.close();
    }
  });
}
