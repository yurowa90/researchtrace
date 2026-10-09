// TEST ONLY. Official parser-r1 review regressions; no real record or PDF is read.
import test from "node:test";
import assert from "node:assert/strict";
import { parseRecord } from "../lib/trace/record-extract/parse.ts";
import { item, recordFixture, replaceText } from "./fixtures/record-extract/corpus.mjs";
import { MATH_TEXT, INDIVIDUAL_TEXT } from "./fixtures/record-extract/golden.mjs";

const parse = (fixture) => parseRecord(fixture.pages, fixture.context);
const blocking = (result) => result.issues.some((issue) => issue.severity === "blocking");
const compact = (text) => text.normalize("NFC").replace(/\s/gu, "");
const mainX = [30, 90, 165, 325, 390, 530, 585, 735, 800, 875];
const mainW = [40, 60, 150, 55, 130, 50, 140, 60, 65, 90];
function mainTable(page, y, subject = "가상 수학") {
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
  ].forEach((text, index) => page.items.push(item(text, mainX[index], y, mainW[index])));
  [
    "1",
    "수학",
    subject,
    "4",
    "90/70",
    "A",
    "A(10) B(20) C(40) D(20) E(10)",
    "2",
    "100",
    "",
  ].forEach((text, index) => {
    if (text) page.items.push(item(text, mainX[index], y + 40, mainW[index]));
  });
  page.items.push(item("이수학점 합계 4", 30, y + 80, 920));
}
const secondSubjectText = "이학년 가상 심화 자료의 변인을 비교함.";
const secondIndividualText = "이학년 가상 기록의 근거를 대조함.";
function twoYearFixture(priorRegion) {
  const f = recordFixture(2022),
    page = f.pages[2];
  if (priorRegion === "subject")
    page.items = page.items.filter((cell) => cell.y < 230 / 1400 || cell.y >= 380 / 1400);
  // This is a conditional registered-format ordering probe, not evidence of a
  // real NEIS print: year-1 narrative -> [2학년] -> the corpus's registered main header.
  for (const cell of page.items) if (cell.y >= 380 / 1400) cell.y += 450 / 1400;
  page.items.push(item("[2학년]", 30, 340, 920));
  mainTable(page, 370);
  page.items.push(
    item("과 목 / 세부능력 및 특기사항", 30, 500, 920),
    item("(1학기) 가상 수학: " + secondSubjectText, 30, 540, 920),
    item("개인별 세부능력 및 특기사항", 30, 600, 920),
    item("[2학년]", 30, 630, 920),
    item(secondIndividualText, 30, 660, 920),
  );
  return f;
}

for (const priorRegion of ["subject", "individual"]) {
  test(`Opus parser r1: conditional monotonic registered year-2 table after ${priorRegion} roundtrips`, () => {
    const result = parse(twoYearFixture(priorRegion));
    assert.equal(
      blocking(result),
      false,
      "Registered headers following an explicit forward year marker must be supported",
    );
    const rows = result.data.grades.filter((row) => row.grade === 2);
    assert.equal(rows.length, 1);
    assert.deepEqual(
      Object.fromEntries(
        [
          "grade",
          "semester",
          "subject",
          "credits",
          "rawScore",
          "subjectMean",
          "rank",
          "enrollmentCount",
        ].map((key) => [key, rows[0][key]]),
      ),
      {
        grade: 2,
        semester: 1,
        subject: "가상 수학",
        credits: 4,
        rawScore: 90,
        subjectMean: 70,
        rank: 2,
        enrollmentCount: 100,
      },
    );
    assert.equal(result.data.grades.filter((row) => row.grade === 1).length, 4);
    const subject = result.data.activities.find((row) => row.grade === 2 && row.kind === "subject");
    assert.ok(subject);
    assert.equal(subject.subject, "가상 수학");
    assert.equal(subject.semester, 1);
    assert.equal(subject.text, secondSubjectText);
    assert.equal(
      result.data.activities.find((row) => row.grade === 2 && row.kind === "individual").text,
      secondIndividualText,
    );
    assert.equal(
      result.data.activities.find((row) => row.grade === 1 && row.subject === "가상 수학").text,
      MATH_TEXT,
    );
    for (const row of [rows[0], subject])
      assert.deepEqual([...new Set(row.sourceRef.map((source) => source.page))], [3]);
  });
}

for (const transition of ["backwards", "same-year", "no-marker"]) {
  test(`Opus parser r1: ambiguous ${transition} table transition is blocked rather than appended`, () => {
    const f = recordFixture(2022);
    if (transition === "backwards") replaceText(f, "[1학년]", "[2학년]");
    assert.equal(
      blocking(parse(f)),
      false,
      "Control must have no unrelated earlier blocking issue",
    );
    const page = f.pages[2];
    for (const cell of page.items) if (cell.y >= 380 / 1400) cell.y += 450 / 1400;
    if (transition !== "no-marker") page.items.push(item("[1학년]", 30, 340, 920));
    mainTable(page, 370, "가상 전환 과목");
    const result = parse(f);
    assert.ok(blocking(result));
    assert.equal(
      result.data.activities.some(
        (row) => row.text.includes("원점수/과목평균") || row.text.includes("가상 전환 과목"),
      ),
      false,
    );
    assert.equal(
      result.data.grades.some((row) => row.subject === "가상 전환 과목"),
      false,
    );
  });
}

function individualContinuation() {
  const f = recordFixture(2022),
    third = f.pages[2];
  const tail = third.items.filter((cell) => cell.y >= 380 / 1400);
  third.items = third.items.filter((cell) => cell.y < 380 / 1400);
  f.pages.push({
    ...structuredClone(third),
    page: 4,
    items: [item("추가 가상 기록의 근거를 검토함.", 30, 90, 920), ...tail],
  });
  return f;
}
for (const kind of ["subject", "individual"]) {
  test(`Opus parser r1: own ${kind} header at a continuation page start stays out of narrative`, () => {
    const f = kind === "subject" ? recordFixture(2022) : individualContinuation();
    assert.equal(blocking(parse(f)), false);
    const page = f.pages[kind === "subject" ? 2 : 3];
    const header =
      kind === "subject" ? "과 목 / 세부능력 및 특기사항" : "개인별 세부능력 및 특기사항";
    page.items.push(item(header, 30, 60, 920));
    const result = parse(f);
    assert.equal(
      blocking(result),
      false,
      "A registered repeated own header at page start is a supported continuation",
    );
    const row = result.data.activities.find((row) =>
      kind === "subject" ? row.subject === "가상 수학" : row.kind === "individual",
    );
    assert.equal(
      row.text,
      kind === "subject" ? MATH_TEXT : INDIVIDUAL_TEXT + "\n추가 가상 기록의 근거를 검토함.",
    );
    assert.deepEqual(
      [...new Set(row.sourceRef.map((source) => source.page))],
      kind === "subject" ? [2, 3] : [3, 4],
    );
  });
  test(`Opus parser r1: own ${kind} header inside a page is not silently appended`, () => {
    const f = recordFixture(2022);
    assert.equal(blocking(parse(f)), false);
    const header =
      kind === "subject" ? "과 목 / 세부능력 및 특기사항" : "개인별 세부능력 및 특기사항";
    f.pages[2].items.push(item(header, 30, kind === "subject" ? 100 : 330, 920));
    const result = parse(f);
    assert.ok(
      blocking(result),
      "An own header outside a registered continuation boundary is ambiguous",
    );
    assert.equal(
      result.data.activities.some((row) => row.text.includes(header)),
      false,
    );
  });
}

for (const [name, text, location] of [
  ["running record title", "학교생활기록부Ⅱ", "subject-top"],
  ["dash page footer", "- 3 -", "subject-bottom"],
  ["fraction page footer", "3/5", "subject-bottom"],
  ["school and print date footer", "가상고등학교 2026.10.05 2/3", "subject-bottom"],
  ["individual school footer", "가상고등학교 2026.10.05 3/4", "individual-bottom"],
]) {
  test(`Opus parser r1: conditional page furniture ${name} is omitted or blocks saving`, () => {
    const f = recordFixture(2022);
    if (location === "individual-bottom") {
      const third = f.pages[2],
        tail = third.items.filter((cell) => cell.y >= 380 / 1400);
      third.items = third.items.filter((cell) => cell.y < 380 / 1400);
      f.pages.push({ ...structuredClone(third), page: 4, items: tail });
    }
    assert.equal(
      blocking(parse(f)),
      false,
      "Furniture-free control uses the existing registered corpus",
    );
    // Deliberately conditional furniture coordinates; no claim about real NEIS margins.
    const page = f.pages[location === "subject-bottom" ? 1 : 2];
    page.items.push(item(text, 30, location === "subject-top" ? 20 : 1370, 920));
    const result = parse(f);
    assert.ok(
      blocking(result) || result.data.activities.every((row) => !row.text.includes(text)),
      "Furniture must never be accepted as saveable narrative",
    );
    if (text.includes("가상고등학교"))
      assert.equal(
        JSON.stringify(result).includes("가상고등학교"),
        false,
        "School identity must not persist even in a rejected candidate",
      );
  });
}

// Achievement scale alone does not establish that score cells are inapplicable.
// The frozen registered corpus supplies P/P for 교양; its 과탐실 blank score is
// retained as missing unless a separate row rule has authoritative evidence.
for (const [subject, keys, expectedState] of [
  ["가상 교양", ["rawScore", "subjectMean", "stdDev", "enrollmentCount"], "not-applicable"],
  ["과학탐구실험", ["rawScore", "subjectMean", "stdDev"], "missing"],
]) {
  test(`Opus parser r1: 2015 main ${subject} score state is ${expectedState}`, () => {
    const result = parse(recordFixture(2015));
    assert.equal(blocking(result), false);
    const row = result.data.grades.find((row) => row.subject === subject);
    assert.ok(row);
    assert.equal(row.scale, "achievement");
    assert.equal(row.rank, null);
    assert.equal(row.valueStates.rank, "not-applicable");
    assert.deepEqual(
      Object.fromEntries(
        keys.map((key) => [key, { value: row[key], state: row.valueStates[key] }]),
      ),
      Object.fromEntries(keys.map((key) => [key, { value: null, state: expectedState }])),
    );
    if (subject === "과학탐구실험") {
      assert.equal(row.enrollmentCount, 100, "A real enrollment value remains present");
      assert.equal(row.valueStates.enrollmentCount, "value");
    }
    const numeric = result.data.grades.find((row) => row.subject === "가상 수학");
    assert.equal(numeric.rawScore, 90);
    assert.equal(numeric.valueStates.rawScore, "value");
    assert.equal(numeric.stdDev, 10.5);
    assert.equal(numeric.valueStates.stdDev, "value");
  });
}

test("Opus parser r1: short-name matches across ordinary word boundaries are safe and distinguishable", () => {
  const f = recordFixture(2022),
    name = "정현",
    prose = "과정 현상을 가상 자료와 비교함.";
  replaceText(f, f.context.expectedIdentity.name, name);
  f.context.expectedIdentity.name = name;
  replaceText(
    f,
    "(1학기) 가상 수학: 가설을 설정하고 자료를 비교함.",
    "(1학기) 가상 수학: " + prose,
  );
  const result = parse(f);
  assert.equal(result.identity, "matched");
  if (blocking(result))
    assert.ok(
      result.issues.some(
        (issue) =>
          issue.severity === "blocking" &&
          (issue.code !== "UNSUPPORTED_CONTENT" || issue.path !== "document"),
      ),
      "An accepted fail-closed name match needs a distinct sanitized code or path, not generic unsupported content",
    );
  else
    assert.ok(
      result.data.activities.some((row) => row.text.includes(prose)),
      "If a word-boundary collision is supported, preserve the original prose",
    );
  assert.equal(
    result.issues.some((issue) => issue.path.includes(name)),
    false,
  );
});

for (const region of ["subject", "individual"]) {
  test(`Opus parser r1: ${region} text cannot retain an identity assembled across lines`, () => {
    const f = recordFixture(2022),
      name = f.context.expectedIdentity.name;
    if (region === "subject") {
      // Split across pages as well as lines, after a genuine subject start.
      replaceText(
        f,
        "분석: 결과를 설명하고 새로운 질문을 제안함.",
        "자료를 비교한 " + name.slice(0, 2),
      );
      replaceText(f, "추가 실험에서 변인을 통제함.", name.slice(2) + "의 가상 관찰을 검토함.");
    } else {
      replaceText(f, INDIVIDUAL_TEXT, "가상 기록에서 " + name.slice(0, 2));
      f.pages[2].items.push(item(name.slice(2) + "의 관찰을 검토함.", 30, 330, 920));
    }
    const result = parse(f);
    assert.equal(
      result.data.activities.some((row) => compact(row.text).includes(compact(name))),
      false,
      "Forbidden identity must not remain in returned candidate text",
    );
    assert.ok(
      blocking(result),
      "Name safety must be checked on assembled narrative, not only individual lines",
    );
  });
}
