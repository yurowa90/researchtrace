// Public structure checks only; no Python/PDF generation or native registration proof.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { protectedPixelFixture } from "./fixtures/record-extract/protected-pixel-corpus.mjs";
import { markerObservationFixture } from "./fixtures/record-extract/marker-observation-corpus.mjs";
import {
  PRETEST_CASES,
  PRETEST_GEOMETRY,
  pretestFilename,
  markerHazardPretestFixture,
  remoteDiagonalFixture,
  verticalUnionFixture,
} from "./fixtures/record-extract/marker-hazard-pretest-corpus.mjs";
import {
  markerHazardGenerationPlan,
  requireNewDestinations,
  MARKER_HAZARD_RENDERER,
} from "../scripts/generate-marker-hazard-pretest-fixtures.mjs";
import { closedCells } from "../lib/trace/record-extract/ruled-layout.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const originalFiles = [
  "tests/fixtures/record-extract/protected-pixel-corpus.mjs",
  "tests/fixtures/record-extract/marker-observation-corpus.mjs",
  "scripts/generate-protected-pixel-fixtures.mjs",
  "scripts/generate-marker-observation-fixtures.mjs",
];
const edgeKey = ({ x0, y0, x1, y1 }) =>
  JSON.stringify(
    [
      [x0, y0],
      [x1, y1],
    ].sort((a, b) => a[0] - b[0] || a[1] - b[1]),
  );
const segmentKey = ([x0, y0, x1, y1]) => edgeKey({ x0, y0, x1, y1 });

// This test deliberately precedes the remaining fixture invocations.
test("baseline corpora and original files remain deeply unchanged before and after F2/F3", async () => {
  const protectedBase = protectedPixelFixture("base"),
    markerBase = markerObservationFixture("union-corners");
  const protectedBefore = structuredClone(protectedBase),
    markerBefore = structuredClone(markerBase);
  const filesBefore = await Promise.all(
    originalFiles.map(async (file) => hash(await readFile(resolve(root, file)))),
  );
  for (const kind of PRETEST_CASES) {
    const output = markerHazardPretestFixture(kind);
    output.pages[1].items[0].text = "가상 독립 복사 변경";
    output.pages[1].structure.rules.length = 0;
  }
  assert.deepEqual(protectedBase, protectedBefore);
  assert.deepEqual(markerBase, markerBefore);
  assert.deepEqual(protectedPixelFixture("base"), protectedBefore);
  assert.deepEqual(markerObservationFixture("union-corners"), markerBefore);
  assert.deepEqual(
    await Promise.all(originalFiles.map(async (file) => hash(await readFile(resolve(root, file))))),
    filesBefore,
  );
});

test("only two new case names and new filenames are admitted", () => {
  assert.deepEqual(PRETEST_CASES, ["remote-diagonal", "union-vertical"]);
  assert.deepEqual(PRETEST_CASES.map(pretestFilename), [
    "synthetic-marker-pretest-remote-diagonal.pdf",
    "synthetic-marker-pretest-union-vertical.pdf",
  ]);
  for (const value of [undefined, "", "cell-down", "union-corners", "../base"])
    for (const fn of [pretestFilename, markerHazardPretestFixture])
      assert.throws(() => fn(value), { message: "UNKNOWN_MARKER_HAZARD_PRETEST_CASE" });
});

test("F2 changes only a new one-segment drawing instruction and pretest metadata", () => {
  const value = remoteDiagonalFixture(),
    base = protectedPixelFixture("base");
  const { publicTestPathOverlays, publicPretest, ...remaining } = value.pages[1];
  assert.deepEqual(remaining, base.pages[1]);
  assert.deepEqual(value.context, base.context);
  assert.deepEqual(value.pages[0], base.pages[0]);
  assert.deepEqual(value.pages[2], base.pages[2]);
  assert.deepEqual(publicTestPathOverlays, [
    {
      commands: [
        ["M", 0.972, 0.4],
        ["L", 0.986, 0.42],
      ],
      width: 0.75,
      cap: 0,
      color: 0,
    },
  ]);
  assert.equal(publicPretest.expectedCurrent, "unsupported");
  assert.equal(publicPretest.expectedEventual, "unsupported");
  assert.equal(publicPretest.evidenceStatus, "unverified");
});

test("F2 literal source/device oracle places the whole stroke beyond all source text and rules", () => {
  const page = remoteDiagonalFixture().pages[1],
    oracle = PRETEST_GEOMETRY["remote-diagonal"];
  assert.deepEqual(oracle.p, [0.972, 0.4]);
  assert.deepEqual(oracle.q, [0.986, 0.42]);
  assert.deepEqual(oracle.pdfPoints, [
    [729, 630],
    [739.5, 609],
  ]);
  assert.deepEqual(oracle.devicePoints, [
    [729, 420],
    [739.5, 441],
  ]);
  assert.deepEqual(oracle.capsuleBoundsDevice, [728.625, 419.625, 739.875, 441.375]);
  const rightmostText = Math.max(...page.items.map((item) => item.x + item.width));
  const rightmostRule = Math.max(...page.structure.rules.flatMap((edge) => [edge.x0, edge.x1]));
  assert.ok(rightmostText <= oracle.maximumBaseX);
  assert.ok(rightmostRule <= oracle.maximumBaseX);
  assert.ok(oracle.capsuleBoundsDevice[0] > 0.96 * 750);
  assert.ok(oracle.capsuleBoundsDevice[2] < 750);
  assert.equal(page.publicMarker, undefined);
  // Native support, actual operator count and base pixel difference remain prerequisites.
});

test("F3 preserves base text/context and declares registration-only scope", () => {
  const value = verticalUnionFixture(),
    base = markerObservationFixture("union-corners");
  assert.deepEqual(value.context, base.context);
  assert.deepEqual(value.pages[0], base.pages[0]);
  assert.deepEqual(value.pages[2], base.pages[2]);
  assert.deepEqual(value.pages[1].items, base.pages[1].items);
  assert.deepEqual(value.pages[1].structure.paints, base.pages[1].structure.paints);
  assert.deepEqual(value.pages[1].structure.hazards, base.pages[1].structure.hazards);
  const marker = value.pages[1].publicMarker;
  assert.equal(marker.evidenceStatus, "unverified");
  assert.equal(marker.expected, "current-code-predicts-register");
  assert.equal(marker.assertionScope, "source-native-registration-only");
  assert.equal(marker.fullRecordAcceptanceAsserted, false);
  assert.equal(value.pages[1].publicPretest.fullRecordAcceptanceAsserted, false);
});

test("F3 is exactly two vertically adjacent empty tiles with literal union-corner endpoints", () => {
  const page = verticalUnionFixture().pages[1],
    marker = page.publicMarker;
  const oracle = PRETEST_GEOMETRY["union-vertical"];
  assert.deepEqual(marker.tiles, [
    [0.52, 0.485, 0.64, 0.53],
    [0.52, 0.53, 0.64, 0.55],
  ]);
  assert.deepEqual(marker.tiles, oracle.tiles);
  assert.deepEqual(marker.p, [0.52, 0.485]);
  assert.deepEqual(marker.q, [0.64, 0.55]);
  assert.equal(marker.expectedTileCount, 2);
  assert.deepEqual([marker.width, marker.cap, marker.color], [0.525, 1, 0.07]);
  const [a, b] = marker.tiles;
  assert.equal(a[0], b[0]);
  assert.equal(a[2], b[2]);
  assert.equal(a[3], b[1]);
  assert.deepEqual(oracle.pdfPoints, [
    [390, 540.75],
    [480, 472.5],
  ]);
  assert.deepEqual(oracle.deviceTiles, [
    [390, 509.25, 480, 556.5],
    [390, 556.5, 480, 577.5],
  ]);
  for (const [l, t, r, bottom] of marker.tiles)
    assert.equal(
      page.items.some(
        (item) =>
          item.x < r && item.x + item.width > l && item.y < bottom && item.y + item.height > t,
      ),
      false,
    );
});

const overlap = (a, b) => {
  if (a.y0 === a.y1 && b.y0 === b.y1 && a.y0 === b.y0)
    return (
      Math.min(Math.max(a.x0, a.x1), Math.max(b.x0, b.x1)) >
      Math.max(Math.min(a.x0, a.x1), Math.min(b.x0, b.x1))
    );
  if (a.x0 === a.x1 && b.x0 === b.x1 && a.x0 === b.x0)
    return (
      Math.min(Math.max(a.y0, a.y1), Math.max(b.y0, b.y1)) >
      Math.max(Math.min(a.y0, a.y1), Math.min(b.y0, b.y1))
    );
  return false;
};

test("F3 has ten independent border segments with no duplicate or leftover collinear overpaint", () => {
  const page = verticalUnionFixture().pages[1],
    borders = page.publicMarker.borders;
  assert.equal(borders.length, 10);
  assert.deepEqual(
    borders.map(edgeKey).sort(),
    PRETEST_GEOMETRY["union-vertical"].borderSegments.map(segmentKey).sort(),
  );
  assert.equal(new Set(borders.map(edgeKey)).size, 10);
  for (let index = 0; index < borders.length; index++) {
    assert.equal(
      borders.slice(index + 1).some((edge) => overlap(borders[index], edge)),
      false,
    );
    assert.equal(
      page.structure.rules.some((edge) => overlap(borders[index], edge)),
      false,
    );
  }
});

test("F3 supplied rules recover the two declared empty cells and preserve the left upper neighbour", () => {
  const page = verticalUnionFixture().pages[1];
  // Product grid recovery is an additional source check, not the literal oracle
  // and not proof of source/native exact registration or of parser acceptance.
  const cells = closedCells(
    page.page,
    [...page.structure.rules, ...page.publicMarker.borders],
    page.items,
  );
  assert.ok(cells);
  const selected = cells.filter(
    (cell) => cell.x0 >= 0.52 && cell.x1 <= 0.64 && cell.y0 >= 0.485 && cell.y1 <= 0.55,
  );
  assert.deepEqual(
    selected.map((cell) => [cell.x0, cell.y0, cell.x1, cell.y1]),
    PRETEST_GEOMETRY["union-vertical"].tiles,
  );
  assert.ok(selected.every((cell) => cell.items.length === 0));
  assert.equal(
    cells.filter(
      (cell) => cell.x0 === 0.24 && cell.y0 === 0.485 && cell.x1 === 0.52 && cell.y1 === 0.53,
    ).length,
    1,
  );
});

test("literal oracle remains frozen and each F2/F3 call returns independent nested objects", () => {
  assert.ok(Object.isFrozen(PRETEST_GEOMETRY["union-vertical"].tiles[0]));
  for (const kind of PRETEST_CASES) {
    const first = markerHazardPretestFixture(kind),
      second = markerHazardPretestFixture(kind);
    assert.notEqual(first.pages[1], second.pages[1]);
    first.pages[1].items.length = 0;
    assert.ok(second.pages[1].items.length > 0);
  }
});

test("pure generator plan admits explicit absolute inputs and only new PDF destinations", () => {
  const plan = markerHazardGenerationPlan({
    python: "/explicit/python",
    font: "/explicit/font.ttf",
    directory: "/explicit/output",
  });
  assert.deepEqual(
    plan.payload.variants.map((value) => value.destination),
    [
      "/explicit/output/synthetic-marker-pretest-remote-diagonal.pdf",
      "/explicit/output/synthetic-marker-pretest-union-vertical.pdf",
    ],
  );
  assert.equal(plan.payload.font, "/explicit/font.ttf");
  for (const patch of [
    { python: undefined },
    { font: "font.ttf" },
    { directory: "relative" },
    { kinds: [] },
    { kinds: ["remote-diagonal", "remote-diagonal"] },
    { kinds: ["union-corners"] },
  ])
    assert.throws(() =>
      markerHazardGenerationPlan({
        python: "/explicit/python",
        font: "/explicit/font.ttf",
        directory: "/explicit/output",
        ...patch,
      }),
    );
});

test("generator preflight refuses any existing destination and preserves filesystem errors", async () => {
  const variants = [{ destination: "/public/f2.pdf" }, { destination: "/public/f3.pdf" }],
    checked = [];
  const absent = () => {
    throw Object.assign(new Error("synthetic missing"), { code: "ENOENT" });
  };
  await requireNewDestinations(variants, async (name) => {
    checked.push(name);
    return absent();
  });
  assert.deepEqual(
    checked,
    variants.map((v) => v.destination),
  );
  await assert.rejects(
    requireNewDestinations(variants, async () => ({ isFile: () => true })),
    { message: "REFUSE_EXISTING_PUBLIC_FIXTURE" },
  );
  const sentinel = Object.assign(new Error("synthetic access"), { code: "EACCES" });
  await assert.rejects(
    requireNewDestinations(variants, async () => {
      throw sentinel;
    }),
    (error) => error === sentinel,
  );
  assert.ok(MARKER_HAZARD_RENDERER.includes("with open(destination,'xb')"));
  assert.ok(MARKER_HAZARD_RENDERER.includes("EXACT_SINGLE_SEGMENT_REQUIRED"));
});
