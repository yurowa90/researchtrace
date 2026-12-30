# P1 manifest 검토 의견 대조 · 2026-11-01

범위는 공개 동결 원본의 성공 callback 순서를 합성하는 시험용 oracle이다. 제품 구현·native 실패·실자료 또는 P8 최종 승인이 아니다. 첫 공식 요청은 출력 한도 오류로 판정이 없었고, 범위를 좁힌 요청은 CHANGES_REQUIRED였다. 아래는 지적의 독립 재대조이며 최종 판단을 대신하지 않는다.

## F1: resident 증가와 historical peak

동일 resident 조건은 채택하지 않는다. 원 read는 chunk RGBA를4wh로 예약하고 store마다8B를 retained에 추가한다. pass0의 store는 pixel당 최대1개, pass1은 최대2개다. 따라서 병합 시작 resident R에서 병합 중 최댓값은 R+64+(12 또는20)wh 이하이다. 그룹 높이의 admission이 바로 이 값<=historical peak P를 보장한다. 끝에서는 chunk/64B를 해제하고 동일 store를 같은 순서로 보유하므로 다음 그룹의 resident/peak가 원 실행과 같다는 귀납이 성립한다. 이미 보유한 R에 각 행의 resident 증가를 다시 더하지 않는다.

Astra가 압축·해제 hash를 확인한 공개5종의 전 leaf를 별도 계산했다. 인접 read admission 비교 수는 sparse 각774, mixed3226, tall5160이며, pixel store수×8 재귀식 불일치·병합 내부 peak 변동·q 상한 위반은 모두0이다. 동일 resident를 요구하면 정상 병합 group 중 sparse 각258/516, mixed514/902, tall210/210이 거부된다.

구체적으로 sparse 첫 group의 resident는42236→42260, 첫 행 store3개×8B와 같다. 병합 상한42372는 peak75768 이하다. 검토 예시의 w4/pass0 첫 행은 retained 증가가 최대32B인데0→900을 지정했고, peak1000에서 다음 peak1100 및 이후 resident 감소 역시 원 leaf read 루프에서 불가능하다. 이는 정상 source 실행의 반례가 아니다.

총괄은 동결5종 테스트에 실제 pixel store수/행별 resident 증가, 병합 전체의 RGBA+retained+64B가 원 historical peak 안에 드는 단언을 추가했다. off의 store 수는 빈 callback에서 추정하지 않고 pixel당 최대값으로 bound한다. 이는 원본5종에 대한 계산 근거이며 후보의 실제 reserve/free·high-water를 관측한 것이 아니다.

남는 제한: generic planner는 입력 admission의 원소스 실행 진위를 증명하지 않는다. manifest의 계약은 총괄이 hash 검증한 동결 성공 capture이며, 현재 helper가 임의로 조작된 모든 admission의 semantic authenticity를 검증한다고 주장하지 않는다. off의 완전한 store 재귀 검증에는 별도 관측이 필요하다. 제품 후보 native 메모리 검증은 후속 필수 gate다.

## F2: read 사이 paint

whole-leaf fail-closed 검사는 유지한다. 동결 소스에서 raster 뒤 leaf read 루프는 read/recordLeaf만 실행하고 paint하지 않는다. clear/copy/clip도 raster 단계에 속한다. ineligible span 보존은 이 정상 원소스 trace에 대한 계약이며, read 사이 clearRect가 삽입된 입력 수용을 뜻하지 않는다. 마지막 다중 chunk의 가림 검사도 유지한다.

## F3: 모드별 순서

sparse-visits의 첫 leaf 전체 stage와 원 pixel 순서, T3/READ_BYTES/READ_CLOSE 부재를 추가했다. mixed e1의 원4행 기하와 T0→T1×3→T2→ENTRY→CHUNK_LOOP→ROWS→SCAN→NATIVE_BOUNDARY→READ_BYTES→READ_CLOSE 및 독립 수치를 단언한다. 모든 synthetic 항목이 자기 leaf output 범위에 있고 T3가 마지막인지 검사한다.

tall-both-rb16은 과거 파일명이며 실제 readbackRows는 미지정 e0,16은 기본 planner cap이다. fixture 바이트/이름은 동결하고 index에 의미를 명시했으며 테스트에서도 e0·CHUNK_LOOP 부재를 단언한다. e1 증거는 mixed-both-rb4다.

새 단언 포함 총괄 Node24.19.0 combined20/20 PASS,2172.351625ms, fail/skip/cancel0. 제품은 변경하지 않았다. 공식 후속 판정은 별도 기록한다.

후속 공식 Opus5.5/medium은 `PASS_SCOPED_TEST_ORACLE`을 반환했다. F1 철회, F2 fail-closed 유지, F3 해결을 명시했다. 후보 native 메모리/오류·제품·실자료/P8 승인은 포함하지 않는다.
