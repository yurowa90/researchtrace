# Verdict: **PASS_STATIC_SCOPE**

This is a static review of the 57 added lines, checked against the adopted contract and the full affected functions (`observeSupport`, `observePageSupportCore`, `read`, `close`, `reserve`, `recordLeaf`). It is not P8 approval. I verified no runtime results.

## Blocking findings
None.

## Contract checks I derived independently

**Eligibility** (`page-support.ts:1227-1232`)
- The new condition is `!clippedOnly && bounded-replay && tiles !== full && (readbackRows === undefined || ≥2)`.
- The one-leaf condition comes from the enclosing `end - start === 1`.
- A single-paint observation calls `walk(0,1,full)`, so it fails `tiles !== full` and falls through to the original loop.
- `readbackRows === 1`, reference mode and the adaptive strategy also fall through to the original loop.

**P11 and read bytes are unchanged**
- The new branch is attached as an `else if` after the P11 `thenStatement`. The P11 span ends at its closing brace, so its bytes do not move.
- The new condition starts with `!clippedOnly &&`, so the AST filter's `startsWith("clippedOnly &&")` still finds exactly one span.
- The `read` helper is untouched.

**Charge ordering**
- **T0:** `visit(4)` runs before `tiles.length`, `k` and `q`.
- **T1:** `visit(16)` runs after the `r<k && i+r<n` range check and before any field of `next` is read.
- **T2:** `visit(24)` runs only when `r≥2`, before `room` and before `groupedTile` is built.
- **T3:**
  - It runs as `lastGrouped && visit.read`, after the loop.
  - It sits outside the 64B `finally` and inside the canvas `try/finally` (line 1289).
  - Visits-only runs have no `visit.read`, so T3 is skipped there. Runs with accounting off make `visit` and `close` no-ops, which matches the bridge distinction.
- A `visit` call cannot change `peak` or `resident`, so computing `room` after T2 is sound.

**Envelope arithmetic**
- Per-pixel resident growth during a read:
  - pass0: 4B chunk + 8B store = 12.
  - pass1: 4B chunk + at most 16B of stores. clearRect stores `[1]` and `[3]`; source-over at alpha 255 stores `[1]` and `[2]`. The total is at most 20.
- Therefore `64 + q·w·h ≤ peak − resident` keeps the historical peak unchanged.
- `room < 0` gives h=1. `room = 0` gives `max(1,0)` = 1. The product `q·width` (at most 20·16384) is a safe integer, and `width ≥ 1` holds for mask runs.

**Geometry and order**
- Since `h ≤ k ≤ readbackRows` (or `readbackRows` is undefined), a grouped read is exactly one chunk.
- The scan is row-major over the same x and width, so callback order and pixel indices match the per-row sequence.
- The callback has the same `recordLeaf(pass, start, …)` shape.
- When `h < r`, the cursor advances only by h, and the remaining rows are re-scanned with fresh T1 charges. This is consistent with P11, but the manifest must model it.

**Cleanup**
- `reserve(64)` happens before the `try` block, so a throw there cannot cause a double unreserve.
- A read, callback or store failure releases 64B, then the canvas, then the outer surfaces.
- No smaller-read retry exists.

## Non-blocking notes
1. **The grouped `reserve(64)` cannot throw LIMIT natively.**
   - `reserve` keeps `resident ≤ peakBytes`, so `peak ≤ peakBytes` always holds.
   - `h≥2` requires `peak − resident ≥ 64 + 2qw`.
   - So the reserve's failure arm is reachable only through addressed injection or mocking. The peak exact/−1 tests prove the whole-observer boundary, as their own comment states.
2. The P11 body is duplicated with only `q` changed. This is forced by the byte-invariant rule, but any future fix must be applied to both bodies.
3. The fault-address `assert.ok` runs at module load. A missing address therefore fails the whole file instead of one named test. This is acceptable but noisy.

## Remaining native/test gates
- Finish the remaining native runs: mixed-both-rb4 and tall-both-rb16 geometry/manifest, the 12 fault addresses (T0/T1/T2/READ_BYTES limit+ordinary/T3 × 2 passes), and the three peak exact/−1 cases. So far only sparse both/visits-only/off are reported PASS.
- Run the original P1 sparse/tall × accounting on/off oracles (pixels, readBytes, peak, retained, drawCalls). Targets are sparse 1032→516 and tall 5418→3436. tall-off and tall-visits are not in this file.
- Add fault addresses for visits-only and accounting-off, confirming the T3-absent ordering and the first error object.
- Run the mutation-detection checks: q swap per pass, 64→0, cap 32, peak vs current resident, the T3 guard without `visit.read`, and the T1/T2 placement.
- Run ineligible-path regressions: adaptive, `readbackRows=1`, full root, reference mode, and P11 clipped. Rerun both byte-invariant tests on the final tree.
- Cover the frozen-fixture families: clear/copy/AA/clip, cap and non-merge, and the row-mask parent-h1/leaf-coalesce split with the debt81512 assertion retained.
- Diff the full trace against the independent manifest, including the +56 visits-only increase and the −69 sparse leaf arithmetic.
- The user still holds remote CI, push, merge, deploy and operational writes, along with the whole-framework and P8 human/source review.
