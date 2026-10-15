// Independent pretests: public synthetic joint narrative titles (U+00B7) only.
import test from "node:test";
import assert from "node:assert/strict";
import { parseNativeRecord } from "../lib/trace/record-extract/neis-parser.ts";
import { removedExtractionRows } from "../lib/trace/record-extract/review.ts";
import { reviewDataSchema } from "../lib/trace/record-extract/schemas.ts";
import { ruledRecordFixture, ruledText } from "./fixtures/record-extract/ruled-corpus.mjs";

const DOT = "\u00B7";
const JOINT = `가상 수학${DOT}가상 과학`;
const BODY = "가상 본문을 비교함.";
const NEXT = "가상 후속 본문을 기록함.";
const REJECTED = "거부될 본문.";
const CONT = "CONTINUATION_AMBIGUOUS";
const SUBJ = "SUBJECT_AMBIGUOUS";
const run = (f) => parseNativeRecord(f.pages, f.context);
const blocking = (r) => r.issues.some((i) => i.severity === "blocking");
const hasCode = (r, code) => r.issues.some((i) => i.code === code);
const subjects = (r) => r.data.activities.filter((a) => a.kind === "subject");
const strip = (r) =>
  r.data.grades.map((row) =>
    Object.fromEntries(Object.entries(row).filter(([key]) => key !== "id" && key !== "sourceRef")),
  );
const close = (actual, expected) =>
  expected.forEach((x, i) => assert.ok(Math.abs(actual[i] - x) < 1e-9, `bbox[${i}]`));
const compose =
  (...fs) =>
  (f) =>
    fs.reduce((v, g) => g(v), f);

function only(f, pageIndex, text, [x0, x1], [y0, y1]) {
  const found = f.pages[pageIndex].items.filter(
    (i) => i.text === text && i.x >= x0 && i.x < x1 && i.y >= y0 && i.y < y1,
  );
  assert.equal(found.length, 1, `fixture precondition: exactly one "${text}"`);
  return found[0];
}
const set = (xr, yr, from, to) => (f) => ((only(f, 1, from, xr, yr).text = to), f);
// Grade-table cell mutations on page 2; credits and row geometry untouched.
const sameGroup = set([0.1, 0.19], [0.215, 0.27], "과학", "수학");
const sportsGroupMath = set([0.1, 0.24], [0.355, 0.4], "체육", "수학");
const sportsSubject = (to) => set([0.24, 0.52], [0.355, 0.4], "가상 체육", to);
const mainSubjects = (a, b) =>
  compose(
    set([0.19, 0.4], [0.16, 0.215], "가상 수학", a),
    set([0.19, 0.4], [0.215, 0.27], "가상 과학", b),
  );
// Split the merged semester cell: 가상 수학 stays in semester 1, 가상 과학 moves to 2.
function splitSemester(f) {
  const rules = f.pages[1].structure.rules;
  const at = rules.findIndex(
    (r, i) =>
      r.x0 === 0.04 && r.y0 === 0.16 && r.x1 === 0.1 && r.y1 === 0.16 && rules[i + 1]?.y1 === 0.27,
  );
  assert.ok(at >= 0, "fixture precondition: merged semester cell");
  rules.splice(at, 4);
  for (const [y0, y1] of [
    [0.16, 0.215],
    [0.215, 0.27],
  ])
    rules.push(
      { x0: 0.04, y0, x1: 0.1, y1: y0 },
      { x0: 0.1, y0, x1: 0.1, y1 },
      { x0: 0.1, y0: y1, x1: 0.04, y1 },
      { x0: 0.04, y0: y1, x1: 0.04, y1: y0 },
    );
  only(f, 1, "1", [0.04, 0.1], [0.16, 0.27]).y = 0.1805;
  ruledText(f.pages[1], "2", 0.0655, 0.2355, 0.009);
  return f;
}
const LONG_A = `가상 수학${"가".repeat(55)}`; // 60
const LONG_B = (n) => `가상 과학${"나".repeat(n)}`; // 5 + n
function fixture(lines, { next = [], mutate = (f) => f } = {}) {
  const f = mutate(ruledRecordFixture());
  f.pages[1].items = f.pages[1].items.filter((i) => !(i.y >= 0.605 && i.y < 0.88));
  f.pages[2].items = f.pages[2].items.filter((i) => !(i.y >= 0.085 && i.y < 0.18));
  lines.forEach((s, i) => ruledText(f.pages[1], s, 0.046, 0.63 + i * 0.03, 0.72));
  next.forEach((s, i) => ruledText(f.pages[2], s, 0.046, 0.11 + i * 0.03, 0.72));
  return f;
}
function onceEach(r, sentences) {
  const all = r.data.activities.map((a) => a.text).join("\n");
  for (const s of sentences) assert.equal(all.split(s).length - 1, 1, `exactly once: ${s}`);
  const ids = [...r.data.grades, ...r.data.activities].map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length);
}
const single = (lines, opts) => subjects(run(fixture(lines, opts)))[0];

// ---- harness preconditions (GREEN today) ----
test("harness: same-group mutation changes only 가상 과학 subjectGroup", () => {
  const a = run(fixture([`가상 수학: ${BODY}`]));
  const b = run(fixture([`가상 수학: ${BODY}`], { mutate: sameGroup }));
  assert.equal(blocking(a) || blocking(b), false);
  assert.deepEqual(
    strip(b),
    strip(a).map((g) => (g.subject === "가상 과학" ? { ...g, subjectGroup: "수학" } : g)),
  );
});
test("harness: split semester, dotted sports name and long names extract cleanly", () => {
  const s = run(fixture([`가상 수학: ${BODY}`], { mutate: splitSemester }));
  assert.equal(blocking(s), false);
  assert.deepEqual(
    s.data.grades.filter((g) => g.subject.startsWith("가상 ")).map((g) => [g.subject, g.semester]),
    [
      ["가상 수학", 1],
      ["가상 과학", 2],
      ["가상 체육", 1],
      ["가상 교양", 1],
    ].filter(([n]) => s.data.grades.some((g) => g.subject === n)),
  );
  const d = run(fixture([`가상 수학: ${BODY}`], { mutate: sportsSubject(JOINT) }));
  assert.equal(blocking(d), false);
  assert.ok(d.data.grades.some((g) => g.subject === JOINT && g.subjectGroup === "체육"));
  const l = run(fixture([`${LONG_A}: ${BODY}`], { mutate: mainSubjects(LONG_A, LONG_B(55)) }));
  assert.equal(blocking(l), false);
  assert.ok(l.data.grades.some((g) => g.subject === LONG_B(55)));
});

// ---- positives (RED today unless marked) ----
test("A-P1 inline joint title: one activity, full title, common group, null semester/credits", () => {
  const control = single([`가상 수학: ${BODY}`], { mutate: sameGroup });
  const r = run(fixture([`${JOINT}: ${BODY}`], { mutate: sameGroup }));
  assert.equal(blocking(r), false);
  const rows = subjects(r);
  assert.equal(rows.length, 1);
  const [a] = rows;
  assert.deepEqual(
    [a.subject, a.subjectGroup, a.semester, a.credits, a.text],
    [JOINT, "수학", null, null, control.text],
  );
  assert.equal(a.valueStates?.semester, "missing");
  assert.notEqual(a.valueStates?.credits, "value");
  assert.equal(a.sourceRef.length, 1);
  assert.equal(a.sourceRef[0].page, 2);
  close(a.sourceRef[0].bbox, [0.046, 0.63, 0.72, 0.011]);
  assert.deepEqual(strip(r), strip(run(fixture([`가상 수학: ${BODY}`], { mutate: sameGroup }))));
  onceEach(r, [BODY]);
});
test("A-P2 explicit semester keeps semester but never credits", () => {
  const control = single([`(1학기) 가상 수학: ${BODY}`], { mutate: sameGroup });
  assert.equal(control.credits, 4, "harness: single title borrows credits");
  const r = run(fixture([`(1학기) ${JOINT}: ${BODY}`], { mutate: sameGroup }));
  assert.equal(blocking(r), false);
  const [a] = subjects(r);
  assert.deepEqual(
    [a.subject, a.semester, a.credits, a.rawValues?.semester, a.valueStates?.semester],
    [JOINT, 1, null, "1", "value"],
  );
});
test("A-P3 registered label continuation joins exactly as single titles", () => {
  const lines = (t) => [`${t}: ${BODY}`, "결론: 결과를 설명함."];
  const control = single(lines("가상 수학"), { mutate: sameGroup });
  const r = run(fixture(lines(JOINT), { mutate: sameGroup }));
  assert.equal(blocking(r), false);
  assert.equal(subjects(r).length, 1);
  assert.equal(subjects(r)[0].text, control.text);
  onceEach(r, [BODY, "결과를 설명함."]);
});
test("A-P4 cross-page continuation keeps one id with two page sources", () => {
  const opts = { next: [NEXT], mutate: sameGroup };
  const control = single([`가상 수학: ${BODY}`], opts);
  const r = run(fixture([`${JOINT}: ${BODY}`], opts));
  assert.equal(blocking(r), false);
  const [a] = subjects(r);
  assert.equal(subjects(r).length, 1);
  assert.equal(a.text, control.text);
  assert.deepEqual(
    a.sourceRef.map((s) => s.page),
    [2, 3],
  );
  assert.equal(a.sourcePage, "2, 3");
  onceEach(r, [BODY, NEXT]);
});
test("A-P5 pending joint title takes same-cell body with combined source", () => {
  const r = run(fixture([`${JOINT}:`, BODY], { mutate: sameGroup }));
  assert.equal(blocking(r), false);
  const [a] = subjects(r);
  assert.equal(subjects(r).length, 1);
  assert.deepEqual([a.subject, a.credits], [JOINT, null]);
  assert.equal(a.sourceRef.length, 1);
  close(a.sourceRef[0].bbox, [0.046, 0.63, 0.72, 0.041]);
  onceEach(r, [BODY]);
});
test("A-P6 written order is preserved, never canonicalized", () => {
  const reversed = `가상 과학${DOT}가상 수학`;
  const r = run(fixture([`${reversed}: ${BODY}`], { mutate: sameGroup }));
  assert.equal(blocking(r), false);
  assert.deepEqual(
    subjects(r).map((a) => a.subject),
    [reversed],
  );
});
test("A-P7 fullwidth colon is accepted exactly as for single titles", () => {
  const r = run(fixture([`${JOINT}\uFF1A ${BODY}`], { mutate: sameGroup }));
  assert.equal(blocking(r), false);
  assert.deepEqual(
    subjects(r).map((a) => a.subject),
    [JOINT],
  );
});
test("A-P8 (GREEN guard) registered dotted single name wins over joint split", () => {
  const r = run(
    fixture([`(1학기) ${JOINT}: ${BODY}`], { mutate: compose(sameGroup, sportsSubject(JOINT)) }),
  );
  assert.equal(blocking(r), false);
  const [a] = subjects(r);
  assert.deepEqual([a.subject, a.subjectGroup, a.credits], [JOINT, "체육", 2]);
});
test("A-P9 full title of exactly 120 code units is accepted", () => {
  const title = `${LONG_A}${DOT}${LONG_B(54)}`;
  assert.equal(title.length, 120);
  const r = run(
    fixture([`${title}: ${BODY}`], {
      mutate: compose(mainSubjects(LONG_A, LONG_B(54)), sameGroup),
    }),
  );
  assert.equal(blocking(r), false);
  assert.deepEqual(
    subjects(r).map((a) => a.subject),
    [title],
  );
});

// ---- negatives ----
const NEG = [
  ["A-N1 different groups inline", [`${JOINT}: ${REJECTED}`], undefined, SUBJ],
  ["A-N1b different groups pending", [`${JOINT}:`, REJECTED], undefined, SUBJ],
  ["A-N2 unregistered component", [`가상 수학${DOT}미등록 과목: ${REJECTED}`], sameGroup, CONT],
  ["A-N3 prefix-only component", [`가상 수학Ⅱ${DOT}가상 과학: ${REJECTED}`], sameGroup, CONT],
  ["A-N4 duplicate component", [`가상 수학${DOT}가상 수학: ${REJECTED}`], sameGroup, SUBJ],
  [
    "A-N5 three components",
    [`${JOINT}${DOT}가상 체육: ${REJECTED}`],
    compose(sameGroup, sportsGroupMath),
    CONT,
  ],
  ["A-N6 spaced separator", [`가상 수학 ${DOT} 가상 과학: ${REJECTED}`], sameGroup, CONT],
  ["A-N6b one-sided space", [`가상 수학${DOT} 가상 과학: ${REJECTED}`], sameGroup, CONT],
  ["A-N8 semester absent for both", [`(2학기) ${JOINT}: ${REJECTED}`], sameGroup, SUBJ],
  [
    "A-N9 semester absent for one",
    [`(2학기) ${JOINT}: ${REJECTED}`],
    compose(sameGroup, splitSemester),
    SUBJ,
  ],
  [
    "A-N9b other semester absent",
    [`(1학기) ${JOINT}: ${REJECTED}`],
    compose(sameGroup, splitSemester),
    SUBJ,
  ],
  ["A-N10 different table kinds", [`가상 수학${DOT}가상 체육: ${REJECTED}`], sportsGroupMath, SUBJ],
  [
    "A-N11 121-unit title",
    [`${LONG_A}${DOT}${LONG_B(55)}: ${REJECTED}`],
    compose(mainSubjects(LONG_A, LONG_B(55)), sameGroup),
    SUBJ,
  ],
  [
    "A-N13 earlier narrative never absorbs",
    ["가상 과학: 생태 본문.", `가상 수학${DOT}미등록 과목: ${REJECTED}`],
    undefined,
    CONT,
  ],
  ["A-N14 pending across page", [`${JOINT}:`], sameGroup, CONT, [REJECTED]],
  ["A-N15 pending across year marker", [`${JOINT}:`, "[2학년]", REJECTED], sameGroup, CONT],
];
for (const [cp, sep] of [
  ["U+30FB", "\u30FB"],
  ["U+FF65", "\uFF65"],
  ["U+2027", "\u2027"],
  ["U+2219", "\u2219"],
  ["U+22C5", "\u22C5"],
  ["U+2022", "\u2022"],
  ["U+0387 (NFC->U+00B7)", "\u0387"],
  ["U+318D", "\u318D"],
  ["U+119E", "\u119E"],
  ["/", "/"],
  [",", ","],
])
  NEG.push([`A-N7 separator ${cp}`, [`가상 수학${sep}가상 과학: ${REJECTED}`], sameGroup, CONT]);
for (const [name, lines, mutate, code, next] of NEG)
  test(`${name} is rejected without partial attribution`, () => {
    const r = run(fixture(lines, { mutate, next }));
    assert.equal(blocking(r), true);
    assert.ok(hasCode(r, code), `expected ${code}`);
    assert.equal(
      r.data.activities.some((a) => a.text.includes(REJECTED)),
      false,
    );
    assert.equal(
      subjects(r).some((a) => /[\u00B7\u0387]/u.test(a.subject)),
      false,
    );
  });
test("A-N12 unknown colon label after a valid joint title is never appended", () => {
  const r = run(fixture([`${JOINT}: ${BODY}`, `미확인표지: ${REJECTED}`], { mutate: sameGroup }));
  assert.equal(blocking(r), true);
  assert.ok(hasCode(r, CONT));
  assert.equal(
    r.data.activities.some((a) => a.text.includes(REJECTED)),
    false,
  );
});

// ---- consumer pretests (data-level; audited UI/re-extraction functions wire in here) ----
test("A-C1 strict review schema accepts joint row; 121-unit subject is schema-rejected", () => {
  const base = run(fixture([`가상 수학: ${BODY}`], { mutate: sameGroup }));
  assert.equal(reviewDataSchema.safeParse(base.data).success, true, "harness: parser output shape");
  const r = run(fixture([`(1학기) ${JOINT}: ${BODY}`], { mutate: sameGroup }));
  const parsed = reviewDataSchema.safeParse(r.data);
  assert.equal(parsed.success, true);
  assert.deepEqual(
    subjects({ data: parsed.data }).map((a) => [a.subject, a.subjectGroup, a.semester, a.credits]),
    [[JOINT, "수학", 1, null]],
  );
  const tooLong = structuredClone(r.data);
  subjects({ data: tooLong })[0].subject = "가".repeat(121);
  assert.equal(reviewDataSchema.safeParse(tooLong).success, false);
});
test("A-C2 search/full-title grouping: findable by each component, grouped only by full title", () => {
  const r = run(fixture([`${JOINT}: ${BODY}`], { mutate: sameGroup }));
  const [a] = subjects(r);
  for (const c of ["가상 수학", "가상 과학"]) assert.ok(a.subject.includes(c));
  assert.deepEqual([...new Set(subjects(r).map((x) => x.subject))], [JOINT]);
});
test("A-C3 re-extraction key is stable, distinct from components, and semester-sensitive", () => {
  const key = (r) => subjects(r).map((a) => JSON.stringify([a.grade, a.semester, a.subject]));
  const opts = { mutate: sameGroup };
  const once = key(run(fixture([`${JOINT}: ${BODY}`], opts)));
  assert.deepEqual(key(run(fixture([`${JOINT}: ${BODY}`], opts))), once);
  assert.deepEqual(once, [JSON.stringify([1, null, JOINT])]);
  assert.notDeepEqual(key(run(fixture([`(1학기) ${JOINT}: ${BODY}`], opts))), once);
  onceEach(run(fixture([`${JOINT}: ${BODY}`], opts)), [BODY]);
});

test("A-C4 actual removal consumer preserves identical joint title and detects reversed title", () => {
  const options = { mutate: sameGroup };
  const before = run(fixture([`${JOINT}: ${BODY}`], options));
  const unchanged = run(fixture([`${JOINT}: ${BODY}`], options));
  assert.equal(blocking(before), false);
  assert.equal(subjects(before).length, 1);
  assert.deepEqual(removedExtractionRows(before.data, unchanged.data), []);
  const after = run(fixture([`가상 과학·가상 수학: ${BODY}`], options));
  assert.equal(blocking(after), false);
  assert.ok(
    removedExtractionRows(before.data, after.data).includes(`activities/${subjects(before)[0].id}`),
  );
});

test("Opus B1: NFC inside a component must not introduce another joint separator", () => {
  const dotted = `가상 수학${DOT}가상 과학`;
  const mutate = compose(mainSubjects(dotted, "가상 체육2"), sameGroup);
  const control = run(fixture([`${dotted}: ${BODY}`], { mutate }));
  assert.equal(blocking(control), false);
  assert.equal(subjects(control)[0].subject, dotted);
  const rejected = run(
    fixture([`가상 수학\u0387가상 과학${DOT}가상 체육2: ${REJECTED}`], { mutate }),
  );
  assert.equal(hasCode(rejected, CONT), true);
  assert.equal(
    subjects(rejected).some((a) => a.text.includes(REJECTED)),
    false,
  );
  assert.equal(
    subjects(rejected).some((a) => a.subject.split(DOT).length > 2),
    false,
  );
});
