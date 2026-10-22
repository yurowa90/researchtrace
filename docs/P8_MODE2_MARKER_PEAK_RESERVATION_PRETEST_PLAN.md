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

## 후속: helper 보호 뒤 core full-page read 여유 (2026-10-22)

허용된 공개 가상 로그 `work/p8-review/helper-reservation-reachability-20261022.log`의 구조화 진단을 직접 확인했다. 이번에는 helper admission 0회이며 `reserve → read → afterGeometry`에서 3,150,000 bytes 요청이 거부됐다. resident 133,848,084, maxPeak 134,217,728, sparsePool 8,390,040이고 sparse 선택 직전 resident는 117,437,648였다. borrowed canvas 정리와 외부 retained 0도 기록됐다. 이는 기존 helper 실패를 해결해 전체 경로가 성공했다는 증거가 아니다. helperHeld 예약은 유지하며, 그 밖의 실제 core 작업 공간도 고려해야 한다.

### D의 코드 근거와 수명

`read(context,x,y,w,h)`는 `bytes=w*h*4`를 read 한도와 resident에 먼저 청구하고 실제 `getImageData`를 호출한다. 실패 시 자체 release, 성공 시 호출자가 반환 배열의 수명 끝에서 release한다. `afterGeometry`의 source-null preamble은 `read(context,0,0,width,height)`로 전체 페이지가 흰색인지 검사하고 finally에서 `release(initial.length)`한다. 따라서 D=`width*height*4`는 추정 상수가 아니라 해당 시점의 실제 scratch 크기다. 이 호출은 helper 시작 전이면서 run(1)의 bitmap/source/capture 예약과 기존 group/backdrop/witness/helperHeld가 생존한 상태에서 실행된다.

다만 모든 core scratch의 최대가 D라는 뜻은 아니다. tile before/after 배열은 동시에 살아 있을 수 있고, 최종 full-page read는 반환 frame을 계속 보유한다. `run` 진입의 `D + imageSnapshotPool + geometryCallPool + rawTextEntries*2048`, text mask 두 개, paint/effect metadata 및 이후 capture 비용도 별개다. D만 고려한 변경을 전체 futureCorePeak 인증으로 부르면 안 된다.

### 가장 작은 후속 후보

helperHeld를 기존 장부에 보호한 뒤 잔여 R=`maxPeak-resident`, 기존 선택값 S0=`min(PEAK_LIMIT/2,floor(R/2))`라 둔다. 우선 검증할 최소 후보는 **S=`max(0,S0-D)`** 이다. 기존 절반 규칙이 남기던 core 여유에 실제 full-page scratch 하나의 크기를 추가한다. 특정 PDF, glyph 수, 실패 차액으로 분기하지 않으며 모든 동일 경로에서 실제 페이지 D를 사용한다. S가 sparse의 최소 manifest/live 상태를 감당하지 못하면 원래 한도 거부를 유지한다. 새 옵션·예산 상향·별도 pool은 필요하지 않다.

이는 **headroom 선택 추정이지 보호 예약이 아니다.** D를 helperHeld에 합치거나 resident에 별도 가산하지 않는다. 실제 read의 `reserve(D)`/`release(D)`와 readBytes 청구는 전부 유지한다. 다른 core 소비가 여유를 먼저 쓰면 read는 여전히 정상적으로 LIMIT를 낼 수 있다. 정당한 resident 한도 검사를 없애거나 이 추정만으로 native read 성공을 가정하지 않는다.

`floor((R-D)/2)`는 기존 선택에서 D/2만 줄이므로 full-page scratch D만큼의 추가 여유를 남기는 식과 다르다. 이번 로그의 R=16,780,080에서 S0=8,390,040, 위 후보 S=5,240,040이다. 다른 생존 비용과 실행 순서가 같다는 조건에서만 당시 resident는 D만큼 낮아져 read 후 133,848,084가 된다. 이 산술은 해당 실패 지점의 가능성 설명이며 이후 sparse 최소량, helper 실행, witness/marker finish와 full-form 성공을 보장하지 않는다. 이전 실패 차액 434,038이나 이번 부족량을 상수로 빼는 수정은 금지한다.

### 더 강한 계획과 비교

- **알려진 future core 항목의 정적 합산:** sparse 이후 두 mask와 paint/effect metadata, run 진입의 고정 bitmap/capture 예약 및 preamble D를 계산해 필요한 순간의 합 F를 구하고 `S<=R-F`로 제한할 수 있다. 이미 resident에 포함된 first-pass 유지분과 helperHeld를 다시 더하지 않아야 한다. 서명/args/geometry 등 추가 예약을 빠뜨리면 F는 하한일 뿐이다. 이는 D 후보보다 정교하지만 실제 생존 구간 분류가 더 필요하다.
- **first-pass core 최대 관측:** 전체 bridge의 과거 `peak`를 그대로 쓰면 support/planner workspace 등 pass1과 다른 단계가 섞인다. run(0)의 정확한 시작 resident 대비 core reserve/release를 별도 읽기 전용 계측해 동시 최대를 측정하는 방법은 유용하다. 그러나 pass1-only sparse/helper/witness/marker 작업과 source/font metadata 차이가 있어, 관측 최대만으로 pass1 상한을 보증할 수 없다. 같은 immutable trace에서 재현되는 부분과 추가 pass1 비용의 분리가 선행돼야 한다. 이러한 계측/보관 자체를 제품에 넣으면 실제 비용도 청구해야 한다.
- **core 별도 보호 예약:** 더 강한 보장이 필요하면 core workspace에도 claim/return 수명 설계가 필요하다. 현재 helper 전용 예약의 단순 확장이 아니므로 이번 최소 후보에 포함하지 않는다. D를 미리 reserve하면서 실제 read도 그대로 reserve하면 이중 청구다.

따라서 이번에는 S0-D 후보를 작은 후속 실험으로 제한하고, 부족하면 실제 다음 거부의 생존 비용을 확인한다. 실패가 옮겨갔다는 이유로 상수를 연속 추가하지 않는다. first-pass 최대 관측은 후속 설계 근거이지 성공 권한이 아니다.

### 필요한 선회귀와 남은 gate

1. 기존 공개 full-form fixture와 고정 128MiB/8M/read 한도를 유지한다. 독립 native baseline, sparse 이전 helperHeld 예약, preamble full-page read의 실제 reserve/getImageData/release 도달을 각각 확인한다. read 실패/성공 경계에서 청구 누락·이중 release가 없어야 한다.
2. 기존 shared-budget 음성은 실제 reserve 거부와 caller lease 보존/최종 cleanup을 그대로 요구한다. S 부족 시 조기 거부는 허용하되 정상 full-form의 성공 assertion을 완화하지 않는다.
3. helper overlap/비중첩과 held/active claim 수명, marker/witness 결과, 양 pass 전체 RGBA 및 consumer 도달은 계속 별도 필수다. read를 넘겼다는 사실만으로 이 gate들을 대체하지 않는다.
4. 다른 공개 페이지 크기에서도 D가 실제 frame 크기를 따르는지 확인하고, sparse 최소량 충돌을 별도 분류한다. first-pass 최대 관측으로 확대한다면 같은 native trace의 pass1-only 비용 차이를 먼저 대조한다.

이번 후속은 설계 문서만 변경했다. 제품·테스트·브라우저 실행은 수행하지 않았으며, 실제 자료의 planner 방문 한도 문제는 여전히 별도 범위다.
