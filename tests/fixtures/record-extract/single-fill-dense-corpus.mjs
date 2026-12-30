// Fixed public source layout. No native observation selects or adjusts it.
import {
  SINGLE_FILL_BASE,
  SINGLE_FILL_STATE,
  SINGLE_FILL_TARGET,
} from "./single-fill-preflight-corpus.mjs";

export const SINGLE_FILL_DENSE_COLUMNS = 28;
export const SINGLE_FILL_DENSE_BASELINES = Object.freeze([
  900, 850, 800, 750, 700, 650, 600, 350, 300, 250, 200,
]);
export const SINGLE_FILL_DENSE_OUTLINE = Object.freeze({
  fontSha256: "870a72d0262b1bdf71f03b6ab19d4e10b487932654261a4d0695c2f1fc2e69ec",
  glyphIndex: 41,
  unitsPerEm: 1000,
  bbox: Object.freeze([57, -43, 442, 639]),
});
export const SINGLE_FILL_DENSE_SHA256 =
  "110469d07908dd39b1d8d259c6fe68b544b65c684ba5239f0509c32c35ac799d";

export function singleFillDenseFixture() {
  return {
    kind: "dense-apart",
    filename: "synthetic-single-fill-dense-apart.pdf",
    base: { ...SINGLE_FILL_BASE },
    state: {
      ...SINGLE_FILL_STATE,
      fillRGB: [...SINGLE_FILL_STATE.fillRGB],
      ctm: [...SINGLE_FILL_STATE.ctm],
    },
    columns: SINGLE_FILL_DENSE_COLUMNS,
    baselines: [...SINGLE_FILL_DENSE_BASELINES],
    glyphs: SINGLE_FILL_DENSE_BASELINES.flatMap((y, row) =>
      Array.from({ length: SINGLE_FILL_DENSE_COLUMNS }, (_, col) => ({
        row,
        col,
        unicode: "H",
        code: 72,
        x: 30 + 25 * col,
        y,
      })),
    ),
    target: [...SINGLE_FILL_TARGET],
    // Independent outline arithmetic, in source bottom-left coordinates.
    expectedBounds: [32.28, 198.28, 722.68, 925.56],
    minimumColumnGap: 9.6,
    minimumRowGap: 22.72,
    sourceGeometryEnvelope: [180, 493.5, 480, 540.75],
    sourceLineWidth: 0.525,
  };
}
