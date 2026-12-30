// Pure arithmetic oracle for the adopted 2026-11-01 general P1 leaf contract.
// No product code, P11 planner, candidate output or native fixture is imported.
export const P1_LEAF_TABLE = Object.freeze({
  version: 1,
  entry: 4,
  step: 16,
  prep: 24,
  env: 64,
  pass0PerPx: 12,
  pass1PerPx: 20,
});

function integer(value, name, minimum = 0, maximum = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new RangeError(`${name}: expected safe integer in [${minimum}, ${maximum}]`);
  }
  return value;
}

function exact(value, name) {
  return integer(value, name, -Number.MAX_SAFE_INTEGER);
}

function boolean(value, name) {
  if (typeof value !== "boolean") throw new TypeError(`${name}: expected boolean`);
}

/**
 * rows is the dense original read sequence of ONE leaf; provenance and the
 * separation from parent probes are the caller's responsibility. Each entry is
 * {x,y,w,h,byteStart,admission:{resident,peak,limit}}. byteStart is the cumulative
 * alpha-read byte address (not a pixel index), contiguous inside this leaf.
 * Non-height-one tiles are retained and cannot bridge a merge. The caller must
 * provide frozen admissions at each original read entry: historical peak can
 * rise during a fallback read, and the next snapshot must reflect that rise.
 * limit validates snapshots; it NEVER replaces historical peak in admission.
 *
 * pass, L, C and accounting are required. L and C are measured from the original
 * charge trace, never inferred from paint count; they remain fixed in one leaf.
 * accounting is 'off', 'visits-only' or 'both' (read accounting requires visits).
 * e means readbackRows !== undefined, including an own undefined value as e=0.
 * The caller validates readbackRows against the page height, which is not input.
 *
 * group.rowIndex/rowCount selects an unchanged contiguous slice of original
 * tiles. A merge contains only h1 tiles, so rowCount===h; an unmerged tile has
 * rowCount=1 even if its original h>1. Iterating each slice's original pixel
 * callbacks preserves their identity and row-major order, without sorting.
 *
 * steps are incremental accounting arithmetic, NOT the complete visit stream:
 * READ_SAVING replaces original read headers; it is NOT a runtime refund. Off
 * mode still predicts geometry, but steps/delta/addedVisitCalls are zero because
 * no external accounting callback runs. This oracle neither executes native
 * reads nor proves callback ordering, resource failures, or full-manifest V*.
 */
export function planP1Leaf({
  rows,
  pass,
  L,
  C,
  accounting,
  readbackRows,
  clippedOnly = false,
  partitionStrategy = "bounded-replay",
  full = false,
  mode = "partition",
}) {
  if (!Array.isArray(rows)) throw new TypeError("rows: expected an array");
  integer(pass, "pass", 0, 1);
  integer(L, "L");
  integer(C, "C");
  if (!["off", "visits-only", "both"].includes(accounting)) {
    throw new TypeError("accounting: expected off, visits-only or both");
  }
  if (readbackRows !== undefined) integer(readbackRows, "readbackRows", 1);
  boolean(clippedOnly, "clippedOnly");
  boolean(full, "full");
  if (!["bounded-replay", "adaptive"].includes(partitionStrategy)) {
    throw new TypeError("partitionStrategy: unsupported strategy");
  }
  if (!["partition", "reference"].includes(mode)) throw new TypeError("mode: unsupported mode");
  const q = pass === 1 ? P1_LEAF_TABLE.pass1PerPx : P1_LEAF_TABLE.pass0PerPx;
  const e = readbackRows === undefined ? 0 : 1;
  const cap = Math.min(16, readbackRows ?? 16);
  const hasVisits = accounting !== "off";
  const hasRead = accounting === "both";
  const eligible =
    !clippedOnly &&
    mode === "partition" &&
    partitionStrategy === "bounded-replay" &&
    !full &&
    cap >= 2;

  const n = rows.length;
  let byteEnd;
  for (let i = 0; i < n; i++) {
    if (!Object.hasOwn(rows, i)) throw new TypeError("rows: sparse array");
    const row = rows[i];
    if (!row || !row.admission) throw new TypeError(`rows[${i}]: missing admission`);
    integer(row.x, "x");
    integer(row.y, "y");
    integer(row.w, "w", 1);
    integer(row.h, "h", 1);
    integer(row.byteStart, "byteStart");
    exact(row.x + row.w, "right edge");
    exact(row.y + row.h, "bottom edge");
    exact(q * row.w, "per-row envelope");
    const pixels = exact(row.w * row.h, "tile pixels");
    const bytes = exact(4 * pixels, "tile bytes");
    if (i > 0 && row.byteStart !== byteEnd) {
      throw new RangeError("byteStart: original leaf reads must be contiguous");
    }
    byteEnd = exact(row.byteStart + bytes, "byte end");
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
    if (!hasVisits) return;
    const charged = exact(amount + L, `${tag} charged`);
    deltaVisits = exact(deltaVisits + charged, "deltaVisits");
    addedVisitCalls = exact(addedVisitCalls + 1, "addedVisitCalls");
    steps.push({ tag, rowIndex, amount, leaseTax: L, deltaVisits: charged, ...details });
  }

  if (eligible) charge("T0", 0, P1_LEAF_TABLE.entry);
  for (let i = 0; i < n;) {
    const first = rows[i];
    let r = 1;
    if (eligible && first.h === 1) {
      while (r < cap && i + r < n) {
        charge("T1", i, P1_LEAF_TABLE.step, { inspectedRowIndex: i + r });
        const next = rows[i + r];
        if (next.h !== 1 || next.x !== first.x || next.w !== first.w || next.y !== first.y + r)
          break;
        r++;
      }
    }
    let count = 1;
    if (r >= 2) {
      charge("T2", i, P1_LEAF_TABLE.prep, { runLength: r });
      const room = exact(
        first.admission.peak - first.admission.resident - P1_LEAF_TABLE.env,
        "room",
      );
      // Integer division also stays exact near MAX_SAFE_INTEGER boundaries.
      const fit = room < 0 ? 0 : Number(BigInt(room) / BigInt(q * first.w));
      count = Math.max(1, Math.min(r, fit));
    }
    if (count >= 2) {
      const removed = count - 1;
      removedReadCalls = exact(removedReadCalls + removed, "removedReadCalls");
      if (hasVisits) {
        const headerBase = hasRead ? exact(4 + e + C, "read base") : 2 + e;
        const headerTax = exact((hasRead ? 5 + e : 4 + e) * L, "read lease tax");
        const baseSaving = exact(removed * headerBase, "base saving");
        const leaseSaving = exact(removed * headerTax, "lease saving");
        const saving = exact(baseSaving + leaseSaving, "read saving");
        deltaVisits = exact(deltaVisits - saving, "deltaVisits");
        steps.push({
          tag: "READ_SAVING",
          rowIndex: i,
          removedReadCalls: removed,
          baseSaving,
          leaseSaving,
          deltaVisits: -saving,
        });
      }
    }
    groups.push({
      x: first.x,
      y: first.y,
      w: first.w,
      h: count >= 2 ? count : first.h,
      byteStart: first.byteStart,
      rowIndex: i,
      rowCount: count,
      peakFallback: r >= 2 && count < r,
    });
    i += count;
  }
  const last = groups.at(-1);
  if (last?.rowCount >= 2 && hasRead) {
    charge("T3", last.rowIndex, exact(2 + C, "trailing close"));
  }
  return { eligible, q, e, cap, groups, steps, deltaVisits, addedVisitCalls, removedReadCalls };
}
