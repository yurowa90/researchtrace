공식 Opus 반환문 보존. 실제 자료와 도구 없이 공개 코드·가상 결과만 대조했으며 최종 구현 PASS가 아니다.

# 판정: **GO_FOR_IMPLEMENTATION_WITH_FINAL_REVIEW**

요청에 따라 도구, 파일, 네트워크를 쓰지 않았고 모델도 다시 호출하지 않았습니다. 제공된 문서, JSON, 소스 발췌만 읽고 대조했습니다. 계획 파일도 작성하지 않았습니다.

**결론:** P1 차단은 없습니다. 지금의 선테스트 묶음이 구현을 잘못 통과시킬 경로는 찾지 못했습니다. 다만 구현이 계측 경계와 어긋나면 테스트가 RED로 막힙니다. 그 순간 구현 대신 하네스를 고치고 싶어지므로, 아래 P2 조건은 구현 착수 전에 고정해야 합니다.

## 확인한 정합성 (근거 있음)

- **L/C 정정:** C=160은 `64 + records.length*16`에서 records=6(save, restore, clip, reset, width, height)인 경우입니다(`page-support.ts:270-435`). 이는 단일 lease의 `closingVisits`와 맞습니다. L=1, C=160 정정은 소스 구조와 모순되지 않습니다. firstPrep amount 25 = 24 + L이고, lastTrailing 163 = (2+160) + L로 표와 일치합니다.
- **헤더 치환:** 변환기의 `[1,1,1,w,1,2+C]`는 소스 순서와 정확히 대응합니다. 순서는 `read()` 진입 `visit()` → 루프 `visit()` → `visit(rows)` → `visit(w*rows)` → `visit()` → `visit.read` 안의 `close()`입니다(`page-support.ts:1020-1060`). 그룹 치환 `[1,1,h,w*h,1,2+C]`는 h≤16 단일 chunk를 전제로 합니다. 이는 K=min(16, readbackRows)와 맞습니다.
- **reserve의 visit 여부:** 변환기는 frozen trace의 헤더가 정확히 6콜백이라고 검증합니다. 따라서 `reserve`는 visit를 발생시키지 않는다는 점이 trace로 확인됩니다. 임시 64B reserve는 표 밖의 visit를 만들지 않습니다.
- **V\* 회계:** 픽셀 콜백은 그룹 안에서도 행 순서대로 보존됩니다. 제거되는 것은 eligible read 헤더뿐이고, `totalVisits === base + delta` 자기검증이 있습니다. V\* 변환이 실제 회계를 빠뜨린 지점은 찾지 못했습니다.
- **peak:** room 조건은 `resident + 64 + 12wh ≤ peak`입니다. 따라서 그룹 실행은 그 시점의 high-water를 넘지 않고, P/P-1 및 peak 동일 단언과도 정합합니다.
- **G5:** `lease.context.save`를 변조하면 `equalDescriptor`가 실패합니다. `visit()`는 `active()`만 보고 descriptor는 `close()`에서만 봅니다. 그래서 ungrouped에서는 다음 행 read의 close가, grouped에서는 T3만이 다음 leaf의 raster 같은 native 작업 전에 막을 수 있습니다. 이 테스트는 T3 누락을 실제로 판별합니다. 처음 page context를 잘못 대상으로 잡았던 것을 단언 완화 없이 정정한 점도 타당합니다.
- **가짜 fault 여부:** outer P-1은 `triggerCount 0`과 `resourceErrorSame false`를 요구하고, 내부 오류를 주입 오류와 동일하다고 주장하지 않습니다. G4, R/R-1, P/P-1이 현재 ungrouped 코드에서 이미 PASS인 것은 불변식 검증으로 기록되어 있으며, 그룹 판별 근거로 과장되어 있지 않습니다.
- **계측 영향:** 모든 hook은 `?.` 호출입니다. 읽기와 WeakMap 기록만 하므로 제품 제어흐름을 바꾸지 않습니다.

## P2 조건 (구현 착수 전 고정)

**P2-1. T0/T3 위치는 계측 leaf 경계 안에 있어야 합니다.**
하네스는 leaf 귀속을 두 hook으로 정합니다.
- 시작: `raster()` 직후의 `__witnessLeafRole`
- 끝: `free(canvas)` finally 직후, `// Bounded inputs…` 주석 앞의 `__witnessLeafEnd`

변환기는 T0를 span 시작, 즉 raster 뒤에 둡니다. T2/T3 cutoff 테스트는 `point.leaf.index`를 읽습니다.

따라서 구현 위치를 다음처럼 고정해야 합니다.
- T0: `raster()` 뒤, `tiles.length`를 읽기 전
- T3: 타일 루프 뒤, `try { … } finally { free(canvas) }`의 try 안

T3를 `free(canvas)` 바깥에 두면 leaf가 null이 되어 RED가 됩니다. 이것은 가짜 통과가 아니라 구현 차단이지만, 하네스 수정 유혹이 생깁니다. 계약의 "trailing close는 finally 밖"은 그룹 reserve의 finally를 뜻하고 canvas finally를 뜻하지 않는다고 문서에 한 줄로 명시하십시오.

**P2-2. 하네스 앵커와 독립 모델 동결을 강제해야 합니다.**
구현은 하네스의 `once()` 앵커 6개를 바이트 단위로 유지해야 합니다.
- `const amount = count + leases.size;`
- `chunkBytes … reserve(chunkBytes);` 연속 2행
- `if (end - start === 1) {\n const canvas = raster(…)`
- 주석 앵커
- `observePageSupportCore` 호출
- policy 정규식

64B reserve를 `chunkBytes`와 `reserve(chunkBytes)` 사이에 끼워 넣으면 안 됩니다.

또 fixture JSON의 `leafPlanSHA256`과 `visitConverterSHA256`은 어떤 테스트도 런타임에 대조하지 않습니다. 계약 조건 2("provenance·해시 동결")는 지금 문서로만 보장됩니다. 최종 검토에서 다음 항목이 19dd88a와 동일하고 구현 diff가 `page-support.ts` 하나에만 있는지 게이트로 확인해야 합니다.
- 두 모듈의 SHA
- 하네스
- 테스트 4개
- gz frozen source

**P2-3. 기준 run의 K와 전략 provenance가 단언되지 않습니다.**
`captured-group-witness-frozen-reference.test.mjs`의 `before()`는 `planReference`와 `buildP11VisitManifest`에 K=16을 하드코딩합니다. 그런데 162 기준 run의 `alphaInput.strategy === "bounded-replay"`와 `alphaInput.rows === 16`은 단언하지 않습니다. native-scenes 테스트는 strategy를 단언합니다.

현재 소스상 162 > 128이고 H=64이므로 실제 값은 맞을 것입니다. 하지만 eligibility 전제를 독립 계획이 스스로 확인하지 않는 상태입니다. 구현 커밋과 분리된 테스트 보강 커밋으로 SETUP 단언 두 개를 추가하기를 권합니다. 이 보강은 제품 동작과 무관합니다.

## 기록만 할 사항 (차단 아님)

- T0·T1 개별 cutoff는 직접 테스트하지 않습니다. V\* exact가 총량을 덮고, T2/T3 ordinal이 앞선 T0/T1 개수를 간접 고정합니다.
- G4 start와 interior는 grouped 구현에서 같은 read 콜백에서 발화합니다. 이는 바이트 오프셋 불변 설계상 의도된 결과입니다. "내부 행을 독립적으로 구분 관측했다"고 주장하지 마십시오.
- peak fallback 뒤의 재검사(T1/T2 반복)는 계획기의 `i += h` 재시작 의미를 따릅니다. 구현도 그룹 뒤 같은 지점에서 run을 다시 계산해야 합니다. 이는 계약에 함의되어 있지만 diff 리뷰에서 확인할 항목입니다.
- 독립 계획의 room은 frozen 스냅샷의 `admission.peak`를 씁니다. candidate의 실시간 peak가 그 시점에 frozen과 같다는 전제는 별도로 단언되지 않습니다. 어긋나더라도 exact grouping과 peak 동일 단언에서 RED로 드러나므로 가짜 통과 경로는 아닙니다.
- read cap은 하네스 수준의 R/R-1만 다룹니다. 제품 내부 `alphaReadLimit` 경계에서는 그룹 read의 사전 `size` 검사가 ungrouped보다 일찍 거절할 수 있습니다. 둘 다 실패라는 점은 같고 fallback 금지 계약과도 일치합니다.
- Linux와 크로스플랫폼은 미검증으로 남깁니다. Mac 고정값은 보조 근거로만 씁니다.

## 정리

- 구현 범위는 계약 그대로입니다: private clipped bounded leaf, 64B 선reserve, `12*w*h`, T0/T1/T2 선청구, 마지막 그룹 h≥2 뒤 T3, 순수 finally unreserve, 일반 leaf/P1 권한 불변.
- P2-1의 위치 고정과 P2-2의 동결 게이트를 지키는 조건으로 구현을 시작해도 됩니다.
- P2-3은 별도 테스트 커밋으로 처리하십시오.
- 구현 후에는 같은 플랫폼에서 native 27개와 unit 21개 전체를 실행하고, 공식 최종 검토와 diff 리뷰를 거쳐야 PASS 판정이 가능합니다. 지금은 구현 PASS가 아닙니다.
