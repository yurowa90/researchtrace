import assert from "node:assert/strict";
import { test } from "node:test";
import { evidencePaths } from "../lib/trace/g36-evidence-paths.ts";

const node = (id, type, ...evidenceIds) => ({
  id,
  type,
  label: id,
  note: "검토 이유",
  evidenceIds,
  reviewStatus: "confirmed",
});
const link = (source, target, reviewStatus = "edited") => ({
  id: source + target,
  source,
  target,
  reviewStatus,
  rationale: "교사 해석",
  evidenceIds: ["s"],
});
const nodes = [
  node("a", "activity", "s", "g"),
  node("b", "concept", "s"),
  node("c", "question", "s"),
  node("d", "interest", "r"),
  node("e", "interest", "far"),
];
const edges = [link("a", "b"), link("c", "b"), link("c", "d", "unreviewed"), link("d", "e")];
const data = {
  grades: [{ id: "g", grade: 1, semester: 1, subject: "화학", subjectGroup: "과학" }],
  activities: [
    { id: "s", grade: 1, semester: null, kind: "subject", subject: "화학", text: "비공개 본문" },
    { id: "r", grade: 2, semester: 2, kind: "creative", area: "진로활동" },
    { id: "far", grade: 3, kind: "creative", area: "진로활동" },
  ],
};
test("G36 follows visible evidence to three hops and preserves reverse arrows and pending proposals", () => {
  const paths = evidencePaths(nodes, edges, "a", data);
  assert.deepEqual(
    paths.map((p) => p.node.id),
    ["a", "c", "d"],
  );
  assert.deepEqual(
    paths[0].sources.map((s) => s.label),
    ["1학년 화학 세특", "1학년 1학기 화학 교과 성적"],
  );
  assert.deepEqual(
    paths[1].steps.map((s) => [s.node.id, s.reverse]),
    [
      ["b", false],
      ["c", true],
    ],
  );
  assert.equal(paths[1].reviewed, true);
  assert.equal(paths[2].reviewed, false);
  assert.deepEqual(paths[2].sources, [{ id: "r", label: "2학년 2학기 진로활동" }]);
  assert.ok(!JSON.stringify(paths).includes("비공개 본문"));
});
test("G36 skips excluded or filtered nodes, hidden edges, and unconnected records", () => {
  assert.deepEqual(evidencePaths(nodes, edges, "missing", data), []);
  for (const rows of [
    nodes.filter((n) => n.id !== "b"),
    nodes.map((n) => (n.id === "b" ? { ...n, reviewStatus: "excluded" } : n)),
  ]) {
    assert.deepEqual(
      evidencePaths(rows, edges, "a", data).map((p) => p.node.id),
      ["a"],
    );
  }
  assert.deepEqual(
    evidencePaths(nodes, [link("a", "b", "excluded"), ...edges.slice(1)], "a", data).map(
      (p) => p.node.id,
    ),
    ["a"],
  );
});
test("G36 an interest alone cannot stand for career evidence, or missing proof for reviewed work", () => {
  const interest = node("진로활동", "interest", "unknown", "other");
  const [path] = evidencePaths([interest], [], interest.id, {
    ...data,
    activities: [{ id: "other", kind: "creative", area: "동아리활동" }],
  });
  assert.deepEqual(path.sources, []);
  assert.equal(path.reviewed, false);
  assert.deepEqual(evidencePaths([node("화학", "concept")], [], "화학", data), []);
});
test("G36 shortest visible connection wins, cycles do not duplicate nodes or source labels", () => {
  const paths = evidencePaths(nodes, [...edges, link("d", "a"), link("b", "a")], "a", data);
  assert.equal(paths.filter((p) => p.node.id === "d").length, 1);
  assert.equal(paths.find((p) => p.node.id === "d").steps.length, 1);
  assert.equal(paths.flatMap((p) => p.sources).filter((s) => s.id === "s").length, 1);
});

test("G36 a draft claiming confirmation still needs evidence for both ends of the connection", () => {
  const pair = [nodes[0], nodes[3]];
  const edge = link("a", "d");
  assert.equal(evidencePaths(pair, [edge], "a", data)[1].reviewed, false);
  assert.equal(
    evidencePaths(pair, [{ ...edge, evidenceIds: ["s", "r"] }], "a", data)[1].reviewed,
    true,
  );
});
