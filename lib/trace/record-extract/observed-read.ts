// API scaffold for independent protocol RED tests. No proof registration exists yet.
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { ParseContext, ParseResult, TextPage } from "./parse";
import type { buildDiagnostics } from "./diagnostics";
import type { InkGeometryBudget, InkOcclusionIndex } from "./ink-occlusion";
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
export type VerifiedPageInk = {
  readonly glyphs: readonly NumericObservedGlyph[];
  readonly ink: InkOcclusionIndex;
  readonly opaque: InkOcclusionIndex;
  readonly visibleText: InkOcclusionIndex;
  readonly budget: InkGeometryBudget;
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
export function createObservedRecordReader(
  ownerDocument: Document,
  runtime: PinnedPdfRuntime,
): ObservedRecordReader {
  void ownerDocument;
  void runtime;
  throw new Error("PDF_OBSERVED_READ_NOT_VERIFIED");
}
export function requireObservedInk(page: TextPage): Readonly<VerifiedPageInk> | undefined {
  void page;
  throw new Error("PDF_OBSERVED_READ_NOT_VERIFIED");
}
export function assertObservedPageSet(pages: readonly TextPage[]): void {
  void pages;
  throw new Error("PDF_OBSERVED_READ_NOT_VERIFIED");
}
