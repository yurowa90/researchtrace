# P8 primitive-only object child 벡터 보유 축소 · 선 설계/선테스트 제안

상태: **공식 Opus 선검토 CHALLENGE → 아래 세 가지 최소 보완을 설계에 반영 / 선테스트·구현 미완료**.

이 문서는 공개 코드와 가상 예제로만 작성한 좁은 설계 제안이다. 실제 문서별 메모리 측정값, 정상 추출 결과, 승인 또는 테스트 통과를 주장하지 않는다. 총괄이 별도 관측 결과와 대조한 뒤 공식 Opus 선 설계/선테스트 검토에 제공한다. 제품 목표는 기존 25개 실제 문서의 정상 추출이며, 가상 capacity GREEN은 이를 대체하지 않는다.

검토 기준은 `codex/p8-local-context-ui`, HEAD `c28c42d`이다. 이번 작성 범위는 이 문서 한 파일이며 후보 코드·테스트·raw source는 수정하지 않는다.

## 1. 문제와 선택

현재 `scripts/p8-owned-source-candidate.mjs`의 producer는 모든 composite node에 `children` 배열을 만든다. 일반 객체의 primitive 값도 대응 child node가 없다는 뜻의 `undefined` slot을 가진다. 이 벡터는 복사·동결 후에도 retained M에 포함되어 페이지 session의 guard 수명 동안 유지된다. 현재 페이지의 resident와 다음 페이지의 retained baseline에 포함되므로 planner에 남는 workspace를 줄인다.

최소안은 **own enumerable 문자열 키의 값이 모두 허용된 primitive인 일반 객체에 한해, 이미 만든 child 벡터를 객체 생산 완료 직후 폐기**하는 것이다. 원래 key 벡터, 개별 node, source identity, WeakMap authority, 원본 독립 snapshot, page/session 수명은 그대로 유지한다. 배열의 child 벡터 및 composite child를 가진 객체의 child 벡터는 변경하지 않는다.

이 안은 child 벡터의 최초 할당을 없애는 안이 아니다. 생산 단계의 임시 비용과 발급 이후의 retained 비용을 구분하여 검토한다. lazy allocation이나 signature 공유를 함께 구현하지 않는다.

참고로 총괄이 샌드박스 밖 로컬에서 실행한 현재 후보의 공개 가상3쪽 측정 기록 [P8_OWNED_SOURCE_MEMORY_LOCAL_20261104.json](P8_OWNED_SOURCE_MEMORY_LOCAL_20261104.json)은 off/on/off의 전체 RGBA·reader 결과(성적4/출결2/활동7)·guard718회가 같고 scoped test1건이 통과했다고 보고한다. 각 페이지의 current M은 `[645280,441000,151344]`B, prior M은 `[0,645280,1086280]`B이며, planner 직전 resident 증가와 workspace 감소는 각각 누적 M `[645280,1086280,1237624]`B와 일치한다. 이 fixture에서는 M 이중 청구가 관측되지 않았고 planner peak는 off/on 동일하며 모두 dense였다. 이는 현재 후보의 retained 누적이 workspace를 줄인다는 제한된 관측 근거이며, 이 문서의 새 폐기안에 대한 실행 검증·실제 PDF 실패 재현·전체 capacity 또는25실문서 완료 증거가 아니다. 값은 logical accounting이며 heap/RSS가 아니다.

### 확인한 공개 anchor

| 대상 | 현재 근거 |
| --- | --- |
| candidate producer | `scripts/p8-owned-source-candidate.mjs:46–179`: working 선청구, metadata 생산, 단일 retained lease, 오류 정리 |
| 벡터 할당·slot | 같은 파일 `129–157`: object192 / array128, object field16 / array slot8, child 벡터 동결 |
| 비교 | 같은 파일 `180–213`: node→state authority, source identity, key 순회, 값 재귀 |
| scope와 binding | 같은 파일 `229–308`: page scope, 두 binding, live 검사, revoke |
| bridge 연결 | 같은 파일 `416–465`: viewport child 경로, source page 소유, retained 중복 제외, session revoke |
| 독립 기대값 | `lib/trace/record-extract/glyph-ink-observer.ts:277–381`: 기존 `snapshot()`과 `same()` |
| planner 여유 | `lib/trace/record-extract/two-pass-pixel-bridge.ts:2791–2824`: `available = maxPeak - resident` |
| 반환 후 guard | 같은 파일 `3227–3243`: first/verification source guard를 재호출하는 반환 API |
| 누적 source 예약 | `lib/trace/record-extract/observed-read.ts:419–424`: 누적64MiB `reserveSource` |
| source 검사 | 같은 파일 `681–684`: source visit8M 상한 |

line은 검토 기준의 탐색 안내이며 새 commit에서 원본·anchor·hash를 다시 확인해야 한다.

## 2. 정확한 nominal allocation 식

기호는 다음과 같다.

- `O`: producer가 실제 만든 일반 객체 node 집합. 입력 alias가 여러 번 복사되면 복사된 node를 각각 센다.
- `A`: producer가 실제 만든 배열 node 집합. 허용된 typed array를 ordinary 배열로 복사한 결과도 포함한다.
- `K(o)`: 객체 `o`에 복사된 own enumerable 문자열 키 수.
- `L(a)`: 복사된 배열 `a`의 길이.
- `P ⊆ O`: 복사된 모든 값이 허용된 primitive인 객체 집합. 빈 객체도 포함한다.

현재 retained 식은 다음과 같다.

```text
M0 = 384
   + Σ[o ∈ O] (192 + 16·K(o))
   + Σ[a ∈ A] (128 + 8·L(a))

object = node64 + keys header64 + children header64
       + key reference8·K + child reference8·K
array  = node64 + children header64 + child reference8·L
384    = 기존 scope envelope256 + 두 binding header128
```

최소안의 발급 시 retained 식은 다음과 같다.

```text
D  = Σ[o ∈ P] (64 + 8·K(o))
M1 = M0 - D

M1 = 384
   + Σ[o ∈ P]     (128 + 8·K(o))
   + Σ[o ∈ O \ P] (192 + 16·K(o))
   + Σ[a ∈ A]     (128 + 8·L(a))
```

primitive는 현재 producer가 허용하는 `null`, `undefined`, boolean, finite number, string을 뜻한다. function, symbol, BigInt, 비유한 number 등 기존 거부 leaf를 새로 허용하지 않는다. primitive 문자열의 문자 방문 비용도 없애지 않는다.

가상 K9 primitive-only 객체 한 개의 metadata는336B에서200B로 줄며 감소량은136B다. 빈 객체는192B에서128B로 줄어64B 감소한다. 이 숫자는 현재 nominal 회계 규칙에 따른 산식이며 실제 JavaScript heap, RSS, GC 회수 시점을 보증하지 않는다.

기존 공개 producer 가상 fixture는 객체 K=2/1/3, 배열 L=1/1/1/6으로 구성되어 M0=1640B다. 이 fixture에서 primitive-only 객체는 `OPS:{show:1}` 하나이므로 D=72B, M1=1568B다. 이 기대값은 후보가 반환한 M을 oracle로 삼지 않고 fixture 구조로 계산한다.

## 3. 생산 순서와 임시 peak

변경 제안은 아래 순서로 제한한다.

1. 현재처럼 object192 또는 array128을 working에 선예약하고 out/node/key/child 벡터를 만든다. object field16 및 array slot8도 현재 순서대로 선예약한다.
2. 일반 객체 copy 호출의 지역 boolean에 composite child가 한 번이라도 있었는지 기록한다. 기존 child copy가 돌려준 `childNode !== undefined`를 사용하며 별도 재순회·`Object.keys`·`every()`·새 배열은 만들지 않는다.
3. 현재의 source 동결 및 metadata 벡터 동결을 유지한다. 일반 객체이고 composite child가 하나도 없을 때만 `node.children = null`로 바꾸어 child 벡터의 참조를 끊는다.
4. 참조를 끊은 뒤 해당 벡터의 nominal 비용 `64+8·K`를 working에서 한 번 해제한다. 다른 local/registry에 그 벡터를 보관하지 않는다. 재귀 진입 중인 부모의 벡터나 key 벡터는 해제하지 않는다.
5. 전체 생산 완료와 기존 임시 template64 해제 후, 줄어든 `held=M1`에 대해 같은 region budget의 retained lease를 정확히 한 번 발급한다. 성공 전에 authority 등록·handle 반환을 하지 않는다.

primitive 여부 확인은 이미 방문한 child 결과에 대한 상수 작업이다. 별도 순회를 넣지 않는 이 제안에서는 기존 생산 visit 수를 유지할 수 있다. 기존 fixture의 생산 visit41도 그대로 선테스트에 고정한다.

### 회계의 시간적 구분

- 벡터가 살아 있는 동안에는 기존 header64와 slot8·K가 모두 working에 포함된다. 발급 시 M이 작다는 이유로 생산 중 예약을 생략하지 않는다.
- 현재 leaf 객체를 만드는 순간의 임시 벡터는 그대로 존재한다. 앞서 완성한 leaf 객체의 벡터를 먼저 해제하므로 전체 생산 peak가 줄 수 있지만, 감소량 D만큼 peak가 반드시 감소한다는 주장은 하지 않는다.
- producer가 성공한 뒤 planner가 보는 현재 페이지 resident는 다른 조건이 같다면 D만큼 작다. 다만 planner의 branch·workspace 선택은 비선형일 수 있어 sparse pool 증가나 최종 성공을 D만으로 단정하지 않는다.
- 다음 페이지의 baseline은 이전 live page의 M1을 포함한다. 현재 페이지 `nowRetained`의 중복 제외도 live handle의 M1을 사용한다. 기존 연결식은 handle scalar를 읽으므로 별도 cap 또는 planner 정책 변경이 필요하지 않다.
- 조기 해제는 bridge working ledger에만 적용한다. `reserveSource`의 문서 누적64MiB에는 환급·reset을 추가하지 않는다.
- 256MiB peak, 64MiB retained, 누적 source64MiB, source/bridge marker8M 검사 상한을 변경하지 않는다.

## 4. authority·root·snapshot·모든 leaf 방문

`node.children === null`은 private producer가 복사·동결을 완료한 primitive-only 일반 객체에만 설정하는 표시다. `undefined`와 혼용하지 않는다. 현재 cleanup은 필드를 `undefined`로 지우므로 null을 인정한다는 이유로 정리된 node를 인정해서는 안 된다.

consumer는 다음을 함께 유지해야 한다.

- 기존 `WeakMap<node,state>` membership, `node.source === source`, `state.live`, abort 확인.
- page binding의 exact roots/signal identity, 두 enrollment, closed accounting의 기존 교집합 조건. null 표시는 caller의 register/adopt/brand API가 아니다.
- 배열은 실제 child 벡터와 길이 일치를 계속 요구한다. 배열 node에 null을 허용하지 않는다.
- 일반 객체는 기존 key 벡터를 보유한다. child 벡터가 null인 경우에도 pinned key 순서·key 수 검사, source-shape에 대응하는 기존 visit, 값 순서의 재귀 비교를 전부 수행한다.
- null leaf node의 각 값 재귀에는 child metadata `undefined`를 전달한다. leaf 값 비교 자체를 생략하거나 이전 verdict를 재사용하지 않는다. nonleaf 객체의 child 길이·index 대응 검사는 그대로 둔다.
- raw `snapshot()`이 기대값을 독립 소유한다. metadata의 source나 keys를 snapshot으로 대체하지 않는다. raw `same()` 및 generic 경로도 변경하지 않는다.
- 문자열 길이/문자 visit, `===` 선행, number 분기와 mismatch prefix 순서를 유지한다.

구체적으로 기존 `!node.children` 거부를 무조건 삭제하는 것은 허용하지 않는다. 유효한 private leaf 표시와 잘못되거나 정리된 metadata를 명시적으로 구분해야 한다. root identity 검사를 leaf 표시로 대체하지 않는다. 현재 viewport는 transform 배열 child를 포함하므로 primitive-only 객체가 아니며, `metadata.viewport.children[2]` 경로도 이번 최소안에서 유지된다.

순수 비교가 매번 수행하는 key/descriptor 할당0이라는 기존 후보 성질은 유지한다. 내부 엔진의 열거·GC 할당까지0이라는 주장은 하지 않는다.

## 5. 수명과 최초 오류 보존

이 제안은 page/source authority 수명을 줄이지 않는다. first/verification 두 output guard가 반환 후에도 호출되므로 render finally나 다음 페이지 시작에서 metadata 전체를 해제하지 않는다. 기존 abort/revoke/bridge dispose에서 authority를 먼저 dead로 만들고 M1을 한 번 회수한다.

새 조기 release는 producer의 기존 try/catch 안에서 수행해야 한다. 참조 제거 및 held 차감과 callback 호출 순서를 명시적으로 고정하고, release가 throw해도 같은 벡터를 다시 해제하지 않는다. 기존 release helper의 held 차감 순서와 callback 계약을 선테스트에서 확인한다. callback이 성공 후 throw하는 경우와 callback 내부 상태 갱신 전 throw하는 경우를 구분하며, 호출자가 실제로 수행하지 않은 해제를 producer가 보장했다고 표현하지 않는다.

| 실패 지점 | 유지할 결과 |
| --- | --- |
| 기존 reserve/visit/descriptor/copy 실패 | 최초 thrown 값 보존, authority 미발급, 성공한 working 예약 정리 |
| 새 child-vector release 실패 | 그 값이 최초 실패면 그대로 전달, lease/authority 미발급, 남은 held만 정리 |
| cleanup의 추가 release 실패 | 먼저 발생한 값이 `undefined`여도 덮어쓰지 않음 |
| 최종 retained lease 거부 | 등록·handle 반환0, 남은 working M1 회수 |
| 성공 후 revoke 중 오류 | 먼저 dead 처리, 중복 revoke로 재해제하지 않음, 기존 첫 오류 규칙 유지 |
| 조기 release callback의 abort | 이후 기존 check/visit 경계에서 거부, abort 상태로 authority 발급하지 않음 |

명목 메모리가 감소하면 이전에는 resource limit로 거부되던 graph가 새로 성공할 수 있다. 따라서 모든 resource-error 발생 시점의 원본 일치를 약속하지 않는다. 보존 대상은 자료 admission/비교 의미, 상한과 선청구 원칙, 유지되는 callback의 최초 thrown 값, guard/latch 및 cleanup 계약이다. 내부 sentinel identity와 최종 public error code의 검증도 구분한다.

## 6. 공식 검토에 제안할 선테스트

아래는 아직 작성·실행하지 않은 테스트 제안이다. 기존 테스트의 oracle를 후보 출력으로 바꾸거나 정상 결과를 얻기 위해 기대값을 완화하지 않는다. 새 retained 구조의 산식만 공개 fixture에서 독립적으로 계산하고, raw source 비교와 기존 불변 검사는 유지한다.

| ID | 공개/가상 사례 | 독립 기대값·거부 조건 |
| --- | --- | --- |
| L1 | 기존 producer fixture | M0=1640, M1=1568, production visits41; working와 region retained는 발급 시1568, revoke 후0 |
| L2 | K0/K1/K9 primitive-only 객체 | 각각 D=64/72/136; key vector 보존, children=null, 별도 child 참조 없음 |
| L3 | 첫/중간/마지막 key에 객체 또는 배열 child | 해당 객체의 D=0; 원래 child vector 길이·index 대응 보존 |
| L4 | primitive 배열, 빈 배열, typed→ordinary 배열, 혼합 배열 | 배열 비용·child vector 구조 변경 없음; 배열 node의 null metadata는 거부 |
| L5 | 문자열, null, undefined, boolean, finite number, -0 | 기존 의미와 visit 순서 유지; forbidden leaf는 원래처럼 거부 |
| L6 | 원본 mutation 및 독립 snapshot | 원본 변경이 owned copy·snapshot에 전파되지 않음; 마지막 leaf/문자 mismatch도 거부 |
| L7 | 기존 비교 fixture와 다섯 mismatch | 성공 visit23, mismatch visit prefix7/15/19/21/23 유지; 반복 keys/descriptor 할당0 |
| L8 | 같은 키 집합의 다른 순서, 숫자형 키 | 기존 key 순서 검사 결과 유지; 집합 일치만으로 성공하지 않음 |
| L9 | 위조 node, 다른 root/page node, undefined metadata | registry/source/root identity 확인으로 거부; leaf 표시가 authority를 대신하지 않음 |
| L10 | retained cap=M1 및 M1-1 | exact-cap 성공, short-one에서 발급·등록0; working cleanup 확인 |
| L11 | producer 중 실제 working high-water 경계 | 벡터 살아 있는 동안 기존 예약 유지; 최종 M1만으로 생산 peak를 계산하지 않음 |
| L12 | reserve/visit/조기 release에서 undefined·sentinel throw | 최초 값 그대로 전달, 이후 cleanup 오류가 덮어쓰지 않음; 실패 위치별 해제 중복 없음 |
| L13 | 조기 release callback에서 abort, 발급 전 abort | authority 발급0, 남은 working 정리; 새 null 표시로 우회하지 않음 |
| L14 | 두 page handle과 current-page retained refresh | 각 M1 별도 보유; 현재 M1 중복 청구0; 한 page revoke가 다른 page를 닫지 않음 |
| L15 | 두 pass 종료 후 source guard, abort/revoke/dispose | 성공 반환 뒤 두 guard 유효; 종료 뒤 거부; M1 해제 정확히 한 번 |
| L16 | 기존 freeze/shape/prototype/accessor 거부 사례 | admission 변화 없음, getter/setter 호출0 요구 유지, source 입력을 동결하지 않음 |
| L17 | raw pin·inverse·generic·reader 검증 | raw same/snapshot/factory 및 reader reserve 불변, 기존 SHA/POST pin과 exact inverse 유지 |

L2/L3는 실제 candidate producer가 만든 metadata를 관찰하고, handwritten producer나 candidate가 반환한 M 자체를 기대값 oracle로 사용하지 않는다. L12의 cleanup ledger는 throw 전후 어느 상태를 callback이 실제 갱신했는지 기록해야 한다. 브라우저/native 증거는 pure test와 별도이며 총괄의 허용된 로컬 실행 경로에서 확인한다.

## 7. 보류 대안: 기존 WeakMap 역할 교체

더 큰 절감이 필요하면 기존 `WeakMap<node,state>`를 `WeakMap<ownedSource,node>`로 바꾸고 node.children을 node.state로 대체하여 모든 child 벡터를 없애는 안을 별도 검토할 수 있다. 현재 node64 및 동일 개수 map entry의 nominal 회계 가정 아래 `M=384+Σobject(128+8K)+64·arrayCount`가 된다. 다만 recursive lookup에서 expected page state와 source identity를 확인하는 새 proof, 같은 페이지의 다른 root를 거부하는 정확한 root 진입 검사, viewport child anchor, map 등록/delete 키, cleanup과 cross-page/root 선테스트가 함께 바뀐다. 이는 최소안에 포함하지 않으며 단순한 map role 변경만으로 권한 동등성이 입증되었다고 보지 않는다.

## 8. raw 동결 방식과 다음 판단 경계

최소안에는 raw source 동결 방식의 리팩터가 필요하지 않다. 변경 대상은 승인 후 candidate runtime 및 승인된 선테스트 범위로 제한할 수 있다. 기존 raw SHA, B8 POST pin, 원본 `same/snapshot/factory`, reader reserve, exact inverse 검사를 유지한다. 최소안의 공식 검토를 raw fixture 보관 방식·composer 구조 재설계와 묶지 않는다.

다음 판단 순서는 총괄의 M 구성 관측과 산식 대조 → 공식 Opus 선 설계/선테스트 검토 → 승인된 선테스트 작성 및 실제 RED 확인 → 최소 구현 → pure/통합/허용된 로컬 browser-native 검증 → 기존25실문서 정상 경로 대조다. 이 문서는 첫 두 단계의 입력이며, 이후 단계가 완료되었다는 뜻이 아니다. subset·가상 GREEN·단순 cap 통과만으로 최종 제품 성공을 선언하지 않는다.

## 9. 공식 Opus 선검토에 따른 필수 보완

공식 Opus5.5 medium은200.008초에 CHALLENGE를 반환했다. 공개 코드·가상 예제7개 입력만 검토했으며 도구/실자료/실행 검증은 포함하지 않았다. [원문 검토 및 입력 해시](P8_OWNED_SOURCE_LEAF_OPUS_DESIGN_20261104.json)의 allowedNextStep에 따라 아래 계약을 먼저 동결하고 RED를 확인한다. 설계 PASS나 최종 검토 통과로 기록하지 않는다.

1. 새 leaf 조기 release는 열린 descriptor frame 안에서 발생한다. 그 오류가 이후 release(64)에 덮이지 않도록 descriptor helper만 명시적 failed boolean과 first value를 보관하도록 바꾼다. charge 위치와 release(64) 횟수/순서는 유지하고 undefined도 첫 오류로 보존한다. revoke/assertLive/bridge cleanup은 이번 변경에서 건드리지 않는다.
2. object-source gate는 state/source identity를 먼저 확인한다. children===undefined를 거부하고, children===null은 일반 객체이며 keys가 있는 private node에만 허용한다. 배열의 null은 reject()이며 TypeError가 아니다. 객체 길이 검사는 null일 때 child length를 읽지 않고, 재귀 metadata는 null이면 undefined를 전달한다. 기존 모든 visit 위치는 유지한다.
3. 기존 fixture의 M=1640→1568, retained cap1640/1639→1568/1567, sibling3280→3136, C5 M/resident1640→1568은 §2의 독립 산식으로 선테스트 단계에서 재분류한다. 후보 출력에서 기대값을 복사하지 않으며 visits41·getter0·최초 오류·원본 snapshot/authority 조건은 그대로 둔다.

최소 descriptor 변경 계약:

```ts
charge(64);
let result, failed = false, first;
try { result = consume(ownedSourceDescriptor(value, key)); }
catch (error) { failed = true; first = error; }
try { release(64); }
catch (error) { if (!failed) { failed = true; first = error; } }
if (failed) throw first;
return result;
```

leaf 해제 callback이 자체 원장을 갱신하기 전에 실패하면 그 미수행 해제까지 성공이라고 기록하지 않는다. producer의 held는 먼저 줄이고 재시도하지 않으므로, 가상 callback 원장이72를 남기는 경우와 원장을 갱신한 뒤 throw하여0이 되는 경우를 구분한다. nested descriptor 정리 오류가 연속되어도 최초 sentinel/undefined가 유지되어야 한다.

Opus가 제시한 기존 fixture의 peak1896→1824도 선테스트 작성자가 charge 순서에서 독립 재계산한다. 계산이 맞지 않으면 후보 출력으로 기대값을 채우지 않고 설계/fixture 근거를 먼저 정정한다.

독립 대조 보충: Opus의 gate 예시에서 children을 읽기 전에 state/source identity를 확인한다. node가 undefined인 정상 primitive 재귀에서 node.children을 먼저 읽으면 TypeError가 생길 수 있으므로 그대로 복사하지 않는다. 최소 구현은 안전 gate 이후의 각 분기에서 node.children을 읽어 범위 밖 지역변수도 만들지 않는다. 브라우저 authority fixture 역시 같은 roots의 두 page를 쓰므로 retainedBefore3280→3136을 산식에 따라 선테스트 단계에서 변경한다.

Astra 독립 대조의 추가 한계: 원문과 후보 모두 source===owned fast path가 있으므로 nonleaf null 위조 거부는 실제 guard가 사용하는 독립 snapshot 전제에서 검증한다. 같은 객체를 양쪽에 준 모든 호출까지 거부한다는 Opus 표현은 적용하지 않는다. -0 복사 보존은 Object.is로 확인하되 comparator의 -0/+0는 원래 === 선행 계약으로 true다. 이 두 동작을 이번 메모리 축소에서 재설계하지 않는다. peak 수동 대조는 operators1336, OPS1416, OPS 완료 working1288→1216, viewport 마지막 index에서1640/1568+64+3×64=1896/1824로 확인했다.
