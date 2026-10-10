export type EnrollmentStatus =
  "promoted" | "retained" | "corrected" | "graduated" | "left" | "replaced";
export type Enrollment = {
  year: number;
  number: string;
  grade: number;
  className: string;
  status: EnrollmentStatus;
  at: string;
};
export type Role = "admin" | "teacher" | "student";
export type GroupKind = "class" | "club" | "career" | "first_academy";
export type EntryKind =
  | "plan"
  | "activity"
  | "reflection"
  | "question"
  | "counseling"
  | "feedback"
  | "grades"
  | "analysis";
export type Account = {
  id: string;
  email: string | null;
  name: string;
  role: Role;
  active: boolean;
  allStudents: boolean;
  studentId: string | null;
  subject: string | null;
  credentialVersion: number;
  credentialHash: string;
  identityHash: string;
};
export type Member = Pick<
  Account,
  "id" | "name" | "email" | "role" | "active" | "allStudents" | "studentId"
>;
export type Student = {
  id: string;
  name: string;
  number: string;
  grade: number;
  year: number;
  className: string;
  accountId: string | null;
  enrollments?: Enrollment[];
  status: "active" | "graduated";
  graduatedAt?: string;
  replacement?: {
    kind: "legacy-test-roster";
    newStudentId: string;
    year: number;
    number: string;
    requestId: string;
    at: string;
  };
};
export type Group = {
  id: string;
  name: string;
  kind: GroupKind;
  teachers: string[];
  students: string[];
};
export type Reference = {
  id: string;
  title: string;
  url: string;
  admissionYear: number;
  checkedAt: string;
  notes: string;
};
export type Directory = {
  schoolId: string;
  schoolName: string;
  members: Member[];
  students: Student[];
  groups: Group[];
  references: Reference[];
  maintenance: boolean;
  backupId?: string;
};
export type Entry = {
  feedbackPublication?: "draft" | "published" | "withdrawn";
  feedbackPublishedAt?: string;
  feedbackPolicyVersion?: 2;
  references?: { id: string; number: number }[];
  id: string;
  kind: EntryKind;
  title: string;
  body: string;
  authorId: string;
  authorName: string;
  sharedWith: string[];
  year: number;
  revision: number;
  createdAt: string;
  updatedAt: string;
};
export type Attachment = {
  source?: {
    kind: "drive";
    fileId: string;
    fingerprint: string;
    version?: string;
    scanId?: string;
  };
  id: string;
  year: number;
  name: string;
  bytes: number;
  sha256: string;
  contentType: string;
  blobId: string;
  createdAt: string;
};
export type EntrySummary = Omit<Entry, "body">;
export type StudentDocument = { entries: EntrySummary[]; files: Attachment[] };
export type Versioned<T = unknown> = { key: string; revision: number; value: T | null };
// Trusted recovery may preserve a snapshot revision only when inserting a new
// row (revision: 0). Public action schemas never accept this storage field.
export type Change = { key: string; revision: number; value?: unknown; restoreRevision?: number };
export type Commit = { id: string; changes: Change[] };
export type StudentFileCopy = { id: string; sha256: string; bytes: number };
export type StudentFileFinalize = {
  kind: "import" | "detach";
  requestId: string;
  studentId: string;
  fileId: string;
  sourceId?: string;
  fingerprint?: string;
  configHash?: string;
  scanId?: string;
  stateRevision: number;
  guards: Pick<Change, "key" | "revision">[];
  changes: Change[];
};
export interface Store {
  get<T>(key: string): Promise<Versioned<T>>;
  getMany(keys: string[]): Promise<Versioned[]>;
  commit(request: Commit): Promise<void>;
  putBlob(id: string, bytes: Uint8Array, type: string): Promise<{ id: string; sha256: string }>;
  getBlob(id: string): Promise<Uint8Array>;
  studentFiles?<T>(actor: Account, input: Record<string, unknown>): Promise<T>;
  copySource?(
    actor: Account,
    input: { sourceId: string; fingerprint: string },
  ): Promise<StudentFileCopy>;
  finalizeStudentFile?<T>(actor: Account, input: StudentFileFinalize): Promise<T>;
}
export class TraceError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export class Conflict extends TraceError {
  constructor() {
    super("다른 변경이 먼저 저장되었습니다. 새로 불러온 뒤 입력 내용을 확인하세요.", 409);
  }
}
export const emptyStudent = (): StudentDocument => ({ entries: [], files: [] });
export const memberOf = (a: Account): Member => ({
  id: a.id,
  email: a.email,
  name: a.name,
  role: a.role,
  active: a.active,
  allStudents: a.allStudents,
  studentId: a.studentId,
});
export const studentKey = (s: Student) =>
  `${s.status === "graduated" ? "archive" : "student"}/${s.id}`;

export function isKeyIssued(student: Student): student is Student & { accountId: string } {
  // 형식 검사는 명부 불변식(checkDirectory)이 맡고, 여기서는 계정 연결 여부만 본다.
  return typeof student.accountId === "string" && student.accountId.length > 0;
}
