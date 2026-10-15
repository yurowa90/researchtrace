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
/** A text selection keeps its visible closed-cell owner; it is not a new cell. */
export type RuledSelection = { owner: RuledCell; items: TextItem[] };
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
export const ruledText = (page: number, items: readonly TextItem[]) =>
  linesForPage(page, items)
    .map((line) =>
      fragments(line.items)
        .map((item) => item.text)
        .join(" ")
        .trim(),
    )
    .join("\n")
    .trim();
export const cellText = (cell: RuledCell) => ruledText(cell.page, cell.items);

const singleLine = (items: readonly TextItem[]) => {
  if (!items.length) return false;
  const sorted = [...items].sort((a, b) => a.x - b.x);
  const height = Math.max(...items.map((item) => item.height));
  return (
    Math.max(...items.map((item) => item.y)) - Math.min(...items.map((item) => item.y)) <=
      height * 0.3 + EPS &&
    sorted.every(
      (item, index) => index === 0 || item.x >= sorted[index - 1].x + sorted[index - 1].width - EPS,
    )
  );
};
const verticalBounds = (items: readonly TextItem[]) => {
  const top = Math.min(...items.map((item) => item.y)),
    bottom = Math.max(...items.map((item) => item.y + item.height));
  return { top, height: bottom - top, center: (top + bottom) / 2 };
};
const alignedGroup = (page: number, items: readonly TextItem[], anchor: readonly TextItem[]) => {
  const lines = linesForPage(page, items);
  if (!lines.length || lines.length > 2 || lines.some((line) => !singleLine(line.items)))
    return false;
  const subject = verticalBounds(anchor),
    group = verticalBounds(items),
    bounds = lines.map((line) => verticalBounds(line.items));
  if (
    Math.abs(group.center - subject.center) >
    Math.min(subject.height, ...bounds.map((line) => line.height)) * 0.3 + EPS
  )
    return false;
  if (bounds.length === 2) {
    const gap = bounds[1].top - bounds[0].top,
      height = Math.max(...bounds.map((line) => line.height));
    if (gap < height - EPS || gap > height * 1.5 + EPS) return false;
  }
  return true;
};

function legacyCourseRows(
  owners: readonly RuledCell[],
  distributionColumn: number,
  remarkColumn?: number,
): RuledSelection[][] | null {
  const subject = owners[2];
  const subjects = linesForPage(subject.page, subject.items);
  if (subjects.length < 2 || subjects.length > 200 || !singleLine(owners[0].items)) return null;
  if (
    owners.some(
      (owner, index) =>
        owner.page !== subject.page ||
        (index === 0
          ? owner.y0 > subject.y0 + EPS || owner.y1 < subject.y1 - EPS
          : !near(owner.y0, subject.y0) || !near(owner.y1, subject.y1)),
    ) ||
    subjects.some((line) => !singleLine(line.items))
  )
    return null;
  const centers = subjects.map((line) => {
    const top = Math.min(...line.items.map((item) => item.y));
    const bottom = Math.max(...line.items.map((item) => item.y + item.height));
    return (top + bottom) / 2;
  });
  const boundaries = [
    subject.y0,
    ...centers.slice(1).map((center, index) => (centers[index] + center) / 2),
    subject.y1,
  ];
  const rows: RuledSelection[][] = [];
  for (const [index, anchor] of subjects.entries()) {
    const selections = owners.map((owner, column) => ({
      owner,
      items:
        column === 0
          ? owner.items
          : owner.items.filter(
              (item) =>
                item.y >= boundaries[index] - EPS &&
                item.y + item.height <= boundaries[index + 1] + EPS,
            ),
    }));
    if (
      selections[2].items.length !== anchor.items.length ||
      selections.some((selection, column) => {
        if (column === 1) return !alignedGroup(subject.page, selection.items, anchor.items);
        if (column === remarkColumn)
          return (
            selection.items.length > 0 && !alignedGroup(subject.page, selection.items, anchor.items)
          );
        if (column === 0 || column === distributionColumn || !selection.items.length) return false;
        const all = [...anchor.items, ...selection.items];
        return (
          !singleLine(selection.items) ||
          Math.max(...all.map((item) => item.y)) - Math.min(...all.map((item) => item.y)) >
            Math.max(...all.map((item) => item.height)) * 0.3 + EPS
        );
      })
    )
      return null;
    rows.push(selections);
  }
  // A cross-band or leftover token must never disappear from a successful scope.
  if (
    owners.some((owner, column) => {
      if (column === 0) return false;
      const selected = rows.flatMap((row) => row[column].items);
      return (
        selected.length !== owner.items.length || new Set(selected).size !== owner.items.length
      );
    })
  )
    return null;
  return rows;
}

function anchoredCourseRows(
  owners: readonly RuledCell[],
  distributionColumn: number,
  anchorColumns: readonly [number, number],
  remarkColumn?: number,
): RuledSelection[][] | null {
  if (
    anchorColumns.length !== 2 ||
    anchorColumns[0] === anchorColumns[1] ||
    anchorColumns.some(
      (column) =>
        !Number.isInteger(column) ||
        column < 3 ||
        column >= owners.length ||
        column === distributionColumn,
    )
  )
    return null;
  const subject = owners[2];
  const [credits, achievements] = anchorColumns.map((column) =>
    linesForPage(subject.page, owners[column].items),
  );
  if (
    credits.length < 1 ||
    credits.length > 200 ||
    credits.length !== achievements.length ||
    [credits, achievements].some((lines) =>
      lines.some((line, index) => {
        if (!singleLine(line.items)) return true;
        if (index === 0) return false;
        const previous = verticalBounds(lines[index - 1].items);
        return previous.top + previous.height > verticalBounds(line.items).top + EPS;
      }),
    )
  )
    return null;
  const aligned = (a: readonly TextItem[], b: readonly TextItem[]) => {
    const first = verticalBounds(a),
      second = verticalBounds(b);
    return (
      Math.abs(first.center - second.center) <= Math.min(first.height, second.height) * 0.3 + EPS
    );
  };
  const anchors: TextItem[][] = [];
  for (const [index, credit] of credits.entries()) {
    const matches = achievements.filter((achievement) => aligned(credit.items, achievement.items));
    if (
      matches.length !== 1 ||
      matches[0] !== achievements[index] ||
      credits.filter((other) => aligned(other.items, matches[0].items)).length !== 1
    )
      return null;
    anchors.push([...credit.items, ...matches[0].items]);
  }
  const centers = anchors.map((items) => verticalBounds(items).center);
  const boundaries = [
    subject.y0,
    ...centers.slice(1).map((center, index) => (centers[index] + center) / 2),
    subject.y1,
  ];
  const rows: RuledSelection[][] = [];
  for (const [index, anchor] of anchors.entries()) {
    const selections = owners.map((owner, column) => ({
      owner,
      items:
        column === 0
          ? owner.items
          : owner.items.filter(
              (item) =>
                item.y >= boundaries[index] - EPS &&
                item.y + item.height <= boundaries[index + 1] + EPS,
            ),
    }));
    if (
      selections.some((selection, column) => {
        if (column === 1 || column === 2)
          return !alignedGroup(subject.page, selection.items, anchor);
        if (column === remarkColumn)
          return selection.items.length > 0 && !alignedGroup(subject.page, selection.items, anchor);
        if (column === 0 || column === distributionColumn || !selection.items.length) return false;
        return !singleLine(selection.items) || !aligned(selection.items, anchor);
      }) ||
      anchorColumns.some((column, anchorIndex) => {
        const expected = (anchorIndex === 0 ? credits : achievements)[index].items;
        return (
          selections[column].items.length !== expected.length ||
          expected.some((item) => !selections[column].items.includes(item))
        );
      })
    )
      return null;
    rows.push(selections);
  }
  if (
    owners.some((owner, column) => {
      if (column === 0) return false;
      const selected = rows.flatMap((row) => row[column].items);
      return (
        selected.length !== owner.items.length || new Set(selected).size !== owner.items.length
      );
    })
  )
    return null;
  return rows;
}

/** Partition original items only, using a closed semester span and optional independent anchors. */
export function logicalCourseRows(
  owners: readonly RuledCell[],
  distributionColumn: number,
  anchorColumns?: readonly [number, number],
  remarkColumn?: number,
): RuledSelection[][] | null {
  if (
    remarkColumn !== undefined &&
    (!Number.isInteger(remarkColumn) ||
      remarkColumn < 3 ||
      remarkColumn !== owners.length - 1 ||
      remarkColumn === distributionColumn ||
      anchorColumns?.includes(remarkColumn))
  )
    return null;
  if (owners.length < 4 || !singleLine(owners[0].items)) return null;
  const subject = owners[2];
  const items = owners.flatMap((owner) => owner.items);
  if (
    new Set(items).size !== items.length ||
    owners.some(
      (owner, index) =>
        owner.page !== subject.page ||
        !owner.items.every((item) => containsItem(owner, item)) ||
        (index === 0
          ? owner.y0 > subject.y0 + EPS || owner.y1 < subject.y1 - EPS
          : !near(owner.y0, subject.y0) || !near(owner.y1, subject.y1)),
    )
  )
    return null;
  const legacy = legacyCourseRows(owners, distributionColumn, remarkColumn);
  if (!anchorColumns) return legacy;
  const anchored = anchoredCourseRows(owners, distributionColumn, anchorColumns, remarkColumn);
  if (!anchored) return null;
  if (
    legacy &&
    (legacy.length !== anchored.length ||
      legacy.some((row, index) =>
        row.some((selection, column) => {
          const other = anchored[index][column];
          return (
            selection.items.length !== other.items.length ||
            selection.items.some((item) => !other.items.includes(item))
          );
        }),
      ))
  )
    return null;
  return anchored;
}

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
