import test from "node:test";
import assert from "node:assert/strict";
import { portfolioOverview } from "../app/school/portfolio-overview.ts";

const record = (year, kind, createdAt = "2026-02-28T16:00:00Z") => ({
  year,
  kind,
  createdAt,
  updatedAt: "2026-05-01T11:04:00Z",
  body: "가상 본문",
  authorName: "가상 작성자",
});
const records = [
  record(2025, "question"),
  record(2026, "activity"),
  record(2026, "plan"),
  record(2026, "activity", "2026-02-26T00:00:00Z"),
  record(2025, "feedback"),
];

test("G28 groups by assigned year, counts each record once and uses creation time in Korea", () => {
  const { years, groups, entries } = portfolioOverview(records, "", "");
  assert.deepEqual(years, [2026, 2025]);
  assert.deepEqual(entries, records);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].year, 2026);
  assert.equal(groups[0].counts.activity, 2);
  assert.equal(groups[0].latest.activity, "2026.03.01");
  assert.equal(groups[0].counts.feedback, 0);
  assert.equal(groups[1].counts.feedback, 1);
  assert.equal(groups[1].counts.question, 1);
  assert.doesNotMatch(JSON.stringify(groups), /가상 본문|가상 작성자|미제출|누락/);
});

test("G28 kind filters only the original ordered list, year scopes the full breakdown", () => {
  const filtered = portfolioOverview(records, "2026", "activity");
  assert.deepEqual(filtered.entries, [records[1], records[3]]);
  assert.equal(filtered.groups.length, 1);
  assert.equal(filtered.groups[0].counts.plan, 1);
  assert.equal(filtered.groups[0].counts.reflection, 0);
  assert.match(filtered.groups[0].prompt, /성찰/);
  assert.deepEqual(portfolioOverview(records, "", "feedback").entries, [records[4]]);
  const none = portfolioOverview(records, "2026", "feedback");
  assert.deepEqual(none.entries, []);
  assert.deepEqual(none.groups, filtered.groups);
});

test("G28 empty and removed years never widen the selected print range or retain withdrawn feedback", () => {
  assert.deepEqual(portfolioOverview([], "", ""), { years: [], groups: [], entries: [] });
  const refreshed = portfolioOverview(records.slice(1, 4), "2025", "feedback");
  assert.deepEqual(refreshed, { years: [2026], groups: [], entries: [] });
  const [only] = portfolioOverview([record(2024, "feedback", "invalid")], "", "").groups;
  assert.equal(only.counts.plan, 0);
  assert.equal(only.latest.feedback, "시각 확인 필요");
  assert.match(only.prompt, /피드백/);
  assert.doesNotMatch(only.prompt, /연결된|미제출|누락|완료/);
});
