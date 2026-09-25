import type { AttendanceRow, BenchmarkRow, GradeRow, ReviewActivity } from "./review-model";

export const reviewSheetKinds = ["grades", "attendance", "activities", "benchmarks"] as const;
export type ReviewSheetKind = (typeof reviewSheetKinds)[number];
export type ReviewSheetRows = {
  grades: GradeRow;
  attendance: AttendanceRow;
  activities: ReviewActivity;
  benchmarks: BenchmarkRow;
};

const headers: Record<ReviewSheetKind, readonly string[]> = {
  grades: [
    "학년",
    "학기",
    "과목",
    "교과군",
    "학점",
    "등급체계",
    "석차등급",
    "성취도",
    "원점수",
    "핵심과목",
    "권장과목",
    "주요교과",
    "근거쪽",
  ],
  attendance: [
    "학년",
    "수업일수",
    "질병결석",
    "미인정결석",
    "기타결석",
    "지각",
    "조퇴",
    "결과",
    "비고",
  ],
  activities: ["구분", "학년", "학기", "영역", "과목", "교과군", "학점", "내용", "근거쪽"],
  benchmarks: [
    "집단",
    "학년도",
    "대학",
    "모집단위",
    "전형",
    "학년",
    "학기",
    "산출범위",
    "등급체계",
    "평균등급",
    "표본수",
    "출처",
    "산출정의",
    "교육과정",
  ],
};
const maximumRows: Record<ReviewSheetKind, number> = {
  grades: 200,
  attendance: 3,
  activities: 200,
  benchmarks: 1000,
};
const maxBytes = 1024 * 1024;
const encoder = new TextEncoder();
type CellRow = Record<string, string>;

function failure(row: number, message: string): never {
  throw new Error(`CSV ${row}행: ${message}`);
}
function sheet(kind: ReviewSheetKind) {
  if (!reviewSheetKinds.includes(kind)) throw new Error("지원하는 CSV 종류를 선택하세요.");
  return headers[kind];
}

/** Headers only: no user data, formulas, identities, or credentials are exported. */
export function reviewSheetTemplate(kind: ReviewSheetKind): string {
  return "\uFEFF" + sheet(kind).join(",") + "\r\n";
}

/** Deliberately rejects quote recovery and partial records rather than guessing
 * which cells a spreadsheet meant. Row numbers refer to logical sheet rows. */
function csv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    state: "start" | "plain" | "quoted" | "closed" = "start";
  function endCell() {
    row.push(cell);
    cell = "";
    state = "start";
  }
  function endRow() {
    endCell();
    rows.push(row);
    row = [];
  }
  for (let i = 0; i < text.length; i++) {
    const character = text[i];
    if (state === "quoted") {
      if (character === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else state = "closed";
      } else if (character === "\r") {
        cell += "\n";
        if (text[i + 1] === "\n") i++;
      } else cell += character;
      continue;
    }
    if (character === ",") {
      endCell();
      continue;
    }
    if (character === "\n" || character === "\r") {
      endRow();
      if (character === "\r" && text[i + 1] === "\n") i++;
      continue;
    }
    if (state === "closed")
      failure(rows.length + 1, "닫는 따옴표 뒤에는 쉼표 또는 줄바꿈만 올 수 있습니다.");
    if (character === '"') {
      if (state !== "start")
        failure(
          rows.length + 1,
          "필드 중간의 따옴표를 확인하세요. 따옴표가 있는 필드는 전체를 큰따옴표로 감싸세요.",
        );
      state = "quoted";
    } else {
      cell += character;
      state = "plain";
    }
  }
  if (state === "quoted") failure(rows.length + 1, "닫히지 않은 따옴표가 있습니다.");
  if (row.length || cell || state !== "start") endRow();
  return rows;
}

function clean(value: string, row: number): string {
  const normalized = value.trim();
  // Ignore leading invisible spacing as well as ASCII whitespace when checking
  // formula prefixes. Never include the offending cell in an error message.
  if (/^[=+@-]/.test(normalized.replace(/^[\s\u200B-\u200D\u2060\uFEFF]+/, "")))
    failure(row, "수식 또는 수식으로 해석될 수 있는 값은 가져올 수 없습니다.");
  // Tabs and line breaks remain valid CSV content; other control bytes do not.
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(normalized))
    failure(row, "허용하지 않는 제어 문자가 있습니다.");
  return normalized;
}
function text(
  row: CellRow,
  column: string,
  index: number,
  maximum: number,
  required = false,
): string {
  const value = row[column];
  if (required && !value) failure(index, `${column} 값을 입력하세요.`);
  if (value.length > maximum) failure(index, `${column} 값은 ${maximum}자 이하여야 합니다.`);
  return value;
}
function numeric(
  row: CellRow,
  column: string,
  index: number,
  minimum: number,
  maximum: number,
  integer = false,
  nullable = false,
): number | null {
  const raw = row[column];
  if (!raw && nullable) return null;
  if (!/^\d+(?:\.\d+)?$/.test(raw))
    failure(index, `${column}에는 부호·쉼표·수식 없는 숫자를 입력하세요.`);
  const value = Number(raw);
  if (
    !Number.isFinite(value) ||
    value < minimum ||
    value > maximum ||
    (integer && !Number.isInteger(value))
  )
    failure(
      index,
      `${column} 값은 ${minimum}~${maximum} 범위의 ${integer ? "정수" : "숫자"}여야 합니다.`,
    );
  return value;
}
function number(
  row: CellRow,
  column: string,
  index: number,
  minimum: number,
  maximum: number,
  integer = false,
): number {
  return numeric(row, column, index, minimum, maximum, integer) as number;
}
function choice<T extends string>(
  row: CellRow,
  column: string,
  index: number,
  values: Record<string, T>,
): T {
  const value = row[column];
  if (!Object.hasOwn(values, value)) failure(index, `${column} 값이 템플릿의 허용 값과 다릅니다.`);
  return values[value];
}
function boolean(row: CellRow, column: string, index: number): boolean {
  if (row[column] === "" || row[column] === "아니오" || row[column] === "false") return false;
  if (row[column] === "예" || row[column] === "true") return true;
  return failure(index, `${column}에는 예 또는 아니오를 입력하세요.`);
}
const scales = {
  "9등급제": "rank9",
  "5등급제": "rank5",
  성취평가: "achievement",
  rank9: "rank9",
  rank5: "rank5",
  achievement: "achievement",
} as const;
const rankScales = {
  "9등급제": "rank9",
  "5등급제": "rank5",
  rank9: "rank9",
  rank5: "rank5",
} as const;

function grade(row: CellRow, index: number, id: string): GradeRow {
  const scale = choice(row, "등급체계", index, scales);
  const rank = numeric(row, "석차등급", index, 1, scale === "rank5" ? 5 : 9, true, true);
  if (scale === "achievement" && rank !== null)
    failure(index, "성취평가의 석차등급은 비워 두세요.");
  const achievement = text(row, "성취도", index, 8);
  if (achievement && !/^[A-EP]$/.test(achievement))
    failure(index, "성취도에는 A~E 또는 P를 입력하거나 비워 두세요.");
  return {
    id,
    grade: number(row, "학년", index, 1, 3, true),
    semester: number(row, "학기", index, 1, 2, true),
    subject: text(row, "과목", index, 120, true),
    subjectGroup: text(row, "교과군", index, 120, true),
    credits: number(row, "학점", index, 0, 30),
    scale,
    rank,
    achievement,
    rawScore: numeric(row, "원점수", index, 0, 100, false, true),
    major: boolean(row, "주요교과", index),
    recommended: boolean(row, "권장과목", index),
    core: boolean(row, "핵심과목", index),
    sourcePage: text(row, "근거쪽", index, 80),
  };
}
function attendance(row: CellRow, index: number): AttendanceRow {
  const result = {
    grade: number(row, "학년", index, 1, 3, true),
    schoolDays: numeric(row, "수업일수", index, 0, 400, true, true),
    illness: number(row, "질병결석", index, 0, 400, true),
    unexcused: number(row, "미인정결석", index, 0, 400, true),
    other: number(row, "기타결석", index, 0, 400, true),
    late: number(row, "지각", index, 0, 400, true),
    early: number(row, "조퇴", index, 0, 400, true),
    missed: number(row, "결과", index, 0, 400, true),
    note: text(row, "비고", index, 2000),
  };
  if (
    result.schoolDays !== null &&
    result.illness + result.unexcused + result.other > result.schoolDays
  )
    failure(index, "결석일 합계가 수업일수보다 큽니다.");
  return result;
}
function activity(row: CellRow, index: number, id: string): ReviewActivity {
  const kind = choice(row, "구분", index, {
    창의적체험활동: "creative",
    교과활동: "subject",
    creative: "creative",
    subject: "subject",
  } as const);
  return {
    id,
    kind,
    grade: number(row, "학년", index, 1, 3, true),
    semester: numeric(row, "학기", index, 1, 2, true, true),
    area: text(row, "영역", index, 120, kind === "creative"),
    subject: text(row, "과목", index, 120, kind === "subject"),
    subjectGroup: text(row, "교과군", index, 120, kind === "subject"),
    credits: numeric(row, "학점", index, 0, 30, false, true),
    text: text(row, "내용", index, 20000, true),
    sourcePage: text(row, "근거쪽", index, 80),
  };
}
function benchmark(row: CellRow, index: number, id: string): BenchmarkRow {
  const population = choice(row, "집단", index, {
    학교: "school",
    지원자: "applicants",
    school: "school",
    applicants: "applicants",
  } as const);
  const scale = choice(row, "등급체계", index, rankScales);
  return {
    id,
    population,
    year: number(row, "학년도", index, 2000, new Date().getFullYear(), true),
    university: text(row, "대학", index, 120, population === "applicants"),
    department: text(row, "모집단위", index, 120, population === "applicants"),
    admission: text(row, "전형", index, 120),
    grade: number(row, "학년", index, 1, 3, true),
    semester: number(row, "학기", index, 1, 2, true),
    scope: choice(row, "산출범위", index, {
      전체: "all",
      주요교과: "major",
      권장과목: "recommended",
      핵심과목: "core",
      all: "all",
      major: "major",
      recommended: "recommended",
      core: "core",
    } as const),
    scale,
    mean: number(row, "평균등급", index, 1, scale === "rank5" ? 5 : 9),
    sampleSize: number(row, "표본수", index, 10, 10000000, true),
    source: text(row, "출처", index, 500, true),
    definition: text(row, "산출정의", index, 1000, true),
    courseBasis: text(row, "교육과정", index, 1000),
  };
}
function uniqueKey(kind: ReviewSheetKind, row: ReviewSheetRows[ReviewSheetKind]): string | null {
  if (kind === "grades") {
    const value = row as GradeRow;
    return JSON.stringify([value.grade, value.semester, value.subject]);
  }
  if (kind === "attendance") return String((row as AttendanceRow).grade);
  if (kind === "benchmarks") {
    const value = row as BenchmarkRow;
    return JSON.stringify([
      value.population,
      value.year,
      value.university,
      value.department,
      value.admission,
      value.grade,
      value.semester,
      value.scope,
      value.scale,
      value.courseBasis,
    ]);
  }
  return null;
}

/** Parse exactly one dataset. No averaging, grade-scale conversion, identity
 * import, or network access occurs here. Saving still requires server validation. */
export function parseReviewSheet<K extends ReviewSheetKind>(
  kind: K,
  input: string,
): { rows: ReviewSheetRows[K][] } {
  const expected = sheet(kind);
  if (
    typeof input !== "string" ||
    input.length > maxBytes ||
    encoder.encode(input).byteLength > maxBytes
  )
    throw new Error("CSV 파일은 UTF-8 기준 1MiB 이하여야 합니다.");
  const parsed = csv(input.replace(/^\uFEFF/, ""));
  if (!parsed.length) failure(1, "헤더가 없습니다. 해당 종류의 템플릿을 사용하세요.");
  const names = parsed[0].map((value) => clean(value, 1));
  if (new Set(names).size !== names.length) failure(1, "중복된 헤더가 있습니다.");
  if (names.some((name) => !expected.includes(name)))
    failure(1, "알 수 없는 헤더가 있습니다. 해당 종류의 템플릿을 사용하세요.");
  if (expected.some((name) => !names.includes(name)))
    failure(1, "필수 헤더가 빠져 있습니다. 빈 값이어도 헤더는 유지하세요.");
  const rows: ReviewSheetRows[ReviewSheetKind][] = [],
    seen = new Set<string>();
  for (let i = 1; i < parsed.length; i++) {
    const cells = parsed[i].map((value) => clean(value, i + 1));
    if (cells.every((value) => value === "")) continue;
    if (rows.length >= maximumRows[kind])
      failure(i + 1, `이 종류는 최대 ${maximumRows[kind]}행까지 가져올 수 있습니다.`);
    if (cells.length !== names.length)
      failure(i + 1, "헤더와 열 수가 다릅니다. 쉼표와 따옴표를 확인하세요.");
    const row = Object.fromEntries(names.map((name, index) => [name, cells[index]]));
    const value =
      kind === "grades"
        ? grade(row, i + 1, "grade_" + (rows.length + 1))
        : kind === "attendance"
          ? attendance(row, i + 1)
          : kind === "activities"
            ? activity(row, i + 1, "activity_" + (rows.length + 1))
            : benchmark(row, i + 1, "benchmark_" + (rows.length + 1));
    const key = uniqueKey(kind, value);
    if (key !== null && seen.has(key))
      failure(
        i + 1,
        kind === "grades"
          ? "같은 학년·학기·과목이 중복되었습니다."
          : kind === "attendance"
            ? "같은 학년의 출결이 중복되었습니다."
            : "같은 비교 집단·기간·산출 조건이 중복되었습니다.",
      );
    if (key !== null) seen.add(key);
    rows.push(value);
  }
  return { rows: rows as ReviewSheetRows[K][] };
}
