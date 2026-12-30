/** Bounded numeric calculator only. No renderer identity or parser proof is issued.
 * Accounting describes logical working buffers, not JavaScript heap/RSS. */
declare const budgetBrand: unique symbol;
export type PixelRegionBudget = { readonly [budgetBrand]: true };
type Limits = { retainedBytes: number; peakBytes: number; queries: number; visits: number };
const caps: Limits = {
  retainedBytes: 64 * 2 ** 20,
  peakBytes: 128 * 2 ** 20,
  queries: 100_000,
  visits: 8_000_000,
};
const invalid = (): never => {
  throw new Error("PDF_PIXEL_REGION_NOT_VERIFIED");
};
const integer = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
type Budget = {
  limits: Limits;
  retainedBytes: number;
  peakBytes: number;
  working: number;
  queries: number;
  visits: number;
  state: "open" | "failed" | "disposed";
  releases: Set<() => void>;
  building: boolean;
  buildInvalid: boolean;
};
const budgets = new WeakMap<PixelRegionBudget, Budget>();
function lookup(token: PixelRegionBudget): Budget {
  const value = budgets.get(token);
  if (!value) return invalid();
  return value;
}
function open(b: Budget) {
  if (b.state !== "open") invalid();
}
function revoke(b: Budget) {
  if (b.state === "open") b.state = "failed";
  for (const release of [...b.releases]) release();
}
function limit(b: Budget): never {
  revoke(b);
  throw new Error("PDF_RASTER_LIMIT");
}
function reserve(b: Budget, bytes: number) {
  open(b);
  if (bytes > b.limits.peakBytes - b.working) limit(b);
  b.working += bytes;
  b.peakBytes = Math.max(b.peakBytes, b.working);
}
function charge(b: Budget, key: "queries" | "visits") {
  open(b);
  if (b[key] >= b.limits[key]) limit(b);
  b[key]++;
}
export function createPixelRegionBudget(limits?: Partial<Limits>): PixelRegionBudget {
  if (
    limits !== undefined &&
    (!limits ||
      typeof limits !== "object" ||
      Array.isArray(limits) ||
      Reflect.ownKeys(limits).some((k) => typeof k !== "string" || !Object.hasOwn(caps, k)))
  )
    invalid();
  const owned = { ...caps };
  for (const key of Object.keys(caps) as (keyof Limits)[]) {
    const value = limits?.[key];
    if (value !== undefined) {
      if (!integer(value) || value > caps[key]) invalid();
      owned[key] = value;
    } else if (limits && Object.hasOwn(limits, key)) invalid();
  }
  const token = Object.freeze({}) as PixelRegionBudget;
  budgets.set(token, {
    limits: owned,
    retainedBytes: 0,
    peakBytes: 0,
    working: 0,
    queries: 0,
    visits: 0,
    state: "open",
    releases: new Set(),
    building: false,
    buildInvalid: false,
  });
  return token;
}
export function getPixelRegionStats(token: PixelRegionBudget) {
  const b = lookup(token);
  return Object.freeze({
    retainedBytes: b.retainedBytes,
    peakBytes: b.peakBytes,
    queries: b.queries,
    visits: b.visits,
    accounting: "observer-working-buffers" as const,
  });
}
export function disposePixelRegionBudget(token: PixelRegionBudget) {
  const b = lookup(token);
  if (b.state === "disposed") return;
  b.state = "disposed";
  for (const release of [...b.releases]) release();
}
/** Logical buffer accounting only: no caller buffer, callback, or proof is owned.
 * The caller must allocate after reservation and clear its own references. */
export function reservePixelRegionRetained(token: PixelRegionBudget, bytes: number) {
  if (!integer(bytes)) return invalid();
  const b = lookup(token);
  open(b);
  if (b.building) {
    b.buildInvalid = true;
    return invalid();
  }
  if (bytes > b.limits.retainedBytes - b.retainedBytes) limit(b);
  reserve(b, bytes);
  b.retainedBytes += bytes;
  let live = true;
  const dispose = () => {
    if (!live) return;
    live = false;
    b.retainedBytes -= bytes;
    b.working -= bytes;
    b.releases.delete(dispose);
  };
  b.releases.add(dispose);
  return Object.freeze({
    get stats() {
      open(b);
      if (!live) invalid();
      return Object.freeze({ retainedBytes: bytes });
    },
    dispose,
  });
}
type InputPaint = { paintId: number; support: ArrayLike<number>; clipped: ArrayLike<number> };
type Paint = { paintId: number; support: Uint32Array; clipped: Uint32Array };
export function createPixelRegionIndex(input: {
  width: number;
  height: number;
  paints: readonly InputPaint[];
  budget: PixelRegionBudget;
}) {
  if (!input || typeof input !== "object") return invalid();
  const { width, height, paints, budget } = input;
  const b = lookup(budget);
  open(b);
  if (b.building) {
    b.buildInvalid = true;
    return invalid();
  }
  if (
    !integer(width) ||
    !integer(height) ||
    !width ||
    !height ||
    width > 4096 ||
    height > 4096 ||
    width * height > 8_000_000 ||
    !Array.isArray(paints) ||
    paints.length > 200_000
  )
    return invalid();
  b.building = true;
  b.buildInvalid = false;
  let transient = 0,
    retained = 0,
    alive = true,
    busy = false;
  const owned: Paint[] = [];
  const guardBuild = () => {
    open(b);
    if (b.buildInvalid) invalid();
  };
  const release = () => {
    alive = false;
    if (retained) {
      b.retainedBytes -= retained;
      b.working -= retained;
      retained = 0;
    }
    owned.length = 0;
    b.releases.delete(release);
  };
  const guard = () => {
    open(b);
    if (!alive) invalid();
  };
  try {
    const count = paints.length;
    const rows: {
      paintId: number;
      support: ArrayLike<number>;
      clipped: ArrayLike<number>;
      sl: number;
      cl: number;
      sr: number;
      cr: number;
    }[] = [];
    const ids = new Set<number>();
    const arrayLength = (values: ArrayLike<number>) => {
      if (!Array.isArray(values) && !(ArrayBuffer.isView(values) && !(values instanceof DataView)))
        invalid();
      const length = values.length;
      guardBuild();
      if (!integer(length) || length > width * height) invalid();
      return length;
    };
    // Count validated runs before allocation. The second pass revalidates its own
    // snapshot; no iterator or caller array is retained in the returned index.
    const scan = (values: ArrayLike<number>, length: number, output?: Uint32Array): number => {
      let previous = -2,
        runs = 0;
      for (let i = 0; i < length; i++) {
        const pixel = values[i];
        guardBuild();
        if (!integer(pixel) || pixel >= width * height || pixel <= previous) invalid();
        const y = Math.floor(pixel / width),
          x = pixel % width;
        if (pixel !== previous + 1 || Math.floor(previous / width) !== y) {
          if (output) {
            if (runs * 3 + 2 >= output.length) invalid();
            output[runs * 3] = y;
            output[runs * 3 + 1] = x;
            output[runs * 3 + 2] = x + 1;
          }
          runs++;
        } else if (output) output[(runs - 1) * 3 + 2] = x + 1;
        previous = pixel;
      }
      return runs;
    };
    // Staging rows coexist with owned Paint metadata while building. Charge
    // their 32 bytes separately, then release staging in the outer finally.
    reserve(b, count * 32);
    transient += count * 32;
    for (let i = 0; i < count; i++) {
      const row = paints[i];
      guardBuild();
      if (!row || typeof row !== "object") invalid();
      const paintId = row.paintId;
      guardBuild();
      const support = row.support;
      guardBuild();
      const clipped = row.clipped;
      guardBuild();
      if (!integer(paintId) || ids.has(paintId)) invalid();
      ids.add(paintId);
      const sl = arrayLength(support),
        cl = arrayLength(clipped);
      const borrowed = (sl + cl) * 8;
      reserve(b, borrowed);
      transient += borrowed;
      rows.push({
        paintId,
        support,
        clipped,
        sl,
        cl,
        sr: scan(support, sl),
        cr: scan(clipped, cl),
      });
    }
    let bytes = count * 32;
    for (const row of rows) bytes += (row.sr + row.cr) * 12;
    if (bytes > b.limits.retainedBytes - b.retainedBytes) limit(b);
    reserve(b, bytes);
    transient += bytes;
    for (const row of rows) {
      const support = new Uint32Array(row.sr * 3),
        clipped = new Uint32Array(row.cr * 3);
      if (
        scan(row.support, row.sl, support) !== row.sr ||
        scan(row.clipped, row.cl, clipped) !== row.cr
      )
        invalid();
      // Check the owned snapshots, including every clipped pixel interval.
      let at = 0;
      for (let i = 0; i < clipped.length; i += 3) {
        while (
          at < support.length &&
          (support[at] < clipped[i] ||
            (support[at] === clipped[i] && support[at + 2] <= clipped[i + 1]))
        )
          at += 3;
        if (
          at >= support.length ||
          support[at] !== clipped[i] ||
          support[at + 1] > clipped[i + 1] ||
          support[at + 2] < clipped[i + 2]
        )
          invalid();
      }
      owned.push({ paintId: row.paintId, support, clipped });
    }
    guardBuild();
    retained = bytes;
    transient -= bytes;
    b.retainedBytes += bytes;
    b.releases.add(release);
    return Object.freeze({
      get stats() {
        guard();
        return Object.freeze({ retainedBytes: retained });
      },
      visit(
        rect: readonly number[],
        channel: "support" | "clipped",
        callback: (paintId: number) => unknown,
      ): void {
        try {
          guard();
          charge(b, "queries");
          if (busy) invalid();
          busy = true;
          if (
            !Array.isArray(rect) ||
            rect.length !== 4 ||
            (channel !== "support" && channel !== "clipped") ||
            typeof callback !== "function"
          )
            invalid();
          const x = rect[0];
          guard();
          const y = rect[1];
          guard();
          const w = rect[2];
          guard();
          const h = rect[3];
          guard();
          if (
            ![x, y, w, h].every(Number.isFinite) ||
            x < 0 ||
            y < 0 ||
            w <= 0 ||
            h <= 0 ||
            !(x + w > x) ||
            !(y + h > y) ||
            x + w > width ||
            y + h > height
          )
            invalid();
          for (const paint of owned) {
            charge(b, "visits");
            const runs = paint[channel];
            if (!runs.length) continue;
            // Runs are in validated pixel order, so their first/last y values
            // bound this channel without allocating duplicate spatial metadata.
            // Charge those actual run inspections too. Bounds only reject;
            // every possible hit still goes through the exact run test below.
            charge(b, "visits");
            if (runs[0] >= y + h) continue;
            const last = runs.length - 3;
            if (last !== 0) charge(b, "visits");
            if (runs[last] + 1 <= y) continue;
            let hit = false;
            for (let i = 0; i < runs.length; i += 3) {
              charge(b, "visits");
              if (runs[i] < y + h && runs[i] + 1 > y && runs[i + 1] < x + w && runs[i + 2] > x)
                hit = true;
            }
            if (hit) {
              callback(paint.paintId);
              guard();
            }
          }
          guard();
        } catch (error) {
          release();
          throw error;
        } finally {
          busy = false;
        }
      },
      dispose: release,
    });
  } catch (error) {
    release();
    throw error;
  } finally {
    b.working -= transient;
    b.building = false;
  }
}
