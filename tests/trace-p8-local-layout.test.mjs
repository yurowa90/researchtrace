import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { parseNativeRecord as original } from "../lib/trace/record-extract/neis-parser.ts";
import { ruledRecordFixture, ruledText } from "./fixtures/record-extract/ruled-corpus.mjs";
import { localLayoutCandidate } from "../scripts/p8-local-layout-candidate.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const id = fileURLToPath(new URL("../lib/trace/record-extract/neis-parser.ts", import.meta.url));
const plugin = localLayoutCandidate({ root, enabled: true });
plugin.configResolved({ command: "serve", server: { hmr: false } });
const src = readFileSync(id, "utf8");
const candidate = plugin.transform(src, id).code;
const hook = registerHooks({
  load(url, context, next) {
    if (url.endsWith("/neis-parser.ts?p8-local"))
      return { shortCircuit: true, format: "module-typescript", source: candidate };
    return next(url, context);
  },
});
const { parseNativeRecord } =
  await import("../lib/trace/record-extract/neis-parser.ts?p8-local").finally(() =>
    hook.deregister(),
  );
const run = (f) => parseNativeRecord(f.pages, f.context);
const blocked = (r) => r.issues.some((i) => i.severity === "blocking");
test("layout candidate requires local opt-in, exact source and a single transform", () => {
  assert.equal(localLayoutCandidate({ root }).transform(src, id), undefined);
  assert.throws(() => plugin.transform(src, id));
  for (const config of [
    { command: "build", server: { hmr: false } },
    { command: "serve", server: { hmr: true } },
  ]) {
    const item = localLayoutCandidate({ root, enabled: true });
    item.configResolved(config);
    assert.throws(() => item.transform(src, id));
  }
  const item = localLayoutCandidate({ root, enabled: true });
  item.configResolved({ command: "serve", server: { hmr: false } });
  assert.throws(() => item.transform(src + " ", id));
});

function rectangle(p, x0, y0, x1, y1) {
  p.structure.rules.push(
    { x0, y0, x1, y1: y0 },
    { x0: x1, y0, x1, y1 },
    { x0: x1, y0: y1, x1: x0, y1 },
    { x0, y0: y1, x1: x0, y1: y0 },
  );
}
function fixture(value = "7") {
  const f = ruledRecordFixture(),
    p = f.pages[1];
  const xs = [0.04, 0.4, 0.46, 0.59, 0.65, 0.8, 0.85, 0.91, 0.96];
  for (let i = 0; i < xs.length - 1; i++) rectangle(p, xs[i], 0.27, xs[i + 1], 0.29);
  ruledText(p, "이수학점합계", 0.046, 0.2745, 0.15, 0.011);
  if (value) ruledText(p, value, 0.406, 0.2745, 0.025, 0.011);
  return f;
}
const note = "※ 성취도별 분포비율의 E비율 내에는 미이수자가 포함되어 있음";
function noted(text = note) {
  const f = fixture(),
    p = f.pages[1];
  p.items.find((i) => i.text === "<체육ㆍ예술>").y = 0.311;
  ruledText(p, text, 0.046, 0.294, 0.7, 0.009);
  return f;
}
test("exact public 2022 footnote after checked main total preserves all courses and narratives", () => {
  const f = noted();
  assert.equal(blocked(original(f.pages, f.context)), true);
  const actual = run(f);
  assert.equal(blocked(actual), false);
  assert.deepEqual(actual.data, run(fixture()).data);
  assert.ok(!JSON.stringify(actual).includes("미이수자가"));
});
for (const [title, change] of [
  ["additional text", (p) => (p.items.at(-1).text += " 임의")],
  ["different punctuation", (p) => (p.items.at(-1).text += "·")],
  ["duplicate", (p) => ruledText(p, note, 0.052, 0.304, 0.6, 0.005)],
  ["unverified total", (p) => (p.items.find((i) => i.text === "7" && i.y === 0.2745).text = "8")],
  ["overlap", (p) => (p.items.at(-1).y = 0.287)],
  ["outside", (p) => (p.items.at(-1).x = 0.012)],
  ["extra line", (p) => ruledText(p, "가상", 0.053, 0.304, 0.04, 0.005)],
]) {
  test("fail closed on " + title, () => {
    const f = noted();
    change(f.pages[1]);
    const actual = run(f);
    assert.equal(blocked(actual), true);
    assert.equal(
      actual.data.grades.some((g) => g.subject === "가상 수학"),
      false,
    );
  });
}
function volunteering() {
  const f = ruledRecordFixture(),
    p = f.pages[0];
  const title = p.items.find((i) => i.text === "봉사활동실적");
  title.x = 0.22;
  title.y = 0.859;
  rectangle(p, 0.04, 0.855, 0.11, 0.909);
  rectangle(p, 0.11, 0.855, 0.96, 0.878);
  ruledText(p, "학년", 0.052, 0.883, 0.033);
  return f;
}
test("the rowspan beside the exact volunteer heading is not a creative header", () => {
  const f = volunteering();
  assert.equal(blocked(original(f.pages, f.context)), true);
  const actual = run(f);
  assert.equal(blocked(actual), false);
  assert.deepEqual(actual.data, run(ruledRecordFixture()).data);
});
test("an unrelated grade cell before the volunteer heading is still rejected", () => {
  const f = volunteering(),
    p = f.pages[0];
  p.items.find((i) => i.text === "봉사활동실적").y = 0.893;
  p.items.find((i) => i.text === "학년" && i.y === 0.883).y = 0.868;
  assert.equal(blocked(run(f)), true);
});
function career() {
  const f = ruledRecordFixture(),
    p = f.pages[0];
  const paragraph = p.items.find((i) => i.text.startsWith("진로의 설명"));
  paragraph.y = 0.829;
  rectangle(p, 0.35, 0.8, 0.49, 0.821);
  rectangle(p, 0.49, 0.8, 0.96, 0.821);
  rectangle(p, 0.35, 0.821, 0.96, 0.855);
  ruledText(p, "희망분야", 0.36, 0.804, 0.08);
  ruledText(p, "※ 상급학교 미제공", 0.5, 0.804, 0.31);
  return f;
}
test("split career cell only exposes the activity under the excluded wish row", () => {
  const f = career();
  assert.ok(blocked(original(f.pages, f.context)));
  const r = run(f);
  assert.equal(blocked(r), false);
  assert.equal(r.data.activities.filter((a) => a.area === "진로활동").length, 1);
  assert.equal(
    r.data.activities.find((a) => a.area === "진로활동").text,
    "진로의 설명 범위를 비교함.",
  );
  assert.doesNotMatch(JSON.stringify(r), /희망분야|미제공/);
});
for (const [field, other] of [
  ["진로활동", "동아리활동"],
  ["희망분야", "가상항목"],
]) {
  test("reject unregistered split career layout " + field, () => {
    const f = career();
    f.pages[0].items.find((i) => i.text === field).text = other;
    const r = run(f);
    assert.ok(blocked(r));
    assert.doesNotMatch(JSON.stringify(r), /가상 개인 자료/);
  });
}

test("a private wish is never transcribed even when its cell is populated", () => {
  const f = career();
  f.pages[0].items.find((i) => i.text === "※ 상급학교 미제공").text = "가상 개인 자료";
  const result = run(f);
  assert.equal(blocked(result), false);
  assert.doesNotMatch(JSON.stringify(result), /가상 개인 자료/);
});
test("an unrecognized notice under the wish row cannot become an activity", () => {
  const f = career();
  f.pages[0].items.find((i) => i.text.startsWith("진로의 설명")).text = "※ 임의 고지";
  const r = run(f);
  assert.ok(blocked(r));
  assert.doesNotMatch(JSON.stringify(r), /임의 고지/);
});
test("merged grade cell may not expand a career citation into the wish row", () => {
  const f = career(),
    p = f.pages[0];
  p.items.find((i) => i.text === "진로활동").y = 0.803;
  const r = run(f);
  assert.equal(blocked(r), false);
  const refs = r.data.activities.find((a) => a.area === "진로활동").sourceRef;
  assert.ok(refs.some(({ bbox: [x, y] }) => x >= 0.35 && y >= 0.821));
  assert.ok(refs.every(({ bbox: [x, y, w] }) => x + w <= 0.35 || y >= 0.821));
});
function turnPage() {
  const f = fixture(),
    p = f.pages[1],
    next = structuredClone(p);
  next.items = next.items.filter((i) => i.y >= 0.295);
  next.structure.rules = next.structure.rules.filter((r) => Math.min(r.y0, r.y1) >= 0.295);
  p.items = p.items.filter((i) => i.y < 0.295 || i.y >= 0.92);
  p.structure.rules = p.structure.rules.filter(
    (r) => Math.max(r.y0, r.y1) <= 0.29 || Math.min(r.y0, r.y1) >= 0.92,
  );
  ruledText(next, note, 0.046, 0.043, 0.7);
  f.pages.splice(2, 0, next);
  f.pages.forEach((page, i) => {
    page.page = i + 1;
    page.items.find((v) => v.x === 0.5 && v.y === 0.933).text = page.page + " / 4";
  });
  return f;
}
test("the next page can begin with the sole registered note before the next heading", () => {
  const f = turnPage(),
    expected = structuredClone(f);
  expected.pages[2].items.pop();
  assert.equal(blocked(run(expected)), false);
  assert.equal(blocked(original(f.pages, f.context)), true);
  const r = run(f);
  assert.equal(blocked(r), false);
  assert.deepEqual(r.data, run(expected).data);
});
for (const [title, mutate] of [
  ["second copy", (f) => ruledText(f.pages[1], note, 0.046, 0.36, 0.7)],
  ["other preceding text", (f) => ruledText(f.pages[2], "가상", 0.04, 0.031, 0.07, 0.007)],
  ["straddling the next heading", (f) => (f.pages[2].items.at(-1).y = 0.291)],
  ["inside a ruled box", (f) => rectangle(f.pages[2], 0.04, 0.037, 0.93, 0.08)],
]) {
  test("reject a continued footnote with " + title, () => {
    const f = turnPage();
    mutate(f);
    const r = run(f);
    assert.ok(blocked(r));
    assert.ok(!r.data.grades.some((g) => g.subject === "가상 수학"));
  });
}
function wrappedTitle(title = "(1학기) 가상 수학") {
  const f = ruledRecordFixture(),
    p = f.pages[1];
  p.items = p.items.filter((i) => i.text !== "가상 수학");
  ruledText(p, "가상 수", 0.196, 0.1735, 0.029, 0.011);
  ruledText(p, "학", 0.196, 0.1875, 0.01, 0.011);
  p.items.find((i) => i.text.startsWith("(1학기)")).text = title + ": 자료를 비교함.";
  return f;
}
for (const semester of [1, null]) {
  test(
    "a unique two-line subject retains its table spelling and semester evidence " + semester,
    () => {
      const f = wrappedTitle(semester ? "(1학기) 가상 수학" : "가상 수학");
      assert.ok(blocked(original(f.pages, f.context)));
      const before = JSON.stringify(f);
      const r = run(f);
      assert.equal(blocked(r), false);
      assert.equal(JSON.stringify(f), before);
      const a = r.data.activities.find((a) => a.subject === "가상 수 학");
      assert.equal(r.data.grades[0].subject, a.subject);
      assert.equal(a.subjectGroup, "수학");
      assert.equal(a.semester, semester);
      assert.equal(a.credits, semester ? 4 : null);
      assert.ok(a.sourceRef.length);
      assert.match(a.text, /자료를 비교함/);
    },
  );
}
for (const title of ["가상수학", "(2학기) 가상 수학", "가상 수학·가상 과학", "가상 수학 추가"]) {
  test("wrap matching rejects altered title or scope " + title, () =>
    assert.ok(blocked(run(wrappedTitle(title)))),
  );
}
test("a one-line internal space is not a wrap", () => {
  const f = ruledRecordFixture();
  f.pages[1].items.find((i) => i.text === "가상 수학").text = "가상 수 학";
  assert.ok(blocked(run(f)));
});
test("another similarly spaced course prevents wrap inference", () => {
  const f = wrappedTitle();
  for (const i of f.pages[1].items) i.text = i.text.replace("가상 과학", "가상수 학");
  assert.ok(blocked(run(f)));
});
function emptyFrame(text) {
  const f = ruledRecordFixture(),
    p = f.pages[1];
  for (const r of p.structure.rules) for (const k of ["y0", "y1"]) if (r[k] === 0.88) r[k] = 0.768;
  rectangle(p, 0.04, 0.796, 0.96, 0.824);
  rectangle(p, 0.04, 0.824, 0.96, 0.88);
  ruledText(p, "과목 / 세부능력 및 특기사항", 0.05, 0.801, 0.42, 0.012);
  ruledText(p, text, 0.05, 0.835, 0.25, 0.012);
  f.pages[2].items.find((i) => i.text.startsWith("추가 탐구")).text = "가상 체육: 자료를 수집함.";
  return f;
}
test("a separate empty frame never becomes a sentence in the previous course", () => {
  const f = emptyFrame("해당사항 없음");
  const r = run(f);
  assert.equal(blocked(r), false);
  const courses = r.data.activities.filter((a) => a.kind === "subject");
  assert.equal(courses.length, 3);
  assert.ok(!JSON.stringify(courses).includes("해당사항"));
  assert.equal(courses[1].sourceRef.length, 1);
  assert.ok(courses[1].sourceRef[0].bbox[3] < 0.79);
  assert.match(courses[1].text, /변인의 범위를 확인함\.$/);
});
for (const line of ["해당사항 없음 추가", "해당사항·없음", "추가 기록"])
  test("a fresh same-page table requires a title or an exact empty notice " + line, () => {
    assert.ok(blocked(run(emptyFrame(line))));
  });
test("an empty notice with a second line cannot be silently discarded", () => {
  const f = emptyFrame("해당사항 없음");
  ruledText(f.pages[1], "추가 기록", 0.05, 0.854, 0.25, 0.012);
  assert.ok(blocked(run(f)));
});
test("an empty notice breaks the chain at the page boundary", () => {
  const f = emptyFrame("해당사항 없음");
  f.pages[2].items.find((i) => i.text.startsWith("가상 체육:")).text =
    "앞 과목의 연속처럼 보이는 문장.";
  assert.ok(blocked(run(f)));
});
test("an empty notice inside a titled sentence is retained", () => {
  const f = emptyFrame("가상 교양: 해당사항 없음");
  const r = run(f);
  assert.equal(blocked(r), false);
  assert.equal(
    r.data.activities.find((a) => a.subject === "가상 교양").text.trim(),
    "해당사항 없음",
  );
});

test("merged semester cites its own label separately from each course row", () => {
  const f = ruledRecordFixture();
  const before = original(f.pages, f.context);
  const after = run(ruledRecordFixture());
  assert.equal(blocked(after), false);
  const withoutRefs = (row) => ({ ...row, sourceRef: undefined });
  assert.deepEqual(after.data.grades.map(withoutRefs), before.data.grades.map(withoutRefs));
  const [first, second, ordinary] = after.data.grades.map((r) => r.sourceRef);
  for (const refs of [first, second]) {
    assert.equal(refs.length, 2);
    const [row, semester] = refs;
    assert.equal(row.page, semester.page);
    assert.ok(row.bbox[0] >= 0.1);
    assert.ok(semester.bbox[0] + semester.bbox[2] <= 0.1);
  }
  assert.ok(first[0].bbox[1] + first[0].bbox[3] <= 0.215);
  assert.ok(second[0].bbox[1] >= 0.215);
  assert.deepEqual(first[1], second[1]);
  assert.deepEqual(ordinary, before.data.grades[2].sourceRef);
});

function quoted(text, first = false) {
  const f = ruledRecordFixture();
  const line = f.pages[1].items.find((i) => i.text.startsWith(first ? "(1학기)" : "변인의 범위"));
  line.text = text;
  return f;
}

test("a colon within a closed quoted work in prose preserves the subject and source", () => {
  const line = "'가상 연구: 두 관점'을 읽고 근거를 비교함.";
  const f = quoted(line);
  assert.ok(blocked(original(f.pages, f.context)));
  const r = run(f);
  assert.equal(blocked(r), false);
  const rows = r.data.activities.filter((a) => a.kind === "subject" && a.text.includes(line));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].subject, "가상 과학");
  assert.deepEqual(
    rows[0].sourceRef.map((v) => v.page),
    [2, 3],
  );
});

for (const [text, first] of [
  ["'가상 연구: 두 관점'을 읽음.", true],
  ["미등록: '가상 연구'를 읽음."],
  ["'가상 연구: 두 관점을 읽음."],
  ["'가상 연구: 두 관점'을 읽음. 다른 과목: 내용"],
  ["'가상 연구: 두 관점'"],
  ["'가상 연구: 두 관점': 본문"],
]) {
  test("ambiguous headings stay blocked for " + text, () => {
    const r = run(quoted(text, first));
    assert.ok(r.issues.some((i) => i.code === "CONTINUATION_AMBIGUOUS"));
  });
}

function repeatedCareer() {
  const f = career(),
    first = f.pages[0],
    next = structuredClone(first);
  next.items = next.items.filter((i) => i.y >= 0.855);
  next.structure.rules = next.structure.rules.filter((r) => Math.min(r.y0, r.y1) >= 0.92);
  first.items = first.items.filter((i) => i.y < 0.855 || i.y >= 0.92);
  const xs = [0.04, 0.11, 0.29, 0.35, 0.96];
  for (const [i, title] of ["학년", "영역", "시간", "특기사항"].entries()) {
    rectangle(next, xs[i], 0.05, xs[i + 1], 0.09);
    ruledText(next, title, xs[i] + 0.01, 0.06, 0.035);
    if (i === 3) break;
    rectangle(next, xs[i], 0.09, xs[i + 1], 0.25);
    ruledText(next, ["2", "진로활동", "6"][i], xs[i] + 0.01, 0.16, 0.04);
  }
  rectangle(next, 0.35, 0.09, 0.49, 0.12);
  rectangle(next, 0.49, 0.09, 0.96, 0.12);
  rectangle(next, 0.35, 0.12, 0.96, 0.25);
  ruledText(next, "이어지는 가상 본문.", 0.36, 0.15, 0.3);
  f.pages.splice(1, 0, next);
  f.pages.forEach((page, i) => {
    page.page = i + 1;
    page.items.find((v) => v.x === 0.5 && v.y === 0.933).text = page.page + " / 4";
  });
  return f;
}

test("repeat the exact split career geometry on the next page without repeating the hours", () => {
  const r = run(repeatedCareer());
  assert.equal(blocked(r), false);
  const careerRows = r.data.activities.filter((a) => a.area === "진로활동");
  assert.equal(careerRows.length, 1);
  assert.equal(careerRows[0].hours, 6);
  assert.equal(careerRows[0].text, "진로의 설명 범위를 비교함.\n이어지는 가상 본문.");
  assert.deepEqual(
    careerRows[0].sourceRef.map((v) => v.page),
    [1, 1, 1, 2, 2, 2],
  );
  assert.doesNotMatch(JSON.stringify(r), /희망분야|미제공/);
});

for (const [title, change] of [
  ["year", (p) => (p.items.find((i) => i.text === "2").text = "1")],
  ["hours", (p) => (p.items.find((i) => i.text === "6").text = "8")],
  ["wish", (p) => ruledText(p, "가상 비공개", 0.56, 0.097, 0.2)],
  ["label", (p) => ruledText(p, "비표준", 0.36, 0.097, 0.08)],
]) {
  test("reject a split continuation with conflicting " + title, () => {
    const f = repeatedCareer();
    change(f.pages[1]);
    const r = run(f);
    assert.ok(blocked(r));
    assert.doesNotMatch(JSON.stringify(r), /가상 비공개/);
  });
}

test("an unmarked empty club body keeps a source warning and creates no narrative", () => {
  const f = ruledRecordFixture(),
    p = f.pages[0];
  p.items = p.items.filter((i) => !i.text.startsWith("(가상 동아리)"));
  const r = run(f);
  assert.equal(blocked(r), false);
  const warning = r.issues.find((i) => i.code === "MISSING_VALUE" && i.path === "sections/6");
  assert.equal(warning.severity, "warning");
  assert.equal(warning.sources[0].page, 1);
  assert.equal(
    r.data.activities.some((v) => v.area === "동아리활동"),
    false,
  );
  p.structure.paints.push({ bbox: [0.4, 0.75, 0.03, 0.008], order: 1 });
  assert.ok(blocked(run(f)));
});

test("a shared year cannot include an earlier club in a career source", () => {
  const f = career(),
    p = f.pages[0];
  p.structure.rules = p.structure.rules.filter(
    (r) =>
      !(
        Math.min(r.x0, r.x1) === 0.04 &&
        Math.max(r.x0, r.x1) === 0.11 &&
        r.y0 === 0.8 &&
        r.y1 === 0.8
      ),
  );
  p.items = p.items.filter((i) => !(i.x < 0.11 && i.y > 0.8 && i.y < 0.855));
  const r = run(f);
  assert.equal(blocked(r), false);
  const refs = r.data.activities.find((a) => a.area === "진로활동").sourceRef;
  assert.equal(refs.length, 3);
  assert.ok(refs.every(({ bbox: [x, y, w] }) => x + w <= 0.11 || y >= 0.8));
});

function extraPage(f, at) {
  const next = structuredClone(f.pages[0]);
  next.items = next.items.filter((i) => i.y >= 0.92);
  next.structure.rules = next.structure.rules.filter((r) => Math.min(r.y0, r.y1) >= 0.92);
  f.pages.splice(at, 0, next);
  f.pages.forEach((p, i) => {
    p.page = i + 1;
    p.items.find((v) => v.x === 0.5 && v.y === 0.933).text = p.page + " / 4";
  });
  return next;
}

test("a repeated exact volunteer rowspan remains excluded on the next page", () => {
  const f = volunteering();
  const p = extraPage(f, 1);
  rectangle(p, 0.04, 0.05, 0.11, 0.105);
  rectangle(p, 0.11, 0.05, 0.96, 0.075);
  ruledText(p, "학년", 0.052, 0.079, 0.033);
  const title = ruledText(p, "봉사활동실적", 0.27, 0.056);
  ruledText(p, "가상 제외 기록", 0.4, 0.19);
  const r = run(f);
  assert.equal(blocked(r), false);
  assert.doesNotMatch(JSON.stringify(r), /가상 제외 기록/);
  title.text = "미등록 활동";
  assert.ok(blocked(run(f)));
});

function behaviorTurn() {
  const f = ruledRecordFixture(),
    p = extraPage(f, 3);
  for (const [top, bottom] of [
    [0.05, 0.09],
    [0.09, 0.19],
    [0.19, 0.32],
  ]) {
    rectangle(p, 0.04, top, 0.12, bottom);
    rectangle(p, 0.12, top, 0.96, bottom);
  }
  ruledText(p, "학년", 0.05, 0.063, 0.05);
  ruledText(p, "행동특성 및 종합의견", 0.15, 0.063);
  ruledText(p, "근거를 들어 설명함.", 0.15, 0.12);
  ruledText(p, "2", 0.05, 0.23, 0.02);
  ruledText(p, "새로운 주제를 제시함.", 0.15, 0.23);
  return f;
}

test("two explicit consecutive years bracket an empty first year cell on a new page", () => {
  const r = run(behaviorTurn());
  assert.equal(blocked(r), false);
  const rows = r.data.activities.filter((a) => a.kind === "behavior");
  assert.deepEqual(
    rows.map((a) => a.grade),
    [1, 2],
  );
  assert.deepEqual(
    rows[0].sourceRef.map((v) => v.page),
    [3, 4],
  );
  assert.equal(rows[0].text, "동료의 의견을 듣고 탐구를 조정함.\n근거를 들어 설명함.");
  assert.equal(rows[1].text, "새로운 주제를 제시함.");
});

for (const [name, change] of [
  ["grade gap", (p) => (p.items.find((i) => i.y === 0.23 && i.x === 0.05).text = "3")],
  ["unreadable year", (p) => ruledText(p, "?", 0.05, 0.14, 0.02)],
  [
    "unverified paint",
    (p) => p.structure.paints.push({ bbox: [0.06, 0.13, 0.01, 0.01], order: 1 }),
  ],
  ["absent later year", (p) => (p.items = p.items.filter((i) => i.x !== 0.05 || i.y !== 0.23))],
]) {
  test("no behavior carry over with " + name, () => {
    const f = behaviorTurn();
    change(f.pages[3]);
    assert.ok(blocked(run(f)));
  });
}

test("every creative body has its own citation outside shared year and hours", () => {
  const r = run(ruledRecordFixture());
  assert.equal(blocked(r), false);
  const creative = r.data.activities.filter((a) => a.kind === "creative");
  assert.equal(creative.length, 3);
  for (const a of creative) {
    const refs = a.sourceRef;
    assert.equal(refs.length, 3);
    assert.ok(refs[0].bbox[0] + refs[0].bbox[2] <= 0.11);
    assert.ok(refs[1].bbox[0] >= 0.11 && refs[1].bbox[0] + refs[1].bbox[2] <= 0.35);
    assert.ok(refs[2].bbox[0] >= 0.35);
  }
});

function finalBehaviorTurn() {
  const f = behaviorTurn();
  const last = f.pages[3];
  last.structure.rules = last.structure.rules.filter(
    (r) => Math.max(r.y0, r.y1) <= 0.19 || Math.min(r.y0, r.y1) >= 0.92,
  );
  last.items = last.items.filter((i) => i.y !== 0.23);
  const prior = f.pages[2];
  rectangle(prior, 0.04, 0.65, 0.12, 0.91);
  rectangle(prior, 0.12, 0.65, 0.96, 0.91);
  ruledText(prior, "2", 0.05, 0.76, 0.02);
  ruledText(prior, "친구와 협력하며", 0.15, 0.89);
  return f;
}

test("the final page can finish the last enrolled year with both source pages retained", () => {
  const f = finalBehaviorTurn();
  assert.ok(blocked(original(f.pages, f.context)));
  const r = run(f);
  assert.equal(blocked(r), false);
  const rows = r.data.activities.filter((a) => a.kind === "behavior");
  assert.deepEqual(
    rows.map((a) => a.grade),
    [1, 2],
  );
  assert.equal(rows[1].text, "친구와 협력하며\n근거를 들어 설명함.");
  assert.deepEqual(
    rows[1].sourceRef.map((v) => v.page),
    [3, 4],
  );
  assert.equal(rows[1].sourcePage, "3, 4");
});

for (const [name, change] of [
  ["repeated year", (prior) => (prior.items.find((i) => i.y === 0.76).text = "1")],
  [
    "missing earlier year",
    (prior) => (prior.items.find((i) => i.y < 0.65 && i.y > 0.565 && i.text === "1").text = "2"),
  ],
  [
    "unverified year",
    (_, last) => last.structure.paints.push({ bbox: [0.06, 0.13, 0.01, 0.01], order: 1 }),
  ],
  ["stray year", (_, last) => ruledText(last, "?", 0.05, 0.14, 0.02)],
  [
    "further row",
    (_, last) => {
      rectangle(last, 0.04, 0.19, 0.12, 0.32);
      rectangle(last, 0.12, 0.19, 0.96, 0.32);
    },
  ],
  ["unclaimed text", (_, last) => ruledText(last, "추가 문장", 0.15, 0.23)],
  [
    "unfinished table away from bottom",
    (prior) => {
      prior.structure.rules.forEach((r) => {
        if (r.y0 === 0.91) r.y0 = 0.81;
        if (r.y1 === 0.91) r.y1 = 0.81;
      });
      prior.items.find((i) => i.y === 0.89).y = 0.79;
    },
  ],
]) {
  test("no final behavior carry over with " + name, () => {
    const f = finalBehaviorTurn();
    change(f.pages[2], f.pages[3]);
    assert.ok(blocked(run(f)));
  });
}

function nextPageTable(text) {
  const f = ruledRecordFixture();
  const prior = f.pages[1];
  const next = extraPage(f, 2);
  for (const item of prior.items.filter((i) => i.y > 0.42 && i.y < 0.54)) {
    next.items.push({ ...item, y: item.y - 0.36 });
  }
  prior.items = prior.items.filter((i) => i.y <= 0.42 || i.y >= 0.54);
  const table = (r) => r.y0 >= 0.45 && r.y0 <= 0.53 && r.y1 >= 0.45 && r.y1 <= 0.53;
  for (const r of prior.structure.rules.filter(table)) {
    next.structure.rules.push({ ...r, y0: r.y0 - 0.36, y1: r.y1 - 0.36 });
  }
  prior.structure.rules = prior.structure.rules.filter((r) => !table(r));
  rectangle(next, 0.04, 0.19, 0.96, 0.23);
  rectangle(next, 0.04, 0.23, 0.96, 0.3);
  ruledText(next, "과목 / 세부능력 및 특기사항", 0.05, 0.2, 0.42, 0.012);
  ruledText(next, text, 0.05, 0.25, 0.35, 0.012);
  f.pages[3].items.find((i) => i.text.startsWith("추가 탐구")).text = "가상 체육: 자료를 수집함.";
  return f;
}

test("a grade table on the next page separates an empty notice from earlier prose", () => {
  const r = run(nextPageTable("해당사항 없음"));
  assert.equal(blocked(r), false);
  const rows = r.data.activities.filter((a) => a.kind === "subject");
  assert.equal(rows.length, 3);
  assert.doesNotMatch(JSON.stringify(rows), /해당사항/);
  assert.deepEqual(
    rows[1].sourceRef.map((s) => s.page),
    [2],
  );
  assert.match(rows[1].text, /변인의 범위를 확인함\.$/);
});
for (const text of ["별도 문장", "해당사항 없음 추가"]) {
  test("reject an untitled new table after a grade table on another page " + text, () => {
    assert.ok(blocked(run(nextPageTable(text))));
  });
}
test("retain a titled entry after a grade table on another page", () => {
  const r = run(nextPageTable("가상 교양: 해당사항 없음"));
  assert.equal(blocked(r), false);
  assert.equal(r.data.activities.find((a) => a.subject === "가상 교양").text, "해당사항 없음");
});
test("a lone notice without a new table is not silently removed", () => {
  const f = ruledRecordFixture();
  f.pages[2].items.find((i) => i.text.startsWith("추가 탐구")).text = "해당사항 없음";
  const r = run(f);
  assert.ok(blocked(r) || r.data.activities.some((a) => a.text.includes("해당사항 없음")));
});

// A complete main table can break immediately before its numeric total.
// The new page repeats the schema and contains no course between it and the total.
function totalOnlyPage({ value = "7", shift = 0.62, gap = 0 } = {}) {
  const f = noted(),
    p = f.pages[1],
    next = extraPage(f, 2);
  const move = (item, dy) => ({ ...item, y: item.y + dy });
  const lift = (r, dy) => ({ ...r, y0: r.y0 + dy, y1: r.y1 + dy });
  for (const v of p.items) {
    if (v.y >= 0.105 && v.y < 0.16) next.items.push(move(v, -0.035));
    if (v.y >= 0.27 && v.y < 0.92) {
      const item = move(v, -0.145 + gap);
      if (v.y === 0.2745 && v.text === "7") item.text = value;
      next.items.push(item);
    }
  }
  for (const r of p.structure.rules) {
    const top = Math.min(r.y0, r.y1),
      bottom = Math.max(r.y0, r.y1);
    if (top >= 0.105 && bottom <= 0.16) next.structure.rules.push(lift(r, -0.035));
    if (top >= 0.27 && top < 0.92) next.structure.rules.push(lift(r, -0.145 + gap));
  }
  p.items = p.items
    .filter((v) => v.y < 0.27 || v.y >= 0.92)
    .map((v) => (v.y >= 0.105 && v.y < 0.27 ? move(v, shift) : v));
  p.structure.rules = p.structure.rules
    .filter((r) => Math.max(r.y0, r.y1) <= 0.27 || Math.min(r.y0, r.y1) >= 0.92)
    .map((r) =>
      Math.min(r.y0, r.y1) >= 0.105 && Math.max(r.y0, r.y1) <= 0.27 ? lift(r, shift) : r,
    );
  return f;
}
test("G5: repeated header adjoining a numeric total closes the prior main table", () => {
  const f = totalOnlyPage();
  assert.ok(blocked(original(f.pages, f.context)));
  const r = run(f);
  assert.deepEqual(
    r.issues.filter((i) => i.severity === "blocking").map((i) => i.code),
    [],
  );
  const baseline = run(noted());
  assert.deepEqual(
    r.data.grades.map((x) => [x.subject, x.credits]),
    baseline.data.grades.map((x) => [x.subject, x.credits]),
  );
  assert.deepEqual(
    r.data.activities.map((x) => x.text),
    baseline.data.activities.map((x) => x.text),
  );
});
for (const [name, opts] of [
  ["gap", { gap: 0.01 }],
  ["wrong total", { value: "8" }],
  ["not at page foot", { shift: 0 }],
  ["unreadable", { value: "?" }],
]) {
  test("G5: refuse an unproved summary on a new page: " + name, () => {
    const r = run(totalOnlyPage(opts));
    assert.ok(blocked(r));
    assert.ok(!r.data.grades.some((x) => x.subject === "가상 수학"));
  });
}

async function loadMaskedDraft() {
  const candidate = localLayoutCandidate({ root, enabled: true, maskCreativeName: true });
  candidate.configResolved({ command: "serve", server: { hmr: false } });
  const source = candidate.transform(src, id).code;
  const handle = registerHooks({
    load(url, ctx, next) {
      if (url.endsWith("/neis-parser.ts?p8-local-mask"))
        return { shortCircuit: true, format: "module-typescript", source };
      return next(url, ctx);
    },
  });
  const { parseNativeRecord } =
    await import("../lib/trace/record-extract/neis-parser.ts?p8-local-mask").finally(() =>
      handle.deregister(),
    );
  return (f) => parseNativeRecord(f.pages, f.context);
}
const draft = await loadMaskedDraft();
function creativeName(transform) {
  const f = ruledRecordFixture();
  const name = f.context.expectedIdentity.name;
  f.pages[0].items.find((i) => i.text === "질문을 정리함.").text = transform(name);
  return f;
}
test("G5: a masked creative draft is opt-in and requires source-bound acknowledgement", async () => {
  const f = creativeName((n) => "탐구 " + n + " 및 " + n + ".");
  assert.ok(blocked(run(f)));
  assert.throws(() => localLayoutCandidate({ root, enabled: false, maskCreativeName: true }));
  assert.throws(() => localLayoutCandidate({ root, enabled: true, maskCreativeName: "yes" }));
  const r = draft(f);
  assert.equal(blocked(r), false);
  assert.ok(!JSON.stringify(r).includes(f.context.expectedIdentity.name));
  const row = r.data.activities.find((a) => a.text.includes("[이름 가림]"));
  assert.ok(row);
  assert.equal(row.text.split("[이름 가림]").length, 3);
  const alerts = r.issues.filter((v) => v.path.endsWith("/redacted_name"));
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].severity, "warning");
  assert.equal(alerts[0].path, "activities/" + row.id + "/redacted_name");
  assert.ok(alerts[0].sources.length > 0);
  assert.deepEqual(alerts[0].sources, row.sourceRef);
  const { warningConfirmationKeys } = await import("../lib/trace/record-extract/review.ts");
  assert.ok(warningConfirmationKeys(r).some((k) => k.endsWith("/redacted_name")));
  assert.deepEqual(draft(noted()), run(noted()));
});
test("G5: masking cannot release ambiguous, split or non-creative identity matches", () => {
  for (const change of [
    (n) => n.slice(0, 1) + " " + n.slice(1),
    (n) => "가" + n,
    (n) => n + "학생",
    (n) => n,
    (n) => n + " " + n.slice(0, 1) + "·" + n.slice(1),
    (n) => "[이름 가림] " + n,
  ]) {
    const r = draft(creativeName(change));
    assert.ok(blocked(r));
    assert.equal(r.data.activities.length, 0);
  }
  const f = creativeName((n) => "탐구 " + n + ".");
  f.pages[2].items.find((t) => t.text.startsWith("동료의")).text = f.context.expectedIdentity.name;
  const r = draft(f);
  assert.ok(blocked(r));
  assert.equal(r.data.activities.length, 0);
  assert.ok(!JSON.stringify(r).includes(f.context.expectedIdentity.name));
});

test("G5: a valid digest and full field review cannot replace the redaction acknowledgement", async () => {
  const f = creativeName((n) => "탐구 참여자 " + n + ".");
  const { data, issues } = draft(f);
  const review = await import("../lib/trace/record-extract/review.ts");
  const ref = data.activities[0].sourceRef[0];
  const input = {
    attachmentId: ref.attachmentId,
    sha256: ref.sha256,
    extractorVersion: ref.extractorVersion,
    layoutVersion: ref.layoutVersion,
    issues,
    review: {
      confirmedFields: review.requiredExtractionFields(data),
      sampledRows: await review.requiredSampleRows(data),
      excludedRows: [],
      acknowledgedWarnings: [],
    },
  };
  const warnings = review.warningConfirmationKeys(input);
  assert.ok(warnings.some((k) => k.endsWith("/redacted_name")));
  input.review.acknowledgedWarnings = warnings.filter((k) => !k.endsWith("/redacted_name"));
  input.candidateDigest = await review.extractionCandidateDigest(data, input);
  await assert.rejects(review.validateExtractionReview(data, input), /경고/);
  input.review.acknowledgedWarnings = warnings;
  input.candidateDigest = await review.extractionCandidateDigest(data, input);
  await review.validateExtractionReview(data, input);
});

test("G7: warning groups distinguish masking, missing records and length checks without disclosing text", async () => {
  const { warningGroup, warningSummary } = await import("../lib/trace/record-extract/warnings.ts");
  const { data, issues } = draft(creativeName((name) => "탐구 " + name + "."));
  const mask = issues.find((i) => i.path.endsWith("/redacted_name"));
  const rows = data.activities.map((a) => a.kind);
  const testIssues = [
    mask,
    { ...mask, path: "sections/6" },
    { ...mask, code: "ATTENDANCE_INCOMPLETE", path: "attendance/1" },
    ...["creative", "subject", "behavior", "individual"].map((kind, index) => ({
      ...mask,
      code: "TEXT_LENGTH_EXCEEDED",
      path: "activities/" + index,
    })),
    { ...mask, code: "REMARK_UNRESOLVED", path: "grades/example/remark" },
    { ...mask, code: "ROW_SCALE_EXCEPTION", path: "grades/1" },
  ];
  const kinds = ["creative", "subject", "behavior", "individual"];
  assert.equal(warningGroup(mask, rows), "masked");
  assert.deepEqual(
    testIssues.map((i) => warningGroup(i, kinds)),
    [
      "masked",
      "clubBlank",
      "attendance",
      "creative",
      "subject",
      "behavior",
      "individual",
      "remark",
      "scale",
    ],
  );
  assert.equal(
    warningGroup({ ...mask, code: "TEXT_LENGTH_EXCEEDED", path: "activities/9" }, kinds),
    "length",
  );
  const counts = warningSummary([...testIssues, mask, { ...mask, severity: "blocking" }], kinds);
  assert.equal(counts.masked, 2);
  assert.equal(
    Object.values(counts).reduce((a, b) => a + b, 0),
    10,
  );
  assert.ok(!JSON.stringify(counts).includes(mask.path));
});

test("G7: a recomputed digest cannot detach the mask, forge its source or restore a name", async () => {
  const f = creativeName((name) => "탐구 " + name + ".");
  const name = f.context.expectedIdentity.name;
  const review = await import("../lib/trace/record-extract/review.ts");
  async function submit(change) {
    const { data, issues } = structuredClone(draft(f));
    const row = data.activities.find((a) => a.text.includes("[이름 가림]"));
    const alert = issues.find((i) => i.path.endsWith("/redacted_name"));
    const ref = row.sourceRef[0];
    change(row, alert, issues);
    const input = {
      attachmentId: ref.attachmentId,
      sha256: ref.sha256,
      extractorVersion: ref.extractorVersion,
      layoutVersion: ref.layoutVersion,
      issues,
      review: {
        confirmedFields: review.requiredExtractionFields(data),
        sampledRows: await review.requiredSampleRows(data),
        excludedRows: [],
        acknowledgedWarnings: review.warningConfirmationKeys({ issues }),
      },
    };
    input.candidateDigest = await review.extractionCandidateDigest(data, input);
    await review.validateExtractionReview(data, input, name);
  }
  await submit(() => {});
  const remove = (_, alert, issues) => issues.splice(issues.indexOf(alert), 1);
  for (const mutate of [
    remove,
    (_, alert, issues) => issues.push(structuredClone(alert)),
    (_, alert) => {
      alert.sources = [];
    },
    (_, alert) => {
      alert.path = "activities/other/redacted_name";
    },
    (_, alert) => {
      alert.code = "ROW_SCALE_EXCEPTION";
    },
    (row) => {
      row.text = "활동을 정리했다.";
    },
    (row) => {
      row.text = "[이름 가림]";
    },
    (row) => {
      row.text += " " + name;
    },
    ...[name, [...name].join(" · "), [...name].join("\u200b")].map((value) => (row, ...rest) => {
      remove(row, ...rest);
      row.text = "탐구 " + value + ".";
    }),
  ])
    await assert.rejects(submit(mutate), /가림/);
});
