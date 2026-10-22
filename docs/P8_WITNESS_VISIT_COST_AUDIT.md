# P8 witness 방문 비용 독립 감사

2026-10-22. 공개 코드와 허용된 `work/p8-review/helper-witness-boundary-20261022.log`만 읽었다. 제품·테스트·기존 peak 문서를 수정하지 않았고 브라우저를 실행하지 않았다.

## 확인된 차단

native text calls/events는 양 pass 모두 353이며 baseline은 3,150,000 bytes의 opaque frame이다. witness 결과 처리 뒤 stats 검사의 visits가 원인이다. readBytes=9,451,620은 witnessReadLimit과 같고 peakBytes=15,925,550도 witnessPeakLimit과 같다. witness visits 2,579,215 + bridge compositionVisits 5,613,168 = **8,192,383**, 고정 8M보다 192,383 많다. 이 로그는 두 장부의 최종 합계이며 어느 순회가 192,383 이상 절약 가능한지까지 증명하지 않는다. cleanup borrowedReleased=true, retained=0이다.

helper와 core read를 통과한 것은 진전이지만 전체 정상 경로 성공은 아니다. 실제 자료의 planner LIMIT와 이 공개 full-form witness 차단은 별개다.

## 우선 후보: receipt.groups의 동일 immutable 배열 반복 접근 제거

`two-pass-pixel-bridge.ts` witness finish 소비부는 먼저 `receipt.groups.length`를 읽고, 이어 group마다 다시 `receipt.groups[i]`를 읽는다. `page-support.ts`의 groups getter는 매번 `access()`를 호출하고, access는 deep `guard()`를 수행한다. guard는 전체 members의 identity 순회와 마지막 pureIdentity 순회를 수행한다. 따라서 이 반복은 단순 JS 배열 접근이 아니라 group 수 G에 비례한 **실제 전체 manifest 재검사**다.

가장 작은 후보는 기존 fullRGBAEqual 검사를 유지한 뒤 `const actualGroups=receipt.groups`로 한 번 받은 frozen 배열을 length와 indexing에 재사용하는 것이다. 새 공개 API·proof cache·tuple 동등성 판정은 필요 없다. 각 group의 `groupId`, `checkedWitnessPixels`, `outsideWitness`, `status`, `differentWitnessPixels` getter는 기존대로 매번 access/guard를 수행한다. 반환 값은 closure의 고정 scalar이고 반환 배열 및 행은 frozen이다. 따라서 제거되는 것은 immutable 컨테이너를 다시 가져오는 호출이며, **각 증거 scalar를 소비하는 수명 검증은 남는다.** 배열 캐시를 외부로 내보내거나 다른 await/페이지/세션에 재사용하면 안 된다.

첫 fullRGBAEqual 실패의 short circuit도 보존한다. length가 다르면 즉시 거부하고, group당 exact ID/member/witness 계약과 font guard·마지막 stats 합산·closeWitness를 모두 유지한다. 배열을 미리 얻은 뒤 lease를 revoke해도 실제 scalar 조회는 여전히 실패해야 한다.

N=manifest member 수, G=group 수라 하면 기존 groups getter G+1회가 1회가 되어 **G개의 deep guard**가 실제로 사라진다. witness 장부의 절약은 최소 `G*(2N+3)` visits이며 실제로는 attributeSentinel의 width/height 문자열 검사 비용도 포함한다. identity의 `capture.live()` 안에서 수행되는 native/source 검사가 별도 composition 장부에 청구된다면 그 실제 호출 감소도 합계 절약에 포함된다. 다만 모든 live 검사가 native tracker 청구를 발생시킨다고 가정해서는 안 된다. 공개 로그는 N/G와 getter별 비용을 제공하지 않으므로 192,383을 넘게 절약한다고 단정할 수 없다.

## 다음의 순수 숫자 반복 후보

현재 `beginCapturedGroupWitnessObservation`는 이미 fullRGBA word 비교와 final/control opacity 검사를 한 pixel 순회로 합친 상태다. 여기서 `visit(pixels)`만 삭제하거나 before opacity 검사를 생략하는 안은 제외한다. before는 독립 baseline으로 쓰이며 최종 두 프레임 동등성과 다른 의무다.

1. **group member의 manifest 포함 검사:** 생성 시 정렬된 `ids` 전체를 각 member마다 처음부터 훑는다. ids/member의 strict increasing 검사를 유지하고, group별 monotone cursor 또는 charged binary search로 membership을 확인할 수 있다. 다만 group별 cursor도 이전 group으로 넘어갈 때 초기화해야 한다. 매 실제 비교/advance를 선청구하며 마지막 member가 manifest 끝에 있는 경우와 없는 경우를 검증한다. native 작업이 끼지 않는 private 숫자 영역이다.
2. **omission 대상 선택:** finish에서 group마다 전체 manifest를 재생하며 매 member마다 group.members를 처음부터 검색한다. 둘 다 정렬된 immutable ID이므로 group별 cursor 하나로 제외할 ID를 결정할 수 있다. 선택 비교를 줄일 뿐 **나머지 모든 paint의 실제 replay는 그대로**다. 재생 순서, clip/transform/property 적용, save/restore, native 전후 light/guard는 유지한다. count가 2인 group의 기존 최대 2N membership 비교를 대략 N+2로 줄이는 후보다. cursor 갱신/비교도 실제 비용을 청구해야 하므로 정확한 절약은 구현 뒤 계산한다.

이 두 후보만으로 192,383 절약을 보장할 수 없다. group당 replay는 다른 member를 생략한 별개 이미지 생성이므로 동일 결과라고 가정해 건너뛰면 안 된다. group ID 중복 검사의 Set 전환은 metadata/lookup 비용까지 추가되는 다른 최적화이므로 최초 최소안에서는 제외한다.

## 삭제하면 안 되는 경계

- guard의 identity와 pureIdentity 순회 사이에는 native size/context/attribute 조회가 있다. 그 조회가 revoke/resize/reentry를 일으킬 수 있으므로 같은 member를 두 번 본다는 이유로 합치면 안 된다.
- replay의 light는 clip, property getter/setter, paint, restore와 같은 외부 실행 경계를 닫는다. native 실행을 그대로 두고 검사 횟수만 줄이는 것은 이번 후보가 아니다.
- 반환 scalar getter의 access를 제거하거나 mutable DTO로 바꾸지 않는다. stats의 최종 공유 8M 검사와 witness 자체 limit도 유지한다.
- 처음부터 고정 8M를 witness와 bridge에 각각 허용하는 별도 pool, 이미 청구된 visits 환급, boolean 성공 주입, 읽기/opacity 검증 생략은 금지한다.

## 최소 선테스트와 계측 순서

1. 공개 full-form normal의 원래 native baseline/두 pass/frame/consumer 결과/cleanup을 유지한 상태에서, readonly sideband로 `finish()` 반환 직후와 각 consumer 구간 뒤의 witness.stats.visits 및 compositionVisits를 분리 관측한다. groups getter/access 호출 수와 실제 guard/native getter 호출 수, N/G도 숫자로 기록한다. getter별 원문/폰트/실자료는 기록하지 않는다. stats 조회 자체는 현재 pure snapshot이며 결과 승인에 사용하지 않는다.
2. 같은 실제 receipt로 frozen groups를 한 번 읽어 length와 indexing을 반복해도 추가 guard가 생기지 않고, 각 scalar 접근에는 guard가 여전히 생기는지 확인한다. 기존 소비에서 groups getter G+1회, 후보에서 1회가 되는 실제 호출 대조를 비용 회귀로 고정한다. 단순 최종 stats 감소만으로 승인하지 않는다.
3. 배열을 얻은 뒤 source revoke/dispose/resize, 다음 scalar guard 내부에서 reentry/외부 getter 변조를 넣으면 거부해야 한다. last-group에서 실패할 때 앞서 얻은 local flags가 결과 proof로 publish되지 않아야 한다. 원래 ID/순서/member mismatch 및 covered/unknown/outsideWitness 거부도 유지한다.
4. 순수 membership 후보는 정렬·중복·누락·최초/마지막 ID, 서로 떨어진 두 member, 비연속 manifest ID를 포함한다. 독립 native omission RGBA와 group receipt를 기존 결과와 대조하고, 제외하지 않은 paint replay 횟수·순서가 같음을 실제 native hook으로 확인한다. 작은 fixture는 이 계약용이며 full-form을 대체하지 않는다.
5. 최종 gate는 동일 공개 full-form의 `witness.stats.visits + compositionVisits <= 8_000_000`, 고정 read/peak, 전체 결과 및 기존 marker/mode2 회귀다. 192,383 초과만 없애면 끝이라는 주장을 하지 않는다. 이후 남은 작업의 청구나 소비자 거부가 있으면 별도 기록한다.

우선 구현 분담은 bridge의 immutable groups 컨테이너 재사용 하나로 제한하는 것이 가장 작다. 실제 비용 계측으로 절약량과 경계 보존을 확인한 뒤, 부족한 경우 순수 숫자 membership 중복 제거를 별도 선회귀로 진행한다. 현재 감사는 안전한 후보와 증명 조건이며 실행 성공 보고가 아니다.


## 재사용 구현 후 공개 native 결과와 membership 선테스트 (2026-10-22)

허용된 `work/p8-review/font-and-container-first-fixed-20261022.log`의 container 세 사례만 읽었다. normal은 독립 native baseline과 양 pass frame equality, 실제 finish receipt, groups getter 1회 및 모든 scalar 소비에 도달했지만 FULLFORM_GATE에서 `PDF_TWO_PASS_PIXELS_NOT_VERIFIED`로 실패했다. 첫/마지막 group resize는 실제 750→751 변경 후 다음 scalar가 반환되기 전에 거부됐고 borrowed 해제/retained 0이 기록됐다. font 사례는 이번 분석 범위에서 제외했다.

이번 실제 receipt의 N은 **640**, G는 **6**이다. native text call 353을 manifest member N으로 대입하면 안 된다. group당 두 member이며 witness counts는 46, 33, 91, 89, 36, 24다. finish 직후 visits=2,530,195, 마지막 scalar 뒤 visits=2,571,475로 소비 단계가 41,280을 썼다. 이는 fullRGBAEqual 1 + groups 1 + scalar 5×6 = **32회 access × 1,290**과 정확히 같다. 각 정상 scalar는 실제 identity 640회와 pureIdentity 640회를 유지했다.

앞서 기록한 witness 2,579,215와 비교하면 **7,740=6×1,290** visits 감소다. 따라서 동일 컨테이너 재조회 여섯 번의 제거가 실제 순회 감소로 관측됐다. 다만 새 로그에는 최종 compositionVisits가 없다. 이를 과거 5,613,168과 그대로 더한 8,184,643 및 초과 184,643은 **composition 비용이 같다는 조건부 계산**이지 새 실측 합계가 아니다. 새 실패가 다시 같은 최종 stats 경계라는 것도 외부 오류 코드만으로 단정할 수 없다. 다음 진단에는 finish 직후/마지막 scalar 뒤/witness 최종 stats 경계의 두 장부 값을 함께 남겨야 한다. visits나 반환값은 변경하지 않는다.

### 숫자 membership만으로 해결할 수 있는 크기의 한계

현재 6개 group 각각 2개 member를 생성 시 manifest에서 선형 검색한다. 이 부분의 기존 비교는 최대 `6×2×640=7,680`회이므로 모든 비교를 공짜로 없애도 7,680 이상 절약할 수 없다. 실제 새 검색도 비용을 청구하므로 절약은 그보다 작다. manifest rank를 로그에서 제공하지 않아 정확한 기존 검색 비용은 확정하지 않는다.

omission의 기존 제외 판정은 group당 manifest의 한 첫 member만 1회, 나머지는 2회 비교하므로 `6×(2×640−1)=7,674`회다. sorted cursor는 매 실제 검사/advance를 청구한다는 전제에서 약 `6×(640+2)=3,852` 수준의 후보이며, 정확한 차이는 작성한 루프의 종료/범위 검사 비용까지 정해야 한다. **두 membership 순회 전체의 기존 비용 합 자체가 15,354 이하**다. 따라서 이 두 최적화가 조건부 남은 184,643을 해결한다고 주장할 근거는 없다. 이는 안전하고 작은 작업 감소 후보이며 전체 목표를 대신할 수 없다.

### 최소 독립 선테스트안

새 제품 API 없이 기존 public native witness 하네스를 사용한다. 처음에는 생성 시 membership보다 **omission 제외 판정의 sorted cursor 한 곳만** 바꾸도록 범위를 좁히는 안을 권한다. 실제 replay count/order와 증거를 보존한 채 숫자 검색 횟수만 줄이는지 분리하기 쉽다.

1. 동일 페이지/paint sequence/그룹 witness 영역으로 실제 native control과 omission을 만든다. manifest는 증가하지만 비연속 ID, group members는 앞·중간·끝에서 떨어진 두 ID를 사용한다. 모두 원래 capture token이 있는 합법 양성이고 exact whole RGBA/각 omission witness 결과를 먼저 확인한다. 그룹이 모두 unknown인 경우와 실제 difference가 있는 경우를 분리한다.
2. readonly 계측은 omission member선택 구간 시작/끝 visits와 **실제 숫자 equality/advance 실행 수**를 기록한다. 원래 nested 검색 비용 `Σ(2N−1)`가 관측된 뒤, 새 단일 cursor의 명시 비용 상한을 요구하여 genuine performance RED로 만든다. 최종 stats만 낮아졌다고 통과시키지 않는다. 입력 길이를 키울 때 pixel/read/paint 상태를 고정해 다른 반복비용과 분리한다.
3. 각 group의 native replay는 원래 manifest에서 정확히 두 ID만 제외한 순서와 같아야 한다. 특히 첫/마지막 member, 인접/비인접 member, 서로 다른 group의 cursor 초기화를 검사한다. subset 검색을 생략해 없는 ID가 묵인되거나 group 간 cursor가 이어지는 mutation은 실패해야 한다.
4. 생성 단계의 기존 음성(중복/내림차순 member, manifest에 없는 ID, 빈 witness/범위 밖 pixel, accessor/typed-brand 위반)을 유지한다. native paint/clip/save/restore/resize/revoke 경계에서의 guard도 기존대로 실행되는지 관측한다. cursor가 줄이는 것은 private ID 비교뿐이다.
5. 생성 시 membership 검색까지 후속 최적화하면 별도 생성 구간 비용 회귀를 추가한다. binary search라면 각 중간값 비교를 청구하고, monotone cursor라면 group별 초기화와 모든 advance를 청구한다. bytes/copy/정렬/manifest authenticity 검사는 그대로다.

고정 8M/read/peak와 공개 full-form 최종 성공 gate는 계속 유지한다. 숫자 membership 테스트가 통과해도 normal FULLFORM_GATE 실패는 미해결로 남긴다. 더 큰 비용 범위를 선택하기 전 새 최종 두 장부 및 실제 지배적인 반복 구간을 먼저 계측해야 한다. 이 절은 선테스트 제안이며 제품·기존 테스트·브라우저 변경이나 실행 결과를 추가로 만들지 않았다.
