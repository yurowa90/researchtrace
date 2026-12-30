// Private evidence for the pinned loader, not an authenticity proof for arbitrary
// caller adapters or hostile Proxies. Never coerce inputs or replay their getters.
const ERROR = "PDF_GLYPH_INK_NOT_VERIFIED";
// Independent capture limits, in addition to the observer PDF binding budget.
const CAPTURES = 2048;
const CAPTURE_BYTES = 32 * 1024 * 1024;
const realms = new WeakMap<object, { poisoned: boolean }>();
const arrayPrototype = Object.getPrototypeOf(Uint8Array.prototype);
const getter = (prototype: object, key: string) =>
  Object.getOwnPropertyDescriptor(prototype, key)!.get!;
const bufferGet = getter(arrayPrototype, "buffer");
const offsetGet = getter(arrayPrototype, "byteOffset");
const lengthGet = getter(arrayPrototype, "byteLength");
const dataBufferGet = getter(DataView.prototype, "buffer");
const dataOffsetGet = getter(DataView.prototype, "byteOffset");
const dataLengthGet = getter(DataView.prototype, "byteLength");
const bufferLengthGet = getter(ArrayBuffer.prototype, "byteLength");
const resizableGet = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "resizable")?.get;
function reject(): never {
  throw new Error(ERROR);
}
function range(source: unknown) {
  let buffer: ArrayBuffer,
    offset = 0,
    length: number;
  if (ArrayBuffer.isView(source)) {
    try {
      buffer = bufferGet.call(source);
      offset = offsetGet.call(source);
      length = lengthGet.call(source);
    } catch {
      buffer = dataBufferGet.call(source);
      offset = dataOffsetGet.call(source);
      length = dataLengthGet.call(source);
    }
  } else {
    buffer = source as ArrayBuffer;
    length = bufferLengthGet.call(buffer);
  }
  // The intrinsic ArrayBuffer getter also rejects SharedArrayBuffer.
  bufferLengthGet.call(buffer);
  if (resizableGet?.call(buffer) || length < 12 || length > 4 * 1024 * 1024) reject();
  return { buffer, offset, length, view: new Uint8Array(buffer, offset, length) };
}
function trusted(args: unknown[]): boolean {
  if (typeof args[0] !== "string" || args[0].length > 1024 || args.length > 3) return false;
  const descriptors = args[2];
  if (descriptors === undefined) return true;
  if (!descriptors || typeof descriptors !== "object") return false;
  const prototype = Object.getPrototypeOf(descriptors);
  // A plain dictionary (including another realm's Object prototype) has no
  // inherited descriptor conversions. Custom prototype chains are unsupported.
  if (prototype !== null && Object.getPrototypeOf(prototype) !== null) return false;
  if (prototype !== null) {
    for (const key of [
      "style",
      "weight",
      "stretch",
      "unicodeRange",
      "variant",
      "featureSettings",
      "variationSettings",
      "display",
      "ascentOverride",
      "descentOverride",
      "lineGapOverride",
      "sizeAdjust",
    ]) {
      if (Object.getOwnPropertyDescriptor(prototype, key)) return false;
    }
  }
  const keys = Reflect.ownKeys(descriptors);
  if (keys.length > 32) return false;
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(descriptors, key);
    if (!descriptor || !("value" in descriptor)) return false;
    const value = descriptor.value;
    if (value !== undefined && (typeof value !== "string" || value.length > 1024)) return false;
  }
  return true;
}
const descriptorKeys = ["value", "get", "set", "writable", "enumerable", "configurable"] as const;
function identical(a: PropertyDescriptor | undefined, b: PropertyDescriptor): boolean {
  return !!a && descriptorKeys.every((key) => a[key] === b[key]);
}
export function captureFontFaces(ownerDocument: Document, fontSet: FontFaceSet) {
  const realm = ownerDocument.defaultView;
  if (!realm || realms.has(realm)) reject();
  const original = Object.getOwnPropertyDescriptor(realm, "FontFace");
  if (
    !original ||
    !("value" in original) ||
    typeof original.value !== "function" ||
    (!original.configurable && !original.writable)
  )
    reject();
  const state = { poisoned: false };
  let records = new WeakMap<object, { family: string; bytes: Uint8Array }>();
  let released = false,
    totalBytes = 0,
    captures = 0;
  const wrapper = new Proxy(original.value, {
    construct(target, args, newTarget) {
      let before: ReturnType<typeof range> | undefined, bytes: Uint8Array | undefined;
      try {
        if (!released && !state.poisoned && trusted(args)) {
          before = range(args[1]);
          if (captures >= CAPTURES || totalBytes + before.length > CAPTURE_BYTES) {
            state.poisoned = true;
          } else bytes = before.view.slice();
        }
      } catch {
        /* Unsupported inputs still retain native constructor behavior. */
      }
      const face = Reflect.construct(target, args, newTarget);
      if (before && bytes && !released && !state.poisoned) {
        try {
          const after = range(args[1]);
          if (
            after.buffer === before.buffer &&
            after.offset === before.offset &&
            after.length === before.length &&
            bytes.every((value, i) => value === after.view[i])
          ) {
            records.set(face, { family: args[0] as string, bytes });
            totalBytes += bytes.length;
            captures++;
          }
        } catch {
          /* No evidence for a detached or mutated constructor source. */
        }
      }
      return face;
    },
  });
  const installed = { ...original, value: wrapper };
  Object.defineProperty(realm, "FontFace", installed);
  realms.set(realm, state);
  return {
    assertStable() {
      if (
        released ||
        state.poisoned ||
        ownerDocument.defaultView !== realm ||
        ownerDocument.fonts !== fontSet ||
        !identical(Object.getOwnPropertyDescriptor(realm, "FontFace"), installed)
      ) {
        state.poisoned = true;
        reject();
      }
    },
    assertBinding(face: FontFace, name: string, bytes: Uint8Array) {
      const captured = records.get(face);
      if (
        !captured ||
        captured.family !== name ||
        captured.bytes.length !== bytes.length ||
        !captured.bytes.every((value, i) => value === bytes[i])
      )
        reject();
    },
    dispose() {
      if (released) return;
      released = true;
      records = new WeakMap();
      totalBytes = captures = 0;
      try {
        if (!identical(Object.getOwnPropertyDescriptor(realm, "FontFace"), installed)) reject();
        Object.defineProperty(realm, "FontFace", original);
        if (!identical(Object.getOwnPropertyDescriptor(realm, "FontFace"), original)) reject();
      } catch {
        state.poisoned = true;
        reject();
      }
      if (!state.poisoned) realms.delete(realm);
    },
  };
}
