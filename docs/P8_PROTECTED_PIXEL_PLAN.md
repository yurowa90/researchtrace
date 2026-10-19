# P8 보호 셀의 실제 픽셀 판정

2026-10-19. 정상 reader 연결 다음 작업이며, 목표는25건 전체의 성적·출결·세특 원문 대조다. 이 문서는 구현 완료 보고가 아니다.

## 확인한 실패

승인된 원문1건을 총괄의 비공개 로컬 `browserRecordSession`으로 실행했다. 읽기와 학생 일치는 통과했지만 보호 셀 검사에서 결과를 비웠다. 테스트 서버의 관측 전용 hook으로 `neis-parser.ts`의 기존1820행 분기와 reader의 첫 bbox 기반 paint 거부를 확인했다. 원문·필드·좌표는 출력하지 않았으며, 입력 해시·코드 불변과 외부 요청/쓰기0을 확인했다.

추가 관측에서 첫 거부 fill의 source paint와 실제 support/clipped가 검사한 보호 영역1곳 모두에 존재함을 확인했다. 따라서 이 사례를 bbox의 오거부라고 단정하지 않는다. 다른 출결·숫자·표 인식·활동 연결 문제도 관측됐다. 최종 가림 차단 하나를 제거하는 것만으로 전체 필드 검수가 끝나지 않는다. 이 문제들은 후속 원문 대조에서 별도로 해결한다.

## 공통 판정 경로

1. 기존 비공개 registry의 수명 검사를 거친 페이지 픽셀 증거만 사용한다.
2. 실제 protected/blank cell 영역으로 support와 clipped의 paint ID를 질의한다.
3. ID를 source operator/call/glyph 및 assessment에 엄밀히 결합한다. bbox는 후보 검색에만 사용한다.
4. 빈 셀은 허용된 구조 테두리 이외의 실제 paint 침범을 거부한다. 흰 fill·이미지·추출되지 않은 글자·그린 뒤 지운 이력도 검사한다.
5. 보호 셀의 글자는 해당 항목의 source glyph와 연결하고 clip 손실·동색 가림·후속 disturbance를 검사한다. 테두리라는 이유로 글자의 오염을 면제하지 않는다.
6. 빈 성적 본문/빈 합계 셀/보호 셀 세 정상 parser 경로에 적용한다. 숫자·합계·학년도·항목 소유·hazard·신원 검사는 유지한다.

## 테두리의 원천 증명

- `PageRule`의 근접 좌표와 cell 복원만으로 원본 stroke를 인증하지 않는다.
- 실제 Path2D 명령과 CTM을 검증한 geometry authority에서 소유한 M/L/명시 Z 선분을 내보낸다. close 계열 operator 이름만 보고 선분을 추가하지 않는다.
- 각 선분은 operator/call/segment 순번과 원 viewport 기준 endpoints를 갖는다. clamp 또는 epsilon으로 선분을 바꾸지 않는다.
- native event의 별도 geometry metadata로 전달한다. provenance source의 기존5개 scalar 필드는 유지한다.
- bridge는 paintId와 두 native pass의 metadata 동일성을 확인하고, private reader의 동일한 실패·취소·파괴 수명 아래 제공한다. source plan·복사·trace·최종 결과의 보관 비용을 기존 예산에 포함한다.
- stroke 전체의 픽셀만으로 mixed path나 긴 선의 일부를 면제하지 않는다. source 전체가 실제 구조 경계임을 증명하거나, 필요한 부분의 native pixel 소유를 추가로 증명한다. 미확인은 빈 영역으로 바꾸지 않는다.

일반적인 fill+stroke 셀 배경도 별도 검증 대상이다. 흰색/회색 또는 사각형이라는 이유만으로 허용하지 않는다. source-exact 셀 경계와 최초 배경 이력을 증명하고, 이전 글자/표식을 덮는 fill은 거부해야 한다.

## 완료 기준

- 공개 가상 사례로 정상 테두리/넓은 bbox 오거부와 내부 표식·동색 가림·clip·지움·위조/폐기 거부를 먼저 재현한다.
- 총괄 RED 확인과 테스트 커밋 뒤 구현하고 정상 parser의 값·rawValues·sourceRef 보존까지 검사한다.
-25건 정상 읽기와 전체 필드/sourceRef/귀속을 원문에 대조한다. 부분 module 관측이나1건 pilot으로 대체하지 않는다.
- 공식 Opus 최종 검토·최종 HEAD CI 전 병합하지 않는다. 배포·운영 자료 변경·외부 AI 전송·추가 과금은 하지 않는다.

## 원천 선분 연결 체크포인트

제품 `656476d`에서 source authority의 검증된 stroke M/L/명시 Z를 고정 viewport 좌표로 소유 복사하고, native geometry event의 별도 sideband로 bridge paintId에 연결했다. `pixels.geometry()`와 reader의 동일 수명 guard로 전달한다. 기존5개 provenance scalar와 parser 정책은 유지했다.

- 선 회귀 `0fbb35d`: 숫자8개 중1PASS/7RED, 실제 로컬 Chromium3개 모두 새 API 부재 RED 후 구현(`0803a5d`).
- Astra 후속1차의 정규화 기준 drift는 추가10개 중8PASS/2RED(`c0f9df3`)로 확인했다. 초기 치수를 고정하고 추가 geometry 비교를 scalar 비교로 바꿔 중복 문자열 peak를 없앴다. 후속2차는 이번 범위의 새 차단 없음이다.
- 총괄 샌드박스 밖 로컬 Chromium30/30(선분 출처·동일 전체RGBA·폐기/취소, reader, bridge 인접 회귀), 서버3,082/3,082, 전체 타입/lint, Google학교 빌드/산출물 검사 통과. 새 테스트의 미사용 변수2개와 서식도 정리했다.
- 수정 전 source 후보의 실제 원문1건/10쪽 비교는 기존 비공개 capture와1,109개 텍스트 항목·문자·좌표가 전부 같고,10쪽의 정규화 text stream도 같았다. 읽기/학생 일치는 통과하나 안전 차단과 다른 표/숫자/활동 문제로 필드 반환0이다. 변경 후25건 정상 필드 검수 성공으로 승격하지 않는다.

이 단계는 원천 metadata 연결이며 세 parser 경로의 실제 픽셀 소비 구현은 아직 아니다. 다음은 세 경로를 함께 거치는 공개3쪽 기준 PDF와 변형으로 소비를 먼저 재현하고, source 경계·가림·채움 이력을 안전하게 판정하는 것이다. 실제25건 필드 대조·공식 Opus·최종 HEAD CI 전 병합하지 않고 배포하지 않는다.

## 2026-10-19 공간 조회 및 parser 선 테스트 체크포인트

제품 `7a0e2ab`은 각 paint의 정렬된 Y-run 범위로 불필요한 순회를 제외한다. 범위는 후보 제외에만 쓰며 실제 침범 판단은 기존 픽셀 run으로 유지한다. 가상 숫자 선 테스트6개에서5PASS/1RED를 먼저 확인(`65168b3`)한 뒤 구현했다.

- 승인된 원문1건의 비공개 로컬 관측 전용 진단은 이전397회 시도 중396회 완료·visits8,000,000 예산 소진에서,748회 시도/완료·visits4,654,954·오류0으로 개선됐다. 외부 요청/쓰기/페이지 오류0, 입력 해시·검사 중 코드 불변을 확인했다. 이는 추가 질의를 넣은 진단이며 정상 필드 추출 성공은 아니다.
- 같은 제품의 전체 서버3,088/3,088, 관련 실제 로컬 Chromium30/30과 별도 region-owner10/10, 타입·전체lint·Google학교 빌드/산출물 검사가 통과했다. 전체 E2E 통과와 구분한다.
- 공개3쪽 기준 자료와 변형6개를 커밋했다(`4c0614f`, `b276303`). 총괄 실제 로컬 Chromium에서6개 모두 RED를 확인했다.5개는 세 parser 경로의 실제 support 소비가 없고, 추가1개는 빈 성적 셀 내부의 열린 stroke를 잘못 빈 셀로 허용한다. 선 테스트 실패를 제품 완료로 기록하지 않는다.
- 다음 구현은 source-exact 테두리·전체 expected glyph·가림 이력을 보호 셀/빈 성적 본문/빈 합계 셀의 실제 판단에 연결한다. 무변화 흰 fill도 빈 셀에서는 거부하며, 보호 텍스트의 무해한 공백 사례는 실제 RGBA 변화0과 전체 text support 비접촉을 입증해야 한다.
- 원격 `37a26f7` CI39193606078은 completed/cancelled다. 이후 로컬 커밋의 최종 CI 성공은 아직 없다.25건 전체 정상 필드/sourceRef/귀속 대조·최종 공식 Opus 검토·최종 HEAD CI가 남으며 병합·배포하지 않는다.

## 2026-10-19 실제 parser 연결 WIP와 차단 사항

WIP 제품 `64363d1`은 빈 본문·빈 합계·보호 셀 세 경로를 private 픽셀 질의에 연결했다. source rule opt-in ID와 exact geometry를 결합하고 전체 stroke 경계를 검사한다. 전체 expected glyph의 assessment와 가림 이력을 확인하며, 기존 RGBA로 paint effects를 계산한다. 중심선에서 떨어진 stroke support의 내부 침범도 별도 검사한다. 이 체크포인트는 정상 추출 완료가 아니다.

- 공개 선 회귀의 굵은 테두리·혼합 path·미인증 연장부3개는 수정 전 고정 worktree `07b571e`에서 총괄 실제 Chromium3/3 RED를 확인하고 `d1242c6`에 커밋했다.
- 첫9개 실행은2PASS/7FAIL이었다. 이 중4개는 테스트가 physical 좌표를 normalized authority 좌표로 잘못 기대한 오라클 오류였다. 독립 작성자가 기존 source binding 회귀와 대조해 확인했고 epsilon 없이 viewport 크기로 나누도록 보완했다(`74da6ce`). 재실행은6PASS/3FAIL이다. 빈 셀 내부 stroke·굵은 경계·혼합 path·연장부와 body/summary marker의 실제 거부/양쪽 픽셀 소비는 통과했다. 정상 base/wide는 차단되며 protected-cover도 의도한 page2 판정에 도달하지 못했다.
- 공개 base의 최초 거부를 관측 전용 hook으로 좁혔다. page1의 glyph assessment는 clip loss·동색 가림·경계 접촉0이나 다음 paint의 disturbance가 있다. 정상 인접 글자의 AA 중첩인지 아직 확인되지 않았고, 같은 operator/셀이라는 이유만으로 면제하지 않는다.
- 기존 정상 noop-gap 회귀도 실제 Chromium1/1 FAIL(예상 성적 대신 빈 결과)이다. 새 정책의 정상 경로 회귀이며 미해결이다.
- Astra 제한 후속1차는 입력 getter 변조 예약/해제, expected layout owner 연결 누락, stroke support 문서 전체 retained 예산 누락을 차단으로 확인했다. getter2개를 실제2/2 RED 확인·`74da6ce`에 커밋한 뒤 입력 snapshot·고정 반환만 수정했다(`2f214c2`). 총괄 실제 Chromium2/2 PASS, 제한 후속2차는 이 getter 경로 해소만 확인했다. 나머지 두 차단은 미해결이다.
- `2f214c2`의 총괄 전체 서버3,088/3,088은 통과했다. 앞선 관련108/68·타입/대상lint는 담당자 결과이며 최종 전체 정적/빌드/E2E·원격CI 검증을 대신하지 않는다.

다음은 glyph의 source layout owner 결합, 여러 페이지 retained 합산의 독립 선 회귀, 정상 native text disturbance/공백 회귀의 실제 픽셀 진단이다. fully-clipped glyph 회귀·cell background/부분 stroke 지원도 미완료다. 정상 공개 경로부터 해결한 후 승인된25건 전체 필드/sourceRef/귀속 대조로 돌아간다. 최종 공식 Opus·최종 HEAD CI 전 병합하지 않고 배포하지 않는다.
