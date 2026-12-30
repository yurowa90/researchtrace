# Sparse 보완 설계 교차검토 및 descriptor 재진입 실증

## 판정: 현재 안 그대로 제품 구현 진행 불가

geometry snapshot, residual 제거, bitset 상한은 앞선 핵심 반례를 해결하는 방향이다. 그러나 보완안의 B2를 “기존 결함·이번 범위 밖”으로 제외할 수 없다. **새 getOwnPropertyDescriptor callout만으로 nested push가 활성화되어 잘못된 source 귀속과64B resident 부채 누락이 실제 재현됐다.** 이를 막는 명시적 재진입/poison 계약과 선테스트를 먼저 확정해야 한다. G0 정상 caller가 own-data라는 사실이나 공식14시험의7 guard PASS/7 RED만으로 이 차단은 해제되지 않는다.

공개 입력: `/tmp/trace-opus-p8-profile-review-20261025/sparse-revised-design-result.txt`, 기존 독립 snapshot 점검표, child 공개 원본·caller·시험. child 제품 SHA `704598a6f6d1bb276aeafc942398d252a51d42d0da9e7bdabd8b1e812c4d13d6`은 실행 전후 불변이다. 저장소 제품/시험 파일을 수정하지 않았다. 총괄의 후속 명시적 승인으로 `/tmp` 공개 합성 scratch만 작성·실행했다. 브라우저·실자료·모델 호출은 없다.

## 1. 실제 재현: geometry만 바꿔도 신규 도달 경로가 생김

파일:

- `/tmp/trace-p8-sparse-descriptor-reentry/reproduce.mjs`: 원본 SHA 확인→`/tmp/original.ts` 복사→geometry-only 치환본 생성→4대조 실행·assert.
- `/tmp/trace-p8-sparse-descriptor-reentry/geometry-only.ts`: SHA `7e1a4287d92f876dc6f745af8b91ab8c67c5ac6c439b8049740a48d8f870673c`.
- `/tmp/trace-p8-sparse-descriptor-reentry/result.json`: 실제 가상 결과.

치환은 원본 tile loop 영역의 geometry만이다. x/y/width/height own-data descriptor를 차례로 얻고 모든 geometry 참조를 local로 바꿨다. **tile Map,16area 청구,merge,source 귀속,lifecycle은 원본 그대로**이며 sparse 최적화는 넣지 않았다. 정상 sequential control은 원본/치환본 결과·stats·lease가 완전히 같다는 assert가 통과했다.

실행: child root에서 `fnm exec --using=.node-version node /tmp/trace-p8-sparse-descriptor-reentry/reproduce.mjs`, exit0. 총괄도 정확 Node24.19로 같은 스크립트 exit0을 재확인했다고 보고했다.

입력: manifest는 source0/source1 두 text. outer source0 packet의 tile은 정상 geometry own-data target의 Proxy다. get trap은 없고 첫 getOwnPropertyDescriptor trap에서 source0의 빈 support/tiles packet을1회 nested push한다. outer는 pixel0을 white→black으로 바꾸며 page64×1, peak400이다. finish에256byte full frame과 retain/release ledger를 준다.

| 실제 경로 | supplied source IDs | finish | 결과 / lease / peak |
|---|---|---|---|
| 원본+동일 Proxy | [outer0] | NOT_VERIFIED | descriptor trap0, manifest1이 미처리라 거부, lease없음 |
| geometry-only+Proxy | [outer0,nested0] | 성공 | paints[0,1], paint1 verified=true, origin(pixel0)=[1], retain/release108, peak508 |
| 원본 정상 순차 | [0,1] | 성공 | 동일 최종 paints/origins, retain/release172, peak572 |
| geometry-only 정상 순차 | [0,1] | 성공 | 원본 정상 순차와 전 항목 동일 |

원인: outer가 원본 `:264`에서 source0/cursor0를 검증한 뒤, 새 descriptor trap의 nested push가 cursor를1로 옮긴다. outer의 `:360–364`는 joinedSource 대신 현재 manifest[cursor]를 사용하여 source1로 귀속시킨다. 이어 `:456`의 `resident=startResident+permanent`가 nested assessment64를 잃고 `:457`에서 cursor2가 된다. 실제 lasting state는 같은데 finish 직전 resident가 정상316 대신252인 것이 lease172→108 및 borrowed peak572→508로 드러난다. 이 숫자는 정적 예상만이 아니라 assert 통과한 실행 결과다.

따라서 “Proxy는 descriptor가 보고한 값을 쓰지만 신규 설계가 B2에 의존하지 않는다”는 설명으로 충분하지 않다. 원본에서 호출되지 않던 trap이 부작용을 실행한다. 숫자 API의 source manifest 귀속도 여전히 보존 대상이며 native 권한을 만들지 않는다는 설명은 이 오류를 면제하지 않는다.

## 2. 추가 모델 검토 전에 고정할 최소 patch 범위와 선테스트

patch 범위 제안은 **동일 sparse 인스턴스의 push 진행 중 재진입을 거부하고 실패 상태를 밖에서 되살리지 못하게 하는 lifecycle 보강**이다. busy 진입은 source/list/iterator/geometry/byte의 caller code가 실행되기 전이어야 하고, finally로 정리하더라도 failed/disposed를 open으로 바꾸면 안 된다. descriptor 전용 guard만으로 기존 다른 callout에서 우회되는지 분리 검토한다. 단순히 row.source를 joinedSource로 바꾸거나 cursor만 저장하는 수정은 nested permanent 유실을 해결하지 못한다. 재진입 거부는 명시적 새 계약이며 기존 동적 geometry 변경과 함께 기록한다.

최소 선테스트 요구:

1. **네 descriptor 지점 각각 nested push:** x/y/width/height에서 한 번씩 실행. 같은 source 빈 packet과 실제 permanent를 만드는 nested packet을 나눈다. nested가 성공하거나 outer가 source1로 귀속되는 현재 scratch 반례가 먼저 RED여야 한다.
2. **swallowed failure:** descriptor trap이 nested 거부를 catch하고 정상 data descriptor를 반환해도 outer는 정상 commit/finish하지 못해야 한다. 실패 상태를 다음 descriptor/byte read 전에 확인할지 정해 읽기 sentinel을 고정한다. 단순 busy throw만 하고 outer를 계속 성공시키는 구현을 잡는다.
3. **finish/dispose 재진입:** 각 descriptor trap에서 finish 호출(실패를 삼키는 경우 포함), dispose 후 descriptor 반환. 부분 결과·lease 발급·cursor 진행·상태 부활이 없어야 한다. 이미 disposed이면 후속 finish/result getter도 거부해야 한다. 기존 byte-dispose guard와 새 descriptor 정책을 혼동하지 않는다.
4. **일반 예외·poison:** descriptor trap throw, revoked Proxy/잘못된 descriptor, byte getter throw 후 push/finish retry 거부. 기존 LIMIT 문자열 포장과 NOT_VERIFIED 분류를 유지하고 Error identity 보존을 추가 계약으로 만들지 않는다.
5. **정상 sequential control과 debt:** 정상 Proxy의 descriptor4회·ownKeys/geometry get0, frozen own-data, 반복 정상 push, 정상 lease retain/release를 확인한다. source0→1 control의 합성결과·counter/회계를 원본과 비교한다. 같은 lasting state에서 accounting64가 빠지는 현 반례의 ledger도 수치로 고정한다.

이 문서는 lifecycle 제품 패치를 작성하지 않았다. 위 계약·RED 및 G0/승인 경계 확정 전에는 제품 구현 허용으로 해석하지 않는다.

## 3. G0 own-data caller gate의 확인 범위

생산 경로 `two-pass-pixel-bridge.ts:948–955`는 x/y/width/height own-data object literal을 만들고 `:1089–1096`의 D-only1×1 tile도 같은 방식이다. `:1182–1192`는 pending.tiles를 전달한다. 이 직접 bridge 경로에서는 정상 accessor/class-prototype/Proxy tile이 발견되지 않았다.

공개 `lib/app/scripts/tests`의 TS/TSX/MJS reference 검색에서 production 직접 caller는 bridge였다. 주요 기존 fixture는 `sparse-pixel-provenance.test.mjs:60`, `backdrop-changes.test.mjs:35`, `sparse-background-noop.test.mjs:40`, `text-overwrite.test.mjs:54`의 literal/대입형 geometry다. finish-reservation은 대부분 finish-only이며 push 사례의 tile도 literal이다. `trace-p8-read-budget-candidate.test.mjs:101`은 AST call-site 검사라 runtime tile 생성 caller가 아니다. frozen TS fixture는 baseline 구현 복사본이다.

이는 조사한 정상 생산·fixture 경로의 G0를 지지한다. 그러나 새14시험 자체가 Proxy tile 지원을 명시적으로 요구하므로, G0를 “Proxy는 정상 bridge에 없으니 numericAPI 재진입을 무시해도 된다”로 확대할 수 없다. 최종 caller inventory 기록은 총괄 gate로 남긴다.

## 4. dominance/error/work 계약에서 보완된 것과 남은 제한

- Snapshot local을 사용하는 검증된 geometry는 실제 방문≤area, safe 정수 global id를 보장한다. 따라서 앞선 raw width308 반례는 accessor 거부라는 명시적 계약 변경으로 해소되고 residual X=0이 되어 transient `8Pm+B≤16Pm` 증명도 가능하다. 동일 push가 재진입하지 않아 resident/cursor가 안정적이라는 전제가 추가로 필요하다.
- B≤2^26일 때만 bitset으로 바꾸고 slot=Math.floor(p/8)를 쓰는 것은 거대 count/32bit 절단을 피한다. B가 큰 입력은 Set8B 경로 유지. 이관은 reserve(B)→할당→변환→8Pm감산→clear 순서로 transient를 청구한다. non-reentrant own-data 입력의 U/padding/post 메모리 산식에서 새 반례는 발견하지 못했다.
- 원본 ERROR 보존은 reject 계열·고정 geometry·부작용 없는 동등 caller execution에 한정해야 한다. arbitrary descriptor/get trap 재진입이나 엔진 용량 오류까지 포함한 전체 ERROR 보존은 성립하지 않는다. accessor/상속/metadata mutation·Proxy geometry get의 제거 및 원본 LIMIT 이후 읽기 확대는 명시적 비보존 범위다. B2를 고친다면 재진입 역시 새 거부 계약이다.
- binary search의 `ceil(log2(s+1))+ceil(log2(d+1))`는 loop 횟수 상한이지 최종 equality를 포함한 모든 비교 횟수가 아니다(길이1은 '<'와 최종'==='가 각각 실행). 총식은 빈 U에서도 정의되는 `O(A*(1+log(s+d+1))+이관시 B)`로 표현하는 편이 정확하다. descriptor4회는 charge 전에도 일어나므로 실패까지 포함한 tile 수는 readBytes/8이 아니라 최대 charged tile 수+실패 tile1개다. caller trap/getter 자체 실행시간은 logical bound 밖이다. 이 문구 교정은 독립적인 제품 결함 판정은 아니다.

## 5. 제안14시험의 premise와 빠진 항목

아래 번호는 응답의 pretests.code 배열에서 추출한 코드 줄 번호다. 아직 제품 구현 전이며 총괄은 원본에서7 guard PASS/7 RED를 확인했다. 검토자는14시험 전체를 재실행하지 않았다.

| 묶음 | 확인되는 전제 | 한계 / 추가 필요 |
|---|---|---|
| heavy,migrate,highIds RED(107–143) | 원본 exact1236/16516/260, 신규236/324/244,−1 LIMIT. migration transient와 큰 count Set 경로를 별도로 고정 | count들이 모두8배수다. count9 등 B=ceil(count/8)의 잔여byte, threshold 직전/이후, 전환후duplicate와 새U를 더해야 한다. highIds는 거대bitset 실행 증거가 아님을 응답이 올바르게 명시했다. |
| differential/geometry-get RED/sweep(144–171) | 정적 CASES의 geometry get만 제외한 byte trace, source/list 결과·stats, peak≤원본. SHA baseline 고정 | trace wrapper의 {...t}는 정적CASE 전용으로 한정했고 raw반례에는쓰지 않아 이전 문제를 피했다. passive Proxy만으로 descriptor 부작용을 검증하지는 못한다. peak sweep0..1300에서 migrate 원본은 계속 LIMIT이므로 그 sweep만으로 migration 성공 dominance를 입증하지 않는다(exact시험은 별도 존재). |
| read exact guard(172–177) | area64의512/511 boundary | 전체 membership/origin exact 경계의 새 증거가 아니며 기존 회귀와 함께 유지해야 함. |
| accessor/상속 RED(178–204) | raw308 source0/원본2pixel 성공, 신규getter0 거부. spread로전제삭제없음 | constant inherited data는 있으나 inherited getter 호출0, boxed primitive/coercion0, frozen own fields/no caller mutation 독립 검사 필요. |
| Proxy descriptor RED(205–223) | passive getOwnPropertyDescriptor4회, geometry get/has/ownKeys/define/freeze0 | **B2 active nested trap이 없다.** throw/dispose/finish/swallowed failure도 없다. 현재 구현 차단을 못 잡는 핵심 누락이다. |
| byte growth RED(237–260) | width/height가byte중변해도1pixel만 읽고 coverage 새거부 또는 동일결과 | 정상geometry mutation방어를고정하지만 descriptor시점의순차snapshot 부작용과 재진입은 별도다. x/y변조도 독립 tiny case 권장. |
| iterator/lifecycle/dispose guards(261–299) | raw tiles iterator1회, 일반byte실패poison, dispose뒤getter거부, 기존byte-dispose 동작비교 | iterator helper는원array에붙이고 exec직접전달하여새array로전제를없애지않는다. 하지만 'push 재진입 원자성 주장안함'이라는 라벨만으로 새descriptor 회계문제를 제외할 수 없다. |
| lease guard(300–316) | retain/release188, 정상/mismatch 결과. final borrowed peak가양쪽차이를덮는 fixture | 적절한기존lease대조지만 nested permanent 누락을못잡는다. 본 scratch의172vs108 ledger를별도추가해야 한다. |

## 인계

현재 막는 것은 최적화 단가 자체가 아니라 **새 descriptor callout에서 상태·회계가 변한 뒤 outer push가 계속 commit하는 경로**다. 정상 bridge G0,14시험 baseline,기존 sparse regressions를 유지한 채 위 최소 lifecycle 계약/선테스트를 추가하는 것이 다음 단계다. 전체 P8·실자료수락·원문대조·최종CI/병합 승인으로 확대하지 않는다.
