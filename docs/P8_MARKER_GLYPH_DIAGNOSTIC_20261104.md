# 글자 기여 거부의 조건별 로컬 진단

2026-11-04. 제품 거부 조건을 변경하지 않고 기존 `glyph-contribution-not-verified`의 최초 거부 row를 고정 숫자 mask로 구분한다. 실제 원문·문자·식별자·좌표는 보고하지 않는다. 원격 CI·push·병합·배포·운영 자료 변경은 보류다.

## 먼저 확인한 기존 구현

기존 mode2 소비를 다시 구현하지 않는다. 샌드박스 밖 로컬 Chromium에서 아래 세 파일의 10개 검사가 85.5초에 모두 통과했다. 실패·취소·생략 0이다. 가상 source/native·omission·reader 소비 검증이며 실제 문서나 전체 P8 성공은 아니다.

- `tests/browser/mode2-marker-minimal-pretests.test.mjs`: 4개.
- `tests/browser/mode2-marker-consumer-pretests.test.mjs`: 4개.
- `tests/browser/mode2-consumer-integration-pretests.test.mjs`: 2개.

별도 독립 alpha 검사도 원문 operator bbox가 표적 타일에 침범하지만 실제 glyph alpha는 타일·경계 envelope에 없는 것을 가상 원본에서 확인했다. grouped/split/TJ의 RGBA는 같으며 bbox 차이에 따른 인과, 원문 owner, 제품 허용을 증명하지 않는다. [별도 미검토 계약](P8_MARKER_EMPTY_TILE_CONTRACT_20261104.md)을 따른다.

## 진단 계약

`markerGlyphDetails` 기본값은 false이며 `markerCauseDetails`가 필요하다. 기존 reply breakpoint·정확한 세 frame·site·status/reason 검증을 재사용한다. reason13에서만 caller frame의 고정 원시 조건을 한 번 더 평가한다.

| bit | 의미 |
| --- | --- |
| 1 | verified가 false이고 composed도 false |
| 2 | clipLoss 양수 |
| 4 | occludedSameColor 양수 |
| 8 | boundaryContact true |
| 16 | disturbedAt이 null이 아니고 composed false |

clipLoss·occludedSameColor 및 null이 아닌 disturbedAt은 0 이상 안전한 정수다. verified·boundaryContact·composed는 boolean이다. source.kind는 text-fill/text-stroke이며 row/source shape도 검사한다. 호출·쓰기·객체 생성 없는 식으로 숫자 하나만 반환한다. 알 수 없는 타입은 -1, 실제 거부 위치에서 0도 진단 무효다.

정확한 4문장 루프(visitMarker, kind guard, composed, 5항 guard), 이름 결속, reason13 call span을 원본 TS와 served JS에서 확인한다. mask 검증까지 끝난 뒤에만 reason13 횟수와 histogram을 함께 증가한다. stop의 마지막 drain 뒤 32개 bin 합계와 reason13 횟수, bin0=0을 확인한다. 기존 event 2,000회·CDP 2초·conditions 64개 상한은 유지한다.

현재 pinned owned 생산자의 fresh/frozen data property가 전제다. throwOnSideEffect가 순수 getter 실행까지 차단한다는 보장은 하지 않는다. prototype 오염·적대적 개발 서버를 인증하지 않는다. 보고는 ready/valid/stopped가 모두 true이고 errors가 없을 때만 해석한다. 최초 거부 row 조건이며 전체 글자 수·발생 위치·composed 근거의 종류를 뜻하지 않는다.

## 선 검토와 선 테스트

공식 Opus 5.5는 B1–B7 조건을 반영한 선 테스트 진행을 허용했다. [선 설계 검토](P8_MARKER_GLYPH_DESIGN_20261104.json)에 원문 판정을 보관했다. Astra의 독립 Node 선 테스트 23개와 총괄의 V8/native 선 테스트 6개는 모두 API 부재로 실패했고 `67f0139`에 동결했다. 제품 결함을 재현한 RED와 구분한다.

## 보완과 로컬 검증

- Astra가 리터럴 내부 공백을 잘못 없애는 문제를 발견했다. 선 테스트 `e7b8e6d`에서 거부 누락을 재현한 뒤 lexical scanner로 토큰 내부 문자를 보존했다.
- 실제 Vite가 중복 괄호를 제거해 진단 설치가 PREMISE로 실패했다. 선 테스트 `ebfcd99`에서 재현한 뒤 두 고정 식만 AST 구조로 비교한다. ParenthesizedExpression만 벗기며 연산자·묶음·리터럴 원문은 보존한다. Astra 정적 재검토 PASS다.
- 공식 Opus 구현 검토 1회는 기하 oracle을 끈 covered 가상 fixture에서 프레임 피복·수명 검사가 누락됐음을 지적했다. [검토 원문](P8_MARKER_GLYPH_REVIEW_1_20261104.json)의 N1/N2를 반영해 세 실행 각각의 페이지 열 `[1,1,2,2,3,3]`, 독립 원본 `[1,2,3]`, 전체 RGBA, canvas 해제·context 복원·진단 종료 유효성을 검사한다. 기하 해석 제외는 고정 가상 파일명·SHA에만 허용하며 기존 기하 검사는 그대로다.
- 관련 Node 4파일 **91/91 PASS** (11.4초), 표적 ESLint·diff 공백 검사 PASS.
- 샌드박스 밖 로컬 Chromium의 V8 5개 + native 1개 **6/6 PASS** (79.1초). native는 off/on/off 세 실행의 결과·프레임·reader 통계·기존 카운터 및 독립 원본 RGBA가 동일하다. `mask17=1`, 304 events였다. 이는 별도 omission 스위트의 covered-member 전제와 일치하며 실제 문서의 추출 성공을 뜻하지 않는다.

bit1=0은 verified와 composed에 의한 억제를 구분하지 못한다. 이 진단은 첫 거부 행만 기록하며 이후 행은 관측하지 않는다. 설치·oracle 전제 실패를 제품 실패나 정상 추출로 계산하지 않는다.

## 최종 검토와 실제 1건

공식 Opus 5.5 최종 정적 재검토는 **PASS·차단0**이며 N1/N2와 고정 두 식의 AST 보완을 확인했다. [최종 검토](P8_MARKER_GLYPH_REVIEW_FINAL_20261104.json). 구현·native 하네스는 제공한 SHA와 일치한다. 검토 뒤 비차단 권고인 composed 재묶음·optional access 제거 mutation assertion만 추가했고 해당 Node25/25가 다시 통과했다(관련91개와 중복). 기존 F1 정상 경로의 native off/on/off도 1/1 PASS(70.2초)다. 이번 표적 브라우저 합계는 mode2 10 + alpha1 + 신규6 + F1 1 = 18/18이며 전체 P8가 아니다. 검토 전후 공식 CLI 주간 사용68%·추가 credits off를 확인했다.

승인된 별도 로컬 후보에서 실제1건10쪽을 **134.5초**에 읽었다. ready/valid/stopped true·오류0·481events로 종료됐고 reason13의 첫 거부 mask는 **17(1+16) 한 번**이었다. 즉 해당 행은 verified=false, composed=false, disturbedAt!=null이며 clipLoss=0·occludedSameColor=0·boundaryContact=false다. 이는 기여 검증 실패와 후속 그리기 이력의 조건 분류이지 실제 원문의 가림·정보 손실이나 제품 버그의 확정이 아니다.

기존 visible/non-PAGE 원문 bbox 거부5회는 그대로다. 최종 전체 JSON도 직전 실행과 동일하고 성적·출결·활동0으로 **정상 추출은 여전히 실패**다. 원본·제품 불변, 외부 요청·쓰기·페이지 오류0이며 실제 추출 JSON은 Git 제외 비공개 위치에만 남겼다. 25건 정상reader로 확대하지 않았다. kordoc 대조와 기존 로컬 저장 후보 성과를 이 실패와 혼동하지 않는다.

## 다음 순서

1. mode2/합성 글자에서 `verified`, `disturbedAt`, composedFlags/glyphGroupFlags가 정해지는 원문·native 경로를 공개 가상 사례로 추적한다. 기존 정확 구성원 기여 증명을 우회하지 않는다. Astra 공개 코드 조사와 총괄의 생성 경로 대조에 따르면 mode2는 정확한 fill→stroke group 제거의 witness 차이가 양수이고 전체 RGBA/receipt가 맞을 때만 flag가 생긴다. composition은 eligible pair의 preserved 판정과 실패 전파를 따르며 marker에서는 fill만 소비한다. 원래 verified/disturbed 값을 고쳐 쓰지 않는다.
   - 다음 최소 가상 후보는 mode2 정상/완전 covered 사이의 **부분 덮임**이다. 관측 없는 원본 RGBA와 정확히 두 호출만 생략한 RGBA를 독립 비교하고, 일부 기여가 남는지 먼저 고정한다. 이는 아직 실행·설계 승인되지 않은 제안이다.
   - 기존 composition의 `third-glyph`·`white-cover` 음성은 유지한다. 일부 잉크가 남아도 pair/component 계약이 깨지면 false일 수 있으므로 양의 omission 차이만으로 기대값을 뒤집지 않는다. 새로운 실제 기여 증명의 범위를 임의 확대하지 않는다.
2. bbox/실제 support 차이는 별도 [미검토 계약](P8_MARKER_EMPTY_TILE_CONTRACT_20261104.md)에 따라 source owner·전체 원문 피복·숨은 글자/clip을 먼저 보존한다. bbox 겹침 검사를 바로 제거하지 않는다.
3. 가상 선 테스트와 필요한 독립 검토 뒤 최소 후보를 보완하고 실제1건을 다시 대조한다. 정상 추출이 확인된 뒤25건으로 확대한다.

다른24건의 사람 검수·교육과정 최종 확인·정상reader25건·영구저장·전체P8 최종 검토는 남았다. 이번에는 UI/저장 계약·제품·운영 기본값을 변경하지 않았으므로 전체 서버/빌드는 재실행하지 않았다. **원격CI·push·병합·배포·운영 자료 변경 보류**를 유지한다. [검증 집계](P8_MARKER_GLYPH_VALIDATION_20261104.json)를 따른다.
