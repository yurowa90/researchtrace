// Offline, in-memory reconciliation of two G34 pre-edit draft sets.
// Run via node --import ./scripts/register-local.mjs. No file or network access.
import { isDeepStrictEqual as same } from "node:util";
import { warningProgress } from "../app/school/extraction-warning-progress.ts";
import { extractionIssueSchema, reviewDataSchema } from "../lib/trace/record-extract/schemas.ts";
import { extractionRows, remarkIssues } from "../lib/trace/record-extract/review.ts";
import { nameMask } from "../lib/trace/record-extract/warnings.ts";

function check(condition) {
  if (!condition)
    throw new Error("학생부 대조 실패. 문서 구성, 판독 상태, 원문 위치와 검수 항목을 확인하세요.");
}

function indexDrafts(drafts) {
  check(Array.isArray(drafts) && drafts.length === 25);
  const indexed = new Map();
  const hashes = new Set();
  for (const draft of drafts) {
    const origin = draft?.data?.extractionProvenance;
    check(
      draft?.identity === "matched" &&
        origin &&
        !indexed.has(origin.attachmentId) &&
        !hashes.has(origin.sha256),
    );
    indexed.set(origin.attachmentId, draft);
    hashes.add(origin.sha256);
  }
  return indexed;
}

function verifyDraft({ data, issues }) {
  check(data.format === "TRACE-review-data-v2" && reviewDataSchema.safeParse(data).success);
  const origin = data.extractionProvenance;
  const bound = (ref) => Object.keys(origin).every((key) => ref[key] === origin[key]);
  const rows = extractionRows(data);
  check(
    rows.length > 0 && rows.every(({ row }) => row.sourceRef?.length && row.sourceRef.every(bound)),
  );
  check(Array.isArray(issues) && issues.length <= 1000);
  for (const issue of issues)
    check(
      extractionIssueSchema.safeParse(issue).success &&
        issue.severity === "warning" &&
        issue.sources.every(bound),
    );

  // Rows independently require these warnings, even when both copies omitted them.
  const required = [
    ...remarkIssues(data),
    ...data.activities
      .filter((row) => row.text.includes(nameMask))
      .map((row) => ({
        code: "MISSING_VALUE",
        severity: "warning",
        path: "activities/" + row.id + "/redacted_name",
        sources: row.sourceRef,
      })),
  ];
  const provided = issues.filter(
    (issue) => issue.code === "REMARK_UNRESOLVED" || issue.path.endsWith("/redacted_name"),
  );
  check(
    required.length === provided.length &&
      required.every((want) => provided.some((item) => same(want, item))),
  );
}

// Equality of copies says nothing about the PDF itself or the teacher's decision.
// Deliberately ignore test acknowledgements and never expose row data or keys.
export function compareClassDrafts(reference, received) {
  const originals = indexDrafts(reference);
  const copies = indexDrafts(received);
  const totals = {
    documents: originals.size,
    grades: 0,
    attendance: 0,
    activities: 0,
    subject: 0,
    pending: 0,
    groups: {},
    requiresHumanReview: true,
  };
  for (const [id, draft] of originals) {
    const copy = copies.get(id);
    const { data, issues } = draft;
    check(
      copy &&
        same(data, copy.data) &&
        same(issues, copy.issues) &&
        same(draft.lossCodes, copy.lossCodes),
    );
    verifyDraft(draft);
    totals.grades += data.grades.length;
    totals.attendance += data.attendance.length;
    totals.activities += data.activities.length;
    const kinds = data.activities.map((row) => row.kind);
    totals.subject += kinds.filter((kind) => kind === "subject").length;
    // Warning keys are only unique inside a document. Never union them across students.
    const progress = warningProgress(issues, kinds, [], []);
    check(progress.remaining === issues.length);
    totals.pending += progress.remaining;
    for (const [group, { remaining }] of progress.groups)
      totals.groups[group] = (totals.groups[group] ?? 0) + remaining;
  }
  return totals;
}
