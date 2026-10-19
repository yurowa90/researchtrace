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
  const imageOp = input.OPS.paintImageXObject;
  const dependencyOp = input.OPS.dependency;
  const imageMapping = (fresh: Operators): Map<string, string> => {
    const base = canonical as Operators;
    if (!same(base.fnArray, fresh.fnArray)) reject();
    const mapping = new Map<string, string>();
    const reverse = new Map<string, string>();
    for (let i = 0; i < base.fnArray.length; i++) {
      if (base.fnArray[i] !== imageOp || !Number.isInteger(imageOp)) continue;
      const a = base.argsArray[i],
        b = fresh.argsArray[i];
      if (
        !Array.isArray(a) ||
        !Array.isArray(b) ||
        a.length !== 3 ||
        b.length !== 3 ||
        typeof a[0] !== "string" ||
        !a[0].length ||
        typeof b[0] !== "string" ||
        !b[0].length ||
        !Number.isSafeInteger(a[1]) ||
        a[1] <= 0 ||
        !Number.isSafeInteger(a[2]) ||
        a[2] <= 0 ||
        a[1] !== b[1] ||
        a[2] !== b[2]
      )
        reject();
      const canonicalID = (a as unknown[])[0] as string;
      const freshID = (b as unknown[])[0] as string;
      if (
        (mapping.has(canonicalID) && mapping.get(canonicalID) !== freshID) ||
        (reverse.has(freshID) && reverse.get(freshID) !== canonicalID)
      )
        reject();
      mapping.set(canonicalID, freshID);
      reverse.set(freshID, canonicalID);
    }
    // Only declared image paint slots and the same dependency slots may rename.
    // This is a resource-name join, never evidence of equal bitmap bytes.
    const expected = base.argsArray.map((args, i) => {
      if (base.fnArray[i] === imageOp && Number.isInteger(imageOp)) {
        const a = args as unknown[];
        return [mapping.get(a[0] as string), a[1], a[2]];
      }
      if (base.fnArray[i] === dependencyOp && Number.isInteger(dependencyOp) && Array.isArray(args))
        return args.map((value) =>
          typeof value === "string" && mapping.has(value) ? mapping.get(value) : value,
        );
      return args;
    });
    if (!same(expected, fresh.argsArray) || (!hasPaths && !same(base, fresh))) reject();
    return mapping;
  };
  const initialMapping = imageMapping(canonical as Operators);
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
  let resourceAccess: Map<string, string> | undefined;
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
      resourceAccess = undefined;
      proof = undefined;
      let cancelled = false,
        native: RenderTask | undefined,
        forwarded = false;
      const cancel = () => {
        cancelled = true;
        failed = true;
        proof = undefined;
        resourceAccess = undefined;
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
          let nextMapping = initialMapping;
          if (passes > 0) {
            if (hasPaths && page.cleanup() !== true) reject();
            const fresh = await page.getOperatorList();
            check();
            if (cancelled) reject();
            nextMapping = imageMapping(
              own(snapshotPdfOperators(fresh, constructPath)) as Operators,
            );
          }
          const prior = bboxDescriptor().value;
          if (prior && typeof prior === "object") seen.add(prior);
          page.recordedBBoxes = undefined;
          if (bboxDescriptor().value !== undefined) reject();
          check();
          resourceAccess = nextMapping;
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
          resourceAccess = undefined;
          signal.removeEventListener("abort", cancel);
          busy = false;
        }
      })();
      return { promise, cancel };
    },
    resolveImageID(canonicalID: string): string {
      try {
        check();
      } catch (error) {
        failed = true;
        resourceAccess = undefined;
        proof = undefined;
        throw error;
      }
      if (
        !busy ||
        !resourceAccess ||
        typeof canonicalID !== "string" ||
        !resourceAccess.has(canonicalID)
      )
        reject();
      return resourceAccess!.get(canonicalID)!;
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
