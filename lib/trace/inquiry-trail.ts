import { catalog, conceptNames, evidenceParts, termMatcher } from "./inquiry-links";
import type { ReviewActivity } from "./review-model";

const compact = (t: string) => t.replace(/\s/g, "");
const names = new Map(catalog.flatMap(conceptNames).map((name) => [compact(name), name]));
const matchConcept = termMatcher([...names.values()]);

function mentions(text: string) {
  const terms = new Set<string>();
  for (const hit of text.matchAll(matchConcept)) {
    const name = names.get(compact(hit[0]));
    if (name) terms.add(name);
  }
  return terms;
}

export function sharedConcepts(left: string, right: string) {
  const other = mentions(right);
  return [...mentions(left)].filter((t) => other.has(t));
}
export const conceptParts = (text: string, terms: string[]) =>
  evidenceParts(text, matchConcept, terms);

export const trailParts = (text: string, term: string) => evidenceParts(text, matchConcept, [term]);

export type TrailGroup = { term: string; rows: ReviewActivity[] };
export function buildTrail(rows: ReviewActivity[]) {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.id, (counts.get(row.id) ?? 0) + 1);
  const usable = rows
    .filter((r) => r.kind === "subject" && r.id && counts.get(r.id) === 1)
    .sort(
      (a, b) =>
        a.grade - b.grade ||
        (a.semester ?? 3) - (b.semester ?? 3) ||
        a.subject.localeCompare(b.subject, "ko") ||
        a.id.localeCompare(b.id),
    );
  // An inverted index avoids constructing all pairs or indirect edges.
  const references = new Map<string, ReviewActivity[]>();
  for (const row of usable) {
    for (const term of mentions(row.text)) {
      const items = references.get(term) ?? [];
      items.push(row);
      references.set(term, items);
    }
  }
  const groups: TrailGroup[] = [];
  const linked = new Set<string>();
  for (const [term, items] of references) {
    if (items.length < 2) continue;
    groups.push({ term, rows: items });
    for (const item of items) linked.add(item.id);
  }
  groups.sort((a, b) => b.rows.length - a.rows.length || a.term.localeCompare(b.term, "ko"));
  return { groups, isolated: usable.filter((r) => !linked.has(r.id)) };
}
