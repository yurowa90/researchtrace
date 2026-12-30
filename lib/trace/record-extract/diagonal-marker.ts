import { capsulePixelsWithin, mayShareCapsuleBox, pixelSpan } from "./ink-region";

type Point = [number, number];
type Stroke = { region: { p: Point; q: Point; r: number }; strokeStyle: string };
const finite = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1e12;
function stroke(value: unknown): Stroke | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const s = value as Stroke;
  if (
    !s.region ||
    !Array.isArray(s.region.p) ||
    !Array.isArray(s.region.q) ||
    s.region.p.length !== 2 ||
    s.region.q.length !== 2 ||
    ![s.region.p[0], s.region.p[1], s.region.q[0], s.region.q[1], s.region.r].every(finite) ||
    s.region.r <= 0 ||
    typeof s.strokeStyle !== "string" ||
    !/^#[0-9a-f]{6}$/.test(s.strokeStyle) ||
    s.strokeStyle === "#ffffff"
  )
    return null;
  return {
    region: { p: [...s.region.p], q: [...s.region.q], r: s.region.r },
    strokeStyle: s.strokeStyle,
  };
}

/** Necessary source-geometry candidate only. Acceptance also requires observed pixels. */
export function diagonalMarkerConfined(value: unknown): boolean {
  try {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const source = value as Record<string, unknown>;
    const d = stroke(source.diagonal);
    if (
      !d ||
      !source.borders ||
      typeof source.borders !== "object" ||
      Array.isArray(source.borders) ||
      !Array.isArray(source.glyphs)
    )
      return false;
    const glyphs = source.glyphs;
    const glyphCount = glyphs.length;
    if (!Number.isInteger(glyphCount) || glyphCount < 0 || glyphCount > 20_000) return false;
    const borders = source.borders as Record<string, unknown>;
    const top = stroke(borders.top),
      bottom = stroke(borders.bottom),
      left = stroke(borders.left),
      right = stroke(borders.right);
    if (!top || !bottom || !left || !right) return false;
    const horizontal = (s: Stroke) =>
      s.region.p[1] === s.region.q[1] && s.region.p[0] !== s.region.q[0];
    const vertical = (s: Stroke) =>
      s.region.p[0] === s.region.q[0] && s.region.p[1] !== s.region.q[1];
    if (!horizontal(top) || !horizontal(bottom) || !vertical(left) || !vertical(right))
      return false;
    const L = left.region.p[0],
      R = right.region.p[0],
      T = top.region.p[1],
      B = bottom.region.p[1];
    if (L >= R || T >= B || d.region.p[0] === d.region.q[0] || d.region.p[1] === d.region.q[1])
      return false;
    for (const s of [top, bottom, left, right]) {
      if (s.strokeStyle !== d.strokeStyle) return false;
      const axis = horizontal(s) ? 0 : 1;
      const lo = axis === 0 ? L : T,
        hi = axis === 0 ? R : B;
      if (
        Math.min(s.region.p[axis], s.region.q[axis]) > lo ||
        Math.max(s.region.p[axis], s.region.q[axis]) < hi
      )
        return false;
    }
    const at = (p: Point, x: number, y: number, h: Stroke, v: Stroke) =>
      Math.abs(p[0] - x) <= v.region.r && Math.abs(p[1] - y) <= h.region.r;
    const pair = (p: Point, q: Point) =>
      (at(p, L, T, top, left) && at(q, R, B, bottom, right)) ||
      (at(p, L, B, bottom, left) && at(q, R, T, top, right));
    if (!pair(d.region.p, d.region.q) && !pair(d.region.q, d.region.p)) return false;
    for (let i = 0; i < glyphCount; i++) {
      const glyph = glyphs[i];
      if (!pixelSpan(glyph) || mayShareCapsuleBox(d.region, glyph)) return false;
    }
    return capsulePixelsWithin(d.region, [[L, T, R, B]]);
  } catch {
    return false;
  }
}
