// These predicates do not change global paint or cell provenance.
export function outsideHeaderInk(
  pixels: readonly number[],
  mask: Uint8Array,
  area: number,
  visit: () => void,
) {
  if (!pixels.length || !Number.isSafeInteger(area) || area < 1 || mask.length * 8 < area)
    return false;
  let last = -1;
  for (const p of pixels) {
    visit();
    if (!Number.isSafeInteger(p) || p <= last || p >= area || mask[p >>> 3] & (1 << (p & 7)))
      return false;
    last = p;
  }
  return true;
}
export function hasIsolatedContribution(p: {
  kind: string;
  white?: boolean;
  mode: number | undefined;
  changed: number;
  count: number;
  earlier: boolean;
  covered: number;
  composed: boolean;
}) {
  if (
    !Number.isSafeInteger(p.changed) ||
    p.changed < 1 ||
    !Number.isSafeInteger(p.count) ||
    p.changed > p.count ||
    !Number.isSafeInteger(p.covered) ||
    p.covered < 0 ||
    p.covered > p.count - p.changed
  )
    return false;
  return (
    (p.kind === "text-fill" &&
      p.mode === 0 &&
      p.white === true &&
      p.earlier === false &&
      p.covered === 0 &&
      p.changed === p.count) ||
    (p.kind === "text-stroke" && p.mode === 2 && p.composed === true)
  );
}

// The entire native stroke still participates in replay. Its centerline
// cannot certify a cell below it, even where rasterized corners touch.
export function precedesHeader(
  data: {
    rect: readonly number[];
    width: number;

    h: number;
    segments: readonly { x0: number; x1: number; y0: number; y1: number }[];
    support: readonly number[];
    footprint: ReadonlySet<number>;
    covered: (pixel: number) => boolean;
  },
  visit: () => void,
) {
  const { rect, width, h, segments, support, footprint, covered } = data;
  if (segments.length !== 1 || !support.length) return false;
  const { x0, x1, y0, y1 } = segments[0];
  if (
    ![x0, x1, y0, y1].every(Number.isFinite) ||
    (x0 === x1) === (y0 === y1) ||
    !(Math.max(y0, y1) < rect[1])
  )
    return false;
  for (const pixel of support) {
    visit();
    // A query can extend through the adjacent columns as well.
    if ((footprint.has(pixel) || Math.floor(pixel / width) + 1 > rect[1] * h) && !covered(pixel))
      return false;
  }
  return true;
}
