import { labelKey } from "./layout";
import { nameMask } from "./warnings";
import { hash } from "../crypto";
import { TraceError } from "../model";
import type { ReviewData } from "../review-model";
import type { ExtractionSaveInput, SourceRef } from "./types";
import { reviewDataSchema } from "./schemas";

export const extractionRows = (data: ReviewData) => [
  ...data.grades.map((row) => ({ key: `grades/${row.id}`, row })),
  ...data.attendance.map((row) => ({ key: `attendance/${row.grade}`, row })),
  ...data.activities.map((row) => ({ key: `activities/${row.id}`, row })),
];
/** Match semantic rows one-to-one; parser-generated IDs are not stable across PDFs. */
export function removedExtractionRows(before: ReviewData | null, after: ReviewData): string[] {
  if (!before) return [];
  const semantic = ({ key, row }: ReturnType<typeof extractionRows>[number]) =>
    JSON.stringify(
      key.startsWith("grades/") && "scale" in row
        ? ["grades", row.grade, row.semester, row.subject, row.scale, row.remarkState ?? null]
        : key.startsWith("activities/") && "kind" in row
          ? ["activities", row.kind, row.grade, row.semester, row.subject, row.area]
          : ["attendance", row.grade],
    );
  const content = (row: ReturnType<typeof extractionRows>[number]["row"]) =>
    JSON.stringify(
      canonical(
        Object.fromEntries(
          Object.entries(row).filter(([key]) => !["id", "sourceRef", "sourcePage"].includes(key)),
        ),
      ),
    );
  const groups = new Map<string, ReturnType<typeof extractionRows>>();
  for (const entry of extractionRows(before)) {
    const key = semantic(entry);
    groups.set(key, [...(groups.get(key) || []), entry]);
  }
  const candidates = extractionRows(after);
  const removed: string[] = [];
  for (const [key, previous] of groups) {
    previous.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const remaining = [...previous];
    const unmatched = [];
    // Reserve all exact-content matches before a changed candidate can consume one.
    for (const candidate of candidates.filter((entry) => semantic(entry) === key)) {
      const index = remaining.findIndex((entry) => content(entry.row) === content(candidate.row));
      if (index >= 0) remaining.splice(index, 1);
      else unmatched.push(candidate);
    }
    remaining.splice(0, unmatched.length);
    removed.push(...remaining.map((entry) => entry.key));
  }
  return removed.sort();
}
/** Confirmation includes null/blank cells and nested reason counts as source facts. */
export function requiredExtractionFields(data: ReviewData): string[] {
  const fields: string[] = [];
  const visit = (value: unknown, path: string) => {
    if (value && typeof value === "object") {
      for (const [key, item] of Object.entries(value)) {
        if (
          ["id", "sourceRef", "sourcePage", "rawValues", "valueStates", "remarkState"].includes(key)
        )
          continue;
        visit(item, `${path}/${key}`);
      }
    } else fields.push(path);
  };
  for (const { key, row } of extractionRows(data)) visit(row, key);
  return fields.sort();
}
/** A reproducible candidate-seeded sample; the administrator cannot choose easier rows. */
export async function requiredSampleRows(data: ReviewData): Promise<string[]> {
  const seed = await hash(JSON.stringify(canonical(reviewDataSchema.parse(data))));
  const rows = await Promise.all(
    extractionRows(data).map(async (row) => ({
      key: row.key,
      score: await hash(seed + "/" + row.key),
    })),
  );
  const samples: string[] = [];
  for (const kind of ["grades", "attendance", "activities"]) {
    const group = rows.filter((row) => row.key.startsWith(kind + "/"));
    group.sort((a, b) => a.score.localeCompare(b.score));
    samples.push(...group.slice(0, Math.min(3, group.length)).map((row) => row.key));
  }
  return samples.sort();
}
export const warningConfirmationKeys = (input: Pick<ExtractionSaveInput, "issues">) =>
  input.issues.flatMap((issue, index) =>
    issue.severity === "warning" && issue.code !== "REMARK_UNRESOLVED"
      ? [`${index}/${issue.code}/${issue.path}`]
      : [],
  );
const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, canonical(v)]),
    );
  return value;
};
export const remarkIssues = (data: ReviewData) =>
  data.grades
    .filter((row) => row.remarkState === "unresolved")
    .map((row) => ({
      code: "REMARK_UNRESOLVED" as const,
      severity: "warning" as const,
      path: `grades/${row.id}/remark`,
      sources: row.sourceRef || [],
    }));
export async function remarkAcknowledgementKeys(
  data: ReviewData,
  input: Pick<
    ExtractionSaveInput,
    "attachmentId" | "sha256" | "extractorVersion" | "layoutVersion" | "baseDataRevision"
  >,
) {
  const { attachmentId, sha256, extractorVersion, layoutVersion, baseDataRevision } = input;
  return (
    await Promise.all(
      reviewDataSchema
        .parse(data)
        .grades.filter((row) => "remarkState" in row && row.remarkState === "unresolved")
        .map(
          async (row) =>
            `remark/${row.id}/${await hash(JSON.stringify(canonical({ v: "TRACE-remark-ack-v1", row, attachmentId, sha256, extractorVersion, layoutVersion, baseDataRevision })))}`,
        ),
    )
  ).sort();
}
export function changedRemarkRows(before: ReviewData | null, after: ReviewData) {
  return after.grades
    .filter(
      (row) =>
        row.remarkState &&
        (!before?.grades.find((old) => old.id === row.id)?.remarkState ||
          before?.grades.find((old) => old.id === row.id)?.rawValues?.remark !==
            row.rawValues?.remark),
    )
    .map((row) => `grades/${row.id}`)
    .sort();
}
export function changesUnresolvedRemark(before: ReviewData, after: ReviewData) {
  return before.grades.some((row) => {
    if (!row.remarkState) return false;
    const next =
      after.grades.find((item) => item.id === row.id) ||
      after.grades.find(
        (item) =>
          item.grade === row.grade &&
          item.semester === row.semester &&
          item.subject === row.subject,
      );
    return (
      !!next &&
      (next.remarkState !== row.remarkState || next.rawValues?.remark !== row.rawValues?.remark)
    );
  });
}
/** Digest binds final values, source locations, warnings and review/exclusion state. */
export async function extractionCandidateDigest(
  data: ReviewData,
  input: Omit<ExtractionSaveInput, "candidateDigest"> | ExtractionSaveInput,
): Promise<string> {
  const { candidateDigest: _digest, ...binding } = input as ExtractionSaveInput;
  void _digest;
  return hash(
    JSON.stringify(canonical({ data: reviewDataSchema.parse(data), extraction: binding })),
  );
}
// Never use a name supplied by the review form for this check.
function identityKey(value: string) {
  return labelKey(value.replace(/[\p{Cf}\u034f]/gu, "")).normalize("NFC");
}

function validateMasking(data: ReviewData, input: ExtractionSaveInput, studentName?: string) {
  const name = studentName && identityKey(studentName);
  const alerts = input.issues.filter((issue) => issue.path.endsWith("/redacted_name"));
  const fail = () => {
    throw new TraceError("이름 가림과 원문 위치를 확인하세요. 잘못 가린 행은 제외하세요.");
  };
  const pending = new Map(alerts.map((issue) => [issue.path, issue]));
  if (alerts.length !== pending.size) fail();
  for (const row of data.activities) {
    if (name && identityKey(row.text).includes(name)) fail();
    if (!row.text.includes(nameMask)) continue;
    const key = "activities/" + row.id + "/redacted_name";
    const alert = pending.get(key);
    if (
      row.kind !== "creative" ||
      !row.sourceRef?.length ||
      alert?.code !== "MISSING_VALUE" ||
      alert.severity !== "warning" ||
      JSON.stringify(canonical(alert.sources)) !== JSON.stringify(canonical(row.sourceRef)) ||
      row.text
        .split("\n")
        .some((line) => line.includes(nameMask) && !/[가-힣]/u.test(line.replaceAll(nameMask, "")))
    )
      fail();
    pending.delete(key);
  }
  if (pending.size) fail();
}

export async function validateExtractionReview(
  data: ReviewData,
  input: ExtractionSaveInput,
  studentName?: string,
) {
  if (data.format !== "TRACE-review-data-v2" || extractionRows(data).length === 0)
    throw new TraceError("추출할 자료를 확인하세요.");
  if (input.issues.some((issue) => issue.severity === "blocking"))
    throw new TraceError("중단 사유를 해결한 뒤 추출 자료를 반영하세요.");
  if (
    extractionRows(data).some(({ row }) => Object.values(row.valueStates || {}).includes("invalid"))
  )
    throw new TraceError("인식 실패한 필드를 수정하거나 제외하세요.");
  validateMasking(data, input, studentName);
  const derived = remarkIssues(data);
  const submitted = input.issues.filter((issue) => issue.code === "REMARK_UNRESOLVED");
  if (
    derived.some(
      (issue) =>
        submitted.filter(
          (item) => JSON.stringify(canonical(item)) === JSON.stringify(canonical(issue)),
        ).length !== 1,
    ) ||
    submitted.some(
      (issue) =>
        !derived.some((item) => item.path === issue.path) &&
        !input.review.excludedRows.some((key) => issue.path === `${key}/remark`),
    ) ||
    new Set(submitted.map((issue) => issue.path)).size !== submitted.length
  )
    throw new TraceError("비고 원문 경고를 확인하세요.");
  const required = requiredExtractionFields(data),
    confirmed = new Set(input.review.confirmedFields);
  if (
    required.some((field) => !confirmed.has(field)) ||
    input.review.confirmedFields.some((field) => !required.includes(field))
  )
    throw new TraceError("모든 필수 필드를 원문과 대조하세요.");
  const warnings = [
      ...warningConfirmationKeys(input),
      ...(await remarkAcknowledgementKeys(data, input)),
    ],
    acknowledged = new Set(input.review.acknowledgedWarnings);
  if (
    warnings.some((key) => !acknowledged.has(key)) ||
    input.review.acknowledgedWarnings.some((key) => !warnings.includes(key))
  )
    throw new TraceError("모든 경고를 확인하세요.");
  const keys = new Set(extractionRows(data).map((row) => row.key)),
    samples = await requiredSampleRows(data);
  if (
    samples.some((key) => !input.review.sampledRows.includes(key)) ||
    input.review.sampledRows.some((key) => !keys.has(key)) ||
    input.review.excludedRows.some((key) => keys.has(key))
  )
    throw new TraceError("원문 표본 대조와 제외 목록을 확인하세요.");
  const matches = (source: SourceRef) =>
    source.attachmentId === input.attachmentId &&
    source.sha256 === input.sha256 &&
    source.extractorVersion === input.extractorVersion &&
    source.layoutVersion === input.layoutVersion;
  if (
    extractionRows(data).some(
      ({ row }) => !row.sourceRef?.length || row.sourceRef.some((source) => !matches(source)),
    ) ||
    input.issues.some((issue) => issue.sources.some((source) => !matches(source)))
  )
    throw new TraceError("각 행의 원문 출처가 현재 PDF와 일치하지 않습니다.", 409);
  if (
    data.extractionProvenance &&
    !matches({ ...data.extractionProvenance, page: 1, bbox: [0, 0, 1, 1] })
  )
    throw new TraceError("추출 판본 출처가 일치하지 않습니다.", 409);
  if (input.candidateDigest !== (await extractionCandidateDigest(data, input)))
    throw new TraceError("추출 후보가 변경되었습니다. 다시 대조하세요.", 409);
}
/** Keeping old sources is allowed for unchanged areas; newly sourced rows require review. */
export function hasUnreviewedSources(before: ReviewData | null, after: ReviewData): boolean {
  if (
    after.format === "TRACE-review-data-v2" &&
    after.extractionProvenance &&
    JSON.stringify(canonical(after.extractionProvenance)) !==
      JSON.stringify(
        canonical(
          before?.format === "TRACE-review-data-v2" ? before.extractionProvenance : undefined,
        ),
      )
  )
    return true;
  const old = new Map(before ? extractionRows(before).map((row) => [row.key, row.row]) : []);
  return extractionRows(after).some(
    ({ key, row }) =>
      row.sourceRef?.length &&
      JSON.stringify(canonical(row)) !== JSON.stringify(canonical(old.get(key))),
  );
}
/** A CSV replacement may discard extended source facts only with explicit consent. */
export function losesExtendedFields(before: ReviewData, after: ReviewData): boolean {
  if (before.format !== "TRACE-review-data-v2") return false;
  const extended = [
    "remarkState",
    "subjectMean",
    "stdDev",
    "enrollmentCount",
    "achievementDistribution",
    "creditUnit",
    "schoolYear",
    "sourceRef",
    "rawValues",
    "valueStates",
    "byReason",
    "originalArea",
    "hours",
  ];
  const lost = (previous: unknown, next: unknown): boolean => {
    if (previous === undefined || previous === null) return false;
    if (next === undefined || next === null) return true;
    if (typeof previous === "object") {
      if (typeof next !== "object") return true;
      return Object.entries(previous).some(([key, value]) =>
        lost(value, (next as Record<string, unknown>)[key]),
      );
    }
    return false;
  };
  for (const kind of ["grades", "attendance", "activities"] as const) {
    if (JSON.stringify(before[kind]) === JSON.stringify(after[kind])) continue;
    for (const row of before[kind]) {
      const key = "id" in row ? row.id : row.grade;
      const replacement = after[kind].find((item) => ("id" in item ? item.id : item.grade) === key);
      const old = row as unknown as Record<string, unknown>,
        next = replacement as unknown as Record<string, unknown> | undefined;
      const nextStates = next?.valueStates as Record<string, string | undefined> | undefined;
      if (
        Object.entries(row.valueStates || {}).some(
          ([field, state]) =>
            state !== undefined &&
            (nextStates?.[field] !== state ||
              (state !== "value" &&
                JSON.stringify(canonical(old[field])) !==
                  JSON.stringify(canonical(next?.[field])))),
        )
      )
        return true;
      if (extended.some((field) => lost(old[field], next?.[field]))) return true;
      if (
        kind === "grades" &&
        ["rawScore", "subjectMean", "stdDev", "enrollmentCount", "creditUnit"].some(
          (field) => old[field] === null && next?.[field] !== null,
        )
      )
        return true;
      if (
        "kind" in row &&
        ["individual", "behavior"].includes(row.kind) &&
        (!replacement || !("kind" in replacement) || replacement.kind !== row.kind)
      )
        return true;
      if (
        kind === "attendance" &&
        ["illness", "unexcused", "other", "late", "early", "missed"].some(
          (field) => old[field] === null && next?.[field] !== null,
        )
      )
        return true;
    }
  }
  return (
    !!before.extractionProvenance &&
    (after.format !== "TRACE-review-data-v2" || !after.extractionProvenance)
  );
}
