# P8 active-backdrop peak (A = P − 2B): design, refusal, and pretest assessment

I made no tool calls, edits, or subagent calls, per your constraint. Plan mode normally ends with writing a plan file and calling ExitPlanMode. I skipped both because you prohibited tools and edits. Everything below comes from the public text you pasted.

## Verdict

| Gate | Decision |
|---|---|
| Algebra and lifetime bound (logical working-buffer model) | **GO.** The fixed helper peaks bound the combined backdrop live set by A for the whole time A is held. |
| Pretest authoring and RED execution | **GO**, once hard blockers HB1–HB4 below are fixed in the pretest patch. |
| Product implementation (Sol) | **NO-GO** until the root has executed the RED, had it reviewed, and committed it with frozen hashes. |

## 1. Algebra (independently re-derived)

- B = pageBytes > 0.
- R ≥ 4096 + 8·Σexpected_c for every candidate c.
- S = 2B + R.
- Q = 19B + 4096.
- P = S + Q = 21B + R + 4096.
- A = max(S, R + Q). Since Q − 2B = 17B + 4096 > 0, A = R + Q = **P − 2B**.
- A ≥ S, and A > 0 whenever P > 0.

Live-set bound L(t) over the held interval [acquire, refund]:

| Interval | Logical live backdrop bytes | Bound |
|---|---|---|
| Support reference constructor | 192 + 8·rows_so_far + B (raster) + B (read chunk), enforced by the helper's own ledger at `peakBytes = S` (the local `reserve` throws LIMIT) | ≤ S ≤ A |
| Support returned, not yet validated | `retained` = 192 + 8·Σactual (normal return implies every `free` completed, so `surfaces` is empty) | ≤ S ≤ A, even if Σactual > Σexpected |
| Validation reject | Support only, no ABO; ready = false, so A is stranded | ≤ S |
| ABO constructor | support (192 + 8·Σexpected ≤ R − 3904) + ABO. ABO peak = actual backing + B + U + scratch + C read ≈ 5B | ≤ R + Q |
| ABO finish | support + before/U/C + after (4B) + borrowed actual (1B) + three arrays ≤ 3·16·area (12B) = 17B + 4096 | ≤ R + Q |
| Receipt visit | support + 2B + 4096 + 16·n | ≤ R + Q; bridge D, extra tiles and marker copies reserve separately (unchanged) |
| After two normal disposes | 0, refund A | — |

Hidden-scratch check on successful return:

- **Support:** reference mode wraps each raster in `finally free(canvas)`. If a `release` throws, the error escapes to the outer catch and then `fail()`, so a normal return proves every surface was freed. The surviving closure state is `results`, `receiptCaptures`, `all`, `paintTokens`, `nonAdditivePrefix` (length 2) and `full`. These are envelope metadata covered by 192 + 8Σ.
- **ABO:** the replay's `finally release(target); scratches.delete(target)` means a normal constructor return implies `scratches` is empty. Neither `finish` nor `visit` creates new scratch.

Conclusion: the fixed helper peaks guarantee the combined bound A under the existing logical model. Because Q is unchanged, the finish `after` frame and all three growable arrays stay covered.

## 2. Hard blockers (pretest gate) with precise counterexamples

**HB1. The parent frozen baseline does not exist.**
- The only frozen source is raw2044 (pre-lease). The parent0f behaviour (idle P returned, acquire/refund P) cannot be compared against anything frozen.
- Fix: add `tests/fixtures/record-extract/two-pass-bridge-parent-0f24739.txt` as a byte copy of the current bridge, with pin `0f24739a…52da9`.
- raw2044 remains OLD for broad regression; PARENT is the comparator for this phase. They are never merged.

**HB2. Existing assertions would block GREEN or invite silent weakening once A is introduced.** These are capability changes and must be evolved explicitly:

| Test | Current expectation | Why it breaks |
|---|---|---|
| Source-body one-short, `pressure(179)` | Denied | Lifecycle double A = 72 makes 100 + 72 = 172 ≤ 179, so it is admitted |
| Witness retain non-credit, `pressure(349)` | Denied | 292 + 50 = 342 ≤ 349, so it is admitted |
| P7 / P9 predicates | Old text | Text changes |
| Native T2 "active P fails identically" | Product denied | Product resident is 2B lower, so it is admitted |
| Native T3b | P-sized acquire counting | Acquires are A-sized; ops become a length mismatch |
| T5 / T6 | `held === p.P` | held is A |

**HB3. The source-body numeric fixtures are algebraically invalid for this question.**
- They use P = 80, B = 4, refLimit = 100 > P, so S/Q/P/A cannot be derived from source.
- Fix: extract the actual setup block `if (backdropCandidates.size) {…}` via AST and run it with valid B and R. The legacy P80 numbers stay, explicitly labelled as lifecycle doubles.

**HB4. The support `read` body (page-support.ts:990–1069) is not in the public excerpts.**
- The claim "read reserves B and unreserves it in finally" is unverified by me.
- The pretest must pin page-support SHA `6d6ff3…` plus an AST check that every `reserve(` in core `read` is paired with an `unreserve` in `finally`.
- If that check fails, the gate is NO-GO.

**Implementation mutants the pretests must kill.** Numbers use the algebra fixture: B = 1000, R = 4120, X = 10000.

| Mutant | Observable |
|---|---|
| M1: refund `release(backdropPool)` | Resident after close is 8000 instead of 10000 (2B fake credit) |
| M2: P7 changed, P9 unchanged | Active witness select is 81392 instead of 80392 |
| M3: setup reserves A | Pre-run1 peak is 37216 instead of 39216; native planner-workspace and sparse-pool differ by 2B |
| M4: ABO limit shrunk below 19B + 4096 | Static candidate-body pin fails |
| M5: support disposed after ABO start, or stats-only validation | Candidate-body equality (modulo P7 lines) fails |

**Non-blocking but must be stated in review:** the stranded selector is 2B less conservative than the parent.
- Stranded: held = 0 and debt = A. NEW selector = X + A + P; PARENT = X + 2P.
- It still overcounts the actual future need, because no re-acquire is possible without close: the guard sees held ≠ 0 or `backdropSupport` set.
- The hint is not credit, since `retain` re-checks `reserve`.
- This is an explicit evolution, not parity.

## 3. Minimal implementation sketch (bridge only, no edits)

```ts
let backdropActivePool = 0;                      // beside backdropPool
// setup block, P line byte-identical:
backdropPool = pageBytes * 19 + 4096 + backdropReferenceLimit;
// Support scratch (2B) ends before ABO starts; validated support retains <= R.
backdropActivePool = pageBytes * 19 + 4096 + maxReferenceRetained;
reserve(backdropPool);
// selector:
const selectionResident = () =>
  resident + (backdropWindow ? backdropPool - backdropHeld : 0);
// candidate branch (P6 guard unchanged):
backdropReady = false;
reserve(backdropActivePool);
backdropHeld = backdropActivePool;
// terminal:
backdropPool = 0;
backdropActivePool = 0;
```

The following stay unchanged: `closeBackdrop`, the entry release(P), the helper limits, validation, ABO args, and the order of source reads and phases.

## 4. Proof obligations

1. A = P − 2B ≥ S, and A > 0 if and only if P > 0, because both are assigned in the same setup block.
2. The setup prefix is identical: P reserve, planner workspace, sparsePool, and witness pool.
3. Resident delta (PARENT − NEW) is 0 for setup, idle and post-close, and 2B on every ledger op inside [acquire, refund].
4. ready = true only after the four-key, clipLoss and pageBoundaryContact validation and the ABO constructor. The ready = true assignment appears exactly once.
5. Refund equals the detached held (A), only when held && ready and both disposes return normally. No refund on retry, double close, constructor failure or undefined throw.
6. Selector values are identical to PARENT in idle, active and post-window states. Stranded is PARENT − 2B in selection resident (documented).
7. The page-support SHA is unchanged; core `read` pairs reserve/unreserve in `finally` (HB4).
8. The bridge diff contains only the five lines in §3.
9. A failed acquire creates no helpers, takes no lease, gives no refund, and does not retry with a smaller pool.

## 5. Pretest patches (deltas only)

### 5a. `tests/trace-backdrop-lease-contract.test.mjs`

**Extraction and harness**

```js
// extract(): add after `candidate`
const setupIf = one((n) => ts.isIfStatement(n) && raw(n.expression) === "backdropCandidates.size", "setup P block");
// include raw(setupIf) in `combined` (pulls `charge`), and:
fragments.setup = raw(setupIf.thenStatement);
const setupParts = [...setupIf.thenStatement.statements].map((n) => compact(raw(n)));
// predicates: evolve P7/P9, add P10/P11
P7: parts.slice(1, 4).join(" ") ===
  "backdropReady = false; reserve(backdropActivePool); backdropHeld = backdropActivePool;",
P9: declarationTexts.includes(
  "const selectionResident = () => resident + (backdropWindow ? backdropPool - backdropHeld : 0);"),
P10: setupParts.join(" ").includes(
  "backdropPool = pageBytes * 19 + 4096 + backdropReferenceLimit; backdropActivePool = pageBytes * 19 + 4096 + maxReferenceRetained; reserve(backdropPool);"),
P11: compact(terminal).includes("backdropPool = 0; backdropActivePool = 0;"),
// also return: parts, setupParts, closeInit: compact(raw(close.initializer)), entry, terminal

const parentText = await readFile(new URL("./fixtures/record-extract/two-pass-bridge-parent-0f24739.txt", import.meta.url), "utf8");
const PARENT_PIN = "0f24739a7850c4b8ab473fbb4a73dccde4f8fb151cdd48e2468c539b95b52da9";
assert.equal(sha(parentText), PARENT_PIN, "SETUP_ERROR: parent0f hash drift");
const PARENT = extract(parentText, "parent0f");   // OLD (2044) stays as-is
```

```js
// harness program edits
const PEAK_LIMIT = config.peakLimit ?? 1000, READ_LIMIT = 768 * 2 ** 20;
let maxReferenceRetained = config.R ?? 0;
const owner = {}, width = config.width ?? 1, height = config.height ?? 1, pageBytes = config.B ?? 4, /* … */;
let witnessPeakLimit = config.witnessPeakLimit ?? 160, groupPool = 0;
// replace fixed pool init:
backdropCandidates.add(1);
if (!config.algebra) {
  backdropPool = config.pool; backdropReferenceLimit = 100;
  ${f.state.includes("backdropActivePool")
    ? "backdropActivePool = config.pool ? config.pool - 2 * pageBytes : 0; // LIFECYCLE_DOUBLE, not algebra"
    : ""}
}
// methods
prepare() { ${f.setup} },
algebra() { return { S: backdropReferenceLimit, P: backdropPool,
  A: typeof backdropActivePool === "number" ? backdropActivePool : null }; },
```

**Legacy numeric evolutions (lifecycle double, A = 72)**

| Test | Before | After |
|---|---|---|
| Completed constructors | Active resident 180 | 172, then refund to 100 |
| Constructor faults (6 cells) | Strand resident 180 | 172 |
| Dispose-fault matrix | Strand resident 180 | 172 |
| One-short | `pressure(179)` | `pressure(171)` denied; add exact `pressure(172)` admitted |
| Stranded selector | hint 20, select 170, resident 300 | hint 28, select 174, resident 292 (comment: −2B less conservative than parent) |
| Retain non-credit | `pressure(349)` | `pressure(341)`; resident 292 |
| Abort/dispose witness | 350 / 300 | 342 / 292 |

Unchanged: the idle/active witness test (hint 100, select 210, terminal 220/160/250); it is GREEN pre-implementation and kills M2. Also unchanged: the zero pool and reserve exact/one-short tests.

`closeMatrix`: add a cell with held = 72 (≠ pool 80). Expected refund is `[72]`, resident 108. It is GREEN on parent0f and kills M1.

**New AP tests (valid algebra from extracted source)**

Config:

```js
const ALG = { algebra: true, B: 1000, width: 25, height: 10, R: 4120, resident: 10000,
  maxPeak: 80000, peakLimit: 200000, witnessPeakLimit: 60000 };
// independent: S=6120 Q=23096 P=29216 A=27216 2B=2000
```

| Test | Assertions | Pre-implementation outcome |
|---|---|---|
| AP-SETUP | PARENT and NEW after `prepare()`: resident 39216, reads 6000, S 6120, P 29216 | GREEN |
| AP-SETUP | NEW `A === 27216` | RED (`null`) |
| AP-ACTIVE | After `enter()`, resident 10000 (both). Construct: NEW resident 37216 (CAPABILITY_RED message reports 39216) | RED |
| AP-ACTIVE | Close: resident 10000; second close and terminal: 10000 | GREEN (passes via P on parent0f) |
| AP-CAP | `pressure(37216)` | PARENT throws LIMIT with calls `[]` (premise, GREEN); NEW admitted at resident == cap is RED pre-impl |
| AP-CAP | `pressure(37215)` | NEW denied, calls `[]`, resident 10000 |
| AP-STRAND | Each constructor/dispose fault, close ×2 | NEW resident 37216 throughout, never 10000 |
| AP-SEL | Idle select 80392 (both); active NEW 80392 == PARENT active 80392 | — |
| AP-SEL | Stranded NEW 66784 vs PARENT 65784 | Documented evolution |
| AP-SEL | Retain 20392 OK; `pressure(57607)` then retain denied, `held()` 0 | — |
| AP-STATIC | See below | — |

AP-STATIC checks:
- `NEW.parts.filter((_, i) => i !== 2 && i !== 3)` deepEqual the same filter on PARENT. This pins the validation, both limit literals, and the ready = true position.
- `closeInit`, `entry` and `P6` identical to PARENT.
- `NEW.setupParts` equals `PARENT.setupParts` plus exactly the inserted A statement.
- Text diff NEW vs PARENT, after removing the allowed lines, is empty.
- page-support SHA is `6d6ff3…`.
- HB4 AST check on core `read`.

Missing anchors, cardinality errors, or VM ReferenceError/TypeError are **SETUP_ERROR, not RED**.

### 5b. `tests/browser/bridge-backdrop-lease.test.mjs` (OLD 2044; evolve, do not delete)

- Add a lease field: `active: typeof backdropActivePool === "number" ? backdropActivePool : null` (this is safe on 2044).
- Define `A = p.P − 2 * pageBytes`. Identify the acquire as the first reserve after each `cand-before` (with held 0 and `win` true). Identify a refund as the release immediately after a `close-enter` with held > 0 && ready, with `bytes === close.held`.
- **T3b:** per-op delta becomes `b.i < bEnd ? (insideLease ? p.P − A : p.P) : 0`. Acquire and refund bytes equal A; counts unchanged.
- **T2:** becomes "active debt is A".
  - Parent-cap `t.resident + t.bytes − 1` must be admitted at that op (classify the tail).
  - Own exact one-short `t.resident − 2B + t.bytes − 1` must be denied with the identical shape, resident shifted by −2B.
  - The setup-deny half is unchanged.
- **T5 / T6:** replace `held === p.P` with `held === A`, and select lease ops by position instead of size. Fault, precedence and dispose-order assertions are unchanged.

### 5c. New `tests/browser/bridge-backdrop-active-peak.test.mjs`

This file is a copy of 5b's harness with three changes:

1. Variants are `bare`, `parent`, `product`, and the fixture is the parent0f text.
2. The controls premise asserts the JSON is still 2044-pinned (historical). The current-harness `parent` controls must then be GREEN for all six cases, with the exact candidates `[633,634]` for case a and two witness groups for case b.
3. Extra patches, with anchors identical in 0f and product:

```js
["if (backdropObservation || backdropSupport || !backdropPool || backdropHeld || !backdropWindow)\n                reject();",
 "$&\n              __blTag = { k: \"backdrop-acquire\" };"],          // write as replacement text
["        if (held && ready) release(held);",
 `        __blTag = { k: "backdrop-refund" };
        try { if (held && ready) release(held); } finally { __blTag = undefined; }`],
// reserve patch: const __t = __blTag; if (__t?.k === "backdrop-acquire") __blTag = undefined; log tag: __t?.k
// release patch: add tag: __blTag?.k
```

Tests:

**N1 (T3 active 2B).** Case a:
- Setup events (`p-nominal`, `planner-workspace`, `sparse-pool`, `witness-*`, all pre-run1 ledger ops) are identical.
- Non-lease ops are identical in type, bytes, tag, reads, obs and sup.
- Parent resident − product resident is 2B inside each tagged lease and 0 otherwise.
- Product acquire bytes equal `19·pB + 4096 + (refLimit − 2·pB)`; parent acquire bytes equal P.
- Two acquires and two refunds; each refund equals `close-enter.held`.
- `sameOutputs` holds.

**N2 (target), per candidate ordinal k ∈ {0, 1}.** Let r be the parent `cand-before` resident; idle parity makes it equal in product.

- Cap levels, applied with `candDeny` (Math.min only, never restored):
  - `hi = r + P − 1`
  - `lo = r + A`
  - `lo − 1`
- Parent at every cap (premise): exactly one denial, tag `backdrop-acquire`, bytes P, no new `support-create`, no `read-native` afterwards.
- Product at `hi` and `lo`:
  - Acquire ok, bytes A, resident r + A.
  - Real `support-create`, `support-return` and `constructors-returned` for that paintId. This means the actual reference raster and readback, the validation, and the ABO before/U/C reads all passed natively.
- Product at `lo − 1`: denied before any helper is created.
- Tail classification after admission:
  - Either full success with `sameOutputs` against the product normal control.
  - Or LIMIT, with the first denial a later non-acquire op, `issued` false, every reserve `maxPeak ≤ cap`, logged as `ACTIVE_PEAK_TAIL_UNFINISHABLE_AT_FIXED_CAP {stage, tag, bytes, resident, cap}`.
- Retained-snapshot numbers, zeroed canvas dimensions, and receipt revocation are each logged as separate evidence, never as one claim.

**N3.** T2 evolved as in 5b, against parent.

**N4.** T5 and T6 evolved (strand: one tagged acquire, zero refund tags, dispose-order parity with parent).

**N5.** Case b witness: `W(product)` deepEqual `W(parent)` at normal and headroom-bound caps.

**N6.** P0 and setup-deny: full event parity.

## 6. Exact ordered gate

1. Root creates the parent0f fixture and verifies SHA `0f24739…`. HEAD 88bbb91 product is unchanged and baseline 3608 passes.
2. Root applies the 5a, 5b and 5c pretest patches, then records SHA-256 of every pretest file and fixture in a manifest.
3. Root runs everything on unmodified 88bbb91 and confirms the expected classification:
   - SETUP / PREMISE / ANCHOR = 0.
   - GREEN: OLD and PARENT premises, legacy guards, M1 matrix cell, idle/active witness parity, N1 setup parity, N2 parent denials, P0.
   - RED (numeric, not merely a missing predicate):
     - AP-SETUP A `null`.
     - AP-ACTIVE 39216 vs 37216.
     - AP-CAP admission.
     - Legacy 172/171/341/292.
     - N1 delta 0 vs 2B.
     - N2 product acquire bytes P/denied.
     - Evolved T2/T3b/T5/T6.
     - Predicates P7/P9/P10/P11, reported separately as PREDICATE_ABSENT.
4. Official review of the RED report, then commit the pretests (frozen).
5. Sol implements the §3 patch only.
6. GREEN gate:
   - All Node source-body and static checks, all native tests (six controls, N1–N6, OLD 2044 suite).
   - Server 3608, type, lint, format, three-mode builds.
   - Pretest hashes unchanged.
7. Official final static scope review. Remote CI stays deferred; no merge or deploy.

## Limitations

- The analysis covers logical working buffers only: no heap, RSS, GC or engine-internal claim.
- A reduces the active lease by exactly 2B. It does not reduce `stats.peakBytes`, because setup still reserves P.
- Admission at a lowered cap is a local fact. After-read, finish, marker, sparse or witness tails may still be refused, and N2 classifies that outcome rather than hiding it.
- No actual PDF, private resource diagnostic, or real-document success can be inferred from this phase.
- HB4 (`read` body) and the native outcomes are unverified until the root runs them.
