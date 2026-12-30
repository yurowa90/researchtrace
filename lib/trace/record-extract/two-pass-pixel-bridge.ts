import {
  createInternalResourceProducer,
  type InternalFailureSink,
} from "./internal-resource-error";
import { planTextCompositions } from "./text-composition-plan";
import type { SourceGlyphSlot } from "./pdf-text-layout";
import {
  createImageSourceAuthority,
  disposeImageSourceAuthority,
  getImageSourceStats,
  sameImageResources,
  type ImageSourceAuthority,
  type ImageResourceTicket,
} from "./image-source-authority";
import {
  createGlyphCandidateDocument,
  type GlyphCandidateDocument,
  type NativeGlyphEvent,
  type SourceFontAccounting,
} from "./glyph-ink-observer";
import type { StrokeGeometry } from "./rect-clip-observer";
import type { NativeGeometryEvent } from "./native-geometry-owner";
import {
  beginCapturedGroupObservation,
  beginCapturedGroupWitnessObservation,
  beginActualBackdropObservation,
  visitActualBackdropChanges,
  beginSupportBoundContributionProbe,
  createPageCapture,
  createPageSupportOwner,
  observePageSupport,
  type PageCapturedPaint,
} from "./page-support";
import {
  createPixelRegionBudget,
  createPixelRegionIndex,
  disposePixelRegionBudget,
  getPixelRegionStats,
  reservePixelRegionRetained,
  type PixelRegionBudget,
} from "./pixel-region-index";
import { createSparsePixelProvenance } from "./sparse-pixel-provenance";

/** Internal two-pass adapter. Its numeric result is not a registered parser proof.
 * Only the pinned source-authenticated observer hooks supply native calls here.
 * Candidate cumulative read cap: 768 MiB; subordinate read caps: 512 MiB.
 * Core logical working buffers remain bounded to 128 MiB;
 * enabling bitmap XObjects reserves additional pools for a 256 MiB peak cap.
 * Sparse accounting receives a reserved half-budget pool; RSS is not measured.
 */
type PageInput = Omit<
  Parameters<GlyphCandidateDocument["observeCandidatePage"]>[0],
  "imageAuthority" | "nativeTransformLifetime"
> & {
  regionBudget?: PixelRegionBudget;
  supportedImages?: "bitmap-xobject";
  resolveImage?(id: string): unknown;
};
type Source = {
  paintId: number;
  operatorOrder: number;
  callOrdinal: number;
  glyphOrdinal: number | null;
  kind: "text-fill" | "text-stroke" | "geometry-fill" | "geometry-stroke" | "image";
};
type CaptureLease = ReturnType<typeof createPageCapture>;
type SupportResult = ReturnType<typeof observePageSupport>;
type Sparse = ReturnType<typeof createSparsePixelProvenance>;
type Tile = {
  x: number;
  y: number;
  width: number;
  height: number;
  beforeRGBA: Uint8ClampedArray;
  afterRGBA: Uint8ClampedArray;
};
type Paint = {
  source: Source;
  sourceSlot?: SourceGlyphSlot;
  method: string;
  args: readonly (string | number)[];
  signature: string;
  token: PageCapturedPaint;
  geometry?: StrokeGeometry;
  glyph?: NativeGlyphEvent["glyph"];
  imageTicket?: ImageResourceTicket;
};
const ERROR = "PDF_TWO_PASS_PIXELS_NOT_VERIFIED",
  LIMIT = "PDF_RASTER_LIMIT";
const READ_LIMIT = 768 * 2 ** 20,
  LOCAL_READ_LIMIT = 512 * 2 ** 20,
  PEAK_LIMIT = 128 * 2 ** 20;
// Shared page ledger across native passes, support, planner and witness work.
// Individual native/planner/witness calls retain their existing 8M ceiling.
const COMPOSITION_VISIT_LIMIT = 32_000_000,
  COMPOSITION_CALL_VISIT_LIMIT = 8_000_000;
function reject(): never {
  throw new Error(ERROR);
}
type BridgeFunction = (...args: never[]) => unknown;
type BridgeInvocation = {
  producer: ReturnType<typeof createInternalResourceProducer>;
  sink: InternalFailureSink;
  born: WeakSet<object>;
};
type BridgeInvoker = (
  receiver: unknown,
  args: readonly unknown[],
  sink: InternalFailureSink,
) => unknown;
// Only provenance operations use these pinned intrinsics; native/page work
// retains its original calls and accounting.
const ResourceWeakMap = WeakMap,
  ResourceWeakSet = WeakSet,
  resourceApply = Reflect.apply,
  resourceMapGet = WeakMap.prototype.get,
  resourceMapSet = WeakMap.prototype.set,
  resourceSetAdd = WeakSet.prototype.add,
  resourceSetHas = WeakSet.prototype.has,
  resourceDescriptors = Object.getOwnPropertyDescriptors,
  resourceValues = Object.values;
const registeredBridgeFunctions = new ResourceWeakMap<BridgeFunction, BridgeInvoker>();
let bridgeInvocation: BridgeInvocation | undefined;
// Lookup/forward only: registration and invocation identities stay module-private.
// This lazy function is also safe across the bridge/glyph ESM import cycle.
export function invokeRegisteredBridgeFunction(
  fn: BridgeFunction,
  receiver: unknown,
  args: readonly unknown[],
  sink: InternalFailureSink,
): unknown {
  const invoke = resourceApply(resourceMapGet, registeredBridgeFunctions, [fn]) as
    BridgeInvoker | undefined;
  return invoke ? invoke(receiver, args, sink) : resourceApply(fn, receiver, args);
}
function owned<T>(input: T, resourceError = () => new Error(LIMIT)): T {
  let entries = 0,
    strings = 0;
  const copy = (value: unknown, depth: number): unknown => {
    if (++entries > 1_000_000 || depth > 20) throw resourceError();
    if (value === null || value === undefined || typeof value === "boolean") return value;
    if (typeof value === "number") {
      if (!Number.isFinite(value)) reject();
      return value;
    }
    if (typeof value === "string") {
      if ((strings += value.length) > 4_000_000) throw resourceError();
      return value;
    }
    if (Array.isArray(value) || (ArrayBuffer.isView(value) && !(value instanceof DataView))) {
      const array = value as ArrayLike<unknown>;
      if (!Number.isSafeInteger(array.length) || array.length > 1_000_000) throw resourceError();
      const result = [];
      for (let i = 0; i < array.length; i++) result.push(copy(array[i], depth + 1));
      return Object.freeze(result);
    }
    if (typeof value !== "object") reject();
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(value))
      result[key] = copy((value as Record<string, unknown>)[key], depth + 1);
    return Object.freeze(result);
  };
  return copy(input, 0) as T;
}
function primitiveArgs(args: readonly unknown[]): readonly (string | number)[] {
  return Object.freeze(
    args.map((v) => {
      if (typeof v === "string" || (typeof v === "number" && Number.isFinite(v))) return v;
      // Path identity differs between passes; the private source owner already
      // joined its commands/order to the same declared source in each pass.
      if (v && typeof v === "object") return "[source-owned-path]";
      return reject();
    }),
  );
}
function equal(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
function sameGeometry(a: StrokeGeometry | undefined, b: StrokeGeometry | undefined): boolean {
  if (!a || !b) return a === b;
  if (a.segments.length !== b.segments.length) return false;
  for (let i = 0; i < a.segments.length; i++) {
    const left = a.segments[i],
      right = b.segments[i];
    if (
      left.segmentOrdinal !== right.segmentOrdinal ||
      left.x0 !== right.x0 ||
      left.y0 !== right.y0 ||
      left.x1 !== right.x1 ||
      left.y1 !== right.y1
    )
      return false;
  }
  const left = a.pen,
    right = b.pen;
  if (!left || !right) return left === right;
  if (
    left.sourceLineWidth !== right.sourceLineWidth ||
    left.nativeLineWidth !== right.nativeLineWidth ||
    left.lineCap !== right.lineCap ||
    left.lineJoin !== right.lineJoin ||
    left.miterLimit !== right.miterLimit ||
    left.dashOffset !== right.dashOffset ||
    left.minimumDeviceStroke !== right.minimumDeviceStroke ||
    left.dash.length !== right.dash.length
  )
    return false;
  for (let i = 0; i < 6; i++)
    if (
      left.sourceTransform[i] !== right.sourceTransform[i] ||
      left.nativeTransform[i] !== right.nativeTransform[i]
    )
      return false;
  for (let i = 0; i < left.dash.length; i++) if (left.dash[i] !== right.dash[i]) return false;
  return true;
}

function sameSlot(a: SourceGlyphSlot, b: SourceGlyphSlot, visit: () => void): boolean {
  visit();
  if (
    a.rawIndex !== b.rawIndex ||
    a.glyphWidth !== b.glyphWidth ||
    a.tjBefore.length !== b.tjBefore.length
  )
    return false;
  const hasEndA = Object.hasOwn(a, "end"),
    hasEndB = Object.hasOwn(b, "end");
  if (
    hasEndA !== hasEndB ||
    (hasEndA && (!a.end || !b.end || a.end.length !== 2 || b.end.length !== 2))
  )
    return false;
  for (let i = 0; i < 2; i++) {
    visit();
    if (hasEndA && a.end![i] !== b.end![i]) return false;
    if (a.origin[i] !== b.origin[i] || a.advance[i] !== b.advance[i]) return false;
  }
  for (let i = 0; i < a.tjBefore.length; i++) {
    visit();
    const x = a.tjBefore[i],
      y = b.tjBefore[i];
    if (x.rawIndex !== y.rawIndex || x.value !== y.value || x.textDelta !== y.textDelta)
      return false;
  }
  const x = a.state,
    y = b.state;
  if (
    x.fontRef !== y.fontRef ||
    x.fontSize !== y.fontSize ||
    x.hscale !== y.hscale ||
    x.charSpacing !== y.charSpacing ||
    x.wordSpacing !== y.wordSpacing ||
    x.rise !== y.rise ||
    x.mode !== y.mode ||
    x.fillAlpha !== y.fillAlpha ||
    x.strokeAlpha !== y.strokeAlpha ||
    x.fontMatrix.length !== y.fontMatrix.length ||
    x.deviceTextMatrix.length !== y.deviceTextMatrix.length
  )
    return false;
  for (let i = 0; i < x.fontMatrix.length; i++) {
    visit();
    if (x.fontMatrix[i] !== y.fontMatrix[i]) return false;
  }
  for (let i = 0; i < x.deviceTextMatrix.length; i++) {
    visit();
    if (x.deviceTextMatrix[i] !== y.deviceTextMatrix[i]) return false;
  }
  return true;
}

/** Exact intersection of authenticated sorted unique supports. Comparable
 * lengths retain the merge walk; a small support never scans a large prefix. */
function singleFillSupportsOverlap(
  a: readonly number[],
  b: readonly number[],
  visit: () => void,
): boolean {
  if (!a.length || !b.length) return false;
  visit();
  if (a[a.length - 1] < b[0]) return false;
  visit();
  if (b[b.length - 1] < a[0]) return false;
  const shorter = a.length <= b.length ? a : b,
    longer = a.length <= b.length ? b : a;
  if (longer.length <= shorter.length * 8) {
    let ai = 0,
      bi = 0;
    while (ai < a.length && bi < b.length) {
      visit();
      if (a[ai] === b[bi]) return true;
      if (a[ai] < b[bi]) ai++;
      else bi++;
    }
    return false;
  }
  let lower = 0;
  for (const pixel of shorter) {
    visit();
    let upper = longer.length - 1;
    // Lower bounds are monotonic because the shorter support is sorted too.
    while (lower <= upper) {
      visit();
      const middle = lower + Math.floor((upper - lower) / 2),
        value = longer[middle];
      if (value === pixel) return true;
      if (value < pixel) lower = middle + 1;
      else upper = middle - 1;
    }
    if (lower === longer.length) return false;
  }
  return false;
}

/** Private broad phase only. Tile contact never replaces exact pixel tests.
 * The three first-pass channels share buckets; build and query stamps are
 * separate so query order cannot suppress a real candidate. */
function createSingleFillTileCandidates(
  rows: readonly {
    id: number;
    support: readonly number[];
    opaqueOverwritePixels: readonly number[];
    fullyClearedPixels: readonly number[];
  }[],
  width: number,
  height: number,
  accounting: {
    visit(n?: number): void;
    reserve(bytes: number): void;
    release(bytes: number): void;
  },
) {
  const columns = Math.ceil(width / 16),
    tileCount = columns * Math.ceil(height / 16);
  let buckets: Map<number, number[]> | undefined;
  let buildTiles: Uint32Array | undefined,
    queryTiles: Uint32Array | undefined,
    queryCandidates: Uint32Array | undefined;
  let held = 0,
    stamp = 0,
    live = true,
    busy = false;
  const reserve = (bytes: number) => {
    accounting.reserve(bytes);
    held += bytes;
  };
  const dispose = () => {
    if (!live) return;
    live = false;
    buckets?.clear();
    buckets = undefined;
    buildTiles = queryTiles = queryCandidates = undefined;
    const bytes = held;
    held = 0;
    if (bytes) accounting.release(bytes);
  };
  const tileOf = (pixel: number) =>
    Math.floor(Math.floor(pixel / width) / 16) * columns + Math.floor((pixel % width) / 16);
  try {
    // Map/result and three typed-array headers plus their exact data lengths.
    reserve(256 + tileCount * 8 + rows.length * 4);
    buckets = new Map();
    buildTiles = new Uint32Array(tileCount);
    queryTiles = new Uint32Array(tileCount);
    queryCandidates = new Uint32Array(rows.length);
    for (let index = 0; index < rows.length; index++) {
      accounting.visit();
      const row = rows[index];
      for (let channel = 0; channel < 3; channel++) {
        accounting.visit();
        const pixels =
          channel === 0
            ? row.support
            : channel === 1
              ? row.opaqueOverwritePixels
              : row.fullyClearedPixels;
        for (const pixel of pixels) {
          accounting.visit();
          const tile = tileOf(pixel);
          if (buildTiles[tile] === index + 1) continue;
          buildTiles[tile] = index + 1;
          let bucket = buckets.get(tile);
          if (!bucket) {
            // Map entry plus the owned numeric bucket/header, before allocation.
            reserve(96);
            bucket = [];
            buckets.set(tile, bucket);
          }
          reserve(8);
          bucket.push(index);
        }
      }
    }
    return {
      forEach(pixels: readonly number[], callback: (id: number) => void) {
        if (!live || busy) throw new Error("PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
        busy = true;
        try {
          accounting.visit();
          if (stamp === 0xffffffff) {
            // Bounded callers normally never wrap; retain correctness without
            // clearing build stamps or spending unaccounted fill work.
            for (let tile = 0; tile < tileCount; tile++) {
              accounting.visit();
              queryTiles![tile] = 0;
            }
            for (let index = 0; index < rows.length; index++) {
              accounting.visit();
              queryCandidates![index] = 0;
            }
            stamp = 0;
          }
          stamp++;
          for (const pixel of pixels) {
            accounting.visit();
            const tile = tileOf(pixel);
            if (queryTiles![tile] === stamp) continue;
            queryTiles![tile] = stamp;
            const bucket = buckets!.get(tile);
            if (!bucket) continue;
            for (const index of bucket) {
              accounting.visit();
              if (queryCandidates![index] === stamp) continue;
              queryCandidates![index] = stamp;
              callback(rows[index].id);
            }
          }
        } catch (error) {
          dispose();
          throw error;
        } finally {
          busy = false;
        }
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}

export function createTwoPassPixelBridge(ownerDocument: Document) {
  // Issue before glyph/rect instrumentation can replace the global constructor.
  const owner = createPageSupportOwner(ownerDocument);
  const observer = createGlyphCandidateDocument(ownerDocument);
  let disposed = false,
    active = false;
  const defaultRegionBudget = createPixelRegionBudget();
  type Session = { live: boolean; budget: PixelRegionBudget; budgetLive(): void; revoke(): void };
  const sessions = new Set<Session>();
  const revokeClosedBudget = (budget: PixelRegionBudget) => {
    // A page-local index failure is not a shared-budget failure. The zero-byte
    // lifetime lease stays live for local failures, but shared failure/disposal
    // revokes it together with every owner in that exact budget.
    let closed = false;
    for (const session of sessions)
      if (session.budget === budget) {
        try {
          session.budgetLive();
        } catch {
          closed = true;
          break;
        }
      }
    if (closed)
      for (const session of [...sessions]) if (session.budget === budget) session.revoke();
  };
  return {
    async observePage(input: PageInput) {
      const producer = createInternalResourceProducer();
      const resourceError = () => {
        const error = producer.createError();
        if (bridgeInvocation?.producer === producer)
          resourceApply(resourceSetAdd, bridgeInvocation.born, [error]);
        return error;
      };
      const registerCall = (fn: BridgeFunction) => {
        const invoke: BridgeInvoker = (receiver, args, sink) => {
          const previous = bridgeInvocation;
          const current: BridgeInvocation = { producer, sink, born: new ResourceWeakSet<object>() };
          bridgeInvocation = current;
          try {
            return resourceApply(fn, receiver, args);
          } catch (error) {
            const own =
              ((typeof error === "object" && error !== null) || typeof error === "function") &&
              resourceApply(resourceSetHas, current.born, [error]);
            sink(error, own);
            throw error;
          } finally {
            bridgeInvocation = previous;
          }
        };
        resourceApply(resourceMapSet, registeredBridgeFunctions, [fn, invoke]);
      };
      type CandidateInput = Parameters<GlyphCandidateDocument["observeCandidatePage"]>[0] & {
        supportedPaints: "fill-and-stroke";
      };
      const registerInput = (options: CandidateInput) => {
        registerCall(options.render);
        registerCall(options.getTextPaints);
        if (options.nativeTransformLifetime) registerCall(options.nativeTransformLifetime.accept);
        for (const object of [options.nativeHooks, options.nativeTransformLifetime?.accounting]) {
          if (!object) continue;
          for (const descriptor of resourceValues(resourceDescriptors(object)))
            if (typeof descriptor.value === "function") registerCall(descriptor.value);
        }
        return options;
      };
      const continuation = <T extends BridgeFunction>(fn: T): T => {
        const sink = bridgeInvocation?.producer === producer ? bridgeInvocation.sink : undefined;
        if (!sink) return fn;
        registerCall(fn);
        return function (this: unknown, ...args: unknown[]) {
          return invokeRegisteredBridgeFunction(fn, this, args, sink);
        } as unknown as T;
      };
      const continueRender = (promise: Promise<unknown>, callback: () => void) =>
        promise.then(continuation(callback));
      const copyOwned = <T>(value: T): T => owned(value, resourceError);
      if (disposed || active || !input || input.nativeHooks !== undefined) reject();
      if (
        input.supportedGeometry !== "source-paths" ||
        input.supportedClips !== "rectangular-end-path" ||
        input.supportedPaints !== "fill-and-stroke"
      )
        reject();
      const imagesEnabled = input.supportedImages === "bitmap-xobject";
      if (
        "imageAuthority" in input ||
        (input.supportedImages !== undefined && !imagesEnabled) ||
        (imagesEnabled
          ? typeof input.resolveImage !== "function"
          : input.resolveImage !== undefined)
      )
        reject();
      // Separate pools make image reads/working buffers jointly bounded with the core.
      const imageReadPool = imagesEnabled ? 128 * 2 ** 20 : 0;
      const imagePeakPool = imagesEnabled ? 64 * 2 ** 20 : 0;
      const imageSnapshotPool = imagesEnabled ? 32 * 2 ** 20 : 0;
      const maxPeak = PEAK_LIMIT + (imagesEnabled ? 128 * 2 ** 20 : 0);
      let imageAuthority: ImageSourceAuthority | undefined;
      const leases: CaptureLease[] = [];
      const sourceLeases: { check(): void; dispose(): void }[] = [];
      let resultSession: Session | undefined;
      let regionLifetime: ReturnType<typeof reservePixelRegionRetained> | undefined;
      let region: ReturnType<typeof createPixelRegionIndex> | undefined;
      let composedFlags: Uint8Array | undefined;
      let compositionRetained: ReturnType<typeof reservePixelRegionRetained> | undefined;
      let glyphGroupFlags: Uint8Array | undefined;
      let glyphGroupRetained: ReturnType<typeof reservePixelRegionRetained> | undefined;
      let witnessObservation: ReturnType<typeof beginCapturedGroupWitnessObservation> | undefined;
      let witnessPool = 0;
      let witnessReadLimit = 0,
        witnessPeakLimit = 0,
        witnessVisitLimit = 0,
        witnessFinishPeakLimit = 0;
      let witnessReadDebt = 0,
        witnessVisitDebt = 0;
      const witnessAttributes: { width: string | null; height: string | null } = {
        width: null,
        height: null,
      };
      const nativeAttribute = document.defaultView!.Element.prototype.getAttribute;
      const witnessGroups: { groupId: number; paintIds: number[]; witnessPixels: number[] }[] = [];
      let witnessManifest: number[] = [];
      const witnessFontGuards: (() => void)[] = [];
      const closeWitness = () => {
        try {
          witnessObservation?.dispose();
        } finally {
          witnessObservation = undefined;
          witnessFontGuards.length = 0;
          if (witnessPool) {
            release(witnessPool);
            witnessPool = 0;
          }
        }
      };
      const strokeOffLine = new Map<number, Uint32Array>();
      const strokeRetainedLeases: ReturnType<typeof reservePixelRegionRetained>[] = [];
      const releaseStrokeBuffers = () => {
        // Buffer references/capabilities belong to this bridge. Numeric leases
        // only return logical accounting and never clear arbitrary buffers.
        strokeOffLine.clear();
        singleFillProofs?.clear();
        singleFillProofs = undefined;
        singleFillRetained?.dispose();
        singleFillRetained = undefined;
        closeSingleFillWork();
        for (const group of markerGroups.values()) {
          group.observer?.dispose();
          group.boundary.clear();
          group.footprint.clear();
        }
        markerGroups.clear();
        markerGeometry.clear();
        sourceTextPaints = [];
        for (const lease of markerRetainedLeases) lease.dispose();
        markerRetainedLeases.length = 0;
        glyphGroupFlags = undefined;
        glyphGroupRetained?.dispose();
        glyphGroupRetained = undefined;
        composedFlags = undefined;
        compositionRetained?.dispose();
        compositionRetained = undefined;
        for (const lease of strokeRetainedLeases) lease.dispose();
        strokeRetainedLeases.length = 0;
      };
      const suppliedRegionBudget = input.regionBudget;
      const regionBudget =
        suppliedRegionBudget === undefined ? defaultRegionBudget : suppliedRegionBudget;
      let support: SupportResult | undefined, sparse: Sparse | undefined;
      let textSupport: Uint8Array | undefined, earlierTextSupport: Uint8Array | undefined;
      let firstFrame: Uint8ClampedArray | undefined;
      let closeHelperReservation: (() => void) | undefined;
      type MarkerGroup = {
        paintId: number;
        rect: [number, number, number, number];
        axes: number[];
        members: number[];
        memberSet: Set<number>;
        visitBudget: number;
        ranges: [number, number][];
        boundary: Set<number>;
        footprint: Set<number>;
        color: string;
        textOverlap?: boolean;
        reason?: string;
        complete: boolean;
        observer?: ReturnType<typeof beginCapturedGroupObservation>;
        peak: number;
        area: number;
      };
      const markerGroups = new Map<number, MarkerGroup>();
      // Private evidence only: never append these samples to native tiles,
      // sparse provenance, effects, composition flags or group witnesses.
      type SingleFillTile = {
        x: number;
        y: number;
        width: number;
        height: number;
        indices: number[];
      };
      type SingleFillObservation = {
        front: number;
        rear: number;
        pixels: readonly number[];
        shared: Uint8Array;
        before: Uint32Array;
        previous: Uint32Array;
        changed: Uint8Array;
        tiles: SingleFillTile[];
        nextPaint: number;
        activePaint: number | null;
        contributed: boolean;
        valid: boolean;
      };
      let singleFillObservations: SingleFillObservation[] | undefined;
      let singleFillProofs: Map<number, number> | undefined;
      let singleFillRetained: ReturnType<typeof reservePixelRegionRetained> | undefined;
      let singleFillWorking = 0;
      const reserveSingleFill = (bytes: number) => {
        reserve(bytes);
        singleFillWorking += bytes;
      };
      const closeSingleFillWork = () => {
        singleFillObservations = undefined;
        if (singleFillWorking) {
          release(singleFillWorking);
          singleFillWorking = 0;
        }
      };
      const markerGeometry = new Map<number, StrokeGeometry>();
      const markerRetainedLeases: ReturnType<typeof reservePixelRegionRetained>[] = [];
      let sourceTextPaints: ReturnType<PageInput["getTextPaints"]> = [];
      let groupPool = 0,
        groupTransientPeak = 0,
        markerVisits = 0;
      const visitMarker = (n = 1) => {
        if (!Number.isSafeInteger(n) || n < 0 || n > 8_000_000 - markerVisits)
          throw resourceError();
        markerVisits += n;
      };
      const retainMarker = (n: number) => {
        reserve(n);
        markerRetainedLeases.push(reservePixelRegionRetained(regionBudget, n));
      };
      const stopGroup = (group: MarkerGroup, error: unknown) => {
        group.observer?.dispose();
        group.observer = undefined;
        group.complete = false;
        if (error instanceof Error && error.message === LIMIT) throw error;
        group.reason = "native-group-not-verified";
      };
      const backdropCandidates = new Set<number>();
      let backdropPool = 0;
      let backdropActivePool = 0;
      let backdropHeld = 0;
      let backdropReady = false;
      let backdropWindow = false;
      let backdropReferenceLimit = 0;
      let backdropObservation: ReturnType<typeof beginActualBackdropObservation> | undefined;
      let backdropSupport: SupportResult | undefined;
      const closeBackdrop = () => {
        // Detach before disposal: a throwing or repeated close cannot refund.
        const held = backdropHeld,
          ready = backdropReady;
        backdropHeld = 0;
        backdropReady = false;
        try {
          backdropObservation?.dispose();
        } finally {
          backdropObservation = undefined;
          backdropSupport?.dispose();
          backdropSupport = undefined;
        }
        if (held && ready) release(held);
      };
      let reads = 0,
        resident = 0,
        peak = 0;
      let measuringPrelude = false,
        preludeBaseline = 0,
        preludePeak = 0;
      let preludeExtraPeak: number | undefined;
      const reserve = (bytes: number) => {
        if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > maxPeak - resident)
          throw resourceError();
        resident += bytes;
        peak = Math.max(peak, resident);
        if (measuringPrelude) preludePeak = Math.max(preludePeak, resident);
      };
      const release = (bytes: number) => {
        resident -= bytes;
      };
      const selectionResident = () => resident + (backdropWindow ? backdropPool - backdropHeld : 0);
      const charge = (bytes: number) => {
        if (bytes > READ_LIMIT - reads) throw resourceError();
        reads += bytes;
      };
      const readAllowance = (futureBytes: number) => {
        const remaining = READ_LIMIT - reads;
        if (
          !Number.isSafeInteger(futureBytes) ||
          futureBytes < 0 ||
          !Number.isSafeInteger(remaining) ||
          remaining < futureBytes
        )
          throw resourceError();
        return Math.min(LOCAL_READ_LIMIT, remaining - futureBytes);
      };
      const signal = input.signal;
      const check = () => {
        if (disposed || !signal || signal.aborted) reject();
      };
      active = true;
      try {
        check();
        regionLifetime = reservePixelRegionRetained(regionBudget, 0);
        const priorRegionRetained = getPixelRegionStats(regionBudget).retainedBytes;
        reserve(priorRegionRetained);
        const operators = copyOwned(input.operators),
          OPS = copyOwned(input.OPS);
        const viewport = copyOwned({
          width: input.viewport.width,
          height: input.viewport.height,
          transform: Array.from(input.viewport.transform),
        });
        reserve(JSON.stringify({ operators, OPS, viewport }).length * 2);
        const width = Math.ceil(viewport.width),
          height = Math.ceil(viewport.height),
          pageBytes = width * height * 4;
        if (!Number.isSafeInteger(pageBytes) || width < 1 || height < 1 || pageBytes > 128_000_000)
          throw resourceError();
        if (imagesEnabled) {
          reserve(imagePeakPool);
          imageAuthority = createImageSourceAuthority({
            accounting: {
              consumeReadBytes(bytes) {
                check();
                if (!Number.isSafeInteger(bytes) || bytes < 0) throw resourceError();
                charge(bytes);
              },
            },
            ownerDocument,
            source: operators,
            OPS,
            viewport,
            resolveImage: input.resolveImage!,
            signal,
            limits: { readBytes: imageReadPool, peakBytes: imagePeakPool },
          });
        }
        const render = input.render,
          getTextPaints = input.getTextPaints,
          resolveFont = input.resolveFont;
        if (
          typeof render !== "function" ||
          typeof getTextPaints !== "function" ||
          typeof resolveFont !== "function"
        )
          reject();
        const stable = () => {
          check();
          if (
            !equal(copyOwned(input.operators), operators) ||
            !equal(copyOwned(input.OPS), OPS) ||
            !equal(
              {
                width: input.viewport.width,
                height: input.viewport.height,
                transform: Array.from(input.viewport.transform),
              },
              viewport,
            )
          )
            reject();
        };
        const read = (
          context: CanvasRenderingContext2D,
          x: number,
          y: number,
          w: number,
          h: number,
        ) => {
          check();
          const bytes = w * h * 4;
          charge(bytes);
          reserve(bytes);
          try {
            const data = context.getImageData(x, y, w, h).data;
            check();
            return data;
          } catch (error) {
            release(bytes);
            throw error;
          }
        };
        const packedSingleFill = (bytes: Uint8ClampedArray, offset: number) =>
          bytes[offset] +
          bytes[offset + 1] * 256 +
          bytes[offset + 2] * 65536 +
          bytes[offset + 3] * 16777216;
        const beforeSingleFill = (context: CanvasRenderingContext2D, id: number) => {
          if (!singleFillObservations) return;
          for (const observation of singleFillObservations) {
            visitMarker();
            if (id < observation.front) continue;
            if (observation.nextPaint !== id || observation.activePaint !== null) reject();
            observation.activePaint = id;
            for (const tile of observation.tiles) {
              visitMarker();
              const bytes = read(context, tile.x, tile.y, tile.width, tile.height);
              try {
                for (const index of tile.indices) {
                  visitMarker();
                  const pixel = observation.pixels[index];
                  const offset =
                    ((Math.floor(pixel / width) - tile.y) * tile.width + (pixel % width) - tile.x) *
                    4;
                  const value = packedSingleFill(bytes, offset);
                  // The native preamble was authenticated as opaque white.
                  if (
                    value !== (id === observation.front ? 0xffffffff : observation.previous[index])
                  )
                    observation.valid = false;
                  observation.before[index] = value;
                }
              } finally {
                release(bytes.length);
              }
            }
          }
        };
        const afterSingleFill = (
          context: CanvasRenderingContext2D,
          id: number,
          actualBackdropChanges: readonly number[] | undefined,
        ) => {
          if (!singleFillObservations) return;
          for (const observation of singleFillObservations) {
            visitMarker();
            if (id < observation.front) continue;
            if (observation.activePaint !== id || observation.nextPaint !== id) reject();
            for (const tile of observation.tiles) {
              visitMarker();
              const bytes = read(context, tile.x, tile.y, tile.width, tile.height);
              try {
                for (const index of tile.indices) {
                  visitMarker();
                  const pixel = observation.pixels[index];
                  const offset =
                    ((Math.floor(pixel / width) - tile.y) * tile.width + (pixel % width) - tile.x) *
                    4;
                  const value = packedSingleFill(bytes, offset);
                  const changed = value !== observation.before[index];
                  observation.changed[index] = changed ? 1 : 0;
                  if (id === observation.front) {
                    if (changed && !observation.shared[index]) observation.contributed = true;
                  } else if (changed && (id !== observation.rear || !observation.shared[index]))
                    observation.valid = false;
                  observation.previous[index] = value;
                }
              } finally {
                release(bytes.length);
              }
            }
            if (backdropCandidates.has(id)) {
              if (!actualBackdropChanges) reject();
              let at = 0;
              for (let index = 0; index < observation.pixels.length; index++) {
                visitMarker();
                const pixel = observation.pixels[index];
                while (at < actualBackdropChanges.length && actualBackdropChanges[at] < pixel) {
                  visitMarker();
                  at++;
                }
                if ((actualBackdropChanges[at] === pixel) !== (observation.changed[index] === 1))
                  reject();
              }
            }
            observation.activePaint = null;
            observation.nextPaint++;
          }
        };
        const paints: Paint[] = [],
          trace: string[] = [];
        const effects: {
          paintId: number;
          changedPixels: number;
          intersectsTextSupport: boolean;
          intersectsEarlierTextSupport: boolean;
        }[] = [];
        let effectVisits = 0;
        const visitEffect = () => {
          if (++effectVisits > 8_000_000) throw resourceError();
        };
        const paintKey = (order: number, glyph: number, call: number, kind: string) =>
          `${order}/${glyph}/${call}/${kind}`;
        let compositionVisits = 0;
        const visitComposition = () => {
          if (++compositionVisits > COMPOSITION_VISIT_LIMIT) throw resourceError();
        };
        type Pair = {
          earlierPaintId: number;
          laterPaintId: number;
          pixels: readonly number[];
          probe?: ReturnType<typeof beginSupportBoundContributionProbe>;
          guardA?: () => void;
          peak: number;
          planned?: {
            roiArea: number;
            count: number;
            readBytes: number;
            visits: number;
            peak: number;
          };
          planningOpen?: boolean;
          success: boolean;
        };
        const pairs: Pair[] = [];
        const starts = new Map<number, Pair>(),
          ends = new Map<number, Pair>();
        let helperHeld = 0,
          helperActive = 0;
        const helperPeakFor = (roiArea: number, count: number) => {
          visitComposition();
          const peak = Math.max(
            pageBytes + 12 * count + 192 + 512,
            2 * pageBytes + 16 * roiArea + 4 * count + 192 + 512,
          );
          if (!Number.isSafeInteger(peak) || peak > PEAK_LIMIT) throw resourceError();
          return peak;
        };
        const closeProbe = (pair: Pair) => {
          const probe = pair.probe,
            claim = pair.peak;
          pair.probe = undefined;
          pair.peak = 0; // detach once before disposal can forward/reenter
          try {
            probe?.dispose();
          } finally {
            if (claim) {
              if (claim > helperActive) reject();
              helperActive -= claim;
            }
          }
        };
        closeHelperReservation = () => {
          if (!helperHeld && !helperActive) return;
          let firstError: unknown,
            failed = false;
          for (const pair of pairs) {
            try {
              closeProbe(pair);
            } catch (error) {
              if (!failed) firstError = error;
              failed = true;
            }
          }
          if (helperActive !== 0) reject();
          if (helperHeld) {
            const held = helperHeld;
            helperHeld = 0;
            release(held);
          }
          if (failed) throw firstError;
        };
        const numericProbe = (pair: Pair, action: () => void) => {
          try {
            action();
          } catch (error) {
            closeProbe(pair);
            if (!(error instanceof Error) || error.message !== "PDF_PIXEL_INK_NOT_VERIFIED")
              throw error;
          }
        };
        const probeBefore = (event: NativeGlyphEvent, id: number) => {
          const prior = ends.get(id),
            next = starts.get(id);
          if (!prior && !next) return;
          first.output.assertSourceFonts();
          event.assertBoundFont();
          prior?.guardA?.();
          if (next) {
            next.guardA = event.assertBoundFont;
            // The immutable manifest's ROI was scanned once before sparse
            // allocation. Runtime verifies the exact stored cost, not a bbox
            // supplied by a caller or another glyph's contribution evidence.
            const planned = next.planned;
            if (!planned || planned.count !== next.pixels.length || next.peak || next.probe)
              reject();
            const { roiArea, count, readBytes, visits } = planned;
            const helperPeak = helperPeakFor(roiArea, count);
            if (helperPeak !== planned.peak || visits > COMPOSITION_VISIT_LIMIT - compositionVisits)
              throw resourceError();
            compositionVisits += visits;
            charge(readBytes);
            if (helperPeak > helperHeld - helperActive) throw resourceError();
            helperActive += helperPeak;
            next.peak = helperPeak;
            // The shared resident ledger already holds the complete simultaneous
            // claim envelope, including borrowed actual D. No second reserve.
            numericProbe(next, () => {
              next.probe = beginSupportBoundContributionProbe({
                owner,
                support: support!,
                earlier: paints[next.earlierPaintId].token,
                later: paints[next.laterPaintId].token,
                context: event.context,
                pixels: next.pixels,
                limits: { readBytes, peakBytes: helperPeak, visits },
              });
            });
            event.assertBoundFont();
          }
          prior?.guardA?.();
          first.output.assertSourceFonts();
        };
        const probeAfter = (event: NativeGlyphEvent, id: number) => {
          const prior = ends.get(id),
            next = starts.get(id);
          if (!prior && !next) return;
          first.output.assertSourceFonts();
          event.assertBoundFont();
          prior?.guardA?.();
          if (next?.probe) numericProbe(next, () => next.probe!.afterEarlier(event.context));
          if (prior?.probe) {
            numericProbe(prior, () => {
              const result = prior.probe!.finish(event.context);
              prior.success = result.preserved;
            });
            closeProbe(prior);
          }
          event.assertBoundFont();
          prior?.guardA?.();
          first.output.assertSourceFonts();
        };
        // Producer slot payload + bridge-owned first-pass snapshot/reference
        // envelopes are reserved before collectTextLayouts allocates either pass.
        let rawTextEntries = 0;
        for (let i = 0; i < operators.fnArray.length; i++)
          if (operators.fnArray[i] === OPS.showText) {
            const row = operators.argsArray[i] as readonly unknown[];
            if (!Array.isArray(row) || !Array.isArray(row[0])) reject();
            rawTextEntries += row[0].length;
            if (rawTextEntries > 50_000) throw resourceError();
          }
        // Each source path has at most five commands (four stroke segments).
        // Reserve authorization/event sideband before native callbacks allocate
        // it; bridge-owned copies and serialized trace are charged separately.
        let geometryCallPool = 0;
        for (const op of operators.fnArray) {
          if (op === OPS.constructPath) geometryCallPool += 64 + 4 * 40 + 1024;
          // A GState row can update all 32 bounded entries. Other pen rows
          // own one state/binding snapshot plus at most a 64-number dash.
          if (op === OPS.setGState) geometryCallPool += 32 * (256 + 544);
          else if (
            op === OPS.setLineWidth ||
            op === OPS.setLineCap ||
            op === OPS.setLineJoin ||
            op === OPS.setMiterLimit ||
            op === OPS.setDash
          )
            geometryCallPool += 256 + 544;
        }
        const passFixedBytes =
          pageBytes + imageSnapshotPool + geometryCallPool + rawTextEntries * 2048;
        if (!Number.isSafeInteger(passFixedBytes) || passFixedBytes < 0) throw resourceError();
        const run = async (pass: 0 | 1) => {
          check();
          stable();
          if (pass === 0) {
            if (measuringPrelude || preludeExtraPeak !== undefined) reject();
            preludeBaseline = preludePeak = resident;
            measuringPrelude = true;
          }
          reserve(passFixedBytes);
          const lease = createPageCapture({
            nativeTransforms: true,
            width,
            height,
            owner,
            limits: { imageBytes: imageSnapshotPool },
          });
          leases.push(lease);
          let paintAt = 0,
            traceAt = 0,
            background = false,
            proofRead = false;
          let pending: { event: object; paint: Paint; tiles: Tile[]; borrowed: number } | undefined;
          let preambleEvent: NativeGeometryEvent | undefined;
          let final: Uint8ClampedArray | undefined;
          const record = (value: unknown) => {
            const encoded = JSON.stringify(value);
            if (pass === 0) {
              if (trace.length >= 400_000) throw resourceError();
              reserve(encoded.length * 2 + 8);
              trace.push(encoded);
            } else {
              reserve(encoded.length * 2);
              try {
                if (trace[traceAt++] !== encoded) reject();
              } finally {
                release(encoded.length * 2);
              }
            }
          };
          const before = (
            event: NativeGlyphEvent | NativeGeometryEvent,
            method: string,
            source: Source,
            glyph?: NativeGlyphEvent["glyph"],
          ) => {
            check();
            if (pending || !background || source.paintId >= 100_000) reject();
            const snapshot = lease.captureFrom(
              {
                id: source.paintId,
                method: method as "fill" | "stroke" | "fillText" | "strokeText" | "drawImage",
                args: event.args,
              },
              event.context,
            );
            const observedGeometry = "geometry" in event ? event.geometry : undefined;
            if (
              source.kind === "geometry-stroke"
                ? !observedGeometry?.pen
                : observedGeometry !== undefined
            )
              reject();
            if (observedGeometry) reserve(32 + observedGeometry.segments.length * 40 + 1024);
            const paint: Paint = {
              source: Object.freeze({ ...source }),
              method,
              args: primitiveArgs(event.args),
              signature: snapshot.signature,
              token: snapshot.paint,
              glyph: glyph === undefined ? undefined : copyOwned(glyph),
              imageTicket: "imageTicket" in event ? event.imageTicket : undefined,
              geometry: observedGeometry ? copyOwned(observedGeometry) : undefined,
            };
            if (source.kind === "image") {
              if (!paint.imageTicket || !imageAuthority) reject();
              if (
                pass === 1 &&
                (!paints[paintAt]?.imageTicket ||
                  !sameImageResources(paints[paintAt].imageTicket!, paint.imageTicket))
              )
                reject();
            } else if (paint.imageTicket !== undefined) reject();
            // Nominal owned metadata/string units, separate from native RGBA reads.
            reserve(128 + paint.signature.length * 2 + JSON.stringify(paint.args).length * 2);
            record({
              type: "paint",
              source: paint.source,
              method,
              args: paint.args,
              state: paint.signature,
              glyph,
              geometry: paint.geometry,
            });
            if (pass === 0) paints.push(paint);
            else if (
              !equal(
                {
                  source: paints[paintAt]?.source,
                  method: paints[paintAt]?.method,
                  args: paints[paintAt]?.args,
                  signature: paints[paintAt]?.signature,
                },
                {
                  source: paint.source,
                  method,
                  args: paint.args,
                  signature: paint.signature,
                },
              )
            )
              reject();
            if (pass === 1 && !sameGeometry(paints[paintAt]?.geometry, paint.geometry)) reject();
            if (pass === 1 && witnessGroups.length) {
              if (!witnessObservation) reject();
              first.output.assertSourceFonts();
              if ("assertBoundFont" in event) {
                event.assertBoundFont();
                witnessFontGuards.push(event.assertBoundFont);
              }
              witnessObservation.append(paint.token);
              first.output.assertSourceFonts();
            }
            const tiles: Tile[] = [];
            let borrowed = 0;
            if (pass === 1) {
              const supportPaint = support!.paints[paintAt];
              if (!supportPaint || supportPaint.id !== source.paintId) reject();
              const columns = Math.ceil(width / 16),
                occupied = new Set<number>();
              for (const pixel of supportPaint.support) {
                const key =
                  Math.floor(Math.floor(pixel / width) / 16) * columns +
                  Math.floor((pixel % width) / 16);
                if (!occupied.has(key)) {
                  reserve(8);
                  borrowed += 8;
                  occupied.add(key);
                }
              }
              for (const key of [...occupied].sort((a, b) => a - b)) {
                const x = (key % columns) * 16,
                  y = Math.floor(key / columns) * 16;
                const w = Math.min(16, width - x),
                  h = Math.min(16, height - y);
                const beforeRGBA = read(event.context, x, y, w, h);
                borrowed += beforeRGBA.length;
                reserve(64);
                borrowed += 64;
                tiles.push({
                  x,
                  y,
                  width: w,
                  height: h,
                  beforeRGBA,
                  afterRGBA: new Uint8ClampedArray(0),
                });
              }
            }
            if (pass === 1 && backdropCandidates.has(source.paintId)) {
              // Keep the pinned guard text shared with the source-body contract.
              // prettier-ignore
              if (backdropObservation || backdropSupport || !backdropPool || backdropHeld || !backdropWindow)
                reject();
              backdropReady = false;
              reserve(backdropActivePool);
              backdropHeld = backdropActivePool;
              // Use this pass's exact token/context, never rebind a pass-zero receipt.
              backdropSupport = observePageSupport({
                owner,
                width,
                height,
                paints: [paint.token],
                mode: "reference",
                limits: { readBytes: pageBytes * 2, peakBytes: backdropReferenceLimit },
              });
              const expected = support!.paints[paintAt],
                actual = backdropSupport.paints[0];
              for (const key of [
                "support",
                "clipped",
                "opaqueOverwritePixels",
                "fullyClearedPixels",
              ] as const) {
                if (
                  expected[key].length !== actual[key].length ||
                  expected[key].some((value, index) => value !== actual[key][index])
                )
                  reject();
              }
              if (
                expected.clipLoss !== actual.clipLoss ||
                expected.pageBoundaryContact !== actual.pageBoundaryContact
              )
                reject();
              backdropObservation = beginActualBackdropObservation({
                owner,
                support: backdropSupport,
                paint: paint.token,
                context: event.context,
                limits: {
                  readBytes: pageBytes * 4,
                  peakBytes: pageBytes * 19 + 4096,
                  visits: 8_000_000 - effectVisits,
                },
              });
              backdropReady = true;
            }
            if (pass === 1)
              for (const group of markerGroups.values()) {
                visitMarker();
                if (group.reason || !group.memberSet.has(source.paintId)) continue;
                try {
                  if (source.paintId === group.members[0]) {
                    if (group.observer) reject();
                    group.observer = beginCapturedGroupObservation({
                      owner,
                      firstPaint: paint.token,
                      context: event.context,
                      memberIds: group.members,
                      ranges: group.ranges,
                      finalReference: true,
                      limits: {
                        readBytes: group.area * 16,
                        peakBytes: group.peak,
                        visits: group.visitBudget,
                      },
                    });
                  } else {
                    if (!group.observer) reject();
                    group.observer.append(paint.token);
                  }
                } catch (error) {
                  stopGroup(group, error);
                }
              }
            if (pass === 1) beforeSingleFill(event.context, source.paintId);
            pending = { event, paint, tiles, borrowed };
          };
          const after = (event: NativeGlyphEvent | NativeGeometryEvent) => {
            check();
            if (!pending || pending.event !== event) reject();
            if (pass === 1) {
              for (const tile of pending.tiles) {
                tile.afterRGBA = read(event.context, tile.x, tile.y, tile.width, tile.height);
                pending.borrowed += tile.afterRGBA.length;
              }
              let actualBackdropChanges: number[] | undefined;
              if (backdropObservation) {
                const receipt = backdropObservation.finish();
                actualBackdropChanges = [];
                const columns = Math.ceil(width / 16);
                // Existing tiles are unique aligned 16px blocks; additional
                // private B/C observations are exact one-pixel tiles outside them.
                reserve(pending.tiles.length * 16);
                pending.borrowed += pending.tiles.length * 16;
                const covered = new Map<number, Tile>();
                for (const tile of pending.tiles)
                  covered.set(Math.floor(tile.y / 16) * columns + Math.floor(tile.x / 16), tile);
                visitActualBackdropChanges(
                  receipt,
                  {
                    owner,
                    support: backdropSupport!,
                    paint: pending.paint.token,
                    context: event.context,
                  },
                  (pixel, before, after) => {
                    check();
                    visitEffect();
                    reserve(16);
                    pending!.borrowed += 16;
                    actualBackdropChanges!.push(pixel);
                    const x = pixel % width,
                      y = Math.floor(pixel / width);
                    const tile = covered.get(Math.floor(y / 16) * columns + Math.floor(x / 16));
                    const packed = (bytes: Uint8ClampedArray, offset: number) =>
                      bytes[offset] +
                      bytes[offset + 1] * 256 +
                      bytes[offset + 2] * 65536 +
                      bytes[offset + 3] * 16777216;
                    if (tile) {
                      const offset = ((y - tile.y) * tile.width + x - tile.x) * 4;
                      if (
                        packed(tile.beforeRGBA, offset) !== before ||
                        packed(tile.afterRGBA, offset) !== after
                      )
                        reject();
                    } else {
                      reserve(80);
                      pending!.borrowed += 80;
                      const unpack = (value: number) =>
                        new Uint8ClampedArray([
                          value % 256,
                          Math.floor(value / 256) % 256,
                          Math.floor(value / 65536) % 256,
                          Math.floor(value / 16777216),
                        ]);
                      pending!.tiles.push({
                        x,
                        y,
                        width: 1,
                        height: 1,
                        beforeRGBA: unpack(before),
                        afterRGBA: unpack(after),
                      });
                    }
                  },
                );
                const markerGroup = markerGroups.get(pending.paint.source.paintId);
                if (markerGroup) {
                  retainMarker(64 + actualBackdropChanges.length * 24);
                  if (receipt.clipAffected.length) markerGroup.reason = "actual-marker-clip";
                  // Alpha defines the authenticated native shape, but only an
                  // actual backdrop change can witness its visible presence.
                  const line = pending.paint.geometry!.segments[0];
                  const horizontal =
                    Math.abs((line.x1 - line.x0) * width) >= Math.abs((line.y1 - line.y0) * height);
                  const bins = horizontal ? width : height;
                  const temporary = bins * 2 + 128;
                  reserve(temporary);
                  try {
                    const body = new Uint8Array(bins),
                      changed = new Uint8Array(bins);
                    const binOf = (pixel: number) =>
                      horizontal ? pixel % width : Math.floor(pixel / width);
                    for (const pixel of support!.paints[paintAt].support) {
                      visitMarker();
                      if (!markerGroup.boundary.has(pixel)) body[binOf(pixel)] = 1;
                    }
                    // footprint still contains only this marker's native alpha
                    // here; outside-alpha AA changes cannot stand in for its body.
                    for (const pixel of actualBackdropChanges) {
                      visitMarker();
                      if (!markerGroup.boundary.has(pixel) && markerGroup.footprint.has(pixel))
                        changed[binOf(pixel)] = 1;
                    }
                    let bodyBins = 0;
                    for (let bin = 0; bin < bins; bin++) {
                      visitMarker();
                      if (!body[bin]) continue;
                      bodyBins++;
                      if (!changed[bin]) markerGroup.reason = "actual-marker-body-not-present";
                    }
                    if (!bodyBins) markerGroup.reason = "actual-marker-body-not-present";
                  } finally {
                    release(temporary);
                  }
                  for (const pixel of actualBackdropChanges) {
                    visitMarker();
                    markerGroup.footprint.add(pixel);
                    if (textSupport![pixel >>> 3] & (1 << (pixel & 7)))
                      markerGroup.textOverlap = true;
                  }
                }
                closeBackdrop();
              }
              afterSingleFill(event.context, paintAt, actualBackdropChanges);
              const ink = support!.paints[paintAt];
              let changedPixels = 0,
                intersectsTextSupport = false,
                intersectsEarlierTextSupport = false;
              for (const pixel of ink.support) {
                visitEffect();
                if (earlierTextSupport![pixel >>> 3] & (1 << (pixel & 7)))
                  intersectsEarlierTextSupport = true;
                if (textSupport![pixel >>> 3] & (1 << (pixel & 7))) intersectsTextSupport = true;
              }
              if (actualBackdropChanges)
                for (const pixel of actualBackdropChanges) {
                  visitEffect();
                  if (earlierTextSupport![pixel >>> 3] & (1 << (pixel & 7)))
                    intersectsEarlierTextSupport = true;
                  if (textSupport![pixel >>> 3] & (1 << (pixel & 7))) intersectsTextSupport = true;
                }
              for (const tile of pending.tiles)
                for (let offset = 0; offset < tile.beforeRGBA.length; offset += 4) {
                  visitEffect();
                  if (
                    tile.beforeRGBA[offset] !== tile.afterRGBA[offset] ||
                    tile.beforeRGBA[offset + 1] !== tile.afterRGBA[offset + 1] ||
                    tile.beforeRGBA[offset + 2] !== tile.afterRGBA[offset + 2] ||
                    tile.beforeRGBA[offset + 3] !== tile.afterRGBA[offset + 3]
                  )
                    changedPixels++;
                }
              effects.push({
                paintId: pending.paint.source.paintId,
                changedPixels,
                intersectsTextSupport,
                intersectsEarlierTextSupport,
              });
              sparse!.push({
                source: pending.paint.source,
                support: ink.support,
                clipped: ink.clipped,
                opaqueOverwritePixels: ink.opaqueOverwritePixels,
                fullyClearedPixels: ink.fullyClearedPixels,
                boundaryContact: ink.pageBoundaryContact,
                outsidePage: "unknown",
                tiles: pending.tiles,
                ...(actualBackdropChanges === undefined ? {} : { actualBackdropChanges }),
              });
              if (pending.paint.glyph)
                for (const pixel of ink.support) {
                  visitEffect();
                  earlierTextSupport![pixel >>> 3] |= 1 << (pixel & 7);
                }
              for (const group of markerGroups.values()) {
                visitMarker();
                if (
                  !group.observer ||
                  group.reason ||
                  group.members[group.members.length - 1] !== paintAt
                )
                  continue;
                try {
                  const receipt = group.observer.finish();
                  if (
                    !receipt.rgbaEqual ||
                    receipt.memberCount !== group.members.length ||
                    receipt.observedPixels !== group.area
                  )
                    reject();
                } catch (error) {
                  stopGroup(group, error);
                }
              }
              release(pending.borrowed);
            }
            pending = undefined;
            paintAt++;
          };
          try {
            const candidateInput: CandidateInput = {
              nativeTransformLifetime: {
                limits: {
                  nodes: 8_000_000,
                  depth: 8_000_000,
                  bytes: Math.min(maxPeak, 128 * 2 ** 20),
                  visits: 32_000_000,
                },
                accounting: {
                  consumeVisits(count) {
                    if (
                      !Number.isSafeInteger(count) ||
                      count < 0 ||
                      count > COMPOSITION_VISIT_LIMIT - compositionVisits
                    )
                      throw resourceError();
                    compositionVisits += count;
                  },
                  retainBytes: reserve,
                  releaseBytes: release,
                },
                accept(lease) {
                  sourceLeases.push(lease);
                },
              },
              supportedPaints: "fill-and-stroke",
              supportedClips: "rectangular-end-path",
              supportedGeometry: "source-paths",
              imageAuthority,
              operators,
              OPS,
              viewport,
              signal,
              resolveFont,
              nativeHooks: {
                beforeOperation(event) {
                  check();
                  record({ type: "operation", operatorOrder: event.operatorOrder });
                },
                afterStateNative(event) {
                  check();
                  const state = lease.mirrorState(
                    event.kind,
                    event.args,
                    event.context,
                    event.operatorOrder,
                  );
                  record({
                    type: "state",
                    kind: event.kind,
                    order: event.operatorOrder,
                    args: primitiveArgs(event.args),
                    state,
                  });
                },
                beforeNative(event) {
                  if (pass === 1) probeBefore(event, paintAt);
                  before(
                    event,
                    event.kind === "fill" ? "fillText" : "strokeText",
                    {
                      paintId: paintAt,
                      operatorOrder: event.operatorOrder,
                      glyphOrdinal: event.glyphOrdinal,
                      callOrdinal: event.callOrdinal,
                      kind: event.kind === "fill" ? "text-fill" : "text-stroke",
                    },
                    event.glyph,
                  );
                },
                afterNative(event) {
                  if (pass === 1) probeAfter(event, paintAt);
                  after(event);
                },
                beforeGeometry(event) {
                  if (event.source === null) {
                    if (background || preambleEvent) reject();
                    preambleEvent = event;
                    const snap = lease.captureFrom(
                      { id: 100_000, method: "fillRect", args: event.args },
                      event.context,
                    );
                    record({
                      type: "preamble",
                      method: event.method,
                      args: primitiveArgs(event.args),
                      state: snap.signature,
                    });
                  } else
                    before(event, event.method, {
                      paintId: paintAt,
                      operatorOrder: event.source.operatorOrder,
                      callOrdinal: event.source.callOrdinal,
                      kind: event.source.kind,
                      glyphOrdinal: null,
                    });
                },
                afterGeometry(event) {
                  if (event.source === null) {
                    check();
                    if (preambleEvent !== event || background) reject();
                    const initial = read(event.context, 0, 0, width, height);
                    try {
                      for (let i = 0; i < initial.length; i++) if (initial[i] !== 255) reject();
                    } finally {
                      release(initial.length);
                    }
                    if (pass === 0) {
                      if (!measuringPrelude || preludeExtraPeak !== undefined) reject();
                      const extraPeak = preludePeak - preludeBaseline - passFixedBytes;
                      if (!Number.isSafeInteger(extraPeak) || extraPeak < 0) throw resourceError();
                      preludeExtraPeak = extraPeak;
                      measuringPrelude = false;
                    }
                    const wa = Reflect.apply(nativeAttribute, event.context.canvas, ["width"]) as
                      string | null;
                    const ha = Reflect.apply(nativeAttribute, event.context.canvas, ["height"]) as
                      string | null;
                    if (pass === 0) {
                      reserve(128 + 2 * ((wa?.length ?? 0) + (ha?.length ?? 0)));
                      witnessAttributes.width = wa;
                      witnessAttributes.height = ha;
                    } else if (witnessGroups.length) {
                      if (wa !== witnessAttributes.width || ha !== witnessAttributes.height)
                        reject();
                      first.output.assertSourceFonts();
                      const finishExtraHint = Math.min(
                        witnessPeakLimit,
                        PEAK_LIMIT - witnessPeakLimit,
                        Math.max(0, maxPeak - selectionResident()),
                      );
                      witnessFinishPeakLimit = witnessPeakLimit + finishExtraHint;
                      if (
                        !Number.isSafeInteger(finishExtraHint) ||
                        finishExtraHint < 0 ||
                        !Number.isSafeInteger(witnessFinishPeakLimit) ||
                        witnessFinishPeakLimit > PEAK_LIMIT
                      )
                        throw resourceError();
                      let finishHeld = 0,
                        selectedFinishExtra = finishExtraHint;
                      witnessObservation = beginCapturedGroupWitnessObservation({
                        strategy: "same-pass-batched",
                        finishPeakLimit: witnessFinishPeakLimit,
                        finishPeakAccounting: {
                          selectPeakLimit() {
                            check();
                            const available = maxPeak - selectionResident();
                            if (!Number.isSafeInteger(available) || available < 0)
                              throw resourceError();
                            // Leave half of current headroom for later work.
                            // This scheduling hint cannot prove future admission.
                            selectedFinishExtra = Math.min(
                              finishExtraHint,
                              Math.floor(available / 2),
                            );
                            return witnessPeakLimit + selectedFinishExtra;
                          },
                          retainBytes(amount) {
                            check();
                            if (
                              !Number.isSafeInteger(amount) ||
                              amount <= 0 ||
                              amount !== selectedFinishExtra ||
                              finishHeld !== 0
                            )
                              throw resourceError();
                            // The hint is not credit: recheck actual shared headroom now.
                            reserve(amount);
                            finishHeld = amount;
                          },
                          releaseBytes(amount) {
                            if (
                              !Number.isSafeInteger(amount) ||
                              amount <= 0 ||
                              amount !== finishHeld
                            )
                              reject();
                            finishHeld = 0;
                            // Cleanup must return its lease even after abort/dispose.
                            release(amount);
                          },
                        },
                        accounting: {
                          selectReadAllowance() {
                            check();
                            return readAllowance(pageBytes);
                          },
                          consumeReadBytes(amount) {
                            check();
                            if (!Number.isSafeInteger(amount) || amount < 0) throw resourceError();
                            charge(amount);
                            witnessReadDebt += amount;
                          },
                          consumeVisits(amount) {
                            check();
                            if (
                              !Number.isSafeInteger(amount) ||
                              amount < 0 ||
                              amount > COMPOSITION_VISIT_LIMIT - compositionVisits
                            )
                              throw resourceError();
                            compositionVisits += amount;
                            witnessVisitDebt += amount;
                          },
                        },
                        owner,
                        context: event.context,
                        paintIds: witnessManifest,
                        groups: witnessGroups,
                        limits: {
                          readBytes: readAllowance(pageBytes),
                          peakBytes: witnessPeakLimit,
                          visits: witnessVisitLimit,
                        },
                      });
                      first.output.assertSourceFonts();
                    }
                    preambleEvent = undefined;
                    background = true;
                  } else after(event);
                },
              },
              render(options) {
                check();
                const task = render(options);
                return {
                  cancel: () => task.cancel(),
                  promise: continueRender(task.promise, () => {
                    check();
                    if (!background || pending || preambleEvent) reject();
                    if (pass === 1)
                      for (const group of markerGroups.values()) {
                        visitMarker();
                        if (!group.observer || group.reason) continue;
                        try {
                          group.observer.verifyFinal();
                          group.complete = true;
                          group.observer.dispose();
                          group.observer = undefined;
                        } catch (error) {
                          stopGroup(group, error);
                        }
                      }
                    if (pass === 1 && witnessObservation) {
                      try {
                        first.output.assertSourceFonts();
                        for (const guard of witnessFontGuards) {
                          visitComposition();
                          guard();
                        }
                        const receipt = witnessObservation.finish();
                        first.output.assertSourceFonts();
                        for (const guard of witnessFontGuards) {
                          visitComposition();
                          guard();
                        }
                        if (!receipt.fullRGBAEqual) reject();
                        const actualGroups = receipt.groups;
                        if (actualGroups.length !== witnessGroups.length) reject();
                        for (let i = 0; i < witnessGroups.length; i++) {
                          visitComposition();
                          const expected = witnessGroups[i],
                            actual = actualGroups[i];
                          if (
                            actual.groupId !== expected.groupId ||
                            actual.checkedWitnessPixels !== expected.witnessPixels.length ||
                            actual.outsideWitness !== "unknown"
                          )
                            reject();
                          if (actual.status === "witnessed" && actual.differentWitnessPixels > 0)
                            for (const id of expected.paintIds) glyphGroupFlags![id] = 1;
                          else if (
                            actual.status !== "unknown" ||
                            actual.differentWitnessPixels !== 0
                          )
                            reject();
                        }
                        const stats = witnessObservation.stats();
                        if (
                          stats.readBytes !== witnessReadDebt ||
                          stats.visits !== witnessVisitDebt ||
                          stats.peakBytes > witnessFinishPeakLimit
                        )
                          throw resourceError();
                        first.output.assertSourceFonts();
                      } finally {
                        closeWitness();
                      }
                    }
                    final = read(options.context, 0, 0, width, height);
                    if (pass === 1 && singleFillObservations)
                      for (const observation of singleFillObservations) {
                        visitMarker();
                        if (
                          observation.activePaint !== null ||
                          observation.nextPaint !== paints.length
                        )
                          reject();
                        for (let index = 0; index < observation.pixels.length; index++) {
                          visitMarker();
                          if (
                            packedSingleFill(final, observation.pixels[index] * 4) !==
                            observation.previous[index]
                          )
                            observation.valid = false;
                        }
                      }
                  }),
                };
              },
              getTextPaints() {
                check();
                if (proofRead) reject();
                proofRead = true;
                const texts = copyOwned(getTextPaints());
                if (pass === 0) sourceTextPaints = texts;
                return texts;
              },
            };
            registerInput(candidateInput);
            const output = await observer.observeCandidatePage(candidateInput);
            check();
            stable();
            if (
              !proofRead ||
              !final ||
              pending ||
              !background ||
              (pass === 1 && (paintAt !== paints.length || traceAt !== trace.length))
            )
              reject();
            return { output, final };
          } finally {
            if (pass === 1) closeHelperReservation!();
          }
        };
        const first = await run(0);
        firstFrame = first.final;
        check();
        reserve(paints.length * 64);
        const sourceSlots = new Map<string, SourceGlyphSlot>();
        for (const glyph of first.output.glyphCandidates) {
          if (!("paints" in glyph) || !glyph.sourceSlot) reject();
          const slot = copyOwned(glyph.sourceSlot);
          for (const paint of glyph.paints) {
            const id = paintKey(
              glyph.operatorOrder,
              glyph.glyphOrdinal,
              paint.callOrdinal,
              `text-${paint.kind}`,
            );
            if (sourceSlots.has(id)) reject();
            sourceSlots.set(id, slot);
          }
        }
        for (const paint of paints)
          if (paint.glyph) {
            const source = paint.source;
            const slot = sourceSlots.get(
              paintKey(source.operatorOrder, source.glyphOrdinal!, source.callOrdinal, source.kind),
            );
            if (!slot) reject();
            paint.sourceSlot = slot;
          }
        const beforeSupport = resident;
        first.output.assertSourceFonts();
        support = observePageSupport({
          width,
          height,
          owner,
          paints: paints.map((paint) => paint.token),
          mode: "partition",
          partitionStrategy: "bounded-replay",
          limits: { readBytes: readAllowance(2 * pageBytes), peakBytes: maxPeak - resident },
        });
        first.output.assertSourceFonts();
        charge(support.stats.readBytes);
        peak = Math.max(peak, beforeSupport + support.stats.peakBytes);
        // Include the private live receipt as well as numeric support arrays.
        reserve(support.stats.retainedBytes);
        // Retain only support pixels whose closed pixel square does not touch
        // this stroke's actual axis-aligned source centerline. Full source/cell
        // certification remains the private reader's responsibility.
        let strokeChecks = 0;
        const checkStroke = () => {
          if (++strokeChecks > 8_000_000) throw resourceError();
        };
        for (const paint of paints)
          if (paint.source.kind === "geometry-stroke") {
            const pixels = support.paints[paint.source.paintId].support;
            const offLine = (pixel: number) => {
              const x = pixel % width,
                y = Math.floor(pixel / width);
              for (const segment of paint.geometry!.segments) {
                checkStroke();
                const x0 = segment.x0 * viewport.width,
                  x1 = segment.x1 * viewport.width;
                const y0 = segment.y0 * viewport.height,
                  y1 = segment.y1 * viewport.height;
                if (
                  (y0 === y1 &&
                    y <= y0 &&
                    y0 <= y + 1 &&
                    x <= Math.max(x0, x1) &&
                    Math.min(x0, x1) <= x + 1) ||
                  (x0 === x1 &&
                    x <= x0 &&
                    x0 <= x + 1 &&
                    y <= Math.max(y0, y1) &&
                    Math.min(y0, y1) <= y + 1)
                )
                  return false;
              }
              return true;
            };
            let count = 0;
            for (const pixel of pixels) if (offLine(pixel)) count++;
            const strokeBytes = 40 + count * 4; // map row + lease reference + owned pixels
            reserve(strokeBytes);
            const retainedLease = reservePixelRegionRetained(regionBudget, strokeBytes);
            strokeRetainedLeases.push(retainedLease);
            try {
              const retained = new Uint32Array(count);
              let at = 0;
              for (const pixel of pixels) if (offLine(pixel)) retained[at++] = pixel;
              strokeOffLine.set(paint.source.paintId, retained);
            } catch (error) {
              retainedLease.dispose();
              strokeRetainedLeases.pop();
              release(strokeBytes);
              throw error;
            }
          }
        // Observation eligibility only: exact already-authenticated single M/L
        // minimum-device diagonal. No marker or empty-cell authorization follows.
        let maxReferenceRetained = 0,
          candidateVisits = 0;
        const visitCandidate = () => {
          if (++candidateVisits > 8_000_000) throw resourceError();
        };
        for (const paint of paints) {
          visitCandidate();
          const geometry = paint.geometry,
            pen = geometry?.pen;
          if (
            paint.source.kind !== "geometry-stroke" ||
            paint.source.callOrdinal !== 0 ||
            geometry?.segments.length !== 1 ||
            !pen ||
            !pen.minimumDeviceStroke ||
            pen.lineCap !== "round" ||
            pen.lineJoin !== "miter" ||
            pen.dash.length ||
            pen.dashOffset !== 0
          )
            continue;
          const segment = geometry.segments[0];
          if (segment.x0 === segment.x1 || segment.y0 === segment.y1) continue;
          const args = operators.argsArray[paint.source.operatorOrder] as readonly unknown[];
          if (
            operators.fnArray[paint.source.operatorOrder] !== OPS.constructPath ||
            !Array.isArray(args) ||
            args.length !== 3 ||
            args[0] !== OPS.stroke ||
            !Array.isArray(args[1]) ||
            args[1].length !== 1
          )
            continue;
          const commands = args[1][0] as readonly number[];
          if (
            !Array.isArray(commands) ||
            commands.length !== 6 ||
            commands[0] !== 0 ||
            commands[3] !== 1
          )
            continue;
          // One native paint for this source order; mixed/multiple paints are excluded.
          if (
            paints.some((other) => {
              visitCandidate();
              return other !== paint && other.source.operatorOrder === paint.source.operatorOrder;
            })
          )
            continue;
          reserve(32);
          backdropCandidates.add(paint.source.paintId);
          const alpha = support.paints[paint.source.paintId];
          maxReferenceRetained = Math.max(
            maxReferenceRetained,
            4096 +
              8 *
                (alpha.support.length +
                  alpha.clipped.length +
                  alpha.opaqueOverwritePixels.length +
                  alpha.fullyClearedPixels.length),
          );
        }
        // Source/native-joined axis geometry supplies observation plans only.
        // Actual closed-cell registration and blank-field semantics stay in reader.
        const colorOf = (id: number) => {
          visitMarker();
          const signature = paints[id].signature;
          const temporary = 4096 + signature.length * 4;
          reserve(temporary);
          try {
            visitMarker(signature.length);
            const state = JSON.parse(signature) as { properties?: { strokeStyle?: unknown } };
            const color = state.properties?.strokeStyle;
            return typeof color === "string" ? color : "";
          } finally {
            release(temporary);
          }
        };
        type Edge = [boolean, number, number, number];
        const edgesFor = (box: readonly number[]): Edge[] => [
          [true, box[1], box[0], box[2]],
          [true, box[3], box[0], box[2]],
          [false, box[0], box[1], box[3]],
          [false, box[2], box[1], box[3]],
        ];
        const coversEdge = (edge: Edge, ids: readonly number[]) => {
          const [horizontal, at, start, end] = edge;
          let cursor = start;
          // Advance by authenticated intervals; no epsilon or bbox extension.
          for (let pass = 0; pass <= ids.length * 4 && cursor < end; pass++) {
            let next = cursor;
            for (const id of ids)
              for (const line of markerGeometry.get(id)!.segments) {
                visitMarker();
                if (
                  horizontal ? line.y0 !== at || line.y1 !== at : line.x0 !== at || line.x1 !== at
                )
                  continue;
                const a = horizontal ? Math.min(line.x0, line.x1) : Math.min(line.y0, line.y1);
                const b = horizontal ? Math.max(line.x0, line.x1) : Math.max(line.y0, line.y1);
                if (a <= cursor && b > next) next = b;
              }
            if (next === cursor) break;
            cursor = next;
          }
          return cursor >= end;
        };
        for (const id of backdropCandidates) {
          visitMarker();
          const segment = paints[id].geometry!.segments[0];
          const rect: [number, number, number, number] = [
            Math.min(segment.x0, segment.x1),
            Math.min(segment.y0, segment.y1),
            Math.max(segment.x0, segment.x1),
            Math.max(segment.y0, segment.y1),
          ];
          retainMarker(4096 + paints.length * 16);
          const axes: number[] = [];
          for (const paint of paints) {
            visitMarker();
            if (
              paint.source.kind !== "geometry-stroke" ||
              !paint.geometry?.segments.length ||
              !paint.geometry.segments.every((line) => {
                visitMarker();
                return (line.x0 === line.x1) !== (line.y0 === line.y1);
              })
            )
              continue;
            const interiorDivider = paint.geometry.segments.some((line) => {
              visitMarker();
              return (
                (line.x0 === line.x1 &&
                  line.x0 > rect[0] &&
                  line.x0 < rect[2] &&
                  Math.min(line.y0, line.y1) <= rect[1] &&
                  Math.max(line.y0, line.y1) >= rect[3]) ||
                (line.y0 === line.y1 &&
                  line.y0 > rect[1] &&
                  line.y0 < rect[3] &&
                  Math.min(line.x0, line.x1) <= rect[0] &&
                  Math.max(line.x0, line.x1) >= rect[2])
              );
            });
            if (
              interiorDivider ||
              paint.geometry.segments.some((line) =>
                edgesFor(rect).some(([h, at, start, end]) => {
                  visitMarker();
                  if (h ? line.y0 !== at || line.y1 !== at : line.x0 !== at || line.x1 !== at)
                    return false;
                  return (
                    (h ? Math.min(line.x0, line.x1) : Math.min(line.y0, line.y1)) <= end &&
                    (h ? Math.max(line.x0, line.x1) : Math.max(line.y0, line.y1)) >= start
                  );
                }),
              )
            )
              axes.push(paint.source.paintId);
          }
          for (const axis of axes)
            if (!markerGeometry.has(axis)) {
              const geometry = paints[axis].geometry!;
              retainMarker(128 + geometry.segments.length * 40 + 1024);
              markerGeometry.set(axis, copyOwned(geometry));
            }
          const group: MarkerGroup = {
            paintId: id,
            rect,
            axes,
            members: [],
            memberSet: new Set(),
            visitBudget: 0,
            ranges: [],
            boundary: new Set(),
            footprint: new Set(),
            color: colorOf(id),
            complete: false,
            peak: 0,
            area: 0,
          };
          if (!edgesFor(rect).every((edge) => coversEdge(edge, axes)))
            group.reason = "source-boundary-not-closed";
          markerGroups.set(id, group);
        }
        // Only independently closed diagonal plans enter exact-corner neighbor closure.
        const neighbors = (a: MarkerGroup, b: MarkerGroup) => {
          const x = a.rect,
            y = b.rect;
          const disjoint = x[2] <= y[0] || y[2] <= x[0] || x[3] <= y[1] || y[3] <= x[1];
          if (!disjoint) return false;
          const sa = paints[a.paintId].geometry!.segments[0],
            sb = paints[b.paintId].geometry!.segments[0];
          return [
            [sa.x0, sa.y0],
            [sa.x1, sa.y1],
          ].some((p) =>
            [
              [sb.x0, sb.y0],
              [sb.x1, sb.y1],
            ].some((q) => p[0] === q[0] && p[1] === q[1]),
          );
        };
        for (const group of markerGroups.values()) {
          if (group.reason) continue;
          retainMarker(256 + paints.length * 24);
          const joined = new Set<number>([group.paintId]);
          const queue = [group];
          for (let i = 0; i < queue.length; i++)
            for (const other of markerGroups.values()) {
              visitMarker();
              if (!other.reason && !joined.has(other.paintId) && neighbors(queue[i], other)) {
                joined.add(other.paintId);
                queue.push(other);
              }
            }
          const members = new Set<number>();
          for (const planned of queue) {
            members.add(planned.paintId);
            for (const id of planned.axes) members.add(id);
          }
          // Full native axis support is observed, so every authenticated axis
          // touching that support must be fixed before the second render too.
          const closureBytes = Math.ceil((width * height) / 8);
          reserve(closureBytes);
          try {
            const axisMask = new Uint8Array(closureBytes);
            const addAxis = (id: number) => {
              for (const pixel of support!.paints[id].support) {
                visitMarker();
                axisMask[pixel >>> 3] |= 1 << (pixel & 7);
              }
            };
            for (const id of members) {
              visitMarker();
              if (!markerGroups.has(id)) addAxis(id);
            }
            let changed = true;
            while (changed) {
              changed = false;
              for (const paint of paints) {
                visitMarker();
                const id = paint.source.paintId;
                if (
                  members.has(id) ||
                  paint.source.kind !== "geometry-stroke" ||
                  !paint.geometry?.segments.length
                )
                  continue;
                let axis = true;
                for (const line of paint.geometry.segments) {
                  visitMarker();
                  if ((line.x0 === line.x1) === (line.y0 === line.y1)) axis = false;
                }
                if (!axis) continue;
                const alpha = support!.paints[id];
                if (alpha.clipLoss || alpha.pageBoundaryContact) continue;
                let touches = false;
                for (const pixel of alpha.support) {
                  visitMarker();
                  if (axisMask[pixel >>> 3] & (1 << (pixel & 7))) {
                    touches = true;
                    break;
                  }
                }
                if (!touches || colorOf(id) !== group.color) continue;
                if (!markerGeometry.has(id)) {
                  retainMarker(128 + paint.geometry.segments.length * 40 + 1024);
                  markerGeometry.set(id, copyOwned(paint.geometry));
                }
                members.add(id);
                addAxis(id);
                changed = true;
              }
            }
          } finally {
            release(closureBytes);
          }
          group.members = [...members].sort((a, b) => a - b);
          group.memberSet = members;
          const count = width * height,
            maskBytes = Math.ceil(count / 8);
          reserve(maskBytes);
          const mask = new Uint8Array(maskBytes);
          const mark = (pixel: number) => {
            visitMarker();
            mask[pixel >>> 3] |= 1 << (pixel & 7);
          };
          const expected = support.paints[group.paintId];
          const pixels = group.members.reduce(
            (sum, id) => sum + support!.paints[id].support.length,
            0,
          );
          retainMarker(512 + pixels * 32 + expected.support.length * 24 + (height + pixels) * 32);
          for (const id of group.members) {
            const alpha = support.paints[id];
            if (alpha.clipLoss || alpha.pageBoundaryContact)
              group.reason = "member-clipped-or-page-boundary";
            if (colorOf(id) !== group.color) group.reason = "native-member-color-mismatch";
            for (const pixel of alpha.support) {
              mark(pixel);
              if (
                id !== group.paintId &&
                paints[id].geometry!.segments.every(
                  (line) => (line.x0 === line.x1) !== (line.y0 === line.y1),
                )
              )
                group.boundary.add(pixel);
            }
          }
          for (const pixel of expected.support) group.footprint.add(pixel);
          for (
            let y = Math.max(0, Math.floor(group.rect[1] * viewport.height));
            y < Math.min(height, Math.ceil(group.rect[3] * viewport.height));
            y++
          )
            for (
              let x = Math.max(0, Math.floor(group.rect[0] * viewport.width));
              x < Math.min(width, Math.ceil(group.rect[2] * viewport.width));
              x++
            )
              mark(y * width + x);
          for (let y = 0; y < height; y++) {
            let start = -1;
            for (let x = 0; x <= width; x++) {
              visitMarker();
              const pixel = y * width + x,
                on = x < width && (mask[pixel >>> 3] & (1 << (pixel & 7))) !== 0;
              if (on && start < 0) start = x;
              if (!on && start >= 0) {
                group.ranges.push([y * width + start, x - start]);
                group.area += x - start;
                start = -1;
              }
            }
          }
          release(maskBytes);
          // Ranges can have more than one span per row. Reserve actual owned
          // input storage separately from the helper's private copy workspace.
          group.peak =
            count * 8 +
            group.area * 16 +
            group.ranges.length * 32 +
            group.members.length * 256 +
            4096;
          if (group.peak > PEAK_LIMIT) throw resourceError();
          charge(group.area * 16);
          group.visitBudget =
            4096 +
            group.area * 12 +
            group.ranges.length * (512 + group.members.length * 8) +
            group.members.length * (2048 + group.members.length * 16);
          if (!Number.isSafeInteger(group.visitBudget) || group.visitBudget > 8_000_000)
            throw resourceError();
          visitMarker(group.visitBudget);
          // Every open group retains its private B (then final reference).
          // Scratch/replay/readback runs synchronously one group at a time;
          // retain the pooled maximum through finish and final verification.
          const initialRetained =
            group.area * 4 + group.ranges.length * 32 + group.members.length * 256 + 4096;
          groupPool += initialRetained;
          groupTransientPeak = Math.max(groupTransientPeak, group.peak - initialRetained);
          if (!Number.isSafeInteger(groupPool) || !Number.isSafeInteger(groupTransientPeak))
            throw resourceError();
        }
        groupPool += groupTransientPeak;
        if (!Number.isSafeInteger(groupPool)) throw resourceError();
        if (markerGroups.size) retainMarker(128 + sourceTextPaints.length * 128);
        if (groupPool) reserve(groupPool);
        if (backdropCandidates.size) {
          // Reserve the complete selected-candidate read allowance before pass 1.
          charge(backdropCandidates.size * pageBytes * 6);
          backdropReferenceLimit = pageBytes * 2 + maxReferenceRetained;
          backdropPool = pageBytes * 19 + 4096 + backdropReferenceLimit;
          backdropActivePool = pageBytes * 19 + 4096 + maxReferenceRetained;
          reserve(backdropPool);
        }
        // Fixed mode-2 glyph groups and witness unions are selected from the
        // first source/native pass, never from a caller query or omission result.
        let hasMode2 = false;
        for (const glyph of first.output.glyphCandidates) {
          visitComposition();
          if (glyph.sourceSlot?.state.mode === 2) hasMode2 = true;
        }
        if (hasMode2) {
          reserve(128 + paints.length * 320);
          const witnessPaints = new Map<string, Paint>();
          for (const paint of paints) {
            visitComposition();
            if (paint.glyph)
              witnessPaints.set(
                paintKey(
                  paint.source.operatorOrder,
                  paint.source.glyphOrdinal!,
                  paint.source.callOrdinal,
                  paint.source.kind,
                ),
                paint,
              );
          }
          let witnessMetadata =
            4096 +
            paints.length * 256 +
            2 * ((witnessAttributes.width?.length ?? 0) + (witnessAttributes.height?.length ?? 0));
          witnessReadLimit = 12 * width * height;
          for (const glyph of first.output.glyphCandidates) {
            visitComposition();
            if (!("paints" in glyph) || glyph.sourceSlot?.state.mode !== 2) continue;
            // The private candidate observer authenticates source-declared
            // no-draw whitespace against the actual native call sequence.
            // Keep its slot/ordinal for pass reconciliation, but mint no group.
            if (glyph.paints.length === 0 && glyph.unicode.length > 0 && !glyph.unicode.trim())
              continue;
            if (
              glyph.paints.length !== 2 ||
              glyph.paints[0].kind !== "fill" ||
              glyph.paints[1].kind !== "stroke"
            )
              reject();
            reserve(512);
            const ids: number[] = [];
            for (const native of glyph.paints) {
              visitComposition();
              const paint = witnessPaints.get(
                paintKey(
                  glyph.operatorOrder,
                  glyph.glyphOrdinal,
                  native.callOrdinal,
                  `text-${native.kind}`,
                ),
              );
              if (
                !paint ||
                paint.sourceSlot?.state.mode !== 2 ||
                paint.glyph?.fontRef !== glyph.fontRef ||
                paint.glyph.fontChar !== glyph.fontChar ||
                paint.glyph.unicode !== glyph.unicode
              )
                reject();
              ids.push(paint.source.paintId);
            }
            if (ids[1] !== ids[0] + 1) reject();
            const a = support.paints[ids[0]].support,
              b = support.paints[ids[1]].support;
            reserve(64 + (a.length + b.length) * 8);
            const pixels: number[] = [];
            let ai = 0,
              bi = 0,
              left = width,
              top = height,
              right = -1,
              bottom = -1;
            while (ai < a.length || bi < b.length) {
              visitComposition();
              const pixel = Math.min(a[ai] ?? Infinity, b[bi] ?? Infinity);
              if (a[ai] === pixel) ai++;
              if (b[bi] === pixel) bi++;
              pixels.push(pixel);
              const x = pixel % width,
                y = Math.floor(pixel / width);
              left = Math.min(left, x);
              right = Math.max(right, x);
              top = Math.min(top, y);
              bottom = Math.max(bottom, y);
            }
            if (!pixels.length) continue;
            witnessMetadata += 256 + 128 + ids.length * 16 + pixels.length * 16;
            witnessReadLimit += 4 * (right - left + 1) * (bottom - top + 1);
            witnessGroups.push({ groupId: ids[0], paintIds: ids, witnessPixels: pixels });
          }
          witnessPaints.clear();
          if (witnessGroups.length) {
            reserve(128 + paints.length * 32);
            witnessManifest = paints.map((paint) => paint.source.paintId);
            glyphGroupFlags = new Uint8Array(paints.length);
            witnessPeakLimit = 20 * width * height + witnessMetadata;
            if (!Number.isSafeInteger(witnessReadLimit) || !Number.isSafeInteger(witnessPeakLimit))
              throw resourceError();
            // Base work must fit at admission; actual reads compete again at
            // each callback. This check grants no reserved read credit.
            if (witnessReadLimit > LOCAL_READ_LIMIT || witnessReadLimit > READ_LIMIT - reads)
              throw resourceError();
            reserve(witnessPeakLimit);
            witnessPool = witnessPeakLimit;
          }
        }
        const plannerInputBytes = paints.length * 96;
        reserve(plannerInputBytes);
        let plan: ReturnType<typeof planTextCompositions>;
        try {
          const planInput = paints.map((paint, index) => ({
            source: paint.source,
            sourceSlot: paint.sourceSlot,
            signature: paint.signature,
            support: support!.paints[index].support,
            clipped: support!.paints[index].clipped,
            opaqueOverwritePixels: support!.paints[index].opaqueOverwritePixels,
            fullyClearedPixels: support!.paints[index].fullyClearedPixels,
            boundaryContact: support!.paints[index].pageBoundaryContact,
          }));
          const workspace = Math.min(PEAK_LIMIT, maxPeak - resident);
          reserve(workspace);
          try {
            plan = planTextCompositions({
              // Preserves actual source raster contribution; no readability or
              // natural-spacing claim follows from overhang admission.
              policy: "source-faithful",
              width,
              height,
              paints: planInput,
              limits: {
                peakBytes: workspace,
                visits: Math.min(
                  COMPOSITION_CALL_VISIT_LIMIT,
                  COMPOSITION_VISIT_LIMIT - compositionVisits,
                ),
              },
            });
          } finally {
            release(workspace);
          }
          compositionVisits += plan.stats.visits;
        } finally {
          release(plannerInputBytes);
        }
        // Select only from the first native/support pass. A page without a
        // marker allocates no private state and spends no additional units.
        if (markerGroups.size) {
          const scratchBytes = 128 + paints.length * 49;
          reserve(scratchBytes);
          let tileCandidates: ReturnType<typeof createSingleFillTileCandidates> | undefined;
          try {
            const counts = new Map<SourceGlyphSlot, number>();
            const eligible = new Uint8Array(paints.length);
            for (const paint of paints) {
              visitMarker();
              if (paint.sourceSlot)
                counts.set(paint.sourceSlot, (counts.get(paint.sourceSlot) ?? 0) + 1);
            }
            for (const paint of paints) {
              visitMarker();
              const id = paint.source.paintId,
                ink = support.paints[id];
              if (
                paint.source.kind !== "text-fill" ||
                paint.sourceSlot?.state.mode !== 0 ||
                counts.get(paint.sourceSlot) !== 1 ||
                !ink.support.length ||
                ink.clipped.length !== ink.support.length ||
                ink.pageBoundaryContact
              )
                continue;
              eligible[id] = 1;
              for (let index = 0; index < ink.support.length; index++) {
                visitMarker();
                if (ink.support[index] !== ink.clipped[index]) eligible[id] = 0;
              }
            }
            for (const id of plan.eligiblePaintIds) {
              visitMarker();
              eligible[id] = 0;
            }
            for (const group of witnessGroups) {
              visitMarker();
              for (const id of group.paintIds) {
                visitMarker();
                eligible[id] = 0;
              }
            }
            const overlaps = (a: readonly number[], b: readonly number[]) =>
              singleFillSupportsOverlap(a, b, visitMarker);
            let eligibleCount = 0;
            for (const flag of eligible) {
              visitMarker();
              eligibleCount += flag;
            }
            if (eligibleCount > 0) {
              // Index every channel once. This only excludes paints whose tiles
              // cannot meet F; the exact overlap predicates below stay unchanged.
              tileCandidates = createSingleFillTileCandidates(support.paints, width, height, {
                visit: visitMarker,
                reserve,
                release,
              });
              let requiredReads = 0,
                minimumVisits = 0;
              for (const paint of paints) {
                visitMarker();
                const front = paint.source.paintId;
                if (!eligible[front]) continue;
                const pixels = support.paints[front].support;
                let rear = -1,
                  isolated = true;
                tileCandidates.forEach(pixels, (id) => {
                  visitMarker();
                  if (!isolated || id === front) return;
                  const other = support!.paints[id];
                  // Opaque/clear exclusion covers the entire F support, even if
                  // an overwrite leaves the final RGBA numerically unchanged.
                  if (
                    overlaps(pixels, other.opaqueOverwritePixels) ||
                    overlaps(pixels, other.fullyClearedPixels)
                  ) {
                    isolated = false;
                    return;
                  }
                  if (!overlaps(pixels, other.support)) return;
                  if (other.id <= front || !eligible[other.id] || rear !== -1) {
                    isolated = false;
                    return;
                  }
                  rear = other.id;
                });
                if (!isolated || rear < 0) continue;
                if (!singleFillObservations) {
                  reserveSingleFill(128);
                  singleFillObservations = [];
                }
                // Reserve every raw array, array entry and metadata row before
                // allocation. Support arrays themselves remain authenticated refs.
                reserveSingleFill(256 + pixels.length * 10);
                const observation: SingleFillObservation = {
                  front,
                  rear,
                  pixels,
                  shared: new Uint8Array(pixels.length),
                  before: new Uint32Array(pixels.length),
                  previous: new Uint32Array(pixels.length),
                  changed: new Uint8Array(pixels.length),
                  tiles: [],
                  nextPaint: front,
                  activePaint: null,
                  contributed: false,
                  valid: true,
                };
                singleFillObservations.push(observation);
                const rearPixels = support.paints[rear].support;
                let ri = 0;
                for (let index = 0; index < pixels.length; index++) {
                  visitMarker();
                  while (ri < rearPixels.length && rearPixels[ri] < pixels[index]) {
                    visitMarker();
                    ri++;
                  }
                  if (rearPixels[ri] === pixels[index]) observation.shared[index] = 1;
                }
                // Tile lookup is planning scratch; the fixed tiles and their
                // support indices survive until final-frame closure only.
                const tileScratch = 64 + pixels.length * 32;
                reserve(tileScratch);
                try {
                  const tiles = new Map<number, SingleFillTile>(),
                    columns = Math.ceil(width / 16);
                  let tileBytes = 0;
                  for (let index = 0; index < pixels.length; index++) {
                    visitMarker();
                    const x = Math.floor((pixels[index] % width) / 16) * 16,
                      y = Math.floor(Math.floor(pixels[index] / width) / 16) * 16;
                    const key = (y / 16) * columns + x / 16;
                    let tile = tiles.get(key);
                    if (!tile) {
                      reserveSingleFill(128);
                      tile = {
                        x,
                        y,
                        width: Math.min(16, width - x),
                        height: Math.min(16, height - y),
                        indices: [],
                      };
                      tiles.set(key, tile);
                      observation.tiles.push(tile);
                      tileBytes += tile.width * tile.height * 4;
                    }
                    reserveSingleFill(8);
                    tile.indices.push(index);
                  }
                  const events = paints.length - front;
                  requiredReads += tileBytes * events * 2;
                  // Known visit lower bound only: this detects impossible work
                  // early, not total admission. Pre-front observation dispatch,
                  // backdrop intersections and proof issuance also spend actual
                  // visitMarker units at runtime under the same shared 8M cap.
                  minimumVisits +=
                    events * (2 + 2 * observation.tiles.length + 2 * pixels.length) +
                    1 +
                    pixels.length;
                  if (
                    !Number.isSafeInteger(requiredReads) ||
                    requiredReads > READ_LIMIT - reads ||
                    !Number.isSafeInteger(minimumVisits) ||
                    minimumVisits > 8_000_000 - markerVisits
                  )
                    throw resourceError();
                } finally {
                  release(tileScratch);
                }
              }
            }
          } finally {
            try {
              tileCandidates?.dispose();
            } finally {
              release(scratchBytes);
            }
          }
        }
        reserve(
          paints.length * 32 +
            plan.pairs.length * 256 +
            plan.pairs.reduce((sum, pair) => sum + pair.pixels.length * 8, 0),
        );
        for (const planned of plan.pairs) {
          const pair: Pair = { ...planned, peak: 0, success: false };
          pairs.push(pair);
          if (starts.has(pair.earlierPaintId) || ends.has(pair.laterPaintId)) reject();
          starts.set(pair.earlierPaintId, pair);
          ends.set(pair.laterPaintId, pair);
        }
        // Plan every pair, even without mode2 witnesses. The per-pair cost
        // record is charged before allocation and shares the existing ledger.
        let futurePairVisits = 0;
        if (pairs.length) {
          reserve(128 + pairs.length * 128);
          for (const pair of pairs) {
            visitComposition();
            if (
              !Object.isFrozen(pair.pixels) ||
              !pair.pixels.length ||
              pair.earlierPaintId === pair.laterPaintId
            )
              reject();
            let l = width,
              t = height,
              r = 0,
              b = 0,
              previous = -1;
            for (const pixel of pair.pixels) {
              visitComposition();
              if (!Number.isSafeInteger(pixel) || pixel <= previous || pixel >= width * height)
                reject();
              previous = pixel;
              const x = pixel % width,
                y = Math.floor(pixel / width);
              l = Math.min(l, x);
              r = Math.max(r, x + 1);
              t = Math.min(t, y);
              b = Math.max(b, y + 1);
            }
            const roiArea = (r - l) * (b - t),
              count = pair.pixels.length;
            const readBytes = 7 * roiArea * 4,
              visits = 4 * count + 3 + 2 * roiArea;
            const peak = helperPeakFor(roiArea, count);
            if (
              !Number.isSafeInteger(roiArea) ||
              roiArea <= 0 ||
              !Number.isSafeInteger(readBytes) ||
              !Number.isSafeInteger(visits) ||
              !Number.isSafeInteger(futurePairVisits + visits)
            )
              throw resourceError();
            pair.planned = { roiArea, count, readBytes, visits, peak };
            futurePairVisits += visits;
          }
          let scheduled = 0,
            maximum = 0,
            opened = 0,
            closed = 0;
          for (const paint of paints) {
            visitComposition();
            const next = starts.get(paint.source.paintId),
              prior = ends.get(paint.source.paintId);
            // beforeNative opens the next pair before afterNative closes prior.
            if (next) {
              visitComposition();
              if (next.planningOpen || !next.planned) reject();
              if (!Number.isSafeInteger(scheduled + next.planned.peak)) throw resourceError();
              scheduled += next.planned.peak;
              maximum = Math.max(maximum, scheduled);
              next.planningOpen = true;
              opened++;
            }
            if (prior) {
              visitComposition();
              if (!prior.planningOpen || !prior.planned || prior.planned.peak > scheduled) reject();
              scheduled -= prior.planned.peak;
              prior.planningOpen = false;
              closed++;
            }
          }
          if (scheduled !== 0 || opened !== pairs.length || closed !== pairs.length) reject();
          if (maximum) {
            reserve(maximum);
            helperHeld = maximum;
          }
        }
        if (witnessGroups.length) {
          // Existing pair probes consume this fixed future allowance separately.
          // Leave room for the private font/result snapshots surrounding finish.
          witnessVisitLimit = Math.min(
            COMPOSITION_CALL_VISIT_LIMIT,
            COMPOSITION_VISIT_LIMIT -
              compositionVisits -
              futurePairVisits -
              paints.length * 2 -
              witnessGroups.length * 4,
          );
          if (!Number.isSafeInteger(witnessVisitLimit) || witnessVisitLimit <= 0)
            throw resourceError();
        }
        // Separate reserved pool bounds sparse live state while tile buffers and
        // both final frames remain charged to this bridge's working buffers.
        // Optional sparse workspace must leave the existing core allowance plus
        // the measured initial prelude peak. This is headroom, not a new lease:
        // every actual read still reserves/releases its bytes in this ledger.
        const available = maxPeak - resident;
        const textSidebandBytes = 2 * Math.ceil((width * height) / 8) + paints.length * 40;
        if (!Number.isSafeInteger(preludeExtraPeak) || preludeExtraPeak! < 0 || measuringPrelude)
          throw resourceError();
        // The measured prelude already includes its temporary full-frame read.
        const requiredPassOneWorkspaceBytes =
          passFixedBytes + textSidebandBytes + preludeExtraPeak!;
        if (
          !Number.isSafeInteger(available) ||
          available < 0 ||
          !Number.isSafeInteger(textSidebandBytes) ||
          textSidebandBytes < 0 ||
          !Number.isSafeInteger(pageBytes) ||
          pageBytes < 0 ||
          !Number.isSafeInteger(requiredPassOneWorkspaceBytes) ||
          requiredPassOneWorkspaceBytes < 0 ||
          requiredPassOneWorkspaceBytes > available
        )
          throw resourceError();
        const oldSparsePool = Math.max(
          0,
          Math.min(PEAK_LIMIT / 2, Math.floor(available / 2)) - (helperHeld ? pageBytes : 0),
        );
        // Admission headroom only: actual run/read/sideband reservations below
        // remain responsible for their own lifetimes in the shared ledger.
        const sparsePool = Math.max(
          0,
          Math.min(oldSparsePool, available - requiredPassOneWorkspaceBytes),
        );
        reserve(sparsePool);
        let sparseFinishStage = false,
          sparseFinishExtra = 0;
        sparse = createSparsePixelProvenance({
          finishAccounting: {
            retainBytes(bytes) {
              check();
              if (
                !sparseFinishStage ||
                sparseFinishExtra !== 0 ||
                !Number.isSafeInteger(bytes) ||
                bytes <= 0
              )
                reject();
              reserve(bytes);
              sparseFinishExtra = bytes;
            },
            releaseBytes(bytes) {
              // Cleanup must also return a successful lease after abort/revoke.
              if (!sparseFinishStage || bytes !== sparseFinishExtra || bytes <= 0) reject();
              sparseFinishExtra = 0;
              release(bytes);
            },
          },
          width,
          height,
          initialPixel: [255, 255, 255, 255],
          manifest: paints.map((paint) => paint.source),
          limits: {
            readBytes: LOCAL_READ_LIMIT,
            peakBytes: sparsePool,
            memberships: 8_000_000,
            originVisits: 8_000_000,
          },
        });
        const textBitBytes = Math.ceil((width * height) / 8);
        reserve(textBitBytes + paints.length * 32);
        // One additional owned temporal-sideband scalar per effect row.
        reserve(paints.length * 8);
        textSupport = new Uint8Array(textBitBytes);
        reserve(textBitBytes);
        earlierTextSupport = new Uint8Array(textBitBytes);
        for (const paint of paints)
          if (paint.glyph)
            for (const pixel of support.paints[paint.source.paintId].support) {
              visitEffect();
              textSupport[pixel >>> 3] |= 1 << (pixel & 7);
            }
        for (const group of markerGroups.values())
          for (const pixel of group.footprint) {
            visitMarker();
            if (textSupport[pixel >>> 3] & (1 << (pixel & 7))) group.textOverlap = true;
          }
        if (backdropPool) {
          backdropWindow = true;
          release(backdropPool);
        }
        const verification = await run(1);
        if (groupPool) {
          release(groupPool);
          groupPool = 0;
        }
        closeBackdrop();
        backdropWindow = false;
        backdropPool = 0;
        backdropActivePool = 0;
        if (first.output.glyphCandidates.length !== verification.output.glyphCandidates.length)
          reject();
        for (let i = 0; i < first.output.glyphCandidates.length; i++) {
          const a = first.output.glyphCandidates[i],
            b = verification.output.glyphCandidates[i];
          // Explicit sideband comparison: sourceSlot is intentionally absent
          // from enumerable candidate JSON, including no-draw whitespace rows.
          if (
            a.operatorOrder !== b.operatorOrder ||
            a.glyphOrdinal !== b.glyphOrdinal ||
            !a.sourceSlot ||
            !b.sourceSlot ||
            !sameSlot(a.sourceSlot, b.sourceSlot, visitComposition)
          )
            reject();
          if (!("paints" in b)) reject();
          for (const paint of b.paints) {
            const expected = sourceSlots.get(
              paintKey(b.operatorOrder, b.glyphOrdinal, paint.callOrdinal, `text-${paint.kind}`),
            );
            if (!expected || !sameSlot(expected, b.sourceSlot, visitComposition)) reject();
          }
        }
        textSupport = undefined;
        earlierTextSupport = undefined;
        release(textBitBytes * 2);
        check();
        if (
          !equal(first.output, verification.output) ||
          firstFrame.length !== verification.final.length
        )
          reject();
        for (let i = 0; i < firstFrame.length; i++)
          if (firstFrame[i] !== verification.final[i]) reject();
        if (imageAuthority) void getImageSourceStats(imageAuthority);
        let provenance: ReturnType<Sparse["finish"]> | undefined;
        sparseFinishStage = true;
        try {
          provenance = sparse.finish({ finalRGBA: verification.final });
          if (sparseFinishExtra !== 0) reject();
        } finally {
          sparseFinishStage = false;
        }
        if (!provenance.finalFrameVerified) reject();
        if (singleFillObservations) {
          let count = 0;
          for (const observation of singleFillObservations) {
            visitMarker();
            if (observation.valid && observation.contributed) count++;
          }
          if (count) {
            const bytes = 64 + count * 48;
            reserve(bytes);
            singleFillRetained = reservePixelRegionRetained(regionBudget, bytes);
            singleFillProofs = new Map();
            for (const observation of singleFillObservations) {
              visitMarker();
              if (observation.valid && observation.contributed)
                singleFillProofs.set(observation.front, observation.rear);
            }
          }
          closeSingleFillWork();
        }
        // Precharge the surviving deep copy while the sparse pool is still live:
        // array/header plus 768 bytes per fixed Assessment + five-field Source,
        // bounded kind/outside strings, and owned()/key-array staging metadata.
        // This is logical working-buffer accounting, not heap or GC measurement.
        reserve(64 + paints.length * 768);
        const assessments = copyOwned(provenance.paints);
        sparse.dispose();
        sparse = undefined;
        provenance = undefined;
        release(sparsePool);
        if (
          effects.length !== paints.length ||
          effects.some((row, index) => row.paintId !== paints[index].source.paintId)
        )
          reject();
        reserve(effects.length * 32);
        reserve(effects.length * 8);
        const paintEffects = copyOwned(effects);
        effects.length = 0;
        release(paints.length * 40);
        const flagBytes = paints.length + 32;
        compositionRetained = reservePixelRegionRetained(regionBudget, flagBytes);
        reserve(flagBytes);
        if (glyphGroupFlags)
          glyphGroupRetained = reservePixelRegionRetained(
            regionBudget,
            128 + glyphGroupFlags.length,
          );
        composedFlags = new Uint8Array(paints.length);
        for (const id of plan.eligiblePaintIds) composedFlags[id] = 1;
        reserve(paints.length * 8);
        const failedComposition: number[] = [];
        const failComposition = (id: number) => {
          if (composedFlags![id]) {
            composedFlags![id] = 0;
            failedComposition.push(id);
          }
        };
        for (const pair of pairs)
          if (!pair.success) {
            failComposition(pair.earlierPaintId);
            failComposition(pair.laterPaintId);
          }
        for (let at = 0; at < failedComposition.length; at++) {
          visitComposition();
          const id = failedComposition[at];
          const prior = ends.get(id),
            next = starts.get(id);
          if (prior) failComposition(prior.earlierPaintId);
          if (next) failComposition(next.laterPaintId);
        }
        release(paints.length * 8);
        for (const pair of pairs) {
          closeProbe(pair);
          pair.guardA = undefined;
        }
        starts.clear();
        ends.clear();
        pairs.length = 0;
        sourceSlots.clear();
        const textPaints = new Map<string, number>();
        const key = (order: number, glyph: number, call: number, kind: string) =>
          `${order}/${glyph}/${call}/${kind}`;
        for (let index = 0; index < paints.length; index++) {
          const paint = paints[index];
          if (paint.glyph) {
            const id = key(
              paint.source.operatorOrder,
              paint.source.glyphOrdinal!,
              paint.source.callOrdinal,
              paint.source.kind,
            );
            if (textPaints.has(id)) reject();
            textPaints.set(id, index);
          }
        }
        const glyphs = verification.output.glyphCandidates.map((glyph) => {
          if (!("paints" in glyph)) reject();
          const actualPaints = glyph.paints.map((paint) => {
            const id = textPaints.get(
              key(
                glyph.operatorOrder,
                glyph.glyphOrdinal,
                paint.callOrdinal,
                paint.kind === "fill" ? "text-fill" : "text-stroke",
              ),
            );
            if (id === undefined) reject();
            const native = paints[id].glyph;
            if (
              !native ||
              native.fontRef !== glyph.fontRef ||
              native.fontChar !== glyph.fontChar ||
              native.unicode !== glyph.unicode
            )
              reject();
            const pixels = support!.paints[id].clipped;
            let bbox: [number, number, number, number] | null = null;
            if (pixels.length) {
              let left = width,
                right = -1,
                top = height,
                bottom = -1;
              for (const pixel of pixels) {
                const x = pixel % width,
                  y = Math.floor(pixel / width);
                left = Math.min(left, x);
                right = Math.max(right, x);
                top = Math.min(top, y);
                bottom = Math.max(bottom, y);
              }
              // Intersect observed pixel squares with the physical viewport.
              // A partial last pixel remains one observed raster pixel, not a
              // separately authenticated subpixel sample.
              const x1 = Math.min(viewport.width, right + 1);
              const y1 = Math.min(viewport.height, bottom + 1);
              if (x1 <= left || y1 <= top) reject();
              bbox = [
                left / viewport.width,
                top / viewport.height,
                (x1 - left) / viewport.width,
                (y1 - top) / viewport.height,
              ];
            }
            return { kind: paint.kind, callOrdinal: paint.callOrdinal, bbox };
          });
          return {
            operatorOrder: glyph.operatorOrder,
            glyphOrdinal: glyph.glyphOrdinal,
            fontRef: glyph.fontRef,
            unicode: glyph.unicode,
            fontChar: glyph.fontChar,
            paints: actualPaints,
          };
        });
        // Do not infer this join from array position alone: all three source
        // identities must agree before retaining any spatial result.
        if (assessments.length !== paints.length || support.paints.length !== paints.length)
          reject();
        const regionInputBytes = paints.length * 32;
        reserve(regionInputBytes);
        const regionPaints: {
          paintId: number;
          support: readonly number[];
          clipped: readonly number[];
        }[] = [];
        try {
          for (let index = 0; index < paints.length; index++) {
            const paint = paints[index];
            const assessment = assessments[index],
              ink = support!.paints[index];
            if (
              paint.source.paintId !== index ||
              ink.id !== paint.source.paintId ||
              assessment.paintId !== paint.source.paintId ||
              assessment.source.paintId !== paint.source.paintId ||
              assessment.source.operatorOrder !== paint.source.operatorOrder ||
              assessment.source.callOrdinal !== paint.source.callOrdinal ||
              assessment.source.glyphOrdinal !== paint.source.glyphOrdinal ||
              assessment.source.kind !== paint.source.kind
            )
              reject();
            regionPaints.push({
              paintId: paint.source.paintId,
              support: ink.support,
              clipped: ink.clipped,
            });
          }
          // Current-page stroke buffers are already resident in this bridge;
          // include only other retained pages when refreshing its shared baseline.
          let ownStrokeRetained = 0;
          for (const lease of strokeRetainedLeases) ownStrokeRetained += lease.stats.retainedBytes;
          const nowRetained =
            getPixelRegionStats(regionBudget).retainedBytes -
            ownStrokeRetained -
            (compositionRetained?.stats.retainedBytes ?? 0) -
            (glyphGroupRetained?.stats.retainedBytes ?? 0) -
            (singleFillRetained?.stats.retainedBytes ?? 0);
          if (nowRetained > priorRegionRetained) reserve(nowRetained - priorRegionRetained);
          else release(priorRegionRetained - nowRetained);
          // Input number arrays already belong to resident support buffers. Only
          // extra staging + owned metadata and worst-case run storage are new to
          // this bridge's peak. The shared calculator also checks its own peak.
          let regionExtra = paints.length * 64;
          for (const paint of regionPaints)
            regionExtra += (paint.support.length + paint.clipped.length) * 12;
          reserve(regionExtra);
          region = createPixelRegionIndex({
            width,
            height,
            paints: regionPaints,
            budget: regionBudget,
          });
          release(regionExtra - region.stats.retainedBytes);
        } finally {
          // These adapter input rows coexist with the calculator's staging and
          // owned metadata; drop references and return their separate charge.
          regionPaints.length = 0;
          release(regionInputBytes);
        }
        const pageRegion = region;
        const session: Session = {
          live: true,
          budget: regionBudget,
          budgetLive() {
            void regionLifetime!.stats;
          },
          revoke() {
            session.live = false;
            pageRegion.dispose();
            releaseStrokeBuffers();
            regionLifetime?.dispose();
            sessions.delete(session);
            signal.removeEventListener("abort", session.revoke);
          },
        };
        resultSession = session;
        sessions.add(session);
        signal.addEventListener("abort", session.revoke, { once: true });
        const checked = () => {
          try {
            if (disposed || !session.live || signal.aborted) reject();
            // Per-index stats checks shared budget lifetime without spending a
            // query. Administrative budget counters alone cannot authorize use.
            return pageRegion.stats;
          } catch (error) {
            revokeClosedBudget(regionBudget);
            session.revoke();
            throw error;
          }
        };
        check();
        const paintCount = paints.length;
        const layoutItems = copyOwned(verification.output.layoutCandidates),
          actualGlyphs = copyOwned(glyphs);
        // This existing charge covers a separate serialized temporary, not the
        // Assessment/Source objects precharged before sparse disposal above.
        reserve(JSON.stringify({ assessments, layoutItems, actualGlyphs }).length * 2);
        let geometryCount = 0,
          geometrySegmentBytes = 0;
        for (const paint of paints)
          if (paint.source.kind === "geometry-stroke") {
            if (!paint.geometry?.pen) reject();
            geometryCount++;
            geometrySegmentBytes += paint.geometry.segments.length * 40 + 1024;
          }
        // Staging rows reference existing segments; final owned rows/segments
        // coexist with them and retained first-pass metadata during this copy.
        reserve(geometryCount * 64 + geometrySegmentBytes);
        const geometryRows: {
          paintId: number;
          operatorOrder: number;
          callOrdinal: number;
          segments: StrokeGeometry["segments"];
          pen: NonNullable<StrokeGeometry["pen"]>;
        }[] = [];
        for (const paint of paints)
          if (paint.source.kind === "geometry-stroke") {
            geometryRows.push({
              paintId: paint.source.paintId,
              operatorOrder: paint.source.operatorOrder,
              callOrdinal: paint.source.callOrdinal,
              segments: paint.geometry!.segments,
              pen: paint.geometry!.pen!,
            });
          }
        const geometry = copyOwned(geometryRows);
        geometryRows.length = 0;
        release(geometryCount * 32);
        let visiting = false,
          strokeQueries = 0,
          strokeVisits = 0;
        let checkingSourceFonts = false;
        const pixels = Object.freeze({
          assertCurrentSourceFonts(accounting: SourceFontAccounting) {
            try {
              checked();
              if (checkingSourceFonts) reject();
              checkingSourceFonts = true;
              first.output.assertSourceFonts(accounting);
              verification.output.assertSourceFonts(accounting);
              checked();
              if (!checkingSourceFonts) reject();
            } catch (error) {
              revokeClosedBudget(regionBudget);
              session.revoke();
              throw error;
            } finally {
              checkingSourceFonts = false;
            }
          },
          inspectMarker(paintId: number, sourceCellTiles: readonly (readonly number[])[]) {
            try {
              checked();
              if (visiting) reject();
              visiting = true;
              if (++strokeQueries > 100_000) throw resourceError();
              if (
                !Number.isSafeInteger(paintId) ||
                paintId < 0 ||
                !Array.isArray(sourceCellTiles) ||
                sourceCellTiles.length < 1 ||
                sourceCellTiles.length > 2
              )
                reject();
              const tiles: (readonly number[])[] = [];
              retainMarker(256);
              for (let i = 0; i < sourceCellTiles.length; i++) {
                const row = sourceCellTiles[i];
                checked();
                if (!Array.isArray(row) || row.length !== 4) reject();
                const x = row[0];
                checked();
                const y = row[1];
                checked();
                const w = row[2];
                checked();
                const h = row[3];
                checked();
                if (
                  ![x, y, w, h].every(Number.isFinite) ||
                  x < 0 ||
                  y < 0 ||
                  w <= 0 ||
                  h <= 0 ||
                  !(x + w > x) ||
                  !(y + h > y) ||
                  x + w > 1 ||
                  y + h > 1
                )
                  reject();
                tiles.push(Object.freeze([x, y, w, h]));
              }
              const reply = (status: "refuse" | "unknown", reason: string) =>
                Object.freeze({
                  get status() {
                    checked();
                    return status;
                  },
                  get reason() {
                    checked();
                    return reason;
                  },
                });
              const group = markerGroups.get(paintId);
              if (!group) return reply("refuse", "unsupported-source-diagonal");
              if (group.reason) return reply("refuse", group.reason);
              if (!group.complete) return reply("unknown", "native-final-reference-missing");
              const l = Math.min(...tiles.map((t) => t[0])),
                t = Math.min(...tiles.map((t) => t[1]));
              const r = Math.max(...tiles.map((t) => t[0] + t[2])),
                b = Math.max(...tiles.map((t) => t[1] + t[3]));
              if (
                group.rect[0] !== l ||
                group.rect[1] !== t ||
                group.rect[2] !== r ||
                group.rect[3] !== b
              )
                return reply("refuse", "source-corners-do-not-match-tiles");
              if (tiles.length === 2) {
                const [a, b] = tiles;
                const horizontal =
                  a[1] === b[1] && a[3] === b[3] && (a[0] + a[2] === b[0] || b[0] + b[2] === a[0]);
                const vertical =
                  a[0] === b[0] && a[2] === b[2] && (a[1] + a[3] === b[1] || b[1] + b[3] === a[1]);
                if (!horizontal && !vertical)
                  return reply("refuse", "tiles-not-exact-rectangle-union");
              }
              const axisIds = group.members.filter((id) => !markerGroups.has(id));
              for (const tile of tiles)
                if (
                  !edgesFor([tile[0], tile[1], tile[0] + tile[2], tile[1] + tile[3]]).every(
                    (edge) => coversEdge(edge, axisIds),
                  )
                )
                  return reply("refuse", "tile-source-boundary-not-closed");
              if (group.textOverlap) return reply("refuse", "global-glyph-support-contact");
              const intersects = (a: readonly number[], q: readonly number[]) =>
                a[0] < q[0] + q[2] &&
                a[0] + a[2] > q[0] &&
                a[1] < q[1] + q[3] &&
                a[1] + a[3] > q[1];
              for (const source of sourceTextPaints) {
                visitMarker();
                if (tiles.some((tile) => intersects(source.bbox, tile)))
                  return reply("refuse", "source-text-in-target-tiles");
              }
              for (const row of assessments) {
                visitMarker();
                if (row.source.kind !== "text-fill" && row.source.kind !== "text-stroke") continue;
                const composed =
                  (row.source.kind === "text-fill" && composedFlags?.[row.paintId] === 1) ||
                  (row.source.kind === "text-fill" &&
                    row.disturbedAt !== null &&
                    singleFillProofs?.has(row.paintId) === true &&
                    singleFillProofs.get(row.paintId) === row.disturbedAt) ||
                  ((!row.verified || row.disturbedAt !== null) &&
                    glyphGroupFlags?.[row.source.paintId] === 1);
                if (
                  (!row.verified && !composed) ||
                  row.clipLoss ||
                  row.occludedSameColor ||
                  row.boundaryContact ||
                  (row.disturbedAt !== null && !composed)
                )
                  return reply("refuse", "glyph-contribution-not-verified");
              }
              for (const pixel of group.footprint) {
                visitMarker();
                let low = 0,
                  high = group.ranges.length - 1,
                  observed = false;
                while (low <= high) {
                  visitMarker();
                  const middle = low + Math.floor((high - low) / 2);
                  const [start, length] = group.ranges[middle];
                  if (pixel < start) high = middle - 1;
                  else if (pixel >= start + length) low = middle + 1;
                  else {
                    observed = true;
                    break;
                  }
                }
                if (!observed) return reply("refuse", "native-marker-outside-fixed-observation");
              }
              const markerPaintIds = Object.freeze(
                group.members.filter((id) => markerGroups.has(id)),
              );
              const boundaryPaintIds = Object.freeze(axisIds);
              const frozenTiles = Object.freeze(tiles);
              retainMarker(256 + (markerPaintIds.length + boundaryPaintIds.length) * 8);
              checked();
              // Bridge observation only. Reader must independently bind every
              // marker to registered empty cells and exact hazard object identity.
              return Object.freeze({
                get status() {
                  checked();
                  return "verified" as const;
                },
                get markerPaintId() {
                  checked();
                  return paintId;
                },
                get markerPaintIds() {
                  checked();
                  return markerPaintIds;
                },
                get boundaryPaintIds() {
                  checked();
                  return boundaryPaintIds;
                },
                get tiles() {
                  checked();
                  return frozenTiles;
                },
              });
            } catch (error) {
              revokeClosedBudget(regionBudget);
              session.revoke();
              throw error;
            } finally {
              visiting = false;
            }
          },
          hasStrokeInteriorPixels(paintId: number, boxes: readonly (readonly number[])[]): boolean {
            try {
              checked();
              if (visiting) reject();
              visiting = true;
              if (++strokeQueries > 100_000) throw resourceError();
              const pixels = strokeOffLine.get(paintId);
              if (!pixels || !Array.isArray(boxes)) reject();
              const count = boxes.length;
              checked();
              if (!Number.isSafeInteger(count) || count < 0 || count > 4000) reject();
              const borrowedBytes = count * 32;
              reserve(borrowedBytes);
              try {
                const copied: number[][] = [];
                for (let index = 0; index < count; index++) {
                  const box = boxes[index];
                  checked();
                  if (!Array.isArray(box)) reject();
                  const length = box.length;
                  checked();
                  if (length !== 4) reject();
                  const x = box[0];
                  checked();
                  const y = box[1];
                  checked();
                  const w = box[2];
                  checked();
                  const h = box[3];
                  checked();
                  if (
                    ![x, y, w, h].every(Number.isFinite) ||
                    x < 0 ||
                    y < 0 ||
                    w <= 0 ||
                    h <= 0 ||
                    !(x + w > x) ||
                    !(y + h > y) ||
                    x + w > 1 ||
                    y + h > 1
                  )
                    reject();
                  copied.push([
                    x * viewport.width,
                    y * viewport.height,
                    (x + w) * viewport.width,
                    (y + h) * viewport.height,
                  ]);
                }
                for (const pixel of pixels!) {
                  const x = pixel % width,
                    y = Math.floor(pixel / width);
                  for (const box of copied) {
                    if (++strokeVisits > 8_000_000) throw resourceError();
                    if (x < box[2] && x + 1 > box[0] && y < box[3] && y + 1 > box[1]) return true;
                  }
                }
                checked();
                return false;
              } finally {
                release(borrowedBytes);
              }
            } catch (error) {
              revokeClosedBudget(regionBudget);
              session.revoke();
              throw error;
            } finally {
              visiting = false;
            }
          },
          paintEffects() {
            checked();
            return paintEffects;
          },
          geometry() {
            checked();
            return geometry;
          },
          visit(
            rect: readonly number[],
            channel: "support" | "clipped",
            callback: (paintId: number) => unknown,
          ): void {
            try {
              checked();
              if (visiting) reject();
              visiting = true;
              if (!Array.isArray(rect) || rect.length !== 4) reject();
              const x = rect[0];
              checked();
              const y = rect[1];
              checked();
              const w = rect[2];
              checked();
              const h = rect[3];
              checked();
              if (
                ![x, y, w, h].every(Number.isFinite) ||
                x < 0 ||
                y < 0 ||
                w <= 0 ||
                h <= 0 ||
                !(x + w > x) ||
                !(y + h > y) ||
                x + w > 1 ||
                y + h > 1 ||
                typeof callback !== "function"
              )
                reject();
              pageRegion.visit(
                [
                  x * viewport.width,
                  y * viewport.height,
                  (x + w) * viewport.width - x * viewport.width,
                  (y + h) * viewport.height - y * viewport.height,
                ],
                channel,
                (id) => {
                  checked();
                  callback(id);
                  checked();
                },
              );
              checked();
            } catch (error) {
              revokeClosedBudget(regionBudget);
              session.revoke();
              throw error;
            } finally {
              visiting = false;
            }
          },
          get passes() {
            checked();
            return 2 as const;
          },
          get paintCount() {
            checked();
            return paintCount;
          },
          glyphGroupContribution(paintId: number) {
            checked();
            if (!Number.isSafeInteger(paintId) || paintId < 0) reject();
            return glyphGroupFlags?.[paintId] === 1;
          },
          composedText(paintId: number) {
            checked();
            if (!Number.isSafeInteger(paintId) || paintId < 0) reject();
            return composedFlags?.[paintId] === 1;
          },
          get finalFrameVerified() {
            checked();
            return true as const;
          },
          get assessments() {
            checked();
            return assessments;
          },
          get stats() {
            checked();
            return Object.freeze({
              readBytes: reads,
              peakBytes: peak,
              accounting: "observer-working-buffers-reserved-pool",
              regionRetainedBytes: pageRegion.stats.retainedBytes,
            });
          },
        });
        return Object.freeze({
          get layoutItems() {
            checked();
            return layoutItems;
          },
          get glyphs() {
            checked();
            return actualGlyphs;
          },
          get pixels() {
            checked();
            return pixels;
          },
        });
      } catch (error) {
        revokeClosedBudget(regionBudget);
        regionLifetime?.dispose();
        if (resultSession) {
          resultSession.revoke();
        }
        region?.dispose();
        releaseStrokeBuffers();
        if (error instanceof Error && error.message === LIMIT) throw new Error(LIMIT);
        return reject();
      } finally {
        closeSingleFillWork();
        measuringPrelude = false;
        preludeBaseline = preludePeak = 0;
        preludeExtraPeak = undefined;
        textSupport = undefined;
        earlierTextSupport = undefined;
        let cleanupFailed = false;
        try {
          closeHelperReservation?.();
        } catch {
          cleanupFailed = true;
        }
        try {
          closeWitness();
        } catch {
          cleanupFailed = true;
        }
        witnessGroups.length = 0;
        witnessManifest = [];
        try {
          closeBackdrop();
        } catch {
          cleanupFailed = true;
        }
        for (const group of markerGroups.values()) {
          group.observer?.dispose();
          group.observer = undefined;
        }
        backdropCandidates.clear();
        if (imageAuthority) {
          try {
            disposeImageSourceAuthority(imageAuthority);
          } catch {
            cleanupFailed = true;
          }
        }
        try {
          sparse?.dispose();
        } catch {
          cleanupFailed = true;
        }
        try {
          support?.dispose();
        } catch {
          cleanupFailed = true;
        }
        for (const lease of leases) {
          try {
            lease.dispose();
          } catch {
            cleanupFailed = true;
          }
        }
        for (const lease of sourceLeases) {
          try {
            lease.dispose();
          } catch {
            cleanupFailed = true;
          }
        }
        firstFrame = undefined;
        active = false;
        if (resultSession && (cleanupFailed || disposed || signal.aborted)) {
          resultSession.revoke();
          reject();
        }
        if (cleanupFailed) {
          releaseStrokeBuffers();
          reject();
        }
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const session of [...sessions]) session.revoke();
      sessions.clear();
      disposePixelRegionBudget(defaultRegionBudget);
      observer.dispose();
    },
  };
}
