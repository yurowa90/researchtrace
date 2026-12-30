import type { MapEdge, MapNode } from "./record-map-model";
import type { ReviewData } from "./review-model";

type Source = { id: string; label: string };
type Step = { edge: MapEdge; node: MapNode; reverse: boolean };
type Route = { node: MapNode; steps: Step[]; reviewed: boolean };

// Input is the visible subset of one map and its matching source revision.
// Search both directions but retain the author's original arrow for display.
export function evidencePaths(
  nodes: MapNode[],
  edges: MapEdge[],
  anchor: string,
  data: Pick<ReviewData, "activities" | "grades">,
) {
  const paths: (Route & { sources: Source[] })[] = [];
  const visible = new Map(nodes.filter((n) => n.reviewStatus !== "excluded").map((n) => [n.id, n]));
  const start = visible.get(anchor);
  if (!start) return paths;

  const sources = new Map<string, string>();
  const term = (row: { grade: number; semester: number | null }) =>
    `${row.grade}학년${row.semester ? " " + row.semester + "학기" : ""}`;
  for (const row of data.grades) sources.set(row.id, `${term(row)} ${row.subject} 교과 성적`);
  for (const row of data.activities) {
    if (row.kind === "subject") sources.set(row.id, `${term(row)} ${row.subject} 세특`);
    if (row.kind === "creative" && /^진로(활동)?$/u.test(row.area.replace(/\s/g, "")))
      sources.set(row.id, `${term(row)} 진로활동`);
  }
  const available = new Map([...data.activities, ...data.grades].map((row) => [row.id, row]));
  const reviewed = (item: MapNode | MapEdge) =>
    (item.reviewStatus === "confirmed" || item.reviewStatus === "edited") &&
    !!("note" in item ? item.note : item.rationale).trim() &&
    item.evidenceIds.length > 0 &&
    item.evidenceIds.every((id) => {
      const row = available.get(id);
      return (
        row &&
        (!("grade" in item) ||
          ((item.grade == null || row.grade === item.grade) &&
            (item.semester == null || row.semester === item.semester)))
      );
    });
  const queue: Route[] = [{ node: start, steps: [], reviewed: reviewed(start) }];
  const seen = new Set([anchor]);
  // Breadth-first traversal means the first explicit link to each row is the nearest.
  // In particular, a proposed chain can reuse the same source on every node.
  for (const route of queue) {
    const linked: Source[] = [];
    for (const id of route.node.evidenceIds) {
      const label = sources.get(id);
      if (label) {
        linked.push({ id, label });
        sources.delete(id);
      }
    }
    if (linked.length || route.node.type === "question" || route.node.type === "interest")
      paths.push({ ...route, sources: linked });
    if (route.steps.length === 3) continue;
    for (const edge of edges) {
      if (
        edge.reviewStatus === "excluded" ||
        (edge.source !== route.node.id && edge.target !== route.node.id)
      )
        continue;
      const reverse = edge.target === route.node.id;
      const node = visible.get(reverse ? edge.source : edge.target);
      if (!node || seen.has(node.id)) continue;
      seen.add(node.id);
      queue.push({
        node,
        steps: [...route.steps, { node, edge, reverse }],
        reviewed:
          route.reviewed &&
          reviewed(edge) &&
          reviewed(node) &&
          edge.evidenceIds.some((id) => route.node.evidenceIds.includes(id)) &&
          edge.evidenceIds.some((id) => node.evidenceIds.includes(id)),
      });
    }
  }
  return paths;
}
