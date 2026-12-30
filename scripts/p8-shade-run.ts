// Use the captured bytes, never a fresh render or text bounding boxes.
export function shadeOnStroke({
  tiles,
  width,
  text,
  stroke,
  step,
}: {
  tiles: readonly {
    x: number;
    y: number;
    width: number;
    beforeRGBA: Uint8ClampedArray;
    afterRGBA: Uint8ClampedArray;
  }[];
  width: number;
  text: Uint8Array;
  stroke: readonly number[];
  step: () => void;
}): number | undefined {
  let start = -1,
    end = -1;
  for (const tile of tiles) {
    step();
    const a = tile.beforeRGBA,
      b = tile.afterRGBA;
    for (let i = 0; i < a.length; i += 4) {
      step();
      if (a[i] === b[i] && a[i + 1] === b[i + 1] && a[i + 2] === b[i + 2] && a[i + 3] === b[i + 3])
        continue;
      const x = tile.x + ((i / 4) % tile.width),
        y = tile.y + Math.floor(i / 4 / tile.width);
      const p = y * width + x;
      if (
        text[p >>> 3] & (1 << (p & 7)) ||
        a[i + 3] !== 255 ||
        b[i + 3] !== 255 ||
        a[i] !== a[i + 1] ||
        a[i] !== a[i + 2] ||
        b[i] !== b[i + 1] ||
        b[i] !== b[i + 2] ||
        a[i] >= 128 ||
        a[i] >= b[i] ||
        b[i] === 255
      )
        return;
      if (start === -1) start = p;
      else if (end + 1 !== p || x === 0) return;
      end = p;
    }
  }
  if (start < 0) return;
  let next = start;
  for (const p of stroke) {
    step();
    if (p === next && ++next > end) return start;
  }
}
