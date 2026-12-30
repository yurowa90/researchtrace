import type { LocalBlock } from "./local-candidate";

export type LocalAnalysisAddress = {
  blockId: string;
  row?: number;
  col?: number;
  start?: number;
  end?: number;
};
export type LocalAnalysisRange = { start: number; end: number };
export type LocalAnalysisTarget = {
  blockIndex: number;
  cellIndex: number;
  range: LocalAnalysisRange | null;
};

const states: Record<string, string> = {
  value: "추출값",
  missing: "누락",
  invalid: "형식 오류",
  ambiguous: "판별 유보",
  "not-applicable": "해당 없음",
  "not-calculated": "미산출",
};

/** Display only: retain raw tokens and never promote a non-value state. */
export function describeLocalField(field: { state: string; value: unknown; raw: string }) {
  const value =
    field.state !== "value"
      ? ""
      : field.value !== null && typeof field.value === "object"
        ? Object.entries(field.value)
            .map(([key, value]) => key + ": " + String(value))
            .join(", ")
        : String(field.value);
  return {
    state: Object.hasOwn(states, field.state) ? states[field.state] : field.state,
    value,
    raw: field.raw === "" ? "(빈 칸)" : field.raw,
  };
}

const offset = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** Resolve extraction input addresses, never PDF coordinates or source authority. */
export function resolveLocalAnalysisTarget(
  blocks: readonly Pick<LocalBlock, "id" | "json">[],
  input: unknown,
): LocalAnalysisTarget | null {
  try {
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    const descriptors = Object.getOwnPropertyDescriptors(input);
    for (const key of ["blockId", "row", "col", "start", "end"])
      if (descriptors[key] && !Object.hasOwn(descriptors[key], "value")) return null;
    const id = descriptors.blockId?.value;
    if (typeof id !== "string") return null;
    const matches = blocks.flatMap((block, index) => (block.id === id ? [index] : []));
    if (matches.length !== 1) return null;
    const blockIndex = matches[0];
    const raw = JSON.parse(blocks[blockIndex].json);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const hasRow = Object.hasOwn(descriptors, "row"),
      hasCol = Object.hasOwn(descriptors, "col"),
      hasStart = Object.hasOwn(descriptors, "start"),
      hasEnd = Object.hasOwn(descriptors, "end");
    if (hasRow !== hasCol || hasStart !== hasEnd) return null;
    let cellIndex = 0,
      text: string;
    if (raw.type === "table") {
      if (!hasRow || !Array.isArray(raw.table?.cells)) return null;
      const cells: { row: number; col: number; text: string }[] = [];
      for (let row = 0; row < raw.table.cells.length; row++) {
        const values = raw.table.cells[row];
        if (!Array.isArray(values)) return null;
        for (let col = 0; col < values.length; col++) {
          if (typeof values[col]?.text !== "string") return null;
          cells.push({ row, col, text: values[col].text });
        }
      }
      const row = descriptors.row.value,
        col = descriptors.col.value;
      if (!offset(row) || !offset(col)) return null;
      cellIndex = cells.findIndex((cell) => cell.row === row && cell.col === col);
      if (cellIndex < 0 || !cells[cellIndex]) return null;
      text = cells[cellIndex].text;
    } else {
      if (hasRow || typeof raw.text !== "string") return null;
      text = raw.text;
    }
    let range: LocalAnalysisRange | null = null;
    if (hasStart) {
      const start = descriptors.start.value,
        end = descriptors.end.value;
      if (!offset(start) || !offset(end) || start > end || end > text.length) return null;
      range = { start, end };
    }
    return { blockIndex, cellIndex, range };
  } catch {
    return null;
  }
}

/** Slice raw UTF-16 offsets before display escaping or normalization. */
export function splitLocalAnalysisText(text: string, range: LocalAnalysisRange) {
  if (
    !offset(range.start) ||
    !offset(range.end) ||
    range.start > range.end ||
    range.end > text.length
  )
    return null;
  return {
    before: text.slice(0, range.start),
    selected: text.slice(range.start, range.end),
    after: text.slice(range.end),
  };
}
