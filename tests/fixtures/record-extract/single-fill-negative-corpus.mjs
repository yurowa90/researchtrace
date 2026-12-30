// Public source declarations only; no native-result search or coordinate tuning.
import {
  SINGLE_FILL_BASE,
  SINGLE_FILL_STATE,
  SINGLE_FILL_TARGET,
} from "./single-fill-preflight-corpus.mjs";

export const SINGLE_FILL_NEGATIVE_CASES = Object.freeze([
  "invisible-front",
  "later-same-color-inside-core",
  "later-third-text",
  "no-marker",
]);

// FontFile2 xref4 from the pinned public base; cmap format6 maps code72 to
// glyph41. The single H contour has a straight left stem bounded by x57/130
// throughout y342..625. At source40pt, x30/baseline900, the strictly interior
// glyph-unit rectangle [75,375,100,400] becomes [33,915,1,1] source points.
// This proves outline containment only. Native alpha255 and edge-RGBA equality
// remain prerequisites to be checked separately, never used to select this rect.
export const SINGLE_FILL_CORE = Object.freeze({
  fontFileXref: 4,
  fontSha256: "870a72d0262b1bdf71f03b6ab19d4e10b487932654261a4d0695c2f1fc2e69ec",
  glyphIndex: 41,
  unitsPerEm: 1000,
  straightStem: Object.freeze([57, 342, 130, 625]),
  glyphUnitRect: Object.freeze([75, 375, 100, 400]),
  sourceRect: Object.freeze([33, 915, 1, 1]),
  deviceRect: Object.freeze([33, 134, 1, 1]),
  outline: Object.freeze(
    [
      [442, -29, 1],
      [442, -43, 0],
      [428, -43, 1],
      [383, -43, 1],
      [369, -43, 0],
      [369, -29, 1],
      [369, 279, 1],
      [130, 279, 1],
      [130, -29, 1],
      [130, -43, 0],
      [116, -43, 1],
      [71, -43, 1],
      [57, -43, 0],
      [57, -29, 1],
      [57, 625, 1],
      [57, 639, 0],
      [71, 639, 1],
      [116, 639, 1],
      [130, 639, 0],
      [130, 625, 1],
      [130, 342, 1],
      [369, 342, 1],
      [369, 625, 1],
      [369, 639, 0],
      [383, 639, 1],
      [428, 639, 1],
      [442, 639, 0],
      [442, 625, 1],
    ].map((point) => Object.freeze(point)),
  ),
});

export const SINGLE_FILL_NEGATIVE_SHA256 = Object.freeze({
  "invisible-front": "b2499fe90b09d1acfae0ef9e14578036ac1659d9033c1de0e7ed0e21cc77cc42",
  "later-same-color-inside-core":
    "8a7a0920bb9dd3f5288c09a901d235d6c9c2e6fff39473c6b855bc114b37d25c",
  "later-third-text": "347b670bacda2574c5970ac96adb1077fbf759d2952c85714a538aba1cc435ba",
  "no-marker": "b193e57370cd86ff8508db5cb0f56903a9bbebd7ecef23a8959e9221c02a6b47",
});

export function singleFillNegativeFixture(kind) {
  if (!SINGLE_FILL_NEGATIVE_CASES.includes(kind)) throw Error("UNKNOWN_SINGLE_FILL_NEGATIVE_CASE");
  return {
    kind,
    filename: `synthetic-single-fill-negative-${kind}.pdf`,
    base: { ...SINGLE_FILL_BASE },
    state: {
      ...SINGLE_FILL_STATE,
      fillRGB: [...SINGLE_FILL_STATE.fillRGB],
      ctm: [...SINGLE_FILL_STATE.ctm],
    },
    glyphs: [
      {
        unicode: "H",
        code: 72,
        x: 30,
        y: 900,
        fillRGB: kind === "invisible-front" ? [1, 1, 1] : [0.07, 0.07, 0.07],
      },
      { unicode: "H", code: 72, x: 45, y: 900, fillRGB: [0.07, 0.07, 0.07] },
      ...(kind === "later-third-text"
        ? [{ unicode: "H", code: 72, x: 15, y: 900, fillRGB: [0.07, 0.07, 0.07] }]
        : []),
    ],
    laterCore: kind === "later-same-color-inside-core" ? [...SINGLE_FILL_CORE.sourceRect] : null,
    markerPresent: kind !== "no-marker",
    target: [...SINGLE_FILL_TARGET],
  };
}
