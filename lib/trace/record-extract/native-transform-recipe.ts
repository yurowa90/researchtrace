import {
  claimOwnedNativeFailureChannel,
  createInternalResourceProducer,
} from "./internal-resource-error";

/** Native transform operation history, never source/font/clip/parser authority.
 * Recipes replay operations rather than round-tripping a lossy CTM tuple. */
const ERROR = "PDF_NATIVE_TRANSFORM_NOT_VERIFIED";
// A caller-selected replay ceiling is not the owned tracker's resource budget.
const callerReplayErrors = createInternalResourceProducer();
const TRANSFORMS = [
  "transform",
  "translate",
  "scale",
  "rotate",
  "setTransform",
  "resetTransform",
] as const;
const STATES = ["save", "restore"] as const;
const DESCRIPTOR_KEYS = [...TRANSFORMS, ...STATES, "getTransform"] as const;
type Transform = (typeof TRANSFORMS)[number];
type Method = Transform | (typeof STATES)[number];
type Tuple = readonly [number, number, number, number, number, number];
type Native = (...args: never[]) => unknown;
type Node = {
  previous: Node | null;
  method: Transform;
  args: number[];
  matrix: Tuple;
  depth: number;
  argumentVisits: number;
};
declare const tokenBrand: unique symbol;
export type NativeTransformToken = { readonly [tokenBrand]: true };
type Recipe = { tracker: Tracker; node: Node | null; matrix: Tuple };
type RecordEntry = { key: Method; before?: PropertyDescriptor; installed: PropertyDescriptor };
type Tracker = {
  context: CanvasRenderingContext2D;
  canvas: HTMLCanvasElement;
  document: Document;
  Context: typeof CanvasRenderingContext2D;
  native: Map<Method, Native>;
  matrix(): Tuple;
  check(): void;
  pure(): void;
  pureCost(): number;
  checkCost(): number;
  charge(bytes: number): void;
  refund(bytes: number): void;
  visit(count: number): void;
  fail(error: unknown): never;
  resourceError(): Error;
  current: Node | null;
  expected: Tuple;
  tokens: Set<NativeTransformToken>;
  live: boolean;
  busy: boolean;
};
const registered = new WeakMap<CanvasRenderingContext2D, Tracker>();
const initializing = new WeakSet<CanvasRenderingContext2D>();
const recipes = new WeakMap<NativeTransformToken, Recipe>();
function reject(): never {
  throw new Error(ERROR);
}
function data<T>(object: unknown, key: string, optional = false): T {
  if (!object || typeof object !== "object") reject();
  const d = Object.getOwnPropertyDescriptor(object, key);
  if (!d && optional) return undefined as T;
  if (!d || !Object.hasOwn(d, "value")) reject();
  return d.value as T;
}
function integer(value: number, maximum: number): number {
  if (!Number.isSafeInteger(value) || value < 0 || value > maximum) reject();
  return value;
}
function same(a: Tuple, b: Tuple): boolean {
  return a.every((v, i) => v === b[i]);
}
function descriptorSame(a: PropertyDescriptor | undefined, b: PropertyDescriptor): boolean {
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

type ObservationInput = {
  context: CanvasRenderingContext2D;
  limits: { nodes: number; depth: number; bytes: number; visits: number };
  delegateState?: boolean;
  /** Trusted synchronous counter closures. Failed consume/retain is atomic;
   * release is pure, nonthrowing and nonreentrant. */
  accounting?: {
    consumeVisits(count: number): void;
    retainBytes(bytes: number): void;
    releaseBytes(bytes: number): void;
  };
};
export function observeNativeTransforms(input: ObservationInput) {
  const context = data<CanvasRenderingContext2D>(input, "context");
  if (!context || typeof context !== "object" || initializing.has(context)) reject();
  initializing.add(context);
  const channel = claimOwnedNativeFailureChannel(context);
  const producer = channel?.producer ?? createInternalResourceProducer();
  try {
    return initializeNativeTransforms(input, producer, channel?.report);
  } catch (error) {
    channel?.report(error);
    throw error;
  } finally {
    initializing.delete(context);
  }
}
function initializeNativeTransforms(
  input: ObservationInput,
  producer: ReturnType<typeof createInternalResourceProducer>,
  report?: (error: unknown) => void,
) {
  let failure: unknown,
    hasFailure = false;
  const latch = (error: unknown) => {
    if (!hasFailure) {
      hasFailure = true;
      failure = error;
      report?.(error);
    }
  };
  const resourceError = () => {
    const error = producer.createError();
    latch(error); // every call is the immediate throw of an actual resource guard
    return error;
  };
  const context = data<CanvasRenderingContext2D>(input, "context");
  const realm = globalThis.window;
  if (!realm || !(context instanceof realm.CanvasRenderingContext2D) || registered.has(context))
    reject();
  const accounting = data<ObservationInput["accounting"]>(input, "accounting", true);
  const consumeVisits = accounting && data<(count: number) => void>(accounting, "consumeVisits");
  const retainBytes = accounting && data<(bytes: number) => void>(accounting, "retainBytes");
  const releaseBytes = accounting && data<(bytes: number) => void>(accounting, "releaseBytes");
  if (
    accounting !== undefined &&
    (typeof consumeVisits !== "function" ||
      typeof retainBytes !== "function" ||
      typeof releaseBytes !== "function")
  )
    reject();
  const Context = realm.CanvasRenderingContext2D,
    proto = Context.prototype;
  const canvasGetter = Object.getOwnPropertyDescriptor(proto, "canvas")?.get;
  if (!canvasGetter) reject();
  const canvas = Reflect.apply(canvasGetter, context, []) as HTMLCanvasElement;
  if (canvas.ownerDocument !== realm.document) reject();
  const widthGetter = Object.getOwnPropertyDescriptor(
    realm.HTMLCanvasElement.prototype,
    "width",
  )?.get;
  const heightGetter = Object.getOwnPropertyDescriptor(
    realm.HTMLCanvasElement.prototype,
    "height",
  )?.get;
  if (!widthGetter || !heightGetter) reject();
  const width = Reflect.apply(widthGetter, canvas, []),
    height = Reflect.apply(heightGetter, canvas, []);
  if (!Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1)
    reject();
  const limits = data<object>(input, "limits");
  const nodeLimit = integer(data<number>(limits, "nodes"), 8_000_000);
  const depthLimit = integer(data<number>(limits, "depth"), 8_000_000);
  const byteLimit = integer(data<number>(limits, "bytes"), 128 * 2 ** 20);
  const visitLimit = integer(data<number>(limits, "visits"), 32_000_000);
  const delegate = data<boolean | undefined>(input, "delegateState", true);
  if (delegate !== undefined && typeof delegate !== "boolean") reject();
  let retained = 0,
    peak = 0,
    visits = 0,
    nodes = 0;
  const records: RecordEntry[] = [];
  const stack: (Node | null)[] = [];
  const natives = new Map<Method, Native>();
  const prototypes = new Map<string, PropertyDescriptor>();
  const getTransform = proto.getTransform;
  for (const key of [...TRANSFORMS, ...STATES, "getTransform"] as const) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, key);
    if (!descriptor || typeof descriptor.value !== "function") reject();
    prototypes.set(key, descriptor);
    if (key !== "getTransform") natives.set(key, descriptor.value);
  }
  const matrix = (): Tuple => {
    const m = Reflect.apply(getTransform, context, []) as DOMMatrix;
    const tuple: Tuple = [m.a, m.b, m.c, m.d, m.e, m.f];
    if (tuple.some((v) => !Number.isFinite(v))) reject();
    return tuple;
  };
  // Descriptor rows, the native boundary, six CTM validations and six exact
  // identity comparisons are reserved before the initial native snapshot.
  if (prototypes.size + 1 + 6 + 6 > visitLimit) throw resourceError();
  consumeVisits?.(prototypes.size + 1 + 6 + 6);
  visits += prototypes.size + 1 + 6 + 6;
  const initial = matrix();
  if (!same(initial, [1, 0, 0, 1, 0, 0])) reject();

  const t: Tracker = {
    context,
    canvas,
    document: realm.document,
    Context,
    native: natives,
    matrix,
    current: null,
    expected: initial,
    tokens: new Set(),
    live: true,
    busy: false,
    charge(bytes) {
      if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > byteLimit - retained)
        throw resourceError();
      retainBytes?.(bytes);
      // A successful retain may synchronously dispose or invalidate this
      // tracker. Its pending credit is not part of dispose's retained total.
      if (!t.live || hasFailure) {
        releaseBytes?.(bytes);
        if (hasFailure) throw failure;
        reject();
      }
      retained += bytes;
      peak = Math.max(peak, retained);
    },
    refund(bytes) {
      if (t.live) {
        retained -= bytes;
        releaseBytes?.(bytes);
      }
    },
    visit(count) {
      if (!Number.isSafeInteger(count) || count < 0 || count > visitLimit - visits)
        throw resourceError();
      consumeVisits?.(count);
      visits += count;
      if (hasFailure) throw failure;
      if (!t.live) reject();
    },
    resourceError,
    fail(error): never {
      latch(error);
      throw failure;
    },
    pureCost() {
      return 1 + records.length + prototypes.size;
    },
    // Two pure scans; canvas/size/getTransform boundaries + document check;
    // six CTM component validations and six exact component comparisons.
    checkCost() {
      return 2 * t.pureCost() + 17;
    },
    pure() {
      if (!t.live || registered.get(context) !== t) reject();
      if (hasFailure) throw failure;
      for (const record of records)
        if (!descriptorSame(Object.getOwnPropertyDescriptor(context, record.key), record.installed))
          reject();
      for (const [key, descriptor] of prototypes)
        if (!descriptorSame(Object.getOwnPropertyDescriptor(proto, key), descriptor)) reject();
    },
    check() {
      t.pure();
      if (
        Reflect.apply(canvasGetter, context, []) !== canvas ||
        canvas.ownerDocument !== realm.document ||
        Reflect.apply(widthGetter, canvas, []) !== width ||
        Reflect.apply(heightGetter, canvas, []) !== height
      )
        reject();
      const actual = matrix();
      t.pure();
      if (!same(actual, t.expected)) reject();
    },
  };
  // Cost vocabulary: descriptor row=1 (pureCost), CTM component=1,
  // native boundary=1, phase/token/node/stack operation=1, argument slot=1.
  const matrixReadCost = 1 + 6;
  const matrixCompareCost = 6;
  const stateNoteCost = () => matrixReadCost + t.pureCost() + matrixCompareCost + 1;
  const stateNote = (kind: "save" | "restore") => {
    const actual = matrix();
    t.pure();
    if (kind === "save") {
      if (!same(actual, t.expected)) reject();
      stack.push(t.current);
    } else {
      if (!stack.length) reject();
      const parent = stack[stack.length - 1];
      const expected = parent?.matrix ?? initial;
      if (!same(actual, expected)) reject();
      stack.pop();
      t.refund(16);
      t.current = parent;
      t.expected = expected;
    }
  };
  const dispose = () => {
    if (!t.live) return;
    t.live = false;
    registered.delete(context);
    for (const token of t.tokens) recipes.delete(token);
    t.tokens.clear();
    t.current = null;
    stack.length = 0;
    // Do not overwrite a descriptor another observer installed later.
    for (let i = records.length - 1; i >= 0; i--) {
      const record = records[i];
      if (!descriptorSame(Object.getOwnPropertyDescriptor(context, record.key), record.installed))
        continue;
      if (record.before) Object.defineProperty(context, record.key, record.before);
      else Reflect.deleteProperty(context, record.key);
    }
    records.length = 0;
    const owned = retained;
    retained = 0;
    if (owned) releaseBytes?.(owned);
  };
  try {
    // Fixed call frames and wrapper/descriptor envelopes precede owned allocation.
    t.charge(2048);
    registered.set(context, t);
    // Reserve the before/installed source descriptor rows for every wrapper
    // before inspecting or installing the first source method.
    t.visit(2 * (TRANSFORMS.length + (delegate ? 0 : STATES.length)));
    for (const key of [...TRANSFORMS, ...(delegate ? [] : STATES)]) {
      const original = natives.get(key)!;
      const before = Object.getOwnPropertyDescriptor(context, key);
      if (before && (!Object.hasOwn(before, "value") || before.value !== original)) reject();
      const wrapper = function (this: unknown, ...args: unknown[]) {
        const outer = !t.busy;
        let prepared = false,
          copied: number[] = [],
          depth = 0;
        try {
          if (!outer || this !== context) reject();
          t.busy = true;
          // Pre-native full guard, argument validation/copy and the original
          // native boundary; post-native pure scan plus the branch's complete
          // snapshot/state work (which itself performs another pure scan).
          const stateOperation = key === "save" || key === "restore";
          const argumentsCost = args.length + (stateOperation ? 0 : args.length);
          const postNativeCost =
            t.pureCost() + (stateOperation ? stateNoteCost() : matrixReadCost + t.pureCost() + 1);
          t.visit(1 + t.checkCost() + argumentsCost + 1 + postNativeCost);
          t.check();
          const expectedCount =
            key === "transform"
              ? 6
              : key === "translate" || key === "scale"
                ? 2
                : key === "rotate"
                  ? 1
                  : 0;
          const validLength =
            key === "setTransform"
              ? args.length === 0 || args.length === 6
              : args.length === expectedCount;
          // Never coerce or inspect object overloads; native gets the originals once.
          if (!validLength || args.some((v) => typeof v !== "number" || !Number.isFinite(v)))
            reject();
          if (key === "save") {
            if (stack.length >= depthLimit) throw resourceError();
            t.charge(16);
          } else if (key === "restore") {
            if (!stack.length) reject();
          } else {
            const absolute = key === "setTransform" || key === "resetTransform";
            depth = 1 + (absolute ? 0 : (t.current?.depth ?? 0));
            if (nodes >= nodeLimit || depth > depthLimit) throw resourceError();
            t.charge(256 + args.length * 8);
            copied = args.slice() as number[];
          }
          prepared = true;
        } catch (error) {
          latch(error);
        }
        let result;
        try {
          result = Reflect.apply(original, this, args);
        } catch (error) {
          latch(new Error(ERROR));
          if (outer) t.busy = false;
          throw error;
        }
        try {
          if (prepared) {
            t.pure();
            if (key === "save" || key === "restore") stateNote(key);
            else {
              const snapshot = matrix();
              t.pure();
              const absolute = key === "setTransform" || key === "resetTransform";
              const node: Node = {
                previous: absolute ? null : t.current,
                method: key,
                args: copied,
                matrix: snapshot,
                depth,
                argumentVisits: copied.length + (absolute ? 0 : (t.current?.argumentVisits ?? 0)),
              };
              t.current = node;
              t.expected = snapshot;
              nodes++;
            }
          }
        } catch (error) {
          latch(error);
        } finally {
          if (outer) t.busy = false;
        }
        return result;
      };
      Object.defineProperty(context, key, { configurable: true, writable: true, value: wrapper });
      records.push({ key, before, installed: Object.getOwnPropertyDescriptor(context, key)! });
    }
    t.visit(t.checkCost());
    t.check();
  } catch (error) {
    dispose();
    throw error;
  }
  return Object.freeze({
    stats() {
      return Object.freeze({
        nodes,
        depth: t.current?.depth ?? 0,
        retainedBytes: retained,
        peakBytes: peak,
        visits,
      });
    },
    afterNativeState(kind: "save" | "restore") {
      try {
        if (!delegate || t.busy || (kind !== "save" && kind !== "restore")) reject();
        t.busy = true;
        // Entry pure + stateNote's matrix/pure/exact/stack work + full
        // postcheck + the final explicit pure scan. No native save is repeated.
        t.visit(1 + t.pureCost() + stateNoteCost() + t.checkCost() + t.pureCost());
        t.pure();
        // The single external state wrapper has already executed the native call.
        if (kind === "save") {
          if (stack.length >= depthLimit) throw resourceError();
          t.charge(16);
        }
        stateNote(kind);
        t.check();
        t.pure();
      } catch (error) {
        return t.fail(error);
      } finally {
        t.busy = false;
      }
    },
    dispose,
  });
}

export function captureNativeTransform(context: CanvasRenderingContext2D): NativeTransformToken {
  const t = registered.get(context);
  if (!t) reject();
  try {
    if (t.busy) reject();
    t.busy = true;
    t.visit(1 + t.checkCost() + 1 + t.pureCost());
    t.check();
    t.charge(128);
    const token = Object.freeze({}) as NativeTransformToken;
    const recipe = { tracker: t, node: t.current, matrix: t.expected };
    t.pure();
    recipes.set(token, recipe);
    t.tokens.add(token);
    return token;
  } catch (error) {
    return t.fail(error);
  } finally {
    t.busy = false;
  }
}

export function replayNativeTransform(
  token: NativeTransformToken,
  target: CanvasRenderingContext2D,
  limits: { visits: number },
): Readonly<{ visits: number }> {
  const recipe = recipes.get(token);
  if (!recipe) reject();
  const t = recipe.tracker;
  let temporary = 0;
  try {
    if (t.busy) reject();
    t.busy = true;
    const ceiling = integer(data<number>(limits, "visits"), 8_000_000);
    const depth = recipe.node?.depth ?? 0;
    const descriptorKeys = DESCRIPTOR_KEYS;
    const rows = descriptorKeys.length;
    const full = t.checkCost(),
      pure = t.pureCost();
    // Initial/full checks bracket target discovery. Each replay command pays
    // one native boundary, one source full check and target registration check.
    // Path nodes, argument slots, target descriptor rows and final CTM scans
    // are counted explicitly; no arbitrary per-depth multiplier is used.
    const cost =
      2 * full +
      4 +
      rows +
      depth +
      (depth + 1) * (full + 2) +
      (recipe.node?.argumentVisits ?? 0) +
      13 +
      pure +
      rows +
      1;
    if (!Number.isSafeInteger(cost) || cost > ceiling) throw callerReplayErrors.createError();
    t.visit(cost);
    t.check();
    if (!(target instanceof t.Context) || registered.has(target)) reject();
    const getter = Object.getOwnPropertyDescriptor(t.Context.prototype, "canvas")?.get;
    if (!getter) reject();
    const canvas = Reflect.apply(getter, target, []) as HTMLCanvasElement;
    if (canvas.ownerDocument !== t.document) reject();
    const replayBytes = 256 + depth * 8 + rows * 192;
    t.charge(replayBytes);
    temporary = replayBytes;
    const targetDescriptors = descriptorKeys.map((key) => ({
      key,
      descriptor: Object.getOwnPropertyDescriptor(target, key),
    }));
    const path: Node[] = [];
    for (let node = recipe.node; node; node = node.previous) path.push(node);
    const registration = () => {
      if (registered.has(target)) reject();
    };
    // Target discovery uses a native canvas getter, so check source afterwards.
    t.check();
    registration();
    const call = (method: Native, args: readonly unknown[]) => {
      // The preceding full postcheck is this call's precheck: only private
      // recipe/node/argument reads occur between adjacent native operations.
      Reflect.apply(method, target, args);
      t.check();
      registration();
    };
    call(t.native.get("resetTransform")!, []);
    for (let i = path.length - 1; i >= 0; i--) call(t.native.get(path[i].method)!, path[i].args);
    // The last source getter can affect target; take target's final snapshot
    // after it. Only descriptor/registration/lifetime checks follow this read.
    const getTransform = t.Context.prototype.getTransform;
    const m = Reflect.apply(getTransform, target, []) as DOMMatrix;
    const actual: Tuple = [m.a, m.b, m.c, m.d, m.e, m.f];
    if (!same(actual, recipe.matrix)) reject();
    t.pure();
    registration();
    for (const row of targetDescriptors) {
      const actualDescriptor = Object.getOwnPropertyDescriptor(target, row.key);
      if (
        row.descriptor
          ? !descriptorSame(actualDescriptor, row.descriptor)
          : actualDescriptor !== undefined
      )
        reject();
    }
    return Object.freeze({ visits: cost });
  } catch (error) {
    return t.fail(error);
  } finally {
    if (temporary) t.refund(temporary);
    t.busy = false;
  }
}
