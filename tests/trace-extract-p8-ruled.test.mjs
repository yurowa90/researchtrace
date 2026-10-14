// P8 native ruled-layout pretests from independently authored synthetic cells.
import test from "node:test";
import assert from "node:assert/strict";
import { parseNativeRecord } from "../lib/trace/record-extract/neis-parser.ts";
import { ruledRecordFixture, ruledText } from "./fixtures/record-extract/ruled-corpus.mjs";
import { CANARIES } from "./fixtures/record-extract/corpus.mjs";

const run = (fixture) => parseNativeRecord(fixture.pages, fixture.context);
const blocking = (result) => result.issues.some((issue) => issue.severity === "blocking");

test("P8 ruled merged semester and multiline centered headers recover exact grades", () => {
  const result = run(ruledRecordFixture());
  assert.equal(blocking(result), false);
  assert.equal(result.identity, "matched");
  assert.deepEqual(
    result.data.grades.map((r) => [
      r.grade,
      r.semester,
      r.subject,
      r.credits,
      r.scale,
      r.rank,
      r.rawScore,
      r.subjectMean,
    ]),
    [
      [1, 1, "가상 수학", 4, "rank5", 2, 90, 70],
      [1, 1, "가상 과학", 3, "rank5", 3, 82, 74],
      [1, 1, "가상 체육", 2, "achievement", null, null, null],
      [1, 1, "가상 교양", 1, "achievement", null, null, null],
    ],
  );
});

test("P8 ruled attendance assigns all twelve reason cells and excludes private notes", () => {
  const result = run(ruledRecordFixture());
  assert.equal(blocking(result), false);
  assert.equal(result.data.attendance.length, 2);
  assert.deepEqual(result.data.attendance[0].byReason, {
    absence: { illness: 2, unexcused: 1, other: 0 },
    late: { illness: 1, unexcused: 0, other: 0 },
    early: { illness: 0, unexcused: 1, other: 0 },
    missed: { illness: 0, unexcused: 0, other: 2 },
  });
  assert.deepEqual(
    [
      result.data.attendance[0].late,
      result.data.attendance[0].early,
      result.data.attendance[0].missed,
    ],
    [1, 1, 2],
  );
  for (const canary of Object.values(CANARIES))
    assert.equal(JSON.stringify(result).includes(canary), false);
  assert.equal(JSON.stringify(result).includes("합성학생가"), false);
});

test("P8 ruled creative merged year preserves each activity and wrapped text", () => {
  const result = run(ruledRecordFixture());
  assert.equal(blocking(result), false);
  const rows = result.data.activities.filter((r) => r.kind === "creative");
  assert.deepEqual(
    rows.map((r) => [r.grade, r.hours]),
    [
      [1, 12],
      [1, 14],
      [2, 6],
    ],
  );
  assert.match(rows[0].text, /질문을 정리함.*자료를 비교함/su);
});

test("P8 ruled subject continuation preserves original page references and separates subjects", () => {
  const result = run(ruledRecordFixture());
  assert.equal(blocking(result), false);
  const math = result.data.activities.find(
    (r) => r.kind === "subject" && r.subject === "가상 수학",
  );
  const science = result.data.activities.find(
    (r) => r.kind === "subject" && r.subject === "가상 과학",
  );
  assert.match(math.text, /자료를 비교함.*결론: 결과를 설명함/su);
  assert.equal(math.text.includes("생태"), false);
  assert.match(science.text, /생태 자료를 비교함.*추가 탐구/su);
  assert.deepEqual([...new Set(science.sourceRef.map((r) => r.page))], [2, 3]);
  for (const ref of science.sourceRef) assert.ok(ref.bbox[1] + ref.bbox[3] < 0.92);
});

test("P8 native footer identity mismatch blocks without retaining the mismatching name", () => {
  const fixture = ruledRecordFixture();
  fixture.pages[1].items.find((i) => i.text === "합성학생가").text = "합성학생나";
  const result = run(fixture);
  assert.equal(blocking(result), true);
  assert.equal(JSON.stringify(result).includes("합성학생나"), false);
});

test("P8 native attendance ASCII period remains an unresolved null with an explicit warning", () => {
  const fixture = ruledRecordFixture();
  fixture.pages[0].items.find(
    (i) => i.text === "2" && i.x > 0.18 && i.x < 0.225 && i.y > 0.4 && i.y < 0.435,
  ).text = ".";
  const result = run(fixture);
  assert.equal(blocking(result), false);
  assert.equal(result.data.attendance[0].byReason.absence.illness, null);
  assert.equal(result.data.attendance[0].illness, null);
  assert.equal(result.data.attendance[0].rawValues.illness, ".");
  assert.notEqual(result.data.attendance[0].valueStates.illness, "value");
  assert.ok(
    result.issues.some((i) => i.code === "ATTENDANCE_INCOMPLETE" && i.severity === "warning"),
  );
});

test("P8 native photo can only occupy the verified enrollment preamble", () => {
  const fixture = ruledRecordFixture();
  fixture.pages[0].hasImages = true;
  fixture.pages[0].structure.images = [
    { page: 1, x: 0.8, y: 0.085, width: 0.13, height: 0.1, kind: "image" },
  ];
  assert.equal(blocking(run(fixture)), false);
  fixture.pages[0].structure.images[0].y = 0.4;
  assert.equal(blocking(run(fixture)), true);
});

test("P8 native obscuring paint or hidden text in an allowed narrative blocks extraction", () => {
  for (const kind of ["overlay", "hidden"]) {
    const fixture = ruledRecordFixture();
    const structure = fixture.pages[1].structure;
    structure.textPaints = [
      { bbox: [0.046, 0.63, 0.72, 0.011], order: 10, visible: kind !== "hidden" },
    ];
    if (kind === "overlay") structure.paints = [{ bbox: [0.046, 0.63, 0.72, 0.011], order: 20 }];
    else structure.hazards = [{ bbox: [0.046, 0.63, 0.72, 0.011], reason: "hidden_text" }];
    assert.equal(blocking(run(fixture)), true);
  }
});

test("P8 native missing semester boundary cannot inherit a previous semester", () => {
  const fixture = ruledRecordFixture();
  fixture.pages[1].structure.rules = fixture.pages[1].structure.rules.filter(
    (r) =>
      !(
        r.y0 === 0.16 &&
        r.y1 === 0.16 &&
        Math.min(r.x0, r.x1) === 0.04 &&
        Math.max(r.x0, r.x1) === 0.1
      ),
  );
  assert.equal(blocking(run(fixture)), true);
});

test("P8 native unregistered layout and arbitrary margin text remain blocked", () => {
  const fixture = ruledRecordFixture();
  fixture.context.layoutVersion = "unregistered";
  assert.equal(blocking(run(fixture)), true);
  const other = ruledRecordFixture();
  ruledText(other.pages[0], CANARIES.address, 0.1, 0.975, 0.3, 0.008);
  assert.equal(blocking(run(other)), true);
});

test("P8 registered footer joins fragmented date and page-counter slots", () => {
  const fixture = ruledRecordFixture();
  for (const page of fixture.pages) {
    page.items = page.items.filter(
      (i) => i.text !== "2026년 1월 1일" && i.text !== `${page.page} / ${fixture.pages.length}`,
    );
    ruledText(page, "2026년", 0.3, 0.933, 0.055);
    ruledText(page, "1월", 0.38, 0.933, 0.026);
    ruledText(page, "1일", 0.42, 0.933, 0.026);
    ruledText(page, String(page.page), 0.5, 0.933, 0.01);
    ruledText(page, "/", 0.514, 0.933, 0.007);
    ruledText(page, String(fixture.pages.length), 0.525, 0.933, 0.018);
  }
  const result = run(fixture);
  assert.equal(blocking(result), false);
  assert.equal(result.identity, "matched");
  assert.equal(result.data.grades.length, 4);
  assert.equal(JSON.stringify(result).includes("2026년"), false);
});

test("P8 enrollment corner cell accepts only the registered category/year header", () => {
  const fixture = ruledRecordFixture();
  const header = fixture.pages[0].items.find((i) => i.text === "학년" && i.y < 0.12);
  header.text = "구분 학년";
  const result = run(fixture);
  assert.equal(blocking(result), false);
  assert.equal(result.identity, "matched");
});

test("P8 student-information row verifies inline name without retaining private siblings", () => {
  const fixture = ruledRecordFixture(),
    page = fixture.pages[0];
  page.structure.rules = page.structure.rules.filter(
    (r) =>
      !(
        r.x0 === r.x1 &&
        [0.45, 0.55].includes(r.x0) &&
        Math.min(r.y0, r.y1) >= 0.235 &&
        Math.max(r.y0, r.y1) <= 0.275
      ),
  );
  const label = page.items.find((i) => i.text === "성명" && i.y < 0.3);
  label.text = "학생정보";
  label.width = 0.09;
  const name = page.items.find(
    (i) => i.text === fixture.context.expectedIdentity.name && i.y < 0.3,
  );
  name.x = 0.23;
  name.width = 0.15;
  const sex = page.items.find((i) => i.text === "성별");
  sex.x = 0.4;
  sex.width = 0.06;
  const privateValue = page.items.find((i) => i.text === CANARIES.identifier);
  privateValue.x = 0.5;
  privateValue.width = 0.2;
  ruledText(page, "성명 :", 0.16, name.y, 0.06);
  const result = run(fixture);
  assert.equal(blocking(result), false);
  assert.equal(result.identity, "matched");
  assert.equal(JSON.stringify(result).includes(CANARIES.identifier), false);
  assert.equal(JSON.stringify(result).includes(fixture.context.expectedIdentity.name), false);
});

test("P8 creative headers validate a merged parent row above leaf columns", () => {
  const fixture = ruledRecordFixture(),
    p = fixture.pages[0];
  p.structure.rules = p.structure.rules.filter(
    (r) => !(Math.min(r.y0, r.y1) >= 0.625 && Math.max(r.y0, r.y1) <= 0.66),
  );
  const rect = (x0, y0, x1, y1) =>
    p.structure.rules.push(
      { x0, y0, x1, y1: y0 },
      { x0: x1, y0, x1, y1 },
      { x0, y0: y1, x1, y1 },
      { x0, y0, x1: x0, y1 },
    );
  rect(0.04, 0.625, 0.11, 0.66);
  rect(0.11, 0.625, 0.96, 0.6425);
  [
    [0.11, 0.29],
    [0.29, 0.35],
    [0.35, 0.96],
  ].forEach(([x0, x1]) => rect(x0, 0.6425, x1, 0.66));
  for (const i of p.items.filter(
    (i) => i.y > 0.625 && i.y < 0.66 && ["영역", "시간", "특기사항"].includes(i.text),
  )) {
    i.y = 0.646;
    i.height = 0.01;
  }
  ruledText(p, "창의적 체험활동상황", 0.4, 0.628, 0.25, 0.01);
  const result = run(fixture);
  assert.equal(blocking(result), false);
  assert.equal(result.data.activities.filter((a) => a.kind === "creative").length, 3);
});
