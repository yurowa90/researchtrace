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

## 최초 구현 검증과 보완 중인 사항

총괄이 변경 전 `943c2f1` 모듈을 동결한 readonly native 대조에서 기존2PASS·기능누락11RED를 확인했다. 구현 `f7a100b`의 새 비용 회귀13개는 모두 통과했다. 독립 후속1은 마지막 callback의 descriptor 변조와 변경 가능한 input.paints 재읽기 두 P2를 발견했다. 총괄은 둘 다 native에서 재현(13PASS/2RED)한 뒤 `afec0c9`에 선회귀를 기록했고 보완 중이다. 현재 PASS·릴리스 준비 완료가 아니다.

관련6파일 첫 실행은50개 중32PASS/18FAIL이다. 기존 contract17개는 공유 setup의 한 변환 비교 오류가 전파된 결과다. 변경 전943c2f1와 후보를 각각 readonly 원예외 진단해 **같은 공개 fixture의 같은 copyTransform exact CTM 비교에서 실패**함을 확인했다. 개수만 같은 것을 회귀 부재의 근거로 삼지 않았다. 이 기존 실패는 별도 미해결로 남긴다. 나머지 cutoff quota1개는 readonly 계측이 단일 줄 for 구문에 묶여 Vite import가 실패했으며, 동일 cutoff 선택 지점의 안정적인 누적 갱신문으로 관측점을 옮겼다. 기능 한도나 판정은 변경하지 않았다. 보완 후 재실행이 필요하다.

최신 원격415721f의 CI39817744640은 static/lint jobs 모두 steps0 FAILURE, browser SKIPPED다. annotation에서 계정 결제/사용한도 때문에 시작하지 않았음을 재확인했다. 설정을 변경하지 않았으며 green CI가 아니다.

## 두 P2 보완 후 검증

`4369119`에서 검증한 private token snapshot을 결과/receipt까지 사용하고, 마지막 consume에 종료 guard 비용을 합산한 뒤 모든 lease의 native 크기/descriptor guard와 최종 descriptor-only guard를 수행한다. 종료 guard 뒤 추가 callback은 없다. 독립 후속2는 두 P2 해결·새 P1/P2 없음으로 **이 범위 정적 PASS**를 반환했다. 공식 Opus 최종 검토는 아니다.

총괄 샌드박스 밖 로컬 Chromium 관련6파일52/52 PASS, skip0이다. 기존 mixed contract fixture는 제품 CTM 검사를 완화하지 않고 원래40개 paint를 native tracker/captureFrom/mirrorState로 이관했다. 원래 translate/rotate/clip 명령을 fresh canvas에서 직접 실행한40개 unclipped/clipped alpha oracle도 추가했다. 별도 독립 검토는 범위/값/순서 보존과 oracle 타당성을 확인했다. 생성 실패 cleanup 보완 뒤 contract17/17 재실행도 PASS다. 회전 clip이나 서로 다른 clip-time/paint-time을 새로 검사했다고 주장하지 않는다.

`96aa01f`에서 총괄 전체 서버3,342/3,342·타입·lint를 재실행해 모두 통과했다. support 비용 callback은 아직 제품 witness 배치 경로에 연결하지 않았다. 배치 계획·동일 pass receipt 결합·순절약·실제25건 정상 원문 대조·공식 Opus·정확한 최종 HEAD CI가 남아 있다. 병합·배포·운영 자료 변경은 하지 않는다.

같은 제품 소스에서 공유composition·component·pass1 workspace·sparse finish·image source/shared read·two-pass bridge 관련7파일46/46도 총괄이 추가 재실행해 PASS(skip0)했다. 위52개와 합계98개이며 전체 E2E 전부를 실행한 수치는 아니다. 대상 source/test 서식 검사도 통과했다.
