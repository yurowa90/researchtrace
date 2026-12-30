Per your instruction I used no tools, edits or subagents. I also did not write a plan file or call ExitPlanMode. This review is a reading of the pasted text only.

```json
{
  "verdict": "PASS_STATIC_SCOPE",
  "scope": "two-pass-pixel-bridge.ts backdrop P lifecycle diff (27+/7-) only, as pasted; product 181dd38 / bridge 0f24739a… vs frozen 2044b02a…",
  "blocker_count": 0,
  "blockers": [],
  "static_findings_confirmed": {
    "setup_unchanged": "Every setup decision before run1 computes against the old resident with P held: the 6*pageBytes*|C| precharge, backdropPool/referenceLimit, groupPool, the witness pool, plannerInputBytes, planner workspace (maxPeak-resident), the sparse `available`/oldSparsePool/sparsePool, and the text sideband. The window opens (backdropWindow=true; release(P)) only after the last setup reserve (marker footprint loop), immediately before run(1).",
  "success_path_equivalence": "Let R_o be baseline resident and R_n product resident. On any trajectory where the baseline has not failed, R_n = R_o - P when idle (window ∧ held=0) and R_n = R_o when held. Re-acquire checks P <= maxPeak - R_n = maxPeak - R_o + P, which holds whenever R_o <= maxPeak, so it cannot deny on a baseline-consistent path. In run1 the only branch inputs that depend on resident are reserve() outcomes and the two witness selectors. reserve can only gain headroom. Both selectors read selectionResident(), which equals R_o in both the idle and held states. Hence native call order, read()/charge() sequence and sizes, source/stable checks, outputs, and the post-run1 ledger (R_n = R_o - P = baseline after its nominal release) are unchanged. Only the stats.peakBytes high-water mark can drop.",
  "readiness": "backdropReady=true has exactly one site: the next statement after the ABO assignment, which follows the reset, a successful reserve, held=P, support construction and the validation loop. Any throw from support ctor, validation reject(), ABO ctor (including the :2117 LIMIT before allocation, or throw undefined) leaves ready=false. Close and acquire both reset it.",
  "close": "held and ready are snapshotted and zeroed before any external call. The try/finally body is byte-identical to the old one, so obs-then-sup error override and undefined propagation are unchanged. The refund statement follows a catch-less try/finally, so any dispose throw skips it. Every later close (in after(), post-run1, or the outer finally) sees held=0. The page-support dispose `if(!live) return` idempotence therefore cannot launder a failed first dispose into a refund.",
  "acquire_ordering": "The guard runs before reserve. reserve throws before mutating, and held is set only after reserve returns. A denied acquire therefore leaves held=0 and ready=false, and no helper is constructed.",
  "shadow_scope": "selectionResident() is read only by finishExtraHint (pass-1 preamble, which precedes any before() because before() requires background) and selectPeakLimit (render continuation after the last paint). Both are natural idle points. retainBytes and every other admission use the real reserve(), which never sees shadow credit. No other run1 code derives a limit from maxPeak-resident: nativeTransformLifetime.bytes uses maxPeak only, and helper/group/ABO/support limits are fixed numbers.",
  "budgets": "READ_LIMIT/LOCAL_READ_LIMIT/PEAK_LIMIT/maxPeak, the per-candidate support/ABO limits (pageBytes*2 reads, refLimit peak, pageBytes*4 reads, 19*pageBytes+4096 peak), visit ceilings, and the image/sparse/witness pools are textually unchanged. P never enters the shared regionBudget, so a strand is confined to the per-call `resident` ledger."
  },
  "counterexamples_examined_not_blocking": [
    {
      "id": "CE1 shadow re-imposes LIMIT on product-only admitted paths",
      "site": "two-pass-pixel-bridge.ts selectPeakLimit (`available = maxPeak - selectionResident()`)",
      "synthetic": "Lowered cap, mode-2 page with a candidate. The product admits persistent pass-1 reserves inside the returned-P headroom that the baseline denied (for example the per-paint `128+signature+args` metadata, retainMarker). At witness finish, selectionResident() = R_n + P > maxPeak, so available<0 and resourceError is thrown.",
      "classification": "Not a safety or regression defect. The baseline already failed with LIMIT earlier on the same input, and the product also fails with LIMIT (resource-born, so it surfaces as Error(LIMIT)). The cost is that the shadow caps T1-style capability on witness pages. finishExtraHint itself clamps via Math.max(0,…)."
    },
    {
      "id": "CE2 re-acquire after a failed close whose refs were cleared",
      "site": "candidate guard plus closeBackdrop",
      "synthetic": "The obs dispose throws (obs is set undefined in finally) and the sup dispose succeeds. That leaves refs clear and held=0. If another candidate before() ran, the guard would pass and P would be debited twice.",
      "classification": "Unreachable on the public call graph per RP-H: the after() throw is latched and hooksAlive gates every later before. Even if it were reached, the error is a conservative overcount, never a credit. Optional hardening (a sticky `backdropStranded` reject) is not required."
    },
    {
      "id": "CE3 validation reject between constructors",
      "synthetic": "Support returns but the expected/actual alpha mismatch triggers reject() with held=P and ready=false. Close disposes support normally and gives no refund.",
      "classification": "Conservative strand on a failing page. It is reachable natively only with a forged or mismatched receipt, so it is covered only by the VM and the P8 single-site pin."
    },
    {
      "id": "CE4 abort after ready",
      "synthetic": "The signal aborts between before() and after(). after() check() rejects before its closeBackdrop, and the outer finally close refunds once after both disposals succeed.",
      "classification": "Correct. The refund lands on a failing page, and detach prevents a second refund."
    }
  ],
  "nonblocking_notes": [
    "The `// prettier-ignore` on the guard couples product formatting to the source-body predicate P6, and the line exceeds the usual width. Lint/format reportedly pass. Prefer making P6 whitespace/AST-structural so formatting is not pinned.",
    "The post-run1 `closeBackdrop()` is a no-op on success (held=0, refs cleared in after()). window/pool are reset after it, so if it threw they would stay set, but only on an already-failing page, and nothing reads them afterwards.",
    "The stranded-lease selector overcount (R_o + P) is documented and conservative. It applies only after a failed constructor or dispose.",
    "stats.peakBytes can decrease on candidate pages. The absence of decision consumers rests on the RP-P static grep only (no dynamic or external consumer proof). The P0 exact-peak test is unaffected because P0 has no candidates.",
    "The ABO and support dispose bodies cannot throw naturally after a normal constructor return (scratches are empty and support dispose is logical-only). Every refund-skipping dispose path in T5/T6 is therefore injected, not natural."
  ],
  "proof_boundaries": [
    "Static reading of the pasted text only. I did not verify that the pasted file hashes to 0f24739a… or that the product commit is 181dd38, and I ran no tests. All pass counts (server 3608/3608, browser 36/36, typecheck/lint/format, T1 tailFits=true, T5 17 cells, T6 4 paths, AST P1–P9) are the chief's or root's reported results, not mine.",
    "The AST source-body VM executes extracted product statements against constructor doubles. It is not native construction or cleanup proof.",
    "T6 runs real helper paths with injected throws and harness-observed stuck canvas dimensions. It is not a natural leak, heap, RSS or GC proof.",
    "T1 is a single fixture (C, N634 after C633) at a single harness-lowered cap in the instrumented build. It does not generalise capability to other pages, caps, or witness pages (see CE1).",
    "The active (held>0) selector branch is exercised only by numeric VM fixtures. Natural selectors are idle (T4).",
    "RP-S1/S2/H/P are static pins from the line excerpts provided. Unexcerpted page-support or glyph code is assumed to match those pins.",
    "Logical working-buffer ledger only. No engine memory claim."
  ],
  "remaining_gates": [
    "Adjacent browser6, mode builds and the actual local read: still being checked independently. They are not claimed as passed here.",
    "Remote CI: explicitly deferred by the user. There has been no push, merge or deploy.",
    "Actual25 original-field reconciliation: incomplete. No actual data was in this input, and this review makes no claim about it.",
    "Binding of the reviewed text to commit 181dd38 / bridge SHA 0f24739a… via root's hash check.",
    "This verdict is limited to the static code scope of the backdrop P lifecycle diff. It is not whole-P8, release, merge, or deployment approval."
  ]
}
```
