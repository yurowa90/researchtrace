import { registerOwnedNativeFailureChannel } from "./internal-resource-error";
import { invokeRegisteredBridgeFunction } from "./two-pass-pixel-bridge";
import {
  beginImagePass,
  beforeImageOperation,
  authorizeImageDraw,
  finishImagePass,
  type ImageSourceAuthority,
} from "./image-source-authority";
import { createNativeGeometryOwner, type NativeGeometryEvent } from "./native-geometry-owner";
import { captureFontFaces } from "./fontface-capture";
import { observeNativeTransforms, captureNativeTransform } from "./native-transform-recipe";
import {
  createRectClipObserver,
  type RectClipObserver,
  type NativeStateEvent,
} from "./rect-clip-observer";
import { createFontCmap, type FontCmap } from "./font-cmap";
import {
  collectTextLayouts,
  type SourceGlyphSlot,
  type ExpectedGlyph,
  type ExpectedPaintGlyph,
  type ExpectedStrokeState,
  type TextLayoutItem,
} from "./pdf-text-layout";

type Operators = { fnArray: readonly unknown[]; argsArray: readonly unknown[] };
type Viewport = { width: number; height: number; transform: ArrayLike<number> };
type PaintProof = { order: number; visible: boolean; bbox: readonly number[] };
export type GlyphInk = {
  operatorOrder: number;
  glyphOrdinal: number;
  callOrdinal: number;
  fontRef: string;
  unicode: string;
  fontChar: string;
  bbox: [number, number, number, number] | null;
};
export type PaintedGlyphInk = Omit<GlyphInk, "callOrdinal" | "bbox"> & {
  paints: { kind: "fill" | "stroke"; callOrdinal: number; bbox: GlyphInk["bbox"] }[];
};
type RenderTask = { promise: Promise<unknown>; cancel(): void };
/** Trusted internal hook DTO, not parser evidence. Context and any host argument
 * retain identity; only the copied containers and numeric/string metadata freeze. */
export type NativeGlyphEvent = Readonly<{
  assertBoundFont(): void;
  context: CanvasRenderingContext2D;
  args: readonly unknown[];
  operatorOrder: number;
  glyphOrdinal: number;
  kind: "fill" | "stroke";
  sourceOrdinal: number;
  callOrdinal: number;
  glyph: Readonly<{
    operatorOrder: number;
    glyphOrdinal: number;
    fontRef: string;
    unicode: string;
    fontChar: string;
  }>;
}>;
type NativeHooks = {
  beforeGeometry?(event: NativeGeometryEvent): unknown;
  afterGeometry?(event: NativeGeometryEvent, nativeResult?: unknown): unknown;
  beforeOperation?(
    event: Readonly<{ operatorOrder: number; context: CanvasRenderingContext2D }>,
  ): unknown;
  beforeNative?(event: NativeGlyphEvent): unknown;
  afterNative?(event: NativeGlyphEvent, nativeResult?: unknown): unknown;
  afterStateNative?(event: NativeStateEvent, nativeResult?: unknown): unknown;
};
type PageInput = {
  nativeTransformLifetime?: {
    limits: Parameters<typeof observeNativeTransforms>[0]["limits"];
    accounting: NonNullable<Parameters<typeof observeNativeTransforms>[0]["accounting"]>;
    accept(lease: { check(): void; dispose(): void }): void;
  };
  imageAuthority?: ImageSourceAuthority;
  nativeHooks?: NativeHooks;
  supportedClips?: "rectangular-end-path";
  supportedGeometry?: "source-paths";
  supportedPaints?: "fill-and-stroke";
  operators: Operators;
  viewport: Viewport;
  OPS: Readonly<Record<string, number>>;
  resolveFont(reference: string): unknown;
  signal: AbortSignal;
  render(input: {
    canvas: HTMLCanvasElement;
    context: CanvasRenderingContext2D;
    operationsFilter(index: number): boolean;
  }): RenderTask;
  getTextPaints(): readonly PaintProof[];
};
export type GlyphInkDocument = {
  observePage(
    input: PageInput & { supportedPaints: "fill-and-stroke" },
  ): Promise<{ layoutItems: TextLayoutItem[]; glyphs: PaintedGlyphInk[] }>;
  observePage(
    input: PageInput & { supportedPaints?: undefined },
  ): Promise<{ layoutItems: TextLayoutItem[]; glyphs: GlyphInk[] }>;
  observePage(
    input: PageInput,
  ): Promise<{ layoutItems: TextLayoutItem[]; glyphs: (GlyphInk | PaintedGlyphInk)[] }>;
  dispose(): void;
};
/** Provisional finite device-coordinate measurement, never verified ink evidence. */
export type GlyphCandidate = Omit<GlyphInk, "bbox"> & {
  readonly sourceSlot: SourceGlyphSlot;
  candidateBBox: GlyphInk["bbox"];
};
export type PaintedGlyphCandidate = Omit<PaintedGlyphInk, "paints"> & {
  readonly sourceSlot: SourceGlyphSlot;
  paints: { kind: "fill" | "stroke"; callOrdinal: number; candidateBBox: GlyphInk["bbox"] }[];
};
/** Internal semantic-query accounting; never exposed by VerifiedPageInk. */
export type SourceFontAccounting = { visit(): void; reserve(bytes: number): void };
type SourceFontGuard = { readonly assertSourceFonts: (accounting?: SourceFontAccounting) => void };
export type GlyphCandidateDocument = {
  observeCandidatePage(input: PageInput & { supportedPaints: "fill-and-stroke" }): Promise<{
    readonly assertSourceFonts: (accounting?: SourceFontAccounting) => void;
    layoutCandidates: TextLayoutItem[];
    glyphCandidates: PaintedGlyphCandidate[];
  }>;
  observeCandidatePage(input: PageInput & { supportedPaints?: undefined }): Promise<{
    readonly assertSourceFonts: (accounting?: SourceFontAccounting) => void;
    layoutCandidates: TextLayoutItem[];
    glyphCandidates: GlyphCandidate[];
  }>;
  observeCandidatePage(input: PageInput): Promise<{
    readonly assertSourceFonts: (accounting?: SourceFontAccounting) => void;
    layoutCandidates: TextLayoutItem[];
    glyphCandidates: (GlyphCandidate | PaintedGlyphCandidate)[];
  }>;
  dispose(): void;
};
type Binding = {
  object: Record<string, unknown>;
  name: string;
  range: { buffer: ArrayBufferLike; offset: number; length: number };
  bytes: Uint8Array;
  cmap: FontCmap;
  matrix: number[];
  face?: FontFace;
  faceDescriptors?: readonly (string | undefined)[];
};
type SourceGlyph = {
  order: number;
  ordinal: number;
  rawIndex: number;
  fontRef: string;
  fontSize: number;
  unicode: string;
  fontChar: string;
  noDraw: boolean;
  mode: number;
};
type Actual = {
  kind: "fill" | "stroke";
  sourceOrdinal: number;
  transform: number[];
  position: [number, number];
  fontCSS: string;
  stroke?: ExpectedStrokeState & { strokeStyle: string; fillStyle: string };
  order: number;
  ordinal: number;
  fontRef: string;
  text: string;
  baseline: [number, number];
  bbox: GlyphInk["bbox"];
};
const ERROR = "PDF_GLYPH_INK_NOT_VERIFIED";
const GLYPHS = 50_000;
const FACE_DESCRIPTORS = [
  "style",
  "weight",
  "stretch",
  "variant",
  "sizeAdjust",
  "unicodeRange",
  "featureSettings",
  "variationSettings",
  "display",
  "ascentOverride",
  "descentOverride",
  "lineGapOverride",
] as const;
const FONT_BYTES = 4 * 1024 * 1024;
const METHODS = ["fillText", "measureText", "clip", "strokeText"] as const;
const SPACING = ["letterSpacing", "wordSpacing"] as const;
// PDF.js FontInfo.data returns a fresh view on every access. Capture native
// accessors so own properties cannot disguise a different backing range.
const typedArrayPrototype = Object.getPrototypeOf(Uint8Array.prototype);
const intrinsicBuffer = Object.getOwnPropertyDescriptor(typedArrayPrototype, "buffer")!.get!;
const intrinsicOffset = Object.getOwnPropertyDescriptor(typedArrayPrototype, "byteOffset")!.get!;
const intrinsicLength = Object.getOwnPropertyDescriptor(typedArrayPrototype, "byteLength")!.get!;
function dataRange(data: Uint8Array): Binding["range"] {
  return {
    buffer: intrinsicBuffer.call(data),
    offset: intrinsicOffset.call(data),
    length: intrinsicLength.call(data),
  };
}
function reject(): never {
  throw new Error(ERROR);
}
function finite(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) reject();
  return value as number;
}
function family(value: unknown, accounting?: SourceFontAccounting): string {
  accounting?.visit();
  if (typeof value !== "string") reject();
  if (accounting) {
    accounting.reserve(128 + (value as string).length * 4);
    for (let i = 0; i < (value as string).length; i++) accounting.visit();
  }
  const text = (value as string).trim().replace(/^(["'])(.*)\1$/, "$2");
  if (!/^[A-Za-z_][A-Za-z0-9_-]{0,199}$/.test(text)) reject();
  return text;
}
// Unrelated document faces may have ordinary CSS names containing spaces.
function faceFamily(value: unknown, accounting?: SourceFontAccounting): string {
  accounting?.visit();
  if (typeof value !== "string" || value.length > 1024) reject();
  if (accounting) {
    accounting.reserve(128 + value.length * 4);
    for (let i = 0; i < value.length; i++) accounting.visit();
  }
  return value.trim().replace(/^(["'])(.*)\1$/, "$2");
}
function byteLength(bytes: Uint8Array): number {
  return Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(Uint8Array.prototype),
    "byteLength",
  )!.get!.call(bytes);
}
// An explicit, capped association budget for device baselines. This is not a
// mathematical bound on Canvas errors and never expands measured ink or clips.
function baselineMatches(actual: number, expected: number): boolean {
  if (!Number.isFinite(actual) || !Number.isFinite(expected)) return false;
  const ulp32 = (value: number): number => {
    const magnitude = Math.abs(value);
    if (magnitude < 2 ** -126) return 2 ** -149;
    let exponent = Math.floor(Math.log2(magnitude));
    // log2 can round a binary64 neighbor below a power of two up to that power.
    if (magnitude < 2 ** exponent) exponent--;
    return 2 ** (exponent - 23);
  };
  const budget = Math.min(2 ** -10, Math.max(1e-6, ulp32(actual), ulp32(expected)));
  return Math.abs(actual - expected) <= budget;
}
// Native Canvas may retain exactly the single-float representation of a PDF
// double. Only this final source association permits that representation; state
// continuity remains exact and geometry always uses the observed native value.
function strokeNumberMatches(actual: number, expected: number): boolean {
  return (
    Number.isFinite(actual) &&
    actual > 0 &&
    Number.isFinite(expected) &&
    expected > 0 &&
    (actual === expected || actual === Math.fround(expected))
  );
}
function equalBytes(a: Uint8Array, b: Uint8Array, accounting?: SourceFontAccounting): boolean {
  accounting?.visit();
  if (byteLength(a) !== b.length) return false;
  for (let i = 0; i < b.length; i++) {
    accounting?.visit();
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/** Bounded owned evidence; no source getter is used again by the collector. */
function snapshot(value: unknown): unknown {
  let entries = 0,
    bytes = 0;
  const copy = (input: unknown, depth: number): unknown => {
    if (++entries > 2_000_000 || depth > 32) reject();
    if (
      input === null ||
      typeof input === "boolean" ||
      typeof input === "number" ||
      input === undefined
    )
      return input;
    if (typeof input === "string") {
      bytes += input.length * 2;
      if (bytes > 32 * 1024 * 1024) reject();
      return input;
    }
    if (Array.isArray(input)) {
      if (input.length > 200_000) reject();
      return input.map((item) => copy(item, depth + 1));
    }
    if (ArrayBuffer.isView(input) && !(input instanceof DataView)) {
      bytes += input.byteLength;
      if (bytes > 32 * 1024 * 1024) reject();
      return Array.from(input as unknown as ArrayLike<number>, (item) => copy(item, depth + 1));
    }
    if (!input || typeof input !== "object") reject();
    const keys = Object.keys(input);
    if (keys.length > 2048) reject();
    const result: Record<string, unknown> = Object.create(null);
    for (const key of keys) result[key] = copy((input as Record<string, unknown>)[key], depth + 1);
    return result;
  };
  return copy(value, 0);
}
function same(source: unknown, owned: unknown, accounting?: SourceFontAccounting): boolean {
  accounting?.visit();
  if (accounting && typeof source === "string" && typeof owned === "string") {
    if (source.length !== owned.length) return false;
    // Conservative character work bound before the engine compares values.
    for (let i = 0; i < owned.length; i++) accounting.visit();
    return source === owned;
  }
  if (source === owned) return true;
  if (typeof source === "number" && typeof owned === "number") return Object.is(source, owned);
  if (Array.isArray(owned)) {
    if (!Array.isArray(source) && !ArrayBuffer.isView(source)) return false;
    const array = source as ArrayLike<unknown>;
    if (array.length !== owned.length) return false;
    for (let i = 0; i < owned.length; i++) {
      accounting?.visit();
      if (!same(array[i], owned[i], accounting)) return false;
    }
    return true;
  }
  if (!source || !owned || typeof source !== "object" || typeof owned !== "object") return false;
  if (accounting) {
    // Only the private pinned snapshot supplies a key array. Current source is
    // the bridge's recursively owned frozen graph, not the mutable PDF cache.
    // Count only the private null-prototype snapshot, without retaining any
    // per-object metadata or allocating a key array before its reservation.
    let pinnedCount = 0;
    for (const key in owned) {
      accounting.visit();
      if (!Object.hasOwn(owned, key) || ++pinnedCount > 2048) reject();
    }
    accounting.reserve(64 + pinnedCount * 8);
    const keys = Object.keys(owned);
    let ownCount = 0,
      enumerated = 0;
    for (const key in source) {
      accounting.visit();
      if (++enumerated > 4096) reject();
      accounting.reserve(64);
      const descriptor = Object.getOwnPropertyDescriptor(source, key);
      if (!descriptor) continue;
      if (!descriptor.enumerable) continue;
      if (++ownCount > keys.length || !Object.hasOwn(owned, key) || !("value" in descriptor))
        return false;
    }
    if (ownCount !== keys.length) return false;
    for (const key of keys) {
      accounting.visit();
      accounting.reserve(64);
      const descriptor = Object.getOwnPropertyDescriptor(source, key);
      if (
        !descriptor?.enumerable ||
        !("value" in descriptor) ||
        !same(descriptor.value, (owned as Record<string, unknown>)[key], accounting)
      )
        return false;
    }
    return true;
  }
  const keys = Object.keys(owned),
    actual = Object.keys(source);
  return (
    keys.length === actual.length &&
    keys.every(
      (key) =>
        Object.hasOwn(source, key) &&
        same((source as Record<string, unknown>)[key], (owned as Record<string, unknown>)[key]),
    )
  );
}
function faces(set: FontFaceSet, accounting?: SourceFontAccounting): FontFace[] {
  accounting?.reserve(64);
  accounting?.visit();
  const result: FontFace[] = [];
  const iterator = set[Symbol.iterator]();
  for (;;) {
    accounting?.visit();
    accounting?.reserve(32); // iterator result, before advancing
    const next = iterator.next();
    if (next.done) break;
    if (result.length >= 2048) reject();
    accounting?.visit();
    accounting?.reserve(8);
    result.push(next.value);
  }
  return result;
}
function validateFont(object: Record<string, unknown>, accounting?: SourceFontAccounting): void {
  // Fixed scalar/flag accesses and bounded loadedName normalization.
  for (let i = 0; i < 32; i++) accounting?.visit();
  accounting?.reserve(1024);
  if (object.vertical !== false || object.isType3Font !== false) reject();
  for (const key of [
    "remeasure",
    "isInvalidPDFjsFont",
    "missingFile",
    "disableFontFace",
    "bold",
    "black",
    "italic",
  ])
    if (object[key] !== false && object[key] !== undefined) reject();
  for (const key of ["systemFontInfo", "cssFontInfo"])
    if (object[key] !== null && object[key] !== undefined) reject();
  if (!(object.data instanceof Uint8Array)) reject();
  family(object.loadedName, accounting);
}
function opaqueColor(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const color = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(color) || /^#[0-9a-f]{3}$/.test(color)) return true;
  if (/^#[0-9a-f]{6}ff$/.test(color) || /^#[0-9a-f]{3}f$/.test(color)) return true;
  const rgb = /^rgb\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*\)$/.exec(
    color,
  );
  if (rgb) return rgb.slice(1).every((v) => Number(v) <= 255);
  const rgba =
    /^rgba\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*1(?:\.0+)?\s*\)$/.exec(
      color,
    );
  return !!rgba && rgba.slice(1).every((v) => Number(v) <= 255);
}
function textState(
  context: CanvasRenderingContext2D,
  binding: Binding,
  size: number,
  checkSpacing: () => void,
): void {
  const font = /^(\d+(?:\.\d+)?)px\s+("[^"]+"|'[^']+'|[^,\s]+)(?:\s*,\s*.+)?$/.exec(context.font);
  if (
    !font ||
    Number(font[1]) !== Math.max(16, Math.min(100, size)) ||
    family(font[2]) !== binding.name
  )
    reject();
  if (
    context.textBaseline !== "alphabetic" ||
    context.textAlign !== "left" ||
    context.direction !== "ltr" ||
    context.globalAlpha !== 1 ||
    context.globalCompositeOperation !== "source-over" ||
    context.filter !== "none"
  )
    reject();
  if (
    !/^(?:rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)|#00000000|#0000|transparent)$/i.test(
      context.shadowColor,
    ) ||
    context.shadowBlur !== 0 ||
    context.shadowOffsetX !== 0 ||
    context.shadowOffsetY !== 0 ||
    !opaqueColor(context.fillStyle)
  )
    reject();
  checkSpacing();
  if (
    context.fontStretch !== "normal" ||
    context.fontVariantCaps !== "normal" ||
    context.fontKerning !== "auto" ||
    context.textRendering !== "auto"
  )
    reject();
}

/** Connects the pinned loader's font evidence to actual calls on one owned context.
 * It does not establish the honesty of an arbitrary caller-provided render adapter,
 * nor does it prove occlusion, arbitrary clipping, or stroke ink.
 * The fixed adapter must prepare font dependencies before observePage; synchronous
 * resolveFont calls do not initiate or await PDF.js dependency loading.
 */
export function createGlyphInkDocument(ownerDocument: Document): GlyphInkDocument {
  return createGlyphDocumentCore(ownerDocument, false);
}

/** Separate admission entry: measurements here still require native raster validation. */
export function createGlyphCandidateDocument(ownerDocument: Document): GlyphCandidateDocument {
  const core = createGlyphDocumentCore(ownerDocument, true);
  return {
    async observeCandidatePage(input: PageInput) {
      const result = await core.observePage(input);
      // Two owned sideband references per glyph (core + candidate) are bounded
      // before allocation: 32 nominal bytes each, at most 2 * GLYPHS * 32.
      // Slot payload remains the producer's single immutable allocation.
      if (result.glyphs.length > GLYPHS || result.glyphs.length * 64 > 64 * 2 ** 20) reject();
      const glyphCandidates = result.glyphs.map((glyph): GlyphCandidate | PaintedGlyphCandidate => {
        const sourceSlot = (glyph as typeof glyph & { readonly sourceSlot: SourceGlyphSlot })
          .sourceSlot;
        if (!sourceSlot) reject();
        let candidate;
        if ("paints" in glyph) {
          const { paints, ...source } = glyph;
          candidate = {
            ...source,
            paints: paints.map(({ bbox, ...paint }) => ({ ...paint, candidateBBox: bbox })),
          };
        } else {
          const { bbox, ...source } = glyph;
          candidate = { ...source, candidateBBox: bbox };
        }
        // Explicit copy: nonenumerable slots deliberately do not survive spread
        // or JSON equality. Numeric source arithmetic is not admission evidence.
        Object.defineProperty(candidate, "sourceSlot", { value: sourceSlot });
        return candidate as GlyphCandidate | PaintedGlyphCandidate;
      });
      const guard = (result as typeof result & SourceFontGuard).assertSourceFonts;
      if (typeof guard !== "function") reject();
      const output = { layoutCandidates: result.layoutItems, glyphCandidates };
      Object.defineProperty(output, "assertSourceFonts", { value: guard });
      return output as typeof output & SourceFontGuard;
    },
    dispose() {
      core.dispose();
    },
  } as GlyphCandidateDocument;
}

// Admission mode is lexical factory state, never a caller-controlled page option.
function createGlyphDocumentCore(
  ownerDocument: Document,
  candidateOnly: boolean,
): GlyphInkDocument {
  try {
    const fontSet = ownerDocument.fonts;
    const initialFaces = faces(fontSet);
    const initialFamilies = new Set(initialFaces.map((face) => faceFamily(face.family)));
    const capture = captureFontFaces(ownerDocument, fontSet);
    const bindings = new Map<string, Binding>();
    let totalBytes = 0,
      sourceGuardMetadataBytes = 0,
      disposed = false;
    let active: { cancel(): void } | undefined;
    const assertDocument = (accounting?: SourceFontAccounting) => {
      if (accounting) {
        for (let i = 0; i < 32; i++) accounting.visit();
        accounting.reserve(128); // capture.assertStable native descriptor and comparison keys
      }
      if (disposed || ownerDocument.fonts !== fontSet) reject();
      capture.assertStable();
    };
    const bind = (
      reference: string,
      resolve: PageInput["resolveFont"],
      checkBytes = true,
      accounting?: SourceFontAccounting,
    ): Binding => {
      for (let i = 0; i < 32; i++) accounting?.visit();
      accounting?.reserve(256); // intrinsic range record and bounded comparison closure
      const object = resolve(reference);
      if (!object || typeof object !== "object") reject();
      const font = object as Record<string, unknown>;
      validateFont(font, accounting);
      const data = font.data as Uint8Array;
      const range = dataRange(data);
      const name = family(font.loadedName, accounting);
      const currentMatrix = font.fontMatrix;
      if (
        !Array.isArray(currentMatrix) &&
        (!ArrayBuffer.isView(currentMatrix) || currentMatrix instanceof DataView)
      )
        reject();
      if ((currentMatrix as ArrayLike<unknown>).length !== 6) reject();
      accounting?.reserve(128 + 6 * 8);
      const matrix: number[] = [];
      for (let i = 0; i < 6; i++) {
        accounting?.visit();
        matrix.push(finite((currentMatrix as ArrayLike<unknown>)[i]));
      }
      if (
        matrix.length !== 6 ||
        matrix[0] <= 0 ||
        matrix[3] <= 0 ||
        matrix[1] !== 0 ||
        matrix[2] !== 0 ||
        matrix[4] !== 0 ||
        matrix[5] !== 0
      )
        reject();
      let binding = bindings.get(reference);
      if (binding) {
        if (
          binding.object !== object ||
          binding.name !== name ||
          binding.range.buffer !== range.buffer ||
          binding.range.offset !== range.offset ||
          binding.range.length !== range.length ||
          matrix.some((value, index) => value !== binding!.matrix[index]) ||
          (checkBytes && !equalBytes(data, binding.bytes, accounting))
        )
          reject();
      } else {
        if (accounting) reject(); // Late guards cannot create a new binding.
        const size = byteLength(data);
        if (
          bindings.size >= 64 ||
          size < 12 ||
          size > FONT_BYTES ||
          totalBytes + size > 32 * 1024 * 1024 ||
          [...bindings.values()].some((other) => other.name === name)
        )
          reject();
        const bytes = new Uint8Array(data);
        binding = { object: font, name, range, bytes, cmap: createFontCmap(bytes), matrix };
        bindings.set(reference, binding);
        totalBytes += size;
      }
      return binding;
    };
    const loadedFace = (binding: Binding, accounting?: SourceFontAccounting): void => {
      for (let i = 0; i < 32; i++) accounting?.visit();
      if (accounting && (!binding.face || !binding.faceDescriptors)) reject();
      assertDocument(accounting);
      if (initialFamilies.has(binding.name)) reject();
      accounting?.reserve(64);
      const matching: FontFace[] = [];
      for (const face of faces(fontSet, accounting)) {
        accounting?.visit();
        const currentFamily = faceFamily(face.family, accounting);
        if (accounting) for (let i = 0; i < binding.name.length; i++) accounting.visit();
        if (currentFamily === binding.name) {
          accounting?.reserve(8);
          matching.push(face);
        }
      }
      for (let i = 0; i < initialFaces.length; i++) accounting?.visit();
      if (
        matching.length !== 1 ||
        matching[0].status !== "loaded" ||
        initialFaces.includes(matching[0])
      )
        reject();
      const face = matching[0];
      if (
        face.style !== "normal" ||
        !["normal", "400"].includes(face.weight) ||
        face.stretch !== "normal" ||
        (binding.face && binding.face !== face)
      )
        reject();
      accounting?.reserve(64 + FACE_DESCRIPTORS.length * 8);
      const descriptors = FACE_DESCRIPTORS.map((key) => {
        accounting?.visit();
        const value = (face as unknown as Record<string, unknown>)[key];
        // Missing optional descriptors remain compatible with finite test realms;
        // presence and every available value are pinned on first use.
        if (value !== undefined && (typeof value !== "string" || value.length > 1024)) reject();
        return value;
      });
      if (
        binding.faceDescriptors &&
        descriptors.some((value, i) => {
          accounting?.visit();
          if (typeof value === "string") for (let j = 0; j < value.length; j++) accounting?.visit();
          return value !== binding.faceDescriptors![i];
        })
      )
        reject();
      if (!binding.face) capture.assertBinding(face, binding.name, binding.bytes);
      binding.faceDescriptors ??= Object.freeze(descriptors);
      binding.face = face;
    };
    return {
      async observePage(input: PageInput) {
        let canvas: HTMLCanvasElement | undefined, context: CanvasRenderingContext2D | undefined;
        let geometryOwner: ReturnType<typeof createNativeGeometryOwner> | undefined;
        let transformTracker: ReturnType<typeof observeNativeTransforms> | undefined;
        const lifetime = input.nativeTransformLifetime;
        let lifetimeAccounting: NonNullable<typeof lifetime>["accounting"] | undefined;
        let nativeAccounting: NonNullable<typeof lifetimeAccounting> | undefined;
        let bitmapBytes = 0,
          handedOff = false,
          sourceDisposed = false;
        const disposeSource = () => {
          if (sourceDisposed) return;
          sourceDisposed = true;
          let firstError: unknown,
            cleanupFailed = false;
          const attempt = (cleanup: () => void) => {
            try {
              cleanup();
            } catch (error) {
              if (!cleanupFailed) firstError = error;
              cleanupFailed = true;
            }
          };
          attempt(() => transformTracker?.dispose());
          if (canvas)
            for (const dimension of ["width", "height"] as const)
              attempt(() => {
                canvas![dimension] = 0;
              });
          if (bitmapBytes) {
            const bytes = bitmapBytes;
            bitmapBytes = 0;
            attempt(() =>
              invokeBridge(lifetime!.accounting.releaseBytes, lifetime!.accounting, [bytes]),
            );
          }
          if (cleanupFailed) throw firstError;
        };
        let clipObserver: RectClipObserver | undefined,
          clipRestorationFailed = false;
        let task: RenderTask | undefined,
          taskSettled = false,
          taskFulfilled = false,
          cancelled = false,
          cancelRequested = false;
        let failed = false,
          claimed = false,
          pageOpen = true,
          cleanupSucceeded = false;
        const descriptors = new Map<string, PropertyDescriptor | undefined>();
        const originals = new Map<string, (...args: unknown[]) => unknown>();
        const wrappers = new Map<string, (...args: unknown[]) => unknown>();
        let firstFailure: unknown,
          firstResource = false;
        let closeNativeChannel: (() => void) | undefined;
        const reportFailure = (error: unknown, resource: boolean) => {
          if (!failed) {
            firstFailure = error;
            firstResource = resource;
          }
          failed = true;
        };
        const latch = (error?: unknown) => reportFailure(error, false);
        const invokeBridge = (
          fn: (...args: never[]) => unknown,
          receiver: unknown,
          args: readonly unknown[],
        ) => invokeRegisteredBridgeFunction(fn, receiver, args, reportFailure);
        const rejectFailure = (): never => {
          if (firstResource) throw firstFailure;
          return reject();
        };
        const cancel = () => {
          cancelRequested = true;
          latch();
          if (task && !taskFulfilled && !cancelled) {
            cancelled = true;
            try {
              task.cancel();
            } catch (error) {
              latch(error);
            }
          }
        };
        const alive = () => {
          assertDocument();
          if (input.signal.aborted || cancelRequested) reject();
        };
        try {
          assertDocument();
          const resolvePageFont = input?.resolveFont;
          if (
            active ||
            !input ||
            typeof input.render !== "function" ||
            typeof resolvePageFont !== "function" ||
            typeof input.getTextPaints !== "function" ||
            !input.signal ||
            typeof input.signal.addEventListener !== "function"
          )
            reject();
          // Own function references once; later caller mutations cannot redirect hooks.
          const hookInput = input.nativeHooks;
          if (hookInput !== undefined && (!hookInput || typeof hookInput !== "object")) reject();
          const snapshotHook = <K extends keyof NativeHooks>(key: K): NativeHooks[K] => {
            const value = hookInput?.[key];
            if (value !== undefined && typeof value !== "function") reject();
            if (value === undefined) return value;
            return function (this: unknown, ...args: unknown[]) {
              return invokeBridge(value, this, args);
            } as NativeHooks[K];
          };
          const beforeOperation = snapshotHook("beforeOperation"),
            beforeNative = snapshotHook("beforeNative"),
            afterNative = snapshotHook("afterNative"),
            afterStateNative = snapshotHook("afterStateNative"),
            beforeGeometry = snapshotHook("beforeGeometry"),
            afterGeometry = snapshotHook("afterGeometry");
          lifetimeAccounting = lifetime?.accounting;
          if (lifetimeAccounting) {
            const callbacks = {} as NonNullable<typeof lifetimeAccounting>;
            for (const key of ["consumeVisits", "retainBytes", "releaseBytes"] as const) {
              const descriptor = Object.getOwnPropertyDescriptor(lifetimeAccounting, key);
              if (!descriptor || !("value" in descriptor) || typeof descriptor.value !== "function")
                reject();
              const fn = descriptor.value as (amount: number) => void;
              callbacks[key] = function (this: unknown, amount: number) {
                return invokeBridge(fn, this, [amount]);
              };
            }
            nativeAccounting = callbacks;
          }
          const hooksAlive = () =>
            !failed && !disposed && !cancelRequested && !input.signal.aborted;
          if (input.supportedPaints !== undefined && input.supportedPaints !== "fill-and-stroke")
            reject();
          if (input.supportedClips !== undefined && input.supportedClips !== "rectangular-end-path")
            reject();
          if (
            input.supportedGeometry !== undefined &&
            (input.supportedGeometry !== "source-paths" ||
              input.supportedClips !== "rectangular-end-path")
          )
            reject();
          const imageAuthority = input.imageAuthority;
          if (imageAuthority !== undefined && input.supportedGeometry !== "source-paths") reject();
          const clipPolicy = input.supportedClips === "rectangular-end-path";
          const strokePolicy = input.supportedPaints === "fill-and-stroke";
          const paintLimit = strokePolicy ? 100_000 : GLYPHS;
          active = { cancel };
          claimed = true;
          alive();
          input.signal.addEventListener("abort", cancel, { once: true });
          const width = finite(input.viewport?.width),
            height = finite(input.viewport?.height);
          if (
            width <= 0 ||
            height <= 0 ||
            width > 8192 ||
            height > 8192 ||
            width * height > 16_777_216
          )
            reject();
          if (
            !Array.isArray(input.operators?.fnArray) ||
            !Array.isArray(input.operators?.argsArray) ||
            input.operators.fnArray.length !== input.operators.argsArray.length ||
            input.operators.fnArray.length > 200_000
          )
            reject();
          const sourceInput = input.operators,
            sourceOPS = input.OPS,
            sourceViewport = input.viewport,
            sourceSignal = input.signal;
          const source = snapshot(sourceInput) as Operators;
          const OPS = snapshot(input.OPS) as Readonly<Record<string, number>>;
          const viewport = { width, height, transform: Array.from(input.viewport.transform) };
          const is = (index: number, name: string) =>
            typeof OPS[name] === "number" && source.fnArray[index] === OPS[name];
          const sourceGlyphs: SourceGlyph[] = [],
            shows = new Map<number, SourceGlyph[]>();
          const fills = new Map<number, { row: SourceGlyph; kind: "fill" | "stroke" }[]>();
          let mode = 0;
          const modeStack: number[] = [];
          let selection: { reference: string; size: number } | null = null;
          const stack: (typeof selection)[] = [];
          let rawCount = 0,
            characters = 0;
          const select = (args: unknown) => {
            if (
              !Array.isArray(args) ||
              args.length !== 2 ||
              typeof args[0] !== "string" ||
              !args[0].length ||
              args[0].length > 200 ||
              finite(args[1]) <= 0
            )
              reject();
            selection = { reference: args[0], size: args[1] as number };
            bind(selection.reference, resolvePageFont, false);
          };
          for (let order = 0; order < source.fnArray.length; order++) {
            if (!Number.isInteger(source.fnArray[order])) reject();
            if (
              [
                ...(!clipPolicy ? ["clip", "eoClip"] : []),
                "paintFormXObjectBegin",
                "paintFormXObjectEnd",
                "beginGroup",
                "endGroup",
                "beginAnnotation",
                "endAnnotation",
                "beginAnnotations",
                "endAnnotations",
              ].some((name) => is(order, name))
            )
              reject();
            const args = source.argsArray[order];
            if (is(order, "save")) {
              if (stack.length >= 64) reject();
              stack.push(selection);
              modeStack.push(mode);
            } else if (is(order, "restore")) {
              if (!stack.length) reject();
              selection = stack.pop()!;
              mode = modeStack.pop()!;
            } else if (is(order, "setFont")) select(args);
            else if (is(order, "setGState")) {
              if (!Array.isArray(args) || !Array.isArray(args[0])) reject();
              for (const pair of args[0])
                if (Array.isArray(pair) && pair[0] === "Font") select(pair[1]);
            } else if (is(order, "setTextRenderingMode")) {
              if (
                !Array.isArray(args) ||
                args.length !== 1 ||
                !Number.isInteger(args[0]) ||
                (args[0] as number) < 0 ||
                (args[0] as number) > (strokePolicy ? 2 : 0)
              )
                reject();
              mode = args[0] as number;
            } else if (is(order, "showText")) {
              if (
                !selection ||
                !Array.isArray(args) ||
                args.length !== 1 ||
                !Array.isArray(args[0])
              )
                reject();
              const chosen = selection as { reference: string; size: number };
              const rows: SourceGlyph[] = [];
              rawCount += args[0].length;
              if (rawCount > GLYPHS) reject();
              for (let rawIndex = 0; rawIndex < args[0].length; rawIndex++) {
                const value = args[0][rawIndex];
                if (typeof value === "number") {
                  finite(value);
                  continue;
                }
                if (!value || typeof value !== "object") reject();
                const g = value as Record<string, unknown>;
                if (
                  typeof g.unicode !== "string" ||
                  !g.unicode.length ||
                  typeof g.fontChar !== "string" ||
                  g.fontChar.length > 2
                )
                  reject();
                characters += g.unicode.length;
                if (characters > GLYPHS || sourceGlyphs.length >= GLYPHS) reject();
                const noDraw = !g.unicode.trim() && g.isInFont === false;
                if (!noDraw && g.isInFont !== true) reject();
                const row = {
                  order,
                  ordinal: rows.length,
                  rawIndex,
                  fontRef: chosen.reference,
                  fontSize: chosen.size,
                  unicode: g.unicode,
                  fontChar: g.fontChar,
                  noDraw,
                  mode,
                };
                rows.push(row);
                sourceGlyphs.push(row);
              }
              shows.set(order, rows);
              fills.set(
                order,
                rows.flatMap((row) =>
                  row.noDraw
                    ? []
                    : row.mode === 2
                      ? [
                          { row, kind: "fill" as const },
                          { row, kind: "stroke" as const },
                        ]
                      : [{ row, kind: row.mode === 1 ? ("stroke" as const) : ("fill" as const) }],
                ),
              );
            }
          }
          if (stack.length) reject();
          if (lifetime) {
            invokeBridge(nativeAccounting!.retainBytes, lifetimeAccounting, [
              Math.ceil(width) * Math.ceil(height) * 4,
            ]);
            bitmapBytes = Math.ceil(width) * Math.ceil(height) * 4;
          }
          canvas = ownerDocument.createElement("canvas");
          canvas.width = Math.ceil(width);
          canvas.height = Math.ceil(height);
          context = canvas.getContext("2d") ?? undefined;
          if (!context || context.canvas !== canvas || canvas.getContext("2d") !== context)
            reject();
          if (lifetime) {
            closeNativeChannel = registerOwnedNativeFailureChannel(context, reportFailure);
            transformTracker = observeNativeTransforms({
              context,
              limits: lifetime.limits,
              accounting: nativeAccounting,
              delegateState: true,
            });
          }
          // Normalize only the fresh owned canvas's native defaults, before the
          // render adapter runs. Unsupported or later text states are never repaired.
          if (
            context.textAlign === "start" &&
            (context.direction === "ltr" || context.direction === "inherit")
          ) {
            context.textAlign = "left";
            context.direction = "ltr";
          }
          for (const property of SPACING) {
            if (context[property] === "") {
              context[property] = "0px";
              if (context[property] !== "0px") reject();
            }
          }
          const spacingDescriptors = new Map<(typeof SPACING)[number], PropertyDescriptor>();
          const inheritedSpacing = SPACING.map((property) => {
            if (Object.hasOwn(context!, property)) return undefined;
            for (
              let prototype = Object.getPrototypeOf(context);
              prototype;
              prototype = Object.getPrototypeOf(prototype)
            ) {
              const descriptor = Object.getOwnPropertyDescriptor(prototype, property);
              if (descriptor)
                return typeof descriptor.get === "function" && typeof descriptor.set === "function"
                  ? descriptor
                  : undefined;
            }
            return undefined;
          });
          if (inheritedSpacing.every((descriptor) => descriptor !== undefined)) {
            // The fresh canvas has no earlier saved state. From this established
            // zero state onward every property write must pass through these own
            // accessors; save/restore can then only save and recover zero spacing.
            for (const property of SPACING) if (context[property] !== "0px") reject();
            for (let index = 0; index < SPACING.length; index++) {
              const property = SPACING[index],
                inherited = inheritedSpacing[index]!;
              descriptors.set(property, undefined);
              const descriptor: PropertyDescriptor = {
                configurable: true,
                enumerable: inherited.enumerable,
                get: function (this: unknown, ...args: unknown[]) {
                  if (this !== context) latch();
                  try {
                    const result = Reflect.apply(inherited.get!, this, args);
                    if (result !== "0px" && result !== "") latch();
                    return result;
                  } catch (error) {
                    latch(error);
                    throw error;
                  }
                },
                set: function (this: unknown, ...args: unknown[]) {
                  if (this !== context || args.length !== 1 || args[0] !== "0px") latch();
                  try {
                    return Reflect.apply(inherited.set!, this, args);
                  } catch (error) {
                    latch(error);
                    throw error;
                  }
                },
              };
              Object.defineProperty(context, property, descriptor);
              spacingDescriptors.set(property, descriptor);
            }
          }
          const checkSpacingDescriptors = () => {
            for (const [property, installed] of spacingDescriptors) {
              const current = Object.getOwnPropertyDescriptor(context!, property);
              if (
                !current ||
                current.get !== installed.get ||
                current.set !== installed.set ||
                current.enumerable !== installed.enumerable ||
                current.configurable !== installed.configurable
              )
                reject();
            }
          };
          const checkSpacing = () => {
            checkSpacingDescriptors();
            for (const property of SPACING) {
              const value = context![property];
              if (value !== "0px" && !(value === "" && spacingDescriptors.has(property))) reject();
            }
            if (failed) rejectFailure();
          };
          if (imageAuthority !== undefined)
            beginImagePass(imageAuthority, context, input.operators, input.OPS, input.viewport);
          if (clipPolicy)
            clipObserver = createRectClipObserver({
              source,
              supportedGeometry: input.supportedGeometry,
              viewport,
              OPS,
              ownerDocument,
              context,
              fail: latch,
              restorationFailed() {
                clipRestorationFailed = true;
              },
              afterStateNative(event, result) {
                try {
                  if (event.kind === "save" || event.kind === "restore")
                    transformTracker?.afterNativeState(event.kind);
                  if (hooksAlive()) afterStateNative?.(event, result);
                } catch (error) {
                  latch(error);
                  throw error;
                }
              },
            });
          else if (transformTracker) {
            // With no clip observer, supply the same single native-state
            // delegation without adding another native save/restore call.
            for (const method of ["save", "restore"] as const) {
              descriptors.set(method, Object.getOwnPropertyDescriptor(context, method));
              const original = context[method];
              Object.defineProperty(context, method, {
                configurable: true,
                writable: true,
                value: function (this: unknown, ...args: unknown[]) {
                  const result = Reflect.apply(original, this, args);
                  try {
                    if (this !== context) reject();
                    transformTracker!.afterNativeState(method);
                  } catch (error) {
                    latch(error);
                  }
                  return result;
                },
              });
            }
          }
          if (input.supportedGeometry === "source-paths")
            geometryOwner = createNativeGeometryOwner({
              context,
              fail: latch,
              active: hooksAlive,
              verify: (method, args) => clipObserver!.verifyGeometryCall(method, args),
              verifyImage:
                imageAuthority === undefined
                  ? undefined
                  : (args) => {
                      clipObserver!.assertInk(last, null);
                      return authorizeImageDraw(imageAuthority, context!, args);
                    },
              beforeGeometry: beforeGeometry
                ? (event) => {
                    try {
                      return beforeGeometry(event);
                    } catch (error) {
                      latch(error);
                      throw error;
                    }
                  }
                : undefined,
              afterGeometry: afterGeometry
                ? (event, result) => {
                    try {
                      return afterGeometry(event, result);
                    } catch (error) {
                      latch(error);
                      throw error;
                    }
                  }
                : undefined,
            });
          const actual: Actual[] = [];
          let last = -1,
            perCall = 0;
          const finishShow = () => {
            const expected = shows.get(last);
            if (expected && perCall !== fills.get(last)!.length) reject();
          };
          const stableSource = (index: number) => {
            if (
              input.operators.fnArray[index] !== source.fnArray[index] ||
              !same(input.operators.argsArray[index], source.argsArray[index])
            )
              reject();
          };
          const operationsFilter = (index: number): boolean => {
            try {
              alive();
              if (failed || !Number.isInteger(index) || index < 0 || index >= source.fnArray.length)
                reject();
              if (index === last && is(index, "dependency")) {
                stableSource(index);
                return true;
              }
              if (index !== last + 1) reject();
              finishShow();
              stableSource(index);
              clipObserver?.beforeOperation(index);
              geometryOwner?.beforeOperation(index);
              if (imageAuthority !== undefined) beforeImageOperation(imageAuthority, index);
              last = index;
              perCall = 0;
              if (hooksAlive())
                beforeOperation?.(Object.freeze({ operatorOrder: index, context: context! }));
              return true;
            } catch (error) {
              latch(error);
              return reject();
            }
          };
          const readStroke = (): Actual["stroke"] => {
            const lineWidth = finite(context!.lineWidth),
              miterLimit = finite(context!.miterLimit);
            if (
              lineWidth <= 0 ||
              miterLimit <= 0 ||
              !["butt", "round", "square"].includes(context!.lineCap) ||
              !["miter", "round", "bevel"].includes(context!.lineJoin) ||
              context!.lineDashOffset !== 0 ||
              !opaqueColor(context!.strokeStyle) ||
              context!.getLineDash !== originals.get("getLineDash")
            )
              reject();
            const dash = Reflect.apply(originals.get("getLineDash")!, context, []);
            if (!Array.isArray(dash) || dash.length) reject();
            return {
              lineWidth,
              lineCap: context!.lineCap,
              lineJoin: context!.lineJoin,
              miterLimit,
              strokeStyle: context!.strokeStyle as string,
              fillStyle: context!.fillStyle as string,
            };
          };
          const verifyCall = (kind: "fill" | "stroke", receiver: unknown, args: unknown[]) => {
            alive();
            if (
              failed ||
              receiver !== context ||
              !canvas ||
              canvas.getContext("2d") !== context ||
              context!.canvas !== canvas ||
              canvas.width !== Math.ceil(width) ||
              canvas.height !== Math.ceil(height) ||
              args.length !== 3 ||
              typeof args[0] !== "string" ||
              actual.length >= paintLimit
            )
              reject();
            const paint = fills.get(last)?.[perCall];
            const row = paint?.row;
            if (!row || paint!.kind !== kind || args[0] !== row.fontChar) reject();
            const liveArgs = input.operators.argsArray[last];
            const ownedArgs = source.argsArray[last] as unknown[][];
            if (
              !Array.isArray(liveArgs) ||
              !Array.isArray(liveArgs[0]) ||
              !same(liveArgs[0][row.rawIndex], ownedArgs[0][row.rawIndex])
            )
              reject();
            const binding = bind(row.fontRef, resolvePageFont, false);
            loadedFace(binding);
            textState(context!, binding, row.fontSize, checkSpacing);
            for (const [name, wrapper] of wrappers)
              if ((context as unknown as Record<string, unknown>)[name] !== wrapper) reject();
            if (context!.measureText !== originals.get("measureText")) reject();
            const point = row.fontChar.codePointAt(0);
            if (point === undefined || Array.from(row.fontChar).length !== 1) reject();
            binding.cmap.glyphId(point);
            const transform = context!.getTransform();
            const [a, b, c, d, e, f] = [
              transform.a,
              transform.b,
              transform.c,
              transform.d,
              transform.e,
              transform.f,
            ].map(finite);
            if (a <= 0 || d <= 0 || b !== 0 || c !== 0) reject();
            const x = finite(args[1]),
              y = finite(args[2]);
            const baseline: [number, number] = [finite(a * x + e), finite(d * y + f)];
            const stroke = strokePolicy && row.mode !== 0 ? readStroke() : undefined;
            const fontCSS = context!.font;
            if (kind === "stroke" && row.mode === 2) {
              const previous = actual[actual.length - 1];
              if (
                !previous ||
                previous.kind !== "fill" ||
                previous.order !== last ||
                previous.sourceOrdinal !== row.ordinal ||
                previous.fontCSS !== fontCSS ||
                previous.position[0] !== x ||
                previous.position[1] !== y ||
                previous.transform.some((v, i) => v !== [a, b, c, d, e, f][i]) ||
                !same(previous.stroke, stroke)
              )
                reject();
            }
            const measured = Reflect.apply(originals.get("measureText")!, context, [
              row.fontChar,
            ]) as TextMetrics;
            const [left, right, ascent, descent] = [
              measured.actualBoundingBoxLeft,
              measured.actualBoundingBoxRight,
              measured.actualBoundingBoxAscent,
              measured.actualBoundingBoxDescent,
            ].map(finite);
            const w = finite(left + right),
              h = finite(ascent + descent);
            let bbox: GlyphInk["bbox"] = null;
            if (
              [left, right, ascent, descent].every((value) => value === 0) &&
              !row.unicode.trim() &&
              kind === "fill"
            ) {
              // A real space call remains in the correspondence, without ink bounds.
            } else {
              if (w <= 0 || h <= 0) reject();
              let radius = 0;
              if (kind === "stroke") {
                if (!stroke) reject();
                const cap = stroke!.lineCap === "square" ? Math.SQRT2 : 1;
                const join = stroke!.lineJoin === "miter" ? Math.max(1, stroke!.miterLimit) : 1;
                radius = finite((stroke!.lineWidth / 2) * Math.max(cap, join));
              }
              const x0 = finite(a * (x - left - radius) + e),
                y0 = finite(d * (y - ascent - radius) + f);
              const dw = finite(a * finite(w + 2 * radius)),
                dh = finite(d * finite(h + 2 * radius));
              if (candidateOnly) {
                // Keep source/clip ancestry validation without certifying measured containment.
                clipObserver?.assertInk(last, null);
                bbox = [x0, y0, dw, dh];
              } else {
                if (x0 < 0 || y0 < 0 || x0 + dw > width || y0 + dh > height) reject();
                clipObserver?.assertInk(last, [x0, y0, dw, dh]);
                bbox = [x0 / width, y0 / height, dw / width, dh / height];
              }
            }
            if (bbox === null) clipObserver?.assertInk(last, null);
            // Measurements must not change the evidence or native text state.
            bind(row.fontRef, resolvePageFont, false);
            loadedFace(binding);
            textState(context!, binding, row.fontSize, checkSpacing);
            if (stroke && !same(stroke, readStroke())) reject();
            if (context!.font !== fontCSS) reject();
            const after = context!.getTransform();
            if (
              [after.a, after.b, after.c, after.d, after.e, after.f].some(
                (v, i) => v !== [a, b, c, d, e, f][i],
              )
            )
              reject();
            actual.push({
              kind,
              sourceOrdinal: row.ordinal,
              transform: [a, b, c, d, e, f],
              position: [x, y],
              fontCSS,
              stroke,
              order: last,
              ordinal: perCall++,
              fontRef: row.fontRef,
              text: row.fontChar,
              baseline,
              bbox,
            });
            const boundReference = row.fontRef;
            const assertBoundFont = () => {
              try {
                if (!pageOpen || !claimed || !hooksAlive()) reject();
                alive();
                const current = bind(boundReference, resolvePageFont);
                if (current !== binding) reject();
                loadedFace(binding);
                if (!pageOpen || !hooksAlive()) reject();
              } catch (error) {
                latch(error);
                reject();
              }
            };
            return Object.freeze({
              // Lexically bound source guard: event copies/receiver metadata cannot
              // select another font. This checks this phase, not unseen mutation history.
              assertBoundFont,
              context: context!,
              args: Object.freeze([...args]),
              operatorOrder: last,
              glyphOrdinal: row.ordinal,
              kind,
              sourceOrdinal: row.ordinal,
              callOrdinal: perCall - 1,
              glyph: Object.freeze({
                operatorOrder: last,
                glyphOrdinal: row.ordinal,
                fontRef: row.fontRef,
                unicode: row.unicode,
                fontChar: row.fontChar,
              }),
            });
          };
          for (const method of [
            ...METHODS.filter((method) => !clipPolicy || method !== "clip"),
            ...(strokePolicy ? ["getLineDash" as const] : []),
          ]) {
            descriptors.set(method, Object.getOwnPropertyDescriptor(context, method));
            const original = context[method];
            if (typeof original !== "function") reject();
            originals.set(method, original as (...args: unknown[]) => unknown);
          }
          for (const method of (["fillText", "clip", "strokeText"] as const).filter(
            (method) => !clipPolicy || method !== "clip",
          )) {
            const original = originals.get(method)!;
            const wrapper = function (this: unknown, ...args: unknown[]) {
              let event: NativeGlyphEvent | undefined;
              try {
                if (method === "fillText") event = verifyCall("fill", this, args);
                else if (method === "strokeText" && strokePolicy)
                  event = verifyCall("stroke", this, args);
                else latch();
                if (event && hooksAlive()) beforeNative?.(event);
              } catch (error) {
                latch(error);
              }
              // Instrumentation never skips, duplicates or changes the native call.
              let result;
              try {
                result = Reflect.apply(original, this, args);
              } catch (error) {
                latch(error);
                throw error;
              }
              if (method === "fillText" || (method === "strokeText" && strokePolicy)) {
                try {
                  checkSpacing();
                } catch (error) {
                  latch(error);
                }
              }
              if (event && hooksAlive()) {
                try {
                  afterNative?.(event, result);
                } catch (error) {
                  latch(error);
                }
              }
              return result;
            };
            Object.defineProperty(context, method, {
              configurable: true,
              enumerable: descriptors.get(method)?.enumerable ?? false,
              writable: true,
              value: wrapper,
            });
            wrappers.set(method, wrapper);
          }
          alive();
          task = invokeBridge(input.render, input, [
            { canvas, context, operationsFilter },
          ]) as RenderTask;
          if (!task || !task.promise || typeof task.cancel !== "function") reject();
          if (cancelRequested || disposed || input.signal.aborted) cancel();
          try {
            await task.promise;
            taskFulfilled = true;
          } finally {
            taskSettled = true;
          }
          alive();
          const paints = invokeBridge(input.getTextPaints, input, []) as ReturnType<
            PageInput["getTextPaints"]
          >;
          geometryOwner?.assertStable();
          clipObserver?.finish();
          checkSpacingDescriptors();
          if (spacingDescriptors.size) checkSpacing();
          if (failed) rejectFailure();
          finishShow();
          if (
            last !== source.fnArray.length - 1 ||
            !same(input.operators, source) ||
            !same(input.OPS, OPS) ||
            !same(input.viewport.transform, viewport.transform) ||
            input.viewport.width !== width ||
            input.viewport.height !== height
          )
            reject();
          for (const [reference, binding] of bindings) {
            bind(reference, resolvePageFont);
            loadedFace(binding);
          }
          const events: (ExpectedGlyph | ExpectedPaintGlyph)[] = [];
          const layoutItems = collectTextLayouts(
            source,
            viewport,
            OPS,
            (reference) => bind(reference, resolvePageFont, false).object,
            paints,
            strokePolicy
              ? {
                  supportedPaints: "fill-and-stroke",
                  onExpectedGlyph(event) {
                    if (events.length >= GLYPHS) reject();
                    events.push(event);
                  },
                }
              : (event) => {
                  if (events.length >= GLYPHS) reject();
                  events.push(event);
                },
          );
          if (events.length !== sourceGlyphs.length) reject();
          const glyphs: (GlyphInk | PaintedGlyphInk)[] = [];
          // Reserve the fixed sideband-reference envelope before creating rows;
          // no lookup Map or per-paint slot payload copies are needed.
          if (candidateOnly && events.length * 64 > 64 * 2 ** 20) reject();
          const publishGlyph = (glyph: GlyphInk | PaintedGlyphInk, slot: SourceGlyphSlot) => {
            if (candidateOnly) Object.defineProperty(glyph, "sourceSlot", { value: slot });
            glyphs.push(glyph);
          };
          let count = 0;
          for (let i = 0; i < events.length; i++) {
            const event = events[i],
              row = sourceGlyphs[i];
            if (
              event.operatorOrder !== row.order ||
              event.glyphOrdinal !== row.ordinal ||
              event.fontRef !== row.fontRef ||
              event.unicode !== row.unicode ||
              event.fontSize !== row.fontSize ||
              (event.kind === "no-draw-whitespace") !== row.noDraw
            )
              reject();
            if (event.kind === "no-draw-whitespace") {
              if (event.callOrdinal !== null || event.reason !== "pdfjs-isInFont-false") reject();
              if (strokePolicy)
                publishGlyph(
                  {
                    operatorOrder: event.operatorOrder,
                    glyphOrdinal: event.glyphOrdinal,
                    fontRef: event.fontRef,
                    unicode: event.unicode,
                    fontChar: row.fontChar,
                    paints: [],
                  },
                  event.slot,
                );
              continue;
            }
            const expectedPaints =
              event.kind === "paint"
                ? event.paints
                : [{ kind: "fill" as const, callOrdinal: event.callOrdinal }];
            const paints: PaintedGlyphInk["paints"] = [];
            for (const paint of expectedPaints) {
              const call = actual[count++];
              if (
                !call ||
                call.order !== event.operatorOrder ||
                call.sourceOrdinal !== event.glyphOrdinal ||
                call.ordinal !== paint.callOrdinal ||
                call.kind !== paint.kind ||
                call.fontRef !== event.fontRef ||
                call.text !== event.fontChar ||
                event.fontChar !== row.fontChar ||
                !baselineMatches(call.baseline[0], event.baseline[0]) ||
                !baselineMatches(call.baseline[1], event.baseline[1])
              )
                reject();
              if (event.kind === "paint" && event.strokeState) {
                const stroke = call.stroke;
                if (
                  !stroke ||
                  !strokeNumberMatches(stroke.lineWidth, event.strokeState.lineWidth) ||
                  stroke.lineCap !== event.strokeState.lineCap ||
                  stroke.lineJoin !== event.strokeState.lineJoin ||
                  !strokeNumberMatches(stroke.miterLimit, event.strokeState.miterLimit)
                )
                  reject();
              }
              paints.push({ kind: paint.kind, callOrdinal: paint.callOrdinal, bbox: call.bbox });
            }
            const common = {
              operatorOrder: event.operatorOrder,
              glyphOrdinal: event.glyphOrdinal,
              fontRef: event.fontRef,
              unicode: event.unicode,
              fontChar: event.fontChar,
            };
            if (strokePolicy) publishGlyph({ ...common, paints }, event.slot);
            else
              publishGlyph(
                { ...common, callOrdinal: paints[0].callOrdinal, bbox: paints[0].bbox },
                event.slot,
              );
          }
          if (
            count !== actual.length ||
            canvas.width !== Math.ceil(width) ||
            canvas.height !== Math.ceil(height) ||
            !same(input.operators, source)
          )
            reject();
          for (const [reference, binding] of bindings) {
            bind(reference, resolvePageFont);
            loadedFace(binding);
          }
          checkSpacingDescriptors();
          if (spacingDescriptors.size) checkSpacing();
          geometryOwner?.assertStable();
          clipObserver?.finish();
          alive();
          if (imageAuthority !== undefined) finishImagePass(imageAuthority);
          const output = { layoutItems, glyphs };
          if (candidateOnly) {
            // Precharge a fixed envelope before allocating <=64 reference/Binding
            // rows, plus closure/output references. It is cumulative because a
            // caller may retain every returned guard; this is not RSS accounting.
            const guardMetadata = 64 * (64 + 200 * 2) + 256;
            if (guardMetadata > 32 * 2 ** 20 - sourceGuardMetadataBytes) reject();
            sourceGuardMetadataBytes += guardMetadata;
            // Reuse the existing bounded source snapshot, never clone it again.
            const pageBindings: { reference: string; binding: Binding }[] = [];
            for (const glyph of sourceGlyphs) {
              if (pageBindings.some((row) => row.reference === glyph.fontRef)) continue;
              if (pageBindings.length >= 64 || glyph.fontRef.length > 200) reject();
              const binding = bindings.get(glyph.fontRef);
              if (!binding) reject();
              pageBindings.push(Object.freeze({ reference: glyph.fontRef, binding }));
            }
            let sourceGuardFailed = false,
              checkingSourceFonts = false;
            const assertSourceFonts = (requested?: SourceFontAccounting) => {
              let callbackFailure: unknown;
              let accounting: SourceFontAccounting | undefined;
              try {
                if (
                  !cleanupSucceeded ||
                  sourceGuardFailed ||
                  checkingSourceFonts ||
                  sourceSignal.aborted
                )
                  reject();
                checkingSourceFonts = true;
                if (requested) {
                  // No callback runs before the reentrancy latch is set.
                  try {
                    requested.reserve(256);
                  } catch (error) {
                    callbackFailure = error;
                    throw error;
                  }
                  if (sourceGuardFailed || !checkingSourceFonts || sourceSignal.aborted) reject();
                  const invoke = (bytes?: number) => {
                    try {
                      if (bytes === undefined) requested.visit();
                      else requested.reserve(bytes);
                    } catch (error) {
                      callbackFailure = error;
                      throw error;
                    }
                    if (sourceGuardFailed || !checkingSourceFonts || sourceSignal.aborted) reject();
                  };
                  accounting = {
                    visit() {
                      invoke();
                    },
                    reserve(bytes) {
                      invoke(bytes);
                    },
                  };
                  for (let i = 0; i < 32; i++) accounting.visit();
                }
                for (let i = 0; i < 32; i++) accounting?.visit();
                assertDocument(accounting);
                if (
                  input.operators !== sourceInput ||
                  input.OPS !== sourceOPS ||
                  input.viewport !== sourceViewport ||
                  !same(sourceInput, source, accounting) ||
                  !same(sourceOPS, OPS, accounting) ||
                  sourceViewport.width !== width ||
                  sourceViewport.height !== height ||
                  !same(sourceViewport.transform, viewport.transform, accounting)
                )
                  reject();
                for (const row of pageBindings) {
                  accounting?.visit();
                  const current = bind(row.reference, resolvePageFont, true, accounting);
                  if (current !== row.binding) reject();
                  loadedFace(row.binding, accounting);
                }
                for (let i = 0; i < 32; i++) accounting?.visit();
                assertDocument(accounting);
                if (
                  input.operators !== sourceInput ||
                  input.OPS !== sourceOPS ||
                  input.viewport !== sourceViewport ||
                  !same(sourceInput, source, accounting) ||
                  !same(sourceOPS, OPS, accounting) ||
                  sourceViewport.width !== width ||
                  sourceViewport.height !== height ||
                  !same(sourceViewport.transform, viewport.transform, accounting)
                )
                  reject();
                if (
                  !cleanupSucceeded ||
                  sourceGuardFailed ||
                  !checkingSourceFonts ||
                  sourceSignal.aborted
                )
                  reject();
              } catch (error) {
                sourceGuardFailed = true;
                if (
                  error === callbackFailure &&
                  error instanceof Error &&
                  error.message === "PDF_INK_GEOMETRY_LIMIT"
                )
                  throw error;
                reject();
              } finally {
                checkingSourceFonts = false;
              }
            };
            // Independent of expired event guards' page.failed latch. This checks
            // source/font state at invocation, not unseen change/restore history.
            Object.defineProperty(output, "assertSourceFonts", { value: assertSourceFonts });
          }
          return output;
        } catch (error) {
          latch(error);
          cancel();
          return rejectFailure();
        } finally {
          pageOpen = false;
          if (claimed) {
            // Cancellation must settle before wrappers and the bitmap are released.
            if (task && !taskSettled) {
              cancel();
              try {
                await task.promise;
              } catch {
                /* private render errors stay private */
              }
            }
            if (clipRestorationFailed) latch();
            try {
              if (geometryOwner && !geometryOwner.restore()) latch();
            } catch (error) {
              latch(error);
            }
            try {
              if (clipObserver && !clipObserver.restore()) latch();
            } catch (error) {
              latch(error);
            }
            if (context)
              for (const [method, descriptor] of descriptors) {
                try {
                  if (descriptor) Object.defineProperty(context, method, descriptor);
                  else if (!Reflect.deleteProperty(context, method)) reject();
                } catch (error) {
                  latch(error);
                }
              }
            // Release the bitmap after every descriptor restoration attempt, even on failure.
            if (canvas && !lifetime)
              for (const dimension of ["width", "height"] as const) {
                try {
                  canvas[dimension] = 0;
                } catch (error) {
                  latch(error);
                }
              }
            try {
              input.signal?.removeEventListener("abort", cancel);
            } catch (error) {
              latch(error);
            }
            active = undefined;
            if (lifetime && !failed && taskFulfilled) {
              try {
                captureNativeTransform(context!);
                invokeBridge(lifetime.accept, lifetime, [
                  Object.freeze({
                    check() {
                      if (sourceDisposed) reject();
                      captureNativeTransform(context!);
                    },
                    dispose: disposeSource,
                  }),
                ]);
                handedOff = true;
              } catch (error) {
                latch(error);
              }
            }
            if (lifetime && !handedOff) {
              try {
                disposeSource();
              } catch (error) {
                latch(error);
              }
            }
            closeNativeChannel?.();
            closeNativeChannel = undefined;
            if (failed) rejectFailure();
            cleanupSucceeded = true;
          } else closeNativeChannel?.();
        }
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        active?.cancel();
        capture.dispose();
      },
    } as GlyphInkDocument;
  } catch {
    return reject();
  }
}
