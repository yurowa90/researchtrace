// Disconnected synthetic proposal. No application import or reader budget change.
// Eight byte comparisons per closed visit is a NEW work contract, not a speed
// claim or a proof of the surrounding source/font observer's safety.
const closed = new WeakSet();
const hasClosed = WeakSet.prototype.has;
const typedArrayPrototype = Object.getPrototypeOf(Uint8Array.prototype);
const bufferOf = Object.getOwnPropertyDescriptor(typedArrayPrototype, "buffer").get;
const lengthOf = Object.getOwnPropertyDescriptor(typedArrayPrototype, "byteLength").get;
const elementTypeOf = Object.getOwnPropertyDescriptor(typedArrayPrototype, Symbol.toStringTag).get;
const arrayLength = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "byteLength").get;
const resizable = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "resizable")?.get;
const detached = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "detached")?.get;
const LIMIT = 8_000_000;
const UNIT = 8;
const unsupported = () => new Error("SOURCE_FONT_BYTE_PROPOSAL_UNSUPPORTED");

export function createClosedSourceAccounting(reserve) {
  if (typeof reserve !== "function") throw new TypeError("RESERVE_FUNCTION_REQUIRED");
  let checks = 0;
  const accounting = Object.freeze({
    visit() {
      if (++checks > LIMIT) throw new Error("PDF_INK_GEOMETRY_LIMIT");
    },
    reserve,
    count: () => checks,
  });
  closed.add(accounting);
  return accounting;
}

export function isClosedSourceAccounting(accounting) {
  return (
    accounting !== null && typeof accounting === "object" && hasClosed.call(closed, accounting)
  );
}

function fixedByteLength(bytes) {
  try {
    if (elementTypeOf.call(bytes) !== "Uint8Array" || !resizable || !detached) throw unsupported();
    const buffer = bufferOf.call(bytes);
    // The ordinary ArrayBuffer intrinsic rejects SharedArrayBuffer. There is no
    // generic fallback for an unsupported closed-path buffer in this proposal.
    arrayLength.call(buffer);
    if (resizable.call(buffer) || detached.call(buffer)) throw unsupported();
    return lengthOf.call(bytes);
  } catch {
    throw unsupported();
  }
}

export function equalSourceFontBytes(a, b, accounting) {
  if (!isClosedSourceAccounting(accounting)) {
    // Preserve the current generic callback/read schedule, including dynamic
    // visit lookup, short circuit, and thrown values such as undefined.
    accounting?.visit();
    const actualLength = Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(Uint8Array.prototype),
      "byteLength",
    ).get.call(a);
    if (actualLength !== b.length) return false;
    for (let i = 0; i < b.length; i++) {
      accounting?.visit();
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  accounting.visit();
  const n = fixedByteLength(b);
  if (fixedByteLength(a) !== n) return false;
  for (let first = 0; first < n; first += UNIT) {
    accounting.visit();
    const end = first + UNIT < n ? first + UNIT : n;
    for (let i = first; i < end; i++) if (a[i] !== b[i]) return false;
  }
  return true;
}
