// 학생 명부의 입력을 정리하고 등록 충돌·과거 학번 재사용을 판정한다.
import { parseStudentNumber } from "./student-number";

export type EnrollmentStatus = "promoted" | "retained" | "corrected" | "graduated" | "left";
export type Enrollment = {
  year: number;
  number: string;
  grade: number;
  className: string;
  status: EnrollmentStatus;
  at: string;
};
type AliasStudent = {
  id: string;
  year: number;
  number: string;
  enrollments?: readonly { year: number; number: string }[];
};
type RegistrationRow = { number: string; name: string };
type RegistrationPlan = {
  yearOutOfRange: boolean;
  add: RegistrationRow[];
  skip: string[];
  nameConflicts: string[];
  retired: string[];
  duplicates: string[];
  invalid: number[];
};

export function normalizeStudentName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.normalize("NFC").trim();
  return name.length >= 1 && name.length <= 80 && !/[\p{Nd}_\p{Cc}\p{Cf}]/u.test(name)
    ? name
    : null;
}

export function parseStudentPaste(text: string): { rows: RegistrationRow[]; errors: number[] } {
  const rows: RegistrationRow[] = [];
  const errors: number[] = [];
  let first = true;
  text.split(/\r\n|\n|\r/).forEach((line, index) => {
    if (!line.trim()) return;
    const [number, name] = line.split(line.includes("\t") ? "\t" : ",").map((cell) => cell.trim());
    const header = first && number === "학번";
    first = false;
    if (header) return;
    if (!number || !name) errors.push(index + 1);
    else rows.push({ number, name });
  });
  return { rows, errors };
}

export function aliasIndex(
  directory: { students: readonly AliasStudent[] },
  archiveIndex: readonly AliasStudent[],
) {
  const aliases = new Map<string, string>();
  for (const student of [...directory.students, ...archiveIndex]) {
    for (const alias of [student, ...(student.enrollments ?? [])]) {
      aliases.set(`${alias.year}/${alias.number}`, student.id);
    }
  }
  return aliases;
}

export function planRegistration(
  directory: { students: readonly (AliasStudent & { name: string })[] },
  archiveIndex: readonly AliasStudent[],
  year: number,
  rows: readonly RegistrationRow[],
): RegistrationPlan {
  const years = directory.students.map((student) => student.year);
  const plan: RegistrationPlan = {
    yearOutOfRange:
      !Number.isInteger(year) ||
      year < 2000 ||
      year > 2100 ||
      (years.length > 0 && (year < Math.min(...years) || year > Math.max(...years) + 1)),
    add: [],
    skip: [],
    nameConflicts: [],
    retired: [],
    duplicates: [],
    invalid: [],
  };
  if (plan.yearOutOfRange) return plan;
  const valid: RegistrationRow[] = [];
  const counts = new Map<string, number>();
  rows.forEach((row, index) => {
    const name = normalizeStudentName(row.name);
    if (!parseStudentNumber(row.number) || name === null) plan.invalid.push(index);
    else {
      valid.push({ number: row.number, name });
      counts.set(row.number, (counts.get(row.number) ?? 0) + 1);
    }
  });
  const aliases = aliasIndex(directory, archiveIndex);
  const current = new Map(
    directory.students
      .filter((student) => student.year === year)
      .map((student) => [student.number, student]),
  );
  const duplicates = new Set<string>();
  for (const row of valid) {
    if (counts.get(row.number)! > 1) {
      duplicates.add(row.number);
      continue;
    }
    const student = current.get(row.number);
    if (student) {
      (student.name.normalize("NFC") === row.name ? plan.skip : plan.nameConflicts).push(
        row.number,
      );
    } else if (aliases.has(`${year}/${row.number}`)) plan.retired.push(row.number);
    else plan.add.push(row);
  }
  plan.duplicates = [...duplicates];
  return plan;
}

export function splitRegistration(rows: readonly RegistrationRow[], jobId: string) {
  const sorted = rows
    .map((row) => ({ ...row }))
    .sort((a, b) =>
      a.number < b.number
        ? -1
        : a.number > b.number
          ? 1
          : a.name < b.name
            ? -1
            : a.name > b.name
              ? 1
              : 0,
    );
  const parts: { requestId: string; students: RegistrationRow[] }[] = [];
  for (let i = 0; i < sorted.length; i += 500) {
    parts.push({ requestId: `${jobId}_${parts.length + 1}`, students: sorted.slice(i, i + 500) });
  }
  return parts;
}
