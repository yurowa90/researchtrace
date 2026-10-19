// Internal evidence for the pinned renderer, never caller-provided path metadata.
type Matrix = [number, number, number, number, number, number];
type Bounds = [number, number, number, number];
type Operators = { fnArray: readonly unknown[]; argsArray: readonly unknown[] };
type Node = { readonly parent: Node | null; readonly order: number };
type Clip = { node: Node; matrix: Matrix; commands: number[]; rule: "nonzero" | "evenodd" };
type Trace = { order: number; commands: number[][]; consumed: boolean; sealed?: boolean };
type Geometry = {
  stable(): void;
  matrix: Matrix;
  pen?: SourcePen;
  commands: number[];
  calls: { method: "fill" | "stroke"; evenodd: boolean }[];
  count: number;
  path?: object;
};
type SavedDescriptor = {
  object: object;
  key: string;
  before: PropertyDescriptor | undefined;
  installed?: PropertyDescriptor;
};
export type SourceSegment = Readonly<{
  segmentOrdinal: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}>;
type SourcePen = Readonly<{
  width: number;
  cap: CanvasLineCap;
  join: CanvasLineJoin;
  miter: number;
  dash: readonly number[];
  offset: number;
  bindings: readonly number[];
}>;
export type StrokePen = Readonly<{
  sourceLineWidth: number;
  nativeLineWidth: number;
  sourceTransform: readonly number[];
  nativeTransform: readonly number[];
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  miterLimit: number;
  dash: readonly number[];
  dashOffset: number;
  minimumDeviceStroke: boolean;
}>;
export type StrokeGeometry = Readonly<{ segments: readonly SourceSegment[]; pen?: StrokePen }>;
export type RectClipObserver = {
  beforeOperation(index: number): void;
  assertInk(index: number, box: Bounds | null): void;
  verifyGeometryCall(
    method: string,
    args: readonly unknown[],
  ): Readonly<{
    operatorOrder: number;
    callOrdinal: number;
    kind: "geometry-fill" | "geometry-stroke";
    readonly geometry?: StrokeGeometry;
  }>;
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
function geometryCommands(args: unknown): number[] {
  if (!Array.isArray(args) || args.length !== 3 || !Array.isArray(args[1]) || args[1].length !== 1)
    reject();
  const path = args[1][0],
    bounds = args[2];
  if (path === null && bounds === null) return [];
  if (
    (!Array.isArray(path) && !ArrayBuffer.isView(path)) ||
    (!Array.isArray(bounds) && !ArrayBuffer.isView(bounds))
  )
    reject();
  const data = path as ArrayLike<unknown>,
    box = bounds as ArrayLike<unknown>;
  if (!Number.isInteger(data.length) || data.length > 15 || box.length !== 4) reject();
  const copied: number[] = [];
  for (let i = 0; i < box.length; i++) finite(box[i]);
  if (finite(box[0]) > finite(box[2]) || finite(box[1]) > finite(box[3])) reject();
  let commands = 0,
    hasPoint = false;
  for (let i = 0; i < data.length;) {
    const code = data[i++];
    if (++commands > 5 || (code !== 0 && code !== 1 && code !== 4) || (code !== 0 && !hasPoint))
      reject();
    copied.push(code);
    if (code !== 4) {
      copied.push(finite(data[i++]), finite(data[i++]));
      hasPoint = true;
    }
  }
  return copied;
}
/** Bounded numeric state/path metadata binding, not an ink-geometry oracle. */
function bindStateArgument(value: unknown, depth = 0): (current: unknown) => void {
  if (
    value === null ||
    value === undefined ||
    typeof value === "number" ||
    typeof value === "boolean" ||
    typeof value === "string"
  ) {
    if (typeof value === "number") finite(value);
    if (typeof value === "string" && value.length > 200) reject();
    return (current) => {
      if (current !== value) reject();
    };
  }
  if (
    depth > 3 ||
    (!Array.isArray(value) && (!ArrayBuffer.isView(value) || value instanceof DataView))
  )
    reject();
  const array = value as ArrayLike<unknown>;
  const length = array.length;
  if (!Number.isInteger(length) || length < 0 || length > 32) reject();
  const children: ((current: unknown) => void)[] = [];
  for (let i = 0; i < length; i++) children.push(bindStateArgument(array[i], depth + 1));
  return (current) => {
    if (current !== value || array.length !== length) reject();
    for (let i = 0; i < length; i++) children[i](array[i]);
  };
}

// GState D has one extra structural level compared with scalar GState values.
// Bind its fixed schema explicitly rather than relaxing generic nesting limits.
function bindGStateArgument(value: unknown): (current: unknown) => void {
  if (
    !Array.isArray(value) ||
    value.length !== 1 ||
    !Array.isArray(value[0]) ||
    value[0].length > 32
  )
    reject();
  const rows = value[0],
    length = rows.length;
  const bindings: ((current: unknown) => void)[] = [];
  for (let i = 0; i < length; i++) {
    const pair = rows[i];
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== "string") reject();
    const key = pair[0];
    if (key.length > 200) reject();
    let bindValue: (current: unknown) => void;
    if (key === "D") {
      const dashArgs = pair[1];
      if (!Array.isArray(dashArgs) || dashArgs.length !== 2) reject();
      const dash = dashArgs[0];
      if (!Array.isArray(dash) && (!ArrayBuffer.isView(dash) || dash instanceof DataView)) reject();
      const entries = dash as ArrayLike<unknown>;
      if (!Number.isInteger(entries.length) || entries.length < 0 || entries.length > 32) reject();
      for (let j = 0; j < entries.length; j++) if (finite(entries[j]) < 0) reject();
      finite(dashArgs[1]);
      const bindDash = bindStateArgument(dash),
        bindOffset = bindStateArgument(dashArgs[1]);
      bindValue = (current) => {
        if (current !== dashArgs || dashArgs.length !== 2) reject();
        bindDash(dashArgs[0]);
        bindOffset(dashArgs[1]);
      };
    } else bindValue = bindStateArgument(pair[1], 3);
    bindings.push((current) => {
      if (current !== pair || pair.length !== 2 || pair[0] !== key) reject();
      bindValue(pair[1]);
    });
  }
  return (current) => {
    if (current !== value || value.length !== 1 || value[0] !== rows || rows.length !== length)
      reject();
    for (let i = 0; i < length; i++) bindings[i](rows[i]);
  };
}

/** Owns all clip-related descriptors. The caller must restore after render settles. */
export function createRectClipObserver(input: {
  supportedGeometry?: "source-paths";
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
  const viewportWidth = finite(viewport.width),
    viewportHeight = finite(viewport.height);
  if (viewportWidth <= 0 || viewportHeight <= 0) reject();
  if (input.supportedGeometry !== undefined && input.supportedGeometry !== "source-paths") reject();
  const geometryPolicy = input.supportedGeometry === "source-paths";
  const penNames = [
    "setLineWidth",
    "setLineCap",
    "setLineJoin",
    "setMiterLimit",
    "setDash",
    "setGState",
  ] as const;
  // Partial legacy opcode tables authorize segments only; they never issue a
  // native pen. The production bridge requires a pen for every stroke.
  const penPolicy = geometryPolicy && penNames.every((name) => typeof OPS[name] === "number");
  const penEnums = penNames.map((name) => OPS[name]);
  if (
    penPolicy &&
    (penEnums.some((value) => !Number.isInteger(value) || value < 0) ||
      new Set(penEnums).size !== penNames.length ||
      ["save", "restore", "transform", "constructPath", "stroke", "fill"].some((name) =>
        penEnums.includes(OPS[name]),
      ))
  )
    reject();
  const stablePenEnums = () => {
    if (penPolicy && penNames.some((name, i) => OPS[name] !== penEnums[i])) reject();
  };
  let penBytes = 0;
  const reservePen = (bytes: number) => {
    if (bytes > 64 * 2 ** 20 - penBytes) reject();
    penBytes += bytes;
  };
  let sourcePen: SourcePen = Object.freeze({
    width: 1,
    cap: "butt",
    join: "miter",
    miter: 10,
    dash: Object.freeze([]),
    offset: 0,
    bindings: Object.freeze([-1, -1, -1, -1, -1]),
  });
  const updatePen = (change: Partial<SourcePen>, field: number, index: number) => {
    reservePen(256);
    const bindings = [...sourcePen.bindings];
    bindings[field] = index;
    sourcePen = Object.freeze({ ...sourcePen, ...change, bindings: Object.freeze(bindings) });
  };
  const widthValue = (v: unknown) => {
    const n = finite(v);
    if (n < 0) reject();
    return n;
  };
  const enumValue = <T extends string>(v: unknown, names: readonly T[]): T => {
    const n = finite(v);
    if (!Number.isInteger(n) || n < 0 || n >= names.length) reject();
    return names[n];
  };
  const dashValue = (v: unknown): readonly number[] => {
    if (
      (!Array.isArray(v) && (!ArrayBuffer.isView(v) || v instanceof DataView)) ||
      (v as ArrayLike<unknown>).length > 32
    )
      reject();
    const raw = v as ArrayLike<unknown>;
    reservePen(32 + raw.length * 16);
    const values: number[] = [];
    for (let i = 0; i < raw.length; i++) values.push(widthValue(raw[i]));
    if (values.every((n) => n === 0)) return Object.freeze([]);
    if (values.length % 2) values.push(...values);
    return Object.freeze(values);
  };
  const geometry = new Map<number, Geometry>();
  const afterStateNative = input.afterStateNative;
  if (afterStateNative !== undefined && typeof afterStateNative !== "function") reject();
  const root: Node = Object.freeze({ parent: null, order: -1 });
  const clips = new Map<number, Clip>(),
    chains: Node[] = [];
  let sourceNode = root,
    ctm: Matrix = [1, 0, 0, 1, 0, 0];
  const sourceStack: { node: Node; matrix: Matrix; pen: SourcePen }[] = [];
  const view = matrix(viewport.transform);
  const sourceFunctions = source.fnArray,
    sourceArguments = source.argsArray;
  const sourceLength = sourceFunctions?.length;
  const is = (index: number, name: string) =>
    typeof OPS[name] === "number" && source.fnArray[index] === OPS[name];
  if (
    !Array.isArray(source.fnArray) ||
    !Array.isArray(source.argsArray) ||
    source.fnArray.length !== source.argsArray.length ||
    source.fnArray.length > 200_000
  )
    reject();
  const sourceOpcodes: number[] = [];
  const stateBindings = new Map<number, (current: unknown) => void>();
  const stableOperation = (index: number) => {
    stablePenEnums();
    if (
      source.fnArray !== sourceFunctions ||
      source.argsArray !== sourceArguments ||
      sourceFunctions.length !== sourceLength ||
      sourceArguments.length !== sourceLength ||
      sourceFunctions[index] !== sourceOpcodes[index]
    )
      reject();
    stateBindings.get(index)?.(sourceArguments[index]);
  };
  for (let index = 0; index < source.fnArray.length; index++) {
    const args = source.argsArray[index];
    if (geometryPolicy) {
      const opcode = sourceFunctions[index];
      if (typeof opcode !== "number" || !Number.isInteger(opcode)) reject();
      sourceOpcodes.push(opcode);
      if (
        ["transform", "save", "restore", "clip", "eoClip", ...(penPolicy ? penNames : [])].some(
          (name) => is(index, name),
        ) ||
        clips.has(index)
      )
        stateBindings.set(
          index,
          penPolicy && is(index, "setGState") ? bindGStateArgument(args) : bindStateArgument(args),
        );
    }
    if (is(index, "save")) {
      if (sourceStack.length >= 64) reject();
      sourceStack.push({ node: sourceNode, matrix: [...ctm], pen: sourcePen });
    } else if (is(index, "restore")) {
      const saved = sourceStack.pop();
      if (!saved) reject();
      sourceNode = saved.node;
      ctm = saved.matrix;
      sourcePen = saved.pen;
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
    if (penPolicy) {
      const one = () => {
        if (!Array.isArray(args) || args.length !== 1) reject();
        return args[0];
      };
      if (is(index, "setLineWidth")) updatePen({ width: widthValue(one()) }, 0, index);
      else if (is(index, "setLineCap"))
        updatePen({ cap: enumValue(one(), ["butt", "round", "square"] as const) }, 1, index);
      else if (is(index, "setLineJoin"))
        updatePen({ join: enumValue(one(), ["miter", "round", "bevel"] as const) }, 2, index);
      else if (is(index, "setMiterLimit")) {
        const miter = finite(one());
        if (miter <= 0) reject();
        updatePen({ miter }, 3, index);
      } else if (is(index, "setDash")) {
        if (!Array.isArray(args) || args.length !== 2) reject();
        updatePen({ dash: dashValue(args[0]), offset: finite(args[1]) }, 4, index);
      } else if (is(index, "setGState")) {
        if (
          !Array.isArray(args) ||
          args.length !== 1 ||
          !Array.isArray(args[0]) ||
          args[0].length > 32
        )
          reject();
        for (const pair of args[0]) {
          if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== "string") reject();
          const [key, value] = pair;
          if (key === "LW") updatePen({ width: widthValue(value) }, 0, index);
          else if (key === "LC")
            updatePen({ cap: enumValue(value, ["butt", "round", "square"] as const) }, 1, index);
          else if (key === "LJ")
            updatePen({ join: enumValue(value, ["miter", "round", "bevel"] as const) }, 2, index);
          else if (key === "ML") {
            const miter = finite(value);
            if (miter <= 0) reject();
            updatePen({ miter }, 3, index);
          } else if (key === "D") {
            if (!Array.isArray(value) || value.length !== 2) reject();
            updatePen({ dash: dashValue(value[0]), offset: finite(value[1]) }, 4, index);
          }
        }
      }
    }
    const clip = clips.get(index);
    if (clip) sourceNode = clip.node;
    if (geometryPolicy && is(index, "constructPath")) {
      if (!Array.isArray(args) || args.length !== 3) reject();
      const op = args[0];
      const matches = (name: string) => typeof OPS[name] === "number" && op === OPS[name];
      const fill = [
        "fill",
        "eoFill",
        "rawFillPath",
        "fillStroke",
        "eoFillStroke",
        "closeFillStroke",
        "closeEOFillStroke",
      ].some(matches);
      const stroke = [
        "stroke",
        "closeStroke",
        "fillStroke",
        "eoFillStroke",
        "closeFillStroke",
        "closeEOFillStroke",
      ].some(matches);
      if (fill || stroke) {
        if (geometry.size >= 10_000) reject();
        const calls: Geometry["calls"] = [];
        if (fill)
          calls.push({
            method: "fill",
            evenodd: ["eoFill", "eoFillStroke", "closeEOFillStroke"].some(matches),
          });
        if (stroke) calls.push({ method: "stroke", evenodd: false });
        const commands = geometryCommands(args);
        const nested = args[1],
          encoded = nested[0],
          bounds = args[2];
        const boundsCopy = bounds === null ? null : [bounds[0], bounds[1], bounds[2], bounds[3]];
        const sourceFunction = sourceFunctions[index];
        geometry.set(index, {
          stable() {
            // Bounds remain source-binding data, never a claim about actual ink.
            if (
              source.fnArray !== sourceFunctions ||
              source.argsArray !== sourceArguments ||
              sourceFunctions.length !== sourceLength ||
              sourceArguments.length !== sourceLength ||
              sourceFunctions[index] !== sourceFunction ||
              sourceArguments[index] !== args ||
              args.length !== 3 ||
              args[0] !== op ||
              args[1] !== nested ||
              nested.length !== 1 ||
              nested[0] !== encoded ||
              args[2] !== bounds
            )
              reject();
            if (
              encoded !== null &&
              (encoded.length !== commands.length ||
                commands.some((value, i) => encoded[i] !== value))
            )
              reject();
            if (
              boundsCopy !== null &&
              (bounds.length !== 4 || boundsCopy.some((value, i) => bounds[i] !== value))
            )
              reject();
          },
          matrix: multiply(view, ctm),
          pen: penPolicy && stroke ? sourcePen : undefined,
          commands,
          calls,
          count: 0,
        });
      } else if (!matches("endPath")) reject();
    }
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
  const Context = realm.CanvasRenderingContext2D as typeof CanvasRenderingContext2D | undefined;
  const penPrototype = penPolicy ? Context?.prototype : undefined;
  if (penPolicy && (!Context || !(context instanceof Context))) reject();
  const penGetters = new Map<string, (this: CanvasRenderingContext2D) => unknown>();
  if (penPolicy)
    for (const key of ["lineWidth", "lineCap", "lineJoin", "miterLimit", "lineDashOffset"]) {
      const getter = Object.getOwnPropertyDescriptor(penPrototype!, key)?.get;
      if (!getter) reject();
      penGetters.set(key, getter);
    }
  const nativeDash = penPrototype?.getLineDash;
  if (penPolicy && typeof nativeDash !== "function") reject();
  const nativeWidthSetter = Object.getOwnPropertyDescriptor(penPrototype ?? {}, "lineWidth")?.set;
  if (penPolicy && !nativeWidthSetter) reject();
  let widthCanvas: HTMLCanvasElement | undefined;
  let widthContext: CanvasRenderingContext2D | undefined;
  const activeWidthOwner = () => {
    if (restored) reject();
    integrity();
  };
  const canonicalWidth = (requested: number): number => {
    activeWidthOwner();
    if (!widthContext) {
      // Reserve even the element's initial default backing size before creation.
      // Only the private 1x1 surface is retained; the rendered source is untouched.
      reservePen(300 * 150 * 4 + 1024);
      const canvas = ownerDocument.createElement("canvas");
      if (canvas === context.canvas) reject();
      let retained = false;
      try {
        activeWidthOwner();
        canvas.width = canvas.height = 1;
        activeWidthOwner();
        const scratch = canvas.getContext("2d");
        activeWidthOwner();
        if (
          !scratch ||
          !(scratch instanceof Context!) ||
          scratch === context ||
          scratch.canvas !== canvas
        )
          reject();
        activeWidthOwner();
        widthCanvas = canvas;
        widthContext = scratch;
        retained = true;
      } finally {
        // A factory can restore the observer before this surface is published.
        if (!retained) canvas.width = canvas.height = 0;
      }
    }
    Reflect.apply(nativeWidthSetter!, widthContext, [requested]);
    activeWidthOwner();
    const canonical = finite(Reflect.apply(penGetters.get("lineWidth")!, widthContext, []));
    activeWidthOwner();
    return canonical;
  };
  const nativePen = (expected: Geometry, observed: Matrix): StrokePen | undefined => {
    if (!penPolicy) return undefined;
    stablePenEnums();
    const declared = expected.pen;
    if (!declared) reject();
    for (const index of declared.bindings) if (index >= 0) stableOperation(index);
    const scale = Math.abs(expected.matrix[0]);
    if (!Number.isFinite(scale) || scale <= 0 || scale !== Math.abs(expected.matrix[3])) reject();
    const scaled = finite(scale * declared.width);
    const multiplier = declared.width === 0 ? 1 / scale : scaled < 1 ? 1 / scaled : 1;
    const expectedWidth = finite((declared.width || 1) * multiplier);
    // Scratch factories may run caller code. Finish that work before sampling
    // the source/native state that authorizes the imminent real paint.
    const createsScratch = !widthContext;
    const canonical = canonicalWidth(expectedWidth);
    expected.stable();
    stableOperation(order);
    // Full dependency revalidation is needed only after external factories run.
    // This visits at most sourceLength (200,000) entries once per observer.
    if (createsScratch)
      for (const index of stateBindings.keys()) if (index <= order) stableOperation(index);
    if (current !== chains[order]) reject();
    const transform = Reflect.apply(getTransform, context, []) as DOMMatrix;
    const actualTransform = matrix([
      transform.a,
      transform.b,
      transform.c,
      transform.d,
      transform.e,
      transform.f,
    ]);
    if (actualTransform.some((value, i) => value !== expected.matrix[i] || value !== observed[i]))
      reject();
    const get = (key: string) => Reflect.apply(penGetters.get(key)!, context, []);
    const actualWidth = finite(get("lineWidth")),
      cap = get("lineCap"),
      join = get("lineJoin"),
      miter = finite(get("miterLimit")),
      offset = finite(get("lineDashOffset"));
    const dash = Reflect.apply(nativeDash!, context, []) as number[];
    if (
      actualWidth !== canonical ||
      cap !== declared.cap ||
      join !== declared.join ||
      miter !== declared.miter ||
      offset !== declared.offset ||
      !Array.isArray(dash) ||
      dash.length !== declared.dash.length ||
      dash.some((v, i) => v !== declared.dash[i])
    )
      reject();
    activeWidthOwner();
    expected.stable();
    stableOperation(order);
    for (const index of declared.bindings) if (index >= 0) stableOperation(index);
    reservePen(1024);
    return Object.freeze({
      sourceLineWidth: declared.width,
      nativeLineWidth: actualWidth,
      sourceTransform: Object.freeze([...expected.matrix]),
      nativeTransform: Object.freeze([...observed]),
      lineCap: declared.cap,
      lineJoin: declared.join,
      miterLimit: miter,
      dash: Object.freeze([...dash]),
      dashOffset: offset,
      minimumDeviceStroke: declared.width === 0 || scaled < 1,
    });
  };
  leases.add(realm);
  const records: SavedDescriptor[] = [];
  const traces = new WeakMap<object, Trace>();
  const boxes = new Map<Node, Bounds>([[root, [0, 0, viewportWidth, viewportHeight]]]);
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
    try {
      if (widthCanvas) widthCanvas.width = widthCanvas.height = 0;
      widthContext = undefined;
      widthCanvas = undefined;
    } catch {
      clean = false;
      mark();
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
              trace.sealed ||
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
          if (geometryPolicy) {
            if (order >= 0) stableOperation(order);
            if (Number.isInteger(index) && index >= 0 && index < sourceLength)
              stableOperation(index);
            const prior = geometry.get(order);
            prior?.stable();
            geometry.get(index)?.stable();
            if (prior && prior.count !== prior.calls.length) reject();
            if (!Number.isInteger(index) || index !== order + 1 || index >= source.fnArray.length)
              reject();
          }
          order = index;
        } catch {
          mark();
          reject();
        }
      },
      verifyGeometryCall(method, args) {
        try {
          integrity();
          const expected = geometry.get(order);
          if (!geometryPolicy || !expected || !Array.isArray(args) || current !== chains[order])
            reject();
          expected.stable();
          const call = expected.calls[expected.count];
          if (
            !call ||
            method !== call.method ||
            args.length !== (call.evenodd ? 2 : 1) ||
            (call.evenodd && args[1] !== "evenodd")
          )
            reject();
          const path = args[0];
          if (!path || typeof path !== "object") reject();
          const trace = traces.get(path);
          if (
            !trace ||
            trace.order !== order ||
            trace.consumed ||
            (expected.path && expected.path !== path)
          )
            reject();
          const commands = trace.commands.flat();
          if (
            commands.length !== expected.commands.length ||
            commands.some((v, i) => v !== expected.commands[i])
          )
            reject();
          const t = Reflect.apply(getTransform, context, []) as DOMMatrix;
          const observed = matrix([t.a, t.b, t.c, t.d, t.e, t.f]);
          if (observed.some((v, i) => v !== expected.matrix[i])) reject();
          const pen = method === "stroke" ? nativePen(expected, observed) : undefined;
          expected.path = path;
          trace.sealed = true;
          const callOrdinal = expected.count++;
          const result: {
            operatorOrder: number;
            callOrdinal: number;
            kind: "geometry-fill" | "geometry-stroke";
            geometry?: StrokeGeometry;
          } = {
            operatorOrder: order,
            callOrdinal,
            kind: method === "fill" ? "geometry-fill" : "geometry-stroke",
          };
          if (method === "stroke") {
            const segments: SourceSegment[] = [];
            let first: [number, number] | undefined, previous: [number, number] | undefined;
            const point = (x: number, y: number): [number, number] => [
              finite(
                (expected.matrix[0] * x + expected.matrix[2] * y + expected.matrix[4]) /
                  viewportWidth,
              ),
              finite(
                (expected.matrix[1] * x + expected.matrix[3] * y + expected.matrix[5]) /
                  viewportHeight,
              ),
            ];
            for (let i = 0; i < expected.commands.length;) {
              const op = expected.commands[i++];
              const next =
                op === 4 ? first! : point(expected.commands[i++], expected.commands[i++]);
              if (op === 0) first = next;
              else {
                if (!previous || !next) reject();
                segments.push(
                  Object.freeze({
                    segmentOrdinal: segments.length,
                    x0: previous[0],
                    y0: previous[1],
                    x1: next[0],
                    y1: next[1],
                  }),
                );
              }
              previous = next;
            }
            // Preserve the enumerable scalar authorization shape for existing
            // consumers. Native owner forwards this owned sideband separately.
            Object.defineProperty(result, "geometry", {
              value: Object.freeze({
                segments: Object.freeze(segments),
                ...(pen === undefined ? {} : { pen }),
              }),
            });
          }
          return Object.freeze(result);
        } catch {
          mark();
          return reject();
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
          if (geometryPolicy)
            for (let index = 0; index < sourceLength; index++) stableOperation(index);
          if (geometryPolicy)
            for (const expected of geometry.values()) {
              expected.stable();
              if (expected.count !== expected.calls.length) reject();
            }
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
