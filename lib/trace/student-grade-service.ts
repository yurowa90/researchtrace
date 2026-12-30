import { z } from "zod";
import { requireAdmin, requireStudent } from "./access";
import { hash } from "./crypto";
import { summarizeGrades } from "./grade-summary";
import {
  Conflict,
  TraceError,
  type Account,
  type Directory,
  type Store,
  type Versioned,
} from "./model";
import type { GradeRow, ReviewData } from "./review-model";
const revision = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const inputSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("publish"),
      dataRevision: revision,
      publicationRevision: revision,
      confirmed: z.literal(true),
    })
    .strict(),
  z.object({ action: z.literal("retract"), publicationRevision: revision }).strict(),
  z
    .object({
      action: z.literal("report"),
      publicationVersion: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
      message: z.string().trim().min(1).max(2000),
    })
    .strict(),
]);
export function projectStudentGrades(rows: GradeRow[]) {
  return rows.map((r) => ({
    grade: r.grade,
    semester: r.semester,
    subject: r.subject,
    subjectGroup: r.subjectGroup,
    credits: r.valueStates?.credits && r.valueStates.credits !== "value" ? 0 : r.credits,
    creditUnit: r.creditUnit ?? (r.creditUnit === null ? null : "credit"),
    scale: r.scale,
    rank: r.valueStates?.rank && r.valueStates.rank !== "value" ? null : r.rank,
    achievement: r.achievement,
    rawScore: r.valueStates?.rawScore && r.valueStates.rawScore !== "value" ? null : r.rawScore,
    major: r.major,
    recommended: r.recommended,
    core: r.core,
  }));
}
type PublicRow = ReturnType<typeof projectStudentGrades>[number];
type Publication = {
  format: "TRACE-student-grade-publication-v1";
  state: "published" | "withdrawn";
  sourceDataRevision: number;
  fingerprint: string;
  publishedAt: string;
  publishedBy: string;
  rows: PublicRow[];
};
const publicationKey = (id: string) => "student-grade-publication/" + id;
export class StudentGradeService {
  readonly store: Store;
  constructor(store: Store) {
    this.store = store;
  }
  private async scope(actor: Account, studentId: string) {
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(studentId))
      throw new TraceError("자료를 찾을 수 없습니다.", 404);
    const a = await this.store.get<Account>("account/" + actor.id),
      d = await this.store.get<Directory>("directory");
    if (!a.value?.active || a.value.credentialVersion !== actor.credentialVersion)
      throw new TraceError("로그인이 필요합니다.", 401);
    if (!d.value) throw new TraceError("학교 설정을 확인하세요.", 503);
    if (!d.value.members.some((m) => m.id === a.value!.id && m.active && m.role === a.value!.role))
      throw new TraceError("로그인이 필요합니다.", 401);
    const student = requireStudent(a.value, studentId, d.value);
    if (student.status !== "active") throw new TraceError("자료를 찾을 수 없습니다.", 404);
    return { a, d, actor: a.value, student };
  }
  private async recheck(rows: Versioned[]) {
    const fresh = await this.store.getMany(rows.map((r) => r.key));
    if (fresh.some((r, i) => r.revision !== rows[i].revision)) throw new Conflict();
  }
  async view(actor: Account, studentId: string) {
    const s = await this.scope(actor, studentId),
      p = await this.store.get<Publication>(publicationKey(studentId)),
      data = await this.store.get<ReviewData>("review-data/" + studentId);
    const guards: Versioned[] = [s.a, s.d, p, data];
    let publication = null;
    const v = p.value;
    if (
      v?.format === "TRACE-student-grade-publication-v1" &&
      v.state === "published" &&
      Array.isArray(v.rows) &&
      v.rows.length &&
      Number.isSafeInteger(v.sourceDataRevision) &&
      v.sourceDataRevision > 0 &&
      typeof v.publishedAt === "string" &&
      Number.isFinite(Date.parse(v.publishedAt)) &&
      typeof v.fingerprint === "string" &&
      data.value &&
      !data.value.grades.some((row) => row.remarkState)
    ) {
      const retracted = await this.store.get<{ gradeProjectionUnchanged?: boolean }>(
        "audit/review-retraction/" + studentId + "/" + v.sourceDataRevision,
      );
      guards.push(retracted);
      const fingerprint = await hash(JSON.stringify(projectStudentGrades(data.value.grades)));
      if (
        (!retracted.value || retracted.value.gradeProjectionUnchanged === true) &&
        fingerprint === v.fingerprint &&
        (await hash(JSON.stringify(v.rows))) === v.fingerprint
      ) {
        const clean = projectStudentGrades(
            v.rows.map((r, i) => ({ ...r, id: String(i), sourcePage: "" })),
          ),
          summary = summarizeGrades(clean.map((r, i) => ({ ...r, id: String(i), sourcePage: "" })));
        publication = {
          publishedAt: v.publishedAt,
          version: await hash(JSON.stringify({ rows: clean, publishedAt: v.publishedAt })),
          rows: clean,
          summary: {
            scale: summary.scale,
            semesters: summary.semesters,
            cumulative: summary.cumulative,
          },
        };
      }
    }
    await this.recheck(guards);
    return {
      student: { name: s.student.name, number: s.student.number, year: s.student.year },
      publication,
    };
  }
  async manage(actor: Account, studentId: string) {
    const s = await this.scope(actor, studentId);
    requireAdmin(s.actor);
    const data = await this.store.get<ReviewData>("review-data/" + studentId),
      p = await this.store.get<Publication>(publicationKey(studentId));
    const rows = data.value ? projectStudentGrades(data.value.grades) : [];
    const preview = rows.length
      ? summarizeGrades(
          rows.map((r, i) => ({
            ...r,
            id: String(i),
            sourcePage: "",
            remarkState: data.value?.grades[i].remarkState,
          })),
        )
      : null;
    const reports = await this.store.get<Array<{ message: string; at: string; actorName: string }>>(
      "audit/student-grade-reports/" + studentId,
    );
    await this.recheck([s.a, s.d, data, p, reports]);
    return {
      reports: reports.value || [],
      dataRevision: data.revision,
      publicationRevision: p.revision,
      state: p.value?.state ?? "unpublished",
      rows,
      summary: preview
        ? { scale: preview.scale, semesters: preview.semesters, cumulative: preview.cumulative }
        : null,
    };
  }
  async write(actor: Account, studentId: string, requestId: string, input: unknown) {
    const s = await this.scope(actor, studentId);
    const action = (input as { action?: unknown } | null)?.action;
    if (action !== "report") requireAdmin(s.actor);
    else if (s.actor.role === "student")
      throw new TraceError("교사만 오류를 제보할 수 있습니다.", 403);
    if (s.d.value?.maintenance) throw new Conflict();
    let v: z.infer<typeof inputSchema>;
    try {
      v = inputSchema.parse(input);
    } catch {
      throw new TraceError("입력 내용을 확인하세요.", 400);
    }
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(requestId))
      throw new TraceError("요청 번호를 확인하세요.", 400);
    const digest = await hash(JSON.stringify({ actor: s.actor.id, studentId, v })),
      receiptKey = "receipt/student-grade/" + requestId,
      receipt = await this.store.get<{ digest: string; result: { state: string } }>(receiptKey);
    if (receipt.value) {
      if (receipt.value.digest !== digest) throw new Conflict();
      await this.recheck([s.a, s.d, receipt]);
      return receipt.value.result;
    }
    const p = await this.store.get<Publication>(publicationKey(studentId));
    if (v.action !== "report" && p.revision !== v.publicationRevision) throw new Conflict();
    const guards: Versioned[] = [s.a, s.d, p, receipt];
    const at = new Date().toISOString();
    let value = p.value;
    if (v.action === "publish") {
      const data = await this.store.get<ReviewData>("review-data/" + studentId),
        retracted = await this.store.get(
          "audit/review-retraction/" + studentId + "/" + v.dataRevision,
        );
      guards.push(data, retracted);
      if (data.revision !== v.dataRevision || !data.value || retracted.value) throw new Conflict();
      if (data.value.grades.some((row) => row.remarkState))
        throw new TraceError("입력 내용을 확인하세요.", 400);
      const rows = projectStudentGrades(data.value.grades);
      if (!rows.length) throw new TraceError("발행할 성적이 없습니다.", 400);
      summarizeGrades(rows.map((r, i) => ({ ...r, id: String(i), sourcePage: "" })));
      value = {
        format: "TRACE-student-grade-publication-v1",
        state: "published",
        sourceDataRevision: data.revision,
        fingerprint: await hash(JSON.stringify(rows)),
        rows,
        publishedAt: at,
        publishedBy: s.actor.id,
      };
    } else if (v.action === "retract") {
      if (!value) throw new Conflict();
      value = { ...value, state: "withdrawn" };
    } else {
      const source = await this.store.get("review-data/" + studentId);
      const sourceRetraction = await this.store.get(
        "audit/review-retraction/" + studentId + "/" + value?.sourceDataRevision,
      );
      guards.push(source, sourceRetraction);
      const visible = await this.view(actor, studentId);
      if (!visible.publication || visible.publication.version !== v.publicationVersion)
        throw new Conflict();
    }
    const reports =
      v.action === "report"
        ? await this.store.get<Array<{ message: string; at: string; actorName: string }>>(
            "audit/student-grade-reports/" + studentId,
          )
        : null;
    if (reports) guards.push(reports);
    const result = { state: v.action === "report" ? "reported" : value!.state };
    const auditKey = "audit/student-grade/" + requestId,
      audit = await this.store.get(auditKey);
    guards.push(audit);
    await this.store.commit({
      id: "student-grade-" + requestId,
      changes: guards.map((r) => ({
        key: r.key,
        revision: r.revision,
        ...(r.key === p.key && v.action !== "report"
          ? { value }
          : reports && r.key === reports.key && v.action === "report"
            ? {
                value: [
                  ...(reports.value || []),
                  { message: v.message, at, actorName: s.actor.name },
                ].slice(-50),
              }
            : r.key === receiptKey
              ? { value: { digest, result } }
              : r.key === auditKey
                ? {
                    value: {
                      action: v.action,
                      actorId: s.actor.id,
                      studentId,
                      at,
                      publicationRevision: p.revision,
                      ...(v.action === "report" ? { message: v.message } : {}),
                    },
                  }
                : {}),
      })),
    });
    return result;
  }
}
