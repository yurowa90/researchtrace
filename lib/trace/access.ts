import {
  TraceError,
  isKeyIssued,
  type Account,
  type Directory,
  type Entry,
  type EntrySummary,
  type Student,
} from "./model";
export function canReadStudent(actor: Account, student: Student, directory: Directory) {
  if (!actor.active) return false;
  if (actor.role === "admin") return true;
  if (student.status !== "active") return false;
  if (actor.role === "student")
    return (
      isKeyIssued(student) &&
      typeof actor.id === "string" &&
      actor.id.length > 0 &&
      actor.studentId === student.id &&
      student.accountId === actor.id
    );
  return (
    actor.allStudents ||
    directory.groups.some((g) => g.teachers.includes(actor.id) && g.students.includes(student.id))
  );
}
export function assignedTeachers(student: Student, d: Directory) {
  const assigned = new Set(
    d.groups.filter((g) => g.students.includes(student.id)).flatMap((g) => g.teachers),
  );
  return d.members
    .filter((m) => m.active && m.role === "teacher" && (assigned.has(m.id) || m.allStudents))
    .map((m) => m.id);
}
export function canReadEntry(actor: Account, entry: EntrySummary, student: Student, d: Directory) {
  if (!canReadStudent(actor, student, d)) return false;
  if (entry.kind === "feedback" && !isPublishedFeedback(entry))
    return actor.role === "admin" || (actor.role === "teacher" && entry.authorId === actor.id);
  if (actor.role === "student" && (entry.kind === "grades" || entry.kind === "analysis"))
    return false;
  if (entry.kind !== "counseling") return true;
  return (
    actor.role === "admin" ||
    (actor.role === "teacher" &&
      (entry.authorId === actor.id || entry.sharedWith.includes(actor.id)))
  );
}
// Old servers wrote neither field. New feedback always carries policy version 2.
export function isPublishedFeedback(entry: EntrySummary) {
  return (
    entry.feedbackPublication === "published" ||
    (entry.feedbackPublication === undefined &&
      entry.feedbackPolicyVersion === undefined &&
      Number.isFinite(Date.parse(entry.createdAt)))
  );
}
export function requireAdmin(actor: Account) {
  if (!actor.active || actor.role !== "admin")
    throw new TraceError("관리자만 실행할 수 있습니다.", 403);
}
export function requireStudent(actor: Account, id: string, d: Directory) {
  const student = d.students.find((s) => s.id === id);
  if (!student || !canReadStudent(actor, student, d))
    throw new TraceError("자료를 찾을 수 없습니다.", 404);
  return student;
}
export function canWriteKind(actor: Account, kind: Entry["kind"]) {
  if (["grades", "analysis"].includes(kind)) return actor.role === "admin";
  if (["counseling", "feedback"].includes(kind))
    return actor.role === "teacher" || actor.role === "admin";
  return actor.role === "student";
}
export function publicStudent(actor: Account, student: Student): Student {
  if (actor.role === "admin") return student;
  const copy = { ...student };
  delete copy.enrollments;
  return copy;
}
export function publicDirectory(actor: Account, d: Directory) {
  const students = d.students.filter((s) => canReadStudent(actor, s, d));
  const ids = new Set(students.map((s) => s.id));
  return {
    schoolName: d.schoolName,
    schoolId: actor.role === "admin" ? d.schoolId : undefined,
    maintenance: d.maintenance,
    backupId: actor.role === "admin" ? d.backupId : undefined,
    students: students.map((student) => publicStudent(actor, student)),
    members:
      actor.role === "student"
        ? []
        : actor.role === "admin"
          ? d.members
          : d.members
              .filter((m) => m.role === "teacher" && m.active)
              .map((m) => ({ id: m.id, name: m.name, role: m.role })),
    groups: (actor.role === "student" ? [] : d.groups)
      .filter(
        (g) =>
          actor.role === "admin" ||
          g.teachers.includes(actor.id) ||
          g.students.some((id) => ids.has(id)),
      )
      .map((g) => ({ ...g, students: g.students.filter((id) => ids.has(id)) })),
    references: d.references,
  };
}
