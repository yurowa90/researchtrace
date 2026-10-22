# P8 통합 계산 예산 개정안

2026-10-23. 구현 전 정책·선 테스트 계약이다. 정상 추출이나 배포 완료 기록이 아니다.

## 근거와 결정 범위

기존 composition 공유 8M은 개발 과정에서 정한 자원 계약이다. `PRODUCT_REQUIREMENTS.md`의 정상 추출·가림 거부·원문 대조 요구와 `AGENTS.md`의 P8 원문·권한·시간순서 기준에는 사용자 고정 8M 요구가 없다. 독립 검토는 이 계약을 명시적으로 개정하고 선 테스트를 거치는 조건으로 통합 예산16M 대안을 수용했다. 숫자를 조용히 교체하거나 개별 검증을 생략하지 않는다.

공개 정상 full-form은 전체 검증 수행 시 witness 2,571,475와 composition 5,570,048로 통합 8M을 넘었다. 그중 native transform 누적 비용은 5,204,444다. root 분류 관측은 relative transform 11,471회·empty6회·absolute0회여서, 준비했던 absolute root 중복 reset 제거는 이 사례를 개선하지 못한다. 해당 구현은 보류했다. 이 한 사례가 모든 정상 문서의 16M 내 성공을 증명하지는 않는다.

총괄의 다음 개발 범위는 **두 pass·support·숫자 planner·witness가 누적하는 composition 장부만 페이지당16M**으로 명시하는 것이다. 그 밖의 원문 판정·권한·비공개 정책은 변경하지 않는다. 학생부 원문은 총괄 로컬 검증에만 사용하고 가상 회귀로 제품을 검증한다.

## 유지할 한도와 합산

- 각 native pass, 숫자 planner, witness 단일 호출의 방문 상한은 각각8M이다. source query·marker·effect·stroke·candidate·sparse의 별도8M 계약도 유지한다.
- planner 입력은 `min(8M, 16M - compositionVisits)`이다. witness는 기존 미래 pair·후속 검사 예약을 뺀 통합 잔여와8M 중 작은 값으로 제한한다. 0 이하나 잘못된 정수는 거부한다.
- 직접 방문, native callback, pair 실제 비용, planner stats, witness 최종 stats를 하나의 누적 장부로 검사한다. pass 전환·재시도에서 초기화하거나 이미 사용한 방문을 환급하지 않는다.
- 기본 peak128MiB와 imagesEnabled의 기존 추가128MiB 예약 상한, read512MiB 및 기존 페이지·문서·node·depth 한도를 유지한다. 새 독립 여유 pool을 추가하지 않는다. 개별 방문8M 이상을 허용하기 위해 global16M을 빌리지 않는다.
- 예산 실패는 기존 LIMIT·세션/region revoke·부분 결과 미반환·버퍼 해제를 유지한다. 명시적인 원래 계산을 생략하거나 진단 성공을 주입하지 않는다.

## 위험과 필수 검증

허용 CPU 작업의 통합 최악 상한은 두 배가 된다. 메모리·읽기 한도가 같아도 CPU 위험이 같다고 말하지 않는다. `browser.ts`의60초 타이머는 동기 JavaScript를 즉시 중단하는 hard preemption이 아니므로 위험 증가를 완전히 상쇄하는 근거로 삼지 않는다. 개별8M·문서/페이지·메모리/read 계약, malformed 입력과 재진입 거부 회귀를 함께 검증하고 공식 Opus 최종 검토에 이 개정을 명시한다.

선 테스트는 현재 실패하는 같은 공개 full-form의 실제 검증 성공, 통합 정확16M·추가1 거부, 각 개별8M+1 거부, 더 작은 공유 잔여와 미래 pair 예약 보존, 양 pass 누적·오류 정리·가림/clip/동일색/신원 수명 거부를 포함한다. 경계 fault로 counter를 소모한 실험은 실제 처리 비용 측정과 구분한다.

선 테스트 실패 확인·커밋 뒤 구현하고, 같은 정상 경로로 기존25건을 다시 읽어 성적·출결·세특을 원문과 대조한다. 최종 공식 Opus·필수 검사·정확한 최종 HEAD CI 전에는 병합하지 않으며 배포·운영 자료 변경·유료 전환은 하지 않는다.
