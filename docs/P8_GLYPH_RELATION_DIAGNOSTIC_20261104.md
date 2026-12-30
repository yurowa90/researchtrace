# 첫 글자 기여 거부의 후속 그리기 관계 진단

기준 `c45ec32`. 목적은 기존 reason13·mask17의 첫 거부 행이 자기 stroke, 다른 글자, 도형 또는 이미지에 의해 변했는지 구분해 다음 최소 보완을 선택하는 것이다. 제품·원문·한도는 변경하지 않는다. 원격CI·push·병합·배포·운영 변경은 보류한다.

## 최소 관측 계약

- 기존 exact3-frame·reason13·mask 평가를 재사용한다. 새 `markerGlyphRelations`는 기본 false, 기존 `markerGlyphDetails`가 필요하며 mask17에서만 추가 평가한다.
- 반환은 고정 숫자 분류 한 개다. 원문, Unicode, font, 좌표, paint/order/glyph 주소를 반환하지 않는다. call·쓰기·객체/배열 생성 없는 식과 기존 `throwOnSideEffect`·2초 한도를 유지한다.
- `assessments`의 frozen data row·source와 정수 index만 읽는다. 현재 paintId/source.paintId가 index에 결속되는지, 후속 행은 더 큰 유효 index이고 두 paintId가 일치하는지 검사한다. 인접 행은 동일 operator/glyph의 fill→stroke 모양인지로만 분류한다. 정확한 PDF mode를 직접 읽었다고 주장하지 않는다.
- group 분류 g=0은 undefined, g=1은 배열 원소0이다. 원소1은 mask17과 모순되어 거부한다. composition 분류 c=0은 undefined, c=1은 원소0, c=2는 원소1이며 마지막은 stroke 행에만 허용한다. typed array의 length/buffer/byteLength는 조회하지 않는다. 기대한 변수·object·정수·enum 전제가 없거나 mask17과 유효 rescue flag가 모순되면 -1 또는 진단 무효다.
- disturbance는 자기 glyph fill/stroke, 다른 glyph fill/stroke, geometry-fill, geometry-stroke, image로 구분한다. `disturbedAt`은 최초로 기록된 후속 변화이며 모든 가림 이력이 아니다.
- `paints.sourceSlot`(V8에서 사라질 수 있음), 이미 비운 witnessGroups/sourceSlots는 읽지 않는다. g=0/c=0은 비대상·미관측·바인딩 미가용·해제 상태를 구분하지 못한다. 배열 원소0도 비대상·실패·전파를 구분하지 못하므로 정확한 omission0 또는 source/native 결속 실패로 해석하지 않는다.
- 고정 크기 숫자 histogram만 보존한다. 추가 평가 성공 뒤 reply/mask/관계 카운터를 await 없이 함께 갱신한다. 실패하면 세 카운터 모두 갱신하지 않는다. stop drain 뒤 관계 합계=mask17 횟수인지 확인한다. 기존 event2000·조건64·종료 경계는 유지한다.

## 선 테스트·실행 순서

공식 Opus 선 검토 후 가상 RED를 먼저 커밋한다. Node는 종류·주소 결속·음수/범위/잘못된 이웃·flag 모순·AST 금지 연산·off·원자적 실패·종료 일치를 확인한다. 총괄은 허용된 샌드박스 밖 로컬 V8 frame과 기존 covered 가상 원문 off/on/off에서 전체 결과·RGBA·정리 동일성을 확인한다. 기존 가상 사례를 재사용하며 새 실제 원문을 만들거나 외부에 전송하지 않는다.

구현·Opus 최종 검토·로컬 검사 후 총괄만 실제1건을 기존 별도 후보로 다시 읽는다. 숫자 분류가 유효할 때만 다음 가상 반례를 선택한다. 정상 추출 전25건으로 확대하지 않는다. 진단 성공은 정상 추출 성공이 아니다.

## 선 테스트 동결

공식 Opus 선 검토의 B1~B6를 선 테스트로 고정했다. Node24개는 새 API 부재에서 RED이며 제품 동작 결함의 재현은 아니다. 총괄의 샌드박스 밖 V8에서는 retained Uint8Array 정수 index 읽기와 없는 변수 거부2개가 통과했고 새 분류·native5개는 API 부재로 실패했다. typed array 관측 불가 시 중단 조건은 통과했다. RED 커밋 후 구현한다.

추가 원문 pin은 sparse producer의 최초 `disturbedAt ??=` 의미를 보호한다. 출력은 Opus의 혼합기수0..335 분류(own/pair/dc/adj/g/c), 고정336칸 histogram이다. flags의 scope와 허용 대입을 raw/served bridge AST에서 확인한다. sparse 원문 pin은 served sparse 모듈의 인증을 뜻하지 않는다.

## 구현·최종 검토 확인

선 테스트 `56bcc6f` 뒤 구현했고, TS non-null wrapper 재대입 반례를 `2f978c0`에서 RED로 고정한 뒤 보완했다. 신규 Node25개를 포함한 관련 Node104/104가 최종 코드에서 통과했다. 샌드박스 밖 로컬 V8 frame11/11은 wrapper 보완 전의 바이트 동일 식을 검사한 결과다. 최종 native covered off/on/off1/1은 wrapper 보완 후 plan/start와 결과·RGBA·정리 동일성을 검사했다. 대상 lint/format도 통과했다.

공식 Opus5.5 최종 검토는 차단0·코드 조건부 승인이다. 요구한 최종 Node104개와 native 재실행1개를 실제 출력으로 확인해 두 조건을 충족했다. 검토는 공개 코드·가상 테스트의 정적 검토이며 학생 원문은 제공하지 않았다. 문서의 flags 분류를 검토 의견에 맞춰 정정했다. `disturbedAt`은 최초 변화이고 flags는 reply 시점의 바인딩이라는 해석 한계를 유지한다. 원격CI·push·병합·배포는 보류한다.

## 실제 1건 비교·다음 보완

총괄의 승인된 별도 로컬 후보에서 실제1건을 약131.6초에 읽었다. 숫자 진단481회·오류0·ready/valid/stopped=true다. mask17 한 건은 class31(own0, pair0, dc2, adj1, g0, c1)로 분류됐다. 최초 후속 변화는 바로 다음의 다른 glyph fill이며, 같은 glyph fill→stroke 인접 모양이 아니다. g0은 undefined 분류로 바인딩 미가용·해제·비선정 여부를 구분하지 않는다. PDF mode나 최종 전체 가림으로 해석하지 않는다.

reader 반환·신원 일치는 확인했지만 정상 추출은 실패했다. 최종 성적·출결·활동은0이며 직전 전체 JSON과 같다. 원본·제품 불변, 외부 요청·쓰기·페이지 오류0이다. 정상 추출 전25건으로 확대하지 않았다.

다음 최소 단계는 공개 합성 원문에서 인접한 서로 다른 단일 fill glyph의 부분 겹침과 완전 덮임을 독립 원본 렌더·정확한 glyph 생략 결과로 구분하는 것이다. 기존 composition 음성 회귀를 완화하지 않으며, 기존 mode2 witness를 단일 fill에 적용할 전제와 비용을 선 검토한다. 양수 픽셀 기여가 문자 전체 가독성이나 숨겨진 원문의 공개 허가를 뜻하지 않는다. 별도 source bbox 예외는 B1~B8 증거 미완료로 구현 보류를 유지한다.

Astra의 후속 읽기 전용 검토는 기존 `mode2-marker-minimal-pretests.test.mjs`의 독립 원본 renderer에서 단일 호출 생략을 재사용하도록 제안했다. 부분 겹침은 각 glyph 기여가 모두 양수, 완전 가림은 앞 glyph0·뒤 glyph 양수, 주소·호출 불일치는 미확정 거부로 선행조건을 확인한다. 아직 실행한 결과나 제품 RED가 아니다. `bridge-text-composition.test.mjs`의 세 번째 glyph/흰 가림 음성 기대와 제품 bbox 거부는 변경하지 않는다.
