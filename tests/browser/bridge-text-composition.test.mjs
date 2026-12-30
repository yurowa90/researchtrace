// Real public PDF bytes -> pinned source/native replay -> live bridge query.
// Hooks only observe existing source slots, native support, and native tile reads.
// This does not certify whole-reader acceptance or natural font advance metrics.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { deflateSync, inflateSync } from "node:zlib";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
const originalHash = "45e667125973f594c9797da06cbd9577ecb10fd4bbb2836673c2dddaad7c2e5f";
const kinds = ["original", "third-glyph", "white-cover"];
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

function ascii85(input) {
  const text = input.replace(/\s/g, "");
  assert.ok(text.endsWith("~>"));
  const bytes = [],
    group = [];
  const flush = (length) => {
    while (group.length < 5) group.push(84);
    const value = group.reduce((n, digit) => n * 85 + digit, 0);
    assert.ok(value <= 0xffffffff);
    for (let i = 0; i < length - 1; i++) bytes.push((value >>> (24 - i * 8)) & 255);
    group.length = 0;
  };
  for (const char of text.slice(0, -2)) {
    if (char === "z") {
      assert.equal(group.length, 0);
      bytes.push(0, 0, 0, 0);
    } else {
      const digit = char.charCodeAt(0) - 33;
      assert.ok(digit >= 0 && digit <= 84);
      group.push(digit);
      if (group.length === 5) flush(5);
    }
  }
  if (group.length) {
    assert.ok(group.length > 1);
    flush(group.length);
  }
  return Buffer.from(bytes);
}

async function fixtures() {
  const original = await readFile(
    resolve(root, "tests/fixtures/record-extract/pdf/synthetic-native-2022.pdf"),
  );
  assert.equal(digest(original), originalHash, "public source manifest changed");
  const text = original.toString("latin1");
  const start = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(text)?.[1]);
  const xref = text.slice(start);
  assert.ok(xref.startsWith("xref\n0 15\n"));
  const offsets = xref
    .split("\n")
    .slice(3, 17)
    .map((line) => Number(line.slice(0, 10)));
  const objects = new Map();
  for (let id = 1; id <= 14; id++) {
    const record = original
      .subarray(offsets[id - 1], offsets[id] ?? start)
      .toString("latin1")
      .trim();
    assert.ok(record.startsWith(`${id} 0 obj\n`) && record.endsWith("endobj"));
    objects.set(id, Buffer.from(record.slice(`${id} 0 obj\n`.length, -6).trimEnd(), "latin1"));
  }
  assert.match(objects.get(2).toString("latin1"), /\/Contents 12 0 R/);
  assert.match(objects.get(8).toString("latin1"), /\/ToUnicode 5 0 R/);
  const stream = objects.get(12).toString("latin1");
  assert.match(stream, /\/Filter \[ \/ASCII85Decode \/FlateDecode \]/);
  const decoded = inflateSync(ascii85(/stream\r?\n([\s\S]*?)endstream/.exec(stream)[1])).toString(
    "latin1",
  );
  const target =
    "BT 1 0 0 1 459.75 949.725 Tm 42.85714 Tz /F1+0 10.5 Tf 12.6 TL (\\016\\017\\020\\021) Tj ET";
  assert.equal(decoded.split(target).length, 2, "public 담임성명 source anchor changed");
  const variants = new Map([["original", original]]);
  for (const kind of kinds.slice(1)) {
    const replacement =
      kind === "third-glyph"
        ? target.replace(
            "(\\016\\017\\020\\021) Tj",
            "[(\\016\\017) 2000 (\\016) -1000 (\\020\\021)] TJ",
          )
        : target + "\nq 1 1 1 rg 464 955 1 1 re f Q";
    const compressed = deflateSync(Buffer.from(decoded.replace(target, replacement), "latin1"));
    const content = Buffer.concat([
      Buffer.from(`<< /Filter /FlateDecode /Length ${compressed.length} >>\nstream\n`),
      compressed,
      Buffer.from("\nendstream"),
    ]);
    const chunks = [original.subarray(0, offsets[0])],
      positions = [0];
    let size = chunks[0].length;
    for (let id = 1; id <= 14; id++) {
      positions.push(size);
      const body = id === 12 ? content : objects.get(id);
      // In particular the complete FontFile2, font dictionary, and ToUnicode
      // objects are retained verbatim, rather than a fabricated source DTO.
      if (id !== 12) assert.deepEqual(body, objects.get(id));
      const chunk = Buffer.concat([Buffer.from(`${id} 0 obj\n`), body, Buffer.from("\nendobj\n")]);
      chunks.push(chunk);
      size += chunk.length;
    }
    chunks.push(
      Buffer.from(
        "xref\n0 15\n0000000000 65535 f \n" +
          positions
            .slice(1)
            .map((p) => `${String(p).padStart(10, "0")} 00000 n \n`)
            .join("") +
          `trailer\n<< /Root 9 0 R /Info 10 0 R /Size 15 >>\nstartxref\n${size}\n%%EOF\n`,
      ),
    );
    variants.set(kind, Buffer.concat(chunks));
  }
  return variants;
}

const observationOnly = {
  name: "public-bridge-composition-observation",
  enforce: "pre",
  transform(source, id) {
    const file = id.split("?")[0];
    let anchor, addition;
    if (file === resolve(root, "lib/trace/record-extract/pdf-text-layout.ts")) {
      anchor = "              onExpectedGlyph(event);";
      addition = "\n              globalThis.__PUBLIC_COMPOSITION_SLOT__?.(event);";
    } else if (file === resolve(root, "lib/trace/record-extract/glyph-ink-observer.ts")) {
      const catchAnchor =
        "        } catch (error) {\n          latch(error);\n          cancel();\n          return rejectFailure();\n        } finally {\n          pageOpen = false;";
      assert.equal(
        source.split(catchAnchor).length,
        2,
        "glyph observer diagnostic catch anchor changed",
      );
      const nativeBefore =
        "                if (event && hooksAlive()) beforeNative?.(event);\n              } catch (error) {\n                latch(error);";
      const nativeAfter =
        "                  afterNative?.(event, result);\n                } catch (error) {\n                  latch(error);";
      assert.equal(source.split(nativeBefore).length, 2, "before-native diagnostic anchor changed");
      assert.equal(source.split(nativeAfter).length, 2, "after-native diagnostic anchor changed");
      const diagnostic = `const reportPublicCompositionCause = (() => {
  let active = false;
  return (error: unknown, stage: string) => {
    if (active) return;
    active = true;
    try {
      globalThis.__PUBLIC_COMPOSITION_CAUSE__?.(error, stage);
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
          source
            .replace(
              nativeBefore,
              "                if (event && hooksAlive()) beforeNative?.(event);\n              } catch (error) {\n                latch(error);\n                reportPublicCompositionCause(error, 'before-native');",
            )
            .replace(
              nativeAfter,
              "                  afterNative?.(event, result);\n                } catch (error) {\n                  latch(error);\n                  reportPublicCompositionCause(error, 'after-native');",
            )
            .replace(
              catchAnchor,
              "        } catch (error) {\n          latch(error);\n          reportPublicCompositionCause(error, 'glyph-observer');\n          cancel();\n          return rejectFailure();\n        } finally {\n          pageOpen = false;",
            ),
        map: null,
      };
    } else if (file === resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts")) {
      anchor = "              sparse!.push({";
      addition = `globalThis.__PUBLIC_COMPOSITION_TILE__?.(pending.paint, ink, pending.tiles, event.context);\n`;
      assert.equal(source.split(anchor).length, 2, "native observation anchor changed");
      const catchAnchor =
        "      } catch (error) {\n        revokeClosedBudget(regionBudget);\n        regionLifetime?.dispose();";
      assert.equal(source.split(catchAnchor).length, 2, "bridge diagnostic catch anchor changed");
      return {
        code: source
          .replace(anchor, addition + anchor)
          .replace(
            catchAnchor,
            "      } catch (error) {\n        globalThis.__PUBLIC_COMPOSITION_CAUSE__?.(error);\n        revokeClosedBudget(regionBudget);\n        regionLifetime?.dispose();",
          ),
        map: null,
      };
    } else return;
    assert.equal(source.split(anchor).length, 2, "expected source slot anchor changed");
    return { code: source.replace(anchor, anchor + addition), map: null };
  },
};
let server, browser, origin, cache, pdfs;
before(async () => {
  pdfs = await fixtures();
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/public-bridge-composition-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    plugins: [
      observationOnly,
      {
        name: "public-in-memory-composition-pdf",
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const match = /^\/__public_composition_(original|third-glyph|white-cover)\.pdf$/.exec(
              req.url,
            );
            if (!match) return next();
            res.setHeader("Content-Type", "application/pdf");
            res.end(pdfs.get(match[1]));
          });
        },
      },
    ],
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

for (const kind of kinds) {
  test(`source-bound native bridge composition: ${kind}`, async () => {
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
          body: "<!doctype html><title>Public native composition</title>",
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
        const { closedCells } = await import("/lib/trace/record-extract/ruled-layout.ts");
        const assets = "/trace-pdfjs/6.3.289/",
          pdfjs = await import(assets + "pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
        const bytes = await (await fetch(`/__public_composition_${kind}.pdf`)).arrayBuffer();
        const sha256 = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
        // PDF.js transfers the input buffer. Preserve identical bytes for an
        // independent baseline document before opening the observed source.
        const baselineBytes = new Uint8Array(bytes.slice(0));
        const nativeFill = CanvasRenderingContext2D.prototype.fillText;
        let loading,
          baselineLoading,
          mainContext,
          phase = "baseline",
          bridge,
          structure,
          targetOrder;
        const counts = { baseline: 0, pass1: 0, pass2: 0 },
          frames = [],
          slots = [],
          packets = [];
        const canvases = [],
          contexts = [];
        CanvasRenderingContext2D.prototype.fillText = function (...args) {
          if (this === mainContext) counts[phase]++;
          return Reflect.apply(nativeFill, this, args);
        };
        const deepFrozen = (value) =>
          !value ||
          typeof value !== "object" ||
          (Object.isFrozen(value) && Object.values(value).every(deepFrozen));
        const clone = (value) => JSON.parse(JSON.stringify(value));
        const point = [464, 94],
          pixel = 94 * 750 + 464;
        const oracle = {};
        const bridgeCauses = [];
        // Record the original caught error before the bridge deliberately
        // normalizes its public failure. No admission/cleanup path is changed.
        globalThis.__PUBLIC_COMPOSITION_CAUSE__ = (error, stage = "bridge") => {
          bridgeCauses.push(
            error instanceof Error
              ? { stage, name: error.name, message: error.message, stack: error.stack }
              : { stage, message: String(error) },
          );
        };
        const tilePixel = (tiles, key) => {
          const t = tiles.find(
            (t) =>
              point[0] >= t.x &&
              point[0] < t.x + t.width &&
              point[1] >= t.y &&
              point[1] < t.y + t.height,
          );
          if (!t) return null;
          const at = ((point[1] - t.y) * t.width + point[0] - t.x) * 4;
          return Array.from(t[key].slice(at, at + 4));
        };
        globalThis.__PUBLIC_COMPOSITION_SLOT__ = (event) => {
          try {
            if (event.operatorOrder === targetOrder)
              slots.push({
                phase,
                unicode: event.unicode,
                glyphOrdinal: event.glyphOrdinal,
                slot: clone(event.slot),
                frozen: deepFrozen(event.slot),
              });
          } catch (error) {
            globalThis.__PUBLIC_COMPOSITION_CAUSE__(error, "test-expected-slot-callback");
            throw error;
          }
        };
        globalThis.__PUBLIC_COMPOSITION_TILE__ = (paint, ink, tiles, context) => {
          const target =
            paint.source.operatorOrder === targetOrder && paint.source.kind === "text-fill";
          const participates = ink.support.includes(pixel);
          if (target || participates)
            packets.push({
              source: clone(paint.source),
              support: target ? Array.from(ink.support) : [],
              clipped: target ? Array.from(ink.clipped) : [],
              opaque: Array.from(ink.opaqueOverwritePixels),
              participates,
              before: tilePixel(tiles, "beforeRGBA"),
              after: tilePixel(tiles, "afterRGBA"),
              signature: paint.signature,
              args: Array.from(paint.args),
            });
          // Independent native counterfactual; use the real source-bound B call
          // and its unchanged FontFace/state. Never submit these pixels to proof.
          if (!target || paint.source.glyphOrdinal > 1) return;
          const scratch = document.createElement("canvas");
          scratch.width = 750;
          scratch.height = 1050;
          const ctx = scratch.getContext("2d", { willReadFrequently: true });
          const draw = (white) => {
            ctx.resetTransform();
            ctx.clearRect(0, 0, 750, 1050);
            if (white) {
              ctx.fillStyle = "#fff";
              ctx.fillRect(0, 0, 750, 1050);
            }
            for (const key of [
              "font",
              "direction",
              "textAlign",
              "textBaseline",
              "fontKerning",
              "fontStretch",
              "fontVariantCaps",
              "letterSpacing",
              "wordSpacing",
              "textRendering",
              "fillStyle",
              "globalAlpha",
              "globalCompositeOperation",
              "filter",
              "shadowColor",
              "shadowBlur",
              "shadowOffsetX",
              "shadowOffsetY",
            ])
              ctx[key] = context[key];
            ctx.setTransform(context.getTransform());
            Reflect.apply(nativeFill, ctx, paint.args);
            return Array.from(ctx.getImageData(...point, 1, 1).data);
          };
          oracle[paint.source.glyphOrdinal] = {
            isolated: draw(false),
            white: draw(true),
            composite: context.globalCompositeOperation,
            alpha: context.globalAlpha,
            filter: context.filter,
            shadowBlur: context.shadowBlur,
          };
          scratch.width = scratch.height = 0;
        };
        try {
          // The observer snapshots initial FontFaces when issued. It must own
          // the PDF font load, rather than inherit an already registered face.
          bridge = createTwoPassPixelBridge(document);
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
          const viewport = pdfPage.getViewport({ scale: 1 });
          const targets = source.fnArray.flatMap((op, i) => {
            if (op !== pdfjs.OPS.showText) return [];
            const glyphs = source.argsArray[i][0].filter((g) => typeof g === "object");
            return glyphs.map((g) => g.unicode).join("") ===
              (kind === "third-glyph" ? "담임담성명" : "담임성명")
              ? [i]
              : [];
          });
          if (targets.length !== 1)
            throw Error("NATIVE PREREQUISITE: unique actual source 담임성명 operator missing");
          targetOrder = targets[0];
          const sourceGlyphs = source.argsArray[targetOrder][0]
            .filter((g) => typeof g === "object")
            .map((g) => ({ unicode: g.unicode, width: g.width, fontChar: g.fontChar }));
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
          const fontBytes = refs.map((id) => ({
            id,
            data: Array.from(pdfPage.commonObjs.get(id).data ?? []),
          }));
          const fontOrder = source.fnArray.findLastIndex(
            (op, i) => i < targetOrder && op === pdfjs.OPS.setFont,
          );
          const targetFontRef = source.argsArray[fontOrder][0];
          // A render mutates constructPath data[0] to a cached Path2D. Rendering
          // this same source page before its first pinned pass would poison
          // the expected numeric source join. Use a separate real PDF page.
          baselineLoading = pdfjs.getDocument({
            data: baselineBytes,
            fontExtraProperties: true,
            isEvalSupported: false,
            verbosity: 0,
            cMapUrl: assets + "cmaps/",
            cMapPacked: true,
            standardFontDataUrl: assets + "standard_fonts/",
            wasmUrl: assets + "wasm/",
          });
          const baselinePage = await (await baselineLoading.promise).getPage(1);
          const baseline = document.createElement("canvas");
          baseline.width = viewport.width;
          baseline.height = viewport.height;
          const baselineContext = baseline.getContext("2d", { willReadFrequently: true });
          baselineContext.direction = "ltr";
          baselineContext.textAlign = "left";
          mainContext = baselineContext;
          await baselinePage.render({
            canvas: baseline,
            canvasContext: baselineContext,
            viewport,
            recordOperations: false,
          }).promise;
          const baselineRGBA = baselineContext.getImageData(
            0,
            0,
            baseline.width,
            baseline.height,
          ).data;
          mainContext = undefined;
          const sourcePristineAfterBaseline =
            JSON.stringify(source) ===
            JSON.stringify(
              snapshotPdfOperators(await pdfPage.getOperatorList(), pdfjs.OPS.constructPath),
            );
          const signal = new AbortController().signal;
          const replay = createPinnedPageReplay({
            page: pdfPage,
            source,
            OPS: pdfjs.OPS,
            viewport,
            signal,
          });
          let renders = 0;
          const output = await bridge.observePage({
            supportedPaints: "fill-and-stroke",
            supportedClips: "rectangular-end-path",
            supportedGeometry: "source-paths",
            operators: source,
            OPS: pdfjs.OPS,
            viewport,
            signal,
            resolveFont: (id) => pdfPage.commonObjs.get(id),
            render({ canvas, context, operationsFilter }) {
              phase = `pass${++renders}`;
              mainContext = context;
              canvases.push(canvas);
              contexts.push(context);
              const task = replay.render({ canvas, context, operationsFilter });
              return {
                cancel: () => task.cancel(),
                promise: task.promise.then(() => {
                  const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
                  frames.push({
                    exact:
                      rgba.length === baselineRGBA.length &&
                      rgba.every((v, i) => v === baselineRGBA[i]),
                    pixel: Array.from(rgba.slice(pixel * 4, pixel * 4 + 4)),
                  });
                  mainContext = undefined;
                }),
              };
            },
            getTextPaints() {
              structure = collectPageStructure(
                source,
                {
                  page: 1,
                  width: viewport.width,
                  height: viewport.height,
                  transform: viewport.transform,
                },
                pdfjs.OPS,
                replay.getRecordedBBoxes(),
              );
              return structure.textPaints ?? [];
            },
          });
          const cells = closedCells(1, structure.rules, output.layoutItems);
          const item = output.layoutItems.filter((i) => i.operatorOrder === targetOrder);
          const owners = (box) =>
            (cells ?? [])
              .filter(
                (c) =>
                  box[0] >= c.x0 &&
                  box[1] >= c.y0 &&
                  box[0] + box[2] <= c.x1 &&
                  box[1] + box[3] <= c.y1,
              )
              .map((c) => [c.x0, c.y0, c.x1, c.y1]);
          const glyphs = output.glyphs.filter((g) => g.operatorOrder === targetOrder);
          const assessments = clone(output.pixels.assessments);
          const rows = assessments.filter(
            (r) => r.source.operatorOrder === targetOrder && r.source.kind === "text-fill",
          );
          const participants = [];
          output.pixels.visit([464.1 / 750, 94.1 / 1050, 0.5 / 750, 0.5 / 1050], "support", (id) =>
            participants.push(id),
          );
          const data = {
            sha256,
            sourcePristineAfterBaseline,
            width: viewport.width,
            height: viewport.height,
            renders,
            counts,
            frames,
            slots,
            packets,
            oracle,
            sourceGlyphs,
            targetFontRef,
            embeddedTargetFont: fontBytes.find((f) => f.id === targetFontRef)?.data.length > 0,
            glyphs: clone(glyphs),
            rows,
            participants,
            passes: output.pixels.passes,
            finalFrameVerified: output.pixels.finalFrameVerified,
            itemOwners: item.map((i) => owners([i.x, i.y, i.width, i.height])),
            glyphOwners: glyphs.map((g) => owners(g.paints[0].bbox)),
            fontBytesStable: fontBytes.every((f) => {
              const current = pdfPage.commonObjs.get(f.id).data;
              return (
                (current?.length ?? 0) === f.data.length && f.data.every((v, i) => v === current[i])
              );
            }),
            nonTextId: assessments.find((r) => r.source.kind === "geometry-stroke")?.source.paintId,
          };
          globalThis.__PUBLIC_COMPOSITION_SESSION__ = {
            bridge,
            loading,
            baselineLoading,
            output,
            rows,
            baseline,
            canvases,
            contexts,
          };
          return data;
        } catch (error) {
          bridge?.dispose();
          await loading?.destroy();
          await baselineLoading?.destroy();
          if (bridgeCauses.length)
            throw new Error(
              `${error instanceof Error ? error.message : String(error)}\nNATIVE PREREQUISITE bridge original cause: ${JSON.stringify(bridgeCauses)}`,
              { cause: error },
            );
          throw error;
        } finally {
          CanvasRenderingContext2D.prototype.fillText = nativeFill;
          delete globalThis.__PUBLIC_COMPOSITION_SLOT__;
          delete globalThis.__PUBLIC_COMPOSITION_TILE__;
          delete globalThis.__PUBLIC_COMPOSITION_CAUSE__;
        }
      }, kind);

      // These assertions run BEFORE any composedText lookup. Failures here are
      // fixture/source/native prerequisites, never product composition RED.
      const pre = "NATIVE PREREQUISITE NOT ESTABLISHED";
      assert.deepEqual(external, [], pre);
      assert.deepEqual(errors, [], pre);
      assert.equal(value.sha256, digest(pdfs.get(kind)), pre);
      assert.equal(value.sourcePristineAfterBaseline, true, pre);
      assert.deepEqual([value.width, value.height], [750, 1050], pre);
      assert.equal(value.renders, 2, pre);
      assert.equal(value.passes, 2, pre);
      assert.equal(value.finalFrameVerified, true, pre);
      assert.equal(value.fontBytesStable, true, pre);
      assert.equal(value.embeddedTargetFont, true, pre);
      assert.ok(value.counts.baseline > 2, pre);
      assert.deepEqual(
        value.counts,
        {
          baseline: value.counts.baseline,
          pass1: value.counts.baseline,
          pass2: value.counts.baseline,
        },
        pre,
      );
      assert.equal(value.frames.length, 2, pre);
      assert.ok(
        value.frames.every((f) => f.exact),
        pre,
      );
      const firstSlots = value.slots.filter((s) => s.phase === "pass1");
      const secondSlots = value.slots.filter((s) => s.phase === "pass2");
      assert.equal(firstSlots.length, kind === "third-glyph" ? 5 : 4, pre);
      assert.deepEqual(
        firstSlots.map((s) => ({ ...s, phase: null })),
        secondSlots.map((s) => ({ ...s, phase: null })),
        pre,
      );
      assert.ok(
        firstSlots.every((s) => s.frozen),
        pre,
      );
      const [a, b] = value.rows,
        pair = [a, b];
      assert.deepEqual(
        value.sourceGlyphs.slice(0, 2).map((g) => g.unicode),
        ["담", "임"],
        pre,
      );
      assert.deepEqual(
        value.sourceGlyphs.slice(0, 2).map((g) => g.width),
        [1000, 1000],
        pre,
      );
      assert.equal(
        firstSlots[0].slot.origin[0] + firstSlots[0].slot.advance[0],
        firstSlots[1].slot.origin[0],
        pre,
      );
      assert.ok(
        firstSlots
          .slice(0, 2)
          .every(
            (s) => s.slot.advance[0] > 0 && s.slot.advance[1] === 0 && s.slot.tjBefore.length === 0,
          ),
        pre,
      );
      assert.equal(value.itemOwners.length, 1, pre);
      assert.deepEqual(value.itemOwners[0], [[0.5, 0.075, 0.75, 0.11]], pre);
      for (let i = 0; i < 2; i++) {
        const glyph = value.glyphs[i],
          row = pair[i];
        assert.equal(glyph.unicode, value.sourceGlyphs[i].unicode, pre);
        assert.equal(glyph.fontChar, value.sourceGlyphs[i].fontChar, pre);
        assert.equal(glyph.fontRef, value.targetFontRef, pre);
        assert.equal(firstSlots[i].slot.state.fontRef, value.targetFontRef, pre);
        assert.equal(row.source.glyphOrdinal, i, pre);
        assert.equal(row.source.operatorOrder, glyph.operatorOrder, pre);
        assert.equal(glyph.paints.length, 1, pre);
        assert.equal(glyph.paints[0].callOrdinal, row.source.callOrdinal, pre);
        assert.equal(row.clipLoss, 0, pre);
        assert.deepEqual(value.glyphOwners[i], value.itemOwners[0], pre);
      }
      const packet = pair.map((row) =>
        value.packets.find((p) => p.source.paintId === row.source.paintId),
      );
      const shared = packet[0].support.filter((p) => packet[1].support.includes(p));
      assert.deepEqual(shared, [94 * 750 + 464], pre);
      assert.equal(packet[0].signature, packet[1].signature, pre);
      for (let i = 0; i < 2; i++) {
        const p = packet[i],
          slot = firstSlots[i].slot;
        assert.equal(p.args[0], value.sourceGlyphs[i].fontChar, pre);
        assert.deepEqual(p.support, p.clipped, pre);
        assert.ok(
          p.support.some((px) => !shared.includes(px)),
          pre,
        );
        assert.ok(!p.opaque.includes(shared[0]), pre);
        assert.ok(
          p.support.every(
            (px) =>
              px % 750 <= slot.origin[0] + slot.advance[0] && (px % 750) + 1 >= slot.origin[0],
          ),
          pre,
        );
        assert.ok(value.oracle[i].isolated[3] > 0 && value.oracle[i].isolated[3] < 255, pre);
        assert.equal(value.oracle[i].composite, "source-over", pre);
        assert.equal(value.oracle[i].filter, "none", pre);
        assert.equal(value.oracle[i].shadowBlur, 0, pre);
      }
      assert.deepEqual(packet[0].before, [255, 255, 255, 255], pre);
      assert.deepEqual(packet[0].after, packet[1].before, pre);
      assert.deepEqual(packet[0].after, value.oracle[0].white, pre);
      assert.notDeepEqual(packet[1].after, packet[0].after, pre);
      assert.notDeepEqual(packet[1].after, value.oracle[1].white, pre);
      assert.equal(a.disturbedAt, b.source.paintId, "existing disturbance must remain observable");
      const atPixel = value.packets.filter((p) => p.participates);
      assert.deepEqual(
        value.participants,
        atPixel.map((p) => p.source.paintId),
        pre,
      );
      assert.equal(atPixel.length, kind === "original" ? 2 : 3, pre);
      if (kind === "original") {
        assert.deepEqual(
          atPixel.map((p) => p.source.paintId),
          pair.map((r) => r.source.paintId),
          pre,
        );
        assert.deepEqual(value.frames[1].pixel, packet[1].after, pre);
      } else if (kind === "third-glyph") {
        const third = atPixel[2];
        assert.equal(third.source.operatorOrder, a.source.operatorOrder, pre);
        assert.equal(third.source.glyphOrdinal, 2, pre);
        assert.equal(value.sourceGlyphs[2].unicode, "담", pre);
        assert.deepEqual(firstSlots[2].slot.origin, firstSlots[0].slot.origin, pre);
        assert.equal(b.disturbedAt, third.source.paintId, pre);
      } else {
        assert.equal(atPixel[2].source.kind, "geometry-fill", pre);
        assert.ok(atPixel[2].opaque.includes(shared[0]), pre);
        assert.deepEqual(value.frames[1].pixel, [255, 255, 255, 255], pre);
        assert.equal(b.disturbedAt, atPixel[2].source.paintId, pre);
      }

      const verdict = await page.evaluate(
        ({ nonTextId }) => {
          const s = globalThis.__PUBLIC_COMPOSITION_SESSION__,
            pixels = s.output.pixels;
          if (typeof pixels.composedText !== "function") return { api: false };
          const before = JSON.stringify(pixels.assessments);
          const result = s.rows.slice(0, 2).map((r) => pixels.composedText(r.source.paintId));
          const third =
            s.rows.length === 5 ? pixels.composedText(s.rows[2].source.paintId) : undefined;
          return {
            api: true,
            result,
            third,
            nonText: pixels.composedText(nonTextId),
            unknown: pixels.composedText(999999),
            unchanged: JSON.stringify(pixels.assessments) === before,
          };
        },
        { nonTextId: value.nonTextId },
      );
      assert.equal(
        verdict.api,
        true,
        "RED: source/native prerequisites passed; live pixels.composedText API absent",
      );
      assert.deepEqual(verdict.result, kind === "original" ? [true, true] : [false, false]);
      if (kind === "third-glyph") assert.equal(verdict.third, false);
      assert.equal(verdict.nonText, false);
      assert.equal(verdict.unknown, false);
      assert.equal(verdict.unchanged, true, "composition query must not rewrite assessments");
      const disposedError = await page.evaluate(() => {
        const s = globalThis.__PUBLIC_COMPOSITION_SESSION__;
        const pixels = s.output.pixels;
        const validTextId = s.rows[0].source.paintId;
        s.bridge.dispose();
        try {
          pixels.composedText(validTextId);
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : String(error);
        }
      });
      assert.equal(
        disposedError,
        "PDF_TWO_PASS_PIXELS_NOT_VERIFIED",
        "disposed pixel capability must reject even a previously valid text ID",
      );
    } finally {
      await page
        .evaluate(async () => {
          const s = globalThis.__PUBLIC_COMPOSITION_SESSION__;
          if (!s) return;
          s.bridge.dispose();
          await s.loading.destroy();
          await s.baselineLoading.destroy();
          s.baseline.width = s.baseline.height = 0;
          delete globalThis.__PUBLIC_COMPOSITION_SESSION__;
        })
        .catch(() => {});
      await page.close();
    }
  });
}
