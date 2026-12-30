# P8 합계 전용 표의 비교 근거 부족 · 선 테스트 계약

과목 candidate가 없는 숫자 합계 표에서 빈 배열의 every는 true, reduce의 초기값은 0이다. 기존 코드는 양수 합계를 INCONSISTENT_TOTAL로 만들고 0 합계는 문제가 없는 것처럼 처리한다. 공개 가상 자료에서 독립 재현했다. 이번 수정은 숫자를 바꾸지 않고 비교할 과목 candidate가 없다는 진단을 구분한다.

## 공식 선 설계 반영

Opus의 선 설계 판정은 CHANGES_REQUIRED다. 제품 결함 진단·보완 방향은 동의했으나 B1 후보행0의 의미, B2 fixture 전제와 RED/GREEN 계획을 확정하도록 요구했다. 아래 선택을 테스트와 최종 검토 입력에 고정한다. 선 설계 GO나 최종 PASS로 바꾸어 기록하지 않는다.

- B1: 조건은 summary.credits.state=value 및 table.rows.length=0이다. 이는 원문에 과목이 없다는 뜻이 아니라 비교 가능한 candidate 행이 없다는 뜻이다. 미지원 행으로 후보가0이 된 경우도 기존 원인 issue와 SUMMARY_WITHOUT_COURSE_ROWS를 함께 내며 INCONSISTENT_TOTAL은 내지 않는다.
- B2: 정상 해석된 표인지 profile·summary 존재·정확한 summary ledger 수·GRID_INVALID/TABLE_UNRECOGNIZED/CONTEXT_* 부재를 먼저 단언한다. A/B/B'/F/H/I 첫 정상 합계는 새 행동의 RED, C/D/E/G/J 및 기존3과목7/8은 기존 행동의 GREEN이다. 공식 계획의 F GREEN 표현은 새 code를 요구하는 기대와 모순되므로 RED로 정정한다.
- 새 issue는 표당1회, {code,blockId}만 가지며 기존 비교 지점에서 발행한다. 기본 affectsGrade=true로 partial을 유지한다. 과목행이1개 이상인 기존 비교의 every·합계·1e-6 오차·범위는 바꾸지 않는다.
- summary 수치/raw/inputs, 전체 ledger/accounting, 미검증 신원/출처, 가상 과목 미생성, 타표·타학년 자동 합산 금지를 유지한다. invalid summary는 기존 NUMERIC_INVALID만 내고 새 code를 추가하지 않는다.

## 선 테스트 범위

A 양수 합계만 / B 0 합계만 / B' 빈행 추가 / C 실제 학점 불일치 / D 일치 / E invalid 학점 / F 별도 정상표와 두 순서 / G 비숫자·공란 합계 / H 긴 본문 및 미지원 이수표시로 candidate0 / I 중복 합계의 첫 정상·첫 invalid / J 미선택 표 거부. 기존 학점합계7/8 및 adversarial 사례는 수정하지 않는다. 표별 및 문서 전체 ledger 합계식, 정확한 raw/value/input 위치를 함께 확인한다. 새 Node16건은 digest 결정성을 직접 단언하지 않는다. 후속 실제 React의 합계0·7 두 검사는 저장 후 재조회 전체 분석 결과(digest 포함)의 동일성을 확인한다.

계약 버전은 TRACE-local-semantic-1을 유지한다. input digest는 산출물·빌드 버전 지문이 아니다. 현재 local-joint-analysis-store는 raw candidate와 contexts를 보관하고 화면 재조회는 analyzeCaptured를 다시 실행한다. Evidence는 issues를 JSON으로 표시하며 code enum allowlist를 사용하지 않는다. 향후 분석 envelope 자체 영구 저장/캐시를 추가할 때는 이 전제를 재검토해야 한다.

일부 unsupported 행과 candidate 행이 함께 있는 표의 부분합 문제는 이번 범위 밖이다. 실제 교육과정은 확인 대기이며 2022 검사는 감도 조건으로만 사용한다. 실제 원문과 키는 모델에 전송하지 않는다. 원격 CI·push·병합·배포·운영 변경 보류를 유지한다.
