// Public PDF fixtures, unmodified current bridge. The caller cannot supply border paint IDs.
// Each invalid final query runs in its own session because it must revoke that session.
import assert from "node:assert/strict";
import { markerObservationFilename } from "../fixtures/record-extract/marker-observation-corpus.mjs";

export async function checkMarker(page, kind, expected, invalid) {
  const url = "/tests/fixtures/record-extract/pdf/" + markerObservationFilename(kind);
  const result = await page.evaluate(
    async ({ url, kind, invalid }) => {
      const { createTwoPassPixelBridge } =
        await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts");
      const { createPinnedPageReplay } =
        await import("/lib/trace/record-extract/pinned-page-replay.ts");
      const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
      const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
      const { closedCells, cellBox } = await import("/lib/trace/record-extract/ruled-layout.ts");
      const assets = "/trace-pdfjs/6.3.289/";
      const pdfjs = await import(assets + "pdf.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
      const response = await fetch(url);
      if (!response.ok) throw Error("Missing marker PDF");
      const bytes = await response.arrayBuffer();
      const load = () =>
        pdfjs.getDocument({
          data: new Uint8Array(bytes.slice(0)),
          fontExtraProperties: true,
          isEvalSupported: false,
          verbosity: 0,
          cMapUrl: assets + "cmaps/",
          cMapPacked: true,
          standardFontDataUrl: assets + "standard_fonts/",
          wasmUrl: assets + "wasm/",
          iccUrl: assets + "iccs/",
        });
      const bridge = createTwoPassPixelBridge(document);
      const loading = load(),
        baseline = load();
      try {
        const pdf = await loading.promise;
        const page = await pdf.getPage(2);
        const viewport = page.getViewport({ scale: 1 }),
          { OPS } = pdfjs;
        const { width, height, transform } = viewport;
        if (width !== 750 || height !== 1050 || pdf.numPages !== 3)
          throw Error("Unexpected fixture layout");
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        const ref = await (await baseline.promise).getPage(2);
        await ref.render({ canvas, canvasContext: ctx, viewport: ref.getViewport({ scale: 1 }) })
          .promise;
        const native = ctx.getImageData(0, 0, width, height).data;
        canvas.width = canvas.height = 0;
        const source = snapshotPdfOperators(await page.getOperatorList(), OPS.constructPath);
        const fonts = new Set(
          source.fnArray.flatMap((op, i) => (op === OPS.setFont ? [source.argsArray[i][0]] : [])),
        );
        await Promise.all(
          [...fonts].map((id) => new Promise((done) => page.commonObjs.get(id, done))),
        );
        const signal = new AbortController().signal;
        const replay = createPinnedPageReplay({ signal, page, source, OPS, viewport });
        const frames = [],
          proofs = [];
        let structure;
        const { pixels, layoutItems } = await bridge.observePage({
          signal,
          operators: source,
          OPS,
          viewport,
          supportedPaints: "fill-and-stroke",
          supportedClips: "rectangular-end-path",
          supportedGeometry: "source-paths",
          resolveFont: (id) => page.commonObjs.get(id),
          render({ canvas, context, operationsFilter }) {
            const task = replay.render({ canvas, context, operationsFilter });
            return {
              cancel: () => task.cancel(),
              promise: task.promise.then(() => {
                const frame = context.getImageData(0, 0, width, height).data;
                frames.push(
                  frame.length === native.length && frame.every((v, i) => native[i] === v),
                );
              }),
            };
          },
          getTextPaints() {
            structure = collectPageStructure(
              source,
              { page: 2, width, height, transform },
              OPS,
              replay.getRecordedBBoxes(),
              { sourceRules: true },
            );
            proofs.push(JSON.stringify(structure.textPaints));
            return structure.textPaints;
          },
        });
        const geometry = pixels.geometry();
        const diagonals = geometry.filter((g) =>
          g.segments.some((s) => s.x0 !== s.x1 && s.y0 !== s.y1),
        );
        const [marker] = diagonals;
        const cells = closedCells(2, structure.rules, layoutItems).filter(
          (c) => c.x0 >= 0.24 && c.x1 <= 0.64 && c.y0 === 0.485 && c.y1 === 0.53,
        );
        const boxes = cells.map(cellBox);
        const id = marker.paintId;
        const inspect = (pid, tiles) => structuredClone(pixels.inspectMarker(pid, tiles));
        const live = pixels.inspectMarker(id, boxes);
        const reply = structuredClone(live);
        const effect = pixels.paintEffects().find((e) => e.paintId === id);
        const fills = pixels.assessments.filter(
          (a) => a.source.kind === "geometry-fill" && a.source.operatorOrder > marker.operatorOrder,
        );
        const targetEdges = [];
        for (const x of [0.24, 0.52, 0.64]) targetEdges.push([x, 0.485, x, 0.53]);
        for (const y of [0.485, 0.53]) targetEdges.push([0.24, y, 0.52, y], [0.52, y, 0.64, y]);
        const borders = targetEdges.map(([l, t, r, b]) =>
          geometry.find(
            (g) =>
              g.operatorOrder < marker.operatorOrder &&
              g.segments.length === 1 &&
              g.segments.some(
                (s) =>
                  Math.min(s.x0, s.x1) === l &&
                  Math.max(s.x0, s.x1) === r &&
                  Math.min(s.y0, s.y1) === t &&
                  Math.max(s.y0, s.y1) === b,
              ),
          ),
        );
        const erased = kind === "marker-erase" || kind === "border-erase";
        let erasedPixel = false;
        if (erased) {
          const [x0, y0, target] =
            kind === "marker-erase" ? [330, 532, id] : [232, 509, borders[3].paintId];
          for (let y = y0 - 2; y <= y0 + 2 && !erasedPixel; y++) {
            const seen = [];
            pixels.visit(
              [(x0 + 0.25) / width, (y + 0.25) / height, 0.5 / width, 0.5 / height],
              "support",
              (pid) => {
                seen.push(pid);
              },
            );
            const i = (y * width + x0) * 4;
            erasedPixel =
              seen.includes(target) &&
              seen.includes(fills[0]?.paintId) &&
              native.subarray(i, i + 4).every((v) => v === 255);
          }
        }
        const glyphs = pixels.assessments.filter((g) => g.source.kind === "text-fill");
        const report = {
          frames,
          final: pixels.finalFrameVerified,
          passes: pixels.passes,
          proofs: proofs.length === 2 && proofs[0] === proofs[1] && structure.textPaints.length > 0,
          source:
            source.fnArray[marker.operatorOrder] === OPS.constructPath &&
            source.argsArray[marker.operatorOrder][0] === OPS.stroke,
          count: diagonals.length,
          boxes,
          reply,
          id,
          segment: marker.segments[0],
          glyphCount: glyphs.length,
          changed: effect.changedPixels,
          contact: [effect.intersectsEarlierTextSupport, effect.intersectsTextSupport],
          fills: fills.length,
          erasedPixel,
          items: cells.map((cell) => cell.items.map((item) => item.text).join("")),
          edges: borders.map((border) => border?.paintId ?? null),
          left: geometry.some((g) =>
            g.segments.some(
              (s) =>
                s.x0 === 0.24 &&
                s.x1 === 0.24 &&
                Math.min(s.y0, s.y1) <= 0.485 &&
                Math.max(s.y0, s.y1) >= 0.53,
            ),
          ),
        };
        if (kind === "union-corners") {
          report.boundaries = reply.boundaryPaintIds?.map(
            (b) => geometry.find((g) => g.paintId === b)?.operatorOrder,
          );
          report.order = marker.operatorOrder;
          report.partial = inspect(id, boxes.slice(1));
          report.foreign = inspect(Number.MAX_SAFE_INTEGER, boxes);
          report.text = inspect(glyphs[0].source.paintId, boxes);
          report.restored = inspect(id, boxes);
        }
        if (invalid) {
          const probes = { null: null, empty: [], nan: [[NaN, 0, 1, 1]] };
          try {
            inspect(id, probes[invalid]);
          } catch (error) {
            report.invalid = error.message;
          }
          try {
            void pixels.finalFrameVerified;
          } catch (error) {
            report.revoked = error.message;
          }
          try {
            void live.status;
          } catch (error) {
            report.replyRevoked = error.message;
          }
          try {
            inspect(id, boxes);
          } catch (error) {
            report.retryRevoked = error.message;
          }
        }
        return report;
      } finally {
        bridge.dispose();
        await Promise.all([loading.destroy(), baseline.destroy()]);
      }
    },
    { url, kind, invalid },
  );
  assert.deepEqual(result.frames, [true, true]);
  assert.equal(result.passes, 2);
  assert.ok(result.final && result.source && result.proofs && result.glyphCount > 0);
  assert.equal(result.count, 1);
  assert.equal(result.left, kind !== "missing-border");
  const overGlyph = kind === "global-earlier-glyph",
    erased = kind === "marker-erase" || kind === "border-erase";
  assert.ok(result.changed > 0);
  assert.deepEqual(result.contact, [overGlyph, overGlyph]);
  assert.deepEqual(result.items, kind === "missing-border" ? [""] : [overGlyph ? "M" : "", ""]);
  assert.equal(result.fills, erased ? 1 : 0);
  assert.equal(result.erasedPixel, erased);
  assert.deepEqual(
    result.edges.map((id) => id !== null),
    [kind !== "missing-border", true, true, true, true, true, true],
  );
  const height = 0.53 - 0.485;
  const boxes = [
    [0.24, 0.485, 0.52 - 0.24, height],
    [0.52, 0.485, 0.64 - 0.52, height],
  ];
  assert.deepEqual(result.boxes, kind === "missing-border" ? boxes.slice(1) : boxes);
  const { x0, y0, x1, y1 } = result.segment;
  assert.deepEqual(
    [x0, y0, x1, y1],
    kind === "overrun"
      ? [0.24, 0.485, 0.644, (1050 - Math.fround(489.3)) / 1050]
      : [0.24, 0.485, 0.64, 0.53],
  );
  if (kind === "union-corners") {
    assert.equal(result.reply.status, "verified");
    assert.deepEqual(result.reply.tiles, boxes);
    assert.deepEqual(result.reply.markerPaintIds, [result.id]);
    assert.equal(result.reply.markerPaintId, result.id);
    assert.equal(new Set(result.edges).size, 7);
    for (const id of result.edges) assert.ok(result.reply.boundaryPaintIds.includes(id));
    assert.ok(
      new Set(result.boundaries).size >= 7 &&
        result.boundaries.every((order) => Number.isInteger(order) && order < result.order),
    );
    assert.deepEqual(result.partial, {
      status: "refuse",
      reason: "source-corners-do-not-match-tiles",
    });
    for (const reply of [result.foreign, result.text])
      assert.deepEqual(reply, { status: "refuse", reason: "unsupported-source-diagonal" });
    assert.deepEqual(result.restored, result.reply);
  } else assert.deepEqual(result.reply, { status: "refuse", reason: expected });
  if (invalid) {
    assert.equal(result.invalid, "PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
    assert.equal(result.revoked, "PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
    assert.equal(result.replyRevoked, result.revoked);
    assert.equal(result.retryRevoked, result.revoked);
  }
}
