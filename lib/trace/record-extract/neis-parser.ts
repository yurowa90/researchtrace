import type { ParseContext, ParseResult, TextPage } from "./parse";
import type { AttendanceRow, GradeRow, ReviewActivity } from "../review-model";
import type { ExtractionIssueCode, SourceRef, ValueState } from "./types";
import type { PageStructure } from "./pdf-structure";
import type { TextItem, TextLine } from "./layout";
import { requireObservedInk, assertObservedPageSet } from "./observed-read";
import {
  boundingBox,
  fragments,
  labelKey,
  linesForPage,
  normalized,
  validGeometry,
} from "./layout";
import { parseNumericCell, resolveRowScale } from "./contracts";
import {
  cellBox,
  cellText,
  closedCells,
  intersects,
  logicalCourseRows,
  near,
  ruledText,
} from "./ruled-layout";
import type { RuledCell, RuledSelection } from "./ruled-layout";

type NativePage = TextPage & { structure?: PageStructure };
type Position = { page: number; y: number };
type Marker = Position & { n: number; line: TextLine };
const before = (a: Position, b: Position) =>
  a.page < b.page || (a.page === b.page && a.y < b.y - 1e-7);
const intRule = (max: number, min = 0) => ({
  integer: true,
  min,
  max,
  dotMeansNotCalculated: false,
});
const decimalRule = (max: number) => ({
  integer: false,
  min: 0,
  max,
  dotMeansNotCalculated: false,
});
const absent = { value: null, state: "not-applicable" as ValueState };
const reasons = ["illness", "unexcused", "other"] as const;
const kinds = ["absence", "late", "early", "missed"] as const;
const titles = [
  "1.인적학적사항",
  "2.출결상황",
  "3.수상경력",
  "4.자격증및인증취득상황",
  "4.자격증취득및국가직무능력표준이수상황",
  "5.학교폭력조치상황관리",
  "6.창의적체험활동상황",
  "7.교과학습발달상황",
  "8.독서활동상황",
  "9.행동특성및종합의견",
];
const publicLine = (line: TextLine, choices: readonly string[]) => {
  let value = "",
    pieces = 0,
    previous: TextItem | null = null;
  for (const item of line.items) {
    const gap = previous ? item.x - previous.x - previous.width : Infinity;
    if (!previous || gap < -1e-6 || gap > 1e-6 || !near(item.y, previous.y)) pieces++;
    if (pieces > 6 || item.text.length > 120) return "";
    value = labelKey(value + item.text);
    if (value.length > 40 || !choices.some((choice) => choice.startsWith(value))) return "";
    previous = item;
  }
  return choices.includes(value) ? value : "";
};
const publicCell = (cell: RuledCell, choices: readonly string[]) => {
  let value = "";
  for (const line of linesForPage(cell.page, cell.items))
    for (const item of line.items) {
      if (item.text.length > 120) return "";
      value = labelKey(value + item.text);
      if (value.length > 40 || !choices.some((choice) => choice.startsWith(value))) return "";
    }
  return choices.includes(value) ? value : "";
};
const validBox = (bbox: unknown): bbox is [number, number, number, number] =>
  Array.isArray(bbox) &&
  bbox.length === 4 &&
  bbox.every(Number.isFinite) &&
  bbox[0] >= 0 &&
  bbox[1] >= 0 &&
  bbox[2] >= 0 &&
  bbox[3] >= 0 &&
  bbox[0] + bbox[2] <= 1.00000001 &&
  bbox[1] + bbox[3] <= 1.00000001;
const corrupt = (text: string) =>
  /[\uFFFD\uE000-\uF8FF\u{F0000}-\u{FFFFD}\u{100000}-\u{10FFFD}]/u.test(text);
const dateValid = (y: number, m: number, d: number) => {
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    y >= 1900 &&
    y <= 2200 &&
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
};
const excludedClub = (items: readonly TextItem[]) => {
  let prefix = "",
    depth = 0,
    groups = 0;
  for (const item of [...items].sort((a, b) => a.y - b.y || a.x - b.x))
    for (const char of item.text) {
      if (depth === 0 && char !== "(" && !/\s/u.test(char)) return false;
      if (char === "(") depth++;
      if (prefix.length >= 256) return false;
      prefix += char;
      if (char === ")") {
        depth--;
        if (/자율동아리|방과후학교스포츠클럽/u.test(normalized(prefix))) return true;
        if (++groups === 2) return false;
      }
    }
  return false;
};
const footerSlot = (
  items: readonly TextItem[],
  start: number,
  end: number,
  baseline: number,
  fragmentLimit: number,
  characterLimit: number,
  separator: string,
) => {
  if (!items.length || items.length > 80) return null;
  const sorted = [...items].sort((a, b) => a.x - b.x);
  if (
    sorted.some(
      (item, index) =>
        item.x < start - 1e-7 ||
        item.x + item.width > end + 1e-7 ||
        Math.abs(item.y - baseline) > item.height * 0.3 ||
        item.text.length > characterLimit ||
        (index > 0 && item.x < sorted[index - 1].x + sorted[index - 1].width - 1e-7),
    )
  )
    return null;
  const runs = fragments(sorted, fragmentLimit + 1);
  if (runs.length > fragmentLimit) return null;
  const value = normalized(runs.map((item) => item.text).join(separator));
  return value.length <= characterLimit ? value : null;
};

const inlineNameMatches = (cell: RuledCell, expected: string) => {
  const markers: { key: string; line: TextLine; start: number; end: number }[] = [];
  for (const line of linesForPage(cell.page, cell.items)) {
    for (let start = 0; start < line.items.length; start++) {
      let key = "";
      for (let end = start; end < Math.min(start + 3, line.items.length); end++) {
        const item = line.items[end];
        if (item.text.length > 12) break;
        key = labelKey(key + item.text);
        if (!["성명:", "성별"].some((label) => label.startsWith(key))) break;
        if (key === "성명:" || key === "성별") {
          markers.push({ key, line, start, end });
          start = end;
          break;
        }
      }
    }
  }
  const names = markers.filter((marker) => marker.key === "성명:"),
    genders = markers.filter((marker) => marker.key === "성별");
  if (names.length !== 1 || genders.length !== 1) return false;
  const name = names[0],
    gender = genders[0];
  if (name.line !== gender.line || gender.start <= name.end + 1) return false;
  const selected = name.line.items.slice(name.end + 1, gender.start);
  const left = name.line.items[name.end].x + name.line.items[name.end].width,
    right = name.line.items[gender.start].x;
  if (
    !selected.length ||
    selected.length > 16 ||
    selected.some(
      (item) => item.text.length > 80 || item.x < left - 1e-7 || item.x + item.width > right + 1e-7,
    )
  )
    return false;
  const runs = fragments(selected, 9);
  if (runs.length > 8) return false;
  const value = normalized(runs.map((item) => item.text).join(""));
  return value.length <= 80 && value === normalized(expected);
};

/** Registered, coordinate-bound NEIS extraction. No OCR or private metadata output. */
export function parseNativeRecord(
  pages: readonly NativePage[],
  context: ParseContext,
): ParseResult {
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
    identity: "unknown",
    issues: [],
    lossCodes: [],
  };
  const issue = (
    code: ExtractionIssueCode,
    severity: "blocking" | "warning" = "blocking",
    path = "document",
    sources: SourceRef[] = [],
  ) => result.issues.push({ code, severity, path, sources });
  const fail = (code: ExtractionIssueCode, path = "document") => {
    result.data.grades = [];
    result.data.attendance = [];
    result.data.activities = [];
    if (code === "IDENTITY_MISMATCH") result.identity = "mismatch";
    issue(code, "blocking", path);
    return result;
  };
  if (
    !context ||
    context.layoutVersion !== "TRACE-neis-ruled-1" ||
    !Array.isArray(pages as unknown) ||
    !pages.length ||
    pages.length > 100 ||
    typeof context.attachmentId !== "string" ||
    typeof context.sha256 !== "string" ||
    typeof context.extractorVersion !== "string" ||
    !/^[A-Za-z0-9_-]{8,80}$/u.test(context.attachmentId) ||
    !/^(?:[a-f0-9]{64}|[A-Za-z0-9_-]{43})$/u.test(context.sha256) ||
    !/^[A-Za-z0-9_.-]{1,80}$/u.test(context.extractorVersion)
  )
    return fail("UNKNOWN_LAYOUT");
  const observed = pages.map((page) => requireObservedInk(page));
  if (observed.some((ink) => ink !== undefined)) assertObservedPageSet(pages);
  const observedByPage = new Map(pages.map((page, index) => [page, observed[index]]));
  result.data.sourceVersion = context.sha256;
  result.data.courseBasis =
    context.curriculum === 2022
      ? "2022 개정 교육과정"
      : context.curriculum === 2015
        ? "2015 개정 교육과정"
        : "";
  result.data.extractionProvenance = {
    attachmentId: context.attachmentId,
    sha256: context.sha256,
    extractorVersion: context.extractorVersion,
    layoutVersion: context.layoutVersion,
    method: "pdf-text",
  };
  const expected = context.expectedIdentity;
  if (
    !expected ||
    typeof expected.name !== "string" ||
    !expected.name.trim() ||
    expected.name.length > 80 ||
    !Number.isInteger(expected.grade) ||
    expected.grade < 1 ||
    expected.grade > 3 ||
    !Number.isInteger(expected.classNumber) ||
    expected.classNumber < 1 ||
    expected.classNumber > 100 ||
    !Number.isInteger(expected.numberInClass) ||
    expected.numberInClass < 1 ||
    expected.numberInClass > 100
  )
    return fail("IDENTITY_UNKNOWN");
  if (context.curriculum !== 2015 && context.curriculum !== 2022) return fail("SCALE_AMBIGUOUS");
  const cells: RuledCell[] = [],
    lines: TextLine[] = [];
  for (const [index, page] of pages.entries()) {
    if (
      !page ||
      page.page !== index + 1 ||
      !Number.isFinite(page.width) ||
      page.width <= 0 ||
      !Number.isFinite(page.height) ||
      page.height <= 0 ||
      typeof page.hasImages !== "boolean" ||
      !Array.isArray(page.items as unknown) ||
      page.items.length > 200000 ||
      page.items.some((item) => !item || !validGeometry(item))
    )
      return fail("UNKNOWN_LAYOUT");
    if (page.items.some((item) => corrupt(item.text))) return fail("TEXT_CORRUPT");
    if (!page.items.some((item) => item.text.trim())) return fail("IMAGE_ONLY");
    const structure = page.structure;
    if (
      !structure ||
      ![structure.images, structure.rules, structure.paints, structure.hazards].every(
        (value) => Array.isArray(value) && value.length <= 200000,
      ) ||
      structure.rules.length > 4000 ||
      (structure.textPaints !== undefined &&
        (!Array.isArray(structure.textPaints as unknown) ||
          structure.textPaints.length > 200000)) ||
      [...structure.paints, ...(structure.textPaints ?? [])].some(
        (paint) =>
          !paint || !validBox(paint.bbox) || !Number.isSafeInteger(paint.order) || paint.order < 0,
      ) ||
      structure.hazards.some(
        (hazard) => !hazard || !validBox(hazard.bbox) || typeof hazard.reason !== "string",
      ) ||
      (structure.textPaints ?? []).some((paint) => typeof paint.visible !== "boolean")
    )
      return fail("UNSUPPORTED_CONTENT");
    if (
      page.images !== undefined &&
      (!Array.isArray(page.images as unknown) ||
        page.images.length !== structure.images.length ||
        page.images.some(
          (image, n) =>
            !image ||
            !structure.images[n] ||
            ["page", "x", "y", "width", "height", "kind"].some(
              (key) =>
                image[key as keyof typeof image] !== structure.images[n][key as keyof typeof image],
            ),
        ))
    )
      return fail("UNSUPPORTED_CONTENT");
    const recovered = closedCells(page.page, structure.rules, page.items);
    if (!recovered) return fail("UNKNOWN_LAYOUT");
    cells.push(...recovered);
    lines.push(...linesForPage(page.page, page.items));
  }
  const ignored = new Set<TextItem>(),
    consumed = new Set<TextItem>();
  const protectedCells = new Set<RuledCell>();
  const readCell = (cell: RuledCell) => {
    protectedCells.add(cell);
    cell.items.forEach((item) => consumed.add(item));
    return cellText(cell);
  };
  const hide = (cell: RuledCell) => cell.items.forEach((item) => ignored.add(item));
  const sources = (items: readonly TextItem[], page: number): SourceRef[] =>
    items.length ? [{ ...result.data.extractionProvenance!, page, bbox: boundingBox(items) }] : [];
  const cellSources = (row: readonly RuledCell[]) => {
    const refs: SourceRef[] = [];
    for (const page of [...new Set(row.map((cell) => cell.page))])
      refs.push(
        ...sources(
          row.filter((cell) => cell.page === page).flatMap((cell) => cell.items),
          page,
        ),
      );
    return refs;
  };
  let footerSchool = "",
    footerDate = "",
    printStamp = "";
  for (const page of pages) {
    const footerCells = cells
      .filter((cell) => cell.page === page.page && cell.y0 >= 0.92 && cell.y1 <= 0.96)
      .sort((a, b) => a.x0 - b.x0);
    if (
      footerCells.length !== 6 ||
      footerCells.some(
        (cell) => !near(cell.y0, footerCells[0].y0) || !near(cell.y1, footerCells[0].y1),
      )
    )
      return fail("UNSUPPORTED_CONTENT", "document/page-margin");
    const footerValues = footerCells.map(cellText);
    if (
      labelKey(footerValues[0]) !== "반" ||
      normalized(footerValues[1]) !== String(expected.classNumber) ||
      labelKey(footerValues[2]) !== "번호" ||
      normalized(footerValues[3]) !== String(expected.numberInClass) ||
      labelKey(footerValues[4]) !== "성명" ||
      normalized(footerValues[5]) !== normalized(expected.name)
    )
      return fail("IDENTITY_MISMATCH", "document/page-margin");
    footerCells.forEach(hide);
    const footerItems = page.items.filter(
      (item) => item.y >= 0.92 && item.y <= 0.95 && !ignored.has(item),
    );
    const edge = footerCells[0].x0;
    // This registered layout reserves three disjoint slots to the left of
    // the boxed identity row. No token can migrate across a slot boundary.
    const boundaries = [0, edge * 0.5, edge * 0.82, edge];
    if (
      !footerItems.length ||
      footerItems.some(
        (item) =>
          item.y < footerCells[0].y0 - 1e-7 || item.y + item.height > footerCells[0].y1 + 1e-7,
      )
    )
      return fail("UNSUPPORTED_CONTENT", "document/page-margin");
    const baseline = footerItems[0].y;
    const slots = boundaries
      .slice(0, 3)
      .map((start, index) =>
        footerItems.filter(
          (item) => item.x >= start - 1e-7 && item.x + item.width <= boundaries[index + 1] + 1e-7,
        ),
      );
    if (slots.flat().length !== footerItems.length)
      return fail("UNSUPPORTED_CONTENT", "document/page-margin");
    const school = footerSlot(slots[0], boundaries[0], boundaries[1], baseline, 6, 40, ""),
      date = footerSlot(slots[1], boundaries[1], boundaries[2], baseline, 6, 32, " "),
      counter = footerSlot(slots[2], boundaries[2], boundaries[3], baseline, 5, 16, "");
    if (school === null || date === null || counter === null)
      return fail("UNSUPPORTED_CONTENT", "document/page-margin");
    const dateParts = /^(\d{4})년 (\d{1,2})월 (\d{1,2})일$/u.exec(date);
    if (
      !/^[가-힣]{2,40}$/u.test(school) ||
      !dateParts ||
      !dateValid(Number(dateParts[1]), Number(dateParts[2]), Number(dateParts[3])) ||
      labelKey(counter) !== `${page.page}/${pages.length}` ||
      (footerSchool && footerSchool !== school) ||
      (footerDate && footerDate !== date)
    )
      return fail("UNSUPPORTED_CONTENT", "document/page-margin");
    footerSchool = school;
    footerDate = date;
    footerItems.forEach((item) => ignored.add(item));
    const stamps = page.items.filter((item) => item.y > 0.95 && !ignored.has(item));
    if (stamps.length !== 1) return fail("UNSUPPORTED_CONTENT", "document/page-margin");
    const stamp = normalized(stamps[0].text);
    const parts =
      /^([가-힣]{2,40})\/(\d{4})\.(\d{2})\.(\d{2}) (\d{2}):(\d{2})\/(\d{1,3})\.(\d{1,3})\.\*\*\*\.(\d{1,3})\/([가-힣]{2,10})$/u.exec(
        stamp,
      );
    if (
      !parts ||
      parts[1] !== school ||
      !dateValid(Number(parts[2]), Number(parts[3]), Number(parts[4])) ||
      Number(parts[5]) > 23 ||
      Number(parts[6]) > 59 ||
      [parts[7], parts[8], parts[9]].some((n) => Number(n) > 255) ||
      `${Number(parts[2])}년 ${Number(parts[3])}월 ${Number(parts[4])}일` !== date ||
      (printStamp && printStamp !== stamp)
    )
      return fail("UNSUPPORTED_CONTENT", "document/page-margin");
    printStamp = stamp;
    ignored.add(stamps[0]);
    if (
      page.items.some(
        (item) => !ignored.has(item) && (item.y < 0.03 || item.y + item.height >= 0.92),
      )
    )
      return fail("UNSUPPORTED_CONTENT", "document/page-margin");
  }
  const markers: Marker[] = [];
  for (const line of lines) {
    if (line.items.every((item) => ignored.has(item))) continue;
    const heading = publicLine(line, titles);
    if (heading) {
      markers.push({ page: line.page, y: line.y, n: Number(heading[0]), line });
      line.items.forEach((item) => consumed.add(item));
    } else {
      const raw = line.items[0]?.text ?? "";
      const prefix = /^[1-9]\.\s*/u.exec(raw);
      const suffix = prefix ? raw.slice(prefix[0].length) || line.items[1]?.text || "" : "";
      if (prefix && suffix.trim() && !/^\s*\d/u.test(suffix)) return fail("TABLE_UNRECOGNIZED");
    }
  }
  let last = 0;
  for (const marker of markers) {
    if (marker.n <= last) issue("SECTION_NOT_FOUND", "blocking", `sections/${marker.n}`);
    last = marker.n;
  }
  for (const n of [1, 2, 6, 7, 9])
    if (!markers.some((marker) => marker.n === n))
      issue("SECTION_NOT_FOUND", "blocking", `sections/${n}`);
  if (markers.filter((marker) => marker.n === 1).length > 1) return fail("MULTI_STUDENT");
  if (result.issues.length) return result;
  const bounds = (n: number) => {
    const index = markers.findIndex((marker) => marker.n === n);
    return { start: markers[index], end: markers[index + 1] ?? { page: pages.length + 1, y: 0 } };
  };
  const inRegion = (position: Position, n: number) => {
    const { start, end } = bounds(n);
    return !before(position, start) && before(position, end);
  };
  const regionCells = (n: number) =>
    cells.filter((cell) => cell.y1 < 0.92 && inRegion({ page: cell.page, y: cell.y0 }, n));
  const regionItems = (n: number) =>
    pages.flatMap((page) =>
      page.items
        .filter((item) => !ignored.has(item) && inRegion({ page: page.page, y: item.y }, n))
        .map((item) => ({ item, page: page.page })),
    );
  const anchor = markers.find((marker) => marker.n === 1)!;
  if (anchor.page !== 1) return fail("IDENTITY_UNKNOWN");
  const preamble = cells.filter((cell) => cell.page === 1 && cell.y1 < anchor.y);
  const enrollmentHeader = preamble.find((cell) => publicCell(cell, ["학년", "구분학년"]) !== "");
  if (!enrollmentHeader) return fail("IDENTITY_UNKNOWN");
  const enrollment = preamble
    .filter((cell) => near(cell.y0, enrollmentHeader.y0) && near(cell.y1, enrollmentHeader.y1))
    .sort((a, b) => a.x0 - b.x0);
  if (
    enrollment.length !== 5 ||
    enrollment
      .map(cellText)
      .map(labelKey)
      .map((key, index) => (index === 0 && key === "구분학년" ? "학년" : key))
      .join("|") !== "학년|학과|반|번호|담임성명"
  )
    return fail("IDENTITY_UNKNOWN");
  enrollment.forEach((cell) => readCell(cell));
  const enrollmentRows = preamble.filter(
    (cell) =>
      near(cell.x0, enrollment[0].x0) &&
      near(cell.x1, enrollment[0].x1) &&
      cell.y0 >= enrollment[0].y1 - 1e-7,
  );
  let matches = 0;
  for (const year of enrollmentRows) {
    const row = enrollment.map((column) =>
      preamble.find(
        (cell) =>
          near(cell.x0, column.x0) &&
          near(cell.x1, column.x1) &&
          near(cell.y0, year.y0) &&
          near(cell.y1, year.y1),
      ),
    );
    if (row.some((cell) => !cell)) return fail("IDENTITY_UNKNOWN");
    const grade = parseNumericCell(readCell(row[0]!), intRule(3, 1));
    const classNumber = parseNumericCell(readCell(row[2]!), intRule(100, 1));
    const number = parseNumericCell(readCell(row[3]!), intRule(100, 1));
    if ([grade, classNumber, number].some((n) => n.value === null)) return fail("IDENTITY_UNKNOWN");
    if (
      grade.value === expected.grade &&
      classNumber.value === expected.classNumber &&
      number.value === expected.numberInClass
    )
      matches++;
  }
  const identityCells = regionCells(1);
  const nameLabels = identityCells.filter((cell) => publicCell(cell, ["성명"]) === "성명");
  const infoLabels = identityCells.filter((cell) => publicCell(cell, ["학생정보"]) === "학생정보");
  if (nameLabels.length + infoLabels.length !== 1 || matches !== 1)
    return fail("IDENTITY_MISMATCH");
  if (nameLabels.length) {
    const nameLabel = nameLabels[0];
    readCell(nameLabel);
    const names = identityCells.filter(
      (cell) =>
        near(cell.x0, nameLabel.x1) && near(cell.y0, nameLabel.y0) && near(cell.y1, nameLabel.y1),
    );
    if (names.length !== 1 || normalized(readCell(names[0])) !== normalized(expected.name))
      return fail("IDENTITY_MISMATCH");
  } else {
    const label = infoLabels[0];
    const row = identityCells
      .filter((cell) => near(cell.y0, label.y0) && near(cell.y1, label.y1))
      .sort((a, b) => a.x0 - b.x0);
    if (
      row.length !== 2 ||
      row[0] !== label ||
      !near(row[1].x0, label.x1) ||
      !inlineNameMatches(row[1], expected.name)
    )
      return fail("IDENTITY_MISMATCH");
    readCell(label);
    protectedCells.add(row[1]);
    hide(row[1]);
  }
  result.identity = "matched";
  const imagePages = pages.filter((page) => page.hasImages || page.structure!.images.length);
  if (imagePages.length) {
    if (
      imagePages.length !== 1 ||
      imagePages[0] !== pages[0] ||
      !pages[0].hasImages ||
      pages[0].structure!.images.length !== 1
    )
      return fail("UNSUPPORTED_CONTENT");
    const image = pages[0].structure!.images[0];
    const gridBottom = Math.max(...enrollmentRows.map((cell) => cell.y1));
    if (
      !image ||
      image.page !== 1 ||
      image.kind !== "image" ||
      !validBox([image.x, image.y, image.width, image.height]) ||
      image.width <= 0 ||
      image.height <= 0 ||
      image.y < 0.03 ||
      image.y + image.height > anchor.y ||
      image.y >= gridBottom ||
      image.y + image.height <= enrollment[0].y0 ||
      pages[0].items.some((item) =>
        intersects(
          [image.x, image.y, image.width, image.height],
          [item.x, item.y, item.width, item.height],
        ),
      )
    )
      return fail("UNSUPPORTED_CONTENT");
  }
  const protectedRows = (row: RuledCell[]) => row.forEach((cell) => readCell(cell));
  const rowAt = (
    pool: readonly RuledCell[],
    columns: readonly RuledCell[],
    body: RuledCell,
    merged: readonly number[] = [],
  ) =>
    columns.map((column, index) => {
      const candidates = pool.filter(
        (cell) =>
          near(cell.x0, column.x0) &&
          near(cell.x1, column.x1) &&
          (merged.includes(index)
            ? cell.y0 <= body.y0 + 1e-7 && cell.y1 >= body.y1 - 1e-7
            : near(cell.y0, body.y0) && near(cell.y1, body.y1)),
      );
      return candidates.length === 1 ? candidates[0] : null;
    });
  const excluded = () => {
    if (!result.lossCodes.includes("EXCLUDED_SECTION")) result.lossCodes.push("EXCLUDED_SECTION");
  };
  excluded();
  let serial = 0;
  const activity = (
    kind: ReviewActivity["kind"],
    grade: number,
    text: string,
    row: RuledCell[],
    extra: Partial<ReviewActivity> = {},
  ) => {
    if (grade < 1 || grade > 3 || !text.trim() || text.length > 20000) {
      issue("AMBIGUOUS_ROW");
      return null;
    }
    protectedRows(row);
    const refs = cellSources(row);
    const value: ReviewActivity = {
      id: `native_activity_${++serial}`,
      kind,
      grade,
      semester: null,
      area: "",
      subject: "",
      subjectGroup: "",
      credits: null,
      text: text.replace(/\r\n?/gu, "\n").trim(),
      sourcePage: refs.map((ref) => ref.page).join(", "),
      sourceRef: refs,
      ...extra,
    };
    result.data.activities.push(value);
    return value;
  };
  // Domain extraction below reads only cells admitted by registered headers.
  function extractAttendance() {
    const attendancePool = regionCells(2);
    const attendanceHeaders = attendancePool.filter(
      (cell) => publicCell(cell, ["학년"]) === "학년",
    );
    for (const header of attendanceHeaders) {
      const top = attendancePool
        .filter((cell) => cell.page === header.page && near(cell.y0, header.y0))
        .sort((a, b) => a.x0 - b.x0);
      if (
        top.length !== 7 ||
        top.map(cellText).map(labelKey).join("|") !==
          "학년|수업일수|결석일수|지각|조퇴|결과|특기사항"
      ) {
        issue("TABLE_UNRECOGNIZED");
        continue;
      }
      const sub = attendancePool
        .filter(
          (cell) =>
            cell.page === header.page &&
            near(cell.y1, header.y1) &&
            cell.y0 > header.y0 + 1e-7 &&
            cell.x0 >= top[2].x0 - 1e-7 &&
            cell.x1 <= top[6].x0 + 1e-7,
        )
        .sort((a, b) => a.x0 - b.x0);
      if (
        sub.length !== 12 ||
        sub.some(
          (cell, i) =>
            labelKey(cellText(cell)) !== ["질병", "미인정", "기타"][i % 3] ||
            !near(cell.y0, top[2].y1) ||
            !near(cell.x0, i % 3 === 0 ? top[2 + Math.floor(i / 3)].x0 : sub[i - 1].x1),
        ) ||
        !near(sub[11].x1, top[6].x0)
      ) {
        issue("TABLE_UNRECOGNIZED");
        continue;
      }
      const columns = [...top.slice(0, 2), ...sub, top[6]];
      protectedRows(top.slice(0, 6));
      protectedRows(columns.slice(0, 14));
      hide(top[6]);
      for (const year of attendancePool.filter(
        (cell) =>
          cell.page === header.page &&
          near(cell.x0, header.x0) &&
          near(cell.x1, header.x1) &&
          cell.y0 >= header.y1 - 1e-7,
      )) {
        const matched = rowAt(
          attendancePool.filter((cell) => cell.page === header.page),
          columns,
          year,
        );
        if (matched.some((cell) => !cell)) {
          issue("AMBIGUOUS_ROW");
          continue;
        }
        const row = matched as RuledCell[];
        hide(row[14]);
        const raw = row.slice(0, 14).map(readCell),
          grade = parseNumericCell(raw[0], intRule(3, 1));
        const nums = raw
          .slice(1)
          .map((value) =>
            value === "."
              ? { value: null, state: "missing" as ValueState }
              : parseNumericCell(value, intRule(400)),
          );
        if (
          grade.value === null ||
          raw.some((value) => value.length > 100) ||
          nums.some((n) => n.state === "invalid")
        ) {
          issue("NUMERIC_INVALID");
          continue;
        }
        const byReason = Object.fromEntries(
          kinds.map((kind, k) => [
            kind,
            Object.fromEntries(reasons.map((reason, r) => [reason, nums[1 + k * 3 + r].value])),
          ]),
        ) as NonNullable<AttendanceRow["byReason"]>;
        const sum = (kind: (typeof kinds)[number]) =>
          Object.values(byReason[kind]).every((n) => n !== null)
            ? Object.values(byReason[kind]).reduce<number>((total, n) => total + n!, 0)
            : null;
        const refs = cellSources(row.slice(0, 14));
        if (kinds.some((kind) => (sum(kind) ?? 0) > 400)) {
          issue("NUMERIC_INVALID");
          continue;
        }
        if (nums.some((n) => n.value === null))
          issue("ATTENDANCE_INCOMPLETE", "warning", `attendance/${grade.value}`, refs);
        if (nums[0].value !== null && sum("absence") !== null && sum("absence")! > nums[0].value) {
          issue("INCONSISTENT_TOTAL");
          continue;
        }
        if (result.data.attendance.some((r) => r.grade === grade.value)) {
          issue("AMBIGUOUS_ROW");
          continue;
        }
        result.data.attendance.push({
          grade: grade.value,
          schoolDays: nums[0].value,
          ...byReason.absence,
          late: sum("late"),
          early: sum("early"),
          missed: sum("missed"),
          note: "",
          byReason,
          sourceRef: refs,
          rawValues: {
            schoolDays: raw[1],
            illness: raw[2],
            unexcused: raw[3],
            other: raw[4],
            ...(raw.slice(5, 8).includes(".") ? { late: "." } : {}),
            ...(raw.slice(8, 11).includes(".") ? { early: "." } : {}),
            ...(raw.slice(11, 14).includes(".") ? { missed: "." } : {}),
          },
          valueStates: {
            schoolDays: nums[0].state,
            illness: nums[1].state,
            unexcused: nums[2].state,
            other: nums[3].state,
            late: sum("late") === null ? "missing" : "value",
            early: sum("early") === null ? "missing" : "value",
            missed: sum("missed") === null ? "missing" : "value",
          },
        });
      }
    }
  }
  extractAttendance();
  const volunteer = lines.find((line) => inRegion(line, 6) && publicLine(line, ["봉사활동실적"]));
  function extractCreative() {
    const creativePool = regionCells(6);
    for (const header of creativePool.filter((cell) => publicCell(cell, ["학년"]) === "학년")) {
      let columns = creativePool
        .filter(
          (cell) =>
            cell.page === header.page && near(cell.y0, header.y0) && near(cell.y1, header.y1),
        )
        .sort((a, b) => a.x0 - b.x0);
      const keys = (row: readonly RuledCell[]) =>
        row.map((cell) => publicCell(cell, ["학년", "영역", "시간", "특기사항"])).join("|");
      if (keys(columns) !== "학년|영역|시간|특기사항") {
        const parents = creativePool.filter(
          (cell) =>
            cell.page === header.page &&
            near(cell.y0, header.y0) &&
            cell.y1 < header.y1 - 1e-7 &&
            near(cell.x0, header.x1) &&
            publicCell(cell, ["창의적체험활동상황"]) === "창의적체험활동상황",
        );
        if (columns.length !== 1 || columns[0] !== header || parents.length !== 1) {
          issue("TABLE_UNRECOGNIZED");
          continue;
        }
        const parent = parents[0];
        const leaves = creativePool
          .filter(
            (cell) =>
              cell.page === header.page &&
              near(cell.y0, parent.y1) &&
              near(cell.y1, header.y1) &&
              cell.x0 >= parent.x0 - 1e-7 &&
              cell.x1 <= parent.x1 + 1e-7,
          )
          .sort((a, b) => a.x0 - b.x0);
        if (
          keys(leaves) !== "영역|시간|특기사항" ||
          !near(leaves[0].x0, parent.x0) ||
          !near(leaves[2].x1, parent.x1) ||
          leaves.some((cell, index) => index > 0 && !near(cell.x0, leaves[index - 1].x1))
        ) {
          issue("TABLE_UNRECOGNIZED");
          continue;
        }
        readCell(parent);
        columns = [header, ...leaves];
      }
      protectedRows(columns);
      for (const areaCell of creativePool.filter(
        (cell) =>
          cell.page === header.page &&
          near(cell.x0, columns[1].x0) &&
          near(cell.x1, columns[1].x1) &&
          cell.y0 >= header.y1 - 1e-7 &&
          (!volunteer || before({ page: cell.page, y: cell.y0 }, volunteer)),
      )) {
        const matched = rowAt(
          creativePool.filter((cell) => cell.page === header.page),
          columns,
          areaCell,
          [0],
        );
        if (matched.some((cell) => !cell)) {
          issue("AMBIGUOUS_ROW");
          continue;
        }
        const row = matched as RuledCell[],
          rawArea = readCell(row[1]),
          area = labelKey(rawArea);
        if (!["자율활동", "자율자치활동", "동아리활동", "진로활동"].includes(area)) {
          issue("TABLE_UNRECOGNIZED");
          continue;
        }
        if (area === "동아리활동" && excludedClub(row[3].items)) {
          row.slice(0, 3).forEach((cell) => readCell(cell));
          hide(row[3]);
          excluded();
          continue;
        }
        const grade = parseNumericCell(readCell(row[0]), intRule(3, 1)),
          rawHours = readCell(row[2]),
          hours = parseNumericCell(rawHours, decimalRule(2000));
        if (grade.value === null || rawHours.length > 100 || hours.state === "invalid") {
          issue("NUMERIC_INVALID");
          continue;
        }
        if (hours.state === "missing") issue("MISSING_VALUE", "warning");
        activity("creative", grade.value, readCell(row[3]), row, {
          area: area === "자율자치활동" ? "자율·자치활동" : normalized(rawArea),
          originalArea: rawArea,
          hours: hours.value,
          rawValues: { hours: rawHours },
          valueStates: { hours: hours.state },
        });
      }
    }
  }
  extractCreative();
  const gradePool = regionCells(7);
  const gradeLines = lines.filter(
    (line) => inRegion(line, 7) && !line.items.every((item) => ignored.has(item)),
  );
  const years = gradeLines.flatMap((line) => {
    const key = publicLine(line, ["[1학년]", "[2학년]", "[3학년]"]);
    if (!key) return [];
    line.items.forEach((item) => consumed.add(item));
    return [{ page: line.page, y: line.y, grade: Number(key[1]), items: line.items }];
  });
  const usedYears = new Set<(typeof years)[number]>();
  const yearAt = (position: Position) => {
    const selected = [...years].reverse().find((marker) => before(marker, position));
    if (selected) usedYears.add(selected);
    return selected?.grade ?? 0;
  };
  const captions = gradeLines.flatMap((line) => {
    const key = publicLine(line, [
      "<체육예술>",
      "<체육예술/과학탐구실험>",
      "<진로선택과목>",
      "<교양>",
      "<교양교과>",
    ]);
    if (!key) return [];
    line.items.forEach((item) => consumed.add(item));
    return [
      {
        page: line.page,
        y: line.y,
        items: line.items,
        kind: key.includes("교양")
          ? ("liberal" as const)
          : key.includes("진로")
            ? ("career" as const)
            : ("sports" as const),
      },
    ];
  });
  const subjectHeaders = gradePool.filter(
    (cell) => publicCell(cell, ["과목/세부능력및특기사항", "과목세부능력및특기사항"]) !== "",
  );
  const individualHeaders = gradeLines.filter((line) =>
    publicLine(line, ["개인별세부능력및특기사항"]),
  );
  const gradeHeaders = gradePool
    .filter((cell) => publicCell(cell, ["학기"]) === "학기")
    .sort((a, b) => a.page - b.page || a.y0 - b.y0);
  const gradeKindAt = (position: Position) => {
    const caption = [...captions].reverse().find((entry) => before(entry, position));
    // A forward explicit year resets a prior optional-table caption.
    const latestYear = [...years].reverse().find((entry) => before(entry, position));
    return caption && (!latestYear || before(latestYear, caption)) ? caption.kind : "main";
  };
  const tableEvents: Position[] = [
    ...years,
    ...captions,
    ...subjectHeaders.map((cell) => ({ page: cell.page, y: cell.y0 })),
    ...individualHeaders,
    ...gradeHeaders.map((cell) => ({ page: cell.page, y: cell.y0 })),
  ];
  // Table kind is parser-local evidence, never an added GradeRow/DTO field.
  const gradeKinds = new WeakMap<GradeRow, ReturnType<typeof gradeKindAt>>();
  function extractGrades() {
    type GradeGroup = {
      grade: number;
      kind: ReturnType<typeof gradeKindAt>;
      schema: string;
      scopeStart: number;
      issuesStart: number;
      rows: number;
      emptyPart: boolean;
      hasTotal: boolean;
      end: Position;
    };
    let pending: GradeGroup | null = null;
    const unresolved = new Set<string>();
    const groupKey = (grade: number, kind: GradeGroup["kind"]) => `${grade}/${kind}`;
    const finish = () => {
      if (!pending) return;
      const failed = result.issues
        .slice(pending.issuesStart)
        .some((entry) => entry.severity === "blocking");
      if (!pending.hasTotal || failed) unresolved.add(groupKey(pending.grade, pending.kind));
      if (failed) result.data.grades.splice(pending.scopeStart);
      pending = null;
    };
    const continuation = (
      group: GradeGroup,
      position: Position,
      grade: number,
      kind: GradeGroup["kind"],
    ) => {
      if (group.hasTotal || group.grade !== grade || group.kind !== kind) return false;
      const between = (event: Position) => !before(event, group.end) && before(event, position);
      if (
        subjectHeaders.some((cell) => between({ page: cell.page, y: cell.y0 })) ||
        individualHeaders.some(between)
      )
        return false;
      const repeatedYears = years.filter(between),
        repeatedCaptions = captions.filter(between);
      if (
        repeatedYears.some((marker) => marker.grade !== grade) ||
        repeatedCaptions.some((marker) => marker.kind !== kind)
      )
        return false;
      const repeatedItems = new Set(
        [...repeatedYears, ...repeatedCaptions].flatMap((marker) => marker.items),
      );
      return !regionItems(7).some(
        ({ item, page }) => between({ page, y: item.y }) && !repeatedItems.has(item),
      );
    };
    const emptyLiberalTable = (
      header: RuledCell,
      columns: RuledCell[],
      totals: RuledCell[],
      end: Position,
    ) => {
      if (
        totals.length !== 1 ||
        columns.length !== 6 ||
        columns.some((column, index) => index > 0 && !near(columns[index - 1].x1, column.x0))
      )
        return null;
      const label = totals[0];
      if (
        label.page !== header.page ||
        label.y0 <= header.y1 + 1e-7 ||
        !near(label.x0, columns[0].x0) ||
        !near(label.x1, columns[2].x1) ||
        before(end, { page: label.page, y: label.y1 })
      )
        return null;
      const exact = (column: RuledCell, top: number, bottom: number) =>
        gradePool.filter(
          (cell) =>
            cell.page === header.page &&
            near(cell.x0, column.x0) &&
            near(cell.x1, column.x1) &&
            near(cell.y0, top) &&
            near(cell.y1, bottom),
        );
      const body = columns.map((column) => exact(column, header.y1, label.y0));
      const summary = columns.slice(3).map((column) => exact(column, label.y0, label.y1));
      if ([...body, ...summary].some((matches) => matches.length !== 1)) return null;
      const blank = [...body, ...summary].map((matches) => matches[0]);
      const total = parseNumericCell(cellText(summary[0][0]), intRule(6000));
      if (
        total.state !== "missing" ||
        total.value !== null ||
        blank.some((cell) => cell.items.length !== 0) ||
        regionItems(7).some(
          ({ item, page }) =>
            !before({ page, y: item.y }, { page: header.page, y: header.y1 }) &&
            before({ page, y: item.y }, end) &&
            !label.items.includes(item),
        )
      )
        return null;
      const sourcePage = pages.find((page) => page.page === header.page)!;
      const structure = sourcePage.structure!;
      const pageInk = observedByPage.get(sourcePage);
      // The adjacent closed columns must cover the entire blank body and summary spans.
      const boxes = [
        [columns[0].x0, header.y1, columns[5].x1 - columns[0].x0, label.y0 - header.y1],
        [columns[3].x0, label.y0, columns[5].x1 - columns[3].x0, label.y1 - label.y0],
      ];
      // Empty means no drawn evidence, even when no extraction item was recovered.
      if (
        pageInk
          ? pageInk.hasUnsupportedBlankPaint(boxes) ||
            structure.hazards.some(
              (row) =>
                boxes.some((box) => intersects(box, row.bbox)) &&
                pageInk.hasUnsupportedSourceHazard(row),
            ) ||
            (structure.textPaints ?? []).some(
              (row) => !row.visible && boxes.some((box) => intersects(box, row.bbox)),
            )
          : [
              ...structure.paints,
              ...structure.hazards,
              ...(structure.textPaints ?? []).filter((text) => !pageInk || !text.visible),
            ].some((evidence) => boxes.some((box) => intersects(box, evidence.bbox))) ||
            structure.images.some((image) =>
              boxes.some((box) => intersects(box, [image.x, image.y, image.width, image.height])),
            )
      )
        return null;
      return {
        kind: "explicit-empty" as const,
        totalState: total.state,
        totalValue: total.value,
        cells: [label, ...blank],
      };
    };
    for (const header of gradeHeaders) {
      const position = { page: header.page, y: header.y0 };
      const kind = gradeKindAt(position);
      const grade = yearAt(position);
      const columns = gradePool
        .filter(
          (cell) =>
            cell.page === header.page && near(cell.y0, header.y0) && near(cell.y1, header.y1),
        )
        .sort((a, b) => a.x0 - b.x0);
      const keys = columns.map(cellText).map(labelKey);
      const ends = tableEvents
        .filter((event) => before(position, event))
        .sort((a, b) => a.page - b.page || a.y - b.y);
      const end = ends[0] ?? bounds(7).end;
      const joins = pending && continuation(pending, position, grade, kind);
      if (!joins) finish();
      if (!pending) {
        pending = {
          grade,
          kind,
          schema: keys.join("|"),
          scopeStart: result.data.grades.length,
          issuesStart: result.issues.length,
          rows: 0,
          emptyPart: false,
          hasTotal: false,
          end,
        };
      } else if (pending.schema !== keys.join("|")) {
        // A changed schema/unit cannot detach itself from the attempted continuation.
        issue("TABLE_UNRECOGNIZED");
      }
      const group = pending;
      group.end = end;
      const prefix = ["학기", "교과", "과목"];
      const main2015 = [
        ...prefix,
        "단위수",
        "원점수/과목평균(표준편차)",
        "성취도(수강자수)",
        "석차등급",
        "비고",
      ];
      const main2022 = [
        ...prefix,
        "학점",
        "원점수/과목평균",
        "성취도",
        "성취도별분포비율",
        "석차등급",
        "수강자수",
        "비고",
      ];
      const simple = [...prefix, "학점", "성취도", "비고"];
      const career = [
        ...prefix,
        "단위수",
        "원점수/과목평균",
        "성취도(수강자수)",
        "성취도별분포비율",
        "비고",
      ];
      const expectedKeys =
        kind === "main"
          ? context.curriculum === 2022
            ? main2022
            : main2015
          : kind === "career"
            ? career
            : simple;
      const canonical = keys.map((key, i) => {
        if (i === 3 && ["학점수", "학점", "단위수"].includes(key)) return expectedKeys[3];
        if (kind === "liberal" && context.curriculum === 2022 && i === 4 && key === "이수여부")
          return "성취도";
        return key;
      });
      if (
        canonical.join("|") !== expectedKeys.join("|") ||
        (kind === "liberal" && context.curriculum !== 2022) ||
        (kind === "career" && context.curriculum !== 2015)
      ) {
        issue("TABLE_UNRECOGNIZED");
        continue;
      }
      protectedRows(columns);
      const totals = gradePool.filter(
        (cell) =>
          cell.page === header.page &&
          cell.y0 >= header.y1 - 1e-7 &&
          before({ page: cell.page, y: cell.y0 }, end) &&
          publicCell(cell, ["이수학점합계"]) === "이수학점합계",
      );
      const empty =
        context.curriculum === 2022 &&
        kind === "liberal" &&
        grade >= 1 &&
        grade <= 3 &&
        ["학점", "학점수"].includes(keys[3]) &&
        !joins &&
        !unresolved.has(groupKey(grade, kind))
          ? emptyLiberalTable(header, columns, totals, end)
          : null;
      if (
        empty &&
        !result.issues.slice(group.issuesStart).some((entry) => entry.severity === "blocking")
      ) {
        // A verified missing total closes only this empty table; it never contributes zero credits.
        group.hasTotal = true;
        empty.cells.forEach((cell) => readCell(cell));
        continue;
      }
      const scopeRows: RuledSelection[][] = [];
      for (const subjectCell of gradePool.filter(
        (cell) =>
          cell.page === header.page &&
          near(cell.x0, columns[2].x0) &&
          near(cell.x1, columns[2].x1) &&
          cell.y0 >= header.y1 - 1e-7 &&
          before({ page: cell.page, y: cell.y0 }, end),
      )) {
        const matched = rowAt(
          gradePool.filter((cell) => cell.page === header.page),
          columns,
          subjectCell,
          [0],
        );
        if (matched.some((cell) => !cell)) {
          issue("AMBIGUOUS_ROW");
          continue;
        }
        const row = matched as RuledCell[];
        const remarkColumn = row.length - 1;
        const selections =
          linesForPage(subjectCell.page, subjectCell.items).length > 1 ||
          linesForPage(row[remarkColumn].page, row[remarkColumn].items).length > 1
            ? logicalCourseRows(
                row,
                kind === "career" || (kind === "main" && context.curriculum === 2022) ? 6 : -1,
                kind === "main" || kind === "career" ? [3, 5] : [3, 4],
                remarkColumn,
              )
            : [row.map((owner) => ({ owner, items: owner.items }))];
        if (!selections) {
          issue("AMBIGUOUS_ROW");
          continue;
        }
        scopeRows.push(...selections);
      }
      group.rows += scopeRows.length;
      group.emptyPart ||= scopeRows.length === 0;
      for (const selection of scopeRows) {
        const raw = selection.map(({ owner, items }) => {
            protectedCells.add(owner);
            items.forEach((item) => consumed.add(item));
            return ruledText(owner.page, items);
          }),
          subject = normalized(raw[2]),
          group = normalized(raw[1]);
        const semester = parseNumericCell(raw[0], intRule(2, 1)),
          credits = parseNumericCell(raw[3], decimalRule(30));
        const refs = sources(
            selection.flatMap(({ items }) => items),
            header.page,
          ),
          path = `grades/${result.data.grades.length}`;
        const remark = labelKey(raw.at(-1)!);
        let unresolvedRemark: string | undefined;
        if (!["", "복학", "미이수"].includes(remark)) {
          const { owner, items } = selection[selection.length - 1];
          const lines = linesForPage(owner.page, items);
          const transcription = lines
            .map((line) => line.items.map((item) => item.text).join(""))
            .join("\n");
          if (
            lines.length < 1 ||
            lines.length > 2 ||
            lines.some((line) => line.items.length !== 1) ||
            items.some(
              (item) =>
                item.x < owner.x0 ||
                item.y < owner.y0 ||
                item.x + item.width > owner.x1 ||
                item.y + item.height > owner.y1 ||
                item.text !== item.text.normalize("NFC") ||
                !/\S/u.test(item.text),
            ) ||
            transcription.length > 100 ||
            /[\u0000-\u0009\u000b-\u001f\ud800-\udfff]/u.test(transcription) ||
            /복학|미이수|재이수/u.test(transcription.replace(/\s+/gu, ""))
          ) {
            issue("TABLE_UNRECOGNIZED");
            continue;
          }
          unresolvedRemark = transcription;
        }
        if (remark === "미이수" && /^[･·]$/u.test(raw[3])) {
          if (!result.lossCodes.includes("MIISU_CREDITS_MISSING"))
            result.lossCodes.push("MIISU_CREDITS_MISSING");
          issue("MISSING_VALUE", "warning", path, refs);
          continue;
        }
        if (
          !subject ||
          !group ||
          subject.length > 120 ||
          group.length > 120 ||
          grade < 1 ||
          semester.value === null ||
          credits.value === null ||
          raw.slice(3).some((value) => value.length > 100)
        ) {
          issue("NUMERIC_INVALID");
          continue;
        }
        const hasScore = kind === "main" || kind === "career";
        const rawScoreCell = hasScore ? raw[4] : "";
        const score = /^(\d+)\s*\/\s*(\d+(?:\.\d+)?)(?:\s*\((\d+(?:\.\d+)?)\))?$/u.exec(
          rawScoreCell,
        );
        if (rawScoreCell && !score) {
          issue("NUMERIC_INVALID");
          continue;
        }
        const achievementRaw = raw[hasScore ? 5 : 4];
        const achievement = /^([A-E]|P)(?:\s*\((\d+)\))?$/u.exec(achievementRaw);
        const rankRaw = kind === "main" ? raw[context.curriculum === 2022 ? 7 : 6] : "";
        const enrollmentRaw =
          kind === "main" && context.curriculum === 2022 ? raw[8] : (achievement?.[2] ?? "");
        const distributionRaw =
          kind === "career" || (kind === "main" && context.curriculum === 2022)
            ? normalized(raw[6])
            : "";
        const scale = resolveRowScale({
          curriculum: context.curriculum,
          table: kind,
          subject,
          subjectGroup: group,
          remarkCodes: remark === "복학" ? ["RETURNED"] : [],
          hasStdDev: !!score?.[3],
          rankToken: rankRaw,
        });
        if (!scale.scale || scale.state === "blocked" || !achievement) {
          issue("SCALE_CONFLICT");
          continue;
        }
        const liberal =
          group === "교양" &&
          achievement[1] === "P" &&
          rankRaw === "P" &&
          !rawScoreCell &&
          !enrollmentRaw;
        const rawScore =
          hasScore && !liberal ? parseNumericCell(score?.[1] ?? "", intRule(100)) : absent;
        const mean =
          hasScore && !liberal ? parseNumericCell(score?.[2] ?? "", decimalRule(100)) : absent;
        const std =
          hasScore &&
          !liberal &&
          ((context.curriculum === 2015 && kind === "main") || remark === "복학")
            ? parseNumericCell(score?.[3] ?? "", decimalRule(100))
            : absent;
        const enrollment =
          hasScore && !liberal ? parseNumericCell(enrollmentRaw, intRule(10000, 1)) : absent;
        const rank =
          scale.scale === "achievement"
            ? absent
            : parseNumericCell(rankRaw, {
                ...intRule(scale.scale === "rank5" ? 5 : 9, 1),
                dotMeansNotCalculated: true,
              });
        if (
          [rawScore, mean, std, enrollment, rank].some((n) => n.state === "invalid") ||
          (scale.scale !== "achievement" &&
            (rawScore.value === null ||
              mean.value === null ||
              enrollment.value === null ||
              (context.curriculum === 2015 && std.value === null)))
        ) {
          issue("NUMERIC_INVALID");
          continue;
        }
        if (
          kind === "liberal" || group === "교양"
            ? achievement[1] !== "P"
            : scale.scale === "achievement" && !/^[ABC]$/u.test(achievement[1])
        ) {
          issue("SCALE_CONFLICT");
          continue;
        }
        let distribution: GradeRow["achievementDistribution"];
        if (distributionRaw) {
          const entries = [...distributionRaw.matchAll(/([A-E])\s*\((\d+(?:\.\d+)?)\)/gu)],
            required = kind === "career" ? ["A", "B", "C"] : ["A", "B", "C", "D", "E"];
          if (
            distributionRaw.replace(/([A-E])\s*\((\d+(?:\.\d+)?)\)/gu, "").trim() ||
            entries.length !== required.length ||
            entries.some(
              (entry, i) =>
                entry[1] !== required[i] ||
                parseNumericCell(entry[2], decimalRule(100)).value === null,
            )
          ) {
            issue("NUMERIC_INVALID");
            continue;
          }
          if (Math.abs(entries.reduce((sum, entry) => sum + Number(entry[2]), 0) - 100) > 0.3) {
            issue("INCONSISTENT_TOTAL");
            continue;
          }
          distribution = Object.fromEntries(entries.map((entry) => [entry[1], Number(entry[2])]));
        } else if (kind === "career" || (kind === "main" && context.curriculum === 2022)) {
          issue("MISSING_VALUE");
          continue;
        }
        if (
          result.data.grades.some(
            (r) => r.grade === grade && r.semester === semester.value && r.subject === subject,
          )
        ) {
          issue("AMBIGUOUS_ROW");
          continue;
        }
        const row: GradeRow = {
          id: `native_grade_${++serial}`,
          grade,
          semester: semester.value,
          subject,
          subjectGroup: group,
          credits: credits.value,
          scale: scale.scale,
          rank: rank.value,
          achievement: achievement[1],
          rawScore: rawScore.value,
          subjectMean: mean.value,
          stdDev: std.value,
          enrollmentCount: enrollment.value,
          major: false,
          recommended: false,
          core: false,
          creditUnit: keys[3] === "단위수" ? "unit" : "credit",
          sourcePage: String(header.page),
          sourceRef: refs,
          ...(distribution ? { achievementDistribution: distribution } : {}),
          ...(unresolvedRemark !== undefined ? { remarkState: "unresolved" as const } : {}),
          rawValues: {
            ...(unresolvedRemark !== undefined ? { remark: unresolvedRemark } : {}),
            credits: raw[3],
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
            subjectMean: mean.state,
            stdDev: std.state,
            enrollmentCount: enrollment.state,
            achievementDistribution: distributionRaw ? "value" : "not-applicable",
          },
        };
        if (unresolvedRemark !== undefined)
          issue("REMARK_UNRESOLVED", "warning", `grades/${row.id}/remark`, refs);
        gradeKinds.set(row, kind);
        result.data.grades.push(row);
        if (scale.warning) issue("ROW_SCALE_EXCEPTION", "warning", path, refs);
      }
      if (totals.length) {
        group.hasTotal = true;
        const label = totals[0];
        // Include competing/nested cells and different heights instead of partially matching a row.
        const rowCells = gradePool.filter(
          (cell) =>
            cell.page === label.page && cell.y0 < label.y1 - 1e-7 && cell.y1 > label.y0 + 1e-7,
        );
        const layouts: (readonly [number, number])[][] = [
          [[0, 3], ...columns.slice(3).map((_, index) => [index + 3, index + 4] as const)],
        ];
        if (context.curriculum === 2022 && kind === "main" && columns.length === 10)
          layouts.push([
            [0, 3],
            [3, 4],
            [4, 8],
            [8, 9],
            [9, 10],
          ]);
        const summaries = layouts.flatMap((spans) => {
          if (rowCells.length !== spans.length) return [];
          const matches = spans.map(([start, end]) =>
            rowCells.filter(
              (cell) =>
                near(cell.x0, columns[start].x0) &&
                near(cell.x1, columns[end - 1].x1) &&
                near(cell.y0, label.y0) &&
                near(cell.y1, label.y1),
            ),
          );
          if (matches.some((cells) => cells.length !== 1)) return [];
          const cells = matches.map((match) => match[0]);
          return cells[0] === label && new Set(cells).size === rowCells.length ? [cells] : [];
        });
        // Protect even blank cells before deciding whether this summary is admissible.
        rowCells.forEach((cell) => protectedCells.add(cell));
        if (
          totals.length !== 1 ||
          !["main", "sports", "liberal"].includes(kind) ||
          context.curriculum !== 2022 ||
          !["학점", "학점수"].includes(keys[3]) ||
          unresolved.has(groupKey(grade, kind)) ||
          columns.some((column, index) => index > 0 && !near(columns[index - 1].x1, column.x0)) ||
          summaries.length !== 1 ||
          scopeRows.some((row) => row[2].owner.y1 > label.y0 + 1e-7)
        ) {
          issue("TABLE_UNRECOGNIZED");
        } else {
          const summary = summaries[0];
          const total = parseNumericCell(cellText(summary[1]), intRule(6000));
          const courses = result.data.grades.slice(group.scopeStart);
          const blankBoxes = summary.slice(2).map(cellBox);
          const sourcePage = pages.find((page) => page.page === label.page)!;
          const structure = sourcePage.structure!;
          const pageInk = observedByPage.get(sourcePage);
          // A visible number elsewhere cannot exempt drawing inside a registered blank cell.
          const markedBlank = pageInk
            ? pageInk.hasUnsupportedBlankPaint(blankBoxes) ||
              structure.hazards.some(
                (row) =>
                  blankBoxes.some((box) => intersects(box, row.bbox)) &&
                  pageInk.hasUnsupportedSourceHazard(row),
              ) ||
              (structure.textPaints ?? []).some(
                (row) => !row.visible && blankBoxes.some((box) => intersects(box, row.bbox)),
              )
            : [
                ...structure.paints,
                ...structure.hazards,
                ...(structure.textPaints ?? []).filter((text) => !pageInk || !text.visible),
              ].some((evidence) => blankBoxes.some((box) => intersects(box, evidence.bbox))) ||
              structure.images.some((image) =>
                blankBoxes.some((box) =>
                  intersects(box, [image.x, image.y, image.width, image.height]),
                ),
              );
          if (
            !courses.length ||
            courses.length !== group.rows ||
            group.emptyPart ||
            summary.slice(2).some((cell) => cell.items.length !== 0) ||
            markedBlank ||
            courses.some(
              (row) => parseNumericCell(row.rawValues!.credits!, intRule(30)).value !== row.credits,
            ) ||
            total.value === null
          ) {
            issue("NUMERIC_INVALID");
          } else if (courses.reduce((sum, row) => sum + row.credits!, 0) !== total.value) {
            issue("INCONSISTENT_TOTAL");
          } else if (
            !result.issues.slice(group.issuesStart).some((entry) => entry.severity === "blocking")
          ) {
            summary.forEach((cell) => readCell(cell));
          }
        }
      }
      if (
        regionItems(7).some(
          ({ item, page }) =>
            !before({ page, y: item.y }, { page: header.page, y: header.y1 }) &&
            before({ page, y: item.y }, end) &&
            !consumed.has(item),
        )
      )
        issue("TABLE_UNRECOGNIZED");
    }
    finish();
  }
  extractGrades();
  function extractNarratives() {
    let narrative: ReviewActivity | null = null;
    const narrativeItems = new Map<ReviewActivity, Map<number, TextItem[]>>();
    const append = (row: ReviewActivity, page: number, items: TextItem[], text: string) => {
      row.text += `\n${text.trim()}`;
      const byPage = narrativeItems.get(row)!;
      byPage.set(page, [...(byPage.get(page) ?? []), ...items]);
      row.sourceRef = [...byPage].flatMap(([n, values]) => sources(values, n));
      row.sourcePage = row.sourceRef.map((ref) => ref.page).join(", ");
    };
    for (const header of subjectHeaders.sort((a, b) => a.page - b.page || a.y0 - b.y0)) {
      readCell(header);
      const following = gradePool.filter(
        (cell) =>
          cell.page === header.page &&
          near(cell.x0, header.x0) &&
          near(cell.x1, header.x1) &&
          near(cell.y0, header.y1),
      );
      if (following.length !== 1) {
        issue("TABLE_UNRECOGNIZED");
        narrative = null;
        continue;
      }
      const body = following[0];
      protectedCells.add(body);
      const grade = yearAt({ page: header.page, y: header.y0 });
      let pending: { items: TextItem[]; extra: Partial<ReviewActivity> } | null = null;
      for (const line of linesForPage(body.page, body.items)) {
        line.items.forEach((item) => consumed.add(item));
        const raw = fragments(line.items)
          .map((item) => item.text)
          .join(" ")
          .trim();
        const matching = normalized(raw).replace(/[\uFF1A\u2236\uFE55]/gu, ":");
        if (pending && !raw) continue;
        if (
          pending &&
          (yearAt(line) !== grade || publicLine(line, ["[1학년]", "[2학년]", "[3학년]"]))
        ) {
          issue("CONTINUATION_AMBIGUOUS");
          pending = null;
          narrative = null;
          continue;
        }
        const semesterMarker = /^\(?([12])학기\)?\s*/u.exec(matching);
        const title = semesterMarker ? matching.slice(semesterMarker[0].length) : matching;
        const subjects = [
          ...new Set(
            result.data.grades.filter((row) => row.grade === grade).map((row) => row.subject),
          ),
        ].sort((a, b) => b.length - a.length);
        let subject = subjects.find(
          (name) => title.startsWith(`${name}:`) || title.startsWith(`${name} :`),
        );
        const semester = semesterMarker ? Number(semesterMarker[1]) : null;
        let jointRows: GradeRow[] | null = null;
        if (!subject) {
          // Check the separator before NFC: U+0387 would otherwise become U+00B7.
          // Keep component whitespace exact instead of normalizing it into membership.
          const colon = raw.search(/[:\uFF1A\u2236\uFE55]/u);
          const rawSemester = /^\(?([12])학기\)?\s*/u.exec(raw);
          const rawTitle = raw.slice(rawSemester?.[0].length ?? 0, colon).trim();
          const parts = rawTitle.split("\u00B7");
          if (
            colon >= 0 &&
            parts.length === 2 &&
            parts.every((part) => part && !/^\s|\s$/u.test(part))
          ) {
            const names = parts.map((part) => part.normalize("NFC"));
            if (
              names.every((name) => !/[\u00B7\u0387]/u.test(name)) &&
              names.every((name) => subjects.includes(name))
            ) {
              jointRows = result.data.grades.filter(
                (row) =>
                  row.grade === grade &&
                  names.includes(row.subject) &&
                  (semester === null || row.semester === semester),
              );
              const kinds = jointRows.map((row) => gradeKinds.get(row));
              subject = names.join("\u00B7");
              if (
                names[0] === names[1] ||
                rawTitle.length > 120 ||
                subject.length > 120 ||
                names.some((name) => !jointRows!.some((row) => row.subject === name)) ||
                new Set(jointRows.map((row) => row.subjectGroup)).size !== 1 ||
                kinds.includes(undefined) ||
                new Set(kinds).size !== 1
              ) {
                if (pending) issue("CONTINUATION_AMBIGUOUS");
                pending = null;
                narrative = null;
                issue("SUBJECT_AMBIGUOUS");
                continue;
              }
            }
          }
        }
        if (subject) {
          if (pending) issue("CONTINUATION_AMBIGUOUS");
          pending = null;
          const matched =
            jointRows ??
            result.data.grades.filter(
              (row) =>
                row.grade === grade &&
                row.subject === subject &&
                (semester === null || row.semester === semester),
            );
          if (new Set(matched.map((row) => row.subjectGroup)).size !== 1) {
            issue("SUBJECT_AMBIGUOUS");
            narrative = null;
            continue;
          }
          const text = raw.slice(raw.search(/[:\uFF1A\u2236\uFE55]/u) + 1);
          const extra: Partial<ReviewActivity> = {
            subject,
            subjectGroup: matched[0].subjectGroup,
            semester,
            credits: jointRows || semester === null ? null : matched[0].credits,
            sourceRef: sources(line.items, line.page),
            sourcePage: String(line.page),
            rawValues: { semester: semesterMarker?.[1] ?? "" },
            valueStates: { semester: semester === null ? "missing" : "value" },
          };
          if (!text.trim()) {
            pending = { items: line.items, extra };
            narrative = null;
            continue;
          }
          narrative = activity("subject", grade, text, [], extra);
          if (narrative) narrativeItems.set(narrative, new Map([[line.page, line.items]]));
        } else {
          // Registered narrative labels are ordinary text, never new subjects.
          const label = matching.split(":", 1)[0];
          if (
            (!narrative && !pending) ||
            (narrative && narrative.grade !== grade) ||
            (matching.includes(":") && !["분석", "결론"].includes(label))
          ) {
            issue("CONTINUATION_AMBIGUOUS");
            narrative = null;
            pending = null;
            continue;
          }
          if (pending) {
            const items = [...pending.items, ...line.items];
            narrative = activity("subject", grade, raw, [], {
              ...pending.extra,
              sourceRef: sources(items, line.page),
            });
            if (narrative) narrativeItems.set(narrative, new Map([[line.page, items]]));
            pending = null;
          } else append(narrative!, line.page, line.items, raw);
        }
      }
      if (pending) issue("CONTINUATION_AMBIGUOUS");
    }
    for (const header of individualHeaders) {
      header.items.forEach((item) => consumed.add(item));
      const end = [
        ...gradeHeaders.map((cell) => ({ page: cell.page, y: cell.y0 })),
        ...subjectHeaders.map((cell) => ({ page: cell.page, y: cell.y0 })),
        ...individualHeaders,
        bounds(7).end,
      ]
        .filter((position) => before(header, position))
        .sort((a, b) => a.page - b.page || a.y - b.y)[0];
      for (const body of gradePool.filter(
        (cell) =>
          before(header, { page: cell.page, y: cell.y0 }) &&
          before({ page: cell.page, y: cell.y0 }, end) &&
          !protectedCells.has(cell),
      )) {
        const boundary =
          subjectHeaders.find((cell) => cell.page === body.page) ?? subjectHeaders[0];
        if (!boundary || !near(body.x0, boundary.x0) || !near(body.x1, boundary.x1)) {
          issue("TABLE_UNRECOGNIZED");
          continue;
        }
        const grade = yearAt({ page: body.page, y: body.y0 });
        activity("individual", grade, readCell(body), [body]);
      }
    }
  }
  extractNarratives();
  function extractBehavior() {
    const behaviorPool = regionCells(9);
    for (const header of behaviorPool.filter((cell) => publicCell(cell, ["학년"]) === "학년")) {
      const columns = behaviorPool
        .filter(
          (cell) =>
            cell.page === header.page && near(cell.y0, header.y0) && near(cell.y1, header.y1),
        )
        .sort((a, b) => a.x0 - b.x0);
      if (columns.map(cellText).map(labelKey).join("|") !== "학년|행동특성및종합의견") {
        issue("TABLE_UNRECOGNIZED");
        continue;
      }
      protectedRows(columns);
      for (const year of behaviorPool.filter(
        (cell) =>
          cell.page === header.page &&
          near(cell.x0, header.x0) &&
          near(cell.x1, header.x1) &&
          cell.y0 >= header.y1 - 1e-7,
      )) {
        const matched = rowAt(
          behaviorPool.filter((cell) => cell.page === header.page),
          columns,
          year,
        );
        if (matched.some((cell) => !cell)) {
          issue("AMBIGUOUS_ROW");
          continue;
        }
        const row = matched as RuledCell[],
          grade = parseNumericCell(readCell(row[0]), intRule(3, 1));
        if (grade.value === null) {
          issue("NUMERIC_INVALID");
          continue;
        }
        activity("behavior", grade.value, readCell(row[1]), row);
      }
    }
  }
  extractBehavior();
  for (const n of [2, 6, 7, 9]) {
    for (const { item, page } of regionItems(n)) {
      if (n === 6 && volunteer && !before({ page, y: item.y }, volunteer)) continue;
      if (!consumed.has(item) && !ignored.has(item))
        issue("TABLE_UNRECOGNIZED", "blocking", `sections/${n}`);
    }
  }
  for (const [n, count] of [
    [2, result.data.attendance.length],
    [6, result.data.activities.filter((row) => row.kind === "creative").length],
    [7, result.data.grades.length],
    [9, result.data.activities.filter((row) => row.kind === "behavior").length],
  ])
    if (!count) issue("SECTION_NOT_FOUND", "blocking", `sections/${n}`);
  for (const marker of usedYears) {
    const sourcePage = pages.find((page) => page.page === marker.page);
    if (!sourcePage) return fail("UNSUPPORTED_CONTENT");
    const pageInk = observedByPage.get(sourcePage);
    if (observed.some((ink) => ink !== undefined) && !pageInk) return fail("UNSUPPORTED_CONTENT");
    if (pageInk?.hasUnsupportedSemanticAnchor(marker.items)) return fail("UNSUPPORTED_CONTENT");
  }
  for (const page of pages) {
    const permitted = [...protectedCells].filter((cell) => cell.page === page.page).map(cellBox);
    const structure = page.structure!;
    const pageInk = observedByPage.get(page);
    if (
      !pageInk &&
      structure.paints.some(
        (paint) =>
          permitted.some((box) => intersects(box, paint.bbox)) &&
          !(structure.textPaints ?? []).some(
            (text) => text.visible && intersects(text.bbox, paint.bbox),
          ),
      )
    )
      return fail("UNSUPPORTED_CONTENT");
    const unsupportedProtectedPaint = pageInk?.hasUnsupportedProtectedPaint(permitted) ?? false;
    if (
      structure.hazards.some(
        (hazard) =>
          permitted.some((box) => intersects(box, hazard.bbox)) &&
          (!pageInk || pageInk.hasUnsupportedSourceHazard(hazard)),
      ) ||
      (structure.textPaints ?? []).some(
        (text) =>
          permitted.some((box) => intersects(box, text.bbox)) &&
          (!text.visible ||
            (!pageInk &&
              structure.paints.some(
                (paint) => paint.order > text.order && intersects(paint.bbox, text.bbox),
              ))),
      ) ||
      unsupportedProtectedPaint
    )
      return fail("UNSUPPORTED_CONTENT");
  }
  if (
    result.data.activities.some((row) => labelKey(row.text).includes(labelKey(expected.name))) ||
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
    return fail("UNSUPPORTED_CONTENT");
  }
  for (const [index, row] of result.data.activities.entries()) {
    const bytes = [...row.text.normalize("NFC")].reduce(
      (sum, char) => sum + (/[^\x00-\x7F]/u.test(char) ? 3 : 1),
      0,
    );
    if (bytes > (row.kind === "behavior" ? 900 : 1500))
      issue("TEXT_LENGTH_EXCEEDED", "warning", `activities/${index}`, row.sourceRef);
  }
  return result;
}
