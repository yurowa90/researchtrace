# P8 글자 상자의 과대 범위 · 단일 셀 가상 전제

2026-11-04. 현재 제품의 bbox 거부 조건을 유지한 채, 실제 글자와 기록 상자의 범위가 다른 공개 가상 입력을 독립적으로 특성화한다. 원격 CI·push·병합·배포·운영 변경은 보류다.

## 입력과 동결 순서

기존 3종 grouped/split/TJ는 원문 owner의 양성 전제를 충족하지 못했다. 이를 통과하도록 기존 기대값을 바꾸지 않고 새 입력 두 개를 만들었다. 원문 위치 x170·y525, 글꼴 크기10, 가로 배율42.85714, 문자열12를 native 실행 전에 고정했다. 원본 base·글꼴은 기존 공개 가상 자료다. 생성기는 모든 폰트 키와 raw/decoded 폰트 bytes, 기존 페이지1·3과 full-base의 원래 페이지2 stream을 보존한다. 직렬화의 키 순서와 단일 FlateDecode 표기만 동치로 비교한다.

Sol이 생성기·원문 계약, Astra가 독립 native 검사를 맡고 총괄이 통합·실행했다. Astra 선 검토에서 glyph-only의 원래 stream을 제거하면 상속 Tz가 사라지는 문제를 확인해 두 variant 모두 Tz·간격·rise·mode·행렬을 명시했다. 원문 값은 exact로 검사하고 native Canvas 계수만 사전 고정한 roundoff 범위로 대조한다. 서로 다른 native 실행의 state는 exact로 비교한다.

원문 커밋 `3c45cb1` → 테스트·형식만 정리한 계약 `1ac5991` → 첫 native 실행 순서다. 형식 정리 전후 JSON 값은 동일하다. 실행 결과에 맞춰 좌표·글꼴·기대값을 조정하지 않았다.

## 원본 PDF.js 관측

TRACE 모듈을 import하지 않은 샌드박스 밖 로컬 Chromium에서 통합 검사1개·원본 렌더8회가 통과했다. 전체 실행 약1.05초, 실패·skip0이다. 요청은 loopback의 공개 가상 PDF와 핀된 PDF.js 자산에 제한했다.

- 선언된 원문 advance: x170..174.285714, y515..525. 지정한 비표적 셀 안에 포함된다.
- 독립 원본 recorded bbox: normalized xyxy `[0.2265625, 0.4921875, 0.2421875, 0.5078125]`. 타일 시작 x180에 대해 right181.640625로 양의 면적 침범이 있다.
- 실제 glyph alpha29픽셀, 두 glyph의 개별 omission 기여11·18픽셀이다. 타일 전체와 보수적 닫힌 경계 envelope의 glyph 접촉은0이다.
- full 반복 전체 RGBA와 bbox가 같다. 정확한 probe operator만 생략하면 원래 base 전체 RGBA가 복원된다. standalone과 full의 native 호출 state·대상 픽셀이 같고 probe 밖 화면은 불변이다.

이는 **기록 상자 침범과 실제 glyph 무접촉이 함께 존재한다**는 가상 원본 증거다. 전체 복원 셀에 대한 저장된 expectedOwner, private bridge의 전체 source proof 목록·양 pass 동일성·제품 승인·실제 문서 추출을 증명하지 않는다. 고정 계약은 당시 source declaration으로 유지하고 관측 결과는 별도 기록한다.

## 현재 실제 1건과 다음 연결

기존 검토된 parser 진단을 현재 별도 후보에 다시 연결했다. 가상 회귀15/15와 현재 호스트 가상 입력의 전체 결과·화면 불변을 확인한 뒤, 승인된 동결 실제1건을 로컬에서 읽었다.10쪽·20native 프레임·약136초에 반환됐으며 진단286회는 유효했다. 최종 거부는 여전히 `neis-parser.ts:1817`이고 삭제 직전 성적0·출결2·활동6이었다. 결과 JSON·프레임은 진단 없는 같은 후보와 동일하다. 이번에는 세부 조건 flags를 다시 읽지 않았으므로 이전 flags를 새 관측으로 표현하지 않는다.

원문·제품 불변, 외부 요청·쓰기·페이지 오류0이다. 원문이나 실제 값은 Git에 포함하지 않으며 [집계 기록](P8_PARSER_CURRENT_RECHECK_20261104.json)만 남긴다. reader 반환은 정상 추출이나 저장 승인이 아니다.

다음은 새 가상 입력의 원문 전체 셀과 저장된 expectedOwner를 대조하는 것이다. 그 후 두 pass source proof·owner/hidden/clip·수명/예산 조건을 갖춘 별도 후보를 검토해야 한다. 기존 bbox 거부를 먼저 제거하지 않는다. 정상 추출1건과 이후25건 정상 경로 대조는 미완료다.

## 검토 상태

공식 Opus5.5 medium에는 생성기·공개 가상 계약·테스트와 필요한 공개 코드만 전달했다. 실제 학생 자료·실제 대조 집계·자격증명은 제공하지 않았다. 최종 판정은 **PASS_WITH_ADVISORIES·차단0**이다. 공식 검토는 정적 범위이며 브라우저 재실행은 총괄 결과다. [검토 원문과 제공 파일 해시](P8_SINGLE_OWNER_REVIEW_20261104.json)를 남긴다. 공식 CLI 구독 인증, 주간69% 사용과 추가 크레딧 꺼짐을 확인했으며 API fallback은 없다.

검토 권고에 따라 기록 상자의 **양자화된 범위**와 실제 글리프 기하를 구분한다. 관측 bbox는 trusted-fontBBox 및 256격자 산술 예측과 일치하지만, trust/measure 중 실행 분기를 따로 관측한 것은 아니다. 29·11·18은 이번 로컬 래스터 관측값이며 다른 브라우저에서도 같다는 기대값은 아니다. 사전 계약의 UNVERIFIED 상태와 해시는 유지하고 결과만 이 문서에 기록했다. 저장된 전체 owner와 private bridge의 양 pass 증명은 계속 남아 있다.

## 원문 전체 셀과 저장 owner 대조

추가 선 테스트 `b7d067b`는 현재 원본 reader의 expectedOwners 계산 직후 한 곳에서 숫자 복사본만 관측한다. 원 제품 코드와 반환값, marker 조회·거부는 바꾸지 않는다. Astra는 단일 operator의 둘째 글자 callOrdinal을0으로 가정한 문제를 실행 전에 발견했고, 원문 counter 계약에 맞게0·1로 고쳤다. 입력 원문이나 좌표는 변경하지 않았다.

샌드박스 밖 로컬 Chromium의 새 서버·context의 off/on 두 실행에서 통합1/1 PASS(약47.7초)다. 모든 복원 sourceCells에 대한 독립 전수 포함검사를 저장된 expectedOwner와 비교했고, 두 글자는 같은 비표적 셀·비모호 상태에 연결됐다. source order·glyph ordinal·font/문자·paint call ordinal도 대조했다. reader source proof bbox는 앞선 독립 원본 PDF.js 관측과 같았다. 3쪽×2pass의 순서·크기·전체 RGBA bytes와 전체 reader JSON은 off/on exact 일치했고 reader/document 정리·canvas 해제·context 복원을 확인했다.

이는 새 가상 사례의 저장된 원문 owner 대조 범위다. paint bbox는 제품이 제공한 clipped-support 상자로서, 독립 alpha와 그 상자의 exact 동일성을 증명하지 않는다. source 셀 복원 전체의 정확성, bridge private proof 목록·양 pass 동일성, marker 등록·실제 추출 성공은 남아 있다. [저장 owner 검증](P8_SINGLE_OWNER_STORED_VALIDATION_20261104.json)에 집계한다.

저장owner 검사도 공식 Opus5.5 medium **PASS_WITH_ADVISORIES·차단0**이다. 검토 후 테스트 구현은 변경하지 않았다. [검토 원문·제공 해시·권고 처리](P8_SINGLE_OWNER_STORED_REVIEW_20261104.json)를 기록한다. 유일성은 **reader가 복원한 셀 집합 기준**이며 전체 원문 셀 복원의 독립 증명이 아니다. 두 실행은 새 서버·context를 쓰지만 Chromium 프로세스와 동일한 frame capture 방식을 공유한다. 무래핑 경로 또는 역순 반복의 동등성을 주장하지 않는다. hook의 상수 필드 재검사는 독립 근거로 세지 않는다. 전체 전이 모듈은 런타임 해시로 고정하지 않았고 최소 두 제품 파일의 pin과 현재 체크아웃 이력에 결속한다. 제품 후보 승격에는 원문 전체 피복·private 양 pass·hidden/clip·수명/예산 등 남은 계약이 필요하다.
