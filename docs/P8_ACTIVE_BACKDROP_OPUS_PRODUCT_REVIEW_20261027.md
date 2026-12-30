# 활성 helper 예약 후보 공식 Opus 정적 검토

2026-10-27. 공개 코드·가상 사례만 제공했다. 아래 PASS_STATIC_PRODUCT는 제품 source31ad의 여섯 변경에 한정되며 실제 원문·성적·출결·세특 정확성, 전체 P8, 최종 CI·병합·배포 승인이 아니다.

요청·실제 modelUsage는 claude-opus-5-5, medium, 공식CLI2.1.310, is_error=false, exit0, 1turn이다. 같은 전용 디렉터리의 인증·사용량 화면에서 Claude Max와 추가 크레딧 OFF를 확인했으나, 이를 비대화형 응답 자체의 과금 증명으로 혼동하지 않는다. [검토 메타데이터](P8_ACTIVE_BACKDROP_OPUS_PRODUCT_METADATA_20261027.json)를 참고한다.

검토 후 현재 HEAD에서 서버3716/3716·타입·lint·전체포맷 exit0을 총괄이 확인했다. 새 정적 검사 출력은 반환된 모델 답에 소급 포함된 근거가 아니다. 검토자가 제시한 미제공 자료와 비차단 한계는 원문 그대로 보존한다. 실제 자료와 비공개 진단은 입력에 없었다.

## 공식 반환문

No tools, edits, plan-file writes, subagents or ExitPlanMode were used, as you instructed; this overrides the plan-mode workflow for this turn. The review covers only the supplied public source and synthetic evidence.

```json
{
  "verdict": "PASS_STATIC_PRODUCT",
  "scope": "Static review of exact product 31ad767b… against frozen parent 0f24739a…, plus the supplied helper excerpts and corrected tests. This is not real-record verification, all-P8 completion, or CI/merge/deploy approval.",
  "edit_audit": {
    "E1_declaration (bridge ~L485)": "Adds `let backdropActivePool = 0;` as a standalone statement in the closeBackdrop owner block. It is per-observePage closure state, so nothing stale carries across pages.",
    "E2_setup (~L2035)": "Computes A = 19B+4096+R right after P = 21B+R+4096. Setup still does reserve(P) and the 6B·n read precharge in their original order, so setup is unchanged and P−A = 2B exactly.",
    "E3_E4_acquire (~L975-976)": "The candidate now does reserve(A) and then held = A. The guard, the readiness transition, the support/ABO limits (S = 2B+R and Q = 19B+4096), the four-array validation and the constructor order are all unchanged. A failed reserve throws before held is set, so there is no strand and no refund, which matches the parent.",
    "E5_selector (~L524)": "The selector becomes resident + (window ? P − held : 0). Idle (held=0) gives resident+P, the same as the parent. Active gives (idle+A)+2B = idle+P, also the same as the parent. After a failed close (held detached to 0, A debt kept) it gives idle+A+P, a deliberate conservative overcount of 2B relative to the parent. P−held never goes negative because held ∈ {0, A} and A < P.",
    "E6_terminal (~L2389)": "Resets A = 0 after P = 0. Both resets follow the closeBackdrop call, and no selector or reserve consumer runs between them."
  },
  "accounting_soundness": [
    "A covers the helper's maximum simultaneous retained envelope. During support construction, before any ABO exists, the support's private peak is capped by its own guard (page-support L912) at S = 2B+R, and S ≤ A.",
    "Before validation, support retained can be at most S ≤ A. ABO is constructed only after validation passes, at which point support retained ≤ R (receipt 192 + 8·Σ ≤ 4096 + 8·Σ).",
    "ABO retained is Q while pending. After finish it is 2B+4096+16·Σchanges ≤ 14B+4096 < Q.",
    "The coexisting sum is therefore R+Q = A. The parent's extra 2B was support transient memory (raster plus full-tile read chunk), which never coexists with ABO.",
    "Native replay temporaries E, after-read tiles and visitActualBackdropChanges charges go to the shared ledger separately, through reserve, exactly as in the parent. They are guarded at the unchanged cap and are never covered by A.",
    "closeBackdrop is untouched. A refund equals held = A, never P. Unready or failed-dispose leases strand A. Repeated close sees held = 0. First-error precedence and dispose order are preserved.",
    "No cap, limit or validation changed. maxPeak, the helper peakBytes values, backdropReferenceLimit and the read precharge are all byte-identical. The inverse-byte oracle confirms the only differences are the six edits."
  ],
  "blockers": [],
  "test_oracle_review": {
    "correction_1_inverse_bytes": "Sound and stronger than the raw-scanner oracle. Every replaceOne asserts cardinality 1. P12 independently rejects a relocated declaration, which byte-inverse alone would accept. The nine negatives reach the intended CONTRACT_RED message prefixes. One limit: `AP STATIC: only the approved…` calls assertInverseBytes alone, which passes trivially on unchanged parent text. The separate AP PREDICATES and DECLARATION tests close that gap, so it is non-blocking.",
    "correction_2_N2_split": "Sound. The parent trace pins four sequential E reserve/release pairs at target+P inside the acquire→ready prefix. The product poolExact (r+A) and replayShort (r+A+E−1) runs require the first post-A ledger op to be a refusal of exactly E, with held = A, ready/obs/sup false, no helper or read, no retry, no backdrop refund, a single close that strands A, and a cap that is never restored. replayExact (r+A+E) requires real support creation and constructor completion, then classifyTail. The recipe's E formula (256 + depth·8 + 9·192) is SHA-pinned. E is correctly treated as fixture-specific and kept out of A.",
    "counts_not_relied_on": "This verdict rests on the source algebra above. The 3716/65/6 PASS counts corroborate it but are not the basis."
  },
  "nonblocking_limits": [
    "In N1, `gap === 2·pageBytesOf` is tautological, because activeAmount is defined as P−2B. B is independently corroborated only by B1's observationRetained === 19B+4096 check.",
    "B1 checks support ≤ R and ABO = Q at constructors-returned. ABO post-finish retained and the support's transient peak ≤ S are not observed natively; they rely on the HB4 page-support SHA pin.",
    "A exact or hi admission is local admission only. A fixed cap may still refuse a later E, after-read, tail or later-candidate step, and none of those count as whole-page success.",
    "After a failed close, the selector overcounts by 2B relative to the parent. This is conservative: it reduces witness headroom and never grants credit.",
    "Accounting is logical ledger only. Nothing here measures RSS, heap or GC.",
    "classifyTail oracle mutations use assert.throws without a message matcher."
  ],
  "missing_evidence": [
    "page-support.ts L266-752 (replayCapturedPaint, copyTransform). This would confirm the only shared-ledger charges inside the helper constructors are tracker replay temporaries. It does not affect product soundness, because any such charge still goes through the unchanged reserve guard.",
    "glyph-ink-observer nativeTransformLifetime wiring, to confirm the pass-1 tracker's retainBytes/releaseBytes are bridge reserve/release.",
    "internal-resource-error producer message semantics, to confirm the LIMIT mapping for the failed-replay first error. This behavior is unchanged from the parent.",
    "Raw per-ID logs for the corrected full61 run and the 65 outside-sandbox runs. Only summaries were supplied.",
    "Fresh typecheck/lint/global-format output against product 31ad specifically. The prior run was same-product per your summary."
  ],
  "remaining_gates": [
    "Remaining browser E2E suites beyond active29 and lease36.",
    "Remote CI, currently held by the user. No push, merge or deploy.",
    "Original-source/field reconciliation, an excluded and incomplete downstream gate.",
    "Real-record verification and all-P8 completion."
  ]
}
```
