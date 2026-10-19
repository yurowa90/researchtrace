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
  reconcileCellTextItems,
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
    const budget = createInkGeometryBudget();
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
            structure = collectPageStructure(captured, { page: number, ...viewport }, OPS, boxes);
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
          hasUnsupportedProtectedPaint(protectedBoxes: readonly (readonly number[])[]): boolean {
            return guarded(() => {
              // Every live attempt is consumed before validating protected boxes.
              if (occlusionAttempted) reject();
              occlusionAttempted = true;
              check();
              if (!Array.isArray(protectedBoxes) || protectedBoxes.length > 4000) reject();
              const boxes = owned(protectedBoxes);
              const protectedIndex = index(boxes.map((bbox) => ({ order: 0, bbox })));
              for (const paint of sourcePaints)
                if (
                  protectedIndex.intersectsAnySource(paint.bbox) &&
                  !visibleText.intersectsAnySource(paint.bbox)
                )
                  return true;
              for (const glyph of numeric.glyphs)
                for (const paint of glyph.paints)
                  if (
                    paint.bbox !== null &&
                    protectedIndex.intersectsAny(paint.bbox) &&
                    opaque.intersectsAny(paint.bbox, glyph.order)
                  )
                    return true;
              return false;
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
        page.items = reconcileCellTextItems(page.items, layoutPages[i], cells);
      }
    const finalPages = owned(pages);
    session.pages = finalPages;
    if (native) {
      if (registrations.length !== count) reject();
      for (let i = 0; i < count; i++)
        registry.set(finalPages[i], {
          ...registrations[i],
          session,
          generation: session.generation,
          document,
        });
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
