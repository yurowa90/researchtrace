import assert from "node:assert/strict";
import { test } from "node:test";
import { filterMapNodes } from "../lib/trace/map-review-filters.ts";
test("map review filters combine exact status and reference presence with existing search, kind and year", () => {
  const nodes = ["unreviewed", "confirmed", "edited", "excluded"].map((reviewStatus, i) => ({
    id: String(i),
    label: "가상 탐구",
    note: "조건 비교",
    type: "activity",
    grade: i === 3 ? null : 2,
    reviewStatus,
    evidenceIds: i % 2 ? ["source"] : [],
  }));
  const initial = structuredClone(nodes);
  for (const status of ["unreviewed", "confirmed", "edited", "excluded"])
    assert.deepEqual(
      filterMapNodes(nodes, { status }).map((n) => n.reviewStatus),
      [status],
    );
  assert.deepEqual(
    filterMapNodes(nodes, { evidence: "missing" }).map((n) => n.id),
    ["0", "2"],
  );
  assert.deepEqual(
    filterMapNodes(nodes, { evidence: "linked" }).map((n) => n.id),
    ["1", "3"],
  );
  assert.equal(filterMapNodes(nodes, { status: "edited", evidence: "linked" }).length, 0);
  assert.equal(
    filterMapNodes(nodes, {
      status: "edited",
      evidence: "missing",
      query: " 조건 ",
      type: "activity",
      grade: "2",
    }).length,
    1,
  );
  assert.equal(filterMapNodes(nodes, { grade: "unset", evidence: "linked" }).length, 1);
  assert.equal(filterMapNodes(nodes, { query: "없는 단어" }).length, 0);
  assert.deepEqual(filterMapNodes(nodes, {}), nodes);
  assert.deepEqual(nodes, initial);
});
