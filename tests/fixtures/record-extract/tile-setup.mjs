import assert from "node:assert/strict";
import { createHash } from "node:crypto";

// The two historical fixtures predate single-fill tile indexing. Only public
// fixture A has this schedule. Keep every parent event and independently check
// the exact location, amounts, fields and zero final debt of the added block.
export function assertTileSetup(parent, current, paintCount) {
  assert.equal(paintCount, 635);
  const input = paintCount * 96;
  const i = parent.findIndex(
    (e, k) =>
      e.type === "release" &&
      e.bytes === input &&
      parent[k + 1]?.type === "reserve" &&
      parent[k + 1].bytes === 27864,
  );
  assert.ok(i >= 2, "fixture A planner input release missing");
  const acquire = parent[i - 2],
    refund = parent[i];
  assert.equal(acquire.type, "reserve");
  assert.equal(acquire.ok, true);
  assert.equal(parent[i - 1].type, "release");
  assert.equal(parent[i - 1].bytes, acquire.bytes);
  const start = i + 1;
  const scratch = 128 + paintCount * 49;
  // Two allocations, 1,200 tile buckets, 2,440 entries, two refunds.
  const count = 2 + 1200 + 2440 + 2;
  assert.equal(current.length, parent.length + count);
  assert.deepEqual(current.slice(0, start), parent.slice(0, start));
  const extra = current.slice(start, start + count);
  const amounts = extra.map((e) => e.bytes);
  assert.equal(amounts[0], scratch);
  assert.equal(amounts[1], 27612);
  assert.equal(amounts.filter((n) => n === 96).length, 1200);
  assert.equal(amounts.filter((n) => n === 8).length, 2440);
  assert.equal(amounts.at(-2), 27612 + 1200 * 96 + 2440 * 8);
  assert.equal(amounts.at(-1), scratch);
  // Frozen ordering of all byte amounts, identical for both historical comparisons.
  assert.equal(
    createHash("sha256").update(JSON.stringify(amounts)).digest("hex"),
    "23feb162ffddb10a2167d1eef6dd6f8845394fd0cd0698bc77c710920ca483cd",
  );
  const before = refund.resident - input;
  let resident = before;
  for (const [k, row] of extra.entries()) {
    const bytes = amounts[k],
      reserving = k < count - 2;
    assert.deepEqual(
      row,
      { ...(reserving ? acquire : refund), bytes, resident },
      "fixture A tile event " + k,
    );
    resident += reserving ? bytes : -bytes;
    assert.ok(resident >= before && resident <= acquire.maxPeak);
  }
  assert.equal(resident, before);
  assert.deepEqual(current.slice(start + count), parent.slice(start));
}
