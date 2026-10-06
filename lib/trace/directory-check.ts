// 명부와 보관 색인의 계정 연결·학적 이력을 검사하고 위반 코드만 돌려준다.
import { replacementRelations } from "./student-roster";

type DirectoryStudent = {
  id: string;
  year: number;
  number: string;
  accountId?: unknown;
  status?: string;
  graduatedAt?: string;
  replacement?: unknown;
  enrollments?: readonly { year: number; number: string; status: string }[];
};
type DirectoryMember = { id: string; role: string; studentId?: string | null };

export function checkDirectory(
  directory: { students: readonly DirectoryStudent[]; members: readonly DirectoryMember[] },
  archiveIndex: readonly DirectoryStudent[],
): string[] {
  const codes = new Set<string>();
  const relations = replacementRelations(directory, archiveIndex);
  const all = [...directory.students, ...archiveIndex];
  for (const student of relations.candidates) {
    const relation = relations.valid.get(student.id);
    if (
      !relation ||
      relations.invalid.has(relation.alias) ||
      all.filter((target) => target.id === relation.newStudentId).length !== 1
    )
      codes.add("replacement_invalid");
  }
  const ids = new Set<string>();
  const accounts = new Set<string>();
  const members = directory.members.filter((member) => member.role === "student");
  const validAccount = (id: unknown): id is string =>
    typeof id === "string" && /^[A-Za-z0-9_-]{43}$/.test(id);
  for (const [students, archived] of [
    [directory.students, false],
    [archiveIndex, true],
  ] as const) {
    for (const student of students) {
      if (ids.has(student.id)) codes.add("student_id_duplicate");
      ids.add(student.id);
      if (student.accountId !== null && !validAccount(student.accountId))
        codes.add("account_id_invalid");
      if (!archived && validAccount(student.accountId)) {
        if (accounts.has(student.accountId)) codes.add("account_shared");
        accounts.add(student.accountId);
        const linked = members.filter((member) => member.id === student.accountId);
        if (linked.length !== 1) codes.add("student_member_missing");
        else if (linked[0].studentId !== student.id) codes.add("member_student_mismatch");
      }
      const history = student.enrollments ?? [];
      const aliases = new Set<string>();
      history.forEach((entry, index) => {
        if (index > 0 && entry.year < history[index - 1].year) codes.add("enrollment_order");
        const alias = `${entry.year}/${entry.number}`;
        if (aliases.has(alias)) codes.add("enrollment_duplicate");
        aliases.add(alias);
        const same = entry.year === student.year && entry.number === student.number;
        if (archived && index === history.length - 1) {
          if (
            !same ||
            (!["graduated", "left"].includes(entry.status) &&
              !(entry.status === "replaced" && relations.valid.has(student.id)))
          )
            codes.add("archive_enrollment_mismatch");
        } else if (
          !["promoted", "retained", "corrected"].includes(entry.status) ||
          entry.year > student.year ||
          same
        ) {
          codes.add("enrollment_invalid");
        }
      });
    }
  }
  for (const member of members) {
    const students = directory.students.filter((student) => student.id === member.studentId);
    if (!students.length) codes.add("member_orphan");
    else if (students.some((student) => student.accountId !== member.id))
      codes.add("member_link_mismatch");
  }
  return [...codes].sort();
}
