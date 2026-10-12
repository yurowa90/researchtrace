import assert from "node:assert/strict";
import { test } from "node:test";
import { evidencePerspectives } from "../lib/trace/evidence-perspectives.ts";
const node = (id, ids) => ({
  id,
  label: id,
  note: id,
  evidenceIds: ids,
  reviewStatus: "confirmed",
});
test("evidence comparisons use exact revision and reference, preserve authors and do not mutate layers", () => {
  const a = {
    id: "a",
    authorName: "가상 교사 A",
    title: "A",
    dataRevision: 1,
    nodes: [node("a1", ["same", "same"]), node("a2", ["only"])],
  };
  const b = {
    id: "b",
    authorName: "가상 교사 B",
    title: "B",
    dataRevision: 1,
    nodes: [node("b1", ["same"]), node("b2", ["same"])],
  };
  const input = structuredClone([a, b]);
  const rows = evidencePerspectives(input);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].revision, 1);
  assert.equal(rows[0].evidenceId, "same");
  assert.deepEqual(
    rows[0].perspectives.map((p) => [p.layerId, p.nodes.map((n) => n.id)]),
    [
      ["a", ["a1"]],
      ["b", ["b1", "b2"]],
    ],
  );
  assert.deepEqual(input, [a, b]);
  assert.deepEqual(evidencePerspectives([a, { ...b, dataRevision: 2 }]), []);
  assert.deepEqual(evidencePerspectives([a, a]), []);
  assert.deepEqual(evidencePerspectives([a]), []);
  assert.deepEqual(evidencePerspectives([]), []);
});
