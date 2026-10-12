import type { MapNode } from "./record-map-model";
type Filters = {
  query?: string;
  type?: string;
  grade?: string;
  status?: string;
  evidence?: string;
};
/** Display filters only. Reference presence is taken from the map's own revision. */
export function filterMapNodes(nodes: MapNode[], filters: Filters): MapNode[] {
  const search = filters.query?.trim().toLocaleLowerCase() || "";
  return nodes.filter(
    (node) =>
      (!filters.type || node.type === filters.type) &&
      (!filters.grade ||
        (filters.grade === "unset" ? node.grade === null : node.grade === Number(filters.grade))) &&
      (!filters.status || node.reviewStatus === filters.status) &&
      (!filters.evidence ||
        (filters.evidence === "linked"
          ? node.evidenceIds.length > 0
          : filters.evidence === "missing" && node.evidenceIds.length === 0)) &&
      (!search || `${node.label} ${node.note}`.toLocaleLowerCase().includes(search)),
  );
}
