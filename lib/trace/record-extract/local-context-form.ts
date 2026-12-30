import type { LocalBlock } from "./local-candidate";

export type LocalContextFormKind = "grade" | "attendance";
export type LocalContextTableKind = "main" | "career" | "sports" | "liberal" | "attendance";
export type LocalContextFormAction =
  | { type: "reset" }
  | { type: "curriculum"; value: 2015 | 2022 | null }
  | { type: "table"; blockId: string; value: LocalContextTableKind | null };
type Blocks = readonly Pick<LocalBlock, "id" | "type">[];
type Ready = {
  status: "ready";
  tableKinds: Record<string, LocalContextTableKind>;
};
export type LocalContextFormView =
  { status: "empty" | "locked" } | (Ready & { curriculum: 2015 | 2022 | null }) | Ready;
const BYTE_LIMIT = 65_536;
const idPattern = /^p[1-9]\d*-b(?:0|[1-9]\d*)$/u;
const gradeKinds = ["main", "career", "sports", "liberal"];
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const fits = (value: string) => new TextEncoder().encode(value).byteLength <= BYTE_LIMIT;
const isKind = (value: unknown, kind: LocalContextFormKind) =>
  kind === "grade" ? gradeKinds.includes(value as string) : value === "attendance";
const tableIds = (blocks: Blocks) =>
  new Set(
    blocks
      .filter((block) => block.type === "table" && idPattern.test(block.id))
      .map((block) => block.id),
  );

/** A lossless editing subset, not a replacement for any analysis parser. */
export function readLocalContextForm(
  raw: string | null,
  kind: LocalContextFormKind,
  blocks: Blocks,
): LocalContextFormView {
  if (raw === null) return { status: "empty" };
  if (typeof raw !== "string" || !fits(raw) || !["grade", "attendance"].includes(kind))
    return { status: "locked" };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!object(parsed) || !Object.hasOwn(parsed, "tableKinds") || !object(parsed.tableKinds))
      return { status: "locked" };
    const allowed = kind === "grade" ? ["curriculum", "tableKinds"] : ["tableKinds"];
    if (Object.keys(parsed).some((key) => !allowed.includes(key))) return { status: "locked" };
    const curriculum = Object.hasOwn(parsed, "curriculum") ? parsed.curriculum : null;
    if (kind === "grade" && curriculum !== null && curriculum !== 2015 && curriculum !== 2022)
      return { status: "locked" };
    const ids = tableIds(blocks);
    for (const [id, value] of Object.entries(parsed.tableKinds))
      if (!idPattern.test(id) || !ids.has(id) || !isKind(value, kind)) return { status: "locked" };
    // All admitted strings are fixed ASCII keys/kinds/IDs without whitespace.
    // After shape validation this also detects duplicate keys, escapes and
    // alternate numeric spellings without normalizing advanced input.
    if (raw.replace(/[ \t\r\n]/g, "") !== JSON.stringify(parsed)) return { status: "locked" };
    const tableKinds = { ...parsed.tableKinds } as Record<string, LocalContextTableKind>;
    return kind === "grade"
      ? { status: "ready", curriculum: curriculum as 2015 | 2022 | null, tableKinds }
      : { status: "ready", tableKinds };
  } catch {
    return { status: "locked" };
  }
}

/** Refused and no-op edits return the exact original primitive string. */
export function changeLocalContextForm(
  raw: string | null,
  kind: LocalContextFormKind,
  blocks: Blocks,
  action: LocalContextFormAction,
): string | null {
  if (!["grade", "attendance"].includes(kind) || !action) return raw;
  if (action.type === "reset")
    return kind === "grade" ? '{"curriculum":null,"tableKinds":{}}' : '{"tableKinds":{}}';
  const view = readLocalContextForm(raw, kind, blocks);
  if (view.status !== "ready") return raw;
  let curriculum = "curriculum" in view ? view.curriculum : null;
  const selected = new Map(Object.entries(view.tableKinds));
  if (action.type === "curriculum") {
    if (
      kind !== "grade" ||
      (action.value !== null && action.value !== 2015 && action.value !== 2022) ||
      curriculum === action.value
    )
      return raw;
    curriculum = action.value;
  } else if (action.type === "table") {
    if (
      typeof action.blockId !== "string" ||
      !tableIds(blocks).has(action.blockId) ||
      (action.value !== null && !isKind(action.value, kind))
    )
      return raw;
    if (action.value === null) {
      if (!selected.has(action.blockId)) return raw;
      selected.delete(action.blockId);
    } else {
      if (selected.get(action.blockId) === action.value) return raw;
      selected.set(action.blockId, action.value);
    }
  } else return raw;
  const tableKinds = Object.fromEntries(
    blocks
      .filter((block) => selected.has(block.id))
      .map((block) => [block.id, selected.get(block.id)]),
  );
  const next = JSON.stringify(kind === "grade" ? { curriculum, tableKinds } : { tableKinds });
  return fits(next) ? next : raw;
}
