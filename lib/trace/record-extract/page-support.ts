/** Finite physical-page support. Nothing here certifies pixels outside the page. */
import {
  captureNativeTransform,
  replayNativeTransform,
  type NativeTransformToken,
} from "./native-transform-recipe";
const ERROR = "PDF_PIXEL_INK_NOT_VERIFIED";
const LIMIT = "PDF_RASTER_LIMIT";
type Method =
  | "fill"
  | "stroke"
  | "fillRect"
  | "strokeRect"
  | "clearRect"
  | "fillText"
  | "strokeText"
  | "drawImage";
type Matrix = [number, number, number, number, number, number];
type Clip = {
  path: Path2D;
  rule: CanvasFillRule;
  matrix: Matrix;
  operatorOrder?: number;
  nativeTransform?: NativeTransformToken;
};
type State = {
  nativeTransform?: NativeTransformToken;
  matrix: Matrix;
  properties: Record<string, string | number>;
  dash: number[];
  clips: Clip[];
};
declare const captureBrand: unique symbol;
export type PageCapturedPaint = { readonly id: number; readonly [captureBrand]: true };
type Capture = {
  owner: PageSupportOwner;
  width: number;
  height: number;
  live: () => boolean;
  active: () => boolean;
  closedGuard: { visits: number; check(): void; descriptors(): void };
  method: Method;
  args: unknown[];
  state: State;
  nativeContext?: CanvasRenderingContext2D;
};
declare const ownerBrand: unique symbol;
export type PageSupportOwner = { readonly [ownerBrand]: true };
type Owner = {
  document: Document;
  realm: Window;
  Path: typeof Path2D;
  Context: typeof CanvasRenderingContext2D;
  contextCanvas: (this: CanvasRenderingContext2D) => HTMLCanvasElement;
  readFrame: CanvasRenderingContext2D["getImageData"];
  putFrame: CanvasRenderingContext2D["putImageData"];
  contextAttributes: CanvasRenderingContext2D["getContextAttributes"];
  nativeAttribute: Element["getAttribute"];
  fillText: CanvasRenderingContext2D["fillText"];
  witnessMethods: ReadonlyMap<Method, (...args: unknown[]) => unknown>;
  backdrop: {
    properties: ReadonlyMap<string, PropertyDescriptor>;
    getTransform: CanvasRenderingContext2D["getTransform"];
    getLineDash: CanvasRenderingContext2D["getLineDash"];
    setTransform: CanvasRenderingContext2D["setTransform"];
    setLineDash: CanvasRenderingContext2D["setLineDash"];
    clip: CanvasRenderingContext2D["clip"];
    stroke: CanvasRenderingContext2D["stroke"];
    save: CanvasRenderingContext2D["save"];
    restore: CanvasRenderingContext2D["restore"];
  };
  imageSize(source: unknown): [number, number];
};
const owners = new WeakMap<PageSupportOwner, Owner>();
/** Call before trusted rect instrumentation replaces this realm's Path2D.
 * This binds adapter-owned intrinsics; it does not authenticate native code. */
export function createPageSupportOwner(ownerDocument: Document): PageSupportOwner {
  try {
    const realm = ownerDocument?.defaultView;
    if (
      !realm ||
      realm.document !== ownerDocument ||
      ownerDocument.nodeType !== 9 ||
      typeof realm.Path2D !== "function" ||
      !(ownerDocument instanceof realm.Document)
    )
      fail();
    const token = Object.freeze({}) as PageSupportOwner;
    const Canvas = realm.HTMLCanvasElement,
      Bitmap = realm.ImageBitmap,
      Frame = realm.VideoFrame;
    const canvasWidth = Object.getOwnPropertyDescriptor(Canvas.prototype, "width")?.get;
    const canvasHeight = Object.getOwnPropertyDescriptor(Canvas.prototype, "height")?.get;
    const bitmapWidth =
      typeof Bitmap === "function"
        ? Object.getOwnPropertyDescriptor(Bitmap.prototype, "width")?.get
        : undefined;
    const bitmapHeight =
      typeof Bitmap === "function"
        ? Object.getOwnPropertyDescriptor(Bitmap.prototype, "height")?.get
        : undefined;
    const frameWidth =
      typeof Frame === "function"
        ? Object.getOwnPropertyDescriptor(Frame.prototype, "displayWidth")?.get
        : undefined;
    const frameHeight =
      typeof Frame === "function"
        ? Object.getOwnPropertyDescriptor(Frame.prototype, "displayHeight")?.get
        : undefined;
    const imageSize = (source: unknown): [number, number] => {
      if (source instanceof Canvas && canvasWidth && canvasHeight)
        return [Reflect.apply(canvasWidth, source, []), Reflect.apply(canvasHeight, source, [])];
      if (typeof Bitmap === "function" && source instanceof Bitmap && bitmapWidth && bitmapHeight)
        return [Reflect.apply(bitmapWidth, source, []), Reflect.apply(bitmapHeight, source, [])];
      if (typeof Frame === "function" && source instanceof Frame && frameWidth && frameHeight) {
        // Pinned image sizing falls back to display dimensions only when width/
        // height are absent. Do not silently authorize shadowed host semantics.
        if (Object.hasOwn(source, "width") || Object.hasOwn(source, "height")) fail();
        return [Reflect.apply(frameWidth, source, []), Reflect.apply(frameHeight, source, [])];
      }
      return fail();
    };
    const Context = realm.CanvasRenderingContext2D;
    const contextCanvas = Object.getOwnPropertyDescriptor(Context.prototype, "canvas")?.get;
    if (!contextCanvas) fail();
    const properties = new Map<string, PropertyDescriptor>();
    for (const key of PROPERTIES) {
      const descriptor = Object.getOwnPropertyDescriptor(Context.prototype, key);
      if (descriptor?.get && descriptor.set) properties.set(key, descriptor);
    }
    owners.set(
      token,
      Object.freeze({
        document: ownerDocument,
        realm,
        Path: realm.Path2D,
        imageSize,
        Context,
        contextCanvas,
        readFrame: Context.prototype.getImageData,
        putFrame: Context.prototype.putImageData,
        contextAttributes: Context.prototype.getContextAttributes,
        // Owner-captured trusted DOM primitive; not a bitmap mutation oracle.
        nativeAttribute: realm.Element.prototype.getAttribute,
        fillText: Context.prototype.fillText,
        witnessMethods: new Map(
          (
            [
              "fill",
              "stroke",
              "fillRect",
              "strokeRect",
              "clearRect",
              "fillText",
              "strokeText",
              "drawImage",
            ] as const
          ).map((method) => [method, Context.prototype[method] as (...args: unknown[]) => unknown]),
        ),
        backdrop: Object.freeze({
          properties,
          getTransform: Context.prototype.getTransform,
          getLineDash: Context.prototype.getLineDash,
          setTransform: Context.prototype.setTransform,
          setLineDash: Context.prototype.setLineDash,
          clip: Context.prototype.clip,
          stroke: Context.prototype.stroke,
          save: Context.prototype.save,
          restore: Context.prototype.restore,
        }),
      }),
    );
    return token;
  } catch {
    return fail();
  }
}
function resolveOwner(input: PageSupportOwner | undefined): {
  token: PageSupportOwner;
  value: Owner;
} {
  const token = input === undefined ? defaultOwner : input;
  if (!token) fail();
  const value = owners.get(token);
  if (!value) fail();
  return { token, value };
}
const captures = new WeakMap<PageCapturedPaint, Capture>();
const PROPERTIES = [
  "fillStyle",
  "strokeStyle",
  "globalAlpha",
  "globalCompositeOperation",
  "lineWidth",
  "lineCap",
  "lineJoin",
  "miterLimit",
  "lineDashOffset",
  "font",
  "textAlign",
  "textBaseline",
  "direction",
  "fontKerning",
  "fontStretch",
  "fontVariantCaps",
  "letterSpacing",
  "wordSpacing",
  "textRendering",
  "shadowBlur",
  "shadowColor",
  "shadowOffsetX",
  "shadowOffsetY",
  "filter",
  "imageSmoothingEnabled",
  "imageSmoothingQuality",
] as const;
// Initialize after the property registry used to capture native accessors.
// Omission means this bootstrap owner, never a foreign capture owner.
const defaultOwner = typeof document === "undefined" ? undefined : createPageSupportOwner(document);
function fail(): never {
  throw new Error(ERROR);
}
function dimensions(width: number, height: number): void {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1)
    fail();
  if (!Number.isSafeInteger(width * height * 4)) fail();
  if (width > 16384 || height > 16384 || width * height > 32_000_000) throw new Error(LIMIT);
}
function matrix(context: CanvasRenderingContext2D): Matrix {
  const m = context.getTransform();
  const result: Matrix = [m.a, m.b, m.c, m.d, m.e, m.f];
  if (!result.every(Number.isFinite)) fail();
  return result;
}
function surface(owner: Owner, width: number, height: number): CanvasRenderingContext2D {
  const canvas = owner.document.createElement("canvas");
  try {
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context || canvas.ownerDocument !== owner.document || context.canvas !== canvas) fail();
    return context;
  } catch (error) {
    // The caller cannot register this surface until construction succeeds.
    // Attempt both dimensions without replacing the original construction error.
    try {
      canvas.width = 0;
    } catch {
      /* preserve the original error */
    }
    try {
      canvas.height = 0;
    } catch {
      /* preserve the original error */
    }
    throw error;
  }
}
function release(context: CanvasRenderingContext2D): void {
  context.canvas.width = context.canvas.height = 0;
}

/** Trusted pinned-adapter boundary: calls must use these own wrappers.
 * Direct prototype calls/descriptor replacement-and-restoration are unsupported.
 * Path2D source complexity must be bounded upstream (Canvas exposes no inspector).
 * Owns a scratch state context. capture() never executes a paint. */
export function createPageCapture(input: {
  width: number;
  height: number;
  owner?: PageSupportOwner;
  limits?: { imageBytes: number };
  nativeTransforms?: boolean;
}) {
  const owner = resolveOwner(input.owner);
  const Path = owner.value.Path;
  dimensions(input.width, input.height);
  const width = input.width,
    height = input.height;
  const context = surface(owner.value, width, height);
  let live = true;
  let failed = false;
  // One pure revocation stamp per lease; each private capture borrows a pointer.
  const active = () => live && !failed;
  let clips: Clip[] = [];
  let synchronizedTransform: NativeTransformToken | undefined;
  const stack: Clip[][] = [];
  const tokens = new Set<PageCapturedPaint>();
  const imageCopies = new Set<HTMLCanvasElement>();
  const imageLimit = input.limits?.imageBytes ?? 32 * 2 ** 20;
  if (!Number.isSafeInteger(imageLimit) || imageLimit < 0) fail();
  let retainedImageBytes = 0;
  const records: {
    object: object;
    key: string;
    before?: PropertyDescriptor;
    installed: PropertyDescriptor;
  }[] = [];
  const equalDescriptor = (a: PropertyDescriptor | undefined, b: PropertyDescriptor) =>
    !!a &&
    a.value === b.value &&
    a.get === b.get &&
    a.set === b.set &&
    a.writable === b.writable &&
    a.configurable === b.configurable &&
    a.enumerable === b.enumerable;
  const install = (object: object, key: string, descriptor: PropertyDescriptor) => {
    const before = Object.getOwnPropertyDescriptor(object, key);
    Object.defineProperty(object, key, descriptor);
    records.push({ object, key, before, installed: Object.getOwnPropertyDescriptor(object, key)! });
  };
  const methods = { save: context.save, restore: context.restore, clip: context.clip };
  const check = () => {
    if (!live || failed || context.canvas.width !== width || context.canvas.height !== height)
      fail();
    for (const record of records)
      if (
        !equalDescriptor(
          Object.getOwnPropertyDescriptor(record.object, record.key),
          record.installed,
        )
      ) {
        failed = true;
        fail();
      }
  };
  const wrap = (
    key: "save" | "restore" | "clip" | "reset",
    value: (...args: unknown[]) => unknown,
  ) => {
    install(context, key, { configurable: true, writable: true, value });
  };
  const setters = new Map<string, (this: HTMLCanvasElement, value: unknown) => void>();
  for (const key of ["width", "height"] as const) {
    let prototype: object | null = Object.getPrototypeOf(context.canvas);
    let descriptor: PropertyDescriptor | undefined;
    while (prototype && !descriptor) {
      descriptor = Object.getOwnPropertyDescriptor(prototype, key);
      prototype = Object.getPrototypeOf(prototype);
    }
    if (!descriptor?.get || !descriptor.set) fail();
    const getter = descriptor.get,
      setter = descriptor.set;
    setters.set(key, setter);
    install(context.canvas, key, {
      configurable: true,
      enumerable: descriptor.enumerable,
      get() {
        return Reflect.apply(getter, this, []);
      },
      set(value: unknown) {
        Reflect.apply(setter, this, [value]);
        failed = true;
      },
    });
  }
  if (typeof context.reset === "function") {
    const reset = context.reset;
    wrap("reset", function (this: unknown, ...args: unknown[]) {
      const result = Reflect.apply(reset, this, args);
      failed = true;
      return result;
    });
  }
  wrap("save", function (this: unknown, ...args: unknown[]) {
    const result = Reflect.apply(methods.save, this, args);
    try {
      check();
      if (this !== context) fail();
      if (stack.length >= 256) throw new Error(LIMIT);
      stack.push(clips.slice());
    } catch {
      failed = true;
    }
    return result;
  });
  wrap("restore", function (this: unknown, ...args: unknown[]) {
    const result = Reflect.apply(methods.restore, this, args);
    try {
      check();
      if (this !== context) fail();
      if (stack.length) clips = stack.pop()!;
    } catch {
      failed = true;
    }
    return result;
  });
  wrap("clip", function (this: unknown, ...args: unknown[]) {
    // Preserve native coercion, receiver checks, exception identity and return value.
    const result = Reflect.apply(methods.clip, this, args);
    try {
      check();
      // Never repeat user-defined rule coercion. Unsupported successful calls poison the mirror.
      if (this !== context || args.length < 1 || args.length > 2 || !(args[0] instanceof Path))
        fail();
      const rule = args[1] === undefined ? "nonzero" : args[1];
      if (rule !== "nonzero" && rule !== "evenodd") fail();
      if (clips.length >= 4096) throw new Error(LIMIT);
      clips.push({
        path: new Path(args[0]),
        rule,
        matrix: matrix(context),
        nativeTransform: synchronizedTransform,
      });
    } catch {
      failed = true;
    }
    return result;
  });
  const closedGuard: Capture["closedGuard"] = {
    visits: 64 + records.length * 16,
    check() {
      try {
        check();
      } catch {
        failed = true;
        fail();
      }
    },
    descriptors() {
      if (!active()) fail();
      // Close descriptors after every lease's native size reads. No accounting
      // or native forwarding is invoked from this final descriptor-only pass.
      for (const record of records) {
        if (
          !equalDescriptor(
            Object.getOwnPropertyDescriptor(record.object, record.key),
            record.installed,
          )
        ) {
          failed = true;
          fail();
        }
      }
      if (!active()) fail();
    },
  };
  const syncFrom = (actual: CanvasRenderingContext2D) => {
    check();
    if (
      actual.canvas.ownerDocument !== owner.value.document ||
      actual.canvas.width !== width ||
      actual.canvas.height !== height
    )
      fail();
    for (const key of PROPERTIES) {
      const value: unknown = actual[key];
      if (value === undefined) continue;
      if (!["string", "number", "boolean"].includes(typeof value)) fail();
      (context as unknown as Record<string, unknown>)[key] = value;
    }
    context.setLineDash(actual.getLineDash());
    synchronizedTransform = input.nativeTransforms ? captureNativeTransform(actual) : undefined;
    copyTransform(context, matrix(actual), synchronizedTransform);
  };
  const signature = (state: State) =>
    JSON.stringify({
      matrix: state.matrix,
      properties: state.properties,
      dash: state.dash,
      clips: state.clips.map((clip) => ({
        rule: clip.rule,
        matrix: clip.matrix,
        operatorOrder: clip.operatorOrder ?? null,
      })),
    });
  const lease = {
    context,
    /** Synchronous trusted-adapter snapshot; context identity is private, not source authority. */
    captureFrom(
      call: { id: number; method: Method; args: readonly unknown[] },
      actual: CanvasRenderingContext2D,
    ): { paint: PageCapturedPaint; signature: string } {
      syncFrom(actual);
      const paint = lease.capture(call);
      const captured = captures.get(paint)!;
      captured.state.nativeTransform = synchronizedTransform;
      captured.nativeContext = actual;
      return Object.freeze({ paint, signature: signature(captured.state) });
    },
    mirrorState(
      kind: "save" | "restore" | "clip",
      args: readonly unknown[],
      actual: CanvasRenderingContext2D,
      operatorOrder: number,
    ): string {
      check();
      if (kind === "restore") {
        context.restore();
        syncFrom(actual);
      } else {
        syncFrom(actual);
        if (kind === "save") context.save();
        else {
          Reflect.apply(context.clip, context, args);
          check();
          clips[clips.length - 1].operatorOrder = operatorOrder;
        }
      }
      check();
      const properties: State["properties"] = {};
      for (const key of PROPERTIES) {
        const value = context[key];
        if (typeof value === "string" || typeof value === "number") properties[key] = value;
        else if (typeof value === "boolean") properties[key] = Number(value);
      }
      return signature({
        matrix: matrix(context),
        properties,
        dash: [...context.getLineDash()],
        clips,
      });
    },
    capture(call: { id: number; method: Method; args: readonly unknown[] }): PageCapturedPaint {
      check();
      // Filter resources can change after capture. This bounded adapter accepts no filters.
      if (context.filter !== undefined && context.filter !== "none") fail();
      if (
        !Number.isSafeInteger(call.id) ||
        call.id < 0 ||
        !Array.isArray(call.args) ||
        call.args.length > (call.method === "drawImage" ? 9 : 4)
      )
        fail();
      if (tokens.size >= 100_000) throw new Error(LIMIT);
      const args: unknown[] = [...call.args];
      const method = call.method;
      let imageSource: CanvasImageSource | undefined;
      let imageWidth = 0,
        imageHeight = 0;
      if (method === "drawImage") {
        const source = args[0];
        if (
          args.length !== 9 ||
          !args.slice(1).every((v) => typeof v === "number" && Number.isFinite(v)) ||
          [args[3], args[4], args[7], args[8]].some((v) => (v as number) <= 0)
        )
          fail();
        [imageWidth, imageHeight] = owner.value.imageSize(source);
        dimensions(imageWidth, imageHeight);
        if (imageWidth * imageHeight * 4 > imageLimit - retainedImageBytes) throw new Error(LIMIT);
        imageSource = source as CanvasImageSource;
      } else if (method === "fill" || method === "stroke") {
        if (!(args[0] instanceof Path)) fail();
        if (method === "stroke" ? args.length !== 1 : args.length < 1 || args.length > 2) fail();
        if (args.length === 2 && args[1] !== "nonzero" && args[1] !== "evenodd") fail();
        args[0] = new Path(args[0]);
      } else if (["fillRect", "strokeRect", "clearRect"].includes(method)) {
        if (args.length !== 4 || !args.every((v) => typeof v === "number" && Number.isFinite(v)))
          fail();
      } else if (method === "fillText" || method === "strokeText") {
        // Resolve inherited direction upstream, before taking an immutable text snapshot.
        if (context.direction !== "ltr" && context.direction !== "rtl") fail();
        if (
          args.length < 3 ||
          args.length > 4 ||
          typeof args[0] !== "string" ||
          args[0].length > 1_000_000 ||
          !args.slice(1).every((v) => typeof v === "number" && Number.isFinite(v)) ||
          (args.length === 4 && (args[3] as number) <= 0)
        )
          fail();
      } else fail();
      const properties: State["properties"] = {};
      for (const key of PROPERTIES) {
        const value: unknown = context[key];
        if (value === undefined) continue;
        if (typeof value === "boolean") {
          properties[key] = Number(value);
          continue;
        }
        // Gradients/patterns have mutable external state; never pretend to own them.
        if (typeof value !== "string" && (typeof value !== "number" || !Number.isFinite(value)))
          fail();
        if (typeof value === "string" && value.length > 16_384) throw new Error(LIMIT);
        properties[key] = value;
      }
      const state: State = {
        matrix: matrix(context),
        properties,
        dash: [...context.getLineDash()],
        clips: clips.slice(),
      };
      if (imageSource) {
        const copy = surface(owner.value, imageWidth, imageHeight);
        imageCopies.add(copy.canvas);
        const bytes = imageWidth * imageHeight * 4;
        retainedImageBytes += bytes;
        try {
          copy.drawImage(imageSource, 0, 0);
          args[0] = copy.canvas;
        } catch {
          failed = true;
          fail();
        }
      }
      const token = Object.freeze({ id: call.id }) as PageCapturedPaint;
      captures.set(token, {
        owner: owner.token,
        width,
        height,
        active,
        closedGuard,
        live: () => {
          try {
            check();
            return true;
          } catch {
            return false;
          }
        },
        method,
        args,
        state,
      });
      tokens.add(token);
      return token;
    },
    get stats() {
      check();
      return Object.freeze({ retainedImageBytes });
    },
    dispose() {
      if (!live) return;
      live = false;
      clips = [];
      stack.length = 0;
      for (const token of tokens) captures.delete(token);
      tokens.clear();
      for (const image of imageCopies) {
        try {
          Reflect.apply(setters.get("width")!, image, [0]);
        } finally {
          Reflect.apply(setters.get("height")!, image, [0]);
        }
      }
      imageCopies.clear();
      retainedImageBytes = 0;
      for (const record of records.reverse()) {
        // A foreign replacement belongs to its owner; never overwrite it during cleanup.
        if (
          !equalDescriptor(
            Object.getOwnPropertyDescriptor(record.object, record.key),
            record.installed,
          )
        )
          continue;
        if (record.before) Object.defineProperty(record.object, record.key, record.before);
        else Reflect.deleteProperty(record.object, record.key);
      }
      Reflect.apply(setters.get("width")!, context.canvas, [0]);
      Reflect.apply(setters.get("height")!, context.canvas, [0]);
    },
  };
  return lease;
}

/** One replay primitive for both whole-page support and contribution isolation.
 * Fresh isolated surfaces start transparent; clearRect support alone uses an
 * opaque sentinel supplied by its caller. */
function copyTransform(
  context: CanvasRenderingContext2D,
  expected: Matrix,
  token?: NativeTransformToken,
  visit?: (count?: number) => void,
) {
  visit?.(14); // support's matrix read/finite/equality checks, not recipe replay
  if (token) replayNativeTransform(token, context, { visits: 8_000_000 });
  else {
    visit?.();
    context.setTransform(...expected);
  }
  if (matrix(context).some((value, index) => value !== expected[index])) fail();
}
function replayCapturedPaint(
  owner: Owner,
  context: CanvasRenderingContext2D,
  capture: Capture,
  clipped: boolean,
  visit?: (count?: number) => void,
): void {
  visit?.();
  if (!capture.live()) fail();
  if (clipped)
    for (const clip of capture.state.clips) {
      visit?.();
      copyTransform(context, clip.matrix, clip.nativeTransform, visit);
      visit?.();
      context.clip(clip.path, clip.rule);
    }
  visit?.(1 + PROPERTIES.length * 2); // entry-array and bounded row allocation before projection
  for (const [key, value] of Object.entries(capture.state.properties)) {
    visit?.();
    (context as unknown as Record<string, unknown>)[key] =
      key === "imageSmoothingEnabled" ? !!value : value;
  }
  visit?.(1 + capture.state.dash.length);
  context.setLineDash(capture.state.dash);
  copyTransform(context, capture.state.matrix, capture.state.nativeTransform, visit);
  visit?.();
  Reflect.apply(
    capture.method === "fillText" ? owner.fillText : context[capture.method],
    context,
    capture.args,
  );
  visit?.();
  if (!capture.live()) fail();
}

type SupportReceipt = {
  owner: PageSupportOwner;
  width: number;
  height: number;
  captures: Map<PageCapturedPaint, Capture>;
  check(): void;
};
const supportReceipts = new WeakMap<object, SupportReceipt>();
const clippedTextReceipts = new WeakMap<object, SupportReceipt & { channel: "clipped-nonzero" }>();

type Tile = { x: number; y: number; width: number; height: number };
type Support = {
  id: number;
  support: readonly number[];
  clipped: readonly number[];
  clipLoss: number;
  pageBoundaryContact: boolean;
  opaqueOverwritePixels: readonly number[];
  fullyClearedPixels: readonly number[];
};
/** Reference probes read all D. Partition probes read only parent-occupied tiles.
 * Every raster remains full-size at the original origin, including every leaf. */
type SupportObservationInput = {
  owner?: PageSupportOwner;
  width: number;
  height: number;
  paints: readonly PageCapturedPaint[];
  mode: "reference" | "partition";
  partitionStrategy?: "adaptive" | "bounded-replay";
  readbackRows?: number;
  limits: { readBytes: number; peakBytes: number };
  accounting?: { consumeVisits(count: number): void; consumeReadBytes?(bytes: number): void };
};

type SupportVisit = ((count?: number) => void) & { read?(bytes: number): void };
const activeSupportObservations = new WeakMap<PageSupportOwner, { failed: boolean }>();
type FullSupportObservation = Extract<
  ReturnType<typeof observePageSupportCore>,
  { domain: unknown }
>;
type ClippedTextSupportObservation = Exclude<
  ReturnType<typeof observePageSupportCore>,
  FullSupportObservation
>;
export function observePageSupport(input: SupportObservationInput): FullSupportObservation {
  return observeSupport(input, false) as FullSupportObservation;
}
function observeClippedTextSupport(input: SupportObservationInput): ClippedTextSupportObservation {
  return observeSupport(input, true) as ClippedTextSupportObservation;
}
function observeSupport(input: SupportObservationInput, clippedOnly: boolean) {
  const owner = resolveOwner(input.owner);
  const previous = activeSupportObservations.get(owner.token);
  if (previous) {
    previous.failed = true;
    fail();
  }
  const state = { failed: false };
  activeSupportObservations.set(owner.token, state);
  try {
    const option = Object.getOwnPropertyDescriptor(input, "accounting");
    let receiver: object | undefined;
    let consume: ((count: number) => void) | undefined;
    let consumeSupportRead: ((bytes: number) => void) | undefined;
    if (option) {
      if (!("value" in option)) fail();
      if (option.value !== undefined) {
        receiver = option.value;
        if (!receiver || typeof receiver !== "object") fail();
        const method = Object.getOwnPropertyDescriptor(receiver, "consumeVisits");
        if (!method || !("value" in method) || typeof method.value !== "function") fail();
        consume = method.value;
        const readMethod = Object.getOwnPropertyDescriptor(receiver, "consumeReadBytes");
        if (readMethod) {
          if (!("value" in readMethod) || typeof readMethod.value !== "function") fail();
          consumeSupportRead = readMethod.value;
        }
      }
    }
    const leases = new Map<() => boolean, Capture["closedGuard"]>();
    let closingVisits = 0;
    const visit: SupportVisit = (count = 1) => {
      if (!consume) return;
      if (state.failed || !Number.isSafeInteger(count) || count < 0) fail();
      // Each pure lease check is charged with the work it precedes; never
      // recursively invoke accounting while checking the leases themselves.
      const amount = count + leases.size;
      if (!Number.isSafeInteger(amount)) fail();
      try {
        Reflect.apply(consume, receiver, [amount]);
      } catch (error) {
        state.failed = true;
        throw error;
      }
      if (state.failed) fail();
      for (const active of leases.keys())
        if (!active()) {
          state.failed = true;
          fail();
        }
    };
    const track = (capture: Capture) => {
      if (!consume) return;
      visit();
      if (!leases.has(capture.active)) {
        visit(2);
        if (!capture.active()) fail();
        leases.set(capture.active, capture.closedGuard);
        closingVisits += capture.closedGuard.visits;
      }
    };
    const close = () => {
      if (!consume) return;
      // One final callback prepays both closing passes. Nothing afterwards can
      // call accounting and mutate a lease between its guard and publication.
      visit(2 + closingVisits);
      for (const guard of leases.values()) guard.check();
      for (const guard of leases.values()) guard.descriptors();
      if (state.failed) fail();
    };
    if (consumeSupportRead)
      visit.read = (bytes) => {
        if (state.failed || !Number.isSafeInteger(bytes) || bytes < 0) fail();
        try {
          Reflect.apply(consumeSupportRead!, receiver, [bytes]);
        } catch (error) {
          state.failed = true;
          throw error;
        }
        if (state.failed) fail();
        close(); // prepaid source guards; no external callback follows them
      };
    return observePageSupportCore(input, visit, track, close, owner, clippedOnly);
  } catch (error) {
    state.failed = true;
    if (error instanceof Error && error.message === LIMIT) throw error;
    return fail();
  } finally {
    activeSupportObservations.delete(owner.token);
  }
}
function observePageSupportCore(
  input: SupportObservationInput,
  visit: SupportVisit,
  track: (capture: Capture) => void,
  close: () => void,
  owner: ReturnType<typeof resolveOwner>,
  clippedOnly: boolean,
) {
  dimensions(input.width, input.height);
  const { width, height } = input;
  const rowsDescriptor = Object.getOwnPropertyDescriptor(input, "readbackRows");
  if (
    (!rowsDescriptor && "readbackRows" in input) ||
    (rowsDescriptor && !("value" in rowsDescriptor))
  )
    fail();
  const readbackRows = rowsDescriptor?.value as number | undefined;
  if (
    readbackRows !== undefined &&
    (!Number.isSafeInteger(readbackRows) || readbackRows < 1 || readbackRows > height)
  )
    fail();
  const rawPaints = input.paints;
  const paintCount = rawPaints?.length;
  const partitionStrategy =
    input.partitionStrategy === undefined ? "adaptive" : input.partitionStrategy;
  if (
    !Array.isArray(rawPaints) ||
    !Number.isSafeInteger(paintCount) ||
    paintCount < 0 ||
    paintCount > 100_000 ||
    (input.mode !== "reference" && input.mode !== "partition") ||
    (partitionStrategy !== "adaptive" && partitionStrategy !== "bounded-replay") ||
    (input.mode === "reference" && partitionStrategy === "bounded-replay")
  )
    fail();
  visit();
  if (
    !input.limits ||
    typeof input.limits !== "object" ||
    Array.isArray(input.limits) ||
    Reflect.ownKeys(input.limits).some((key) => {
      visit();
      return key !== "readBytes" && key !== "peakBytes";
    })
  )
    fail();
  const { readBytes, peakBytes } = input.limits;
  visit();
  if (
    ![readBytes, peakBytes].every((v) => {
      visit();
      return Number.isSafeInteger(v) && v >= 0;
    })
  )
    fail();
  const selectionQuota = Math.floor(readBytes / 5) * 2;
  let reads = 0,
    peak = 0,
    resident = 0,
    drawCalls = 0;
  const reserve = (bytes: number) => {
    if (bytes > peakBytes - resident) throw new Error(LIMIT);
    resident += bytes;
    peak = Math.max(peak, resident);
  };
  const unreserve = (bytes: number) => {
    resident -= bytes;
  };
  const bytes = width * height * 4;
  // The existing association envelope also owns the stable token references.
  // Reserve it once before copying; it remains live through receipt disposal.
  const receiptBytes = 128 + paintCount * 64;
  reserve(receiptBytes);
  let retained = receiptBytes;
  visit(1 + paintCount);
  const paintTokens = Array.from({ length: paintCount }, (_, i) => rawPaints[i]);
  visit(2);
  const all: Capture[] = [],
    ids = new Set<number>();
  for (const token of paintTokens) {
    visit();
    const captured = captures.get(token);
    if (
      !captured ||
      captured.owner !== owner.token ||
      !captured.live() ||
      captured.width !== width ||
      captured.height !== height ||
      ids.has(token.id)
    )
      fail();
    track(captured);
    visit(2);
    ids.add(token.id);
    all.push(captured);
  }
  const surfaces = new Set<CanvasRenderingContext2D>();
  const allocate = () => {
    visit(10); // surface/header and native canvas creation/size/context boundaries
    reserve(bytes);
    try {
      const context = surface(owner.value, width, height);
      surfaces.add(context);
      return context;
    } catch (error) {
      unreserve(bytes);
      throw error;
    }
  };
  const free = (context: CanvasRenderingContext2D) => {
    if (!surfaces.delete(context)) return;
    try {
      release(context);
    } finally {
      unreserve(bytes);
    }
  };
  const raster = (capture: Capture, clipped: boolean) => {
    const context = allocate();
    try {
      if (capture.method === "clearRect") {
        visit(2);
        context.fillStyle = "#000";
        drawCalls++;
        context.fillRect(0, 0, width, height);
      }
      drawCalls++;
      replayCapturedPaint(owner.value, context, capture, clipped, visit);
      return context;
    } catch (error) {
      free(context);
      throw error;
    }
  };
  // This optimization only builds a conservative occupied-tile parent. Leaves
  // retain the independent full-D raster above, as does reference mode.
  visit();
  const nonAdditivePrefix = [0];
  for (const capture of all) {
    visit(2);
    const state = capture.state.properties;
    const additive =
      capture.method !== "clearRect" &&
      state.globalCompositeOperation === "source-over" &&
      (state.filter === undefined || state.filter === "none") &&
      state.shadowBlur === 0 &&
      state.shadowOffsetX === 0 &&
      state.shadowOffsetY === 0 &&
      (state.shadowColor === "rgba(0, 0, 0, 0)" || state.shadowColor === "#00000000");
    if (
      clippedOnly &&
      (!additive || (capture.method !== "fillText" && capture.method !== "strokeText"))
    )
      fail();
    nonAdditivePrefix.push(nonAdditivePrefix[nonAdditivePrefix.length - 1] + Number(!additive));
  }
  const replayAdditive = (
    context: CanvasRenderingContext2D,
    capture: Capture,
    clipped: boolean,
  ) => {
    visit(2); // save and mandatory restore; cleanup never calls accounting
    context.save();
    try {
      drawCalls++;
      replayCapturedPaint(owner.value, context, capture, clipped, visit);
    } finally {
      context.restore();
    }
  };
  const read = (
    context: CanvasRenderingContext2D,
    tile: Tile,
    erased: boolean,
    onPixel: (index: number, alpha: number) => void,
  ) => {
    visit();
    const size = tile.width * tile.height * 4;
    if (size > readBytes - reads) throw new Error(LIMIT);
    const chunk = (offsetY: number, rows: number) => {
      const chunkBytes = tile.width * rows * 4;
      reserve(chunkBytes);
      try {
        visit(rows); // outer scan rows
        visit(tile.width * rows); // alpha scan admitted before native read
        visit(); // native read boundary
        visit.read?.(chunkBytes);
        reads += chunkBytes;
        const data = context.getImageData(tile.x, tile.y + offsetY, tile.width, rows).data;
        for (let y = 0; y < rows; y++)
          for (let x = 0; x < tile.width; x++) {
            const alpha = data[(y * tile.width + x) * 4 + 3];
            if (erased ? alpha < 255 : alpha > 0)
              onPixel((tile.y + offsetY + y) * width + tile.x + x, alpha);
          }
      } finally {
        // The chunk's data reference leaves scope before the next chunk starts.
        unreserve(chunkBytes);
      }
    };
    if (readbackRows === undefined) chunk(0, tile.height);
    else
      for (let y = 0; y < tile.height; y += readbackRows) {
        visit(); // each added chunk loop, without increasing the read quota
        chunk(y, Math.min(readbackRows, tile.height - y));
      }
  };
  visit();
  const sortPixels = (pixels: number[]) => {
    visit(1 + pixels.length * 2);
    return pixels.sort((a, b) => {
      visit();
      return a - b;
    });
  };
  const full: Tile[] = [{ x: 0, y: 0, width, height }];
  // Extra owned sidebands come only from the independent clipped leaf raster.
  // Numeric DTO ownership is not authenticated glyph/source identity.
  visit();
  const results = clippedOnly
    ? undefined
    : Array.from({ length: 4 }, () => {
        visit(2);
        return all.map(() => {
          visit();
          return [] as number[];
        });
      });
  let clippedRows: Record<number, number[]> | undefined;
  let clippedTableBytes = 0;
  const dropClippedTable = () => {
    clippedRows = undefined;
    const temporary = clippedTableBytes;
    clippedTableBytes = 0;
    if (temporary) unreserve(temporary);
  };
  const store = (out: number[], index: number) => {
    visit();
    reserve(8);
    retained += 8;
    out.push(index);
  };
  const recordLeaf = (pass: number, index: number, pixel: number, alpha: number) => {
    if (clippedOnly) {
      // Only this private, completely initialized null-prototype lookup is pure.
      visit(2);
      const out = clippedRows![index];
      reserve(8);
      retained += 8;
      out.push(pixel);
      return;
    }
    visit();
    store(results![pass][index], pixel);
    if (pass !== 1) return;
    const capture = all[index];
    if (capture.method === "clearRect") {
      // The leaf starts opaque: alpha zero proves complete native clearing.
      if (alpha === 0) store(results![3][index], pixel);
    } else if (
      capture.state.properties.globalCompositeOperation === "source-over" &&
      alpha === 255
    ) {
      // Transparent-background source alpha, never the final page alpha.
      store(results![2][index], pixel);
    }
  };
  // Charge the private identity receipt and its token/capture associations before
  // retaining them. It shares the observer's existing working-buffer budget.
  let receiptCaptures: Map<PageCapturedPaint, Capture> | undefined;
  try {
    if (clippedOnly) {
      visit(2);
      const temporary = 64 + paintCount * 8;
      reserve(temporary);
      clippedTableBytes = temporary;
      clippedRows = { __proto__: null } as Record<number, number[]>;
      for (let i = 0; i < paintCount; i++) {
        visit(3); // loop, output array header, and private own data slot
        reserve(64);
        retained += 64;
        clippedRows[i] = [];
      }
    }
    visit();
    receiptCaptures = new Map();
    for (let i = 0; i < paintTokens.length; i++) {
      visit();
      receiptCaptures.set(paintTokens[i], all[i]);
    }
    for (let pass = 0; pass < (clippedOnly ? 1 : 2); pass++) {
      visit();
      let selected = 0;
      const clipped = clippedOnly || pass === 1;
      if (input.mode === "reference") {
        for (let i = 0; i < all.length; i++) {
          visit();
          const canvas = raster(all[i], clipped);
          try {
            read(canvas, full[0], all[i].method === "clearRect", (p, alpha) =>
              recordLeaf(pass, i, p, alpha),
            );
          } finally {
            free(canvas);
          }
        }
      } else {
        const finalFrontier = !clippedOnly && pass === 1 && partitionStrategy === "bounded-replay";
        const walk = (
          start: number,
          end: number,
          tiles: Tile[],
          deferredUpper: number | undefined,
          deferredAllAdditive: boolean,
        ) => {
          visit();
          if (start === end || tiles.length === 0) return;
          if (end - start === 1) {
            const canvas = raster(all[start], clipped);
            try {
              if (
                clippedOnly &&
                partitionStrategy === "bounded-replay" &&
                tiles !== full &&
                (readbackRows === undefined || readbackRows >= 2)
              ) {
                visit(4);
                const n = tiles.length,
                  k = Math.min(16, readbackRows ?? 16);
                let lastGrouped = false;
                for (let i = 0; i < n;) {
                  const tile = tiles[i];
                  let r = 1;
                  if (tile.height === 1)
                    while (r < k && i + r < n) {
                      visit(16);
                      const next = tiles[i + r];
                      if (
                        next.height !== 1 ||
                        next.x !== tile.x ||
                        next.width !== tile.width ||
                        next.y !== tile.y + r
                      )
                        break;
                      r++;
                    }
                  let h = 1;
                  if (r >= 2) {
                    visit(24);
                    const room = peak - resident - 64;
                    h =
                      room < 0 ? 1 : Math.max(1, Math.min(r, Math.floor(room / (12 * tile.width))));
                  }
                  if (h >= 2) {
                    reserve(64);
                    try {
                      const groupedTile: Tile = {
                        x: tile.x,
                        y: tile.y,
                        width: tile.width,
                        height: h,
                      };
                      read(canvas, groupedTile, all[start].method === "clearRect", (p, alpha) =>
                        recordLeaf(pass, start, p, alpha),
                      );
                    } finally {
                      unreserve(64);
                    }
                  } else
                    read(canvas, tile, all[start].method === "clearRect", (p, alpha) =>
                      recordLeaf(pass, start, p, alpha),
                    );
                  lastGrouped = h >= 2;
                  i += h;
                }
                if (lastGrouped) close();
              } else if (
                !clippedOnly &&
                partitionStrategy === "bounded-replay" &&
                tiles !== full &&
                (readbackRows === undefined || readbackRows >= 2)
              ) {
                visit(4);
                const n = tiles.length,
                  k = Math.min(16, readbackRows ?? 16),
                  q = pass === 1 ? 20 : 12;
                let lastGrouped = false;
                for (let i = 0; i < n;) {
                  const tile = tiles[i];
                  let r = 1;
                  if (tile.height === 1)
                    while (r < k && i + r < n) {
                      visit(16);
                      const next = tiles[i + r];
                      if (
                        next.height !== 1 ||
                        next.x !== tile.x ||
                        next.width !== tile.width ||
                        next.y !== tile.y + r
                      )
                        break;
                      r++;
                    }
                  let h = 1;
                  if (r >= 2) {
                    visit(24);
                    const room = peak - resident - 64;
                    h =
                      room < 0 ? 1 : Math.max(1, Math.min(r, Math.floor(room / (q * tile.width))));
                  }
                  if (h >= 2) {
                    reserve(64);
                    try {
                      const groupedTile: Tile = {
                        x: tile.x,
                        y: tile.y,
                        width: tile.width,
                        height: h,
                      };
                      read(canvas, groupedTile, all[start].method === "clearRect", (p, alpha) =>
                        recordLeaf(pass, start, p, alpha),
                      );
                    } finally {
                      unreserve(64);
                    }
                  } else
                    read(canvas, tile, all[start].method === "clearRect", (p, alpha) =>
                      recordLeaf(pass, start, p, alpha),
                    );
                  lastGrouped = h >= 2;
                  i += h;
                }
                if (lastGrouped && visit.read) close();
              } else
                for (const tile of tiles)
                  read(canvas, tile, all[start].method === "clearRect", (p, alpha) =>
                    recordLeaf(pass, start, p, alpha),
                  );
            } finally {
              free(canvas);
            }
            // Bounded inputs are a full root or ordered, disjoint height-one
            // masks, so every channel is already in increasing pixel order.
            if (partitionStrategy !== "bounded-replay") {
              sortPixels(clippedOnly ? clippedRows![start] : results![pass][start]);
              if (clipped && !clippedOnly) {
                sortPixels(results![2][start]);
                sortPixels(results![3][start]);
              }
            }
            return;
          }
          const count = end - start;
          // Drain only an observed parent mask, never the unobserved full page.
          if (finalFrontier && tiles !== full) {
            visit();
            if (
              deferredUpper !== undefined &&
              deferredAllAdditive &&
              nonAdditivePrefix[start] === nonAdditivePrefix[end]
            ) {
              let area = 0;
              for (const tile of tiles) {
                visit(4); // iteration, area product, sum and integer admission
                const tileArea = tile.width * tile.height,
                  sum = area + tileArea;
                if (!Number.isSafeInteger(tileArea) || !Number.isSafeInteger(sum)) {
                  area = -1;
                  break;
                }
                area = sum;
              }
              if (area >= 0) {
                visit(4);
                const leafPixels = count * area,
                  leafUpper = leafPixels * 4,
                  frontierUpper = leafUpper + deferredUpper;
                if (
                  Number.isSafeInteger(leafPixels) &&
                  Number.isSafeInteger(leafUpper) &&
                  Number.isSafeInteger(frontierUpper) &&
                  frontierUpper <= readBytes - reads
                ) {
                  // Every pending sibling is also additive and fully funded.
                  // Later siblings can therefore drain leaves without a probe.
                  for (let i = start; i < end; i++) {
                    visit();
                    walk(i, i + 1, tiles, deferredUpper, deferredAllAdditive);
                  }
                  return;
                }
              }
            }
          }
          if (
            !clippedOnly &&
            partitionStrategy === "bounded-replay" &&
            count <= 128 &&
            nonAdditivePrefix[start] === nonAdditivePrefix[end]
          ) {
            let area = 0;
            for (const tile of tiles) {
              visit();
              const tileArea = tile.width * tile.height;
              if (!Number.isSafeInteger(tileArea) || !Number.isSafeInteger(area + tileArea)) {
                area = -1;
                break;
              }
              area += tileArea;
            }
            const leafReadBytes = 4 * count * area;
            // Skip intermediate probes only when every independent leaf read
            // fits the remaining shared ledger. Otherwise keep adaptive probes.
            if (
              area >= 0 &&
              Number.isSafeInteger(leafReadBytes) &&
              leafReadBytes <= readBytes - reads &&
              leafReadBytes <= selectionQuota - selected
            ) {
              // Selection quota is shared by sibling cutoffs for this pass;
              // actual reads/peak still charge the existing observer ledger.
              selected += leafReadBytes;
              for (let i = start; i < end; i++) {
                visit();
                walk(i, i + 1, tiles, deferredUpper, deferredAllAdditive);
              }
              return;
            }
          }
          visit(); // mask construction, before acquiring the parent
          const parent = allocate();
          try {
            if (nonAdditivePrefix[start] === nonAdditivePrefix[end]) {
              // Source-over cannot erase prior alpha. All captures use the same
              // full-page origin; save/restore isolates per-paint clip and state.
              for (let i = start; i < end; i++) {
                visit();
                replayAdditive(parent, all[i], clipped);
              }
            } else
              for (let i = start; i < end; i++) {
                visit();
                // Nonadditive nodes keep independent raster-union probes unchanged.
                const child = raster(all[i], clipped);
                try {
                  if (all[i].method === "clearRect") {
                    // Convert the opaque-sentinel deficit to positive support by native compositing.
                    const mask = allocate();
                    try {
                      visit();
                      drawCalls++;
                      mask.fillRect(0, 0, width, height);
                      visit();
                      mask.globalCompositeOperation = "destination-out";
                      visit();
                      drawCalls++;
                      mask.drawImage(child.canvas, 0, 0);
                      visit();
                      drawCalls++;
                      parent.drawImage(mask.canvas, 0, 0);
                    } finally {
                      free(mask);
                    }
                  } else {
                    visit();
                    drawCalls++;
                    parent.drawImage(child.canvas, 0, 0);
                  }
                } finally {
                  free(child);
                }
              }
            if (partitionStrategy === "bounded-replay") {
              let next: Tile[] | undefined, run: Tile | undefined;
              let nextBytes = 0;
              try {
                visit();
                reserve(64);
                nextBytes = 64;
                next = [];
                // The sole full root scans in row order. Every recursive input
                // is our own ordered, disjoint height-one mask; no external tiles
                // enter walk. Keep the last run across adjacent input tiles.
                for (const tile of tiles) {
                  visit();
                  read(parent, tile, false, (pixel) => {
                    visit();
                    const y = Math.floor(pixel / width),
                      x = pixel % width;
                    if (run && run.y === y && run.x + run.width === x) {
                      visit();
                      run.width++;
                    } else {
                      visit(2); // canonical object and array slot before allocation
                      reserve(64);
                      nextBytes += 64;
                      run = { x, y, width: 1, height: 1 };
                      next!.push(run);
                    }
                  });
                }
                free(parent);
                const middle = start + Math.floor((end - start) / 2);
                let leftDeferred = deferredUpper,
                  leftAllAdditive = deferredAllAdditive;
                if (finalFrontier) {
                  visit(3);
                  const rightCount = end - middle;
                  leftAllAdditive =
                    deferredAllAdditive && nonAdditivePrefix[middle] === nonAdditivePrefix[end];
                  let area = 0;
                  for (const tile of next) {
                    visit(4);
                    const tileArea = tile.width * tile.height,
                      sum = area + tileArea;
                    if (!Number.isSafeInteger(tileArea) || !Number.isSafeInteger(sum)) {
                      area = -1;
                      break;
                    }
                    area = sum;
                  }
                  leftDeferred = undefined;
                  if (area >= 0 && deferredUpper !== undefined) {
                    visit(4);
                    const rightPixels = rightCount * area,
                      rightUpper = rightPixels * 4,
                      combined = deferredUpper + rightUpper;
                    if (
                      Number.isSafeInteger(rightPixels) &&
                      Number.isSafeInteger(rightUpper) &&
                      Number.isSafeInteger(combined)
                    )
                      leftDeferred = combined;
                  }
                }
                walk(start, middle, next, leftDeferred, leftAllAdditive);
                walk(middle, end, next, deferredUpper, deferredAllAdditive);
              } finally {
                // Mandatory cleanup never invokes accounting, including a failed
                // read, callback, or either recursive child.
                run = undefined;
                if (next) next.length = 0;
                next = undefined;
                unreserve(nextBytes);
              }
              return;
            }
            const occupied = new Set<number>();
            const gridSize = 16;
            const columns = Math.ceil(width / gridSize);
            for (const tile of tiles)
              read(parent, tile, false, (p) => {
                const key =
                  Math.floor(Math.floor(p / width) / gridSize) * columns +
                  Math.floor((p % width) / gridSize);
                // Account both the occupied-key entry and its surviving tile record.
                visit();
                if (!occupied.has(key)) {
                  visit();
                  reserve(64);
                  occupied.add(key);
                }
              });
            visit(1 + occupied.size * 3); // owned key copy before allocation
            const next = [...occupied]
              .sort((a, b) => {
                visit();
                return a - b;
              })
              .map((key) => {
                visit(2);
                const x = (key % columns) * gridSize,
                  y = Math.floor(key / columns) * gridSize;
                return {
                  x,
                  y,
                  width: Math.min(gridSize, width - x),
                  height: Math.min(gridSize, height - y),
                };
              });
            // Release the parent bitmap before descending; only its tile mask survives.
            free(parent);
            const middle = start + Math.floor((end - start) / 2);
            try {
              walk(start, middle, next, deferredUpper, deferredAllAdditive);
              walk(middle, end, next, deferredUpper, deferredAllAdditive);
            } finally {
              unreserve(occupied.size * 64);
            }
          } catch (error) {
            if (surfaces.has(parent)) free(parent);
            throw error;
          }
        };
        walk(0, all.length, full, 0, true);
      }
    }
    let live = true;
    const check = () => {
      if (!live) fail();
    };
    if (clippedOnly) {
      visit(2);
      let paints = Object.freeze(
        paintTokens.map((token, i) => {
          visit(2);
          const clipped = clippedRows![i];
          visit();
          Object.freeze(clipped);
          return Object.freeze({
            id: token.id,
            get clipped() {
              check();
              return clipped;
            },
          });
        }),
      );
      // The paints getters now own the output rows; the table is temporary.
      dropClippedTable();
      visit(2);
      const result = Object.freeze({
        get paints() {
          check();
          return paints;
        },
        get stats() {
          check();
          return Object.freeze({
            readBytes: reads,
            peakBytes: peak,
            retainedBytes: retained,
            drawCalls,
            accounting: "observer-working-buffers" as const,
          });
        },
        dispose() {
          if (!live) return;
          live = false;
          clippedTextReceipts.delete(result);
          receiptCaptures?.clear();
          receiptCaptures = undefined;
          all.length = 0;
          paintTokens.length = 0;
          paints = [];
          dropClippedTable();
          unreserve(retained);
          retained = 0;
        },
      });
      close();
      clippedTextReceipts.set(result, {
        owner: owner.token,
        width,
        height,
        captures: receiptCaptures,
        channel: "clipped-nonzero",
        check,
      });
      return result;
    }
    visit(2);
    let paints: readonly Support[] = Object.freeze(
      paintTokens.map((token, i) => {
        visit(2);
        const support = results![0][i],
          clipped = results![1][i];
        let kept = 0,
          clipLoss = 0;
        for (const pixel of support) {
          visit();
          while (kept < clipped.length) {
            visit();
            if (clipped[kept] >= pixel) break;
            visit();
            kept++;
          }
          if (clipped[kept] !== pixel) clipLoss++;
        }
        const pageBoundaryContact = support.some((pixel) => {
          visit();
          return (
            pixel < width ||
            pixel >= width * (height - 1) ||
            pixel % width === 0 ||
            pixel % width === width - 1
          );
        });
        return Object.freeze({
          id: token.id,
          get support() {
            check();
            return support;
          },
          get clipped() {
            check();
            return clipped;
          },
          get clipLoss() {
            check();
            return clipLoss;
          },
          get pageBoundaryContact() {
            check();
            return pageBoundaryContact;
          },
          get opaqueOverwritePixels() {
            check();
            return results![2][i];
          },
          get fullyClearedPixels() {
            check();
            return results![3][i];
          },
        });
      }),
    );
    visit(2);
    const domain = Object.freeze({ width, height, outside: "unknown" as const });
    for (const rows of results!) {
      visit();
      for (const row of rows) {
        visit();
        Object.freeze(row);
      }
    }
    visit(2);
    const result = Object.freeze({
      get domain() {
        check();
        return domain;
      },
      get paints() {
        check();
        return paints;
      },
      get stats() {
        check();
        return Object.freeze({
          readBytes: reads,
          peakBytes: peak,
          // Owned numeric arrays and private receipt that survive observation.
          retainedBytes: retained,
          drawCalls,
          accounting: "observer-working-buffers" as const,
        });
      },
      dispose() {
        if (!live) return;
        live = false;
        supportReceipts.delete(result);
        receiptCaptures?.clear();
        receiptCaptures = undefined;
        all.length = 0;
        paintTokens.length = 0;
        // Drop all module-owned references; previously returned numeric snapshots are inert.
        paints = [];
        results!.length = 0;
        unreserve(retained);
      },
    });
    close();
    supportReceipts.set(result, {
      owner: owner.token,
      width,
      height,
      captures: receiptCaptures,
      check,
    });
    return result;
  } catch (error) {
    for (const context of surfaces) {
      try {
        free(context);
      } catch {
        /* Finish every release, preserve the failure. */
      }
    }
    receiptCaptures?.clear();
    all.length = 0;
    paintTokens.length = 0;
    if (results) results.length = 0;
    if (clippedOnly) {
      dropClippedTable();
      // All private rows and scratch references are gone. Include a reservation
      // whose Math.max boundary threw before retained could be incremented.
      unreserve(resident);
      retained = 0;
    }
    if (error instanceof Error && error.message === LIMIT) throw error;
    return fail();
  }
}

/** Numeric native contribution observation only, never a registered proof.
 * This helper does not bind FontFace resources or certify a stable font
 * environment. Its numeric result must not authorize extraction until the
 * integrating source observer's private font binding and stability checks pass.
 * Source trace, slot/cell ownership, exact two-paint participation and later
 * third-paint invalidation belong to the integrating bridge. The caller must
 * place these synchronous reads around the original A/B native calls. */
type ContributionProbeInput = {
  owner?: PageSupportOwner;
  earlier: PageCapturedPaint;
  later: PageCapturedPaint;
  context: CanvasRenderingContext2D;
  pixels: readonly number[];
  limits: { readBytes: number; peakBytes: number; visits: number };
};

export function beginContributionProbe(input: ContributionProbeInput) {
  return contributionProbe(input);
}

/** Binds numeric contribution observation to the actual live whole-D support
 * result for these exact captures. This does not certify PDF fonts or source. */
export function beginSupportBoundContributionProbe(
  input: ContributionProbeInput & { support: ReturnType<typeof observePageSupport> },
) {
  if (!input || typeof input !== "object" || Array.isArray(input)) fail();
  // Read only fixed own data fields. Accessors cannot change identity between
  // receipt validation and the numeric helper; unknown extensions are ignored.
  const ownData = <T>(object: object, key: string, optional = false): T => {
    const descriptor = Object.getOwnPropertyDescriptor(object, key);
    if (!descriptor) {
      if (optional) return undefined as T;
      return fail();
    }
    if (!Object.hasOwn(descriptor, "value")) fail();
    return descriptor.value as T;
  };
  const sourceLimits = ownData<ContributionProbeInput["limits"]>(input, "limits");
  if (!sourceLimits || typeof sourceLimits !== "object" || Array.isArray(sourceLimits)) fail();
  const limits = Object.freeze({
    readBytes: ownData<number>(sourceLimits, "readBytes"),
    peakBytes: ownData<number>(sourceLimits, "peakBytes"),
    visits: ownData<number>(sourceLimits, "visits"),
  });
  const snapshot = Object.freeze({
    owner: ownData<PageSupportOwner | undefined>(input, "owner", true),
    support: ownData<ReturnType<typeof observePageSupport>>(input, "support"),
    earlier: ownData<PageCapturedPaint>(input, "earlier"),
    later: ownData<PageCapturedPaint>(input, "later"),
    context: ownData<CanvasRenderingContext2D>(input, "context"),
    pixels: ownData<readonly number[]>(input, "pixels"),
    limits,
  });
  let receipt: SupportReceipt | undefined = supportReceipts.get(snapshot.support);
  const ownerToken = resolveOwner(snapshot.owner).token;
  const earlierToken = snapshot.earlier,
    laterToken = snapshot.later;
  const check = () => {
    if (!receipt) fail();
    receipt.check();
    const a = captures.get(earlierToken),
      b = captures.get(laterToken);
    if (
      receipt.owner !== ownerToken ||
      !a ||
      !b ||
      !a.live() ||
      !b.live() ||
      receipt.captures.get(earlierToken) !== a ||
      receipt.captures.get(laterToken) !== b ||
      receipt.width !== a.width ||
      receipt.height !== a.height ||
      receipt.width !== b.width ||
      receipt.height !== b.height
    )
      fail();
  };
  check();
  return contributionProbe(snapshot, check, () => {
    receipt = undefined;
  });
}

function contributionProbe(
  input: ContributionProbeInput,
  supportCheck?: () => void,
  releaseSupport?: () => void,
) {
  supportCheck?.();
  if (!input || typeof input !== "object") fail();
  const owner = resolveOwner(input.owner).value;
  const earlierToken = input.earlier,
    laterToken = input.later,
    context = input.context;
  const a = captures.get(earlierToken),
    b = captures.get(laterToken);
  if (
    !a ||
    !b ||
    earlierToken === laterToken ||
    earlierToken.id === laterToken.id ||
    a.owner !== b.owner ||
    owners.get(a.owner) !== owner ||
    a.width !== b.width ||
    a.height !== b.height
  )
    fail();
  const earlier = a!,
    later = b!;
  const width = earlier.width,
    height = earlier.height,
    bytes = width * height * 4;
  dimensions(width, height);
  const safeCapture = (capture: Capture) => {
    const p = capture.state.properties;
    if (
      !capture.live() ||
      capture.method !== "fillText" ||
      typeof p.fillStyle !== "string" ||
      p.globalCompositeOperation !== "source-over" ||
      (p.filter !== undefined && p.filter !== "none") ||
      p.shadowBlur !== 0 ||
      p.shadowOffsetX !== 0 ||
      p.shadowOffsetY !== 0 ||
      !["rgba(0, 0, 0, 0)", "#00000000", "transparent"].includes(p.shadowColor as string)
    )
      fail();
  };
  const nativeContext = (target: CanvasRenderingContext2D) => {
    if (target !== context || !(target instanceof owner.Context)) fail();
    const canvas = Reflect.apply(owner.contextCanvas, target, []) as HTMLCanvasElement;
    if (canvas.ownerDocument !== owner.document) fail();
    const size = owner.imageSize(canvas);
    if (size[0] !== width || size[1] !== height) fail();
  };
  safeCapture(earlier);
  safeCapture(later);
  nativeContext(context);
  const requested = input.pixels,
    limits = input.limits;
  if (
    !Array.isArray(requested) ||
    !limits ||
    typeof limits !== "object" ||
    Array.isArray(limits) ||
    Reflect.ownKeys(limits).some(
      (key) => key !== "readBytes" && key !== "peakBytes" && key !== "visits",
    )
  )
    fail();
  const count = requested.length;
  const readLimit = limits.readBytes,
    peakLimit = limits.peakBytes,
    visitLimit = limits.visits;
  if (
    !Number.isSafeInteger(count) ||
    count < 1 ||
    count > width * height ||
    ![readLimit, peakLimit, visitLimit].every(
      (value) => Number.isSafeInteger(value) && value >= 0,
    ) ||
    readLimit > 512 * 2 ** 20 ||
    peakLimit > 128 * 2 ** 20 ||
    visitLimit > 8_000_000
  )
    fail();
  // Full-D native replay preserves phase; only the requested bounding ROI is read.
  // This numeric observation does not authenticate source slots or intervening paints.
  // Peak includes the borrowed actual canvas, owned frames, full-D scratch,
  // request snapshot and fixed metadata. Preflight precedes native allocation.
  // Bound mode also owns fixed-field input/limit snapshots and receipt guards.
  const metadata = 192 + (supportCheck ? 512 : 0);
  const requiredPeak = bytes + count * 12 + metadata;
  if (peakLimit < requiredPeak || visitLimit < 4 * count + 3) throw new Error(LIMIT);
  let phase: "earlier" | "later" | "done" | "failed" | "disposed" = "earlier",
    busy = false;
  let resident = bytes + metadata,
    peak = resident,
    reads = 0,
    visits = 0;
  let rx = width,
    ry = height,
    rw = 0,
    rh = 0,
    roiBytes = 0;
  let c0: ImageData | undefined, ca: ImageData | undefined;
  const attributes = (target: CanvasRenderingContext2D) => {
    const value = Reflect.apply(
      owner.contextAttributes,
      target,
      [],
    ) as CanvasRenderingContext2DSettings & { colorType?: string };
    guard();
    if (
      value.colorSpace !== "srgb" ||
      (value.colorType !== undefined && value.colorType !== "unorm8")
    )
      fail();
  };
  let pixels: Uint32Array | undefined;
  const scratches = new Set<CanvasRenderingContext2D>();
  const reserve = (n: number) => {
    if (n > peakLimit - resident) throw new Error(LIMIT);
    resident += n;
    peak = Math.max(peak, resident);
  };
  const visit = () => {
    if (visits >= visitLimit) throw new Error(LIMIT);
    visits++;
  };
  const guard = () => {
    if (phase === "failed" || phase === "disposed" || phase === "done") fail();
    supportCheck?.();
    safeCapture(earlier);
    safeCapture(later);
    nativeContext(context);
  };
  const cleanup = () => {
    releaseSupport?.();
    releaseSupport = undefined;
    supportCheck = undefined;
    c0 = undefined;
    ca = undefined;
    pixels = undefined;
    for (const scratch of scratches) release(scratch);
    scratches.clear();
    resident = 0;
  };
  const failed = (error: unknown): never => {
    if (phase !== "disposed") phase = "failed";
    cleanup();
    throw error;
  };
  const read = (target: CanvasRenderingContext2D): ImageData => {
    if (roiBytes > readLimit - reads) throw new Error(LIMIT);
    reserve(roiBytes);
    reads += roiBytes;
    try {
      const frame = Reflect.apply(owner.readFrame, target, [rx, ry, rw, rh]) as ImageData;
      guard();
      if (frame.colorSpace !== "srgb" || frame.data.BYTES_PER_ELEMENT !== 1) fail();
      return frame;
    } catch (error) {
      resident -= roiBytes;
      throw error;
    }
  };
  const scratch = () => {
    reserve(bytes);
    const target = surface(owner, width, height);
    scratches.add(target);
    attributes(target);
    return target;
  };
  const free = (target: CanvasRenderingContext2D) => {
    release(target);
    scratches.delete(target);
    resident -= bytes;
  };
  const replay = (target: CanvasRenderingContext2D, capture: Capture) => {
    visit();
    replayCapturedPaint(owner, target, capture, true);
    guard();
  };
  try {
    reserve(count * 12);
    pixels = new Uint32Array(count);
    let previous = -1;
    for (let i = 0; i < count; i++) {
      const p = requested[i];
      guard();
      visit();
      if (!Number.isSafeInteger(p) || p < 0 || p >= width * height || p <= previous) fail();
      pixels[i] = p;
      previous = p;
      const x = p % width,
        y = Math.floor(p / width);
      rx = Math.min(rx, x);
      ry = Math.min(ry, y);
      rw = Math.max(rw, x + 1);
      rh = Math.max(rh, y + 1);
    }
    resident -= count * 8;
    rw -= rx;
    rh -= ry;
    roiBytes = rw * rh * 4;
    // Seven ROI reads include the lossless C0 restoration check.
    if (
      readLimit < 7 * roiBytes ||
      peakLimit < 2 * bytes + 4 * roiBytes + count * 4 + metadata ||
      visitLimit < 4 * count + 3 + 2 * rw * rh
    )
      throw new Error(LIMIT);
    attributes(context);
    c0 = read(context);
    for (let i = 3; i < c0.data.length; i += 4) {
      visit();
      if (c0.data[i] !== 255) fail();
    }
  } catch (error) {
    return failed(error);
  }
  return Object.freeze({
    afterEarlier(target: CanvasRenderingContext2D): void {
      try {
        guard();
        if (busy || phase !== "earlier") fail();
        busy = true;
        nativeContext(target);
        ca = read(context);
        guard();
        phase = "later";
      } catch (error) {
        failed(error);
      } finally {
        busy = false;
      }
    },
    finish(target: CanvasRenderingContext2D) {
      try {
        guard();
        if (busy || phase !== "later") fail();
        busy = true;
        nativeContext(target);
        const cab = read(context);
        const alphaTarget = scratch();
        try {
          for (const capture of [earlier, later]) {
            const target = alphaTarget;
            target.setTransform(1, 0, 0, 1, 0, 0);
            target.clearRect(0, 0, width, height);
            target.save();
            try {
              replay(target, capture);
              const mask = read(target);
              try {
                for (const p of pixels!) {
                  visit();
                  const alpha =
                    mask.data[((Math.floor(p / width) - ry) * rw + (p % width) - rx) * 4 + 3];
                  if (alpha === 0 || alpha === 255) fail();
                }
              } finally {
                resident -= roiBytes;
              }
            } finally {
              target.restore();
            }
          }
        } finally {
          free(alphaTarget);
        }
        const targetB = scratch();
        try {
          Reflect.apply(owner.putFrame, targetB, [c0!, rx, ry]);
          guard();
          const restored = read(targetB);
          try {
            for (let i = 0; i < restored.data.length; i += 4) {
              visit();
              for (let c = 0; c < 4; c++) if (restored.data[i + c] !== c0!.data[i + c]) fail();
            }
          } finally {
            resident -= roiBytes;
          }
          replay(targetB, later);
          const cb = read(targetB);
          try {
            for (const p of pixels!) {
              visit();
              const offset = ((Math.floor(p / width) - ry) * rw + (p % width) - rx) * 4;
              let sameA = true,
                sameB = true;
              for (let channel = 0; channel < 4; channel++) {
                if (cab.data[offset + channel] !== ca!.data[offset + channel]) sameA = false;
                if (cab.data[offset + channel] !== cb.data[offset + channel]) sameB = false;
              }
              if (sameA || sameB) fail();
            }
          } finally {
            resident -= roiBytes;
          }
        } finally {
          free(targetB);
        }
        guard();
        const stats = Object.freeze({ readBytes: reads, peakBytes: peak, visits });
        phase = "done";
        cleanup();
        return Object.freeze({ preserved: true as const, pixelCount: count, stats });
      } catch (error) {
        return failed(error);
      } finally {
        busy = false;
      }
    },
    dispose() {
      if (phase === "disposed") return;
      phase = "disposed";
      cleanup();
    },
  });
}

type ActualBackdropReceipt = Readonly<{
  actualChanges: readonly number[];
  unclippedChanges: readonly number[];
  clipAffected: readonly number[];
  fullRGBAEqual: true;
}>;
// Identity, not structural shape, binds a result to its live observation.
type ActualBackdropBinding = {
  owner?: PageSupportOwner;
  support: ReturnType<typeof observePageSupport>;
  paint: PageCapturedPaint;
  context: CanvasRenderingContext2D;
};
type ActualBackdropVisitor = (pixel: number, beforePacked: number, afterPacked: number) => unknown;
const actualBackdropReceipts = new WeakMap<
  ActualBackdropReceipt,
  { check(): void; visit(binding: ActualBackdropBinding, callback: ActualBackdropVisitor): void }
>();

/** Visits only private captured B/C bytes after exact full-page post equality.
 * This numeric observation does not grant renderer/source/marker authority. */
export function visitActualBackdropChanges(
  receipt: ActualBackdropReceipt,
  binding: ActualBackdropBinding,
  callback: ActualBackdropVisitor,
): void {
  const registered = actualBackdropReceipts.get(receipt);
  if (!registered) fail();
  registered.visit(binding, callback);
}

/** One captured stroke on its actual finite opaque backdrop. This primitive is
 * not source/marker authorization; the bridge must bracket the original call. */
export function beginActualBackdropObservation(input: {
  owner?: PageSupportOwner;
  support: ReturnType<typeof observePageSupport>;
  paint: PageCapturedPaint;
  context: CanvasRenderingContext2D;
  limits: { readBytes: number; peakBytes: number; visits: number };
}) {
  const data = <T>(object: unknown, key: string, optional = false): T => {
    if (!object || typeof object !== "object" || Array.isArray(object)) fail();
    const descriptor = Object.getOwnPropertyDescriptor(object, key);
    if (!descriptor && optional) return undefined as T;
    if (!descriptor || !Object.hasOwn(descriptor, "value")) fail();
    return descriptor.value as T;
  };
  const ownerInput = data<PageSupportOwner | undefined>(input, "owner", true);
  const { token: ownerToken, value: owner } = resolveOwner(ownerInput);
  const support = data<ReturnType<typeof observePageSupport>>(input, "support");
  const paint = data<PageCapturedPaint>(input, "paint");
  const context = data<CanvasRenderingContext2D>(input, "context");
  const limits = data<object>(input, "limits");
  const readLimit = data<number>(limits, "readBytes");
  const peakLimit = data<number>(limits, "peakBytes");
  const visitLimit = data<number>(limits, "visits");
  if (
    !Number.isSafeInteger(readLimit) ||
    readLimit < 0 ||
    readLimit > 512 * 2 ** 20 ||
    !Number.isSafeInteger(peakLimit) ||
    peakLimit < 0 ||
    peakLimit > 128 * 2 ** 20 ||
    !Number.isSafeInteger(visitLimit) ||
    visitLimit < 0 ||
    visitLimit > 8_000_000
  )
    fail();
  let supportReceipt = supportReceipts.get(support);
  let capture = captures.get(paint);
  if (!capture || !supportReceipt) fail();
  const width = capture.width,
    height = capture.height,
    area = width * height,
    bytes = area * 4;
  dimensions(width, height);
  // Precharge borrowed actual backing, B/U/C/A frames, two scratch backings,
  // worst-case three growable numeric result arrays, and fixed snapshot metadata.
  // This bounds logical buffers, not engine heap/GC or browser allocation internals.
  const metadata = 4096;
  const requiredPeak = bytes * 19 + metadata;
  const requiredReads = bytes * 4;
  if (!Number.isSafeInteger(requiredPeak) || requiredPeak > peakLimit || requiredReads > readLimit)
    throw new Error(LIMIT);
  let phase: "pending" | "finished" | "failed" | "disposed" = "pending";
  let busy = false,
    reads = 0,
    visits = 0,
    retained = requiredPeak;
  const peak = requiredPeak;
  let before: ImageData | undefined,
    unclipped: ImageData | undefined,
    clipped: ImageData | undefined;
  let actualChanges: readonly number[] | undefined;
  let unclippedChanges: readonly number[] | undefined;
  let clipAffected: readonly number[] | undefined;
  let result: ActualBackdropReceipt | undefined;
  const scratches = new Set<CanvasRenderingContext2D>();
  const cleanup = () => {
    before = unclipped = clipped = undefined;
    actualChanges = unclippedChanges = clipAffected = undefined;
    if (result) actualBackdropReceipts.delete(result);
    result = undefined;
    capture = undefined;
    supportReceipt = undefined;
    try {
      for (const scratch of scratches) release(scratch);
    } finally {
      scratches.clear();
      retained = 0;
    }
  };
  const failed = (error: unknown): never => {
    phase = "failed";
    cleanup();
    throw error;
  };
  const check = () => {
    if (phase === "failed" || phase === "disposed" || !capture || !supportReceipt) fail();
    supportReceipt.check();
    if (
      supportReceipt.owner !== ownerToken ||
      capture.owner !== ownerToken ||
      captures.get(paint) !== capture ||
      supportReceipt.captures.get(paint) !== capture ||
      !capture.live() ||
      capture.nativeContext !== context ||
      supportReceipt.width !== width ||
      supportReceipt.height !== height ||
      !(context instanceof owner.Context)
    )
      fail();
    const canvas = Reflect.apply(owner.contextCanvas, context, []) as HTMLCanvasElement;
    if (canvas.ownerDocument !== owner.document) fail();
    const size = owner.imageSize(canvas);
    if (size[0] !== width || size[1] !== height) fail();
    const attributes = Reflect.apply(
      owner.contextAttributes,
      context,
      [],
    ) as CanvasRenderingContext2DSettings & { colorType?: string };
    if (
      attributes.colorSpace !== "srgb" ||
      (attributes.colorType !== undefined && attributes.colorType !== "unorm8")
    )
      fail();
    if (
      capture.method !== "stroke" ||
      capture.args.length !== 1 ||
      !(capture.args[0] instanceof owner.Path)
    )
      fail();
    const state = capture.state;
    const transform = Reflect.apply(owner.backdrop.getTransform, context, []) as DOMMatrix;
    if (
      [transform.a, transform.b, transform.c, transform.d, transform.e, transform.f].some(
        (v, i) => v !== state.matrix[i],
      )
    )
      fail();
    const dash = Reflect.apply(owner.backdrop.getLineDash, context, []) as number[];
    if (dash.length !== state.dash.length || dash.some((v, i) => v !== state.dash[i])) fail();
    for (const [key, value] of Object.entries(state.properties)) {
      const descriptor = owner.backdrop.properties.get(key);
      if (!descriptor?.get || !descriptor.set) fail();
      const actual = Reflect.apply(descriptor.get, context, []);
      if ((typeof actual === "boolean" ? Number(actual) : actual) !== value) fail();
    }
  };
  const read = (target: CanvasRenderingContext2D) => {
    if (bytes > readLimit - reads) throw new Error(LIMIT);
    reads += bytes;
    const frame = Reflect.apply(owner.readFrame, target, [0, 0, width, height]) as ImageData;
    check();
    if (
      frame.width !== width ||
      frame.height !== height ||
      frame.colorSpace !== "srgb" ||
      frame.data.BYTES_PER_ELEMENT !== 1 ||
      frame.data.length !== bytes
    )
      fail();
    return frame;
  };
  const replay = (applyClip: boolean) => {
    const target = surface(owner, width, height);
    scratches.add(target);
    try {
      Reflect.apply(owner.putFrame, target, [before!, 0, 0]);
      const state = capture!.state;
      // Native active-save spacing differs from the default state. Reproduce
      // it only when the source snapshot records that exact empty-string state.
      // Releasing the scratch dimensions discards this private stack.
      if (state.properties.letterSpacing === "" || state.properties.wordSpacing === "")
        Reflect.apply(owner.backdrop.save, target, []);
      if (applyClip)
        for (const clip of state.clips) {
          copyTransform(target, clip.matrix, clip.nativeTransform);
          Reflect.apply(owner.backdrop.clip, target, [clip.path, clip.rule]);
        }
      for (const [key, value] of Object.entries(state.properties)) {
        const descriptor = owner.backdrop.properties.get(key)!;
        Reflect.apply(descriptor.set!, target, [key === "imageSmoothingEnabled" ? !!value : value]);
        let actual = Reflect.apply(descriptor.get!, target, []);
        if (
          (key === "letterSpacing" || key === "wordSpacing") &&
          value === "0px" &&
          actual === ""
        ) {
          // The native active-save cache can skip an equal default setter.
          // Reproduce the observed transition on this scratch only, checking
          // both the intermediate native value and the exact captured result.
          Reflect.apply(descriptor.set!, target, ["1px"]);
          if (Reflect.apply(descriptor.get!, target, []) !== "1px") fail();
          Reflect.apply(descriptor.set!, target, [value]);
          actual = Reflect.apply(descriptor.get!, target, []);
        }
        if ((typeof actual === "boolean" ? Number(actual) : actual) !== value) fail();
      }
      Reflect.apply(owner.backdrop.setLineDash, target, [state.dash]);
      copyTransform(target, state.matrix, state.nativeTransform);
      Reflect.apply(owner.backdrop.stroke, target, capture!.args);
      return read(target);
    } finally {
      release(target);
      scratches.delete(target);
    }
  };
  try {
    busy = true;
    check();
    before = read(context);
    for (let i = 3; i < bytes; i += 4) if (before.data[i] !== 255) fail();
    unclipped = replay(false);
    clipped = replay(true);
    check();
  } catch (error) {
    return failed(error);
  } finally {
    busy = false;
  }
  return Object.freeze({
    finish(): ActualBackdropReceipt {
      try {
        if (busy || phase !== "pending") fail();
        busy = true;
        check();
        const after = read(context);
        const changed: number[] = [],
          uncut: number[] = [],
          affected: number[] = [];
        for (let offset = 0; offset < bytes; offset += 4) {
          let d = false,
            u = false,
            l = false;
          for (let channel = 0; channel < 4; channel++) {
            const i = offset + channel;
            if (after.data[i] !== clipped!.data[i]) fail();
            d ||= before!.data[i] !== after.data[i];
            u ||= before!.data[i] !== unclipped!.data[i];
            l ||= unclipped!.data[i] !== clipped!.data[i];
          }
          if (d) changed.push(offset / 4);
          if (u) uncut.push(offset / 4);
          if (l) affected.push(offset / 4);
        }
        check();
        actualChanges = Object.freeze(changed);
        unclippedChanges = Object.freeze(uncut);
        clipAffected = Object.freeze(affected);
        unclipped = undefined;
        retained = bytes * 2 + metadata + (changed.length + uncut.length + affected.length) * 16;
        phase = "finished";
        const access = () => {
          try {
            if (busy || phase !== "finished" || !result || !actualBackdropReceipts.has(result))
              fail();
            check();
          } catch (error) {
            return failed(error);
          }
        };
        result = Object.freeze({
          get actualChanges() {
            access();
            return actualChanges!;
          },
          get unclippedChanges() {
            access();
            return unclippedChanges!;
          },
          get clipAffected() {
            access();
            return clipAffected!;
          },
          get fullRGBAEqual() {
            access();
            return true as const;
          },
        });
        actualBackdropReceipts.set(result, {
          check: access,
          visit(binding, callback) {
            try {
              access();
              busy = true;
              const boundOwner = data<PageSupportOwner | undefined>(binding, "owner", true);
              const boundSupport = data<ReturnType<typeof observePageSupport>>(binding, "support");
              const boundPaint = data<PageCapturedPaint>(binding, "paint");
              const boundContext = data<CanvasRenderingContext2D>(binding, "context");
              if (
                resolveOwner(boundOwner).token !== ownerToken ||
                boundSupport !== support ||
                boundPaint !== paint ||
                boundContext !== context ||
                typeof callback !== "function"
              )
                fail();
              check();
              const packed = (frame: ImageData, pixel: number) => {
                const i = pixel * 4,
                  d = frame.data;
                return d[i] + 256 * d[i + 1] + 65536 * d[i + 2] + 16777216 * d[i + 3];
              };
              for (const pixel of actualChanges!) {
                check();
                if (visits >= visitLimit) throw new Error(LIMIT);
                visits++;
                callback(pixel, packed(before!, pixel), packed(clipped!, pixel));
                check();
              }
              check();
            } catch (error) {
              return failed(error);
            } finally {
              busy = false;
            }
          },
        });
        return result;
      } catch (error) {
        return failed(error);
      } finally {
        busy = false;
      }
    },
    stats() {
      return Object.freeze({ readBytes: reads, peakBytes: peak, retainedBytes: retained, visits });
    },
    dispose() {
      if (phase === "disposed") return;
      phase = "disposed";
      cleanup();
    },
  });
}

type ActualRegionBinding = {
  owner?: PageSupportOwner;
  paint: PageCapturedPaint;
  context: CanvasRenderingContext2D;
};
type ActualRegionReceipt = Readonly<{
  observedPixels: number;
  changedPixels: number;
  outsideRegion: "unknown";
}>;
const actualRegionReceipts = new WeakMap<
  ActualRegionReceipt,
  { visit(binding: ActualRegionBinding, callback: ActualBackdropVisitor): void }
>();

/** Captures only the named row spans. It proves neither source call order nor
 * clipping, contribution survival, changes outside the ROI, or final full RGBA. */
export function beginActualRegionObservation(
  input: ActualRegionBinding & {
    ranges: readonly (readonly [number, number])[];
    limits: { readBytes: number; peakBytes: number; visits: number };
  },
) {
  const data = <T>(object: unknown, key: string, optional = false): T => {
    if (!object || typeof object !== "object") fail();
    const descriptor = Object.getOwnPropertyDescriptor(object, key);
    if (!descriptor && optional) return undefined as T;
    if (!descriptor || !Object.hasOwn(descriptor, "value")) fail();
    return descriptor.value as T;
  };
  const { token: ownerToken, value: owner } = resolveOwner(
    data<PageSupportOwner | undefined>(input, "owner", true),
  );
  const paint = data<PageCapturedPaint>(input, "paint");
  const context = data<CanvasRenderingContext2D>(input, "context");
  let capture = captures.get(paint);
  if (!capture || capture.owner !== ownerToken || capture.nativeContext !== context) fail();
  const width = capture.width,
    height = capture.height,
    count = width * height;
  dimensions(width, height);
  const rangesInput = data<readonly (readonly [number, number])[]>(input, "ranges");
  if (!Array.isArray(rangesInput)) fail();
  const rangeCount = data<number>(rangesInput, "length");
  if (!Number.isSafeInteger(rangeCount) || rangeCount < 1 || rangeCount > count) fail();
  const limits = data<object>(input, "limits");
  const readLimit = data<number>(limits, "readBytes");
  const peakLimit = data<number>(limits, "peakBytes");
  const visitLimit = data<number>(limits, "visits");
  if (
    !Number.isSafeInteger(readLimit) ||
    readLimit < 0 ||
    readLimit > 512 * 2 ** 20 ||
    !Number.isSafeInteger(peakLimit) ||
    peakLimit < 0 ||
    peakLimit > 128 * 2 ** 20 ||
    !Number.isSafeInteger(visitLimit) ||
    visitLimit < 0 ||
    visitLimit > 8_000_000
  )
    fail();
  const minimumReads = rangeCount * 8;
  const minimumPeak = count * 4 + rangeCount * 44 + width * 4 + 4096;
  if (
    !Number.isSafeInteger(minimumReads) ||
    !Number.isSafeInteger(minimumPeak) ||
    minimumReads > readLimit ||
    minimumPeak > peakLimit
  )
    throw new Error(LIMIT);
  // First scan allocates no input key lists or range buffers. The second scan
  // copies fixed own-data tuples only after their full cost has been checked.
  const scan = (copy?: [number, number, number][]) => {
    let pixels = 0,
      end = 0;
    for (let i = 0; i < rangeCount; i++) {
      const tuple = data<readonly [number, number]>(rangesInput, String(i));
      if (!Array.isArray(tuple) || data<number>(tuple, "length") !== 2) fail();
      const start = data<number>(tuple, "0"),
        length = data<number>(tuple, "1");
      if (
        !Number.isSafeInteger(start) ||
        start < end ||
        !Number.isSafeInteger(length) ||
        length < 1 ||
        start < 0 ||
        !Number.isSafeInteger(start + length) ||
        start + length > count ||
        (start % width) + length > width
      )
        fail();
      pixels += length;
      if (!Number.isSafeInteger(pixels)) fail();
      end = start + length;
      copy?.push([start, length, pixels - length]);
    }
    return pixels;
  };
  const area = scan();
  const requiredPeak = count * 4 + area * 12 + rangeCount * 32 + width * 4 + 4096;
  const requiredReads = area * 8;
  if (!Number.isSafeInteger(requiredPeak) || requiredPeak > peakLimit || requiredReads > readLimit)
    throw new Error(LIMIT);
  let phase: "pending" | "finished" | "failed" | "disposed" = "pending";
  let busy = false,
    reads = 0,
    visits = 0,
    rangeVisits = 0,
    changed = 0;
  let retained = area * 12 + rangeCount * 32 + 4096;
  let ranges: [number, number, number][] | undefined;
  let before: Uint32Array | undefined,
    after: Uint32Array | undefined,
    changes: Uint32Array | undefined;
  let receipt: ActualRegionReceipt | undefined;
  const cleanup = () => {
    if (receipt) actualRegionReceipts.delete(receipt);
    receipt = undefined;
    before = after = changes = undefined;
    ranges = undefined;
    capture = undefined;
    retained = 0;
  };
  const failed = (error: unknown): never => {
    phase = "failed";
    cleanup();
    throw error;
  };
  const check = () => {
    if (
      phase === "failed" ||
      phase === "disposed" ||
      !capture ||
      captures.get(paint) !== capture ||
      capture.owner !== ownerToken ||
      capture.nativeContext !== context ||
      !capture.live() ||
      !(context instanceof owner.Context)
    )
      fail();
    const canvas = Reflect.apply(owner.contextCanvas, context, []) as HTMLCanvasElement;
    if (canvas.ownerDocument !== owner.document) fail();
    const size = owner.imageSize(canvas);
    if (size[0] !== width || size[1] !== height) fail();
    const attributes = Reflect.apply(
      owner.contextAttributes,
      context,
      [],
    ) as CanvasRenderingContext2DSettings & { colorType?: string };
    if (
      attributes.colorSpace !== "srgb" ||
      (attributes.colorType !== undefined && attributes.colorType !== "unorm8")
    )
      fail();
    const state = capture.state;
    const m = Reflect.apply(owner.backdrop.getTransform, context, []) as DOMMatrix;
    if ([m.a, m.b, m.c, m.d, m.e, m.f].some((v, i) => v !== state.matrix[i])) fail();
    const dash = Reflect.apply(owner.backdrop.getLineDash, context, []) as number[];
    if (dash.length !== state.dash.length || dash.some((v, i) => v !== state.dash[i])) fail();
    for (const [key, value] of Object.entries(state.properties)) {
      const descriptor = owner.backdrop.properties.get(key);
      if (!descriptor?.get) fail();
      const actual = Reflect.apply(descriptor.get, context, []);
      if ((typeof actual === "boolean" ? Number(actual) : actual) !== value) fail();
    }
  };
  const read = (target: Uint32Array) => {
    let at = 0;
    for (const [start, length] of ranges!) {
      check();
      const bytes = length * 4;
      if (bytes > readLimit - reads) throw new Error(LIMIT);
      reads += bytes;
      const frame = Reflect.apply(owner.readFrame, context, [
        start % width,
        Math.floor(start / width),
        length,
        1,
      ]) as ImageData;
      check();
      if (
        frame.width !== length ||
        frame.height !== 1 ||
        frame.colorSpace !== "srgb" ||
        frame.data.BYTES_PER_ELEMENT !== 1 ||
        frame.data.length !== bytes
      )
        fail();
      for (let i = 0; i < length; i++) {
        const offset = i * 4,
          d = frame.data;
        if (d[offset + 3] !== 255) fail();
        target[at++] =
          d[offset] + 256 * d[offset + 1] + 65536 * d[offset + 2] + 16777216 * d[offset + 3];
      }
    }
  };
  try {
    busy = true;
    check();
    ranges = [];
    if (scan(ranges) !== area) fail();
    before = new Uint32Array(area);
    after = new Uint32Array(area);
    changes = new Uint32Array(area);
    read(before);
    check();
  } catch (error) {
    return failed(error);
  } finally {
    busy = false;
  }
  const access = () => {
    try {
      if (busy || phase !== "finished" || !receipt || !actualRegionReceipts.has(receipt)) fail();
      check();
    } catch (error) {
      return failed(error);
    }
  };
  return Object.freeze({
    finish(): ActualRegionReceipt {
      try {
        if (busy || phase !== "pending") fail();
        busy = true;
        check();
        read(after!);
        let at = 0;
        for (const [start, length] of ranges!)
          for (let i = 0; i < length; i++, at++)
            if (before![at] !== after![at]) changes![changed++] = start + i;
        check();
        phase = "finished";
        receipt = Object.freeze({
          get observedPixels() {
            access();
            return area;
          },
          get changedPixels() {
            access();
            return changed;
          },
          get outsideRegion() {
            access();
            return "unknown" as const;
          },
        });
        actualRegionReceipts.set(receipt, {
          visit(binding, callback) {
            try {
              access();
              busy = true;
              const boundOwner = data<PageSupportOwner | undefined>(binding, "owner", true);
              if (
                resolveOwner(boundOwner).token !== ownerToken ||
                data<PageCapturedPaint>(binding, "paint") !== paint ||
                data<CanvasRenderingContext2D>(binding, "context") !== context ||
                typeof callback !== "function"
              )
                fail();
              check();
              for (let i = 0; i < changed; i++) {
                check();
                if (visits >= visitLimit) throw new Error(LIMIT);
                const pixel = changes![i];
                let low = 0,
                  high = rangeCount - 1,
                  index = -1;
                while (low <= high) {
                  check();
                  if (rangeVisits >= 8_000_000) throw new Error(LIMIT);
                  rangeVisits++;
                  const middle = low + Math.floor((high - low) / 2);
                  const [start, length, prefix] = ranges![middle];
                  if (pixel < start) high = middle - 1;
                  else if (pixel >= start + length) low = middle + 1;
                  else {
                    index = prefix + pixel - start;
                    break;
                  }
                }
                if (index < 0) fail();
                visits++;
                callback(pixel, before![index], after![index]);
                check();
              }
              check();
            } catch (error) {
              return failed(error);
            } finally {
              busy = false;
            }
          },
        });
        return receipt;
      } catch (error) {
        return failed(error);
      } finally {
        busy = false;
      }
    },
    stats() {
      return Object.freeze({
        readBytes: reads,
        peakBytes: requiredPeak,
        retainedBytes: retained,
        visits,
        rangeVisits,
      });
    },
    dispose() {
      if (phase === "disposed") return;
      phase = "disposed";
      cleanup();
    },
  });
}

export function visitActualRegionChanges(
  receipt: ActualRegionReceipt,
  binding: ActualRegionBinding,
  callback: ActualBackdropVisitor,
): void {
  const registered = actualRegionReceipts.get(receipt);
  if (!registered) fail();
  registered.visit(binding, callback);
}

type CapturedGroupReceipt = Readonly<{
  rgbaEqual: true;
  observedPixels: number;
  memberCount: number;
  outsideRegion: "unknown";
}>;
const capturedGroupReceipts = new WeakMap<CapturedGroupReceipt, { check(): void }>();

/** Native equivalence of a fixed captured group inside named spans only.
 * The adapter still owns exact source calls, intervening-event completeness,
 * marker policy, contribution survival, and final full-page RGBA verification. */
export function beginCapturedGroupObservation(input: {
  owner?: PageSupportOwner;
  firstPaint: PageCapturedPaint;
  context: CanvasRenderingContext2D;
  memberIds: readonly number[];
  finalReference?: boolean;
  ranges: readonly (readonly [number, number])[];
  limits: { readBytes: number; peakBytes: number; visits: number };
}) {
  const data = <T>(object: unknown, key: string, optional = false): T => {
    if (!object || typeof object !== "object") fail();
    const descriptor = Object.getOwnPropertyDescriptor(object, key);
    if (!descriptor && optional) return undefined as T;
    if (!descriptor || !Object.hasOwn(descriptor, "value")) fail();
    return descriptor.value as T;
  };
  const { token: ownerToken, value: owner } = resolveOwner(
    data<PageSupportOwner | undefined>(input, "owner", true),
  );
  const finalOption = data<boolean | undefined>(input, "finalReference", true);
  if (finalOption !== undefined && typeof finalOption !== "boolean") fail();
  const finalReference = finalOption === true;
  const readFactor = finalReference ? 16 : 12;
  const firstPaint = data<PageCapturedPaint>(input, "firstPaint");
  const context = data<CanvasRenderingContext2D>(input, "context");
  const first = captures.get(firstPaint);
  if (!first || first.owner !== ownerToken || first.nativeContext !== context) fail();
  const width = first.width,
    height = first.height,
    count = width * height;
  dimensions(width, height);
  const idsInput = data<readonly number[]>(input, "memberIds");
  const rangesInput = data<readonly (readonly [number, number])[]>(input, "ranges");
  if (!Array.isArray(idsInput) || !Array.isArray(rangesInput)) fail();
  const memberCount = data<number>(idsInput, "length");
  const rangeCount = data<number>(rangesInput, "length");
  if (
    !Number.isSafeInteger(memberCount) ||
    memberCount < 1 ||
    memberCount > 100_000 ||
    !Number.isSafeInteger(rangeCount) ||
    rangeCount < 1 ||
    rangeCount > count
  )
    fail();
  const limits = data<object>(input, "limits");
  const readLimit = data<number>(limits, "readBytes"),
    peakLimit = data<number>(limits, "peakBytes"),
    visitLimit = data<number>(limits, "visits");
  if (
    !Number.isSafeInteger(readLimit) ||
    readLimit < 0 ||
    readLimit > 512 * 2 ** 20 ||
    !Number.isSafeInteger(peakLimit) ||
    peakLimit < 0 ||
    peakLimit > 128 * 2 ** 20 ||
    !Number.isSafeInteger(visitLimit) ||
    visitLimit < 0 ||
    visitLimit > 8_000_000
  )
    fail();
  const minimumPeak = count * 8 + rangeCount * 48 + memberCount * 256 + 4096;
  if (
    !Number.isSafeInteger(minimumPeak) ||
    minimumPeak > peakLimit ||
    rangeCount * readFactor > readLimit ||
    rangeCount + memberCount > visitLimit
  )
    throw new Error(LIMIT);
  let visits = 0;
  const visit = (amount = 1) => {
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > visitLimit - visits)
      throw new Error(LIMIT);
    visits += amount;
  };
  // No input-wide key enumeration or private arrays precede the exact preflight.
  let priorId = -1;
  for (let i = 0; i < memberCount; i++) {
    visit();
    const id = data<number>(idsInput, String(i));
    if (!Number.isSafeInteger(id) || id <= priorId) fail();
    if (i === 0 && id !== firstPaint.id) fail();
    priorId = id;
  }
  type GroupRange = [start: number, length: number, before?: ImageData];
  const scan = (copy?: GroupRange[]) => {
    let area = 0,
      end = 0;
    for (let i = 0; i < rangeCount; i++) {
      visit();
      const row = data<readonly [number, number]>(rangesInput, String(i));
      if (!Array.isArray(row) || data<number>(row, "length") !== 2) fail();
      const start = data<number>(row, "0"),
        length = data<number>(row, "1");
      if (
        !Number.isSafeInteger(start) ||
        start < end ||
        start < 0 ||
        !Number.isSafeInteger(length) ||
        length < 1 ||
        !Number.isSafeInteger(start + length) ||
        start + length > count ||
        (start % width) + length > width
      )
        fail();
      area += length;
      if (!Number.isSafeInteger(area)) fail();
      end = start + length;
      copy?.push([start, length]);
    }
    return area;
  };
  const area = scan();
  const requiredPeak = count * 8 + area * 16 + rangeCount * 32 + memberCount * 256 + 4096;
  const requiredRead = area * readFactor;
  if (
    !Number.isSafeInteger(requiredPeak) ||
    requiredPeak > peakLimit ||
    requiredRead > readLimit ||
    area + memberCount > visitLimit
  )
    throw new Error(LIMIT);
  let phase: "open" | "finished" | "failed" | "disposed" = "open";
  let busy = false,
    reads = 0,
    finalVerified = false;
  let retained = area * 4 + rangeCount * 32 + memberCount * 256 + 4096;
  let memberIds: number[] | undefined;
  let members: { paint: PageCapturedPaint; capture: Capture }[] | undefined;
  let ranges: GroupRange[] | undefined;
  let scratch: CanvasRenderingContext2D | undefined;
  let receipt: CapturedGroupReceipt | undefined;
  const cleanup = () => {
    if (receipt) capturedGroupReceipts.delete(receipt);
    receipt = undefined;
    memberIds = undefined;
    members = undefined;
    ranges = undefined;
    try {
      if (scratch) release(scratch);
    } finally {
      scratch = undefined;
      retained = 0;
    }
  };
  const failed = (error: unknown): never => {
    phase = "failed";
    cleanup();
    throw error;
  };
  const identity = (paint: PageCapturedPaint, capture: Capture) => {
    visit();
    if (
      captures.get(paint) !== capture ||
      capture.owner !== ownerToken ||
      capture.nativeContext !== context ||
      capture.width !== width ||
      capture.height !== height ||
      !capture.live()
    )
      fail();
  };
  const supported = (capture: Capture) => {
    visit();
    const p = capture.state.properties;
    if (
      capture.method !== "stroke" ||
      capture.args.length !== 1 ||
      !(capture.args[0] instanceof owner.Path) ||
      typeof p.strokeStyle !== "string" ||
      !/^#[0-9a-f]{6}$/i.test(p.strokeStyle) ||
      p.globalAlpha !== 1 ||
      p.globalCompositeOperation !== "source-over" ||
      (p.filter !== undefined && p.filter !== "none") ||
      p.shadowBlur !== 0 ||
      p.shadowOffsetX !== 0 ||
      p.shadowOffsetY !== 0 ||
      !["rgba(0, 0, 0, 0)", "#00000000", "transparent"].includes(p.shadowColor as string)
    )
      fail();
  };
  const guard = (current?: Capture) => {
    visit();
    if (phase === "failed" || phase === "disposed" || !members || !ranges || !memberIds) fail();
    for (const member of members) identity(member.paint, member.capture);
    if (!(context instanceof owner.Context)) fail();
    const canvas = Reflect.apply(owner.contextCanvas, context, []) as HTMLCanvasElement;
    if (canvas.ownerDocument !== owner.document) fail();
    const size = owner.imageSize(canvas);
    if (size[0] !== width || size[1] !== height) fail();
    const attributes = Reflect.apply(
      owner.contextAttributes,
      context,
      [],
    ) as CanvasRenderingContext2DSettings & { colorType?: string };
    if (
      attributes.colorSpace !== "srgb" ||
      (attributes.colorType !== undefined && attributes.colorType !== "unorm8")
    )
      fail();
    if (current) {
      const state = current.state;
      const m = Reflect.apply(owner.backdrop.getTransform, context, []) as DOMMatrix;
      visit(6);
      if ([m.a, m.b, m.c, m.d, m.e, m.f].some((v, i) => v !== state.matrix[i])) fail();
      const dash = Reflect.apply(owner.backdrop.getLineDash, context, []) as number[];
      visit(dash.length + 1);
      if (dash.length !== state.dash.length || dash.some((v, i) => v !== state.dash[i])) fail();
      for (const [key, value] of Object.entries(state.properties)) {
        visit();
        const descriptor = owner.backdrop.properties.get(key);
        if (!descriptor?.get) fail();
        const actual = Reflect.apply(descriptor.get, context, []);
        if ((typeof actual === "boolean" ? Number(actual) : actual) !== value) fail();
      }
    }
  };
  const read = (target: CanvasRenderingContext2D, start: number, length: number) => {
    visit();
    guard(members![members!.length - 1].capture);
    if (length * 4 > readLimit - reads) throw new Error(LIMIT);
    reads += length * 4;
    const frame = Reflect.apply(owner.readFrame, target, [
      start % width,
      Math.floor(start / width),
      length,
      1,
    ]) as ImageData;
    guard(members![members!.length - 1].capture);
    if (
      frame.width !== length ||
      frame.height !== 1 ||
      frame.colorSpace !== "srgb" ||
      frame.data.BYTES_PER_ELEMENT !== 1 ||
      frame.data.length !== length * 4
    )
      fail();
    visit(length);
    for (let i = 3; i < frame.data.length; i += 4) if (frame.data[i] !== 255) fail();
    return frame;
  };
  try {
    busy = true;
    memberIds = [];
    priorId = -1;
    for (let i = 0; i < memberCount; i++) {
      visit();
      const id = data<number>(idsInput, String(i));
      if (!Number.isSafeInteger(id) || id <= priorId || (i === 0 && id !== firstPaint.id)) fail();
      priorId = id;
      memberIds.push(id);
    }
    ranges = [];
    if (scan(ranges) !== area) fail();
    members = [{ paint: firstPaint, capture: first }];
    supported(first);
    guard(first);
    for (const row of ranges) row[2] = read(context, row[0], row[1]);
    guard(first);
  } catch (error) {
    return failed(error);
  } finally {
    busy = false;
  }
  const access = () => {
    try {
      if (busy || phase !== "finished" || !receipt || !capturedGroupReceipts.has(receipt)) fail();
      busy = true;
      const originalReceipt = receipt,
        originalMembers = members;
      // A receipt remains historical: later native state can differ, but its
      // original member captures, dimensions and context must remain alive.
      guard();
      // Captured forwarding intrinsics can invoke caller code. A swallowed
      // nested failure or dispose must invalidate this first access as well.
      if (
        phase !== "finished" ||
        receipt !== originalReceipt ||
        !capturedGroupReceipts.has(originalReceipt) ||
        !members ||
        members !== originalMembers ||
        members.length !== memberCount
      )
        fail();
      if (!(context instanceof owner.Context)) fail();
      const canvas = Reflect.apply(owner.contextCanvas, context, []) as HTMLCanvasElement;
      if (canvas.ownerDocument !== owner.document) fail();
      const size = owner.imageSize(canvas);
      for (const member of members) identity(member.paint, member.capture);
      visit(2);
      if (
        size[0] !== width ||
        size[1] !== height ||
        phase !== "finished" ||
        receipt !== originalReceipt ||
        !capturedGroupReceipts.has(originalReceipt) ||
        members !== originalMembers
      )
        fail();
    } catch (error) {
      return failed(error);
    } finally {
      busy = false;
    }
  };
  const replay = (member: Capture, target: CanvasRenderingContext2D) => {
    visit();
    guard(members![members!.length - 1].capture);
    Reflect.apply(owner.backdrop.save, target, []);
    try {
      const state = member.state;
      for (const clip of state.clips) {
        visit();
        copyTransform(target, clip.matrix, clip.nativeTransform);
        Reflect.apply(owner.backdrop.clip, target, [clip.path, clip.rule]);
      }
      for (const [key, value] of Object.entries(state.properties)) {
        visit();
        const descriptor = owner.backdrop.properties.get(key);
        if (!descriptor?.get || !descriptor.set) fail();
        Reflect.apply(descriptor.set, target, [key === "imageSmoothingEnabled" ? !!value : value]);
        let actual = Reflect.apply(descriptor.get, target, []);
        if (
          (key === "letterSpacing" || key === "wordSpacing") &&
          value === "0px" &&
          actual === ""
        ) {
          visit(3);
          Reflect.apply(descriptor.set, target, ["1px"]);
          if (Reflect.apply(descriptor.get, target, []) !== "1px") fail();
          Reflect.apply(descriptor.set, target, [value]);
          actual = Reflect.apply(descriptor.get, target, []);
        }
        if ((typeof actual === "boolean" ? Number(actual) : actual) !== value) fail();
      }
      visit(state.dash.length + 7);
      Reflect.apply(owner.backdrop.setLineDash, target, [state.dash]);
      copyTransform(target, state.matrix, state.nativeTransform);
      Reflect.apply(owner.backdrop.stroke, target, member.args);
      guard(members![members!.length - 1].capture);
    } finally {
      Reflect.apply(owner.backdrop.restore, target, []);
    }
  };
  return Object.freeze({
    append(paint: PageCapturedPaint) {
      try {
        if (busy || phase !== "open" || !members || members.length >= memberCount) fail();
        busy = true;
        guard();
        const capture = captures.get(paint);
        if (!capture || paint.id !== memberIds![members.length]) fail();
        identity(paint, capture);
        supported(capture);
        members.push({ paint, capture });
        guard(capture);
      } catch (error) {
        return failed(error);
      } finally {
        busy = false;
      }
    },
    finish(): CapturedGroupReceipt {
      try {
        if (busy || phase !== "open" || !members || members.length !== memberCount) fail();
        busy = true;
        guard(members[members.length - 1].capture);
        scratch = surface(owner, width, height);
        guard(members[members.length - 1].capture);
        for (const [start, length, before] of ranges!) {
          visit(length);
          Reflect.apply(owner.putFrame, scratch, [
            before!,
            start % width,
            Math.floor(start / width),
          ]);
          guard(members[members.length - 1].capture);
        }
        for (const member of members) replay(member.capture, scratch);
        for (const row of ranges!) {
          const [start, length] = row;
          const expected = read(scratch, start, length),
            actual = read(context, start, length);
          visit(length * 4);
          for (let i = 0; i < expected.data.length; i++)
            if (expected.data[i] !== actual.data[i]) fail();
          // Replace this span's B with its checked replay reference in-place.
          // Remaining B plus retained reference still occupy only 4A bytes;
          // the two current readbacks coexist within the reserved 16A workspace.
          row[2] = finalReference ? expected : undefined;
        }
        guard(members[members.length - 1].capture);
        release(scratch);
        scratch = undefined;
        // Opt-in retains only the checked replay spans, never the initial B.
        if (!finalReference) retained -= area * 4;
        phase = "finished";
        receipt = Object.freeze({
          get rgbaEqual() {
            access();
            return true as const;
          },
          get observedPixels() {
            access();
            return area;
          },
          get memberCount() {
            access();
            return memberCount;
          },
          get outsideRegion() {
            access();
            return "unknown" as const;
          },
        });
        capturedGroupReceipts.set(receipt, { check: access });
        return receipt;
      } catch (error) {
        return failed(error);
      } finally {
        busy = false;
      }
    },
    verifyFinal(): void {
      try {
        if (
          busy ||
          phase !== "finished" ||
          !finalReference ||
          finalVerified ||
          !receipt ||
          !capturedGroupReceipts.has(receipt) ||
          !members ||
          !ranges
        )
          fail();
        busy = true;
        const originalReceipt = receipt,
          originalMembers = members,
          originalRanges = ranges;
        const stable = () => {
          if (
            phase !== "finished" ||
            receipt !== originalReceipt ||
            !capturedGroupReceipts.has(originalReceipt) ||
            members !== originalMembers ||
            ranges !== originalRanges
          )
            fail();
          // Only historical ownership/lifetime is relevant after t*. Current
          // stroke state, CTM and clip may legitimately have changed.
          guard();
          if (
            phase !== "finished" ||
            receipt !== originalReceipt ||
            !capturedGroupReceipts.has(originalReceipt) ||
            members !== originalMembers ||
            ranges !== originalRanges
          )
            fail();
          if (!(context instanceof owner.Context)) fail();
          const canvas = Reflect.apply(owner.contextCanvas, context, []) as HTMLCanvasElement;
          if (canvas.ownerDocument !== owner.document) fail();
          const size = owner.imageSize(canvas);
          for (const member of originalMembers) identity(member.paint, member.capture);
          visit(2);
          if (
            size[0] !== width ||
            size[1] !== height ||
            phase !== "finished" ||
            receipt !== originalReceipt ||
            !capturedGroupReceipts.has(originalReceipt) ||
            members !== originalMembers ||
            ranges !== originalRanges
          )
            fail();
        };
        stable();
        for (const [start, length, expected] of originalRanges) {
          stable();
          if (!expected) fail();
          if (length * 4 > readLimit - reads) throw new Error(LIMIT);
          reads += length * 4;
          const actual = Reflect.apply(owner.readFrame, context, [
            start % width,
            Math.floor(start / width),
            length,
            1,
          ]) as ImageData;
          stable();
          if (
            actual.width !== length ||
            actual.height !== 1 ||
            actual.colorSpace !== "srgb" ||
            actual.data.BYTES_PER_ELEMENT !== 1 ||
            actual.data.length !== length * 4
          )
            fail();
          visit(length * 4);
          for (let i = 0; i < actual.data.length; i++)
            if (actual.data[i] !== expected.data[i]) fail();
          stable();
        }
        stable();
        for (const row of originalRanges) {
          visit();
          row[2] = undefined;
        }
        retained -= area * 4;
        stable();
        finalVerified = true;
      } catch (error) {
        return failed(error);
      } finally {
        busy = false;
      }
    },
    stats() {
      return Object.freeze({
        readBytes: reads,
        peakBytes: requiredPeak,
        retainedBytes: retained,
        visits,
      });
    },
    dispose() {
      if (phase === "disposed") return;
      phase = "disposed";
      cleanup();
    },
  });
}

/** Final native omission witnesses only. Completeness of source calls, font
 * resources and reader policy remain the adapter's responsibility. A matching
 * witness never establishes zero contribution outside the named pixels. */
export function beginCapturedGroupWitnessObservation(input: {
  owner?: PageSupportOwner;
  context: CanvasRenderingContext2D;
  paintIds: readonly number[];
  groups: readonly {
    groupId: number;
    paintIds: readonly number[];
    witnessPixels: readonly number[];
  }[];
  limits: { readBytes: number; peakBytes: number; visits: number };
  strategy?: "independent" | "same-pass-batched";
  accounting?: {
    consumeReadBytes(bytes: number): void;
    consumeVisits(count: number): void;
    selectReadAllowance?(): number;
  };
  finishPeakLimit?: number;
  finishPeakAccounting?: {
    retainBytes(bytes: number): void;
    releaseBytes(bytes: number): void;
    selectPeakLimit?(): number;
  };
}) {
  const errorCode = "PDF_CAPTURED_GROUP_WITNESS_NOT_VERIFIED";
  // Capture comparison intrinsics before any readback can forward. A later
  // global constructor replacement must not substitute fabricated pixel words.
  const WordArray = Uint32Array,
    wordBytes = WordArray.BYTES_PER_ELEMENT,
    isView = ArrayBuffer.isView,
    applySlot = Reflect.apply,
    safeInteger = Number.isSafeInteger;
  // Own .buffer/.byteOffset properties must never redirect packed comparison.
  const typedArrayPrototype = Object.getPrototypeOf(Uint8ClampedArray.prototype);
  const slotGetter = (key: string) =>
    Object.getOwnPropertyDescriptor(typedArrayPrototype, key)!.get!;
  const bufferSlot = slotGetter("buffer"),
    offsetSlot = slotGetter("byteOffset"),
    byteLengthSlot = slotGetter("byteLength"),
    lengthSlot = slotGetter("length"),
    bufferLengthSlot = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "byteLength")!.get!;
  function refuse(): never {
    throw new Error(errorCode);
  }
  const data = <T>(object: unknown, key: string, optional = false): T => {
    if (!object || typeof object !== "object") refuse();
    const d = Object.getOwnPropertyDescriptor(object, key);
    if (!d && optional) return undefined as T;
    if (!d || !Object.hasOwn(d, "value")) refuse();
    return d.value as T;
  };
  const integer = (value: number, minimum = 0, maximum = Number.MAX_SAFE_INTEGER) => {
    if (!Number.isSafeInteger(value) || value < minimum || value > maximum) refuse();
    return value;
  };
  const { token: ownerToken, value: owner } = resolveOwner(
    data<PageSupportOwner | undefined>(input, "owner", true),
  );
  const requestedStrategy = data<unknown>(input, "strategy", true);
  const strategy = requestedStrategy === undefined ? "independent" : requestedStrategy;
  if (strategy !== "independent" && strategy !== "same-pass-batched") refuse();
  const accountingOption = Object.getOwnPropertyDescriptor(input, "accounting");
  if (
    (!accountingOption && "accounting" in input) ||
    (accountingOption && !("value" in accountingOption))
  )
    refuse();
  const sharedAccounting = accountingOption?.value as object | undefined;
  let sharedReceiver: object | undefined;
  let sharedRead: ((bytes: number) => void) | undefined;
  let sharedVisit: ((count: number) => void) | undefined;
  let selectReadAllowance: (() => number) | undefined;
  if (sharedAccounting !== undefined) {
    if (!sharedAccounting || typeof sharedAccounting !== "object") refuse();
    sharedRead = data<(bytes: number) => void>(sharedAccounting, "consumeReadBytes");
    sharedVisit = data<(count: number) => void>(sharedAccounting, "consumeVisits");
    if (typeof sharedRead !== "function" || typeof sharedVisit !== "function") refuse();
    const selection = Object.getOwnPropertyDescriptor(sharedAccounting, "selectReadAllowance");
    if (!selection && "selectReadAllowance" in sharedAccounting) refuse();
    if (selection) {
      if (!("value" in selection) || typeof selection.value !== "function") refuse();
      selectReadAllowance = selection.value;
    }
    sharedReceiver = sharedAccounting;
  }
  let sharedFailed = false,
    sharing = false;
  let sharedState = () => {
    if (sharedFailed) refuse();
  };
  const consumeShared = (callback: ((amount: number) => void) | undefined, amount: number) => {
    sharedState();
    if (!callback) return;
    if (sharing) {
      sharedFailed = true;
      refuse();
    }
    sharing = true;
    try {
      Reflect.apply(callback, sharedReceiver, [amount]);
    } catch (error) {
      sharedFailed = true;
      throw error;
    } finally {
      sharing = false;
    }
  };
  const context = data<CanvasRenderingContext2D>(input, "context");
  if (!(context instanceof owner.Context)) refuse();
  const canvas = Reflect.apply(owner.contextCanvas, context, []) as HTMLCanvasElement;
  if (canvas.ownerDocument !== owner.document) refuse();
  const [width, height] = owner.imageSize(canvas);
  dimensions(width, height);
  const pixels = width * height;
  const limits = data<object>(input, "limits");
  const readLimit = integer(data<number>(limits, "readBytes"), 0, 512 * 2 ** 20);
  let effectiveReadLimit = readLimit;
  const peakLimit = integer(data<number>(limits, "peakBytes"), 0, 128 * 2 ** 20);
  const visitLimit = integer(data<number>(limits, "visits"), 0, 8_000_000);
  const requestedFinishPeak = data<number | undefined>(input, "finishPeakLimit", true);
  const finishCeiling =
    requestedFinishPeak === undefined
      ? peakLimit
      : integer(requestedFinishPeak, peakLimit, 128 * 2 ** 20);
  const finishExtra = finishCeiling - peakLimit;
  const peakAccounting = data<object | undefined>(input, "finishPeakAccounting", true);
  let peakReceiver: object | undefined;
  let finishRetain: ((bytes: number) => void) | undefined;
  let finishRelease: ((bytes: number) => void) | undefined;
  let selectFinishPeak: (() => number) | undefined;
  if (peakAccounting !== undefined) {
    if (!peakAccounting || typeof peakAccounting !== "object") refuse();
    finishRetain = data<(bytes: number) => void>(peakAccounting, "retainBytes");
    finishRelease = data<(bytes: number) => void>(peakAccounting, "releaseBytes");
    if (typeof finishRetain !== "function" || typeof finishRelease !== "function") refuse();
    const selection = Object.getOwnPropertyDescriptor(peakAccounting, "selectPeakLimit");
    if (!selection && "selectPeakLimit" in peakAccounting) refuse();
    if (selection) {
      if (!("value" in selection) || typeof selection.value !== "function") refuse();
      selectFinishPeak = selection.value;
    }
    peakReceiver = peakAccounting;
  }
  if (finishExtra && (!finishRetain || !finishRelease)) refuse();
  let finishHeld = 0,
    effectivePeakLimit = peakLimit;
  const releaseFinishLease = () => {
    if (!finishHeld) return;
    const amount = finishHeld;
    finishHeld = 0; // consume the obligation before external release/reentry
    effectivePeakLimit = peakLimit;
    Reflect.apply(finishRelease!, peakReceiver, [amount]);
  };

  const rawIds = data<readonly number[]>(input, "paintIds"),
    rawGroups = data<readonly unknown[]>(input, "groups");
  const length = (value: unknown, max: number) => {
    if (!Array.isArray(value)) refuse();
    return integer(data<number>(value, "length"), 1, max);
  };
  const n = length(rawIds, 100_000),
    g = length(rawGroups, 100_000);
  // Logical owned envelopes, not an assertion about JS heap/GC layout. The
  // 20P workspace includes borrowed actual, scratch, B, F and control readback.
  // The fixed 4096 envelope also reserves two bounded, non-copying Uint32
  // view descriptors (128 logical bytes each); they own no pixel storage.
  let metadata = 4096 + n * 256 + g * 256;
  const checkPeak = () => {
    if (!Number.isSafeInteger(metadata) || 20 * pixels + metadata > peakLimit)
      throw new Error(LIMIT);
  };
  checkPeak();
  if (12 * pixels + 4 * g > readLimit || n + g + pixels > visitLimit) throw new Error(LIMIT);
  let visits = 0,
    reads = 0,
    retained = 0;
  const visit = (amount = 1) => {
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > visitLimit - visits)
      throw new Error(LIMIT);
    consumeShared(sharedVisit, amount);
    visits += amount;
    sharedState();
  };
  const chargeWitnessRead = (amount: number) => {
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > effectiveReadLimit - reads)
      throw new Error(LIMIT);
    consumeShared(sharedRead, amount);
    reads += amount;
    sharedState();
  };
  const addMetadata = (bytes: number) => {
    metadata += bytes;
    checkPeak();
  };
  // The 256N association envelope includes each borrowed active-stamp pointer.
  const widthAttribute = Reflect.apply(owner.nativeAttribute, canvas, ["width"]) as string | null;
  const heightAttribute = Reflect.apply(owner.nativeAttribute, canvas, ["height"]) as string | null;
  for (const value of [widthAttribute, heightAttribute]) {
    if (value !== null && typeof value !== "string") refuse();
    const length = value === null ? 0 : value.length;
    addMetadata(length * 2);
    visit(length);
  }
  const attributeSentinel = () => {
    for (const [key, expected] of [
      ["width", widthAttribute],
      ["height", heightAttribute],
    ] as const) {
      const actual = Reflect.apply(owner.nativeAttribute, canvas, [key]) as string | null;
      if (actual === null || expected === null) {
        visit();
        if (actual !== expected) refuse();
      } else {
        if (typeof actual !== "string" || actual.length !== expected.length) refuse();
        visit(expected.length);
        if (actual !== expected) refuse();
      }
    }
  };
  const ids: number[] = [];
  let prior = -1;
  for (let i = 0; i < n; i++) {
    visit();
    const id = integer(data<number>(rawIds, String(i)));
    if (id <= prior) refuse();
    ids.push(id);
    prior = id;
  }
  type Group = {
    id: number;
    members: number[];
    witnesses: number[];
    box: [number, number, number, number];
  };
  let groups: Group[] | undefined = [];
  let requiredRead = 12 * pixels;
  for (let i = 0; i < g; i++) {
    visit();
    const raw = data<object>(rawGroups, String(i));
    const id = integer(data<number>(raw, "groupId"));
    for (const previous of groups) {
      visit();
      if (previous.id === id) refuse();
    }
    const membersInput = data<readonly number[]>(raw, "paintIds"),
      witnessesInput = data<readonly number[]>(raw, "witnessPixels");
    const memberCount = length(membersInput, n),
      witnessCount = length(witnessesInput, pixels);
    addMetadata(128 + memberCount * 16 + witnessCount * 16);
    const members: number[] = [],
      witnesses: number[] = [];
    prior = -1;
    for (let j = 0; j < memberCount; j++) {
      visit();
      const member = integer(data<number>(membersInput, String(j)));
      if (member <= prior) refuse();
      let found = false;
      for (const known of ids) {
        visit();
        if (known === member) {
          found = true;
          break;
        }
      }
      if (!found) refuse();
      members.push(member);
      prior = member;
    }
    let left = width,
      top = height,
      right = -1,
      bottom = -1;
    prior = -1;
    for (let j = 0; j < witnessCount; j++) {
      visit();
      const pixel = integer(data<number>(witnessesInput, String(j)), 0, pixels - 1);
      if (pixel <= prior) refuse();
      witnesses.push(pixel);
      prior = pixel;
      const x = pixel % width,
        y = Math.floor(pixel / width);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    const box: [number, number, number, number] = [left, top, right - left + 1, bottom - top + 1];
    requiredRead += 4 * box[2] * box[3];
    if (!Number.isSafeInteger(requiredRead) || requiredRead > readLimit) throw new Error(LIMIT);
    groups.push({ id, members, witnesses, box });
  }
  let peakBytes = 20 * pixels + metadata;
  let alphaReceipt: ClippedTextSupportObservation | undefined;
  let supportRetained = 0,
    plannerBytes = 0;
  const accountPeak = (liveBytes: number) => {
    if (!Number.isSafeInteger(liveBytes) || liveBytes < 0 || liveBytes > effectivePeakLimit)
      throw new Error(LIMIT);
    peakBytes = Math.max(peakBytes, liveBytes);
  };
  // Container headers already include their cleanup-reference slot. The base
  // fixed envelope owns the small registry header; no independent pool is added.
  let plannerReferences: ({ clear(): void } | unknown[])[] | undefined;
  const trackPlanner = <T extends { clear(): void } | unknown[]>(value: T): T => {
    if (!finishExtra) return value;
    if (!plannerReferences) {
      visit();
      plannerReferences = [];
    }
    visit(2); // registry insertion and prepaid mandatory cleanup
    plannerReferences.push(value);
    return value;
  };
  const dropPlanner = () => {
    if (plannerReferences) {
      for (const value of plannerReferences) {
        if (Array.isArray(value)) value.length = 0;
        else value.clear();
      }
      plannerReferences.length = 0;
      plannerReferences = undefined;
    }
    plannerBytes = 0;
  };
  type Member = { paint: PageCapturedPaint; capture: Capture };
  let members: Member[] | undefined = [];
  const sourceClosures = new Map<() => boolean, Capture["closedGuard"]>();
  let sourceClosingCost = 0;
  let before: ImageData | undefined,
    final: ImageData | undefined,
    scratch: CanvasRenderingContext2D | undefined;
  let phase: "open" | "finished" | "failed" | "disposed" = "open",
    busy = false;
  sharedState = () => {
    if (sharedFailed || phase === "failed" || phase === "disposed") refuse();
  };
  retained = metadata;
  const cleanup = () => {
    alphaReceipt?.dispose();
    alphaReceipt = undefined;
    supportRetained = 0;
    dropPlanner();
    sourceClosures.clear();
    sourceClosingCost = 0;
    before = undefined;
    final = undefined;
    members = undefined;
    groups = undefined;
    try {
      if (scratch) release(scratch);
    } finally {
      scratch = undefined;
      retained = 0;
      releaseFinishLease();
    }
  };
  const failed = (error: unknown): never => {
    phase = "failed";
    cleanup();
    throw error;
  };
  const identity = (member: Member) => {
    visit();
    const c = member.capture;
    if (
      captures.get(member.paint) !== c ||
      c.owner !== ownerToken ||
      c.nativeContext !== context ||
      c.width !== width ||
      c.height !== height ||
      !c.live()
    )
      refuse();
  };
  const pureIdentity = (member: Member) => {
    visit();
    const c = member.capture;
    if (
      captures.get(member.paint) !== c ||
      c.owner !== ownerToken ||
      c.nativeContext !== context ||
      c.width !== width ||
      c.height !== height ||
      !c.active()
    )
      refuse();
  };
  const phaseCheck = () => {
    visit();
    if ((phase !== "open" && phase !== "finished") || !members || !groups) refuse();
  };
  const light = (member: Member) => {
    // One bounded current-member check; no scan of the other captures.
    visit();
    const c = member.capture;
    if (
      (phase !== "open" && phase !== "finished") ||
      !members ||
      !groups ||
      captures.get(member.paint) !== c ||
      c.owner !== ownerToken ||
      c.nativeContext !== context ||
      c.width !== width ||
      c.height !== height ||
      !c.live()
    )
      refuse();
    // The native-live check may forward; finish with pure revocation checks.
    if (
      (phase !== "open" && phase !== "finished") ||
      !members ||
      !groups ||
      captures.get(member.paint) !== c ||
      c.owner !== ownerToken ||
      c.nativeContext !== context ||
      !c.active()
    )
      refuse();
  };
  const guard = (currentMember?: Member, deep = true) => {
    const current = currentMember?.capture;
    visit();
    if ((phase !== "open" && phase !== "finished") || !members || !groups) refuse();
    if (
      !(context instanceof owner.Context) ||
      Reflect.apply(owner.contextCanvas, context, []) !== canvas ||
      canvas.ownerDocument !== owner.document
    )
      refuse();
    let size = owner.imageSize(canvas);
    if (size[0] !== width || size[1] !== height) refuse();
    const attrs = Reflect.apply(
      owner.contextAttributes,
      context,
      [],
    ) as CanvasRenderingContext2DSettings & { colorType?: string };
    if (
      !attrs ||
      attrs.colorSpace !== "srgb" ||
      (attrs.colorType !== undefined && attrs.colorType !== "unorm8")
    )
      refuse();
    // Forwarding intrinsics can dispose/reenter or invalidate a lease.
    if ((phase !== "open" && phase !== "finished") || !members || !groups) refuse();
    if (deep) for (const member of members) identity(member);
    else if (currentMember) identity(currentMember);
    size = owner.imageSize(canvas);
    if (size[0] !== width || size[1] !== height) refuse();
    if (current) {
      const matrix = Reflect.apply(owner.backdrop.getTransform, context, []) as DOMMatrix;
      const values = [matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f];
      for (let i = 0; i < 6; i++) {
        visit();
        if (values[i] !== current.state.matrix[i]) refuse();
      }
      const dash = Reflect.apply(owner.backdrop.getLineDash, context, []) as number[];
      visit(dash.length + 1);
      if (
        dash.length !== current.state.dash.length ||
        dash.some((v, i) => v !== current.state.dash[i])
      )
        refuse();
      for (const [key, value] of Object.entries(current.state.properties)) {
        visit();
        const descriptor = owner.backdrop.properties.get(key);
        if (!descriptor?.get) refuse();
        const actual = Reflect.apply(descriptor.get, context, []);
        if ((typeof actual === "boolean" ? Number(actual) : actual) !== value) refuse();
      }
      if (phase !== "open" || !members || !groups) refuse();
      if (deep) for (const member of members) identity(member);
      else if (currentMember) identity(currentMember);
      size = owner.imageSize(canvas);
      if (size[0] !== width || size[1] !== height) refuse();
    }
    // Last native size getters can mutate actual dimensions or another lease.
    // Trusted attribute reads close the former; only pure checks follow them.
    attributeSentinel();
    phaseCheck();
    for (const member of members!) pureIdentity(member);
    // Before append, this current member is not yet in the manifest prefix.
    if (currentMember) pureIdentity(currentMember);
    phaseCheck();
  };
  const closeSharedSources = () => {
    if (!sharedRead && !sharedVisit && !finishRetain && !finishRelease) return;
    visit(32 + sourceClosingCost + (widthAttribute?.length ?? 0) + (heightAttribute?.length ?? 0));
    const size = owner.imageSize(canvas);
    if (size[0] !== width || size[1] !== height) refuse();
    for (const closure of sourceClosures.values()) closure.check();
    const currentWidth = Reflect.apply(owner.nativeAttribute, canvas, ["width"]);
    const currentHeight = Reflect.apply(owner.nativeAttribute, canvas, ["height"]);
    if (currentWidth !== widthAttribute || currentHeight !== heightAttribute) refuse();
    // No accounting/native calls follow this descriptor-only closing pass.
    for (const closure of sourceClosures.values()) closure.descriptors();
    sharedState();
  };
  const read = (target: CanvasRenderingContext2D, box: readonly number[], deferOpacity = false) => {
    guard();
    const bytes = box[2] * box[3] * 4;
    chargeWitnessRead(bytes);
    if (sharedRead) {
      guard();
      closeSharedSources();
    }
    const result = Reflect.apply(owner.readFrame, target, box) as ImageData;
    guard();
    if (
      result.width !== box[2] ||
      result.height !== box[3] ||
      result.colorSpace !== "srgb" ||
      result.data.BYTES_PER_ELEMENT !== 1 ||
      result.data.length !== bytes
    )
      refuse();
    if (!deferOpacity) {
      visit(bytes / 4);
      for (let i = 3; i < bytes; i += 4) if (result.data[i] !== 255) refuse();
    }
    return result;
  };
  const fullBox = [0, 0, width, height] as const;
  const replay = (member: Member) => {
    const capture = member.capture;
    light(member);
    const target = scratch!;
    const apply = (method: (...args: never[]) => unknown, args: readonly unknown[]) => {
      // The next apply's precheck covers this return boundary. Between them
      // only private primitive comparisons/accounting run; terminal native
      // calls retain the explicit block/paint/restore checks below.
      light(member);
      return Reflect.apply(method, target, args);
    };
    let bodyFailed = false,
      bodyError: unknown;
    apply(owner.backdrop.save, []);
    try {
      for (const clip of capture.state.clips) {
        visit();
        copyTransform(target, clip.matrix, clip.nativeTransform);
        apply(owner.backdrop.clip, [clip.path, clip.rule]);
        light(member);
      }
      for (const [key, value] of Object.entries(capture.state.properties)) {
        visit();
        const d = owner.backdrop.properties.get(key);
        if (!d?.get || !d.set) refuse();
        apply(d.set, [key === "imageSmoothingEnabled" ? !!value : value]);
        let actual = apply(d.get, []);
        if (
          (key === "letterSpacing" || key === "wordSpacing") &&
          value === "0px" &&
          actual === ""
        ) {
          visit(3);
          apply(d.set, ["1px"]);
          if (apply(d.get, []) !== "1px") refuse();
          apply(d.set, [value]);
          actual = apply(d.get, []);
        }
        if ((typeof actual === "boolean" ? Number(actual) : actual) !== value) refuse();
      }
      visit(capture.state.dash.length + capture.args.length + 7);
      apply(owner.backdrop.setLineDash, [capture.state.dash]);
      copyTransform(target, capture.state.matrix, capture.state.nativeTransform);
      const method = owner.witnessMethods.get(capture.method);
      if (!method) refuse();
      apply(method, capture.args);
      light(member);
    } catch (error) {
      bodyFailed = true;
      bodyError = error;
    }
    try {
      apply(owner.backdrop.restore, []);
    } catch (error) {
      // Attempt guarded restoration while preserving the original error.
      if (!bodyFailed) throw error;
    }
    if (bodyFailed) throw bodyError;
    light(member);
  };
  const reset = () => {
    guard();
    if (scratch) release(scratch);
    scratch = undefined;
    scratch = surface(owner, width, height);
    guard();
    Reflect.apply(owner.putFrame, scratch, [before!, 0, 0]);
    guard();
  };
  const access = () => {
    try {
      if (busy || phase !== "finished") refuse();
      busy = true;
      guard();
      closeSharedSources();
      if (phase !== "finished") refuse();
    } catch (error) {
      return failed(error);
    } finally {
      busy = false;
    }
  };
  try {
    busy = true;
    guard();
    before = read(context, fullBox);
    retained += 4 * pixels;
    guard();
  } catch (error) {
    return failed(error);
  } finally {
    busy = false;
  }
  return Object.freeze({
    append(paint: PageCapturedPaint) {
      try {
        if (busy || phase !== "open" || !members || members.length >= n) refuse();
        busy = true;
        const capture = captures.get(paint);
        if (!capture || paint.id !== ids[members.length]) refuse();
        const member = { paint, capture };
        // Only these two append guards defer historical descriptor rechecks;
        // finish's first deep guard still precedes every final read/replay.
        guard(member, false);
        members.push(member);
        if (
          (sharedRead || sharedVisit || finishRetain || finishRelease) &&
          !sourceClosures.has(capture.active)
        ) {
          sourceClosures.set(capture.active, capture.closedGuard);
          sourceClosingCost += capture.closedGuard.visits;
        }
        guard(member, false);
      } catch (error) {
        return failed(error);
      } finally {
        busy = false;
      }
    },
    finish() {
      try {
        if (busy || phase !== "open" || !members || members.length !== n || !groups) refuse();
        busy = true;
        guard();
        if (selectReadAllowance) {
          visit(4); // selector dispatch, validation, minimum and ceiling addition
          if (sharing) {
            sharedFailed = true;
            refuse();
          }
          sharing = true;
          let allowance: number;
          try {
            allowance = Reflect.apply(selectReadAllowance, sharedReceiver, []);
          } catch (error) {
            sharedFailed = true;
            throw error;
          } finally {
            sharing = false;
          }
          sharedState();
          if (phase !== "open" || !busy || !members || members.length !== n || !groups) refuse();
          if (!safeInteger(allowance) || allowance < 0) refuse();
          const localRemaining = readLimit - reads;
          effectiveReadLimit = reads + (allowance < localRemaining ? allowance : localRemaining);
          guard();
          closeSharedSources();
        }
        final = read(context, fullBox, true);
        retained += 4 * pixels;
        reset();
        for (const member of members) replay(member);
        let control: ImageData | undefined = read(scratch!, fullBox, true);
        {
          const packedRange = (image: ImageData) => {
            const bytes = image.data;
            if (!isView(bytes)) refuse();
            // Read each internal slot once; validation and construction use
            // these same snapshots without invoking shadowed own getters.
            const buffer = applySlot(bufferSlot, bytes, []) as ArrayBuffer,
              offset = applySlot(offsetSlot, bytes, []) as number,
              byteLength = applySlot(byteLengthSlot, bytes, []) as number,
              length = applySlot(lengthSlot, bytes, []) as number;
            let bufferLength: number;
            try {
              bufferLength = applySlot(bufferLengthSlot, buffer, []) as number;
            } catch {
              return refuse();
            }
            if (
              length !== pixels * 4 ||
              byteLength !== length ||
              !safeInteger(offset) ||
              offset < 0 ||
              offset % 4 !== 0 ||
              wordBytes !== 4 ||
              !safeInteger(bufferLength) ||
              offset > bufferLength - byteLength
            )
              refuse();
            return { buffer, offset, bytes };
          };
          const controlRange = packedRange(control),
            finalRange = packedRange(final);
          // Precharge both descriptor allocations and every exact pixel-word
          // comparison/opacity pixel visit before either view or the scan.
          visit(2);
          visit(pixels);
          const controlWords = new WordArray(controlRange.buffer, controlRange.offset, pixels),
            finalWords = new WordArray(finalRange.buffer, finalRange.offset, pixels);
          // Equality of all four bytes is endian-independent; bounded views
          // exclude any backing-buffer prefix/suffix outside the image data.
          // Inspect the original RGBA alpha positions, independent of native
          // word byte order. Equal nonopaque frames must still be refused.
          for (let i = 0; i < pixels; i++) {
            const alpha = i * 4 + 3;
            if (
              controlWords[i] !== finalWords[i] ||
              controlRange.bytes[alpha] !== 255 ||
              finalRange.bytes[alpha] !== 255
            )
              refuse();
          }
        }
        control = undefined;
        let selectedFinishPeak = finishCeiling;
        if (selectFinishPeak) {
          if (scratch) release(scratch);
          scratch = undefined;
          selectedFinishPeak = Reflect.apply(selectFinishPeak, peakReceiver, []);
          sharedState();
          if (phase !== "open" || !busy || !members || !groups) refuse();
          integer(selectedFinishPeak, peakLimit, finishCeiling);
          guard();
          closeSharedSources();
        }
        const selectedFinishExtra = selectedFinishPeak - peakLimit;
        if (selectedFinishExtra) {
          if (scratch) release(scratch);
          scratch = undefined;
          Reflect.apply(finishRetain!, peakReceiver, [selectedFinishExtra]);
          // Retain may have disposed/reentered and run cleanup before returning.
          // Record its successful obligation first so a second cleanup returns it.
          finishHeld = selectedFinishExtra;
          sharedState();
          if (phase !== "open" || !busy || !members || !groups) refuse();
          effectivePeakLimit = selectedFinishPeak;
          guard();
          closeSharedSources();
        }
        type Batch = {
          indices: number[];
          omitted: Set<number>;
          occupied: Set<number>;
          reusable: boolean;
        };
        let batches: Batch[] | undefined;
        if (strategy === "same-pass-batched") {
          // Unknown/nonlocal compositing keeps the complete independent path.
          // This is a performance admission condition, never an error fallback.
          let local = true;
          for (const member of members) {
            visit();
            const state = member.capture.state.properties;
            if (
              member.capture.method === "clearRect" ||
              state.globalCompositeOperation !== "source-over" ||
              (state.filter !== undefined && state.filter !== "none") ||
              state.shadowBlur !== 0 ||
              state.shadowOffsetX !== 0 ||
              state.shadowOffsetY !== 0 ||
              (state.shadowColor !== "rgba(0, 0, 0, 0)" && state.shadowColor !== "#00000000")
            )
              local = false;
          }
          if (local) {
            if (scratch) release(scratch);
            scratch = undefined;
            let roiBytes = 0,
              maxRoi = 0;
            for (const group of groups) {
              visit();
              const size = group.box[2] * group.box[3] * 4;
              roiBytes += size;
              maxRoi = Math.max(maxRoi, size);
            }
            if (!Number.isSafeInteger(roiBytes)) refuse();
            const planReserve = (bytes: number) => {
              if (!Number.isSafeInteger(bytes) || bytes < 0) refuse();
              accountPeak(16 * pixels + maxRoi + metadata + supportRetained + plannerBytes + bytes);
              plannerBytes += bytes;
            };
            visit();
            planReserve(128);
            const wanted = trackPlanner(new Set<number>());
            for (const group of groups) {
              visit();
              for (const id of group.members) {
                visit();
                if (!wanted.has(id)) {
                  visit();
                  planReserve(32);
                  wanted.add(id);
                }
              }
            }
            visit();
            planReserve(64);
            const alphaTokens = trackPlanner([] as PageCapturedPaint[]);
            let textOnly = true;
            for (const member of members) {
              visit();
              if (wanted.has(member.paint.id)) {
                if (member.capture.method !== "fillText" && member.capture.method !== "strokeText")
                  textOnly = false;
                visit();
                planReserve(8);
                alphaTokens.push(member.paint);
              }
            }
            if (textOnly) {
              const alphaReadLimit = effectiveReadLimit - reads - roiBytes;
              const alphaPeakLimit = effectivePeakLimit - 12 * pixels - metadata - plannerBytes;
              if (
                !Number.isSafeInteger(alphaReadLimit) ||
                alphaReadLimit < 0 ||
                !Number.isSafeInteger(alphaPeakLimit) ||
                alphaPeakLimit < 0
              )
                throw new Error(LIMIT);
              guard();
              alphaReceipt = observeClippedTextSupport({
                owner: ownerToken,
                width,
                height,
                paints: alphaTokens,
                mode: "partition",
                partitionStrategy: alphaTokens.length > 128 ? "bounded-replay" : "adaptive",
                readbackRows: Math.min(16, height),
                accounting: {
                  consumeVisits(amount) {
                    if (phase !== "open" || !busy || !members || !groups) refuse();
                    visit(amount);
                  },
                  consumeReadBytes(amount) {
                    chargeWitnessRead(amount);
                  },
                },
                limits: { readBytes: alphaReadLimit, peakBytes: alphaPeakLimit },
              });
              const alphaStats = alphaReceipt.stats;
              if (alphaStats.readBytes > alphaReadLimit || alphaStats.peakBytes > alphaPeakLimit)
                throw new Error(LIMIT);
              accountPeak(12 * pixels + metadata + plannerBytes + alphaStats.peakBytes);
              supportRetained = alphaStats.retainedBytes;
              retained += supportRetained;
              guard();
              const receipt = clippedTextReceipts.get(alphaReceipt);
              if (
                !receipt ||
                receipt.channel !== "clipped-nonzero" ||
                receipt.owner !== ownerToken ||
                receipt.width !== width ||
                receipt.height !== height
              )
                refuse();
              receipt.check();
              visit();
              planReserve(64);
              const supportById = trackPlanner(new Map<number, readonly number[]>());
              const rows = alphaReceipt.paints;
              if (rows.length !== alphaTokens.length) refuse();
              for (let i = 0; i < alphaTokens.length; i++) {
                visit();
                const token = alphaTokens[i],
                  capture = captures.get(token);
                if (!capture || receipt.captures.get(token) !== capture || rows[i].id !== token.id)
                  refuse();
                visit();
                planReserve(32);
                supportById.set(token.id, rows[i].clipped);
              }
              visit();
              planReserve(128 + groups.length * 16);
              const supports = trackPlanner([] as Set<number>[]),
                eligible = trackPlanner([] as boolean[]);
              for (const group of groups) {
                visit();
                planReserve(64);
                const union = trackPlanner(new Set<number>());
                for (const id of group.members) {
                  visit();
                  const support = supportById.get(id);
                  if (!support) refuse();
                  for (const pixel of support) {
                    visit();
                    if (!union.has(pixel)) {
                      visit();
                      planReserve(32);
                      union.add(pixel);
                    }
                  }
                }
                let subset = union.size > 0;
                for (const pixel of group.witnesses) {
                  visit();
                  if (!union.has(pixel)) subset = false;
                }
                visit(2);
                supports.push(union);
                eligible.push(subset);
              }
              visit();
              planReserve(64 + groups.length * 8);
              const order = trackPlanner(
                groups.map((_, i) => {
                  visit();
                  return i;
                }),
              );
              visit();
              planReserve(64);
              batches = trackPlanner([] as Batch[]);
              for (const index of order) {
                visit();
                let current: Batch | undefined;
                if (eligible[index])
                  for (const candidate of batches) {
                    visit(); // each batch search, including isolated singletons
                    if (!candidate.reusable) continue;
                    let collision = false;
                    for (const pixel of supports[index]) {
                      visit();
                      if (candidate.occupied.has(pixel)) collision = true;
                    }
                    if (!collision) {
                      current = candidate;
                      break;
                    }
                  }
                if (!current) {
                  visit(5); // object/container construction and batch insertion
                  planReserve(280); // existing envelope plus occupied/reusable fields
                  current = {
                    indices: trackPlanner([] as number[]),
                    omitted: trackPlanner(new Set<number>()),
                    occupied: trackPlanner(new Set<number>()),
                    reusable: eligible[index],
                  };
                  batches.push(current);
                }
                visit();
                planReserve(8);
                current.indices.push(index);
                for (const id of groups[index].members) {
                  visit();
                  if (!current.omitted.has(id)) {
                    visit();
                    planReserve(32);
                    current.omitted.add(id);
                  }
                }
                for (const pixel of supports[index]) {
                  visit();
                  if (!current.occupied.has(pixel)) {
                    visit();
                    planReserve(32);
                    current.occupied.add(pixel);
                  }
                }
              }
              receipt.check();
              guard();
            }
          }
        }
        const results = new Array(g);
        const workCount = batches ? batches.length : groups.length;
        for (let workIndex = 0; workIndex < workCount; workIndex++) {
          const batch = batches?.[workIndex];
          if (batch) visit();
          reset();
          for (const member of members) {
            if (batch) {
              visit();
              if (!batch.omitted.has(member.paint.id)) replay(member);
            } else {
              let omitted = false;
              for (const id of groups[workIndex].members) {
                visit();
                if (id === member.paint.id) {
                  omitted = true;
                  break;
                }
              }
              if (!omitted) replay(member);
            }
          }
          const groupIndices = batch ? batch.indices : [workIndex];
          for (const index of groupIndices) {
            const group = groups[index];
            if (batch) {
              visit(3);
              accountPeak(
                16 * pixels +
                  metadata +
                  plannerBytes +
                  supportRetained +
                  group.box[2] * group.box[3] * 4,
              );
            }
            const omission = read(scratch!, group.box);
            let different = 0;
            for (const pixel of group.witnesses) {
              visit(5);
              const offset =
                ((Math.floor(pixel / width) - group.box[1]) * group.box[2] +
                  (pixel % width) -
                  group.box[0]) *
                4;
              let differs = false;
              for (let c = 0; c < 4; c++)
                if (final.data[pixel * 4 + c] !== omission.data[offset + c]) differs = true;
              if (differs) different++;
            }
            const id = group.id,
              count = group.witnesses.length,
              difference = different;
            results[index] = Object.freeze({
              get groupId() {
                access();
                return id;
              },
              get status() {
                access();
                return difference > 0 ? ("witnessed" as const) : ("unknown" as const);
              },
              get differentWitnessPixels() {
                access();
                return difference;
              },
              get checkedWitnessPixels() {
                access();
                return count;
              },
              get outsideWitness() {
                access();
                return "unknown" as const;
              },
            });
          }
        }
        guard();
        alphaReceipt?.dispose();
        alphaReceipt = undefined;
        retained -= supportRetained;
        supportRetained = 0;
        dropPlanner();
        if (scratch) release(scratch);
        scratch = undefined;
        before = undefined;
        final = undefined;
        retained -= 8 * pixels;
        if (retained <= peakLimit) releaseFinishLease();
        const frozen = Object.freeze(results);
        guard();
        closeSharedSources();
        phase = "finished";
        return Object.freeze({
          get fullRGBAEqual() {
            access();
            return true as const;
          },
          get groups() {
            access();
            return frozen;
          },
        });
      } catch (error) {
        return failed(error);
      } finally {
        busy = false;
      }
    },
    stats() {
      return Object.freeze({ readBytes: reads, peakBytes, retainedBytes: retained, visits });
    },
    dispose() {
      phase = "disposed";
      cleanup();
    },
  });
}
