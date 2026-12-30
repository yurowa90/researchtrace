// Fixed public source declarations, before any native/candidate observations.
import { SINGLE_FILL_EDGE_SHA256, singleFillFixture } from "./single-fill-preflight-corpus.mjs";

export const SINGLE_FILL_BACKGROUND_CASES = Object.freeze([
  "white",
  "gray",
  "earlier-text",
  "white-on-white-earlier-text",
  "partial-noop",
  "earlier-text-outside-pair",
  "white-on-white-earlier-text-outside-pair",
]);
export const SINGLE_FILL_BACKGROUND_RECT = Object.freeze([25, 890, 45, 45]);
export const SINGLE_FILL_BACKGROUND_PATCH = Object.freeze([26, 891, 2, 2]);
export const SINGLE_FILL_BACKGROUND_SHA256 = Object.freeze({
  white: "3f04bb84c61ee4c91e090ff899546637d88fef303a86e82a3ef1b41008996f79",
  gray: "4f6b540964bc987f93ea88ee1d72ee761367df90be7a01cbaa952767cfa4b31b",
  "earlier-text": "41f3abcb33781d71d004b29a2a4c69dd5f60b754b4ca8697e3926be88b2b4377",
  "white-on-white-earlier-text": "de20ff616d1daabdd4797ba09954cc1b4d16f7668dd0fa01e6dc2058c40cc2dd",
  "partial-noop": "dbd6bac0a23be2a07c52771dc350744e8bd087ab69072c0854b0e8c27b28cbb0",
  "earlier-text-outside-pair": "1ea589cced687ba250c998963ee9b3ef0ab9534e2737490bbbc839225c13c71f",
  "white-on-white-earlier-text-outside-pair":
    "1cafd807ec4546c49f271184d941689771fcc993c860fd9183844b7b07ccac95",
});

export function singleFillBackgroundFixture(kind) {
  if (!SINGLE_FILL_BACKGROUND_CASES.includes(kind))
    throw Error("UNKNOWN_SINGLE_FILL_BACKGROUND_CASE");
  const edge = singleFillFixture("edge");
  const earlier = kind.includes("earlier-text");
  const outside = kind.endsWith("outside-pair");
  const earlierWhite = kind.startsWith("white-on-white-");
  const earlierGlyph = earlier
    ? {
        unicode: "H",
        code: 72,
        fontSize: outside ? 2 : 40,
        x: outside ? 26 : 30,
        y: outside ? 892 : 900,
        fillRGB: earlierWhite ? [1, 1, 1] : [0.07, 0.07, 0.07],
      }
    : null;
  const text = earlierGlyph
    ? `BT /F1+0 ${earlierGlyph.fontSize} Tf 0 Tr 100 Tz 0 Tc 0 Tw 0 Ts 1 0 0 1 ${earlierGlyph.x} ${earlierGlyph.y} Tm (H) Tj ET`
    : "";
  const white = "q 1 1 1 rg 25 890 45 45 re f Q\n";
  const prefix =
    kind === "gray"
      ? "q 0.5 g 25 890 45 45 re f Q\n"
      : kind === "partial-noop"
        ? "q 0.5 g 26 891 2 2 re f Q\n" + white
        : earlier
          ? `q ${earlierWhite ? "1 1 1" : ".07 .07 .07"} rg\n${text}\nQ\n` + white
          : white;
  return {
    ...edge,
    kind,
    filename: `synthetic-single-fill-background-${kind}.pdf`,
    sourceBase: { filename: edge.filename, sha256: SINGLE_FILL_EDGE_SHA256.edge },
    originalGlyphs: edge.glyphs.map((glyph) => ({ ...glyph, fontSize: 40 })),
    glyphs: [
      ...(earlierGlyph ? [earlierGlyph] : []),
      ...edge.glyphs.map((glyph) => ({ ...glyph, fontSize: 40, fillRGB: [0.07, 0.07, 0.07] })),
    ],
    frontGlyphIndex: earlier ? 1 : 0,
    rearGlyphIndex: earlier ? 2 : 1,
    earlierGlyph,
    historyGlyphIndex: earlier ? 0 : null,
    // Same-position controls can already fail earlierSupport. Only the tiny
    // controls isolate prior-text history from F/R support intersection.
    earlierGlyphRelation: earlier ? (outside ? "outside-pair" : "overlaps-front") : null,
    earlierGlyphOutline: earlier
      ? outside
        ? [26.114, 891.914, 26.884, 893.278]
        : [32.28, 898.28, 47.68, 925.56]
      : null,
    backgroundRect: [...SINGLE_FILL_BACKGROUND_RECT],
    backgroundDeviceRect: [25, 115, 45, 45],
    backgroundRGB: kind === "gray" ? [0.5, 0.5, 0.5] : [1, 1, 1],
    backgroundAlpha: 1,
    backgroundCommand: kind === "gray" ? "q 0.5 g 25 890 45 45 re f Q\n" : white,
    backgroundArea: 2025,
    frontRearOutlineUnion: [32.28, 898.28, 62.68, 925.56],
    // Native glyph support containment, zero-change scope and final RGBA are
    // independent browser prerequisites; these source constants do not prove them.
    patch:
      kind === "partial-noop"
        ? { rect: [...SINGLE_FILL_BACKGROUND_PATCH], fillRGB: [0.5, 0.5, 0.5] }
        : null,
    sourcePrefix: prefix,
  };
}
