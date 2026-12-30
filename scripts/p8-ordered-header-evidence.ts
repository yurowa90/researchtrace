// Private second-pass observations from the bridge, not a browser input API.
// Only normal non-overlapping 16px readback tiles qualify. Supplemental
// backdrop observations may never substitute for an unobserved text pixel.
type HeaderPaintTile = {
  x: number;
  y: number;
  width: number;
  height: number;
  beforeRGBA: Uint8ClampedArray;
  afterRGBA: Uint8ClampedArray;
};
export function headerPaintEvidence(
  row: {
    width: number;
    height: number;
    rect: readonly number[];
    text: boolean;
    earlier: boolean;
    beforeMarker: boolean;
    clipLoss: number;
    pageBoundaryContact: boolean;
    support: readonly number[];
    changed: number;
    tiles: readonly HeaderPaintTile[];
    footprint: ReadonlySet<number>;
    boundary: ReadonlySet<number>;
  },
  visit: (amount?: number) => void,
): boolean {
  visit();
  const { width, height, rect, text, tiles, support } = row;
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 4096 ||
    height > 4096 ||
    width * height > 8000000 ||
    row.earlier !== false ||
    row.clipLoss !== 0 ||
    row.pageBoundaryContact !== false ||
    (text !== true && text !== false) ||
    !tiles.length ||
    !support.length ||
    !Number.isSafeInteger(row.changed) ||
    row.changed < 0 ||
    (text ? row.changed !== support.length : row.changed > 0 && row.beforeMarker !== true) ||
    rect.length !== 4 ||
    !rect.every((v) => Number.isFinite(v) && v >= 0 && v <= 1) ||
    rect[0] >= rect[2] ||
    rect[1] >= rect[3]
  )
    return false;
  let previous = -1;
  for (const p of support) {
    visit();
    if (!Number.isSafeInteger(p) || p <= previous || p >= width * height) return false;
    previous = p;
    if (text) {
      const x = p % width,
        y = Math.floor(p / width);
      if (
        x < rect[0] * width ||
        x + 1 > rect[2] * width ||
        y < rect[1] * height ||
        y + 1 > rect[3] * height ||
        row.footprint.has(p) ||
        row.boundary.has(p)
      )
        return false;
    }
  }
  let last = -1,
    changed = 0;
  for (const tile of tiles) {
    visit();
    const { x, y, width: w, height: h, beforeRGBA: b, afterRGBA: a } = tile;
    if (
      !Number.isSafeInteger(x) ||
      !Number.isSafeInteger(y) ||
      x < 0 ||
      y < 0 ||
      x >= width ||
      y >= height ||
      x % 16 ||
      y % 16 ||
      y * width + x <= last ||
      w !== Math.min(16, width - x) ||
      h !== Math.min(16, height - y) ||
      b.length !== 4 * w * h ||
      a.length !== b.length
    )
      return false;
    last = y * width + x;
    for (let i = 0; i < b.length; i += 4) {
      visit();
      if (b[i] === a[i] && b[i + 1] === a[i + 1] && b[i + 2] === a[i + 2] && b[i + 3] === a[i + 3])
        continue;
      const p = (y + Math.floor(i / 4 / w)) * width + x + ((i / 4) % w);
      let lo = 0,
        hi = support.length;
      while (lo < hi) {
        visit();
        const m = Math.floor((lo + hi) / 2);
        if (support[m] < p) lo = m + 1;
        else hi = m;
      }
      if (
        support[lo] !== p ||
        b[i + 3] !== 255 ||
        a[i + 3] !== 255 ||
        a[i] !== a[i + 1] ||
        a[i] !== a[i + 2] ||
        b[i] !== b[i + 1] ||
        b[i] !== b[i + 2]
      )
        return false;
      if (text ? b[i] !== 255 || a[i] >= b[i] : !row.boundary.has(p) || a[i] <= b[i]) return false;
      changed++;
    }
  }
  // Text coverage follows from equality below. Fills can have unchanged
  // samples, so establish tile coverage independently for every such span.
  if (!text) {
    let previousTile = -1;
    for (const p of support) {
      visit();
      const x = p % width,
        y = Math.floor(p / width);
      const key = (y - (y % 16)) * width + x - (x % 16);
      if (key === previousTile) continue;
      previousTile = key;
      let lo = 0,
        hi = tiles.length;
      while (lo < hi) {
        visit();
        const mid = Math.floor((lo + hi) / 2);
        if (tiles[mid].y * width + tiles[mid].x < key) lo = mid + 1;
        else hi = mid;
      }
      if (lo === tiles.length || tiles[lo].y * width + tiles[lo].x !== key) return false;
    }
  }
  // Disjoint tiles, strict set membership, and equal cardinality imply
  // every text support pixel changed. A no-op fill proves no text.
  return changed === row.changed;
}
