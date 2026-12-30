// Numeric geometry only: an intersection does not establish verified PDF ink.
declare const budgetTag: unique symbol;
export type InkGeometryBudget = { readonly [budgetTag]: true };
export type InkGeometryLimits = {
  memberships: number;
  visits: number;
  comparisons: number;
};
export type InkOcclusionRow = { order: number; bbox: readonly number[] };
export type InkOcclusionIndex = {
  intersectsAny(box: readonly number[], afterOrder?: number): boolean;
  intersectsAnySource(box: readonly number[], afterOrder?: number): boolean;
};
type BudgetState = { remaining: InkGeometryLimits; exhausted: boolean };
type Box = [number, number, number, number];
type Row = { order: number; box: Box };
const INVALID = "PDF_INK_GEOMETRY_NOT_VERIFIED";
const LIMIT = "PDF_INK_GEOMETRY_LIMIT";
const DEFAULTS: InkGeometryLimits = {
  memberships: 1_000_000,
  visits: 4_000_000,
  comparisons: 2_000_000,
};
const budgets = new WeakMap<InkGeometryBudget, BudgetState>();
const GRID = 32;

function invalid(): never {
  throw new Error(INVALID);
}
function checkBudget(state: BudgetState): void {
  if (state.exhausted) throw new Error(LIMIT);
}
function exhaust(state: BudgetState): never {
  state.exhausted = true;
  throw new Error(LIMIT);
}
function charge(state: BudgetState, key: keyof InkGeometryLimits, amount = 1): void {
  checkBudget(state);
  if (amount > state.remaining[key]) exhaust(state);
  state.remaining[key] -= amount;
}
function order(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value >= 200_000)
    invalid();
  return value;
}
function box(value: unknown): Box {
  if (!Array.isArray(value) || value.length !== 4) invalid();
  const x = value[0],
    y = value[1],
    width = value[2],
    height = value[3];
  if (
    [x, y, width, height].some((part) => typeof part !== "number" || !Number.isFinite(part)) ||
    x < 0 ||
    y < 0 ||
    width <= 0 ||
    height <= 0
  )
    invalid();
  const right = x + width,
    bottom = y + height;
  // Reject positive extents that round away at their origin, without epsilon.
  if (right <= x || bottom <= y || right > 1 || bottom > 1) invalid();
  return [x, y, right, bottom];
}
function cells(bounds: Box): [number, number, number, number] {
  // Half-open ranges keep an exact grid-edge touch out of its neighboring cell.
  return [
    Math.floor(bounds[0] * GRID),
    Math.floor(bounds[1] * GRID),
    Math.ceil(bounds[2] * GRID) - 1,
    Math.ceil(bounds[3] * GRID) - 1,
  ];
}
function sanitized(state?: BudgetState): never {
  if (state?.exhausted) throw new Error(LIMIT);
  return invalid();
}

export function createInkGeometryBudget(limits?: Partial<InkGeometryLimits>): InkGeometryBudget {
  try {
    const remaining = { ...DEFAULTS };
    if (limits !== undefined) {
      if (limits === null || typeof limits !== "object" || Array.isArray(limits)) invalid();
      for (const key of Reflect.ownKeys(limits)) {
        if (key !== "memberships" && key !== "visits" && key !== "comparisons") invalid();
        const value = limits[key];
        if (
          typeof value !== "number" ||
          !Number.isInteger(value) ||
          value < 0 ||
          value > DEFAULTS[key]
        )
          invalid();
        remaining[key] = value;
      }
    }
    const token = Object.freeze(Object.create(null)) as InkGeometryBudget;
    budgets.set(token, { remaining, exhausted: false });
    return token;
  } catch {
    return invalid();
  }
}
export function createInkOcclusionIndex(
  rows: readonly InkOcclusionRow[],
  budget: InkGeometryBudget,
): InkOcclusionIndex {
  let state: BudgetState | undefined;
  try {
    state = budgets.get(budget);
    if (!state) invalid();
    checkBudget(state);
    if (!Array.isArray(rows)) invalid();
    const length = rows.length;
    if (!Number.isInteger(length) || length < 0) invalid();
    if (length > 100_000) exhaust(state);
    const owned: Row[] = [];
    let memberships = 0;
    // Complete schema validation and ownership before charging shared work.
    for (let id = 0; id < length; id++) {
      const entry = rows[id];
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) invalid();
      const copied = { order: order(entry.order), box: box(entry.bbox) };
      owned.push(copied);
      const [x0, y0, x1, y1] = cells(copied.box);
      memberships += (x1 - x0 + 1) * (y1 - y0 + 1);
    }
    charge(state, "memberships", memberships);
    const buckets: number[][] = Array.from({ length: GRID * GRID }, () => []);
    for (let id = 0; id < owned.length; id++) {
      const [x0, y0, x1, y1] = cells(owned[id].box);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) buckets[y * GRID + x].push(id);
    }
    const shared = state;
    const queryIndex = (
      input: readonly number[],
      afterOrder: number | undefined,
      source: boolean,
    ): boolean => {
      try {
        checkBudget(shared);
        const query = box(input);
        const after = afterOrder === undefined ? undefined : order(afterOrder);
        const [x0, y0, x1, y1] = cells(query);
        const seen = new Set<number>();
        for (let y = y0; y <= y1; y++)
          for (let x = x0; x <= x1; x++)
            for (const id of buckets[y * GRID + x]) {
              // Every bucket entry counts, including duplicates and old rows.
              charge(shared, "visits");
              if (seen.has(id)) continue;
              seen.add(id);
              const candidate = owned[id];
              if (after !== undefined && candidate.order <= after) continue;
              charge(shared, "comparisons");
              const target = candidate.box;
              if (
                source
                  ? target[0] < query[2] - 1e-7 &&
                    target[2] > query[0] + 1e-7 &&
                    target[1] < query[3] - 1e-7 &&
                    target[3] > query[1] + 1e-7
                  : query[0] < target[2] &&
                    target[0] < query[2] &&
                    query[1] < target[3] &&
                    target[1] < query[3]
              )
                return true;
            }
        checkBudget(shared);
        return false;
      } catch {
        return sanitized(shared);
      }
    };
    return Object.freeze({
      intersectsAny(input: readonly number[], afterOrder?: number): boolean {
        return queryIndex(input, afterOrder, false);
      },
      intersectsAnySource(input: readonly number[], afterOrder?: number): boolean {
        return queryIndex(input, afterOrder, true);
      },
    });
  } catch {
    return sanitized(state);
  }
}
