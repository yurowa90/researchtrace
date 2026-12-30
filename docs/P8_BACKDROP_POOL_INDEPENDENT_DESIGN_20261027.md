# After-RGBA 보관 수명: 독립 후속 설계

**결론: 현재 API/소비 순서를 그대로 둔 단순 lazy streaming은 안전한 최소 변경으로 권고하지 않는다. 우선 후보는 RGBA 소유권을 바꾸지 않고, 비활성 backdropPool 예약 수명만 실제 candidate 구간에 맞추되 원 planner/sparse/witness 선택을 보존하는 안이다(§7).** 조기 exact-equal after 공유안(§3)은 총괄의 공개 가상 후속 mutation 차등 반례가 확인되어 이번 채택안에서 제외한다. §3·§6은 검토 이력과 거부 근거로 남긴다. backdrop lease도 구현 GO가 아니며 공식 설계·공개 선테스트·총괄 RED 절차가 먼저다.

입력: 공개 `lib/trace/record-extract/two-pass-pixel-bridge.ts` SHA `2044b02a5a7bb043b65611a65dded78c6bc4f13c2411e36e16afcbee7fa6fbb5`, sparse SHA `7779dc9cca25d76f059940277f79aa915c2753d31390d10cb17aa8cd72be1025`, 관련 공개 시험. 저장소 `~/orca/workspaces/researchtrace/trace-p8-post-collection-ledger`에서 읽었다. 실제 값/분포/원문은 입력받지 않았다. 총괄의 현재 거부 위치 안내는 검토 대상 선택에만 사용했고, 현재 pixel 수나 절감량을 추정하지 않았다. 이 담당은 실행·제품/시험/docs 수정·모델/브라우저/실자료 접근·커밋 없이 이 `/tmp` 문서만 작성했다.

## 1. 현재 수명과 회계: “불필요한 복사”로 단정할 수 없는 이유

bridge :596–615 `read()`는 check → `charge(w*h*4)` → `reserve(w*h*4)` → context.getImageData(...).data → check 순서다. data를 여기서 새로 복제하지 않는다. getImageData/check가 throw하면 해당 reserve만 반환하고 같은 error를 재throw한다. reserve 실패 전에 read debt가 증가하는 현행 순서도 의도적으로 보존해야 한다.

pass1의 before(:923–956)는 support를 덮는 정렬된16×16 block마다 before read를 수행한다. occupied key당8, tile당64 metadata, before array 길이를 borrowed에 누적하고 실제 native paint를 기다린다. 일반 block의 한 RGBA는 최대1024B지만 block 수와 총량은 이 검토에서 모른다. before는 native paint 이전 상태이므로 paint 이후 canvas에서 다시 얻을 수 없다.

after(:1031–1221)의 원 소비 순서는 다음과 같다.

1. 기존 모든 tile의 after RGBA를 읽어 보관하고 각각 borrowed 증가(:1034–1036).
2. backdrop가 있으면 receipt.finish, covered Map, D의 before/after 대조 및 영역 밖1pixel tile 추가(:1039–1098). covered tile의 두 배열은 실제 receipt와 값이 같은지 검증된다.
3. marker backdrop 처리/close, support/D overlap 방문, 모든 tile의 changedPixels 집계(:1100–1175).
4. effects 행 추가 후 **하나의 전체 paint packet**을 sparse.push(:1176–1192)에 전달. sparse는 tile의 before4→after4, continuity/coverage/D/alpha를 모두 검증하고 paint 단위 commit한다.
5. earlier-text history, marker group finish 검증 후 `release(pending.borrowed)`(:1218), pending 제거·paintAt 증가.

즉 after bytes는 backdrop·effects·sparse의 다중 소비자에게 필요하다. before/after는 시간상 다른 실제 관측값이며, 두 배열이 존재한다는 것 자체가 동일 데이터의 중복 복사를 뜻하지 않는다. sparse의 private changed-pair ledger 또한 별도 검증/영구 origin 처리 목적이며 bridge의 RGBA array를 그대로 복사한 frame이 아니다.

imagePeakPool/ imageSnapshotPool(:369–370, :553, :798–814), capture/source leases, 실제 image resource ticket 및 snapshot은 별도의 보유분이다. after 배열 거부를 해결하려고 이 pool을 먼저 반환하거나 source bitmap을 RGBA 대신 빌려 쓰는 것은 소유권·동일 프레임 검증을 깨뜨린다. 이번 후보는 image authority/capture/bitmap/video-frame 수명을 건드리지 않는다.

firstFrame과 verification.final의 모든 byte 비교(:2395–2400), sparse.finish(finalRGBA), finalFrameVerified, assessment copy의 선청구 후 sparse dispose(:2404–2421)는 그대로 필요하다. 최초 흰 배경 검증(:1325–1329)도 유지한다. native pristine RGBA와 원문/등록된 reader 검증을 부분 pixel 성공으로 대체하지 않는다.

## 2. 왜 단순 streaming/조기 free는 막히는가

- after 읽기를 sparse의 getter/iterator까지 미루면 원래 먼저 실행되던 read cap/native read 실패가 backdrop/effect/coverage 실패 뒤로 이동할 수 있다. sparse가 before/after를 조회할 때 bridge allocation/canvas callback까지 실행되어 새 reentry 경로도 생긴다.
- sparse.push를 tile마다 나누면 같은 paint source를 반복 제출하고 support/D coverage·cursor·assessment·origins commit을 나눈다. 현재 public API는 paint atomicity를 요구하므로 API 계약 변경 없이 가능한 방법이 아니다.
- effects를 먼저 tile별로 계산해 after를 버리면 sparse/backdrop에서 다시 필요하다. 재-read는 READ_LIMIT과 실제 canvas snapshot/read 순서를 바꾸며, effects의 visitEffect를 일찍 호출하면 원 resource failure 우선순위도 바뀐다.
- iterator로 tile를 한 번씩 빌려주는 방식은 sparse가 numeric ArrayLike를 받을 수 있다는 이유만으로 전체 bridge 소비 순서까지 해결하지 않는다. 실제 backdrop D는 기존 tile에 임의 offset으로 접근한다. D validation 및 marker receipt를 뒤로 미루는 변경은 이번 최소 범위 밖이다.
- before bytes를 덮어 after 저장공간으로 재사용하면 backdrop의 원 before 대조와 sparse continuity가 사라진다. 실제 paint token/최종 frame 또는 앞선 sparse.latest가 before snapshot을 대신한다는 새 source API는 가정하지 않는다.

전체 소비자 fusion/새 transactional sparse API는 별도 큰 설계다. 이번 거부 한 지점을 해결하기 위해 그 확장을 제안하지 않는다.

## 3. 가장 좁은 조건부 후보: exact-equal after 보관 공유

현재 모든 tile의 eager after 읽기 순서와 `read()` 자체를 유지한다. 읽기 성공 뒤 해당 before/after가 안전한 private 고정 snapshot임이 **기존 공개 경로로 입증된 경우에 한해**, 길이와 모든 byte가 동일하면 after 참조를 before로 바꾸고 방금 얻은 별도 after allocation 참조를 버린다. 다른 tile·다른 paint·image source·final frame과는 공유하지 않는다. 한 byte라도 다르면 원 배열을 그대로 보관한다. sparse 입력 API·geometry·source는 바꾸지 않는다.

회계의 최소 소유권 계약:

- 원 read는 after 전체 bytes를 먼저 선청구한다. “같을 것”이라고 reserve를 생략하지 않는다.
- 반환된 after를 성공적으로 보유했다는 사실과 borrowed 계정 반영 뒤에만, 완전 동일 판정 및 참조 교체를 수행한다.
- 원 after 보관이 실제로 제거되었을 때 `release(afterBytes)` 및 borrowed에서 같은 afterBytes 차감이 각각1회다. before의 기존 charge는 유지된다. alias된 두 참조의 길이를 합해 최종 release하면 double refund이므로 금지다.
- 다른 after read에서 실패해도 이미 완료한 공유분의 credit은 원 고유배열 소유량과 맞아야 한다. read가 reserve에서 거부되었거나 getImageData/check 도중 release한 bytes를 또 반환하지 않는다.
- 새 early equality loop에서 원 visitEffect를 호출하지 않는다. 원 effects 방문·changedPixels 계산은 원 위치에서 수행한다. 추가 private 비교의 최악 작업은 원 after bytes 수에 비례하며 physical read charge/원 effectVisits를 바꾸지 않는다. 이를 무제한 작업 또는 CPU 동일성으로 표현하지 않는다.

**아직 충족되지 않은 안전 전제:** 현재 bridge의 `read()`는 `context.getImageData(...).data`를 그대로 반환한다. 이 한 함수만 읽어서는 외부 wrapper가 data 참조를 보유할 수 없는지, 이후 native/backdrop/marker callback이 그 byte를 변경할 수 없는지 증명되지 않는다. 실제 typed-array brand는 “나중에 외부에서 못 바꾼다”는 증거가 아니다. shared/resizable/detachable backing store, 가짜/proxy ArrayLike·length getter, 서로 겹치는 views도 단순 `instanceof`만으로 처리하면 안 된다. 기존 정상 입력을 새 검증으로 임의 거부하지 않으며, 소유권 근거가 없는 경로는 원 보관 방식이어야 한다. provenance를 증명할 기존 경로가 없으면 최적화 적용 자체를 보류한다; 새 authority API를 만들어 해결됐다고 가정하지 않는다.

중요한 가상 반례 전제: tileA before/after가 읽는 순간 같아 조기 공유한 뒤, tileB getImageData 또는 backdrop callback이 자신이 보유한 원 tileA.after 참조의 한 byte를 바꾼다. 원본은 이후 consumer에서 A의 변화를 관측하는데 후보는 버린 after 대신 before를 읽어 변화를 숨길 수 있다. 반대로 외부가 before를 바꾸면 후보는 before/after를 동시에 바꾼 것처럼 보일 수 있다. **그 경로가 기존 source/native 검증에서 이미 거부되는지 공개 시험으로 확인해야 하며, 통과 가능한 경로라면 조기 공유안은 차단된다.** 이 반례는 아직 실행하지 않은 조건부 검증 사례다.

## 4. 메모리 증명과 개선의 한계

원본의 i번째 after read 직전 resident를 `R_i`, 이전에 완전동일·안전한 snapshot으로 공유한 after bytes 합을 `Q_i≥0`라 하면 후보의 같은 지점은 `R_i−Q_i`다. i번째 read의 원 charge/reserve request `b_i`는 그대로이므로 read transient도 원본보다 커지지 않는다. 그 tile이 다르면 Q는 유지, 같으면 읽기를 마친 뒤 Q가 b_i만큼 증가한다. 새 buffer/Map/bitmap을 만들지 않는다는 전제에서 이후 모든 공통 reserve/free도 같은 Q 차이를 유지하고, pending 최종 cleanup 후 차이는0으로 돌아온다.

이는 logical retained-buffer dominance이며 GC/RSS 즉시 감소를 뜻하지 않는다. 현재 실패한 첫 after reserve 이전에 공유할 수 있는 tile가 없었다면 이 후보는 그 실패를 넘을 수 없다. 이전에 읽은 unchanged pixel이 많다는 것도 **완전동일 tile**가 있다는 증거는 아니다. 실제 분포·성공 가능성은 여기서 모른다.

순수 streaming이 가능하다고 가정하면 before 총량 B + after 최대tile b_max로 낮출 수 있겠지만, 현재3단계 소비자와 오류순서를 해결하지 못했으므로 이 수치는 승인된 구현의 메모리 증명으로 사용할 수 없다.

## 5. 최초 실패·cleanup 보존 및 공개 선테스트 gate

원본 실패 순서에서 earliest reserve/read/native error, backdrop mismatch, effectVisit cap, sparse validation 순서를 분리해 확인한다. 새 private 비교는 callback 없는 값 조회여야 하고 새 오류를 앞당기지 않아야 한다. 충분한 cap 및 원본 수락/동일 거부 경로는 error code·원 producer의 resource attribution·byte/native call 순서가 같아야 한다. 메모리 절감으로 원 reserve LIMIT을 넘는 경우에는 이후 원 검증의 성공/거부가 드러날 수 있으나 오류를 삼키거나 default 성공으로 바꾸지 않는다.

현재 after의 `release(pending.borrowed)`는 정상 경로 끝이고, `read()` 실패는 자기 allocation만 반환한다. 다른 오류는 run/observePage의 finally(:1540, :3063 이후)에서 helper/backdrop/witness/image authority/sparse/support/capture/source leases를 정리하고 page invocation을 종료한다. pending 모든 bytes가 예외마다 개별 release되는 것처럼 보고하면 안 된다. 새로운 per-paint try/finally를 도입한다면 기존 read catch와 중복 반환, cleanup throw가 첫 resource/native error를 덮는 문제, 이미 종료된 lease 반환 순서를 별도 계약으로 검토해야 한다. 단순 보관 공유만으로 전체 cleanup을 재작성할 필요는 없다.

필수 공개 선테스트(작성·실행 전 제안):

1. **원본 거부 지점 premise:** 여러16px tile의 알려진 가상 before/after에서 앞 tile는 완전동일, 뒤 tile는 changed. 낮춘 공개 stage cap이 실제 after read reserve를 거부하며 현재 tile의 native getImageData는0회임을 source-frame/원함수 계측으로 확인한다. 후보가 앞의 중복 보관만 반환해 진행하는 capability RED를 만든다. 원본 first-after reserve 실패 또는 모두 changed control에서는 같은 cap 실패가 유지되어야 한다.
2. **정확성 control:** 모든 byte 동일/첫·마지막 RGBA channel만 다름/alpha만 다름/가장자리 작은 tile, 많은 unchanged pixel에1changed인 tile. 첫 일치 몇 byte만으로 공유하면 실패해야 한다. effects.changedPixels·sparse paints/origins·sourceSlot·최종 pristine RGBA를 충분한 cap에서 원본과 대조한다.
3. **mutable/escaped-view 반례:** 위 tileA 후속변조, shared backing/overlap/detach/proxy/length getter를 실제 허용 경로에서 시험한다. 원본이 source guard로 먼저 거부한다는 premise 없이 candidate 성공을 안전하다고 보지 않는다. fallback이면 원본 byte/read/error 순서가 그대로여야 한다.
4. **backdrop/image:** covered D의 before/after mismatch, 밖의1pixel D 추가, marker clip/body 검증, bitmap/interpolate 변조 및 video-frame/direct source path를 유지한다. 공유가 receipt 불일치를 가리지 않는지 확인한다. image/capture pool·source lease는 조기 반환0이어야 한다.
5. **fault/cleanup:** 첫·중간·끝 after read에서 charge LIMIT/reserve LIMIT/getImageData throw/abort/dispose, 이후 backdrop/effect/sparse 실패를 주입한다. reserve 성공 전 refund0, read catch가 반환한 bytes 재반환0, 공유 after 반환1, 정상 pending 반환이 고유 allocation 합과 일치, 실패 뒤 partial result0 및 다음 invocation 정상성을 검사한다. source/native error의 producer attribution도 보존한다.
6. **current regressions:** `tests/browser/two-pass-pixel-bridge.test.mjs:33`의 initial/final/same-missing-pixel/trace/abort/image resource faults, `bridge-sparse-lifetime-budget.test.mjs:469` 이후 final verification→owned copy→pool release, `observed-read.test.mjs:77` 공개 closed reader/외부request0를 보완 실행한다. 기존 파일명이나 과거PASS만으로 새 after 수명이 검증됐다고 하지 않는다.

공식 선설계에서 먼저 소유권 전제를 판정하고, 공개 선테스트→총괄의 실제 premise/RED→명시적 커밋 이후에만 최소 구현을 결정한다. 소유권/오류순서 증명 없이 lazy read나 alias를 바로 구현할 근거는 현재 없다. 실제 문서나 새로운 관측 숫자를 외부/하위 검토에 전달할 필요는 없다.

## 6. 공식 설계에 넘길 alias안의 추가 반례·필수 증거

총괄 추가 질문에 대한 판단: 실제 native Canvas2D read를 **기존 계약으로** 증명할 수 있다면 private snapshot 전제를 정립할 여지는 있다. 하지만 현재 bridge는 dynamic `context.getImageData(...).data`를 호출하며, 이번에 읽은 코드에는 그것을 특정 private intrinsic read와 동일함으로 연결하는 증거가 없다. page-support의 별도 observer가 `Reflect.apply(owner.readFrame,...)`로 읽는다고 bridge의 이 호출까지 자동 인증되는 것은 아니다. native function identity, 해당 호출의 반환 객체 비노출, backing buffer의 공유/외부 mutation 부재를 각각 확인해야 한다. 새 source API나 새 authorization을 가정하지 않는다.

단순 copy를 만든 뒤 alias하는 안도 안전성 문제를 자동 해결하지 않는다. 원본이 나중에 관측하던 외부 mutation을 조기 copy가 고정하여 old ERROR를 숨길 수 있다. 그런 차용 경로는 원래 동작 fallback을 유지하거나, 별도로 합의한 reject-guard 계약과 선테스트가 있어야 한다. typed brand/한 번의 equality/현재 bytes만으로 구분할 수 없는 외부 alias는 정적 소유권 증거가 필요하다.

**모든 after read가 끝난 뒤 dedup하는 안은 현재 after-reserve 실패를 개선하지 못한다.** 실패한 read 이전에는 반환 가능한 after가 없기 때문이다. 현재 실패를 겨냥한 alias안은 각 성공 after 직후에 공유해야 하므로, 후속 callback mutation 반례가 핵심이 된다. before 총량+after 한 타일만 유지하는 streaming도 backdrop/effects/sparse의 다중 순회 때문에 §2의 문제를 그대로 가진다.

## 7. 우선 검토할 별도 후보: 비활성 backdropPool lease

### 7.1 코드에서 확인한 lifetime

현재 bridge :2012–2017는 선택된 candidate 전체의 read allowance `candidateCount*pageBytes*6`을 먼저 charge하고, `P=pageBytes*19+4096+backdropReferenceLimit`를 일괄 reserve한다. P는 :2364–2366의 run1 종료까지 유지된다. 반면 backdropSupport/Observation은 candidate paint의 before :958–998에서만 생성되고, 해당 after의 receipt.visit·marker 검사가 끝나면 :1146 `closeBackdrop()`에서 dispose된다. 비candidate paint에는 실제 backdrop 객체가 없다. 이 차이는 공개 코드로 확인했지만 현재 실제 거부 paint가 어느 종류인지는 모른다.

총괄이 요청한 helper 수명 확인을 위해 공개 `page-support.ts`의 관련 부분만 추가로 읽었다. `beginActualBackdropObservation`(:2068 이후)은 실제 context/backing, B/U/C/A·scratch·결과 배열의19배 envelope를 선검사한다. cleanup(:2131 이후)은 frames/결과 배열 참조를 없애고 receipt 등록을 삭제하며 scratch를 release하고 retained=0으로 만든다. dispose(:2384)는 idempotent phase 전환 뒤 cleanup한다. `observePageSupport` dispose(:1584)는 receipt 등록·capture map·배열 참조를 제거하고 retained를 반환한다. 실제 D 값을 bridge가 복사한 `actualBackdropChanges` 및 추가 tile/marker 데이터는 각각 기존 pending/marker charge 아래에 남으므로 P와 함께 무상 반환하면 안 된다.

receipt의 숫자 배열이나 getter를 P 반환 후 새 용도로 보관하지 않아야 한다. 현재 bridge는 receipt를 visit/marker 비교에 사용한 뒤 close하고, 다음 effects/sparse에는 별도로 청구한 D 목록과 tile만 넘긴다. source paint/capture lease·actual canvas는 원 pass/source 수명을 유지하며 이번안에서 dispose하지 않는다.

### 7.2 처음부터 reserve를 미루는 단순안의 증명 공백

2017 reserve를 그냥 지우면 이후 `planner workspace=min(PEAK_LIMIT,maxPeak-resident)`(:2142), sparse `available` 및 pool(:2276–2305), run1 witness finish hint/selected allowance(:1353/:1371–1378)가 커진다. 그 결과 다른 pool이 여유를 소비해 candidate active 직전 P를 다시 예약할 수 없거나 planner 작업/선택이 달라질 수 있다. **P를 덜 보관한다는 사실만으로 전체 peak dominance/원본 성공 보존을 증명할 수 없다.** read charge6P(페이지 byte단위)와 그 실패 시점도 변경하지 않는다.

### 7.3 더 좁은 제안: setup은 동일, run1의 inactive 구간만 반환

공식 설계에서 우선 검토할 최소형은 :2017의 초기 reserve와 모든 planner/sparse pool 선택을 그대로 수행하고, sideband 준비가 끝난 **run1 시작 직전**에만 inactive P를 반환하는 것이다. 그 뒤 candidate의 before에서 support/observation을 만들기 직전 전체 P를 재acquire하고, receipt 소비 및 양 객체 dispose 완료 뒤 P를 반환한다. run1 말미/outer finally는 실제 held 양만 반환한다. 기존 maxPeak/read/visit limits와 helper 내부 budgets는 같다.

고정 산정 이후에도 witness finish가 동적으로 headroom을 읽는다. 가장 좁은 검증 후보는 **witnessGroups가 비어 있는 invocation에만 수명 단축**, witnessGroups가 있으면 현행 일괄예약 수명을 그대로 유지하는 안이다. 이는 source가 이미 선택한 내부 그룹 상태에 따른 보수적 fallback이며 새 caller/source API가 아니다. 모든 invocation에 적용하려면 witness hint가 원래 P를 포함한 budget을 사용하도록 별도 shadow/headroom 증명이 필요하다. 우선형은 그 확대를 하지 않는다.

P의 nominal amount와 현재 실제 보유량은 분리해야 한다. `backdropPool!==0`는 현재 config 존재 의미이므로 그대로 held 여부로 쓰면 double release가 생긴다. candidate가 겹치지 않음은 기존 pending/active observer 조건으로 확인하고, acquire 성공 직후 held를 기록한다. acquire 실패는 helper allocation0·refund0이어야 한다. 이미 dispose된 inactive state의 중복 close는 refund0이다.

close는 observation dispose와 support dispose를 모두 시도하고, 실제 보유 resources가 해제되었음이 보장된 뒤에만 refund한다. 현재 closeBackdrop는 observation의 finally에서 support를 dispose하지만 support.dispose가 throw하면 support reference clear까지 도달하지 않을 수 있다. 따라서 “finally니까 무조건 P 반환”은 안 된다. helper cleanup의 예외 시 자원 보유 여부·terminal cleanup 및 최초 오류 precedence를 선테스트로 고정해야 한다. 새 cleanup throw가 기존 read/resource error를 임의로 대체하지 않아야 한다.

### 7.4 조건부 메모리 증명과 효과 경계

planner/sparse allocation 및 나머지 동작이 동일하다는 전제에서, run1 inactive에는 `newResident=oldResident−P`, candidate active에는 reacquire 후 `newResident=oldResident`다. helper 종료 후 양객체를 dispose한 뒤 다시−P가 된다. run1 최종 정리 이후 두 버전 resident가 다시 같아진다. 기존 성공 경로에서 active acquire 시점에는 원본이 이미 P를 보유했으므로 정상 cap을 더 요구하지 않는다. RGBA arrays를 alias/copy/재-read하지 않으며 byte/source/receipt 검증은 그대로다.

초기 일괄reserve와 setup peak를 유지하므로 그 단계의 거부는 개선하지 않는다. 현재 실패 paint가 active backdrop candidate라면 after read 시 P를 원본과 같이 보유하므로 이 지점의 개선을 보장하지 않는다. 반대로 inactive 구간의 거부는 P 여유로 넘어갈 가능성이 있지만 실제 해당 여부는 관측하지 않았다. witness fallback이면 그 invocation에는 개선이 없다. 이 조건부 효과를 일반적인 실제 PDF 성공으로 표현하지 않는다.

### 7.5 최소 공개 선테스트와 구현 gate

- **inactive genuine RED:** 후보 stroke가 존재하되 그 전/사이의 비candidate paint에서 after reserve가 거부되는 가상 page. 원본 P가 실제 held이고 observer/support는 inactive라는 premise, read/native tile trace·정확 cap, 후보의 동일 결과를 확인한다. actual 실패 원인을 이 fixture와 동일하다고 추정하지 않는다.
- **active control:** 같은 크기의 candidate paint에서 after reserve 거부를 일으켜 P held 유지·원본 같은 거부를 확인한다. candidate1개/연속2개/사이에 비candidate를 넣어 acquire/release가 paint별1회이며 동시에 두 lease를 갖지 않는지 검사한다.
- **budget selection parity:** setup의 planner workspace·plan/visits·sparsePool을 원본과 exact 비교한다. witnessGroups nonempty는 원본 scheduling/lease/read/error와 exact fallback이어야 한다. sparse cap이나 read budget이 몰래 커지는 후보는 실패시킨다.
- **receipt/lifetime:** 실제 backdrop.observe→finish→visit의 binding·before/after mismatch·outside-D tile·marker clip/body 거부 유지. dispose 후 receipt access 실패, private retained0, scratch release, support receipt revoke를 확인하고 bridge D/tile/marker 소유 데이터는 P와 함께 반환되지 않음을 검사한다.
- **faults:** P acquire 거부, support 생성 실패, observation 생성/finish/visit throw, abort/dispose, observation 및 support dispose throw, 중복 close/outer finally를 각각 주입한다. helper가 없는 reserve 거부를 cleanup 성공으로 과장하지 않고, 원 최초 resource/native error와 cleanup 우선순위를 별도 기록한다. 성공 lease만1회 반환하고 실패/미획득/중복 반환은0.
- **pristine 통합:** 기존 public PDF/native image/before-after/최종 frame/closed reader 검증은 unchanged여야 한다. read charge6page/candidate는 setup에서 기존대로 유지하고 source/native ownership·image pools는 손대지 않는다.

### 7.6 추가 교차검토: witness 두 hint의 idle shadow

총괄은 같은 실제 거부에서 backdropObservation/support는 undefined인데 nominal backdropPool>0이 유지된 것을 로컬 resource-only 관측으로 확인했다고 보고했다. 원문·자원 raw값은 전달받지 않았고 이 담당의 직접 관측도 아니다. witness 여부는 여전히 unknown이다. 이것은 유휴 예약 후보를 검토할 근거지만 향후 수락·절감량·다른 거부 소멸을 입증하지 않는다.

공개 source에서 `maxPeak-resident`를 사용하는 모든 위치를 확인했다. setup 이후 run1 중 적응적으로 예산을 **선택**하는 곳은 witness의 초기 finishExtraHint(:1353)와 selectPeakLimit 내부 available(:1371) 두 곳이다. planner(:2142)/sparse available(:2276)는 setup에서 원 P를 유지하면 이미 같은 값으로 결정된다. reserve(:505)는 실제 현재 live budget 검사이므로 shadow를 섞으면 안 된다. support 관측의 maxPeak-resident(:1581)는 첫 run 이후/P 초기예약 이전 단계이며 이 수명 변경의 영향을 받지 않는다.

따라서 현재 source에 한정하면 두 witness hint를 다음의 **선택용 가상 resident**로 계산하는 방식이 조건부로 충분하다.

- 원본이 P를 계속 보유했을 run1 window 안이고, 후보의 실제 backdrop held가0이면 `selectionResident=resident+P`.
- 실제 active held가P이면 `selectionResident=resident`.
- setup 전/후, run1 종료 및 원본 P 반환시점 이후에는 idle shadow0. nominal P, 실제 held, 원본 P lifetime window를 혼동하지 않는다.
- 두 hint에서만 headroom=`maxPeak−selectionResident`를 사용한다. 실제 reserve/release/read debt/peak에는 shadow를 넣지 않는다. `finishExtraHint` 상한·selectedFinishExtra half-headroom 산식·후속 실제 reserve 재확인은 원식 그대로다.

정상 paired 경로에서 inactive에는 candidate resident=old resident−P이므로 selectionResident가 old resident가 되고, active에는 actual reacquire로 이미 같아진다. 그러므로 witness가 선택하는 extra, 실제 retained lease와 release 순서를 원본과 같게 유지할 수 있다. selector 내부에서 state/abort 오류가 발생하면 기존 오류·cleanup 경로를 유지해야 하며 shadow가 실재 credit이나 cleanup refund로 취급되어서는 안 된다. 기존 실패를 넘어선 새로운 실행 tail의 결과를 원본 실행과 같다고 주장하지 않는다.

필수 추가 공개 검증은 witnessGroups nonempty에서 **inactive와 active 각각** 두 hint 및 selectedFinishExtra·retain/release 숫자/순서를 원본과 exact 대조하는 것이다. 최초 callback·반복 selector·abort·dispose·finish failure·outer cleanup 후 window 종료를 모두 확인한다. 같은 native/source/RGBA witness 결과와 원 cap도 유지해야 한다. shadow 값이 음수·비정수 headroom을 허용하거나 metadata를 누락한 candidate를 실패시킨다. 새 source에서 다른 adaptive resident 소비부가 생기면 이 두 곳만의 증명을 자동 재사용하지 않는다.

공식 Opus 선설계 우선안은 **초기예약/setup 동일 + run1 inactive 반환/active 재획득 + witness 두 hint의 idle shadow 보정**이다. 그 선테스트/수명 증명이 성립하지 않으면 §7.3의 **witnessGroups 비어 있을 때만 최적화, nonempty는 원본 fallback**을 보수적 대안으로 둔다. 실제 witness 여부가 unknown이므로 fallback형의 실제 적용 가능성도 unknown이다. 조기 after alias는 root의 공개 가상 control0/0·후속mutation1/0 차등 재현 보고에 따라 이번 채택 대상에서 제외한다; copy+alias나 eager-all-after dedup으로 바꿔 해결됐다고 보지 않는다.

본 문서는 조건부 proof와 반례/필수 증거만 제공한다. 제품/API/cap 수정 없이 공식 선설계 검토 입력으로 전달하며, 구현 전 공개 선테스트·총괄의 실제 premise/RED·명시적 커밋·최종 검토 절차를 유지한다.

### 7.7 FROZEN 시 남은 정리 조건과 window 종료점

정상 끝의 원 순서는 **`await run(1)` 완료 → groupPool 반환 → closeBackdrop → backdropPool 반환/0 설정**(:2358–2366)이다. 새 후보도 groupPool과 backdrop 정리의 상대 순서를 바꾸지 않는다. paint별 close로 actual held가 이미0이어도, 선택용 idle shadow는 원본이 P를 보유했을 lifetime을 나타내므로 단순 “run1이 반환됨” 또는 “groupPool을 반환함”만으로 일찍0 처리하지 않는다. 정상 window는 **원 :2364–2366에 대응하는 backdrop 종료 정리가 성공하고 실제 held0이 확인된 지점**에서 끝난다. 이 후 sparse.finish/final 결과 단계에는 shadow0이다. retained/reference 객체와 nominal pool 크기를 모두 초기화하는 순서도 문서화해야 한다.

예외 경로의 cleanup은 아직 구현 승인 전 해결할 조건이다. 원 closeBackdrop는 observation.dispose를 먼저 시도하고 finally에서 support.dispose를 시도한다. observation 오류와 support 오류가 함께 나면 finally 오류가 앞 오류를 대체할 수 있고, outer finally의 cleanupFailed도 public 오류에 영향을 줄 수 있다. 따라서 “원본은 항상 최초 error identity를 보존한다”라고 가정하면 안 된다. 새 수명 구현은 우선 현재 baseline의 공개 오류/producer 귀속·정리 호출 순서를 fault별로 관측하고, **새 early release/중복 close 때문에 기존 첫 실패를 바꾸지 않는다**는 계약을 고정해야 한다. 기존 priority를 고치려는 변경은 별도 명시·선테스트 없이 끼워 넣지 않는다.

두 정리 시도는 observation→support 순서로 보장하되, dispose가 throw한 경우 private frame/receipt/scratch가 실제 해제되었다는 근거가 없으면 **P early refund 금지**다. 성공한 acquire의 P를1회 반환한다는 목표는 성공적으로 종료된 lease에 적용한다. 실패한 teardown을 “어차피 page가 끝난다”는 이유로 중간 budget credit으로 만들거나, held flag만0으로 바꾸어 이후 reserve를 허용하지 않는다. 해당 invocation은 실패/비공개 상태를 유지하며 terminal cleanup이 보유분을 처리한다. 반복 outer close가 release를 중복하지 않아야 한다.

공식 선테스트에 필요한 독립 fault matrix는 `(주처리 성공/원 resource 실패/원 native 실패) × (observation dispose 성공/실패) × (support dispose 성공/실패)`다. 각 조합에서 두 dispose 시도 순서, 성공 lease 반환 횟수, 미입증 teardown의 반환0, 중복 close, outer-finally 후 결과 비노출, 원 오류와 새 오류의 우선순위를 비교한다. 정상 groupPool→backdrop 순서와 shadow on/off 시점도 이벤트로 고정한다. 이 matrix를 실행하지 않은 현재 상태를 cleanup 검증 완료로 보고하지 않는다.

최종 상태: **공식 선설계의 다음 입력으로는 충분한 조건부 설계이며, unresolved cleanup/ownership·hint parity 시험을 남긴 채 FROZEN한다.** 총괄 보고 공개 alias 반례 재실행 및 idle backdrop 관측을 반영했지만 실제 witness 여부는 unknown, 실제 성공 효과도 unknown이다. 제품 bridge2044…/sparse7779…를 수정하지 않았다.
