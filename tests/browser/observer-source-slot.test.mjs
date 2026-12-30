// Public embedded font -> real PDF.js source/native join -> candidate sideband.
// Source slots describe declared placement, not natural font metrics or pixel
// contribution. No-draw whitespace forwarding is NOT covered by this fixture;
// the separate source-layout tests remain its current evidence boundary.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { deflateSync } from "node:zlib";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
// Build only in memory; the existing public PDF/font/ToUnicode objects remain
// unchanged. This is a new real PDF content stream, not mutated reader output.
async function publicSlotPDF() {
  const original = await readFile(
    resolve(root, "tests/fixtures/record-extract/pdf/synthetic-text-overwrite-control.pdf"),
  );
  const text = original.toString("latin1");
  const start = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(text)?.[1]);
  const xref = text.slice(start);
  assert.ok(xref.startsWith("xref\n0 11\n"), "fixed public fixture xref changed");
  const lines = xref.split("\n").slice(3, 13);
  const offsets = lines.map((line) => Number(line.slice(0, 10)));
  const objects = new Map();
  for (let id = 1; id <= 10; id++) {
    const record = original
      .subarray(offsets[id - 1], offsets[id] ?? start)
      .toString("latin1")
      .trim();
    const prefix = `${id} 0 obj\n`;
    assert.ok(record.startsWith(prefix) && record.endsWith("endobj"));
    objects.set(id, Buffer.from(record.slice(prefix.length, -6).trimEnd(), "latin1"));
  }
  assert.match(objects.get(1).toString("latin1"), /\/F1\+0 6 0 R/);
  assert.match(objects.get(2).toString("latin1"), /\/Contents 10 0 R/);
  assert.match(objects.get(6).toString("latin1"), /\/ToUnicode 3 0 R/);
  // Public subset code 01 = 가. A/B have width 500, 가 width 1000.
  const content = Buffer.from(
    "0 0 0 rg\nBT /F1+0 20 Tf 100 Tz 1 0 0 1 20 70 Tm [(A) -120 (\\001) 60 (B)] TJ ET\n",
  );
  const compressed = deflateSync(content);
  objects.set(
    10,
    Buffer.concat([
      Buffer.from(`<< /Filter /FlateDecode /Length ${compressed.length} >>\nstream\n`),
      compressed,
      Buffer.from("\nendstream"),
    ]),
  );
  const chunks = [original.subarray(0, offsets[0])],
    positions = [0];
  let size = chunks[0].length;
  for (let id = 1; id <= 10; id++) {
    positions.push(size);
    const chunk = Buffer.concat([
      Buffer.from(`${id} 0 obj\n`),
      objects.get(id),
      Buffer.from("\nendobj\n"),
    ]);
    chunks.push(chunk);
    size += chunk.length;
  }
  chunks.push(
    Buffer.from(
      "xref\n0 11\n0000000000 65535 f \n" +
        positions
          .slice(1)
          .map((p) => `${String(p).padStart(10, "0")} 00000 n \n`)
          .join("") +
        `trailer\n<< /Root 7 0 R /Info 8 0 R /Size 11 >>\nstartxref\n${size}\n%%EOF\n`,
    ),
  );
  return Buffer.concat(chunks);
}

// Observe the actual ExpectedGlyph producer. Never supply a slot, paint proof,
// glyph candidate, or registry entry. The hook also permits precisely timed
// post-collection fault injection; successful tests only read frozen sidebands.
const expectedSlotObserver = {
  name: "public-expected-slot-observer",
  enforce: "pre",
  transform(source, id) {
    if (id.split("?")[0] !== resolve(root, "lib/trace/record-extract/pdf-text-layout.ts")) return;
    const needle = "              onExpectedGlyph(event);";
    assert.equal(source.split(needle).length, 2);
    return {
      code: source.replace(
        needle,
        needle + "\n              globalThis.__PUBLIC_EXPECTED_SLOT__?.(event);",
      ),
      map: null,
    };
  },
};
let server, browser, origin, cache;
before(async () => {
  const pdf = await publicSlotPDF();
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/public-observer-slot-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    plugins: [
      expectedSlotObserver,
      {
        name: "public-inline-slot-pdf",
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            if (req.url !== "/__public_source_slot.pdf") return next();
            res.setHeader("Content-Type", "application/pdf");
            res.end(pdf);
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

for (const kind of [
  "candidate-fill",
  "candidate-painted",
  "strict-fill",
  "strict-painted",
  "source-scalar-change",
  "final-font-change",
  "final-abort",
]) {
  test(`actual public observer sourceSlot: ${kind}`, async () => {
    const page = await browser.newPage();
    const errors = [],
      external = [];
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
          body: "<!doctype html><title>Public observer source slots</title>",
        });
      return route.continue();
    });
    try {
      await page.goto(origin);
      const value = await page.evaluate(async (kind) => {
        const { createGlyphCandidateDocument, createGlyphInkDocument } =
          await import("/lib/trace/record-extract/glyph-ink-observer.ts");
        const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
        const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
        const assets = "/trace-pdfjs/6.3.289/";
        const pdfjs = await import(assets + "pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
        const strict = kind.startsWith("strict-"),
          painted = kind.endsWith("painted");
        const observer = strict
          ? createGlyphInkDocument(document)
          : createGlyphCandidateDocument(document);
        const bytes = await (await fetch("/__public_source_slot.pdf")).arrayBuffer();
        const loading = pdfjs.getDocument({
          data: new Uint8Array(bytes),
          fontExtraProperties: true,
          isEvalSupported: false,
          verbosity: 0,
          cMapUrl: assets + "cmaps/",
          cMapPacked: true,
          standardFontDataUrl: assets + "standard_fonts/",
          wasmUrl: assets + "wasm/",
        });
        const controller = new AbortController(),
          expected = [],
          calls = [];
        const nativeFill = CanvasRenderingContext2D.prototype.fillText;
        let phase = "baseline",
          observedContext,
          baseline,
          proofReads = 0,
          output,
          failure;
        let observedRGBA,
          baselineRGBA,
          font,
          restoreByte,
          mutated = false;
        const out = {};
        CanvasRenderingContext2D.prototype.fillText = function (...args) {
          calls.push({ phase, text: args[0], x: args[1], y: args[2], font: this.font });
          return Reflect.apply(nativeFill, this, args);
        };
        const deepFrozen = (value) =>
          !value ||
          typeof value !== "object" ||
          (Object.isFrozen(value) && Object.values(value).every(deepFrozen));
        try {
          const pdf = await loading.promise,
            pdfPage = await pdf.getPage(1);
          const raw = await pdfPage.getOperatorList();
          const source = snapshotPdfOperators(raw, pdfjs.OPS.constructPath);
          const viewport = pdfPage.getViewport({ scale: 1 });
          const show = source.fnArray.findIndex((op) => op === pdfjs.OPS.showText);
          const fontRefs = source.fnArray.flatMap((op, i) =>
            op === pdfjs.OPS.setFont ? [source.argsArray[i][0]] : [],
          );
          await Promise.all(
            [...new Set(fontRefs)].map(
              (ref) => new Promise((done) => pdfPage.commonObjs.get(ref, done)),
            ),
          );
          font = pdfPage.commonObjs.get(fontRefs.at(-1));
          out.sourceArgs = source.argsArray[show][0].map((value) =>
            typeof value === "number"
              ? value
              : { unicode: value.unicode, width: value.width, isInFont: value.isInFont },
          );
          out.showCount = source.fnArray.filter((op) => op === pdfjs.OPS.showText).length;
          baseline = document.createElement("canvas");
          baseline.width = viewport.width;
          baseline.height = viewport.height;
          const baselineContext = baseline.getContext("2d", { willReadFrequently: true });
          baselineContext.direction = "ltr";
          baselineContext.textAlign = "left";
          await pdfPage.render({
            canvas: baseline,
            canvasContext: baselineContext,
            viewport,
            recordOperations: false,
          }).promise;
          baselineRGBA = baselineContext.getImageData(0, 0, baseline.width, baseline.height).data;
          out.baselineProofAbsent = !pdfPage.recordedBBoxes;
          phase = "observed";
          globalThis.__PUBLIC_EXPECTED_SLOT__ = (event) => {
            expected.push({
              operatorOrder: event.operatorOrder,
              glyphOrdinal: event.glyphOrdinal,
              unicode: event.unicode,
              kind: event.kind,
              slot: event.slot,
              frozen: deepFrozen(event.slot),
              sideband: !Object.keys(event).includes("slot"),
            });
            if (expected.length === 3 && kind === "final-font-change") {
              restoreByte = font.data[0];
              font.data[0] ^= 1;
              mutated = true;
            }
            if (expected.length === 3 && kind === "final-abort") {
              controller.abort();
              mutated = true;
            }
          };
          const input = {
            ...(painted ? { supportedPaints: "fill-and-stroke" } : {}),
            operators: source,
            viewport,
            OPS: pdfjs.OPS,
            resolveFont: (ref) => pdfPage.commonObjs.get(ref),
            signal: controller.signal,
            render({ canvas, context, operationsFilter }) {
              observedContext = context;
              const task = pdfPage.render({
                canvas,
                canvasContext: context,
                viewport,
                operationsFilter,
                recordOperations: true,
              });
              return {
                cancel: () => task.cancel(),
                promise: task.promise.then(() => {
                  observedRGBA = context.getImageData(0, 0, canvas.width, canvas.height).data;
                }),
              };
            },
            getTextPaints() {
              proofReads++;
              const proofs = collectPageStructure(
                source,
                {
                  page: 1,
                  width: viewport.width,
                  height: viewport.height,
                  transform: viewport.transform,
                },
                pdfjs.OPS,
                pdfPage.recordedBBoxes,
              ).textPaints;
              if (kind === "source-scalar-change") {
                source.argsArray[show][0][0].width += 7;
                mutated = true;
              }
              return proofs;
            },
          };
          try {
            output = strict
              ? await observer.observePage(input)
              : await observer.observeCandidatePage(input);
          } catch (error) {
            failure = error.message;
          }
          out.expected = expected.map((e) => ({
            ...e,
            slot: e.slot ? JSON.parse(JSON.stringify(e.slot)) : null,
          }));
          if (output) {
            const glyphs = strict ? output.glyphs : output.glyphCandidates;
            out.rows = glyphs.map((g) => {
              const descriptor = Object.getOwnPropertyDescriptor(g, "sourceSlot");
              return {
                operatorOrder: g.operatorOrder,
                glyphOrdinal: g.glyphOrdinal,
                unicode: g.unicode,
                fontRef: g.fontRef,
                keys: Object.keys(g),
                slot: g.sourceSlot ? JSON.parse(JSON.stringify(g.sourceSlot)) : null,
                frozen: deepFrozen(g.sourceSlot),
                readonly:
                  !!descriptor &&
                  descriptor.writable === false &&
                  descriptor.configurable === false,
              };
            });
            const before = glyphs.map((g) => JSON.stringify(g.sourceSlot));
            source.argsArray[show][0][0].width += 11;
            const matrix0 = font.fontMatrix[0];
            font.fontMatrix[0] += 0.25;
            out.ownedAfterInputMutation = glyphs.every(
              (g, i) => JSON.stringify(g.sourceSlot) === before[i],
            );
            font.fontMatrix[0] = matrix0;
          }
          out.nativeSamePixels =
            observedRGBA?.length === baselineRGBA.length &&
            observedRGBA.every((v, i) => v === baselineRGBA[i]);
          out.calls = calls;
          out.proofReads = proofReads;
          out.mutated = mutated;
          out.failure = failure;
          out.issued = !!output;
          out.released =
            observedContext?.canvas.width === 0 && observedContext?.canvas.height === 0;
          out.restored =
            observedContext &&
            ["fillText", "strokeText", "clip"].every((key) => !Object.hasOwn(observedContext, key));
          return out;
        } finally {
          if (restoreByte !== undefined) font.data[0] = restoreByte;
          CanvasRenderingContext2D.prototype.fillText = nativeFill;
          delete globalThis.__PUBLIC_EXPECTED_SLOT__;
          observer.dispose();
          await loading.destroy();
          if (baseline) {
            baseline.width = 0;
            baseline.height = 0;
          }
        }
      }, kind);
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
      // Real source/native prerequisites, before testing new candidate metadata.
      assert.equal(value.showCount, 1);
      assert.deepEqual(value.sourceArgs, [
        { unicode: "A", width: 500, isInFont: true },
        -120,
        { unicode: "가", width: 1000, isInFont: true },
        60,
        { unicode: "B", width: 500, isInFont: true },
      ]);
      assert.equal(value.baselineProofAbsent, true);
      const baselineCalls = value.calls.filter((c) => c.phase === "baseline"),
        observedCalls = value.calls.filter((c) => c.phase === "observed");
      assert.equal(baselineCalls.length, 3);
      assert.equal(observedCalls.length, 3);
      assert.deepEqual(
        observedCalls.map(({ text, x, y, font }) => ({ text, x, y, font })),
        baselineCalls.map(({ text, x, y, font }) => ({ text, x, y, font })),
      );
      assert.equal(value.nativeSamePixels, true);
      assert.equal(value.proofReads, 1);
      assert.equal(value.released, true);
      assert.equal(value.restored, true);
      if (["source-scalar-change", "final-font-change", "final-abort"].includes(kind)) {
        assert.equal(value.mutated, true);
        assert.equal(value.issued, false);
        assert.equal(value.failure, "PDF_GLYPH_INK_NOT_VERIFIED");
        assert.equal(value.expected.length, kind === "source-scalar-change" ? 0 : 3);
        return;
      }
      assert.equal(
        value.failure,
        undefined,
        "source/native join must finish before sideband claims",
      );
      assert.equal(value.issued, true);
      assert.equal(value.expected.length, 3);
      assert.equal(value.rows.length, 3);
      assert.equal(value.ownedAfterInputMutation, true);
      for (let i = 0; i < 3; i++) {
        const e = value.expected[i],
          g = value.rows[i];
        assert.equal(e.frozen, true);
        assert.equal(e.sideband, true);
        assert.equal(g.operatorOrder, e.operatorOrder);
        assert.equal(g.glyphOrdinal, i);
        assert.equal(g.unicode, e.unicode);
        const s = e.slot;
        assert.equal(s.rawIndex, [0, 2, 4][i]);
        assert.equal(s.glyphWidth, [500, 1000, 500][i]);
        assert.deepEqual(
          s.advance,
          [
            [10, 0],
            [20, 0],
            [10, 0],
          ][i],
        );
        assert.ok(Math.abs(s.origin[0] - [20, 32.4, 51.2][i]) < 1e-9);
        assert.equal(s.origin[1], 50);
        assert.deepEqual(
          s.tjBefore,
          [
            [],
            [{ rawIndex: 1, value: -120, textDelta: 2.4 }],
            [{ rawIndex: 3, value: 60, textDelta: -1.2 }],
          ][i],
        );
        if (kind.startsWith("strict-")) {
          assert.equal(g.slot, null);
          assert.ok(!g.keys.includes("sourceSlot"));
          assert.deepEqual(
            g.keys.sort(),
            (kind.endsWith("painted")
              ? ["operatorOrder", "glyphOrdinal", "fontRef", "unicode", "fontChar", "paints"]
              : [
                  "operatorOrder",
                  "glyphOrdinal",
                  "fontRef",
                  "unicode",
                  "fontChar",
                  "callOrdinal",
                  "bbox",
                ]
            ).sort(),
          );
        } else {
          assert.ok(g.slot, "RED: candidate dropped the producer's explicitly owned source slot");
          assert.deepEqual(g.slot, s);
          assert.equal(g.frozen, true);
          assert.equal(g.readonly, true);
          assert.equal(g.slot.state.fontRef, g.fontRef);
        }
      }
    } finally {
      await page.close();
    }
  });
}
