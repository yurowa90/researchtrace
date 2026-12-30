import { z } from "zod";
import { TraceError, type Account, type Store, type Change } from "./model";

export type Citation = { id: string; number: number };
export type MaterialSource = {
  id: string;
  name: string;
  mimeType: string;
  bytes: number;
  version: string;
  modifiedAt: string;
  parentId: string;
};
export type Material = {
  id: string;
  revision: number;
  number: number;
  title: string;
  university: string;
  category: string;
  admissionYear: number | null;
  sourceUrl: string;
  checkedAt: string;
  notes: string;
  audience: "school" | "teachers";
  published: boolean;
  publishedAt: string;
  file?: { name: string; bytes: number };
  source?: MaterialSource;
  present?: boolean;
  supported?: boolean;
  fingerprint?: string;
  changed?: boolean;
};
export type LibraryPage = {
  items: Material[];
  nextCursor: number | string | null;
  scan: { id: string; status: string; completedAt?: string } | null;
};
export const libraryId = z.string().regex(/^[A-Za-z0-9_-]{8,150}$/);
export const citationSchema = z
  .object({ id: libraryId, number: z.number().int().positive() })
  .strict();
export const publicationSchema = z
  .object({
    action: z.literal("publish"),
    id: libraryId,
    requestId: z.string().uuid(),
    revision: z.number().int().positive(),
    fingerprint: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    title: z.string().trim().min(1).max(200),
    university: z.string().trim().min(1).max(120),
    category: z.string().trim().min(1).max(50),
    admissionYear: z.number().int().min(2000).max(2100),
    sourceUrl: z
      .string()
      .url()
      .max(2000)
      .refine((v) => new URL(v).protocol === "https:"),
    checkedAt: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine((v) => !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v),
    notes: z.string().max(4000),
    audience: z.enum(["school", "teachers"]),
  })
  .strict();
type Item = { published: boolean; audience: string };
type Version = {
  number: number;
  title: string;
  audience: string;
  sourceUrl: string;
  admissionYear: number;
};
function allowed(actor: Account, item: Item | null, version: Version | null) {
  return (
    !!actor.active &&
    !!item &&
    !!version &&
    (actor.role === "admin" ||
      (item.published &&
        (actor.role !== "student" ||
          (item.audience === "school" && version.audience === "school"))))
  );
}
export async function readableCitation(store: Store, actor: Account, citation: Citation) {
  const [itemRow, versionRow] = await store.getMany([
    "library/" + citation.id,
    "library-version/" + citation.id + "/" + citation.number,
  ]);
  const item = itemRow.value as Item | null,
    version = versionRow.value as Version | null;
  if (
    !actor.active ||
    !item ||
    !version ||
    (actor.role !== "admin" &&
      (!item.published ||
        (actor.role === "student" &&
          (item.audience !== "school" || version.audience !== "school"))))
  )
    return null;
  return {
    ...citation,
    title: version.title,
    sourceUrl: version.sourceUrl,
    admissionYear: version.admissionYear,
  };
}
export async function requireCitations(
  store: Store,
  actor: Account,
  citations: Citation[],
  existing: Citation[] = [],
) {
  if (new Set(citations.map((c) => c.id + "/" + c.number)).size !== citations.length)
    throw new TraceError("참고자료가 중복되었습니다.");
  const guards: Change[] = [];
  for (const citation of citations) {
    if (existing.some((old) => old.id === citation.id && old.number === citation.number)) continue;
    const rows = await store.getMany([
      "library/" + citation.id,
      "library-version/" + citation.id + "/" + citation.number,
    ]);
    if (!allowed(actor, rows[0].value as Item | null, rows[1].value as Version | null))
      throw new TraceError("현재 열람 가능한 게시 자료를 선택하세요.", 404, "CITATION_UNAVAILABLE");
    for (const row of rows)
      if (!guards.some((g) => g.key === row.key))
        guards.push({ key: row.key, revision: row.revision });
  }
  return guards;
}
