/** Finite physical-page support. Nothing here certifies pixels outside the page. */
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
type Clip = { path: Path2D; rule: CanvasFillRule; matrix: Matrix; operatorOrder?: number };
type State = {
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
  method: Method;
  args: unknown[];
  state: State;
};
declare const ownerBrand: unique symbol;
export type PageSupportOwner = { readonly [ownerBrand]: true };
type Owner = {
  document: Document;
  realm: Window;
  Path: typeof Path2D;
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
    owners.set(
      token,
      Object.freeze({ document: ownerDocument, realm, Path: realm.Path2D, imageSize }),
    );
    return token;
  } catch {
    return fail();
  }
}
// Eager in a browser, safe to import in Node. Omission always means this main
// bootstrap owner, never an owner inferred from potentially foreign captures.
const defaultOwner = typeof document === "undefined" ? undefined : createPageSupportOwner(document);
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
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context || canvas.ownerDocument !== owner.document || context.canvas !== canvas) fail();
  return context;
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
}) {
  const owner = resolveOwner(input.owner);
  const Path = owner.value.Path;
  dimensions(input.width, input.height);
  const width = input.width,
    height = input.height;
  const context = surface(owner.value, width, height);
  let live = true;
  let failed = false;
  let clips: Clip[] = [];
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
      clips.push({ path: new Path(args[0]), rule, matrix: matrix(context) });
    } catch {
      failed = true;
    }
    return result;
  });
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
    context.setTransform(...matrix(actual));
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
    /** Synchronous trusted-adapter snapshot; no host context/path is retained as evidence. */
    captureFrom(
      call: { id: number; method: Method; args: readonly unknown[] },
      actual: CanvasRenderingContext2D,
    ): { paint: PageCapturedPaint; signature: string } {
      syncFrom(actual);
      const paint = lease.capture(call);
      const captured = captures.get(paint)!;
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
export function observePageSupport(input: {
  owner?: PageSupportOwner;
  width: number;
  height: number;
  paints: readonly PageCapturedPaint[];
  mode: "reference" | "partition";
  limits: { readBytes: number; peakBytes: number };
}) {
  const owner = resolveOwner(input.owner);
  dimensions(input.width, input.height);
  const { width, height } = input;
  if (
    !Array.isArray(input.paints) ||
    input.paints.length > 100_000 ||
    (input.mode !== "reference" && input.mode !== "partition")
  )
    fail();
  if (
    !input.limits ||
    typeof input.limits !== "object" ||
    Array.isArray(input.limits) ||
    Reflect.ownKeys(input.limits).some((key) => key !== "readBytes" && key !== "peakBytes")
  )
    fail();
  const { readBytes, peakBytes } = input.limits;
  if (![readBytes, peakBytes].every((v) => Number.isSafeInteger(v) && v >= 0)) fail();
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
  const all: Capture[] = [],
    ids = new Set<number>();
  for (const token of input.paints) {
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
    ids.add(token.id);
    all.push(captured);
  }
  const allocate = () => {
    reserve(bytes);
    try {
      return surface(owner.value, width, height);
    } catch (error) {
      unreserve(bytes);
      throw error;
    }
  };
  const free = (context: CanvasRenderingContext2D) => {
    release(context);
    unreserve(bytes);
  };
  const raster = (capture: Capture, clipped: boolean) => {
    const context = allocate();
    try {
      if (capture.method === "clearRect") {
        context.fillStyle = "#000";
        drawCalls++;
        context.fillRect(0, 0, width, height);
      }
      if (clipped)
        for (const clip of capture.state.clips) {
          context.setTransform(...clip.matrix);
          context.clip(clip.path, clip.rule);
        }
      for (const [key, value] of Object.entries(capture.state.properties))
        (context as unknown as Record<string, unknown>)[key] =
          key === "imageSmoothingEnabled" ? !!value : value;
      context.setLineDash(capture.state.dash);
      context.setTransform(...capture.state.matrix);
      drawCalls++;
      Reflect.apply(context[capture.method], context, capture.args);
      return context;
    } catch (error) {
      free(context);
      throw error;
    }
  };
  // This optimization only builds a conservative occupied-tile parent. Leaves
  // retain the independent full-D raster above, as does reference mode.
  const nonAdditivePrefix = [0];
  for (const capture of all) {
    const state = capture.state.properties;
    const additive =
      capture.method !== "clearRect" &&
      state.globalCompositeOperation === "source-over" &&
      (state.filter === undefined || state.filter === "none") &&
      state.shadowBlur === 0 &&
      state.shadowOffsetX === 0 &&
      state.shadowOffsetY === 0 &&
      (state.shadowColor === "rgba(0, 0, 0, 0)" || state.shadowColor === "#00000000");
    nonAdditivePrefix.push(nonAdditivePrefix[nonAdditivePrefix.length - 1] + Number(!additive));
  }
  const replayAdditive = (
    context: CanvasRenderingContext2D,
    capture: Capture,
    clipped: boolean,
  ) => {
    context.save();
    try {
      if (clipped)
        for (const clip of capture.state.clips) {
          context.setTransform(...clip.matrix);
          context.clip(clip.path, clip.rule);
        }
      for (const [key, value] of Object.entries(capture.state.properties))
        (context as unknown as Record<string, unknown>)[key] =
          key === "imageSmoothingEnabled" ? !!value : value;
      context.setLineDash(capture.state.dash);
      context.setTransform(...capture.state.matrix);
      drawCalls++;
      Reflect.apply(context[capture.method], context, capture.args);
    } finally {
      context.restore();
    }
  };
  const read = (
    context: CanvasRenderingContext2D,
    tile: Tile,
    erased: boolean,
    visit: (index: number, alpha: number) => void,
  ) => {
    const size = tile.width * tile.height * 4;
    if (size > readBytes - reads) throw new Error(LIMIT);
    reads += size;
    reserve(size);
    try {
      const data = context.getImageData(tile.x, tile.y, tile.width, tile.height).data;
      for (let y = 0; y < tile.height; y++)
        for (let x = 0; x < tile.width; x++) {
          const alpha = data[(y * tile.width + x) * 4 + 3];
          if (erased ? alpha < 255 : alpha > 0) visit((tile.y + y) * width + tile.x + x, alpha);
        }
    } finally {
      unreserve(size);
    }
  };
  const full: Tile[] = [{ x: 0, y: 0, width, height }];
  // Extra owned sidebands come only from the independent clipped leaf raster.
  // Numeric DTO ownership is not authenticated glyph/source identity.
  const results = Array.from({ length: 4 }, () => all.map(() => [] as number[]));
  let retained = 0;
  const store = (out: number[], index: number) => {
    reserve(8);
    retained += 8;
    out.push(index);
  };
  const recordLeaf = (pass: number, index: number, pixel: number, alpha: number) => {
    store(results[pass][index], pixel);
    if (pass !== 1) return;
    const capture = all[index];
    if (capture.method === "clearRect") {
      // The leaf starts opaque: alpha zero proves complete native clearing.
      if (alpha === 0) store(results[3][index], pixel);
    } else if (
      capture.state.properties.globalCompositeOperation === "source-over" &&
      alpha === 255
    ) {
      // Transparent-background source alpha, never the final page alpha.
      store(results[2][index], pixel);
    }
  };
  try {
    for (let pass = 0; pass < 2; pass++) {
      const clipped = pass === 1;
      if (input.mode === "reference") {
        for (let i = 0; i < all.length; i++) {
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
        const walk = (start: number, end: number, tiles: Tile[]) => {
          if (start === end || tiles.length === 0) return;
          if (end - start === 1) {
            const canvas = raster(all[start], clipped);
            try {
              for (const tile of tiles)
                read(canvas, tile, all[start].method === "clearRect", (p, alpha) =>
                  recordLeaf(pass, start, p, alpha),
                );
            } finally {
              free(canvas);
            }
            results[pass][start].sort((a, b) => a - b);
            if (clipped) {
              results[2][start].sort((a, b) => a - b);
              results[3][start].sort((a, b) => a - b);
            }
            return;
          }
          const parent = allocate();
          const occupied = new Set<number>();
          try {
            if (nonAdditivePrefix[start] === nonAdditivePrefix[end]) {
              // Source-over cannot erase prior alpha. All captures use the same
              // full-page origin; save/restore isolates per-paint clip and state.
              for (let i = start; i < end; i++) replayAdditive(parent, all[i], clipped);
            } else
              for (let i = start; i < end; i++) {
                // Nonadditive nodes keep independent raster-union probes unchanged.
                const child = raster(all[i], clipped);
                try {
                  if (all[i].method === "clearRect") {
                    // Convert the opaque-sentinel deficit to positive support by native compositing.
                    const mask = allocate();
                    try {
                      drawCalls++;
                      mask.fillRect(0, 0, width, height);
                      mask.globalCompositeOperation = "destination-out";
                      drawCalls++;
                      mask.drawImage(child.canvas, 0, 0);
                      drawCalls++;
                      parent.drawImage(mask.canvas, 0, 0);
                    } finally {
                      free(mask);
                    }
                  } else {
                    drawCalls++;
                    parent.drawImage(child.canvas, 0, 0);
                  }
                } finally {
                  free(child);
                }
              }
            const columns = Math.ceil(width / 16);
            for (const tile of tiles)
              read(parent, tile, false, (p) => {
                const key =
                  Math.floor(Math.floor(p / width) / 16) * columns + Math.floor((p % width) / 16);
                // Account both the occupied-key entry and its surviving tile record.
                if (!occupied.has(key)) {
                  reserve(64);
                  occupied.add(key);
                }
              });
            const next = [...occupied]
              .sort((a, b) => a - b)
              .map((key) => {
                const x = (key % columns) * 16,
                  y = Math.floor(key / columns) * 16;
                return { x, y, width: Math.min(16, width - x), height: Math.min(16, height - y) };
              });
            // Release the parent bitmap before descending; only its tile mask survives.
            free(parent);
            const middle = start + Math.floor((end - start) / 2);
            try {
              walk(start, middle, next);
              walk(middle, end, next);
            } finally {
              unreserve(occupied.size * 64);
            }
          } catch (error) {
            if (parent.canvas.width) free(parent);
            throw error;
          }
        };
        walk(0, all.length, full);
      }
    }
    let live = true;
    const check = () => {
      if (!live) fail();
    };
    let paints: readonly Support[] = Object.freeze(
      input.paints.map((token, i) => {
        const support = results[0][i],
          clipped = results[1][i];
        let kept = 0,
          clipLoss = 0;
        for (const pixel of support) {
          while (kept < clipped.length && clipped[kept] < pixel) kept++;
          if (clipped[kept] !== pixel) clipLoss++;
        }
        const pageBoundaryContact = support.some(
          (pixel) =>
            pixel < width ||
            pixel >= width * (height - 1) ||
            pixel % width === 0 ||
            pixel % width === width - 1,
        );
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
            return results[2][i];
          },
          get fullyClearedPixels() {
            check();
            return results[3][i];
          },
        });
      }),
    );
    const domain = Object.freeze({ width, height, outside: "unknown" as const });
    for (const rows of results) for (const row of rows) Object.freeze(row);
    return Object.freeze({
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
          drawCalls,
          accounting: "observer-working-buffers" as const,
        });
      },
      dispose() {
        if (!live) return;
        live = false;
        // Drop all module-owned references; previously returned numeric snapshots are inert.
        paints = [];
        results.length = 0;
        unreserve(retained);
      },
    });
  } catch (error) {
    results.length = 0;
    if (error instanceof Error && error.message === LIMIT) throw error;
    return fail();
  }
}
