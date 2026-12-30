// Parent0f native admission tests. No product caps are raised or restored.
// Exhaustive T5/T6 stays in evolved bridge-backdrop-lease.test.mjs; source-body
// parent matrices live in the Node contract. This file keeps explicit native
// partial-constructor(4) + ready/undefined(1) witnesses instead of copying matrices.
import assert from "node:assert/strict";
import test from "node:test";
import { assertTileSetup } from "../fixtures/record-extract/tile-setup.mjs";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createBackdropBrowserHarness } from "../fixtures/record-extract/backdrop-browser-harness.mjs";
const {
  run: runHarness,
  evs,
  at,
  rows,
  ledger,
  afterReads,
  pool,
  successful,
  sameOutputs,
  disposals,
  leaseRows,
  activeAmount,
  pageBytesOf,
  WORKING_SHA,
  classifyTail,
  CASES,
  LIMIT,
  PREMISE,
  SETUP,
  RED,
  PARENT_SHA,
} = await createBackdropBrowserHarness({ baseline: "parent" });
// PARENT_SHA may equal WORKING_SHA before implementation. Identity is the
// product namespace plus the exact working-tree bytes, not SHA inequality.
async function run(variant, options) {
  const value = await runHarness(variant, options);
  if (variant === "product")
    assert.equal(
      value.loaded,
      `product:${WORKING_SHA}`,
      PREMISE("working-tree bridge was not served at the product module id"),
    );
  return value;
}
function assertRetainedPremises(value, variant) {
  const p = pool(value),
    B = pageBytesOf(value),
    R = p.refLimit - 2 * B,
    Q = 19 * B + 4096,
    A = activeAmount(value, p);
  assert.ok(
    Number.isSafeInteger(R) && R >= 0,
    PREMISE("validated retained R must be a nonnegative safe integer"),
  );
  const ids = evs(value, "run1-call")[0]?.candidateOrdinals;
  assert.ok(
    Array.isArray(ids) && ids.length === p.candidates,
    PREMISE("candidate retained premise inventory"),
  );
  const returned = evs(value, "constructors-returned");
  assert.equal(
    returned.length,
    ids.length,
    PREMISE("one completed constructor pair per candidate"),
  );
  const evidence = [];
  for (const paintId of ids) {
    const matched = returned.filter((row) => row.paintId === paintId);
    assert.equal(matched.length, 1, PREMISE("candidate constructor completion must be unique"));
    const row = matched[0];
    assert.deepEqual(
      [row.ready, row.obs, row.sup],
      [true, true, true],
      PREMISE("validated support and ABO must both have returned"),
    );
    assert.ok(
      Number.isSafeInteger(row.supportRetained) && row.supportRetained >= 0,
      PREMISE("support retained snapshot must be numeric"),
    );
    assert.ok(row.supportRetained <= R, PREMISE("post-validation support retained exceeds R"));
    assert.equal(row.observationRetained, Q, PREMISE("actual ABO retained must equal fixed Q"));
    assert.ok(
      row.supportRetained + row.observationRetained <= A,
      PREMISE("actual live helper retained sum exceeds proposed A"),
    );
    evidence.push({
      paintId,
      supportRetained: row.supportRetained,
      observationRetained: row.observationRetained,
    });
  }
  console.log(
    "ACTIVE_PEAK_NATIVE_RETAINED_PREMISE",
    JSON.stringify({ variant, pageBytes: B, R, Q, A, candidates: evidence }),
  );
}
const controls = new Map();
// Only the newly introduced active-bound diagnostic differs from parent0f.
const withoutActive = (event) => {
  const copy = { ...event };
  delete copy.active;
  return copy;
};
const isLease = (e) => e.tag === "backdrop-acquire" || e.tag === "backdrop-refund";
function normalCandidate(v, key = "a") {
  successful(v, SETUP);
  assert.deepEqual(
    evs(v, "run1-call")[0]?.candidateOrdinals,
    CASES[key].candidates,
    PREMISE("parent candidate schedule"),
  );
  assert.equal(
    evs(v, "run1-call")[0]?.witnessGroups,
    CASES[key].witnessGroups,
    PREMISE("parent witness schedule"),
  );
}
async function parentA() {
  const v = controls.get("a") ?? (await run("parent"));
  normalCandidate(v);
  return v;
}
function leases(v) {
  const found = leaseRows(v);
  for (const a of found.filter((e) => e.type === "reserve")) {
    const candidate = rows(v)
      .filter((e) => e.i < a.i && e.type === "cand-before")
      .at(-1);
    assert.ok(candidate, PREMISE("tagged acquire lacks candidate boundary"));
    assert.equal(
      rows(v).find((e) => e.i > candidate.i && e.type === "reserve")?.i,
      a.i,
      PREMISE("acquire is not first candidate reserve"),
    );
    assert.equal(a.held, 0, RED("held debt before acquisition"));
    assert.equal(a.win, true, RED("acquire outside nominal window"));
  }
  for (const r of found.filter((e) => e.type === "release")) {
    const close = rows(v)
      .filter((e) => e.i < r.i && e.type === "close-enter")
      .at(-1);
    assert.ok(close?.ready && close.held > 0, RED("refund lacks ready held close"));
    assert.equal(r.bytes, close.held, RED("refund must equal actual held"));
    assert.equal(
      rows(v).find((e) => e.i > close.i && e.type === "release")?.i,
      r.i,
      RED("refund boundary changed"),
    );
  }
  return found;
}
test("control GREEN: parent0f current-harness six bare/instrumented native controls", async (t) => {
  for (const [key, fx] of Object.entries(CASES))
    await t.test(fx.name, async () => {
      const b = await run("bare", { pdf: key }),
        p = await run("parent", { pdf: key });
      successful(b, SETUP, false);
      normalCandidate(p, key);
      assert.equal(
        p.loaded,
        `parent:${PARENT_SHA}`,
        PREMISE("parent fixture not served at real id"),
      );
      assert.deepEqual(b.events, [], PREMISE("bare source unexpectedly instrumented"));
      for (const field of [
        "assessmentJSON",
        "layoutJSON",
        "glyphJSON",
        "frameHashes",
        "stats",
        "dims",
        "sourceUnchanged",
        "passes",
        "paintCount",
        "finalFrameVerified",
        "renders",
      ])
        assert.deepEqual(
          p[field],
          b[field],
          PREMISE(`parent current-harness observation drift ${field}`),
        );
      controls.set(key, p);
    });
});
let normalProduct;
test("N1 RED: setup and idle parity, each active lease exactly 2B lower", async () => {
  const p = await parentA(),
    c = await run("product");
  normalCandidate(c);
  normalProduct = c;
  // B1 is a native premise in BOTH versions, including unchanged parent0f.
  // Only constructors-returned is after support validation; support-return is earlier.
  assertRetainedPremises(p, "parent");
  assertRetainedPremises(c, "product");
  const P = pool(p).P,
    A = activeAmount(p),
    gap = P - A;
  assert.equal(gap, 2 * pageBytesOf(p), PREMISE("2B actual charged raster bytes"));
  for (const type of [
    "p-nominal",
    "p-charge-before",
    "planner-workspace",
    "sparse-pool",
    "witness-pool",
    "witness-hint",
    "witness-select",
  ])
    assert.deepEqual(
      evs(c, type).map(withoutActive),
      evs(p, type).map(withoutActive),
      RED(`setup/selection ${type}`),
    );
  assert.equal(c.paintCount, p.paintCount);
  assertTileSetup(
    p.events.slice(0, at(p, "run1-call")).filter(ledger).map(withoutActive),
    c.events.slice(0, at(c, "run1-call")).filter(ledger).map(withoutActive),
    p.paintCount,
  );
  const pl = leases(p),
    cl = leases(c);
  assert.equal(
    pl.filter((e) => e.type === "reserve").length,
    2,
    PREMISE("parent needs two acquires"),
  );
  assert.equal(cl.filter((e) => e.type === "reserve").length, 2, RED("product needs two acquires"));
  assert.equal(cl.filter((e) => e.type === "release").length, 2, RED("product needs two refunds"));
  assert.ok(
    pl.every((e) => e.bytes === P),
    PREMISE("parent lease amount must remain P"),
  );
  assert.ok(
    cl.every((e) => e.bytes === A),
    RED("active lease must be A=P-2B"),
  );
  // Actual retained support/ABO soundness is asserted above by B1, not by tautological algebra.
  const common = (v) => rows(v).filter((e) => e.i > at(v, "run1-call") && ledger(e) && !isLease(e));
  const state = new Map();
  let held = 0;
  for (const e of rows(c).filter((e) => e.i > at(c, "run1-call"))) {
    state.set(e.i, held);
    if (e.tag === "backdrop-acquire" && e.ok) held = A;
    if (e.tag === "backdrop-refund") held = 0;
  }
  assert.equal(held, 0, RED("terminal actual A debt"));
  const x = common(p),
    y = common(c);
  assert.equal(y.length, x.length, RED("common ledger count"));
  x.forEach((e, i) => {
    const n = y[i];
    assert.deepEqual(
      [n.type, n.bytes, n.tag, n.reads, n.obs, n.sup],
      [e.type, e.bytes, e.tag, e.reads, e.obs, e.sup],
      RED("common source/read/ledger order"),
    );
    assert.equal(
      e.resident - n.resident,
      state.get(n.i) ? gap : 0,
      RED("active2B/idle0 resident gap"),
    );
  });
  sameOutputs(c, p);
});
test("N2 RED: parent P refusal vs A pool and separate replay exact/one-short, each candidate", async (t) => {
  const p = await parentA(),
    control = normalProduct ?? (await run("product"));
  normalCandidate(control);
  const P = pool(p).P,
    A = activeAmount(p),
    cand = evs(p, "cand-before");
  // E is certified only for this public fixture. It is native replay shared
  // accounting, not part of the helper retained envelope A=R+Q.
  const E = 2000;
  const nativeRecipe = await readFile(
    new URL("../../lib/trace/record-extract/native-transform-recipe.ts", import.meta.url),
    "utf8",
  );
  assert.equal(
    createHash("sha256").update(nativeRecipe).digest("hex"),
    "3c2ebf29795d7ac01d63446b711f12846bb8979977947f16c6ed511bceebed02",
    PREMISE("native replay source/accounting pin changed"),
  );
  assert.ok(
    nativeRecipe.includes(
      "const replayBytes = 256 + depth * 8 + rows * 192;\n    t.charge(replayBytes);\n    temporary = replayBytes;",
    ),
    PREMISE("separate replay temporary must be assigned only after successful charge"),
  );
  assert.ok(E < P - A, PREMISE("fixture replay sideband must remain below 2B gap"));
  for (const target of cand) {
    const all = rows(p);
    const acquire = all.find(
      (e) => e.type === "reserve" && e.tag === "backdrop-acquire" && e.paintId === target.paintId,
    );
    const ready = all.find(
      (e) => e.i > acquire?.i && e.type === "constructors-returned" && e.paintId === target.paintId,
    );
    assert.ok(acquire && ready?.ready, PREMISE("parent completed replay prefix missing"));
    const shared = all.filter((e) => e.i > acquire.i && e.i < ready.i && ledger(e));
    assert.equal(
      shared.length,
      8,
      PREMISE("exactly four sequential replay shared reserve/release pairs"),
    );
    for (let j = 0; j < 4; j++) {
      const reserve = shared[j * 2],
        release = shared[j * 2 + 1];
      assert.deepEqual(
        [
          reserve.type,
          reserve.bytes,
          reserve.ok,
          reserve.resident,
          release.type,
          release.bytes,
          release.resident,
        ],
        ["reserve", E, true, target.resident + P, "release", E, target.resident + P + E],
        PREMISE("normal replay maximum live sideband must be E, with immediate exact refund"),
      );
      assert.equal(
        release.i,
        reserve.i + 1,
        PREMISE("replay reserve/refund must be sequential temporary ownership"),
      );
    }
  }
  // Public normal-parent metadata is printed before capability assertions.
  // It diagnoses whether a fixed target cap can also admit the next candidate.
  console.log(
    "ACTIVE_PEAK_PARENT_NORMAL_TARGET_TRACE",
    JSON.stringify({
      P,
      A,
      twoB: P - A,
      fixtureReplayExtra: E,
      candidates: cand.map((row, k) => ({
        ordinal: k,
        paintId: row.paintId,
        idleResident: row.resident,
      })),
      boundaries: cand.map((row, k) => {
        const next = cand[k + 1];
        return {
          ordinal: k,
          paintId: row.paintId,
          hi: row.resident + P - 1,
          exact: row.resident + A,
          nextPaintId: next?.paintId ?? null,
          nextIdleResident: next?.resident ?? null,
          nextAcquireNeed: next ? next.resident + A : null,
          nextFitsHi: next ? next.resident + A <= row.resident + P - 1 : null,
          nextFitsExact: next ? next.resident + A <= row.resident + A : null,
        };
      }),
    }),
  );
  for (const k of [0, 1])
    for (const level of ["hi", "poolExact", "short", "replayExact", "replayShort"])
      await t.test(`candidate${k}/${level}`, async () => {
        const r = cand[k].resident,
          cap =
            level === "hi"
              ? r + P - 1
              : r +
                A +
                (level === "replayExact"
                  ? E
                  : level === "replayShort"
                    ? E - 1
                    : level === "short"
                      ? -1
                      : 0);
        const opt = { candDeny: { ordinal: k, cap } };
        const b = await run("parent", opt);
        assert.equal(b.failure, LIMIT, PREMISE("parent acquire refusal absent"));
        const denied = rows(b).filter((e) => e.type === "reserve" && !e.ok);
        assert.equal(denied.length, 1, PREMISE("one parent refusal"));
        const d = denied[0];
        const parentTarget = leaseRows(p).filter((e) => e.type === "reserve")[k];
        assert.deepEqual(
          b.events.slice(0, d.i),
          p.events.slice(0, parentTarget.i),
          PREMISE("parent source/read prefix changed before target"),
        );
        assert.deepEqual(
          [d.tag, d.bytes, d.resident, d.maxPeak],
          ["backdrop-acquire", P, r, cap],
          PREMISE("parent refusal shape"),
        );
        assert.ok(
          !b.events
            .slice(d.i + 1)
            .some((e) => e.type === "support-create" || e.type === "read-native"),
          PREMISE("parent created helper/read after denial"),
        );
        const c = await run("product", opt),
          acq = leaseRows(c).filter((e) => e.type === "reserve")[k];
        assert.ok(acq, RED("product target acquire missing"));
        assert.deepEqual(
          [acq.bytes, acq.resident, acq.maxPeak],
          [A, r, cap],
          RED("product target A/idle/cap"),
        );
        if (level === "short") {
          assert.equal(acq.ok, false, RED("A one-short must refuse"));
          assert.equal(c.failure, LIMIT, RED("A one-short code"));
          assert.ok(
            !c.events
              .slice(acq.i + 1)
              .some((e) => e.type === "support-create" || e.type === "read-native"),
            RED("A denied before helpers"),
          );
          assert.ok(
            !leaseRows(c).some((e) => e.i > acq.i && e.type === "release"),
            RED("denied A refunded"),
          );
        } else {
          assert.equal(acq.ok, true, RED("active A target not admitted"));
          const created = rows(c).find(
            (e) => e.i > acq.i && e.type === "acquired-state" && e.paintId === cand[k].paintId,
          );
          assert.ok(created, RED("actual acquire state missing"));
          assert.equal(created.resident, r + A, RED("actual post-acquire debt"));
          if (level === "poolExact" || level === "replayShort") {
            const after = rows(c).filter((e) => e.i > acq.i);
            const denials = rows(c).filter((e) => e.type === "reserve" && !e.ok);
            assert.equal(denials.length, 1, RED("one first separate replay shared denial"));
            const d = denials[0];
            assert.equal(
              after.find(ledger)?.i,
              d.i,
              RED("first post-A shared reservation must refuse"),
            );
            assert.deepEqual(
              [d.bytes, d.resident, d.maxPeak, d.held, d.ready, d.obs, d.sup],
              [E, r + A, cap, A, false, false, false],
              RED("separate replay refusal must precede helper return/readiness"),
            );
            assert.ok(
              d.resident + d.bytes > cap,
              RED("replay denial must really exceed fixed cap"),
            );
            assert.equal(
              c.failure,
              LIMIT,
              RED("replay one-short or pool-exact must retain resource error"),
            );
            assert.equal(c.issued, false, RED("failed replay must not issue result"));
            assert.equal(c.sourceUnchanged, true, RED("source changed after failed replay"));
            assert.ok(
              !after.some((e) =>
                [
                  "support-create",
                  "support-return",
                  "constructors-returned",
                  "read-native",
                  "cand-before",
                ].includes(e.type),
              ),
              RED("failed replay created helpers/read or retried candidate"),
            );
            assert.ok(
              !leaseRows(c).some((e) => e.i > acq.i),
              RED("unready A must not refund or reacquire"),
            );
            const cleanup = after.filter((e) => e.i > d.i);
            assert.ok(
              !cleanup.some((e) => e.type === "reserve"),
              RED("failed shared retain must not retry"),
            );
            const close = cleanup.filter((e) => e.type === "close-enter");
            assert.equal(
              close.length,
              1,
              RED("repeated outer disposal must not repeat candidate close"),
            );
            assert.deepEqual(
              [close[0].held, close[0].ready, close[0].obs, close[0].sup],
              [A, false, false, false],
              RED("unready A strand must survive until close"),
            );
            assert.deepEqual(
              cleanup.filter((e) => e.type === "support-dispose").map((e) => e.index),
              [0],
              RED("only pre-existing initial support is disposed, not a new receipt"),
            );
            assert.ok(
              !cleanup.some((e) => e.type === "abo-dispose"),
              RED("ABO must not have been constructed"),
            );
            // The observer sees shared debt, not the tracker's private retained
            // counter. Source SHA/charge ordering pins above protect that atomic
            // retain contract; do not infer object ownership from equal amounts.
            let debt = d.resident;
            for (const e of cleanup.filter(ledger)) {
              assert.equal(e.type, "release", RED("cleanup must only return existing allocations"));
              assert.equal(e.resident, debt, RED("failed retain received extra shared credit"));
              assert.equal(e.tag, undefined, RED("cleanup must not masquerade as backdrop refund"));
              assert.ok(e.bytes >= 0 && e.bytes <= debt, RED("invalid cleanup debt return"));
              debt -= e.bytes;
            }
            assert.ok(debt >= A, RED("unready A was silently credited during cleanup"));
            assert.ok(
              after.filter((e) => e.type === "reserve").every((e) => e.maxPeak === cap),
              RED("fixed cap was restored"),
            );
          } else {
            const sup = rows(c).find(
              (e) => e.i > acq.i && e.type === "support-return" && e.paintId === cand[k].paintId,
            );
            const ready = rows(c).find(
              (e) =>
                e.i > acq.i && e.type === "constructors-returned" && e.paintId === cand[k].paintId,
            );
            assert.ok(
              sup && ready,
              RED("real constructors/validation did not complete after A admission"),
            );
            assert.ok(
              c.events.slice(acq.i, ready.i).some((e) => e.type === "support-create"),
              RED("no real support receipt"),
            );
            assert.equal(ready.ready, true, RED("constructor completion readiness"));
            classifyTail(c, acq, cap, control);
          }
        }
        console.log(
          "ACTIVE_PEAK_NATIVE_EVIDENCE",
          JSON.stringify({
            candidate: k,
            level,
            supportRetained: evs(c, "support-return")
              .filter((e) => e.paintId === cand[k].paintId)
              .map((e) => e.supportRetained),
            observationRetained: evs(c, "constructors-returned")
              .filter((e) => e.paintId === cand[k].paintId)
              .map((e) => e.observationRetained),
            zeroedCanvasDimensions: c.releasedCanvasZero,
            receiptRevoked: c.supportRevoked,
          }),
        );
      });
});
test("N3 RED: parent active read cap vs product active own exact/one-short", async () => {
  const p = await parentA(),
    control = normalProduct ?? (await run("product"));
  normalCandidate(control);
  const gap = pool(p).P - activeAmount(p),
    target = afterReads(p).find((e) => e.tagCand && e.obs && e.sup);
  assert.ok(target, PREMISE("parent active read target missing"));
  const parentCap = target.resident + target.bytes - 1;
  const b = await run("parent", { afterReadCap: { ordinal: target.ordinal, cap: parentCap } });
  assert.equal(b.failure, LIMIT, PREMISE("parent active read cap must refuse"));
  assert.equal(
    afterReads(b)[target.ordinal]?.ok,
    false,
    PREMISE("parent target refusal not read admission"),
  );
  const parentDenied = rows(b).filter((e) => e.type === "reserve" && !e.ok);
  assert.equal(parentDenied.length, 1, PREMISE("one parent active read denial"));
  assert.deepEqual(
    [
      parentDenied[0].tag,
      parentDenied[0].tagCand,
      parentDenied[0].resident,
      parentDenied[0].bytes,
      parentDenied[0].maxPeak,
      parentDenied[0].obs,
      parentDenied[0].sup,
    ],
    ["after-read", true, target.resident, target.bytes, parentCap, true, true],
    PREMISE("parent original active read denial shape"),
  );
  for (const cap of [parentCap, target.resident - gap + target.bytes]) {
    const c = await run("product", { afterReadCap: { ordinal: target.ordinal, cap } }),
      r = afterReads(c)[target.ordinal];
    assert.ok(r, RED("active read target not reached"));
    assert.deepEqual(
      [r.ok, r.resident, r.bytes],
      [true, target.resident - gap, target.bytes],
      RED("active read exact admission"),
    );
    assert.equal(r.maxPeak, cap, RED("target exact lowered cap"));
    classifyTail(c, r, cap, control);
  }
  const cap = target.resident - gap + target.bytes - 1,
    c = await run("product", { afterReadCap: { ordinal: target.ordinal, cap } });
  assert.equal(c.failure, LIMIT, RED("own active read one-short code"));
  const denied = rows(c).filter((e) => e.type === "reserve" && !e.ok);
  assert.equal(denied.length, 1, RED("one shifted active denial"));
  assert.deepEqual(
    [denied[0].tag, denied[0].resident, denied[0].bytes, denied[0].maxPeak],
    ["after-read", target.resident - gap, target.bytes, cap],
    RED("shifted denial shape"),
  );
});
const faults = [
  [
    "support partial release error",
    { ctorFault: { ctor: "support", site: "support-alloc", kind: "error", stuck: true } },
    false,
    false,
  ],
  [
    "support partial throw undefined",
    { ctorFault: { ctor: "support", site: "support-alloc", kind: "undefined", stuck: true } },
    false,
    false,
  ],
  [
    "ABO scratch release error",
    { ctorFault: { ctor: "abo", site: "abo-scratch", kind: "error", stuck: true } },
    true,
    false,
  ],
  [
    "ABO preallocation error",
    { ctorFault: { ctor: "abo", site: "abo-entry", kind: "error" } },
    true,
    false,
  ],
  ["ready dispose throws undefined", { aboDispose: "undefined" }, true, true],
];
test("N4 RED: explicit parent native partial(4) and ready-undefined(1) strands retain actual A", async (t) => {
  const normal = await parentA(),
    P = pool(normal).P,
    A = activeAmount(normal);
  for (const [name, opt, sup, ready] of faults)
    await t.test(name, async () => {
      const b = await run("parent", opt);
      assert.notEqual(b.failure, null, PREMISE("parent fault absent"));
      if (opt.ctorFault) {
        assert.ok(
          b.events.some((e) => e.type === "fault" && e.key === `ctor-${opt.ctorFault.site}`),
          PREMISE("actual ctor seam not reached"),
        );
        if (opt.ctorFault.stuck) {
          assert.ok(
            b.events.some((e) => e.type === "release-fault"),
            PREMISE("actual release fault absent"),
          );
          assert.ok(
            b.stuckLive.length && b.stuckLive.every(Boolean),
            PREMISE("stuck native canvas absent"),
          );
        }
      } else
        assert.ok(
          b.events.some((e) => e.type === "fault" && e.key === "abo"),
          PREMISE("ready undefined dispose fault absent"),
        );
      assert.equal(
        evs(b, "support-create").length,
        sup ? 2 : 1,
        PREMISE("parent constructor return count"),
      );
      assert.deepEqual(
        leaseRows(b).map((e) => [e.type, e.bytes, e.ok]),
        [["reserve", P, true]],
        PREMISE("parent strand must acquire P with no refund"),
      );
      const c = await run("product", opt);
      assert.equal(c.failure, b.failure, RED("native first error/undefined wrapping changed"));
      assert.equal(c.issued, false, RED("fault issued result"));
      assert.deepEqual(disposals(c), disposals(b), RED("dispose order differs from parent"));
      assert.equal(
        evs(c, "cand-before").length,
        evs(b, "cand-before").length,
        RED("post-fault progression changed"),
      );
      assert.deepEqual(
        leaseRows(c).map((e) => [e.type, e.bytes, e.ok]),
        [["reserve", A, true]],
        RED("stranded actual A must never refund nominalP"),
      );
      const closes = evs(c, "close-enter"),
        i = closes.findIndex((e) => e.held === A);
      assert.ok(i >= 0, RED("held A close absent"));
      assert.deepEqual(
        [closes[i].ready, closes[i].obs, closes[i].sup],
        [ready, ready, sup],
        RED("ready vs unreturned object distinction"),
      );
      assert.ok(
        closes.slice(i + 1).every((e) => e.held === 0 && e.ready === false),
        RED("late strand refund possible"),
      );
      if (opt.ctorFault?.stuck) {
        assert.ok(
          c.events.some((e) => e.type === "release-fault"),
          RED("product cleanup fault absent"),
        );
        assert.ok(
          c.stuckLive.length && c.stuckLive.every(Boolean),
          RED("product native stuck proof absent"),
        );
      }
    });
});
function W(v) {
  return v.events
    .filter(
      (e) =>
        e.type === "witness-hint" ||
        e.type === "witness-select" ||
        (e.type === "reserve" && e.tag === "witness-retain"),
    )
    .map((e) => ({
      type: e.type,
      hint: e.finishExtraHint,
      limit: e.witnessFinishPeakLimit,
      selected: e.selectedFinishExtra,
      bytes: e.type === "reserve" ? e.bytes : undefined,
      ok: e.ok,
      obs: e.obs,
      sup: e.sup,
    }));
}
test("N5 GREEN: real idle witness parent choices and headroom-bound reached prefix unchanged", async () => {
  const b = controls.get("b") ?? (await run("parent", { pdf: "b" }));
  normalCandidate(b, "b");
  assert.ok(
    W(b).some((e) => e.type === "witness-select"),
    PREMISE("natural witness select missing"),
  );
  assert.ok(
    W(b).every((e) => !e.obs && !e.sup),
    PREMISE("natural witness not idle"),
  );
  const c = await run("product", { pdf: "b" });
  successful(c, RED);
  sameOutputs(c, b);
  assert.deepEqual(W(c), W(b), RED("normal witness P-held shadow changed"));
  const wp = evs(b, "witness-pool")[0],
    start = at(b, "run1-call"),
    end = at(b, "run1-end");
  const cap = Math.max(
    ...rows(b)
      .filter((e) => e.type === "reserve" && e.i > start && e.i < end && e.tag !== "witness-retain")
      .map((e) => e.resident + e.bytes),
  );
  const bound = Math.min(wp.witnessPeakLimit, 128 * 2 ** 20 - wp.witnessPeakLimit),
    hint = evs(b, "witness-hint")[0];
  const hintSelectionResident = hint.resident + (hint.win && !hint.held ? hint.nominalP : 0);
  assert.ok(
    cap >= hintSelectionResident && cap - hintSelectionResident < bound,
    PREMISE("headroom cannot bind hint with the actual parent shadow"),
  );
  const bl = await run("parent", { pdf: "b", run1Cap: cap }),
    cl = await run("product", { pdf: "b", run1Cap: cap });
  assert.ok(
    evs(bl, "witness-hint")[0]?.finishExtraHint < bound,
    PREMISE("lowered parent hint not bound"),
  );
  assert.ok(
    W(bl).some((e) => e.type === "witness-select"),
    PREMISE("lowered parent witness-select not reached"),
  );
  assert.deepEqual(W(cl).slice(0, W(bl).length), W(bl), RED("headroom-bound witness prefix"));
  if (!bl.failure) {
    successful(cl, RED);
    sameOutputs(cl, bl);
    assert.deepEqual(W(cl), W(bl), RED("headroom-bound full witness parity"));
  } else
    console.log(
      "N5_FINAL_NOT_COMPARABLE",
      JSON.stringify({ parent: bl.failure, product: cl.failure, cap }),
    );
});
test("N6 GREEN: P0 and setup-denial source/read/event parity", async () => {
  const b = controls.get("p0") ?? (await run("parent", { pdf: "p0" })),
    c = await run("product", { pdf: "p0" });
  successful(b, SETUP);
  successful(c, RED);
  sameOutputs(c, b);
  assert.equal(evs(b, "run1-call")[0].nominalP, 0, PREMISE("P0 nominal pool"));
  assert.deepEqual(
    c.events.map(withoutActive),
    b.events.map(withoutActive),
    RED("P0 full event parity"),
  );
  const bs = await run("parent", { setupDeny: true }),
    cs = await run("product", { setupDeny: true });
  assert.equal(bs.failure, LIMIT, PREMISE("parent setup denial absent"));
  assert.equal(cs.failure, bs.failure, RED("setup denial code"));
  assert.deepEqual(
    cs.events.map(withoutActive),
    bs.events.map(withoutActive),
    RED("setup denial no new lease events"),
  );
});

// Same boundary as N2 candidate0/short: retained as an explicit own-boundary
// control, not an independent item of numeric RED evidence.
test("N7 RED A bytes + control: OWN acquire one-short, no helper/refund", async () => {
  const normal = await parentA(),
    P = pool(normal).P,
    A = activeAmount(normal),
    cand = evs(normal, "cand-before")[0];
  const parentCap = cand.resident + P - 1,
    productCap = cand.resident + A - 1;
  const b = await run("parent", { candDeny: { ordinal: 0, cap: parentCap } });
  assert.equal(b.failure, LIMIT, PREMISE("parent own acquire one-short absent"));
  const bd = rows(b).filter((e) => e.type === "reserve" && !e.ok);
  assert.equal(bd.length, 1, PREMISE("one parent own acquire denial"));
  assert.deepEqual(
    [bd[0].tag, bd[0].resident, bd[0].bytes, bd[0].maxPeak],
    ["backdrop-acquire", cand.resident, P, parentCap],
    PREMISE("parent own acquire shape"),
  );
  const c = await run("product", { candDeny: { ordinal: 0, cap: productCap } });
  assert.equal(c.failure, b.failure, RED("own-boundary first error changed"));
  assert.equal(c.issued, false, RED("own denial issued partial result"));
  const cd = rows(c).filter((e) => e.type === "reserve" && !e.ok);
  assert.equal(cd.length, 1, RED("one product own acquire denial"));
  assert.deepEqual(
    [cd[0].tag, cd[0].resident, cd[0].bytes, cd[0].maxPeak],
    ["backdrop-acquire", cand.resident, A, productCap],
    RED("product own acquire shape"),
  );
  assert.deepEqual(disposals(c), disposals(b), RED("own-denial disposal order"));
  for (const [v, d] of [
    [b, bd[0]],
    [c, cd[0]],
  ]) {
    assert.ok(
      !v.events.slice(d.i + 1).some((e) => e.type === "support-create" || e.type === "read-native"),
      RED("own acquire denial created helper/read"),
    );
    assert.ok(!leaseRows(v).some((e) => e.type === "release"), RED("own acquire denial refunded"));
  }
  console.log(
    "N7_RELATIVE_FAULT_CAPS",
    JSON.stringify({
      parent: parentCap,
      product: productCap,
      semantics: "own-one-short, not same-cap N2",
    }),
  );
});
