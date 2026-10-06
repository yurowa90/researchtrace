// TEST ONLY. Behavioural regressions proposed by official Opus review, before fixes.
import test from "node:test";
import assert from "node:assert/strict";
import { parseRecord } from "../lib/trace/record-extract/parse.ts";
import { recordFixture, item } from "./fixtures/record-extract/corpus.mjs";
const blocked = (r) => r.issues.some((i) => i.severity === "blocking");
const compact = (text) => text.normalize("NFC").replace(/[\s·ㆍ‧･]/gu, "");

for (const prose of [
  "4.19 혁명 자료를 비교함.",
  "3.1운동 자료를 비교함.",
  "1.5배 변화한 결과를 설명함.",
]) {
  test(`Opus parser: numbered prose cannot silently discard following records: ${prose}`, () => {
    const f = recordFixture(2022);
    f.pages[2].items.push(item(prose, 30, 100, 920));
    const r = parseRecord(f.pages, f.context);
    assert.equal(
      r.issues.some((i) => i.code === "MULTI_STUDENT"),
      false,
    );
    assert.ok(
      blocked(r) ||
        (r.data.activities.some((a) => a.subject === "가상 과학") &&
          r.data.activities.some((a) => a.kind === "individual")),
    );
  });
}

test("Opus parser: separated identity glyphs cannot enter continued narrative", () => {
  const f = recordFixture(2022);
  [...f.context.expectedIdentity.name].forEach((glyph, index) =>
    f.pages[2].items.push(item(glyph, 30 + index * 30, 35, 20)),
  );
  const r = parseRecord(f.pages, f.context);
  assert.ok(blocked(r));
  assert.equal(
    compact(JSON.stringify(r)).includes(compact(f.context.expectedIdentity.name)),
    false,
  );
});

test("Opus parser: a later grade table must not become individual narrative", () => {
  const f = recordFixture(2022);
  f.pages[2].items.push(item("[2학년]", 30, 320, 920));
  const positions = [30, 90, 165, 325, 390, 530, 585, 735, 800, 875];
  [
    "학기",
    "교과",
    "과목",
    "학점",
    "원점수/과목평균",
    "성취도",
    "성취도별 분포비율",
    "석차등급",
    "수강자수",
    "비고",
  ].forEach((v, i) => f.pages[2].items.push(item(v, positions[i], 335, 40)));
  ["1", "수학", "가상 수학", "4", "90/70", "A", "A(100)", "2", "100"].forEach((v, i) =>
    f.pages[2].items.push(item(v, positions[i], 360, 40)),
  );
  const r = parseRecord(f.pages, f.context);
  assert.ok(blocked(r) || r.data.grades.some((g) => g.grade === 2));
  assert.equal(
    r.data.activities.some((a) => a.kind === "individual" && a.text.includes("원점수/과목평균")),
    false,
  );
});

for (const curriculum of [2015, 2022]) {
  test(`Opus parser: absent numeric columns are not applicable in ${curriculum}`, () => {
    const f = recordFixture(curriculum),
      r = parseRecord(f.pages, f.context);
    const sports = r.data.grades.find((g) => g.subject === "가상 체육");
    assert.ok(sports);
    for (const key of ["rawScore", "subjectMean", "stdDev", "enrollmentCount"]) {
      assert.equal(sports[key], null);
      assert.equal(sports.valueStates[key], "not-applicable", key);
    }
    if (curriculum === 2022)
      assert.equal(
        r.data.grades.find((g) => g.subject === "가상 수학").valueStates.stdDev,
        "not-applicable",
      );
  });
}

test("Opus parser: mixed raster and selectable text cannot silently produce a partial extraction", () => {
  const f = recordFixture(2022);
  f.pages[1].hasImages = true;
  // The main table and its linked narrative are rasterized; selectable rows
  // in other tables remain, so row-count and missing-subject checks cannot help.
  f.pages[1].items = f.pages[1].items.filter(
    (i) => i.y <= 130 / 1400 || (i.y >= 350 / 1400 && i.y < 700 / 1400),
  );
  f.pages[2].items = f.pages[2].items.filter((i) => i.y > 140 / 1400 || i.y === 15 / 1400);
  const r = parseRecord(f.pages, f.context);
  assert.ok(blocked(r));
});

test("Opus parser: fixture-looking prose is never a production bypass", () => {
  const f = recordFixture(2022);
  f.pages[2].items.push(
    item("TEST ONLY", 30, 100, 100),
    item("가상 관찰 결과를 비교함.", 180, 100, 600),
  );
  const r = parseRecord(f.pages, f.context);
  assert.ok(
    blocked(r) || r.data.activities.some((a) => a.text.includes("가상 관찰 결과를 비교함.")),
  );
});
