import { activityClues, catalog, conceptNames, type Activity } from "@/lib/trace/inquiry-links";

// Compare only explicit catalog links. A shared standard can lead to different patterns.
export function relatedActivities(current: Activity) {
  const names = conceptNames(current);
  return catalog
    .flatMap((activity) => {
      if (activity.id === current.id) return [];
      const other = conceptNames(activity);
      const concepts = names.filter((name) => other.includes(name));
      const standard = current.standard === activity.standard;
      const pattern = current.pattern === activity.pattern;
      return standard || concepts.length || pattern
        ? [{ activity, standard, concepts, pattern }]
        : [];
    })
    .sort(
      (a, b) => Number(b.standard) - Number(a.standard) || b.concepts.length - a.concepts.length,
    );
}

const compact = (text: string) => text.replace(/\s/g, "");

export function sourceEvidence(text: string, activity: Activity) {
  const names = conceptNames(activity);
  const hits = activityClues(text, activity);
  return {
    observed: names.filter((name) => hits.has(compact(name))),
    absent: names.filter((name) => !hits.has(compact(name))),
    terms: [...hits.values()],
  };
}
