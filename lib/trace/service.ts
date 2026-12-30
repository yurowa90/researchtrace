import { StudentGradeService } from "./student-grade-service";
import { citationSchema, requireCitations } from "./library";
import { z } from "zod";
import { mac, randomKey, hash, encrypt, decrypt } from "./crypto";
import {
  canReadEntry,
  canWriteKind,
  requireAdmin,
  requireStudent,
  publicDirectory,
  publicStudent,
  assignedTeachers,
} from "./access";
import {
  aliasIndex,
  planRegistration,
  normalizeStudentName,
  replacementRelations,
} from "./student-roster";
import { checkDirectory } from "./directory-check";
import { parseStudentNumber } from "./student-number";
import { studentAccountId } from "./account-id";
import { formatLoginId } from "./login-id";
import { canonicalStudentKey, randomLoginKey, validateCustomKey } from "./key-policy";
import { customKeyMessages } from "./key-messages";
import { studentFileSources, importDriveFile, detachFile } from "./student-file-service";
import {
  Conflict,
  TraceError,
  isKeyIssued,
  emptyStudent,
  memberOf,
  studentKey,
  type Change,
  type Account,
  type Directory,
  type Entry,
  type Store,
  type StudentDocument,
  type Versioned,
  type Student,
  type Group,
  type Reference,
} from "./model";
export const idSchema = z.string().regex(/^[a-zA-Z0-9_-]{8,80}$/);
const text = (max: number) => z.string().trim().min(1).max(max);
const recordSchema = z
  .object({
    references: z.array(citationSchema).max(10).optional(),
    feedbackPublication: z.enum(["draft", "published", "withdrawn"]).optional(),
    id: idSchema.optional(),
    studentId: idSchema,
    revision: z.number().int().nonnegative(),
    kind: z.enum([
      "plan",
      "activity",
      "reflection",
      "question",
      "counseling",
      "feedback",
      "grades",
      "analysis",
    ]),
    title: text(180),
    body: text(20000),
    sharedWith: z.array(idSchema).max(100).default([]),
    year: z.number().int().min(2000).max(2100),
  })
  .strict();
const accountSchema = z
  .object({
    email: z
      .string()
      .trim()
      .email()
      .max(200)
      .transform((s) => s.toLowerCase()),
    name: text(80),
    role: z.enum(["teacher", "student"]),
    allStudents: z.boolean().default(false),
    number: z.string().trim().max(30).default(""),
    birthDate: z.string().max(10).default(""),
    grade: z.number().int().min(1).max(3).default(1),
    year: z.number().int().min(2000).max(2100),
    className: z.string().trim().max(80).default(""),
  })
  .strict();
function normalizeStudentNumber(input: unknown, existingNumber?: string): unknown {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  const value = input as Record<string, unknown>;
  const number = typeof value.number === "string" ? value.number.trim() : "";
  const parsed = parseStudentNumber(number);
  if (/^\d{5}$/.test(number) && !parsed && value.number !== existingNumber)
    throw new TraceError("학번은 학년 1~3, 학급과 번호는 각각 01~99인 5자리 숫자로 입력하세요.");
  // Existing nonstandard numbers retain their explicitly supplied school fields.
  return parsed ? { ...value, grade: parsed.grade, className: parsed.className } : input;
}
// Protect only aliases reserved by replacement relations. Ordinary legacy
// graduation behaviour is outside this operation's scope.
function requireReplacementAliasAvailable(
  directory: Directory,
  archive: Student[],
  year: number,
  number: string,
  ownerId?: string,
) {
  const alias = `${year}/${number}`;
  const relations = replacementRelations(directory, archive);
  if (
    relations.invalid.has(alias) ||
    [...relations.valid.values()].some(
      (relation) => relation.alias === alias && relation.newStudentId !== ownerId,
    )
  )
    throw new TraceError("재사용할 수 없는 학번입니다.", 409, "ALIAS_RETIRED");
}
function automaticClass(student: Pick<Student, "year" | "number">) {
  const parsed = parseStudentNumber(student.number)!;
  return {
    id: `class-${student.year}-${parsed.grade}-${String(parsed.classNumber).padStart(2, "0")}`,
    name: `${parsed.grade}학년 ${parsed.classNumber}반 (${student.year})`,
  };
}
function joinAutomaticClass(directory: Directory, student: Student) {
  const target = automaticClass(student);
  let group = directory.groups.find((g) => g.id === target.id);
  if (group && (group.kind !== "class" || group.name !== target.name))
    throw new TraceError("자동 학급 그룹과 충돌합니다.", 409, "GROUP_CONFLICT");
  if (!group) {
    group = { ...target, kind: "class", teachers: [], students: [] };
    directory.groups.push(group);
  }
  if (!group.students.includes(student.id)) group.students.push(student.id);
  return group.id;
}
export function validBirthDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value &&
    value < new Date().toISOString().slice(0, 10)
  );
}
const entryKey = (sid: string, eid: string) => "entry/" + sid + "/" + eid;
const summarize = (entry: Entry) => {
  const { body, ...summary } = entry;
  void body;
  return summary;
};
function studentEntry(entry: Entry): Entry {
  if (entry.kind !== "feedback") return entry;
  const at = entry.feedbackPublishedAt || entry.updatedAt;
  return {
    id: entry.id,
    kind: entry.kind,
    title: entry.title,
    body: entry.body,
    authorName: entry.authorName,
    authorId: "",
    sharedWith: [],
    year: entry.year,
    revision: 1,
    createdAt: at,
    updatedAt: at,
  };
}
export class SchoolService {
  store: Store;
  secret: string;
  constructor(store: Store, secret: string) {
    this.store = store;
    this.secret = secret;
  }
  async directory() {
    const d = await this.store.get<Directory>("directory");
    if (!d.value) throw new TraceError("학교 초기 설정이 필요합니다.", 503);
    return d as Versioned<Directory> & { value: Directory };
  }
  async actor(id: string) {
    const a = await this.store.get<Account>("account/" + id);
    if (!a.value?.active) throw new TraceError("로그인이 필요합니다.", 401);
    return a as Versioned<Account> & { value: Account };
  }
  async scopedDirectory(actor: Account, archive = false, directory?: Versioned<Directory>) {
    // A supplied directory is read by authentication in this request, never cached.
    const d = directory ?? (await this.directory());
    if (d.key !== "directory" || !d.value)
      throw new TraceError("학교 초기 설정이 필요합니다.", 503);
    if (archive) {
      requireAdmin(actor);
      const old = await this.store.get<Student[]>("archive-index");
      return { ...d, value: { ...d.value, students: [...d.value.students, ...(old.value || [])] } };
    }
    return d as Versioned<Directory> & { value: Directory };
  }
  async view(
    actor: Account,
    studentId?: string,
    perspective?: string,
    page = 0,
    archive = false,
    directory?: Versioned<Directory>,
  ) {
    const account = await this.store.get<Account>("account/" + actor.id);
    if (!account.value?.active)
      throw new TraceError(
        studentId ? "자료를 찾을 수 없습니다." : "로그인이 필요합니다.",
        studentId ? 404 : 401,
      );
    if (account.value.credentialVersion !== actor.credentialVersion) throw new Conflict();
    actor = account.value;
    const d = await this.scopedDirectory(actor, archive, directory);
    // An administrator reviewing a student sees only that student's projection.
    let viewer = actor;
    if (actor.role === "admin" && perspective === "student" && studentId) {
      const student = requireStudent(actor, studentId, d.value);
      if (!isKeyIssued(student))
        throw new TraceError("인증키 발급 전 학생은 학생 화면을 미리 볼 수 없습니다.", 409);
      viewer = { ...actor, role: "student", studentId, id: student.accountId };
    }
    if (actor.role === "admin" && perspective?.startsWith("teacher:")) {
      const teacher = await this.actor(perspective.slice(8));
      if (teacher.value.role !== "teacher") throw new TraceError("교사를 선택하세요.");
      viewer = teacher.value;
    }
    const readOnly = viewer !== actor;
    if (!studentId) {
      const fresh = await this.store.getMany([account.key, "directory"]);
      if (fresh[0].revision !== account.revision || fresh[1].revision !== d.revision)
        throw new Conflict();
      return {
        viewer: memberOf(actor),
        ...publicDirectory(viewer, d.value),
        directoryRevision: viewer.role === "student" ? 0 : d.revision,
        readOnly,
      };
    }
    const student = requireStudent(viewer, studentId, d.value);
    const doc = await this.store.get<StudentDocument>(studentKey(student));
    const data = doc.value || emptyStudent();
    const visible = data.entries
      .filter(
        (e) =>
          (viewer.role !== "student" || e.kind !== "question" || e.authorId === viewer.id) &&
          canReadEntry(viewer, e, student, d.value),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const offset = Math.max(0, Math.floor(page)) * 30;
    const keys = visible.slice(offset, offset + 30).map((e) => entryKey(student.id, e.id));
    const records = keys.length ? await this.store.getMany(keys) : [];
    const entries = records.map((row, i) => {
      const e = row.value as Entry | null,
        summary = visible[offset + i];
      if (
        !e ||
        e.id !== summary.id ||
        e.revision !== summary.revision ||
        e.kind !== summary.kind ||
        (e.kind === "question" && (e.authorId !== summary.authorId || e.year !== summary.year)) ||
        e.feedbackPublication !== summary.feedbackPublication ||
        e.feedbackPolicyVersion !== summary.feedbackPolicyVersion ||
        !canReadEntry(viewer, e, student, d.value)
      )
        throw new Conflict();
      return viewer.role === "student" ? studentEntry(e) : e;
    });
    const guards = [account, d, doc],
      fresh = await this.store.getMany(guards.map((row) => row.key));
    if (fresh.some((row, i) => row.revision !== guards[i].revision)) throw new Conflict();
    return {
      viewer: memberOf(actor),
      ...publicDirectory(viewer, d.value),
      directoryRevision: viewer.role === "student" ? 0 : d.revision,
      student: publicStudent(viewer, student),
      revision: viewer.role === "student" ? 0 : doc.revision,
      document: {
        entries,
        files:
          viewer.role === "student"
            ? []
            : viewer.role === "admin"
              ? data.files
              : data.files.map((file) => {
                  const visible = { ...file };
                  delete visible.source;
                  return visible;
                }),
      },
      page: Math.floor(offset / 30),
      hasNext: visible.length > offset + 30,
      shareTargets:
        viewer.role === "student"
          ? []
          : d.value.members
              .filter((m) => assignedTeachers(student, d.value).includes(m.id))
              .map((m) => ({ id: m.id, name: m.name })),
      readOnly,
    };
  }
  async write(actorId: string, requestId: string, action: string, input: unknown) {
    idSchema.parse(requestId);
    const [a, d] = await Promise.all([this.actor(actorId), this.directory()]);
    if (d.value.maintenance && action !== "maintenance")
      throw new TraceError(
        "백업 또는 점검 중입니다. 입력을 보존하고 잠시 후 다시 저장하세요.",
        409,
      );
    const actor = a.value;
    if (action !== "saveEntry") requireAdmin(actor);
    else {
      const v = recordSchema.parse(input);
      requireStudent(actor, v.studentId, d.value);
      if (!canWriteKind(actor, v.kind))
        throw new TraceError("이 기록을 작성할 권한이 없습니다.", 403);
    }
    // Check ID-student credential operations before password schemas or replay handling.
    if (action === "account" && input && typeof input === "object" && !Array.isArray(input)) {
      const raw = input as Record<string, unknown>;
      if (("reissue" in raw || "personalPassword" in raw) && idSchema.safeParse(raw.id).success) {
        const row = await this.store.get<Account>("account/" + raw.id);
        if (row.value?.role === "student" && row.value.email === null)
          throw new TraceError(
            "학생 인증키는 학급 발급 화면에서 재발급하세요.",
            400,
            "USE_CLASS_ISSUE",
          );
      }
    }
    const customPassword =
      action === "account" &&
      input !== null &&
      typeof input === "object" &&
      "personalPassword" in input;
    const requestBody = JSON.stringify({ action, input });
    // A keyed digest prevents short personal passwords from being guessed from stored receipts.
    const digest =
      customPassword ||
      action === "registerStudents" ||
      action === "issueStudentKeys" ||
      action === "replaceLegacyTestStudent"
        ? await mac(this.secret, "account-request/" + actorId, requestBody)
        : await hash(requestBody);
    const receipt = await this.store.get<{
      digest: string;
      credential?: { id: string; version: number };
      result: { format: string; iv: string; data: string };
    }>("secure-result/" + actorId + "_" + requestId);
    if (receipt.value) {
      if (receipt.value.digest !== digest)
        throw new TraceError("요청 번호가 다른 입력에 사용되었습니다.", 409, "REQUEST_REUSED");
      if (receipt.value.credential) {
        const current = await this.store.get<Account>("account/" + receipt.value.credential.id);
        if (
          !current.value?.active ||
          current.value.credentialVersion !== receipt.value.credential.version
        )
          throw new TraceError(
            "계정 또는 발급정보가 변경되었습니다. 새 요청으로 재발급하세요.",
            409,
          );
      }
      return decrypt(this.secret, receipt.value.result);
    }
    const guards = [
      { key: a.key, revision: a.revision },
      { key: d.key, revision: d.revision },
    ];
    const commit = async (
      changes: Change[],
      result: unknown = { saved: true },
      credentialAccount?: Account,
    ) => {
      const account =
        credentialAccount ??
        (typeof (result as { issuedKey?: string }).issuedKey === "string"
          ? (changes.find((c) => c.key.startsWith("account/") && c.value)?.value as
              Account | undefined)
          : undefined);
      const credential = account
        ? { id: account.id, version: account.credentialVersion }
        : undefined;
      return this.store.commit({
        id: actor.id + "_" + requestId,
        changes: [
          ...guards.filter((g) => !changes.some((c) => c.key === g.key)),
          ...changes,
          {
            key: receipt.key,
            revision: receipt.revision,
            value: {
              digest,
              ...(credential ? { credential } : {}),
              result: await encrypt(this.secret, result),
            },
          },
        ],
      });
    };
    if (action === "issueStudentKeys") {
      const v = z
        .object({
          studentIds: z
            .array(idSchema)
            .min(1)
            .max(40)
            .refine((ids) => new Set(ids).size === ids.length),
          reissue: z.boolean().optional(),
          releaseTrusted: z.boolean().optional(),
          key: z.string().optional(),
        })
        .strict()
        .refine((v) => v.releaseTrusted === undefined || v.reissue === true)
        .refine((v) => v.key === undefined || v.studentIds.length === 1)
        .parse(input);
      const students = v.studentIds.map((id) => {
        const student = d.value.students.find((s) => s.id === id && s.status === "active");
        if (!student) throw new TraceError("재학생을 찾을 수 없습니다.", 404);
        return student;
      });
      // 학생 수만큼 따로 읽으면 Google 저장소의 RPC가 늘어 Worker 하위 요청 한도를 넘는다. 한 번에 읽는다.
      const accountIds = await Promise.all(
        students.map((s) => s.accountId ?? studentAccountId(this.secret, s.id)),
      );
      const accounts = (await this.store.getMany(
        accountIds.map((id) => "account/" + id),
      )) as Versioned<Account>[];
      if (students.some((s, i) => s.accountId !== null && accounts[i].value?.email != null))
        throw new TraceError("옛 이메일 학생은 계정 재발급을 이용하세요.", 400, "LEGACY_STUDENT");
      const first = students[0];
      if (
        students.some(
          (s) =>
            s.year !== first.year || s.grade !== first.grade || s.className !== first.className,
        )
      )
        throw new TraceError("같은 학년도·학년·반의 학생을 선택하세요.", 400, "MIXED_CLASSES");
      if (!v.reissue && students.some((s) => s.accountId !== null))
        throw new TraceError(
          "이미 발급된 학생이 있습니다. 재발급을 선택하세요.",
          409,
          "ALREADY_ISSUED",
        );
      for (const [i, student] of students.entries()) {
        const row = accounts[i];
        if (student.accountId === null) {
          if (row.value || row.revision)
            throw new TraceError(
              "기존 계정 행이 있어 첫 발급할 수 없습니다.",
              409,
              "ACCOUNT_EXISTS",
            );
        } else if (
          !row.value ||
          row.value.email !== null ||
          row.value.role !== "student" ||
          row.value.studentId !== student.id ||
          row.value.id !== student.accountId
        ) {
          throw new TraceError("학생 계정 연결을 확인하세요.", 409);
        }
      }
      const changes: Change[] = [];
      const custom = v.key !== undefined;
      if (custom) {
        const validation = validateCustomKey(v.key, first);
        if (!validation.ok)
          throw new TraceError(customKeyMessages[validation.reason], 400, "INVALID_KEY");
        const index = await this.store.get<{ studentId: string }>(
          "custom-key/" + (await mac(this.secret, "custom-key", canonicalStudentKey(v.key)!)),
        );
        if (index.value && index.value.studentId !== first.id)
          throw new TraceError(
            "다른 학생에게 지정했던 인증키는 사용할 수 없습니다.",
            409,
            "KEY_REUSED",
          );
        changes.push({ key: index.key, revision: index.revision, value: { studentId: first.id } });
      }
      const rates = v.releaseTrusted
        ? ((await this.store.getMany(
            accountIds.map((id) => "rate/" + id + "/id-login"),
          )) as Versioned<{
            failures: number;
            until: number;
            devices: Record<string, unknown>;
            trustEpoch: number;
          }>[])
        : [];
      const keys = [];
      let directoryChanged = false;
      for (const [i, student] of students.entries()) {
        const row = accounts[i];
        const id = accountIds[i];
        const key = custom ? canonicalStudentKey(v.key)! : randomLoginKey();
        const account: Account = row.value
          ? { ...row.value, credentialVersion: row.value.credentialVersion + 1 }
          : {
              id,
              email: null,
              name: student.name,
              role: "student",
              active: true,
              allStudents: false,
              studentId: student.id,
              subject: null,
              credentialVersion: 1,
              credentialHash: "",
              identityHash: "",
            };
        account.credentialHash = await mac(
          this.secret,
          "credential/" + id,
          canonicalStudentKey(key)!,
        );
        changes.push({ key: row.key, revision: row.revision, value: account });
        if (student.accountId === null) {
          student.accountId = id;
          d.value.members.push(memberOf(account));
          directoryChanged = true;
        }
        if (v.releaseTrusted) {
          const rate = rates[i];
          changes.push({
            key: rate.key,
            revision: rate.revision,
            value: {
              ...(rate.value ?? { failures: 0, until: 0, devices: {} }),
              trustEpoch: (rate.value?.trustEpoch ?? 0) + 1,
            },
          });
        }
        keys.push({
          studentId: student.id,
          loginId: formatLoginId(student.year, student.number),
          key: custom ? null : key,
          custom,
        });
      }
      if (directoryChanged) changes.push({ key: d.key, revision: d.revision, value: d.value });
      changes.push({
        key: "audit/key-issue/" + requestId,
        revision: 0,
        value: {
          actorId: actor.id,
          at: new Date().toISOString(),
          studentIds: v.studentIds,
          reissue: v.reissue ?? false,
          custom,
        },
      });
      await commit(changes, { saved: true, count: keys.length, withheld: true });
      return { saved: true, count: keys.length, keys };
    }
    if (action === "unlockStudentLogin") {
      const v = z
        .object({ studentId: idSchema, releaseTrusted: z.boolean().optional() })
        .strict()
        .parse(input);
      const student = d.value.students.find((s) => s.id === v.studentId && s.status === "active");
      if (!student) throw new TraceError("재학생을 찾을 수 없습니다.", 404);
      if (!student.accountId) throw new TraceError("인증키가 발급되지 않았습니다.", 409);
      const rate = await this.store.get<{ trustEpoch: number }>(
        "rate/" + student.accountId + "/id-login",
      );
      await commit([
        {
          key: rate.key,
          revision: rate.revision,
          value: {
            failures: 0,
            until: 0,
            devices: {},
            trustEpoch: (rate.value?.trustEpoch ?? 0) + (v.releaseTrusted ? 1 : 0),
          },
        },
        {
          key: "audit/login-unlock/" + requestId,
          revision: 0,
          value: {
            actorId: actor.id,
            at: new Date().toISOString(),
            studentId: student.id,
            releaseTrusted: v.releaseTrusted ?? false,
          },
        },
      ]);
      return { saved: true };
    }
    if (action === "saveEntry") {
      const v = recordSchema.parse(input),
        student = requireStudent(actor, v.studentId, d.value);
      if (!canWriteKind(actor, v.kind))
        throw new TraceError("이 기록을 작성할 권한이 없습니다.", 403);
      const doc = await this.store.get<StudentDocument>(studentKey(student)),
        data = doc.value || emptyStudent();
      const summary = data.entries.find((e) => e.id === v.id);
      const current = await this.store.get<Entry>(entryKey(student.id, v.id || requestId));
      const prior = current.value;
      if (!v.id && data.entries.some((e) => e.id === requestId)) throw new Conflict();
      if (v.id && (!summary || !prior || prior.authorId !== actor.id || prior.kind !== v.kind))
        throw new TraceError("본인이 작성한 기록만 수정할 수 있습니다.", 403);
      if (!v.id && prior) throw new Conflict();
      if (v.revision !== (prior?.revision || 0)) throw new Conflict();
      if (v.kind !== "feedback" && v.feedbackPublication !== undefined)
        throw new TraceError("피드백에만 공개 상태를 지정할 수 있습니다.");
      if (prior && v.kind === "feedback" && v.feedbackPublication === undefined)
        throw new TraceError("피드백의 공개 상태를 선택하세요.");
      if (v.kind !== "counseling" && v.sharedWith.length)
        throw new TraceError("상담 기록만 공유 대상을 지정합니다.");
      if (v.sharedWith.some((id) => !assignedTeachers(student, d.value).includes(id)))
        throw new TraceError("현재 담당 교사만 공유 대상으로 선택할 수 있습니다.");
      const citationGuards = await requireCitations(
        this.store,
        actor,
        v.references || [],
        prior?.references || [],
      );
      const now = new Date().toISOString();
      const entry: Entry = {
        ...(v.references?.length ? { references: v.references } : {}),
        id: prior?.id || requestId,
        kind: v.kind,
        title: v.title,
        ...(v.kind === "feedback"
          ? {
              feedbackPublication: v.feedbackPublication || "draft",
              feedbackPolicyVersion: 2 as const,
            }
          : {}),
        ...(v.kind === "feedback" && v.feedbackPublication === "published"
          ? { feedbackPublishedAt: now }
          : {}),
        body: v.body,
        authorId: actor.id,
        authorName: actor.name,
        sharedWith: [...new Set(v.sharedWith)],
        year: v.year,
        revision: (prior?.revision || 0) + 1,
        createdAt: prior?.createdAt || now,
        updatedAt: now,
      };
      data.entries = [...data.entries.filter((e) => e.id !== entry.id), summarize(entry)];
      await commit([
        ...citationGuards,
        { key: doc.key, revision: doc.revision, value: data },
        { key: current.key, revision: current.revision, value: entry },
        ...(prior
          ? [
              {
                key: `history/${student.id}/${entry.id}/${prior.revision}`,
                revision: 0,
                value: prior,
              },
            ]
          : []),
      ]);
      return { saved: true };
    }
    requireAdmin(actor);
    if (action === "transferAdmin") {
      const v = z.object({ id: idSchema }).strict().parse(input),
        target = await this.actor(v.id);
      if (target.value.role !== "teacher" || !target.value.subject)
        throw new TraceError("최초 연결을 완료한 교사를 선택하세요.");
      target.value.role = "admin";
      target.value.allStudents = false;
      target.value.credentialVersion++;
      if (actor.email?.endsWith("@goedu.kr")) actor.role = "teacher";
      else actor.active = false;
      actor.allStudents = false;
      actor.credentialVersion++;
      d.value.members = d.value.members.map((m) =>
        m.id === actor.id ? memberOf(actor) : m.id === target.value.id ? memberOf(target.value) : m,
      );
      await commit([
        { key: a.key, revision: a.revision, value: actor },
        { key: target.key, revision: target.revision, value: target.value },
        { key: d.key, revision: d.revision, value: d.value },
      ]);
      return { saved: true };
    }
    if (action === "register") {
      const studentInput =
        input !== null && typeof input === "object" && "role" in input && input.role === "student";
      const v = accountSchema.parse(studentInput ? normalizeStudentNumber(input) : input);
      if (d.value.members.some((m) => m.email === v.email))
        throw new TraceError("이미 등록된 이메일입니다.");
      if (v.role === "teacher" && !v.email.endsWith("@goedu.kr"))
        throw new TraceError("교사는 @goedu.kr 계정을 등록하세요.");
      if (v.role === "student" && (!v.number || !validBirthDate(v.birthDate)))
        throw new TraceError("학생 학번과 생년월일을 확인하세요.");
      if (
        v.role === "student" &&
        d.value.students.some(
          (s) => s.status === "active" && s.year === v.year && s.number === v.number,
        )
      )
        throw new TraceError("이미 등록된 학번입니다.");
      const archive =
        v.role === "student" ? await this.store.get<Student[]>("archive-index") : null;
      if (archive) requireReplacementAliasAvailable(d.value, archive.value || [], v.year, v.number);
      const id = await mac(this.secret, "account-id", v.email),
        key = randomKey(),
        sid = crypto.randomUUID();
      const account: Account = {
        id,
        email: v.email,
        name: v.name,
        role: v.role,
        active: true,
        allStudents: v.role === "teacher" && v.allStudents,
        studentId: v.role === "student" ? sid : null,
        subject: null,
        credentialVersion: 1,
        credentialHash: await mac(this.secret, "credential/" + id, key),
        identityHash: await mac(
          this.secret,
          "identity/" + id,
          [v.name, v.number, v.birthDate].join("\n"),
        ),
      };
      d.value.members.push(memberOf(account));
      const changes: Change[] = [
        { key: "account/" + id, revision: 0, value: account },
        { key: d.key, revision: d.revision, value: d.value },
        ...(archive ? [{ key: archive.key, revision: archive.revision }] : []),
      ];
      if (v.role === "student") {
        d.value.students.push({
          id: sid,
          name: v.name,
          number: v.number,
          grade: v.grade,
          year: v.year,
          className: v.className,
          accountId: id,
          status: "active",
        });
        changes.push({
          key: "student/" + sid,
          revision: 0,
          value: emptyStudent(),
        } as unknown as (typeof changes)[number]);
      }
      const result = { issuedKey: key, name: v.name, email: v.email };
      await commit(changes, result);
      return result;
    }
    if (action === "saveGroup") {
      const v = z
        .object({
          id: idSchema.optional(),
          name: text(100),
          kind: z.enum(["class", "club", "career", "first_academy"]),
          teachers: z.array(idSchema).max(100),
          students: z.array(idSchema).max(1500),
          revision: z.number().int(),
        })
        .strict()
        .parse(input);
      if (v.revision !== d.revision) throw new Conflict();
      if (
        v.teachers.some(
          (id) =>
            !d.value.members.some(
              (m) => m.id === id && m.active && (m.role === "teacher" || m.role === "admin"),
            ),
        ) ||
        v.students.some((id) => !d.value.students.some((s) => s.id === id && s.status === "active"))
      )
        throw new TraceError("현재 교사와 재학생을 선택하세요.");
      const g: Group = {
        id: v.id || requestId,
        name: v.name,
        kind: v.kind,
        teachers: [...new Set(v.teachers)],
        students: [...new Set(v.students)],
      };
      d.value.groups = [...d.value.groups.filter((x) => x.id !== g.id), g];
      await commit([{ key: d.key, revision: d.revision, value: d.value }]);
      return { saved: true };
    }
    if (action === "account") {
      const v = z
        .object({
          id: idSchema,
          active: z.boolean().optional(),
          allStudents: z.boolean().optional(),
          reissue: z.boolean().optional(),
          unlink: z.boolean().optional(),
          personalPassword: z.string().trim().min(6).max(128).optional(),
        })
        .strict()
        .parse(input);
      if (
        v.personalPassword !== undefined &&
        (v.reissue !== true ||
          v.active !== undefined ||
          v.allStudents !== undefined ||
          v.unlink !== undefined)
      )
        throw new TraceError("개인 비밀번호 지정은 교사 비밀번호 재발급만으로 요청하세요.");
      const row = await this.store.get<Account>("account/" + v.id);
      if (!row.value) throw new TraceError("계정을 찾을 수 없습니다.", 404);
      if (v.id === actor.id)
        throw new TraceError(
          "관리자 본인 계정은 이 기능에서 변경하지 않습니다. 복구 절차를 이용하세요.",
        );
      if (
        row.value.role === "student" &&
        !d.value.students.some(
          (s) => s.id === row.value!.studentId && s.accountId === row.value!.id,
        )
      )
        throw new TraceError("보관된 이전 명부의 계정은 변경할 수 없습니다.");
      if (row.value.role === "admin")
        throw new TraceError(
          "관리자 계정은 일반 계정 관리에서 변경할 수 없습니다. 관리자 인계 또는 복구 절차를 이용하세요.",
        );
      if (v.personalPassword !== undefined && row.value.role !== "teacher")
        throw new TraceError("개인 비밀번호 지정은 교사 계정에만 사용할 수 있습니다.");
      const key = v.reissue ? (v.personalPassword ?? randomKey()) : undefined,
        changes: Change[] = [];
      if (v.unlink && row.value.subject) {
        const binding = await this.store.get<{ accountId: string }>(
          "subject/" + (await hash(row.value.subject)),
        );
        if (binding.value && binding.value.accountId !== row.value.id) throw new Conflict();
        changes.push({ key: binding.key, revision: binding.revision, value: null });
      }
      row.value = {
        ...row.value,
        active: v.active ?? row.value.active,
        allStudents:
          row.value.role === "teacher" ? (v.allStudents ?? row.value.allStudents) : false,
        subject: v.unlink ? null : row.value.subject,
        credentialVersion: row.value.credentialVersion + 1,
        credentialHash: key
          ? await mac(this.secret, "credential/" + v.id, key)
          : row.value.credentialHash,
      };
      d.value.members = d.value.members.map((m) => (m.id === v.id ? memberOf(row.value!) : m));
      const result =
        v.personalPassword === undefined ? { issuedKey: key, saved: true } : { saved: true };
      await commit(
        [
          ...changes,
          { key: row.key, revision: row.revision, value: row.value },
          { key: d.key, revision: d.revision, value: d.value },
        ],
        result,
        v.personalPassword !== undefined ? row.value : undefined,
      );
      return result;
    }
    if (action === "replaceLegacyTestStudent") {
      const v = z
        .object({
          studentId: idSchema,
          accountId: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
          directoryRevision: z.number().int().nonnegative(),
          year: z.number().int().min(2000).max(2100),
          number: z.string().max(10),
          name: z
            .string()
            .max(200)
            .transform(normalizeStudentName)
            .refine((name) => name !== null),
          reason: z.literal("legacy-test-roster"),
          confirmed: z.literal(true),
        })
        .strict()
        .parse(input);
      if (v.directoryRevision !== d.revision) throw new Conflict();
      const invalidTarget = () =>
        new TraceError(
          "현재 활성 이메일 테스트 명부와 계정 연결을 다시 확인하세요.",
          409,
          "REPLACE_TARGET_INVALID",
        );
      const archive = await this.store.get<Student[]>("archive-index");
      const old = d.value.students.find((s) => s.id === v.studentId);
      if (
        !old ||
        old.status !== "active" ||
        old.replacement ||
        old.graduatedAt !== undefined ||
        old.accountId !== v.accountId ||
        old.year !== v.year ||
        old.number !== v.number ||
        !parseStudentNumber(old.number) ||
        (archive.value || []).some((s) => s.id === old.id)
      )
        throw invalidTarget();
      try {
        if (checkDirectory(d.value, archive.value || []).length) throw invalidTarget();
      } catch {
        throw invalidTarget();
      }
      const account = await this.store.get<Account>("account/" + v.accountId);
      const linked = d.value.members.filter((m) => m.id === v.accountId);
      if (
        !account.value ||
        account.value.id !== v.accountId ||
        !account.value.active ||
        account.value.role !== "student" ||
        account.value.studentId !== old.id ||
        typeof account.value.email !== "string" ||
        !z.string().email().safeParse(account.value.email).success ||
        account.value.id !== (await mac(this.secret, "account-id", account.value.email)) ||
        !Number.isSafeInteger(account.value.credentialVersion) ||
        account.value.credentialVersion < 1 ||
        linked.length !== 1 ||
        Object.entries(memberOf(account.value)).some(
          ([key, value]) => linked[0][key as keyof (typeof linked)[0]] !== value,
        ) ||
        account.value.name !== old.name ||
        account.value.allStudents !== false ||
        aliasIndex(
          { students: d.value.students.filter((s) => s.id !== old.id) },
          archive.value || [],
        ).has(`${old.year}/${old.number}`)
      )
        throw invalidTarget();
      const [doc, oldArchive, ...reviews] = await this.store.getMany([
        "student/" + old.id,
        "archive/" + old.id,
        "review-data/" + old.id,
        "review-board/" + old.id,
        "review-map/" + old.id,
      ]);
      if (oldArchive.revision !== 0 || oldArchive.value !== null) throw invalidTarget();
      const current = doc.value as StudentDocument | null;
      if (
        (current !== null &&
          (!Array.isArray(current.entries) ||
            !Array.isArray(current.files) ||
            current.entries.length !== 0 ||
            current.files.length !== 0)) ||
        reviews.some((row) => row.value !== null)
      )
        throw new TraceError(
          "현재 기록·파일·검토 자료가 있습니다. 별도 검토 후 진행하세요.",
          409,
          "RECORDS_REQUIRE_REVIEW",
        );
      const at = new Date().toISOString();
      const newStudentId = crypto.randomUUID();
      const placement = parseStudentNumber(old.number)!;
      const fresh: Student = {
        id: newStudentId,
        name: v.name!,
        year: old.year,
        number: old.number,
        grade: placement.grade,
        className: placement.className,
        accountId: null,
        status: "active",
      };
      if ([...d.value.students, ...(archive.value || [])].some((s) => s.id === newStudentId))
        throw invalidTarget();
      const preserved: Student = {
        ...old,
        status: "graduated",
        enrollments: [
          ...(old.enrollments || []),
          {
            year: old.year,
            number: old.number,
            grade: old.grade,
            className: old.className,
            status: "replaced",
            at,
          },
        ],
        replacement: {
          kind: "legacy-test-roster",
          newStudentId,
          year: old.year,
          number: old.number,
          requestId,
          at,
        },
      };
      d.value.students = [...d.value.students.filter((s) => s.id !== old.id), fresh];
      d.value.members = d.value.members.filter((m) => m.id !== v.accountId);
      d.value.groups.forEach((g) => {
        g.students = g.students.filter((id) => id !== old.id);
      });
      joinAutomaticClass(d.value, fresh);
      const archived = [...(archive.value || []), preserved];
      if (checkDirectory(d.value, archived).length) throw invalidTarget();
      const result = { saved: true, oldStudentId: old.id, newStudentId };
      await commit(
        [
          { key: d.key, revision: d.revision, value: d.value },
          { key: archive.key, revision: archive.revision, value: archived },
          {
            key: account.key,
            revision: account.revision,
            value: {
              ...account.value,
              active: false,
              credentialVersion: account.value.credentialVersion + 1,
            },
          },
          doc.revision > 0
            ? { key: doc.key, revision: doc.revision, value: null }
            : { key: doc.key, revision: 0 },
          { key: oldArchive.key, revision: 0, value: current || emptyStudent() },
          { key: "student/" + newStudentId, revision: 0 },
          ...reviews.map((row) => ({ key: row.key, revision: row.revision })),
          {
            key: "audit/" + old.id + "/" + requestId,
            revision: 0,
            value: {
              actorId: actor.id,
              action,
              oldStudentId: old.id,
              newStudentId,
              oldAccountId: v.accountId,
              year: old.year,
              number: old.number,
              directoryRevision: d.revision,
              at,
            },
          },
        ],
        result,
      );
      return result;
    }
    if (action === "registerStudents") {
      const v = z
        .object({
          year: z.number().int().min(2000).max(2100),
          students: z
            .array(z.object({ number: z.string().max(10), name: z.string().max(200) }).strict())
            .min(1)
            .max(500),
          classGroups: z.boolean().default(true),
        })
        .strict()
        .parse(input);
      const archive = await this.store.get<Student[]>("archive-index");
      const plan = planRegistration(d.value, archive.value || [], v.year, v.students);
      if (plan.yearOutOfRange)
        throw new TraceError("등록 학년도 범위를 확인하세요.", 400, "YEAR_OUT_OF_RANGE");
      if (plan.invalid.length)
        throw new TraceError(
          `입력 오류 행: ${plan.invalid.map((i) => i + 1).join(", ")}`,
          400,
          "INVALID_ROWS",
        );
      if (plan.duplicates.length)
        throw new TraceError(`중복 학번: ${plan.duplicates.join(", ")}`, 400, "DUPLICATE_NUMBERS");
      if (plan.nameConflicts.length)
        throw new TraceError(
          `이름이 다른 기존 학번: ${plan.nameConflicts.join(", ")}`,
          409,
          "NAME_CONFLICT",
        );
      if (plan.retired.length)
        throw new TraceError(`재사용 금지 학번: ${plan.retired.join(", ")}`, 409, "ALIAS_RETIRED");
      const added: Student[] = plan.add.map((row) => {
        const parsed = parseStudentNumber(row.number)!;
        return {
          id: crypto.randomUUID(),
          name: row.name,
          number: row.number,
          grade: parsed.grade,
          year: v.year,
          className: parsed.className,
          accountId: null,
          status: "active",
        };
      });
      const skipped = d.value.students.filter(
        (s) => s.year === v.year && plan.skip.includes(s.number),
      );
      d.value.students.push(...added);
      const groups = new Set<string>();
      if (v.classGroups)
        for (const student of [...added, ...skipped])
          groups.add(joinAutomaticClass(d.value, student));
      const result = {
        saved: true,
        added: added.length,
        skipped: skipped.length,
        groups: groups.size,
      };
      await commit(
        [
          { key: d.key, revision: d.revision, value: d.value },
          { key: archive.key, revision: archive.revision },
          {
            key: "audit/registration/" + requestId,
            revision: 0,
            value: {
              actorId,
              at: new Date().toISOString(),
              year: v.year,
              added: result.added,
              skipped: result.skipped,
            },
          },
        ],
        result,
      );
      return result;
    }
    if (action === "student") {
      const existingNumber =
        input !== null && typeof input === "object" && "id" in input
          ? d.value.students.find((s) => s.id === input.id && s.status === "active")?.number
          : undefined;
      const v = z
        .object({
          id: idSchema,
          revision: z.number().int(),
          name: text(80),
          number: text(30),
          birthDate: z.string().optional(),
          grade: z.number().int().min(1).max(3),
          year: z.number().int().min(2000).max(2100),
          className: z.string().trim().max(80),
          graduate: z.boolean().default(false),
          reason: z.enum(["graduated", "left"]).default("graduated"),
        })
        .strict()
        .parse(normalizeStudentNumber(input, existingNumber));
      if (v.revision !== d.revision) throw new Conflict();
      const s = requireStudent(actor, v.id, d.value),
        account =
          s.accountId === null ? null : await this.store.get<Account>("account/" + s.accountId);
      if (s.status !== "active") throw new TraceError("졸업생 학적은 변경할 수 없습니다.");
      const idStudent = s.accountId === null || account?.value?.email === null;
      const before = structuredClone(s);
      const at = new Date().toISOString();
      const identityChanged = v.name !== s.name || v.number !== s.number || Boolean(v.birthDate);
      const archive = await this.store.get<Student[]>("archive-index");
      if (idStudent) {
        if (v.birthDate !== undefined)
          throw new TraceError("아이디 학생은 생년월일을 입력하지 않습니다.");
        if (!parseStudentNumber(v.number))
          throw new TraceError("학번은 올바른 5자리 숫자로 입력하세요.");
        if (v.year !== s.year) throw new TraceError("학년도 변경은 일괄 진급 기능으로 처리하세요.");
        if (
          d.value.students.some(
            (x) =>
              x.id !== s.id && x.status === "active" && x.number === v.number && x.year === v.year,
          )
        )
          throw new TraceError("이미 등록된 학번입니다.", 409, "NUMBER_TAKEN");
        const owner = aliasIndex(
          { students: d.value.students.filter((x) => x.id !== s.id) },
          archive.value || [],
        ).get(`${v.year}/${v.number}`);
        if (owner && owner !== s.id)
          throw new TraceError("재사용할 수 없는 학번입니다.", 409, "ALIAS_RETIRED");
        if (v.number !== s.number) {
          s.enrollments = (s.enrollments || []).filter(
            (e) => !(e.status === "corrected" && e.year === v.year && e.number === v.number),
          );
          if (account?.value)
            s.enrollments.push({
              year: s.year,
              number: s.number,
              grade: s.grade,
              className: s.className,
              status: "corrected",
              at,
            });
          if (parseStudentNumber(s.number) && !v.graduate) {
            const oldClass = automaticClass(s);
            const group = d.value.groups.find(
              (g) =>
                g.id === oldClass.id &&
                g.kind === "class" &&
                g.name === oldClass.name &&
                g.students.includes(s.id),
            );
            if (group) {
              joinAutomaticClass(d.value, { ...s, number: v.number });
              if (oldClass.id !== automaticClass({ ...s, number: v.number }).id)
                group.students = group.students.filter((id) => id !== s.id);
            }
          }
        }
      } else {
        if (identityChanged && (!v.birthDate || !validBirthDate(v.birthDate)))
          throw new TraceError("이름·학번 변경 시 생년월일을 함께 확인하세요.");
        if (
          d.value.students.some((x) => x.id !== s.id && x.number === v.number && x.year === v.year)
        )
          throw new TraceError("이미 등록된 학번입니다.");
        requireReplacementAliasAvailable(d.value, archive.value || [], v.year, v.number, s.id);
      }
      const doc = await this.store.get<StudentDocument>(studentKey(s));
      Object.assign(s, {
        name: v.name,
        number: v.number,
        grade: v.grade,
        year: v.year,
        className: v.className,
      });
      const changes: Array<{ key: string; revision: number; value?: unknown }> = [
        { key: d.key, revision: d.revision, value: d.value },
      ];
      let issuedKey: string | undefined;
      if (idStudent && account?.value && before.name !== v.name) {
        account.value.name = v.name;
        d.value.members = d.value.members.map((m) =>
          m.id === account.value!.id ? { ...m, name: v.name } : m,
        );
        changes.push({ key: account.key, revision: account.revision, value: account.value });
      }
      if (!idStudent && identityChanged && account?.value) {
        issuedKey = randomKey();
        account.value.name = v.name;
        account.value.identityHash = await mac(
          this.secret,
          "identity/" + account.value.id,
          [v.name, v.number, v.birthDate].join("\n"),
        );
        account.value.credentialHash = await mac(
          this.secret,
          "credential/" + account.value.id,
          issuedKey,
        );
        account.value.credentialVersion++;
        d.value.members = d.value.members.map((m) =>
          m.id === account.value!.id ? memberOf(account.value!) : m,
        );
        changes.push({ key: account.key, revision: account.revision, value: account.value });
      }
      if (v.graduate) {
        s.status = "graduated";
        s.graduatedAt = at;
        s.enrollments = [
          ...(s.enrollments || []),
          {
            year: s.year,
            number: s.number,
            grade: s.grade,
            className: s.className,
            status: v.reason,
            at,
          },
        ];
        d.value.groups.forEach((g) => {
          g.students = g.students.filter((id) => id !== s.id);
        });
        if (account?.value) {
          account.value.active = false;
          account.value.credentialVersion++;
          d.value.members = d.value.members.filter((m) => m.id !== account.value!.id);
          if (!changes.some((c) => c.key === account.key))
            changes.push({ key: account.key, revision: account.revision, value: account.value });
        }
        changes.push({
          key: archive.key,
          revision: archive.revision,
          value: [...(archive.value || []), structuredClone(s)],
        });
        d.value.students = d.value.students.filter((x) => x.id !== s.id);
        // 학생 문서가 아직 없어도 revision 0으로 묶어 둔다. 그사이 첫 기록이 저장되면 졸업이 충돌로 끝난다.
        changes.push(
          doc.revision > 0
            ? { key: doc.key, revision: doc.revision, value: null }
            : { key: doc.key, revision: 0 },
          { key: "archive/" + s.id, revision: 0, value: doc.value || emptyStudent() },
        );
      }
      if (!v.graduate) changes.push({ key: archive.key, revision: archive.revision });
      const fields = ["name", "number", "grade", "year", "className", "status"] as const;
      const changedFields = Object.fromEntries(
        fields
          .filter((field) => before[field] !== s[field])
          .map((field) => [field, { before: before[field], after: s[field] }]),
      );
      changes.push({
        key: "audit/" + s.id + "/" + requestId,
        revision: 0,
        value: {
          actorId: actor.id,
          action: v.graduate ? "graduate" : "student",
          changes: changedFields,
          at: new Date().toISOString(),
        },
      });
      const result = { saved: true, issuedKey };
      await commit(changes, result);
      return result;
    }
    if (action === "reference") {
      const v = z
        .object({
          title: text(200),
          url: z
            .string()
            .url()
            .max(2000)
            .refine((x) => new URL(x).protocol === "https:"),
          admissionYear: z.number().int().min(2000).max(2100),
          checkedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          notes: z.string().max(20000),
        })
        .strict()
        .parse(input);
      const r: Reference = { id: requestId, ...v };
      d.value.references.push(r);
      await commit([{ key: d.key, revision: d.revision, value: d.value }]);
      return { saved: true };
    }
    if (action === "maintenance") {
      const v = z.object({ enabled: z.boolean() }).strict().parse(input);
      if (!v.enabled && d.value.backupId)
        throw new TraceError("진행 중인 백업을 완료하거나 취소한 뒤 점검을 해제하세요.", 409);
      d.value.maintenance = v.enabled;
      await commit([{ key: d.key, revision: d.revision, value: d.value }]);
      return { saved: true };
    }
    throw new TraceError("지원하지 않는 작업입니다.");
  }
  async attach(
    actorId: string,
    requestId: string,
    studentId: string,
    year: number,
    name: string,
    bytes: Uint8Array,
    type: string,
  ) {
    const [a, d] = await Promise.all([this.actor(actorId), this.directory()]);
    requireAdmin(a.value);
    if (d.value.maintenance) throw new TraceError("점검 중입니다.", 409);
    if (
      !Number.isInteger(year) ||
      year < 2000 ||
      year > 2100 ||
      bytes.length === 0 ||
      bytes.length > 20 * 1024 * 1024 ||
      name.length > 200 ||
      !name.toLowerCase().endsWith(".pdf") ||
      new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-"
    )
      throw new TraceError("20MB 이하 PDF 파일과 학년도를 확인하세요.");
    idSchema.parse(requestId);
    const s = requireStudent(a.value, studentId, d.value),
      doc = await this.store.get<StudentDocument>(studentKey(s)),
      data = doc.value || emptyStudent();
    const prior = data.files.find((f) => f.id === requestId);
    if (prior) {
      if (
        prior.name !== name ||
        prior.year !== year ||
        prior.bytes !== bytes.length ||
        prior.sha256 !== (await hash(bytes))
      )
        throw new Conflict();
      return { saved: true };
    }
    if (!z.string().uuid().safeParse(requestId).success)
      throw new TraceError("새 파일의 요청 번호를 확인하세요.");
    const blob = await this.store.putBlob(requestId, bytes, "application/pdf");
    data.files.push({
      id: requestId,
      year,
      name,
      bytes: bytes.length,
      sha256: blob.sha256,
      contentType: type,
      blobId: blob.id,
      createdAt: new Date().toISOString(),
    });
    await this.store.commit({
      id: a.value.id + "_" + requestId,
      changes: [
        { key: a.key, revision: a.revision },
        { key: d.key, revision: d.revision },
        { key: doc.key, revision: doc.revision, value: data },
      ],
    });
    return { saved: true };
  }
  studentFileSources(actor: Account, year: number) {
    return studentFileSources(this.store, actor, year);
  }
  importDriveFile(actor: Account, input: unknown) {
    return importDriveFile(this.store, actor, input);
  }
  detachFile(actor: Account, input: unknown) {
    return detachFile(this.store, actor, input);
  }
  async file(actor: Account, studentId: string, fileId: string) {
    if (actor.role === "student") throw new TraceError("자료를 찾을 수 없습니다.", 404);
    const a = await this.store.get<Account>("account/" + actor.id);
    if (
      !a.value?.active ||
      a.value.role === "student" ||
      a.value.credentialVersion !== actor.credentialVersion
    )
      throw new TraceError("자료를 찾을 수 없습니다.", 404);
    const d = await this.scopedDirectory(a.value, a.value.role === "admin"),
      s = requireStudent(a.value, studentId, d.value),
      doc = await this.store.get<StudentDocument>(studentKey(s)),
      file = doc.value?.files.find((f) => f.id === fileId);
    if (!file) throw new TraceError("자료를 찾을 수 없습니다.", 404);
    const bytes = await this.store.getBlob(file.blobId);
    if (bytes.length !== file.bytes || (await hash(bytes)) !== file.sha256)
      throw new TraceError("파일 검증에 실패했습니다.", 503);
    // File I/O can take seconds. Recheck assignment, graduation, suspension and
    // attachment changes before releasing any bytes to the requesting browser.
    const guards = [a, d, doc],
      fresh = await this.store.getMany(guards.map((row) => row.key));
    if (fresh.some((row, i) => row.revision !== guards[i].revision)) throw new Conflict();
    return { file, bytes };
  }
  async portfolio(actor: Account, studentId: string) {
    const a = await this.actor(actor.id),
      d = await this.directory(),
      s = requireStudent(a.value, studentId, d.value);
    if (a.value.credentialVersion !== actor.credentialVersion) throw new Conflict();
    if (!isKeyIssued(s))
      throw new TraceError("인증키 발급 후 포트폴리오를 확인할 수 있습니다.", 409);
    const viewer: Account = { ...a.value, id: s.accountId, role: "student", studentId: s.id },
      doc = await this.store.get<StudentDocument>(studentKey(s));
    const selected = (doc.value?.entries || []).filter(
      (e) =>
        ["plan", "activity", "reflection", "question", "feedback"].includes(e.kind) &&
        (e.kind === "feedback" || e.authorId === s.accountId) &&
        canReadEntry(viewer, e, s, d.value),
    );
    if (selected.length > 300)
      throw new TraceError("포트폴리오는 한 번에 300건까지 출력할 수 있습니다.", 413);
    const rows: Versioned[] = [];
    for (let offset = 0; offset < selected.length; offset += 100)
      rows.push(
        ...(await this.store.getMany(
          selected.slice(offset, offset + 100).map((e) => entryKey(s.id, e.id)),
        )),
      );
    const entries = rows
      .map((row, i) => {
        const e = row.value as Entry | null,
          summary = selected[i];
        if (
          !e ||
          e.id !== summary.id ||
          e.kind !== summary.kind ||
          e.revision !== summary.revision ||
          (e.kind === "question" && (e.authorId !== summary.authorId || e.year !== summary.year)) ||
          e.feedbackPublication !== summary.feedbackPublication ||
          e.feedbackPolicyVersion !== summary.feedbackPolicyVersion ||
          !canReadEntry(viewer, e, s, d.value)
        )
          throw new Conflict();
        const visible = studentEntry(e);
        return {
          id: visible.id,
          kind: visible.kind,
          title: visible.title,
          body: visible.body,
          year: visible.year,
          revision: visible.revision,
          createdAt: visible.createdAt,
          updatedAt: visible.updatedAt,
          authorName: visible.authorName,
        };
      })
      .sort((x, y) => x.createdAt.localeCompare(y.createdAt) || x.id.localeCompare(y.id));
    const gradePublication = await this.store.get<{ sourceDataRevision?: number }>(
        "student-grade-publication/" + s.id,
      ),
      gradeData = await this.store.get("review-data/" + s.id),
      gradeRetraction = await this.store.get(
        "audit/review-retraction/" + s.id + "/" + gradePublication.value?.sourceDataRevision,
      ),
      gradeView = await new StudentGradeService(this.store).view(actor, s.id);
    const guards = [a, d, doc, gradePublication, gradeData, gradeRetraction],
      fresh = await this.store.getMany(guards.map((row) => row.key));
    if (fresh.some((row, i) => row.revision !== guards[i].revision)) throw new Conflict();
    const student = { name: s.name, number: s.number, year: s.year };
    return {
      student,
      entries,
      generatedAt: new Date().toISOString(),
      grades: gradeView.publication,
      sourceVersion: await hash(
        JSON.stringify({ student, entries, grades: gradeView.publication }),
      ),
    };
  }
  async prompt(actor: Account, studentId: string, entryIds: string[]) {
    const a = await this.store.get<Account>("account/" + actor.id),
      d = await this.directory(),
      currentActor = a.value || { ...actor, active: false },
      s = requireStudent(currentActor, studentId, d.value),
      doc = await this.store.get<StudentDocument>(studentKey(s));
    if (currentActor.credentialVersion !== actor.credentialVersion) throw new Conflict();
    const selected =
      doc.value?.entries.filter(
        (e) =>
          entryIds.includes(e.id) &&
          e.kind !== "counseling" &&
          canReadEntry(currentActor, e, s, d.value),
      ) || [];
    const entries = (await this.store.getMany(selected.map((e) => entryKey(s.id, e.id)))).map(
      (r, i) => {
        const e = r.value as Entry | null,
          summary = selected[i];
        if (
          !e ||
          e.id !== summary.id ||
          e.revision !== summary.revision ||
          e.kind !== summary.kind ||
          e.feedbackPublication !== summary.feedbackPublication ||
          e.feedbackPolicyVersion !== summary.feedbackPolicyVersion ||
          !canReadEntry(currentActor, e, s, d.value)
        )
          throw new Conflict();
        return e;
      },
    );
    const guards = [a, d, doc],
      fresh = await this.store.getMany(guards.map((row) => row.key));
    if (fresh.some((row, i) => row.revision !== guards[i].revision)) throw new Conflict();
    if (!entries.length) throw new TraceError("공유할 연구 기록을 선택하세요.");
    // Names and contact details in free text need explicit user review too.
    let body = entries.map((e) => e.kind + ": " + e.title + "\n" + e.body).join("\n\n");
    for (const secret of [
      s.name,
      s.number,
      ...d.value.members.filter((m) => m.studentId === s.id).map((m) => m.email),
    ])
      if (secret) body = body.split(secret).join("[가림]");
    body = body
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[이메일 가림]")
      .replace(/\b01[016789][ -]?\d{3,4}[ -]?\d{4}\b/g, "[전화번호 가림]");
    body = body.replace(/\b(?:19|20)\d{2}[.\-/]\s?\d{1,2}[.\-/]\s?\d{1,2}\b/g, "[날짜 가림]");
    return (
      "학생의 글을 대신 완성하지 말고 탐구 질문과 개선 피드백을 제안해 주세요. 확인되지 않은 사실은 구분하세요.\n\n" +
      body
    );
  }
  async history(actor: Account, studentId: string, entryId: string, revision: number) {
    const a = await this.store.get<Account>("account/" + actor.id),
      currentActor = a.value || { ...actor, active: false },
      d = await this.scopedDirectory(currentActor, currentActor.role === "admin"),
      s = requireStudent(currentActor, studentId, d.value),
      doc = await this.store.get<StudentDocument>(studentKey(s)),
      current = doc.value?.entries.find((e) => e.id === entryId);
    if (
      !current ||
      !canReadEntry(currentActor, current, s, d.value) ||
      (currentActor.role === "student" && current.kind === "feedback") ||
      revision < 1 ||
      revision >= current.revision
    )
      throw new TraceError("자료를 찾을 수 없습니다.", 404);
    const old = await this.store.get<Entry>(`history/${s.id}/${entryId}/${revision}`);
    if (!old.value || !canReadEntry(currentActor, old.value, s, d.value))
      throw new TraceError("자료를 찾을 수 없습니다.", 404);
    const guards = [a, d, doc],
      fresh = await this.store.getMany(guards.map((row) => row.key));
    if (
      fresh.some((row, i) => row.revision !== guards[i].revision) ||
      currentActor.credentialVersion !== actor.credentialVersion
    )
      throw new Conflict();
    return old.value;
  }
}
