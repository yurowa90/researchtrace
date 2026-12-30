# P8 재생 감소의 최소 계약과 선회귀 계획

2026-10-22, 설계 기준 HEAD `85be0c3`. 이번 산출물은 문서만이며 제품 변경, 새 선테스트, 브라우저 실행은 하지 않았다. 공개 가상 PDF의 기존 진단은 `P8_NATIVE_REPLAY_COST_PLAN.md`를 따른다. word 비교 보완 후에도 전체 mode2/수명 8개 중 3개가 witness 한도로 실패한다는 총괄 결과를 출발점으로 삼는다. 실제 자료·공식 검토·최종 CI의 완료를 뜻하지 않는다.

## 판단

다음 최소 후보는 `observePageSupport`의 **bounded cutoff**다. 이미 확인한 부모의 보수적 타일 집합 안에서 각 paint의 독립 full-page leaf를 읽되, 그 사이의 일부 부모 합성 재생만 생략한다. 숫자 CTM 캐시, 새 managed scratch API, 별도 예산 풀은 이번 후보에 포함하지 않는다. 이 대안은 원문·clip·paint·수명 계약을 유지하면서 실제 native replay 횟수를 줄일 수 있지만, 추가 readback 때문에 현재 한도 안에서 유리한지는 아직 입증되지 않았다.

## 현재 코드와 안전한 캐시의 한계

`native-transform-recipe.ts`의 `captureNativeTransform`(438행), `replayNativeTransform`(460행)은 private recipe의 tracker/node, source 수명, descriptor, 실제 native getter, target 등록·소유권 및 최종 exact CTM을 확인한다. 같은 node를 capture해도 token 객체는 달라질 수 있다. 반대로 서로 다른 tracker의 null node나 서로 다른 실행 이력은 같은 숫자 CTM만으로 동등한 권한이 되지 않는다.

재사용 키를 만든다면 최소한 tracker 정체성·수명, node 정체성, target 정체성·상태 세대가 필요하다. target의 save stack에는 마지막 요청이 아니라 실제 저장 상태를 기록해야 한다. restore는 그 상태로 돌아가며 clip-time과 paint-time token은 별개다. resize(동일 크기 재설정 포함), reset, 실패, dispose에는 상태를 무효화해야 한다.

그러나 현재 `replayNativeTransform`의 source full check 자체가 native getter 경계를 실행한다. `page-support.ts`의 `copyTransform`(630행), `replayCapturedPaint`(639행), `replayAdditive`(784행) 주변에도 property setter, clip, paint, save/restore 실행 경계가 있다. 허용된 관측 forwarder/getter가 다른 context에 접근할 수 있는 경우, private node 캐시나 own method wrapper만으로 그 사이의 target 상태 보존을 증명할 수 없다. 같은 tuple을 사후에 읽는 것으로 native 이력·권한을 복원할 수도 없다.

모든 외부 실행 경계에서 unknown으로 돌리는 보수적 manager는 가능하다. 다만 지금 관측한 경로에서 보장되는 유효 hit 하한은 0이다. 진단의 normal 9,207 / covered 9,190회 동일 요청 tuple은 save/restore 및 mirror를 포함하므로 유효 hit 수가 아니다. 경계 없는 닫힌 내부 구간의 중복 요청은 별도로 증명할 수 있지만, 현재 큰 비용을 줄인다는 근거가 없다. 따라서 이 캐시를 다음 구현으로 승인할 근거가 부족하다. 기존에 거부하는 getter/descriptor 변조를 새로 지원 밖으로 선언해서 hit를 만들지 않는다.

향후 manager를 다시 제안한다면 최소 거부 회귀는 서로 다른 tracker의 동일 CTM/null node, 같은 숫자의 다른 node, A 저장→B 재생→restore A, 중첩 unknown stack, clip A/paint B, 같은 크기 resize, getter 중 target 변경/source dispose, descriptor 교체, 잘못된 owner·등록된 target, 한도 거부 전 native 0회다. 폐기된 token을 tuple fallback으로 살려서는 안 된다. 이번에는 이 API나 테스트를 만들지 않는다.

## 선택한 최소 변경 지점과 계약

제품 수정 후보는 `page-support.ts`의 `observePageSupport`(685행), 그 안의 기존 `walk`(866행)로 한정한다. `native-transform-recipe.ts`, mirror, witness replay, capture token 및 DTO에는 변경이 필요하지 않다.

현재 walk는 부모 full-page 합성→입력 타일 alpha 읽기→16×16 occupied 타일 생성→부모 bitmap 해제→두 자식 탐색 순서다. leaf는 별도 full-page canvas에 paint를 정확히 재생하고 전달된 타일만 읽는다. unclipped/clipped 두 pass를 유지한다.

최소 후보는 `walk(start,end,tiles)`의 기존 단일 leaf 분기 다음, parent 할당 전에 둔다. `1 < end-start <= K`이고 기존 `nonAdditivePrefix` 판정상 additive이며 bounded 비용 조건을 만족하면 `walk(i,i+1,tiles)`를 구간의 각 i에 실행한 뒤 반환한다. 이미 상위에서 받은 보수적 tiles(루트라면 full domain)를 그대로 공유하므로 기존 leaf 코드를 복제하지 않는다. 해당 구간의 중간 parent probe만 없어지고 leaf마다 독립 full-page 원점, native recipe, clip, paint 상태를 사용한다. 다른 paint의 pixel이나 합성 결과를 leaf 결과로 재사용하지 않는다. 빈 타일이면 기존처럼 종료한다.

- 처음에는 작은 고정 최대 paint 수 K 이하의 구간만 후보로 삼는다. K는 새 무제한 모드가 아니라 후속 가상 fixture 계측으로 정할 내부 상한이다. 이 진입점에서는 K=2도 해당 구간 parent probe 1회를 없앤다. 양성 회귀는 최소 4개 paint로 두 단계 탐색과 leaf 보존을 함께 확인한다.
- additive 판정의 source-over·filter·shadow 제한을 완화하지 않는다. clearRect/nonadditive 구간은 기존 탐색 그대로 둔다.
- 부모 타일은 각 leaf support의 상위 집합이다. 영역 밖을 추정 bbox로 버리거나 page domain을 줄이지 않는다. opacity/fullyCleared/clipped 및 정렬·receipt 정체성도 기존 leaf 기록을 그대로 사용한다.
- 부모 bitmap을 먼저 해제하고 leaf를 순차 처리한다. occupied 타일 장부는 마지막 leaf까지 살아 있어야 한다. 각 leaf bitmap/readback은 기존 finally에서 해제한다.
- 비용 판정 자체와 추가 순회·보관은 해당 기존 장부에 작업 전에 반영한다. 부족하면 아직 실행하지 않은 cutoff를 선택하지 않고 기존 adaptive 경로를 사용한다. 실행 후 예산 실패를 삼키고 일부 결과로 성공 처리하지 않는다.

## 비용식과 예상 절약의 경계

P는 전체 페이지 pixel 수, 구간 paint 수는 k, 부모가 확정한 타일 pixel 합은 A다. 한 pass의 cutoff leaf readback 상한은 `4*k*A` bytes이며 alpha 스캔은 `k*A` pixel이다. clipped/unclipped는 각각 계산해야 한다. 이는 전체 예산에서 이미 쓴 readBytes와 남은 작업을 고려해야 하는 상한이며, 마지막 한 번의 작은 readback만 보고 허용하면 안 된다.

기존 중간 probe 노드 집합을 I, 노드 v의 paint 수를 k_v, 그 노드가 읽는 pixel 합을 A_v, 기존 각 leaf 입력 pixel을 A_i라 하면:

- 줄어드는 native paint 재생 수: `Σ(v∈I) k_v` (선택한 additive 구간에 한함).
- readback 차이: `4 * (k*A - Σ_i A_i - Σ(v∈I) A_v)` bytes. 양수일 수 있으므로 절약으로 단정하지 않는다.
- 새 leaf 스캔은 k*A, 기존은 `Σ_i A_i + Σ_v A_v`. 실측되는 pixel 작업도 같은 식으로 비교한다. readBytes를 composition visits와 임의 환산하거나 기존 계수에서 빠뜨리지 않는다.
- 줄어드는 recipe 방문은 제거한 **실제** 호출의 비용 합이다. 현 replay의 rows=9일 때 비용식은 `(depth+3)*full + 3*depth + argumentVisits + pure + 38`이다. 실제 tracker의 full/pure를 써야 하며 tuple 일치 횟수에 상수를 곱하지 않는다.
- 추가 의사결정·leaf 순회 비용을 빼고 순절약을 보고한다. 없어지는 임시 parent bitmap/recipe 예약은 peak 개선 후보지만 영구 예산 환불이나 visits 환급이 아니다. 남는 parent tile 및 leaf bitmap/readback 동시 점유는 기존 peak 한도에 포함한다.

기존 진단에서 support 구간은 normal 5,441,048 / covered 5,449,096 visits였다. word 후 witness의 opacity 3P+comparison P 하한은 P=787,500에서 3,150,000이다. 기존 witness 잔여 1,683,186 / 1,647,191과 비교하면 필요한 추가 순절약은 **최소** 1,466,814 / 1,502,809 visits다. 이후 guard·omission·재생까지 통과하려면 더 필요하다. cutoff가 이 양을 확보한다는 수치는 아직 없다. 전부 reference로 바꾸면 leaf readback만 두 pass `8*k*P` bytes가 되므로 기존 512MiB read 한도를 넘길 수 있다. 무조건 reference 전환은 대안이 아니다.

## 총괄의 추가 가상 실험

문서 작성 중 총괄이 제품 파일을 바꾸지 않은 가상 실험용 Vite 변환(메모리상 동작 변경)으로 K=16을 실험했다. 아래 수치는 총괄 전달 결과이며 이 문서 담당자가 브라우저를 실행하거나 로그를 독립 재검증한 결과는 아니다. 기록 경로는 `work/p8-review/public-mode2-cutoff16-experiment-20261022.log`다.

| K=16 관측 | normal | covered |
| --- | ---: | ---: |
| support 종료 누적 visits | 4,114,650 | 4,120,464 |
| support drawCalls | 8,302 | 8,316 |
| pass1 직전 누적 visits | 4,580,823 | 4,613,206 |
| witness 한도 | 3,417,580 | 3,385,195 |
| witness 거부 직전 visits | 2,838,568 | 2,839,958 |
| 거부된 다음 요청 | 787,500 | 787,500 |

기존 support 종료와 비교한 감소는 normal 1,734,394 / covered 1,738,004 visits다. 실제 방문 감소 가능성의 근거지만 전체 mode2는 여전히 실패했다. readBytes·peak 및 엄밀한 additive 제한 등 실험 조건과 최종 후보 조건의 일치까지 확인한 결과는 아직 없으므로 그대로 제품 채택하지 않는다. 총괄의 후속 K=64 실험은 normal support 종료 3,055,606 visits / drawCalls 5,930 / pass1 직전 3,521,779 / witness 한도 4,476,624, covered 3,060,152 / 5,940 / 3,552,894 / 4,445,507을 보고했다. K=16 대비 support visits는 각각 1,059,044 / 1,060,312 더 감소했다. witness 한도 로그는 사라졌으나 다른 glyph observer 거부로 전체는 실패했으며, 정확한 거부 위치는 총괄 진단 중이다. 따라서 witness 완료나 추출 성공으로 해석하지 않는다. K=64 역시 readBytes·peak·실험 조건 대조는 미확인이다. 다음 진단은 같은 native 가상 fixture에 K=8/16/32 등 bounded 후보를 적용하여 composition 절약과 실제 read 증가를 함께 측정하고, 최종 후보 규칙을 고정하는 데 한정한다.

## 구현 전 필수 선회귀

1. 실제 Chromium native 전제를 먼저 통과시키고, 같은 가상 paints를 reference와 비교한다. 최소 4개 이상의 additive paint로 중간 probe가 존재하는 fixture를 만들며, readonly sideband로 실제 parent replay 감소와 leaf 재생 유지, readback 범위를 측정한다. stats 자기보고만으로 절약을 인정하지 않는다.
2. unclipped/clipped/support/opaqueOverwrite/fullyCleared 및 receipt의 paint 정체성이 기존 reference와 정확히 같아야 한다. 겹침·반투명·페이지 경계·빈 support·타일 경계·가림을 포함한다. full-page CTM은 원래 native baseline과 exact 비교한다.
3. clip-time A와 paint-time B를 다르게 두고 path/rule 및 실제 잘린 support를 검증한다. save/restore 뒤에도 각 leaf의 독립 baseline을 확인한다. 토큰 숫자 재설정으로 oracle을 대신하지 않는다.
4. clearRect, non-source-over, filter/shadow는 기존 비additive 경로를 유지한다. 결과 일치뿐 아니라 그 경로 선택과 필요한 native 호출도 관측한다.
5. readBytes/peak/shared visits 경계 바로 아래에서 추가 작업 전 거부 또는 cutoff 미선택을 확인한다. 기존 소비와 합산하고 독립 8M 풀을 만들지 않는다. 최대 K, A=0, 가장자리 partial tile, 깊은 tree도 포함한다.
6. leaf native/getImageData 실패, source revoke/dispose, getter 재진입/변조 거부와 bitmap 해제를 검증한다. retained receipt/tile/bitmap은 정확히 한 번 해제하고 부분 성공을 내보내지 않는다. 일반 cleanup 계약을 유지한다.
7. 두 실제 가상 mode2(normal/covered)와 lifetime mode2를 **고정 8M에서 전체 normal bridge 경로로** 실행한다. 개선 전후 shared visits, drawCalls, readBytes, peak, cleanup을 함께 남긴다. 작은 fixture 절약만으로 이 gate를 통과 처리하지 않는다.

## 다음 승인 단위와 중단 기준

총괄이 이 문서를 검토한 뒤, bounded cutoff 전용 선테스트의 파일 소유와 최대 K/선택 규칙을 별도로 고정한다. 아직 구현 승인이나 성능 통과 주장이 아니다. 가상 mode2에서 readBytes/peak 한도를 유지한 채 충분한 실제 방문 절약을 얻지 못하면 후보를 보류한다. 한도 인상, 검증 축소, 가림/clip 생략, 새 독립 장부, 공개 tuple 권한 부여로 해결하지 않는다. reader/marker 통합, 실제 25건 정상 경로 대조, 공식 검토와 최종 HEAD CI라는 최종 gate는 그대로다.
