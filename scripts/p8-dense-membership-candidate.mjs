// Local-only Vite experiment. The application does not import this plugin.
import { createHash } from "node:crypto";
import { resolve } from "node:path";

const pin = "7779dc9cca25d76f059940277f79aa915c2753d31390d10cb17aa8cd72be1025";
const helpers = `
class PixelBits {
  constructor(readonly bytes: Uint8Array, readonly length: number) {}
  has(pixel: number) {
    return !!(this.bytes[Math.floor(pixel / 8)] & (1 << (pixel % 8)));
  }
  *[Symbol.iterator]() {
    for (let slot = 0; slot < this.bytes.length; slot++) {
      const value = this.bytes[slot];
      if (value) for (let bit = 0; bit < 8; bit++)
        if (value & (1 << bit)) yield slot * 8 + bit;
    }
  }
}
type Membership = number[] | PixelBits;
function sortedHas(list: Membership, pixel: number): boolean {
  if (list instanceof PixelBits) return list.has(pixel);`;
const merge = `
function subset(part: Membership, whole: Membership): void {
  const stream = whole[Symbol.iterator]();
  let item = stream.next();
  for (const p of part) {
    while (!item.done && item.value < p) item = stream.next();
    if (item.done || item.value !== p) reject();
  }
}
function* union(left: Membership, right: Membership) {
  const a = left[Symbol.iterator](), b = right[Symbol.iterator]();
  let x = a.next(), y = b.next();
  while (!x.done || !y.done) {
    const pixel = Math.min(x.done ? Infinity : x.value, y.done ? Infinity : y.value);
    if (x.value === pixel) x = a.next();
    if (y.value === pixel) y = b.next();
    yield pixel;
  }
}
`;
const copy = `
    // No second traversal of caller-owned arrays. The density threshold bounds
    // each enumeration by 32 bit positions per member, even for sparse pages.
    const size = Math.ceil(count / 8);
    const dense = length >= 4096 && size <= BITSET_MAX_BYTES && size <= length * 4;
    reserve(dense ? size : length * 8);
    const bits = dense ? new Uint8Array(size) : undefined;
    const result: number[] = [];
    let prior = -1;
    for (let index = 0; index < length; index++) {
      const p = data[index];
      if (!integer(p) || p >= count || p <= prior) reject();
      prior = p;
      if (bits) bits[Math.floor(p / 8)] |= 1 << (p % 8);
      else result.push(p);
    }
    return bits ? new PixelBits(bits, length) : result;`;

// One numeric key/value pair per live pixel. The high part contains
// the first manifest index + 1 (0 means no origin), the low part all RGBA
// bytes. MAX_MANIFEST=200000 keeps the combined integer below 2^53.
const cells = `
  const radix = 2 ** 32;
  if (!Number.isSafeInteger((MAX_MANIFEST + 1) * radix - 1)) reject();
  const cells = new Map<number, number>();
  const extras = new Map<number, Set<number>>();
  function colorOf(pixel: number) {
    return (cells.get(pixel) ?? initial) % radix;
  }
  function* historyOf(pixel: number) {
    const first = Math.floor((cells.get(pixel) ?? 0) / radix);
    if (first) yield first - 1;
    const tail = extras.get(pixel);
    if (tail) yield* tail;
  }
`;
const update = `
          const old = cells.get(pixel);
          let first = Math.floor((old ?? 0) / radix);
          let tail = extras.get(pixel);
          if (isCleared || (different && isOverwrite)) {
            if (first) currentOriginMemberships--;
            first = 0;
            if (tail) {
              const freed = 24 + tail.size * 16;
              currentOriginMemberships -= tail.size;
              extras.delete(pixel);
              tail = undefined;
              resident -= freed;
              permanent -= freed;
            }
          }
          if (!isCleared && !noop) {
            if (currentOriginMemberships >= limits.memberships) throw new Error(LIMIT);
            currentOriginMemberships++;
            if (!first) first = cursor + 1;
            else {
              if (!tail) {
                reserve(24);
                permanent += 24;
                tail = new Set();
                extras.set(pixel, tail);
              }
              reserve(16);
              permanent += 16;
              tail.add(cursor);
            }
          }
          if (!first && after === initial) {
            if (cells.delete(pixel)) {
              resident -= 16;
              permanent -= 16;
            }
          } else {
            if (old === undefined) {
              reserve(16);
              permanent += 16;
            }
            cells.set(pixel, first * radix + after);
          }
        }
`;

export function denseMembershipCandidate({
  root,
  enabled = false,
  packedHistory = false,
  exclusiveInk = false,
  retireHistory = false,
}) {
  if (typeof retireHistory !== "boolean" || (retireHistory && !exclusiveInk))
    throw Error("DENSE_MODE");
  if (typeof exclusiveInk !== "boolean" || (exclusiveInk && !packedHistory))
    throw Error("DENSE_MODE");
  if (typeof enabled !== "boolean" || typeof packedHistory !== "boolean") throw Error("DENSE_MODE");
  const target = resolve(root, "lib/trace/record-extract/sparse-pixel-provenance.ts");
  let ready = false,
    applied = false;
  return {
    name: "p8-local-dense-membership",
    enforce: "pre",
    configResolved(config) {
      ready = config?.server?.hmr === false && config.command !== "build";
    },
    assertApplied() {
      if (enabled !== applied) throw Error("DENSE_NOT_APPLIED");
    },
    transform(input, id) {
      if (!enabled || id.split(/[?#]/)[0] !== target) return;
      if (
        !ready ||
        id !== target ||
        applied ||
        createHash("sha256").update(input).digest("hex") !== pin
      )
        throw Error("DENSE_PREMISE");
      let code = input;
      function edit(start, end, replacement) {
        const i = code.indexOf(start),
          j = end ? code.indexOf(end, i + start.length) : i + start.length;
        if (i < 0 || j <= i || code.lastIndexOf(start) !== i) throw Error("DENSE_ANCHOR");
        code = code.slice(0, i) + replacement + code.slice(j);
      }
      edit("function sortedHas(list: readonly number[], pixel: number): boolean {", null, helpers);
      edit("function subset(", "export function createSparsePixelProvenance", merge);
      edit(
        "const list = (data: readonly number[] | undefined): number[] =>",
        null,
        "const list = (data: readonly number[] | undefined): Membership =>",
      );
      edit("    reserve(length * 8);", "\n  };", copy);
      edit(
        "        let clippedAt = 0,",
        "          const bytes = tileBytes.get(pixel);",
        "        for (const pixel of union(clipped, backdropChanges)) {\n",
      );
      if (packedHistory) {
        edit("  const latest = new Map", "  const assessments:", cells);
        edit("latest.clear();\n    origins.clear();", null, "cells.clear();\n    extras.clear();");
        code = code.replaceAll("latest.get(pixel) ?? initial", "colorOf(pixel)");
        edit(
          "          let current = origins.get(pixel),",
          '              charge("originVisits", 1);',
          "          let nontext = false, hasOrigin = false;\n          for (const prior of historyOf(pixel)) {\n              hasOrigin = true;\n",
        );
        edit("current?.size", null, "hasOrigin");
        edit(
          "          if (isCleared || (different && isOverwrite)) {",
          "        if (earlierTextSupport && text(joinedSource.kind))",
          update,
        );
        edit("...(origins.get(pixel) ?? [])", null, "...historyOf(pixel)");
        if (/\b(?:origins|latest)\./.test(code)) throw Error("DENSE_UNREPLACED");
      }
      if (exclusiveInk) {
        // Two private pixel addresses per source. Zero means absent, -1 vetoes
        // the entire source. Every later clipped or backdrop hit is already
        // visited by the charged origin loop, even when RGBA stays the same.
        const init = "  reserve(manifest.length * 64 + 4);";
        edit(
          init,
          null,
          init +
            `
  reserve(64 + manifest.length * 8);
  let ink = new Int32Array(manifest.length * 2);`,
        );
        edit("cells.clear();", null, "ink = undefined!; cells.clear();");
        const visit =
          'charge("originVisits", 1);\n              if (!text(assessments[prior].source.kind))';
        edit(
          visit,
          null,
          `charge("originVisits", 1);
              if (ink[prior * 2] !== -1) {
                if (row.source.kind !== "text-fill" || isOverwrite || isCleared ||
                    cursor !== prior + 1 || row.clipLoss || row.boundaryContact) {
                  ink[prior * 2] = -1;
                } else {
                  if (ink[prior * 2] === pixel + 1) ink[prior * 2] = 0;
                  if (ink[prior * 2 + 1] === pixel + 1) ink[prior * 2 + 1] = 0;
                }
              }
              if (!text(assessments[prior].source.kind))`,
        );
        const mark = "          const old = cells.get(pixel);";
        edit(
          mark,
          null,
          `          if (row.source.kind === "text-fill" && different && !hasOrigin &&
              before === initial && !isCleared) {
            if (!ink[2 * cursor]) ink[2 * cursor] = pixel + 1;
            ink[2 * cursor + 1] = pixel + 1;
          }
` + mark,
        );
        const end =
          "        // Only owned latest bytes/origins/support history/assessment survive a push; no frames.";
        edit(
          end,
          null,
          `        if (!row.verified || row.clipLoss || row.boundaryContact || row.occludedSameColor ||
            row.source.kind !== "text-fill") ink[2 * cursor] = -1;
` + end,
        );
        const finish = "          get finalFrameVerified() {";
        edit(
          finish,
          null,
          `          hasExclusiveInk(index: number): boolean {
            checked();
            if (!integer(index) || index >= manifest.length) return false;
            return finalFrameVerified && assessments[index].disturbedAt !== null &&
              ink[2 * index] >= 0 && (ink[2 * index] > 0 || ink[2 * index + 1] > 0);
          },
` + finish,
        );
      }
      if (retireHistory) {
        // Only geometry-fill reads this bitmap. Drop it after the last such
        // packet completed and before computing the new packet's baseline.
        // The permanent origin map and all earlier decisions stay intact.
        edit(
          '  if (manifest.some((row) => row.kind === "geometry-fill")) {',
          null,
          `  const lastFill = manifest.findLastIndex(row => row.kind === "geometry-fill");
  if (lastFill >= 0) {`,
        );
        edit(
          "        const startResident = resident;",
          null,
          `        if (earlierTextSupport && cursor > lastFill) {
          resident -= earlierTextSupport.byteLength;
          earlierTextSupport = undefined;
        }
        if (!earlierTextSupport && joinedSource.kind === "geometry-fill") reject();
        const startResident = resident;`,
        );
      }
      applied = true;
      return { code, map: null };
    },
  };
}
