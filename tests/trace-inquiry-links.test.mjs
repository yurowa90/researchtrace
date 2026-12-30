import test from "node:test";
import assert from "node:assert/strict";
import {
  catalog,
  patterns,
  rankActivities,
  studentNotes,
  proposeChain,
} from "../lib/trace/inquiry-links.ts";
import { mapLayerSchema } from "../lib/trace/record-map-service.ts";

const subject = {
  id: "e1",
  kind: "subject",
  subject: "과학탐구실험1",
  grade: 1,
  semester: 1,
  text: "같은 높이에서 공을 떨어뜨려 바닥별로 되튀는 높이를 관찰했다.",
};
const draft = { dataRevision: 2, title: "가상 지도", status: "draft", nodes: [], edges: [] };
const act = catalog.find((a) => a.id === "03-02");

test("G10 catalog links 105 unique activities in seven tracks to 21 patterns and exceptions", () => {
  assert.equal(catalog.length, 105);
  assert.equal(new Set(catalog.map((a) => a.id)).size, 105);
  assert.equal(patterns.length, 21);
  assert.deepEqual(new Set(catalog.map((a) => a.pattern)), new Set(patterns.map((p) => p.id)));
  for (let g = 1; g <= 7; g++)
    assert.equal(catalog.filter((a) => a.id.startsWith("0" + g + "-")).length, 15);
  for (const a of catalog)
    assert.ok(a.track && a.title && a.subject && a.standard && a.exclusion && a.criterion);
  for (const p of patterns) assert.ok(p.need && p.hold && p.question && p.steps);
  assert.equal(act.pattern, "3-B");
  const pair = catalog.filter((a) => ["03-08", "05-06"].includes(a.id));
  assert.equal(pair[0].standard, pair[1].standard);
  assert.notEqual(pair[0].pattern, pair[1].pattern);
});
test("G10 lexical matches show actual clues only, no implied skill or guessed activity", () => {
  const hits = rankActivities(subject);
  assert.equal(hits[0].activity.id, "03-02");
  assert.ok(hits[0].terms.includes("높이"));
  assert.ok(hits[0].terms.every((t) => subject.text.includes(t)));
  assert.deepEqual(rankActivities({ ...subject, text: "교과 활동을 수행했다." }), []);
  assert.deepEqual(rankActivities({ ...subject, kind: "creative" }), []);
});
test("G10 comparison keeps only current student's research notes", () => {
  const entries = [
    "plan",
    "activity",
    "reflection",
    "question",
    "feedback",
    "counseling",
    "grades",
    "analysis",
  ].map((kind, i) => ({
    kind,
    authorId: "a",
    id: String(i),
    body: "가상 기록",
    title: kind,
    year: 2026,
    sharedWith: ["secret"],
  }));
  const notes = studentNotes("a", [...entries, { ...entries[0], authorId: "b" }]);
  assert.deepEqual(
    notes.map((n) => n.kind),
    ["plan", "activity", "reflection", "question"],
  );
  assert.equal(JSON.stringify(notes).includes("secret"), false);
  assert.deepEqual(studentNotes(null, entries), []);
});
test("G10 proposed chain is an explicit draft, bounded, duplicate safe and anchored only in subject evidence", () => {
  const result = proposeChain(draft, subject, act, "조건을 바꾼 이유 확인");
  assert.ok(result);
  assert.equal(result.nodes.length, 3);
  assert.equal(result.edges.length, 2);
  assert.ok(mapLayerSchema.safeParse(result).success);
  for (const n of [...result.nodes, ...result.edges]) {
    assert.deepEqual(n.evidenceIds, ["e1"]);
    assert.equal(n.reviewStatus, "unreviewed");
  }
  assert.ok(result.nodes.some((n) => n.label.includes("3-B")));
  assert.equal(JSON.stringify(result).includes(subject.text), false);
  assert.equal(draft.nodes.length, 0);
  for (const d of [
    result,
    { ...draft, status: "shared" },
    { ...draft, nodes: Array(78).fill(result.nodes[0]) },
    { ...draft, edges: Array(119).fill(result.edges[0]) },
  ])
    assert.equal(proposeChain(d, subject, act, "검토"), null);
  assert.equal(proposeChain(draft, subject, act, " "), null);
  assert.equal(proposeChain(draft, { ...subject, kind: "behavior" }, act, "검토"), null);
});

test("G10 nested words in one span do not count as independent clues", () => {
  const find = (text) =>
    rankActivities({ ...subject, subject: "국어", text }).some((h) => h.activity.id === "02-06");
  assert.equal(find("비공식"), false);
  assert.equal(find("비공식 창구와 공식 창구"), true);
});

test("G10 same-page inquiry links require the same topic clues on both sides and never promote a plan to evidence", async () => {
  const { researchOverlap } = await import("../lib/trace/inquiry-links.ts");
  const note = { kind: "plan", body: "탄성과 높이를 조사할 계획이다.", title: "다음 활동" };
  const row = { ...subject, text: "높이에 따른 탄성 차이를 분석했다." };
  assert.deepEqual(researchOverlap(row, note, act).sort(), ["높이", "탄성"]);
  assert.deepEqual(researchOverlap(row, { ...note, body: "다음 달에 다시 측정한다." }, act), []);
  assert.deepEqual(researchOverlap({ ...row, kind: "creative" }, note, act), []);
});
