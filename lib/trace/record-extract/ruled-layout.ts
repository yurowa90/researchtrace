import { fragments, linesForPage } from "./layout";
import type { TextItem } from "./layout";
import type { PageRule } from "./pdf-structure";

export type RuledCell = {
  page: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  items: TextItem[];
};
const EPS = 1e-7;
export const near = (a: number, b: number) => Math.abs(a - b) <= EPS;
export const cellBox = (cell: RuledCell): [number, number, number, number] => [
  cell.x0,
  cell.y0,
  cell.x1 - cell.x0,
  cell.y1 - cell.y0,
];
export const intersects = (a: readonly number[], b: readonly number[]) =>
  a[0] < b[0] + b[2] - EPS &&
  a[0] + a[2] > b[0] + EPS &&
  a[1] < b[1] + b[3] - EPS &&
  a[1] + a[3] > b[1] + EPS;
export const containsItem = (cell: RuledCell, item: TextItem) =>
  item.x >= cell.x0 - EPS &&
  item.x + item.width <= cell.x1 + EPS &&
  item.y >= cell.y0 - EPS &&
  item.y + item.height <= cell.y1 + EPS;
export const cellText = (cell: RuledCell) =>
  linesForPage(cell.page, cell.items)
    .map((line) =>
      fragments(line.items)
        .map((item) => item.text)
        .join(" ")
        .trim(),
    )
    .join("\n")
    .trim();

type Edge = { at: number; start: number; end: number };
const unique = (values: number[]) =>
  [...new Set(values)]
    .sort((a, b) => a - b)
    .filter((value, index, sorted) => index === 0 || !near(value, sorted[index - 1]));
function covered(edges: readonly Edge[], at: number, start: number, end: number) {
  let cursor = start;
  for (const edge of edges.filter((edge) => near(edge.at, at)).sort((a, b) => a.start - b.start)) {
    if (edge.end < cursor - EPS) continue;
    if (edge.start > cursor + EPS) return false;
    cursor = Math.max(cursor, edge.end);
    if (cursor >= end - EPS) return true;
  }
  return false;
}

/** Recover minimal closed cells from direction-independent, axis-aligned rules. */
export function closedCells(
  page: number,
  rules: readonly PageRule[],
  items: readonly TextItem[],
): RuledCell[] | null {
  const horizontal: Edge[] = [],
    vertical: Edge[] = [];
  for (const rule of rules) {
    if (!rule || typeof rule !== "object") return null;
    if (![rule.x0, rule.x1, rule.y0, rule.y1].every((n) => Number.isFinite(n) && n >= 0 && n <= 1))
      return null;
    if (near(rule.y0, rule.y1) && !near(rule.x0, rule.x1))
      horizontal.push({
        at: rule.y0,
        start: Math.min(rule.x0, rule.x1),
        end: Math.max(rule.x0, rule.x1),
      });
    else if (near(rule.x0, rule.x1) && !near(rule.y0, rule.y1))
      vertical.push({
        at: rule.x0,
        start: Math.min(rule.y0, rule.y1),
        end: Math.max(rule.y0, rule.y1),
      });
    else return null;
  }
  const xs = unique(vertical.map((edge) => edge.at)),
    ys = unique(horizontal.map((edge) => edge.at));
  if (xs.length > 160 || ys.length > 320) return null;
  const cells: RuledCell[] = [];
  let attempts = 0;
  for (const x0 of xs)
    for (const y0 of ys) {
      if (
        !horizontal.some(
          (edge) => near(edge.at, y0) && edge.start <= x0 + EPS && edge.end > x0 + EPS,
        )
      )
        continue;
      if (
        !vertical.some((edge) => near(edge.at, x0) && edge.start <= y0 + EPS && edge.end > y0 + EPS)
      )
        continue;
      for (const x1 of xs.filter((x) => x > x0 + EPS)) {
        if (!covered(horizontal, y0, x0, x1)) break;
        for (const y1 of ys.filter((y) => y > y0 + EPS)) {
          if (++attempts > 2_000_000) return null;
          if (!covered(vertical, x0, y0, y1)) break;
          if (!covered(vertical, x1, y0, y1) || !covered(horizontal, y1, x0, x1)) continue;
          if (xs.some((x) => x > x0 + EPS && x < x1 - EPS && covered(vertical, x, y0, y1)))
            continue;
          if (ys.some((y) => y > y0 + EPS && y < y1 - EPS && covered(horizontal, y, x0, x1)))
            continue;
          cells.push({ page, x0, y0, x1, y1, items: [] });
          if (cells.length > 4000) return null;
          break;
        }
      }
    }
  if (cells.length * items.length > 5_000_000) return null;
  for (const item of items) {
    const owners = cells.filter((cell) => containsItem(cell, item));
    if (owners.length > 1) return null;
    if (owners.length === 1) owners[0].items.push(item);
  }
  return cells.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
}
