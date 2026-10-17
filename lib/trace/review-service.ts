import { z } from "zod";
import { projectStudentGrades } from "./student-grade-service";
import { requireAdmin, requireStudent } from "./access";
import { mac } from "./crypto";
import { reviewDataSchema, extractionSaveSchema } from "./record-extract/schemas";
export { reviewDataSchema } from "./record-extract/schemas";
import {
  losesExtendedFields,
  changesUnresolvedRemark,
  validateExtractionReview,
  hasUnreviewedSources,
  removedExtractionRows,
} from "./record-extract/review";
import type { ReviewRetraction } from "./record-extract/types";
import {
  Conflict,
  TraceError,
  type Account,
  type Change,
  type Directory,
  type Store,
  type Student,
  type StudentDocument,
  type Versioned,
} from "./model";
import {
  emptyReviewData,
  reviewCriteria,
  reviewTemplateVersion,
  type BenchmarkRow,
  type MockEvaluation,
  type ReviewBoard,
  type ReviewData,
  type ReviewView,
} from "./review-model";

const rowId = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const accountId = z.string().regex(/^[A-Za-z0-9_-]{8,80}$/);
const revision = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const grade = z.number().int().min(1).max(3);
const semester = z.number().int().min(1).max(2);
const text = (max: number) => z.string().trim().max(max);
const criterion = z.enum(
  reviewCriteria.map((c) => c.id) as [
    (typeof reviewCriteria)[number]["id"],
    ...(typeof reviewCriteria)[number]["id"][],
  ],
);
const unique = <T>(rows: T[], key: (row: T) => string) =>
  new Set(rows.map(key)).size === rows.length;
const benchmarkSchema = z
  .object({
    id: rowId,
    population: z.enum(["school", "applicants"]),
    year: z.number().int().min(2000).max(2100),
    university: text(120),
    department: text(120),
    admission: text(120),
    grade,
    semester,
    scope: z.enum(["all", "major", "recommended", "core"]),
    scale: z.enum(["rank9", "rank5"]),
    mean: z.number().min(1).max(9),
    sampleSize: z.number().int().min(10).max(10000000),
    source: text(500).min(1),
    definition: text(1000).min(1),
    courseBasis: text(1000),
  })
  .strict()
  .refine(
    (v) =>
      v.mean <= (v.scale === "rank5" ? 5 : 9) &&
      v.year <= new Date().getFullYear() &&
      (v.population === "school" || Boolean(v.university && v.department)),
    "비교 집단과 성적 체계를 확인하세요.",
  );
export const reviewBenchmarkSchema = z
  .array(benchmarkSchema)
  .max(1000)
  .refine(
    (rows) =>
      unique(rows, (r) => r.id) &&
      unique(rows, (r) =>
        JSON.stringify([
          r.population,
          r.year,
          r.university,
          r.department,
          r.admission,
          r.grade,
          r.semester,
          r.scope,
          r.scale,
          r.courseBasis,
        ]),
      ),
    "비교 자료가 중복되었습니다.",
  );
const ratingSchema = z
  .object({
    criterionId: criterion,
    score: z.number().int().min(1).max(5).nullable(),
    reason: text(4000),
    evidenceIds: z
      .array(rowId)
      .max(50)
      .refine((ids) => unique(ids, (id) => id)),
  })
  .strict();
const evaluationSchema = z
  .object({
    id: accountId.optional(),
    status: z.enum(["draft", "shared"]),
    dataRevision: revision,
    ratings: z
      .array(ratingSchema)
      .max(reviewCriteria.length)
      .refine((rows) => unique(rows, (r) => r.criterionId)),
    summary: text(8000),
    questions: text(8000),
    nextSteps: text(8000),
  })
  .strict();
const writeSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("saveData"),
      input: z
        .object({
          revision,
          data: reviewDataSchema,
          clearKinds: z
            .array(z.enum(["grades", "attendance", "activities"]))
            .max(3)
            .refine((rows) => unique(rows, (r) => r))
            .optional(),
          allowExtendedFieldLoss: z.literal(true).optional(),
          extraction: extractionSaveSchema.optional(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      action: z.literal("restoreData"),
      input: z
        .object({
          revision,
          fromRevision: revision.refine((v) => v > 0),
          reasonCode: z.enum(["EXTRACTION_ERROR", "WRONG_SOURCE", "ADMIN_CORRECTION"]),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      action: z.literal("saveBenchmarks"),
      input: z.object({ revision, rows: reviewBenchmarkSchema }).strict(),
    })
    .strict(),
  z
    .object({
      action: z.literal("saveEvaluation"),
      input: z.object({ revision, evaluation: evaluationSchema }).strict(),
    })
    .strict(),
  z
    .object({
      action: z.literal("addComment"),
      input: z
        .object({
          revision,
          evaluationId: accountId,
          criterionId: criterion.nullable().optional(),
          body: text(4000).min(1),
        })
        .strict(),
    })
    .strict(),
]);
const bounded = (value: unknown) => {
  if (new TextEncoder().encode(JSON.stringify(value)).length > 1_000_000)
    throw new TraceError("자료를 더 작은 단위로 나누어 주세요.", 413);
};
type Scope = {
  account: Versioned<Account> & { value: Account };
  directory: Versioned<Directory> & { value: Directory };
  student: Student;
  archive?: Versioned<Student[]>;
};
type Receipt = { digest: string; result: { saved: true } };

export class ReviewService {
  store: Store;
  secret: string;
  constructor(store: Store, secret: string) {
    this.store = store;
    this.secret = secret;
  }
  private async scope(
    actorId: string,
    sid: string,
    archive = false,
    expected?: Account,
  ): Promise<Scope> {
    accountId.parse(actorId);
    const [a, d] = await this.store.getMany(["account/" + actorId, "directory"]);
    const actor = a.value as Account | null,
      directory = d.value as Directory | null;
    if (!actor?.active || (expected && actor.credentialVersion !== expected.credentialVersion))
      throw new TraceError("로그인이 필요합니다.", 401);
    if (actor.role === "student")
      throw new TraceError("서류평가는 교사만 열람할 수 있습니다.", 403);
    accountId.parse(sid);
    if (!directory) throw new TraceError("학교 초기 설정이 필요합니다.", 503);
    if (!directory.members.some((m) => m.id === actor.id && m.active && m.role === actor.role))
      throw new TraceError("로그인이 필요합니다.", 401);
    let old: Versioned<Student[]> | undefined;
    if (archive) {
      requireAdmin(actor);
      old = await this.store.get<Student[]>("archive-index");
    }
    const students = old ? [...directory.students, ...(old.value || [])] : directory.students;
    const student = requireStudent(actor, sid, { ...directory, students });
    return {
      account: { ...a, value: actor },
      directory: { ...d, value: directory },
      student,
      archive: old,
    };
  }
  private async recheck(scope: Scope, archive = false) {
    const fresh = await this.scope(
      scope.account.value.id,
      scope.student.id,
      archive,
      scope.account.value,
    );
    if (
      fresh.account.revision !== scope.account.revision ||
      fresh.directory.revision !== scope.directory.revision ||
      fresh.archive?.revision !== scope.archive?.revision
    )
      throw new Conflict();
  }
  private async readRows(keys: string[]): Promise<Versioned[]> {
    const rows: Versioned[] = [];
    // Both adapters limit a read to 100 keys. Preserve caller order so the
    // final version comparison still covers every history and retraction row.
    for (let offset = 0; offset < keys.length; offset += 100)
      rows.push(...(await this.store.getMany(keys.slice(offset, offset + 100))));
    return rows;
  }
  async view(actor: Account, sid: string, archive = false): Promise<ReviewView> {
    const scope = await this.scope(actor.id, sid, archive, actor);
    const [data, board, benchmarks] = await this.store.getMany([
      "review-data/" + sid,
      "review-board/" + sid,
      "review-benchmarks",
    ]);
    const current = board.value as ReviewBoard | null;
    const evaluations = (current?.evaluations || []).filter(
      (e) =>
        e.status === "shared" ||
        e.authorId === scope.account.value.id ||
        scope.account.value.role === "admin",
    );
    const shared = new Set(evaluations.filter((e) => e.status === "shared").map((e) => e.id));
    const historyRevisions =
      scope.account.value.role === "admin"
        ? Array.from(
            { length: Math.min(25, Math.max(0, data.revision - 1)) },
            (_, i) => data.revision - i - 1,
          )
        : [];
    const revisions = [
      ...new Set([data.revision, ...evaluations.map((e) => e.dataRevision), ...historyRevisions]),
    ];
    const retractionRows = await this.readRows(
      revisions.map((rev) => "audit/review-retraction/" + sid + "/" + rev),
    );
    const retractions = retractionRows.flatMap((row) =>
      row.value ? [row.value as ReviewRetraction] : [],
    );
    const historyRows = await this.readRows(
      historyRevisions.map((rev) => "review-data-history/" + sid + "/" + rev),
    );
    // Withdrawing a shared evaluation while a read is in flight must not return
    // that evaluation or its discussion from the earlier board snapshot.
    const snapshots = [data, board, benchmarks, ...retractionRows, ...historyRows];
    const currentRows = await this.readRows(snapshots.map((row) => row.key));
    if (currentRows.some((row, i) => row.revision !== snapshots[i].revision)) throw new Conflict();
    await this.recheck(scope, archive);
    const s = scope.student,
      a = scope.account.value;
    return {
      student: {
        id: s.id,
        name: s.name,
        number: s.number,
        grade: s.grade,
        year: s.year,
        className: s.className,
        status: s.status,
      },
      viewer: { id: a.id, name: a.name, role: a.role as "teacher" | "admin" },
      maintenance: scope.directory.value.maintenance,
      readOnly: s.status !== "active",
      data: (data.value as ReviewData | null) || emptyReviewData(),
      dataRevision: data.revision,
      directoryRevision: scope.directory.revision,
      boardRevision: board.revision,
      benchmarkRevision: benchmarks.revision,
      benchmarks: (benchmarks.value as BenchmarkRow[] | null) || [],
      evaluations: evaluations.map((e) => {
        const retraction = retractions.find((r) => r.revision === e.dataRevision);
        return { ...e, retracted: !!retraction, ...(retraction ? { retraction } : {}) };
      }),
      retracted: retractions.some((r) => r.revision === data.revision),
      retractions,
      ...(a.role === "admin"
        ? {
            adminHistory: historyRows.flatMap((row, index) =>
              row.value
                ? [
                    {
                      revision: historyRevisions[index],
                      sourceLabel: (row.value as ReviewData).sourceLabel,
                      sourceVersion: (row.value as ReviewData).sourceVersion,
                      retracted: retractions.some((r) => r.revision === historyRevisions[index]),
                    },
                  ]
                : [],
            ),
          }
        : {}),
      comments: (current?.comments || []).filter((c) => shared.has(c.evaluationId)),
    };
  }
  async write(
    actorId: string,
    requestId: string,
    sid: string,
    action: string,
    input: unknown,
    sessionActor?: Account,
  ) {
    accountId.parse(requestId);
    const scope = await this.scope(actorId, sid, false, sessionActor),
      actor = scope.account.value;
    if (scope.directory.value.maintenance)
      throw new TraceError(
        "백업 또는 점검 중입니다. 입력을 보존하고 잠시 후 다시 저장하세요.",
        409,
      );
    if (scope.student.status !== "active")
      throw new TraceError("졸업생 평가는 읽기 전용입니다.", 403);
    const request = writeSchema.parse({ action, input });
    if (["saveData", "restoreData", "saveBenchmarks"].includes(request.action)) requireAdmin(actor);
    bounded(request.input);
    const digest = await mac(
      this.secret,
      "review-request/" + actorId,
      JSON.stringify({ studentId: sid, ...request }),
    );
    const receipt = await this.store.get<Receipt>(
      "secure-result/" + actorId + "_review_" + requestId,
    );
    if (receipt.value) {
      if (receipt.value.digest !== digest)
        throw new TraceError("요청 번호가 다른 입력에 사용되었습니다.", 409);
      await this.recheck(scope);
      return receipt.value.result;
    }
    const guards: Change[] = [
      { key: scope.account.key, revision: scope.account.revision },
      { key: scope.directory.key, revision: scope.directory.revision },
    ];
    const changes: Change[] = [];
    if (request.action === "saveData") {
      const row = await this.store.get<ReviewData>("review-data/" + sid);
      if (request.input.revision !== row.revision) throw new Conflict();
      if (!request.input.data.sourceLabel.trim() || !request.input.data.sourceVersion.trim())
        throw new TraceError("자료 출처와 판본을 입력하세요.");
      for (const kind of ["grades", "attendance", "activities"] as const) {
        if (
          row.value?.[kind].length &&
          !request.input.data[kind].length &&
          !request.input.clearKinds?.includes(kind)
        )
          throw new TraceError("비우려는 자료 영역을 명시적으로 확인하세요.");
      }
      if (
        row.value &&
        !request.input.extraction &&
        losesExtendedFields(row.value, request.input.data) &&
        !request.input.allowExtendedFieldLoss
      )
        throw new TraceError("CSV 교체로 사라지는 확장 필드를 명시적으로 확인하세요.");
      if (
        row.value &&
        !request.input.extraction &&
        changesUnresolvedRemark(row.value, request.input.data)
      )
        throw new TraceError("미확인 비고 원문을 변경하거나 제거할 수 없습니다.");
      let saved: ReviewData = request.input.data;
      if (!request.input.extraction && hasUnreviewedSources(row.value, saved))
        throw new TraceError("원문 출처가 있는 새 자료 또는 수정 자료는 추출 대조를 완료하세요.");
      if (request.input.extraction) {
        const extraction = request.input.extraction;
        if (extraction.directoryRevision !== scope.directory.revision) throw new Conflict();
        if (extraction.baseDataRevision !== row.revision) throw new Conflict();
        const removed = removedExtractionRows(row.value, saved);
        if (JSON.stringify([...extraction.review.removedRows].sort()) !== JSON.stringify(removed))
          throw new TraceError("반영 시 제외되는 기존 행을 모두 확인하세요.");
        await validateExtractionReview(saved, extraction);
        const document = await this.store.get<StudentDocument>("student/" + sid);
        if (document.revision !== extraction.studentRevision) throw new Conflict();
        const file = document.value?.files.find((file) => file.id === extraction.attachmentId);
        if (
          !file ||
          file.sha256 !== extraction.sha256 ||
          file.contentType !== "application/pdf" ||
          file.bytes <= 0 ||
          file.bytes >= 1_000_000
        )
          throw new TraceError("학생에게 연결된 추출 가능한 PDF 판본을 확인하세요.", 409);
        guards.push({ key: document.key, revision: document.revision });
        saved = {
          ...saved,
          format: "TRACE-review-data-v2",
          extractionProvenance: {
            attachmentId: extraction.attachmentId,
            sha256: extraction.sha256,
            extractorVersion: extraction.extractorVersion,
            layoutVersion: extraction.layoutVersion,
            method: "pdf-text",
          },
        };
        changes.push({
          key: "audit/review-extraction/" + sid + "/" + requestId,
          revision: 0,
          value: {
            format: "TRACE-review-extraction-audit-v1",
            at: new Date().toISOString(),
            actorId,
            studentId: sid,
            revision: row.revision + 1,
            attachmentId: extraction.attachmentId,
            sha256: extraction.sha256,
            extractorVersion: extraction.extractorVersion,
            layoutVersion: extraction.layoutVersion,
            gradeCount: saved.grades.length,
            attendanceCount: saved.attendance.length,
            activityCount: saved.activities.length,
            confirmedFieldCount: extraction.review.confirmedFields.length,
            warningCount: extraction.issues.length,
            excludedRowCount: extraction.review.excludedRows.length,
            removedRowCount: extraction.review.removedRows.length,
            baseDataRevision: extraction.baseDataRevision,
          },
        });
      }
      bounded(saved);
      if (row.value)
        changes.push({
          key: "review-data-history/" + sid + "/" + row.revision,
          revision: 0,
          value: row.value,
        });
      await this.withdrawChangedGrades(sid, row.value?.grades || [], saved.grades, changes);
      changes.push({ key: row.key, revision: row.revision, value: saved });
    } else if (request.action === "restoreData") {
      const current = await this.store.get<ReviewData>("review-data/" + sid);
      if (request.input.revision !== current.revision) throw new Conflict();
      if (!current.value || request.input.fromRevision >= current.revision)
        throw new TraceError("복원할 이전 판본을 선택하세요.", 404);
      const [historical, retracted, currentRetraction] = await this.store.getMany([
        "review-data-history/" + sid + "/" + request.input.fromRevision,
        "audit/review-retraction/" + sid + "/" + request.input.fromRevision,
        "audit/review-retraction/" + sid + "/" + current.revision,
      ]);
      if (!historical.value) throw new TraceError("복원할 이전 판본을 찾을 수 없습니다.", 404);
      if (retracted.value || currentRetraction.value)
        throw new TraceError("철회한 판본은 복원할 수 없습니다.", 409);
      const parsed = reviewDataSchema.safeParse(historical.value);
      if (!parsed.success) throw new TraceError("이전 자료의 형식을 확인하세요.", 503);
      guards.push(
        { key: historical.key, revision: historical.revision },
        { key: retracted.key, revision: retracted.revision },
      );
      const gradeProjectionUnchanged = await this.withdrawChangedGrades(
        sid,
        current.value.grades,
        parsed.data.grades,
        changes,
      );
      const retraction: ReviewRetraction = {
        gradeProjectionUnchanged,
        retracted: true,
        at: new Date().toISOString(),
        revision: current.revision,
        restoredFromRevision: request.input.fromRevision,
        replacementRevision: current.revision + 1,
        reasonCode: request.input.reasonCode,
      };
      changes.push(
        {
          key: "review-data-history/" + sid + "/" + current.revision,
          revision: 0,
          value: current.value,
        },
        { key: current.key, revision: current.revision, value: parsed.data },
        { key: currentRetraction.key, revision: currentRetraction.revision, value: retraction },
        {
          key: "audit/review-restore/" + sid + "/" + requestId,
          revision: 0,
          value: { actorId, ...retraction },
        },
      );
    } else if (request.action === "saveBenchmarks") {
      const row = await this.store.get<BenchmarkRow[]>("review-benchmarks");
      if (request.input.revision !== row.revision) throw new Conflict();
      changes.push({ key: row.key, revision: row.revision, value: request.input.rows });
    } else {
      const [dataRow, boardRow] = await this.store.getMany([
        "review-data/" + sid,
        "review-board/" + sid,
      ]);
      const data = (dataRow.value as ReviewData | null) || emptyReviewData(),
        board = (boardRow.value as ReviewBoard | null) || { evaluations: [], comments: [] };
      if (request.input.revision !== boardRow.revision) throw new Conflict();
      if (request.action === "saveEvaluation") {
        const v = request.input.evaluation,
          prior = v.id ? board.evaluations.find((e) => e.id === v.id) : undefined;
        if (v.id && (!prior || prior.authorId !== actor.id))
          throw new TraceError("본인이 작성한 평가만 수정할 수 있습니다.", 403);
        if (!prior && board.evaluations.some((e) => e.id === requestId)) throw new Conflict();
        const unchanged =
          prior &&
          (["dataRevision", "ratings", "summary", "questions", "nextSteps"] as const).every(
            (field) => JSON.stringify(prior[field]) === JSON.stringify(v[field]),
          );
        const withdraw = prior?.status === "shared" && v.status === "draft" && unchanged;
        if (
          !withdraw &&
          (v.dataRevision !== dataRow.revision || (prior && prior.dataRevision !== v.dataRevision))
        )
          throw new TraceError(
            "학생부 자료가 변경되었습니다. 기존 평가는 보존하고 새 평가를 작성하세요.",
            409,
          );
        const available = new Set([...data.grades, ...data.activities].map((r) => r.id));
        if (!withdraw && v.ratings.some((r) => r.evidenceIds.some((id) => !available.has(id))))
          throw new TraceError("현재 자료에 있는 평가 근거를 선택하세요.");
        if (
          v.status === "shared" &&
          v.ratings.some((r) => r.score !== null && (!r.reason || r.evidenceIds.length === 0))
        )
          throw new TraceError("점수를 공유하려면 판단 이유와 학생부 근거를 함께 입력하세요.");
        if (!prior && board.evaluations.length >= 100)
          throw new TraceError("평가 개수 한도에 도달했습니다.", 413);
        const now = new Date().toISOString();
        const evaluation: MockEvaluation = {
          ...v,
          id: prior?.id || requestId,
          authorId: actor.id,
          authorName: prior?.authorName || actor.name,
          templateVersion: prior?.templateVersion || reviewTemplateVersion,
          createdAt: prior?.createdAt || now,
          updatedAt: now,
        };
        board.evaluations = [
          ...board.evaluations.filter((e) => e.id !== evaluation.id),
          evaluation,
        ];
      } else {
        const v = request.input,
          evaluation = board.evaluations.find((e) => e.id === v.evaluationId);
        if (!evaluation || evaluation.status !== "shared")
          throw new TraceError("공유된 평가를 선택하세요.", 404);
        if (board.comments.some((c) => c.id === requestId)) throw new Conflict();
        if (board.comments.length >= 500)
          throw new TraceError("토론 댓글 개수 한도에 도달했습니다.", 413);
        board.comments.push({
          id: requestId,
          evaluationId: evaluation.id,
          criterionId: v.criterionId ?? null,
          authorId: actor.id,
          authorName: actor.name,
          body: v.body,
          createdAt: new Date().toISOString(),
        });
      }
      bounded(board);
      guards.push({ key: dataRow.key, revision: dataRow.revision });
      changes.push({ key: boardRow.key, revision: boardRow.revision, value: board });
    }
    const result = { saved: true as const };
    await this.store.commit({
      id: "review_" + actorId + "_" + requestId,
      changes: [
        ...guards,
        ...changes,
        { key: receipt.key, revision: receipt.revision, value: { digest, result } },
      ],
    });
    return result;
  }
  private async withdrawChangedGrades(
    sid: string,
    before: ReviewData["grades"],
    after: ReviewData["grades"],
    changes: Change[],
  ) {
    const unchanged =
      JSON.stringify(projectStudentGrades(before)) ===
        JSON.stringify(projectStudentGrades(after)) && !after.some((row) => row.remarkState);
    if (!unchanged) {
      const publication = await this.store.get<{ state: string }>(
        "student-grade-publication/" + sid,
      );
      changes.push({
        key: publication.key,
        revision: publication.revision,
        ...(publication.value?.state === "published"
          ? { value: { ...publication.value, state: "withdrawn" } }
          : {}),
      });
    }
    return unchanged;
  }
}
