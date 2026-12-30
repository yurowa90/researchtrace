// TEST ONLY: public synthetic ruled cells; no observed proof or real student data.
// Contract A draft for independent Opus comparison before product implementation.
import test from "node:test";
import assert from "node:assert/strict";
import { parseRecord } from "../lib/trace/record-extract/parse.ts";
import { reviewDataSchema } from "../lib/trace/record-extract/schemas.ts";
import { ruledRecordFixture, ruledText } from "./fixtures/record-extract/ruled-corpus.mjs";

const FIRST = "가상 수학",
  SECOND = "가상 과학";
const JOINT = `${FIRST}·${SECOND}`;
const BODY = "공동 가상 자료를 비교함.";
const NEXT = "두 설명의 적용 범위를 확인함.";
const LAST = "추가 측정으로 결론을 보완함.";
const blocked = (result) => result.issues.some((issue) => issue.severity === "blocking");
const subjects = (result) => result.data.activities.filter((row) => row.kind === "subject");
const withoutIds = (rows) =>
  rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => key !== "id")));
function run(f) {
  const before = JSON.stringify(f);
  const result = parseRecord(f.pages, f.context);
  assert.equal(JSON.stringify(f), before, "parser must not mutate the fixture");
  return result;
}
function one(page, predicate) {
  const values = page.items.filter(predicate);
  assert.equal(values.length, 1, "synthetic fixture selector must be unambiguous");
  return values[0];
}
function base({ commonGroup = true, names = [FIRST, SECOND], secondSemester = 1 } = {}) {
  const f = ruledRecordFixture(),
    p = f.pages[1];
  if (commonGroup) one(p, (i) => i.text === "과학" && i.x < 0.19 && i.y < 0.27).text = "수학";
  for (const [old, replacement] of [
    [FIRST, names[0]],
    [SECOND, names[1]],
  ]) {
    for (const page of f.pages)
      for (const item of page.items) item.text = item.text.replace(old, replacement);
  }
  if (secondSemester === 2) {
    // Split only the synthetic shared semester cell; all course values stay put.
    const semester = one(p, (i) => i.text === "1" && i.x < 0.1 && i.y > 0.16 && i.y < 0.27);
    semester.y = 0.18;
    p.structure.rules.push({ x0: 0.04, y0: 0.215, x1: 0.1, y1: 0.215 });
    ruledText(p, "2", 0.06, 0.235, 0.01);
  }
  return f;
}
function setNarrative(f, lines, { continuation = [], grade = 1 } = {}) {
  const p = f.pages[1],
    next = f.pages[2];
  p.items = p.items.filter((i) => !(i.y >= 0.605 && i.y < 0.88));
  next.items = next.items.filter((i) => !(i.y >= 0.085 && i.y < 0.18));
  if (grade !== 1) ruledText(p, `[${grade}학년]`, 0.046, 0.55, 0.12);
  lines.forEach((text, i) => ruledText(p, text, 0.046, 0.63 + i * 0.03, 0.86));
  continuation.forEach((text, i) => ruledText(next, text, 0.046, 0.11 + i * 0.025, 0.86));
}
function baselineFor(f) {
  const result = run(f);
  assert.equal(blocked(result), false, "control must parse before changing the narrative title");
  assert.equal(result.data.grades.length, 4);
  assert.equal(
    result.data.grades.reduce((sum, row) => sum + row.credits, 0),
    10,
  );
  return result;
}
function assertCourses(result, baseline) {
  assert.deepEqual(result.data.grades, baseline.data.grades, "course rows must remain unchanged");
  assert.equal(
    result.data.grades.reduce((sum, row) => sum + row.credits, 0),
    10,
  );
  assert.deepEqual(result.data.attendance, baseline.data.attendance);
}
function assertJoint(f, baseline, title, semester, paragraphs, pages = [2]) {
  const result = run(f);
  assert.equal(blocked(result), false);
  assertCourses(result, baseline);
  const rows = subjects(result);
  assert.equal(rows.length, 1, "one joint heading must produce one body and one ID");
  const row = rows[0];
  assert.equal(row.subject, title, "preserve the complete heading and its order");
  assert.equal(row.subjectGroup, "수학");
  assert.equal(row.grade, 1);
  assert.equal(row.semester, semester);
  assert.equal(row.credits, null, "never copy or sum course credits into a joint narrative");
  assert.equal(row.text, paragraphs.join("\n"));
  for (const text of paragraphs) assert.equal(row.text.split(text).length - 1, 1);
  assert.equal(
    new Set(result.data.activities.map((item) => item.id)).size,
    result.data.activities.length,
  );
  assert.deepEqual([...new Set(row.sourceRef.map((ref) => ref.page))], pages);
  assert.equal(Object.hasOwn(row, "subjects"), false);
  assert.deepEqual(
    withoutIds(result.data.activities.filter((item) => item.kind !== "subject")),
    withoutIds(baseline.data.activities.filter((item) => item.kind !== "subject")),
  );
  assert.equal(reviewDataSchema.safeParse(result.data).success, true);
}

for (const [label, title, prefix, lines, continuation, semester] of [
  ["no semester", JOINT, "", [BODY], [], null],
  ["explicit semester", JOINT, "(1학기) ", [BODY], [], 1],
  ["body continuation", JOINT, "", [BODY, NEXT], [], null],
  ["reversed subject order", `${SECOND}·${FIRST}`, "", [BODY], [], null],
  ["page continuation", JOINT, "", [BODY, NEXT], [LAST], null],
  ["explicit semester across pages", JOINT, "(1학기) ", [BODY], [NEXT], 1],
])
  test(`P8 joint title retains one complete narrative: ${label}`, () => {
    const f = base(),
      baseline = baselineFor(f);
    setNarrative(f, [`${prefix}${title}: ${lines[0]}`, ...lines.slice(1)], { continuation });
    assertJoint(
      f,
      baseline,
      title,
      semester,
      [...lines, ...continuation],
      continuation.length ? [2, 3] : [2],
    );
  });

test("P8 joint title with no inline body consumes pending text in the same cell once", () => {
  const f = base(),
    baseline = baselineFor(f);
  setNarrative(f, [`(1학기) ${JOINT}:`, BODY, NEXT]);
  assertJoint(f, baseline, JOINT, 1, [BODY, NEXT]);
});
test("P8 joint title is unchanged when source items arrive in reverse order", () => {
  const f = base(),
    baseline = baselineFor(f);
  setNarrative(f, [`${JOINT}: ${BODY}`, NEXT], { continuation: [LAST] });
  for (const page of f.pages) page.items.reverse();
  assertJoint(f, baseline, JOINT, null, [BODY, NEXT, LAST], [2, 3]);
});
test("P8 exact registered singleton takes priority even when its name contains a middle dot", () => {
  const f = base(),
    p = f.pages[1];
  one(p, (i) => i.text === "가상 체육").text = JOINT;
  const baseline = baselineFor(f);
  setNarrative(f, [`(1학기) ${JOINT}: ${BODY}`]);
  const result = run(f);
  assert.equal(blocked(result), false);
  assertCourses(result, baseline);
  assert.equal(subjects(result).length, 1);
  assert.equal(subjects(result)[0].subject, JOINT);
  assert.equal(subjects(result)[0].subjectGroup, "체육");
  assert.equal(
    subjects(result)[0].credits,
    2,
    "this is the existing singleton contract, not joint credit inference",
  );
  assert.equal(subjects(result)[0].text, BODY);
});
test("P8 ordinary singleton keeps its explicit semester credit and body", () => {
  const f = base(),
    baseline = baselineFor(f);
  setNarrative(f, [`(1학기) ${FIRST}: ${BODY}`]);
  const result = run(f);
  assert.equal(blocked(result), false);
  assertCourses(result, baseline);
  assert.equal(subjects(result).length, 1);
  assert.equal(subjects(result)[0].credits, 4);
  assert.equal(subjects(result)[0].subject, FIRST);
});

function rejectTitle(title, { options = {}, grade = 1, prefix = "", codes } = {}) {
  const f = base(options),
    baseline = baselineFor(f);
  setNarrative(f, [`${prefix}${title}: ${BODY}`], { grade });
  const result = run(f);
  assert.equal(blocked(result), true);
  assertCourses(result, baseline);
  assert.equal(subjects(result).length, 0, "do not retain a partial or first-subject narrative");
  assert.equal(
    result.data.activities.some((row) => row.text.includes(BODY)),
    false,
  );
  if (codes)
    assert.ok(
      result.issues.some((issue) => issue.severity === "blocking" && codes.includes(issue.code)),
    );
}
// Exact two-part grammar has one decomposition point. Multiple dots are rejected;
// this is not falsely described as two possible splits of a one-dot string.
for (const [label, title] of [
  ["three registered subjects", `${JOINT}·가상 체육`],
  ["repeated subject", `${FIRST}·${FIRST}`],
  ["empty left component", `·${SECOND}`],
  ["empty right component", `${FIRST}·`],
  ["unregistered component", `${FIRST}·미등록 과목`],
  ["prefix-only subject match", `가상 수·${SECOND}`],
  ["duplicate separator", `${FIRST}··${SECOND}`],
  ["space before separator", `${FIRST} ·${SECOND}`],
  ["space after separator", `${FIRST}· ${SECOND}`],
  ["spaces on both sides", `${FIRST} · ${SECOND}`],
  ["tab around separator", `${FIRST}\t·\t${SECOND}`],
  ["nonbreaking space", `${FIRST}\u00a0·${SECOND}`],
  ["internal component whitespace change", `가상수학·${SECOND}`],
  ["internal component doubled whitespace", `가상  수학·${SECOND}`],
  ["ideographic middle dot", `${FIRST}・${SECOND}`],
  ["Korean araea", `${FIRST}ㆍ${SECOND}`],
  ["bullet", `${FIRST}•${SECOND}`],
  ["dot operator", `${FIRST}⋅${SECOND}`],
  ["ASCII slash", `${FIRST}/${SECOND}`],
  ["ASCII comma", `${FIRST},${SECOND}`],
])
  test(`P8 joint title rejects non-exact membership/grammar: ${label}`, () =>
    rejectTitle(title, {
      codes: ["SUBJECT_AMBIGUOUS", "CONTINUATION_AMBIGUOUS"],
    }));

for (const [label, config] of [
  ["different subject groups", { options: { commonGroup: false } }],
  ["unregistered narrative year", { grade: 2 }],
  ["explicit semester absent for both courses", { prefix: "(2학기) " }],
  [
    "explicit semester absent for the second course",
    { prefix: "(1학기) ", options: { secondSemester: 2 } },
  ],
])
  test(`P8 joint title rejects incompatible registered attribution: ${label}`, () =>
    rejectTitle(JOINT, {
      ...config,
      codes: ["SUBJECT_AMBIGUOUS", "CONTINUATION_AMBIGUOUS"],
    }));

for (const length of [120, 121])
  test(`P8 complete joint title length boundary ${length}`, () => {
    const names = ["가".repeat(length - 61), "나".repeat(60)];
    const title = names.join("·");
    assert.equal(title.length, length);
    if (length === 121) return rejectTitle(title, { options: { names } });
    const f = base({ names }),
      baseline = baselineFor(f);
    setNarrative(f, [`${title}: ${BODY}`]);
    assertJoint(f, baseline, title, null, [BODY]);
  });
