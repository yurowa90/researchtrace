/** Streaming arithmetic reference, NOT authenticated renderer evidence.
 * initialPixel is an explicit uniform initial condition, not an observation.
 * Retains latest pixel bytes and origin history; never retains caller frames.
 * Source-path complexity belongs to the upstream observer, not this calculator.
 */
type Source = {
  paintId: number;
  operatorOrder: number;
  callOrdinal: number;
  glyphOrdinal: number | null;
  kind: string;
};
type Tile = {
  x: number;
  y: number;
  width: number;
  height: number;
  beforeRGBA: ArrayLike<number>;
  afterRGBA: ArrayLike<number>;
};
type Packet = {
  source: Source;
  support: readonly number[];
  clipped: readonly number[];
  /** Caller-supplied arithmetic channel, not authenticated renderer evidence. */
  actualBackdropChanges?: readonly number[];
  opaqueOverwritePixels?: readonly number[];
  fullyClearedPixels?: readonly number[];
  boundaryContact: boolean;
  outsidePage: "unknown";
  tiles: readonly Tile[];
};
type Limits = { readBytes: number; peakBytes: number; memberships: number; originVisits: number };
type Assessment = {
  source: Source;
  paintId: number;
  verified: boolean;
  clipLoss: number;
  occludedSameColor: number;
  disturbedAt: number | null;
  boundaryContact: boolean;
  outsidePage: "unknown";
};
const ERROR = "PDF_PIXEL_PROVENANCE_NOT_VERIFIED",
  LIMIT = "PDF_RASTER_LIMIT";
const KINDS = new Set([
  "text-fill",
  "text-stroke",
  "geometry-fill",
  "geometry-stroke",
  "image",
  "clear",
]);
const MAX_MANIFEST = 200_000;
// Larger domains retain the padding Set; never allocate an unbounded bitset.
const BITSET_MAX_BYTES = 2 ** 26;
function reject(): never {
  throw new Error(ERROR);
}
function integer(v: unknown): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
}
function text(kind: string): boolean {
  return kind === "text-fill" || kind === "text-stroke";
}
function source(value: Source): Source {
  if (!value || typeof value !== "object") reject();
  const { paintId, operatorOrder, callOrdinal, glyphOrdinal, kind } = value;
  if (
    ![paintId, operatorOrder, callOrdinal].every(integer) ||
    !KINDS.has(kind) ||
    (text(kind) ? !integer(glyphOrdinal) : glyphOrdinal !== null)
  )
    reject();
  return Object.freeze({ paintId, operatorOrder, callOrdinal, glyphOrdinal, kind });
}
function matches(a: Source, b: Source): boolean {
  return (
    a.paintId === b.paintId &&
    a.operatorOrder === b.operatorOrder &&
    a.callOrdinal === b.callOrdinal &&
    a.glyphOrdinal === b.glyphOrdinal &&
    a.kind === b.kind
  );
}
function packed(data: ArrayLike<number>, offset: number, afterRead?: () => void): number {
  let value = 0;
  for (let c = 0; c < 4; c++) {
    const part = data[offset + c];
    afterRead?.();
    if (!integer(part) || part > 255) reject();
    value += part * 2 ** (c * 8);
  }
  return value;
}
function sortedHas(list: readonly number[], pixel: number): boolean {
  let lo = 0,
    hi = list.length;
  while (lo < hi) {
    const middle = lo + Math.floor((hi - lo) / 2);
    if (list[middle] < pixel) lo = middle + 1;
    else hi = middle;
  }
  return lo < list.length && list[lo] === pixel;
}
function metric(tile: object, key: "x" | "y" | "width" | "height"): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(tile, key);
  return descriptor && "value" in descriptor ? descriptor.value : undefined;
}
function subset(part: readonly number[], whole: readonly number[]): void {
  let at = 0;
  for (const p of part) {
    while (at < whole.length && whole[at] < p) at++;
    if (whole[at] !== p) reject();
  }
}
export function createSparsePixelProvenance(input: {
  width: number;
  height: number;
  initialPixel: ArrayLike<number>;
  manifest: readonly Source[];
  limits: Limits;
  finishAccounting?: { retainBytes(bytes: number): void; releaseBytes(bytes: number): void };
}) {
  // Capture only own data methods once. Later caller mutation cannot select a
  // different accounting implementation; this numeric API grants no authority.
  const accountingDescriptor = Object.getOwnPropertyDescriptor(input, "finishAccounting");
  let accountingOwner: object | undefined;
  let retainFinishBytes: ((bytes: number) => void) | undefined;
  let releaseFinishBytes: ((bytes: number) => void) | undefined;
  if (accountingDescriptor) {
    if (!("value" in accountingDescriptor)) reject();
    const accounting = accountingDescriptor.value;
    if (accounting !== undefined) {
      if (!accounting || typeof accounting !== "object") reject();
      const retain = Object.getOwnPropertyDescriptor(accounting, "retainBytes");
      const release = Object.getOwnPropertyDescriptor(accounting, "releaseBytes");
      if (
        !retain ||
        !("value" in retain) ||
        typeof retain.value !== "function" ||
        !release ||
        !("value" in release) ||
        typeof release.value !== "function"
      )
        reject();
      accountingOwner = accounting;
      retainFinishBytes = retain.value;
      releaseFinishBytes = release.value;
    }
  }
  const { width, height } = input;
  if (
    !integer(width) ||
    !integer(height) ||
    !width ||
    !height ||
    !Number.isSafeInteger(width * height * 4)
  )
    reject();
  if (!input.initialPixel || input.initialPixel.length !== 4 || !Array.isArray(input.manifest))
    reject();
  if (input.manifest.length > MAX_MANIFEST) throw new Error(LIMIT);
  const initial = packed(input.initialPixel, 0),
    count = width * height;
  if (
    !input.limits ||
    typeof input.limits !== "object" ||
    Array.isArray(input.limits) ||
    Reflect.ownKeys(input.limits).some(
      (k) => !["readBytes", "peakBytes", "memberships", "originVisits"].includes(k as string),
    )
  )
    reject();
  const limits = { ...input.limits };
  if (![limits.readBytes, limits.peakBytes, limits.memberships, limits.originVisits].every(integer))
    reject();
  if (input.manifest.length * 64 + 4 > limits.peakBytes) throw new Error(LIMIT);
  const manifest = input.manifest.map(source);
  const ids = new Set<number>();
  let previous: Source | undefined;
  for (const row of manifest) {
    if (
      ids.has(row.paintId) ||
      (previous &&
        (row.paintId <= previous.paintId ||
          row.operatorOrder < previous.operatorOrder ||
          (row.operatorOrder === previous.operatorOrder &&
            row.callOrdinal <= previous.callOrdinal)))
    )
      reject();
    ids.add(row.paintId);
    previous = row;
  }
  let state: "open" | "finished" | "failed" | "disposed" = "open";
  let finishing = false;
  let pushing = false;
  let readBytes = 0,
    memberships = 0,
    currentOriginMemberships = 0,
    originVisits = 0,
    resident = 0,
    peak = 0,
    cursor = 0;
  const latest = new Map<number, number>(),
    origins = new Map<number, Set<number>>();
  const assessments: Assessment[] = [];
  let earlierTextSupport: Uint8Array | undefined;
  // Explicit working-buffer units; JS engine/Map allocator overhead and RSS are not measured.
  const reserve = (bytes: number) => {
    if (state !== "open") reject();
    if (bytes > limits.peakBytes - resident) throw new Error(LIMIT);
    resident += bytes;
    peak = Math.max(peak, resident);
  };
  const charge = (key: "readBytes" | "memberships" | "originVisits", amount: number) => {
    if (!integer(amount)) reject();
    if (key === "readBytes") {
      if (amount > limits.readBytes - readBytes) throw new Error(LIMIT);
      readBytes += amount;
    } else if (key === "memberships") {
      if (amount > limits.memberships - memberships) throw new Error(LIMIT);
      memberships += amount;
    } else {
      if (amount > limits.originVisits - originVisits) throw new Error(LIMIT);
      originVisits += amount;
    }
  };
  const revoke = () => {
    latest.clear();
    origins.clear();
    earlierTextSupport = undefined;
    assessments.length = 0;
    currentOriginMemberships = 0;
    resident = 0;
  };
  const guard = (expected: "open" | "finished") => {
    if (state !== expected) reject();
  };
  const failed = (error: unknown, preserveLimit = false): never => {
    if (state !== "disposed") state = "failed";
    revoke();
    if (error instanceof Error && error.message === LIMIT)
      throw preserveLimit ? error : new Error(LIMIT);
    return reject();
  };
  reserve(manifest.length * 64 + 4);
  // Irreversible actual support history, independent of current origin lifetime.
  // No geometry fill means this additional history is unnecessary.
  if (manifest.some((row) => row.kind === "geometry-fill")) {
    const bytes = Math.ceil(count / 8);
    reserve(bytes);
    earlierTextSupport = new Uint8Array(bytes);
  }
  const list = (data: readonly number[] | undefined): number[] => {
    if (data === undefined) return [];
    if (!Array.isArray(data)) reject();
    const length = data.length;
    if (!integer(length) || length > count) reject();
    charge("memberships", length);
    reserve(length * 8);
    let prior = -1;
    const result: number[] = [];
    for (let index = 0; index < length; index++) {
      const p = data[index];
      if (!integer(p) || p >= count || p <= prior) reject();
      prior = p;
      result.push(p);
    }
    return result;
  };
  return Object.freeze({
    push(packet: Packet): void {
      // Refused before any caller read; a nested call never owns or clears the flag.
      if (pushing) return failed(new Error(ERROR));
      pushing = true;
      try {
        guard("open");
        if (finishing) reject();
        if (!packet) reject();
        const joinedSource = source(packet.source);
        const boundaryContact = packet.boundaryContact;
        if (
          cursor >= manifest.length ||
          !matches(joinedSource, manifest[cursor]) ||
          typeof boundaryContact !== "boolean" ||
          packet.outsidePage !== "unknown" ||
          !Array.isArray(packet.support) ||
          !Array.isArray(packet.clipped) ||
          !Array.isArray(packet.tiles)
        )
          reject();
        const backdropInput = packet.actualBackdropChanges;
        if (backdropInput !== undefined && joinedSource.kind !== "geometry-stroke") reject();
        const startResident = resident;
        const backdropChanges = list(backdropInput);
        // Own sorted memberships bound validation/merge work before traversing D.
        // D membership uses binary search instead of another temporary Set.
        const support = list(packet.support),
          clipped = list(packet.clipped),
          overwrite = list(packet.opaqueOverwritePixels),
          cleared = list(packet.fullyClearedPixels);
        subset(clipped, support);
        subset(overwrite, clipped);
        subset(cleared, clipped);
        if (
          (cleared.length && joinedSource.kind !== "clear") ||
          (overwrite.length && joinedSource.kind === "clear")
        )
          reject();
        // Retain pairs for changed U only; unchanged U has its own seen ledger.
        // Padding remains independent, with every byte and continuity validated.
        const tileBytes = new Map<number, [number, number]>();
        const padBytes = Math.ceil(count / 8),
          padSet = new Set<number>(),
          sameSet = new Set<number>();
        let padBits: Uint8Array | undefined,
          sameBits: Uint8Array | undefined,
          padChanged = false;
        const sameSeen = (pixel: number) =>
          sameBits ? !!(sameBits[Math.floor(pixel / 8)] & (1 << (pixel % 8))) : sameSet.has(pixel);
        for (const tile of packet.tiles) {
          if (!tile) reject();
          // Snapshot all four descriptors in order before validation. Accessors,
          // inherited and absent geometry are refused without invoking getters.
          const geometry = [
            metric(tile, "x"),
            metric(tile, "y"),
            metric(tile, "width"),
            metric(tile, "height"),
          ];
          if (!geometry.every(integer)) reject();
          const [tx, ty, tw, th] = geometry as number[];
          if (!tw || !th || tx + tw > width || ty + th > height) reject();
          const area = tw * th;
          if (
            !Number.isSafeInteger(area * 8) ||
            !tile.beforeRGBA ||
            !tile.afterRGBA ||
            tile.beforeRGBA.length !== area * 4 ||
            tile.afterRGBA.length !== area * 4
          )
            reject();
          charge("readBytes", area * 8);
          // Geometry and owned memberships are stable even if a byte getter
          // changes the caller's tile. Byte [[Get]] order/count stay unchanged.
          for (let y = 0; y < th; y++)
            for (let x = 0; x < tw; x++) {
              const pixel = (ty + y) * width + tx + x,
                offset = (y * tw + x) * 4,
                owned = sortedHas(support, pixel) || sortedHas(backdropChanges, pixel),
                slot = Math.floor(pixel / 8),
                bit = 1 << (pixel % 8);
              if (owned) {
                if (tileBytes.has(pixel) || sameSeen(pixel)) reject();
                // The value is unknown until both packed reads: prepay the full pair.
                reserve(16);
              } else if (padBits) {
                if (padBits[slot] & bit) reject();
              } else {
                if (padSet.has(pixel)) reject();
                if (padSet.size * 8 >= padBytes && padBytes <= BITSET_MAX_BYTES) {
                  // One irreversible migration: prepay both live copies before
                  // allocation, then refund exactly the replaced Set entries.
                  reserve(padBytes);
                  padBits = new Uint8Array(padBytes);
                  for (const p of padSet) padBits[Math.floor(p / 8)] |= 1 << (p % 8);
                  resident -= padSet.size * 8;
                  padSet.clear();
                } else reserve(8);
              }
              const before = packed(tile.beforeRGBA, offset),
                after = packed(tile.afterRGBA, offset);
              guard("open");
              if (before !== (latest.get(pixel) ?? initial)) reject();
              if (owned) {
                if (before !== after) tileBytes.set(pixel, [before, after]);
                else if (sameBits) {
                  sameBits[slot] |= bit;
                  resident -= 16;
                } else if (sameSet.size * 8 >= padBytes && padBytes <= BITSET_MAX_BYTES) {
                  // Keep pending16 live; only this ledger's savings pay for migration.
                  reserve(padBytes);
                  sameBits = new Uint8Array(padBytes);
                  for (const p of sameSet) sameBits[Math.floor(p / 8)] |= 1 << (p % 8);
                  resident -= sameSet.size * 8;
                  sameSet.clear();
                  sameBits[slot] |= bit;
                  resident -= 16;
                } else {
                  sameSet.add(pixel);
                  resident -= 8;
                }
              } else {
                if (before !== after) padChanged = true;
                if (padBits) padBits[slot] |= bit;
                else padSet.add(pixel);
              }
            }
        }
        guard("open");
        for (const p of support) if (!tileBytes.has(p) && !sameSeen(p)) reject();
        const clippedSet = new Set(clipped),
          overwriteSet = new Set(overwrite),
          clearedSet = new Set(cleared);
        reserve((clipped.length + overwrite.length + cleared.length) * 8);
        for (const p of backdropChanges) {
          const bytes = tileBytes.get(p);
          if (!bytes || bytes[0] === bytes[1]) reject();
        }
        const unchanged = tileBytes.size === 0 && !padChanged;
        for (const [p] of tileBytes) {
          // With D present, every tile change must appear in D, including
          // alpha-clipped changes. Without D, keep the original refusal.
          if (backdropInput !== undefined ? !sortedHas(backdropChanges, p) : !clippedSet.has(p))
            reject();
        }
        // Padding is outside both support and D, so no channel authorizes a
        // changed padding pixel. Keep this refusal at the original change stage.
        if (padChanged) reject();
        let intersectsEarlierText = false;
        if (joinedSource.kind === "geometry-fill")
          for (const pixel of support) {
            charge("originVisits", 1);
            if (earlierTextSupport![pixel >>> 3] & (1 << (pixel & 7))) intersectsEarlierText = true;
          }
        const noop =
          joinedSource.kind === "geometry-fill" &&
          unchanged &&
          support.length === clipped.length &&
          !intersectsEarlierText;
        let contributes = false;
        for (const pixel of clipped) if (tileBytes.has(pixel)) contributes = true;
        const observedAfter = (pixel: number) => {
          const bytes = tileBytes.get(pixel);
          if (bytes) return bytes[1];
          if (!sameSeen(pixel)) reject();
          return latest.get(pixel) ?? initial;
        };
        for (const p of overwrite) if (Math.floor(observedAfter(p) / 2 ** 24) !== 255) reject();
        for (const p of cleared) if (Math.floor(observedAfter(p) / 2 ** 24) !== 0) reject();
        const row: Assessment = {
          source: manifest[cursor],
          paintId: manifest[cursor].paintId,
          verified:
            text(manifest[cursor].kind) &&
            contributes &&
            support.length > 0 &&
            support.length === clipped.length,
          clipLoss: support.length - clipped.length,
          occludedSameColor: 0,
          disturbedAt: null,
          boundaryContact,
          outsidePage: "unknown",
        };
        let permanent = 64;
        reserve(64);
        assessments.push(row);
        // Sorted merge visits each alpha-clipped or actual-change pixel once.
        // D grants neither source alpha support nor overwrite/clear authority.
        let clippedAt = 0,
          backdropAt = 0;
        while (clippedAt < clipped.length || backdropAt < backdropChanges.length) {
          const alphaPixel = clippedAt < clipped.length ? clipped[clippedAt] : Infinity;
          const backdropPixel =
            backdropAt < backdropChanges.length ? backdropChanges[backdropAt] : Infinity;
          const pixel = Math.min(alphaPixel, backdropPixel);
          if (pixel === alphaPixel) clippedAt++;
          if (pixel === backdropPixel) backdropAt++;
          const bytes = tileBytes.get(pixel);
          if (!bytes && !sameSeen(pixel)) reject();
          // This merge visits each id once; read its prior value before latest changes.
          const before = bytes ? bytes[0] : (latest.get(pixel) ?? initial),
            after = bytes ? bytes[1] : before;
          const different = before !== after;
          let current = origins.get(pixel),
            nontext = false;
          if (current)
            for (const prior of current) {
              charge("originVisits", 1);
              if (!text(assessments[prior].source.kind)) nontext = true;
              if ((different || overwriteSet.has(pixel)) && text(assessments[prior].source.kind)) {
                assessments[prior].disturbedAt ??= row.paintId;
                assessments[prior].verified = false;
              }
            }
          if (text(row.source.kind)) {
            // Explicit opaque same-color redraw cannot establish another
            // visible text contribution. Preserve nonopaque sharing semantics
            // and the separate unchanged nontext-contamination rejection.
            if (!different && current?.size && (nontext || overwriteSet.has(pixel))) {
              row.occludedSameColor++;
              row.verified = false;
            } else if (nontext && !(different && overwriteSet.has(pixel))) {
              row.verified = false;
            }
          }
          if (clearedSet.has(pixel) || (different && overwriteSet.has(pixel))) {
            if (current) {
              const freed = 24 + current.size * 16;
              currentOriginMemberships -= current.size;
              resident -= freed;
              permanent -= freed;
            }
            origins.delete(pixel);
            current = undefined;
          }
          if (!clearedSet.has(pixel) && !noop) {
            if (!current) {
              reserve(24);
              permanent += 24;
              current = new Set();
              origins.set(pixel, current);
            }
            // Input memberships and live origins are independent uses of the
            // same cap, never added together. Tile area belongs to read/peak.
            if (currentOriginMemberships >= limits.memberships) throw new Error(LIMIT);
            currentOriginMemberships++;
            reserve(16);
            permanent += 16;
            current.add(cursor);
          }
          if (after === initial) {
            if (latest.delete(pixel)) {
              resident -= 16;
              permanent -= 16;
            }
          } else {
            if (!latest.has(pixel)) {
              reserve(16);
              permanent += 16;
            }
            latest.set(pixel, after);
          }
        }
        if (earlierTextSupport && text(joinedSource.kind))
          for (const pixel of support) {
            charge("originVisits", 1);
            earlierTextSupport[pixel >>> 3] |= 1 << (pixel & 7);
          }
        // Only owned latest bytes/origins/support history/assessment survive a push; no frames.
        guard("open");
        resident = startResident + permanent;
        cursor++;
      } catch (error) {
        failed(state === "open" ? error : new Error(ERROR));
      } finally {
        pushing = false;
      }
    },
    finish(input?: { finalRGBA: ArrayLike<number> }) {
      let retainFailure: unknown;
      try {
        guard("open");
        if (finishing || pushing) reject();
        finishing = true;
        if (cursor !== manifest.length) reject();
        const finalFrameVerified = input !== undefined;
        if (input !== undefined) {
          if (!input || typeof input !== "object") reject();
          // Read the caller property once. This compares supplied arithmetic
          // bytes, not authenticated renderer evidence; no frame is retained.
          const frame = input.finalRGBA;
          guard("open");
          const length = frame?.length;
          guard("open");
          charge("readBytes", count * 4);
          if (!frame || length !== count * 4) reject();
          // Borrowed full-D bytes participate in the logical working-buffer
          // budget during comparison, though they are neither copied nor kept.
          const extra = Math.max(0, resident + length - limits.peakBytes);
          if (!integer(extra) || !Number.isSafeInteger(limits.peakBytes + extra)) reject();
          let acquired = 0,
            borrowed = false;
          try {
            if (extra) {
              if (!retainFinishBytes) throw new Error(LIMIT);
              try {
                Reflect.apply(retainFinishBytes, accountingOwner, [extra]);
              } catch (error) {
                retainFailure = error;
                throw error;
              }
              // The callback may dispose or swallow a reentrant failure. Own
              // its successful lease before checking that the session survived.
              acquired = extra;
              guard("open");
              if (!finishing) reject();
            }
            if (length > limits.peakBytes + extra - resident) throw new Error(LIMIT);
            resident += length;
            peak = Math.max(peak, resident);
            borrowed = true;
            for (let pixel = 0; pixel < count; pixel++)
              if (packed(frame, pixel * 4, () => guard("open")) !== (latest.get(pixel) ?? initial))
                reject();
          } finally {
            if (borrowed && state === "open") resident -= length;
            if (acquired) {
              const bytes = acquired;
              acquired = 0;
              Reflect.apply(releaseFinishBytes!, accountingOwner, [bytes]);
            }
          }
        }
        guard("open");
        if (cursor !== manifest.length) reject();
        state = "finished";
        const checked = () => {
          try {
            guard("finished");
          } catch (error) {
            failed(error);
          }
        };
        const paints = Object.freeze(
          assessments.map((row) => {
            const result = {} as Assessment;
            for (const key of Object.keys(row) as (keyof Assessment)[])
              Object.defineProperty(result, key, {
                enumerable: true,
                get() {
                  checked();
                  return row[key];
                },
              });
            return Object.freeze(result);
          }),
        );
        return Object.freeze({
          get finalFrameVerified() {
            checked();
            return finalFrameVerified;
          },
          get paints() {
            checked();
            return paints;
          },
          currentOrigins(pixel: number): number[] {
            try {
              guard("finished");
              if (!integer(pixel) || pixel >= count) reject();
              return [...(origins.get(pixel) ?? [])].map((i) => manifest[i].paintId);
            } catch (error) {
              return failed(error);
            }
          },
          get stats() {
            checked();
            return Object.freeze({
              readBytes,
              peakBytes: peak,
              memberships,
              currentOriginMemberships,
              originVisits,
              accounting: "observer-working-buffers" as const,
            });
          },
        });
      } catch (error) {
        return failed(error, error === retainFailure);
      } finally {
        finishing = false;
      }
    },
    dispose() {
      if (state === "disposed") return;
      state = "disposed";
      revoke();
    },
  });
}
