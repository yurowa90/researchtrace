import { z } from "zod";
import { requireAdmin, requireStudent } from "./access";
import {
  Conflict,
  TraceError,
  type Account,
  type Directory,
  type Store,
  type Student,
  type Versioned,
} from "./model";
import type { GradeRow, ReviewActivity, ReviewData } from "./review-model";
import { reviewDataSchema } from "./review-service";
import type { ReviewRetraction } from "./record-extract/types";

type EvidenceIdentity = {
  studentId: string;
  viewerId: string;
  evidenceId: string;
  dataRevision: number;
  currentRevision: number;
  sourceLabel: string;
  sourceVersion: string;
  courseBasis: string;
  retracted?: boolean;
  retraction?: ReviewRetraction;
};
export type ReviewEvidence = EvidenceIdentity &
  ({ kind: "grade"; row: GradeRow } | { kind: "activity"; row: ReviewActivity });
type Scope = {
  account: Versioned<Account> & { value: Account };
  directory: Versioned<Directory> & { value: Directory };
  student: Student;
  archive?: Versioned<Student[]>;
};
const accountId = z.string().regex(/^[A-Za-z0-9_-]{8,80}$/);
const rowId = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const revisionNumber = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);

/** Exact versioned, teacher-only structured evidence. It never reads a PDF/blob. */
export class EvidenceService {
  private readonly store: Store;
  constructor(store: Store) {
    this.store = store;
  }

  private async scope(
    actorId: string,
    sid: string,
    archive: boolean,
    expected: Account,
  ): Promise<Scope> {
    accountId.parse(actorId);
    const [a, d] = await this.store.getMany(["account/" + actorId, "directory"]);
    const actor = a.value as Account | null,
      directory = d.value as Directory | null;
    if (!actor?.active || actor.credentialVersion !== expected.credentialVersion)
      throw new TraceError("로그인이 필요합니다.", 401);
    // Do not reveal whether a student's requested evidence/student/version exists.
    if (actor.role === "student")
      throw new TraceError("서류평가 근거는 교사만 열람할 수 있습니다.", 403);
    accountId.parse(sid);
    if (!directory) throw new TraceError("학교 초기 설정이 필요합니다.", 503);
    if (!directory.members.some((m) => m.id === actor.id && m.active && m.role === actor.role))
      throw new TraceError("로그인이 필요합니다.", 401);
    let old: Versioned<Student[]> | undefined;
    if (archive) {
      requireAdmin(actor);
      old = await this.store.get<Student[]>("archive-index");
    }
    const student = requireStudent(actor, sid, {
      ...directory,
      students: old ? [...directory.students, ...(old.value || [])] : directory.students,
    });
    return {
      account: { ...a, value: actor },
      directory: { ...d, value: directory },
      student,
      archive: old,
    };
  }

  async view(
    actor: Account,
    sid: string,
    revision: number,
    evidenceId: string,
    archive = false,
  ): Promise<ReviewEvidence> {
    const scope = await this.scope(actor.id, sid, archive, actor);
    revisionNumber.parse(revision);
    rowId.parse(evidenceId);
    const currentKey = "review-data/" + sid,
      historyKey = "review-data-history/" + sid + "/" + revision;
    const [current, historical, retractionRow] = await this.store.getMany([
      currentKey,
      historyKey,
      "audit/review-retraction/" + sid + "/" + revision,
    ]);
    const verifyScope = async () => {
      const fresh = await this.scope(actor.id, sid, archive, scope.account.value);
      if (
        fresh.account.revision !== scope.account.revision ||
        fresh.directory.revision !== scope.directory.revision ||
        fresh.archive?.revision !== scope.archive?.revision
      )
        throw new Conflict();
    };
    // Only a fresh, authorized viewer may distinguish a missing row from lost access.
    const missing = async (): Promise<never> => {
      await verifyScope();
      throw new TraceError("근거 자료를 찾을 수 없습니다.", 404, "REVIEW_TARGET_MISSING");
    };
    if (!current.value || revision > current.revision) return missing();
    const source = revision === current.revision ? current : historical;
    if (!source.value) return missing();
    const parsed = reviewDataSchema.safeParse(source.value);
    if (!parsed.success)
      throw new TraceError("저장된 근거 자료를 확인할 수 없습니다. 관리자에게 확인해 주세요.", 503);
    const data: ReviewData = parsed.data;
    const grade = data.grades.find((row) => row.id === evidenceId),
      activity = data.activities.find((row) => row.id === evidenceId);
    if (!grade && !activity) return missing();
    const rows = source === current ? [current, retractionRow] : [current, source, retractionRow];
    const freshRows = await this.store.getMany(rows.map((row) => row.key));
    if (freshRows.some((row, i) => row.revision !== rows[i].revision)) throw new Conflict();
    await verifyScope();
    const identity: EvidenceIdentity = {
      studentId: sid,
      viewerId: scope.account.value.id,
      evidenceId,
      dataRevision: revision,
      currentRevision: current.revision,
      sourceLabel: data.sourceLabel,
      sourceVersion: data.sourceVersion,
      courseBasis: data.courseBasis,
      ...(retractionRow.value
        ? { retracted: true, retraction: retractionRow.value as ReviewRetraction }
        : {}),
    };
    if (grade) return { ...identity, kind: "grade", row: grade };
    return { ...identity, kind: "activity", row: activity! };
  }
}
