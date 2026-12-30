# sparse-only reserve16U 진단의 최소 검증 계획

기준 child product base `5d4b32c` (read-only stage HEAD `1528f9d`). 읽은 제품 `lib/trace/record-extract/sparse-pixel-provenance.ts` SHA는 `8bd1d18a90164b0dd869bac1e4ae911a438d036e2fb6c956fd8fc899af60ef99`다. 현재 `/tmp/trace-p8-budget-diagnostic-impl/budget-diagnostic.mjs` SHA `0167f17794b41d7a94430a67cd2cd78f8b212facc784391be3cc0c816447f78c`는 기존 3모듈15guard 전용이며 sparse를 다루지 않는다. 이 파일을 수정하거나 그 검증 결과를 새 진단의 증거로 재사용하지 않는다.

이 문서만 작성했다. 제품·테스트·plugin 구현/레포 쓰기·브라우저·실자료·work·환경파일·외부 API/모델은 사용하지 않았다. 메모리 표현 변경은 다른 독립 설계의 범위이며 여기서는 제안하지 않는다.

## 1. 얻을 수 있는 사실과 얻을 수 없는 사실

대상은 push의 `if (owned)`(:350) 안 `reserve(16)`(:352) **한 호출**이다. 같은 이름의 reserve(16)가 origin/latest 갱신(:491/:502)에도 있으므로 숫자 문자열 치환은 금지한다. 실제 guard는 reserve 함수(:210–214)의 `bytes > limits.peakBytes - resident`다.

이 호출은 현재 pixel의 `packed(beforeRGBA/afterRGBA)`(:367–368)보다 먼저다. 따라서 거부된 현재 U pixel과 미처리 tail이 changed인지 unchanged인지는 알 수 없다. 미리 bytes를 읽거나 Map에서 실제 값을 추출하지 않는다. 측정 대상은 **그 push에서 이전에 삽입까지 완료한 prefix**다.

허용되는 런타임 출력은 정확히 다음 6개의 숫자로 한정한다.

| 숫자 | 의미 |
|---|---|
| cap | 거부 직전 sparse 고정 peak cap |
| used | 거부 직전 resident 총량. UMap만의 메모리는 아니다. |
| request | 원 호출의16bytes. 원 request를 바꾸지 않는다. |
| processedUUnchanged | 이 push의 이전 U 삽입 완료 중 before===after였던 수 |
| processedUChanged | 이 push의 이전 U 삽입 완료 중 before!==after였던 수 |
| processedPadding | 이 push의 이전 padding byte/continuity 검사 및 중복표시 삽입 완료 수 |

seen/label/paint번호/tile수/좌표/id/원RGBA/원문/stack/error 객체/locals snapshot은 출력하지 않는다. 정적 site 이름·code/source/hash는 public manifest에만 둔다. 예산 잔여는 처리 후 cap-used로 계산할 수 있으므로 새 runtime 필드를 추가할 필요가 없다.

비율을 제시하더라도 UUnchanged/(UUnchanged+UChanged)는 **처리된 prefix에 한정**한다. 분모0은 unknown이다. 현재 거부 pixel을 어느 항에도 더하지 않고 전체 U·문서·paint의 변화율로 외삽하지 않는다. prefix에는 뒤쪽 validation에서 최종 거부될 pixel이 포함될 수 있어 ‘검증된 paint 비율’이라고 부르지 않는다. count만으로 byte 차이 크기나 색을 추정하지 않는다.

## 2. 최소 source 관측안 — 공식 선테스트 이후 별도 후보만

기존 제품·15guard plugin은 동결한다. 나중에 별도 ignored sparse-only 개발 serve plugin 후보를 만들 때 다음 범위만 허용하는 안이다.

1. 모듈 숫자 ESM binding 6개를 초기 sentinel -1로 선언한다. 첫 기록 뒤에는 바꾸지 않는다. 실패 여부는 cap이 sentinel인지로 구분하고 추가 runtime label/flag를 출력하지 않는다. reset API·콜백·console·globalThis logger·객체/배열 payload는 넣지 않는다.
2. outer push의 원 `guard('open')` 및 `if (finishing) reject()` 뒤(:277–278)에 private primitive prefix counter3개를0으로 시작한다. nested push는 원 E2에서 이미 거부되므로 counter를 만들거나 outer counter를 지우지 않는다. 다른 paint·session의 counter를 합산하지 않는다.
3. :370의 기존 UMap set이 정상 완료한 직후, 이미 존재하는 private primitive before/after의 equality만으로 두 U counter 중 하나를 증가시킨다. 추가 byte/array/Map 읽기는 없다. RangeError 또는 기존 continuity 실패 전에는 증가시키지 않는다.
4. padding branch(:371–374)의 기존 padBits bit표시 또는 padSet.add 완료 뒤 padding counter를 증가시킨다. padChanged/이관조건·reserve·bit/Set 갱신 순서를 바꾸지 않는다. padding의 changed 값 자체는 출력하지 않는다.
5. :352의 원 reserve(16) 바로 앞에 **관측 전용 if**를 하나 둔다. module cap slot이 -1이고 state가 open이며 `16 > limits.peakBytes - resident`일 때만 현재 숫자6개를 slot에 대입한다. 그 뒤 **원 reserve(16) 호출을 원문 그대로 실행**한다. reserve 함수의 predicate/원 throw/생성자/회계는 수정하지 않는다. 새 try/catch·새 throw·원 호출의 우회·추가 reserve는 없다.

5번은 호출부에서 원 private guard의 순수 비교를 한 번 추가하는 안이다. 예외를 catch해서 기록하는 방식보다 원 오류 identity/생성 순서를 보존하기 쉽고, 공통 reserve에 context tag를 넣어 다른16byte호출을 오인하는 위험을 줄인다. 단, ‘원 throw 분기 안 대입만’이라는 기존15guard 구조와는 다르므로 **새 독립 선테스트가 필요**하다.

이 추가 비교가 원 guard와 같은 참값을 갖는 근거는 limits가 :175의 객체 spread로 복사된 private own-data 숫자이고 :176에서 integer를 검사하며, 그 cap을 이후 수정하지 않는다는 현재 source다. 비교와 원 reserve 진입 사이에 caller callout을 넣지 않는다. runtime CDP로 locals를 읽는 안이 아니다. 이 정적 전제가 바뀌면 비교를 그대로 적용하지 말고 fail-closed로 설계에 되돌린다. 성립하지 않는 입력에서 같은 거부를 강요하거나 원 predicate를 중복 호출로 대체하지 않는다.

state!==open인 poison 이후에는 새 budget record를 만들지 않는다. 원 E5의 NOT_VERIFIED 우선순위를 보존한다. 최초 기록은 ‘이 site의 첫 관측 resource 거부’일 뿐, 다른 module의 첫 예외 또는 최종 reader 실패 원인이라고 부르지 않는다.

counter/slot은 숫자 primitive 연산만 사용한다. 기록 값의 NaN/Infinity/비숫자를0으로 채우지 않고 -1 sentinel로 두는 inline finite 표현을 쓴다. Object/Array payload·Math 함수·getter·비교용 coercion을 추가하지 않는다. private counts는 원 readBytes 한도에 묶인 처리 prefix만 세며 누적 read/membership/origin debt는 변경하지 않는다.

## 3. SHA·AST·원문 역복원 gate

- 대상 상대경로는 `lib/trace/record-extract/sparse-pixel-provenance.ts` 하나다. root realpath 경계 밖·다른 파일은 unchanged/null이다. query/hash와 Vite /@fs/ID는 정규화하되 symlink escape를 거부한다.
- 생성 시와 매 target transform 시 disk SHA와 input SHA 모두 위8bd1… 고정값에 일치해야 한다. profile과 기존15guard가 sparse를 변경하지 않으므로 이 파일에는 expanded/original 이중 허용이 필요 없다. 다른 transform/drift/이미진단본은 즉시 throw한다. planner/source가 바뀌었다고 자동 pin을 갱신하지 않는다.
- AST로 createSparsePixelProvenance의 push method → per-tile pixel loop → owned true branch → literal16의 reserve call을 **유일1개** 식별한다. origin/latest의 다른 reserve16은 제외한다. UMap set·padding insertion·push counter 선언 위치도 scope로 유일 확인한다. anchor0/2개, else/loop/throw구조 변경은 거부한다.
- 허용 edit는 module numeric 선언/export, push-local 숫자 선언, 완료점 counter 증가, reserve-call 앞의 순수 진단 if뿐이다. 원 조건·콜·throw/new Error·cap·read/byte/Map/Set/bit 연산·E1–E6·catch/finally·commit/cleanup은 원문 그대로 둔다.
- 후보 AST에서 허용 edit를 제거하면 **원본 전체 바이트와 exact일치**해야 한다. token 동일성만으로 끝내지 않는다. sourceSHA/transformedSHA/inverseSHA/pluginSHA·guard위치/개수·6필드 의미·counter완료시점·원16byte호출 보존을 public manifest에 기록한다.
- plugin은 enforce pre/apply serve이며 configResolved에서 같은 root/development serve를 확인하고 build/production을 거부한다. 매 실행 cacheDir는 총괄이 새로 정한다. 직접 transformSource는 runtimeLoads 근거가 아니다. 실제 Vite transform receipt와 served-module hash를 총괄이 별도 확인한 뒤에만 readout한다. 기존3모듈 load 성공을 sparse load 성공으로 대체하지 않는다.

## 4. 공개 원본/후보 paired 선테스트 계획

새 test는 원본 frozen SHA를 먼저 확인하고 동일 공개 synthetic packet을 원본과 후보에 각각 실행한다. 원본 거부 전제·native와 무관한 numeric 전제를 확인한 뒤에만 진단 신규 assertion을 RED→GREEN으로 평가한다. 기존 공식22/회귀106을 수정하지 않는다.

| case | 원본/후보 모두 유지해야 할 것 | 새 숫자 관측 assertion |
|---|---|---|
| 정상 소형 U/padding 혼합 | pairs/assessment/origins·전체 stats/lease·byte get 순서/횟수·caller iterator·수명 동일, slot미기록 | 6 sentinel 유지. 정상 읽기에서 count가 외부로 streaming되지 않음. |
| U reserve 정확 예산 /1부족 | 충분한 cap에서 정상, 부족 cap에서 원 reserve 실제 Raster. request16, readBytes/held/cleanup·최종state 동일 | 적당히 작은fixture의 수동 cap/used/request와 completed Uchanged/Uunchanged/padding 수 exact. 거부 현재pixel의byte getter 호출0. |
| 반복 paint | 앞 paint 성공 후 두 번째 paint에서 source352 거부; cumulative 원부채 그대로 | count는두번째push prefix만. 앞 paint count를합산하지 않음. |
| 실패 지점 바로 앞 byte fault | malformed/continuity/duplicate/D/padding 오류가 원래 먼저 거부되면 그 error code·읽기순서 보존 | budget site 도달 전이면 sentinel. 미검증 byte를 읽어 ratio를만들지않음. |
| 다른 reserve16·paddingSet/bitset reserve 실패 | origin/latest16 또는padding이관/8byte거부의원코드·수명 동일 | 이target에대한 slot은기록하지않음. 같은 숫자16이라는이유로오인금지. |
| byte getter가 nested push/finish/dispose | 원 E1–E6의 zero nested packet read/outer ERROR/부분결과없음/정리 동등 | poison 뒤 도달한추가reservation을최초targetRaster로기록하지않음. nested call이outer counter를reset하지않음. |
| 실제 오류 identity | 원 new Error 호출을 sentinel 생성자로격리한공개 guard fixture에서동일object throw·동일 생성횟수, catch/newthrow추가0 | 기록을위해error 객체를읽거나annotate하지않음. |
| 모듈 first-only | 같은module에서첫target거부후다른synthetic session이같이거부해도원실패동작은각각동일 | 처음숫자6개불변. 새 module instance에서만초기화. |
| AST/fail-closed | target drift/hash변조/double/anchor중복/누락/외부root/build/production/순서끼어들기 거부 | inverse exact·runtime receipt직접함수호출0·manifest에공개코드정보만. |

직접 product 함수를 node로 실행한 control과 실제 Vite module graph control을 구분한다. 총괄은 선테스트가 고정되고 새 후보가 검토된 뒤에만 별도 합성 browser paired normal/refusal을 수행한다. 원래 resource guard 자연실패를 사용하고 실제 byte/좌표/id/원문을 로그하지 않는다. 기존 lifetime/cleanup/native source·CTM·RGBA 검사를 개수맞추기로 대신하지 않는다.

## 5. 실행·보고 한계

readout은 처리/settle/cleanup이 끝난 뒤 숫자 ESM binding6개만 읽는다. page/module은진단용새인스턴스,동시처리없음,원자료경로·locals·rawexception은출력하지않는다. pending중의실시간counter전송·프로세스전역누적·문서명별결과출력은이안에없다.

추가 O(1) 카운트·equality/guard 비교도 실행시간을 소모하므로 wallclock/timeout/CPU 동등성을보장하지않는다. 진단실행을 정상성능측정으로쓰지않는다. 공개paired검사로확인할수있는것은조건·원호출/오류·회계·동작·byte읽기·정리의동등성이다. 기록된prefix로U전체분포·최적메모리표현·성공가능성을판정하지않는다. cap확대/자료재시도/미확인0채우기/부분pixel건너뛰기/다른메모리알고리즘은제안하지않는다.

공식최종검토중제품은동결이고여기서는계획서만완료했다. 새plugin/선테스트구현이나실제문서진단은별도배정전진행하지않는다.
