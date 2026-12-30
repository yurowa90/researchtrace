# P8 표시 등록의 세부 거부 사유 · 로컬 숫자 진단

이 문서는 `codex/p8-local-context-ui`의 선택적 CDP 진단 범위다. 제품 추출 기준·운영 기본값을 바꾸거나 학생부 추출 성공을 선언하지 않는다. 원격 CI·push·병합·배포·운영 자료 변경은 보류한다.

## 계약과 근거

- `markerCauseDetails`는 기본 false이며 `markerDetails=true`와 추가 PDF structure 원문 핀이 필요하다. 켜면 원래 문자 겹침 판정 뒤의 break 및 원래 `inspectMarker`의 지역 `reply` 진입을 관측한다.
- 문자 영역은 visible/PAGE 모양의 고정 4개 카운터, 내부 거부 사유는 고정 15개 카운터다. 좌표·원문·학생 식별자·임의 문자열을 프레임 밖으로 반환하지 않는다. 반환 객체 getter, 판정 함수, `inspectMarker`를 다시 호출하지 않는다.
- 문자/표시의 원문 AST, 실제 CDP/HTTP 모듈 바이트, 정확한 중단 위치와 3개 호출 프레임, 호출 위치별 허용 사유를 검사한다. 다른 호출자나 모르는 값은 진단을 무효로 만든다.
- 전역 2,000회·CDP 2초·기존 조건 64건 제한을 유지한다. 추가 카운터 19개는 고정 크기다. 옵션 off에도 내부 카운터 할당은 있지만, 추가 breakpoint·보고 필드·원문 핀 검사는 없다.
- 최종 drain 뒤 문자 카운터 합과 해당 continue 수의 일치, 내부 거부 카운터 합이 결과 거부 수 이하인지 확인한다. `ready && valid && stopped`이며 errors가 비어 있는 보고만 해석한다.

## 개발·검증

공식 Opus 5.5 설계 제안을 받은 뒤 `081da3d`에 선 테스트를 동결했다. Node 27개 중 기존 off 기준선 1개 통과, 새 API 부재 26개 실패였다. V8 10개도 새 API 부재로 실패했다. 제품 동작 결함을 재현한 RED와 구분한다.

독립 선 테스트의 AST oracle이 `group.reason || ...` 같은 논리식도 대입으로 세는 오류가 확인됐다. 대입 토큰 범위를 먼저 선별하도록 고쳤으며 문자열 literal·닫힌 사유 집합 제약은 유지했다. 이후 관련 Node 66/66, 샌드박스 밖 로컬 Chromium 진단식 10/10이 통과했다.

원래 가상 PDF 읽기 경로에서 다음 두 사례를 off/on/off로 검증했다. 각 관측 실행은 304회, 진단 errors 0이고 ready/valid/stopped가 모두 true였다. 전체 추출 결과·RGBA·제품 카운터·기존 진단 집계가 같았다.

| 가상 사례 | 실제 관측 | 해석 범위 |
|---|---|---|
| 내장 글꼴의 먼 거리 TJ 문자 묶음 | visible·non-PAGE 문자 영역 1회 | 원래 sourceText break 도달. 실제 잉크 충돌을 뜻하지 않음 |
| 기존 grayscale-mismatch | native-member-color-mismatch 1회 | 원래 내부 reply·정확한 caller/site 도달 |

별도 marker-erase 사례는 독립 렌더 oracle의 미지원 path 모양에서 먼저 중단됐다. 이 사례를 진단 통과로 세지 않았으며 oracle 조건도 풀지 않았다. 다른 내부 사유 전체의 native 도달은 미검증이다.

## 합성 문자 묶음 실험의 한계

Courier 새 글꼴 사례는 앞선 글꼴 잉크 검증에서 거부됐다. 기존 공개 PDF의 내장 글꼴을 재사용한 경우 정상 reader의 표시 등록까지 관측할 수 있었다. 그러나 다음을 구분한다.

- 문자 위치를 별도 text matrix로 다시 잡은 비교군은 일부 렌더 픽셀이 달랐다.
- 같은 BT에서 연산을 나눈 비교군은 픽셀이 같아도 PDF.js의 문자 영역 기록과 거부 경로가 같았다.
- 따라서 현재 실험을 ‘픽셀이 같은데 bbox만 달라져 거부됐다’는 인과 증명이나 제품 변경 근거로 사용하지 않는다.
- 새 합성 파일 5개는 공개 가상 원본에서만 만들었다. glyph-only/marker-only alpha 비교와 source bbox는 독립적인 관측 범위를 명시한다.

PAGE 모양은 fallback 증명이 아니고 visible은 실제 glyph 기여 증명이 아니다. 첫 번째 겹친 문자만 집계하며, verified 결과·반환 getter 예외·앞선 별도 throw는 내부 reply 집계에 포함되지 않는다. 기존 detach 실패 시 invalid 보고의 후속 변화/중복 detach 한계도 유지한다. 로컬 단일 page target과 명시한 개발 모듈에 한정한다.

## 실제 1건과 최종 검토

공식 Opus 5.5 최종 정적 검토는 `NO_BLOCKING_FINDINGS_FOR_B1_B6`·차단 0이다. 구현 두 파일의 바이트는 제공본과 같다. Astra도 정적 범위 PASS다. 이후 Opus 비차단 권고의 논리 대입 변형과 실제 대입 위치 거부 테스트만 추가해 최종 대상 Node 27/27을 확인했다. 기존 Node 66개와 중복되므로 합산하지 않는다. 기존 native/진단식 회귀 5/5, 독립 RGBA·alpha 1/1도 통과했다. 새 진단식 10/10 및 native off/on/off 1/1을 포함한 선택 브라우저 검사는 17/17이며 전체 P8 검사가 아니다.

승인된 별도 후보로 실제 1건 10쪽을 약 136초에 다시 읽었다. 481회/2,000회 진단이 ready·valid·stopped, errors 0으로 완료됐다. sourceText 카운터는 `[0,0,5,0]`으로, 5회 모두 visible·non-PAGE 영역이었다. 내부 reply는 `glyph-contribution-not-verified` 1회다. 실제 잉크 충돌이나 그 기여 실패의 세부 원인까지 증명하지 않는다.

최종 추출 JSON은 직전과 완전히 같고 성적·출결·활동은 모두 0이다. 정상 추출은 여전히 실패다. 원본·제품 해시 불변, 외부 요청·쓰기·페이지 오류 0을 확인했다. 실제 원문과 결과는 비공개 Git 제외 폴더에만 있다.

Opus 후속 사항: reader가 완전히 끝난 뒤 stop을 호출해야 한다. 중간 stop이나 반환 getter 예외는 부분 카운터 불일치로 invalid가 될 수 있다. 집계는 전체 세션 단위이며 특정 행/페이지로 해석하지 않는다. 원문 핀은 별칭 대입·임의 producer 변경 전체를 인증하는 수단이 아니고, 다른 caller의 실제 브라우저 주입 검증은 미완료다. raw 핀과 실제 HTTP/CDP 비교는 구분한다.

## 남은 단계

문자 영역 5건의 실제 잉크·경계와 남은 기여 거부 1건의 세부 조건을 구분한다. 기존 mode2 marker 선 테스트·후보의 상태를 먼저 확인해 이미 수행한 작업을 반복하지 않는다. 확인된 원인을 가상 반례로 고정한 뒤 제품 보완 여부를 결정한다. 실제 정상 추출·25건 정상 reader 대조·다른 24건 사람 검수·영구 저장·전체 P8 검증은 아직 완료되지 않았다.

## 기존 mode2 보완 확인

Astra의 공개 소스·문서·제한된 Git 이력 대조 결과, bridge의 정확한 member `paintId`에 대한 `glyphGroupFlags` 소비(`6aea19c`)와 reader 두 소비 분기(`a7e82d7`)는 이미 구현돼 있다. `unverified/disturbed`만 대체하며 `clipLoss/occludedSameColor/boundaryContact` 거부는 유지한다. 검증된 no-draw 공백의 group 미발행, 미래 helper 공유 예약, pass1 공간 확보도 현재 코드에 존재한다. 이들을 미구현으로 다시 배정하지 않는다.

기존 `C3 RED`라는 assertion 문구만으로 현재 실패라고 판단하지 않는다. covered 사례의 기여 거부는 의도된 음성 결과이고 blank-target은 더 앞의 group 검증에서 거부된다. 이번 대조는 정적 조사이며 재실행 결과가 아니다. 다음 세 가상 검사를 재사용하면서 실제 기여 거부의 세부 조건을 먼저 특정한다.

- `tests/browser/mode2-marker-minimal-pretests.test.mjs`: normal/control과 covered/blank-target 거부 단계.
- `tests/browser/mode2-marker-consumer-pretests.test.mjs`: full-form native·omission·수명 대조.
- `tests/browser/mode2-consumer-integration-pretests.test.mjs`: reader 소비 분기와 가상 성적·출결 결과.

실제 1건의 기여 거부가 mode2 문제라는 인과는 아직 확인하지 못했다. 현재 제품 거부 조건을 풀거나 과거 성공 기록을 이번 실행 결과로 옮기지 않는다.
