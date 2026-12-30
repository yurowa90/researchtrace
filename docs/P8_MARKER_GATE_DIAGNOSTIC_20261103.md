# P8 표시 등록 탈락 지점 진단

## 목적과 범위

실제 PDF가 기존 표시 등록 조건 중 어디에서 거부되는지 구분하는 로컬 진단이다. 제품과 PDF, 원문 검증 및 작업량 한도는 바꾸지 않는다. 원문 문구·좌표·paint/operator ID를 반환하거나 원래 판정 함수를 다시 실행하지 않는다. 기존 CDP 진단에 선택 옵션 `markerDetails`를 추가하며 기본값은 false다.

기준은 `fb804ee`다. 공개 원문을 로컬 Chromium에 import하고 V8의 가능한 breakpoint를 조회한 결과 `prepareMarkers`의 continue14개 모두 각1개 내부 위치를 제공했다. 이는 해당 분기의 실제 실행 또는 원인 규명을 뜻하지 않는다.

## 독립 선 검토와 계약

공식 Claude Code2.1.317·Opus5.5·medium의 선 설계(138.168초)에서 다음 다섯 선행 조건을 받았다. 실제 학생 자료·비밀값 없이 공개 코드만 제공했다. 구독 인증/firstParty, 호출 전 공식 주간68%·추가 크레딧 꺼짐을 확인했다. 실행 후 modelUsage의 요청 모델을 확인했으며 설계 검토를 구현 PASS로 세지 않는다.

1. `observed-read`뿐 아니라 `two-pass-pixel-bridge`와 `rect-clip-observer` 원문 SHA를 고정한다. 현재 geometry 생성 경로는 재귀 동결된 일반 data property다. 임의 getter 전체를 탐지한다는 주장은 하지 않는다.
2. NaN/Infinity 등 비유한 값은 제품 생성 경로에서 이미 거부된다. 진단의 이런 형식 오류 시험은 mock 범위이며 실제 제품 도달 증거가 아니다.
3. gate0 (`marker:0`)의 enum은0=정상 범위 밖(빈/다중 segment 또는 유한 단일 축선),1=유한 단일 대각선,2=형식 불명이다. 2는 `MARKER_SHAPE_UNKNOWN`으로 진단을 무효화하고 어느 카운터에도 더하지 않는다. 평가 예외·잘못된 enum은 `OBSERVATION_INVALID`다.
4. breakpoint 설치 시와 pause 발생 시 모두 같은 scriptId·continue AST 범위 내부인지 검증한다. if 조건 시작을 실패로 세지 않는다.
5. `needObserved=conditionDetails||markerDetails`를 사용하되 anchor는 conditionDetails일 때, marker는 markerDetails일 때만 관측한다. 옵션이 꺼져 있으면 기존 report 모양을 유지한다.

고정 길이13개 카운터와 범위 밖 횟수만 추가한다. 표의 일반 선에서 발생한 pause도 기존 총2000회 상한에 포함한다. 한도 초과 시 부분 관측을 성공으로 쓰지 않고 disable/detach한다. 기존 조건64개·CDP2초 제한을 늘리지 않는다. 0건은 등록 성공이 아니며 미도달·캐시·예산·별도 reject를 배제하지 않는다.

## 선 테스트

- Node: 13개 AST 위치/루프/바인딩, 전제 변형 거부, enum 원시식의 정상·형식불명, fake CDP의 각13개 단일 카운터와 오류·위치·한도·정리.
- 실제 Chromium의 가상 JavaScript frame: 정상 대각선·축선, 부작용 getter가 실행되지 않음, pure getter는 별도 한계로 구분, 평가 뒤 resume 확인.
- 기존 가상 PDF의 정상 표시·원거리 대각선·세로 두 칸을 off/on/off로 읽어 전체 결과·RGBA·공개된 예산 수치·관측 callback 순서를 대조한다. 실제 도달하지 않은 제품 분기까지 검증했다고 하지 않는다.

브라우저 선 테스트7개는 `markerGatePlan`/표현식 미구현으로7실패·skip0을 확인했다. 이는 진단 기능 부재 RED이며 제품 결함 재현이 아니다. Node 선 테스트19개는 기존 옵션 꺼짐1개 통과·새 API 부재18개 실패·skip0을 확인했다. 실패 원인은 구현 부재이며 제품의 동작 오류를 재현한 것으로 세지 않는다. 선 테스트를 커밋한 후 진단 구현을 진행한다.

## 보류와 완료 조건

새 진단 가상 검증과 공식 최종 검토 후, 기존 승인된 실제1건에 적용한다. 제품 원인으로 확인한 조건은 별도 가상 회귀로 고정하고 수정 검증한다. 정상 추출과 원문 대응이 성립한 뒤25건으로 확대한다. 원격 CI·push·병합·배포·운영 쓰기는 계속 보류한다.

Astra 선 테스트 대조 후 같은 script의 다른 유효 gate·배타적 end 위치·평가 frame ID·옵션별 설치·원시식 AST 금지 계약을 추가했다. source pin은 전달된 원본 문자열의 검증이며 실제 로드된 producer 동일성을 추가로 증명한다고 하지 않는다. 추가 전 Node19개와 추가 후 Node23개의 RED 결과를 구분해 보관한다.

구현 초안 Node37/37 뒤 Astra가 detach 대기 중 새 pause가 접수되는 종료 경쟁을 지적했다. 총괄이 가상 지연 평가로 `STOP_RETURNED_BEFORE_ACCEPTED_PAUSE_COMPLETED` 1/1 실패를 재현했다. 기능 부재 RED와 다른 실제 진단 종료 결함이다. 선 테스트를 먼저 커밋한 뒤 detach 후 마지막 pending drain으로 보완하며, 실제 브라우저와 공식 최종 검토는 별도 수행한다.

## 최종 검증과 실제 1건 결과

선 테스트 d770a7b·43ec59a 뒤 구현했고, 종료 경쟁은 44357a9의 가상 RED 뒤 보완했다. 최종 Node 39/39, 샌드박스 밖 로컬 Chromium 23/23, 대상 ESLint·Prettier가 통과했다. 종료 보완 전 전체 가상 Chromium 29/29와 구분하며 합산하지 않는다. 공식 Opus 5.5 정적 검토는 PASS_SCOPED·차단 0이다. 검토 후 권고한 두 옵션 동시 사용 가상 테스트 1개와 문서만 추가했고 구현 바이트는 같다. 브라우저 명령은 `fnm exec --using=.node-version node --test --test-concurrency=1`에서 marker expression/registration 및 parser breakpoint/condition 네 파일을 대상으로 실행했다. 최종 반복은 종료 보완 영향이 있는 cell-down과 V8·기존 진단 회귀를 선택했다.

실제 1건은 약 134초에 10쪽 reader가 반환됐다. 진단 475회는 상한 2,000회 이내이며 ready/valid/stopped=true·오류 0이다. 범위 밖 선 182회는 gate 거부 횟수에서 분리했다. 최종 추출 JSON은 직전과 완전히 같고 성적·출결·활동 0건, blocking 283개로 정상 추출은 아직 실패다. 원본·제품 불변, 외부 요청·쓰기·페이지 오류 0을 확인했다. 원문·추출 JSON은 비공개 Git 제외 위치에만 보관했다.

| 0부터 시작하는 gate | 공개 코드 위치 | 관측 횟수 | 해석 한계 |
| --- | --- | ---: | --- |
| 9 (`marker:9`) | observed-read.ts:1371 | 5 | source text bbox와 셀 겹침으로 거부. 실제 글자 잉크 충돌이나 오류 여부는 미확정. |
| 10 (`marker:10`) | observed-read.ts:1374 | 1 | inspectMarker의 status/id 확인 조건에서 거부. 내부 이유는 아직 미확정. |
| 나머지 11개 | 기존 AST 위치 | 0 | 등록 성공 또는 해당 경로 완전성을 의미하지 않는다. |

다음은 두 거부 조건을 별도 가상 원문과 정상 거부 대조군으로 나누는 것이다. bbox를 무시하거나 픽셀 검사를 제거하지 않는다. 정상 추출이 성립한 뒤 25건으로 확대한다.

## 공식 검토의 비차단 권고 처리

- N1/N2: detach 실패 시 report가 이미 invalid지만 후속 event로 수치가 바뀔 수 있고 중복 detach 가능성이 남는다. 정상 종료와 구분한 진단 도구의 잔여 한계다. 이번 실제 실행은 정리 오류 0이며 invalid/미완료 결과를 근거로 사용하지 않았다. 후속 보완 때 별도 가상 실패부터 고정한다.
- N3: 종료 중 받은 pause는 완료되거나 진단을 invalid로 만든다. 최종 drain은 성공 상태를 보장하지 않고 정리가 끝날 때까지 기다린다.
- N4: gate 표기를 0 기준으로 통일했다.
- N5/N6: 한도 초과는 미확정으로 처리하고 `ready && valid && stopped && errors.length === 0`일 때만 해석한다. marker-only 옵션도 기존 parser 관측은 유지하므로 parser 없는 진단이라고 부르지 않는다. 이번 실제 실행은 유효했다.
- N7: 조건·marker 옵션 동시 사용의 독립 집계 가상 테스트를 추가해 통과했다. 실제 native 모든 13분기 도달을 주장하지 않는다.

이번 변경은 로컬 진단 도구·가상 테스트·문서뿐이다. 전체 프로젝트 서버/브라우저/빌드는 다시 실행하지 않았고 원격 CI·push·병합·배포·운영 쓰기는 하지 않았다. 정상 reader 25건 원문 대조·다른 사람 검수·교육과정 확인·영구 저장·전체 P8 검증은 남아 있다.

[검증 기록](P8_MARKER_GATE_VALIDATION_20261103.json) · [공식 검토](P8_MARKER_GATE_OPUS_REVIEW_20261103.json)

## 다음 가상 재현의 고정 범위

Astra의 공개 소스 검토를 총괄이 현재 코드와 대조했다. 번호는 계속 0 기준 gate9/10을 쓴다. 다음 네 대조군을 우선한다.

1. 기존 F1/F3의 빈칸 표시: 셀·문자 bbox·glyph support 비접촉 대조군을 재사용한다.
2. bbox만 빈칸을 침범하는 인접 글자: 고정 폰트·advance·배치와 독립 native 렌더로 실제 glyph support 비접촉을 확인한다. 같은 픽셀의 text operator 분할 쌍도 비교하되 셀 소유권 차이를 별도 기록한다. 현재 거부를 먼저 재현하며 정책을 바로 완화하지 않는다.
3. 실제 글자 침범: 기존 text-first/second-tile 및 global-earlier/future/erased-glyph를 정당한 거부 대조군으로 유지한다. 최종 흰 화면만으로 지워진 glyph의 부재를 증명하지 않는다.
4. native 검사 사유: 원래 호출의 반환/거부 분기만 제한적으로 관측한다. 추가 inspectMarker 호출로 예산·순서를 바꾸지 않는다. 최초 사유만 보이면 뒤 조건까지 통과했다고 주장하지 않는다.

bbox 거부만으로는 넓은 정상 bbox·실제 문자 침범·미확정 PAGE fallback을 구분하지 못한다. 픽셀 검사 거부만으로는 source/native 모양·경계·clip·표시 기여·glyph 접촉·전역 기여 실패를 구분하지 못한다. 이 구분 전 제품 검증을 제거하지 않는다.
