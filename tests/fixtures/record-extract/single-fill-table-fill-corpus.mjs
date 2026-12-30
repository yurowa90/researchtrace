// Fixed public source-only control. No native result selects the background.
import { SINGLE_FILL_DENSE_SHA256, singleFillDenseFixture } from "./single-fill-dense-corpus.mjs";

export const SINGLE_FILL_TABLE_FILL_SHA256 =
  "78af576d3f310fc8dbd6c1f52762f7aa435e07369fc80a0c621b174ef5f1f417";
export const SINGLE_FILL_TABLE_FILL_BACKGROUND = Object.freeze({
  rect: Object.freeze([25, 590, 705, 345]),
  rgb: Object.freeze([1, 1, 1]),
  alpha: 1,
  // Before every original content operator, including all table axes.
  command: "q 1 1 1 rg 25 590 705 345 re f Q\n",
});

export function singleFillTableFillFixture() {
  const dense = singleFillDenseFixture();
  return {
    ...dense,
    kind: "table-fill",
    filename: "synthetic-single-fill-table-fill.pdf",
    sourceBase: { filename: dense.filename, sha256: SINGLE_FILL_DENSE_SHA256 },
    backgroundRect: [...SINGLE_FILL_TABLE_FILL_BACKGROUND.rect],
    backgroundRGB: [...SINGLE_FILL_TABLE_FILL_BACKGROUND.rgb],
    backgroundAlpha: SINGLE_FILL_TABLE_FILL_BACKGROUND.alpha,
    backgroundCommand: SINGLE_FILL_TABLE_FILL_BACKGROUND.command,
    coveredGlyphRows: 7,
    coveredGlyphs: 196,
    coveredOutlineBounds: [32.28, 598.28, 722.68, 925.56],
    backgroundArea: 243225,
  };
}
