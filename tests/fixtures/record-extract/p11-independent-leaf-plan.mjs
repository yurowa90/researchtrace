// Independent arithmetic model of the reviewed 2026-10-29 P11 contract.
// No product, browser, candidate output, or mutable accounting table is imported.
export const P11_LEAF_TABLE = Object.freeze({
  version: 1,
  entry: 4,
  step: 16,
  prep: 24,
  env: 64,
  perPx: 12,
});

function integer(value, name, minimum = 0, maximum = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new RangeError(`${name}: expected safe integer in [${minimum}, ${maximum}]`);
  }
  return value;
}

function safe(value, name) {
  return integer(value, name, -Number.MAX_SAFE_INTEGER);
}

/**
 * rows must be the dense, original height-one read sequence of ONE eligible
 * private bounded leaf, with contiguous cumulative alpha byteStart addresses.
 * The caller separates leaves, root reads and full-row reads, and establishes
 * eligibility; coordinates alone cannot prove that provenance.
 *
 * K is already capped by the caller (0..16, default 16). K<2 preserves all rows
 * and adds no charges. An empty eligible leaf with K>=2 still pays T0: entry
 * precedes reading length; it has no read or trailing close.
 *
 * admission.peak is the frozen historical high-water mark, NOT a read limit.
 * Only grouping uses its envelope. A fallback row can raise the historical
 * peak. admission.limit validates the snapshot, never substitutes for peak.
 *
 * steps describe incremental accounting in execution order. T0..T3 are new
 * visit calls; READ_SAVING is an arithmetic replacement, NOT a runtime refund.
 * They are NOT full visit events/cutoffs: original read and pixel events must
 * be supplied by the caller's frozen execution trace for the complete V*.
 * All input and intermediate integer arithmetic must remain safely exact.
 */
export function planP11Leaf({ rows, K = 16, L, C }) {
  if (!Array.isArray(rows)) throw new TypeError("rows: expected an array");
  integer(K, "K", 0, 16);
  integer(L, "L");
  integer(C, "C");
  const n = rows.length;
  let byteEnd;
  for (let i = 0; i < n; i++) {
    if (!Object.hasOwn(rows, i)) throw new TypeError("rows: sparse array");
    const row = rows[i];
    if (!row || !row.admission) throw new TypeError(`rows[${i}]: missing admission`);
    integer(row.x, "x");
    integer(row.y, "y");
    integer(row.w, "w", 1);
    integer(row.h, "h", 1, 1);
    integer(row.byteStart, "byteStart");
    safe(row.x + row.w, "right edge");
    safe(row.y + 1, "bottom edge");
    safe(12 * row.w, "per-row envelope");
    if (i > 0 && row.byteStart !== byteEnd) {
      throw new RangeError("byteStart: original leaf reads must be contiguous");
    }
    byteEnd = safe(row.byteStart + 4 * row.w, "byte end");
    const { resident, peak, limit } = row.admission;
    integer(resident, "resident");
    integer(peak, "peak", resident);
    integer(limit, "limit", peak);
  }

  const groups = [];
  const steps = [];
  let deltaVisits = 0;
  let addedVisitCalls = 0;
  let removedReadCalls = 0;
  function charge(tag, rowIndex, amount, details = {}) {
    const charged = safe(amount + L, `${tag} charged`);
    deltaVisits = safe(deltaVisits + charged, "deltaVisits");
    addedVisitCalls = safe(addedVisitCalls + 1, "addedVisitCalls");
    steps.push({ tag, rowIndex, amount, leaseTax: L, deltaVisits: charged, ...details });
  }

  if (K >= 2) charge("T0", 0, P11_LEAF_TABLE.entry);
  for (let i = 0; i < n;) {
    const a = rows[i];
    let r = 1;
    if (K >= 2) {
      while (r < K && i + r < n) {
        charge("T1", i, P11_LEAF_TABLE.step, { inspectedRowIndex: i + r });
        const b = rows[i + r];
        if (b.h !== 1 || b.x !== a.x || b.w !== a.w || b.y !== a.y + r) break;
        r++;
      }
    }
    let h = 1;
    if (r >= 2) {
      charge("T2", i, P11_LEAF_TABLE.prep, { runLength: r });
      const room = safe(a.admission.peak - a.admission.resident - P11_LEAF_TABLE.env, "room");
      h = room < 0 ? 1 : Math.min(r, Math.floor(room / (P11_LEAF_TABLE.perPx * a.w)));
      if (h < 2) h = 1;
    }
    if (h >= 2) {
      const removed = h - 1;
      const baseSaving = safe(removed * safe(5 + C, "read base"), "base saving");
      const leaseSaving = safe(removed * safe(6 * L, "read lease tax"), "lease saving");
      const saving = safe(baseSaving + leaseSaving, "read saving");
      removedReadCalls = safe(removedReadCalls + removed, "removedReadCalls");
      deltaVisits = safe(deltaVisits - saving, "deltaVisits");
      steps.push({
        tag: "READ_SAVING",
        rowIndex: i,
        removedReadCalls: removed,
        baseSaving,
        leaseSaving,
        deltaVisits: -saving,
      });
    }
    groups.push({
      x: a.x,
      y: a.y,
      w: a.w,
      h,
      byteStart: a.byteStart,
      peakFallback: r >= 2 && h < r,
    });
    i += h;
  }
  const last = groups.at(-1);
  if (last?.h >= 2) charge("T3", n - last.h, safe(2 + C, "trailing close"));
  return { groups, deltaVisits, addedVisitCalls, removedReadCalls, steps };
}
