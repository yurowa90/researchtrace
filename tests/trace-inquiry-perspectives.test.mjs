import assert from "node:assert/strict";
import test from "node:test";
import { patternById } from "../lib/trace/inquiry-links.ts";
import { inquiryPerspectives } from "../lib/trace/inquiry-perspectives.ts";

const judgment = (evidenceId, activityId, verdict) => ({
  evidenceId,
  activityId,
  verdict,
  reason: "가상 판단 " + verdict,
  question: "가상 질문 " + verdict,
});
const layer = (id, judgments) => ({
  id,
  authorId: "author-" + id,
  authorName: "가상 교사",
  title: "가상 지도 " + id,
  status: "shared",
  dataRevision: 7,
  judgments,
  nodes: [],
  edges: [],
});
const left = layer("left", [judgment("e1", "03-02", "fit"), judgment("e2", "03-02", "hold")]);
const right = layer("right", [
  judgment("e2", "03-02", "missed"),
  judgment("e1", "03-02", "reject"),
  judgment("e1", "03-01", "fit"),
  judgment("e3", "03-02", "fit"),
]);

test("G12 compares exact evidence and activity pairs, keeping each teacher's words and the catalog prompt separate", () => {
  const input = structuredClone([left, right]);
  const rows = inquiryPerspectives(input);
  assert.deepEqual(
    rows.map((r) => [r.revision, r.evidenceId, r.activity.id]),
    [
      [7, "e1", "03-02"],
      [7, "e2", "03-02"],
    ],
  );
  for (const [i, row] of rows.entries()) {
    assert.equal(row.prompt, patternById.get("3-B").question);
    assert.deepEqual(
      row.perspectives.map((p) => [p.layerId, p.authorName, p.title, p.judgment]),
      [
        [left.id, left.authorName, left.title, left.judgments[i]],
        [right.id, right.authorName, right.title, right.judgments[1 - i]],
      ],
    );
  }
  assert.deepEqual(input, [left, right]);
});

test("G12 requires exactly two distinct shared maps by different authors with the same unretracted revision", () => {
  for (const layers of [[], [left], [left, right, left], [left, left]]) {
    assert.deepEqual(inquiryPerspectives(layers), []);
  }
  for (const change of [
    { id: left.id },
    { authorId: left.authorId },
    { status: "draft" },
    { dataRevision: 8 },
    { retracted: true },
    { judgments: undefined },
    { judgments: [] },
  ]) {
    const other = { ...right, ...change };
    assert.deepEqual(inquiryPerspectives([left, other]), []);
    assert.deepEqual(inquiryPerspectives([other, left]), []);
  }
});

test("G12 never pairs unrelated, empty or unknown references to generate a counseling prompt", () => {
  assert.deepEqual(inquiryPerspectives([left, layer("other", right.judgments.slice(2))]), []);
  for (const item of [judgment("", "03-02", "fit"), judgment("e1", "unknown", "fit")]) {
    assert.deepEqual(inquiryPerspectives([layer("a", [item]), layer("b", [item])]), []);
  }
});
