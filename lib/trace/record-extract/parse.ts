import type { AttendanceRow, GradeRow, ReviewActivity, ReviewDataV2 } from "../review-model";
import type { ExtractionIssue, ExtractionIssueCode, SourceRef, ValueState } from "./types";
import { parseNumericCell, resolveRowScale } from "./contracts";
import { parseNativeRecord } from "./neis-parser";
import { validateRegisteredProfile } from "./registered-profile";
import {
  boundingBox,
  fragments,
  labelKey,
  linesForPage,
  lineText,
  normalized,
  validGeometry,
} from "./layout";
import type { TextItem, TextLine } from "./layout";
import type { ImageBox, PageRule, PageStructure } from "./pdf-structure";

export type { TextItem } from "./layout";
export type TextPage = {
  page: number;
  width: number;
  height: number;
  hasImages: boolean;
  images?: readonly ImageBox[];
  rules?: readonly PageRule[];
  structure?: PageStructure;
  items: readonly TextItem[];
};
export type ParseContext = {
  studentId: string;
  attachmentId: string;
  sha256: string;
  extractorVersion: string;
  layoutVersion: string;
  curriculum: 2015 | 2022 | null;
  expectedIdentity: { name: string; grade: number; classNumber: number; numberInClass: number };
};
export type ParseResult = {
  data: ReviewDataV2;
  issues: ExtractionIssue[];
  identity: "matched" | "mismatch" | "unknown";
  lossCodes: ("EXCLUDED_SECTION" | "MIISU_CREDITS_MISSING")[];
};
type Column = { key: string; x: number };
type Table = {
  kind: "main" | "career" | "sports" | "liberal";
  columns: Column[];
  valid: boolean;
  page: number;
  creditUnit: "credit" | "unit";
  pending: TextLine[];
  accepted: GradeRow[];
};
const reasonNames = ["illness", "unexcused", "other"] as const;
const attendanceKinds = ["absence", "late", "early", "missed"] as const;
const intRule = (max: number, min = 0) => ({
  integer: true,
  min,
  max,
  dotMeansNotCalculated: false,
});
const decimalRule = { integer: false, min: 0, max: 100, dotMeansNotCalculated: false };
const cellItems = (line: TextLine, columns: readonly Column[], key: string) => {
  const n = columns.findIndex((column) => column.key === key);
  if (n < 0) return [];
  const start = columns[n].x - 1e-6;
  const end = columns[n + 1]?.x ?? 1;
  return line.items.filter((item) => item.x >= start && item.x < end - 1e-6);
};
const cellText = (line: TextLine, columns: readonly Column[], key: string) =>
  fragments(cellItems(line, columns, key))
    .map((item) => item.text)
    .join(" ")
    .trim();
const headers = (line: TextLine): Column[] =>
  fragments(line.items).map((item) => ({ key: labelKey(item.text), x: item.x }));
const sameHeaders = (columns: readonly Column[], keys: readonly string[]) =>
  columns.length === keys.length && columns.every((column, i) => column.key === keys[i]);
const corrupt = (text: string) =>
  /[\uFFFD\uE000-\uF8FF\u{F0000}-\u{FFFFD}\u{100000}-\u{10FFFD}]/u.test(text);
const excludedClubPrefix = (items: readonly TextItem[]) => {
  let prefix = "";
  let depth = 0;
  let groups = 0;
  // Inspect only the leading parenthesized club labels, never assemble its prose.
  for (const item of [...items].sort((a, b) => a.x - b.x)) {
    for (const char of item.text) {
      if (depth === 0 && char !== "(" && !/\s/u.test(char)) return false;
      if (char === "(") depth++;
      prefix += char;
      if (char === ")") {
        depth--;
        if (/자율동아리|방과후학교스포츠클럽/u.test(normalized(prefix))) return true;
        if (++groups === 2) return false;
      }
      if (prefix.length > 256) return false;
    }
  }
  return false;
};

/** Pure coordinate parser. Only supported, allowlisted table cells become output. */
export function parseRecord(pages: readonly TextPage[], context: ParseContext): ParseResult {
  if (context.layoutVersion === "TRACE-neis-ruled-1") return parseNativeRecord(pages, context);
  const result: ParseResult = {
    data: {
      format: "TRACE-review-data-v2",
      sourceLabel: "학생부 PDF",
      sourceVersion: "",
      courseBasis: "",
      grades: [],
      attendance: [],
      activities: [],
    },
    issues: [],
    identity: "unknown",
    lossCodes: [],
  };
  const issue = (
    code: ExtractionIssueCode,
    severity: "blocking" | "warning",
    path = "document",
    sources: SourceRef[] = [],
  ) => {
    result.issues.push({ code, severity, path, sources });
  };
  const excluded = () => {
    if (!result.lossCodes.includes("EXCLUDED_SECTION")) result.lossCodes.push("EXCLUDED_SECTION");
  };
  if (
    !Array.isArray(pages) ||
    !pages.length ||
    pages.length > 100 ||
    !context ||
    !/^[A-Za-z0-9_-]{8,80}$/u.test(context.attachmentId) ||
    !/^(?:[a-f0-9]{64}|[A-Za-z0-9_-]{43})$/u.test(context.sha256) ||
    ![context.extractorVersion, context.layoutVersion].every(
      (v) => typeof v === "string" && /^[A-Za-z0-9_.-]{1,80}$/u.test(v),
    )
  ) {
    issue("UNKNOWN_LAYOUT", "blocking");
    return result;
  }
  result.data.sourceVersion = context.sha256;
  result.data.courseBasis =
    context.curriculum === 2015
      ? "2015 개정 교육과정"
      : context.curriculum === 2022
        ? "2022 개정 교육과정"
        : "";
  result.data.extractionProvenance = {
    attachmentId: context.attachmentId,
    sha256: context.sha256,
    extractorVersion: context.extractorVersion,
    layoutVersion: context.layoutVersion,
    method: "pdf-text",
  };
  const source = (lines: readonly TextLine[]): SourceRef[] => {
    const byPage = new Map<number, TextItem[]>();
    for (const line of lines)
      byPage.set(line.page, [...(byPage.get(line.page) ?? []), ...line.items]);
    return [...byPage.entries()]
      .filter(([, items]) => items.length)
      .map(([page, items]) => ({
        ...result.data.extractionProvenance!,
        page,
        bbox: boundingBox(items),
      }));
  };
  for (const [n, page] of pages.entries()) {
    if (
      !page ||
      page.page !== n + 1 ||
      !Number.isFinite(page.width) ||
      page.width <= 0 ||
      !Number.isFinite(page.height) ||
      page.height <= 0 ||
      !Array.isArray(page.items) ||
      page.items.length > 200000 ||
      page.items.some((item: TextItem) => !item || !validGeometry(item))
    ) {
      issue("UNKNOWN_LAYOUT", "blocking");
      return result;
    }
    if (page.items.some((item: TextItem) => corrupt(item.text))) {
      issue("TEXT_CORRUPT", "blocking");
      return result;
    }
    if (!page.items.some((item: TextItem) => item.text.trim())) {
      issue("IMAGE_ONLY", "blocking");
      return result;
    }
  }
  const pageLines = pages.map((page) => linesForPage(page.page, page.items));
  const profile = validateRegisteredProfile(pages, context, pageLines);
  if (!profile.valid) {
    issue("UNSUPPORTED_CONTENT", "blocking", profile.path);
    return result;
  }
  // Registered synthetic layouts support this body band only. This is not a
  // universal NEIS margin claim. Unknown margin text is rejected before any
  // identity/table/narrative assembly, and never retained in a candidate.
  const allLines: TextLine[] = [];
  for (const lines of pageLines) {
    for (const line of lines) {
      if (profile.ignoredFooters.has(line)) continue;
      const outsideBody = line.items.some((item) => item.y < 0.03 || item.y + item.height > 0.95);
      if (outsideBody) {
        const furniture = labelKey(lineText(line));
        if (/^학교생활기록부(?:I|II)$/u.test(furniture) || /^(?:-\d+-|\d+\/\d+)$/u.test(furniture))
          continue;
        issue("UNSUPPORTED_CONTENT", "blocking", "document/page-margin");
        return result;
      }
      allLines.push(line);
    }
  }
  const firstBodyLine = new Map<number, TextLine>();
  for (const line of allLines)
    if (!firstBodyLine.has(line.page)) firstBodyLine.set(line.page, line);
  const sectionTitles = new Map([
    [1, ["인적학적사항"]],
    [2, ["출결상황"]],
    [3, ["수상경력"]],
    [4, ["자격증및인증취득상황", "자격증취득및국가직무능력표준이수상황"]],
    [5, ["학교폭력조치상황관리"]],
    [6, ["창의적체험활동상황"]],
    [7, ["교과학습발달상황"]],
    [8, ["독서활동상황"]],
    [9, ["행동특성및종합의견"]],
  ]);
  const registeredHeadings = [...sectionTitles].flatMap(([n, titles]) =>
    titles.map((title) => `${n}.${title}`),
  );
  const sectionNumber = (line: TextLine) => {
    // Do not assemble excluded-region bodies merely to search for headings.
    if (!/^[1-9](?:\.|$)/u.test(line.items[0]?.text ?? "")) return null;
    let heading = "";
    let pieces = 0;
    let previous: TextItem | null = null;
    for (const item of line.items) {
      const gap = previous ? item.x - (previous.x + previous.width) : Infinity;
      // Contiguous glyphs are one fragment, as in fragments(), preserving the
      // registered codepoint-split layouts without joining arbitrary prose.
      if (!previous || gap < -1e-6 || gap > 1e-6 || Math.abs(item.y - previous.y) > 1e-8) pieces++;
      if (pieces > 6 || item.text.length > 120) return null;
      const candidate = labelKey(heading + item.text);
      if (
        candidate.length > 40 ||
        !registeredHeadings.some((registered) => registered.startsWith(candidate))
      )
        return null;
      heading = candidate;
      previous = item;
    }
    if (!registeredHeadings.includes(heading)) return null;
    const match = /^([1-9])\.(.+)$/u.exec(heading);
    return match ? { n: Number(match[1]), title: match[2] } : null;
  };
  const unknownNumberedHeading = (line: TextLine) => {
    // Preserve rejection of unregistered numbered labels without assembling
    // their titles or excluded bodies. A numeric suffix is date/number prose.
    const first = line.items[0]?.text ?? "";
    const prefix = /^[1-9]\.\s*/u.exec(first);
    if (!prefix) return false;
    const suffix = first.slice(prefix[0].length) || line.items[1]?.text || "";
    return !!suffix.trim() && !/^\s*\d/u.test(suffix);
  };
  const requiredSections = [1, 2, 6, 7, 9];
  const seenSections = new Set<number>();
  let lastRequiredSection = 0;
  for (const line of allLines) {
    const section = sectionNumber(line);
    if (!section || !requiredSections.includes(section.n)) continue;
    if (seenSections.has(section.n) || section.n < lastRequiredSection)
      issue("SECTION_NOT_FOUND", "blocking", `sections/${section.n}`, source([line]));
    seenSections.add(section.n);
    lastRequiredSection = Math.max(lastRequiredSection, section.n);
  }
  for (const section of requiredSections)
    if (!seenSections.has(section)) issue("SECTION_NOT_FOUND", "blocking", `sections/${section}`);
  const identitySections = allLines.filter((line) => {
    const section = sectionNumber(line);
    return section?.n === 1 && section.title === "인적학적사항";
  });
  if (identitySections.length > 1) {
    issue("MULTI_STUDENT", "blocking");
    return result;
  }
  // Identity is used only for equality checks and never retained in IR or errors.
  const expected = context.expectedIdentity;
  let nameMatched = false;
  let nameFound = false;
  let enrollmentMatched = false;
  if (expected && typeof expected.name === "string" && identitySections.length === 1) {
    let inIdentity = false;
    let identityColumns: Column[] | null = null;
    for (const line of allLines) {
      const section = sectionNumber(line);
      if (section && section.n !== 1) break;
      if (section) inIdentity = section.n === 1;
      const first = fragments(line.items, 1)[0];
      const columns = labelKey(first?.text ?? "") === "학년" ? headers(line) : [];
      if (
        columns.some((column) => column.key === "담임성명") &&
        columns.some((column) => column.key === "반") &&
        columns.some((column) => column.key === "번호")
      )
        identityColumns = columns;
      else if (identityColumns && !section && !inIdentity) {
        const grade = parseNumericCell(cellText(line, identityColumns, "학년"), intRule(3, 1));
        if (grade.value === expected.grade) {
          const classNumber = parseNumericCell(
            cellText(line, identityColumns, "반"),
            intRule(100, 1),
          );
          const number = parseNumericCell(cellText(line, identityColumns, "번호"), intRule(100, 1));
          enrollmentMatched =
            classNumber.value === expected.classNumber && number.value === expected.numberInClass;
        }
      }
      if (inIdentity && labelKey(first?.text ?? "") === "성명") {
        if (nameFound) {
          issue("MULTI_STUDENT", "blocking");
          return result;
        }
        const value = fragments(line.items, 2)
          .slice(1)
          .map((item) => item.text)
          .join(" ");
        nameFound = value.trim().length > 0;
        nameMatched = normalized(value) === normalized(expected.name);
      }
    }
  }
  result.identity = nameFound
    ? nameMatched && enrollmentMatched
      ? "matched"
      : "mismatch"
    : "unknown";
  if (result.identity !== "matched") {
    issue(result.identity === "unknown" ? "IDENTITY_UNKNOWN" : "IDENTITY_MISMATCH", "blocking");
    return result;
  }
  if (context.curriculum !== 2015 && context.curriculum !== 2022) {
    issue("SCALE_AMBIGUOUS", "blocking");
    return result;
  }

  let region:
    "excluded" | "attendance" | "creative" | "grades" | "subject" | "individual" | "behavior" =
    "excluded";
  let grade = 0;
  let lastGradeTableYear = 0;
  let pendingYear: number | null = null;
  let tableKind: Table["kind"] = "main";
  let table: Table | null = null;
  let attendanceHeader: Column[] | null = null;
  let attendanceReasonColumns: Column[] | null = null;
  let creativeHeader: Column[] | null = null;
  let behaviorHeader: Column[] | null = null;
  let narrative: { row: ReviewActivity; lines: TextLine[] } | null = null;
  const currentNarrative = (): { row: ReviewActivity; lines: TextLine[] } | null => narrative;
  let lastPage = 0;
  let rowId = 0;
  const allowedSections = new Set<number>();
  const newId = (kind: string) => `${kind}_${++rowId}`;
  const narrativeText = (raw: string) => raw.replace(/\r\n?/gu, "\n").trim();
  const identityContent = () => {
    result.data.grades = [];
    result.data.attendance = [];
    result.data.activities = [];
    issue("UNSUPPORTED_CONTENT", "blocking", "document/identity-content");
    return result;
  };
  const appendNarrative = (line: TextLine, text: string) => {
    if (!narrative) {
      issue("CONTINUATION_AMBIGUOUS", "blocking");
      return;
    }
    narrative.row.text += `\n${narrativeText(text)}`;
    narrative.lines.push(line);
    narrative.row.sourceRef = source(narrative.lines);
    narrative.row.sourcePage = narrative.row.sourceRef.map((ref) => ref.page).join(", ");
  };
  const makeActivity = (
    kind: ReviewActivity["kind"],
    line: TextLine,
    text: string,
    details: Partial<ReviewActivity> = {},
  ) => {
    if (grade < 1 || grade > 3 || !text.trim()) {
      issue("AMBIGUOUS_ROW", "blocking");
      return null;
    }
    const row: ReviewActivity = {
      id: newId("activity"),
      kind,
      grade,
      semester: null,
      area: "",
      subject: "",
      subjectGroup: "",
      credits: null,
      text: narrativeText(text),
      sourcePage: String(line.page),
      sourceRef: source([line]),
      ...details,
    };
    result.data.activities.push(row);
    narrative = { row, lines: [line] };
    return row;
  };

  const flushGrade = () => {
    if (!table?.pending.length) return;
    const active = table;
    const lines = active.pending;
    active.pending = [];
    if (!active.valid) return;
    const joined = (key: string) =>
      lines
        .map((line) => cellText(line, active.columns, key))
        .filter(Boolean)
        .join(" ");
    const refs = source(lines);
    const path = `grades/${result.data.grades.length}`;
    const rawCredits = joined("credits");
    const remark = labelKey(joined("remark"));
    if (remark.includes("미이수") && /^[･·]$/u.test(rawCredits)) {
      if (!result.lossCodes.includes("MIISU_CREDITS_MISSING"))
        result.lossCodes.push("MIISU_CREDITS_MISSING");
      issue("MISSING_VALUE", "warning", path, refs);
      return;
    }
    const semester = parseNumericCell(joined("semester"), intRule(2, 1));
    const credits = parseNumericCell(rawCredits, { ...decimalRule, max: 30 });
    const subject = normalized(joined("subject"));
    const subjectGroup = normalized(joined("group"));
    if (
      !subject ||
      !subjectGroup ||
      subject.length > 120 ||
      subjectGroup.length > 120 ||
      grade < 1 ||
      grade > 3 ||
      semester.value === null ||
      credits.value === null
    ) {
      issue("NUMERIC_INVALID", "blocking", path, refs);
      return;
    }
    const scoreRaw = joined("score");
    const score = /^(\d+)\s*\/\s*(\d+(?:\.\d+)?)(?:\s*\((\d+(?:\.\d+)?)\))?$/u.exec(scoreRaw);
    const notApplicable = { state: "not-applicable" as ValueState, value: null };
    const hasScore = active.columns.some((column) => column.key === "score");
    let rawScore = hasScore ? parseNumericCell(score?.[1] ?? "", intRule(100)) : notApplicable;
    let subjectMean = hasScore ? parseNumericCell(score?.[2] ?? "", decimalRule) : notApplicable;
    const hasStdDev =
      hasScore &&
      active.kind === "main" &&
      (context.curriculum === 2015 || remark.includes("복학"));
    let stdDev = hasStdDev ? parseNumericCell(score?.[3] ?? "", decimalRule) : notApplicable;
    if (scoreRaw && !score) {
      issue("NUMERIC_INVALID", "blocking", path, refs);
      return;
    }
    const achievementRaw = joined("achievement");
    const achievementMatch = /^([A-E]|P)(?:\s*\((\d+)\))?$/u.exec(achievementRaw);
    const enrollmentRaw = joined("enrollment") || achievementMatch?.[2] || "";
    const hasEnrollment =
      active.columns.some((column) => column.key === "enrollment") ||
      (context.curriculum === 2015 && ["main", "career"].includes(active.kind));
    let enrollment = hasEnrollment
      ? parseNumericCell(enrollmentRaw, intRule(10000, 1))
      : notApplicable;
    const rankRaw = joined("rank");
    const scale = resolveRowScale({
      curriculum: context.curriculum,
      table: active.kind,
      subject,
      subjectGroup,
      remarkCodes: remark.includes("복학") ? ["RETURNED"] : [],
      hasStdDev: !!score?.[3],
      rankToken: rankRaw,
    });
    if (scale.state === "blocked" || !scale.scale) {
      issue("SCALE_CONFLICT", "blocking", path, refs);
      return;
    }
    // P/P in the registered 교양 row is a row-level absence contract. An
    // achievement scale alone (e.g. 과탐실) does not establish this exception.
    if (
      active.kind === "main" &&
      subjectGroup === "교양" &&
      achievementRaw === "P" &&
      rankRaw === "P" &&
      !scoreRaw &&
      !enrollmentRaw
    ) {
      rawScore = notApplicable;
      subjectMean = notApplicable;
      stdDev = notApplicable;
      enrollment = notApplicable;
    }
    const rank =
      scale.scale === "achievement"
        ? { state: "not-applicable" as ValueState, value: null }
        : parseNumericCell(rankRaw, {
            integer: true,
            min: 1,
            max: scale.scale === "rank5" ? 5 : 9,
            dotMeansNotCalculated: true,
          });
    if (
      !achievementMatch ||
      [rawScore, subjectMean, stdDev, enrollment, rank].some((value) => value.state === "invalid")
    ) {
      issue("NUMERIC_INVALID", "blocking", path, refs);
      return;
    }
    // Numeric main rows require anchored score/enrollment cells on this page.
    if (
      scale.scale !== "achievement" &&
      (rawScore.value === null || subjectMean.value === null || enrollment.value === null)
    ) {
      issue("MISSING_VALUE", "blocking", path, refs);
      return;
    }
    if (
      active.kind === "main" &&
      context.curriculum === 2015 &&
      scale.scale === "rank9" &&
      stdDev.value === null
    ) {
      issue("MISSING_VALUE", "blocking", path, refs);
      return;
    }
    const distributionRaw = joined("distribution");
    let distribution: GradeRow["achievementDistribution"];
    if (distributionRaw) {
      const entries = [...distributionRaw.matchAll(/([A-E])\s*\((\d+(?:\.\d+)?)\)/gu)];
      const remainder = distributionRaw.replace(/([A-E])\s*\((\d+(?:\.\d+)?)\)/gu, "").trim();
      const required = active.kind === "career" ? ["A", "B", "C"] : ["A", "B", "C", "D", "E"];
      if (
        remainder ||
        entries.length !== required.length ||
        entries.some(
          (entry, n) =>
            entry[1] !== required[n] || parseNumericCell(entry[2], decimalRule).value === null,
        )
      ) {
        issue("NUMERIC_INVALID", "blocking", path, refs);
        return;
      }
      distribution = Object.fromEntries(entries.map((entry) => [entry[1], Number(entry[2])]));
      if (Math.abs(entries.reduce((sum, entry) => sum + Number(entry[2]), 0) - 100) > 0.3) {
        issue("INCONSISTENT_TOTAL", "blocking", path, refs);
        return;
      }
    } else if (active.columns.some((column) => column.key === "distribution")) {
      issue("MISSING_VALUE", "blocking", path, refs);
      return;
    }
    const achievement = achievementMatch[1];
    if (
      scale.scale === "achievement" &&
      active.kind !== "liberal" &&
      subjectGroup !== "교양" &&
      !/^[ABC]$/u.test(achievement)
    ) {
      issue("SCALE_CONFLICT", "blocking", path, refs);
      return;
    }
    if ((active.kind === "liberal" || subjectGroup === "교양") && achievement !== "P") {
      issue("SCALE_CONFLICT", "blocking", path, refs);
      return;
    }
    const row: GradeRow = {
      id: newId("grade"),
      grade,
      semester: semester.value!,
      subject,
      subjectGroup,
      credits: credits.value!,
      scale: scale.scale,
      rank: rank.value,
      achievement,
      rawScore: rawScore.value,
      subjectMean: subjectMean.value,
      stdDev: stdDev.value,
      enrollmentCount: enrollment.value,
      major: false,
      recommended: false,
      core: false,
      creditUnit: active.creditUnit,
      sourcePage: String(active.page),
      sourceRef: refs,
      rawValues: {
        credits: rawCredits,
        rank: rankRaw,
        achievement: achievementRaw,
        rawScore: score?.[1] ?? "",
        subjectMean: score?.[2] ?? "",
        stdDev: score?.[3] ?? "",
        enrollmentCount: enrollmentRaw,
        ...(distributionRaw ? { achievementDistribution: distributionRaw } : {}),
      },
      valueStates: {
        credits: credits.state,
        rank: rank.state,
        achievement: "value",
        rawScore: rawScore.state,
        subjectMean: subjectMean.state,
        stdDev: stdDev.state,
        enrollmentCount: enrollment.state,
        achievementDistribution: distributionRaw ? "value" : "not-applicable",
      },
      ...(distribution ? { achievementDistribution: distribution } : {}),
    };
    if (Object.values(row.rawValues!).some((value) => value.length > 100)) {
      issue("UNSUPPORTED_CONTENT", "blocking", path, refs);
      return;
    }
    if (
      result.data.grades.some(
        (previous) =>
          previous.grade === row.grade &&
          previous.semester === row.semester &&
          previous.subject === row.subject,
      )
    ) {
      issue("AMBIGUOUS_ROW", "blocking", path, refs);
      return;
    }
    result.data.grades.push(row);
    lastGradeTableYear = grade;
    active.accepted.push(row);
    if (scale.warning) issue("ROW_SCALE_EXCEPTION", "warning", path, refs);
  };

  const registeredGradeHeader = (line: TextLine, kind: Table["kind"]) => {
    const rawColumns = headers(line);
    const credit = rawColumns.find((column) => ["학점", "학점수", "단위수"].includes(column.key));
    const aliases: Record<string, string> = {
      학기: "semester",
      교과: "group",
      과목: "subject",
      학점: "credits",
      학점수: "credits",
      단위수: "credits",
      "원점수/과목평균": "score",
      "원점수/과목평균(표준편차)": "score",
      성취도: "achievement",
      "성취도(수강자수)": "achievement",
      이수여부: "achievement",
      성취도별분포비율: "distribution",
      석차등급: "rank",
      수강자수: "enrollment",
      비고: "remark",
    };
    const columns = rawColumns.map((column) => ({
      ...column,
      key: aliases[column.key] ?? "unknown",
    }));
    const common = ["semester", "group", "subject", "credits"];
    const expectedColumns =
      kind === "main"
        ? [
            ...common,
            "score",
            "achievement",
            ...(context.curriculum === 2022 ? ["distribution", "rank", "enrollment"] : ["rank"]),
            "remark",
          ]
        : kind === "career"
          ? [...common, "score", "achievement", "distribution", "remark"]
          : [...common, "achievement", "remark"];
    const valid =
      sameHeaders(columns, expectedColumns) &&
      !!credit &&
      (kind !== "main" ||
        (context.curriculum === 2015
          ? rawColumns.some((column) => column.key === "원점수/과목평균(표준편차)")
          : rawColumns.some((column) => column.key === "원점수/과목평균")));
    return { columns, credit, valid };
  };

  for (const line of allLines) {
    const newPage = line.page !== lastPage;
    if (newPage) {
      flushGrade();
      table = null;
      attendanceHeader = null;
      attendanceReasonColumns = null;
      creativeHeader = null;
      behaviorHeader = null;
      lastPage = line.page;
    }
    const section = sectionNumber(line);
    if (!section && unknownNumberedHeading(line)) {
      flushGrade();
      table = null;
      narrative = null;
      pendingYear = null;
      region = "excluded";
      excluded();
      issue("TABLE_UNRECOGNIZED", "blocking");
      continue;
    }
    if (section) {
      flushGrade();
      table = null;
      narrative = null;
      pendingYear = null;
      const allowed = new Map([
        [6, "창의적체험활동상황"],
        [7, "교과학습발달상황"],
        [9, "행동특성및종합의견"],
      ]);
      if (section.n === 2 && section.title === "출결상황") region = "attendance";
      else if (allowed.get(section.n) === section.title)
        region = section.n === 6 ? "creative" : section.n === 7 ? "grades" : "behavior";
      else {
        region = "excluded";
        excluded();
        const excludedTitles = new Map([
          [1, ["인적학적사항"]],
          [3, ["수상경력"]],
          [4, ["자격증및인증취득상황", "자격증취득및국가직무능력표준이수상황"]],
          [5, ["학교폭력조치상황관리"]],
          [8, ["독서활동상황"]],
        ]);
        if (!excludedTitles.get(section.n)?.includes(section.title))
          issue("TABLE_UNRECOGNIZED", "blocking");
      }
      if (region !== "excluded") allowedSections.add(section.n);
      if (region === "grades") {
        grade = 0;
        tableKind = "main";
      }
      continue;
    }
    if (region === "excluded") continue;
    // A repeated identity header must never be mistaken for continued prose.
    // Without a verified margin template, stop rather than silently remove
    // a name that might actually be part of the original narrative.
    if (labelKey(lineText(line)).includes(labelKey(expected.name))) {
      return identityContent();
    }
    const parts = fragments(line.items, 1);
    const firstKey = labelKey(parts[0]?.text ?? "");
    const ownNarrativeHeader =
      (region === "subject" && firstKey === "과목/세부능력및특기사항") ||
      (region === "individual" && firstKey === "개인별세부능력및특기사항");
    if (ownNarrativeHeader) {
      if (firstBodyLine.get(line.page) !== line || fragments(line.items).length !== 1) {
        issue("TABLE_UNRECOGNIZED", "blocking");
        narrative = null;
        region = "excluded";
      }
      pendingYear = null;
      continue;
    }
    if ((region === "subject" || region === "individual") && firstKey === "학기") {
      if (
        pendingYear !== null &&
        pendingYear > lastGradeTableYear &&
        registeredGradeHeader(line, "main").valid
      ) {
        flushGrade();
        table = null;
        narrative = null;
        grade = pendingYear;
        tableKind = "main";
        region = "grades";
      } else {
        issue("TABLE_UNRECOGNIZED", "blocking");
        narrative = null;
        region = "excluded";
      }
      pendingYear = null;
      if (region === "excluded") continue;
    } else if (region === "individual" && firstKey === "과목/세부능력및특기사항") {
      issue("TABLE_UNRECOGNIZED", "blocking");
      narrative = null;
      region = "excluded";
      continue;
    } else pendingYear = null;
    if (region === "creative" && firstKey === "봉사활동실적") {
      excluded();
      region = "excluded";
      narrative = null;
      continue;
    }
    if (
      region === "creative" &&
      (firstKey === "희망분야" || firstKey.startsWith("※상급학교미제공"))
    ) {
      excluded();
      narrative = null;
      continue;
    }
    const blockGrade = parts.length === 1 ? /^\[([1-3])학년\]$/u.exec(firstKey) : null;
    if (blockGrade) {
      flushGrade();
      table = null;
      grade = Number(blockGrade[1]);
      pendingYear = region === "subject" || region === "individual" ? grade : null;
      narrative = null;
      tableKind = "main";
      continue;
    }
    if ((region === "grades" || region === "subject") && firstKey === "개인별세부능력및특기사항") {
      flushGrade();
      table = null;
      narrative = null;
      region = "individual";
      grade = 0;
      continue;
    }
    if (region === "grades" && firstKey === "과목/세부능력및특기사항") {
      flushGrade();
      table = null;
      narrative = null;
      region = "subject";
      continue;
    }

    if (region === "attendance") {
      const columns = headers(line);
      if (firstKey === "학년") {
        if (
          !sameHeaders(columns, [
            "학년",
            "수업일수",
            "결석일수",
            "지각",
            "조퇴",
            "결과",
            "특기사항",
          ])
        ) {
          issue("TABLE_UNRECOGNIZED", "blocking");
          attendanceHeader = null;
        } else attendanceHeader = columns;
        continue;
      }
      if (firstKey === "질병") {
        if (
          columns.length !== 12 ||
          columns.some((column, n) => column.key !== ["질병", "미인정", "기타"][n % 3])
        ) {
          issue("TABLE_UNRECOGNIZED", "blocking");
          attendanceHeader = null;
        } else
          attendanceReasonColumns = columns.map((column, n) => ({
            ...column,
            key: `${attendanceKinds[Math.floor(n / 3)]}.${reasonNames[n % 3]}`,
          }));
        continue;
      }
      if (!attendanceHeader || !attendanceReasonColumns) {
        issue("TABLE_UNRECOGNIZED", "blocking", "sections/2", source([line]));
        continue;
      }
      const cols = [
        ...attendanceHeader.slice(0, 2),
        ...attendanceReasonColumns,
        attendanceHeader.at(-1)!,
      ];
      const rowGrade = parseNumericCell(cellText(line, cols, "학년"), intRule(3, 1));
      if (rowGrade.value === null) {
        issue("AMBIGUOUS_ROW", "blocking");
        continue;
      }
      const days = parseNumericCell(cellText(line, cols, "수업일수"), intRule(400));
      const byReason = Object.fromEntries(
        attendanceKinds.map((kind) => [
          kind,
          Object.fromEntries(
            reasonNames.map((reason) => [
              reason,
              parseNumericCell(cellText(line, cols, `${kind}.${reason}`), intRule(400)).value,
            ]),
          ),
        ]),
      ) as NonNullable<AttendanceRow["byReason"]>;
      const numericCells = attendanceReasonColumns.map((col) =>
        parseNumericCell(cellText(line, cols, col.key), intRule(400)),
      );
      const permittedItems = line.items.filter(
        (item) => item.x < attendanceHeader!.at(-1)!.x - 1e-8,
      );
      const refs = source([{ ...line, items: permittedItems }]);
      if (days.state === "invalid" || numericCells.some((cell) => cell.state === "invalid")) {
        issue("NUMERIC_INVALID", "blocking", `attendance/${rowGrade.value}`, refs);
        continue;
      }
      const sum = (kind: (typeof attendanceKinds)[number]) => {
        const values = Object.values(byReason[kind]);
        return values.every((v) => v !== null)
          ? values.reduce<number>((total, v) => total + v!, 0)
          : null;
      };
      if (days.value === null || numericCells.some((cell) => cell.state === "missing"))
        issue("ATTENDANCE_INCOMPLETE", "warning", `attendance/${rowGrade.value}`, refs);
      if (days.value !== null && sum("absence") !== null && sum("absence")! > days.value) {
        issue("INCONSISTENT_TOTAL", "blocking", `attendance/${rowGrade.value}`, refs);
        continue;
      }
      if (result.data.attendance.some((row) => row.grade === rowGrade.value)) {
        issue("AMBIGUOUS_ROW", "blocking");
        continue;
      }
      result.data.attendance.push({
        grade: rowGrade.value,
        schoolDays: days.value,
        ...byReason.absence,
        late: sum("late"),
        early: sum("early"),
        missed: sum("missed"),
        note: "",
        byReason,
        sourceRef: refs,
        rawValues: {
          schoolDays: cellText(line, cols, "수업일수"),
          illness: cellText(line, cols, "absence.illness"),
          unexcused: cellText(line, cols, "absence.unexcused"),
          other: cellText(line, cols, "absence.other"),
        },
        valueStates: {
          schoolDays: days.state,
          illness: numericCells[0].state,
          unexcused: numericCells[1].state,
          other: numericCells[2].state,
          late: sum("late") === null ? "missing" : "value",
          early: sum("early") === null ? "missing" : "value",
          missed: sum("missed") === null ? "missing" : "value",
        },
      });
      excluded();
      continue;
    }
    if (region === "creative") {
      if (firstKey === "학년") {
        const columns = headers(line);
        if (!sameHeaders(columns, ["학년", "영역", "시간", "특기사항"])) {
          issue("TABLE_UNRECOGNIZED", "blocking");
          creativeHeader = null;
        } else creativeHeader = columns;
        continue;
      }
      if (!creativeHeader) {
        issue("TABLE_UNRECOGNIZED", "blocking");
        continue;
      }
      const rawArea = cellText(line, creativeHeader, "영역");
      const areaKey = labelKey(rawArea);
      if (/자율동아리|방과후학교스포츠클럽/u.test(areaKey)) {
        excluded();
        narrative = null;
        continue;
      }
      const rowGrade = parseNumericCell(cellText(line, creativeHeader, "학년"), intRule(3, 1));
      if (
        !["자율활동", "자율자치활동", "동아리활동", "진로활동"].includes(areaKey) ||
        rowGrade.value === null
      ) {
        issue("AMBIGUOUS_ROW", "blocking");
        narrative = null;
        continue;
      }
      const textItems = cellItems(line, creativeHeader, "특기사항");
      // Exclusion precedes narrative assembly, including split glyph streams.
      if (excludedClubPrefix(textItems)) {
        excluded();
        narrative = null;
        continue;
      }
      const text = cellText(line, creativeHeader, "특기사항");
      const rawHours = cellText(line, creativeHeader, "시간");
      const hours = parseNumericCell(rawHours, { ...decimalRule, max: 2000 });
      if (hours.state === "invalid") {
        issue("NUMERIC_INVALID", "blocking");
        narrative = null;
        continue;
      }
      if (hours.state === "missing") issue("MISSING_VALUE", "warning");
      grade = rowGrade.value;
      makeActivity("creative", line, text, {
        area: areaKey === "자율자치활동" ? "자율·자치활동" : normalized(rawArea),
        originalArea: rawArea,
        hours: hours.value,
        rawValues: { hours: rawHours },
        valueStates: { hours: hours.state },
      });
      narrative = null;
      continue;
    }
    if (region === "grades") {
      const title = parts.length === 1 ? /^<(.+)>$/u.exec(firstKey)?.[1] : null;
      if (title) {
        flushGrade();
        table = null;
        if (title === "진로선택과목" && context.curriculum === 2015) tableKind = "career";
        else if (
          (title === "체육예술" && context.curriculum === 2015) ||
          (title === "체육예술/과학탐구실험" && context.curriculum === 2022)
        )
          tableKind = "sports";
        else if (title === "교양교과" && context.curriculum === 2022) tableKind = "liberal";
        else {
          issue("TABLE_UNRECOGNIZED", "blocking");
        }
        continue;
      }
      if (firstKey === "학기") {
        flushGrade();
        const { columns, credit, valid } = registeredGradeHeader(line, tableKind);
        table = {
          kind: tableKind,
          columns,
          valid,
          page: line.page,
          pending: [],
          accepted: [],
          creditUnit: credit?.key === "단위수" ? "unit" : "credit",
        };
        if (!valid) issue("TABLE_UNRECOGNIZED", "blocking");
        continue;
      }
      if (/^이수(?:학점|단위)합계/u.test(firstKey)) {
        flushGrade();
        if (table?.valid) {
          const totalToken = lineText(line).match(/합계\s*(\d+(?:\.\d+)?)\s*$/u)?.[1] ?? "";
          const total = parseNumericCell(totalToken, { ...decimalRule, max: 300 });
          if (
            total.value === null ||
            Math.abs(table.accepted.reduce((sum, row) => sum + row.credits, 0) - total.value) > 1e-8
          )
            issue("INCONSISTENT_TOTAL", "warning");
        }
        table = null;
        continue;
      }
      if (firstKey.startsWith("※")) continue;
      if (!table) {
        issue("TABLE_UNRECOGNIZED", "blocking");
        continue;
      }
      const semesterRaw = cellText(line, table.columns, "semester");
      const subjectRaw = cellText(line, table.columns, "subject");
      if (semesterRaw && subjectRaw) {
        flushGrade();
        table.pending = [line];
      } else if (
        table.pending.length &&
        !semesterRaw &&
        !subjectRaw &&
        line.items.every((item) => cellItems(line, table!.columns, "distribution").includes(item))
      )
        table.pending.push(line);
      else {
        issue("CONTINUATION_AMBIGUOUS", "blocking");
      }
      continue;
    }
    if (region === "subject") {
      const raw = lineText(line);
      // These single-codepoint colon variants are unambiguous delimiters;
      // normalize only the matching view, retaining the original body text.
      const subjectText = normalized(raw).replace(/[\uFF1A\u2236\uFE55]/gu, ":");
      const subjects = [
        ...new Set(
          result.data.grades.filter((row) => row.grade === grade).map((row) => row.subject),
        ),
      ].sort((a, b) => b.length - a.length);
      const marker = /^\(?([12])학기\)?\s*/u.exec(subjectText);
      const withoutSemester = marker ? subjectText.slice(marker[0].length) : subjectText;
      const subject = subjects.find(
        (name) => withoutSemester.startsWith(`${name}:`) || withoutSemester.startsWith(`${name} :`),
      );
      if (subject) {
        const colon = raw.search(/[:\uFF1A\u2236\uFE55]/u);
        const semester = marker ? Number(marker[1]) : null;
        const matched = result.data.grades.filter(
          (row) =>
            row.grade === grade &&
            row.subject === subject &&
            (semester === null || row.semester === semester),
        );
        if (new Set(matched.map((row) => row.subjectGroup)).size !== 1) {
          issue("SUBJECT_AMBIGUOUS", "blocking");
          narrative = null;
          continue;
        }
        makeActivity("subject", line, raw.slice(colon + 1), {
          subject,
          subjectGroup: matched[0].subjectGroup,
          semester,
          credits: semester === null ? null : matched[0].credits,
          rawValues: { semester: marker?.[1] ?? "" },
          valueStates: { semester: semester === null ? "missing" : "value" },
        });
      } else {
        const atPageStart = firstBodyLine.get(line.page) === line;
        const colonPrefix = subjectText.split(":", 1)[0];
        const hasColon = subjectText.includes(":");
        const narrativeLabel = colonPrefix === "분석";
        if (!narrative || (hasColon && (atPageStart || !narrativeLabel))) {
          issue("CONTINUATION_AMBIGUOUS", "blocking");
          narrative = null;
          continue;
        }
        if (hasColon)
          issue(
            "CONTINUATION_AMBIGUOUS",
            "warning",
            `activities/${currentNarrative()!.row.id}`,
            source([line]),
          );
        appendNarrative(line, raw);
      }
      continue;
    }
    if (region === "individual") {
      if (currentNarrative()?.row.kind === "individual") appendNarrative(line, lineText(line));
      else makeActivity("individual", line, lineText(line));
      continue;
    }
    if (region === "behavior") {
      if (firstKey === "학년") {
        const cols = headers(line);
        if (sameHeaders(cols, ["학년", "행동특성및종합의견"])) behaviorHeader = cols;
        else issue("TABLE_UNRECOGNIZED", "blocking");
        continue;
      }
      if (!behaviorHeader) {
        issue("TABLE_UNRECOGNIZED", "blocking");
        continue;
      }
      const rowGrade = parseNumericCell(cellText(line, behaviorHeader, "학년"), intRule(3, 1));
      if (rowGrade.value !== null) {
        grade = rowGrade.value;
        makeActivity("behavior", line, cellText(line, behaviorHeader, "행동특성및종합의견"));
      } else if (currentNarrative()?.row.kind === "behavior")
        appendNarrative(line, cellText(line, behaviorHeader, "행동특성및종합의견"));
      else issue("AMBIGUOUS_ROW", "blocking");
    }
  }
  flushGrade();
  if (result.data.activities.some((row) => labelKey(row.text).includes(labelKey(expected.name))))
    return identityContent();
  if (!allowedSections.size) issue("SECTION_NOT_FOUND", "blocking");
  else {
    const sections = [
      [2, result.data.attendance.length],
      [6, result.data.activities.filter((row) => row.kind === "creative").length],
      [7, result.data.grades.length],
      [9, result.data.activities.filter((row) => row.kind === "behavior").length],
    ];
    for (const [section, rows] of sections) {
      if (allowedSections.has(section) && !rows)
        issue("SECTION_NOT_FOUND", "blocking", `sections/${section}`);
    }
  }
  if (
    result.data.grades.length > 200 ||
    result.data.attendance.length > 3 ||
    result.data.activities.length > 200 ||
    result.data.activities.some(
      (row) => row.text.length > 20000 || (row.sourceRef?.length ?? 0) > 30,
    )
  ) {
    result.data.grades = [];
    result.data.attendance = [];
    result.data.activities = [];
    issue("UNSUPPORTED_CONTENT", "blocking");
  }
  for (const [index, row] of result.data.activities.entries()) {
    const bytes = [...row.text.normalize("NFC")].reduce(
      (count, char) => count + (/[^\x00-\x7F]/u.test(char) ? 3 : 1),
      0,
    );
    if (bytes > (row.kind === "behavior" ? 900 : 1500))
      issue("TEXT_LENGTH_EXCEEDED", "warning", `activities/${index}`, row.sourceRef);
  }
  return result;
}
