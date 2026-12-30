# P8 owned-source 후보 계약

상태: **DRAFT — 구현 미승인**. 공개 원문·가상 입력만을 위한 기본 off 로컬 후보 설계이다. 제품 기본값, 원본 파일, 상한, 검증 결과를 변경할 승인이 아니다.

## 1. 목적과 현재 증거

반복 source equality의 키 배열·property descriptor 생성을 줄이되, 매 guard 전후의 전체 값 비교를 유지한다. 성공 verdict, source 동일성, font 검증 결과를 캐시하지 않는다. 형태 증명은 producer가 만든 객체의 own data-property 구조에 한정하며 PDF 원문·native render의 진실성을 새로 보증하지 않는다.

공식 선검토는 [P8_SOURCE_RESERVATION_DESIGN_REVIEW_20261104.json](P8_SOURCE_RESERVATION_DESIGN_REVIEW_20261104.json)의 CHANGES_REQUIRED이다. 우선 공개 capacity·비용·producer premise를 고정한다. 총괄 보고상 3쪽 baseline은 약 23초, 예약 약 7.8MB로 GREEN이며 capacity RED가 재현되지 않았다. 이 수치는 이 문서 작성자가 실행·재측정한 결과가 아니다. 더 긴 10쪽 공개 fixture도 총괄이 실행했다. 약289.6초에 전체20렌더의 원본RGBA와 정리는 통과했으나 최종 결과는 UNSUPPORTED_CONTENT다. 누적예약33,757,708바이트이며 예약·방문 제한의 거부는 관측되지 않았다. 따라서 이 실패는 capacity RED가 아니고, 현재 설계의 실용 효과를 입증하지 못한다. 원래 실제1건의 예약 실패와 구분한다. 자세한 관측은 [공개 다쪽 검증](P8_SOURCE_CAPACITY_PUBLIC_20261104.json)에 있다.

원본 pin:

- bridge: 9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8
- glyph observer: b6f02ae4d72399123338c3a5b34a1dda9e66eafc9203fc01922775aca0a9fe64
- reader: 20f18592b3be1d261a2bbf7e9ea61c6513af2b380bb2a0fe37af605997b9a8aa

이하 줄번호는 위 raw source 기준이다. 실제 원문/학생 자료 결과는 입력·oracle·문서에 사용하지 않는다.

## 2. 확인된 producer → observer 경로와 결함

- bridge owned() 136–164: 객체는 {}에 result[key]로 대입한다. own __proto__는 prototype 설정 또는 키 소실로 바뀔 수 있고 Object.prototype setter가 복사에 개입할 수 있다. Object.freeze는 이를 복구하지 않는다.
- bridge 764–770: operators, OPS, viewport를 copyOwned한다. 1574–1576의 candidateInput은 이 세 복사본을 그대로 사용하고 1866에서 observeCandidatePage로 전달한다.
- observer 843–849: 세 입력 root를 캡처하고 별도 private snapshot을 만든다. snapshot 객체는 null-prototype이지만 source 쪽 bridge 복사본에는 위 결함이 있다.
- observer same() 338–368: private snapshot 키 수 계산, 키 배열 생성, source descriptor 형태 검사, 다시 descriptor 값 비교를 한다.
- observer 1673–1701의 전후 비교, bridge 3233–3234의 first/verification, reader 1705–1707의 전후 guard를 모두 유지한다.

형태 메타데이터 재사용은 현재 owned()에 브랜드를 추가하는 패치로 구현하면 안 된다. raw 모든 copyOwned 사용을 일괄 바꾸는 것도 본 초안의 최소 범위가 아니다. 세 source root 생산 경로와 그 stable 비교가 직접 대상이다. 다른 복사 사용처는 그대로 남긴다.

## 3. 기본 off 후보와 내부 API 경계

개발용 후보 API 제안: createOwnedSourceCandidate({ root, enabled = false }). 이름과 파일 경로는 선테스트 동결 때 확정한다. enabled=false는 무변환, 새 runtime 상태·예약·부작용 없음이다. enabled=true는 canonical module 경로, 전체 source SHA, AST anchor 수, 기존 후보 조합 순서를 검사하고 불일치면 사전 거부한다. HMR은 허용하지 않는다.

기존 B8 등 승인된 후보와 조합할 경우 raw pin과 조합 입력 pin을 구분한다. 삽입·교체 manifest 역적용으로 해당 단계 직전 바이트를 복원하고 최종적으로 raw source까지 대조한다. 단순 줄번호나 일부 문자열 일치만으로 적용하지 않는다.

runtime에는 내부 전용 producer와 consumer가 필요하다. 개념상 producer는 세 입력 root를 받아 **새 복사본 세 root와 opaque authority**만 만든다. 임의 객체를 받아 brand만 붙이는 register/adopt API는 존재하지 않는다. factory가 다른 내부 호출자에게 노출되더라도 그 호출자는 자신의 입력 객체를 trusted로 등록할 수 없고 새 복사본만 얻는다.

consumer는 authority의 실제 private registry entry를 확인한다. 호출자 boolean, 숫자 ID, 문자열 token, frozen 여부, accounting brand는 형태 권한이 아니다. producer brand는 PDF 신뢰 권한이 아니므로 기존 native/source/owner/stream 결속을 대체하지 않는다.

임의 capability를 PageInput 옵션으로 받는 것과 observer의 일반 public 진입을 변경하는 것은 금지한다. 전달은 고정된 내부 producer→observer 통로에만 결속한다. 내부 모듈/closure 배치와 순환 import 없는 전달 방식은 구현 전 검토 항목이다.

## 4. 안전한 복사와 형태 명세

생산자는 캡처한 intrinsic을 사용한다. 호출자 입력의 prototype, setter, Object 메서드를 신뢰하지 않는다. 새 객체는 null-prototype이며 각 필드를 defineProperty로 own enumerable data property로 정의한다. 하위 값을 복사한 뒤 nonwritable/nonconfigurable로 동결한다. __proto__, constructor, toString 같은 문자열도 일반 own 키로 보존한다.

입력 객체 열거·descriptor 획득은 최초 복사 단계에서 수행한다. accessor descriptor는 getter를 호출하지 않고 거부한다. Proxy 여부를 일반 JS로 완전히 판별한다고 주장하지 않는다. Proxy의 ownKeys/descriptor trap은 최초 입력 검사 중 실행될 수 있으나 그 Proxy 자체나 하위 원본 객체는 권한 대상이 되지 않는다. 출력은 생산자가 만든 일반 객체/배열만 포함한다. 이 차이는 초기 입력에서 모든 trap 실행 0회라는 보증이 아니다.

객체의 own enumerable 문자열 키 순서는 기존 Object.keys 순서로 고정한다. 숫자형 키/비숫자형 키/특수 키를 구분해 독립 테스트한다. symbol 및 non-enumerable 입력 필드를 새로 값 비교 대상으로 확대하지 않는다. 이들은 기존 복사 의미와 동일하게 제외하는 것이 초안이며, 특수 입력 거부 정책을 추가하려면 따로 명시한다.

배열은 Array.isArray가 참인 일반 배열로 출력한다. 각 인덱스를 defineProperty로 정의하여 Array.prototype의 인덱스 setter 개입을 피하고 length와 모든 인덱스를 동결한다. Array.prototype을 null로 바꾸어 기존 소비자의 map/iteration을 깨뜨리지 않는다. 입력 typed array는 기존처럼 숫자 배열로 복사하며 원래 typed array를 권한 대상으로 등록하지 않는다.

**미해결 admission 차이:** raw owned()는 sparse 배열의 빈 인덱스를 array[i]로 읽어 undefined 또는 상속 값을 dense 배열에 넣는다. 초안은 dense own data-index 배열을 최적화 경로의 명시 전제로 삼고 sparse/accessor-index 입력은 거부한다. 이는 기존 수용 범위와 다를 수 있으며 아직 승인된 규칙이 아니다. 실제 공개 producer corpus에 sparse 입력이 있는지 확인하고, 필요하면 hole→own undefined 정책을 별도로 동결해야 한다. 상속 값을 읽는 fallback이나 결과에 맞춘 규칙 변경은 금지한다. typed array 복사 또한 prototype/own-property 위장 및 detached/resizable 입력의 기존 처리와 대조해야 한다.

null-prototype 복사로 __proto__가 보존되면 기존 JSON.stringify 기반 stable 비교의 결과가 달라질 수 있다. 세 root와 stable()의 기준이 같은 의미를 쓰도록 확인하되, JSON 동등성만을 새로운 authority 증거로 쓰지 않는다.

## 5. authority 결속과 매 guard 검증

authority는 다음을 동시에 결속한다.

- producer가 만든 정확한 operators/OPS/viewport root identity와 모든 증명 대상 하위 노드
- bridge 인스턴스·ownerDocument·페이지 작업의 opaque scope와 signal/liveness
- 각 observer invocation의 실제 candidateInput 및 해당 first/verification guard
- 객체별 고정 키 순서/data-property 형태, 배열 길이·dense own-index 형태

동일 값의 다른 root, 다른 페이지/bridge/context, first/verification의 임의 proof 바꿔치기는 거부한다. 세 root가 두 pass에서 공유되는 현재 동작은 허용하되 각 guard의 enrollment가 그 root와 현재 scope에 결속되어야 한다. 공개 숫자 page 번호만으로 scope를 대체하지 않는다.

증명 메타데이터는 private registry와 closure 안에 보존하며 외부가 수정할 수 있는 배열·Map을 반환하지 않는다. 생산 도중 일부 노드를 등록했더라도 전체 복사가 완료·동결되기 전에는 사용 가능한 authority를 발급하지 않는다. 원본 입력의 객체는 등록하지 않는다.

guard는 권한·scope·root identity를 확인한 뒤 **현재 root에서 모든 값을 다시 읽어** 기존 private snapshot과 비교한다. 전후 모든 비교를 유지한다. 생산자가 고정한 own data-property 구조 덕분에 값 읽기가 getter/Proxy trap을 실행하지 않는 것이 목표다. 형태·키 목록만 재사용하며 값 일치 결과나 전체 graph 순회를 캐시하지 않는다.

객체 key 배열과 descriptor 객체를 반복 생성하지 않는다. 기존 키 수/순서·형태 검사에 대응하는 visit 및 전체 재귀 value visit는 누락하지 않는다. 2048/4096 키 상한, source 8M, marker 8M, metadata 한도를 그대로 유지한다. 없어진 실제 할당의 예약만 제거하며 키 메타데이터 보유 비용은 새로 선청구한다. V8 내부 순회 할당까지 0이라고 주장하지 않는다.

닫힌 accounting 여부는 wrapper 생성 전 requested identity에서 판정한다. wrapper 또는 임의 객체를 brand하지 않는다. **형태 authority와 닫힌 accounting 양쪽이 있어야** 최적화하며, 권한 없는 일반 입력·비닫힌 accounting·accounting 없는 기존 경로는 바이트 동일하게 유지한다. 잘못된 내부 authority는 조용한 generic fallback으로 숨기지 않는다.

font resolver, font bytes, FontFace, viewport, renderer, cleanupSucceeded, abort, 재진입 latch, sourceGuardFailed 영구 latch, callbackFailure의 첫 오류 보존은 생략하지 않는다. removed reserve에서 나던 오류의 시점까지 기존과 동일하다고 주장하지 않는다. 나머지 호출의 순서·오류 값 보존을 별도 검사한다.

## 6. 선청구와 수명

원본 상한·단위·원본 구조 예약을 유지한다. sourceMetadataBytes의 문서 누적 64MiB를 refund/reset/high-water로 바꾸지 않는다. 신규 authority가 이 누적 한도를 우회하는 별도 무제한 저장소가 되면 안 된다.

새 노드/키/registry/closure 메타데이터는 기존 bridge 예산에 **할당 전** 선청구한다. 선청구 성공분만 held ledger에 올리고 부분 실패 시 정확히 회수한다. 키 문자열 복사와 참조 보유를 구별한다. 현재 owned()의 entries 한도는 객체 개수만이 아니라 primitive를 포함한 방문 수이므로 이를 곧바로 노드 수로 오해하지 않는다.

정확한 nominal byte 상수와 visit 식은 아직 미확정이다. 상수는 source 기반 독립 식·단위 테스트로 구현 전에 고정한다. 새 메타데이터를 세는 데 필요한 사전 열거/descriptor 임시 할당도 누락하면 안 된다. 두 번 입력을 열거하여 크기를 세고 복사하는 경우 그 사이 변조와 trap 부작용을 고려해야 한다. 추정치 사후 청구는 허용하지 않는다.

렌더 중에는 생성 작업이 권한과 예약을 소유한다. 성공 시 page result/session으로 소유권을 한 번 이전한다. 반환된 두 font guard가 호출 가능한 동안 키·노드 metadata를 보유한다. 페이지별 retained 비용이 후속 페이지 peak/budget 계산에도 포함되어야 하며 현재 page reserve만 증가시키고 문서의 다른 페이지에서 잊으면 안 된다.

**sourceLeases 재사용 금지:** bridge 3664–3669에서 observePage finally 중 폐기되므로 반환 뒤 guard 수명과 맞지 않는다. 성공 session 생성은 3150대, resultSession 저장은 3170이며 session.revoke 및 releaseStrokeBuffers 경로와 결속한다. 신규 retained ledger가 기존 region 통계와 별개라면 그 합산·공개 stats 의미를 명시해야 한다.

복사 실패·중간 reserve/visit 오류·render 실패·abort·cleanup 실패·session revoke·bridge dispose는 권한을 먼저 무효화하고 private 참조/held lease를 한 번만 정리한다. 정리 중 새 오류가 기존 first error를 덮지 않는지 기존 catch 정책과 대조한다. 현재 bridge는 LIMIT 오류를 새 Error로 정규화하므로 공개 예외 객체 identity 전체 보존을 약속하지 않는다. 내부 최초 오류와 최종 public code를 나누어 검증한다.

## 7. 독립 선테스트와 native 완료 기준

순수 전제/RED:

1. raw pin·AST seam·default off·잘못된 query/module/조합·역복구 검증. 기존 pure cost와 owned prototype premise는 수정 없이 별도 유지.
2. __proto__ 객체/primitive, Object.prototype setter/enumerable 오염, Array.prototype index setter, 숫자형 키 순서. getter 실행 횟수와 새 복사본의 own descriptor를 독립 oracle로 확인.
3. dense/sparse/accessor-index/typed array·deep/nodes/keys 경계. 선택한 admission 정책을 fixture 결과 전에 동결.
4. 위조/재사용/동일값 다른 roots/한 root만 교환/다른 context·page/폐기된 authority 거부. factory에 원본 객체를 넣어도 원본은 brand되지 않음.
5. 모든 leaf 값과 키의 독립 mutation; 전후 live 값 전량 비교. font bytes/Face/resolver 변경, callback reentry·abort, throw undefined/sentinel 보존.
6. 선청구 exact/short-one, 부분 복사 실패, 발급 전·후 실패, 다중 page retained 합산, 이중 dispose, 실패 후 재사용. ledger는 logical bytes이며 RSS 증거가 아님.
7. generic 경로 원문/콜백 trace 동일. 최적화 경로의 value 방문 집합은 독립 leaf oracle, 예약 차이는 제거된 실제 할당과 신규 metadata 식으로 검증.

native 완료 기준:

- 총괄이 허용된 샌드박스 밖 로컬 Chromium에서 공개 fixture만 실행한다.
- baseline capacity는 실제 RED가 있을 때만 RED로 기록한다. 현재 3쪽 GREEN을 실패로 다시 해석하지 않는다. 10쪽도 GREEN이면 효과·필요성 결론을 갱신한다.
- full parser 결과, 실제 query 수, 모든 first/verification 및 전후 guard, frame/RGBA, cleanup을 off/on/off로 대조한다.
- source 64MiB와 8M visits, bridge marker/메모리, guard metadata 한도를 각기 기록한다. 초기 authority 비용·다음 페이지 retained·반복 비교 비용을 분리한다.
- 합성 변조·재진입·abort·폐기 반례를 native로 확인한다. Node 성공만으로 getter/Proxy·native lifetime 검증 완료를 주장하지 않는다.
- 효과 기준은 미리 고정된 실용 fixture의 완료 여부와 비용으로 판단한다. candidate 출력으로 기대값을 만들거나 결과에 맞춰 fixture 밀도/예산을 조정하지 않는다.

## 8. 미해결 결정과 제외 범위

- 가장 먼저 걸리는 한도가 bytes인지 visits인지 미확정이다. descriptor 제거는 K-key 객체 비교당 최대 128K의 기존 명목 예약을 줄일 근거가 있지만, 신규 metadata와 나머지 임시 할당·전체 visit가 남는다. 충분한 개선이라는 주장은 아직 불가하다.
- 안전한 복사로 인한 특수 키·sparse/accessor 입력 수용 차이, metadata byte/visit 식, 기존 region retained와의 연결, 내부 모듈 배치는 공식 구현 전 검토 대상이다.
- 권한 생산/전달/폐기 자체가 새 안전 경계이므로 단순 Object.keys 최적화로 표현하지 않는다. 현재 초안은 구현을 승인하지 않는다.
- parser 동기 batch는 제외한다. query 사이 변화 후 복원을 놓칠 수 있어 각 query 전후 guard와 동일 계약이 아니다. 별도 검출 경계 결정을 요구한다.
- 검증 결과 캐시, 전체 equality/byte/font 검사 생략, 한도 상향, reserve 환불·리셋, generic 콜백 순서 변경, source bbox/owner 정책 변경은 금지한다.
- 제품 기본값·CI·배포·실제 자료 처리 승인은 이 문서에 포함되지 않는다. 코드 변경이라는 이유만으로 사용자에게 재승인을 요청하지 않되, 위 검출 범위 변경을 기존 승인으로 간주하지 않는다.
