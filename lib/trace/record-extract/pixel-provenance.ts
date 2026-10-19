/** Small synthetic reference calculator, NOT an authenticated observation API.
 * Full frame copies are deliberately bounded; production needs a streaming sparse
 * observer adapter and private glyph/source binding before parser consumption.
 * Sidebands are assumed oracle proofs, never inferred from final RGBA opacity. */
type Source = {
  paintId: number;
  operatorOrder: number;
  callOrdinal: number;
  glyphOrdinal: number | null;
  kind: string;
};
type Observation = {
  source: Source;
  support: readonly number[];
  clipped: readonly number[];
  beforeRGBA: readonly number[];
  afterRGBA: readonly number[];
  boundaryContact: boolean;
  outsidePage: "unknown";
  opaqueOverwritePixels?: readonly number[];
  fullyClearedPixels?: readonly number[];
};
type Input = {
  width: number;
  height: number;
  initialRGBA: readonly number[];
  manifest: readonly Source[];
  events: readonly Observation[];
};
const ERROR = "PDF_PIXEL_PROVENANCE_NOT_VERIFIED";
const LIMIT = "PDF_RASTER_LIMIT";
const MAX_PIXELS = 1_000_000;
const MAX_EVENTS = 1024;
const MAX_FRAME_VALUES = 16_000_000;
const MAX_MEMBERSHIPS = 4_000_000;
const MAX_ORIGIN_VISITS = 8_000_000;
const KINDS = new Set([
  "text-fill",
  "text-stroke",
  "geometry-fill",
  "geometry-stroke",
  "image",
  "clear",
]);
function reject(): never {
  throw new Error(ERROR);
}
function limited(): never {
  throw new Error(LIMIT);
}
function integer(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function isText(kind: string): boolean {
  return kind === "text-fill" || kind === "text-stroke";
}
function source(input: Source): Source {
  if (!input || typeof input !== "object") reject();
  const { paintId, operatorOrder, callOrdinal, glyphOrdinal, kind } = input;
  if (
    ![paintId, operatorOrder, callOrdinal].every(integer) ||
    typeof kind !== "string" ||
    !KINDS.has(kind) ||
    (isText(kind) ? !integer(glyphOrdinal) : glyphOrdinal !== null)
  )
    reject();
  return Object.freeze({ paintId, operatorOrder, callOrdinal, glyphOrdinal, kind });
}
function equalSource(a: Source, b: Source): boolean {
  return (
    a.paintId === b.paintId &&
    a.operatorOrder === b.operatorOrder &&
    a.callOrdinal === b.callOrdinal &&
    a.glyphOrdinal === b.glyphOrdinal &&
    a.kind === b.kind
  );
}
function rgba(input: readonly number[], size: number): number[] {
  if (!Array.isArray(input) || input.length !== size) reject();
  const result = new Array<number>(size);
  for (let i = 0; i < size; i++) {
    const value = input[i];
    if (!integer(value) || value > 255) reject();
    result[i] = value;
  }
  return result;
}
function pixels(input: readonly number[], count: number): number[] {
  if (!Array.isArray(input) || input.length > count) reject();
  const result: number[] = [];
  let last = -1;
  for (const value of input) {
    if (!integer(value) || value >= count || value <= last) reject();
    last = value;
    result.push(value);
  }
  return result;
}
function subset(part: readonly number[], whole: readonly number[]): void {
  let j = 0;
  for (const pixel of part) {
    while (j < whole.length && whole[j] < pixel) j++;
    if (whole[j] !== pixel) reject();
  }
}
function changed(a: readonly number[], b: readonly number[], pixel: number): boolean {
  const i = pixel * 4;
  return a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3];
}
export function evaluatePixelProvenance(input: Input) {
  const { width, height } = input;
  if (
    !integer(width) ||
    !integer(height) ||
    width === 0 ||
    height === 0 ||
    !Number.isSafeInteger(width * height * 4)
  )
    reject();
  const count = width * height;
  if (
    !Array.isArray(input.manifest) ||
    !Array.isArray(input.events) ||
    input.manifest.length !== input.events.length
  )
    reject();
  if (
    count > MAX_PIXELS ||
    input.events.length > MAX_EVENTS ||
    count * 4 * (1 + input.events.length * 2) > MAX_FRAME_VALUES
  )
    limited();
  const initial = rgba(input.initialRGBA, count * 4);
  const manifest = input.manifest.map(source);
  const ids = new Set<number>(),
    keys = new Set<string>();
  let previous: Source | undefined;
  for (const row of manifest) {
    // Exact order and unique operator-local call identity; no fuzzy glyph joins.
    const key = `${row.operatorOrder}/${row.callOrdinal}/${row.glyphOrdinal}/${row.kind}`;
    if (
      ids.has(row.paintId) ||
      keys.has(key) ||
      (previous &&
        (row.paintId <= previous.paintId ||
          row.operatorOrder < previous.operatorOrder ||
          (row.operatorOrder === previous.operatorOrder &&
            row.callOrdinal <= previous.callOrdinal)))
    )
      reject();
    ids.add(row.paintId);
    keys.add(key);
    previous = row;
  }
  let memberships = 0;
  let priorFrame = initial;
  const events = input.events.map((event, i) => {
    if (!event || typeof event !== "object") reject();
    const joined = source(event.source);
    if (
      !equalSource(joined, manifest[i]) ||
      typeof event.boundaryContact !== "boolean" ||
      event.outsidePage !== "unknown"
    )
      reject();
    const support = pixels(event.support, count),
      clipped = pixels(event.clipped, count);
    const overwrite = pixels(
      event.opaqueOverwritePixels === undefined ? [] : event.opaqueOverwritePixels,
      count,
    );
    const cleared = pixels(
      event.fullyClearedPixels === undefined ? [] : event.fullyClearedPixels,
      count,
    );
    memberships += support.length + clipped.length + overwrite.length + cleared.length;
    if (memberships > MAX_MEMBERSHIPS) limited();
    subset(clipped, support);
    subset(overwrite, clipped);
    subset(cleared, clipped);
    const before = rgba(event.beforeRGBA, count * 4),
      after = rgba(event.afterRGBA, count * 4);
    let j = 0;
    for (let p = 0; p < count; p++) {
      if (changed(before, priorFrame, p)) reject();
      while (j < clipped.length && clipped[j] < p) j++;
      if (changed(before, after, p) && clipped[j] !== p) reject();
    }
    if (
      (cleared.length && joined.kind !== "clear") ||
      (overwrite.length && joined.kind === "clear")
    )
      reject();
    for (const p of overwrite) if (after[p * 4 + 3] !== 255) reject();
    for (const p of cleared) if (after[p * 4 + 3] !== 0) reject();
    priorFrame = after;
    return {
      source: joined,
      support,
      clipped,
      overwrite,
      cleared,
      before,
      after,
      boundaryContact: event.boundaryContact,
      outsidePage: event.outsidePage,
    };
  });
  // All event/frame data above is owned before provenance evaluation begins.
  const origins = new Map<number, Set<number>>();
  let originVisits = 0,
    originMemberships = 0;
  const assessments = events.map((event) => ({
    source: event.source,
    paintId: event.source.paintId,
    verified:
      isText(event.source.kind) &&
      event.support.length > 0 &&
      event.support.length === event.clipped.length &&
      event.clipped.some((pixel) => changed(event.before, event.after, pixel)),
    clipLoss: event.support.length - event.clipped.length,
    occludedSameColor: 0,
    disturbedAt: null as number | null,
    boundaryContact: event.boundaryContact,
    outsidePage: event.outsidePage,
  }));
  const earlierTextSupport = events.some((event) => event.source.kind === "geometry-fill")
    ? new Uint8Array(Math.ceil(count / 8))
    : undefined;
  for (let index = 0; index < events.length; index++) {
    const event = events[index],
      assessment = assessments[index];
    let intersectsEarlierText = false;
    if (event.source.kind === "geometry-fill")
      for (const pixel of event.support) {
        if (++originVisits > MAX_ORIGIN_VISITS) limited();
        if (earlierTextSupport![pixel >>> 3] & (1 << (pixel & 7))) intersectsEarlierText = true;
      }
    const noop =
      event.source.kind === "geometry-fill" &&
      event.support.length === event.clipped.length &&
      !intersectsEarlierText &&
      !event.before.some((byte, offset) => byte !== event.after[offset]);
    const overwrite = new Set(event.overwrite),
      cleared = new Set(event.cleared);
    for (const pixel of event.clipped) {
      let current = origins.get(pixel);
      const different = changed(event.before, event.after, pixel);
      let nontext = false;
      if (current)
        for (const prior of current) {
          if (++originVisits > MAX_ORIGIN_VISITS) limited();
          if (!isText(events[prior].source.kind)) nontext = true;
          if ((different || overwrite.has(pixel)) && isText(events[prior].source.kind)) {
            assessments[prior].disturbedAt ??= event.source.paintId;
            assessments[prior].verified = false;
          }
        }
      if (isText(event.source.kind)) {
        // Explicit opaque same-color redraw does not prove a second visible
        // text contribution. Keep the existing nonopaque sharing contract;
        // unchanged nontext contamination remains rejected independently.
        if (!different && current?.size && (nontext || overwrite.has(pixel))) {
          assessment.occludedSameColor++;
          assessment.verified = false;
        } else if (nontext && !(different && overwrite.has(pixel))) {
          assessment.verified = false;
        }
      }
      // Same-color sharing must retain earlier contamination, even for an opaque
      // text call. A changed final color alone never proves source replacement.
      if (cleared.has(pixel) || (different && overwrite.has(pixel))) {
        originMemberships -= current?.size ?? 0;
        origins.delete(pixel);
        current = undefined;
      }
      if (!cleared.has(pixel) && !noop) {
        if (!current) {
          current = new Set();
          origins.set(pixel, current);
        }
        if (++originMemberships > MAX_MEMBERSHIPS) limited();
        current.add(index);
      }
    }
    if (earlierTextSupport && isText(event.source.kind))
      for (const pixel of event.support) {
        if (++originVisits > MAX_ORIGIN_VISITS) limited();
        earlierTextSupport[pixel >>> 3] |= 1 << (pixel & 7);
      }
  }
  const paints = Object.freeze(assessments.map((row) => Object.freeze({ ...row })));
  return Object.freeze({
    paints,
    currentOrigins(pixel: number): number[] {
      if (!integer(pixel) || pixel >= count) reject();
      return [...(origins.get(pixel) ?? [])].map((i) => events[i].source.paintId);
    },
  });
}
