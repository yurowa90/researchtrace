# P8 같은 pass support의 방문 비용 연결

2026-10-23 선테스트 설계. 배치 구현이나 정상 추출 완료 기록이 아니다.

기존 `observePageSupport`의 reference/partition/bounded-replay 결과·read/peak 계약을 보존하면서 optional `accounting: { consumeVisits(count): void }`를 연결한다. 별도 예산 풀은 만들지 않으며 caller가 기존 witness/shared 장부에 연결한다. callback 없는 경로는 기존 결과와 한도를 유지한다. 옵션과 메서드는 own data descriptor로 한 번 읽고 원 함수·receiver를 private 보관해 `Reflect.apply`로 호출한다.

## 논리 비용 단위

이 비용은 VM 명령·GC·엔진 내부 Set/Map/hash/정렬 이동의 계측이 아니다. 명시적 루프 body, alpha pixel 검사, 출력 entry 저장, native boundary, 비교 callback 및 논리 객체/행 할당을 계수한다. JS sort는 **추상 엔진 연산**으로 두고 입력/출력 배열 접근 및 실제 comparator 호출마다 선청구한다. 보장되지 않는 N log N 최대 비용을 주장하지 않는다. 더 강한 정렬 내부 이동 보장은 별도 explicit sort 구현과 메모리 설계가 필요하다.

입력 token 검증·등록, additive prefix, 4종 결과 행과 receipt association, walk/paint/tile 반복, cutoff 면적 합, occupied key 검사/신규 저장/배열 복사/tile 생성, leaf 저장, clipLoss의 양 포인터 이동, 실제 boundary 검사, 결과 객체·freeze/receipt 발급을 작업 전에 청구한다. read는 alpha pixel 수를 getImageData **이전**에 일괄 청구한다. support가 직접 호출하는 surface/readback/save/restore/합성 native 경계와 `replayCapturedPaint`의 명시적 state/dash/clip 순회도 연결하되, 이미 native tracker에서 청구하는 recipe/descriptor 비용을 다시 더하지 않는다.

## 실패와 수명

callback은 동기·원자적이며 실패한 consume은 차감하지 않는다. 성공한 과거 청구는 환급하지 않는다. 같은 owner의 활성 support 관측을 private 상태로 식별해 재진입을 거부하고 원 관측에 실패를 latch한다. callback이 재진입 오류를 삼켜도 원 관측은 결과를 발급하지 않는다. 이 제한은 callback 실행 중 원 관측에 다시 들어오는 경우이며 일반 순차 관측은 유지한다.

callback 반환 후 실패 latch와 캡처 lease의 pure active 상태를 검사한다. 같은 active 함수의 lease는 private identity로 중복 제거하고 검사 방문도 청구한다. native descriptor 검사는 기존 replay/live 경계에서 유지한다. 아직 입력을 수집 중인 token은 청구 뒤 원래 live 검사로 확인한다. source lease 폐기나 실패 후에는 새 native 작업·부분 receipt를 발급하지 않는다. 생성 중 결과 dispose는 존재하지 않으므로 폐기 회귀는 capture lease 폐기로 구성한다. cleanup은 생성된 surface와 receipt/배열 참조를 모든 예외에서 정리해야 한다.

Astra 선제안에 따른 공개 native 회귀는 callback 없는 원 oracle, reference/partition/cutoff exact 결과, 실제 alpha scan 선청구와 exact/1부족, accessor/inherited/malformed 거부, 원함수 고정·own call poison, atomic failure, 삼킨 재진입, source lease 폐기·surface 정리다. 실제 브라우저 RED를 확인해 커밋한 뒤 구현한다. 이 작업만으로 batch·원문 대조가 완료되지는 않는다.
