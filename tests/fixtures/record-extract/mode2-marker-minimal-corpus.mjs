// Public C3-only document: no record parser or full-form success claim.
// Keep the original cell-down page size and marker/border native geometry.
import { markerObservationFixture as base } from "./marker-observation-corpus.mjs";
export const MARKER_PDF_CASES = ["control", "normal", "covered", "blank-target", "half-covered"];
export function markerObservationFilename(kind) {
  if (!MARKER_PDF_CASES.includes(kind)) throw Error("UNKNOWN_MINIMAL_C3_CASE");
  return "synthetic-mode2-marker-minimal-" + kind + ".pdf";
}
export function markerObservationFixture(kind) {
  markerObservationFilename(kind);
  const fixture = base("cell-down"),
    page = fixture.pages[1];
  page.page = 1;
  page.structure.rules = []; // Target's explicitly generated borders remain unchanged.
  page.items = [
    {
      text: "1",
      x: 0.04,
      y: 0.075,
      width: 0.02,
      publicMode2: kind !== "control",
      publicCover: true,
    },
    { text: "1", x: 0.046, y: 0.3705, width: 0.02, publicMode2: kind !== "control" },
    { text: "A", x: 0.7, y: 0.075, width: 0.02 },
  ];
  page.publicMarker.mode2Covered = kind === "covered";
  if (kind === "half-covered") page.publicMarker.mode2HalfCovered = true;
  if (kind === "blank-target")
    page.publicMarker.extraText.push({
      text: "1",
      x: 0.25,
      y: 0.49,
      width: 0.025,
      phase: "before",
      publicMode2: true,
    });
  fixture.pages = [page];
  return fixture;
}
