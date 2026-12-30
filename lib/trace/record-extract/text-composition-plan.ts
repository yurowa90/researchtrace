import type { SourceGlyphSlot } from "./pdf-text-layout";
type Paint = {
  source: {
    paintId: number;
    operatorOrder: number;
    callOrdinal: number;
    glyphOrdinal: number | null;
    kind: string;
  };
  sourceSlot?: SourceGlyphSlot;
  signature: string;
  support: number[];
  clipped: number[];
  opaqueOverwritePixels: number[];
  fullyClearedPixels: number[];
  boundaryContact: boolean;
};
/** Numeric candidate planning only. Slots/signatures are unauthenticated input;
 * this module creates no native observation, source authority or parser proof. */
const ERROR = "PDF_TEXT_COMPOSITION_NOT_VERIFIED";
const LIMIT = "PDF_RASTER_LIMIT";
const STATE_SCALARS = [
  "fontSize",
  "hscale",
  "charSpacing",
  "wordSpacing",
  "rise",
  "mode",
  "fillAlpha",
  "strokeAlpha",
] as const;
const typedPrototype = Object.getPrototypeOf(Uint32Array.prototype);
const typedLength = Object.getOwnPropertyDescriptor(typedPrototype, "length")!.get!;
const typedTag = Object.getOwnPropertyDescriptor(typedPrototype, Symbol.toStringTag)!.get!;
function reject(): never {
  throw new Error(ERROR);
}
export function planTextCompositions(input: unknown) {
  let resident = 0,
    peak = 0,
    visits = 0;
  let peakLimit = 128 * 2 ** 20,
    visitLimit = 8_000_000;
  const charge = (bytes: number) => {
    if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > peakLimit - resident)
      throw new Error(LIMIT);
    resident += bytes;
    peak = Math.max(peak, resident);
  };
  const step = () => {
    if (visits >= visitLimit) throw new Error(LIMIT);
    visits++;
  };
  // Inspect own data descriptors, never invoke caller getters or iterators.
  const data = (object: unknown, key: string): unknown => {
    if (!object || typeof object !== "object") reject();
    const d = Object.getOwnPropertyDescriptor(object, key);
    if (!d || !("value" in d)) reject();
    return d.value;
  };
  const integer = (v: unknown, max = Number.MAX_SAFE_INTEGER): number => {
    if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0 || v > max) reject();
    return v;
  };
  const plain = (v: unknown) => {
    if (!v || typeof v !== "object" || Object.getPrototypeOf(v) !== Object.prototype) reject();
  };
  plain(input);
  // This selects only numeric candidate geometry, never source/native authority.
  const policyDescriptor = Object.getOwnPropertyDescriptor(input as object, "policy");
  let policy: "strict-slot" | "source-faithful" = "strict-slot";
  if (policyDescriptor) {
    if (
      !("value" in policyDescriptor) ||
      (policyDescriptor.value !== "strict-slot" && policyDescriptor.value !== "source-faithful")
    )
      reject();
    policy = policyDescriptor.value;
  }
  const limits = data(input, "limits");
  plain(limits);
  peakLimit = integer(data(limits, "peakBytes"), peakLimit);
  visitLimit = integer(data(limits, "visits"), visitLimit);
  if (!peakLimit || !visitLimit) throw new Error(LIMIT);
  const width = integer(data(input, "width"), 16384),
    height = integer(data(input, "height"), 16384);
  const area = width * height;
  if (!width || !height || area > 32_000_000) reject();
  const raw = data(input, "paints");
  if (!Array.isArray(raw) || Object.getPrototypeOf(raw) !== Array.prototype) reject();
  const n = integer(data(raw, "length"), 100_000);
  // Preserve the validation/endpoint envelope before projecting any input.
  // Dense history and private counts are needed only for a possible pair.
  charge(n * 128);
  const invalid = new Uint8Array(n);
  const object = (v: unknown, fields: number) => {
    plain(v);
    charge(32 + fields * 32);
    step();
  };
  const number = (v: unknown): number => {
    step();
    if (typeof v !== "number" || !Number.isFinite(v)) reject();
    return v;
  };
  const string = (v: unknown, max: number): string => {
    step();
    if (typeof v !== "string" || v.length > max) reject();
    charge(v.length * 2);
    return v;
  };
  const array = <T>(v: unknown, max: number, item: (v: unknown) => T, typed = false): T[] => {
    let length: number, borrowed: number;
    if (typed && ArrayBuffer.isView(v)) {
      if (
        Reflect.apply(typedTag, v, []) !== "Uint32Array" ||
        Object.getPrototypeOf(v) !== Uint32Array.prototype
      )
        reject();
      length = integer(Reflect.apply(typedLength, v, []), max);
      borrowed = 4;
    } else {
      if (!Array.isArray(v) || Object.getPrototypeOf(v) !== Array.prototype) reject();
      length = integer(data(v, "length"), max);
      borrowed = 8;
    }
    charge(32 + length * (8 + borrowed));
    const out = new Array<T>(length);
    for (let i = 0; i < length; i++) {
      step();
      out[i] = item(data(v, String(i)));
    }
    return out;
  };
  const projectSlot = (v: unknown): SourceGlyphSlot => {
    object(v, 7);
    const rawIndex = number(data(v, "rawIndex")),
      glyphWidth = number(data(v, "glyphWidth"));
    const origin = array(data(v, "origin"), 2, number),
      advance = array(data(v, "advance"), 2, number);
    const endDescriptor = Object.getOwnPropertyDescriptor(v as object, "end");
    step();
    let end: [number, number] | undefined;
    if (endDescriptor) {
      if (!("value" in endDescriptor)) reject();
      charge(32);
      const copied = array(endDescriptor.value, 2, number);
      if (copied.length !== 2) reject();
      end = copied as [number, number];
    }
    const tjBefore = array(data(v, "tjBefore"), 50_000, (tj) => {
      object(tj, 3);
      return {
        rawIndex: number(data(tj, "rawIndex")),
        value: number(data(tj, "value")),
        textDelta: number(data(tj, "textDelta")),
      };
    });
    const state = data(v, "state");
    object(state, 11);
    return {
      rawIndex,
      glyphWidth,
      origin: origin as [number, number],
      advance: advance as [number, number],
      ...(end === undefined ? {} : { end }),
      tjBefore,
      state: {
        fontRef: string(data(state, "fontRef"), 200),
        fontMatrix: array(data(state, "fontMatrix"), 6, number),
        deviceTextMatrix: array(data(state, "deviceTextMatrix"), 6, number),
        fontSize: number(data(state, "fontSize")),
        hscale: number(data(state, "hscale")),
        charSpacing: number(data(state, "charSpacing")),
        wordSpacing: number(data(state, "wordSpacing")),
        rise: number(data(state, "rise")),
        mode: number(data(state, "mode")),
        fillAlpha: number(data(state, "fillAlpha")),
        strokeAlpha: number(data(state, "strokeAlpha")),
      },
    };
  };
  const pixels = (v: unknown): number[] => {
    let last = -1;
    return array(
      v,
      area,
      (value) => {
        // Keep the projection loop and scalar charges. Validate this same own
        // descriptor value before storing it, without a second list traversal.
        const pixel = number(value);
        integer(pixel, area - 1);
        if (pixel <= last) reject();
        last = pixel;
        return pixel;
      },
      true,
    );
  };
  const projectPaint = (v: unknown): Paint => {
    object(v, 8);
    const source = data(v, "source");
    object(source, 5);
    const kind = string(data(source, "kind"), 32),
      ordinal = data(source, "glyphOrdinal");
    const p: Paint = {
      source: {
        paintId: number(data(source, "paintId")),
        operatorOrder: number(data(source, "operatorOrder")),
        callOrdinal: number(data(source, "callOrdinal")),
        glyphOrdinal: ordinal === null ? null : number(ordinal),
        kind,
      },
      signature: string(data(v, "signature"), 65536),
      support: pixels(data(v, "support")),
      clipped: pixels(data(v, "clipped")),
      opaqueOverwritePixels: pixels(data(v, "opaqueOverwritePixels")),
      fullyClearedPixels: pixels(data(v, "fullyClearedPixels")),
      boundaryContact: false,
    };
    const boundary = data(v, "boundaryContact");
    step();
    if (typeof boundary !== "boolean") reject();
    p.boundaryContact = boundary;
    if (kind === "text-fill" || kind === "text-stroke")
      p.sourceSlot = projectSlot(data(v, "sourceSlot"));
    return p;
  };
  const paints: Paint[] = [],
    ids = new Set<number>();
  let hasCandidate = false,
    previousMode0Fill = false;
  const kinds = new Set(["text-fill", "text-stroke", "geometry-fill", "geometry-stroke", "image"]);
  const subsets = (support: number[], clipped: number[], opaque: number[], clear: number[]) => {
    let source = 0,
      overwrite = 0,
      erased = 0;
    let nextOpaque: number | undefined, nextClear: number | undefined;
    if (opaque.length) {
      step();
      nextOpaque = opaque[0];
    }
    if (clear.length) {
      step();
      nextClear = clear[0];
    }
    for (const pixel of clipped) {
      // One prepaid clipped visit supplies the same scalar to all three
      // membership checks. Neither substream rereads a clipped prefix.
      step();
      while (source < support.length && support[source] < pixel) {
        step();
        source++;
      }
      if (support[source] !== pixel) reject();
      if (nextOpaque !== undefined) {
        if (nextOpaque < pixel) reject();
        if (nextOpaque === pixel) {
          step();
          overwrite++;
          nextOpaque = overwrite < opaque.length ? opaque[overwrite] : undefined;
        }
      }
      if (nextClear !== undefined) {
        if (nextClear < pixel) reject();
        if (nextClear === pixel) {
          step();
          erased++;
          nextClear = erased < clear.length ? clear[erased] : undefined;
        }
      }
    }
    if (overwrite !== opaque.length || erased !== clear.length) reject();
  };
  for (let i = 0; i < n; i++) {
    const p = projectPaint(data(raw, String(i)));
    paints.push(p);
    const s = p.source;
    plain(s);
    integer(s.paintId);
    integer(s.operatorOrder);
    integer(s.callOrdinal);
    if (ids.has(s.paintId) || !kinds.has(s.kind)) reject();
    ids.add(s.paintId);
    if (s.kind.startsWith("text-")) integer(s.glyphOrdinal);
    else if (s.glyphOrdinal !== null) reject();
    if (typeof p.signature !== "string" || typeof p.boundaryContact !== "boolean") reject();
    subsets(p.support, p.clipped, p.opaqueOverwritePixels, p.fullyClearedPixels);
    const slot = p.sourceSlot;
    if (s.kind.startsWith("text-")) {
      if (!slot) reject();
      plain(slot);
      integer(slot.rawIndex);
      if (
        typeof slot.glyphWidth !== "number" ||
        slot.glyphWidth < 0 ||
        !Array.isArray(slot.origin) ||
        slot.origin.length !== 2 ||
        !slot.origin.every((x: unknown) => typeof x === "number") ||
        !Array.isArray(slot.advance) ||
        slot.advance.length !== 2 ||
        !slot.advance.every((x: unknown) => typeof x === "number") ||
        !Array.isArray(slot.tjBefore)
      )
        reject();
      for (const tj of slot.tjBefore) {
        plain(tj);
        integer(tj.rawIndex);
        if (typeof tj.value !== "number" || typeof tj.textDelta !== "number") reject();
      }
      const state = slot.state;
      plain(state);
      if (
        typeof state.fontRef !== "string" ||
        !state.fontRef.length ||
        state.fontRef.length > 200 ||
        !Array.isArray(state.fontMatrix) ||
        state.fontMatrix.length !== 6 ||
        !Array.isArray(state.deviceTextMatrix) ||
        state.deviceTextMatrix.length !== 6
      )
        reject();
      for (let i = 0; i < 6; i++) {
        step();
        if (
          typeof state.fontMatrix[i] !== "number" ||
          typeof state.deviceTextMatrix[i] !== "number"
        )
          reject();
      }
      for (const key of STATE_SCALARS) if (typeof state[key] !== "number") reject();
      if (
        state.fontSize <= 0 ||
        state.hscale <= 0 ||
        !Number.isInteger(state.mode) ||
        state.mode < 0 ||
        state.mode > 7 ||
        state.fillAlpha < 0 ||
        state.fillAlpha > 1 ||
        state.strokeAlpha < 0 ||
        state.strokeAlpha > 1
      )
        reject();
    }
    let safe =
      s.kind === "text-fill" &&
      !p.boundaryContact &&
      p.fullyClearedPixels.length === 0 &&
      p.support.length === p.clipped.length &&
      slot &&
      Array.isArray(slot.origin) &&
      slot.origin.length === 2 &&
      Array.isArray(slot.advance) &&
      slot.advance.length === 2 &&
      slot.advance[0] > 0 &&
      slot.advance[1] === 0 &&
      (slot.end === undefined ||
        (slot.end[0] > slot.origin[0] && slot.end[1] === slot.origin[1])) &&
      Array.isArray(slot.tjBefore) &&
      slot.tjBefore.length === 0 &&
      slot.state &&
      slot.state.mode === 0;
    if (safe && slot && policy === "strict-slot") {
      integer(slot.rawIndex);
      for (const pixel of p.support) {
        step();
        const x = pixel % width;
        if (!(
          x + 1 >= slot.origin[0] &&
          x <= (slot.end === undefined ? slot.origin[0] + slot.advance[0] : slot.end[0])
        ))
          safe = false;
      }
    }
    if (!safe) invalid[i] = 1;
    // Necessary condition only: keep original adjacency, including intervening
    // geometry/strokes. Even unsafe mode0 fills conservatively remain candidates.
    step();
    const mode0Fill = s.kind === "text-fill" && slot?.state.mode === 0;
    if (previousMode0Fill && mode0Fill) hasCandidate = true;
    previousMode0Fill = mode0Fill;
  }
  if (!hasCandidate) {
    charge(64); // result, stats and both empty arrays, before allocation
    return Object.freeze({
      pairs: Object.freeze([]),
      eligiblePaintIds: Object.freeze([]),
      stats: Object.freeze({ peakBytes: peak, visits }),
    });
  }
  const available = peakLimit - resident;
  let counts: Uint8Array | undefined,
    privateCount: Uint32Array,
    shared: number[][],
    opaqueHit: Uint8Array | undefined;
  if (area * 13 <= available) {
    charge(area * 13);
    counts = new Uint8Array(area);
    const first = new Int32Array(area),
      second = new Int32Array(area),
      latestNontext = new Uint32Array(area);
    privateCount = new Uint32Array(n);
    let seenText = false;
    for (let i = 0; i < n; i++) {
      step(); // Newly separate traversal consumes only the owned projection.
      const p = paints[i],
        s = p.source;
      // Prefix nontext cannot be later than any pixel's first text. Its stored
      // index therefore never satisfies latestNontext > first + 1. Keep every
      // input validation above, but omit this unused history traversal itself.
      if (s.kind.startsWith("text-")) seenText = true;
      if (!seenText) continue;
      for (const pixel of p.support) {
        step();
        if (!s.kind.startsWith("text-")) {
          // Zero denotes no nontext; preserve original array order, including 0.
          latestNontext[pixel] = i + 1;
        } else {
          if (!counts[pixel]) first[pixel] = i;
          else if (counts[pixel] === 1) second[pixel] = i;
          if (counts[pixel] < 3) counts[pixel]++;
        }
      }
    }
    shared = Array.from({ length: Math.max(0, n - 1) }, () => []);
    for (let i = 0; i < n; i++) {
      const p = paints[i];
      if (!p.source.kind.startsWith("text-")) continue;
      for (const pixel of p.support) {
        step();
        // Prefix backgrounds are already present in the actual probe backdrop.
        // Any later/interleaved nontext touching the whole glyph stays unsafe.
        if (latestNontext[pixel] > first[pixel] + 1) invalid[i] = 1;
        const count = counts[pixel];
        if (count === 1) privateCount[i]++;
        else if (count > 2) invalid[i] = 1;
        else {
          const a = first[pixel],
            b = second[pixel];
          if (b !== a + 1) invalid[i] = 1;
          else if (i === a) {
            charge(16);
            shared[a].push(pixel);
          }
        }
      }
    }
  } else {
    // Only owned, validated projections enter this fallback. Prefix nontext
    // is already in the backdrop and cannot follow the first text paint.
    let f = 0;
    while (f < n) {
      step();
      if (paints[f].source.kind.startsWith("text-")) break;
      f++;
    }
    let lo = area,
      hi = -1,
      textPixels = 0;
    for (let i = f; i < n; i++) {
      step();
      const paint = paints[i],
        support = paint.support;
      if (support.length) {
        lo = Math.min(lo, support[0]);
        hi = Math.max(hi, support[support.length - 1]);
      }
      if (paint.source.kind.startsWith("text-")) textPixels += support.length;
    }
    const rowLo = hi < 0 ? 0 : Math.floor(lo / width),
      rowSpan = hi < 0 ? 0 : Math.floor(hi / width) - rowLo + 1;
    if (!Number.isSafeInteger(rowSpan) || rowSpan < 0 || rowSpan > height || height > 16384)
      reject();
    // Four paint cursors/links and one hit byte, bucket-head upper bound,
    // and fixed headers. privateCount/shared keep the existing n*128 envelope.
    const fixed = 17 * n + 4 * (rowSpan + 1) + 256;
    // Headroom for selecting R, not a second resident charge. Original tail
    // charges remain: 16J + 8K + 64P + 17n + 64 <= tailUpper.
    const tailUpper = 24 * textPixels + 81 * n + 128;
    const rows = rowSpan
      ? Math.min(rowSpan, Math.max(1, Math.floor((available - fixed - tailUpper) / (15 * width))))
      : 0;
    const bands = rows ? Math.ceil(rowSpan / rows) : 0;
    if (!Number.isSafeInteger(bands) || bands < 0 || bands > rowSpan || bands > 16384) reject();
    // Charge before allocation; empty support pays no fifteen-byte row payload.
    charge(fixed + 15 * width * rows);
    privateCount = new Uint32Array(n);
    shared = Array.from({ length: Math.max(0, n - 1) }, () => []);
    opaqueHit = new Uint8Array(n);
    if (rowSpan) {
      const cursor = new Uint32Array(n),
        start = new Uint32Array(n),
        opaqueCursor = new Uint32Array(n),
        next = new Int32Array(n),
        head = new Int32Array(bands),
        slots = rows * width,
        bandCounts = new Uint8Array(slots),
        stamp = new Uint16Array(slots),
        first = new Int32Array(slots),
        second = new Int32Array(slots),
        latestNontext = new Uint32Array(slots);
      // Implicit typed-array zeroing belongs to the logical buffer model.
      // Explicit initialization and every explicit loop iteration pay step().
      for (let band = 0; band < bands; band++) {
        step();
        head[band] = -1;
      }
      for (let i = f; i < n; i++) {
        step();
        const support = paints[i].support;
        if (!support.length) continue;
        const band = Math.floor((Math.floor(support[0] / width) - rowLo) / rows);
        if (band < 0 || band >= bands) reject();
        next[i] = head[band];
        head[band] = i;
      }
      // E=suffix support entries, T=text support, O=text opaque, and occupied
      // paint-band buckets B<=E. Work <=2n+1-f+2*bands+3B+E+T+O,
      // hence <=2n+1+2*rowSpan+4E+T+O. Other planner phases are unchanged.
      for (let band = 0; band < bands; band++) {
        step();
        const base = (rowLo + band * rows) * width,
          end = Math.min(base + slots, (rowLo + rowSpan) * width),
          epoch = band + 1;
        // Phase one: include all text, even unsafe/stroke text. Prepend bucket
        // order cannot define first/second text or the latest nontext index.
        for (let i = head[band]; i !== -1; i = next[i]) {
          step();
          const paint = paints[i],
            support = paint.support,
            text = paint.source.kind.startsWith("text-");
          start[i] = cursor[i];
          let at = cursor[i];
          while (at < support.length && support[at] < end) {
            step();
            const k = support[at] - base;
            if (stamp[k] !== epoch) {
              stamp[k] = epoch;
              bandCounts[k] = 0;
              latestNontext[k] = 0;
            }
            if (text) {
              const count = bandCounts[k];
              if (!count) first[k] = i;
              else if (i < first[k]) {
                second[k] = first[k];
                first[k] = i;
              } else if (count === 1 || i < second[k]) second[k] = i;
              if (count < 3) bandCounts[k]++;
            } else latestNontext[k] = Math.max(latestNontext[k], i + 1);
            at++;
          }
          cursor[i] = at;
        }
        // Phase two: classify text globally and accumulate opaque hits across
        // all bands, not just the shared pixels of the current adjacent pair.
        for (let i = head[band]; i !== -1; i = next[i]) {
          step();
          const paint = paints[i];
          if (!paint.source.kind.startsWith("text-")) continue;
          const support = paint.support;
          for (let at = start[i]; at < cursor[i]; at++) {
            step();
            const pixel = support[at],
              k = pixel - base,
              count = bandCounts[k];
            if (latestNontext[k] > first[k] + 1) invalid[i] = 1;
            if (count === 1) privateCount[i]++;
            else if (count > 2) invalid[i] = 1;
            else {
              const a = first[k],
                b = second[k];
              if (b !== a + 1) invalid[i] = 1;
              else if (i === a) {
                charge(16);
                shared[a].push(pixel);
              }
            }
          }
          const opaque = paint.opaqueOverwritePixels;
          let at = opaqueCursor[i];
          while (at < opaque.length && opaque[at] < end) {
            step();
            const k = opaque[at] - base;
            // opaque subset clipped subset support was already validated.
            // A missing epoch is not permission to invent an observed zero.
            if (stamp[k] !== epoch) reject();
            if (bandCounts[k] > 1) opaqueHit[i] = 1;
            at++;
          }
          opaqueCursor[i] = at;
        }
        // Phase three alone edits links. Save the old next pointer before
        // inserting into the strictly later band of the next support pixel.
        let i = head[band];
        while (i !== -1) {
          step();
          const successor = next[i],
            support = paints[i].support;
          if (cursor[i] < support.length) {
            const target = Math.floor((Math.floor(support[cursor[i]] / width) - rowLo) / rows);
            if (target <= band || target >= bands) reject();
            next[i] = head[target];
            head[target] = i;
          }
          i = successor;
        }
        head[band] = -1;
      }
    }
  }
  // State equality is over owned bounded values, not a source-authentication claim.
  const equalState = (a: SourceGlyphSlot["state"], b: SourceGlyphSlot["state"]): boolean => {
    step();
    if (a.fontRef !== b.fontRef) return false;
    for (const key of STATE_SCALARS) {
      step();
      if (a[key] !== b[key]) return false;
    }
    for (let i = 0; i < 6; i++) {
      step();
      if (a.fontMatrix[i] !== b.fontMatrix[i] || a.deviceTextMatrix[i] !== b.deviceTextMatrix[i])
        return false;
    }
    return true;
  };
  for (let i = 0; i < n - 1; i++) {
    step();
    if (!shared[i].length) continue;
    const a = paints[i],
      b = paints[i + 1],
      x = a.sourceSlot,
      y = b.sourceSlot;
    const safe =
      !invalid[i] &&
      !invalid[i + 1] &&
      a.source.operatorOrder === b.source.operatorOrder &&
      a.source.glyphOrdinal! + 1 === b.source.glyphOrdinal &&
      a.source.callOrdinal + 1 === b.source.callOrdinal &&
      x!.rawIndex + 1 === y!.rawIndex &&
      (x!.end === undefined ? x!.origin[0] + x!.advance[0] : x!.end[0]) === y!.origin[0] &&
      x!.origin[1] === y!.origin[1] &&
      a.signature === b.signature &&
      equalState(x!.state, y!.state);
    let opaque = false;
    if (opaqueHit) opaque = !!(opaqueHit[i] || opaqueHit[i + 1]);
    else
      for (const p of [a, b])
        for (const pixel of p.opaqueOverwritePixels) {
          step();
          if (counts![pixel] > 1) opaque = true;
        }
    if (!safe || opaque) {
      invalid[i] = 1;
      invalid[i + 1] = 1;
    }
  }
  const queue: number[] = [];
  charge(n * 8);
  for (let i = 0; i < n; i++) {
    step();
    if (!privateCount[i]) invalid[i] = 1;
    if (invalid[i]) queue.push(i);
  }
  // Each endpoint is queued once; every actual adjacent overlap propagates failure.
  for (let at = 0; at < queue.length; at++) {
    step();
    const i = queue[at];
    for (const j of [i - 1, i + 1])
      if (j >= 0 && j < n && shared[Math.min(i, j)].length && !invalid[j]) {
        invalid[j] = 1;
        queue.push(j);
      }
  }
  const pairs: Readonly<{
    earlierPaintId: number;
    laterPaintId: number;
    pixels: readonly number[];
  }>[] = [];
  charge(n);
  const included = new Uint8Array(n);
  for (let i = 0; i < n - 1; i++)
    if (shared[i].length && !invalid[i] && !invalid[i + 1]) {
      charge(64 + shared[i].length * 8);
      included[i] = included[i + 1] = 1;
      pairs.push(
        Object.freeze({
          earlierPaintId: paints[i].source.paintId,
          laterPaintId: paints[i + 1].source.paintId,
          pixels: Object.freeze([...shared[i]]),
        }),
      );
    }
  charge(n * 8 + 64);
  const eligiblePaintIds: number[] = [];
  for (let i = 0; i < n; i++) {
    step();
    if (included[i]) eligiblePaintIds.push(paints[i].source.paintId);
  }
  return Object.freeze({
    pairs: Object.freeze(pairs),
    eligiblePaintIds: Object.freeze(eligiblePaintIds),
    stats: Object.freeze({ peakBytes: peak, visits }),
  });
}
