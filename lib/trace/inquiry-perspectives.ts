import { catalog, patternById } from "./inquiry-links";
import type { MapLayer } from "./record-map-model";

const activities = new Map(catalog.map((a) => [a.id, a]));

// The parent supplies saved layers from one student's authorized board.
export function inquiryPerspectives(layers: MapLayer[]) {
  const [left, right] = layers;
  if (
    layers.length !== 2 ||
    left.id === right.id ||
    left.authorId === right.authorId ||
    left.dataRevision !== right.dataRevision ||
    layers.some((layer) => layer.status !== "shared" || layer.retracted)
  )
    return [];

  const others = new Map(
    right.judgments?.map((j) => [JSON.stringify([j.evidenceId, j.activityId]), j]),
  );
  return (left.judgments ?? []).flatMap((judgment) => {
    const { evidenceId, activityId } = judgment;
    const other = others.get(JSON.stringify([evidenceId, activityId]));
    const activity = activities.get(activityId);
    const prompt = activity && patternById.get(activity.pattern)?.question;
    if (!evidenceId || !other || !activity || !prompt) return [];
    return [
      {
        revision: left.dataRevision,
        evidenceId,
        activity,
        prompt,
        perspectives: [
          { layerId: left.id, authorName: left.authorName, title: left.title, judgment },
          { layerId: right.id, authorName: right.authorName, title: right.title, judgment: other },
        ],
      },
    ];
  });
}
