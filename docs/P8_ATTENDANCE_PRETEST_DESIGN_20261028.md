# P8 로컬 미검증 출결 후보 선 테스트 설계

Astra 독립 설계다. 공개 코드만 사용했고 테스트 실행·구현·실자료 승인 결과가 아니다. API 부재는 API_ABSENT로 기록하며 행동 RED로 세지 않는다. 최종 공식 Opus와 사용자가 보류한 최종 CI 게이트는 유지한다.

## 근거와 범위

- 기존 `neis-parser.ts`의 출결 구간(652–788), `contracts.ts`의 숫자 규칙과 `schemas.ts`의 확장 출결 계약을 따른다.
- 성적과 별도 순수 함수 `analyzeLocalAttendance(dataJson, contextJson)`를 제안한다. 입력은 kordoc 원시 JSON 문자열과 `{"tableKinds":{"p1-b1":"attendance"}}`다. context는 출결 선택만 허용하고 신원·sourceRef·학생 ID를 받지 않는다.
- 결과 kind는 `trace.local-attendance-unverified`, mappingVersion은 `TRACE-local-attendance-1`, identity/sourceVerification은 unknown/unverified다. input 위치는 blockId/row/col이며 검증된 PDF 위치가 아니다. parentDataDigest/contextDigest는 계산된 SHA-256이다.
- 숫자 영역만 출력한다. 특기사항, 제목, markdown, metadata, 학생 정보, 자유 서술을 복사하지 않는다. 숫자 칸의 임의 문장도 그대로 반사하지 않고 RAW_REDACTED 코드로 남긴다. 유효 숫자 토큰은 raw를 보존한다. 오류 토큰은 진단용 부호·소수·지수의 각 숫자 묶음이 최대3자리인 형태만 raw로 보존하며, 긴 숫자 식별자·복수 토큰은 raw를 비우고 입력 참조와 RAW_REDACTED를 유지한다. 일반 개인정보 익명화 기능은 아니다.

## 표와 필드 계약

최초 프로필은 `neis-attendance-12-reasons`: 직사각형 15열, 2단 헤더다. 상단 c0 학년(rowSpan2), c1 수업일수(rowSpan2), c2 결석일수(colSpan3), c5 지각(colSpan3), c8 조퇴(colSpan3), c11 결과(colSpan3), c14 특기사항(rowSpan2). 하단 c2–13은 질병/미인정/기타 4회다. 덮인 칸은 빈 text·1×1 placeholder만 허용한다. 본문은 모든 칸 1×1이며 학년·수업일수·사유를 다음 행에 상속하지 않는다.

행 필드는 grade, schoolDays, absence/late/early/missed 각각의 illness/unexcused/other 및 4개 합계(총18개)다. 각 필드는 state/value/raw/rule/inputs를 갖는다. 직접 학년은 attendance-grade, 사유는 attendance-count, 합계는 attendance-reason-sum 규칙이다. 합계 raw는 빈 문자열이고 3개 원천 셀 참조를 보존한다.

학년 ASCII 정수1–3, 수업일수·사유0–400이다. 빈칸과 ASCII 점은 missing/null, 0은 value/0, 가운데점은 invalid다. 사유 하나라도 missing이면 합계 missing, invalid면 합계 invalid다. 모두 값일 때만 합산한다. 합계400초과·알려진 결석 부분합이 수업일수 초과이면 경고하되 원값을 바꾸지 않는다.

## 선 테스트 목록

1. 서로 다른 12사유 값1–12의 정확 귀속과 합계6/15/24/33.
2. 빈칸과0, ASCII점과가운데점, 음수·소수·지수·전각숫자·범위초과 구분.
3. 정확한 2단 병합 헤더 양성; 사유 순서·중복·누락·상단 교환 거부.
4. 덮인 칸의 문자·추가 span, 범위초과·ragged·잘못된 선언 차원 거부.
5. 본문 학년·수업일수 rowSpan 상속 금지. 빈 행·빈 학년·미지원 요약행의 인덱스 보존.
6. 동일/상이한 중복 학년 행을 제거하지 않고 DUPLICATE_ATTENDANCE_GRADE·partial.
7. 불가능한 합계/부분합 경고와 원값 보존. 지각을 수업일수와 비교하는 새 규칙은 만들지 않음.
8. 인적표·성적표·특기사항·숫자칸 가상 canary가 결과/오류에 나타나지 않음.
9. 연속 페이지에서 헤더·열·학년 자동 상속 금지. 잘못된 context 및 선택 없는 결과 partial.
10. 바이트·깊이·문자열·셀 예산, 비문자열 입력과 malformed JSON. 결정성·원래 행순서·실제 입력 참조 검증.

선택 표마다 totalRows = headerRows + candidateRows + unsupportedRows + emptyRows + summaryRows, ledger는 0..totalRows-1 정확히1회, rows.length=candidateRows, 전체 coverage는 각 표 accounting 합계다. complete는 선택 표의 매핑 범위일 뿐 원문 검증·운영 반영 가능을 뜻하지 않는다.

구현 보완: 본문 span 하나라도 있으면 표 전체를 unsupported ledger로 보존한다. summaryRows는 향후 확장을 위한 예약0이며 승인하지 않은 요약행을 합계로 해석하지 않는다. 공유 JSON helper는 성적 코드 동결을 유지하려 분리 복사했고 추후 공통화/차등 검증이 필요하다.
