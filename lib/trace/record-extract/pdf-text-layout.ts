import type { TextItem } from "./layout";

type Matrix = [number, number, number, number, number, number];
type Operators = { fnArray: readonly unknown[]; argsArray: readonly unknown[] };
type Viewport = { width: number; height: number; transform: ArrayLike<number> };
export type TextLayoutFont = {
  fontMatrix: ArrayLike<number>;
  vertical: false;
  isType3Font: false;
  remeasure?: false;
  isInvalidPDFjsFont?: false;
  missingFile?: false;
};
type PaintProof = { order: number; visible: boolean; bbox: readonly number[] };
export type TextLayoutItem = TextItem & { operatorOrder: number };
/** Source-declared arithmetic only, not natural-font or pixel-contribution proof. */
export type SourceGlyphSlot = Readonly<{
  rawIndex: number;
  glyphWidth: number;
  origin: readonly [number, number];
  advance: readonly [number, number];
  end?: readonly [number, number];
  tjBefore: readonly Readonly<{ rawIndex: number; value: number; textDelta: number }>[];
  state: Readonly<{
    fontRef: string;
    fontSize: number;
    fontMatrix: readonly number[];
    deviceTextMatrix: readonly number[];
    hscale: number;
    charSpacing: number;
    wordSpacing: number;
    rise: number;
    mode: number;
    fillAlpha: number;
    strokeAlpha: number;
  }>;
}>;
type ExpectedGlyphCommon = {
  operatorOrder: number;
  glyphOrdinal: number;
  fontRef: string;
  unicode: string;
  fontSize: number;
  baseline: [number, number];
  readonly slot: SourceGlyphSlot;
};
export type ExpectedGlyph = ExpectedGlyphCommon &
  (
    | { kind: "fill"; callOrdinal: number; fontChar: string }
    | {
        kind: "no-draw-whitespace";
        callOrdinal: null;
        reason: "pdfjs-isInFont-false";
      }
  );
export type ExpectedPaint = { kind: "fill" | "stroke"; callOrdinal: number };
export type ExpectedStrokeState = {
  lineWidth: number;
  lineCap: "butt" | "round" | "square";
  lineJoin: "miter" | "round" | "bevel";
  miterLimit: number;
};
export type ExpectedPaintGlyph = ExpectedGlyphCommon &
  (
    | {
        kind: "paint";
        fontChar: string;
        paints: ExpectedPaint[];
        strokeState?: ExpectedStrokeState;
      }
    | { kind: "no-draw-whitespace"; callOrdinal: null; reason: "pdfjs-isInFont-false"; paints: [] }
  );
type PaintOptions = {
  supportedPaints: "fill-and-stroke";
  onExpectedGlyph(glyph: ExpectedPaintGlyph): void;
};
type Font = { matrix: Matrix; reference: string };
type State = {
  ctm: Matrix;
  textMatrix: Matrix;
  font: Font | null;
  fontSize: number;
  x: number;
  y: number;
  lineX: number;
  lineY: number;
  charSpacing: number;
  wordSpacing: number;
  hscale: number;
  rise: number;
  leading: number;
  mode: number;
  fillAlpha: number;
  strokeAlpha: number;
  lineWidth: number;
  lineCap: number;
  lineJoin: number;
  miterLimit: number;
  dash: number[];
  dashPhase: number;
};
const LIMIT = 50_000;
const ERROR = "PDF_TEXT_LAYOUT_NOT_VERIFIED";
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
function fail(): never {
  throw new Error(ERROR);
}
const number = (value: unknown): number => {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > 1e12) fail();
  return value as number;
};
function matrix(value: unknown, viewport = false): Matrix {
  if (!Array.isArray(value) && !(ArrayBuffer.isView(value) && !(value instanceof DataView))) fail();
  const input = value as ArrayLike<unknown>;
  if (input.length !== 6) fail();
  const m = Array.from(input, number) as Matrix;
  // The supplied viewport has the normal PDF-to-screen vertical flip. All
  // replayed document matrices must preserve horizontal positive direction.
  if (m[0] <= 0 || (viewport ? m[3] >= 0 : m[3] <= 0) || m[1] !== 0 || m[2] !== 0) fail();
  return m;
}
const multiply = (a: Matrix, b: Matrix, viewport = false): Matrix =>
  matrix(
    [
      a[0] * b[0] + a[2] * b[1],
      a[1] * b[0] + a[3] * b[1],
      a[0] * b[2] + a[2] * b[3],
      a[1] * b[2] + a[3] * b[3],
      a[0] * b[4] + a[2] * b[5] + a[4],
      a[1] * b[4] + a[3] * b[5] + a[5],
    ],
    viewport,
  );
const invalidUnicode =
  /[\u0000-\u0008\u000E-\u001F\u007F-\u009F\uD800-\uDFFF\uFFFD\uE000-\uF8FF\u{F0000}-\u{FFFFD}\u{100000}-\u{10FFFD}]/u;

/** Replay supported horizontal text advances, independently of broad ink bboxes.
 * Drawing geometry/occlusion remains the caller's separate structure check.
 * An unsupported state aborts the whole call without returning partial items.
 * Expected-glyph callbacks are provisional: discard every emitted event if the
 * call throws. Even a successful replay is not proof of rendered glyph ink.
 */
export function collectTextLayouts(
  source: Operators,
  viewport: Viewport,
  OPS: Readonly<Record<string, number>>,
  resolveFont: (reference: string) => unknown,
  textPaints: readonly PaintProof[],
  expected?: ((glyph: ExpectedGlyph) => void) | PaintOptions,
): TextLayoutItem[] {
  try {
    const strokePolicy =
      !!expected && typeof expected === "object" && expected.supportedPaints === "fill-and-stroke";
    if (
      expected !== undefined &&
      typeof expected !== "function" &&
      (!strokePolicy || typeof expected.onExpectedGlyph !== "function")
    )
      fail();
    const onExpectedGlyph = (
      typeof expected === "function" ? expected : expected?.onExpectedGlyph
    ) as ((glyph: ExpectedGlyph | ExpectedPaintGlyph) => void) | undefined;
    if (
      !Array.isArray(source?.fnArray) ||
      !Array.isArray(source?.argsArray) ||
      source.fnArray.length !== source.argsArray.length ||
      source.fnArray.length > 200_000 ||
      !OPS ||
      typeof resolveFont !== "function" ||
      (onExpectedGlyph !== undefined && typeof onExpectedGlyph !== "function") ||
      !Array.isArray(textPaints) ||
      textPaints.length > LIMIT
    )
      fail();
    const width = number(viewport?.width),
      height = number(viewport?.height);
    if (width <= 0 || height <= 0) fail();
    const view = matrix(viewport.transform, true);
    const is = (op: unknown, name: string) => typeof OPS[name] === "number" && op === OPS[name];
    const any = (op: unknown, names: readonly string[]) => names.some((name) => is(op, name));
    const proofs = new Map<number, PaintProof>();
    for (const proof of textPaints) {
      if (
        !proof ||
        !Number.isInteger(proof.order) ||
        proof.order < 0 ||
        proof.order >= source.fnArray.length ||
        !is(source.fnArray[proof.order], "showText") ||
        typeof proof.visible !== "boolean" ||
        proofs.has(proof.order)
      )
        fail();
      proofs.set(proof.order, proof);
    }
    let state: State = {
      ctm: [...IDENTITY],
      textMatrix: [...IDENTITY],
      font: null,
      fontSize: 0,
      x: 0,
      y: 0,
      lineX: 0,
      lineY: 0,
      charSpacing: 0,
      wordSpacing: 0,
      hscale: 1,
      rise: 0,
      leading: 0,
      mode: 0,
      fillAlpha: 1,
      strokeAlpha: 1,
      lineWidth: 1,
      lineCap: 0,
      lineJoin: 0,
      miterLimit: 10,
      dash: [],
      dashPhase: 0,
    };
    const stack: State[] = [];
    const setFont = (args: unknown[]) => {
      if (
        args.length !== 2 ||
        typeof args[0] !== "string" ||
        !args[0].length ||
        args[0].length > 200
      )
        fail();
      const size = number(args[1]);
      if (size <= 0) fail();
      const font = resolveFont(args[0] as string) as Partial<TextLayoutFont> | null;
      if (
        !font ||
        typeof font !== "object" ||
        font.vertical !== false ||
        font.isType3Font !== false ||
        [font.remeasure, font.isInvalidPDFjsFont, font.missingFile].some(
          (flag) => flag !== false && flag !== undefined,
        )
      )
        fail();
      const m = matrix(font!.fontMatrix);
      if (m[4] !== 0 || m[5] !== 0) fail();
      state.font = { matrix: m, reference: args[0] as string };
      state.fontSize = size;
    };
    const move = (x: number, y: number) => {
      state.x = state.lineX = number(state.lineX + x);
      state.y = state.lineY = number(state.lineY + y);
    };
    const strokeStyle = (key: string, value: unknown) => {
      if (key === "D") {
        if (
          !Array.isArray(value) ||
          value.length !== 2 ||
          !Array.isArray(value[0]) ||
          value[0].length > 256
        )
          fail();
        const dash = Array.from(value[0], (entry) => {
          const length = number(entry);
          if (length < 0) fail();
          return length;
        });
        const phase = number(value[1]);
        state.dash = dash;
        state.dashPhase = phase;
        return;
      }
      const v = number(value);
      if (key === "LW" || key === "ML") {
        if (v <= 0) fail();
        if (key === "LW") state.lineWidth = v;
        else state.miterLimit = v;
      } else {
        if (!Number.isInteger(v) || v < 0 || v > 2) fail();
        if (key === "LC") state.lineCap = v;
        else state.lineJoin = v;
      }
    };
    const noArgs = ["save", "restore", "beginText", "endText", "nextLine"];
    const drawing = [
      "dependency",
      "setLineWidth",
      "setLineCap",
      "setLineJoin",
      "setMiterLimit",
      "setDash",
      "setRenderingIntent",
      "setFlatness",
      "moveTo",
      "lineTo",
      "curveTo",
      "curveTo2",
      "curveTo3",
      "closePath",
      "rectangle",
      "stroke",
      "closeStroke",
      "fill",
      "eoFill",
      "fillStroke",
      "eoFillStroke",
      "closeFillStroke",
      "closeEOFillStroke",
      "endPath",
      "clip",
      "eoClip",
      "constructPath",
      "rawFillPath",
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
      "shadingFill",
      "paintImageXObject",
      "paintInlineImageXObject",
      "paintImageMaskXObject",
      "paintImageMaskXObjectGroup",
      "paintInlineImageXObjectGroup",
      "paintImageXObjectRepeat",
      "paintImageMaskXObjectRepeat",
      "paintSolidColorImageMask",
      "markPoint",
      "markPointProps",
      "beginCompat",
      "endCompat",
    ];
    let glyphCount = 0,
      characterCount = 0,
      slotBytes = 0;
    const reserveSlot = (bytes: number) => {
      if (bytes > 64 * 2 ** 20 - slotBytes) fail();
      slotBytes += bytes;
    };
    const result: TextLayoutItem[] = [];
    for (let order = 0; order < source.fnArray.length; order++) {
      const op = source.fnArray[order],
        raw = source.argsArray[order];
      if (!Number.isInteger(op)) fail();
      if (strokePolicy) {
        const name = ["setLineWidth", "setLineCap", "setLineJoin", "setMiterLimit", "setDash"].find(
          (name) => is(op, name),
        );
        if (name) {
          if (!Array.isArray(raw) || raw.length !== (name === "setDash" ? 2 : 1)) fail();
          const key = {
            setLineWidth: "LW",
            setLineCap: "LC",
            setLineJoin: "LJ",
            setMiterLimit: "ML",
            setDash: "D",
          }[name]!;
          strokeStyle(key, name === "setDash" ? raw : raw[0]);
          continue;
        }
      }
      // Known drawing operations do not alter the replayed text state. Their
      // graphics, masks, and clip hazards must already be checked by the caller.
      if (any(op, drawing)) continue;
      const args = Array.isArray(raw) ? raw : raw == null && any(op, noArgs) ? [] : null;
      if (!args) fail();
      if (is(op, "save")) {
        if (args.length || stack.length >= 64) fail();
        stack.push({
          ...state,
          ctm: [...state.ctm],
          textMatrix: [...state.textMatrix],
          dash: [...state.dash],
        });
      } else if (is(op, "restore")) {
        if (args.length || !stack.length) fail();
        state = stack.pop()!;
      } else if (is(op, "transform")) {
        state.ctm = multiply(state.ctm, matrix(args));
      } else if (is(op, "beginText")) {
        if (args.length) fail();
        state.textMatrix = [...IDENTITY];
        state.x = state.y = state.lineX = state.lineY = 0;
      } else if (is(op, "endText")) {
        if (args.length) fail();
      } else if (is(op, "setFont")) setFont(args);
      else if (is(op, "setTextMatrix")) {
        if (args.length !== 1) fail();
        state.textMatrix = matrix(args[0]);
        state.x = state.y = state.lineX = state.lineY = 0;
      } else if (
        any(op, [
          "setCharSpacing",
          "setWordSpacing",
          "setHScale",
          "setTextRise",
          "setLeading",
          "setTextRenderingMode",
        ])
      ) {
        if (args.length !== 1) fail();
        const value = number(args[0]);
        if (is(op, "setCharSpacing")) state.charSpacing = value;
        else if (is(op, "setWordSpacing")) state.wordSpacing = value;
        else if (is(op, "setTextRise")) state.rise = value;
        else if (is(op, "setLeading")) state.leading = -value;
        else if (is(op, "setHScale")) {
          if (value <= 0) fail();
          state.hscale = number(value / 100);
        } else {
          if (!Number.isInteger(value) || value < 0 || value > 2) fail();
          state.mode = value;
        }
      } else if (any(op, ["moveText", "setLeadingMoveText"])) {
        if (args.length !== 2) fail();
        const x = number(args[0]),
          y = number(args[1]);
        if (is(op, "setLeadingMoveText")) state.leading = y;
        move(x, y);
      } else if (is(op, "nextLine")) {
        if (args.length) fail();
        move(0, state.leading);
      } else if (is(op, "setGState")) {
        if (args.length !== 1 || !Array.isArray(args[0]) || args[0].length > 64) fail();
        for (const entry of args[0]) {
          if (!Array.isArray(entry) || entry.length !== 2) fail();
          const [key, value] = entry;
          if (key === "Font") {
            if (!Array.isArray(value)) fail();
            setFont(value);
          } else if (key === "ca" || key === "CA") {
            if (value !== 0 && value !== 1) fail();
            if (key === "ca") state.fillAlpha = value;
            else state.strokeAlpha = value;
          } else if (key === "BM") {
            if (value !== "source-over") fail();
          } else if (key === "SMask" || key === "TR") {
            if (value !== false && value !== null) fail();
          } else if (strokePolicy && ["LW", "LC", "LJ", "ML", "D"].includes(key))
            strokeStyle(key, value);
          else if (["LW", "LC", "LJ", "ML", "FL"].includes(key)) number(value);
          else if (key === "RI") {
            if (typeof value !== "string") fail();
          } else if (key === "D") {
            if (
              !Array.isArray(value) ||
              value.length !== 2 ||
              !Array.isArray(value[0]) ||
              value[0].length > 256
            )
              fail();
            for (const dash of value[0]) number(dash);
            number(value[1]);
          } else fail();
        }
      } else if (is(op, "showText")) {
        if (args.length !== 1 || !Array.isArray(args[0]) || !state.font) fail();
        const glyphs = args[0];
        glyphCount += glyphs.length;
        if (glyphCount > LIMIT) fail();
        let progress = 0,
          left = Infinity,
          right = -Infinity,
          glyphOrdinal = 0,
          callOrdinal = 0;
        const expectedMatrix = onExpectedGlyph
          ? multiply(multiply(view, state.ctm, true), state.textMatrix, true)
          : null;
        const unicode: string[] = [];
        let pendingTJ: Readonly<{ rawIndex: number; value: number; textDelta: number }>[] = [];
        for (let index = 0; index < glyphs.length; index++) {
          const glyph: unknown = glyphs[index];
          if (typeof glyph === "number") {
            const value = number(glyph);
            progress = number(progress - (value * state.fontSize) / 1000);
            if (onExpectedGlyph) {
              reserveSlot(32);
              pendingTJ.push(
                Object.freeze({
                  rawIndex: index,
                  value,
                  textDelta: number(-(value * state.fontSize) / 1000),
                }),
              );
            }
            continue;
          }
          if (!glyph || typeof glyph !== "object") fail();
          const g = glyph as {
            unicode?: unknown;
            fontChar?: unknown;
            width?: unknown;
            isSpace?: unknown;
            isInFont?: unknown;
            accent?: unknown;
          };
          if (typeof g.unicode !== "string" || !g.unicode.length) fail();
          const text = g.unicode as string;
          characterCount += text.length;
          if (
            characterCount > LIMIT ||
            invalidUnicode.test(text) ||
            (g.accent !== null && g.accent !== undefined) ||
            typeof g.isSpace !== "boolean"
          )
            fail();
          const blank = !text.trim(),
            glyphWidth = number(g.width);
          if (
            glyphWidth < 0 ||
            (!blank && (glyphWidth === 0 || g.isInFont !== true)) ||
            (blank && g.isInFont !== true && g.isInFont !== false)
          )
            fail();
          const advance = number(glyphWidth * state.fontSize * state.font!.matrix[0]);
          const start = number(state.x + state.hscale * progress);
          const end = number(start + state.hscale * advance);
          left = Math.min(left, start, end);
          right = Math.max(right, start, end);
          if (onExpectedGlyph && expectedMatrix) {
            const noDraw = blank && g.isInFont === false,
              fontChar = g.fontChar;
            if (
              (!strokePolicy && state.mode !== 0) ||
              state.fillAlpha !== 1 ||
              (strokePolicy && state.strokeAlpha !== 1) ||
              (!noDraw && g.isInFont !== true) ||
              typeof fontChar !== "string" ||
              fontChar.length > 2 ||
              (fontChar.length === 0 ? !noDraw : Array.from(fontChar).length !== 1)
            )
              fail();
            const scalar = (fontChar as string).codePointAt(0);
            if (scalar !== undefined && scalar >= 0xd800 && scalar <= 0xdfff) fail();
            // Each TJ entry is attached only to the next glyph, never copied
            // cumulatively into every later slot. Existing glyphCount bounds
            // glyphs plus numeric TJ entries; this is an additional byte cap.
            reserveSlot(512 + 48 + state.font!.reference.length * 2);
            const origin: [number, number] = [
              number(expectedMatrix[0] * start + expectedMatrix[4]),
              number(expectedMatrix[3] * number(state.y + state.rise) + expectedMatrix[5]),
            ];
            const slot: SourceGlyphSlot = Object.freeze({
              rawIndex: index,
              glyphWidth,
              origin: Object.freeze([...origin]) as readonly [number, number],
              // Preserve the next-origin arithmetic path before Tc/Tw/TJ. The
              // legacy bbox endpoint and actual progress update stay independent.
              end: Object.freeze([
                number(
                  expectedMatrix[0] * number(state.x + state.hscale * number(progress + advance)) +
                    expectedMatrix[4],
                ),
                origin[1],
              ]) as readonly [number, number],
              advance: Object.freeze([
                number(expectedMatrix[0] * number(state.hscale * advance)) || 0,
                number(expectedMatrix[1] * number(state.hscale * advance)) || 0,
              ]) as readonly [number, number],
              tjBefore: Object.freeze(pendingTJ),
              state: Object.freeze({
                fontRef: state.font!.reference,
                fontSize: state.fontSize,
                fontMatrix: Object.freeze([...state.font!.matrix]),
                deviceTextMatrix: Object.freeze([...expectedMatrix]),
                hscale: state.hscale,
                charSpacing: state.charSpacing,
                wordSpacing: state.wordSpacing,
                rise: state.rise,
                mode: state.mode,
                fillAlpha: state.fillAlpha,
                strokeAlpha: state.strokeAlpha,
              }),
            });
            pendingTJ = [];
            const publish = (event: ExpectedGlyph | ExpectedPaintGlyph) => {
              // Keep legacy enumerable event shape; slot is an explicitly read,
              // immutable sideband and does not grant observer admission.
              // Future observer consumers must copy slot explicitly: spreading
              // this event intentionally preserves only its legacy fields.
              Object.defineProperty(event, "slot", {
                value: slot,
                enumerable: false,
                writable: false,
                configurable: false,
              });
              onExpectedGlyph(event);
            };
            const common: ExpectedGlyphCommon = {
              operatorOrder: order,
              glyphOrdinal: glyphOrdinal++,
              fontRef: state.font!.reference,
              unicode: text,
              fontSize: state.fontSize,
              baseline: origin,
              slot,
            };
            if (strokePolicy) {
              if (noDraw)
                publish({
                  ...common,
                  kind: "no-draw-whitespace",
                  callOrdinal: null,
                  reason: "pdfjs-isInFont-false",
                  paints: [],
                });
              else {
                const paints: ExpectedPaint[] = [];
                if (state.mode === 0 || state.mode === 2)
                  paints.push({ kind: "fill", callOrdinal: callOrdinal++ });
                if (state.mode === 1 || state.mode === 2)
                  paints.push({ kind: "stroke", callOrdinal: callOrdinal++ });
                if (!paints.length || callOrdinal > 100_000) fail();
                const event: ExpectedPaintGlyph = {
                  ...common,
                  kind: "paint",
                  fontChar: fontChar as string,
                  paints,
                };
                if (state.mode !== 0) {
                  if (state.dash.length !== 0 || state.dashPhase !== 0) fail();
                  const textScale = Math.hypot(state.textMatrix[0], state.textMatrix[1]);
                  const lineWidth = number(
                    state.lineWidth /
                      textScale /
                      (state.fontSize / Math.max(16, Math.min(100, state.fontSize))),
                  );
                  if (lineWidth <= 0) fail();
                  event.strokeState = {
                    lineWidth,
                    lineCap: ["butt", "round", "square"][
                      state.lineCap
                    ] as ExpectedStrokeState["lineCap"],
                    lineJoin: ["miter", "round", "bevel"][
                      state.lineJoin
                    ] as ExpectedStrokeState["lineJoin"],
                    miterLimit: state.miterLimit,
                  };
                }
                publish(event);
              }
            } else
              publish(
                noDraw
                  ? {
                      ...common,
                      kind: "no-draw-whitespace",
                      callOrdinal: null,
                      reason: "pdfjs-isInFont-false",
                    }
                  : {
                      ...common,
                      kind: "fill",
                      callOrdinal: callOrdinal++,
                      fontChar: fontChar as string,
                    },
              );
          }
          progress = number(
            progress + advance + state.charSpacing + (g.isSpace ? state.wordSpacing : 0),
          );
          unicode.push(text);
        }
        state.x = number(state.x + state.hscale * progress);
        const text = unicode.join("");
        if (!text.trim()) continue;
        const visible =
          (state.mode === 0 && state.fillAlpha === 1) ||
          (state.mode === 1 && state.strokeAlpha === 1) ||
          (state.mode === 2 && (state.fillAlpha === 1 || state.strokeAlpha === 1));
        const proof = proofs.get(order);
        if (!visible || !proof?.visible || !Array.isArray(proof.bbox) || proof.bbox.length !== 4)
          fail();
        const [px, py, pw, ph] = proof!.bbox.map(number);
        if (px < 0 || py < 0 || pw <= 0 || ph <= 0 || px + pw > 1 || py + ph > 1) fail();
        const m = multiply(multiply(view, state.ctm, true), state.textMatrix, true);
        const baseline = number(state.y + state.rise),
          top = number(baseline + state.fontSize);
        const x0 = number(m[0] * left + m[4]) / width,
          x1 = number(m[0] * right + m[4]) / width;
        const y0 = number(m[3] * top + m[5]) / height,
          y1 = number(m[3] * baseline + m[5]) / height;
        if (
          x0 < 0 ||
          y0 < 0 ||
          x1 > 1 ||
          y1 > 1 ||
          x1 <= x0 ||
          y1 <= y0 ||
          x0 >= px + pw ||
          x1 <= px ||
          y0 >= py + ph ||
          y1 <= py ||
          result.length >= LIMIT
        )
          fail();
        result.push({
          text,
          x: x0,
          y: y0,
          width: x1 - x0,
          height: y1 - y0,
          fontId: 0,
          operatorOrder: order,
        });
      } else fail();
    }
    if (stack.length) fail();
    return result;
  } catch {
    // Resolver and malformed-object exceptions must never expose PDF content.
    throw new Error(ERROR);
  }
}
