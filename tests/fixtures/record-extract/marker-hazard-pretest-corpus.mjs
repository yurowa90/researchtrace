// TEST ONLY. Drawing instructions and literal geometry oracles are not proof.
// F2 remains unsupported. F3 probes registration only, never whole-record acceptance.
import { protectedPixelFixture } from "./protected-pixel-corpus.mjs";
import { markerObservationFixture } from "./marker-observation-corpus.mjs";

export const PRETEST_CASES = Object.freeze(["remote-diagonal", "union-vertical"]);
const freeze = (value) => {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};

// Independently declared expectations, not derived from parser or fixture output.
// PDF points use a 750x1050 page and a bottom-left origin; device points use top-left.
export const PRETEST_GEOMETRY = freeze({
  page: 2,
  pdfSize: [750, 1050],
  "remote-diagonal": {
    p: [0.972, 0.4],
    q: [0.986, 0.42],
    width: 0.75,
    cap: 0,
    color: 0,
    pdfPoints: [
      [729, 630],
      [739.5, 609],
    ],
    devicePoints: [
      [729, 420],
      [739.5, 441],
    ],
    capsuleBoundsDevice: [728.625, 419.625, 739.875, 441.375],
    maximumBaseX: 0.96,
    expectedCurrent: "unsupported",
    expectedEventual: "unsupported",
    assertionScope: "remote-source-native-and-current-rejection",
  },
  "union-vertical": {
    p: [0.52, 0.485],
    q: [0.64, 0.55],
    width: 0.525,
    cap: 1,
    color: 0.07,
    tiles: [
      [0.52, 0.485, 0.64, 0.53],
      [0.52, 0.53, 0.64, 0.55],
    ],
    neighbouringTile: [0.24, 0.485, 0.52, 0.53],
    pdfPoints: [
      [390, 540.75],
      [480, 472.5],
    ],
    devicePoints: [
      [390, 509.25],
      [480, 577.5],
    ],
    deviceTiles: [
      [390, 509.25, 480, 556.5],
      [390, 556.5, 480, 577.5],
    ],
    borderSegments: [
      [0.24, 0.485, 0.52, 0.485],
      [0.52, 0.485, 0.52, 0.53],
      [0.52, 0.53, 0.24, 0.53],
      [0.24, 0.53, 0.24, 0.485],
      [0.52, 0.485, 0.64, 0.485],
      [0.64, 0.485, 0.64, 0.53],
      [0.64, 0.53, 0.52, 0.53],
      [0.64, 0.53, 0.64, 0.55],
      [0.64, 0.55, 0.52, 0.55],
      [0.52, 0.55, 0.52, 0.53],
    ],
    expectedTileCount: 2,
    expectedCurrent: "current-code-predicts-register",
    assertionScope: "source-native-registration-only",
    fullRecordAcceptanceAsserted: false,
  },
});

export function pretestFilename(kind) {
  if (!PRETEST_CASES.includes(kind)) throw new Error("UNKNOWN_MARKER_HAZARD_PRETEST_CASE");
  return `synthetic-marker-pretest-${kind}.pdf`;
}

function edges([l, t, r, b]) {
  return [
    { x0: l, y0: t, x1: r, y1: t },
    { x0: r, y0: t, x1: r, y1: b },
    { x0: r, y0: b, x1: l, y1: b },
    { x0: l, y0: b, x1: l, y1: t },
  ];
}
const edgeKey = (edge) =>
  JSON.stringify(
    [
      [edge.x0, edge.y0],
      [edge.x1, edge.y1],
    ].sort((a, b) => a[0] - b[0] || a[1] - b[1]),
  );

// Remove only collinear positive-length coverage supplied by a new border.
// Split long original rules to preserve their portions outside the replacement.
function subtractBorder(rule, border) {
  const horizontal = rule.y0 === rule.y1 && border.y0 === border.y1 && rule.y0 === border.y0;
  const vertical = rule.x0 === rule.x1 && border.x0 === border.x1 && rule.x0 === border.x0;
  if (!horizontal && !vertical) return [rule];
  const [a, b] = (horizontal ? [rule.x0, rule.x1] : [rule.y0, rule.y1]).sort((x, y) => x - y);
  const [c, d] = (horizontal ? [border.x0, border.x1] : [border.y0, border.y1]).sort(
    (x, y) => x - y,
  );
  if (Math.min(b, d) <= Math.max(a, c)) return [rule];
  const intervals = [];
  if (a < c) intervals.push([a, c]);
  if (d < b) intervals.push([d, b]);
  return intervals.map(([start, end]) =>
    horizontal
      ? { x0: start, y0: rule.y0, x1: end, y1: rule.y0 }
      : { x0: rule.x0, y0: start, x1: rule.x0, y1: end },
  );
}

export function remoteDiagonalFixture() {
  const fixture = protectedPixelFixture("base"),
    page = fixture.pages[1];
  page.publicTestPathOverlays = [
    {
      commands: [
        ["M", 0.972, 0.4],
        ["L", 0.986, 0.42],
      ],
      width: 0.75,
      cap: 0,
      color: 0,
    },
  ];
  page.publicPretest = {
    kind: "remote-diagonal",
    segment: [0.972, 0.4, 0.986, 0.42],
    expectedCurrent: "unsupported",
    expectedEventual: "unsupported",
    evidenceStatus: "unverified",
    assertionScope: "remote-source-native-and-current-rejection",
  };
  return fixture;
}

export function verticalUnionFixture() {
  const fixture = markerObservationFixture("union-corners"),
    page = fixture.pages[1];
  const tiles = [
    [0.52, 0.485, 0.64, 0.53],
    [0.52, 0.53, 0.64, 0.55],
  ];
  const unique = new Map();
  for (const tile of [[0.24, 0.485, 0.52, 0.53], ...tiles])
    for (const edge of edges(tile)) unique.set(edgeKey(edge), edge);
  const borders = [...unique.values()];
  for (const border of borders)
    page.structure.rules = page.structure.rules.flatMap((rule) => subtractBorder(rule, border));
  page.publicMarker = {
    ...page.publicMarker,
    kind: "union-vertical",
    p: [0.52, 0.485],
    q: [0.64, 0.55],
    tiles,
    borders,
    expectedTileCount: 2,
    expected: "current-code-predicts-register",
    evidenceStatus: "unverified",
    assertionScope: "source-native-registration-only",
    fullRecordAcceptanceAsserted: false,
  };
  page.publicPretest = {
    kind: "union-vertical",
    evidenceStatus: "unverified",
    assertionScope: "source-native-registration-only",
    fullRecordAcceptanceAsserted: false,
  };
  return fixture;
}

export function markerHazardPretestFixture(kind) {
  pretestFilename(kind);
  return kind === "remote-diagonal" ? remoteDiagonalFixture() : verticalUnionFixture();
}
