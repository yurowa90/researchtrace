import { z } from "zod";
import { requireAdmin, requireStudent } from "./access";
import { mac } from "./crypto";
import {
  Conflict,
  TraceError,
  type Account,
  type Change,
  type Directory,
  type Store,
  type Student,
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
const revision = z.number().int().nonnegative();
const grade = z.number().int().min(1).max(3);
const semester = z.number().int().min(1).max(2);
const credits = z.number().min(0).max(30);
const text = (max: number) => z.string().trim().max(max);
const criterion = z.enum(
  reviewCriteria.map((c) => c.id) as [
    (typeof reviewCriteria)[number]["id"],
    ...(typeof reviewCriteria)[number]["id"][],
  ],
);
const count = z.number().int().min(0).max(400);
const unique = <T>(rows: T[], key: (row: T) => string) =>
  new Set(rows.map(key)).size === rows.length;
const gradeSchema = z
  .object({
    id: rowId,
    grade,
    semester,
    subject: text(120).min(1),
    subjectGroup: text(120).min(1),
    credits,
    scale: z.enum(["rank9", "rank5", "achievement"]),
    rank: z.number().int().min(1).max(9).nullable(),
    achievement: z.enum(["", "A", "B", "C", "D", "E", "P"]),
    rawScore: z.number().min(0).max(100).nullable(),
    major: z.boolean(),
    recommended: z.boolean(),
    core: z.boolean(),
    sourcePage: text(80),
  })
  .strict()
  .refine(
    (v) =>
      v.scale === "achievement"
        ? v.rank === null
        : v.rank === null || v.rank <= (v.scale === "rank5" ? 5 : 9),
    "성적 체계를 확인하세요.",
  );
const attendanceSchema = z
  .object({
    grade,
    schoolDays: count.nullable(),
    illness: count,
    unexcused: count,
    other: count,
    late: count,
    early: count,
    missed: count,
    note: text(2000),
  })
  .strict()
  .refine(
    (v) => v.schoolDays === null || v.illness + v.unexcused + v.other <= v.schoolDays,
    "결석일수를 확인하세요.",
  );
const activitySchema = z
  .object({
    id: rowId,
    kind: z.enum(["creative", "subject"]),
    grade,
    semester: semester.nullable(),
    area: text(120),
    subject: text(120),
    subjectGroup: text(120),
    credits: credits.nullable(),
    text: text(20000).min(1),
    sourcePage: text(80),
  })
  .strict()
  .refine(
    (v) =>
      v.kind === "creative" ? v.area.length > 0 : v.subject.length > 0 && v.subjectGroup.length > 0,
    "활동 영역 또는 과목을 확인하세요.",
  );
export const reviewDataSchema = z
  .object({
    format: z.literal("TRACE-review-data-v1"),
    sourceLabel: text(200),
    sourceVersion: text(120),
    courseBasis: text(1000),
    grades: z.array(gradeSchema).max(200),
    attendance: z.array(attendanceSchema).max(3),
    activities: z.array(activitySchema).max(200),
  })
  .strict()
  .refine(
    (v) =>
      unique([...v.grades, ...v.activities], (r) => r.id) &&
      unique(v.grades, (r) => JSON.stringify([r.grade, r.semester, r.subject])) &&
      unique(v.attendance, (r) => String(r.grade)),
    "자료 번호, 같은 학기의 과목 또는 출결 학년이 중복되었습니다.",
  );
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
      input: z.object({ revision, data: reviewDataSchema }).strict(),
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
    // Withdrawing a shared evaluation while a read is in flight must not return
    // that evaluation or its discussion from the earlier board snapshot.
    const currentRows = await this.store.getMany([data.key, board.key, benchmarks.key]);
    if (currentRows.some((row, i) => row.revision !== [data, board, benchmarks][i].revision))
      throw new Conflict();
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
      boardRevision: board.revision,
      benchmarkRevision: benchmarks.revision,
      benchmarks: (benchmarks.value as BenchmarkRow[] | null) || [],
      evaluations,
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
    if (request.action === "saveData" || request.action === "saveBenchmarks") requireAdmin(actor);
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
      if (row.value)
        changes.push({
          key: "review-data-history/" + sid + "/" + row.revision,
          revision: 0,
          value: row.value,
        });
      changes.push({ key: row.key, revision: row.revision, value: request.input.data });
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
        if (v.dataRevision !== dataRow.revision || (prior && prior.dataRevision !== v.dataRevision))
          throw new TraceError(
            "학생부 자료가 변경되었습니다. 기존 평가는 보존하고 새 평가를 작성하세요.",
            409,
          );
        const available = new Set([...data.grades, ...data.activities].map((r) => r.id));
        if (v.ratings.some((r) => r.evidenceIds.some((id) => !available.has(id))))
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
}
