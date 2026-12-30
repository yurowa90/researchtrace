I used no tools, edits, subagents or recursive calls, as you asked. That also means I did not write the plan file or call ExitPlanMode. This review covers only the public source and synthetic records you supplied.

```json
{
  "verdict": "GO_PRETEST_COMMIT",
  "scope": "Covers committing these pretests as genuine pre-implementation RED, plus later local implementation against them. It is not a final product review, real25 acceptance, release, merge or deploy approval. The final exact-source Opus review and CI remain required.",
  "item_dispositions": {
    "B1": {
      "status": "CLOSED",
      "basis": [
        "assertRetainedPremises (native file) runs on parent and product in N1, before the first A assertion. The recorded N1 failure ('active lease must be A=P-2B') comes after it, so the premise held on both versions.",
        "It checks each candidate exactly once at 'constructors-returned'. That event fires after the four-array validation, after ready=true and after both constructors have returned. It does not use 'support-return'.",
        "R is derived as refLimit − 2B, which equals maxReferenceRetained. Q is 19B+4096 and B comes from p-charge-before.pageBytes.",
        "Chief values check out arithmetically: 19·3150000+4096 = 59854096 = Q; Q+R = 59864896 = A; 6896 and 3104 are both ≤ 10800.",
        "Support retained values 6896 = 192+8·838 and 3104 = 192+8·364 fit the receipt+store form."
      ],
      "note": "Given observation===Q, the check sum≤A is equivalent to support≤R. That redundancy is harmless. ABO finish-time retained (2B+4096+16Σ ≤ Q) is not asserted natively, but the HB4 page-support SHA pin source-locks it. Treat it as a coverage limit, not a blocker."
    },
    "C1": {
      "status": "CLOSED",
      "basis": [
        "Native run: 61 tests = 18 PASS + 6 AGGREGATE + 37 GENUINE_NUMERIC_RED.",
        "Native footer reconciles: 20 passes = 18 PASS + 2 passing aggregates (the two control groups); 41 failures = 37 RED + 4 failing aggregates (N2, N4, T5, T6).",
        "Native per-file split: active-peak 25 tests (14 RED), lease 36 tests (23 RED). The T5 cell count is 11 + 6 = 17.",
        "Each RED fails after its PREMISE asserts, on a P-vs-A amount or resident check. These are genuine numeric RED, not SETUP or PREMISE failures.",
        "Node: 188 = 17 oracle + 89 history + 82 CURRENT_AP. 11 failures = 9 numeric + 1 predicate (P7, P9, P10, P11, P12) + 1 declaration (A null). The whole server run shows 3696 PASS + the same 11 failures, and exit code 1 is expected."
      ],
      "note": "'T1 RED' passes before implementation because parent0f already implements the inactive lease. Count it as a regression guard, not RED evidence. N7 is correctly marked as a duplicate of N2 candidate0/short."
    },
    "C2": {
      "status": "CLOSED",
      "basis": "Renamed to N7. The test comment and the classification row both mark it as duplicating N2 candidate0/short."
    },
    "C3": {
      "status": "CLOSED",
      "basis": "pageBytesOf reads the single p-charge-before event, and activeAmount = P − 2B.",
      "residual": "N1's 'gap === 2·pageBytesOf' PREMISE is now tautological. B is independently corroborated only by B1's observationRetained === 19B+4096 check, which uses the ABO's own capture dimensions. Do not cite the gap assertion as evidence on its own."
    },
    "C4": {
      "status": "CLOSED",
      "basis": [
        "Both VM programs now start with 'use strict'. typeof-guarded reads of A stay legal under strict mode.",
        "Post-implementation, A is injected through the f.state /^backdrop/ declarations, so strict mode cannot hide a missing declaration as an implicit global.",
        "P12 requires a standalone VariableStatement in the closeBackdrop owner block.",
        "The accepted source forms for P10, P11 and the inverse regexes are documented. Each inverse regex has unique cardinality. The P assignment anchor is not a substring of the A assignment."
      ]
    },
    "C5": {
      "status": "CLOSED",
      "basis": "The wrapper asserts loaded === product:${WORKING_SHA} for every product run. The Vite pre-transform hashes the raw .ts text before esbuild runs. Using namespace plus bytes, rather than requiring SHA inequality, is correct while the working tree equals parent0f.",
      "residual": "The lease file still only logs product identity. This is non-blocking because both suites share the same harness overlay."
    },
    "C6": {
      "status": "CLOSED",
      "basis": [
        "The oracle extracts the actual classifyTail body via the AST, from exactly one match.",
        "All 15 mutations reach a real assertion. None depends on an unbound context name: successful and sameOutputs are only reachable when failure is null, which no mutation causes.",
        "The positive control and the local row-copy test are labelled correctly."
      ],
      "recommendation_nonblocking": "assert.throws has no message matcher. Matching each mutation's RED text would stop an unrelated throw from satisfying the test."
    },
    "C7": {
      "status": "ACCEPTED_AS_LIMIT",
      "basis": "Exact-cap N2 and N3 prove only local admission and real constructor completion. Refund and strand lifecycle under a resource failure rests on the lease-file T5 'resource' own-one-short cells, which are currently genuine RED ('relative one-short cap semantics') and must pass after implementation."
    },
    "C8": {
      "status": "ACCEPTED",
      "basis": "The provenance script is a non-.test file with superseded SHA pins. It is absent from the 188 and 3707 counts and excluded as evidence."
    }
  },
  "new_blockers": [],
  "post_implementation_expectations": [
    "All 37 native RED and all 11 Node failures turn PASS. None of the current 18 native PASS or 177 Node PASS regresses.",
    "In particular, 'AP GUARD two witness selectors' must stay PASS. This confirms P9 is implemented as resident + (window ? P − held : 0).",
    "'AP STATIC inverse' must pass with exactly the approved six edits. P12 must pass with a standalone let declaration.",
    "B1 premises still hold on the product, and the support/observation retained values are unchanged from parent.",
    "N1 and T3b show a 2B active gap, a 0 idle gap (or P versus raw2044) and peak ≤ parent. N5, N6, P0, T1 and T4 stay at parity.",
    "N2 'hi' and 'exact' runs that fail on the tail are classified through classifyTail, and none is counted as whole-page success."
  ],
  "remaining_gates": [
    "Local implementation is limited to the approved A scalar contract. The page-support SHA stays pinned.",
    "Full outside-sandbox rerun of both browser suites, Node scoped and whole server, typecheck, lint and format, with a per-ID classification against the new product SHA.",
    "Final exact-source Opus review.",
    "Remote CI, held by the user.",
    "No merge or deploy before the final Opus review and CI. No heap, RSS, GC, real25 or whole-page-at-low-cap claims."
  ]
}
```
