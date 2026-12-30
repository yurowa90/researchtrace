# Planner workspace 축소 독립 위험 검토

검토 기준: `codex/p8-planner-workspace checkout`, branch `codex/p8-planner-workspace`, HEAD `2c595b3236a0f952e5376cc14e62b5ab96598c90`, 시작 시 clean. 공개 planner·가상 회귀를 읽었고 제품/테스트 구현·브라우저·실자료 접근·모델 호출은 하지 않았다. Opus 답변을 보지 않은 독립 목록이다. 총괄이 전달한 charge(area*13) 진단은 공개 코드의 해당 할당 전 guard 위치와 대조했을 뿐 실제 자료 원인을 직접 재검증한 것이 아니다.

## 결론

full-page 13×area를 희소/타일로 바꾸는 것은 **이력 표현의 교체**로 제한해야 한다. 후보 판정·입력 투영·원 paint 순서·불안전 전파를 함께 최적화하면 회귀 원인을 분리하기 어렵다. 가장 중요한 계약은 '같은 global pixel의 모든 text 참여와 첫 text 이후 nontext 이력'을 보존하는 것이다. pair 교집합만 저장하거나 안전한 mode0 text만 남기는 설계로는 현재 semantics를 보존하지 못한다.

현재 소스의 주요 경계:

- `text-composition-plan.ts:44–53`: charge는 peak 초과 전 검사 후 resident/peak 증가; step은 visits>=limit 검사 후1 증가. 함수 내 release는 없으며 현재 peak는 청구한 모든 저장공간의 누적 resident와 함께 단조 증가한다.
- `:94–382`: n×128 초기 envelope, own-data projection, 픽셀/부분집합/slot/state 검증을 모두 끝낸 뒤에만 candidate 유무를 결정한다.
- `:391–396`: `counts:Uint8` + `first:Int32` + `second:Int32` + `latestNontext:Uint32` = page pixel당13bytes. `privateCount:Uint32(n)` 등 paint 단위 메모리는 별도로 존재하므로 area13만 바꾸면 전체 peak가0이 되는 것은 아니다.
- `:398–418`: 모든 text-*는 이력 참여자; prefix nontext만 생략. `:435–455`: 전체 glyph support의 후행 nontext/3중 참여/비인접 여부 및 private core를 검사.
- `:457–502`: source/slot/state/signature/opaque gate, private core0, 실제 인접 overlap graph의 unsafe flood. `:503–531`: 원 paint 순서·global pixels를 가진 frozen numeric DTO 반환. planner 자체는 native/source 인증을 만들지 않는다.

## 1. Semantics 위험과 반드시 고정할 반례

### A. prefix / interleaved / index0

`seenText`는 첫 **text-* 전체**에서 true(:405)가 된다. 첫 safe candidate나 첫 mode0 pair까지 prefix를 미루면 앞선 unsafe text/text-stroke와 그 뒤 geometry를 없애는 오류가 된다. nontext는 `latestNontext[pixel]=i+1`(:411), text는 `first[pixel]=i`(:413)이며 `latestNontext>first+1`(:442)를 비교한다. 0은 'nontext 없음' sentinel이고 유효 원 paint index0과 구분된다.

필수 literal oracle: paintId `[41,7]` 순서를 보존한 `[A,B]`는 pixel11 pair; `[prefixGeometry,A,B]`도 같음; prefix의 paintId가900/1이어도 정렬 금지. `[A,noncontactGeometry,B]`는 **접촉이 없어도 원 배열 비인접이라 거부**. `[A,B,suffix]`에서 suffix가 shared11뿐 아니라 A-private9/B-private13을 건드려도 거부. 투명/opaque list 빈 nontext라도 support 접촉을 무시하지 않는다. index0의 text와 index0의 prefix nontext 두 방향을 별도 고정한다.

기존 근거: `tests/trace-extract-p8-prefix-background-plan.test.mjs:85–151`; `tests/trace-extract-p8-text-composition-plan.test.mjs:116–142`.

### B. 후보 압축·타일 좌표·global pixel id

원 adjacency는 paintId 숫자/배열 내 필터된 순서가 아닌 **원 paints index**다(:449,467–470). 후보만 압축한 후 b=a+1을 검사하면 intervening geometry/stroke가 사라진다. sparse entry 번호와 출력 pixel id도 혼동하면 안 된다. 출력은 `[0,area)`의 원 global id이며 strict-slot의 x는 원 `pixel % width`(:367)다. ROI-local width나 tile-local offset으로 바꾸면 줄 경계/다른 tile가 alias될 수 있다.

필수 oracle: 동일 tile-local offset이지만 다른 row/tile의 두 global id는 서로 겹치지 않음; page 첫/마지막 pixel, 행 경계 w−1/w, tile 경계 양쪽, 서로 멀리 떨어진 두 overlap component를 포함. 같은 support를 페이지 아래 행으로 평행이동하면 global id만 대응 이동하고 pair/eligible order는 동일. 원 paintId `[41,7,90]`를 그대로 반환. strict-slot/source-faithful 양 정책에서 검증하되 source-faithful이 slot/state/순서 gate까지 해제한다고 가정하지 않는다.

### C. 3중 overlap / private core / unsafe flood

counts는3에서 포화(:415)한다. A/B pair만 세면 셋째 unsafe text나 text-stroke를 누락해 허용할 수 있다. 각 paint의 privateCount는 **모든 text 참여자의 합집합** 기준 count1인 픽셀 수(:444)다. A-B, B-C를 각각 비교하면 B가 pair별로는 private를 가진 듯 보여도 전체에는 private가0일 수 있다.

타일별로 결과를 즉시 emit하면 나중 tile의 private-only nontext 오염, third text, opaque overwrite 또는 invalid endpoint가 이전 tile의 pair를 취소하지 못한다. 모든 tile 결과를 모은 뒤 전역 invalid와 인접 overlap graph를 기준으로 flood를 끝내고 output해야 한다. 각 endpoint는 한 번만 queue에 들어가는 현재 규칙(:493–501)을 유지하며, 타일별 queue 재초기화·component 잘라내기는 금지한다.

필수 oracle: A-B overlap11/B-C overlap13, B support=[11,13]이면 모두 거부; C.boundaryContact=true 또는 suffix가 C-private14만 접촉해도 A-B까지 거부. overlap11에 셋째 text-fill/text-stroke/unsafe mode0 text 추가 시 모두 거부. disconnected D-E는 그대로 남아야 한다. opaque shared는 거부, opaque private는 허용. 같은 test를 tile boundary를 가로질러 배치한다.

근거: planner `:435–502`; `tests/trace-extract-p8-text-composition-plan.test.mjs:84–113`; prefix tests `:123–145`.

## 2. Validation / typed / proxy 전제

희소 인덱스를 만들기 위해 입력 support를 먼저 Set/Map/Uint32Array.from/iterator로 읽으면 현재 검증 순서와 getter 거부를 깨뜨린다. 모든 후속 indexing은 **이미 owned projection된 paints**만 사용해야 한다. raw 배열의 픽셀 own descriptor를 한 번 더 읽거나 caller 객체의 keys를 열거하지 않는다.

보존 항목: 정확 Array/Uint32Array prototype와 typed brand, own index data descriptor, safe integer·page range·오름차순·중복 없음, clipped⊆support/opaque⊆clipped/clear⊆clipped 세 관계, slot/state/TJ descendant 검증, paintId 유일성, 모든 known field. malformed를 '관심 영역 밖'이라 생략하거나 빈 결과로 바꾸지 않는다. unsafe valid와 malformed reject는 다르다. Proxy는 모두 금지된 것이 아니다: 기존 plain-array/tuple Proxy descriptor counter fixture가 허용되며 caller iterator/getter 호출0과 index descriptor 정확1회가 계약이다. Uint32Array subclass/위조 brand/DataView/Int32Array 등의 허용 확대는 금지한다.

필수 oracle: 기존 fused/subset의 malformed matrix 전체, unknown getter/ownKeys trap0, plain index descriptor exactly1, 결과 뒤 caller mutation 불변/frozen. 특히 타일 밖 마지막 paint에 NaN/잘못된 subset/known getter를 두어도 검증해야 한다. no-candidate 경로에도 같은 last-paint 반례를 넣는다.

근거: planner `:54–59,112–134,183–198,234–288`; `tests/trace-extract-p8-planner-subset-fusion.test.mjs:176–254`; `tests/trace-extract-p8-no-candidate-plan-pretests.test.mjs:225–266`.

## 3. 메모리 accounting와 first failure

희소 Map의 JS entry/header/재해시/sorted key list, tile directory, tile별 typed arrays, merge cursor, all-paint privateCount, shared pixel output, invalid/flood queue를 'pixel payload13bytes'만으로 청구하면 실제 새 작업공간을 숨긴다. logical accounting이 V8 실제 heap byte와 동일하다고 주장하지 말되, 각 자료구조의 보수적 envelope를 설계로 명시하고 **할당·확장 전에 charge**해야 한다. tile 재사용으로 resident를 줄인다면 이전 tile references가 실제 끊긴 뒤에만 release하고 전역 결과/queue/인덱스 메모리는 계속 청구한다. 초기 zero-filled typed array의 peak와 임시 sort/copied key array의 동시 생존 peak를 누락하지 않는다.

현재 초기 n×128 admission은 paint tuple descriptor 조회보다 앞선다(:94). 이것을 줄이거나 workspace를 앞당겨 할당해서 첫 실패 경계를 이동시키지 않는다. 전체 projection 후 workspace 단계에 들어가는 순서도 유지한다. 다만 **의도한 개선 자체가 옛 area13 peak 거부를 없애므로 모든 저예산 입력의 최종 오류/first failure가 기존과 같아야 한다고 요구할 수는 없다.** 다음을 구분한다:

- 바꾸지 않은 입력/투영 구간: 같은 오류 코드·동일 descriptor trace·동일 먼저 거부되는 단계, 뒤쪽 getter/할당0.
- 교체한 workspace 구간: 새 설계의 독립 산식상 exact budget 성공, 1byte 부족은 첫 해당 신규 charge에서 거부하고 그 뒤 할당/입력 재조회0.
- 옛 dense cap만 걸렸던 올바른 큰 페이지/작은 support: 기존은 해당 guard에서 RED, 후보는 원 literal semantics를 유지하며 낮은 고정 budget에서 성공. 예산/fixture를 실행 후 유리하게 보정하지 않는다.
- 두 fault가 공존하는 입력: complete projection 안의 malformed는 workspace 실패보다 먼저 유지; 이미 primitive 검증이 거부한 값을 sparse builder가 다시 보거나 저장하지 않는다.

현재 planner에는 외부 accounting callback이나 실패 시 stats 반환 API가 없다. 실패를 잡아 dense→sparse/다른 tile 크기로 자동 재시도하면 실패 전 work를 외부에서 누락시킬 위험이 있다. 허용된 한 번의 계획 결정 후 fail-closed를 유지하고, fallback 필요성은 별도 설계/선테스트 대상으로 다룬다.

기존 근거: prefix tests `:200–240`; base tests `:241–252,371–375`; subset tests `:259–274`.

## 4. visits와 CPU 작업을 숨기는 위험

새 sparse key 삽입/검색, k-way merge, sort comparator, tile 배치, 재스캔, 전역 flood는 새 작업이다. 기존 step을 지우고 큰 반복을 map/sort native 호출 안으로 옮기는 것을 계산량 감소로 인정하면 안 된다. owned 투영의 loop+scalar 두 청구, retained subset/history/opaque/flood 실제 순회는 유지한다. 작은 메모리를 얻으려고 타일마다 모든 paint/support를 재스캔하면 O(tiles×support)로 visits/CPU가 증가할 수 있다. 자원 model을 구현 전에 명시하고 새 순회/비교를 bounded 하게 청구해야 한다.

결과 pairs는 기존과 같더라도 stats.visits가 변경될 수 있으므로 semantics oracle에서 stats를 분리한다. 변경되지 않은 투영/검증 단계의 visits는 고정하고, 실제 제거/추가 작업의 delta를 수식으로 설명한다. visit budget0, 8M+1 상한 거부, 보고된 candidate visits exact 성공/−1 실패를 유지한다. 기존 고정850k/8M와32768/300k fixture를 불필요한 sparse overhead 때문에 회귀시키지 않았는지 확인한다. 시간 측정은 보조 증거이며 논리 visits/메모리 정확성을 대체하지 않는다.

근거: fused tests `:38–67`(8M 양성·최소청구6.8M·300k 양성), subset tests `:95–106`, no-candidate tests `:74–86`.

## 5. 기존 테스트 중 의도적으로 달라질 항목

`tests/trace-extract-p8-prefix-background-plan.test.mjs:191–197`은 동일 support에서 page area만 늘리면 peak가 정확히13Δarea 증가한다고 요구한다. 이는 현재 dense 표현에 결합된 assertion이다. `:214–240`의 특정13area 예산 거부도 같은 성격이다. 희소화 성공 때문에 실패한다면 제품 semantics 회귀로 섞지 말고 **표현 교체에 따른 예상 변경**으로 기록한다. 기존 테스트를 먼저 삭제/skip하지 말고 baseline 증거를 보존하고, 다음 독립 oracle로 대체하는 변경을 명시해야 한다:

- 같은 support/global id를 포함하는 큰 페이지에서 새 indexed footprint/할당 envelope 산식에 맞는 peak, 불필요한 area비례 차이 없음(선택한 sparse/tile 모델에 따라 directory 비용은 명시).
- complete caller projection trace는 작은/큰 페이지·budget 실패에서 동일하게 선행.
- 새 peak exact/−1 boundary 및 rejected allocation0.

나머지 malformed/순서/unsafe/frozen/descriptor 검사와 hard cap을 완화하는 근거가 되지 않는다. no-candidate fast path도 workspace 없는 기존 빈 DTO와 검증을 유지한다.

## 6. 필수 독립 oracle 묶음 제안

1. **작은 수동 golden:** 위 A/B/C·prefix/interleaved/suffix·private-only·triple·tile-boundary 반례의 정확 pair list/global pixels/eligible order를 literal로 고정한다. 먼저 후보 없는 기존 함수에서 양성/거부 전제를 확인한다.
2. **작은 grid 완전 이력 oracle:** production helper를 import하지 않는 시험용 단순 per-global-pixel 목록을 손쉽게 계산한다. 각 pixel의 모든 text 원 index와 nontext 원 index를 그대로 열거하고 원 adjacency·private core·full invalid connected component를 계산한다. 고정 seed/제한된 작은 support 조합으로 candidate와 비교한다. 새 sparse/tile mapping 알고리즘을 oracle에 복제하지 않는다.
3. **고정 dense baseline differential:** 기존 planner 원본을 frozen read-only baseline으로 사용해 충분한 budget에서 raw pairs/eligible/deep-frozen/거부 분류를 비교한다. baseline이 peak 때문에 실행되지 못하는 큰 페이지는 이 대조만으로 정답을 만들 수 없으므로 작은 golden/위치 변환 oracle을 함께 쓴다.
4. **위치·표현 metamorphic:** plain↔Uint32, sparse support 행 평행이동, 타일 경계 교차, page 크기 증가, paintId 숫자만 치환(원 순서 유지), disconnected component 추가를 각각 독립 적용. caller 원 순서 permutation은 semantics-preserving이라고 가정하지 않는다.
5. **allocation/visit oracle:** 작은 fixture의 projection, workspace directory/entry/tile, output 동시 생존 산식을 독립 표로 계산. 각 stage cap exact/−1, 실패 후 allocation0, typed/Map 반복의 청구 수를 확인. runtime heap/시간 숫자만으로는 부족하다.
6. **입력 접근 oracle:** Proxy descriptor trace, forbidden getter/iterator/ownKeys0, known index exactly1, 마지막 malformed/no-candidate 검사. failure trace를 수집하더라도 가상 key/index만 기록한다.
7. **genuine resource RED:** 큰 page(예:4000×4000)·수동 golden과 같은 소수 support로 원13area 할당만 실패하는 전제를 확인한 후 candidate의 고정 합리적 workspace 성공을 확인한다. pair가 없는 빈 input이나 다른 guard에 먼저 걸린 결과를 이 RED로 대체하지 않는다.

이 문서는 특정 sparse 자료구조를 승인하거나 구현 성공을 주장하지 않는다. planner 성공은 인증되지 않은 numeric candidate planning이며 실제 원문 glyph/source 권한·두 pass pixel 일치·최종25건 정상추출/성적·출결·세특 대조는 별도 gate다. 현재 예산 guard 하나가 사라져도 다음 peak/visit 제한이나 의미 검증 실패가 남을 수 있다.
