import { snapshotPdfOperators } from "./read-adapter";

type Operators = { fnArray: readonly unknown[]; argsArray: readonly unknown[] };
type ActualList = Operators & { lastChunk: boolean };
type InternalTask = {
  operatorList: ActualList;
  operatorListIdx: number;
  objs: unknown;
  commonObjs: unknown;
};
type RenderTask = { promise: Promise<unknown>; cancel(): void; _internalRenderTask?: InternalTask };
type Viewport = { width: number; height: number; transform: ArrayLike<number> };
type RenderInput = {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  operationsFilter(index: number): boolean;
};
type Page<BBox> = {
  recordedBBoxes?: BBox;
  objs?: unknown;
  commonObjs?: unknown;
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
  const sourceFunctions = input.source.fnArray,
    sourceArguments = input.source.argsArray;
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
  let currentImage: string | undefined;
  let verifyActual: (() => void) | undefined;
  let failActual: (() => void) | undefined;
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
      currentImage = undefined;
      proof = undefined;
      let cancelled = false,
        native: RenderTask | undefined,
        forwarded = false;
      const cancel = () => {
        cancelled = true;
        failed = true;
        proof = undefined;
        resourceAccess = undefined;
        currentImage = undefined;
        if (native && !forwarded) {
          forwarded = true;
          try {
            Reflect.apply(native.cancel, native, []);
          } catch {
            /* failure is already latched; keep waiting */
          }
        }
      };
      failActual = cancel;
      signal.addEventListener("abort", cancel, { once: true });
      const promise = (async () => {
        try {
          check();
          if (typeof options.operationsFilter !== "function") reject();

          if (passes > 0) {
            if (hasPaths && page.cleanup() !== true) reject();
            const fresh = await page.getOperatorList();
            check();
            if (cancelled) reject();
            imageMapping(own(snapshotPdfOperators(fresh, constructPath)) as Operators);
          }
          const prior = bboxDescriptor().value;
          if (prior && typeof prior === "object") seen.add(prior);
          page.recordedBBoxes = undefined;
          if (bboxDescriptor().value !== undefined) reject();
          check();
          const base = canonical as Operators;
          const aliases = new Map<string, string>(),
            reverse = new Map<string, string>();
          const pools = { objs: page.objs, commonObjs: page.commonObjs };
          let cursor = 0;
          const rows: { raw: unknown; value: unknown; cache?: unknown }[] = [];
          const bind = (a: string, b: unknown) => {
            if (
              typeof b !== "string" ||
              !b.length ||
              (aliases.has(a) && aliases.get(a) !== b) ||
              (reverse.has(b) && reverse.get(b) !== a)
            )
              reject();
            aliases.set(a, b as string);
            reverse.set(b as string, a);
          };
          const identities = () => {
            if (
              failed ||
              signal.aborted ||
              !native ||
              native._internalRenderTask !== internal ||
              !internal ||
              internal.operatorList !== list ||
              !list ||
              list.fnArray !== fn ||
              list.argsArray !== args ||
              page.objs !== pools.objs ||
              page.commonObjs !== pools.commonObjs ||
              internal.objs !== pools.objs ||
              internal.commonObjs !== pools.commonObjs ||
              !pools.objs ||
              !pools.commonObjs ||
              !Array.isArray(fn) ||
              !Array.isArray(args) ||
              fn.length !== args.length ||
              fn.length > base.fnArray.length
            )
              reject();
          };
          const stableRow = (i: number) => {
            const row = rows[i];
            if (!row || fn![i] !== base.fnArray[i] || args![i] !== row.raw) reject();
            let actual = args![i];
            if (base.fnArray[i] === constructPath) {
              const a = actual as unknown[];
              const v = row.value as unknown[];
              if (!Array.isArray(a) || !Array.isArray(a[1]) || a[1].length !== 1) reject();
              const path = (a[1] as unknown[])[0];
              if (
                path !== null &&
                typeof path === "object" &&
                !Array.isArray(path) &&
                !ArrayBuffer.isView(path)
              ) {
                if (row.cache !== undefined && row.cache !== path) reject();
                row.cache = path;
                actual = [a[0], [(v[1] as unknown[])[0]], a[2]];
              }
            }
            if (!same(own(actual), row.value)) reject();
          };
          const sourceBoundary = (index: number) => {
            if (
              failed ||
              signal.aborted ||
              input.source.fnArray !== sourceFunctions ||
              input.source.argsArray !== sourceArguments ||
              sourceFunctions.length !== base.fnArray.length ||
              sourceArguments.length !== base.argsArray.length ||
              !same(own(input.OPS), operators) ||
              !same(own(view()), viewport)
            )
              reject();
            for (const i of index > 0 ? [index - 1, index] : [index]) {
              if (
                sourceFunctions[i] !== base.fnArray[i] ||
                !same(own(sourceArguments[i]), base.argsArray[i])
              )
                reject();
            }
          };
          verifyActual = identities;
          const filter = (index: number): boolean => {
            try {
              identities();
              sourceBoundary(index);
              currentImage = undefined;
              if (!Number.isSafeInteger(index) || index < 0 || index >= fn!.length) reject();
              if (cursor && index === cursor - 1 && base.fnArray[index] === dependencyOp) {
                stableRow(index);
                return true;
              }
              if (index !== cursor) reject();
              if (cursor) stableRow(cursor - 1);
              const op = fn![index],
                actual = args![index],
                expected = base.argsArray[index];
              if (op !== base.fnArray[index]) reject();
              if (op === imageOp && Number.isInteger(imageOp)) {
                const a = actual as unknown[],
                  e = expected as unknown[];
                if (!Array.isArray(actual) || actual.length !== 3 || a[1] !== e[1] || a[2] !== e[2])
                  reject();
                bind(e[0] as string, a[0]);
                currentImage = e[0] as string;
              } else if (op === dependencyOp && Number.isInteger(dependencyOp)) {
                if (
                  !Array.isArray(actual) ||
                  !Array.isArray(expected) ||
                  actual.length !== expected.length
                )
                  reject();
                for (let j = 0; j < (expected as unknown[]).length; j++) {
                  const e = (expected as unknown[])[j],
                    a = (actual as unknown[])[j];
                  if (typeof e === "string" && initialMapping.has(e)) bind(e, a);
                  else if (!same(own(a), e)) reject();
                }
              } else if (!same(own(actual), expected)) reject();
              rows.push({ raw: actual, value: own(actual) });
              cursor++;
              resourceAccess = aliases;
              const admitted = options.operationsFilter(index);
              if (admitted !== true) reject();
              identities();
              sourceBoundary(index);
              stableRow(index);
              return admitted;
            } catch (error) {
              cancel();
              throw error;
            }
          };
          native = page.render({
            canvas: options.canvas,
            canvasContext: options.context,
            viewport: input.viewport,
            recordOperations: true,
            operationsFilter: filter,
          });
          if (!native || !native.promise || typeof native.cancel !== "function") reject();
          const internal = native._internalRenderTask;
          const list = internal?.operatorList;
          const fn = list?.fnArray;
          const args = list?.argsArray;
          try {
            identities();
          } catch {
            cancel();
            try {
              await native.promise;
            } catch {
              /* await native settlement */
            }
            reject();
          }
          if (cancelled || signal.aborted) cancel();
          const result = await native.promise;
          check();
          if (cancelled) reject();
          identities();
          if (list!.lastChunk !== true || cursor !== base.fnArray.length || fn!.length !== cursor)
            reject();
          for (let i = 0; i < cursor; i++) stableRow(i);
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
          currentImage = undefined;
          verifyActual = undefined;
          failActual = undefined;
          signal.removeEventListener("abort", cancel);
          busy = false;
        }
      })();
      return { promise, cancel };
    },
    resolveImageID(canonicalID: string): string {
      try {
        check();
        verifyActual?.();
      } catch (error) {
        failActual?.();
        failed = true;
        resourceAccess = undefined;
        proof = undefined;
        throw error;
      }
      if (
        !busy ||
        !resourceAccess ||
        typeof canonicalID !== "string" ||
        !resourceAccess.has(canonicalID) ||
        currentImage !== canonicalID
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
