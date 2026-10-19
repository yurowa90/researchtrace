import { snapshotPdfOperators } from "./read-adapter";

type Operators = { fnArray: readonly unknown[]; argsArray: readonly unknown[] };
type RenderTask = { promise: Promise<unknown>; cancel(): void };
type Viewport = { width: number; height: number; transform: ArrayLike<number> };
type RenderInput = {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  operationsFilter(index: number): boolean;
};
type Page<BBox> = {
  recordedBBoxes?: BBox;
  cleanup(): boolean;
  getOperatorList(): Promise<Operators>;
  render(input: {
    canvas: HTMLCanvasElement;
    canvasContext: CanvasRenderingContext2D;
    viewport: Viewport;
    recordOperations: true;
    operationsFilter(index: number): boolean;
  }): RenderTask;
};
const reject = (): never => {
  throw new Error("PDF_PINNED_PAGE_REPLAY_NOT_VERIFIED");
};
/** Bounded numeric/data ownership. Never retain PDF.js mutable path caches. */
function own(value: unknown): unknown {
  let entries = 0,
    bytes = 0;
  const copy = (v: unknown, depth: number): unknown => {
    if (++entries > 2_000_000 || depth > 32) reject();
    if (v === null || v === undefined || typeof v === "boolean") return v;
    if (typeof v === "number") {
      if (!Number.isFinite(v)) reject();
      return v;
    }
    if (typeof v === "string") {
      bytes += v.length * 2;
      if (bytes > 32 * 1024 * 1024) reject();
      return v;
    }
    if (Array.isArray(v)) {
      if (v.length > 200_000) reject();
      return Object.freeze(v.map((part) => copy(part, depth + 1)));
    }
    if (ArrayBuffer.isView(v) && !(v instanceof DataView)) {
      if (v.byteLength > 8_000_000) reject();
      return copy(Array.from(v as unknown as ArrayLike<number>), depth + 1);
    }
    if (!v || typeof v !== "object") reject();
    const keys = Object.keys(v);
    if (keys.length > 2048) reject();
    const result: Record<string, unknown> = Object.create(null);
    for (const key of keys) result[key] = copy((v as Record<string, unknown>)[key], depth + 1);
    return Object.freeze(result);
  };
  return copy(value, 0);
}
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const ak = Object.keys(a),
    bk = Object.keys(b);
  return (
    ak.length === bk.length &&
    ak.every(
      (key, i) =>
        key === bk[i] &&
        same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    )
  );
}
/** Two native passes on one pinned PDF.js page, refreshing mutable path caches per replay.
 * This owns render lifecycle and bbox generation only; glyph/font proof stays upstream. */
export function createPinnedPageReplay<BBox>(input: {
  page: Page<BBox>;
  source: Operators;
  OPS: Readonly<Record<string, number>>;
  viewport: Viewport;
  signal: AbortSignal;
}) {
  const { page, signal } = input;
  const constructPath = input.OPS.constructPath;
  if (
    !page ||
    !Number.isInteger(constructPath) ||
    !signal ||
    typeof signal.addEventListener !== "function"
  )
    reject();
  const canonical = own(snapshotPdfOperators(input.source, constructPath));
  const hasPaths = (canonical as Operators).fnArray.includes(constructPath);
  const operators = own(input.OPS);
  const view = () => ({
    width: input.viewport.width,
    height: input.viewport.height,
    transform: Array.from(input.viewport.transform),
  });
  const viewport = own(view());
  const initialView = view();
  if (
    initialView.width <= 0 ||
    initialView.height <= 0 ||
    initialView.width > 4096 ||
    initialView.height > 4096 ||
    initialView.transform.length !== 6 ||
    Math.ceil(initialView.width) * Math.ceil(initialView.height) > 8_000_000
  )
    reject();
  let failed = false,
    busy = false,
    passes = 0;
  let proof: unknown;
  const seen = new WeakSet<object>();
  const check = () => {
    if (
      failed ||
      signal.aborted ||
      !same(own(input.source), canonical) ||
      !same(own(input.OPS), operators) ||
      !same(own(view()), viewport)
    )
      reject();
  };
  const bboxDescriptor = (): PropertyDescriptor => {
    const descriptor = Object.getOwnPropertyDescriptor(page, "recordedBBoxes");
    if (!descriptor || !("value" in descriptor) || descriptor.writable !== true) reject();
    return descriptor!;
  };
  return {
    render(options: RenderInput): RenderTask {
      if (busy || failed || signal.aborted) reject();
      busy = true;
      proof = undefined;
      let cancelled = false,
        native: RenderTask | undefined,
        forwarded = false;
      const cancel = () => {
        cancelled = true;
        failed = true;
        proof = undefined;
        if (native && !forwarded) {
          forwarded = true;
          try {
            Reflect.apply(native.cancel, native, []);
          } catch {
            /* failure is already latched; keep waiting */
          }
        }
      };
      signal.addEventListener("abort", cancel, { once: true });
      const promise = (async () => {
        try {
          check();
          if (typeof options.operationsFilter !== "function") reject();
          if (passes > 0) {
            if (hasPaths && page.cleanup() !== true) reject();
            const fresh = await page.getOperatorList();
            check();
            if (cancelled || !same(own(snapshotPdfOperators(fresh, constructPath)), canonical))
              reject();
          }
          const prior = bboxDescriptor().value;
          if (prior && typeof prior === "object") seen.add(prior);
          page.recordedBBoxes = undefined;
          if (bboxDescriptor().value !== undefined) reject();
          check();
          native = page.render({
            canvas: options.canvas,
            canvasContext: options.context,
            viewport: input.viewport,
            recordOperations: true,
            operationsFilter: options.operationsFilter,
          });
          if (!native || !native.promise || typeof native.cancel !== "function") reject();
          if (cancelled || signal.aborted) cancel();
          const result = await native.promise;
          check();
          if (cancelled) reject();
          const next = bboxDescriptor().value;
          if (!next || typeof next !== "object" || seen.has(next)) reject();
          seen.add(next);
          proof = next;
          passes++;
          return result;
        } catch {
          failed = true;
          proof = undefined;
          return reject();
        } finally {
          signal.removeEventListener("abort", cancel);
          busy = false;
        }
      })();
      return { promise, cancel };
    },
    getRecordedBBoxes(): NonNullable<BBox> {
      try {
        check();
        if (busy || !proof || bboxDescriptor().value !== proof) reject();
        return proof as NonNullable<BBox>;
      } catch {
        failed = true;
        proof = undefined;
        return reject();
      }
    },
  };
}
