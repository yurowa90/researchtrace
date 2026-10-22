/** Pinned axis-aligned image-call authorization. Tickets are private source
 * bindings, not parser proofs. Resource and scaled RGBA are owned snapshots;
 * caller bitmaps/canvases are never retained by a ticket. */
type Operators = { fnArray: readonly unknown[]; argsArray: readonly unknown[] };
type Viewport = { width: number; height: number; transform: ArrayLike<number> };
type Matrix = [number, number, number, number, number, number];
type Limits = { readBytes: number; peakBytes: number };
declare const authorityBrand: unique symbol;
declare const ticketBrand: unique symbol;
export type ImageSourceAuthority = { readonly [authorityBrand]: true };
export type ImageResourceTicket = { readonly [ticketBrand]: true };
type Resource = { width: number; height: number; interpolate: boolean; rgba: Uint8ClampedArray };
type ImagePlan = { id: string; width: number; height: number; matrix: Matrix };
type Surface = { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D; bytes: number };
type Authority = {
  document: Document;
  realm: Window & typeof globalThis;
  source: Operators;
  OPS: Readonly<Record<string, number>>;
  viewport: Viewport;
  snapshot: Operators;
  opsSnapshot: Readonly<Record<string, number>>;
  viewSnapshot: { width: number; height: number; transform: number[] };
  signal: AbortSignal;
  resolveImage(id: string): unknown;
  limits: Limits;
  readAccounting?: { receiver: object; consumeReadBytes: (bytes: number) => void };
  plans: Map<number, ImagePlan>;
  resources: Map<string, Resource>;
  tickets: Set<ImageResourceTicket>;
  phase: "idle" | "active" | "finished" | "failed" | "disposed";
  context?: CanvasRenderingContext2D;
  order: number;
  counts: Set<number>;
  readBytes: number;
  peakBytes: number;
  resident: number;
  metadataBytes: number;
  initialized: boolean;
  busy: boolean;
  ratio: number;
  native: {
    createElement: Document["createElement"];
    getContext: HTMLCanvasElement["getContext"];
    drawImage: CanvasRenderingContext2D["drawImage"];
    getImageData: CanvasRenderingContext2D["getImageData"];
    getTransform: CanvasRenderingContext2D["getTransform"];
    width: (this: HTMLCanvasElement, value: number) => void;
    height: (this: HTMLCanvasElement, value: number) => void;
    canvasWidth(this: HTMLCanvasElement): number;
    canvasHeight(this: HTMLCanvasElement): number;
    bitmapWidth(this: ImageBitmap): number;
    bitmapHeight(this: ImageBitmap): number;
    frameConstructor?: typeof VideoFrame;
    frameWidth?: (this: VideoFrame) => number;
    frameHeight?: (this: VideoFrame) => number;
    contextCanvas(this: CanvasRenderingContext2D): HTMLCanvasElement;
    ownerDocument(this: Node): Document | null;
    setTransform: CanvasRenderingContext2D["setTransform"];
    scale: CanvasRenderingContext2D["scale"];
    invert: DOMMatrix["invertSelf"];
    state: Record<string, (this: CanvasRenderingContext2D) => unknown>;
  };
};
type Ticket = {
  owner: Authority;
  order: number;
  id: string;
  resource: Resource;
  scaledWidth: number;
  scaledHeight: number;
  scaledRGBA: Uint8ClampedArray;
};
const authorities = new WeakMap<ImageSourceAuthority, Authority>(),
  tickets = new WeakMap<ImageResourceTicket, Ticket>();
const ERROR = "PDF_IMAGE_SOURCE_NOT_VERIFIED",
  LIMIT = "PDF_RASTER_LIMIT";
function reject(): never {
  throw new Error(ERROR);
}
function integer(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function finite(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) reject();
  return value;
}
function matrix(value: ArrayLike<number>): Matrix {
  if (!value || value.length !== 6) reject();
  const m = [
    finite(value[0]),
    finite(value[1]),
    finite(value[2]),
    finite(value[3]),
    finite(value[4]),
    finite(value[5]),
  ] as Matrix;
  if (!m[0] || !m[3] || m[1] !== 0 || m[2] !== 0) reject();
  return m;
}
function multiply(a: Matrix, b: Matrix): Matrix {
  return matrix([a[0] * b[0], 0, 0, a[3] * b[3], a[0] * b[4] + a[4], a[3] * b[5] + a[5]]);
}
function boundedCopy<T>(input: T): T {
  let count = 0,
    chars = 0;
  const copy = (v: unknown, depth: number): unknown => {
    if (++count > 1_000_000 || depth > 20) throw new Error(LIMIT);
    if (v === null || v === undefined || typeof v === "boolean") return v;
    if (typeof v === "number") return finite(v);
    if (typeof v === "string") {
      if ((chars += v.length) > 4_000_000) throw new Error(LIMIT);
      return v;
    }
    if (Array.isArray(v) || (ArrayBuffer.isView(v) && !(v instanceof DataView))) {
      const a = v as ArrayLike<unknown>;
      if (!integer(a.length) || a.length > 200_000) throw new Error(LIMIT);
      const result = [];
      for (let i = 0; i < a.length; i++) result.push(copy(a[i], depth + 1));
      return Object.freeze(result);
    }
    if (!v || typeof v !== "object" || v instanceof DataView) reject();
    const result: Record<string, unknown> = Object.create(null);
    for (const key of Object.keys(v))
      result[key] = copy((v as Record<string, unknown>)[key], depth + 1);
    return Object.freeze(result);
  };
  return copy(input, 0) as T;
}
function same(value: unknown, snapshot: unknown): boolean {
  if (value === snapshot) return true;
  if (typeof value === "number" && typeof snapshot === "number") return Object.is(value, snapshot);
  if (Array.isArray(snapshot)) {
    if (!Array.isArray(value) && (!ArrayBuffer.isView(value) || value instanceof DataView))
      return false;
    const array = value as ArrayLike<unknown>;
    return array.length === snapshot.length && snapshot.every((v, i) => same(array[i], v));
  }
  if (!value || !snapshot || typeof value !== "object" || typeof snapshot !== "object")
    return false;
  const keys = Object.keys(snapshot),
    actual = Object.keys(value);
  return (
    keys.length === actual.length &&
    keys.every(
      (key) =>
        Object.hasOwn(value, key) &&
        same((value as Record<string, unknown>)[key], (snapshot as Record<string, unknown>)[key]),
    )
  );
}
function bytes(width: number, height: number): number {
  if (!integer(width) || !integer(height) || !width || !height) reject();
  if (width > 16384 || height > 16384 || width * height > 16_000_000) throw new Error(LIMIT);
  return width * height * 4;
}
function check(a: Authority): void {
  if (a.phase === "failed" || a.phase === "disposed" || a.signal.aborted) reject();
}
function clear(a: Authority): void {
  a.resources.clear();
  for (const token of a.tickets) tickets.delete(token);
  a.tickets.clear();
  a.context = undefined;
  a.resident = 0;
}
function failure(a: Authority, error: unknown): never {
  if (a.phase !== "disposed") a.phase = "failed";
  clear(a);
  if (error instanceof Error && error.message === LIMIT) throw new Error(LIMIT);
  return reject();
}
function get(token: ImageSourceAuthority): Authority {
  const a = authorities.get(token);
  if (!a) reject();
  check(a);
  if (a.busy) failure(a, new Error(ERROR));
  return a;
}
function take(token: ImageSourceAuthority): Authority {
  const a = get(token);
  a.busy = true;
  return a;
}
function reserve(a: Authority, amount: number): void {
  if (!integer(amount) || amount > a.limits.peakBytes - a.resident) throw new Error(LIMIT);
  a.resident += amount;
  a.peakBytes = Math.max(a.peakBytes, a.resident);
}
function readCharge(a: Authority, amount: number): void {
  check(a);
  if (!a.busy) reject();
  if (!integer(amount) || amount > a.limits.readBytes - a.readBytes) throw new Error(LIMIT);
  if (a.readAccounting)
    Reflect.apply(a.readAccounting.consumeReadBytes, a.readAccounting.receiver, [amount]);
  // Successful shared admission remains charged even if the callback disposed
  // or swallowed a reentrant failure. Check before any peak/native read work.
  a.readBytes += amount;
  check(a);
}
function surface(a: Authority, width: number, height: number): Surface {
  const size = bytes(width, height);
  reserve(a, size);
  let canvas: HTMLCanvasElement | undefined;
  try {
    canvas = Reflect.apply(a.native.createElement, a.document, ["canvas"]) as HTMLCanvasElement;
    Reflect.apply(a.native.width, canvas, [width]);
    Reflect.apply(a.native.height, canvas, [height]);
    const context = Reflect.apply(a.native.getContext, canvas, [
      "2d",
      { willReadFrequently: true },
    ]) as CanvasRenderingContext2D | null;
    if (!context || canvas!.ownerDocument !== a.document || context.canvas !== canvas) reject();
    return { canvas: canvas!, context, bytes: size };
  } catch (error) {
    if (canvas) {
      Reflect.apply(a.native.width, canvas, [0]);
      Reflect.apply(a.native.height, canvas, [0]);
    }
    a.resident -= size;
    throw error;
  }
}
function releaseSurface(a: Authority, value: Surface): void {
  try {
    Reflect.apply(a.native.width, value.canvas, [0]);
  } finally {
    Reflect.apply(a.native.height, value.canvas, [0]);
    a.resident -= value.bytes;
  }
}
function read(
  a: Authority,
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
): Uint8ClampedArray {
  const size = bytes(width, height);
  readCharge(a, size);
  reserve(a, size);
  try {
    const data = Reflect.apply(a.native.getImageData, context, [0, 0, width, height]).data;
    check(a);
    return data;
  } catch (error) {
    a.resident -= size;
    throw error;
  }
}
function equalRGBA(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  return a.length === b.length && a.every((value, i) => value === b[i]);
}
function assertBinding(a: Authority): void {
  check(a);
  if (
    !same(a.source, a.snapshot) ||
    !same(a.OPS, a.opsSnapshot) ||
    !same(
      { width: a.viewport.width, height: a.viewport.height, transform: a.viewport.transform },
      a.viewSnapshot,
    )
  )
    reject();
  check(a);
}

export function createImageSourceAuthority(input: {
  ownerDocument: Document;
  source: Operators;
  OPS: Readonly<Record<string, number>>;
  viewport: Viewport;
  resolveImage(id: string): unknown;
  signal: AbortSignal;
  limits?: Limits;
  accounting?: { consumeReadBytes(bytes: number): void };
}): ImageSourceAuthority {
  const accountingDescriptor = Object.getOwnPropertyDescriptor(input, "accounting");
  let readAccounting: Authority["readAccounting"];
  if (accountingDescriptor) {
    if (!("value" in accountingDescriptor)) reject();
    const accounting = accountingDescriptor.value;
    if (accounting !== undefined) {
      if (!accounting || typeof accounting !== "object") reject();
      const consume = Object.getOwnPropertyDescriptor(accounting, "consumeReadBytes");
      if (!consume || !("value" in consume) || typeof consume.value !== "function") reject();
      readAccounting = { receiver: accounting, consumeReadBytes: consume.value };
    }
  }
  const { ownerDocument, source, OPS, viewport, signal, resolveImage } = input;
  const realm = ownerDocument?.defaultView;
  if (
    !realm ||
    realm.document !== ownerDocument ||
    typeof resolveImage !== "function" ||
    !signal ||
    typeof signal.addEventListener !== "function"
  )
    reject();
  if (
    !Array.isArray(source?.fnArray) ||
    !Array.isArray(source.argsArray) ||
    source.fnArray.length !== source.argsArray.length ||
    source.fnArray.length > 200_000
  )
    reject();
  const limitsInput = input.limits;
  if (
    limitsInput !== undefined &&
    (!limitsInput ||
      typeof limitsInput !== "object" ||
      Array.isArray(limitsInput) ||
      Reflect.ownKeys(limitsInput).some((key) => key !== "readBytes" && key !== "peakBytes"))
  )
    reject();
  const limits =
    limitsInput === undefined
      ? { readBytes: 512 * 2 ** 20, peakBytes: 128 * 2 ** 20 }
      : { readBytes: limitsInput.readBytes, peakBytes: limitsInput.peakBytes };
  if (!integer(limits.readBytes) || !integer(limits.peakBytes)) reject();
  if (
    !Number.isFinite(viewport.width) ||
    !Number.isFinite(viewport.height) ||
    viewport.width <= 0 ||
    viewport.height <= 0
  )
    reject();
  const viewSnapshot = Object.freeze({
    width: viewport.width,
    height: viewport.height,
    transform: Object.freeze([...matrix(viewport.transform)]),
  });
  const snapshot = boundedCopy(source),
    opsSnapshot = boundedCopy(OPS),
    plans = new Map<number, ImagePlan>();
  const is = (op: unknown, name: string) =>
    typeof opsSnapshot[name] === "number" && op === opsSnapshot[name];
  const forbidden = [
    "paintInlineImageXObject",
    "paintInlineImageXObjectGroup",
    "paintImageXObjectRepeat",
    "paintImageMaskXObject",
    "paintImageMaskXObjectGroup",
    "paintImageMaskXObjectRepeat",
    "paintSolidColorImageMask",
    "paintFormXObjectBegin",
    "paintFormXObjectEnd",
    "beginGroup",
    "endGroup",
    "beginAnnotation",
    "endAnnotation",
    "beginAnnotations",
    "endAnnotations",
    "setTransferMaps",
    "setBlendMode",
  ];
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  let imageState = { alpha: 1, composite: "source-over", unsafe: false };
  const stack: { ctm: Matrix; imageState: typeof imageState }[] = [];
  const neutral = new Set(["LW", "LC", "LJ", "ML", "D", "RI", "FL", "Font", "CA"]);
  for (let index = 0; index < snapshot.fnArray.length; index++) {
    const op = snapshot.fnArray[index],
      args = snapshot.argsArray[index];
    if (!integer(op) || forbidden.some((name) => is(op, name))) reject();
    if (is(op, "save")) {
      if (stack.length >= 64) reject();
      stack.push({ ctm, imageState: { ...imageState } });
    } else if (is(op, "restore")) {
      const previous = stack.pop();
      if (!previous) reject();
      ctm = previous.ctm;
      imageState = previous.imageState;
    } else if (is(op, "transform")) {
      if (!Array.isArray(args)) reject();
      ctm = multiply(ctm, matrix(args));
    } else if (is(op, "setGState")) {
      if (!Array.isArray(args) || args.length !== 1 || !Array.isArray(args[0])) reject();
      for (const pair of args[0]) {
        if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== "string") reject();
        if (pair[0] === "ca") {
          const alpha = finite(pair[1]);
          if (alpha < 0 || alpha > 1) reject();
          imageState.alpha = alpha;
        } else if (pair[0] === "BM") {
          imageState.composite = typeof pair[1] === "string" ? pair[1] : "unsupported";
        } else if (pair[0] === "SMask" && pair[1] === false) {
          // Pinned PDF.js clears activeSMask here; this does not clear a prior
          // unsupported-state latch (only Q can restore a known safe state).
        } else if (!neutral.has(pair[0])) {
          // Transfer/SMask and unknown image-specific state remain unsupported
          // until Q restores an earlier independently safe state.
          imageState.unsafe = true;
        }
      }
    } else if (is(op, "paintImageXObject")) {
      if (imageState.alpha !== 1 || imageState.composite !== "source-over" || imageState.unsafe)
        reject();
      if (
        !Array.isArray(args) ||
        args.length !== 3 ||
        typeof args[0] !== "string" ||
        !args[0].length ||
        args[0].length > 200
      )
        reject();
      bytes(args[1], args[2]);
      if (plans.size >= 10_000) throw new Error(LIMIT);
      plans.set(index, {
        id: args[0],
        width: args[1],
        height: args[2],
        matrix: multiply(matrix(viewSnapshot.transform), ctm),
      });
    }
  }
  if (stack.length) reject();
  const canvasPrototype = realm.HTMLCanvasElement.prototype,
    contextPrototype = realm.CanvasRenderingContext2D.prototype;
  const width = Object.getOwnPropertyDescriptor(canvasPrototype, "width")?.set,
    height = Object.getOwnPropertyDescriptor(canvasPrototype, "height")?.set;
  const canvasWidth = Object.getOwnPropertyDescriptor(canvasPrototype, "width")?.get,
    canvasHeight = Object.getOwnPropertyDescriptor(canvasPrototype, "height")?.get,
    bitmapWidth = Object.getOwnPropertyDescriptor(realm.ImageBitmap.prototype, "width")?.get,
    bitmapHeight = Object.getOwnPropertyDescriptor(realm.ImageBitmap.prototype, "height")?.get,
    contextCanvas = Object.getOwnPropertyDescriptor(contextPrototype, "canvas")?.get,
    nodeOwnerDocument = Object.getOwnPropertyDescriptor(realm.Node.prototype, "ownerDocument")?.get;
  if (
    !width ||
    !height ||
    !canvasWidth ||
    !canvasHeight ||
    !bitmapWidth ||
    !bitmapHeight ||
    !contextCanvas ||
    !nodeOwnerDocument ||
    typeof realm.ImageBitmap !== "function"
  )
    reject();
  // Optional in realms without WebCodecs. Keep the original constructor and
  // branded display getters; caller shadow accessors are never read.
  const frameConstructor = typeof realm.VideoFrame === "function" ? realm.VideoFrame : undefined;
  const frameWidth = frameConstructor
    ? Object.getOwnPropertyDescriptor(frameConstructor.prototype, "displayWidth")?.get
    : undefined;
  const frameHeight = frameConstructor
    ? Object.getOwnPropertyDescriptor(frameConstructor.prototype, "displayHeight")?.get
    : undefined;
  const stateGetters: Authority["native"]["state"] = {};
  for (const key of [
    "globalAlpha",
    "globalCompositeOperation",
    "filter",
    "shadowBlur",
    "shadowOffsetX",
    "shadowOffsetY",
    "shadowColor",
    "imageSmoothingEnabled",
  ]) {
    const getter = Object.getOwnPropertyDescriptor(contextPrototype, key)?.get;
    if (!getter) reject();
    stateGetters[key] = getter;
  }
  const a: Authority = {
    document: ownerDocument,
    realm,
    source,
    OPS,
    viewport,
    snapshot,
    opsSnapshot,
    viewSnapshot: viewSnapshot as Authority["viewSnapshot"],
    signal,
    resolveImage,
    limits,
    readAccounting,
    plans,
    resources: new Map(),
    tickets: new Set(),
    phase: "idle",
    order: -1,
    counts: new Set(),
    readBytes: 0,
    peakBytes: 0,
    resident: 0,
    metadataBytes: JSON.stringify({ snapshot, opsSnapshot, viewSnapshot }).length * 2,
    initialized: false,
    busy: false,
    ratio: finite(realm.devicePixelRatio || 1),
    native: {
      createElement: realm.Document.prototype.createElement,
      getContext: canvasPrototype.getContext,
      drawImage: contextPrototype.drawImage,
      getImageData: contextPrototype.getImageData,
      getTransform: contextPrototype.getTransform,
      width,
      height,
      canvasWidth: canvasWidth as Authority["native"]["canvasWidth"],
      canvasHeight: canvasHeight as Authority["native"]["canvasHeight"],
      bitmapWidth: bitmapWidth as Authority["native"]["bitmapWidth"],
      bitmapHeight: bitmapHeight as Authority["native"]["bitmapHeight"],
      frameConstructor,
      frameWidth: frameWidth as Authority["native"]["frameWidth"],
      frameHeight: frameHeight as Authority["native"]["frameHeight"],
      contextCanvas: contextCanvas as Authority["native"]["contextCanvas"],
      ownerDocument: nodeOwnerDocument as Authority["native"]["ownerDocument"],
      setTransform: contextPrototype.setTransform,
      scale: contextPrototype.scale,
      invert: realm.DOMMatrix.prototype.invertSelf,
      state: stateGetters,
    },
  };
  const token = Object.freeze({}) as ImageSourceAuthority;
  authorities.set(token, a);
  return token;
}
export function beginImagePass(
  token: ImageSourceAuthority,
  context: CanvasRenderingContext2D,
  source: Operators,
  OPS: Readonly<Record<string, number>>,
  viewport: Viewport,
): void {
  const a = take(token);
  try {
    if (
      (a.phase !== "idle" && a.phase !== "finished") ||
      source !== a.source ||
      OPS !== a.OPS ||
      viewport !== a.viewport
    )
      reject();
    assertBinding(a);
    if (!context) reject();
    const canvas = Reflect.apply(a.native.contextCanvas, context, []);
    if (
      Reflect.apply(a.native.ownerDocument, canvas, []) !== a.document ||
      Reflect.apply(a.native.canvasWidth, canvas, []) !== Math.ceil(a.viewSnapshot.width) ||
      Reflect.apply(a.native.canvasHeight, canvas, []) !== Math.ceil(a.viewSnapshot.height)
    )
      reject();
    if (!a.initialized) {
      reserve(a, a.metadataBytes);
      a.initialized = true;
    }
    a.phase = "active";
    a.context = context;
    a.order = -1;
    a.counts.clear();
  } catch (error) {
    failure(a, error);
  } finally {
    a.busy = false;
  }
}
export function beforeImageOperation(token: ImageSourceAuthority, index: number): void {
  const a = take(token);
  try {
    if (
      a.phase !== "active" ||
      !integer(index) ||
      index !== a.order + 1 ||
      index >= a.snapshot.fnArray.length
    )
      reject();
    if (a.plans.has(a.order) && !a.counts.has(a.order)) reject();
    for (const at of [a.order, index])
      if (
        at >= 0 &&
        (a.source.fnArray[at] !== a.snapshot.fnArray[at] ||
          !same(a.source.argsArray[at], a.snapshot.argsArray[at]))
      )
        reject();
    a.order = index;
    check(a);
  } catch (error) {
    failure(a, error);
  } finally {
    a.busy = false;
  }
}
export function authorizeImageDraw(
  token: ImageSourceAuthority,
  context: CanvasRenderingContext2D,
  args: readonly unknown[],
) {
  const a = take(token);
  try {
    if (
      a.phase !== "active" ||
      context !== a.context ||
      !Array.isArray(args) ||
      args.length !== 9 ||
      a.counts.has(a.order)
    )
      reject();
    const callArgs: unknown[] = [];
    for (let i = 0; i < 9; i++) {
      callArgs.push(args[i]);
      check(a);
    }
    const plan = a.plans.get(a.order);
    if (!plan) reject();
    assertBinding(a);
    const resolved = a.resolveImage(plan.id);
    check(a);
    if (!resolved || typeof resolved !== "object") reject();
    const resource = resolved as Record<string, unknown>;
    const field = (key: string): unknown => {
      const value = resource[key];
      check(a);
      return value;
    };
    const bitmap = field("bitmap"),
      rw = field("width"),
      rh = field("height"),
      interpolate = field("interpolate");
    check(a);
    let nativeWidth: number, nativeHeight: number;
    if (bitmap instanceof a.realm.ImageBitmap) {
      nativeWidth = Reflect.apply(a.native.bitmapWidth, bitmap, []);
      nativeHeight = Reflect.apply(a.native.bitmapHeight, bitmap, []);
    } else if (a.native.frameConstructor && bitmap instanceof a.native.frameConstructor) {
      // Pinned img.width ?? img.displayWidth would observe these properties.
      // Reject their presence without executing an arbitrary shadow getter.
      if ("width" in bitmap || "height" in bitmap || !a.native.frameWidth || !a.native.frameHeight)
        reject();
      nativeWidth = Reflect.apply(a.native.frameWidth!, bitmap, []);
      nativeHeight = Reflect.apply(a.native.frameHeight!, bitmap, []);
    } else {
      return reject();
    }
    if (
      rw !== plan.width ||
      rh !== plan.height ||
      nativeWidth !== rw ||
      nativeHeight !== rh ||
      (interpolate !== undefined && typeof interpolate !== "boolean") ||
      field("smask") ||
      field("sMask") ||
      field("transferMap") ||
      field("transferMaps") ||
      field("isMask")
    )
      reject();
    // Replay the pinned internal scale and DOMMatrix inversion, rather than
    // algebraically replacing 1/(A/rw) by rw/A near native FP boundaries.
    const unitSurface = surface(a, 1, 1);
    let unit: Matrix, inverse: Matrix;
    try {
      Reflect.apply(a.native.setTransform, unitSurface.context, plan.matrix);
      Reflect.apply(a.native.scale, unitSurface.context, [1 / rw, -1 / rh]);
      const m = Reflect.apply(a.native.getTransform, unitSurface.context, []) as DOMMatrix;
      unit = matrix([m.a, m.b, m.c, m.d, m.e, m.f]);
      const inv = Reflect.apply(a.native.invert, m, []);
      inverse = matrix([inv.a, inv.b, inv.c, inv.d, inv.e, inv.f]);
    } finally {
      releaseSurface(a, unitSurface);
    }
    const [ua, ub, uc, ud, ux, uy] = unit;
    const tlX = 0 * ua + ux,
      tlY = -rh * ud + uy;
    const brX = (0 + rw) * ua + ux,
      brY = (-rh + rh) * ud + uy;
    const expectedMatrix = [Math.sign(ua), 0, 0, Math.sign(ud), Math.round(tlX), Math.round(tlY)];
    const nativeMatrix = Reflect.apply(a.native.getTransform, context, []) as DOMMatrix;
    if (
      [
        nativeMatrix.a,
        nativeMatrix.b,
        nativeMatrix.c,
        nativeMatrix.d,
        nativeMatrix.e,
        nativeMatrix.f,
      ].some((value, i) => value !== expectedMatrix[i])
    )
      reject();
    const va = ua ** 2 + ub ** 2,
      vb = ua * uc + ub * ud,
      vc = uc ** 2 + ud ** 2;
    const first = (va + vc) / 2,
      second = Math.sqrt(first ** 2 - (va * vc - vb ** 2));
    const scale0 = Math.sqrt(first + second || 1),
      scale1 = Math.sqrt(first - second || 1);
    const smoothing =
      !!interpolate ||
      (scale0 <= Math.fround(a.ratio * (96 / 72)) && scale1 <= Math.fround(a.ratio * (96 / 72)));
    const nativeState = (key: string) => Reflect.apply(a.native.state[key], context, []);
    if (
      nativeState("globalAlpha") !== 1 ||
      nativeState("globalCompositeOperation") !== "source-over" ||
      nativeState("filter") !== "none" ||
      nativeState("shadowBlur") !== 0 ||
      nativeState("shadowOffsetX") !== 0 ||
      nativeState("shadowOffsetY") !== 0 ||
      !["rgba(0, 0, 0, 0)", "transparent", "#00000000"].includes(
        nativeState("shadowColor") as string,
      ) ||
      nativeState("imageSmoothingEnabled") !== smoothing
    )
      reject();
    const originalSurface = surface(a, rw, rh);
    let original: Uint8ClampedArray;
    try {
      Reflect.apply(a.native.drawImage, originalSurface.context, [
        bitmap,
        0,
        0,
        rw,
        rh,
        0,
        0,
        rw,
        rh,
      ]);
      original = read(a, originalSurface.context, rw, rh);
    } finally {
      releaseSurface(a, originalSurface);
    }
    let ownedResource = a.resources.get(plan.id);
    if (ownedResource) {
      const equal =
        ownedResource.width === rw &&
        ownedResource.height === rh &&
        ownedResource.interpolate === !!interpolate &&
        equalRGBA(ownedResource.rgba, original);
      a.resident -= original.length;
      if (!equal) reject();
    } else {
      ownedResource = { width: rw, height: rh, interpolate: !!interpolate, rgba: original };
      a.resources.set(plan.id, ownedResource);
    }
    let ws = Math.max(Math.hypot(inverse[0], inverse[1]), 1),
      hs = Math.max(Math.hypot(inverse[2], inverse[3]), 1),
      pw = rw,
      ph = rh;
    let scaledSurface: Surface | undefined;
    let scaledRGBA = ownedResource.rgba;
    try {
      while ((ws > 2 && pw > 1) || (hs > 2 && ph > 1)) {
        let nw = pw,
          nh = ph;
        if (ws > 2 && pw > 1) {
          nw = Math.ceil(pw / 2);
          ws /= pw / nw;
        }
        if (hs > 2 && ph > 1) {
          nh = Math.ceil(ph / 2);
          hs /= ph / nh;
        }
        const next = surface(a, nw, nh);
        try {
          Reflect.apply(a.native.drawImage, next.context, [
            scaledSurface?.canvas ?? bitmap,
            0,
            0,
            pw,
            ph,
            0,
            0,
            nw,
            nh,
          ]);
        } catch (error) {
          releaseSurface(a, next);
          throw error;
        }
        if (scaledSurface) releaseSurface(a, scaledSurface);
        scaledSurface = next;
        pw = nw;
        ph = nh;
      }
      const expectedArgs = [
        0,
        0,
        pw,
        ph,
        0,
        0,
        Math.abs(Math.round(brX) - Math.round(tlX)) || 1,
        Math.abs(Math.round(brY) - Math.round(tlY)) || 1,
      ];
      if (
        callArgs
          .slice(1)
          .some(
            (value, i) =>
              typeof value !== "number" || !Number.isFinite(value) || value !== expectedArgs[i],
          )
      )
        reject();
      if (!scaledSurface) {
        if (callArgs[0] !== bitmap) reject();
      } else {
        const actual = callArgs[0];
        if (
          !(actual instanceof a.realm.HTMLCanvasElement) ||
          Reflect.apply(a.native.ownerDocument, actual, []) !== a.document ||
          Reflect.apply(a.native.canvasWidth, actual, []) !== pw ||
          Reflect.apply(a.native.canvasHeight, actual, []) !== ph
        )
          reject();
        const actualContext = Reflect.apply(a.native.getContext, actual, [
          "2d",
        ]) as CanvasRenderingContext2D | null;
        if (!actualContext) reject();
        scaledRGBA = read(a, scaledSurface.context, pw, ph);
        const actualRGBA = read(a, actualContext, pw, ph);
        try {
          if (!equalRGBA(scaledRGBA, actualRGBA)) reject();
        } finally {
          a.resident -= actualRGBA.length;
        }
      }
      check(a);
      assertBinding(a);
      a.counts.add(a.order);
      reserve(a, 64);
      const ticket = Object.freeze({}) as ImageResourceTicket;
      tickets.set(ticket, {
        owner: a,
        order: a.order,
        id: plan.id,
        resource: ownedResource,
        scaledWidth: pw,
        scaledHeight: ph,
        scaledRGBA,
      });
      a.tickets.add(ticket);
      return Object.freeze({
        source: Object.freeze({
          operatorOrder: a.order,
          callOrdinal: 0 as const,
          kind: "image" as const,
        }),
        ticket,
      });
    } finally {
      if (scaledSurface) releaseSurface(a, scaledSurface);
    }
  } catch (error) {
    return failure(a, error);
  } finally {
    a.busy = false;
  }
}
export function finishImagePass(token: ImageSourceAuthority): void {
  const a = take(token);
  try {
    if (
      a.phase !== "active" ||
      a.order !== a.snapshot.fnArray.length - 1 ||
      a.counts.size !== a.plans.size
    )
      reject();
    assertBinding(a);
    a.phase = "finished";
    a.context = undefined;
  } catch (error) {
    failure(a, error);
  } finally {
    a.busy = false;
  }
}
export function sameImageResources(left: ImageResourceTicket, right: ImageResourceTicket): boolean {
  const a = tickets.get(left),
    b = tickets.get(right);
  if (!a || !b) reject();
  check(a.owner);
  check(b.owner);
  try {
    assertBinding(a.owner);
    assertBinding(b.owner);
  } catch (error) {
    return failure(a.owner, error);
  }
  return (
    a.owner === b.owner &&
    a.order === b.order &&
    a.id === b.id &&
    a.resource.width === b.resource.width &&
    a.resource.height === b.resource.height &&
    a.resource.interpolate === b.resource.interpolate &&
    equalRGBA(a.resource.rgba, b.resource.rgba) &&
    a.scaledWidth === b.scaledWidth &&
    a.scaledHeight === b.scaledHeight &&
    equalRGBA(a.scaledRGBA, b.scaledRGBA)
  );
}
export function getImageSourceStats(token: ImageSourceAuthority) {
  const a = get(token);
  return Object.freeze({
    readBytes: a.readBytes,
    peakBytes: a.peakBytes,
    retainedBytes: a.resident,
    accounting: "observer-working-buffers" as const,
  });
}
export function disposeImageSourceAuthority(token: ImageSourceAuthority): void {
  const a = authorities.get(token);
  if (!a) return;
  a.phase = "disposed";
  clear(a);
  authorities.delete(token);
}
