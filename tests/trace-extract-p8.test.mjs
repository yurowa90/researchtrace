// Opus 5.5 independent pretest proposal; all examples are synthetic.
import test from "node:test";
import assert from "node:assert/strict";
import { parseRecord } from "../lib/trace/record-extract/parse.ts";
import { item, recordFixture, removeText, replaceText } from "./fixtures/record-extract/corpus.mjs";
import { GOLDEN, MATH_TEXT, SCIENCE_TEXT } from "./fixtures/record-extract/golden.mjs";

const run = (fixture) => parseRecord(fixture.pages, fixture.context);
const blocking = (result) => result.issues.filter((issue) => issue.severity === "blocking");
const gradeKey = (row) => `${row.grade}|${row.semester}|${row.subject}`;

function splitHeading(fixture, runs) {
  removeText(fixture, "7. 교과학습발달상황");
  let x = 30;
  for (const text of runs) {
    const width = 12 * [...text].length;
    fixture.pages[1].items.push(item(text, x, 45, width));
    x += width + 8;
  }
  return fixture;
}

for (const curriculum of [2015, 2022]) {
  test(`P8 three-run registered heading preserves every golden grade (${curriculum})`, () => {
    const result = run(splitHeading(recordFixture(curriculum), ["7.", "교과학습", "발달상황"]));
    assert.deepEqual(blocking(result), []);
    assert.deepEqual(result.data.grades.map(gradeKey), GOLDEN[curriculum].grades.map(gradeKey));
  });
}

test("P8 unknown split section title is not silently skipped", () => {
  const result = run(splitHeading(recordFixture(2022), ["7.", "교과학습", "가상상황"]));
  assert.ok(
    blocking(result).some(
      (issue) => issue.code === "SECTION_NOT_FOUND" && issue.path === "sections/7",
    ),
  );
});

test("P8 missing grade section heading is a blocking omission", () => {
  assert.ok(blocking(run(removeText(recordFixture(2022), "7. 교과학습발달상황"))).length > 0);
});

test("P8 duplicate numbered section cannot reset the document silently", () => {
  const fixture = recordFixture(2022);
  fixture.pages[2].items.push(item("2. 출결상황", 30, 620, 920));
  assert.ok(blocking(run(fixture)).length > 0);
});

test("P8 numeric prose in a behavior cell is not a section heading", () => {
  const fixture = recordFixture(2022);
  fixture.pages[2].items.push(
    item("3.", 150, 580, 20),
    item("1운동의 의미를 조사함.", 180, 580, 300),
  );
  const result = run(fixture);
  assert.deepEqual(blocking(result), []);
  assert.ok(result.data.activities.find((row) => row.kind === "behavior").text.includes("1운동"));
});

test("P8 attendance continuation without page headers never loses a row silently", () => {
  const fixture = recordFixture(2022);
  const xs = [30, 90, 170, 230, 290, 350, 410, 470, 530, 590, 650, 710, 770, 830];
  ["2", "190", ...Array(12).fill("0")].forEach((text, n) =>
    fixture.pages[0].items.push(item(text, xs[n], 380, 45)),
  );
  const first = fixture.pages[0];
  const moved = first.items
    .filter((value) => value.y >= 370 / 1400)
    .map((value) => ({ ...value, y: value.y - 330 / 1400 }));
  first.items = first.items.filter((value) => value.y < 370 / 1400);
  fixture.pages.splice(1, 0, { ...first, items: moved });
  fixture.pages.forEach((page, index) => (page.page = index + 1));
  const result = run(fixture);
  assert.ok(result.data.attendance.length === 2 || blocking(result).length > 0);
});

for (const colon of ["\uFF1A", "\u2236", "\uFE55"]) {
  test(`P8 alternate colon U+${colon.codePointAt(0).toString(16)} cannot merge subject narratives`, () => {
    const fixture = replaceText(
      recordFixture(2022),
      "가상 과학: 가상 생태 자료의 변화를 관찰함.",
      `가상 과학${colon} 가상 생태 자료의 변화를 관찰함.`,
    );
    const result = run(fixture);
    const math = result.data.activities.find(
      (row) => row.kind === "subject" && row.subject === "가상 수학",
    );
    const science = result.data.activities.find(
      (row) => row.kind === "subject" && row.subject === "가상 과학",
    );
    assert.ok(!math?.text.includes("생태"));
    assert.ok(blocking(result).length > 0 || science?.text === SCIENCE_TEXT);
  });
}

test("P8 unchanged subject continuation preserves exact text and page provenance", () => {
  const result = run(recordFixture(2022));
  const math = result.data.activities.find(
    (row) => row.kind === "subject" && row.subject === "가상 수학",
  );
  assert.equal(math.text, MATH_TEXT);
  assert.deepEqual(
    math.sourceRef.map((source) => source.page),
    [2, 3],
  );
  [30 / 1000, 750 / 1400, 920 / 1000, 46 / 1400].forEach((value, index) =>
    assert.ok(Math.abs(math.sourceRef[0].bbox[index] - value) < 1e-9),
  );
  [30 / 1000, 75 / 1400, 920 / 1000, 16 / 1400].forEach((value, index) =>
    assert.ok(Math.abs(math.sourceRef[1].bbox[index] - value) < 1e-9),
  );
});
