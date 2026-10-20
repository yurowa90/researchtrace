// TEST ONLY. Public drawing instructions and independent expectations, NOT evidence.
import { protectedPixelFixture } from "./protected-pixel-corpus.mjs";

export const MARKER_PDF_CASES = Object.freeze([
  "cell-down",
  "cell-up",
  "cell-down-reverse",
  "cell-up-reverse",
  "union-corners",
  "union-up",
  "union-corners-reverse",
  "union-contained",
  "union-contained-reverse",
  "union-gap",
  "unregistered-extension",
  "text-first-tile",
  "text-second-tile",
  "global-earlier-glyph",
  "global-future-glyph",
  "global-erased-glyph",
  "missing-border",
  "clip-marker",
  "clip-border",
  "overrun",
  "grayscale-mismatch",
  "marker-erase",
  "marker-erase-redraw",
  "border-erase",
  "border-erase-redraw",
  "mixed-path",
  "cell-neighbor-up",
  "cell-neighbor-intrusion",
  "cell-white-invisible",
]);

// Future harness injections: never claim these are encoded by a PDF variant.
export const MARKER_HARNESS_CASES = Object.freeze([
  "overlapping-registered-tiles",
  "unregistered-empty-extension",
  "source-path-mutation",
  "source-pen-mutation",
  "source-ctm-mutation",
  "source-color-mutation",
  "source-clip-mutation",
  "native-path-mutation",
  "native-pen-mutation",
  "native-ctm-mutation",
  "native-color-mutation",
  "native-clip-mutation",
  "native-order-mutation",
  "receipt-copy",
  "receipt-serialized",
  "receipt-other-session",
  "receipt-other-page",
  "receipt-other-candidate",
  "receipt-after-dispose",
  "receipt-after-cancel",
  "receipt-after-query-failure",
  "same-order-mixed-paint",
  "missing-temporal-event",
  "unknown-as-zero",
  "incomplete-support",
  "budget-before-allocation",
  "pass2-rgba-mismatch",
  "global-erased-glyph-predicate",
  "allowed-marker-with-unallowed-hazard",
  "parser-hazard-site-1",
  "parser-hazard-site-2",
  "parser-hazard-site-3",
]);

const positives = new Set([...MARKER_PDF_CASES.slice(0, 7), "cell-neighbor-up"]);
export function markerObservationFilename(kind) {
  if (!MARKER_PDF_CASES.includes(kind)) throw Error("UNKNOWN_PUBLIC_MARKER_CASE");
  return `synthetic-marker-observation-${kind}.pdf`;
}

function edges([l, t, r, b]) {
  return [
    { x0: l, y0: t, x1: r, y1: t },
    { x0: r, y0: t, x1: r, y1: b },
    { x0: r, y0: b, x1: l, y1: b },
    { x0: l, y0: b, x1: l, y1: t },
  ];
}

export function markerObservationFixture(kind = "cell-down") {
  markerObservationFilename(kind);
  const fixture = protectedPixelFixture("base");
  const page = fixture.pages[1];
  const l = 0.24,
    t = 0.485,
    divider = 0.52,
    r = 0.64,
    b = 0.53;
  const one = kind.startsWith("cell-");
  const right = one ? divider : r;
  // Replace ONLY target rules by explicitly drawn closed tiles. Do not change
  // unrelated source text/grades, derive goldens from parser, or mint cell handles.
  page.structure.rules = page.structure.rules.filter(
    (e) =>
      !(
        (e.y0 === e.y1 &&
          [t, b].includes(e.y0) &&
          Math.min(e.x0, e.x1) >= l &&
          Math.max(e.x0, e.x1) <= r) ||
        (e.x0 === e.x1 &&
          [l, divider, r].includes(e.x0) &&
          Math.min(e.y0, e.y1) >= t &&
          Math.max(e.y0, e.y1) <= b)
      ),
  );
  const tiles = [
    [l, t, divider, b],
    [kind === "union-gap" ? divider + 0.01 : divider, t, r, b],
  ];
  const unique = new Map();
  for (const tile of tiles) {
    for (const e of edges(tile)) {
      const key = JSON.stringify(
        [
          [e.x0, e.y0],
          [e.x1, e.y1],
        ].sort((a, z) => a[0] - z[0] || a[1] - z[1]),
      );
      unique.set(key, e);
    }
  }
  const borders = [...unique.values()];
  if (kind === "missing-border") {
    borders.splice(
      borders.findIndex((e) => e.x0 === l && e.x1 === l),
      1,
    );
  }
  let p = [l, t],
    q = [right, b];
  if (kind.includes("up") && kind !== "cell-neighbor-up")
    [p, q] = [
      [l, b],
      [right, t],
    ];
  if (kind.includes("contained")) {
    p = [l + 0.015, t + 0.005];
    q = [r - 0.015, b - 0.005];
  }
  if (kind.endsWith("reverse")) [p, q] = [q, p];
  if (kind === "unregistered-extension") q = [0.99, b];
  if (kind === "overrun") q = [r + 0.004, b + 0.004];
  const extraText = [];
  if (kind === "text-first-tile" || kind === "text-second-tile") {
    extraText.push({
      text: "가상",
      x: kind === "text-first-tile" ? 0.25 : 0.55,
      y: 0.49,
      width: 0.025,
      phase: "before",
    });
  }
  if (kind.startsWith("global-")) {
    // A wide real glyph crossing the diagonal; source text and native support
    // must be checked independently by the eventual browser oracle.
    extraText.push({
      text: "M",
      x: 0.438,
      y: 0.498,
      width: 0.03,
      phase: kind === "global-future-glyph" ? "after" : "before",
    });
  }
  page.publicMarker = {
    kind,
    width: 0.525,
    cap: 1,
    color: kind === "cell-white-invisible" ? 1 : kind === "grayscale-mismatch" ? 0.3 : 0.07,
    ...(kind === "cell-white-invisible" ? { borderColor: 1, gridColor: 1 } : {}),
    p,
    q,
    ...(kind.startsWith("cell-neighbor-")
      ? {
          additionalMarkers: [
            {
              p: kind === "cell-neighbor-up" ? [divider, b] : [0.38, 0.5075],
              q: [r, t],
            },
          ],
        }
      : {}),
    borders,
    tiles,
    extraText,
    expected: positives.has(kind) ? "allow-after-independent-proof" : "reject",
    expectedTileCount: one ? 1 : 2,
    // Every actual source/native/RGBA/contribution/containment/chronology
    // prerequisite remains unverified until the chief's native harness runs.
    evidenceStatus: "unverified",
  };
  return fixture;
}
