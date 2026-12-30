// Local G37 overlay only. Neither comparator retains bytes, roots or a prior decision.
import { createHash } from "node:crypto";

function localComparators() {
  const typed = Object.getPrototypeOf(Uint8Array.prototype);
  const getter = (proto, key) => Object.getOwnPropertyDescriptor(proto, key)?.get;
  const buffer = getter(typed, "buffer"),
    offset = getter(typed, "byteOffset"),
    length = getter(typed, "byteLength"),
    tag = getter(typed, Symbol.toStringTag);
  const fixed = getter(ArrayBuffer.prototype, "resizable"),
    detached = getter(ArrayBuffer.prototype, "detached");
  const words = Uint32Array,
    equalNumber = Object.is,
    own = Object.hasOwn,
    isArray = Array.isArray;
  function compareFixedBytes(a, b) {
    // Uint32 views share the original storage. Unsupported views take the old path.
    if (!fixed || !detached) return;
    try {
      if (tag.call(a) !== "Uint8Array" || tag.call(b) !== "Uint8Array") return;
      const ab = buffer.call(a),
        bb = buffer.call(b);
      if (fixed.call(ab) || fixed.call(bb) || detached.call(ab) || detached.call(bb)) return;
      const x = offset.call(a),
        y = offset.call(b);
      if ((x | y) & 3) return;
      const n = length.call(a);
      if (n !== length.call(b)) return false;
      const count = n >>> 2,
        l = new words(ab, x, count),
        r = new words(bb, y, count);
      for (let i = 0; i < count; i++) if (l[i] !== r[i]) return false;
      for (let i = count * 4; i < n; i++) if (a[i] !== b[i]) return false;
      return true;
    } catch {
      return;
    }
  }
  // Only the recursively copied, dense arrays and null-prototype records
  // from the owned reader. Walk both sides on every guard, including after bind.
  function sameLocalValues(a, b) {
    if (a === b) return true;
    if (typeof a === "number" && typeof b === "number") return equalNumber(a, b);
    if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
    if (isArray(b)) {
      if (!isArray(a) || a.length !== b.length) return false;
      for (let i = 0; i < b.length; i++) if (!sameLocalValues(a[i], b[i])) return false;
      return true;
    }
    if (isArray(a)) return false;
    const keys = Object.keys(b);
    if (Object.keys(a).length !== keys.length) return false;
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i],
        x = a[k],
        y = b[k];
      if (!own(a, k) || (x !== y && !sameLocalValues(x, y))) return false;
    }
    return true;
  }
  return { compareFixedBytes, sameLocalValues };
}
export const { compareFixedBytes, sameLocalValues } = localComparators();

export function accelerateGlyph(code) {
  if (
    createHash("sha256").update(code).digest("hex") !==
    "43028a5d36271e77bbcb2193ffe70d7be6f555254c808e4cdd987df2f7b86fb6"
  )
    throw Error("G38_GLYPH_INPUT");
  let sites = 0;
  const fast = code
    .replace(
      "  markSourceByteCandidateGeneric();\n  accounting?.visit();",
      `  markSourceByteCandidateGeneric();
  if (accounting === undefined) {
    const match = compareFixedBytes(a, b);
    if (match !== undefined) return match;
  }
  accounting?.visit();`,
    )
    .replace(
      / : same\((sourceInput, source|sourceOPS, OPS|sourceViewport\.transform, viewport\.transform), accounting\)\)/g,
      (original, roots) => {
        sites++;
        return (
          " : ownedSourceBinding && accounting === undefined ? sameLocalValues(" +
          roots +
          ")" +
          original
        );
      },
    );
  if (sites !== 6 || !fast.includes("const match = compareFixedBytes(a, b)"))
    throw Error("G38_GLYPH_SHAPE");
  return (
    fast +
    "\nconst {compareFixedBytes, sameLocalValues} = (" +
    localComparators.toString() +
    ")();\n"
  );
}

// A vertical line may group sixteen consecutive rows in one read. Keep
// the previous shortcut unless there are more mask runs than page rows.
export function shouldProbeMask(count, runs, height) {
  return runs > height && count > 8 && count * runs > 2048;
}
