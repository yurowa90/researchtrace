# Sparse geometry snapshot 독립 경계 점검표

보완 Opus 응답은 읽지 않았다. 공개 원본 `sparse-pixel-provenance.ts` SHA256 `704598a6f6d1bb276aeafc942398d252a51d42d0da9e7bdabd8b1e812c4d13d6`과 앞선 raw-width308 정적 반례를 기준으로 작성했다. 제품·시험 작성/실행·브라우저·실자료·모델 호출을 하지 않았다.

검토할 새 계약: tile의 x/y/width/height는 own-data descriptor의 primitive number를 각각 한 번 확보하고, 이후 검증·loop·global pixel·offset은 그 local 값만 사용한다. accessor/상속 geometry는 거부한다. caller 객체를 동결·수정하거나 전체 ownKeys를 열거하지 않는다. beforeRGBA/afterRGBA는 기존 ArrayLike 계약을 유지하며 방문한 pixel마다 before의4개 channel 다음 after의4개 channel을 각각 한 번 읽는다. 이는 **기존 동적 geometry 동작과 의도적으로 다른 숫자 API 계약**이며 source/native 권한이 아니다.

| # | 필수 tiny 가상 사례 | 고정할 결과 / 비교 경계 |
|---|---|---|
| 1 | page2×1, own-data tile(0,0,2,1), frozen 또는 non-writable/non-configurable 네 필드. 2pixel 중1pixel만 변화. plain/typed byte ArrayLike 양쪽. | 정상 frozen 필드도 수락하고 caller property descriptor/내용 불변. geometry value를 얻는 descriptor 호출은 필드별1회. 원본과 paints/origins/readBytes/memberships/originVisits 및 byte 접근 순서 동일, 새 peak는 별도 회계 oracle. geometry `get` 횟수는 원본 반복 접근과 같다고 요구하지 않는다. |
| 2 | x own getter(호출 시 counter++), width가 prototype getter, height inherited plain data를 각각 별도 tile에 둔다. 나머지는 정상. | accessor getter 호출0으로 거부, 상속 data도 own 계약상 거부. byte 접근0. 원본이 수락하거나 getter를 부르던 입력이어도 동일 trace를 요구하지 않는다. descriptor 검사 순서를 고정한 뒤 첫 불량 필드 뒤 descriptor를 더 읽는지 여부도 계약으로 정한다. |
| 3 | geometry 값에 Number 객체/valueOf counter, 문자열'1', NaN, Infinity,−1,0 width/height, fraction; 정상 경계 tile x=pageWidth−1,width=1과 초과 width=2. | primitive number·safe integer/양수 크기·page bounds 규칙 유지. coercion/valueOf 호출0, byte 접근0 거부. −0은 기존 integer/좌표 정책대로0과 동등하게 취급하며 불필요한 새 거부를 추가하지 않는다. pixel/offset와 area×8 safe-integer 경계도 snapshot값으로 검사한다. |
| 4 | 앞선 raw-width 반례: width getter 최초4회1/이후2, byte ArrayLike length4이지만 index0..7 유효, support=clipped=[0,1]. | 원본 peak308 성공은 기존 동작의 정적 oracle이고 새 계약은 width accessor 단계에서 getter 호출0/byte 접근0으로 거부해야 한다. 새 코드에서 old308 성공·동일 gettrace를 요구하면 새 계약과 충돌한다. 평범한 own-data width1 대조군에서는2pixel coverage가 실패해야 하고, width2/length8 대조군은 정상 성공해야 한다. |
| 5 | own-data width1,height1 tile의 첫 before channel getter가 caller tile.width=2,height=2,x=1로 바꾼다. byte 객체는 여분 index도 제공한다. | 이미 잡은1×1 geometry로 정확1pixel의8channel만 읽는다. 변경된 필드를 재조회하거나 추가 pixel/offset을 읽으면 실패. caller가 스스로 수행한 변이는 존재할 수 있으나 구현이 이를 되돌리거나 freeze하면 안 된다. 변경 뒤 caller raw 값 자체와 snapshot 결과를 구분한다. 원본의 범위 확장 trace와 동일성을 요구하지 않는다. |
| 6 | Proxy의 geometry `get`/`ownKeys`는 throw하도록 하고 getOwnPropertyDescriptor는 정상 own-data descriptor를 반환. 별도 사례에서 x descriptor trap이 뒤의 width data를1→2로 바꾸거나, trap이 throw/dispose한다. | 정상 Proxy에서는 geometry get/ownKeys 호출0, descriptor4회, byte 접근은 원래 경로. 네 descriptor는 순차 snapshot이지 원자적 동시 snapshot이 아니다. x→y→width→height 등 정한 순서에서 포착한 조합 전체를 검증해야 한다. descriptor trap 부작용/throw를 없다고 가정하지 않는다. trap에 의한 dispose 뒤 정상 성공·상태 부활은 금지하며 후속 읽기 중단점은 별도 명시한다. Proxy가 보고한 descriptor는 provenance 인증이 아니다. |
| 7 | 첫 tile 정상, 둘째 tile에 duplicate unchanged pixel과 byte getter sentinel; 별도 사례에서 잘못된 geometry+잘못된 byte, byte-length 불일치, read cap 부족, 마지막 channel256. | duplicate는 해당 pixel byte 읽기 전에 거부하고 before4→after4 순서는 유지. geometry/length 오류는 bytes 전에 거부한다. read charge와 메모리 admission의 기존 선후관계를 별도로 고정하고 old LIMIT 경로의 변경을 새 geometry 거부와 섞지 않는다. 정상 own-data tile에서만 원본 전체 byte/비geometry trace를 직접 대조한다. |
| 8 | descriptor trap throw 또는 후반 byte getter throw로 push 실패한 뒤 동일 stream의 push/finish 재시도; 정상 성공 뒤 caller tile/bytes/list 변이와 dispose; descriptor trap의 dispose 재진입. | 실패 stream은 poison되어 부분 결과를 발행하거나 retry credit을 얻지 않는다. 정상 완료 결과는 caller 변이에 영향받지 않으며 dispose 뒤 저장한 result getter는 거부한다. 기존 오류 객체 identity 보존은 API 계약이 아니므로 오류 code·상태·읽기 중단을 비교한다. 기존 push의 모든 재진입이 이미 안전하다고 전제하지 말고 새 descriptor callout에서의 결과를 명시한다. |

## Trace를 비교하는 방식

시험의 tile는 getter/Proxy를 가진 **원 객체 그대로** 전달한다. `{...tile}`, Object.assign, structuredClone, getter값을 미리 읽어 만든 wrapper는 금지한다. 이 방식은 getter를 사전 호출하거나 own-data로 바꿔 거부 전제를 없앤다. 원 tiles iterator를 검사할 때 `.map`으로 새 배열을 만들어 대체하지 않는다. 로그 wrapper 자체가 어떤 caller 접근을 추가하는지도 분리한다.

정상 정적 own-data 입력에서는 source/list/tiles iterator/byte-array 접근 순서·byte 값·거부 분류·계수의 원본 동등성을 검사할 수 있다. geometry 조회는 원본 `get` 반복에서 신규 `getOwnPropertyDescriptor` 각1회로 바뀌므로 전체 raw trace equality는 성립하지 않는다. **geometry 사건만 명시적으로 분리하고** 나머지 trace의 exact equality와 신규 geometry 전용 assertion을 모두 검사한다. getter·상속·metadata mutation·descriptor 부작용 사례는 새 계약 oracle을 적용하며 원본 동등성이라고 부르지 않는다.

snapshot geometry가 유한한 page 내부 정수이고 loop가 local만 쓰면 방문 수≤선청구 area, global id 범위, offset 범위의 전제를 다시 세울 수 있다. 그러나 이 변경만으로 padding/residual 이관의 peak dominance, 모든 first-failure 동등성, 실제 heap/RSS, renderer source 인증이 자동 증명되지는 않는다. geometry의 새 거부와 원본 LIMIT 입력의 더 늦은 읽기 허용은 서로 다른 승인·검증 경계다.
