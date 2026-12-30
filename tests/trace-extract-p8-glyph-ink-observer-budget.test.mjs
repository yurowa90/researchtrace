import { syntheticFontRealm } from "./fixtures/record-extract/synthetic-font-face.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { createGlyphInkDocument } from "../lib/trace/record-extract/glyph-ink-observer";
import {
  syntheticInkFont,
  syntheticInkFontBytes,
} from "./fixtures/record-extract/synthetic-ink-font.mjs";

// This counts intrinsic-size reads on the original font, a proxy for full-byte
// comparison entry, not individual byte reads or a machine-dependent benchmark.
test("P8 ink repeated font selection does not repeat full-font comparisons", async () => {
  const font = syntheticInkFont({ data: syntheticInkFontBytes([32, 65, 66], 4 * 1024 * 1024) });
  const OPS = { beginText: 1, setFont: 2, endText: 3 };
  const fnArray = [OPS.beginText, ...Array(64).fill(OPS.setFont), OPS.endText];
  const argsArray = [null, ...Array.from({ length: 64 }, () => ["F", 10]), null];
  const fonts = new Set();
  const realm = syntheticFontRealm();
  let face;
  const ownerDocument = {
    defaultView: realm.view,
    fonts,
    createElement() {
      const canvas = { width: 0, height: 0, getContext: () => context };
      const context = { canvas, fillText() {}, measureText() {}, clip() {}, strokeText() {} };
      return canvas;
    },
  };
  const doc = createGlyphInkDocument(ownerDocument);
  const original = Object.getOwnPropertyDescriptor;
  const typedArrayPrototype = Object.getPrototypeOf(Uint8Array.prototype);
  let sizeReads = 0;
  Object.getOwnPropertyDescriptor = function (object, key) {
    const descriptor = Reflect.apply(original, Object, [object, key]);
    if (object !== typedArrayPrototype || key !== "byteLength" || !descriptor?.get)
      return descriptor;
    const getter = descriptor.get;
    return {
      ...descriptor,
      get() {
        if (this === font.data) sizeReads++;
        return Reflect.apply(getter, this, []);
      },
    };
  };
  try {
    const result = await doc.observePage({
      operators: { fnArray, argsArray },
      viewport: { width: 100, height: 100, transform: [1, 0, 0, -1, 0, 100] },
      OPS,
      resolveFont: () => font,
      signal: new AbortController().signal,
      render({ operationsFilter }) {
        return {
          promise: Promise.resolve().then(() => {
            face ??= new realm.view.FontFace(font.loadedName, font.data, {});
            fonts.add(face);
            for (let i = 0; i < fnArray.length; i++) operationsFilter(i);
          }),
          cancel() {},
        };
      },
      getTextPaints: () => [],
    });
    assert.deepEqual(result, { layoutItems: [], glyphs: [] });
    assert.ok(sizeReads > 0, "intrinsic-read probe must observe the original font");
    assert.ok(sizeReads <= 8, `repeated full-font size/comparison entries: ${sizeReads}`);
  } finally {
    Object.getOwnPropertyDescriptor = original;
    doc.dispose();
  }
});
