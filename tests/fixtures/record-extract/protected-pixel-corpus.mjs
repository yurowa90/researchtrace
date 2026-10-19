// TEST ONLY: independent public layouts, never parser output or student records.
import { ruledRecordFixture, ruledText } from "./ruled-corpus.mjs";

export const PROTECTED_PIXEL_CASES = Object.freeze([
  "base",
  "wide-bbox-border",
  "body-marker",
  "summary-marker",
  "protected-cover",
  "body-stroke",
  "body-thick-border",
  "body-mixed-path",
  "body-extended-border",
  "open-return-L",
  "multi-cell-Z",
]);
export const protectedPixelFilename = (kind) => `synthetic-protected-pixel-${kind}.pdf`;
export const EXPECTED_GRADES = [
  [1, 1, "가상 수학", 4, "A", 2, 90, 70],
  [1, 1, "가상 과학", 3, "B", 3, 82, 74],
  [1, 1, "가상 체육", 2, "B", null, null, null],
];
export const EXPECTED_RAW = [
  {
    credits: "4",
    rank: "2",
    achievement: "A",
    rawScore: "90",
    subjectMean: "70.0",
    stdDev: "",
    enrollmentCount: "100",
    achievementDistribution: "A(20.0) B(30.0) C(30.0) D(15.0) E(5.0)",
  },
  {
    credits: "3",
    rank: "3",
    achievement: "B",
    rawScore: "82",
    subjectMean: "74.0",
    stdDev: "",
    enrollmentCount: "80",
    achievementDistribution: "A(10.0) B(20.0) C(30.0) D(20.0) E(20.0)",
  },
  {
    credits: "2",
    rank: "",
    achievement: "B",
    rawScore: "",
    subjectMean: "",
    stdDev: "",
    enrollmentCount: "",
  },
];

function rectangle(page, x0, y0, x1, y1) {
  page.structure.rules.push(
    { x0, y0, x1, y1: y0 },
    { x0: x1, y0, x1, y1 },
    { x0: x1, y0: y1, x1: x0, y1 },
    { x0, y0: y1, x1: x0, y1: y0 },
  );
}
function edgeKey(r) {
  const points = [
    [r.x0, r.y0],
    [r.x1, r.y1],
  ].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return JSON.stringify(points);
}

export function protectedPixelFixture(kind = "base") {
  if (!PROTECTED_PIXEL_CASES.includes(kind)) throw Error("UNKNOWN_PUBLIC_PIXEL_CASE");
  const fixture = ruledRecordFixture();
  const page = fixture.pages[1];
  page.items = page.items.filter((item) => !(item.y >= 0.485 && item.y + item.height <= 0.53));
  for (const [xs, top, bottom] of [
    [[0.04, 0.52, 0.64, 0.84, 0.96], 0.53, 0.55],
    [[0.04, 0.4, 0.46, 0.59, 0.65, 0.8, 0.85, 0.91, 0.96], 0.27, 0.29],
  ]) {
    for (let i = 0; i < xs.length - 1; i++) rectangle(page, xs[i], top, xs[i + 1], bottom);
  }
  ruledText(page, "이수학점합계", 0.046, 0.5345, 0.15, 0.011);
  ruledText(page, "이수학점합계", 0.046, 0.2745, 0.15, 0.011);
  ruledText(page, "7", 0.406, 0.2745, 0.025, 0.011);
  // Rendering instructions are separate from parser structure. Only real PDF
  // operators can become observed evidence; these arrays never mint a proof.
  page.publicTestRectStrokes = [];
  page.publicTestOverlays = [];
  if (kind === "wide-bbox-border") {
    for (const box of [
      [0.24, 0.485, 0.52, 0.53],
      [0.46, 0.27, 0.59, 0.29],
    ]) {
      const temporary = { structure: { rules: [] } };
      rectangle(temporary, ...box);
      const edges = new Set(temporary.structure.rules.map(edgeKey));
      page.structure.rules = page.structure.rules.filter((rule) => !edges.has(edgeKey(rule)));
      page.publicTestRectStrokes.push(box);
    }
  }
  if (kind === "open-return-L" || kind === "multi-cell-Z") {
    const x0 = 0.24,
      x1 = kind === "multi-cell-Z" ? 0.64 : 0.52;
    const y0 = 0.485,
      y1 = 0.53;
    // Replace only the target outer edges. The multi-cell variant deliberately
    // keeps the x=.52 divider, so closedCells still recovers two minimal cells.
    // Native PDF paths, never this fixture's JS rules, provide reader evidence.
    page.structure.rules = page.structure.rules.filter(
      (rule) =>
        !(
          (rule.y0 === rule.y1 &&
            (rule.y0 === y0 || rule.y0 === y1) &&
            Math.min(rule.x0, rule.x1) >= x0 &&
            Math.max(rule.x0, rule.x1) <= x1) ||
          (rule.x0 === rule.x1 &&
            (rule.x0 === x0 || rule.x0 === x1) &&
            Math.min(rule.y0, rule.y1) >= y0 &&
            Math.max(rule.y0, rule.y1) <= y1)
        ),
    );
    page.publicTestBoundaryPaths = [
      [
        ["M", x0, y1],
        ["L", x1, y1],
        ["L", x1, y0],
        ["L", x0, y0],
        kind === "multi-cell-Z" ? ["Z", 0, 0] : ["L", x0, y1],
      ],
    ];
  }
  const overlays = {
    "body-marker": { box: [0.3, 0.495, 0.02, 0.01], color: 0 },
    "summary-marker": { box: [0.92, 0.275, 0.02, 0.01], color: 0 },
    "protected-cover": { box: [0.046, 0.63, 0.72, 0.011], color: 1 },
  };
  if (overlays[kind]) page.publicTestOverlays.push(overlays[kind]);
  if (kind === "body-stroke") {
    // A single open M/L path strictly inside the empty liberal subject cell.
    // It neither touches a boundary nor creates a new closed parser cell.
    // Existing variants receive no new rendering instruction or geometry.
    page.publicTestStrokeOverlays = [
      { x0: 0.3, y0: 0.5, x1: 0.32, y1: 0.5, width: 0.75, color: 0 },
    ];
  }
  const pathOverlays = {
    // Centerline is exactly an existing cell edge, but an 8pt stroke paints
    // four physical pixels into the body. A source edge alone is insufficient.
    "body-thick-border": {
      commands: [
        ["M", 0.24, 0.485],
        ["L", 0.52, 0.485],
      ],
      width: 8,
      color: 0,
    },
    // Both subpaths are emitted by ONE drawPath/stroke. Finding the first
    // genuine edge must not exempt the second, isolated internal segment.
    "body-mixed-path": {
      commands: [
        ["M", 0.24, 0.485],
        ["L", 0.52, 0.485],
        ["M", 0.38, 0.495],
        ["L", 0.38, 0.515],
      ],
      width: 0.75,
      color: 0,
    },
    // The table ends at .96. The final .02 extension has no structural owner,
    // even though the queried body's portion coincides with genuine edges.
    "body-extended-border": {
      commands: [
        ["M", 0.24, 0.485],
        ["L", 0.98, 0.485],
      ],
      width: 0.75,
      color: 0,
    },
  };
  if (pathOverlays[kind]) page.publicTestPathOverlays = [pathOverlays[kind]];
  return fixture;
}
