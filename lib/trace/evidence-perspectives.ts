import type { MapLayer, MapNode } from "./record-map-model";
export type EvidencePerspective = {
  revision: number;
  evidenceId: string;
  perspectives: { layerId: string; authorName: string; title: string; nodes: MapNode[] }[];
};
/** Group exact source references only; no semantic matching or interpretation synthesis. */
export function evidencePerspectives(layers: MapLayer[]): EvidencePerspective[] {
  const distinct = [...new Map(layers.map((layer) => [layer.id, layer])).values()];
  const groups = new Map<string, EvidencePerspective>();
  for (const layer of distinct) {
    for (const node of layer.nodes) {
      for (const evidenceId of new Set(node.evidenceIds)) {
        const key = JSON.stringify([layer.dataRevision, evidenceId]);
        let group = groups.get(key);
        if (!group) {
          group = { revision: layer.dataRevision, evidenceId, perspectives: [] };
          groups.set(key, group);
        }
        let perspective = group.perspectives.find((item) => item.layerId === layer.id);
        if (!perspective) {
          perspective = {
            layerId: layer.id,
            authorName: layer.authorName,
            title: layer.title,
            nodes: [],
          };
          group.perspectives.push(perspective);
        }
        perspective.nodes.push(node);
      }
    }
  }
  return [...groups.values()].filter((group) => group.perspectives.length > 1);
}
