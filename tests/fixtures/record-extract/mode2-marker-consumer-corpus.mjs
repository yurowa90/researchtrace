// Public synthetic C3 fixtures. Existing marker geometry and all other text stay unchanged.
import { markerObservationFixture as base } from "./marker-observation-corpus.mjs";
export const MARKER_PDF_CASES = ["normal", "covered", "blank-target"];
export function markerObservationFilename(kind) {
  if (!MARKER_PDF_CASES.includes(kind)) throw Error("UNKNOWN_MODE2_MARKER_CASE");
  return "synthetic-mode2-marker-consumer-" + kind + ".pdf";
}
export function markerObservationFixture(kind) {
  markerObservationFilename(kind);
  const fixture = base("cell-down"),
    page = fixture.pages[1];
  for (const selector of [
    { text: "[1학년]", x: 0.04, y: 0.075 },
    { text: "1", x: 0.046, y: 0.3705 },
  ]) {
    const matches = page.items.filter(
      (i) => i.text === selector.text && i.x === selector.x && i.y === selector.y,
    );
    if (matches.length !== 1) throw Error("MODE2_MARKER_SELECTOR_NOT_UNIQUE");
    matches[0].publicMode2 = true;
  }
  page.publicMarker.mode2Covered = kind === "covered";
  if (kind === "blank-target")
    page.publicMarker.extraText.push({
      text: "1",
      x: 0.25,
      y: 0.49,
      width: 0.025,
      phase: "before",
      publicMode2: true,
    });
  return fixture;
}
