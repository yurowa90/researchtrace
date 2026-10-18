// Internal evidence for the pinned renderer, never caller-provided path metadata.
type Matrix = [number, number, number, number, number, number];
type Bounds = [number, number, number, number];
type Operators = { fnArray: readonly unknown[]; argsArray: readonly unknown[] };
type Node = { readonly parent: Node | null; readonly order: number };
type Clip = { node: Node; matrix: Matrix; commands: number[]; rule: "nonzero" | "evenodd" };
type Trace = { order: number; commands: number[][]; consumed: boolean };
type SavedDescriptor = {
  object: object;
  key: string;
  before: PropertyDescriptor | undefined;
  installed?: PropertyDescriptor;
};
export type RectClipObserver = {
  beforeOperation(index: number): void;
  assertInk(index: number, box: Bounds | null): void;
  finish(): void;
  restore(): boolean;
};
/** Trusted observer DTO; host objects remain opaque and are never frozen here. */
export type NativeStateEvent = Readonly<{
  kind: "clip" | "save" | "restore";
  method: "clip" | "save" | "restore";
  operatorOrder: number;
  context: CanvasRenderingContext2D;
  args: readonly unknown[];
}>;
const leases = new WeakSet<object>();
const ERROR = "PDF_GLYPH_INK_NOT_VERIFIED";
function reject(): never {
  throw new Error(ERROR);
}
function finite(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) reject();
  return value as number;
}
function matrix(value: unknown): Matrix {
  if (!Array.isArray(value) && !ArrayBuffer.isView(value)) reject();
  if ((value as ArrayLike<unknown>).length !== 6) reject();
  const m = Array.from(value as ArrayLike<unknown>, finite);
  if (m.length !== 6 || m[0] === 0 || m[3] === 0 || m[1] !== 0 || m[2] !== 0) reject();
  return m as Matrix;
}
function multiply(a: Matrix, b: Matrix): Matrix {
  return matrix([a[0] * b[0], 0, 0, a[3] * b[3], a[0] * b[4] + a[4], a[3] * b[5] + a[5]]);
}
function equalDescriptor(a: PropertyDescriptor | undefined, b: PropertyDescriptor): boolean {
  return (
    !!a &&
    a.value === b.value &&
    a.get === b.get &&
    a.set === b.set &&
    a.writable === b.writable &&
    a.enumerable === b.enumerable &&
    a.configurable === b.configurable
  );
}
function rectangle(args: unknown): number[] {
  if (!Array.isArray(args) || args.length !== 3 || !Array.isArray(args[1]) || args[1].length !== 1)
    reject();
  const path = args[1][0],
    bounds = args[2];
  if (
    (!Array.isArray(path) && !ArrayBuffer.isView(path)) ||
    (!Array.isArray(bounds) && !ArrayBuffer.isView(bounds))
  )
    reject();
  if ((path as ArrayLike<unknown>).length !== 13 || (bounds as ArrayLike<unknown>).length !== 4)
    reject();
  const data = Array.from(path as ArrayLike<unknown>, finite),
    box = Array.from(bounds as ArrayLike<unknown>, finite);
  if (
    data.length !== 13 ||
    box.length !== 4 ||
    data[0] !== 0 ||
    data[3] !== 1 ||
    data[6] !== 1 ||
    data[9] !== 1 ||
    data[12] !== 4
  )
    reject();
  const xs = [data[1], data[4], data[7], data[10]],
    ys = [data[2], data[5], data[8], data[11]];
  const actual = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  if (actual[0] >= actual[2] || actual[1] >= actual[3] || actual.some((v, i) => v !== box[i]))
    reject();
  const corners = new Set<number>();
  for (let i = 0; i < 4; i++) {
    const x = xs[i],
      y = ys[i],
      j = (i + 1) % 4;
    if (
      (x !== actual[0] && x !== actual[2]) ||
      (y !== actual[1] && y !== actual[3]) ||
      (x === xs[j]) === (y === ys[j])
    )
      reject();
    corners.add((x === actual[2] ? 1 : 0) + (y === actual[3] ? 2 : 0));
  }
  if (corners.size !== 4) reject();
  return data;
}

/** Owns all clip-related descriptors. The caller must restore after render settles. */
export function createRectClipObserver(input: {
  source: Operators;
  viewport: { width: number; height: number; transform: ArrayLike<number> };
  OPS: Readonly<Record<string, number>>;
  ownerDocument: Document;
  context: CanvasRenderingContext2D;
  fail(): void;
  restorationFailed(): void;
  afterStateNative?(event: NativeStateEvent, nativeResult?: unknown): unknown;
}): RectClipObserver {
  const { source, viewport, OPS, context, ownerDocument } = input;
  const afterStateNative = input.afterStateNative;
  if (afterStateNative !== undefined && typeof afterStateNative !== "function") reject();
  const root: Node = Object.freeze({ parent: null, order: -1 });
  const clips = new Map<number, Clip>(),
    chains: Node[] = [];
  let sourceNode = root,
    ctm: Matrix = [1, 0, 0, 1, 0, 0];
  const sourceStack: { node: Node; matrix: Matrix }[] = [];
  const view = matrix(viewport.transform);
  const is = (index: number, name: string) =>
    typeof OPS[name] === "number" && source.fnArray[index] === OPS[name];
  if (
    !Array.isArray(source.fnArray) ||
    !Array.isArray(source.argsArray) ||
    source.fnArray.length !== source.argsArray.length ||
    source.fnArray.length > 200_000
  )
    reject();
  for (let index = 0; index < source.fnArray.length; index++) {
    const args = source.argsArray[index];
    if (is(index, "save")) {
      if (sourceStack.length >= 64) reject();
      sourceStack.push({ node: sourceNode, matrix: [...ctm] });
    } else if (is(index, "restore")) {
      const saved = sourceStack.pop();
      if (!saved) reject();
      sourceNode = saved.node;
      ctm = saved.matrix;
    } else if (is(index, "transform")) ctm = multiply(ctm, matrix(args));
    else if (is(index, "clip") || is(index, "eoClip")) {
      if (args !== null && args !== undefined && (!Array.isArray(args) || args.length)) reject();
      const consume = index + 1,
        path = source.argsArray[consume];
      if (
        !is(consume, "constructPath") ||
        !Array.isArray(path) ||
        path[0] !== OPS.endPath ||
        clips.size >= 10_000
      )
        reject();
      const commands = rectangle(path);
      clips.set(consume, {
        node: Object.freeze({ parent: sourceNode, order: consume }),
        matrix: multiply(view, ctm),
        commands,
        rule: is(index, "eoClip") ? "evenodd" : "nonzero",
      });
    }
    const clip = clips.get(index);
    if (clip) sourceNode = clip.node;
    chains.push(sourceNode);
  }
  if (sourceStack.length) reject();
  const realm = ownerDocument.defaultView as unknown as Record<string, unknown> | null;
  if (!realm || leases.has(realm)) reject();
  const global = Object.getOwnPropertyDescriptor(realm, "Path2D");
  const Native = global?.value as (new (...args: unknown[]) => object) | undefined;
  if (!global || typeof Native !== "function" || !Native.prototype) reject();
  const getTransform = context.getTransform;
  if (typeof getTransform !== "function") reject();
  leases.add(realm);
  const records: SavedDescriptor[] = [];
  const traces = new WeakMap<object, Trace>();
  const boxes = new Map<Node, Bounds>([[root, [0, 0, viewport.width, viewport.height]]]);
  const nativeStack: Node[] = [];
  let current = root,
    order = -1,
    objectCount = 0,
    clipCalls = 0,
    failed = false,
    restored = false;
  const counts = new Map<number, number>();
  const mark = () => {
    failed = true;
    input.fail();
  };
  const integrity = () => {
    if (failed) reject();
    for (const record of records)
      if (
        record.installed &&
        !equalDescriptor(
          Object.getOwnPropertyDescriptor(record.object, record.key),
          record.installed,
        )
      )
        reject();
  };
  const install = (object: object, key: string, descriptor: PropertyDescriptor) => {
    const record: SavedDescriptor = {
      object,
      key,
      before: Object.getOwnPropertyDescriptor(object, key),
    };
    records.push(record);
    Object.defineProperty(object, key, descriptor);
    record.installed = Object.getOwnPropertyDescriptor(object, key)!;
  };
  const restore = (): boolean => {
    if (restored) return !failed;
    restored = true;
    let clean = true;
    for (const record of records) {
      try {
        if (
          record.installed &&
          !equalDescriptor(
            Object.getOwnPropertyDescriptor(record.object, record.key),
            record.installed,
          )
        )
          mark();
      } catch {
        mark();
      }
    }
    for (const record of records.reverse()) {
      try {
        if (record.before) Object.defineProperty(record.object, record.key, record.before);
        else if (!Reflect.deleteProperty(record.object, record.key)) throw new Error(ERROR);
      } catch {
        clean = false;
        mark();
      }
    }
    // A realm with instrumentation that could not be removed remains leased.
    if (clean) leases.delete(realm);
    else input.restorationFailed();
    return clean;
  };
  try {
    const Wrapped: typeof Native = new Proxy(Native, {
      construct(target, args, newTarget) {
        let result: object;
        try {
          result = Reflect.construct(target, args, newTarget);
        } catch (error) {
          mark();
          throw error;
        }
        try {
          integrity();
          if (args.length || newTarget !== Wrapped || ++objectCount > 10_000) reject();
          traces.set(result, { order, commands: [], consumed: false });
        } catch {
          mark();
        }
        return result;
      },
      apply(target, receiver, args) {
        try {
          const value = Reflect.apply(target, receiver, args);
          mark();
          return value;
        } catch (error) {
          mark();
          throw error;
        }
      },
    });
    install(realm, "Path2D", { ...global, value: Wrapped });
    const names = new Set<string>();
    for (
      let prototype = Native.prototype;
      prototype && prototype !== Object.prototype;
      prototype = Object.getPrototypeOf(prototype)
    ) {
      // A foreign realm's Object.prototype is a different object from ours.
      if (Object.prototype.hasOwnProperty.call(prototype, "hasOwnProperty")) break;
      for (const name of Object.getOwnPropertyNames(prototype)) {
        if (name === "constructor" || names.has(name)) continue;
        const descriptor = Object.getOwnPropertyDescriptor(prototype, name)!;
        if (typeof descriptor.value !== "function") continue;
        names.add(name);
        if (names.size > 64) reject();
        const original = descriptor.value;
        const wrapper = function (this: unknown, ...args: unknown[]) {
          let result;
          try {
            result = Reflect.apply(original, this, args);
          } catch (error) {
            mark();
            throw error;
          }
          try {
            integrity();
            const trace = this && typeof this === "object" ? traces.get(this) : undefined;
            const code =
              name === "moveTo" ? 0 : name === "lineTo" ? 1 : name === "closePath" ? 4 : -1;
            if (
              !trace ||
              trace.order !== order ||
              trace.consumed ||
              trace.commands.length >= 5 ||
              code < 0 ||
              args.length !== (code === 4 ? 0 : 2)
            )
              reject();
            const command = [code, ...args.map(finite)];
            trace.commands.push(command);
          } catch {
            mark();
          }
          return result;
        };
        install(prototype, name, { ...descriptor, value: wrapper });
      }
    }
    if (!["moveTo", "lineTo", "closePath"].every((name) => names.has(name))) reject();
    for (const method of ["clip", "save", "restore"] as const) {
      const original = context[method];
      if (typeof original !== "function") reject();
      const own = Object.getOwnPropertyDescriptor(context, method);
      const wrapper = function (this: unknown, ...args: unknown[]) {
        const copiedArgs = Object.freeze([...args]);
        let next: Node | undefined, nextBox: Bounds | undefined;
        try {
          integrity();
          if (this !== context) reject();
          if (method === "clip") {
            const clip = clips.get(order);
            if (
              !clip ||
              ++clipCalls > 10_000 ||
              (counts.get(order) ?? 0) !== 0 ||
              current !== clip.node.parent ||
              args.length !== (clip.rule === "nonzero" ? 1 : 2) ||
              (clip.rule === "evenodd" && args[1] !== "evenodd")
            )
              reject();
            const path = args[0];
            if (!path || typeof path !== "object") reject();
            const trace = traces.get(path as object);
            if (!trace || trace.order !== order || trace.consumed) reject();
            const commands = trace.commands.flat();
            if (
              commands.length !== clip.commands.length ||
              commands.some((v, i) => v !== clip.commands[i])
            )
              reject();
            const t = Reflect.apply(getTransform, context, []) as DOMMatrix,
              m = matrix([t.a, t.b, t.c, t.d, t.e, t.f]);
            if (m.some((v, i) => v !== clip.matrix[i])) reject();
            const xs = [1, 4, 7, 10].map((i) => finite(m[0] * clip.commands[i] + m[4]));
            const ys = [2, 5, 8, 11].map((i) => finite(m[3] * clip.commands[i] + m[5]));
            const parent = boxes.get(current)!;
            nextBox = [
              Math.max(parent[0], Math.min(...xs)),
              Math.max(parent[1], Math.min(...ys)),
              Math.min(parent[2], Math.max(...xs)),
              Math.min(parent[3], Math.max(...ys)),
            ];
            if (nextBox[0] >= nextBox[2] || nextBox[1] >= nextBox[3]) reject();
            next = clip.node;
          } else {
            if (
              args.length ||
              (method === "save" ? nativeStack.length >= 128 : nativeStack.length === 0)
            )
              reject();
            next = method === "save" ? current : nativeStack[nativeStack.length - 1];
          }
        } catch {
          mark();
        }
        let result;
        try {
          result = Reflect.apply(original, this, args);
        } catch (error) {
          mark();
          throw error;
        }
        if (next) {
          if (method === "clip") {
            current = next;
            boxes.set(next, nextBox!);
            counts.set(order, 1);
            traces.get(args[0] as object)!.consumed = true;
          } else if (method === "save") nativeStack.push(next);
          else {
            nativeStack.pop();
            current = next;
          }
          if (!failed) {
            try {
              afterStateNative?.(
                Object.freeze({
                  kind: method,
                  method,
                  operatorOrder: order,
                  context,
                  args: copiedArgs,
                }),
                result,
              );
            } catch {
              mark();
            }
          }
        }
        return result;
      };
      install(context, method, {
        configurable: true,
        enumerable: own?.enumerable ?? false,
        writable: true,
        value: wrapper,
      });
    }
    return {
      beforeOperation(index) {
        try {
          integrity();
          if (clips.has(order) && counts.get(order) !== 1) reject();
          order = index;
        } catch {
          mark();
          reject();
        }
      },
      assertInk(index, box) {
        try {
          integrity();
          if (current !== chains[index]) reject();
          const clip = boxes.get(current)!;
          if (
            box &&
            (box[0] < clip[0] ||
              box[1] < clip[1] ||
              finite(box[0] + box[2]) > clip[2] ||
              finite(box[1] + box[3]) > clip[3])
          )
            reject();
        } catch {
          mark();
          reject();
        }
      },
      finish() {
        try {
          integrity();
          if (clips.has(order) && counts.get(order) !== 1) reject();
          if (counts.size !== clips.size || nativeStack.length) reject();
        } catch {
          mark();
          reject();
        }
      },
      restore,
    };
  } catch {
    mark();
    restore();
    reject();
  }
}
