// Local reader only. The caller already proved the two empty marker cells
// and their native path. Return the individual owners in physical order.
export function closedGradeBand({
  cells,
  tiles,
  closed,
  step,
}: {
  cells: readonly {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    items: readonly { text: string }[];
  }[];
  tiles: readonly (readonly number[])[];
  closed: (box: number[]) => boolean;
  step: () => void;
}): number[] | undefined {
  step();
  if (tiles.length !== 2) return;
  const [a, b] = tiles[0][0] < tiles[1][0] ? tiles : [tiles[1], tiles[0]];
  if (a[1] !== b[1] || a[3] !== b[3] || a[0] + a[2] !== b[0] || !(a[2] > 0 && b[2] > 0 && a[3] > 0))
    return;
  const labels = ["원점수/과목평균", "성취도", "성취도별분포비율", "석차등급", "수강자수"];
  const owners: number[] = [];
  const end = b[0] + b[2];
  let left = a[0],
    top: number | undefined,
    split = false;
  for (const label of labels) {
    let owner = -1;
    for (let i = 0; i < cells.length; i++) {
      step();
      const c = cells[i];
      if (c.y1 !== a[1] || c.x0 >= end || c.x1 <= left) continue;
      if (c.x0 < left) return;
      if (c.x0 !== left) continue;
      if (
        owner !== -1 ||
        !(c.x1 > left && c.x1 <= end && c.y0 >= 0 && c.y0 < c.y1) ||
        (top !== undefined && top !== c.y0) ||
        !closed([c.x0, c.y0, c.x1 - c.x0, c.y1 - c.y0])
      )
        return;
      let at = 0;
      for (const item of c.items) {
        step();
        for (let j = 0; j < item.text.length; j++) {
          step();
          const ch = item.text[j];
          if (ch !== " " && ch !== label[at++]) return;
        }
      }
      if (at !== label.length) return;
      owner = i;
      top = c.y0;
    }
    if (owner < 0) return;
    owners.push(owner);
    left = cells[owner].x1;
    if (left === b[0]) split = true;
  }
  if (left !== end || !split) return;
  for (let i = 0; i < cells.length; i++) {
    step();
    const c = cells[i];
    if (c.y1 > top! && c.y0 < a[1] && c.x1 > a[0] && c.x0 < end && !owners.includes(i)) return;
  }
  return owners;
}

export function onClosedTop({
  boxes,
  segment,
  start,
  count,
  width,
  height,
  step,
  closed,
}: {
  boxes: readonly (readonly number[])[];
  segment: { x0: number; y0: number; x1: number; y1: number };
  start: number;
  count: number;
  width: number;
  height: number;
  closed: (box: readonly number[]) => boolean;
  step: () => void;
}): boolean {
  step();
  const x = start % width,
    y = Math.floor(start / width),
    end = x + count;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(count) ||
    count < 1 ||
    start < 0 ||
    end > width ||
    segment.y0 !== segment.y1 ||
    Math.floor(segment.y0 * height) !== y ||
    Math.floor(Math.min(segment.x0, segment.x1) * width) > x ||
    Math.ceil(Math.max(segment.x0, segment.x1) * width) < end
  )
    return false;
  let touched = false;
  for (const box of boxes) {
    step();
    if (
      box[0] * width >= end ||
      (box[0] + box[2]) * width <= x ||
      box[1] * height >= y + 1 ||
      (box[1] + box[3]) * height <= y
    )
      continue;
    if (box[1] !== segment.y0 || !closed(box)) return false;
    touched = true;
  }
  return touched;
}
