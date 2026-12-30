# 일반 P1 native 주소화 실패 선 테스트 설계 · 2026-11-01

이 문서는 Astra가 읽기 전용으로 반환한 다음 단계 설계를 보존한다. [전체 manifest 계약](P8_GENERAL_LEAF_MANIFEST_PRETEST_20261101.md)과 [공식 일반 leaf 계약](P8_GENERAL_LEAF_PRETEST_CONTRACT_20261101.md)을 따른다. 제품·기존 frozen/manifest 파일·P11·한도·정책은 변경하지 않는다. 공개 가상 자료만 사용하며, 실제 브라우저 실행은 총괄의 허용된 샌드박스 밖 로컬 환경에 맡긴다.

## 현재 구현 단계와 후속 단계의 구분

현재 Sol에게 배정된 별도 `p1-addressed-fault-harness.mjs`는 **frozen 원본 callback ordinal에서의 오류 주입 전제**만 구현한다. 범위는 visit/read callback, ordinary Error/LIMIT sentinel, 실제 callback prefix, harness cleanup 이전 snapshot, 같은 realm에서의 후속 정상 관측 회복이다. 아래 6군 전체가 구현됐다는 뜻이 아니다.

이 단계의 통과는 미래 manifest의 T0/T1/T2/T3 실패 검증, 병합 read 실행, 제품 P1 구현 또는 P8 완료로 세지 않는다. frozen 원본에는 일반 P1의 새 T-stage가 없다. 현재 주소는 원본 charges의 ordinal이고, 미래 후보 주소는 독립 manifest 출력 배열의 ordinal이다. 같은 숫자여도 같은 실행 지점이라고 가정하지 않는다. 제품 미구현으로 미래 T-stage prefix가 맞지 않으면 예상 RED로 남긴다.

## 재사용할 함수와 주소

- `tests/fixtures/record-extract/p1-frozen-browser-harness.mjs`의 `installP1Audit.callback()`은 실제 callback ordinal·인수·receiver와 `visitProbe`를 연결한다. `native()`는 native attempt/return/throw를 관측한다. audit 오류를 삼키는 `safe()`와 의도적 product fault를 분리한다.
- `tests/fixtures/record-extract/p1-independent-visit-manifest.mjs`의 `origins`는 `leafId/pass/index/groupOrdinal/rowIndex/stage/stageOccurrence/byteStart`와 원본 경계를 제공한다. 실제 미래 주입 위치는 출력 배열 ordinal이다. original origin의 `ordinal`은 원본 charge 주소이며, synthetic의 `sourceChargeOffset`은 원본 기준 anchor이지 출력 callback 주소가 아니다.
- 같은 manifest의 `budgets`는 callback 전후 visit/read 합을 제공한다. 성공 trace의 합과 실패 실행의 attempted/committed budget은 구분한다. 실패 callback의 인수는 attempted trace에 남기되 callback이 성공하기 전에 committed 합에 넣지 않는다.
- `tests/fixtures/record-extract/p11-witness-fault-browser-harness.mjs`의 `invoke()`, `stopAtFault()`, outer catch의 `e===resourceError` 방식은 native 반환/throw, 최초 실패 시점, 같은 realm의 오류 객체 동일성 관측에 재사용할 수 있다.
- `tests/browser/captured-group-witness-leaf-fault-controls.test.mjs`의 실패 단언은 receipt 부재, production native 중단, zero-dimension cleanup의 실제 반환 확인에 참고한다.

P11의 `matchesTarget()/matchesByte()`는 private/clippedOnly 전용이다. 그대로 P1에 적용하지 않는다. 미래 P1은 일반 eligible leaf, 독립 manifest 주소, 실제 callback prefix가 모두 일치할 때 한 번만 주입한다. 현재 frozen 단계도 원본 주소와 원본 prefix를 먼저 대조한다. 주소가 맞지 않으면 다른 callback을 탐색하거나 skip하지 않고 명시적으로 실패한다. 주입 대상은 후보 결과에서 다시 고르지 않는다.

## 최소 6개 실패 시험군

아래 표는 후속 전체 설계다. 현재 frozen 원본 callback throw adapter의 구현 범위를 확대하는 지시가 아니다.

| 시험군 | 고정 주소와 주입 | 반드시 확인할 결과 |
|---|---|---|
| 1. visit 선청구 거부 | 미래 T0/T1/T2/T3 및 병합 뒤 실제 pixel/store callback을 매개변수화. cap=`beforeVisits+n−1` 또는 동일 LIMIT sentinel throw | 해당 callback까지 prefix 정확성, committed visits는 직전 값, 뒤 callback/native 없음. T0/T1/T2에서 아직 시작하지 않은 read가 없어야 함. T3는 both에만 존재 |
| 2. 병합 read callback 거부 | 미래 `READ_BYTES`에서 ordinary Error / LIMIT sentinel / read cap 한 byte 부족 | ordinary 오류는 기존 `PDF_PIXEL_INK_NOT_VERIFIED`, LIMIT은 동일 객체. 해당 getImageData와 뒤 READ_CLOSE 미호출, chunk·64B 정리. exact cap 대조는 다음 close/native로 진행 |
| 3. lease 폐기와 삼킨 재진입 | 실제 consumeVisits/consumeReadBytes 주소에서 lease.dispose() 또는 같은 owner의 observePageSupport(input) 재진입 후 내부 오류 catch | 내부 오류를 삼켜도 외부 관측 거부, 추가 native 차단, 부분 결과 없음. one-shot injector를 먼저 해제하여 주입기 자체 재귀를 방지 |
| 4. 마지막 pixel 뒤 descriptor 변조 | both의 마지막 병합 group에서 마지막 실제 pixel callback을 고정하고 captured source descriptor 변조 | 다음 T3의 기존 close guard가 거부. T3 때 chunk·64B는 이미 해제되고 canvas는 아직 정리 전. 마지막 group의 pixel이 없는 양성 대조도 필요. visits-only에는 T3를 만들지 않으며 기존 close까지의 계약상 실행을 별도 대조 |
| 5. 실제 native read 경계 오류 | 병합 getImageData wrapper 진입에서 ordinary Error / LIMIT sentinel을 실제 forward 전에 throw | attempt 1, return 0, throw 1, pixel callback 0. 이미 성공한 read accounting은 환불하지 않음. chunk·64B·canvas 정리와 동일 LIMIT 객체 보존. off에서도 native 주소로 실행 |
| 6. 메모리 경계와 중도 정리 | frozen admission으로 정한 pass0/pass1 group의 q12/q20·64B 경계와 실제 peak 한도 exact/one-short | group 높이·fallback이 독립 planner와 일치하고 한도를 올리지 않음. 실제 실패 reserve 단계와 이전 native prefix를 기록. 앞 단계 거부를 grouped allocation 실패 PASS로 세지 않음 |

6번에서 room이 한 byte 부족해 h1 fallback하는 경우는 **성공 경계 시험**이다. 이를 메모리 실패로 표현하지 않는다. 실제 grouped reserve 실패를 보여 줄 공개 fixture가 없으면 그 세부 전제는 미충족으로 남긴다. 각 cap은 제품 상수·정책 변경 없이 시험 입력 또는 accounting callback의 승인된 거부 동작으로 적용한다.

현재 frozen callback throw adapter는 1·2군의 원본 callback 오류 전달 전제를 일부 검증할 수 있다. 원본 read가 h1이고 T-stage가 없으면 병합 read·64B·T-stage 단언의 증거가 아니다. 후속 시험은 both/visits-only/off, e0/e1, pass0/pass1별 실제 도달 조건을 명시한다. 없는 callback을 off 모드에 추가하거나 visits-only에 read callback/T3를 삽입하지 않는다.

## 추가 관측 seam과 비간섭 조건

1. **실제 callback에서 주입한다.** 현재 P1의 audit `safe()` 안에 sentinel throw를 넣으면 삼켜지므로 오류 주입이 아니다. passive bookkeeping 후 실제 accounting callback에서 의도한 오류를 발생시킨다. audit 실패와 의도한 sentinel을 별도로 기록한다. callback receiver·argc·원 인수와 원 native Reflect.apply forwarding을 유지한다.
2. **실패 직후 snapshot을 먼저 남긴다.** 원 helper의 catch 다음 finally는 result/lease.dispose()를 수행한다. 그 이전에 제품 호출 종료 시점의 native 수·surface 상태·callback budget을 기록한다. harness의 최종 정리가 제품 정리 누락을 가리지 않도록 precleanup과 postcleanup을 분리한다. 현재 Sol 단계의 필수 seam이다.
3. **임시 예약 ledger는 후속 병합 단계에 추가한다.** page-support.ts의 reserve/unreserve 성공 직후 기존 scalar만 관측하고 grouped64·chunk 예약을 구별한다. 추가 Tile getter·선행 guard·native·visit 호출을 만들지 않는다. 필요한 tag는 이미 계산된 실행 지점으로 연결하며 T0/T1 이전에 tiles.length/다음 Tile 필드를 읽지 않는다. canvas width/height setter는 원 descriptor로 그대로 forwarding하면서 zero-dimension cleanup의 반환을 기록한다.
4. **최초 오류와 회복을 별도로 기록한다.** outer catch에서 LIMIT sentinel 동일성과 최초 오류를 기록한다. observer 오류가 제품 오류를 대체하면 안 된다. no-fault hook on/off의 출력·callback/native 순서 중립성을 먼저 확인한다. intentional fault 뒤 생산 native와 허용된 cleanup native를 구분한다.

관련 제품 근거는 `lib/trace/record-extract/page-support.ts`의 observePageSupport/observeSupport, visit/visit.read/close, reserve/unreserve/free, read, recordLeaf, 일반 leaf try/finally, core catch 및 activeSupportObservations 삭제 finally다. 현재 일반 P1에는 P11 witness의 finish()/stats()/dispose() lifecycle이 없다.

따라서 **실패 후 finish() 재호출 거부**와 **P11 retainedBytes=0** 단언을 복사하지 않는다. 일반 실패 경로의 내부 resident 전체가 0이라고 요구하는 대신 임시64B·chunk 예약 해제와 실제 scratch canvas 정리를 관측한다. 현재 frozen 단계에서는 존재하지 않는 grouped64 예약을 관측했다고 보고하지 않는다.

회복은 같은 realm에서 injector를 끄고 descriptor를 복구한 뒤, 유효한 입력으로 새 observePageSupport()가 성공하는지 확인한다. dispose로 무효화한 lease는 새 capture로 교체한다. 상태를 보존해야 하는 callback throw 전제에서는 유효한 동일 입력 재관측을 통해 activeSupportObservations의 finally 정리까지 확인할 수 있다. 새 페이지에서의 성공만으로 같은 realm 회복을 대체하지 않는다.

## 완료 기준과 남는 gate

각 실패 시험은 실제 주소 도달 1회, 정확한 최초 오류와 callback/native prefix, 결과 미발급, 관측된 정리, 후속 정상 관측 회복을 확인해야 한다. 예외 문자열만 일치하거나 새 페이지 양성만 통과한 결과로 완료하지 않는다. 실패 trace를 성공 전용 buildP1VisitManifest()에 다시 넣어 완성하지 않는다.

현재 단계의 완료는 frozen 원본 visit/read ordinary/LIMIT throw 전제, prefix, precleanup, 같은 realm 회복에 한정한다. 미래 T-stage·병합 header·64B·conditional T3 실패 검증, revoke/reentry/descriptor/native fault, 실제 메모리 경계, 제품 구현은 별도 gate다. 제품 미구현 RED와 전제 부재를 구분한다.

이 문서 작성은 공개 추적 소스의 읽기 전용 설계를 보존한 것이다. 브라우저 실행·실자료 접근·외부 모델 호출은 수행하지 않았고, 기존 frozen/manifest/제품 파일은 수정하지 않았다. 전체 P8 통과·실자료 정상화·공식 최종 검토·CI·배포를 주장하지 않는다.

## frozen 원본 전제 실행 결과

총괄의 로컬 Chromium6/6과 Astra 정적 검토를 완료했다. 최초 DTO 비교 오류2곳을 수정했고 제품 코드는 바꾸지 않았다. 위6군 전체나 미래 T-stage 검증이 아닌 원본 callback throw 전제에 한정한다. [실행 근거](P8_GENERAL_LEAF_NATIVE_FAULT_VALIDATION_20261101.json).
