import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { ruledRecordFixture } from "../fixtures/record-extract/ruled-corpus.mjs";

// The exact legacy draw. Only the separate native canvas sees the left margin.
// The finite observer gets no outside pixels or caller-supplied admission flag.
async function nativeEdge() {
  const { createPageCapture, observePageSupport } =
    await import("/lib/trace/record-extract/page-support.ts");
  const { evaluatePixelProvenance } = await import("/lib/trace/record-extract/pixel-provenance.ts");
  const width = 160,
    height = 128,
    margin = 32;
  const fresh = (w = width) => {
    const canvas = Object.assign(document.createElement("canvas"), { width: w, height });
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.direction = "ltr";
    ctx.font = "32px sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#000000";
    return ctx;
  };
  const read = (ctx, x = 0, w = width) => Array.from(ctx.getImageData(x, 0, w, height).data);
  const same = (a, b) => a.length === b.length && a.every((byte, i) => byte === b[i]);
  const white = (ctx) => {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#000000";
  };
  const actual = fresh(),
    plain = fresh(),
    extended = fresh(width + margin);
  const args = ["M", -8, 80];
  const capture = createPageCapture({ width, height });
  let observed;
  try {
    white(actual);
    white(plain);
    const initialRGBA = read(actual);
    const { paint } = capture.captureFrom({ id: 1, method: "fillText", args }, actual);
    actual.fillText(...args);
    const afterRGBA = read(actual);
    plain.fillText(...args);
    extended.translate(margin, 0);
    extended.fillText(...args);
    const left = read(extended, 0, margin),
      inside = read(extended, margin);
    const expected = [],
      changed = [];
    for (let p = 0; p < width * height; p++) {
      if (inside[4 * p + 3] !== 0) expected.push(p);
      if ([0, 1, 2, 3].some((k) => initialRGBA[4 * p + k] !== afterRGBA[4 * p + k]))
        changed.push(p);
    }
    observed = observePageSupport({
      width,
      height,
      paints: [paint],
      mode: "partition",
      limits: { readBytes: 16 * 2 ** 20, peakBytes: 4 * 2 ** 20 },
    });
    const ink = observed.paints[0];
    const source = {
      paintId: ink.id,
      operatorOrder: 0,
      callOrdinal: 0,
      glyphOrdinal: 0,
      kind: "text-fill",
    };
    const event = {
      source,
      support: Array.from(ink.support),
      clipped: Array.from(ink.clipped),
      beforeRGBA: initialRGBA,
      afterRGBA,
      boundaryContact: ink.pageBoundaryContact,
      outsidePage: "unknown",
    };
    const [row] = evaluatePixelProvenance({
      width,
      height,
      initialRGBA,
      manifest: [source],
      events: [event],
    }).paints;
    return {
      marginInk: left.filter((byte, i) => i % 4 === 3 && byte !== 0).length,
      leftContact: expected.some((p) => p % width === 0),
      exact:
        same(event.support, expected) && same(event.clipped, expected) && same(changed, expected),
      preserved: same(afterRGBA, read(plain)) && same(read(actual), afterRGBA),
      row,
    };
  } finally {
    observed?.dispose();
    capture.dispose();
    for (const ctx of [actual, plain, extended]) ctx.canvas.width = ctx.canvas.height = 0;
  }
}

// Keep the public PDF's embedded font, stream length and xref offsets. PDF
// baselines count from the bottom. Only the one-glyph content and page size vary.
function singleGlyph(template, x, y) {
  const box = "/MediaBox [ 0 0 750 1050 ]";
  const stream =
    "0 0 0 rg\nBT /F1+0 10 Tf 1 0 0 1 60 900 Tm (ABC) Tj ET\nBT /F1+0 200 Tf 1 0 0 1 60 500 Tm (ABC) Tj ET\n";
  assert.equal(template.split(box).length, 2);
  assert.equal(template.split(stream).length, 2);
  const pdf = template
    .replace(box, "/MediaBox [ 0 0 160 128 ]".padEnd(box.length))
    .replace(
      stream,
      `0 0 0 rg\nBT /F1+0 32 Tf 1 0 0 1 ${x} ${128 - y} Tm (M) Tj ET\n`.padEnd(stream.length),
    );
  assert.equal(pdf.length, template.length);
  return Buffer.from(pdf, "latin1").toString("base64");
}

async function readerEdges({ files, context }) {
  const { createObservedRecordReader, requireObservedInk } =
    await import("/lib/trace/record-extract/observed-read.ts");
  const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs");
  const assets = "/trace-pdfjs/6.3.289/";
  pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
  const results = {};
  for (const [name, encoded] of Object.entries(files)) {
    const reader = createObservedRecordReader(document, pdfjs);
    const loading = pdfjs.getDocument({
      data: Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)),
      fontExtraProperties: true,
      isEvalSupported: false,
      verbosity: 0,
      standardFontDataUrl: assets + "standard_fonts/",
      cMapUrl: assets + "cmaps/",
      cMapPacked: true,
      wasmUrl: assets + "wasm/",
    });
    const result = {};
    results[name] = result;
    try {
      const doc = await loading.promise;
      const pdfPage = await doc.getPage(1);
      const content = await pdfPage.getTextContent();
      result.text = content.items.map((item) => item.str).join("");
      globalThis.__G15_EDGE_REGISTERED__ = ([page]) => {
        const ink = requireObservedInk(page);
        const rows = ink.pixels.assessments().filter((row) => row.source.kind === "text-fill");
        result.registration = {
          items: page.items.map((item) => item.text),
          assessments: rows.map(
            ({
              verified,
              boundaryContact,
              outsidePage,
              clipLoss,
              occludedSameColor,
              disturbedAt,
            }) => ({
              verified,
              boundaryContact,
              outsidePage,
              clipLoss,
              occludedSameColor,
              disturbedAt,
            }),
          ),
          unsupported: ink.hasUnsupportedSemanticAnchor(page.items),
        };
      };
      try {
        await reader.read(doc, context, new AbortController().signal);
      } catch (error) {
        result.error = error.message;
      }
    } finally {
      delete globalThis.__G15_EDGE_REGISTERED__;
      await reader.destroy();
      await loading.destroy();
    }
  }
  return results;
}

export async function checkCanvasEdge(page) {
  const native = await page.evaluate(nativeEdge);
  assert.ok(native.marginInk > 0, "native extended canvas must show ink left of the finite page");
  assert.equal(native.leftContact, true);
  assert.equal(native.exact, true, "finite support and actual changes must equal the native crop");
  assert.equal(
    native.preserved,
    true,
    "all original RGBA bytes must match independent native output",
  );
  assert.equal(native.row.boundaryContact, true);
  assert.equal(native.row.outsidePage, "unknown");
  assert.equal(native.row.clipLoss, 0);
  assert.equal(
    native.row.verified,
    true,
    "finite contribution alone is insufficient for admission",
  );

  const template = await readFile(
    new URL("../fixtures/record-extract/pdf/synthetic-glyph-clamp.pdf", import.meta.url),
    "latin1",
  );
  // Observe the live registration exactly as semantic-anchor-query-pretests does.
  // Leave the actual query, registration, source, render and parser untouched.
  const url = new URL("/lib/trace/record-extract/observed-read.ts", page.url()).href;
  const anchor = "result = parseRecord(finalPages, selected);";
  let hooks = 0;
  const observe = async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    hooks += source.split(anchor).length - 1;
    await route.fulfill({
      response,
      body: source.replace(anchor, `globalThis.__G15_EDGE_REGISTERED__?.(finalPages); ${anchor}`),
    });
  };
  await page.route(url, observe);
  let results;
  try {
    results = await page.evaluate(readerEdges, {
      context: ruledRecordFixture().context,
      files: {
        inside: singleGlyph(template, 24, 80),
        bottom: singleGlyph(template, 24, 128),
        left: singleGlyph(template, -8, 80),
      },
    });
  } finally {
    await page.unroute(url, observe);
  }
  assert.equal(hooks, 1, "registered-page observation anchor changed");
  // A negative source x is refused before registration. Keep x in range for
  // the matched reader pair so the actual boundary predicate is exercised too.
  assert.deepEqual(results.left, { text: "M", error: "PDF_OBSERVED_READ_NOT_VERIFIED" });
  for (const [name, edge] of [
    ["inside", false],
    ["bottom", true],
  ]) {
    assert.deepEqual(
      results[name],
      {
        text: "M",
        registration: {
          items: ["M"],
          assessments: [
            {
              verified: true,
              boundaryContact: edge,
              outsidePage: "unknown",
              clipLoss: 0,
              occludedSameColor: 0,
              disturbedAt: null,
            },
          ],
          unsupported: edge,
        },
      },
      name,
    );
  }
}
