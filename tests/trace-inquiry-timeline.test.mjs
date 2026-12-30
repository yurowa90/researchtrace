import assert from "node:assert/strict";
import test from "node:test";
import { questionTimeline } from "../lib/trace/inquiry-timeline.ts";

const question = (id, year, title = "빛의 경로") => ({
  id,
  year,
  kind: "question",
  title,
  body: "가상 질문 " + id,
  revision: 1,
});
const notes = [
  question("c", 2026),
  { ...question("b", 2024), revision: 5 },
  { ...question("d", 2025), kind: "reflection" },
  question("a", 2024),
];

test("G12 groups questions by year, keeping page order within years and distinguishing equal titles", () => {
  const { years, options, pair } = questionTimeline(notes, "", "");
  assert.deepEqual(years, [
    {
      year: 2024,
      questions: [
        { id: "b", label: "2024년 · 빛의 경로 (1)" },
        { id: "a", label: "2024년 · 빛의 경로 (2)" },
      ],
    },
    { year: 2026, questions: [{ id: "c", label: "2026년 · 빛의 경로" }] },
  ]);
  assert.deepEqual(options, []);
  assert.deepEqual(pair, []);
  assert.deepEqual(
    notes.map((n) => n.id),
    ["c", "b", "d", "a"],
  );
});

test("G12 only pairs explicitly selected questions from different years and reads current bodies", () => {
  const { options, pair } = questionTimeline(notes, "a", "");
  assert.deepEqual(options, [{ id: "c", label: "2026년 · 빛의 경로" }]);
  assert.deepEqual(pair, []);
  for (const [first, second] of [
    ["a", "a"],
    ["b", "a"],
    ["d", "a"],
    ["c", "d"],
    ["", "b"],
  ]) {
    assert.deepEqual(questionTimeline(notes, first, second).pair, []);
  }
  const updated = [{ ...notes[0], body: "수정한 질문\n둘째 줄", revision: 2 }, ...notes.slice(1)];
  assert.deepEqual(questionTimeline(updated, "a", "c").pair, [
    { id: "a", label: "2024년 · 빛의 경로 (2)", body: "가상 질문 a" },
    { id: "c", label: "2026년 · 빛의 경로", body: "수정한 질문\n둘째 줄" },
  ]);
  for (const removed of ["a", "c"]) {
    assert.deepEqual(
      questionTimeline(
        notes.filter((n) => n.id !== removed),
        "a",
        "c",
      ).pair,
      [],
    );
  }
});

test("G12 omits missing, ambiguous or non-question entries even when selected", () => {
  const invalid = [
    question(" ", 2026),
    question("b", 2024),
    question("b", 2026),
    question("c", 2025),
    { ...question("c", 2025), kind: "plan" },
    { ...question("a", 2024), kind: "activity" },
    question("unknown", 0),
  ];
  for (const page of [invalid, []]) {
    assert.deepEqual(questionTimeline(page, "b", "c"), { years: [], options: [], pair: [] });
  }
});
