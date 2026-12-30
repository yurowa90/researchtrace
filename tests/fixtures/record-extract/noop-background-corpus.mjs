// Public synthetic input only. These instructions do not mint pixel evidence.
import { protectedPixelFixture } from "./protected-pixel-corpus.mjs";

export const NOOP_BACKGROUND_CASES = Object.freeze([
  "control",
  "before-all",
  "prior-disjoint",
  "blank-body",
  "late-white",
  "late-samecolor",
  "before-samecolor",
  "clipped-noop",
  "visible-fill",
]);
export const noopBackgroundFilename = (kind) => `synthetic-noop-background-${kind}.pdf`;
export const NOOP_TEXT_BOX = Object.freeze([0.045, 0.628, 0.73, 0.018]);
export const NOOP_BLANK_BOX = Object.freeze([0.3, 0.495, 0.02, 0.01]);

export function noopBackgroundFixture(kind = "control", coverPixel) {
  if (!NOOP_BACKGROUND_CASES.includes(kind)) throw Error("UNKNOWN_PUBLIC_NOOP_CASE");
  const fixture = protectedPixelFixture("base");
  const page = fixture.pages[1];
  page.publicNoop = { kind, textBox: NOOP_TEXT_BOX, blankBox: NOOP_BLANK_BOX };
  if (kind === "late-samecolor" || kind === "before-samecolor") {
    if (
      !Array.isArray(coverPixel) ||
      coverPixel.length !== 3 ||
      !coverPixel.every(Number.isSafeInteger) ||
      coverPixel[0] < 34 ||
      coverPixel[0] >= 580 ||
      coverPixel[1] < 660 ||
      coverPixel[1] >= 679 ||
      coverPixel[2] < 0 ||
      coverPixel[2] >= 255
    )
      throw Error("PUBLIC_NATIVE_CORE_PIXEL_REQUIRED");
    page.publicNoop.coverPixel = [...coverPixel];
  }
  return fixture;
}
