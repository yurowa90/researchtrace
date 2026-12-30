# P8 단일 fill 후보 선정 탈락 진단

## 범위와 기준

제품 bridge SHA `9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8`를 고정한다. 별도 로컬 Vite 후보만 계측하고 제품 코드·한도·원문·판정식은 변경하지 않는다. 기본은 꺼짐이다. 실제 자료는 총괄의 승인된 비공개 로컬 실행만 허용하며 검토 입력은 코드·가상 테스트뿐이다.

이 진단은 기존 적격 후보가 선정에서 탈락하는 조건을 구분한다. 기존 네 숫자 counter, CDP 진단과 동시에 켜지 않는다. 원격 CI·push·병합·배포·운영 자료 변경은 보류한다.

## 출력과 판정 순서

한 번 읽은 뒤 봉인되는 고정 객체의 숫자 8개와 `valid` boolean만 반환한다. 원문·좌표·ID·글꼴·배열은 반환하지 않는다. 숫자는 각각 1,000만 상한이며 잘못된 상태에서는 동결한다.

| 필드 | 뜻 |
| --- | --- |
| candidate | 원래 eligible 검사를 통과해 교차 후보 방문을 시작한 수 |
| earlierOverwrite | 먼저 방문한 거부 paint가 앞선 opaque/clear인 수 |
| laterOverwrite | 먼저 방문한 거부 paint가 뒤쪽 opaque/clear인 수 |
| earlierSupport | opaque/clear가 아닌 교차에서 앞선 support 조건으로 거부 |
| ineligibleSupport | 앞선 support 조건은 아니며 부적격 support와 교차 |
| multipleSupport | 위 조건은 아니며 적격 후속 support가 둘 이상 |
| noRear | 정상 방문 종료, 거부 없음, 후속 교차 없음 |
| selected | 정상 방문 종료 후 구조적 F/R 관계가 선정 조건을 통과 |

사유는 **tile 후보 방문 순서상의 첫 거부**다. paint 순서상 앞·뒤는 시각적 가림 인과가 아니다. 여러 조건이 동시에 해당될 수 있으며 첫 종료 사유 하나만 센다. 시간상 최초 가림, 유일 원인, 특정 글자나 학생부 내용의 원인으로 해석하지 않는다. `selected`는 메모리 확보·관측·증명 발급·사용 성공을 뜻하지 않는다.

## 미완료 처리

callback에서는 module-private 숫자 `pendingReason`만 기록하고, forEach 정상 반환 뒤에만 사유를 확정한다. 후보 시작·marker 진입에서 잔존 pending을 거부한다. read 시 pending 잔존, outcome 합과 candidate 불일치, overflow, invalid 상태, 두 번째 read는 `valid=false`다.

selected/noRear 경로에서는 ID 불변식을 별도로 관측하지 않으며 기존 제품의 `support.paints[id].id===id`를 신뢰한다.

합이 맞아도 처리가 끝났다는 증거는 아니다. selected 뒤의 reserve 실패나 다른 페이지 오류는 호스트가 따로 확인한다. bridge/reader 예외·페이지 오류·완료 근거 누락이면 전체 결과를 partial로 분류한다. 숫자만 보고 정상 추출을 선언하지 않는다.

## 코드 보존과 실행

정확한 원본 hash와 AST 위치를 검사하고 여섯 삽입 블록을 지웠을 때 원본 바이트가 복구되어야 한다. 기존 predicate를 다시 호출하지 않는다. 삽입부는 호출·할당 객체·반복·제품 상태 쓰기 없이 private 숫자/boolean만 변경한다. read 함수의 반환 객체와 Object.freeze만 예외다.

정확한 resolved path에서만 적용하며 query 경로는 미적용 후 assertApplied로 감지한다. HMR=false·새 문맥·canonical import·한 번 read를 사용한다. 기존 counter와 동시 변환은 원본 pin 불일치로 거부한다.

## 검증 절차

1. 독립 선 테스트에서 API 부재 실패를 확인해 로컬 커밋한다.
2. pending commit, 7분기, 원래 short-circuit 순서, ID 전제, 중도 예외·상한·봉인·원본 복구·서로 다른 진단의 충돌을 검증한다. support 정렬을 깨서 방문 순서를 바꾸지 않는다.
3. 총괄이 샌드박스 밖 로컬 Chromium에서 가상 7종 off/on/off 전체 결과·RGBA·public stats·정리를 비교한다. markerVisits/native 호출 수와 계측 CPU 비용은 별도 미측정이다.
4. 공식 Opus 최종 검토 후 총괄만 실제 1건에 연결한다. 실제 결과 집계는 이전 정상 reader 결과와 대조하고 원본·제품 불변 및 외부 요청·쓰기 차단을 확인한다.
5. 정상 필드 추출·원문 대조가 되기 전에는 25건 정상 경로 완료로 확대 해석하지 않는다.

선 테스트 `fdd0647` 뒤 구현 `77e2463`을 기록했다. 관련 Node24/24·샌드박스 밖 로컬 Chromium7/7·타입·대상 정적 검사가 통과했고 공식 Opus 최종 검토는 PASS_WITH_ADVISORIES·차단0이다. 실제 실행 결과는 [검증 기록](P8_SINGLE_FILL_SELECTION_VALIDATION_20261104.json), 검토 범위·권고는 [공식 검토](P8_SINGLE_FILL_SELECTION_FINAL_REVIEW_20261104.json)를 따른다. 정상 추출·P8 완료와 구분한다.
