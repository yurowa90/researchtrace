# P8 owned-source 최소 후보 · 공식 선검토 요청

상태: **DRAFT / 구현 미승인**. 제품·후보 구현 없이 공개 코드로 고정한 선택이다. 목적은 정상 browser 추출에 필요한 반복 구조검사의 임시 할당을 줄이는 것이며, 진단 기능이나 새 PDF corpus를 추가하는 것이 아니다. 기존 [상세 초안](P8_OWNED_SOURCE_CANDIDATE_CONTRACT.md) 전체를 구현하는 계획이 아니다.

총괄이 전달한 공식 좁은 재검토에서 A(pure 비용 RED → 기존3쪽 native staged gate)는 조건부 승인됐고 새 PDF는 필수가 아니다. B(후보 구현)는 B1–B4 보완과 좁은 재확인 전까지 **HOLD**다. 아래 보완은 승인 완료 주장이 아니며 capacity 효과 주장도 계속 보류한다.

## 선택과 변경 범위

기본 off인 별도 `createOwnedSourceCandidate({ root, enabled = false })` Vite 후보 한 파일을 제안한다. canonical 경로·전체 raw SHA·B8 조합 입력·AST anchor를 고정하고 역변환으로 직전 입력과 원본 바이트를 복구한다. 제품 디스크, reader reserve, 기존 상한, generic 비교 코드는 변경하지 않는다.

변환 대상은 두 모듈뿐이다.

1. `two-pass-pixel-bridge.ts:764–770`의 **operators/OPS/viewport 세 복사**만 전용 producer로 대체한다. 그 밖의 `owned()` 사용은 그대로 둔다. 기존 직렬화 예약(771), renderer/source/native 피복, 두 pass와 결과 shape도 유지한다.
2. `glyph-ink-observer.ts`에 안전 producer·private shape metadata·비교 함수를 추가한다. 기존 `same()` 전체(312–381), `snapshot()`(277–311), 원래 공개 factory(487–525)는 바이트 그대로 남긴다. 원래 guard의 여섯 `same` 위치(1677/1678/1681/1696/1697/1700)에서 **해당 페이지의 유효 authority와 requested의 closed identity가 모두 있을 때만** 전용 비교를 선택한다. 나머지는 기존 `same()`를 호출한다.

`observed-read.ts:419–424`의 문서 누적 64MiB는 수정하지 않는다. 환급·reset·high-water 재해석·equality verdict cache·font/byte 검사 생략은 없다. 모든 원래 guard 전후 경계를 유지한다.

### B1: 기존 B8 virtual runtime의 closed identity를 재사용

raw reader의 `Object.freeze({ visit: step, reserve: reserveSource })`만 보고 closed brand가 없다고 판단하지 않는다. 이번 enabled 후보는 **검토된 B8 변환 뒤에만** 적용하며 다음 실제 anchor를 pin한다.

| 공개 source anchor | 이미 존재하는 B8 동작 |
| --- | --- |
| `p8-source-font-byte-candidate.mjs:81–99` | `checkingSourceFonts = true` 직후, wrapper 생성 전에 `closedComparison = isClosedSourceAccounting(requested)`를 계산한다. 기존 bind/byte 비교와 finally에도 같은 flag를 전달한다. |
| 같은 파일 `101–114` | 단일 canonical glyph 모듈의 IIFE에 predicate와 factory를 함께 둔다. reader는 그 glyph 모듈에서 `createClosedSourceAccounting`을 import하고 `reserveSource(512)` 뒤 실제 factory 결과를 requested로 사용한다. |
| `p8-marker-byte-candidate.mjs:21–45,61–76,169–198,203–223` | marker factory도 동일 IIFE의 `closed` WeakSet에 captured `addClosed`로 등록한다. 원래 source factory 등록도 captured add로 교체한다. bridge는 같은 canonical glyph에서 marker factory를 import하며 동일 page counter를 guard에 전달한다. |
| `source-font-byte-proposal.mjs:4–5,17–34` | membership의 의미는 해당 private WeakSet에 factory가 실제로 넣은 객체 identity다. frozen 형태, 메서드 이름, wrapper 또는 caller boolean이 아니다. |

owned 비교는 **기존 `closedComparison` + 존재하는 유효 page binding + exact3roots**의 교집합이다. 새 brand/predicate/WeakSet을 만들거나 fixture runtime을 두 번째로 import하지 않는다. `closedComparison`을 새로 wrapper에서 판별하지도 않는다. B8 anchor·canonical import·전체 변환 pin 중 하나라도 없으면 build-time premise로 거부하며 `requested 존재` 조건으로 완화하지 않는다. 유효 authority가 있어도 일반 accounting/무accounting이면 기존 `same()`를 사용한다. 단, 이미 발급된 binding의 revoke/dispose는 accounting 종류와 무관하게 거부하며 generic fallback하지 않는다.

## 실제 모듈 배치와 전달 API

선택은 **glyph 모듈 내부에서 producer와 consumer가 같은 lexical authority를 공유하는 방식**이다. 별도 source registry 모듈이나 bridge로 되돌아가는 새 import는 만들지 않는다.

- 후보가 glyph 모듈에 `createOwnedSourceGlyphCandidateDocument(ownerDocument)`를 추가하고 bridge의 observer 생성(446)만 이 factory로 바꾼다. 이 factory는 기존 private `createGlyphDocumentCore`에 private lookup closure를 전달한다. core의 기존 두 인자 경로는 유지한다. lookup을 받는 새 인자는 private core 전용이며 공개 `PageInput` 옵션이 아니다.
- 새 factory의 candidate-output adapter는 원래 factory의 adapter 본문을 build-time에 고정 source에서 그대로 가져온다. 별도 native/slot/paint 변환 로직을 재작성하지 않는다. 선테스트에서 두 adapter 본문 바이트 일치를 확인한다.
- 반환 API는 `createSourcePage(roots, { regionBudget, reserve, release, visit }, signal)`와 `dispose()`다. `createSourcePage`는 입력 자체를 등록하지 않고 **새 own-data 복사 세 root**와 metadata를 만든다. 페이지 handle은 `{ operators, OPS, viewport, observeCandidatePage(candidateInput), retainedBytes, revoke() }`만 제공하며 metadata·register/adopt 함수는 제공하지 않는다. `retainedBytes`는 생산자가 계산한 live lease의 M을 읽는 내부 accounting용 scalar이며 authority나 caller 입력이 아니다.
- bridge는 페이지 handle의 세 root로 기존 candidateInput을 만들고(1574–1577), 기존 observer 호출(1866)을 handle 호출로 바꾼다. handle은 세 root·signal의 identity와 자신의 live 상태를 검사한 뒤 private lookup에 정확한 candidateInput을 등록하고 같은 core를 호출한다. first/verification 각각 독립 binding을 만들며 같은 input의 재사용·세 번째 enrollment는 거부한다.
- lookup은 해당 새 observer factory의 closure에만 존재한다. 다른 observer/context의 input을 등록하는 API는 없다. core는 sourceInput을 캡처할 때(843–849) 이 binding을 한 번 받아 guard closure에 보관한다. 각 guard는 binding의 live 상태, root identity, 해당 observer/page scope를 다시 확인한다. metadata를 삭제한 뒤 generic으로 조용히 fallback하지 않는다.
- 새 factory가 임의 호출자에게 보이더라도 caller의 객체를 brand할 수 없다. 항상 자기 할당으로 새 복사본을 생산하며, shape authority는 PDF 진실성이나 accounting 권한이 아니다. `regionBudget`은 기존 opaque budget API로 검증·예약하고 caller의 boolean/brand/숫자 cap을 신뢰하지 않는다. reserve/visit callback 실패는 그대로 전달한다.

새 import가 필요하면 glyph → `pixel-region-index.ts`의 기존 budget/retained API만 허용한다. 해당 모듈은 glyph/bridge를 import하지 않는다. 기존 glyph↔bridge 경로에 새 역방향 의존성을 추가하지 않는다.

## 생산과 호환성 정책

원래 bridge `owned()`(136–164)는 `{}`에 대입하므로 own `__proto__` 및 prototype setter를 안전한 형태 증명으로 사용할 수 없다. `freeze` 여부나 closed accounting만으로 이 결함을 보완하지 않는다.

새 producer는 캡처한 intrinsic으로 null-prototype 객체를 만들고 `defineProperty`로 enumerable own data property를 정의한다. 배열도 own index를 `defineProperty`로 넣고 끝에 동결한다. 입력·그 prototype을 동결하지 않는다. metadata와 root는 전체 복사·동결 완료 전 발급하지 않는다.

**B2:** `defineProperty`용 template도 생산 호출당 정확히 하나의 null-prototype 객체다. 만들기 전에 working64를 예약하고, own `value/writable/enumerable/configurable` 네 data field만 넣는다. 재귀 child 복사가 끝난 뒤 template.value를 설정하고 captured defineProperty에 전달한다. 매 field마다 `{ value: ... }` descriptor literal을 새로 만들지 않는다. template은 발급 전에 참조를 비우고 working64를 해제하며 retained M에 넣지 않는다. 입력에서 얻은 descriptor는 captured `Object.hasOwn(descriptor, "value")`가 참이고 `get`/`set`은 own field가 없을 때만 data로 인정한다. `"value" in descriptor`나 상속된 get/set/value 검사는 금지한다. 입력 descriptor 객체 자체의 working64 선예약은 별도로 유지한다. Object.prototype의 value/get/set 오염 반례에서 getter/setter 호출0을 검증한다.

이번 최소 admission은 다음으로 고정해 검토를 요청한다.

- 일반 객체의 enumerable own 문자열 키와 순서는 유지한다. symbol/non-enumerable 필드는 원래 복사처럼 제외한다. `constructor`/`toString`도 own data 키로 복사한다.
- own `__proto__`는 이번 전용 경로에서 **거부**한다. 원래의 키 소실/prototype 변경을 재현하거나 이를 새 값 보존 기능으로 확대하지 않는다. 이는 특수 입력에 대한 명시적인 수용 차이다.
- 객체 accessor는 getter를 호출하지 않고 거부한다. Proxy를 완전히 식별한다고 주장하지 않는다. 최초 열거/descriptor trap은 실행될 수 있으나 그 입력/하위 객체는 authority 대상이 되지 않는다.
- dense 배열은 값·순서를 유지한다. sparse hole은 prototype chain에 해당 index가 없다고 확인한 경우만 own `undefined`로 채워 원래의 정상 hole→dense 결과를 유지한다. 상속 index가 있거나 accessor index이면 거부한다. 배열 순회는 iterator를 호출하지 않는다.
- typed array는 intrinsic 종류·buffer/offset/length를 확인한 고정 ordinary ArrayBuffer view만 숫자 배열로 복사한다. SAB/RAB/detached/위장 view는 이번 경로에서 거부한다. BigInt 등 원래 `owned`가 거부하는 leaf도 그대로 거부한다.
- 원래 entry 1M/depth20/string4M 및 observer의 배열/키/문자열 상한을 확대하지 않는다. 특수 입력의 거부가 기존 일반 경로까지 확산되거나, 실패 뒤 원본을 다시 읽는 fallback이 생기면 안 된다.

이 정책은 모든 JavaScript 입력에 대한 raw admission 동등성을 주장하지 않는다. 실제 공개 producer-shaped 정상 graph의 field/value/order 및 원본 RGBA/결과 동등성을 요구한다. 특수 키·sparse/typed 입력의 좁아진 admission은 공식 검토의 명시 결정 항목이다.

## 비교와 byte/visit 계약

metadata는 node identity·고정 키 순서·child metadata만 보유한다. 비교 대상 leaf의 기대값은 기존 독립 `snapshot()`이 계속 소유한다. producer metadata를 기대값 snapshot으로 재사용하지 않는다.

매 guard에서 모든 배열 원소·객체 leaf·문자열을 현재 source에서 다시 읽어 snapshot과 비교한다. immutable own-data 형태만 재사용하며 이전 비교 결과를 재사용하지 않는다. primitive 비교 순서도 원래 `same()`와 같다(`===` 선행 및 number 분기 포함); 임의로 `-0` 등 수용 규칙을 강화하지 않는다.

성공 경로의 object K-key 비교는 기존 pinned-key 검사→source-shape 검사→값 재귀의 순서를 유지한다. 세 키 순회를 private key vector로 실행하고 각 기존 visit를 유지한다. 각 node/array/string 방문도 원래대로 계상한다. descriptor/키 배열을 실제로 만들지 않는 경로에서만 그 reserve를 제거한다. 새 scope 확인은 guard당 추가 visit 1, enrollment는 회당 추가 visit 1로 선청구한다. requested brand는 wrapper 생성 전 판정하며 wrapper 자체를 brand하지 않는다.

현재 정상 object 비용은 `64 + 8K + 128K = 64 + 136K` bytes/비교다(`same:343,350,360`). E개의 source enumerable 항목이 K와 다르면 원식은 `64+8K+64E+64K`다. 전용 경로는 E=K인 own-data copy만 대상으로 하므로 이 반복 할당 예약은 0이며, 아래 **일회성 보유 비용을 별도 선청구**한다. 기존 FontFace/descriptor·font bytes·기타 고정 예약은 그대로다.

새 metadata의 nominal 비용 제안은 다음과 같다. 이는 JavaScript heap/RSS 보증이 아니며 구현 전 선테스트와 공식 검토로 고정한다.

- 페이지 scope/receipt/lookup·두 호출 wrapper envelope: 256 bytes.
- object metadata: node 64 + keys vector 64 + child vector 64 + K개 key/child 참조 각각8 = `192+16K`.
- array metadata: node64 + child vector64 + L개 child 참조8 = `128+8L`. primitive 별도 metadata 객체는 만들지 않는다.
- first/verification binding용 slot/header는 각각64 bytes, 두 개를 생산 단계에서 미리 예약·할당한다. enrollment 때 새 객체/slot을 만들지 않는다.
- 총 retained `M = 256 + Σobject(192+16K) + Σarray(128+8L) + 128`. 원래 source copy/직렬화 예약은 그대로이며 M은 추가분이다. 생산 중 template64와 입력 descriptor64는 각각 임시 working이며 M에 더하지 않는다.
- 최초 descriptor 임시 객체는 호출 **전** working64를 예약하고 해당 descriptor를 놓은 뒤 working에서 해제한다. 열거 목록은 미리 무제한 `Object.keys`로 만들지 않는다. bounded 순회 중 key/child slot을 추가하기 전에 각8을 예약한다. 내부 엔진의 열거 할당까지 0이라는 주장은 하지 않는다.
- **B4:** metadata header/slot은 **working 선예약 → 할당** 순서로만 만든다. 각 key/child/array slot 추가8은 동적 배열 성장의 nominal 비용에 포함되며 엔진 capacity/RSS 전체 보증이 아니다. 복사·metadata 동결과 임시 객체 해제가 끝난 발급 직전에 동일 region budget에서 `reservePixelRegionRetained(regionBudget, M)`을 **정확히 한 번** 획득한다. 성공 전에는 registry 등록·handle 반환·authority 발급을 하지 않는다. 실패하면 성공했던 working 예약 전액을 한 번 해제하고 graph를 버리며 미발급 상태로 끝낸다. field마다 region lease를 만들지 않는다. 성공 후 M의 working charge는 페이지 소유로 유지하고 revoke 시 lease와 함께 해제한다.
- bridge의 현재 page working에는 M이 이미 들어 있다. `nowRetained` 재계산(3126–3132)에서는 기존 ownStroke/composition/group/singleFill 제외와 마찬가지로 **현재 `ownedSourcePage.retainedBytes`를 제외**하여 M을 중복 working 청구하지 않는다. 후속 페이지의 `priorRegionRetained`(762–763)에는 이전 페이지 M이 정상 포함돼야 한다. 어느 경우도 reader의 문서 누적 reserveSource를 환급하지 않는다.
- 생산 추가 방문 제안: copy 진입 N + object 열거 E + array index L + composite 동결 수 C + 페이지 발급1. 각 실제 작업 전에 `visitMarker`로 계상한다. 2 binding과 각 guard의 추가 방문은 별도다. 기존 `same` 방문을 이 생산 비용으로 대체하거나 빼지 않는다.

K9 object는 반복 비교당1288B가 지배 항이다. 다만 이 절감은 전체 문서 완료를 보증하지 않는다. source 8M/bridge marker 8M, 신규 metadata가 줄이는 sparse workspace, 다른 font 예약은 별도로 남는다. 7680개 K9×8회라면 raw 명목79,134,720B라는 산식은 성립하지만 실제 PDF/query 도달 증거로 사용하지 않는다.

## 수명과 첫 오류

producer 작업 중 metadata는 해당 render 작업 소유다. 성공 시 정확히 한 page session으로 이전하며 반환된 guard가 살아 있는 동안 유지한다. `sourceLeases`(bridge3664–3669)는 render finally에서 폐기되므로 사용하지 않는다. 기존 session.revoke(3161–3167)/releaseStrokeBuffers의 실패·abort·dispose 경로에서 authority를 먼저 dead로 만들고 참조/성공한 lease를 한 번만 회수한다. 기존 region retained 집계에 들어가 후속 페이지의 baseline/peak에도 포함된다.

**B3:** bridge의 observePage scope에 `let ownedSourcePage` 한 변수만 두고 `releaseStrokeBuffers` 선언(583)보다 먼저 초기화한다. producer가 성공하여 handle을 반환한 뒤에만 대입한다. 기존 `releaseStrokeBuffers` 진입에서 handle을 local로 옮기고 bridge 변수는 먼저 `undefined`로 만든 뒤 `revoke()`한다. revoke는 먼저 dead 표시, lookup/metadata 참조 해제, 보관한 단일 region lease와 working M의 1회 dispose/release 순서로 멱등 처리한다. 실패한 producer는 내부 working 정리를 담당하므로 bridge 변수에 불완전 handle을 넣지 않는다.

현재 raw `releaseStrokeBuffers()` 호출은 session revoke(3164), outer catch(3607), cleanupFailed 경로(3678)다. 성공한 first와 verification 사이 또는 정상 observePage finally에서 호출하지 않는다는 구조·실행 선테스트를 추가한다. 성공 반환 뒤 두 output의 font guard가 모두 동작해야 하며 이후 abort/revoke/bridge.dispose 때 같은 handle을 정확히 한 번 닫는다. producer 실패·등록 전 실패·첫 pass 후 실패도 별도 검증한다. 최종 dispose 후 재호출이 generic 비교로 우회하는 것은 금지한다.

lookup entry가 없어졌다는 이유로 generic fallback하지 않도록 이미 enrollment된 guard는 dead receipt를 기억한다. dead receipt는 키/child/source 참조를 해제하고 실패 상태만 남긴다. 외부에서 보관한 guard는 기존 liveness 검사와 authority 검사로 거부된다.

기존 checkingSourceFonts/reentry/sourceGuardFailed/abort 및 callbackFailure 처리를 그대로 둔다(1630–1721). 제거된 reserve에서 나던 실패가 사라지므로 **모든 첫 resource-error 시점의 원본 일치**를 약속하지 않는다. 새 생산/metadata 선청구가 먼저 실패할 수도 있다. 유지되는 callback에서의 최초 thrown 값, latch, 나머지 호출 순서와 cleanup을 검증한다. 외부 bridge/reader는 LIMIT를 새 Error로 정규화할 수 있으므로 내부 sentinel identity와 최종 public error code를 구분한다.

## 선테스트와 다음 실행 순서

제안 파일은 `tests/trace-owned-source-producer.test.mjs`, `tests/trace-owned-source-comparison.test.mjs`, `tests/browser/owned-source-candidate.test.mjs`다. 아직 생성·구현 승인된 파일은 아니다.

1. producer-shaped graph의 raw `same`/누적64MiB를 실제 실행하는 pure 비용 RED를 먼저 고정한다. 기존 `tests/trace-source-reservation-cost.test.mjs:37–145`의 raw SHA/AST로 same/reject/ERROR 및 실제 reserveSource lexical block을 추출하는 방식을 재사용한다. 그 파일을 import해 node:test를 중복 등록하지 않는다. K9 plain numeric object의1288B/37visits를 포함해 독립 graph 산식과 leaf 방문 trace를 oracle로 삼고 후보 출력에서 기대값을 만들지 않는다. 키 순서·sparse 정상 hole·특수 키·accessor0회·prototype setter0회·typed view 거부를 포함한다.
2. authority 위조/원본 객체 등록 시도/동일값 다른 roots/다른 observer·page·signal/입력 재사용/폐기/부분복사 실패를 검증한다. factory가 호출자 입력을 brand하지 않는지 직접 확인한다.
3. 같은 graph의 전량 leaf/문자열 방문과 정상 비교 결과, 실제 reserve 시퀀스, M/생산 visit/추가 guard visit를 독립 식과 대조한다. key/descriptor 반복 할당 0은 해당 호출 spy와 코드 경로로 확인하며 엔진 heap0 주장으로 확대하지 않는다. generic 원문·callback trace와 기존 short-one tests는 유지한다.
4. exact/short-one metadata 예산, reserve의 sentinel/undefined, reentry/abort, first/verification 바인딩 교환, 성공 후 revoke, 이중 dispose·후속 페이지 retained 합산을 검증한다. private metadata를 test-only 변조해 같은 object identity만으로 성공하지 않음을 확인한다.
5. 기존 공개3쪽에서 off/on/off의 전체 원본RGBA·결과·실제 guard 수·cleanup, 필요한 기존 native 변조/오류 검사를 수행한다. 내용 RED는 그대로 남을 수 있으며 capacity 성공으로 표현하지 않는다.
6. 공식 최종 검토와 총괄 판단 뒤 이미 승인된 실제1건 로컬 비교로 효과를 확인한다. 실자료/진단 수치를 이 설계·외부 검토에 넣지 않는다. 이후 정상1건/25건 추출·대조는 별도 완료 기준이다.

추가 B1–B4 선테스트는 reader/marker 양쪽 실제 branded requested와 일반 frozen accounting의 분기 차이, 다른 runtime의 객체/위조 wrapper가 전용 비교에 진입하지 않고 기존 same 경로를 유지하는지, template/descriptor의 상속 오염, retained M 마지막 예약의 short-one·실패 뒤 미발급/working0, 두 binding의 사전 slot 비용, 현재 페이지 M 중복청구0·후속 페이지 M 누락0, 정상 두 pass 사이 revoke0과 최종 dispose1을 포함한다. 실패 경로의 첫 thrown 값/기존 public code 구분은 유지한다.

이는 기존 공식 R1 요구를 무시하는 승인 요청이 아니다. [원래 CHANGES_REQUIRED](P8_SOURCE_RESERVATION_DESIGN_REVIEW_20261104.json)에 대해 **pure cost premise/RED → 기존 native3쪽 정합성 → 총괄 실제1건**으로 범위를 재판정받는 절차다. A 단계의 조건부 승인은 받았지만 B 후보 구현은 아직 HOLD다. 공개3쪽 GREEN/10쪽 내용 RED는 capacity 효과 증거가 아니다. 새 고밀도4쪽 PDF를 이번 구현 착수의 추가 필수 gate로 두지 않으며, 공개 full-parser capacity 효과를 주장하려면 그에 맞는 별도 증거가 필요하다.

좁은 재확인은 위 실제 B8 identity와 B2–B4 보완으로 네 blocker가 닫혔는지에 한정한다. admission 차이와 모든 원래 검사/상한 유지 조건은 그대로이며, 재확인 전에는 후보를 구현하지 않는다. 현재 상태는 계속 DRAFT다.
