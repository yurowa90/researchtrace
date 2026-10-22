import type { ParseContext, TextPage } from "./parse";
import type { PageStructure } from "./pdf-structure";
import { labelKey, validGeometry, type TextItem } from "./layout";
import type { RuledCell } from "./ruled-layout";

type Operators = { fnArray: readonly unknown[]; argsArray: readonly unknown[] };
const numericValues = (value: unknown): ArrayLike<number> => {
  if (!Array.isArray(value) && !(ArrayBuffer.isView(value) && !(value instanceof DataView)))
    throw new Error("PDF_GEOMETRY_NOT_CAPTURED");
  const values = value as ArrayLike<unknown>;
  if (values.length > 1_000_000) throw new Error("PDF_GEOMETRY_LIMIT");
  for (let i = 0; i < values.length; i++) {
    const entry = values[i];
    if (typeof entry !== "number" || !Number.isFinite(entry))
      throw new Error("PDF_GEOMETRY_NOT_CAPTURED");
  }
  return values as ArrayLike<number>;
};
const emptyPath = (args: unknown[]) =>
  args.length === 3 &&
  typeof args[0] === "number" &&
  Number.isInteger(args[0]) &&
  args[0] >= 20 &&
  args[0] <= 28 &&
  Array.isArray(args[1]) &&
  args[1].length === 1 &&
  args[1][0] === null &&
  args[2] === null;

/** The pinned renderer replaces encoded paths with Path2D; freeze them first. */
export function snapshotPdfOperators(source: Operators, constructPath: number): Operators {
  if (
    !Array.isArray(source?.fnArray) ||
    !Array.isArray(source?.argsArray) ||
    source.fnArray.length !== source.argsArray.length ||
    source.fnArray.length > 200_000
  )
    throw new Error("PDF_GEOMETRY_LIMIT");
  // Preflight the entire snapshot before allocating any numeric copy. The
  // collector's later limit cannot protect this earlier snapshot allocation.
  let totalNumbers = source.fnArray.length;
  for (let index = 0; index < source.fnArray.length; index++) {
    if (source.fnArray[index] !== constructPath) continue;
    const args = source.argsArray[index];
    if (
      !Array.isArray(args) ||
      args.length !== 3 ||
      !Array.isArray(args[1]) ||
      args[1].length !== 1
    )
      throw new Error("PDF_GEOMETRY_NOT_CAPTURED");
    totalNumbers++;
    if (!emptyPath(args)) {
      const path = numericValues(args[1][0]);
      const bounds = numericValues(args[2]);
      if (path.length === 0 || bounds.length !== 4) throw new Error("PDF_GEOMETRY_NOT_CAPTURED");
      totalNumbers += path.length + bounds.length;
    }
    if (totalNumbers > 1_000_000) throw new Error("PDF_GEOMETRY_LIMIT");
  }
  return {
    fnArray: [...source.fnArray],
    argsArray: source.argsArray.map((args, index) => {
      if (source.fnArray[index] !== constructPath) return args;
      // These containers were validated above; the pinned renderer has not
      // been invoked yet and cannot replace their paths during this copy.
      const pathArgs = args as unknown[];
      if (emptyPath(pathArgs)) return [pathArgs[0], [null], null];
      return [
        pathArgs[0],
        [Array.from((pathArgs[1] as unknown[])[0] as ArrayLike<number>)],
        Array.from(pathArgs[2] as ArrayLike<number>),
      ];
    }),
  };
}

/** Preserve one verified rendered box per showText operation; never divide it. */
export function paintedTextItems(
  source: Operators,
  structure: Pick<PageStructure, "textPaints">,
  showText: number,
): TextItem[] {
  const fail = () => {
    throw new Error("PDF_TEXT_PAINT_NOT_VERIFIED");
  };
  if (
    !Array.isArray(source?.fnArray) ||
    !Array.isArray(source?.argsArray) ||
    source.fnArray.length !== source.argsArray.length ||
    source.fnArray.length > 200_000 ||
    !Number.isInteger(showText) ||
    !Array.isArray(structure?.textPaints)
  )
    fail();
  const paints = new Map<number, NonNullable<PageStructure["textPaints"]>[number]>();
  for (const paint of structure.textPaints!) {
    if (
      !paint ||
      !Number.isInteger(paint.order) ||
      paint.order < 0 ||
      paint.order >= source.fnArray.length ||
      source.fnArray[paint.order] !== showText ||
      paints.has(paint.order) ||
      typeof paint.visible !== "boolean"
    )
      fail();
    if (paints.size >= 50_000) throw new Error("PDF_TEXT_LIMIT");
    paints.set(paint.order, paint);
  }
  const items: TextItem[] = [];
  let characters = 0,
    glyphCount = 0;
  const badUnicode =
    /[\u0000-\u0008\u000E-\u001F\u007F-\u009F\uD800-\uDFFF\uFFFD\uE000-\uF8FF\u{F0000}-\u{FFFFD}\u{100000}-\u{10FFFD}]/u;
  for (let order = 0; order < source.fnArray.length; order++) {
    if (source.fnArray[order] !== showText) continue;
    const args = source.argsArray[order];
    if (!Array.isArray(args) || args.length !== 1 || !Array.isArray(args[0])) fail();
    const glyphs = (args as unknown[][])[0];
    glyphCount += glyphs.length;
    if (glyphCount > 50_000) throw new Error("PDF_TEXT_LIMIT");
    const parts: string[] = [];
    for (let index = 0; index < glyphs.length; index++) {
      const glyph: unknown = glyphs[index];
      if (typeof glyph === "number") {
        if (!Number.isFinite(glyph)) fail();
        continue;
      }
      if (!glyph || typeof glyph !== "object") fail();
      const unicode = (glyph as { unicode?: unknown }).unicode;
      if (typeof unicode !== "string" || unicode.length === 0 || badUnicode.test(unicode)) fail();
      const text = unicode as string;
      characters += text.length;
      if (characters > 50_000) throw new Error("PDF_TEXT_LIMIT");
      parts.push(text);
    }
    const text = parts.join("").normalize("NFC");
    const paint = paints.get(order);
    // collectPageStructure omits whitespace-only operators only after the
    // recorded bbox is verified empty; they consequently have no paint entry.
    if (!text.trim() && !paint) continue;
    if (!paint || !paint.visible || !Array.isArray(paint.bbox) || paint.bbox.length !== 4) fail();
    const [x, y, width, height] = paint!.bbox;
    if (
      ![x, y, width, height].every(
        (value) => typeof value === "number" && Number.isFinite(value),
      ) ||
      x < 0 ||
      y < 0 ||
      x > 1 ||
      y > 1 ||
      width < 0 ||
      height < 0 ||
      x + width > 1 ||
      y + height > 1
    )
      fail();
    if (!text.trim() && (width === 0 || height === 0)) continue;
    if (width === 0 || height === 0) fail();
    if (items.length >= 50_000) throw new Error("PDF_TEXT_LIMIT");
    items.push({ text, x, y, width, height, fontId: 0 });
  }
  return items;
}

/** Reconcile ordered Unicode coverage without inferring character positions. */
type ReconciliationCells = readonly Pick<RuledCell, "page" | "x0" | "y0" | "x1" | "y1">[];
export type ReconciledTextSpan = {
  outputIndex: number;
  start: number;
  end: number;
  links: { paintedIndex: number; start: number; end: number }[];
};
export function reconcileCellTextItems(
  original: readonly TextItem[],
  painted: readonly TextItem[],
  cells: ReconciliationCells,
): TextItem[] {
  return reconcileCellTextItemsInternal(original, painted, cells);
}
/** Pure ordered coverage only; these spans confer no native/source authority. */
export function reconcileCellTextItemsWithSpans(
  original: readonly TextItem[],
  painted: readonly TextItem[],
  cells: ReconciliationCells,
  accounting?: { visit(): void; reserve(bytes: number): void },
): { items: TextItem[]; spans: ReconciledTextSpan[] } {
  const spans: ReconciledTextSpan[] = [];
  const items = reconcileCellTextItemsInternal(original, painted, cells, spans, accounting);
  return { items, spans };
}
function reconcileCellTextItemsInternal(
  original: readonly TextItem[],
  painted: readonly TextItem[],
  cells: ReconciliationCells,
  outputSpans?: ReconciledTextSpan[],
  accounting?: { visit(): void; reserve(bytes: number): void },
): TextItem[] {
  const step = () => accounting?.visit();
  const reserve = (bytes: number) => accounting?.reserve(bytes);
  const fail = () => {
    throw new Error("PDF_TEXT_CELLS_NOT_VERIFIED");
  };
  if (
    !Array.isArray(original) ||
    !Array.isArray(painted) ||
    !Array.isArray(cells) ||
    original.length > 50_000 ||
    painted.length > 50_000 ||
    cells.length > 4000
  )
    fail();
  // Stream/links/result headers are charged before their allocation.
  reserve(256 + (original.length + painted.length) * 128);
  for (const cell of cells) {
    step();
    if (
      !cell ||
      !Number.isInteger(cell.page) ||
      cell.page < 1 ||
      cell.page !== cells[0].page ||
      ![cell.x0, cell.y0, cell.x1, cell.y1].every(
        (n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1,
      ) ||
      cell.x0 >= cell.x1 ||
      cell.y0 >= cell.y1
    )
      fail();
  }
  type Span = { start: number; end: number; offsets: number[] };
  const stream = (items: readonly TextItem[]) => {
    const chars: string[] = [],
      spans: Span[] = [];
    let rawCharacters = 0;
    for (const item of items) {
      step();
      if (!item || !validGeometry(item)) fail();
      rawCharacters += item.text.length;
      if (rawCharacters > 50_000) throw new Error("PDF_TEXT_LIMIT");
      reserve(64 + item.text.length * 32);
      if (
        /[\uD800-\uDFFF\uFFFD\uE000-\uF8FF\u{F0000}-\u{FFFFD}\u{100000}-\u{10FFFD}]/u.test(
          item.text,
        )
      )
        fail();
      const start = chars.length,
        offsets: number[] = [];
      let offset = 0;
      for (const char of item.text) {
        step();
        if (!/^\s$/u.test(char)) {
          chars.push(char);
          offsets.push(offset);
        }
        offset += char.length;
      }
      spans.push({ start, end: chars.length, offsets });
    }
    return { text: chars.join(""), spans };
  };
  const source = stream(original),
    rendered = stream(painted);
  if (source.text !== rendered.text) fail();
  const EPS = 1e-7;
  const overlaps = (a: TextItem, b: TextItem) =>
    a.x < b.x + b.width - EPS &&
    a.x + a.width > b.x + EPS &&
    a.y < b.y + b.height - EPS &&
    a.y + a.height > b.y + EPS;
  const links: number[][] = original.map(() => []);
  let cursor = 0;
  for (let p = 0; p < painted.length; p++) {
    step();
    const paintSpan = rendered.spans[p];
    if (paintSpan.start === paintSpan.end) continue;
    while (cursor < source.spans.length && source.spans[cursor].end <= paintSpan.start) {
      step();
      cursor++;
    }
    let linked = false;
    for (let o = cursor; o < original.length && source.spans[o].start < paintSpan.end; o++) {
      step();
      if (source.spans[o].start === source.spans[o].end) continue;
      if (!overlaps(original[o], painted[p])) fail();
      reserve(8);
      links[o].push(p);
      linked = true;
    }
    if (!linked) fail();
  }
  let cellChecks = 0;
  const classify = (item: TextItem) => {
    let contained = 0,
      intersected = 0;
    for (const cell of cells) {
      step();
      if (++cellChecks > 2_000_000) throw new Error("PDF_TEXT_LIMIT");
      if (
        item.x >= cell.x0 - EPS &&
        item.y >= cell.y0 - EPS &&
        item.x + item.width <= cell.x1 + EPS &&
        item.y + item.height <= cell.y1 + EPS
      )
        contained++;
      if (
        item.x < cell.x1 - EPS &&
        item.x + item.width > cell.x0 + EPS &&
        item.y < cell.y1 - EPS &&
        item.y + item.height > cell.y0 + EPS
      )
        intersected++;
    }
    return { contained, intersected };
  };
  const result: TextItem[] = [];
  // Called only by the span API: the legacy wrapper retains no extra mapping.
  const recordSpan = (start: number, end: number, indices: readonly number[]) => {
    reserve(64 + indices.length * 32);
    const intersections: ReconciledTextSpan["links"] = [];
    let covered = start;
    for (const paintedIndex of indices) {
      step();
      const paintSpan = rendered.spans[paintedIndex];
      const left = Math.max(start, paintSpan.start),
        right = Math.min(end, paintSpan.end);
      if (left >= right) continue;
      if (left !== covered) fail();
      intersections.push({ paintedIndex, start: left, end: right });
      covered = right;
    }
    if (covered !== end) fail();
    outputSpans!.push({ outputIndex: result.length - 1, start, end, links: intersections });
  };
  const paintCells = new Map<number, ReturnType<typeof classify>>();
  for (let o = 0; o < original.length; o++) {
    step();
    const item = original[o],
      placement = classify(item);
    if (placement.contained > 1) fail();
    if (placement.contained === 1 || placement.intersected === 0) {
      if (result.length >= 50_000) throw new Error("PDF_TEXT_LIMIT");
      reserve(128);
      result.push({ ...item });
      if (outputSpans) recordSpan(source.spans[o].start, source.spans[o].end, links[o]);
      continue;
    }
    const span = source.spans[o];
    if (!links[o].length || span.start === span.end) fail();
    let covered = span.start;
    for (const p of links[o]) {
      step();
      const paintSpan = rendered.spans[p];
      // A paint spanning API-item boundaries cannot supply a trustworthy cut.
      if (paintSpan.start !== covered || paintSpan.start < span.start || paintSpan.end > span.end)
        fail();
      let paintCell = paintCells.get(p);
      if (!paintCell) {
        paintCell = classify(painted[p]);
        paintCells.set(p, paintCell);
      }
      if (paintCell.contained !== 1) fail();
      const start = paintSpan.start === span.start ? 0 : span.offsets[paintSpan.start - span.start];
      const end =
        paintSpan.end === span.end ? item.text.length : span.offsets[paintSpan.end - span.start];
      if (result.length >= 50_000) throw new Error("PDF_TEXT_LIMIT");
      reserve(128 + (end - start) * 2);
      result.push({ ...painted[p], text: item.text.slice(start, end) });
      if (outputSpans) recordSpan(paintSpan.start, paintSpan.end, [p]);
      covered = paintSpan.end;
    }
    if (covered !== span.end) fail();
    if (result.length > 50_000) throw new Error("PDF_TEXT_LIMIT");
  }
  return result;
}

/** Selection is not approval: the chosen parser must validate the whole record. */
export function selectExtractionContext(
  pages: readonly (TextPage & { structure?: PageStructure })[],
  context: ParseContext,
): ParseContext {
  if (context.layoutVersion !== "TRACE-auto-2") return context;
  const first = pages[0];
  const labels = new Set(
    (first?.items ?? [])
      .filter((item) => item.y >= 0.92 && item.y < 0.96 && item.text.length <= 120)
      .map((item) => labelKey(item.text)),
  );
  const native =
    (first?.structure?.rules.length ?? 0) > 0 &&
    ["반", "번호", "성명"].every((label) => labels.has(label));
  return {
    ...context,
    extractorVersion: "TRACE-extract-2",
    layoutVersion: native ? "TRACE-neis-ruled-1" : "TRACE-nais-2",
  };
}
