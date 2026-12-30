# P8 예약 종류 진단 결과

## 범위

정상 PDF reader에서 최초 메모리 거부 지점을 추측하지 않도록, 원래 예약 호출에 29개 역할을 연결하는 별도 기본 off 진단기를 만들었다. 원 제품 파일·원문·입력 검증·자원 상한·운영 기본값은 변경하지 않았다. 원격 CI·push·병합·배포·운영 자료 쓰기는 보류한다.

## 검증

- 선 테스트 커밋 `a257d8d`: 17개 중 기존 동작 3 PASS·진단 부재 12 RED·API 부재 2 skip을 확인한 뒤 구현했다.
- 관련 최종 순수 검사 202/202 PASS·skip0. 역할별 원본 비용·정확한 한도·최초 오류 객체·중첩 인자 평가·진단 실패 비전파·버퍼 포화를 확인했다.
- 추가 검사에서 Error 생성 자체 실패의 오분류를 수정했다. Astra가 발견한 0바이트 예약의 foreign 오류 단계는 20/21 RED로 재현한 뒤 값 변화 대신 원래 갱신문 실행 여부로 보완했다. 보완 후 21/21 PASS다.
- 공식 Opus5.5 medium 설계 PASS_DESIGN, 최종 정적 검토와 보완 재검토 PASS_SCOPED·차단0. 모델이 테스트를 실행한 것은 아니며 총괄이 실행 결과를 확인했다. 학생 자료·실제 관측 숫자·비밀값은 제공하지 않았다.
- raw/current 두 변환의 타입 진단 multiset은 기존21·후보21로 정확히 같다. 삽입 식별자79개의 결속을 확인했다. 전체 프로젝트 타입 PASS는 아니다.
- 샌드박스 밖 로컬 Chromium에서 최종 observed/absent 각각1/1 PASS. 세 모드의 전체 reader 결과·6프레임·기존 카운터·정리가 같고 가상 성적4·출결2·활동7을 유지했다. 진단 없는 최종 모드도 같은 변환 코드이므로 미변환 원본과의 비교 근거는 이전 동결 baseline 검사와 구분한다.
- 대상 lint·format·diff PASS. 새 진단 파일은 검토된 SHA `750868633d66fff5ce6c5cc77ea2cd295de13514d59f15ae41467f9585e3ddef`와 같다.

## 실제 1건

최초 실행은 기존 host330초 한도에서 끝나지 않아 숫자 기록을 회수하지 못했다. 이를 planner 거부 위치나 오류 원인으로 해석하지 않는다. 제품과 읽기 한도를 그대로 둔 채, 실패 후에만 최대5초로 남은 숫자 기록을 회수하는 비공개 하네스를 준비했다.

재실행은 약96.2초에 **6쪽 PDF_RASTER_LIMIT**로 끝났다. 최초 거부는 `projectSlot -> object(v, 7)`의 **SLOT_OBJECT** 역할로 확인했다. 원래 메모리 guard에서 발생한 거부이며 진단 실패가 아니다. 건강한6행·overflow/invalid/sink/init오류0, 성공 예약 합계에서 이미 회수한 소유량을 뺀 값과 현재 예약량이 일치한다. 종류별 전체 합계와 길이/픽셀 파생 수치는 비공개 로컬에만 보관한다.

완료5쪽·관측11프레임의 전체 비교 결과와 바이트 지표는 이전 동결 실행과 정확히 같다. 원본/제품 불변, 외부요청·쓰기·페이지오류0, 정리 성공·canvas/context 복구를 확인했다. 후속 closed-font 비교는 아직 진입하지 않았으므로 0을 정상 전체경로 완료로 해석하지 않는다. 성적·출결·세특 결과는 반환되지 않았으며 정상1건·25건 대조·영구 저장의 새 성공을 주장하지 않는다.

다음은 실패 호출 하나를 제거하거나 cap을 늘리는 대신, 원래 원문 검증과 소유권·수명 조건을 유지하면서 장기간 보유되는 복사본을 줄일 수 있는지 공개 가상 비용 반례로 검토하는 것이다. 슬롯 호출이 처음 거부됐다는 사실만으로 슬롯 전체가 주된 메모리 원인이라고 단정하지 않는다. kordoc 경로의 이미 완료한 대조와 로컬 메모리 저장 후보는 별도 성과로 유지한다. [실제1 진단 기록](P8_PLANNER_CHARGE_OBSERVER_ACTUAL1_20261126.json).

## 재현과 한계

순수 검사: `fnm exec --using=.node-version node --test tests/trace-planner-charge-*.test.mjs tests/trace-planner-compact-*.test.mjs tests/trace-planner-prefix-retirement.test.mjs tests/trace-planner-validation-retirement.test.mjs tests/trace-owned-source-memory-observer.test.mjs work/planner-charge-bridge-wrapper-20261126.test.mjs`.

브라우저: 샌드박스 밖에서 `/usr/bin/sandbox-exec`의 localhost-only 통신 정책으로 `fnm exec --using=.node-version node --test --test-concurrency=1 work/planner-charge-native-20261126.test.mjs` 실행. absent 비교는 같은 명령에 `P8_CHARGE_OBSERVER_INIT=0`을 적용한다. 하네스와 결과는 Git 제외 `work/`에 있다. 외부 요청·쓰기·페이지 오류0을 확인하는 가상 검사이며 운영 검증이 아니다.

고정 진단 버퍼75360B는 planner 논리 예약 밖의 오버헤드다. RSS·성능·같은 realm 변조 방지·원문 정확성의 증명이 아니다. 미표시 종료는 원인을 추측하지 않으며 bit4와 failKind1을 함께 확인해야 원래 메모리 거부로 판단한다. 실제 버퍼와 문자열 길이 합계 등 파생 숫자도 비공개 로컬에만 보관한다. 한 시점의217B 부족과 같은 한 시점의 부족량을 문서 완료에 필요한 전체 추가량으로 해석하지 않는다.

[검증 수치](P8_PLANNER_CHARGE_OBSERVER_VALIDATION_20261126.json) · [최종 검토](P8_PLANNER_CHARGE_OBSERVER_OPUS_FINAL_20261126.json) · [보완 재검토](P8_PLANNER_CHARGE_OBSERVER_OPUS_FINAL_RECHECK_20261126.json) · [별도 kordoc 제품 경로의 남은 조건](P8_PRODUCT_PATH_GAP_20261126.md)
