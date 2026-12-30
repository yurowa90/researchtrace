import test from "node:test";
import assert from "node:assert/strict";
import { inquiryIssues } from "../app/school/inquiry-issues.ts";

const layer = (id, verdicts) => ({
  id,
  authorId: "teacher-" + id,
  authorName: "가상 교사 " + id,
  title: "가상 지도 " + id,
  status: "shared",
  dataRevision: 1,
  judgments: verdicts.map((verdict, i) => ({
    evidenceId: "e" + i,
    activityId: "03-02",
    verdict,
    reason: id + "의 근거 " + i,
    question: i === 1 || (id === "b" && i === 3) ? " " : id + "의 질문 " + i,
  })),
});

function maps() {
  return [
    layer("a", ["fit", "missed", "hold", "fit", "hold", "reject"]),
    layer("b", ["fit", "missed", "hold", "reject", "missed", "reject"]),
  ];
}

test("G27 prioritize different choices, holds and missed recommendations without changing teacher input", () => {
  const input = maps();
  const rows = inquiryIssues(input);
  assert.deepEqual(
    rows.map(({ evidenceId, topics }) => [evidenceId, topics]),
    [
      ["e3", ["different"]],
      ["e4", ["different", "hold", "missed"]],
      ["e2", ["hold"]],
      ["e1", ["missed", "noQuestion"]],
      ["e0", []],
      ["e5", []],
    ],
  );
  assert.deepEqual(input, maps());
  for (const row of rows) {
    assert.deepEqual(
      row.perspectives.map((p) => p.judgment),
      input.map((entry) => entry.judgments.find((j) => j.evidenceId === row.evidenceId)),
    );
    assert.ok(row.prompt);
  }
});

test("G27 a missing optional question belongs to the pair only when both are blank", () => {
  const input = maps();
  input[0].judgments[0].question = "";
  input[1].judgments[0].question = "";
  input[0].judgments[1].question = "같은 조건에서 확인했나요?";
  const rows = inquiryIssues(input);
  assert.deepEqual(rows.find((r) => r.evidenceId === "e0").topics, ["noQuestion"]);
  assert.deepEqual(rows.find((r) => r.evidenceId === "e1").topics, ["missed"]);
});

test("G27 topics never cross a comparison, revision, teacher or sharing boundary", () => {
  const [a, b] = maps();
  for (const change of [
    { retracted: true },
    { status: "draft" },
    { dataRevision: 2 },
    { authorId: a.authorId },
    { judgments: b.judgments.map((item) => ({ ...item, activityId: "03-03" })) },
    { judgments: b.judgments.map((item) => ({ ...item, evidenceId: item.evidenceId + "-x" })) },
  ]) {
    assert.deepEqual(inquiryIssues([a, { ...b, ...change }]), []);
  }
  assert.deepEqual(inquiryIssues([a]), []);
  assert.deepEqual(inquiryIssues([a, b, a]), []);
});
