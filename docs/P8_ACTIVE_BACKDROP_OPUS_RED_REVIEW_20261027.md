No tools, edits or subagents were used, per your instruction. Because of that, I did not write a plan file or call ExitPlanMode. This review covers only the public source and synthetic material you supplied.

```json
{
  "verdict": "CHANGES_REQUIRED",
  "scope": "Pretest suite review only. No grant for product implementation, real25, release, merge or deploy. Remote CI is deferred by the user.",
  "blockers": [
    {
      "id": "B1",
      "site": "tests/browser/bridge-backdrop-active-peak.test.mjs, test 'N2 RED', the console.log 'ACTIVE_PEAK_NATIVE_EVIDENCE' block; also N1",
      "issue": "The native premise behind A=R+Q is logged but never asserted. That premise is: after validation, support retained ≤ R, observation retained = Q, and the sum ≤ A. The harness already emits supportRetained and observationRetained at 'constructors-returned', which fires after validation and after ready=true. The suite prints these values and never checks them. The independent strategy doc lists this as native bundle 2, and nothing else in the suite covers it natively.",
      "counterexample": "Suppose page-support retained accounting drifts and exceeds 4096+8Σ, or ABO requiredPeak changes. The HB4 pin catches only the read() shape, not the retained totals. N1, N2 and N3 would still go GREEN with a ledger A smaller than the real live helper set. That would be a false GREEN for the physical soundness claim.",
      "required_fix": "In N1, for every candidate in both the parent and product runs, read the constructors-returned row and assert: supportRetained ≤ refLimit − 2·pageBytes; observationRetained === 19·pageBytes + 4096; supportRetained + observationRetained ≤ A. Take pageBytes from the 'p-charge-before' event, not from dims. Label these PREMISE (GREEN in both versions). Do not assert R at 'support-return', which fires before validation; there only ≤ S holds, and you may assert that separately."
    }
  ],
  "conditions_chief_must_discharge": [
    "C1: Rerun both browser suites in full, plus Node, after the N5 correction and the N4 retitle. Publish a per-test-id classification (PASS / genuine numeric RED / aggregate / predicate-absent / declaration-absent / PREMISE / SETUP). The 61/19/42 split is stale until this is done.",
    "C2: Two tests share the 'N4' prefix ('N4 RED: explicit parent native partial…' and 'N4 RED A bytes + control: OWN acquire one-short'). Rename the second (e.g. N7) so the manifest split is unambiguous. Note that it duplicates N2 candidate0/short (identical cap r+A−1). Keep it as the explicit own-boundary control, but do not count it as independent RED evidence.",
    "C3: activeAmount() in backdrop-browser-harness.mjs and the 'gap === 2·dims' premise in N1 compute B from viewport dims. The product uses ceil(w)·ceil(h)·4. Fixture a is only validated indirectly, through T3a's 6·pageBytes read premise in the other file. Derive B from 'p-charge-before'.pageBytes. Note that N1's 'A=Q+R' premise is tautological given activeAmount; either drop that claim or replace it with B1.",
    "C4: The Node source-body VM program is sloppy-mode. If backdropActivePool is assigned but not declared in the closeBackdrop lexical block, the assignment creates a VM global, and the 'AP STATIC inverse' check is location-independent. Fix: add \"use strict\" to the harness program, and add a predicate P12 requiring declarationTexts to include 'let backdropActivePool = 0;' as its own statement. Also document the accepted source forms that P10, P11 and the inverse regexes force: a separate let statement, and A assigned immediately after the P assignment and before reserve(backdropPool).",
    "C5: In the active-peak file, assert that the product run's loaded value is product:<sha(working tree bridge)> and not PARENT_SHA, as the controls test does for the parent. T3a only logs productIsBaseline.",
    "C6: The oracle file covers only 5 classifier mutations. Add rejection cases for: refund after deny, read-native after deny, held≠0, ready=true, win=false, bytes≠A, missing or late cand-before, a reserve between cand-before and the denial, and a later paintId ≤ target. Also note that the 'stable positions' test exercises a local leaseRows copy, not the harness binding.",
    "C7: The exact-cap N2 and N3 cases (cap = r+A, or the own exact read) leave zero headroom. After implementation, the first tail denial will be the target paint's own after-read, so the result goes through the weak non-acquire branch, which checks no refund or strand. Record that refund-after-resource-failure is covered only by lease-file T5 'resource' cells (raw2044 baseline, own one-short). Do not claim N2 'exact' as lifecycle evidence.",
    "C8: Commit tests/fixtures/record-extract/active-peak-oracle-counterexamples.mjs only as a provenance script. It is not a *.test file, and it pins superseded harness and native SHAs. Do not count it as executed suite evidence."
  ],
  "verified_in_review": [
    "Algebra: ALG gives S6120/P29216/A27216/2B2000. SMALL gives S4104/P8276/A8268. Idle, active and ended selector values (40784/80392, 60000/95000), the stranded values (11568→13568, 65784→66784) and the retain boundary 57608/57607 all follow from the extracted source with the proposed P9 = resident + (window ? P − held : 0).",
    "The 9 Node numeric RED are genuine: 2 two-acquisition tests, 2 exact admissions, constructor strand, dispose strand, stranded shadow, live-A retain, and the local tail. The predicate test (P7/P9/P10/P11) and the declaration test (A null) fail for separate reasons. All other AP tests pass against the unchanged 0f product, as expected.",
    "Native N1, N2(×6), N3, N4-own, T2, T3b, T5 and T6 fail pre-implementation on P-vs-A amounts after PASS premises. That is genuine numeric RED, not SETUP. N5 and N6 are parity GREEN, and the corrected N5 premise matches the parent selectionResident.",
    "The classifier body (later distinct paint, first reserve at its own cand-before, one attempt, bytes A, held0/ready false/window true, overcap, no helper/read/refund after deny, cap not restored, not issued) is sound for the acquire branch.",
    "Shadow mutation guard: if P9 is left unchanged, the Node 'two actual witness selectors' active phase fails (hint 42784 ≠ 40784). The natural native witness is idle-only and cannot detect this.",
    "Setup-P unchanged, a setup-reserve-A mutation, release(backdropPool), Q/limit changes and terminal zeroing are each caught by AP GUARD setup, N1 setup parity, the held72 matrix, or AP STATIC parts/inverse/P11."
  ],
  "coverage_limits": [
    "Logical ledger only. No heap, RSS or GC claim. Node uses AST-extracted source bodies over constructor doubles, not native authorization.",
    "The 89 historical tests constrain only the frozen texts (NEW=PARENT). They are not regression evidence for CURRENT. CURRENT safety comes from the AP CURRENT SAFETY and AP MATRIX tests.",
    "The active-window witness shadow is proven only numerically in Node. Native witness callbacks are naturally idle.",
    "Failure-state shadow parity is intentionally not asserted. A stranded selection is 2B less conservative than the parent but still overcounts actual debt. Real continuation after a sticky failure is not exercised (RP-H is outside the boundary).",
    "Exact or low fixed-cap runs prove local admission plus real constructor completion, not whole-page finish. Whole-page parity rests on the N1 normal-cap control.",
    "The harness page retains support receipt object identities after dispose (inert, revocation-checked). Stuck canvases are retained only in fault cases. Instrumentation getter calls (stats) are gated by bare-vs-instrumented parity.",
    "Not reviewed: the docs/P8_*_NATIVE_CONTROLS_*.json contents, PDF fixture bytes, chief run logs or hashes beyond what was quoted, and the page-support regions outside the supplied excerpts."
  ],
  "path_to_GO": "Fix B1 and discharge C1–C5. C6–C8 may land in the same pretest commit or be recorded as explicit limits. Then return the rerun classification for a GO_PRETEST_COMMIT re-check."
}
```
