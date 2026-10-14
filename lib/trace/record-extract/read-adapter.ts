import type { ParseContext, TextPage } from "./parse";
import type { PageStructure } from "./pdf-structure";
import { labelKey } from "./layout";

type Operators = { fnArray: readonly unknown[]; argsArray: readonly unknown[] };
const numericCopy = (value: unknown): number[] => {
  if (!Array.isArray(value) && !(ArrayBuffer.isView(value) && !(value instanceof DataView)))
    throw new Error("PDF_GEOMETRY_NOT_CAPTURED");
  const values = value as ArrayLike<unknown>;
  if (values.length > 1_000_000) throw new Error("PDF_GEOMETRY_LIMIT");
  const copy = Array.from(values);
  if (!copy.every((entry) => typeof entry === "number" && Number.isFinite(entry)))
    throw new Error("PDF_GEOMETRY_NOT_CAPTURED");
  return copy as number[];
};

/** The pinned renderer replaces encoded paths with Path2D; freeze them first. */
export function snapshotPdfOperators(source: Operators, constructPath: number): Operators {
  if (source.fnArray.length !== source.argsArray.length || source.fnArray.length > 200_000)
    throw new Error("PDF_GEOMETRY_LIMIT");
  return {
    fnArray: [...source.fnArray],
    argsArray: source.argsArray.map((args, index) => {
      if (source.fnArray[index] !== constructPath) return args;
      if (!Array.isArray(args) || !Array.isArray(args[1]))
        throw new Error("PDF_GEOMETRY_NOT_CAPTURED");
      return [
        args[0],
        args[1].map(numericCopy),
        args[2] === undefined || args[2] === null ? args[2] : numericCopy(args[2]),
      ];
    }),
  };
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
