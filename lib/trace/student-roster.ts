// 학생 명부의 입력을 정리하고 등록 충돌·과거 학번 재사용을 판정한다.
import { parseStudentNumber } from "./student-number";

export type { Enrollment, EnrollmentStatus } from "./model";
export type AliasStudent = {
  id: string;
  year: number;
  number: string;
  accountId?: unknown;
  status?: string;
  graduatedAt?: string;
  replacement?: unknown;
  enrollments?: readonly { year: number; number: string; status?: string }[];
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

// Alias lookup sometimes omits the current owner during an edit. Target existence
// is therefore checked by checkDirectory, while relation structure is checked here.
export function replacementRelations(
  directory: { students: readonly AliasStudent[] },
  archiveIndex: readonly AliasStudent[],
) {
  const all = [...directory.students, ...archiveIndex];
  const candidates = all.filter(
    (s) => s.replacement !== undefined || s.enrollments?.some((e) => e.status === "replaced"),
  );
  const valid = new Map<string, { newStudentId: string; alias: string }>();
  const invalid = new Set<string>();
  for (const s of candidates) {
    const r = s.replacement as Record<string, unknown> | null | undefined;
    const last = s.enrollments?.[s.enrollments.length - 1];
    const alias = `${s.year}/${s.number}`;
    const target = all.filter((other) => other.id === r?.newStudentId);
    const unique =
      candidates.filter((other) => {
        const claim = other.replacement as Record<string, unknown> | null | undefined;
        return (
          `${other.year}/${other.number}` === alias ||
          (r?.newStudentId !== undefined && claim?.newStudentId === r.newStudentId)
        );
      }).length === 1;
    const conflictingAlias = all.some(
      (other) =>
        other.id !== s.id &&
        other.id !== r?.newStudentId &&
        [other, ...(other.enrollments ?? [])].some((e) => `${e.year}/${e.number}` === alias),
    );
    if (
      !archiveIndex.includes(s) ||
      s.status !== "graduated" ||
      typeof s.accountId !== "string" ||
      !/^[A-Za-z0-9_-]{43}$/.test(s.accountId) ||
      s.graduatedAt !== undefined ||
      !r ||
      typeof r !== "object" ||
      Array.isArray(r) ||
      r.kind !== "legacy-test-roster" ||
      r.year !== s.year ||
      r.number !== s.number ||
      !Number.isInteger(s.year) ||
      s.year < 2000 ||
      s.year > 2100 ||
      !parseStudentNumber(s.number) ||
      !last ||
      last.year !== s.year ||
      last.number !== s.number ||
      last.status !== "replaced" ||
      s.enrollments!.slice(0, -1).some((e) => e.status === "replaced") ||
      typeof r.newStudentId !== "string" ||
      !/^[a-zA-Z0-9_-]{8,80}$/.test(r.newStudentId) ||
      r.newStudentId === s.id ||
      typeof r.requestId !== "string" ||
      !/^[a-zA-Z0-9_-]{8,80}$/.test(r.requestId) ||
      typeof r.at !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T/.test(r.at) ||
      !Number.isFinite(Date.parse(r.at)) ||
      !unique ||
      conflictingAlias ||
      target.length > 1 ||
      candidates.some(
        (other) =>
          (other.replacement as Record<string, unknown> | null | undefined)?.newStudentId === s.id,
      ) ||
      target.some(
        (t) =>
          (t.status !== "active" && t.status !== "graduated") ||
          t.replacement !== undefined ||
          t.enrollments?.some((e) => e.status === "replaced"),
      )
    )
      invalid.add(alias);
    else valid.set(s.id, { newStudentId: r.newStudentId, alias });
  }
  return { valid, invalid, candidates };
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
  const relations = replacementRelations(directory, archiveIndex);
  for (const relation of relations.valid.values())
    aliases.set(relation.alias, relation.newStudentId);
  // A malformed claim remains reserved and cannot be owned by a real student ID.
  for (const alias of relations.invalid) aliases.set(alias, "!replacement-invalid");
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
