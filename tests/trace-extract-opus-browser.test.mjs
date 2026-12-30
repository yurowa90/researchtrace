// TEST ONLY. A hand-authored PDF has both selectable text and a raster XObject.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire, registerHooks } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { browserRecordSession } from "../lib/trace/record-extract/browser.ts";
import { hash } from "../lib/trace/crypto.ts";
import { recordFixture } from "./fixtures/record-extract/corpus.mjs";

function mixedPdf(width = 200, height = 200) {
  const content =
    "q 20 0 0 20 0 0 cm /Im0 Do Q\n" + "BT /F1 12 Tf 20 40 Td (TEST ONLY selectable text) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources ` +
      "<< /Font << /F1 6 0 R >> /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceRGB " +
      "/BitsPerComponent 8 /Length 3 >>\nstream\n\x00\x00\x00\nendstream",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf, "latin1");
  pdf +=
    "xref\n0 7\n0000000000 65535 f \n" +
    offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("") +
    `trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Uint8Array.from(Buffer.from(pdf, "latin1"));
}

test("PDF adapter rejects a real PDF.js image operator even when the PDF also has selectable text", async (t) => {
  const bytes = mixedPdf();
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 });
  try {
    const document = await task.promise;
    const page = await document.getPage(1);
    const text = await page.getTextContent();
    assert.ok(text.items.some((item) => "str" in item && item.str.includes("selectable text")));
    const operators = await page.getOperatorList();
    assert.ok(operators.fnArray.includes(pdfjs.OPS.paintImageXObject));
  } finally {
    await task.destroy();
  }

  // Only module loading is adapted for Node; image operators come from PDF.js.
  const origin = "https://test.invalid";
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.startsWith(origin + "/trace-pdfjs/")) {
        const filename = specifier.endsWith("pdf.worker.mjs") ? "pdf.worker.mjs" : "pdf.mjs";
        return nextResolve(
          pathToFileURL(resolve("node_modules/pdfjs-dist/legacy/build", filename)).href,
          context,
        );
      }
      return nextResolve(specifier, context);
    },
  });
  const previousWindow = globalThis.window;
  globalThis.window = {
    location: { origin },
    requestAnimationFrame: (callback) => setTimeout(callback, 0),
  };
  t.after(() => {
    globalThis.window = previousWindow;
    hook.deregister();
  });
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(bytes.slice(), { headers: { "Content-Type": "application/pdf" } }),
  );
  const { context } = recordFixture();
  context.sha256 = await hash(bytes);
  const session = browserRecordSession(context.studentId, {
    id: context.attachmentId,
    sha256: context.sha256,
    bytes: bytes.length,
    contentType: "application/pdf",
    year: 2026,
    name: "TEST_ONLY_mixed.pdf",
  });
  try {
    await assert.rejects(session.read(context), /이미지가 포함된 PDF.*CSV/u);
    const require = createRequire(import.meta.resolve("pdfjs-dist/legacy/build/pdf.mjs"));
    const { createCanvas } = require("@napi-rs/canvas");
    const previousDocument = globalThis.document;
    // Model the HTMLCanvasElement ownership contract while retaining the real
    // native Canvas renderer; this does not fabricate observed glyph proof.
    const canvasOwner = {
      createElement() {
        const canvas = createCanvas(200, 200);
        Object.defineProperty(canvas, "ownerDocument", { value: canvasOwner });
        return canvas;
      },
    };
    globalThis.document = canvasOwner;
    const structured = browserRecordSession(context.studentId, {
      id: context.attachmentId,
      sha256: context.sha256,
      bytes: bytes.length,
      contentType: "application/pdf",
      year: 2026,
      name: "TEST_ONLY_mixed.pdf",
    });
    try {
      const result = await structured.read({
        ...context,
        layoutVersion: "TRACE-auto-2",
        extractorVersion: "TRACE-extract-2",
      });
      assert.ok(result.issues.some((issue) => issue.severity === "blocking"));
      assert.equal(result.data.grades.length, 0);
    } finally {
      await structured.destroy();
      globalThis.document = previousDocument;
    }

    const hugeBytes = mixedPdf(100000, 100000),
      hugeHash = await hash(hugeBytes);
    t.mock.method(
      globalThis,
      "fetch",
      async () =>
        new Response(hugeBytes.slice(), { headers: { "Content-Type": "application/pdf" } }),
    );
    let allocations = 0;
    globalThis.document = {
      createElement: () => {
        allocations++;
        throw new Error("Unexpected raster allocation");
      },
    };
    const huge = browserRecordSession(context.studentId, {
      id: context.attachmentId,
      sha256: hugeHash,
      bytes: hugeBytes.length,
      contentType: "application/pdf",
      year: 2026,
      name: "TEST_ONLY_large_media_box.pdf",
    });
    try {
      await assert.rejects(
        huge.read({ ...context, layoutVersion: "TRACE-auto-2" }),
        /PDF_RASTER_LIMIT/,
      );
      assert.equal(allocations, 0);
    } finally {
      await huge.destroy();
      globalThis.document = previousDocument;
    }
  } finally {
    await session.destroy();
  }
});
