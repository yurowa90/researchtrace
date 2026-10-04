import type { Student } from "./model";
import { parseStudentNumber } from "./student-number";

export const MAX_STUDENT_FILE_BYTES = 20 * 1024 * 1024;

export type StudentFileName = {
  number: string;
  name: string;
  grade: number;
  classNumber: number;
  copy: boolean;
};
export type StudentFileSource = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  fingerprint: string;
  path: string[];
  present?: boolean;
};
export type StudentFileLink = { studentId: string; fileId: string; fingerprint: string };
export type StudentFileStatus =
  | "missing"
  | "unsupported"
  | "excluded"
  | "imported"
  | "changed"
  | "duplicate"
  | "no_student"
  | "name_mismatch"
  | "folder_mismatch"
  | "exact";
type FolderMatch = "match" | "mismatch" | "unknown";
const reasons = {
  missing: "SOURCE_MISSING",
  unsupported: "UNSUPPORTED_FILE",
  excluded: "INVALID_FILE_NAME",
  imported: "SOURCE_IMPORTED",
  changed: "SOURCE_CHANGED",
  duplicate: "DUPLICATE_CANDIDATE",
  no_student: "NO_STUDENT",
  name_mismatch: "NAME_MISMATCH",
  folder_mismatch: "FOLDER_MISMATCH",
  exact: "EXACT_MATCH",
} as const;
export type StudentFileItem = Partial<StudentFileName> & {
  sourceId: string;
  studentId?: string;
  status: StudentFileStatus;
  reason: (typeof reasons)[StudentFileStatus];
  folder: FolderMatch;
};
export type StudentSourceResult = {
  year: number;
  items: StudentFileItem[];
  counts: Record<StudentFileStatus | "folderUnknown", number>;
};
// Administrator-only view metadata. Internal storage/configuration identifiers
// stay on the server; the fingerprint binds an import to the reviewed source.
export type StudentFileSourceResult = Omit<StudentSourceResult, "items"> & {
  directoryRevision: number;
  items: Array<
    StudentFileItem & {
      source: { fingerprint: string; name: string; path: string[]; bytes: number };
    }
  >;
};

// 파일명을 NFC로 통일하고 학번·이름·사본 표시를 분리한다.
export function parseStudentFileName(name: string): StudentFileName | null {
  const match = /^(\d{5})[\s_-]*([^\d\s_-].*?)\.pdf$/i.exec(name.normalize("NFC"));
  if (!match) return null;
  const parsed = parseStudentNumber(match[1]);
  if (!parsed) return null;
  const copy = / \(\d+\)$/.test(match[2]);
  const studentName = match[2].replace(/ \(\d+\)$/, "").trim();
  if (!studentName || /^\(\d+\)$/.test(studentName)) return null;
  return {
    number: match[1],
    name: studentName,
    grade: parsed.grade,
    classNumber: parsed.classNumber,
    copy,
  };
}

// 폴더에서 읽힌 모든 맥락을 대조하며 학년도와 학년을 구분한다.
function matchFolder(path: readonly string[], parsed: StudentFileName, year: number): FolderMatch {
  let hasGrade = false;
  let hasClass = false;
  let mismatch = false;
  for (const part of path) {
    const normalized = part.normalize("NFC");
    for (const match of normalized.matchAll(/(?<!\d)(20\d{2})\s*학년도/g)) {
      if (Number(match[1]) !== year) mismatch = true;
    }
    for (const match of normalized.matchAll(/(?<!\d)(\d+)\s*학년(?!도)/g)) {
      hasGrade = true;
      if (Number(match[1]) !== parsed.grade) mismatch = true;
    }
    for (const match of normalized.matchAll(/(?<!\d)(\d+)\s*반/g)) {
      hasClass = true;
      if (Number(match[1]) !== parsed.classNumber) mismatch = true;
    }
    const pair = /^(\d+)\s*-\s*(\d+)$/.exec(normalized.trim());
    if (pair) {
      hasGrade = hasClass = true;
      if (Number(pair[1]) !== parsed.grade || Number(pair[2]) !== parsed.classNumber) {
        mismatch = true;
      }
    }
  }
  return mismatch ? "mismatch" : hasGrade && hasClass ? "match" : "unknown";
}

// 지원 가능한 원본만 중복 후보 집계에 포함한다.
function isSupported(source: StudentFileSource): boolean {
  return (
    source.mimeType === "application/pdf" &&
    /\.pdf$/i.test(source.name) &&
    Number.isFinite(source.size) &&
    source.size >= 0 &&
    source.size <= MAX_STUDENT_FILE_BYTES
  );
}

// 외부 조회 없이 작업 학년도의 재학생과 원본을 우선순위대로 대조한다.
export function classifyStudentSources({
  year,
  sources,
  students,
  links,
}: {
  year: number;
  sources: readonly StudentFileSource[];
  students: readonly Student[];
  links: readonly StudentFileLink[];
}): StudentSourceResult {
  const currentStudents = students.filter(
    (student) => student.year === year && student.status === "active",
  );
  const studentsByNumber = new Map(currentStudents.map((student) => [student.number, student]));
  const currentIds = new Set(currentStudents.map((student) => student.id));
  const linksByFile = new Map(
    links.filter((link) => currentIds.has(link.studentId)).map((link) => [link.fileId, link]),
  );
  const parsedSources = sources.map((source) => ({
    source,
    parsed: parseStudentFileName(source.name),
  }));
  const candidateCounts = new Map<string, number>();
  for (const { source, parsed } of parsedSources) {
    if (source.present !== false && isSupported(source) && parsed) {
      candidateCounts.set(parsed.number, (candidateCounts.get(parsed.number) ?? 0) + 1);
    }
  }
  const counts: StudentSourceResult["counts"] = {
    missing: 0,
    unsupported: 0,
    excluded: 0,
    imported: 0,
    changed: 0,
    duplicate: 0,
    no_student: 0,
    name_mismatch: 0,
    folder_mismatch: 0,
    exact: 0,
    folderUnknown: 0,
  };
  const items = parsedSources.map(({ source, parsed }): StudentFileItem => {
    const folder = parsed ? matchFolder(source.path, parsed, year) : "unknown";
    const student = parsed ? studentsByNumber.get(parsed.number) : undefined;
    const link = linksByFile.get(source.id);
    let status: StudentFileStatus;
    let studentId: string | undefined;
    if (source.present === false) status = "missing";
    else if (!isSupported(source)) status = "unsupported";
    else if (!parsed) status = "excluded";
    else if (link) {
      status = link.fingerprint === source.fingerprint ? "imported" : "changed";
      studentId = link.studentId;
    } else if (parsed.copy || (candidateCounts.get(parsed.number) ?? 0) > 1) status = "duplicate";
    else if (!student) status = "no_student";
    else {
      studentId = student.id;
      if (parsed.name !== student.name.normalize("NFC")) status = "name_mismatch";
      else if (folder === "mismatch") status = "folder_mismatch";
      else status = "exact";
    }
    counts[status] += 1;
    if (status === "exact" && folder === "unknown") counts.folderUnknown += 1;
    return {
      sourceId: source.id,
      ...(parsed ?? {}),
      ...(studentId ? { studentId } : {}),
      status,
      reason: reasons[status],
      folder,
    };
  });
  return { year, items, counts };
}

// 명부에 없고 폴더 충돌도 없는 후보만 사전 등록용으로 반환한다.
export function preregistrationCandidates(result: StudentSourceResult) {
  return result.items.flatMap((item) =>
    item.status === "no_student" &&
    item.folder !== "mismatch" &&
    item.number !== undefined &&
    item.name !== undefined &&
    item.grade !== undefined &&
    item.classNumber !== undefined
      ? [
          {
            sourceId: item.sourceId,
            number: item.number,
            name: item.name.normalize("NFC"),
            grade: item.grade,
            className: `${item.classNumber}반`,
            year: result.year,
          },
        ]
      : [],
  );
}
