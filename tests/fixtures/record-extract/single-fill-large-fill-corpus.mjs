// Fixed public source-only control. No native result selects the background.
import { SINGLE_FILL_DENSE_SHA256, singleFillDenseFixture } from "./single-fill-dense-corpus.mjs";

export const SINGLE_FILL_LARGE_FILL_SHA256 =
  "2ae37d4f861fb95181c9099b81f6a179f250277e39d85b6a516e87446829343f";
export const SINGLE_FILL_LARGE_FILL_BACKGROUND = Object.freeze({
  rect: Object.freeze([0, 0, 750, 1050]),
  rgb: Object.freeze([1, 1, 1]),
  alpha: 1,
  // Before every original content operator, including all table axes.
  command: "q 1 1 1 rg 0 0 750 1050 re f Q\n",
});

export function singleFillLargeFillFixture() {
  const dense = singleFillDenseFixture();
  return {
    ...dense,
    kind: "large-fill",
    filename: "synthetic-single-fill-large-fill.pdf",
    sourceBase: { filename: dense.filename, sha256: SINGLE_FILL_DENSE_SHA256 },
    backgroundRect: [...SINGLE_FILL_LARGE_FILL_BACKGROUND.rect],
    backgroundRGB: [...SINGLE_FILL_LARGE_FILL_BACKGROUND.rgb],
    backgroundAlpha: SINGLE_FILL_LARGE_FILL_BACKGROUND.alpha,
    backgroundCommand: SINGLE_FILL_LARGE_FILL_BACKGROUND.command,
  };
}
