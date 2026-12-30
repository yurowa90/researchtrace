// Independent Opus P8 profile pretests. Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import { parseRecord } from "../lib/trace/record-extract/parse.ts";
import { buildDiagnostics } from "../lib/trace/record-extract/diagnostics.ts";
import { CANARIES, item, recordFixture } from "./fixtures/record-extract/corpus.mjs";
import { GOLDEN, MATH_TEXT } from "./fixtures/record-extract/golden.mjs";

const PROFILE = "TRACE-nais-2";
const blocked = (result) => result.issues.some((issue) => issue.severity === "blocking");
const run = (fixture) => parseRecord(fixture.pages, fixture.context);
const keys = (rows) => rows.map((row) => `${row.grade}|${row.semester}|${row.subject}`);
const PHOTO = { page: 1, x: 0.8, y: 65 / 1400, width: 0.1, height: 63 / 1400, kind: "image" };

function withImages(fixture, boxes, profile = PROFILE) {
  fixture.context.layoutVersion = profile;
  for (const box of boxes) {
    const page = fixture.pages[box.page - 1];
    page.hasImages = true;
    (page.images ??= []).push(box);
  }
  return fixture;
}

test("P8 registered photo is outside extracted regions and preserves all grades", () => {
  const result = run(withImages(recordFixture(2022), [PHOTO]));
  assert.equal(blocked(result), false);
  assert.deepEqual(keys(result.data.grades), keys(GOLDEN[2022].grades));
});

const imageRejects = {
  legacy: (fixture) => {
    fixture.pages[0].hasImages = true;
    fixture.context.layoutVersion = PROFILE;
    return fixture;
  },
  unregistered: (fixture) => withImages(fixture, [PHOTO], "TRACE-nais-1"),
  laterPage: (fixture) => withImages(fixture, [{ ...PHOTO, page: 2 }]),
  duplicate: (fixture) => withImages(fixture, [PHOTO, { ...PHOTO, x: 0.7, width: 0.05 }]),
  crossesHeading: (fixture) => withImages(fixture, [{ ...PHOTO, height: 80 / 1400 }]),
  overlapsText: (fixture) => withImages(fixture, [{ ...PHOTO, x: 0.28 }]),
  mask: (fixture) => withImages(fixture, [{ ...PHOTO, kind: "mask" }]),
  unresolved: (fixture) => withImages(fixture, [{ ...PHOTO, kind: "unresolved" }]),
  outsideGrid: (fixture) => withImages(fixture, [{ ...PHOTO, y: 118 / 1400, height: 15 / 1400 }]),
  margin: (fixture) => withImages(fixture, [{ ...PHOTO, y: 5 / 1400, height: 30 / 1400 }]),
  scan: (fixture) => withImages(fixture, [{ ...PHOTO, x: 0, y: 0, width: 1, height: 1 }]),
  badGeometry: (fixture) => withImages(fixture, [{ ...PHOTO, width: NaN }]),
};
for (const [name, change] of Object.entries(imageRejects)) {
  test(`P8 unsafe image remains blocked: ${name}`, () => {
    assert.equal(blocked(run(change(recordFixture(2022)))), true);
  });
}

const footer = (page, total) => [
  ["1반", 30],
  ["1번", 90],
  ["합성학생가", 150],
  [`${page}/${total}`, 880],
];
function withFooters(fixture, make = footer, y = 1360) {
  fixture.context.layoutVersion = PROFILE;
  for (const page of fixture.pages) {
    for (const [text, x] of make(page.page, fixture.pages.length)) {
      page.items.push(item(text, x, y, 50));
    }
  }
  return fixture;
}

test("P8 verified footer is discarded before narrative assembly and diagnostics", () => {
  const fixture = withFooters(recordFixture(2022));
  const result = run(fixture);
  assert.equal(blocked(result), false);
  assert.deepEqual(keys(result.data.grades), keys(GOLDEN[2022].grades));
  assert.equal(result.data.activities.find((row) => row.subject === "가상 수학").text, MATH_TEXT);
  const serialized = JSON.stringify({
    result,
    diagnostics: buildDiagnostics(fixture.pages, result),
  });
  for (const value of ["합성학생가", "1반", "1번"]) assert.equal(serialized.includes(value), false);
  for (const source of [
    ...result.data.grades,
    ...result.data.attendance,
    ...result.data.activities,
  ].flatMap((row) => row.sourceRef ?? [])) {
    assert.ok(source.bbox[1] + source.bbox[3] <= 0.95 + 1e-9);
  }
});

const footerRejects = {
  otherName: (page, total) =>
    footer(page, total).map(([text, x]) => [page === 2 && x === 150 ? "합성학생나" : text, x]),
  number: (page, total) => footer(page, total).map(([text, x]) => [x === 90 ? "2번" : text, x]),
  total: (page) => footer(page, 4),
  sequence: (page, total) => footer(page === 2 ? 3 : page, total),
  missing: (page, total) => (page === 3 ? [] : footer(page, total)),
  extra: (page, total) => [...footer(page, total), [CANARIES.address, 400]],
};
for (const [name, make] of Object.entries(footerRejects)) {
  test(`P8 footer mismatch blocks without echoing private tokens: ${name}`, () => {
    const result = run(withFooters(recordFixture(2022), make));
    assert.equal(blocked(result), true);
    assert.equal(JSON.stringify(result).includes("합성학생나"), false);
    assert.equal(JSON.stringify(result).includes(CANARIES.address), false);
  });
}

test("P8 unregistered footer does not loosen legacy policy", () => {
  const fixture = withFooters(recordFixture(2022));
  fixture.context.layoutVersion = "TRACE-nais-1";
  assert.equal(blocked(run(fixture)), true);
});

test("P8 footer-shaped identity inside the body is not silently deleted", () => {
  assert.equal(blocked(run(withFooters(recordFixture(2022), footer, 1300))), true);
});
