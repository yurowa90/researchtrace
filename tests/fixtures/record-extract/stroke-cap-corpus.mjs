// Public synthetic source instructions; never parser/native evidence.
import { protectedPixelFixture } from "./protected-pixel-corpus.mjs";
export const STROKE_CAP_CASES = Object.freeze([
  "butt",
  "round",
  "square",
  "thick-round",
  "thick-square",
  "internal-round",
  "internal-square",
  "clip-round",
  "clip-square",
  "unknown-cap",
  "endpoint-before-round",
  "endpoint-before-square",
  "endpoint-after-round",
  "endpoint-after-square",
]);
export const strokeCapFilename = (kind) => `synthetic-stroke-cap-${kind}.pdf`;
export function strokeCapFixture(kind = "butt", endpointPixel) {
  if (!STROKE_CAP_CASES.includes(kind)) throw Error("UNKNOWN_PUBLIC_STROKE_CAP_CASE");
  const fixture = protectedPixelFixture("base"),
    page = fixture.pages[1];
  const cap = kind.includes("square")
    ? 2
    : kind.includes("round")
      ? 1
      : kind === "unknown-cap"
        ? 3
        : 0;
  page.publicCap = { kind, cap, phase: 0.5, width: kind.startsWith("thick-") ? 8 : 0.525 };
  if (kind.startsWith("endpoint-")) {
    if (
      !Array.isArray(endpointPixel) ||
      endpointPixel.length !== 2 ||
      !endpointPixel.every(Number.isSafeInteger) ||
      endpointPixel[0] < 34 ||
      endpointPixel[0] >= 580 ||
      endpointPixel[1] < 660 ||
      endpointPixel[1] >= 680
    )
      throw Error("MEASURED_PUBLIC_ENDPOINT_PIXEL_REQUIRED");
    page.publicCap.endpointPixel = [...endpointPixel];
  }
  return fixture;
}
