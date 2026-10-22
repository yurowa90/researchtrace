# P8 marker/helper 공유 peak 보호의 독립 설계와 선회귀

2026-10-22. `P8_MODE2_MARKER_PEAK_DIAGNOSTIC.md`와 현재 공개 bridge 코드를 읽고 작성했다. 제품·기존 테스트·브라우저·모델·실자료·비공개 work는 변경하거나 실행하지 않았다. 수치는 진단 문서의 총괄 공개 가상 native 관측을 인용하며 이 담당자가 재실행하지 않았다.

## 판단

진단 문서의 원인 구분과 manifest sweep 방향은 타당하다. 확인된 실패는 helper 6,300,724 bytes를 요청할 때 resident 128,351,042, 한도 134,217,728로 434,038 bytes 부족한 경우다. 당시 다른 live pair는 0이었다. 이를 모든 실행에서 동시 helper가 하나라는 근거로 쓰면 안 된다.

현재 `sparsePool = min(64MiB, floor((maxPeak-resident)/2))`는 미래 helper의 생존 구간을 모른다. 다만 단순히 `futurePairPeak`를 이 산식에서 빼는 것은 **headroom 추정**이며 장부상 보호 예약이 아니다. pass1의 bitmap/capture/geometry/native recipe 등 다른 reserve가 그 공간을 사용할 수 있다. 이 차이를 코드·선회귀에 명확히 해야 한다.

최소 후보는 manifest에서 계산한 최대 동시 helper 공간을 **기존 bridge resident 장부에 먼저 예약**하고, helper가 열릴 때 그 예약을 내부적으로 사용하는 방식이다. 독립 한도나 새 8M 풀을 만들지 않는다. 이것은 groupPool/backdropPool처럼 동일 공유 한도의 미래 작업 예약이며, 실제 helper 비용·source/font/원native 실행을 삭제하는 최적화가 아니다.

## 현재 수명과 계산 위치

`probeBefore`(540행 부근)는 해당 paint의 시작 pair를 열고, native 실행 뒤 `probeAfter`가 앞 pair를 끝낸다. A–B와 B–C가 있을 때 B 직전 두 helper가 동시에 살아 있다. 기존 `closeProbe`는 probe를 dispose하고 pair.peak를 release한다. 오류 때문에 일찍 닫히는 경우를 최대 공간을 줄이는 근거로 삼지 않는다.

planner가 `pairs`, `starts`, `ends`를 고정한 뒤(1909행 부근), sparse pool을 고르기 전(1952행 부근)이 계획 위치다. 기존 futurePairVisits는 witnessGroups가 있을 때만 계산하므로, helper peak 계획을 그 조건 안에만 넣으면 일반 composition pair 경로를 놓친다. pairs가 있으면 peak 계획은 수행해야 한다.

pair p의 픽셀 수 C, bbox pixel 면적 A, 페이지 RGBA bytes D에 대해 현 helper 계약은 다음과 같다.

`H(p) = max(D + 12*C + 704, 2*D + 16*A + 4*C + 704)`

helper의 borrowed 실제 D를 다시 예약하는 기존 계약은 유지한다. 중복처럼 보인다는 이유로 D를 빼지 않는다. count/ROI는 immutable planned pixel 목록에서 산출하고 safe integer·유효 pixel·양의 ROI 검증을 적용한다. 실제 probe 계산과 계획값의 일치를 확인하거나 같은 private 계산 결과를 공유한다. source identity를 bbox나 Unicode로 대체하지 않는다.

추가 pixel/manifest 순회, Map lookup, 정수 계산, 계획값 보관은 기존 composition visits/bytes 장부에 작업 전에 청구한다. 기존 futurePairVisits용 ROI 순회와 합칠 수 있지만, 실제 없어지는 순회 없이 비용만 빼면 안 된다. pair마다 계획 peak 한 scalar만 보관하는 방식이 전체 event 배열 복제/정렬보다 작다.

## manifest sweep의 불변식

현재 고정 manifest 순서대로 각 paintId에서 다음을 수행한다.

1. starts의 pair를 활성 합계에 더한다. 안전정수와 계획의 고유 start/end, 실제 manifest 존재 및 앞뒤 순서를 검사한다.
2. 최대 동시 합계를 갱신한다.
3. ends의 pair를 활성 합계에서 뺀다. 음수 또는 미개시 종료를 거부한다.
4. 종료 시 활성 합계가 0이고 모든 planned pair를 정확히 한 번 열고 닫았는지 확인한다.

같은 paint에서 start를 end보다 먼저 처리해야 한다. `max(H(p))`는 겹침을 과소평가하고, `sum(H(p))`는 비중첩까지 동시에 산정한다. 실제 manifest에는 geometry/image/no-draw 관련 이벤트가 섞일 수 있으므로 text 순번 재번호화나 Unicode 순서로 sweep하지 않는다. no-draw는 없는 paint ID를 만들지 않는다.

## 공유 장부 예약·이전 계약

계획 최대치를 H라 한다. 다음은 내부 설계 후보이며 새 공개 API가 아니다.

- sparse 선택 전에 기존 `reserve(H)`를 실행하고, closure에 `held=H`, `active=0`을 둔다. 이때 resident에는 H가 이미 포함된다. sparse는 이 resident를 기준으로 기존 상한 이내에서 선택한다.
- pair 시작에서 계획 H(p)와 runtime helperPeak가 같은지 확인하고 `active + H(p) <= held`를 검사한다. 예약분을 active helper로 분류해 pair가 소유한다. **기존 bridge reserve(H(p))를 추가로 호출하지 않는다.** 이중 청구를 피하되 helper 자체의 내부 peakBytes 계약은 H(p) 그대로다. 분류 변경에는 외부 callback/native 실행이 끼지 않아야 한다.
- closeProbe는 helper를 기존 순서로 dispose한 뒤 active에서 해당 claim을 한 번만 반환한다. 아직 전체 future reservation이 살아 있으므로 이 시점에 bridge resident에서 H(p)를 release하지 않는다. 반환된 공간은 이후 계획된 helper를 위한 여유다.
- pass1 helper 단계가 끝나고 모든 probe가 닫혔음을 확인한 뒤 H를 기존 장부에서 정확히 한 번 release한다. 오류/abort/guard 거부에서도 active claim 정리와 held 해제의 소유권을 분리해 중복 환불을 막는다. `pair.peak`와 `pair.claimed` 같은 상태를 임의로 겸용하면 기존 closeProbe가 중복 release할 수 있으므로 전환 지점을 명시한다.
- H=0이면 예약/claim이 없으며 기존 pair 없는 경로를 보존한다. H 자체가 공유 잔여에 안 들어가면 sparse 생성·pass1 native 실행 전에 fail closed한다.

이를 별도 무제한 helper pool이나 resident 밖 장부로 구현하면 안 된다. reserve(H) 하나가 기존 shared maxPeak와 peak high-water에 반영돼야 한다. 한 번의 예약을 helper 실제 청구와 혼동하지 않도록 관측에서는 held, active, free=held-active와 resident를 함께 기록한다. visits/readBytes는 기존처럼 실제 probe 전에 청구하고 환급하지 않는다.

## 보호 예약이 보장하는 것과 보장하지 않는 것

이 방식은 sparse가 먼저 helper 공간을 차지하는 일을 막는다. 하지만 helper H와 sparse 최소 workspace, 남은 core 작업이 동시에 들어갈 수 있다는 보장은 아니다. pass1의 `reserve(D + imageSnapshotPool + geometryCallPool + rawTextEntries*2048)`, 서명/args/geometry metadata, 두 text mask, source/native-transform 예약 및 sparse finish 시 surviving assessment copy도 공유 resident에서 계속 청구한다. 모자라면 더 이른 정확한 실패가 될 수 있다.

따라서 안전성만 목표라면 추가 core reserve를 기존처럼 fail closed해도 된다. **full-form 성공을 주장하려면** sparse의 최소 생존 workspace와 future core peak까지 실제 실행으로 확인해야 한다. 필요 시 first pass의 동일 immutable trace에서 재현 가능한 core 크기를 계산하되, 근거 없는 여유 상수·실패량 434,038만 빼기·특정 문서 특례는 금지한다. 진단 문서의 futureCorePeak 항목은 이 성공 가능성 평가에 필요하다.

현재 진단의 sparse 14,692,672와 helper 6,300,724만으로 새 sparse 크기나 최종 성공을 단정할 수 없다. H는 전체 manifest의 겹침 최대치이고 sparse 선택 시점 resident는 실패 시점 resident와 다르다. group 6,569,024/backdrop 66,164,896/witness 15,925,550 예약을 임의 제거하거나 공유 transient로 합치는 변경도 이번 최소안에 포함하지 않는다.

## 필수 선회귀

| 사례 | 독립 관측과 기대 |
| --- | --- |
| A–B / B–C 겹침 | B beforeNative에서 두 helper가 살아 있는 native 양성. 계획 H가 두 H(p)의 합 이상이며 start-before-end를 뒤집은 mutation이 실패해야 한다. |
| 여러 비중첩 pair | H가 총합이 아닌 실제 최대 동시 합이며 정상 결과와 native 호출이 기존 baseline과 일치. |
| 큰 ROI가 뒤에 등장 | 작은 초기 pair 기준으로 H를 정하지 않음. 계획/runtime H(p) 일치와 뒤 helper 거부 없음 또는 정당한 전체 예산 거부. |
| helper 예약 선후 | readonly sideband로 reserve(H)가 sparse 선택/생성보다 앞서 실행됨을 확인. 이후 다른 reserve도 H를 포함한 resident로 제한됨. 단순 stats 자기보고만으로 승인하지 않음. |
| held/active 정확성 | begin/close 실제 helper 경계와 함께 claim 수를 대조. helper 열 때 resident 중복 증가 없음, 닫을 때 held가 살아 있는 동안 조기 환불 없음. 마지막 H 해제 한 번. |
| sparse 최소량 충돌 | H 예약 때문에 sparse가 감당할 최소 manifest/paint 상태를 담지 못하면 명시 LIMIT/기존 scrub 계층으로 거부. 빈 결과·unknown→성공으로 바꾸지 않음. |
| pass1 core 증가 | 같은 공유 장부의 bitmap/geometry/서명 증가가 helper 보호 공간을 침범하지 못함. core가 부족하면 정확한 reserve에서 fail closed하고 cleanup. |
| numeric proof 거부·native throw·font revoke·abort | 기존 probe 거부 semantics 유지, active claim과 held 예약·bitmap/source lease 모두 한 번 정리. 반복 dispose 안전. |
| 계획 한도/안전정수/잘못된 pair manifest | 실제 helper/native 실행 전 거부. 외부 receipt/ID 위조나 unordered pair를 합법 계획으로 취급하지 않음. |
| 공개 full-form marker + mode2 | 기존 normal/covered/blank-target/native oracle을 그대로 사용. 전체 페이지·문자·marker boundary·consumer 도달이 성공해야 실제 목표 진전으로 인정. helper reserve 실패가 다른 선행 실패로 바뀐 것만으로 성공 아님. |

테스트는 기존 고정 128MiB/8M/read 상한을 유지한다. 특정 글자만 남긴 작은 fixture는 예약 순서의 단위 회귀로 유용하지만 full-form gate를 대체하지 않는다. 실제 25건·semantic anchor·no-draw 및 최종 검토/CI는 별도 조건이다.

## 별도 차단과의 구분

총괄이 전달한 다른 실행의 text-composition-plan step 방문 한도 거부는 이 공개 full-form shared peak 실패와 별개다. 해당 원문·실자료·로그를 이 담당자는 읽지 않았고, 이 설계로 planner visits 문제가 해결된다고 주장하지 않는다. planner의 실제 작업 감소와 고정 8M 보존은 이후 별도 범위다.

## 다음 단계

총괄이 위 shared reservation 방식과 파일 소유를 확정한 뒤 선테스트를 작성한다. 우선 manifest 겹침/비중첩과 reserve-before-sparse·claim 환불의 회귀를 고정하고, 공개 full-form 실패를 동일 입력으로 재실행한다. 제품 구현 전 도달하지 못한 fixture나 아직 입증되지 않은 최소 sparse 요구량은 명시적으로 남긴다. 이 문서는 설계 검토이며 제품 변경 승인이나 실행 성공 보고가 아니다.
