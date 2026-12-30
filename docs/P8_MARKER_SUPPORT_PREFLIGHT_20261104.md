# 표시 빈칸의 source bbox와 실제 support · 구현 전 계약

2026-11-04, 기준 daf5b86. Astra 독립 공개 코드 조사와 총괄 대조를 공식 Opus 선 검토에 제공했다. 판정은 **구현 보류(조건부)**다. 공개 가상 자료의 선행조건을 확인하는 단계이며 제품 수정 승인이나 실제 자료 허용의 증거가 아니다. 원격CI·push·병합·배포·운영자료 변경은 보류한다.

## 목표와 기존 경계

원문 operator bbox가 빈 타일에 겹치지만 정확히 결속한 전체 glyph의 source/native support가 타일에 없는 경우만 별도로 증명한다. 기존 기여 검증·hidden·clip·owner·font/source·native전체화면·수명·한도를 우회하지 않는다. 첫 구현은 PAGE 형태 전체와 ambiguous owner를 예외에서 제외한다. 의미 있는 no-paint를 alpha0으로 통과시키지 않는다.

## 제안하는 최소 경로

- observed-read.ts의 prepareMarkers sourceText 루프(기준1363): 겹치는 operator의 모든 source glyph/paint 피복과 원문에서 미리 고정한 owner 조건을 검사하는 비재귀 내부 helper. unsupportedPixels 호출은 재귀를 만들므로 사용하지 않는다. 기존 sourceCells 빈셀/닫힌 경계/1~2개 exact tile과 실제owner 대조 유지. 실제support로 owner를 다시 선택하지 않는다.
- two-pass-pixel-bridge.ts의 inspectMarker sourceText 루프(기준2815): 같은 세션의 source glyph/native/paint/support/assessment identity와 두 pass의 source text proof 목록 일치를 확인한다. 기존 pageRegion 내부 query로 타일 전체의 text support와 clipped support 무접촉을 요구한다. 공개 pixels.visit 호출은 visiting latch에 걸리므로 내부 index만 사용한다. 새 renderer·전역 mask·중복 index·caller의 true 증거는 만들지 않는다.
- observer의 전체 source/native event 수·ordinal·mode별paint·font 결속, sameSlot, bridge의 정확 key 결속을 재사용한다. 검증된 no-draw whitespace만 기존 허용 범위를 유지한다. source/font guard를 새 판정 전후에 유지하며 그 비용도 기존한도에 청구한다.
- pageRegion.visit는 양의 면적 교차만 검증한다. 닫힌 pixel-square 경계 접촉까지 제외하려면 device 좌표 각축 후보pixel `ceil(left)-1 .. floor(right)`를 보수적으로 조회한다. 페이지밖은 미확정으로 두며 epsilon 축소/서브픽셀 무접촉 추정 금지. query·visit·marker·retained 메모리는 기존 예산을 사용한다.

## 선 테스트와 독립 기대값

1. bbox 침범·glyph alpha 무접촉·전체 RGBA 동일은 기존 grouped/split/TJ 독립 원본으로 확인한다. **원문 owner 유일성과 전체 피복을 추가 확인한 뒤에만** 제품 양성을 기대한다. 이 전제가 없으면 제품을 고쳐 통과시키지 않고 전제 미확정으로 둔다.
2. marker선과 떨어진 타일 내부 glyph, clip으로 지워진 glyph, 이후 opaque paint로 가려진 glyph는 source support가 닿으면 거부한다.
3. hidden/Tr3/text clip/PAGE fallback/meaningful no-paint, mode2 stroke누락, glyph중복·다른order/ordinal/call/font차용 거부. 기존 verified noDraw 공백은 별도대조한다.
4. owner없음·복수owner·다른actualowner·경계/모서리접촉·fractional tile·인접 비접촉을 구분한다. bitmap 무hit만으로 source/owner 승인하지 않는다.
5. source/font폐기·abort·dispose·재진입·정확예산한도초과·첫오류보존·cleanup과 기존bbox비겹침 경로 유지.

## 독립적인 부분 덮임 특성화

제품 변경 없이 기존 minimal mode2 fixture에 half-covered 한 종을 추가한다. 첫 원문1의 기존 fullcover 직사각형 `[26,956.75,23,18.5]`(PDF좌표)에서 위쪽 절반 `[26,966,23,9.25]`를 사전 고정한다. 전체RGBA/정확fill→stroke두호출 생략/native/source동일성 oracle을 유지하고 `0<Dhalf<Dnormal`, normal/half 원본RGBA 차이>0, 다른 동일문자 glyph의 독립 기여 불변을 확인한다. 실제부분덮임이 아니면 fixture 전제실패로 처리하며 alpha를 보고좌표를후행선택하지않는다. 이 특성화는 새marker허용 계약이 아니다.

## 남은 쟁점

[공식 Opus 선 검토](P8_MARKER_SUPPORT_DESIGN_20261104.json)는 B1~B8을 제시했다. 현재 자료구조만으로 원문 operator 전체 피복·유일 owner·두 pass의 text proof 일치를 인증했다고 할 수 없다. 기존 hard reject와 원문 검사, 자원 한도는 유지한다. source bbox 예외가 기여 거부 mask17을 해결한다고 가정하지 않는다.

| 조건 | 필요한 증거와 현재 범위 |
| --- | --- |
| B1/RP1 원문 owner | 세 가상 자료 모두 같은 비표적 owner 전제 불충족. grouped/TJ는 target을 가로지르는 operator 하나로 owner가 없고, split은 두 operator가 서로 다른 비표적 셀에 속한다. 초기 '둘째 probe가 표 밖' 가정은 가로 배율 상속을 빠뜨렸으므로 철회했다. |
| B2/RP2 거부 위치 | 세 가상 자료 모두 수명 내 original bridge의 direct 조회에서 source-text-in-target-tiles를 진단 관측했다. 이 reason 자체를 기대값으로 강제하지 않으며, 교차 행의 귀속은 reader 목록 범위다. native 선행 거부로 대신 판정하지 않았다. 추가 조회가 있는 계측 reader 결과이며 비계측 reader 동등성은 주장하지 않는다. |
| B3 페이지 위험 | unresolved bbox·text clip·hidden·미지원 mode·Type3/path text가 있으면 첫 후보 예외는 페이지 전체에서 금지한다. |
| B4/RP6 두 pass 결속 | 길이·order·bbox 네 값의 Object.is 동일·visible을 비교하는 선 테스트가 필요하다. 아직 구현하지 않았다. |
| B5/RP0 경계 | 정수 viewport와 canvas 크기 동일 조건, 닫힌 pixel-square 범위, 정규화 왕복 오차의 바깥 확장과 페이지 밖 미확정. 순수 산술 검사는 정규화 변환 전체의 증명이 아니다. |
| B6/RP4 채널 | 합성 index의 support/clipped 독립성은 확인하되 native의 clip 전 support 의미를 대신 증명하지 않는다. |
| B7 교집합 | reader 원문 owner 검사와 bridge 타일 전체 support 검사가 모두 완결적으로 통과해야 한다. 아직 구현하지 않았다. |
| B8/RP5 수명·비용 | 기존 index의 정확한 한도·첫 오류·재진입·폐기 검사는 bridge/source/font/abort 통합 증명과 구분한다. |

## 부분 덮임 검사의 정의

`D`는 원본 PDF.js 전체 RGBA와 해당 source glyph의 fill→stroke 두 native 호출만 생략한 전체 RGBA가 다른 **픽셀 수**다. 제품의 group 결과로 기대값을 만들지 않는다. 고정 상단 절반의 원본 투명 렌더에서도 위·아래 alpha가 모두 존재하고, 첫 glyph의 두 호출을 생략하면 해당 영역 alpha가 0이어야 한다. 정상 원본과 부분 덮임 원본의 차이는 사전 고정한 덮임 직사각형 안에만 있어야 한다. 다른 동일문자의 기여는 변하지 않아야 한다.

첫 실행의 HALF_COVER_SOURCE_TEXT_CHANGED는 가상 하네스가 PDF.js의 `setTextMatrix([Float32Array(6)])`를 평탄 배열로 가정한 전제 오류였다. 원문 좌표는 그대로 두고, 핀된 표현의 Float32 변환을 `Math.fround(650.475)`로 명시했다. 원본의 `f*` 명령에 맞춰 eoFill만 허용한다. 오차 허용치를 늘리거나 관측한 좌표로 fixture를 바꾸지 않았다.

부분 덮임의 기여 유지·marker verified는 글자 전체의 가독성이나 원문 의미 판독 보증이 아니다. 기존 원문 재현·기여 보존 계약의 관측이며 실제 자료의 mask17 원인으로 일반화하지 않는다.

`half`는 사전 고정한 덮개 직사각형의 절반을 뜻한다. 실제 글자 잉크의 50%라는 뜻이 아니다. 이번 가상 사례에서는 34픽셀 중 위쪽 9픽셀에 덮임이 발생했고 아래쪽 25픽셀이 남았다. 기존 4종 assertion 본문 해시는 기준 `daf5b86`의 해당 for-loop 본문에서 산출한 값이며, 새 파일에 적힌 값만으로 원본 보존을 주장하지 않는다.

## 원문 배율과 원문 소유 실행 결과

총괄과 Sol이 동결된 공개 PDF의 content stream을 독립적으로 읽었다. 기존 stream의 마지막 `Tz`는 42.85714이고 추가 stream은 이를 바꾸지 않는다. `q`·`BT`·`Tm`은 가로 배율을 100%로 초기화하지 않는다. Tc/Tw/Ts는0, CTM은 identity, source fontMatrix는 .001, fontSize는10이다. 117개 공백 또는 TJ의 -58500 간격은 같은 source 진행량을 만든다.

기존 generator의 740pt 주석은 배율100%를 가정한 의도 설명이다. 이번 계약에서는 원문 Tz 상속을 확인한 위 계산으로 정정하며 generator 실행이나 PDF 바이트를 변경하지 않는다. 셀 x 경계는 원래 source 규칙선75/180/390/480pt를750으로 나눈 값, y 경계는 source540.75/493.5pt를1050pt의 위쪽 좌표로 바꾼 값이다. operator layout과 PDF.js recorded bbox는 서로 다른 기하이며 혼용하지 않는다.

따라서 둘째 glyph의 원점은 `150 + (42.85714/100) × (5 + 585) = 402.857126pt`, 끝은404.999983pt다. source state의 정확한 확인과 이 독립 산술을 제품 layout과 대조했다. 부동소수 산술 대조의 허용치는 테스트 안에서만 쓰며, owner 포함 경계·제품 query에는 오차 여유를 추가하지 않았다.

hook의 Tc/Tw/Ts와 CTM 기록 일부는 검증 후 적은 상수다. 근거는 해당 기록값의 외부 비교가 아니라 source OPS에서 비영 spacing·비identity CTM을 거부하는 내부 `rpNeed` 검사다. 직접 호출1회의 실제 근거는 hook 안의 호출 지점이 하나인 정적 구조와 hook hits===1이다. 호출 직전 지역 카운터는 이 구조를 기록할 뿐 독립적인 native 계측으로 주장하지 않는다. reader 결과는 추가 조회의 예산·상태 영향을 받은 계측 결과이며 정상 비계측 추출을 대신하지 않는다.

Opus의 첫 하네스 검토는 B1 특성화를 통과시켰지만 B2 귀속과 빈 셀 확인은 보완을 요구했다. 이에 표적의 `items.length===0`, reader가 가진 전체 source proof 행 중 실제 양의 면적 교차 목록, 독립 원본 native bbox 기준값과 source order의 결속을 추가했다. 이는 reader 목록의 귀속이며 private bridge 목록과 동일하다는 증명은 아니다. 두 pass/source 목록 대조(B4/B7)는 여전히 미완료다.

원본 PDF.js만 사용하는 `marker-bbox-alpha-characterization.test.mjs`를 별도 실행해 recorded bbox를 관측했다. `marker-native-bbox-reference.json`은 이 원본 관측을 동결하며 제품 출력으로 생성하지 않는다. 양쪽 테스트가 이 기준을 읽고, 독립 native 테스트는 다시 원본에서 같은 값을 얻는지 검사한다. PDF/PDF.js 해시, page2·750×1050·scale1, 마지막 의미 있는 `12`의 source 순서와 operator 수(1/2/1)를 고정했다.

원본 관측에서 split의 **첫** recorded bbox가 타일을 가로지르고 둘째 bbox는 타일 밖에 있다. 기존 '둘째 TJ가 간격을 포함하므로 둘째 proof가 겹칠 것'이라는 가정은 철회했다. layout은 글자 배치 산술이고 recorded bbox는 원본 렌더러의 관측이므로 동일하다고 추정하지 않는다. owner 검사는 동결된 원본 xyxy를 xywh로 변환해 reader source proof와 exact 비교하고, 기대 교차 집합도 이 원본 기준에서 계산한다. 다른 source 행이 거부를 대신 설명하면 실패한다. private bridge 목록과의 동일성은 아직 증명하지 않았다.

부분 덮임·기존4종은 샌드박스 밖 로컬 Chromium5/5를 통과했다. 별도 실행은 owner 브라우저3개·독립 원본 native 브라우저1개·순수 산술1개로 총5개가 통과했다. 두 묶음은 구성과 범위가 다르다. Opus 최종 정적 SCOPED_PASS·차단0 뒤 비차단 권고 assertion2개를 추가했으며 보완 후 같은 구성의 최종 재실행도5/5로 통과했다. 별도 Node 검사20/20은 RP0/RP4/RP5와 fixture 무결성 범위다. 이는 **실패한 양성 전제를 정확히 특성화한 성공**이며 bbox 예외 구현 성공이 아니다.

현재 자료는 owner 조건까지 충족하는 양성 fixture로 사용할 수 없다. 다음에는 실제 거부 행의 원문 결속·그룹 기여 경로를 숫자 진단으로 좁히고, owner와 전체 피복을 독립적으로 증명할 수 있는 가상 원문 계약부터 준비한다. 기존 bbox 거부나 전체 glyph 기여 검사를 생략하지 않는다. 정상 reader의 실제1건 및25건 성공은 여전히 미완료다.

[검증 기록](P8_MARKER_PREFLIGHT_VALIDATION_20261104.json) · [가상 테스트 Opus 검토](P8_MARKER_PREFLIGHT_TESTS_REVIEW_20261104.json) · [owner 최종 Opus 검토](P8_MARKER_OWNER_REVIEW_FINAL_20261104.json)

## 이번 판정과 다음 순서

공식 Opus 최종 검토는 고정 가상 자료의 B1 특성화와 보정한 B2 reader 귀속만 SCOPED_PASS다. 검토자가 브라우저를 재실행한 것은 아니며 실행은 총괄이 수행했다. 제품 source bbox 예외는 B1~B8 조건 미완료로 구현 보류다. PDF.js recorded bbox가 첫 glyph의 배치보다 넓은 원인은 별도 미확인이다. 이를 glyph 잉크 또는 operator의 의미상 범위로 재사용하지 않는다.

1. 실제 첫 기여 거부 행을 원문 order·glyph ordinal·후속 그리기와 결속하는 제한된 숫자 진단의 선 테스트를 준비한다. 실제 내용은 외부 검토에 보내지 않는다.
2. source owner·전체 glyph 피복·두 pass 목록 동일성을 충족하는 가상 양성/거부 사례를 먼저 마련한 뒤 최소 제품 보완을 검토한다. 현재 세 사례를 억지로 양성으로 바꾸지 않는다.
3. 보완이 검증된 경우에만 실제1건을 다시 정상 경로로 대조하고, 통과 후25건으로 확장한다. 변하지 않은 제품으로 같은 실제 자료를 반복 실행해 성공처럼 보고하지 않는다.
4. 원격CI·push·병합·배포·운영자료 변경은 사용자 보류를 유지한다.
