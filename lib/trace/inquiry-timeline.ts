import type { Entry } from "./model";

type TimelineEntry = Pick<Entry, "id" | "kind" | "title" | "body" | "year">;

// Callers supply only the current authorized page or portfolio. A collision
// with a non-question makes that ID ambiguous too.
export function questionTimeline(
  notes: TimelineEntry[],
  selected: string,
  compared: string,
  unit: "년" | "학년도" = "년",
) {
  const counts = new Map<string, number>();
  for (const { id } of notes) counts.set(id, (counts.get(id) ?? 0) + 1);

  const groups = new Map<number, TimelineEntry[]>();
  for (const note of notes) {
    const { id, year, kind } = note;
    if (kind !== "question" || !id.trim() || counts.get(id) !== 1) continue;
    if (!Number.isInteger(year) || year < 2000 || year > 2100) continue;
    const group = groups.get(year) ?? [];
    group.push(note);
    groups.set(year, group);
  }

  const years = [...groups]
    .sort(([a], [b]) => a - b)
    .map(([year, group]) => ({
      year,
      questions: group.map(({ id, title }) => {
        const same = group.filter((n) => n.title === title);
        const suffix = same.length > 1 ? " (" + (same.findIndex((n) => n.id === id) + 1) + ")" : "";
        return { id, label: year + unit + " · " + title + suffix };
      }),
    }));
  const current = years.find((g) => g.questions.some((q) => q.id === selected));
  const first = current?.questions.find((q) => q.id === selected);
  const options = current ? years.flatMap((g) => (g === current ? [] : g.questions)) : [];
  const second = options.find((q) => q.id === compared);
  const pair =
    first && second
      ? [first, second].map((q) => ({ ...q, body: notes.find((note) => note.id === q.id)!.body }))
      : [];
  return { years, options, pair };
}
