# Post-collection 세 Set 중복 보관 제거: 독립 설계

**판정: 정렬된 private 배열의 `sortedHas`로 대체하는 좁은 변경은 조건부로 가능하다.** 대상은 `clippedSet/overwriteSet/clearedSet`의 중복 보관과 그 비용뿐이다. owned/padding 저장·unknown16·환급·source/geometry/byte 검증·cap·영구 origin/latest 회계는 그대로 둔다. 확정 반례는 찾지 못했지만 아래 선테스트 전제와 공식 절차가 완료되기 전 제품 변경을 시작하는 판정은 아니다.

현재 공개 제품 `~/orca/workspaces/researchtrace/trace-p8-sparse-owned-workspace/lib/trace/record-extract/sparse-pixel-provenance.ts`, SHA **`03f62c9da795e0b9409d1f2e67a52a43070049aaf9b2b08b4c24866bd514eebc`**를 읽었다. 총괄이 알려준 것은 다음 거부 위치가 :406이라는 사실뿐이며, 실제 원문·픽셀·수치·자료 경로를 제공받거나 접근하지 않았다. 이번 산출물은 이 문서뿐이고 코드·시험·브라우저·모델 호출·커밋을 수행하지 않았다.

## 1. 전제와 정확한 변경 경계

현재 :255–270 `list()`는 caller 배열의 length를 검증하고 membership debt 및 `8*length`를 선청구한 뒤, 각 id가 유한한 safe integer·page 범위 내·엄격 증가임을 확인하며 새 private 배열에 복사한다. :299–305의 clipped/overwrite/cleared는 이 결과이며 subset 관계도 이미 검증했다. byte getter가 caller 배열을 바꿔도 이 private 배열은 바뀌지 않는다. 따라서 Set membership과 :96–104의 binary search가 같은 boolean을 준다. sort·추가 copy·caller 재읽기·새 캐시가 필요 없다.

현재 :403–405는 세 Set을 **먼저 할당**하고 :406에서 논리 비용을 청구한다. 이것은 기존 사전 Set 할당 문제다. 이번 제안은 해당 중복 구조 자체를 없애므로 이 위치의 문제도 사라지지만, 저장소 전체 allocation-before-charge를 해결하거나 다른 buffer policy를 재설계하는 범위는 아니다.

권고 대체 범위:

| 현재 소비부 | 대체 및 유지 조건 |
|---|---|
| :403–406 세 Set 및 `reserve(8*sum)` | 중복 구조와 그 청구만 제거. 원 reserve의 state 검사 역할을 명확히 남기려면 같은 위치에 `guard("open")` 유지. 이미 :401 guard가 있지만 이 선택은 checkpoint를 보존한다. |
| :415 `clippedSet.has(p)` | `sortedHas(clipped,p)`. D가 주어진 분기의 기존 `sortedHas(backdropChanges,p)`는 그대로. |
| merge :482/:491/:494/:498의 overwrite 조회 | 해당 merge pixel마다 `isOverwrite=sortedHas(overwrite,pixel)`를 한 번 계산하고 모든 기존 논리식에 같은 값 사용. |
| merge :498/:508의 clear 조회 | 해당 merge pixel마다 `isCleared=sortedHas(cleared,pixel)`를 한 번 계산하고 두 소비부에 사용. |

merge flag는 원 pixel 선택·before/after 확보 뒤, prior-origin loop 전에 private scalar로 계산할 수 있다. 모든 origin마다 binary search를 반복하지 않는다. 원 `different`, `nontext`, `noop` 및 &&/||의 논리 관계는 유지한다. 신규 Set/Map/bitset/배열로 flags를 보관하지 않는다.

## 2. 검증 시점과 no-bypass 계약

- support coverage(:402)는 changed Map 또는 sameSeen을 요구하는 원식을 유지한다. unchanged U를 missing으로 만들거나 missing에 initial을 주지 않는다.
- D(:407–410)는 **모든 tile 수집 및 coverage 뒤**에 남는다. unchanged D·missing D가 실패하는 이유도 그대로다. 세 Set 비용의 제거 때문에 이전 LIMIT 뒤의 D ERROR가 새로 드러나는 것은 의도한 resource 경계 변화이며 validation 우회가 아니다.
- changed authorization(:412–417), changed padding(:420), history/noop(:421–431), contributes(:432–433), overwrite/clear alpha(:440–441), assessment reserve(:457)의 상대 순서를 유지한다. alpha 검사에 cached merge flag를 대신 쓰거나 검사를 merge 중으로 미루지 않는다.
- overwrite/clear 입력 목록은 여전히 membership/목록8B 비용·subset·kind·alpha를 모두 검증한다. 중복 Set 비용을 없앤다는 이유로 목록 청구도 없애거나 cap을 올리지 않는다.
- unchanged alpha도 `observedAfter`의 changed/sameSeen 증거를 통과한다. opaque same-color가 기존 verification을 훼손하고 origins를 공유하는 경우, alpha0 unchanged clear가 origin을 지우는 경우, nontext contamination/noop history를 보존한다.
- sorted union은 clipped∪D 각pixel을1회 방문하고 D는 source/alpha/overwrite 권한을 주지 않는다. D-only 변화의 actual-change 검증·latest 반영을 유지한다.
- 원 byte/descriptor/iterator 순서, normal exception 생성·catch state 우선, N1 reserve/post-packed guard, busy·revoke·commit·finish lease를 수정하지 않는다. 제거하는 Set 생성은 private 배열을 소비하던 중복 작업이며 새 caller callout을 만들지 않는다.

이 변경은 “reserve 실패를 catch하고 계속하기”가 아니다. 소유하지 않는 중복 구조의 비용을 제거하고, 실제 남는 배열·owned/padding·origin/latest·final-frame 비용은 전부 유지하는 변경이다.

## 3. 메모리·작업량 증명

`L=clipped.length`, `O=overwrite.length`, `K=cleared.length`, `Δ=8(L+O+K)`라 두면:

1. 목록/byte 수집부터 coverage까지 실행과 resident가 현재03f62c9와 같다. 따라서 그 이전 거부를 개선한다고 주장하지 않는다.
2. 기존 세 Set 청구 성공 직후부터 commit 전까지 후보 resident는 기존보다 Δ 작다. 이후 reserve/free/permanent 증감은 동일하고 새 scalar flags는 기존 logical per-entry 모형의 추가 ledger가 아니다.
3. commit(:543)은 양쪽 같은 `startResident+permanent`로 맞춰진다. 다음 push의 시작 resident, 같은 cap에서 finish lease 양·순서 및 영구 결과는 같다.
4. 따라서 정상 입력에서 후보 logical peak≤원본 peak. 전체 peak 절감량은 **0 이상 Δ 이하**이며 이전 수집 peak나 후속 단계가 최대치를 결정할 수 있다. cap 초과·membership/originVisit debt를 지워 얻는 절감이 아니다. RSS/GC/timeout 개선은 증명하지 않는다.

추가 검색 비용은 changed 수 C에 대해 `O(C log(1+L))`, merge id 수 M에 대해 `O(M(log(1+O)+log(1+K)))`다. prior-origin 방문 V의 O(V)는 그대로 남는다. `O(V log O)`로 만드는 직역 치환은 피한다. L/O/K는 이미 support에 포함되고, 성공 수집의 C와 M은 관측된 U 이내여서 기존 per-pixel sorted membership과 같은 종류의 bounded work에 묶인다. originVisits/read/membership 숫자 charge를 새 검색마다 늘리거나 줄이지 않는다. 상수 비용과 wall-clock 동등성까지 주장하지 않는다.

**이전 단계의 all-changed peak 동일 조건은 이번 단계 전체에는 적용되지 않는다.** owned/padding admission과 저장 비용은 그대로지만 all-changed에서도 Δ가 양수면 후속 peak가 감소한다. 새 기준은 frozen03f62c9 대비 nonpeak stats·의미 동일, peak 비증가다. 기존 owned 단계 테스트가8bd와 all-changed exact peak를 요구하므로, 후속 공식 설계/선테스트에서 이 의도한 회계 변화를 명시적으로 다루어야 한다. 기존 assertion을 조용히 완화하거나 이전 단계 검증 이력을 덮어쓰면 안 된다. 이번에는 시험 파일을 변경하지 않았다.

## 4. 최소 공개 가상 선테스트 제안 — 아직 실행하지 않음

1. **정확히 post-collection reserve인 capability RED.** page64×1, initial white, geometry-fill source1, support=clipped=0..63, overwrite/clear/D 없음, tile 전부 unchanged. history bitmap8B가 있고 prior text history는 없다. 현재 ctor/history76 + 두 목록1024 = base1100, 수집 완료 sameBits8로 resident1108. 기존 clipped Set512 청구는 cap1200에서 :406 LIMIT; byte512회는 이미 모두 읽었다. 충분한 cap에서 현재 예상 peak1684, 후보 예상 peak1172(1171 LIMIT), cap1200 수락을 수동 예측한다. 후보 migration transient1132보다 assessment 후1172가 크다. verified=false/clipLoss0/noop/origins0, readBytes512/memberships128/originVisits64를 양쪽 literal로 고정한다. 먼저 현03f62c9의 충분한 cap·cap1200 실제 거부 위치를 입증하고 나서 신규 RED를 평가한다.
2. **검증 순서와 기존 거부.** missing support·unchanged D·D 누락 changed·changed padding, 뒤쪽 byte의 invalid/LIMIT를 조합한다. 수집 전/도중 오류의 byte trace는 동일해야 한다. post-stage 기존 ERROR는 같은 ERROR, 기존 :406 LIMIT은 더 진행한 SUCCESS/ERROR/LIMIT을 허용하되 원 validation을 빠뜨리면 실패시킨다.
3. **overwrite/clear 양성·음성 literal.** unchanged opaque255 redraw의 prior verified/ disturbedAt/공유 origin, 잘못된 opaque alpha, unchanged alpha0 clear와 잘못된 clear alpha, different opaque의 기존 origin 제거, nontext contamination을 검사한다. 빈 목록·첫/마지막 id·연속/불연속 id·D-only id도 binary membership 결과를 대조한다.
4. **debt/lease/noop 보존.** 같은 공개 packet·cap에서 nonpeak stats 전부 및 borrowed final-frame retain/release를 비교한다. originVisits exact와−1, input/live memberships의 별도 cap, readBytes exact와−1을 유지한다. 정상 및 실패 후 finish/dispose/revoke를 원본과 대조한다.
5. **private snapshot과 poison.** byte getter에서 caller clipped/overwrite/clear 목록을 변경해도 캡처한 배열 의미를 유지한다. geometry/source/byte callback이 poison한 경우 원 N1 no-credit/failed 상태가 유지되어야 한다. 제거한 reserve 자리의 state guard가 coverage 뒤 checkpoint로 남는지 정적으로 확인한다.
6. **메모리 dominance와 작업량.** nonempty 세 목록의 경계, Δ0(empty), all-changed·unchanged 혼합 및 충분한 cap/경계 cap을 frozen03f62c9와 비교한다. 기존 합친ledger 반례·owned migration 시험은 owned/padding 상태가 그대로임을 확인하는 회귀로 유지한다. 많은 prior origins fixture에서 flag 조회가 prior loop 밖에 있는지 정적으로 확인한다; runtime elapsed time으로 작업 상한을 증명하지 않는다.

선테스트 원본은03f62c9 동결본이어야 한다. 과거8bd의 peak를 새 dominance 기준으로 사용하지 않는다. 공식 선설계 → 선테스트 작성 및 총괄의 원본 premise/RED 확인 → 명시적 커밋 → 최소 구현 → 회귀·공식 최종 검토 순서를 유지한다. 이번 실제1PDF 거부 위치의 진전은 이 설계가 최종 수락·원문 정확성을 달성한다는 증거가 아니다.
