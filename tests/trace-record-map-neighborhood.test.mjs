import assert from "node:assert/strict";
import { test } from "node:test";
import { mapNeighborhood } from "../lib/trace/record-map-neighborhood.ts";
test("neighborhood keeps only visible direct incident edges, their direction and distinct nodes", () => {
  const nodes = ["a", "b", "c", "d"].map((id) => ({ id }));
  const edges = [
    { id: "ab", source: "a", target: "b" },
    { id: "ca", source: "c", target: "a" },
    { id: "bd", source: "b", target: "d" },
    { id: "bc", source: "b", target: "c" },
    { id: "ba", source: "b", target: "a" },
    { id: "hidden", source: "a", target: "hidden" },
  ];
  const result = mapNeighborhood(nodes, edges, "a");
  assert.deepEqual(
    result.nodes.map((n) => n.id),
    ["a", "b", "c"],
  );
  assert.deepEqual(result.edges, [edges[0], edges[1], edges[4]]);
  assert.deepEqual(mapNeighborhood(nodes.slice(0, 1), edges, "a"), {
    nodes: [nodes[0]],
    edges: [],
  });
  assert.deepEqual(mapNeighborhood(nodes.slice(1), edges, "a"), { nodes: [], edges: [] });
  assert.deepEqual(mapNeighborhood([], [], null), { nodes: [], edges: [] });
  assert.deepEqual(mapNeighborhood(nodes, [], "d"), { nodes: [nodes[3]], edges: [] });
});
