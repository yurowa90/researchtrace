# P8 active backdrop 예약의 독립 후속 설계

상태: **공개 코드 정적 설계만. 구현·시험·브라우저 실행 없음.** 부모 제품/선테스트/문서는 수정하지 않았다. 새 구현은 별도 worktree의 공식 선테스트 gate 이후에만 검토한다. 원격 CI는 사용자 보류 상태이며 merge/deploy 범위가 아니다.

읽은 checkout: `~/orca/workspaces/researchtrace/trace-p8-backdrop-pool-lease`, branch `codex/p8-backdrop-pool-lease`. 처음 확인한 HEAD는 `181dd38523c24abdf83e0f057f6db90a801737fe`; 종료 시 후속 문서 정리 HEAD `fdaaa15989936ebfa74847c4ed83616d9b97f817`, clean 상태와 아래 제품 SHA 불변을 직접 확인했다.

- `lib/trace/record-extract/two-pass-pixel-bridge.ts`: `0f24739a7850c4b8ab473fbb4a73dccde4f8fb151cdd48e2468c539b95b52da9`.
- `lib/trace/record-extract/page-support.ts`: `6d6ff3a2ce265e6670afc1cdd1866e89ca84371f587be100848cdbae4e1566c1`.
- 실제 자료/원문/실측 자원 숫자/비공개 helper/`work`/`.env`는 읽지 않았다. 총괄이 전달한 진단은 timing-perturbed 실행에서 held=0, ready=false, window=true, 두 helper 부재 상태의 **재획득 reserve(backdropPool) 거부**라는 범주뿐이다. 이 문서는 그 native 실행을 독립 재현한 증거가 아니다.

## 1. 결론과 가장 작은 후보

**먼저 검토할 후보는 bridge 한 파일에서 setup nominal 예약 P를 유지하고, candidate 활성 예약 A만 P−2B로 줄이는 것이다.** B는 `pageBytes`이며 변경 대상 숫자는 페이지 전체 RGBA 바이트 수의 두 배다. 상한을 늘리거나 reserve 실패를 재시도로 숨기지 않는다. helper 생성·read·source·receipt·dispose 계약도 그대로 둔다.

공개 코드의 기존 산식은 다음과 같다.

| 기호 | 기존 의미/산식 |
| --- | --- |
| B | width × height × 4 |
| R | candidate 전체에 대한 `maxReferenceRetained`: max(4096 + 8 × 네 support 배열 길이 합) |
| S | support reference constructor에 전달하는 `backdropReferenceLimit = 2B + R` |
| Q | ABO에 전달하는 고정 peak 한도이자 ABO `requiredPeak = 19B + 4096` |
| P | 현재 setup와 활성 재획득 모두에 쓰는 `S + Q = 21B + R + 4096` |
| A | 제안하는 활성 예약 `max(S, R + Q) = R + Q = P − 2B` |

현재 P는 support constructor의 scratch/readback 2B와 ABO의 전체 Q를 동시에 합산한다. 두 helper의 정상 실행 순서에서는 support constructor가 끝나야 ABO constructor를 시작한다. **정상 반환과 원본 배열 대조를 통과한 support가 보관하는 부분은 R 이하이고, constructor의 scratch/readback은 ABO 시작 전에 종료된다.** 그러므로 활성 구간 전체를 A로 미리 예약하면 두 단계의 최대값을 덮을 수 있다.

이것은 현재 helper의 native 할당 자체를 줄이는 변경이 아니다. 이미 동시에 살아 있지 않은 공간을 page ledger가 중복 예약하는 부분을 줄이는 것이다. 공개 입력에 대한 정확한 감소는 **활성 예약 2B**이며, 부모보다 작은 cap을 요구한다는 조건부 admission 개선이다. 실제 거부의 부족분을 받지 않았고 전체 tail도 실행하지 않았으므로 **2B만으로 실제 재획득 수락·페이지 완료를 보장하지 않는다.** setup에서 원 P를 계속 예약하므로 최종 `peakBytes` 자체가 줄지 않을 수도 있다.

## 2. 지원 생성과 반환 retained의 공개 코드 근거

bridge :1661–1721는 원 pass0 support의 네 배열 길이로 R을 계산한다. candidate before :974–1014는 원 순서대로 support reference 생성 → 네 배열의 길이/각 원소/clipLoss/pageBoundaryContact 대조 → ABO 생성이다. 재획득은 그 앞이다.

page-support :900–966 및 :1070–1150의 full-support/reference 경로:

- 한 token의 receipt allowance는 `128 + 64 = 192`이고, 네 결과 배열의 각 숫자를 `store`할 때 8바이트를 retained에 더한다. clipped-only 전용 임시 table 경로는 이 bridge 호출에서 사용하지 않는다.
- `allocate`는 B를 reserve한 뒤 canvas를 만들고, read는 full-page chunk B를 별도로 reserve한다. read의 finally가 chunk를 unreserve하고, reference raster의 finally가 `free(canvas)`를 수행한다(:1141–1153). reference 두 pass는 순차다.
- `free`는 release 실패를 정상 반환으로 숨기지 않는다. 정상 constructor 반환 전 `close()`도 실행된다(:1598–1606). 반환된 full-support 객체는 숫자 배열과 receipt/capture binding을 보관하며, 이후 native surface를 다시 만드는 메서드는 없다.
- 따라서 정상 반환의 논리 retained는 `192 + 8 × ΣactualRows`다. 이어지는 원 배열 대조를 모두 통과하면 `ΣactualRows = ΣexpectedRows`이고, `192 + 8Σ ≤ 4096 + 8Σ ≤ R`이다.

**대조 전부터 retained≤R이라고 가정하면 안 된다.** 생성된 support가 원 pass0와 다르면 더 많은 row를 가질 수도 있다. 그 구간은 constructor 자체의 기존 local limit S로 제한되며 A≥S이므로 안전하게 덮는다. validation이 reject하면 ABO를 만들지 않고 ready=false lease를 strand한다. R과 helper stats만 비교하고 원 배열/identity 대조를 생략하는 변경은 금지한다.

**실패 시에는 이 정상 반환 증명을 사용하지 않는다.** surface 생성 중 일부 할당 후 cleanup이 throw하면 객체가 반환되지 않을 수 있다. 이미 검토한 원 constructor catch의 cleanup-error 흡수도 그대로 존재한다. stats retained=0, registry 비움, caller 참조 부재는 native 해제 증거가 아니다. 이런 경우 actual A를 refund하지 않는 현재 ready+fallthrough 원칙이 유지돼야 한다.

## 3. ABO의 finish가 만드는 새 할당 때문에 유지할 상한

ABO :2111–2124는 Q를 한 번 preflight하고, `peak`와 초기 `retained`를 Q로 기록한다. constructor는 B(actual before) → U(unclipped replay) → C(clipped replay)를 읽는다. 각 replay의 scratch는 finally release가 정상 완료돼야 다음 단계로 넘어간다(:2220–2275).

하지만 정상 반환이 ABO의 메모리 사용 종료는 아니다.

| 단계 | 원 코드가 만드는/유지하는 주요 데이터 | 이번 후보의 덮개 |
| --- | --- | --- |
| support constructor | native raster B, full readback B, 점차 쌓이는 support rows/receipt | S≤A |
| support 검증 후 ABO constructor | support retained≤R + before/U/C 및 replay scratch | R+Q=A |
| 원 paint와 pending tile after reads | support retained≤R + ABO pending frames; bridge tile charge는 별도 | A와 기존 tile reserve |
| ABO finish :2277–2308 | **새 after ImageData** + changed/uncut/affected **세 growable 숫자 배열**; 기존 B/U/C도 scan 중 살아 있음 | R+Q=A |
| receipt 방문 :2335–2369 | B/C packed bytes, 결과 arrays, exact live support binding; bridge D/extra-tile/marker 사본은 별도 | A와 기존 개별 reserve |
| close | observation → support, 두 정상 dispose 뒤만 actual A 환급 | held=A, ready=true 조건 |

기존 Q는 세 숫자 배열을 각 원소 16바이트 기준으로 full-domain 최악 크기까지 포함한다. constructor만 보고 `actual backing + B/U/C + scratch` 수준의 작은 pool로 유지하면 finish의 새 after/배열 공간이 누락된다. `stats().retainedBytes`가 constructor 직후 Q인 점도 이 conservative 계약과 일치한다. 이번 후보는 Q 산식/한도/statistics를 전혀 바꾸지 않는다.

ABO의 두 scratch가 실제 동시가 아니라는 점을 이용해 Q 자체를 줄이는 후속 가능성은 있지만 **이번 최소 후보에 합치지 않는다.** 공개 논리 버퍼만 세면 constructor의 작은 최대값과 finish의 큰 최대값을 분리해 검토할 수 있다. 다만 기존 19B에는 borrowed actual backing·네 frame·두 scratch·최악 세 growable 배열이 함께 반영돼 있고, finish에 대한 별도 live-range 증명과 helper 전용 exact-cap 선테스트가 선행돼야 한다. constructor 반환 후 낮은 보관량만 잡고 finish 앞에서 다시 확보하는 방식은 또 다른 phase lease 설계다. 그 경우 현재 고정 `requiredPeak`/stats 계약과 호출 시점에 맞는 helper/API 또는 명시적 내부 회계 변경이 필요하므로 지금의 bridge-only 후보보다 크다.

## 4. source/receipt/cleanup 계약을 유지하는 변경 경계

최소 후보에서 helper API 재설계는 필요하지 않다. `observePageSupport`와 `beginActualBackdropObservation`에는 현재 S/Q/read limits를 그대로 전달한다. support stats를 새로 읽거나 source getter의 순서를 옮길 필요도 없다. R은 기존 setup 계산을 재사용한다.

향후 코드 변경의 의미적 범위는 다음이다. 이는 적용한 patch가 아닌 설계 계약이다.

1. setup에서 P의 원 charge/reserve/계산 순서, planner·sparsePool 선택 및 run1 진입 전 P 반환은 그대로 둔다. 필요하면 A를 별도 private scalar에 계산해 보관하되, 원 P를 A로 바꾸지 않는다.
2. candidate before의 같은 guard와 ready=false 뒤, **원 reserve 한 번의 금액을 A로 변경**하고 성공한 `backdropHeld`에 A를 기록한다. 실패하면 helper 생성0, 성공 lease0, refund0이다. 실패 뒤 더 작은 pool로 재시도하지 않는다.
3. support 생성/원 대조/ABO 생성/ready=true의 순서와 호출 개수는 그대로다. ready=true는 두 constructor가 정상 완료한 후의 단일 assignment다.
4. close는 현행 snapshot held/ready → detach → 원 try/finally dispose → held&&ready 환급을 유지한다. refund 금액은 실제 held=A이다. 두 객체 정상 해제 전 reserve 감소나 nominal P 환급을 하지 않는다.
5. witness 선택값에서만 nominal P와 실제 held A의 차이를 보정한다. 실제 reserve/release/read/peak에는 가상의 credit을 넣지 않는다.

support를 ABO 시작 직후 dispose해 R까지 반환하는 것은 허용되지 않는다. ABO `check`는 live `supportReceipt.check()`, exact support/capture/owner/token/context 결합을 constructor·finish·receipt visit 동안 다시 검사한다(:2152 이후). `visitActualBackdropChanges`의 binding도 같은 support 객체여야 한다. 숫자 배열만 떼거나 shape가 같은 DTO로 대체하면 원 권한 증명이 깨진다.

B/C 프레임을 bridge tile에 alias하거나 after-frame 하나만 믿는 것도 범위 밖이다. visit은 정확한 B/C packed 값, 전체 RGBA 대조, D 및 alpha 외부 변화까지 유지해야 한다. 동등성 검증을 생략하거나 ‘변화 없을 것’이라는 추정으로 배열을 줄이지 않는다.

## 5. witness shadow와 부모 성공 보존

현재 helper `selectionResident`는 `resident + (window && !held ? P : 0)`다. 부모에서는 held가0 또는 P라서 맞았다. 새 정상 active 상태에서는 held=A<P이므로 기존 식을 그대로 두면 선택용 headroom이 2B 커지는 구멍이 생긴다.

제안 선택식의 의미는 **window 안에서는 `resident + (P − actualHeld)`, 밖에서는 resident**다. 정상 idle held0에는 P, 정상 active heldA에는 P−A=2B를 더한다. 추가 credit/reserve가 아니라 기존 두 witness hint에서만 쓰는 선택 입력이다. parent source-body P9의 active=actual expectation은 이 새 단계에서 의도적으로 진화한다.

부모0f와 새 후보의 같은 성공 prefix에서:

- setup과 idle: 두 resident가 같다. setup nominal P와 run1 전 반환이 같기 때문이다.
- candidate acquire부터 정상 close까지: 새 resident = 부모 resident − 2B. 각 공통 reserve/release는 같은 양이다.
- 정상 close 뒤: 부모는 P, 새 후보는 A를 반환하므로 다시 같아진다.
- 두 witness 선택 입력은 idle/active/종료 모두 부모와 같아야 한다. 실제 자연 native selector는 정상 idle이지만 active VM branch도 일반화된 수식으로 검사한다.
- 모든 helper/read/native-transform 한도는 그대로이고 setup의 adaptive 선택도 그대로이므로, 부모가 성공한 공개 입력을 새 후보가 더 좁은 실제 reserve 때문에 거부할 이유가 없어야 한다. 이 귀납 조건과 source/native 호출열·read/visit debt·결과를 선테스트에서 확인한다.

실패해 A가 stranded되면 held0, debt A 유지다. 현행처럼 선택식은 P를 더해 보수적으로 과대 계상할 수 있다. 이미 실패한 경로의 overcount를 refund로 보정하지 않는다. caller가 오류를 latch한 뒤 callback을 이어 부를 수 있다는 기존 BP9 경계도 유지하며, 이를 정상 성공 fallback이라고 부르지 않는다.

## 6. 먼저 고정할 반례

1. **finish 과소예약:** 큰 domain에서 changed/uncut/affected가 모두 커지는 공개 helper 입력. support 종료만 근거로 Q를 constructor scratch 크기로 축소한 변형은 finish가 새 배열을 만들 때 덮개를 초과한다. all-changed·clipped-difference 사례를 포함하며 배열이 서로 배타적이라고 가정하지 않는다.
2. **support mismatch:** reference가 원 배열과 다른 숫자/길이/clipLoss를 반환하는 순수 source-body VM fault. 원 validation reject가 ABO 생성보다 먼저 발생하고 ready=false, no refund임을 확인한다. native 시험에서는 forged receipt로 통과시키지 않는다.
3. **지원 constructor 부분할당+cleanup 실패:** 미반환 객체/참조 부재라도 A credit0. ABO partial constructor 실패와 support 정상 cleanup 조합도 동일하다.
4. **ready 후 dispose 실패/undefined:** A가 detached되어도 debt는 남고, retry/double close에 늦은 환급이 없어야 한다. 원 finally의 support-error override와 public failure wrapping은 부모 기준을 유지한다.
5. **잘못된 P refund:** A만 확보한 뒤 close가 P를 반환하면 2B의 가짜 credit이 생긴다. 첫 close 직후뿐 아니라 다음 candidate와 terminal까지 ledger를 검사한다.
6. **누락된 active shadow:** window=true, held=A인 numeric VM 상태에서 old selector와 new selector가 다르면 실패다. 자연 native 타이밍을 변경해 active witness를 억지로 만들지 않는다.
7. **setup을 함께 줄이는 오류:** setup reserve P를 A로 바꿔 planner/sparsePool이 더 크게 선택되는 변형은 동등성 실패다. 이번 후보의 ‘활성 때만 줄임’과 별개 문제다.
8. **고정 cap tail 실패:** 새 acquire는 수락했지만 after tile/finish/marker/sparse 후속 reserve가 거부될 수 있다. cap 복원, pool 확대, read 생략으로 성공을 만들지 않는다. local admission과 최종 성공을 구분한다.

## 7. 독립 선테스트 계획과 기존 expectation 변경점

다음 단계는 부모0f를 frozen OLD로 하는 새 선테스트/공식 검토다. 기존713/aad 선테스트가 입증한 부모 단계의 결과를 조용히 덮어쓰지 않는다. 이번 설계 담당은 시험 파일을 작성하거나 수정하지 않았다.

### 공개 Node source-body/정적 검사

- 실제 AST에서 setup P/S/R/Q 산식, acquire, close, 두 hint, reserve 본문을 추출한다. helper의 `store`/receipt 계산과 reference `read→free` 정상 반환 경로를 별도 pin한다. 없는 구현은 predicate 부재와 실제 수치 RED를 구분하고, missing anchor/VM 설정 오류를 capability RED로 세지 않는다.
- 공개 합성 수치로 B>0, R≥4096에 대해 A=max(S,R+Q), A=P−2B, A≥S, A≥Q+R을 확인한다. 원 reserve를 실행해 `resident+A` exact 수락/one-short 거부 및 생성0을 확인한다. 부모 P exact/one-short control도 별도로 고정한다.
- 실제 source-body entry→candidate→close 2회→terminal에서 acquire A/refund A와 setup P를 구별한다. P=0, 연속 candidate, candidate 사이 비candidate, unready/throw/undefined/duplicate matrix를 유지한다.
- ready=false constructor/validation 경로, source-bound readiness 단일 true assignment, callback 순서와 원 오류 우선순위를 보존한다. 여전히 VM은 native 해제 증거가 아니다.
- 선택 함수는 idle P·active P−A·post-window0·strand 보수적 overcount를 비교하고, 두 hint/callback의 선택값은 OLD와 같아야 한다. actual reserve에는 shadow를 넣지 않는 counter-test를 둔다.

### 기존 P1–P9와 native T3의 명시적 진화

| 부모 계약 | 새 단계에서의 취급 |
| --- | --- |
| P1–P3 held/ready/window 상태 선언 | 역할 유지. active bound scalar가 필요하면 별도 명시 |
| P4 detach, P5 held&&ready 환급 | 의미 및 가능한 한 원 본문 유지; held는 실제 A |
| P6 guard | 기존 조건 유지; readiness/authority 완화 금지 |
| P7 `reserve(P); held=P` | **`reserve(A); held=A`로 변경할 선테스트를 먼저 고정** |
| P8 ABO 직후 ready=true 단일 assignment | 그대로 유지 |
| P9 idle-only shadow | **window 내 P−held shadow로 변경할 predicate와 source-body 수치 검사를 먼저 고정** |
| native T3 active resident exact equality | 부모 active resident−2B가 새 기대값. source/native/read/receipt/실패 동등성은 완화하지 않음 |
| native T3 active exact-cap 경계 | 부모와 새 후보 각각 자기 실제 debt의 exact/one-short; 같은 cap에서 개선될 수 있다는 계약으로 바꿈 |
| setup/선택/무candidate control | 부모와 exact 유지 |

기존 assert를 실패해 보인다는 이유로 지우지 않는다. parent frozen 검증은 그대로 재현하고, 어느 숫자 기대가 새 capability 때문에 바뀌는지 선테스트 커밋과 공식 검토에서 명시한다.

### 총괄이 실행할 공개 native 통합

- 승인된 기존 public controls/P0, candidate1/2와 N→C/C→N/C→C, witness 있는 fixture를 사용한다. OLD 정상 source/native/frame premise를 먼저 세운다.
- 관측-only callback으로 support 정상 반환의 retained, 원 배열 동일성, scratch 성공 release 완료와 ABO 진입 순서를 관측한다. native canvas 치수0·receipt 접근 거부·retained 숫자는 각각 다른 증거이며 하나로 합치지 않는다.
- acquire 직전 cap을 **낮추기만** 하여 OLD의 P 요청이 원 guard에서 거부하고 NEW의 A 요청이 수락하는 경계를 만든다. source 검증/renderer/receipt는 원 경로 그대로다. cap을 다시 올리지 않는다.
- ACTIVE phase마다 local resident 차이2B, 원 reads/visits/native 호출열, final frame, D/extra tile/marker 결과, exact same-support binding을 확인한다. setup와 idle의 resident는 같아야 한다.
- finish arrays가 큰 helper control, constructor와 cleanup throw-only faults, abort 및 no acquire/partial/double close를 실행한다. 미반환 자원 fault는 실제 fault 도달을 premise로 따로 입증한다.
- 최초 target 수락 뒤 tail이 거부되면 해당 stage/원 guard/결과 비노출을 보고한다. 정상 cap full-page control이 통과해도 고정 cap 최종 완료로 표현하지 않는다. 실제 자료에 대한 검증은 이 공개 단계 밖의 총괄 별도 범위다.

## 8. 채택 조건과 현재 미확인

가장 작은 검증 후보는 **S와 Q를 동시에 더한 활성 예약을 max(S,R+Q)로 바꾸는 bridge-only lifetime bound**다. helper API나 native proof를 다시 설계하지 않아도 되는 이유는 support 정상 반환 후 retained 상한과 helper 수명이 이미 공개 계약으로 확인되기 때문이다. 별도 phase API·scratch 재사용·alias·candidate별 R 재계산 등은 이번 후보에 붙이지 않는다.

공식 선테스트에서 원본의 acquire 거부와 새 local admission, 정상 input 성공 보존, setup/selector parity, no failed credit가 모두 입증돼야 구현을 검토할 수 있다. helper 정상 반환의 어떤 경로에서 scratch cleanup 실패를 삼키고도 성공할 수 있다는 새 반례가 발견되면 이 증명은 중단하고 먼저 계약을 재검토한다.

현재는 **정적 설계만 완료**했다. 새 A의 실제 구현·Node/native RED·GREEN·실제 재획득 수락·최종 페이지 성공·최종 CI는 전부 미실행/미확인이다. 총괄의 timing-perturbed resource 진단과 부모 성공 기록은 출발 조건이며, 이 새 후보의 검증으로 전용하지 않는다.
