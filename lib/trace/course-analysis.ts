import type { GradeRow } from "./review-model";

export type CourseUnit = "credit" | "unit";
export type CourseConfig = {
  grade: "all" | "1" | "2" | "3";
  groups: string[];
  scale: "rank9" | "rank5";
  unit: CourseUnit;
  average: "weighted" | "simple";
};
export const coursePresets = {
  health: { label: "보건계열 예시", groups: ["국어", "수학", "과학"] },
  humanities: { label: "인문사회계열 예시", groups: ["국어", "영어", "사회"] },
  engineering: { label: "공학계열 예시", groups: ["수학", "과학"] },
} as const;
export type CoursePreset = "custom" | keyof typeof coursePresets;
export type CourseSelection = CourseConfig & { preset: CoursePreset };
export function updateCourseSelection(
  current: CourseSelection,
  action:
    { type: "group"; group: string; checked: boolean } | { type: "preset"; preset: CoursePreset },
  available: string[],
): CourseSelection {
  if (action.type === "group")
    return {
      ...current,
      preset: "custom",
      groups: action.checked
        ? [...new Set([...current.groups, action.group])]
        : current.groups.filter((group) => group !== action.group),
    };
  return {
    ...current,
    preset: action.preset,
    groups:
      action.preset === "custom"
        ? current.groups
        : coursePresets[action.preset].groups.filter((group) => available.includes(group)),
  };
}
export type AnalyzedCourse = {
  row: GradeRow;
  held: boolean;
  unit: CourseUnit | null;
  related: boolean;
  creditExclusion: string;
  averageExclusion: string;
};
const knownValue = (row: GradeRow, field: "credits" | "rank") =>
  row.valueStates?.[field] === undefined || row.valueStates[field] === "value";
function analyzeRow(row: GradeRow, config: CourseConfig): AnalyzedCourse {
  // Missing field is the existing v1 credit contract; explicit null means unconfirmed.
  const unit = row.creditUnit === undefined ? "credit" : row.creditUnit;
  const creditExclusion =
    ![1, 2, 3].includes(row.grade) || ![1, 2].includes(row.semester)
      ? "학년·학기 미확인"
      : unit !== "credit" && unit !== "unit"
        ? "단위·학점 구분 미확인"
        : !Number.isFinite(row.credits) || row.credits <= 0 || !knownValue(row, "credits")
          ? "이수량 미확인"
          : "";
  const averageExclusion =
    creditExclusion ||
    (unit !== config.unit
      ? "선택한 이수 단위와 다름"
      : row.scale === "achievement" || row.achievement.trim().toUpperCase() === "P"
        ? "성취도·P 과목"
        : row.scale !== config.scale
          ? "선택한 등급 체계와 다름"
          : row.rank === null ||
              !Number.isInteger(row.rank) ||
              row.rank < 1 ||
              row.rank > (row.scale === "rank5" ? 5 : 9) ||
              !knownValue(row, "rank")
            ? "석차등급 미확인·미산출"
            : "");
  return {
    row,
    held: row.remarkState === "unresolved",
    unit,
    related: config.groups.includes(row.subjectGroup),
    creditExclusion,
    averageExclusion,
  };
}
export function initialCourseSelection(rows: GradeRow[]): CourseSelection {
  const initial: CourseSelection = {
    grade: "all",
    groups: [],
    preset: "custom",
    scale: "rank9",
    unit: "credit",
    average: "weighted",
  };
  for (const row of rows) {
    const candidate = {
      ...initial,
      unit: row.creditUnit || "credit",
      scale: row.scale === "achievement" ? ("rank9" as const) : row.scale,
    };
    if (!analyzeRow(row, candidate).averageExclusion) return candidate;
  }
  const completed = rows.find((row) => !analyzeRow(row, initial).creditExclusion);
  return { ...initial, unit: completed?.creditUnit || "credit" };
}
function decimal(value: number) {
  const [mantissa, exponent = "0"] = String(value).toLowerCase().split("e");
  const [whole, fraction = ""] = mantissa.split(".");
  const places = fraction.length - Number(exponent),
    n = BigInt(whole + fraction);
  return places < 0 ? { n: n * BigInt(10) ** BigInt(-places), places: 0 } : { n, places };
}
export function formatCourseAmount(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  if (value === 0) return "0";
  const { n, places } = decimal(value);
  const d = BigInt(10) ** BigInt(places);
  const rounded = (n * BigInt(200) + d) / (d * BigInt(2));
  return rounded === BigInt(0) && value > 0 ? "<0.01" : String(Number(rounded) / 100);
}
function decimalSum(rows: AnalyzedCourse[]) {
  const values = rows.map((r) => decimal(r.row.credits));
  const places = Math.max(0, ...values.map((v) => v.places));
  const integers = values.map((v) => v.n * BigInt(10) ** BigInt(places - v.places));
  const n = integers.reduce((sum, v) => sum + v, BigInt(0));
  return { n, places, integers, value: Number(`${n}e-${places}`) };
}
export function courseMetrics(rows: AnalyzedCourse[], config: CourseConfig) {
  const completed = rows.filter((r) => !r.creditExclusion && r.unit === config.unit);
  const graded = rows.filter((r) => !r.averageExclusion);
  const credits = decimalSum(graded);
  const numerator = graded.reduce(
    (sum, r, index) =>
      sum +
      BigInt(r.row.rank!) * (config.average === "weighted" ? credits.integers[index] : BigInt(1)),
    BigInt(0),
  );
  const denominator = config.average === "weighted" ? credits.n : BigInt(graded.length);
  const places = config.average === "weighted" ? credits.places : 0;
  const rounded = denominator
    ? (numerator * BigInt(200) + denominator) / (denominator * BigInt(2))
    : null;
  const held = rows.some((r) => r.held);
  return {
    held,
    mean: denominator
      ? Number.isFinite(Number(numerator)) && Number.isFinite(Number(denominator))
        ? Number(numerator) / Number(denominator)
        : Number(`${numerator}e-${places}`) / Number(`${denominator}e-${places}`)
      : null,
    display:
      rounded === null
        ? "—"
        : `${rounded / BigInt(100)}.${String(rounded % BigInt(100)).padStart(2, "0")}`,
    exactNumerator: String(numerator),
    exactDenominator: String(denominator),
    totalCredits: completed.length ? decimalSum(completed).value : null,
    averageCredits: graded.length ? credits.value : null,
    averageCount: graded.length,
    ...(held
      ? {
          mean: null,
          display: "보류",
          exactNumerator: null,
          exactDenominator: null,
          totalCredits: null,
          averageCredits: null,
        }
      : {}),
  };
}
function totals(rows: AnalyzedCourse[], unit: CourseUnit) {
  const completed = rows.filter((r) => !r.creditExclusion && r.unit === unit);
  const total = completed.length ? decimalSum(completed).value : null;
  const related = total === null ? null : decimalSum(completed.filter((r) => r.related)).value;
  const held = rows.some((r) => r.held);
  return {
    held,
    total,
    related,
    share: total === null ? null : (related! / total) * 100,
    count: completed.length,
    ...(held ? { total: null, related: null, share: null } : {}),
  };
}
export function projectCourseAnalysis(source: GradeRow[], config: CourseConfig) {
  const groups = [...new Set(source.map((r) => r.subjectGroup))].sort((a, b) =>
    a.localeCompare(b, "ko"),
  );
  const selection = { ...config, groups: [...new Set(config.groups)] };
  const rows = source
    .filter((r) => config.grade === "all" || String(r.grade) === config.grade)
    .map((r) => analyzeRow(r, selection));
  const unitTotals = (items: AnalyzedCourse[]) => ({
    credit: totals(items, "credit"),
    unit: totals(items, "unit"),
  });
  const years = [1, 2, 3]
    .filter((grade) => config.grade === "all" || String(grade) === config.grade)
    .map((grade) => {
      const items = rows.filter((r) => r.row.grade === grade);
      return {
        grade,
        totals: unitTotals(items),
        groups: groups.map((group) => {
          const members = items.filter((r) => r.row.subjectGroup === group);
          return {
            group,
            held: members.some((r) => r.held),
            credit: totals(members, "credit").total,
            unit: totals(members, "unit").total,
          };
        }),
      };
    });
  const semesters = Array.from({ length: 6 }, (_, index) => {
    const grade = Math.floor(index / 2) + 1,
      semester = (index % 2) + 1;
    const items = rows.filter((r) => r.row.grade === grade && r.row.semester === semester);
    return {
      label: `${grade}-${semester}`,
      grade,
      semester,
      provided: items.length > 0,
      inScope: config.grade === "all" || String(grade) === config.grade,
      all: courseMetrics(items, selection),
      related: courseMetrics(
        items.filter((r) => r.related),
        selection,
      ),
      groups: selection.groups.map((group) => ({
        group,
        ...courseMetrics(
          items.filter((r) => r.row.subjectGroup === group),
          selection,
        ),
      })),
    };
  });
  return {
    config: selection,
    groups,
    rows,
    years,
    semesters,
    totals: unitTotals(rows),
    heldCount: rows.filter((r) => r.held).length,
    excludedCount: rows.filter((r) => r.creditExclusion).length,
  };
}
export type CourseProjection = ReturnType<typeof projectCourseAnalysis>;

// CSV values keep full precision. User-provided text is neutralized for spreadsheet formulas.
export type CourseMetadata = {
  sourceLabel: string;
  sourceVersion: string;
  dataRevision: number;
  courseBasis?: string;
};
export function courseAnalysisCsv(projection: CourseProjection, metadata?: CourseMetadata) {
  const p = projection,
    c = p.config;
  const data: (string | number | null | undefined)[][] = [
    ["출처", metadata?.sourceLabel],
    ["원자료 판본", metadata?.sourceVersion],
    ["자료 판본 번호", metadata?.dataRevision],
    ["이수 기준", metadata?.courseBasis],
    ["학년 범위", c.grade],
    ["선택 교과군", c.groups.join(" / ")],
    ["등급 체계", c.scale],
    ["평균 방식", c.average],
    ["추이 이수 단위", c.unit],
    ["집계 제외 과목 수", p.excludedCount],
    [
      "계산 범위",
      "제공 기록 합계이며 졸업 총이수량이 아닙니다. 단위·학점 및 5·9등급은 분리합니다.",
    ],
    [],
    ["학년", "이수 단위", "전체 이수", "선택 교과군 이수", "비중(%)", "과목 수"],
  ];
  for (const year of [...p.years, { grade: "제공 기록 합계", totals: p.totals }])
    for (const unit of ["credit", "unit"] as const) {
      const t = year.totals[unit];
      data.push([year.grade, unit, t.total, t.related, t.share, t.count]);
    }
  data.push(
    [],
    [
      "학기",
      "전 교과 평균",
      "선택 교과군 평균",
      "전 교과 산정 이수",
      "전 교과 전체 이수",
      "선택 산정 이수",
      "선택 전체 이수",
      "전 교과 산정 과목 수",
      "선택 산정 과목 수",
      "전 교과 표시 평균",
      "선택 교과군 표시 평균",
      "학년 범위 포함",
      "원자료 제공",
      "자료 상태",
    ],
  );
  for (const s of p.semesters)
    data.push([
      s.label,
      s.all.mean,
      s.related.mean,
      s.all.averageCredits,
      s.all.totalCredits,
      s.related.averageCredits,
      s.related.totalCredits,
      s.all.averageCount,
      s.related.averageCount,
      s.all.mean === null ? null : s.all.display,
      s.related.mean === null ? null : s.related.display,
      s.inScope ? "예" : "아니오",
      s.provided ? "예" : "아니오",
      !s.inScope ? "선택 학년 밖" : s.all.held ? "보류" : s.provided ? "제공 기록" : "미제공",
    ]);
  data.push([], ["학기", "교과군", "평균", "산정 이수", "전체 이수", "산정 과목 수", "표시 평균"]);
  for (const s of p.semesters)
    for (const g of s.groups)
      data.push([
        s.label,
        g.group,
        g.mean,
        g.averageCredits,
        g.totalCredits,
        g.averageCount,
        g.mean === null ? null : g.display,
      ]);
  data.push([], ["학년", "교과군", "학점", "단위"]);
  for (const y of p.years)
    for (const g of y.groups) data.push([y.grade, g.group, g.credit, g.unit]);
  data.push(
    [],
    [
      "근거 ID",
      "학년",
      "학기",
      "교과군",
      "과목",
      "원자료 이수량",
      "원자료 이수 단위",
      "집계 이수 단위",
      "체계",
      "석차등급",
      "성취도",
      "원점수",
      "과목평균",
      "표준편차",
      "수강자수",
      "원문 쪽수",
      "선택 교과군",
      "이수 제외 사유",
      "평균 제외 사유",
      "원자료 값 상태",
      "원문 표기",
    ],
  );
  for (const item of p.rows) {
    const r = item.row;
    data.push([
      r.id,
      r.grade,
      r.semester,
      r.subjectGroup,
      r.subject,
      r.credits,
      r.creditUnit,
      item.unit,
      r.scale,
      r.rank,
      r.achievement,
      r.rawScore,
      r.subjectMean,
      r.stdDev,
      r.enrollmentCount,
      r.sourceRef?.map((ref) => ref.page).join(" / ") || r.sourcePage,
      item.related ? "선택" : "",
      item.creditExclusion,
      item.averageExclusion,
      JSON.stringify(r.valueStates || {}),
      JSON.stringify(r.rawValues || {}),
    ]);
  }
  const cell = (value: string | number | null | undefined) => {
    let text =
      value == null || (typeof value === "number" && !Number.isFinite(value)) ? "" : String(value);
    if (/^[\s]*[=+\-@]/u.test(text)) text = "'" + text;
    return `"${text.replaceAll('"', '""')}"`;
  };
  return "\ufeff" + data.map((row) => row.map(cell).join(",")).join("\r\n");
}
