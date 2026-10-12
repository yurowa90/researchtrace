/** A visible, direct neighborhood only. Never recover hidden nodes or inferred links. */
export function mapNeighborhood<
  N extends { id: string },
  E extends { source: string; target: string },
>(nodes: N[], edges: E[], center: string | null): { nodes: N[]; edges: E[] } {
  const visible = new Set(nodes.map((node) => node.id));
  if (!center || !visible.has(center)) return { nodes: [], edges: [] };
  const incident = edges.filter(
    (edge) =>
      (edge.source === center || edge.target === center) &&
      visible.has(edge.source) &&
      visible.has(edge.target),
  );
  const ids = new Set([center]);
  for (const edge of incident) {
    ids.add(edge.source);
    ids.add(edge.target);
  }
  return { nodes: nodes.filter((node) => ids.has(node.id)), edges: incident };
}
