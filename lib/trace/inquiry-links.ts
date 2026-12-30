import data from "./inquiry-catalog.json" with { type: "json" };
import type { Entry } from "./model";
import type { MapLayerInput, MapNode, MapEdge } from "./record-map-model";
import type { ReviewActivity } from "./review-model";

export const { catalog, patterns } = data;
export type Activity = (typeof catalog)[number];
export const patternById = new Map(patterns.map((p) => [p.id, p]));
export const noteLabels = { plan: "계획", activity: "활동", reflection: "성찰", question: "질문" };
export type ResearchNote = Pick<Entry, "id" | "year" | "title" | "body" | "revision"> & {
  kind: keyof typeof noteLabels;
};

// Entries are already scoped by SchoolService.view. Keep them out of MapLayerInput.
export function studentNotes(accountId: string | null, entries: Entry[]): ResearchNote[] {
  if (!accountId) return [];
  return entries.flatMap(({ authorId, kind, title, body, year, id, revision }) =>
    authorId === accountId &&
    (kind === "plan" || kind === "activity" || kind === "reflection" || kind === "question")
      ? [{ kind, title, body, year, id, revision }]
      : [],
  );
}

const generic = new Set(
  "같은 다른 실제 조건 경우 자료 이유 근거 차이 기준 내용 학생 결과 비교 분석 실험 수행 활동 탐구 설명 과정 관찰 문제 적용 변화 선택 제시 활용 관계 방법 판단 있는 직접 함께 대한 범위 주제 정도 여러 가장 다음 통해 의미 어떻 자신 처음 기록 평가 사용 방식 측정 대상 다시 가지 서로 어느 스스로 이후 하는".split(
    " ",
  ),
);
const particle =
  "과도|와도|까지도|뿐만|으로만|로만|이라는|라는|보다도|에서만|에서부터|으로부터|에서의|까지의|으로의|와의|과의|에서는|에서도|으로는|으로도|부터|까지|별로|보다|에게|으로|에서|에는|에도|이며|이고|이나|이나마|이라고|이란|의를|만을|로서|로써|처럼|은|는|이|가|을|를|과|와|의|도|만|에|로|별|인|나";
const ending = new RegExp("(?:" + particle + ")$", "u");
export const conceptNames = (activity: Activity) =>
  activity.concepts
    .split(",")
    .map((t) => t.trim())
    .filter((term) => term && !generic.has(term));
const normalize = (t: string) => t.replace(/\s/g, "");
const phrases = catalog.flatMap(conceptNames);
const concepts = new Set(phrases.map(normalize));

function topicTerms(value: string, strip = true) {
  const tokens = value.match(/[가-힣A-Za-z0-9]+/gu) ?? [];
  return tokens
    .map((t) => (strip && t.length > 2 && !concepts.has(t) ? t.replace(ending, "") : t))
    .filter((t) => t.length >= 2 && !generic.has(t));
}

// All alternatives are literal words. Only spaces in registered phrases are optional.
export function termMatcher(terms: string[]) {
  const words = [...new Set(terms)]
    .filter((t) => /^[가-힣A-Za-z0-9]+(?: [가-힣A-Za-z0-9]+)*$/u.test(t))
    .sort((a, b) => b.length - a.length)
    .map((t) => t.replace(/ /g, "\\s*"));
  return new RegExp(
    "(?<![가-힣A-Za-z0-9])(" +
      (words.join("|") || "(?!)") +
      ")(?=(?:" +
      particle +
      ")?(?![가-힣A-Za-z0-9]))",
    "gu",
  );
}

const index = catalog.map((activity) => {
  const whole = conceptNames(activity);
  const anchors = new Set(
    [...topicTerms(activity.title), ...topicTerms(activity.concepts, false), ...whole].map(
      normalize,
    ),
  );
  const clues = activity.criterion.split("학생이 ")[1]?.split(" 어떤 대목")[0] ?? "";
  return {
    activity,
    anchors,
    whole: new Set(whole.map(normalize)),
    vocabulary: new Set([...anchors, ...topicTerms(clues)]),
  };
});

// Match the complete catalog before selecting an activity. A registered phrase
// must consume its whole span even when another activity uses just one word.
const catalogMatcher = termMatcher([
  ...phrases,
  ...index.flatMap(({ vocabulary }) => [...vocabulary]),
]);

function found(text: string, vocabulary?: Set<string>) {
  const unique = new Map<string, string>();
  for (const match of text.matchAll(catalogMatcher)) {
    const key = normalize(match[0]);
    if (vocabulary && !vocabulary.has(key)) continue;
    if (!unique.has(key)) unique.set(key, match[0]);
  }
  return unique;
}

// A manually selected case can share words without meeting the recommendation threshold.
export function activityClues(text: string, activity: Activity) {
  const vocabulary = index.find((a) => a.activity.id === activity.id)?.vocabulary;
  return vocabulary ? found(text, vocabulary) : new Map<string, string>();
}

export function rankActivities(source: ReviewActivity) {
  if (source.kind !== "subject") return [];
  const subject = normalize(source.subject);
  const matches = found(source.text);
  const keysInOrder = [...matches.keys()];
  return index
    .flatMap(({ activity, anchors, whole, vocabulary }) => {
      const keys = keysInOrder.filter((key) => vocabulary.has(key));
      const same = !!subject && normalize(activity.subject) === subject;
      const compound = keys.some((k) => k.length >= 3 && whole.has(k));
      if (!keys.some((k) => anchors.has(k)) || !(compound || same || keys.length >= 2)) return [];
      return [{ activity, terms: keys.map((key) => matches.get(key)!), same }];
    })
    .sort((a, b) => b.terms.length - a.terms.length || Number(b.same) - Number(a.same));
}

// Split using the same complete vocabulary as ranking. Re-matching selected terms
// alone would lose spelling variants and mark fragments of longer concepts.
export function evidenceParts(text: string, matcher: RegExp, terms: string[]) {
  const keep = new Set(terms.map(normalize));
  const parts = [];
  let offset = 0;
  for (const match of text.matchAll(matcher)) {
    if (!keep.has(normalize(match[0]))) continue;
    if (match.index > offset) parts.push({ text: text.slice(offset, match.index), mark: false });
    parts.push({ text: match[0], mark: true });
    offset = match.index + match[0].length;
  }
  if (offset < text.length || !parts.length) parts.push({ text: text.slice(offset), mark: false });
  return parts;
}

export function activityParts(text: string, activity: Activity | undefined, terms: string[]) {
  const vocabulary = index.find((a) => a.activity.id === activity?.id)?.vocabulary;
  const selected = terms.filter((term) => vocabulary?.has(normalize(term)));
  return selected.length ? evidenceParts(text, catalogMatcher, selected) : [{ text, mark: false }];
}

export function researchOverlap(source: ReviewActivity, note: ResearchNote, activity: Activity) {
  const vocabulary = index.find((a) => a.activity.id === activity.id)?.vocabulary;
  if (!vocabulary || source.kind !== "subject") return [];
  const other = found(note.body, vocabulary);
  if (!other.size) return [];
  return [...found(source.text, vocabulary)]
    .filter(([key]) => other.has(key))
    .map(([, term]) => term);
}
export function proposeChain(
  draft: MapLayerInput,
  source: ReviewActivity,
  activity: Activity,
  reason: string,
): MapLayerInput | null {
  const pattern = patternById.get(activity.pattern);
  const label = "참고 활동 " + activity.id + " · " + activity.title;
  if (
    !pattern ||
    source.kind !== "subject" ||
    draft.status !== "draft" ||
    !reason.trim() ||
    reason.length > 600 ||
    draft.nodes.length + 3 > 80 ||
    draft.edges.length + 2 > 120 ||
    draft.nodes.some((n) => n.label === label && n.evidenceIds.includes(source.id))
  )
    return null;
  const evidence = { evidenceIds: [source.id], reviewStatus: "unreviewed" as const };
  const node = (type: MapNode["type"], label: string, note: string): MapNode => ({
    ...evidence,
    id: crypto.randomUUID(),
    type,
    label: label.slice(0, 160),
    note,
    grade: source.grade,
    semester: source.semester,
    stage: null,
  });
  const record = node("activity", source.subject + " 세특", reason.trim());
  const example = node(
    "concept",
    label,
    "연수자료의 가상 사례 · " +
      activity.concepts +
      " · " +
      activity.standard +
      " (학생의 수행 여부 별도 확인)",
  );
  const question = node(
    "question",
    "검토 후보 " + pattern.id + " " + pattern.name,
    pattern.question + "\n필요한 근거 · " + pattern.need + "\n보류 조건 · " + pattern.hold,
  );
  const edge = (from: MapNode, to: MapNode, rationale: string): MapEdge => ({
    ...evidence,
    id: crypto.randomUUID(),
    source: from.id,
    target: to.id,
    relation: "related",
    rationale,
  });
  return {
    ...draft,
    nodes: [...draft.nodes, record, example, question],
    edges: [
      ...draft.edges,
      edge(record, example, reason.trim()),
      edge(example, question, "연수자료의 검토 기준 · " + activity.criterion),
    ],
  };
}
