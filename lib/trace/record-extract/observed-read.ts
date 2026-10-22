import type { PDFDocumentProxy } from "pdfjs-dist";
import { parseRecord, type ParseContext, type ParseResult, type TextPage } from "./parse";
import { buildDiagnostics } from "./diagnostics";
import {
  createInkGeometryBudget,
  createInkOcclusionIndex,
  type InkGeometryBudget,
  type InkOcclusionIndex,
  type InkOcclusionRow,
} from "./ink-occlusion";
import {
  createGlyphInkDocument,
  type GlyphInkDocument,
  type PaintedGlyphInk,
} from "./glyph-ink-observer";
import { createTwoPassPixelBridge } from "./two-pass-pixel-bridge";
import { createPinnedPageReplay } from "./pinned-page-replay";
import { collectPageStructure, type PageStructure } from "./pdf-structure";
import {
  snapshotPdfOperators,
  selectExtractionContext,
  paintedTextItems,
  reconcileCellTextItemsWithSpans,
  type ReconciledTextSpan,
} from "./read-adapter";
import { closedCells } from "./ruled-layout";
import type { TextItem } from "./layout";
export type PinnedPdfRuntime = Pick<typeof import("pdfjs-dist"), "OPS" | "Util">;
export type NumericObservedGlyph = {
  readonly order: number;
  readonly glyphOrdinal: number;
  readonly paints: readonly {
    readonly kind: "fill" | "stroke";
    readonly callOrdinal: number;
    readonly bbox: readonly number[] | null;
  }[];
};
type Bridge = ReturnType<typeof createTwoPassPixelBridge>;
type BridgePixels = Awaited<ReturnType<Bridge["observePage"]>>["pixels"];
export type VerifiedPageInk = {
  readonly pixels: {
    assessments(): BridgePixels["assessments"];
    geometry(): ReturnType<BridgePixels["geometry"]>;
    paintEffects(): ReturnType<BridgePixels["paintEffects"]>;
    hasStrokeInteriorPixels(paintId: number, boxes: readonly (readonly number[])[]): boolean;
    visit(
      rect: readonly number[],
      channel: "support" | "clipped",
      callback: (paintId: number) => unknown,
    ): void;
    readonly stats: BridgePixels["stats"];
  };
  readonly glyphs: readonly NumericObservedGlyph[];
  readonly ink: InkOcclusionIndex;
  readonly opaque: InkOcclusionIndex;
  readonly visibleText: InkOcclusionIndex;
  readonly budget: InkGeometryBudget;
  hasUnsupportedSemanticAnchor(items: readonly TextItem[]): boolean;
  hasUnsupportedSourceHazard(hazard: PageStructure["hazards"][number]): boolean;
  hasUnsupportedBlankPaint(boxes: readonly (readonly number[])[]): boolean;
  hasUnsupportedProtectedPaint(protectedBoxes: readonly (readonly number[])[]): boolean;
};
export type ObservedReadResult = ParseResult & {
  diagnostics: ReturnType<typeof buildDiagnostics>;
};
export type ObservedRecordReader = {
  read(
    document: PDFDocumentProxy,
    context: ParseContext,
    signal: AbortSignal,
  ): Promise<ObservedReadResult>;
  destroy(): Promise<void>;
};
type Operators = { fnArray: readonly unknown[]; argsArray: readonly unknown[] };
type Viewport = { width: number; height: number; transform: number[] };
type Session = {
  active: boolean;
  complete: boolean;
  generation: number;
  document: PDFDocumentProxy;
  pages: readonly TextPage[];
};
type Registration = {
  session: Session;
  generation: number;
  document: PDFDocumentProxy;
  originalPage: Awaited<ReturnType<PDFDocumentProxy["getPage"]>>;
  number: number;
  source: Operators;
  viewport: Viewport;
  ink: Readonly<VerifiedPageInk>;
};
type NativeBBoxes = NonNullable<Registration["originalPage"]["recordedBBoxes"]>;
type ReplayPage = Parameters<typeof createPinnedPageReplay<NativeBBoxes>>[0]["page"];
const registry = new WeakMap<TextPage, Registration>();
const ERROR = "PDF_OBSERVED_READ_NOT_VERIFIED";
const PARSE_ERROR = "PDF_OBSERVED_PARSE_FAILED";
const LIMITS = new Set([
  PARSE_ERROR,
  "PDF_IMAGE_NOT_VERIFIED",
  "PDF_INK_GEOMETRY_LIMIT",
  "PDF_GEOMETRY_LIMIT",
  "PDF_TEXT_LIMIT",
  "PDF_RASTER_LIMIT",
]);
function reject(): never {
  throw new Error(ERROR);
}
function scrub(error: unknown): Error {
  try {
    if (error instanceof Error) {
      const message = error.message;
      if (LIMITS.has(message)) return new Error(message);
    }
  } catch {
    /* A foreign error can itself have throwing accessors. */
  }
  return new Error(ERROR);
}
function finite(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) reject();
  return value;
}
/** Copy only bounded data; never freeze PDF.js objects, glyphs, or resource caches. */
function owned<T>(value: T): T {
  let entries = 0,
    bytes = 0;
  const copy = (input: unknown, depth: number): unknown => {
    if (++entries > 2_000_000 || depth > 32) reject();
    if (
      input === null ||
      input === undefined ||
      typeof input === "boolean" ||
      typeof input === "number"
    )
      return input;
    if (typeof input === "string") {
      bytes += input.length * 2;
      if (bytes > 32 * 1024 * 1024) reject();
      return input;
    }
    if (Array.isArray(input)) {
      if (!Number.isInteger(input.length) || input.length > 200_000) reject();
      return Object.freeze(Array.from(input, (entry) => copy(entry, depth + 1)));
    }
    if (ArrayBuffer.isView(input) && !(input instanceof DataView)) {
      bytes += input.byteLength;
      if (bytes > 32 * 1024 * 1024) reject();
      return Object.freeze(
        Array.from(input as unknown as ArrayLike<number>, (entry) => copy(entry, depth + 1)),
      );
    }
    if (!input || typeof input !== "object") reject();
    const keys = Object.keys(input);
    if (keys.length > 2048) reject();
    const result: Record<string, unknown> = Object.create(null);
    for (const key of keys) result[key] = copy((input as Record<string, unknown>)[key], depth + 1);
    return Object.freeze(result);
  };
  return copy(value, 0) as T;
}
function registration(page: TextPage): Registration | undefined {
  if (!page || typeof page !== "object" || "textInk" in page) reject();
  const entry = registry.get(page);
  if (!entry) return undefined;
  const session = entry.session;
  if (
    !session.active ||
    !session.complete ||
    session.generation !== entry.generation ||
    session.document !== entry.document ||
    session.pages[entry.number - 1] !== page ||
    page.page !== entry.number ||
    entry.originalPage.pageNumber !== entry.number ||
    page.width !== entry.viewport.width ||
    page.height !== entry.viewport.height ||
    !Object.isFrozen(page) ||
    !Object.isFrozen(page.items) ||
    !Object.isFrozen(page.structure) ||
    !Object.isFrozen(entry.source)
  )
    reject();
  void entry.ink.pixels.stats;
  return entry;
}
function viewportData(viewport: {
  width: number;
  height: number;
  transform: ArrayLike<number>;
}): Viewport {
  const width = finite(viewport.width),
    height = finite(viewport.height);
  if (
    width <= 0 ||
    height <= 0 ||
    width > 4096 ||
    height > 4096 ||
    Math.ceil(width) * Math.ceil(height) > 8_000_000
  )
    throw new Error("PDF_RASTER_LIMIT");
  if (!viewport.transform || viewport.transform.length !== 6) reject();
  return owned({ width, height, transform: Array.from(viewport.transform, finite) });
}
function textItems(
  content: Awaited<ReturnType<Awaited<ReturnType<PDFDocumentProxy["getPage"]>>["getTextContent"]>>,
  viewport: Viewport,
  runtime: PinnedPdfRuntime,
): TextItem[] {
  const result: TextItem[] = [];
  for (const item of content.items) {
    if (!("str" in item)) continue;
    if (typeof item.str !== "string") reject();
    if (!item.str.trim()) continue;
    const t = runtime.Util.transform(viewport.transform, item.transform);
    if (!t || t.length !== 6) reject();
    const coordinates = Array.from(t, finite),
      height = finite(Math.hypot(coordinates[2], coordinates[3]));
    const width = finite(item.width);
    if (width <= 0 || height <= 0 || typeof item.hasEOL !== "boolean") reject();
    result.push({
      text: item.str,
      x: coordinates[4] / viewport.width,
      y: (coordinates[5] - height) / viewport.height,
      width: width / viewport.width,
      height: height / viewport.height,
      fontId: 0,
      hasEOL: item.hasEOL,
    });
  }
  return result;
}
function fontReferences(source: Operators, OPS: Readonly<Record<string, number>>): string[] {
  const references = new Set<string>();
  const add = (value: unknown) => {
    if (typeof value !== "string" || !value.length || value.length > 200) reject();
    references.add(value);
    if (references.size > 64) reject();
  };
  source.fnArray.forEach((op, index) => {
    const args = source.argsArray[index];
    if (op === OPS.setFont) {
      if (!Array.isArray(args) || args.length !== 2) reject();
      add(args[0]);
    } else if (op === OPS.setGState) {
      if (
        !Array.isArray(args) ||
        args.length !== 1 ||
        !Array.isArray(args[0]) ||
        args[0].length > 64
      )
        reject();
      for (const pair of args[0]) {
        if (!Array.isArray(pair) || pair.length !== 2) reject();
        if (pair[0] === "Font") {
          if (!Array.isArray(pair[1]) || pair[1].length !== 2) reject();
          add(pair[1][0]);
        }
      }
    }
  });
  return [...references];
}
function fontReady(
  page: Registration["originalPage"],
  reference: string,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve, rejectPromise) => {
    let finished = false;
    const done = (failed = false) => {
      if (finished) return;
      finished = true;
      signal.removeEventListener("abort", abort);
      if (failed || signal.aborted) rejectPromise(new Error(ERROR));
      else resolve();
    };
    const abort = () => done(true);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) return abort();
    try {
      page.commonObjs.get(reference, () => done());
    } catch {
      done(true);
    }
  });
}
/** Only non-render protocol waits may finish before their original promise. */
function abortable<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, rejectPromise) => {
    let finished = false;
    const settle = (failed: boolean, value: unknown) => {
      if (finished) return;
      finished = true;
      try {
        signal.removeEventListener("abort", abort);
      } catch {
        rejectPromise(new Error(ERROR));
        return;
      }
      if (failed) rejectPromise(value);
      else resolve(value as T);
    };
    const abort = () => settle(true, new Error(ERROR));
    // Keep both handlers attached after cancellation so late rejection is owned.
    Promise.resolve(pending).then(
      (value) => {
        if (finished) return;
        if (signal.aborted) abort();
        else settle(false, value);
      },
      (error) => {
        if (finished) return;
        if (signal.aborted) abort();
        else settle(true, error);
      },
    );
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
  });
}
function numericInk(
  glyphs: readonly PaintedGlyphInk[],
  source: Operators,
): { glyphs: readonly NumericObservedGlyph[]; rows: InkOcclusionRow[] } {
  if (!Array.isArray(glyphs) || glyphs.length > 50_000) reject();
  const manifest: NumericObservedGlyph[] = [],
    rows: InkOcclusionRow[] = [];
  let previous = -1,
    ordinal = 0,
    call = 0,
    paints = 0;
  for (const glyph of glyphs) {
    const order = glyph.operatorOrder;
    if (!Number.isInteger(order) || order < previous || order < 0 || order >= source.fnArray.length)
      reject();
    if (order !== previous) {
      previous = order;
      ordinal = call = 0;
    }
    if (glyph.glyphOrdinal !== ordinal++ || !Array.isArray(glyph.paints) || glyph.paints.length > 2)
      reject();
    const copied: NumericObservedGlyph["paints"][number][] = [];
    for (let index = 0; index < glyph.paints.length; index++) {
      const paint = glyph.paints[index];
      if (
        ++paints > 100_000 ||
        paint.callOrdinal !== call++ ||
        (paint.kind !== "fill" && paint.kind !== "stroke") ||
        (glyph.paints.length === 2 && paint.kind !== (index === 0 ? "fill" : "stroke")) ||
        (paint.kind === "stroke" && paint.bbox === null)
      )
        reject();
      const bbox = paint.bbox === null ? null : [...paint.bbox];
      copied.push({ kind: paint.kind, callOrdinal: paint.callOrdinal, bbox });
      if (bbox) rows.push({ order, bbox });
    }
    manifest.push({ order, glyphOrdinal: glyph.glyphOrdinal, paints: copied });
  }
  return { glyphs: owned(manifest), rows };
}
export function createObservedRecordReader(
  ownerDocument: Document,
  runtime: PinnedPdfRuntime,
): ObservedRecordReader {
  let observer: GlyphInkDocument | undefined;
  let bridge: Bridge | undefined;
  // Capture the face baseline now, before the caller loads this PDF's fonts.
  try {
    bridge = createTwoPassPixelBridge(ownerDocument);
  } catch {
    // Legacy synthetic protocol realms cannot mint pixel proof. Preserve their
    // font dependency/abort protocol, but never admit native output without bridge.
    try {
      observer = createGlyphInkDocument(ownerDocument);
    } catch {
      /* Legacy needs no faces. */
    }
  }
  let started = false,
    disposed = false;
  let pending: Promise<ObservedReadResult> | undefined, closing: Promise<void> | undefined;
  let controller: AbortController | undefined, session: Session | undefined;
  let detachAbort: (() => void) | undefined;
  const bindingDisposers: (() => void)[] = [];
  const disposeBindings = () => {
    for (const dispose of bindingDisposers) dispose();
    bindingDisposers.length = 0;
  };
  const run = async (
    document: PDFDocumentProxy,
    input: ParseContext,
    signal: AbortSignal,
  ): Promise<ObservedReadResult> => {
    const check = () => {
      if (disposed || signal.aborted) reject();
    };
    const context = owned(input);
    check();
    const count = document.numPages;
    if (
      !Number.isInteger(count) ||
      count < 1 ||
      count > 40 ||
      !runtime?.OPS ||
      typeof runtime.Util?.transform !== "function"
    )
      reject();
    const OPS = runtime.OPS as unknown as Readonly<Record<string, number>>;
    const pages: TextPage[] = [],
      layoutPages: TextItem[][] = [];
    const registrations: Omit<Registration, "session" | "generation" | "document">[] = [];
    const bindFinalHazards: ((page: TextPage) => void)[] = [];
    const bindFinalItems: ((page: TextPage) => void)[] = [];
    const reconcileNativeItems: ((
      items: readonly TextItem[],
      cells: NonNullable<ReturnType<typeof closedCells>>,
    ) => TextItem[])[] = [];
    const budget = createInkGeometryBudget();
    let sourceMetadataBytes = 0;
    const reserveSource = (bytes: number) => {
      if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > 64 * 2 ** 20 - sourceMetadataBytes)
        throw new Error("PDF_INK_GEOMETRY_LIMIT");
      sourceMetadataBytes += bytes;
    };
    let queries = 0,
      indexes = 0;
    // At most 4 indexes per page (40 pages), and a finite document-wide query
    // count bound the grid helper's additional 1024-cell overhead as well.
    const index = (rows: readonly InkOcclusionRow[]): InkOcclusionIndex => {
      if (++indexes > 160) throw new Error("PDF_INK_GEOMETRY_LIMIT");
      const geometry = createInkOcclusionIndex(rows, budget);
      const query = (box: readonly number[], afterOrder: number | undefined, source: boolean) => {
        try {
          check();
          if (++queries > 100_000) throw new Error("PDF_INK_GEOMETRY_LIMIT");
          return source
            ? geometry.intersectsAnySource(box, afterOrder)
            : geometry.intersectsAny(box, afterOrder);
        } catch (error) {
          throw scrub(error);
        }
      };
      return Object.freeze({
        intersectsAny(box: readonly number[], afterOrder?: number) {
          return query(box, afterOrder, false);
        },
        intersectsAnySource(box: readonly number[], afterOrder?: number) {
          return query(box, afterOrder, true);
        },
      });
    };
    session = { active: true, complete: false, generation: 1, document, pages: [] };
    let selected = context,
      native = context.layoutVersion === "TRACE-neis-ruled-1";
    const structured = context.layoutVersion !== "TRACE-nais-1";
    let itemCount = 0,
      characters = 0,
      paintedCharacters = 0;
    const images = new Set(
      [
        "paintImageXObject",
        "paintInlineImageXObject",
        "paintInlineImageXObjectGroup",
        "paintImageXObjectRepeat",
        "paintImageMaskXObject",
        "paintImageMaskXObjectGroup",
        "paintImageMaskXObjectRepeat",
        "paintSolidColorImageMask",
      ]
        .map((name) => OPS[name])
        .filter((value) => typeof value === "number"),
    );
    for (let number = 1; number <= count; number++) {
      check();
      const page = await abortable(document.getPage(number), signal);
      check();
      if (page.pageNumber !== number) reject();
      const operators = await abortable(page.getOperatorList(), signal);
      check();
      const captured = owned(snapshotPdfOperators(operators, OPS.constructPath));
      const hasImages = captured.fnArray.some((op) => images.has(op as number));
      if (hasImages && !structured) throw new Error("PDF_IMAGE_NOT_VERIFIED");
      const content = await abortable(
        page.getTextContent({ disableNormalization: structured }),
        signal,
      );
      check();
      if (!Array.isArray(content.items)) reject();
      itemCount += content.items.length;
      if (itemCount > 50_000) throw new Error("PDF_TEXT_LIMIT");
      for (const item of content.items)
        if ("str" in item) {
          if (typeof item.str !== "string") reject();
          characters += item.str.length;
          if (characters > 50_000) throw new Error("PDF_TEXT_LIMIT");
        }
      const actualViewport = page.getViewport({ scale: 1 });
      const viewport = viewportData(actualViewport);
      const items = textItems(content, viewport, runtime);
      const provisional = collectPageStructure(captured, { page: number, ...viewport }, OPS);
      const textPage: TextPage = {
        page: number,
        width: viewport.width,
        height: viewport.height,
        hasImages,
        items,
      };
      if (number === 1) {
        selected = owned(
          selectExtractionContext([{ ...textPage, structure: provisional }], context),
        );
        native = selected.layoutVersion === "TRACE-neis-ruled-1";
      }
      let structure: PageStructure | undefined;
      if (native) {
        if (!bridge && !observer) reject();
        for (const reference of fontReferences(captured, OPS)) {
          await fontReady(page, reference, signal);
          check();
        }
        if (!bridge) reject();
        // PDF.js public typings omit the pinned task's private operator list and
        // require the full PageViewport. Runtime task/source ownership is checked
        // by replay; pass the original viewport to the native renderer unchanged.
        const replay = createPinnedPageReplay<NativeBBoxes>({
          page: page as unknown as ReplayPage,
          source: captured,
          OPS,
          viewport: actualViewport,
          signal,
        });
        const output = await bridge.observePage({
          supportedPaints: "fill-and-stroke",
          supportedClips: "rectangular-end-path",
          supportedGeometry: "source-paths",
          ...(hasImages
            ? {
                supportedImages: "bitmap-xobject" as const,
                resolveImage(id: string) {
                  check();
                  const actualID = replay.resolveImageID(id);
                  return actualID.startsWith("g_")
                    ? page.commonObjs.get(actualID)
                    : page.objs.get(actualID);
                },
              }
            : {}),
          operators: captured,
          viewport,
          OPS,
          resolveFont: (reference) => page.commonObjs.get(reference),
          signal,
          render({ canvas, context, operationsFilter }) {
            check();
            return replay.render({ canvas, context, operationsFilter });
          },
          getTextPaints() {
            check();
            const boxes = replay.getRecordedBBoxes();
            if (!boxes) reject();
            structure = collectPageStructure(captured, { page: number, ...viewport }, OPS, boxes, {
              sourceRules: true,
            });
            if (!structure.textPaints) reject();
            return structure.textPaints;
          },
        });
        check();
        if (!structure) reject();
        layoutPages.push(output.layoutItems);
        const numeric = numericInk(output.glyphs, captured);
        const actualInk = index(numeric.rows);
        const sourcePaints = owned(structure.paints);
        const opaque = index(sourcePaints);
        const visibleText = index((structure.textPaints ?? []).filter((paint) => paint.visible));
        let occlusionAttempted = false;
        const pageSession = session,
          generation = session.generation;
        const guarded = <T>(action: () => T): T => {
          try {
            check();
            if (
              !pageSession.active ||
              !pageSession.complete ||
              pageSession.generation !== generation ||
              pageSession.document !== document ||
              session !== pageSession
            )
              reject();
            void output.pixels.stats;
            const result = action();
            check();
            if (
              !pageSession.active ||
              !pageSession.complete ||
              pageSession.generation !== generation
            )
              reject();
            void output.pixels.stats;
            return result;
          } catch (error) {
            pageSession.active = false;
            controller?.abort();
            disposeBindings();
            try {
              bridge?.dispose();
            } catch {
              /* Session is already revoked. */
            }
            throw scrub(error);
          }
        };
        const pixels = Object.freeze({
          assessments() {
            return guarded(() => output.pixels.assessments);
          },
          geometry() {
            return guarded(() => output.pixels.geometry());
          },
          paintEffects() {
            return guarded(() => output.pixels.paintEffects());
          },
          hasStrokeInteriorPixels(paintId: number, boxes: readonly (readonly number[])[]) {
            return guarded(() => output.pixels.hasStrokeInteriorPixels(paintId, boxes));
          },
          visit(
            rect: readonly number[],
            channel: "support" | "clipped",
            callback: (paintId: number) => unknown,
          ) {
            guarded(() => {
              if (typeof callback !== "function") reject();
              output.pixels.visit(rect, channel, (id) => guarded(() => callback(id)));
            });
          },
          get stats() {
            return guarded(() => output.pixels.stats);
          },
        });
        const guardedIndex = (geometry: InkOcclusionIndex): InkOcclusionIndex =>
          Object.freeze({
            intersectsAny(box: readonly number[], afterOrder?: number) {
              return guarded(() => geometry.intersectsAny(box, afterOrder));
            },
            intersectsAnySource(box: readonly number[], afterOrder?: number) {
              return guarded(() => geometry.intersectsAnySource(box, afterOrder));
            },
          });
        // Candidates come from closed-cell reconstruction; only exact authority
        // source/segment joins below can certify their boundary edges.
        const sourceCells = closedCells(number, structure.rules, items);
        if (!sourceCells) reject();
        const overlaps = (a: readonly number[], b: readonly number[]) =>
          a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
        type Segment = ReturnType<BridgePixels["geometry"]>[number]["segments"][number];
        let prepared:
          | {
              assessments: Map<number, BridgePixels["assessments"][number]>;
              borders: Set<number>;
              geometryById: Map<number, ReturnType<BridgePixels["geometry"]>[number]>;
              minimumRectangles: Set<number>;
              effects: Map<number, ReturnType<BridgePixels["paintEffects"]>[number]>;
              keys: Map<string, BridgePixels["assessments"][number]>;
              edges: Segment[];
            }
          | undefined;
        reserveSource((structure.textPaints?.length ?? 0) * 96 + sourceCells.length * 128);
        const sourceTextBoxes = new Map<number, number[][]>();
        for (const row of structure.textPaints ?? []) {
          let boxes = sourceTextBoxes.get(row.order);
          if (!boxes) {
            boxes = [];
            sourceTextBoxes.set(row.order, boxes);
          }
          boxes.push(row.bbox);
        }
        const axisCache = new WeakMap<
          readonly Segment[],
          { horizontal: Map<number, [number, number][]>; vertical: Map<number, [number, number][]> }
        >();
        let sourceChecks = 0;
        const step = () => {
          if (++sourceChecks > 8_000_000) throw new Error("PDF_INK_GEOMETRY_LIMIT");
        };
        reserveSource(128);
        const sourceFontAccounting = Object.freeze({ visit: step, reserve: reserveSource });
        // Fix expected owners from source layout before consulting actual glyph
        // pixels. A source operator spanning owners needs a finer upstream glyph
        // contract; measured bboxes must never choose that expected owner.
        reserveSource(1024 * 32 + output.layoutItems.length * 96);
        const ownerBuckets: number[][] = Array.from({ length: 1024 }, () => []);
        const bucketAt = (value: number) => Math.max(0, Math.min(31, Math.floor(value * 32)));
        for (let cellId = 0; cellId < sourceCells.length; cellId++) {
          const cell = sourceCells[cellId];
          for (let y = bucketAt(cell.y0); y <= bucketAt(cell.y1); y++)
            for (let x = bucketAt(cell.x0); x <= bucketAt(cell.x1); x++) {
              step();
              reserveSource(8);
              ownerBuckets[y * 32 + x].push(cellId);
            }
        }
        const uniqueOwner = (box: readonly number[]): number | undefined => {
          if (box[0] < 0 || box[1] < 0 || box[0] + box[2] > 1 || box[1] + box[3] > 1)
            return undefined;
          let owner: number | undefined;
          for (const cellId of ownerBuckets[bucketAt(box[1]) * 32 + bucketAt(box[0])]) {
            step();
            const cell = sourceCells[cellId];
            if (
              box[0] >= cell.x0 &&
              box[1] >= cell.y0 &&
              box[0] + box[2] <= cell.x1 &&
              box[1] + box[3] <= cell.y1
            ) {
              if (owner !== undefined) return undefined;
              owner = cellId;
            }
          }
          return owner;
        };
        const expectedOwners = new Map<
          number,
          { owner: number | undefined; ambiguous: boolean; boxes: number[][] }
        >();
        for (const item of output.layoutItems) {
          const box = [item.x, item.y, item.width, item.height],
            owner = uniqueOwner(box);
          let binding = expectedOwners.get(item.operatorOrder);
          if (!binding) {
            binding = { owner, ambiguous: owner === undefined, boxes: [] };
            expectedOwners.set(item.operatorOrder, binding);
          } else if (owner === undefined || binding.owner !== owner) binding.ambiguous = true;
          binding.boxes.push(box);
        }
        const covers = (
          segments: readonly Segment[],
          horizontal: boolean,
          at: number,
          start: number,
          end: number,
        ): boolean => {
          let axis = axisCache.get(segments);
          if (!axis) {
            reserveSource(segments.length * 96);
            axis = { horizontal: new Map(), vertical: new Map() };
            for (const segment of segments) {
              step();
              let map: Map<number, [number, number][]>, coordinate: number, a: number, b: number;
              if (segment.y0 === segment.y1 && segment.x0 !== segment.x1) {
                map = axis.horizontal;
                coordinate = segment.y0;
                a = segment.x0;
                b = segment.x1;
              } else if (segment.x0 === segment.x1 && segment.y0 !== segment.y1) {
                map = axis.vertical;
                coordinate = segment.x0;
                a = segment.y0;
                b = segment.y1;
              } else continue;
              let ranges = map.get(coordinate);
              if (!ranges) {
                ranges = [];
                map.set(coordinate, ranges);
              }
              ranges.push([Math.min(a, b), Math.max(a, b)]);
            }
            for (const map of [axis.horizontal, axis.vertical])
              for (const ranges of map.values()) ranges.sort((a, b) => a[0] - b[0]);
            axisCache.set(segments, axis);
          }
          const ranges = (horizontal ? axis.horizontal : axis.vertical).get(at) ?? [];
          let cursor = start;
          for (const [a, b] of ranges) {
            step();
            if (a > cursor) break;
            if (b > cursor) cursor = b;
            if (cursor >= end) return true;
          }
          return false;
        };
        const rectangleEdges = (segments: readonly Segment[], box: readonly number[]) =>
          covers(segments, true, box[1], box[0], box[0] + box[2]) &&
          covers(segments, true, box[1] + box[3], box[0], box[0] + box[2]) &&
          covers(segments, false, box[0], box[1], box[1] + box[3]) &&
          covers(segments, false, box[0] + box[2], box[1], box[1] + box[3]);
        const prepare = () => {
          if (prepared) return prepared;
          const rows = pixels.assessments(),
            geometry = pixels.geometry(),
            effects = pixels.paintEffects();
          reserveSource(rows.length * 256 + geometry.length * 64 + structure!.rules.length * 96);
          const assessments = new Map<number, (typeof rows)[number]>(),
            effectMap = new Map<number, (typeof effects)[number]>();
          for (const row of rows) {
            if (assessments.has(row.paintId) || row.source.paintId !== row.paintId) reject();
            assessments.set(row.paintId, row);
          }
          for (const effect of effects) {
            if (!assessments.has(effect.paintId) || effectMap.has(effect.paintId)) reject();
            effectMap.set(effect.paintId, effect);
          }
          if (effectMap.size !== assessments.size) reject();
          const keys = new Map<string, (typeof rows)[number]>();
          for (const row of rows)
            if (row.source.kind === "text-fill" || row.source.kind === "text-stroke") {
              const key = `${row.source.operatorOrder}/${row.source.glyphOrdinal}/${row.source.callOrdinal}/${row.source.kind}`;
              if (keys.has(key)) reject();
              keys.set(key, row);
            }
          let expected = 0;
          for (const glyph of output.glyphs)
            for (const paint of glyph.paints) {
              const key = `${glyph.operatorOrder}/${glyph.glyphOrdinal}/${paint.callOrdinal}/text-${paint.kind}`;
              if (!keys.has(key)) reject();
              expected++;
            }
          if (expected !== keys.size) reject();
          const ruleMap = new Map<string, PageStructure["rules"][number]>();
          for (const rule of structure!.rules)
            if (rule.source) {
              const key = `${rule.source.operatorOrder}/${rule.source.callOrdinal}/${rule.source.segmentOrdinal}`;
              if (ruleMap.has(key)) reject();
              ruleMap.set(key, rule);
            }
          const joined: Segment[] = [],
            geometryById = new Map<number, (typeof geometry)[number]>();
          for (const row of geometry) {
            const assessment = assessments.get(row.paintId);
            if (
              !assessment ||
              geometryById.has(row.paintId) ||
              assessment.source.kind !== "geometry-stroke" ||
              assessment.source.operatorOrder !== row.operatorOrder ||
              assessment.source.callOrdinal !== row.callOrdinal
            )
              reject();
            geometryById.set(row.paintId, row);
            for (const segment of row.segments) {
              step();
              const rule = ruleMap.get(
                `${row.operatorOrder}/${row.callOrdinal}/${segment.segmentOrdinal}`,
              );
              if (!rule) continue;
              if (
                (rule.x0 === segment.x0 &&
                  rule.y0 === segment.y0 &&
                  rule.x1 === segment.x1 &&
                  rule.y1 === segment.y1) ||
                (rule.x0 === segment.x1 &&
                  rule.y0 === segment.y1 &&
                  rule.x1 === segment.x0 &&
                  rule.y1 === segment.y0)
              )
                joined.push(segment);
            }
          }
          const edges: Segment[] = [];
          for (const cell of sourceCells) {
            if (
              !covers(joined, true, cell.y0, cell.x0, cell.x1) ||
              !covers(joined, true, cell.y1, cell.x0, cell.x1) ||
              !covers(joined, false, cell.x0, cell.y0, cell.y1) ||
              !covers(joined, false, cell.x1, cell.y0, cell.y1)
            )
              continue;
            edges.push(
              { segmentOrdinal: 0, x0: cell.x0, y0: cell.y0, x1: cell.x1, y1: cell.y0 },
              { segmentOrdinal: 1, x0: cell.x0, y0: cell.y1, x1: cell.x1, y1: cell.y1 },
              { segmentOrdinal: 2, x0: cell.x0, y0: cell.y0, x1: cell.x0, y1: cell.y1 },
              { segmentOrdinal: 3, x0: cell.x1, y0: cell.y0, x1: cell.x1, y1: cell.y1 },
            );
          }
          const borders = new Set<number>();
          for (const row of geometry)
            if (
              row.segments.length &&
              row.segments.every((segment) => {
                if (segment.y0 === segment.y1 && segment.x0 !== segment.x1)
                  return covers(
                    edges,
                    true,
                    segment.y0,
                    Math.min(segment.x0, segment.x1),
                    Math.max(segment.x0, segment.x1),
                  );
                if (segment.x0 === segment.x1 && segment.y0 !== segment.y1)
                  return covers(
                    edges,
                    false,
                    segment.x0,
                    Math.min(segment.y0, segment.y1),
                    Math.max(segment.y0, segment.y1),
                  );
                return false;
              })
            )
              borders.add(row.paintId);
          // Only the explicit source MLLLZ form may use the closed-rectangle
          // minimum-raster policy. Returning L and multi-cell contours differ.
          reserveSource(geometry.length * 32);
          const minimumRectangles = new Set<number>();
          for (const row of geometry) {
            if (
              !borders.has(row.paintId) ||
              row.callOrdinal !== 0 ||
              row.segments.length !== 4 ||
              !row.pen
            )
              continue;
            step();
            const args = captured.argsArray[row.operatorOrder] as readonly unknown[];
            if (
              captured.fnArray[row.operatorOrder] !== OPS.constructPath ||
              !Array.isArray(args) ||
              args.length !== 3 ||
              args[0] !== OPS.stroke ||
              !Array.isArray(args[1]) ||
              args[1].length !== 1
            )
              continue;
            const commands = args[1][0] as readonly number[],
              bounds = args[2] as readonly number[];
            if (
              !Array.isArray(commands) ||
              commands.length !== 13 ||
              !Array.isArray(bounds) ||
              bounds.length !== 4 ||
              commands[0] !== 0 ||
              commands[3] !== 1 ||
              commands[6] !== 1 ||
              commands[9] !== 1 ||
              commands[12] !== 4
            )
              continue;
            let left = Infinity,
              top = Infinity,
              right = -Infinity,
              bottom = -Infinity;
            let sourceLeft = Infinity,
              sourceTop = Infinity,
              sourceRight = -Infinity,
              sourceBottom = -Infinity;
            let valid = true;
            const m = row.pen.sourceTransform;
            for (let i = 0; i < 4; i++) {
              const segment = row.segments[i],
                next = row.segments[(i + 1) % 4];
              const x = commands[i * 3 + 1],
                y = commands[i * 3 + 2];
              if (
                !Number.isFinite(x) ||
                !Number.isFinite(y) ||
                segment.segmentOrdinal !== i ||
                segment.x1 !== next.x0 ||
                segment.y1 !== next.y0 ||
                (segment.x0 === segment.x1) === (segment.y0 === segment.y1) ||
                segment.x0 !== (m[0] * x + m[2] * y + m[4]) / viewport.width ||
                segment.y0 !== (m[1] * x + m[3] * y + m[5]) / viewport.height
              )
                valid = false;
              left = Math.min(left, segment.x0);
              top = Math.min(top, segment.y0);
              right = Math.max(right, segment.x0);
              bottom = Math.max(bottom, segment.y0);
              sourceLeft = Math.min(sourceLeft, x);
              sourceTop = Math.min(sourceTop, y);
              sourceRight = Math.max(sourceRight, x);
              sourceBottom = Math.max(sourceBottom, y);
            }
            if (
              !valid ||
              !(left < right && top < bottom) ||
              bounds[0] !== sourceLeft ||
              bounds[1] !== sourceTop ||
              bounds[2] !== sourceRight ||
              bounds[3] !== sourceBottom
            )
              continue;
            let corners = 0;
            for (const segment of row.segments) {
              if (
                (segment.x0 !== left && segment.x0 !== right) ||
                (segment.y0 !== top && segment.y0 !== bottom)
              ) {
                valid = false;
                break;
              }
              const bit = 1 << ((segment.x0 === right ? 1 : 0) + (segment.y0 === bottom ? 2 : 0));
              if (corners & bit) valid = false;
              corners |= bit;
            }
            if (!valid || corners !== 15) continue;
            let matches = 0;
            for (const cellId of ownerBuckets[bucketAt(top) * 32 + bucketAt(left)]) {
              step();
              const cell = sourceCells[cellId];
              if (cell.x0 === left && cell.y0 === top && cell.x1 === right && cell.y1 === bottom)
                matches++;
            }
            if (matches === 1) minimumRectangles.add(row.paintId);
          }
          prepared = {
            assessments,
            borders,
            geometryById,
            minimumRectangles,
            effects: effectMap,
            keys,
            edges,
          };
          return prepared;
        };
        // The parser sees owned(pages), not the mutable source-collection objects.
        // Bind only the corresponding final objects after that private copy; a
        // caller's equal fields/order never reconstruct this identity authority.
        let finalHazards: readonly PageStructure["hazards"][number][] | undefined;
        const originalHazards = structure.hazards;
        bindFinalHazards.push((page) => {
          const hazards = page.structure?.hazards;
          if (finalHazards || !hazards || hazards.length !== originalHazards.length) reject();
          for (let i = 0; i < hazards.length; i++) {
            step();
            const a = hazards[i],
              b = originalHazards[i];
            if (
              a.reason !== b.reason ||
              a.order !== b.order ||
              a.bbox.length !== b.bbox.length ||
              a.bbox.some((v, j) => v !== b.bbox[j])
            )
              reject();
          }
          finalHazards = hazards;
        });
        // These identities exist only in this page closure. Numeric adapter
        // spans are not capabilities; only the private final clone is bound.
        type AnchorGlyph = {
          start: number;
          end: number;
          order: number;
          box: readonly number[];
          paints: readonly {
            callOrdinal: number;
            kind: "fill" | "stroke";
            bbox: readonly number[] | null;
          }[];
          ordinal: number;
        };
        type ItemBinding = {
          index: number;
          start: number;
          end: number;
          first: number;
          last: number;
        };
        let finalItemBindings: Map<TextItem, ItemBinding> | undefined;
        let boundFinalPage: TextPage | undefined;
        let pendingItems: TextItem[] | undefined, pendingSpans: ReconciledTextSpan[] | undefined;
        const anchorGlyphs: AnchorGlyph[] = [];
        const clearAnchorBindings = () => {
          finalItemBindings?.clear();
          finalItemBindings = undefined;
          boundFinalPage = undefined;
          pendingItems = undefined;
          pendingSpans = undefined;
          anchorGlyphs.length = 0;
        };
        reserveSource(256);
        bindingDisposers.push(clearAnchorBindings);
        reconcileNativeItems.push((original, cells) => {
          if (pendingItems || finalItemBindings) reject();
          const reconciled = reconcileCellTextItemsWithSpans(original, output.layoutItems, cells, {
            visit: step,
            reserve: reserveSource,
          });
          pendingItems = reconciled.items;
          pendingSpans = reconciled.spans;
          return reconciled.items;
        });
        bindFinalItems.push((finalPage) => {
          if (
            boundFinalPage ||
            !pendingItems ||
            !pendingSpans ||
            finalPage.items.length !== pendingItems.length ||
            pendingSpans.length !== pendingItems.length ||
            finalPage.page !== number ||
            !Object.isFrozen(finalPage) ||
            !Object.isFrozen(finalPage.items)
          )
            reject();
          const layouts = output.layoutItems,
            glyphs = output.glyphs;
          // Logical envelopes: layout/box 128B, per-glyph index+reference 192B,
          // raw references 16B, item binding 128B. Paint arrays are borrowed from
          // this same guarded immutable output, not copied into an authority DTO.
          reserveSource(
            256 + layouts.length * 128 + glyphs.length * 192 + finalPage.items.length * 128,
          );
          const byOrder = new Map<number, (typeof glyphs)[number][]>();
          for (const glyph of glyphs) {
            step();
            const bucket = byOrder.get(glyph.operatorOrder);
            if (bucket) bucket.push(glyph);
            else byOrder.set(glyph.operatorOrder, [glyph]);
          }
          let streamEnd = 0,
            previousOrder = -1,
            meaningfulGlyphs = 0;
          for (const layout of layouts) {
            step();
            if (
              !Number.isSafeInteger(layout.operatorOrder) ||
              layout.operatorOrder <= previousOrder ||
              captured.fnArray[layout.operatorOrder] !== OPS.showText
            )
              reject();
            previousOrder = layout.operatorOrder;
            const args = captured.argsArray[layout.operatorOrder] as unknown[];
            if (!Array.isArray(args) || !Array.isArray(args[0])) reject();
            const rawGlyphs = args[0] as unknown[],
              observedGlyphs = byOrder.get(layout.operatorOrder);
            if (!observedGlyphs) reject();
            reserveSource(64 + layout.text.length * 4 + rawGlyphs.length * 16);
            let ordinal = 0,
              textOffset = 0;
            const box = [layout.x, layout.y, layout.width, layout.height];
            for (const raw of rawGlyphs) {
              step();
              if (typeof raw === "number") continue; // TJ indices are not glyph ordinals.
              if (!raw || typeof raw !== "object") reject();
              const sourceGlyph = raw as { unicode?: unknown; fontChar?: unknown };
              const glyph = observedGlyphs[ordinal];
              if (
                typeof sourceGlyph.unicode !== "string" ||
                !glyph ||
                glyph.glyphOrdinal !== ordinal ||
                glyph.unicode !== sourceGlyph.unicode ||
                (glyph.paints.length > 0 && glyph.fontChar !== sourceGlyph.fontChar) ||
                layout.text.slice(textOffset, textOffset + sourceGlyph.unicode.length) !==
                  sourceGlyph.unicode
              )
                reject();
              ordinal++;
              textOffset += sourceGlyph.unicode.length;
              const start = streamEnd;
              for (const char of sourceGlyph.unicode) {
                step();
                if (!/^\s$/u.test(char)) streamEnd++;
              }
              if (streamEnd > start) {
                meaningfulGlyphs++;
                anchorGlyphs.push({
                  start,
                  end: streamEnd,
                  order: layout.operatorOrder,
                  box,
                  paints: glyph.paints,
                  ordinal: glyph.glyphOrdinal,
                });
              }
            }
            if (ordinal !== observedGlyphs.length || textOffset !== layout.text.length) reject();
            byOrder.delete(layout.operatorOrder);
          }
          // Layout omits whitespace-only operators. No meaningful glyph may
          // disappear from the source stream or be borrowed from another order.
          for (const rest of byOrder.values())
            for (const glyph of rest) {
              step();
              for (const char of glyph.unicode) {
                step();
                if (!/^\s$/u.test(char)) reject();
              }
            }
          if (meaningfulGlyphs > 50_000) reject();
          byOrder.clear();
          const bindings = new Map<TextItem, ItemBinding>();
          let cursor = 0,
            covered = 0;
          for (let i = 0; i < finalPage.items.length; i++) {
            step();
            const item = finalPage.items[i],
              original = pendingItems[i],
              span = pendingSpans[i];
            if (
              !Object.isFrozen(item) ||
              span.outputIndex !== i ||
              span.start !== covered ||
              span.end < span.start ||
              span.end > streamEnd
            )
              reject();
            // Both sides are this reader's own copies; caller objects never enter
            // this comparison or the map. Preserve all enumerable scalar fields.
            const keys = Object.keys(original);
            step();
            if (keys.length !== Object.keys(item).length) reject();
            for (const key of keys) {
              step();
              if (
                (item as unknown as Record<string, unknown>)[key] !==
                (original as unknown as Record<string, unknown>)[key]
              )
                reject();
            }
            let linked = span.start;
            for (const link of span.links) {
              step();
              if (
                link.start !== linked ||
                link.end <= link.start ||
                link.end > span.end ||
                !layouts[link.paintedIndex]
              )
                reject();
              linked = link.end;
            }
            if (linked !== span.end) reject();
            while (cursor < anchorGlyphs.length && anchorGlyphs[cursor].end <= span.start) {
              step();
              cursor++;
            }
            const first = cursor;
            let last = first;
            while (last < anchorGlyphs.length && anchorGlyphs[last].start < span.end) {
              step();
              last++;
            }
            bindings.set(item, { index: i, start: span.start, end: span.end, first, last });
            covered = span.end;
          }
          if (covered !== streamEnd) reject();
          finalItemBindings = bindings;
          boundFinalPage = finalPage;
          pendingItems = undefined;
          pendingSpans = undefined;
        });
        const allowedHazards = new WeakSet<object>();
        const registeredMarkers = new Set<number>(),
          registeredBoundaries = new Set<number>();
        let markersPrepared = false;
        const prepareMarkers = () => {
          if (markersPrepared) return;
          if (!finalHazards) reject();
          const evidence = prepare();
          type VerifiedMarker = Extract<
            ReturnType<BridgePixels["inspectMarker"]>,
            { status: "verified" }
          >;
          const candidates = new Map<
            number,
            {
              inspection: VerifiedMarker;
              hazard: PageStructure["hazards"][number];
            }
          >();
          reserveSource(evidence.geometryById.size * 96 + finalHazards.length * 32);
          const hazardsByOrder = new Map<number, PageStructure["hazards"][number][]>();
          for (const hazard of finalHazards) {
            step();
            if (hazard.reason !== "diagonal_stroke" || hazard.order === undefined) continue;
            const same = hazardsByOrder.get(hazard.order) ?? [];
            same.push(hazard);
            hazardsByOrder.set(hazard.order, same);
          }
          for (const row of evidence.geometryById.values()) {
            step();
            const segment = row.segments[0],
              assessment = evidence.assessments.get(row.paintId);
            if (
              row.segments.length !== 1 ||
              !segment ||
              segment.x0 === segment.x1 ||
              segment.y0 === segment.y1 ||
              row.callOrdinal !== 0 ||
              !row.pen ||
              !assessment ||
              assessment.source.kind !== "geometry-stroke" ||
              assessment.clipLoss !== 0 ||
              assessment.boundaryContact
            )
              continue;
            const hazards = hazardsByOrder.get(row.operatorOrder);
            if (
              hazards?.length !== 1 ||
              hazards[0].bbox.length !== 4 ||
              hazards[0].bbox.some((v, i) => v !== (i < 2 ? 0 : 1))
            )
              continue;
            const args = captured.argsArray[row.operatorOrder] as readonly unknown[];
            if (
              captured.fnArray[row.operatorOrder] !== OPS.constructPath ||
              !Array.isArray(args) ||
              args.length !== 3 ||
              args[0] !== OPS.stroke ||
              !Array.isArray(args[1]) ||
              args[1].length !== 1
            )
              continue;
            const path = args[1][0] as readonly number[],
              bounds = args[2] as readonly number[];
            if (
              !Array.isArray(path) ||
              path.length !== 6 ||
              path[0] !== 0 ||
              path[3] !== 1 ||
              !path.every(Number.isFinite) ||
              !Array.isArray(bounds) ||
              bounds.length !== 4 ||
              bounds[0] !== Math.min(path[1], path[4]) ||
              bounds[1] !== Math.min(path[2], path[5]) ||
              bounds[2] !== Math.max(path[1], path[4]) ||
              bounds[3] !== Math.max(path[2], path[5])
            )
              continue;
            const m = row.pen.sourceTransform;
            if (
              segment.segmentOrdinal !== 0 ||
              segment.x0 !== (m[0] * path[1] + m[2] * path[2] + m[4]) / viewport.width ||
              segment.y0 !== (m[1] * path[1] + m[3] * path[2] + m[5]) / viewport.height ||
              segment.x1 !== (m[0] * path[4] + m[2] * path[5] + m[4]) / viewport.width ||
              segment.y1 !== (m[1] * path[4] + m[3] * path[5] + m[5]) / viewport.height
            )
              continue;
            const l = Math.min(segment.x0, segment.x1),
              r = Math.max(segment.x0, segment.x1),
              t = Math.min(segment.y0, segment.y1),
              b = Math.max(segment.y0, segment.y1);
            const cells: (typeof sourceCells)[number][] = [];
            for (const cell of sourceCells) {
              step();
              if (cell.x0 >= l && cell.x1 <= r && cell.y0 >= t && cell.y1 <= b) {
                cells.push(cell);
                if (cells.length > 2) break;
              }
            }
            if (cells.length < 1 || cells.length > 2 || cells.some((cell) => cell.items.length > 0))
              continue;
            if (cells.length === 1) {
              const c = cells[0];
              if (c.x0 !== l || c.x1 !== r || c.y0 !== t || c.y1 !== b) continue;
            } else {
              const [a, z] = cells;
              const horizontal =
                a.y0 === t &&
                a.y1 === b &&
                z.y0 === t &&
                z.y1 === b &&
                ((a.x0 === l && a.x1 === z.x0 && z.x1 === r) ||
                  (z.x0 === l && z.x1 === a.x0 && a.x1 === r));
              const vertical =
                a.x0 === l &&
                a.x1 === r &&
                z.x0 === l &&
                z.x1 === r &&
                ((a.y0 === t && a.y1 === z.y0 && z.y1 === b) ||
                  (z.y0 === t && z.y1 === a.y0 && a.y1 === b));
              if (!horizontal && !vertical) continue;
            }
            const tiles = cells.map((c) => [c.x0, c.y0, c.x1 - c.x0, c.y1 - c.y0]);
            if (tiles.some((tile) => !rectangleEdges(evidence.edges, tile))) continue;
            let sourceText = false;
            for (const text of structure!.textPaints ?? []) {
              step();
              if (tiles.some((tile) => overlaps(tile, text.bbox))) {
                sourceText = true;
                break;
              }
            }
            if (sourceText) continue;
            const inspection = output.pixels.inspectMarker(row.paintId, tiles);
            if (inspection.status !== "verified" || inspection.markerPaintId !== row.paintId)
              continue;
            if (
              inspection.tiles.length !== tiles.length ||
              inspection.tiles.some(
                (tile, i) => tile.length !== 4 || tile.some((v, j) => v !== tiles[i][j]),
              )
            )
              reject();
            reserveSource(
              128 + (inspection.markerPaintIds.length + inspection.boundaryPaintIds.length) * 64,
            );
            candidates.set(row.paintId, { inspection, hazard: hazards[0] });
          }
          const sameIds = (a: readonly number[], b: readonly number[]) =>
            a.length === b.length &&
            a.every((id, i) => {
              step();
              return id === b[i];
            });
          for (const [id, candidate] of candidates) {
            step();
            const { markerPaintIds, boundaryPaintIds } = candidate.inspection;
            if (
              !markerPaintIds.includes(id) ||
              !markerPaintIds.length ||
              new Set(markerPaintIds).size !== markerPaintIds.length ||
              !boundaryPaintIds.length ||
              new Set(boundaryPaintIds).size !== boundaryPaintIds.length
            )
              reject();
            // Every neighbor must independently pass the reader's real closed-cell,
            // empty-source, single-paint and exact-hazard checks above.
            const complete = markerPaintIds.every((memberId) => {
              step();
              const member = candidates.get(memberId);
              return (
                !!member &&
                sameIds(member.inspection.markerPaintIds, markerPaintIds) &&
                sameIds(member.inspection.boundaryPaintIds, boundaryPaintIds)
              );
            });
            if (!complete) continue;
            const boundaries = boundaryPaintIds.every((boundaryId) => {
              step();
              const row = evidence.assessments.get(boundaryId);
              return (
                evidence.borders.has(boundaryId) &&
                row?.source.kind === "geometry-stroke" &&
                row.clipLoss === 0 &&
                !row.boundaryContact &&
                evidence.effects.get(boundaryId)?.intersectsTextSupport === false
              );
            });
            if (!boundaries) continue;
            registeredMarkers.add(id);
            allowedHazards.add(candidate.hazard);
            for (const boundaryId of boundaryPaintIds) {
              step();
              registeredBoundaries.add(boundaryId);
            }
          }
          markersPrepared = true;
        };
        const unsupportedPixels = (
          boxes: readonly (readonly number[])[],
          blank: boolean,
        ): boolean => {
          if (!Array.isArray(boxes) || boxes.length > 4000) reject();
          prepareMarkers();
          const evidence = prepare(),
            ids = new Set<number>();
          for (const box of boxes)
            for (const channel of ["support", "clipped"] as const)
              pixels.visit(box, channel, (id) => {
                ids.add(id);
              });
          // Blank admission additionally needs an authenticated closed boundary;
          // absence of query hits by itself is never a certificate.
          if (blank && boxes.some((box) => !rectangleEdges(evidence.edges, box))) return true;
          for (const glyph of output.glyphs) {
            const expectedOwner = expectedOwners.get(glyph.operatorOrder);
            const expectedCell =
              expectedOwner?.owner === undefined ? undefined : sourceCells[expectedOwner.owner];
            const expectedRelevant =
              expectedCell &&
              boxes.some((box) =>
                overlaps(box, [
                  expectedCell.x0,
                  expectedCell.y0,
                  expectedCell.x1 - expectedCell.x0,
                  expectedCell.y1 - expectedCell.y0,
                ]),
              );
            const relevant =
              expectedRelevant ||
              expectedOwner?.boxes.some((source) => boxes.some((box) => overlaps(box, source))) ||
              glyph.paints.some(
                (paint) => paint.bbox && boxes.some((box) => overlaps(box, paint.bbox!)),
              ) ||
              (!expectedOwner &&
                (sourceTextBoxes.get(glyph.operatorOrder) ?? []).some((source) =>
                  boxes.some((box) => overlaps(box, source)),
                ));
            if (!relevant) continue;
            if (
              glyph.unicode.trim() &&
              (!expectedOwner || expectedOwner.ambiguous || expectedOwner.owner === undefined)
            )
              return true;
            for (const paint of glyph.paints)
              if (paint.bbox && glyph.unicode.trim()) {
                const actualOwner = uniqueOwner(paint.bbox);
                if (actualOwner === undefined || actualOwner !== expectedOwner?.owner) return true;
              }
            if (!glyph.paints.length && glyph.unicode.trim()) return true;
            for (const paint of glyph.paints) {
              const row = evidence.keys.get(
                `${glyph.operatorOrder}/${glyph.glyphOrdinal}/${paint.callOrdinal}/text-${paint.kind}`,
              );
              const composed =
                !blank &&
                row !== undefined &&
                ((row.source.kind === "text-fill" &&
                  output.pixels.composedText(row.source.paintId) === true) ||
                  ((!row.verified || row.disturbedAt !== null) &&
                    output.pixels.glyphGroupContribution(row.source.paintId) === true));
              if (
                !row ||
                (!row.verified && glyph.unicode.trim() && !composed) ||
                row.clipLoss ||
                row.occludedSameColor ||
                (row.disturbedAt !== null && !composed) ||
                row.boundaryContact
              )
                return true;
              if (blank && paint.bbox && boxes.some((box) => overlaps(box, paint.bbox!)))
                return true;
            }
          }
          for (const id of ids) {
            const row = evidence.assessments.get(id);
            if (!row) reject();
            if (row.source.kind === "text-fill" || row.source.kind === "text-stroke") {
              const composed =
                !blank &&
                ((row.source.kind === "text-fill" &&
                  output.pixels.composedText(row.source.paintId) === true) ||
                  ((!row.verified || row.disturbedAt !== null) &&
                    output.pixels.glyphGroupContribution(row.source.paintId) === true));
              if (
                blank ||
                (!row.verified && !composed) ||
                row.clipLoss ||
                row.occludedSameColor ||
                (row.disturbedAt !== null && !composed) ||
                row.boundaryContact
              )
                return true;
              continue;
            }
            // Only independently registered markers and their fully registered
            // native group boundaries use snapshot equivalence. Glyph and all
            // other paint predicates below retain their original strict policy.
            if (registeredMarkers.has(id) || registeredBoundaries.has(id)) continue;
            const effect = evidence.effects.get(id);
            const geometryRow = evidence.geometryById.get(id),
              pen = geometryRow?.pen;
            // This is the already source/native-joined pinned minimum-width
            // branch, not a general allowance for raster width or near borders.
            const minimumBorder =
              row.source.kind === "geometry-stroke" &&
              pen?.minimumDeviceStroke === true &&
              ((geometryRow?.segments.length === 1 &&
                (pen.lineCap === "butt" || pen.lineCap === "round" || pen.lineCap === "square")) ||
                (evidence.minimumRectangles.has(id) && pen.lineCap === "butt")) &&
              pen.lineJoin === "miter" &&
              pen.dash.length === 0 &&
              pen.sourceTransform.length === 6 &&
              pen.nativeTransform.length === 6 &&
              pen.sourceTransform[1] === 0 &&
              pen.sourceTransform[2] === 0 &&
              Math.abs(pen.sourceTransform[0]) > 0 &&
              Math.abs(pen.sourceTransform[0]) === Math.abs(pen.sourceTransform[3]) &&
              pen.sourceTransform.every((value, index) => value === pen.nativeTransform[index]) &&
              !row.clipLoss &&
              !row.boundaryContact &&
              !row.occludedSameColor &&
              row.disturbedAt === null &&
              effect?.intersectsTextSupport === false;
            if (
              row.source.kind === "geometry-stroke" &&
              evidence.borders.has(id) &&
              !row.clipLoss &&
              (minimumBorder || !pixels.hasStrokeInteriorPixels(id, boxes))
            )
              continue;
            if (
              row.source.kind === "geometry-fill" &&
              effect?.changedPixels === 0 &&
              effect.intersectsEarlierTextSupport === false &&
              row.clipLoss === 0
            )
              continue;
            return true;
          }
          return false;
        };
        const unsupportedSemanticAnchor = (items: readonly TextItem[]): boolean => {
          if (
            !boundFinalPage ||
            !finalItemBindings ||
            !finalHazards ||
            pageSession.pages[number - 1] !== boundFinalPage ||
            registry.get(boundFinalPage)?.session !== pageSession
          )
            reject();
          if (!Array.isArray(items)) reject();
          const lengthDescriptor = Object.getOwnPropertyDescriptor(items, "length");
          const length = lengthDescriptor?.value;
          if (
            !lengthDescriptor ||
            !Object.hasOwn(lengthDescriptor, "value") ||
            !Number.isSafeInteger(length) ||
            length < 1 ||
            length > 50_000
          )
            reject();
          if (++queries > 100_000) throw new Error("PDF_INK_GEOMETRY_LIMIT");
          reserveSource(128 + length * 32);
          const selected: ItemBinding[] = [];
          let previous = -1;
          for (let i = 0; i < length; i++) {
            step();
            const descriptor = Object.getOwnPropertyDescriptor(items, String(i));
            if (!descriptor || !Object.hasOwn(descriptor, "value")) reject();
            // Do not read text/geometry/getters of an unregistered object.
            const binding = finalItemBindings.get(descriptor.value);
            if (!binding || binding.index <= previous) reject();
            previous = binding.index;
            selected.push(binding);
          }
          const evidence = prepare();
          let current = -1,
            covered = -1,
            meaningful = false;
          const checkGlyph = (glyph: AnchorGlyph): boolean => {
            step();
            if (!glyph.paints.length) return true;
            for (const paint of glyph.paints) {
              step();
              reserveSource(128); // bounded temporary tuple key, before interpolation
              const row = evidence.keys.get(
                `${glyph.order}/${glyph.ordinal}/${paint.callOrdinal}/text-${paint.kind}`,
              );
              if (
                !row ||
                row.source.operatorOrder !== glyph.order ||
                row.source.glyphOrdinal !== glyph.ordinal ||
                row.source.callOrdinal !== paint.callOrdinal ||
                row.source.kind !== `text-${paint.kind}` ||
                row.paintId !== row.source.paintId ||
                !paint.bbox
              )
                return true;
              const contributes =
                (row.source.kind === "text-fill" &&
                  output.pixels.composedText(row.source.paintId) === true) ||
                ((!row.verified || row.disturbedAt !== null) &&
                  output.pixels.glyphGroupContribution(row.source.paintId) === true);
              if (
                (!row.verified && !contributes) ||
                (row.disturbedAt !== null && !contributes) ||
                row.clipLoss ||
                row.occludedSameColor ||
                row.boundaryContact
              )
                return true;
            }
            for (const hazard of finalHazards!) {
              step();
              if (hazard.order === glyph.order || overlaps(hazard.bbox, glyph.box)) {
                prepareMarkers();
                if (!allowedHazards.has(hazard)) return true;
              }
            }
            return false;
          };
          for (const binding of selected) {
            step();
            for (let i = binding.first; i < binding.last; i++) {
              step();
              const glyph = anchorGlyphs[i];
              const left = Math.max(binding.start, glyph.start),
                right = Math.min(binding.end, glyph.end);
              if (left >= right) continue;
              meaningful = true;
              if (current !== i) {
                if (current >= 0 && covered !== anchorGlyphs[current].end) reject();
                if (i <= current || left !== glyph.start) reject();
                current = i;
                covered = left;
              }
              if (left !== covered) reject();
              covered = right;
              if (covered === glyph.end && checkGlyph(glyph)) return true;
            }
          }
          if (!meaningful || current < 0 || covered !== anchorGlyphs[current].end) reject();
          return false;
        };
        const ink = Object.freeze({
          get glyphs() {
            return guarded(() => numeric.glyphs);
          },
          get ink() {
            return guarded(() => guardedIndex(actualInk));
          },
          get opaque() {
            return guarded(() => guardedIndex(opaque));
          },
          get visibleText() {
            return guarded(() => guardedIndex(visibleText));
          },
          get budget() {
            return guarded(() => budget);
          },
          get pixels() {
            return guarded(() => pixels);
          },
          hasUnsupportedSemanticAnchor(items: readonly TextItem[]): boolean {
            return guarded(() => {
              output.pixels.assertCurrentSourceFonts(sourceFontAccounting);
              const result = unsupportedSemanticAnchor(items);
              output.pixels.assertCurrentSourceFonts(sourceFontAccounting);
              return result;
            });
          },
          hasUnsupportedSourceHazard(hazard: PageStructure["hazards"][number]): boolean {
            return guarded(() => {
              prepareMarkers();
              return !allowedHazards.has(hazard);
            });
          },
          hasUnsupportedBlankPaint(boxes: readonly (readonly number[])[]): boolean {
            return guarded(() => unsupportedPixels(boxes, true));
          },
          hasUnsupportedProtectedPaint(protectedBoxes: readonly (readonly number[])[]): boolean {
            return guarded(() => {
              if (occlusionAttempted) reject();
              occlusionAttempted = true;
              return unsupportedPixels(protectedBoxes, false);
            });
          },
        });
        registrations.push({ originalPage: page, number, source: captured, viewport, ink });
      } else if (structured) {
        let canvas: HTMLCanvasElement | undefined, task: ReturnType<typeof page.render> | undefined;
        let settled = false,
          cancelled = false;
        const cancel = () => {
          if (task && !settled && !cancelled) {
            cancelled = true;
            try {
              task.cancel();
            } catch {
              /* Still await settlement. */
            }
          }
        };
        try {
          canvas = ownerDocument.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const context = canvas.getContext("2d");
          if (!context || canvas.ownerDocument !== ownerDocument || context.canvas !== canvas)
            reject();
          signal.addEventListener("abort", cancel, { once: true });
          check();
          task = page.render({
            canvas,
            canvasContext: context,
            viewport: actualViewport,
            recordOperations: true,
          });
          if (!task || !task.promise || typeof task.cancel !== "function") reject();
          if (signal.aborted) cancel();
          try {
            await task.promise;
          } finally {
            settled = true;
          }
          check();
          const boxes = page.recordedBBoxes;
          if (!boxes) reject();
          structure = collectPageStructure(captured, { page: number, ...viewport }, OPS, boxes);
        } finally {
          cancel();
          if (task && !settled)
            try {
              await task.promise;
            } catch {
              /* The read error is sanitized outside. */
            }
          signal.removeEventListener("abort", cancel);
          let releaseFailed = false;
          if (canvas)
            for (const axis of ["width", "height"] as const)
              try {
                canvas[axis] = 0;
              } catch {
                releaseFailed = true;
              }
          if (releaseFailed) reject();
        }
      }
      check();
      if (
        actualViewport.width !== viewport.width ||
        actualViewport.height !== viewport.height ||
        Array.from(actualViewport.transform).some((value, i) => value !== viewport.transform[i])
      )
        reject();
      if (structure) {
        const painted = paintedTextItems(captured, structure, OPS.showText);
        paintedCharacters += painted.reduce((sum, item) => sum + item.text.length, 0);
        if (paintedCharacters > 50_000) throw new Error("PDF_TEXT_LIMIT");
        const compare = (value: string) => value.normalize("NFC").replace(/\s/gu, "");
        const sourceText = content.items
          .flatMap((item) => ("str" in item ? [item.str] : []))
          .join("");
        if (compare(sourceText) !== compare(painted.map((item) => item.text).join(""))) reject();
        textPage.structure = structure;
      }
      pages.push(textPage);
    }
    check();
    if (native)
      for (let i = 0; i < pages.length; i++) {
        const page = pages[i];
        const cells = closedCells(page.page, page.structure!.rules, page.items);
        if (!cells) reject();
        if (!reconcileNativeItems[i]) reject();
        page.items = reconcileNativeItems[i](page.items, cells);
      }
    const finalPages = owned(pages);
    session.pages = finalPages;
    if (native) {
      if (registrations.length !== count) reject();
      if (bindFinalHazards.length !== count || bindFinalItems.length !== count) reject();
      for (let i = 0; i < count; i++) {
        bindFinalHazards[i](finalPages[i]);
        bindFinalItems[i](finalPages[i]);
        registry.set(finalPages[i], {
          ...registrations[i],
          session,
          generation: session.generation,
          document,
        });
      }
      session.complete = true;
      assertObservedPageSet(finalPages);
    }
    let result: ParseResult, diagnostics: ReturnType<typeof buildDiagnostics>;
    try {
      result = parseRecord(finalPages, selected);
      diagnostics = buildDiagnostics(finalPages, result);
    } catch (error) {
      const safe = scrub(error);
      if (
        [
          "PDF_INK_GEOMETRY_LIMIT",
          "PDF_GEOMETRY_LIMIT",
          "PDF_TEXT_LIMIT",
          "PDF_RASTER_LIMIT",
        ].includes(safe.message)
      )
        throw safe;
      throw new Error(PARSE_ERROR);
    }
    check();
    return { ...result, diagnostics };
  };
  return {
    async read(document, context, signal) {
      if (started || disposed) return reject();
      started = true;
      const abort = () => controller?.abort();
      try {
        if (!signal || typeof signal.addEventListener !== "function") reject();
        controller = new AbortController();
        controller.signal.addEventListener("abort", disposeBindings, { once: true });
        signal.addEventListener("abort", abort, { once: true });
        detachAbort = () => signal.removeEventListener("abort", abort);
        if (signal.aborted) controller.abort();
        pending = run(document, context, controller.signal);
        return await pending;
      } catch (error) {
        if (session) session.active = false;
        controller?.abort();
        try {
          bridge?.dispose();
        } catch {
          /* Already revoked. */
        }
        throw scrub(error);
      } finally {
        try {
          // Issued native capabilities retain the caller's abort lifetime until
          // destroy; protocol-only reads need no listener after completion.
          if (!session?.active || !session.complete) {
            detachAbort?.();
            detachAbort = undefined;
          }
        } catch (error) {
          if (session) session.active = false;
          throw scrub(error);
        }
      }
    },
    destroy() {
      if (closing) return closing;
      disposed = true;
      disposeBindings();
      if (session) session.active = false;
      controller?.abort();
      detachAbort?.();
      detachAbort = undefined;
      closing = (async () => {
        await pending?.catch(() => undefined);
        try {
          bridge?.dispose();
          observer?.dispose();
        } catch (error) {
          throw scrub(error);
        }
      })();
      return closing;
    },
  };
}
export function requireObservedInk(page: TextPage): Readonly<VerifiedPageInk> | undefined {
  try {
    return registration(page)?.ink;
  } catch (error) {
    throw scrub(error);
  }
}
export function assertObservedPageSet(pages: readonly TextPage[]): void {
  try {
    if (!Array.isArray(pages) || !pages.length || pages.length > 40) reject();
    const first = registration(pages[0]);
    if (!first || first.session.pages.length !== pages.length) reject();
    for (let index = 0; index < pages.length; index++) {
      const entry = registration(pages[index]);
      if (
        !entry ||
        entry.session !== first.session ||
        entry.generation !== first.generation ||
        entry.number !== index + 1 ||
        first.session.pages[index] !== pages[index]
      )
        reject();
    }
  } catch (error) {
    throw scrub(error);
  }
}
