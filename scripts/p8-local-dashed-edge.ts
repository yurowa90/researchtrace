// Additional predicate inside the existing source/native minimum-width guard.
// The observer binds dash, offset, cap, width and transform to the PDF operator.
// A dash can only remove intervals from that pen's solid round/square stroke.
export function dashedCellEdge(
  pen: {
    dash: readonly number[];
    dashOffset: number;
    lineCap: string;
    nativeLineWidth: number;
    nativeTransform: readonly number[];
  },
  segments: readonly { x0: number; x1: number; y0: number; y1: number }[],
  boxes: readonly (readonly number[])[],
  visit: () => void,
  blank = false,
  closedNeighbor?: (box: readonly number[]) => boolean,
) {
  // The native observer already sampled an exact scratch-canvas width.
  // Check its representable reciprocal, never a tolerance around one pixel.
  const width = 1 / Math.abs(pen.nativeTransform[0]);
  if (
    !Number.isFinite(width) ||
    width <= 0 ||
    !Number.isFinite(pen.nativeLineWidth) ||
    pen.nativeLineWidth <= 0 ||
    segments.length !== 1 ||
    !boxes.length ||
    pen.dash.length !== 2 ||
    !Number.isFinite(pen.dash[0]) ||
    pen.dash[0] < 0 ||
    !Number.isFinite(pen.dash[1]) ||
    pen.dash[1] <= 0 ||
    // A phase shift does not extend the stroke. The observer checked it
    // against both the declared offset and the native state before drawing.
    !Number.isFinite(pen.dashOffset) ||
    (pen.lineCap !== "round" && pen.lineCap !== "square") ||
    (pen.nativeLineWidth !== width && pen.nativeLineWidth !== Math.fround(width))
  )
    return false;
  const { x0, x1, y0, y1 } = segments[0];
  const left = Math.min(x0, x1),
    right = Math.max(x0, x1);
  if (!(y0 === y1 && y0 > 0 && y0 < 1 && left >= 0 && right <= 1 && right > left)) return false;
  // A single leading cell needs the same upper or lower rule across a
  // separately proven closed neighbor. No free or partial extensions.
  if (blank && boxes.length === 1) {
    const [x, y, w, h] = boxes[0];
    if (
      !closedNeighbor ||
      x !== left ||
      !(x + w < right) ||
      (y !== y0 && y + h !== y0) ||
      !closedNeighbor([x + w, y, right - (x + w), h])
    )
      return false;
  } else if (blank) {
    // The two-cell header has a full lower separator, or a top rule
    // spanning earlier columns. Both end at the exact outer edge.
    if (boxes.length !== 2) return false;
    const [[x, y, w, h], [xx, yy, ww, hh]] = boxes;
    const edge = (y0 === y && left <= x) || (y0 === y + h && left === x);
    if (y !== yy || h !== hh || x + w !== xx || !edge || xx + ww !== right) return false;
  }
  for (const box of boxes) {
    visit();
    const [x, y, w, h] = box;
    if (!(box.length === 4 && x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 1 && y + h <= 1))
      return false;
    if (y0 > y && y0 < y + h && right > x && left < x + w) return false;
  }
  return true;
}
