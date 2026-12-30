// Hand-declared public source constants. No candidate/native result selects them.
export const SINGLE_FILL_BASE = Object.freeze({
  filename: "synthetic-mode2-marker-minimal-control.pdf",
  sha256: "7c99ee7d3b7c2e718cec507a27dbd90cf3a501cb0cdbd1a92de47e5787bae295",
  pageNumber: 1,
  width: 750,
  height: 1050,
  fontXref: 6,
  fontResource: "F1+0",
  firstChar: 0,
  glyphCode: 72,
  unicode: "H",
  glyphWidth: 500,
});
export const SINGLE_FILL_STATE = Object.freeze({
  fontSize: 40,
  horizontalScale: 100,
  charSpacing: 0,
  wordSpacing: 0,
  rise: 0,
  renderingMode: 0,
  baseline: 900,
  firstX: 30,
  // PDF bottom-left coordinates; fully opaque .07 gray on the default white page.
  fillRGB: Object.freeze([0.07, 0.07, 0.07]),
  alpha: 1,
  ctm: Object.freeze([1, 0, 0, 1, 0, 0]),
});
export const SINGLE_FILL_COVER = Object.freeze([20, 880, 30, 70]);
export const SINGLE_FILL_TARGET = Object.freeze([0.24, 0.485, 0.52, 0.53]);
export const SINGLE_FILL_CASES = Object.freeze(["apart", "partial", "covered"]);
// Separate source-only controls; the original three-case iteration stays frozen.
export const SINGLE_FILL_EDGE_CASES = Object.freeze([
  "edge",
  "edge-earlier-nontext",
  "edge-later-cover",
]);
export const SINGLE_FILL_EDGE = Object.freeze({
  firstX: 30,
  rearX: 45,
  earlierNontext: Object.freeze([30, 880, 4, 70]),
  earlierGray: 0.5,
  laterCover: Object.freeze([20, 880, 14, 70]),
});

// Frozen generated artifacts, committed before native execution.
// A missing hash is a hard prerequisite failure, never a skipped test.
export const SINGLE_FILL_SHA256 = Object.freeze({
  apart: "66b30c7565135f96257bd438d34f930cb9552eb93d841d79d6d770b95c1a3f4d",
  partial: "ca07a92833909f9614bd17ffcf1b621ed0b0c0ca1ffe6810a452ce99276dddb6",
  covered: "72e720898163b92da99797726c5fac7607a5b3715ac49cd85276e4b0db17d81c",
});
export const SINGLE_FILL_EDGE_SHA256 = Object.freeze({
  edge: "dc31fad255292888b757c34fd24f3c1fa717aec1c568722765c1fd29dc073371",
  "edge-earlier-nontext": "0661ff03a750214faf46ae5d1a44a335b7a5feea2488d0a713ffc666bc876dfd",
  "edge-later-cover": "f2d530d6fb7687db9c75f3112e144b0c67a5b4f0e5d2437ac9a124b35c3eec3e",
});
export function singleFillFilename(kind) {
  if (!SINGLE_FILL_CASES.includes(kind) && !SINGLE_FILL_EDGE_CASES.includes(kind))
    throw Error("UNKNOWN_PUBLIC_SINGLE_FILL_CASE");
  return `synthetic-single-fill-preflight-${kind}.pdf`;
}
export function singleFillFixture(kind) {
  singleFillFilename(kind);
  return {
    kind,
    filename: singleFillFilename(kind),
    base: { ...SINGLE_FILL_BASE },
    state: {
      ...SINGLE_FILL_STATE,
      fillRGB: [...SINGLE_FILL_STATE.fillRGB],
      ctm: [...SINGLE_FILL_STATE.ctm],
    },
    glyphs: [
      { unicode: "H", code: 72, x: 30, y: 900 },
      {
        unicode: "H",
        code: 72,
        x: SINGLE_FILL_EDGE_CASES.includes(kind)
          ? SINGLE_FILL_EDGE.rearX
          : kind === "apart"
            ? 140
            : 34,
        y: 900,
      },
    ],
    cover: kind === "covered" ? [...SINGLE_FILL_COVER] : null,
    target: [...SINGLE_FILL_TARGET],
    ...(SINGLE_FILL_EDGE_CASES.includes(kind)
      ? {
          earlierNontext:
            kind === "edge-earlier-nontext"
              ? { rect: [...SINGLE_FILL_EDGE.earlierNontext], gray: SINGLE_FILL_EDGE.earlierGray }
              : null,
          laterCover: kind === "edge-later-cover" ? [...SINGLE_FILL_EDGE.laterCover] : null,
        }
      : {}),
  };
}
