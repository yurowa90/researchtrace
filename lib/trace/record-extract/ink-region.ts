// Numeric candidates only; these regions do not establish observed or verified ink.
type Point = [number, number];
type Box = [number, number, number, number];
type Capsule = { p: Point; q: Point; r: number };
// Match the source numeric ceiling; this bound is not evidence of observed ink.
const MAX = 1e12;

function number(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= MAX;
}
function vector(value: unknown, length: number): number[] | null {
  if (!Array.isArray(value) || value.length !== length) return null;
  const copy: number[] = [];
  for (let i = 0; i < length; i++) {
    const part: unknown = value[i];
    if (!number(part)) return null;
    copy.push(part);
  }
  return copy;
}
function box(value: unknown): Box | null {
  const copy = vector(value, 4);
  return copy && copy[0] <= copy[2] && copy[1] <= copy[3] ? (copy as Box) : null;
}
function span(value: unknown): Box | null {
  const bounds = box(value);
  if (!bounds) return null;
  const result: Box = [
    Math.ceil(bounds[0]) - 1,
    Math.ceil(bounds[1]) - 1,
    Math.floor(bounds[2]),
    Math.floor(bounds[3]),
  ];
  return result.every(Number.isSafeInteger) ? result : null;
}

/** Closed device-pixel indices; null means malformed/unsupported, never empty ink. */
export function pixelSpan(value: unknown): Box | null {
  try {
    return span(value);
  } catch {
    return null;
  }
}

/** Malformed geometry cannot establish that two regions are disjoint. */
export function mayShareBoxes(first: unknown, second: unknown): boolean {
  try {
    const a = span(first),
      b = span(second);
    if (!a || !b) return true;
    return a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
  } catch {
    return true;
  }
}

function pointBoxDistance(p: Point, b: Box): number {
  return Math.hypot(Math.max(b[0] - p[0], 0, p[0] - b[2]), Math.max(b[1] - p[1], 0, p[1] - b[3]));
}
function pointSegmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    length = Math.hypot(dx, dy);
  if (length === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const ux = dx / length,
    uy = dy / length,
    along = Math.max(0, Math.min(length, (p[0] - a[0]) * ux + (p[1] - a[1]) * uy));
  return Math.hypot(p[0] - a[0] - along * ux, p[1] - a[1] - along * uy);
}
function segmentMeetsBox(p: Point, q: Point, b: Box): boolean {
  let near = 0,
    far = 1;
  for (let axis = 0; axis < 2; axis++) {
    const delta = q[axis] - p[axis];
    if (delta === 0) {
      if (p[axis] < b[axis] || p[axis] > b[axis + 2]) return false;
      continue;
    }
    const first = (b[axis] - p[axis]) / delta,
      second = (b[axis + 2] - p[axis]) / delta;
    near = Math.max(near, Math.min(first, second));
    far = Math.min(far, Math.max(first, second));
    if (near > far) return false;
  }
  return true;
}

/** Compare the whole continuous capsule, including every dash gap. */
export function mayShareCapsuleBox(value: unknown, target: unknown): boolean {
  try {
    if (!value || typeof value !== "object" || Array.isArray(value)) return true;
    const source = value as Record<string, unknown>,
      p = vector(source.p, 2) as Point | null,
      q = vector(source.q, 2) as Point | null,
      r = source.r,
      pixels = span(target);
    if (!p || !q || !number(r) || r <= 0 || !pixels) return true;
    // Union of all closed pixel squares touched by the target device box.
    const union: Box = [pixels[0], pixels[1], pixels[2] + 1, pixels[3] + 1];
    if (segmentMeetsBox(p, q, union)) return true;
    const distance = Math.min(
      pointBoxDistance(p, union),
      pointBoxDistance(q, union),
      pointSegmentDistance([union[0], union[1]], p, q),
      pointSegmentDistance([union[0], union[3]], p, q),
      pointSegmentDistance([union[2], union[1]], p, q),
      pointSegmentDistance([union[2], union[3]], p, q),
    );
    return !Number.isFinite(distance) || distance <= r;
  } catch {
    return true;
  }
}

/**
 * A single-line candidate, not an observation proof. Unsupported inputs return null.
 * Numeric magnitudes are <= 1e12; dash has <= 256 entries and is never normalized.
 */
export function lineStrokeRegion(value: unknown): Capsule | null {
  try {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const source = value as Record<string, unknown>,
      commands = source.commands,
      transform = vector(source.transform, 6),
      width = source.lineWidth,
      cap = source.lineCap,
      dash = source.lineDash,
      offset = source.lineDashOffset,
      shadowColor = source.shadowColor;
    if (
      !Array.isArray(commands) ||
      commands.length !== 2 ||
      !transform ||
      transform[1] !== 0 ||
      transform[2] !== 0 ||
      transform[0] === 0 ||
      Math.abs(transform[0]) !== Math.abs(transform[3]) ||
      !number(width) ||
      width <= 0 ||
      (cap !== "round" && cap !== "butt") ||
      !Array.isArray(dash) ||
      !number(offset) ||
      source.globalAlpha !== 1 ||
      source.globalCompositeOperation !== "source-over" ||
      source.filter !== "none" ||
      typeof source.strokeStyle !== "string" ||
      typeof shadowColor !== "string" ||
      !/^(?:transparent|rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)|#00000000|#0000)$/i.test(
        shadowColor,
      ) ||
      source.shadowBlur !== 0 ||
      source.shadowOffsetX !== 0 ||
      source.shadowOffsetY !== 0
    )
      return null;
    const dashLength = dash.length;
    if (!Number.isInteger(dashLength) || dashLength < 0 || dashLength > 256) return null;
    for (let i = 0; i < dashLength; i++) {
      const part: unknown = dash[i];
      if (!number(part) || part < 0) return null;
    }
    const move = vector(commands[0], 3),
      line = vector(commands[1], 3);
    if (!move || !line || move[0] !== 0 || line[0] !== 1) return null;
    const p: Point = [transform[0] * move[1] + transform[4], transform[3] * move[2] + transform[5]],
      q: Point = [transform[0] * line[1] + transform[4], transform[3] * line[2] + transform[5]],
      deviceWidth = Math.abs(transform[0]) * width;
    if (!p.every(number) || !q.every(number) || !number(deviceWidth) || deviceWidth <= 0)
      return null;
    if (p[0] === q[0] && p[1] === q[1]) return null;
    return { p, q, r: Math.max(deviceWidth, 1) / 2 };
  } catch {
    return null;
  }
}

/** Closed-pixel source geometry candidate only; never native raster evidence. */
export function capsulePixelsWithin(value: unknown, allowed: unknown): boolean {
  try {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const source = value as Record<string, unknown>;
    const p = vector(source.p, 2) as Point | null;
    const q = vector(source.q, 2) as Point | null;
    const r = source.r;
    if (!p || !q || !number(r) || r <= 0 || !Array.isArray(allowed)) return false;
    const count = allowed.length;
    if (!Number.isInteger(count) || count < 1 || count > 256) return false;
    const spans: Box[] = [];
    for (let i = 0; i < count; i++) {
      const bounds = span(allowed[i]);
      if (!bounds) return false;
      spans.push(bounds);
    }
    const bounds = span([
      Math.min(p[0], q[0]) - r,
      Math.min(p[1], q[1]) - r,
      Math.max(p[0], q[0]) + r,
      Math.max(p[1], q[1]) + r,
    ]);
    if (!bounds) return false;
    const area = (bounds[2] - bounds[0] + 1) * (bounds[3] - bounds[1] + 1);
    if (!Number.isSafeInteger(area) || area > 262_144 || area * spans.length > 262_144)
      return false;
    const capsule = { p, q, r };
    for (let y = bounds[1]; y <= bounds[3]; y++) {
      for (let x = bounds[0]; x <= bounds[2]; x++) {
        if (
          mayShareCapsuleBox(capsule, [x + 0.5, y + 0.5, x + 0.5, y + 0.5]) &&
          !spans.some((b) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3])
        )
          return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}
