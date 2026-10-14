/** Numeric PDF geometry only. No text, resource IDs, or document metadata escape here. */
type BBox = [number, number, number, number];
type Matrix = [number, number, number, number, number, number];
type Point = [number, number];
export type ImageBox = {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  kind: "image" | "mask" | "unresolved";
};
export type PageRule = { x0: number; y0: number; x1: number; y1: number };
export type PageStructure = {
  images: ImageBox[];
  rules: PageRule[];
  /** Bounding boxes are opaque-paint candidates; hazards can invalidate them. */
  paints: { bbox: BBox; order: number }[];
  hazards: { bbox: BBox; reason: string }[];
  textPaints?: { bbox: BBox; order: number; visible: boolean }[];
};
type OperatorList = { fnArray: readonly unknown[]; argsArray: readonly unknown[] };
type Viewport = { page: number; width: number; height: number; transform: ArrayLike<number> };
type BBoxReader = {
  readonly length?: number;
  isEmpty(index: number): boolean;
  minX(index: number): number;
  minY(index: number): number;
  maxX(index: number): number;
  maxY(index: number): number;
};
type State = { ctm: Matrix | null; uncertain: boolean; textMode: number; clip: BBox };
type Frame = { kind: "save" | "form" | "group" | "marked" | "compat" | "annotation"; state: State };
const PAGE: BBox = [0, 0, 1, 1];
const EPSILON = 1e-9;
const MAX_OPERATIONS = 200_000;
const MAX_PATH_VALUES = 1_000_000;
const MAX_STACK = 128;
const MAX_OUTPUTS = 200_000;
const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1e12;
function numbers(value: unknown, length: number): number[] | null {
  if (!Array.isArray(value) && !(ArrayBuffer.isView(value) && !(value instanceof DataView)))
    return null;
  const array = value as ArrayLike<unknown>;
  if (array.length !== length) return null;
  const result = Array.from(array);
  return result.every(finite) ? (result as number[]) : null;
}
const matrix = (value: unknown): Matrix | null => numbers(value, 6) as Matrix | null;
const multiply = (a: Matrix, b: Matrix): Matrix | null =>
  matrix([
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ]);
const point = (m: Matrix, x: number, y: number): Point => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];
const axisAligned = (m: Matrix) =>
  Math.abs(m[0] * m[3] - m[1] * m[2]) > EPSILON &&
  ((Math.abs(m[1]) < EPSILON && Math.abs(m[2]) < EPSILON) ||
    (Math.abs(m[0]) < EPSILON && Math.abs(m[3]) < EPSILON));
const contains = (outer: BBox, inner: BBox) =>
  inner[0] >= outer[0] - EPSILON &&
  inner[1] >= outer[1] - EPSILON &&
  inner[0] + inner[2] <= outer[0] + outer[2] + EPSILON &&
  inner[1] + inner[3] <= outer[1] + outer[3] + EPSILON;
function validBox(box: BBox, allowLine = false) {
  return (
    box.every(finite) &&
    box[2] >= 0 &&
    box[3] >= 0 &&
    (allowLine || (box[2] > 0 && box[3] > 0)) &&
    contains(PAGE, box)
  );
}

/** PDF.js v6 constructPath data is [paintOp, [encoded DrawOPS], min/max bounds]. */
export function collectPageStructure(
  operatorList: OperatorList,
  viewport: Viewport,
  OPS: Readonly<Record<string, number>>,
  bboxReader?: BBoxReader | null,
): PageStructure {
  const result: PageStructure = { images: [], rules: [], paints: [], hazards: [] };
  if (bboxReader) result.textPaints = [];
  const hazard = (reason: string, bbox: BBox = PAGE) => {
    if (result.hazards.length < MAX_OUTPUTS) result.hazards.push({ bbox: [...bbox], reason });
  };
  const viewportMatrix = matrix(viewport?.transform);
  if (
    !viewport ||
    !Number.isInteger(viewport.page) ||
    viewport.page < 1 ||
    !finite(viewport.width) ||
    !finite(viewport.height) ||
    viewport.width <= 0 ||
    viewport.height <= 0 ||
    !viewportMatrix ||
    !axisAligned(viewportMatrix) ||
    !Array.isArray(operatorList?.fnArray) ||
    !Array.isArray(operatorList?.argsArray) ||
    operatorList.fnArray.length !== operatorList.argsArray.length ||
    operatorList.fnArray.length > MAX_OPERATIONS
  ) {
    hazard("invalid_page_structure");
    return result;
  }
  let state: State = { ctm: [1, 0, 0, 1, 0, 0], uncertain: false, textMode: 0, clip: [...PAGE] };
  const stack: Frame[] = [];
  let pathValues = 0;
  let outputs = 0;
  let brokenStack = false;
  const is = (op: unknown, name: string) => typeof OPS[name] === "number" && op === OPS[name];
  const any = (op: unknown, names: readonly string[]) => names.some((name) => is(op, name));
  const transform = () => state.ctm && multiply(viewportMatrix, state.ctm);
  const boxFromBounds = (value: unknown): BBox | null => {
    const bounds = numbers(value, 4);
    const m = transform();
    if (!bounds || !m || bounds[0] > bounds[2] || bounds[1] > bounds[3]) return null;
    const corners = [
      point(m, bounds[0], bounds[1]),
      point(m, bounds[2], bounds[1]),
      point(m, bounds[2], bounds[3]),
      point(m, bounds[0], bounds[3]),
    ];
    const xs = corners.map((p) => p[0] / viewport.width);
    const ys = corners.map((p) => p[1] / viewport.height);
    const x = Math.min(...xs),
      y = Math.min(...ys);
    const bbox: BBox = [x, y, Math.max(...xs) - x, Math.max(...ys) - y];
    return validBox(bbox, true) ? bbox : null;
  };
  const trusted = () => {
    const m = transform();
    return !brokenStack && !state.uncertain && !!m && axisAligned(m);
  };
  const push = (kind: Frame["kind"]) => {
    if (stack.length >= MAX_STACK) {
      hazard("stack_limit");
      brokenStack = true;
      state.uncertain = true;
      return;
    }
    stack.push({ kind, state: { ...state, clip: [...state.clip] } });
  };
  const pop = (kind: Frame["kind"]) => {
    if (stack.at(-1)?.kind !== kind) {
      hazard("unbalanced_stack");
      brokenStack = true;
      state.uncertain = true;
      return;
    }
    const previous = stack.pop()!.state;
    // Marked-content/compatibility scopes do not save the canvas graphics state.
    // Their unmodeled visibility remains uncertain, but their CTM must persist.
    if (kind !== "marked" && kind !== "compat") state = previous;
  };
  const applyTransform = (value: unknown) => {
    const m = matrix(value);
    state.ctm = m && state.ctm ? multiply(state.ctm, m) : null;
    if (!state.ctm || !axisAligned(state.ctm)) hazard("unsupported_transform");
  };
  const fills = [
    "fill",
    "eoFill",
    "fillStroke",
    "eoFillStroke",
    "closeFillStroke",
    "closeEOFillStroke",
    "rawFillPath",
  ];
  const strokes = [
    "stroke",
    "closeStroke",
    "fillStroke",
    "eoFillStroke",
    "closeFillStroke",
    "closeEOFillStroke",
  ];
  const closes = ["closeStroke", "closeFillStroke", "closeEOFillStroke"];
  const textOps = ["showText", "showSpacedText", "nextLineShowText", "nextLineSetSpacingShowText"];
  const ordinaryImages = ["paintImageXObject", "paintInlineImageXObject"];
  const masks = ["paintImageMaskXObject", "paintSolidColorImageMask"];
  const uncertainImages = [
    "paintImageXObjectRepeat",
    "paintImageMaskXObjectRepeat",
    "paintImageMaskXObjectGroup",
    "paintInlineImageXObjectGroup",
    "paintXObject",
  ];
  const passive = [
    "dependency",
    "setLineWidth",
    "setLineCap",
    "setLineJoin",
    "setMiterLimit",
    "setDash",
    "setRenderingIntent",
    "setFlatness",
    "beginText",
    "endText",
    "setCharSpacing",
    "setWordSpacing",
    "setHScale",
    "setLeading",
    "setFont",
    "setTextRise",
    "moveText",
    "setLeadingMoveText",
    "setTextMatrix",
    "nextLine",
    "setCharWidth",
    "setCharWidthAndBounds",
    "setStrokeColorSpace",
    "setFillColorSpace",
    "setStrokeColor",
    "setFillColor",
    "setStrokeGray",
    "setFillGray",
    "setStrokeRGBColor",
    "setFillRGBColor",
    "setStrokeCMYKColor",
    "setFillCMYKColor",
    "markPoint",
    "markPointProps",
    "endPath",
    "setStrokeTransparent",
  ];
  const readTextBox = (order: number): BBox | null => {
    if (!bboxReader) return null;
    try {
      if (bboxReader.length !== undefined && order >= bboxReader.length) return null;
      if (bboxReader.isEmpty(order)) return null;
      const x = bboxReader.minX(order),
        y = bboxReader.minY(order);
      const box: BBox = [x, y, bboxReader.maxX(order) - x, bboxReader.maxY(order) - y];
      return validBox(box) ? box : null;
    } catch {
      return null;
    }
  };
  for (let order = 0; order < operatorList.fnArray.length; order++) {
    if (outputs >= MAX_OUTPUTS || result.hazards.length >= MAX_OUTPUTS) {
      hazard("output_limit");
      brokenStack = true;
      break;
    }
    const op = operatorList.fnArray[order];
    const rawArgs = operatorList.argsArray[order];
    const args = Array.isArray(rawArgs) ? rawArgs : [];
    if (!Number.isInteger(op) || !Array.isArray(rawArgs)) {
      hazard("invalid_operator");
      state.uncertain = true;
    } else if (is(op, "save")) push("save");
    else if (is(op, "restore")) pop("save");
    else if (is(op, "transform")) applyTransform(args);
    else if (is(op, "paintFormXObjectBegin")) {
      push("form");
      if (args[0] != null) applyTransform(args[0]);
      if (args[1] != null) {
        const clip = boxFromBounds(args[1]);
        if (!clip || !trusted()) {
          hazard("unsupported_form_clip");
          state.uncertain = true;
        } else {
          const x = Math.max(clip[0], state.clip[0]),
            y = Math.max(clip[1], state.clip[1]);
          state.clip = [
            x,
            y,
            Math.max(0, Math.min(clip[0] + clip[2], state.clip[0] + state.clip[2]) - x),
            Math.max(0, Math.min(clip[1] + clip[3], state.clip[1] + state.clip[3]) - y),
          ];
        }
      }
    } else if (is(op, "paintFormXObjectEnd")) pop("form");
    else if (
      any(op, [
        "beginGroup",
        "beginMarkedContent",
        "beginMarkedContentProps",
        "beginCompat",
        "beginAnnotation",
      ])
    ) {
      push(
        is(op, "beginGroup")
          ? "group"
          : is(op, "beginCompat")
            ? "compat"
            : is(op, "beginAnnotation")
              ? "annotation"
              : "marked",
      );
      state.uncertain = true;
      hazard("unsupported_nesting");
    } else if (any(op, ["endGroup", "endMarkedContent", "endCompat", "endAnnotation"])) {
      pop(
        is(op, "endGroup")
          ? "group"
          : is(op, "endCompat")
            ? "compat"
            : is(op, "endAnnotation")
              ? "annotation"
              : "marked",
      );
    } else if (any(op, [...ordinaryImages, ...masks, ...uncertainImages])) {
      const bbox = boxFromBounds([0, 0, 1, 1]);
      const dimensions = is(op, "paintImageXObject")
        ? [args[1], args[2]]
        : is(op, "paintInlineImageXObject") && args[0] && typeof args[0] === "object"
          ? [(args[0] as { width?: unknown }).width, (args[0] as { height?: unknown }).height]
          : null;
      const validResource =
        !any(op, ordinaryImages) ||
        (!!dimensions &&
          dimensions.every((v) => finite(v) && Number.isInteger(v) && v > 0 && v <= 1e8));
      const resolved =
        bbox &&
        validBox(bbox) &&
        trusted() &&
        contains(state.clip, bbox) &&
        validResource &&
        !any(op, uncertainImages);
      const kind = resolved ? (any(op, masks) ? "mask" : "image") : "unresolved";
      // Repeated/grouped operators can paint beyond the CTM's unit square.
      const knownBounds = !state.uncertain && !any(op, uncertainImages) && validResource;
      const [x, y, width, height] = knownBounds && bbox && validBox(bbox) ? bbox : PAGE;
      result.images.push({ page: viewport.page, x, y, width, height, kind });
      outputs++;
      if (kind !== "image")
        hazard(kind === "mask" ? "image_mask" : "unresolved_image", [x, y, width, height]);
    } else if (is(op, "setTextRenderingMode")) {
      const mode = args[0];
      if (Number.isInteger(mode) && typeof mode === "number" && mode >= 0 && mode <= 7)
        state.textMode = mode;
      else {
        hazard("invalid_text_render_mode");
        state.textMode = 3;
        state.uncertain = true;
      }
    } else if (any(op, textOps)) {
      const visible = state.textMode !== 3 && state.textMode !== 7;
      const bbox = readTextBox(order);
      if (bboxReader) {
        result.textPaints!.push({ bbox: bbox ?? [...PAGE], order, visible });
        outputs++;
        if (!bbox) hazard("unresolved_text_bbox");
      }
      if (!visible) hazard("hidden_text", bbox ?? PAGE);
      if (state.textMode >= 4) {
        hazard("text_clip", bbox ?? PAGE);
        state.uncertain = true;
      }
    } else if (is(op, "constructPath")) {
      const paintOp = args[0],
        bbox = boxFromBounds(args[2]);
      const encoded = Array.isArray(args[1]) ? args[1][0] : null;
      const data =
        Array.isArray(encoded) || (ArrayBuffer.isView(encoded) && !(encoded instanceof DataView))
          ? (encoded as ArrayLike<unknown>)
          : null;
      let valid = !!data && data.length <= MAX_PATH_VALUES;
      pathValues += data?.length ?? 0;
      if (pathValues > MAX_PATH_VALUES) {
        hazard("path_limit");
        brokenStack = true;
        break;
      }
      const segments: [Point, Point][] = [];
      let first: Point | null = null,
        current: Point | null = null;
      let moves = 0,
        curved = false,
        closed = false;
      if (valid && data)
        for (let i = 0; i < data.length;) {
          const code = data[i++];
          if (code === 4) {
            if (!current || !first) {
              valid = false;
              break;
            }
            segments.push([current, first]);
            current = first;
            closed = true;
          } else if (code === 0 || code === 1 || code === 2 || code === 3) {
            const count = code === 2 ? 6 : code === 3 ? 4 : 2;
            const coords: number[] = [];
            for (let n = 0; n < count; n++) {
              const value = data[i++];
              if (!finite(value)) {
                valid = false;
                break;
              }
              coords.push(value);
            }
            if (!valid) break;
            const next: Point = [coords[count - 2], coords[count - 1]];
            if (code === 0) {
              first = next;
              moves++;
              closed = false;
            } else if (!current) {
              valid = false;
              break;
            } else if (code === 1) segments.push([current, next]);
            else curved = true;
            current = next;
          } else {
            valid = false;
            break;
          }
        }
      if ((any(paintOp, closes) || any(paintOp, fills)) && current && first && !closed) {
        segments.push([current, first]);
        closed = true;
      }
      const m = transform();
      const geometryKnown =
        valid && !curved && !!bbox && !!m && trusted() && contains(state.clip, bbox);
      if (!valid || !bbox) hazard("invalid_path", bbox ?? PAGE);
      if (curved) hazard("curved_path", bbox ?? PAGE);
      if (!trusted() || (bbox && !contains(state.clip, bbox)))
        hazard("unresolved_path", bbox ?? PAGE);
      const normalizedSegments = m
        ? segments.map(([a, b]) => {
            const p = point(m, a[0], a[1]),
              q = point(m, b[0], b[1]);
            return [
              [p[0] / viewport.width, p[1] / viewport.height],
              [q[0] / viewport.width, q[1] / viewport.height],
            ] as [Point, Point];
          })
        : [];
      const segmentsValid = normalizedSegments.every(
        ([a, b]) =>
          validBox(
            [
              Math.min(a[0], b[0]),
              Math.min(a[1], b[1]),
              Math.abs(a[0] - b[0]),
              Math.abs(a[1] - b[1]),
            ],
            true,
          ) &&
          !!bbox &&
          contains(bbox, [a[0], a[1], 0, 0]) &&
          contains(bbox, [b[0], b[1], 0, 0]),
      );
      if (!segmentsValid) hazard("invalid_path_bounds", bbox ?? PAGE);
      if (any(paintOp, strokes) && geometryKnown && segmentsValid)
        for (const [a, b] of normalizedSegments) {
          if (Math.abs(a[0] - b[0]) >= EPSILON && Math.abs(a[1] - b[1]) >= EPSILON) continue;
          if (Math.abs(a[0] - b[0]) < EPSILON && Math.abs(a[1] - b[1]) < EPSILON) continue;
          if (outputs++ >= MAX_OUTPUTS) {
            brokenStack = true;
            hazard("output_limit");
            break;
          }
          const reverse = a[0] > b[0] || (Math.abs(a[0] - b[0]) < EPSILON && a[1] > b[1]);
          const [p, q] = reverse ? [b, a] : [a, b];
          result.rules.push({ x0: p[0], y0: p[1], x1: q[0], y1: q[1] });
        }
      if (any(paintOp, fills)) {
        result.paints.push({ bbox: bbox && validBox(bbox) ? bbox : [...PAGE], order });
        outputs++;
        const corner = (p: Point) => {
          if (!bbox) return -1;
          const x =
            Math.abs(p[0] - bbox[0]) < EPSILON
              ? 0
              : Math.abs(p[0] - bbox[0] - bbox[2]) < EPSILON
                ? 1
                : -1;
          const y =
            Math.abs(p[1] - bbox[1]) < EPSILON
              ? 0
              : Math.abs(p[1] - bbox[1] - bbox[3]) < EPSILON
                ? 1
                : -1;
          return x < 0 || y < 0 ? -1 : x + 2 * y;
        };
        const corners = normalizedSegments.map(([a]) => corner(a));
        const rectangle =
          geometryKnown &&
          segmentsValid &&
          moves === 1 &&
          segments.length === 4 &&
          corners.every((c) => c >= 0) &&
          new Set(corners).size === 4 &&
          normalizedSegments.every(
            ([a, b]) =>
              corner(b) >= 0 &&
              (Math.abs(a[0] - b[0]) < EPSILON || Math.abs(a[1] - b[1]) < EPSILON),
          ) &&
          (closed || any(paintOp, closes));
        if (!rectangle) hazard("unresolved_fill", bbox ?? PAGE);
      } else if (!any(paintOp, strokes) && !is(paintOp, "endPath"))
        hazard("unsupported_path_paint", bbox ?? PAGE);
    } else if (
      any(op, [
        ...fills,
        ...strokes,
        "moveTo",
        "lineTo",
        "curveTo",
        "curveTo2",
        "curveTo3",
        "closePath",
        "rectangle",
      ])
    ) {
      // Legacy paths and cached Path2D objects cannot be inspected without a renderer.
      hazard("unsupported_path");
      if (any(op, fills)) {
        result.paints.push({ bbox: [...PAGE], order });
        outputs++;
      }
    } else if (is(op, "setGState")) {
      // PDF.js sends processed graphics-state pairs, not a PDF dictionary.
      // Only state that cannot change paint visibility or geometry is benign.
      const entries = args[0];
      const benign =
        Array.isArray(entries) &&
        entries.length <= 64 &&
        entries.every((entry) => {
          if (!Array.isArray(entry) || entry.length !== 2) return false;
          const [key, value] = entry;
          if (["LW", "LC", "LJ", "ML", "FL"].includes(key)) return finite(value);
          if (key === "D")
            return (
              Array.isArray(value) &&
              value.length === 2 &&
              Array.isArray(value[0]) &&
              value[0].length <= 256 &&
              value[0].every(finite) &&
              finite(value[1])
            );
          if (key === "CA" || key === "ca") return value === 1;
          if (key === "BM") return value === "source-over";
          if (key === "SMask" || key === "TR") return value === null || value === false;
          if (key === "Font" || key === "RI") return true;
          return false;
        });
      if (!benign) {
        hazard("unsupported_graphics_state");
        state.uncertain = true;
      }
    } else if (
      any(op, [
        "clip",
        "eoClip",
        "setFillTransparent",
        "setFillColorN",
        "setStrokeColorN",
        "shadingFill",
      ])
    ) {
      hazard("unsupported_graphics_state");
      state.uncertain = true;
      if (is(op, "shadingFill")) {
        result.paints.push({ bbox: [...PAGE], order });
        outputs++;
      }
    } else if (!any(op, passive)) {
      hazard("unsupported_operator");
      state.uncertain = true;
    }
  }
  if (stack.length || brokenStack) {
    hazard("unbalanced_or_truncated_structure");
    result.rules = [];
    for (const image of result.images) image.kind = "unresolved";
  }
  return result;
}
