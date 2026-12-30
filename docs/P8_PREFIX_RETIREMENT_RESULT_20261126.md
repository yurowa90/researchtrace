# P8 로컬 후보의 앞부분 픽셀 복사본 수명 보완 · 2026-11-26

## 결과와 적용 범위

선 테스트 `e97e049` 뒤 구현 `ceb6257`에서 첫 글자 이전의 비문자 픽셀 복사본을 검증 완료 후 해제하는 로컬 후보를 만들었다. `enabled`, `preserveSelection`, `retirePrefix`를 모두 명시한 경우에만 적용된다. 제품 원본과 운영 기본값은 변경하지 않았다.

원본 및 빌려 쓰는 목록은 유지한다. 새로 만든 네 목록의 참조만 제거하고 실제 보유 예약에서 회수량 R을 뺀다. 기존 절감량 D와 R을 처리 방식 선택에서 다시 차감해 원본이 성공한 입력의 dense/band 선택·행 수·방문 수를 유지한다. peak는 과거 최고 예약이며 해제 후 잔량으로 바꾸지 않는다. 메모리 상한과 원문·가림·오류 검사를 낮추지 않았다.

첫 text-fill 또는 text-stroke는 빈 목록·unsafe·mode 비0여도 해제 구간을 닫는다. 회수량 검증 전에 참조나 회계를 변경하지 않으며 이후 아홉 읽기 지점은 null을 기존 오류로 거부한다. 해제는 검증 루프의 마지막 문장이어야 한다. 지역 변수의 `LivePaint` 타입만 믿고 그 뒤 픽셀 읽기를 추가하면 안 된다.

## 담당과 실제 검증

Sol은 공개 가상 선 테스트를, Astra는 설계·테스트·구현과 상태 문서의 독립 정적 검토를 담당했다. 총괄은 RED 확인·커밋·구현·로컬 검사·브라우저 실행·결과 통합을 수행했다. 공식 Claude Opus 5.5는 구독 인증으로 공개 코드와 가상 테스트만 검토했다. 설계 `PASS_DESIGN`, 최종 `PASS_SCOPED`, 차단 결함 0이다. Opus와 Astra가 테스트를 직접 재실행한 것은 아니다.

| 검사 | 결과와 범위 |
|---|---|
| 선 테스트 | 구현 전 3 통과·26 실패 → 구현 후 29/29 통과. import/setup 실패 없음 |
| 관련 순수 회귀 | 147/147, skip/TODO 0 |
| 관측 코드 해시 연결 | 별도 1/1. 로직 변경 없이 승인 후보의 고정 해시만 연결 |
| 원자성 반례 | 회계를 먼저 차감하는 의도적 변형이 실제 잔량 불일치로 실패함 |
| 공개 3쪽 reader | off/on/off 1/1. 전체 원본 RGBA·성적/출결/활동·수명/정리 동일. on 해제 660회·1,016,872B |
| 겹침 글자 native 대조군 | 1/1. 해제 364회·487,996B, 매 청구·해제·마지막 잔량·과거 최고값 대조 일치 |
| 타입 진단 | 기존/후보 각각 21개. 파일·코드·메시지 기준 추가/제거 0, planner 진단 0. 전체 타입 검사 PASS 아님 |
| 대상 lint·diff | 통과 |

순수 검사는 합계 148개다. 브라우저 두 검사는 총괄이 샌드박스 밖 로컬에서 localhost 외 통신을 차단하고 순차 실행했다. 계측된 가상 사례이며 해제 회계는 RSS 절감량이 아니다. below-cap native 변형과 전체 P8 회귀는 이번에 재실행하지 않았다.

초기 native 대조군은 기존의 누적 할당량=peak 가정으로 실패했다. 모든 청구량에서 각 목록 길이로 독립 계산한 해제량을 뺀 값이 잔량과 맞는지, 과거 최고값이 반환 peak와 맞는지 검사하도록 보완했다. 두 번째 실행의 보고 변수 오류도 수정하고 최종 통과를 확인했다. 이전 실패 로그는 로컬에 보존했다.

관측 코드 자체에는 해제 직후 hook이 없다. 즉시 회계 확인은 별도 native hook에서 수행했다. 공식 Opus에는 그 host ledger와 assertion 발췌를 제공했으나 hook 삽입 위치 전체를 제공하지 않았으므로 해당 hook까지 독립 검토했다고 주장하지 않는다. 일반 Array.length는 writable이며 안전 근거는 복사본의 내부 소유다. compact에 남기는 32B는 임시 descriptor의 보수적 회계다.

## 재현 명령과 실행 경계

Node 24.19.0과 pnpm 11.25.0을 사용했다. `work/`의 가상 브라우저 하네스와 로그는 Git 제외다.

```sh
fnm exec --using=.node-version node --test tests/trace-planner-compact-*.test.mjs tests/trace-planner-prefix-retirement.test.mjs tests/trace-owned-source-memory-observer.test.mjs
fnm exec --using=.node-version node --test work/planner-prefix-observer-20261126.test.mjs
/usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network-outbound)(allow network-outbound (remote ip "localhost:*"))' fnm exec --using=.node-version node --test --test-concurrency=1 work/planner-prefix-native-20261126.test.mjs
/usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network-outbound)(allow network-outbound (remote ip "localhost:*"))' fnm exec --using=.node-version node --test --test-concurrency=1 --test-name-pattern='stage budget: genuine control observes allocations, release and unchanged native frames' work/planner-prefix-stage-20261126.test.mjs
```

## 실제 자료 확인과 남은 순서

실제 1건을 약95.3초에 재확인했으나 **6쪽에서 PDF_RASTER_LIMIT로 거부**됐다. 앞5쪽·11개 관측 프레임은 이전 기록과 완전히 같았다. 실패 전 예약17,921,774B, 상한17,921,857B에서128B 요청이 거부됐다. 이번 한 번의 요청은45B 부족하지만 전체 완료에 필요한 추가량은 알 수 없으며, 이를 근거로 상한을 조정하지 않는다. 정확한128B 할당 위치도 아직 계측하지 않았다. 원본·제품 불변, 외부/쓰기/페이지 오류0, 정리·canvas 해제·context 복구를 확인했다. 성적·출결·세특 필드 대조와 정상25 확대는 시작하지 않았다. 이전 실행에서 사용한 공개 임시 helper 3개를 기존 전체 읽기 기록과 남은 원본 복사본에서 복구했다. 12개 공개 모듈의 변환 위치와 문법을 확인했고 기존 승인 후보의 방문·시간 한도를 유지했다. 이 복구는 서명된 배포물 검증이 아니며 로컬 검사 도구 복원이다.

후보가 정상 반환하면 기존 로컬 독립 추출 기준과 성적·출결·세특을 비교한 뒤 정상 reader 25건으로 확대한다. 기존 kordoc 25건 대조와 로컬 검수 화면의 메모리 저장/재조회는 별개다. S001 전체 차이 없음이라는 사용자 확인과 앱의 1쪽 확인 기록도 구분한다. 실제 정상1·정상25, 영구 저장, 전체 P8 회귀와 출시 검증을 완료로 기록하지 않는다.

**원격 CI·push·병합·배포·운영 자료 변경은 하지 않았다.** 공식 PASS_SCOPED는 이 후보의 정적 검토 통과이며 제품 출시 승인이 아니다.

[로컬 검증](P8_PREFIX_RETIREMENT_LOCAL_VALIDATION_20261126.json) · [선 테스트 RED](P8_PREFIX_RETIREMENT_PRETEST_RED_20261126.json) · [공식 설계 검토](P8_PREFIX_RETIREMENT_OPUS_DESIGN_20261126.json) · [공식 최종 검토](P8_PREFIX_RETIREMENT_OPUS_FINAL_20261126.json)

[이번 실제1 숫자 결과](P8_PREFIX_RETIREMENT_ACTUAL1_LOCAL_20261126.json)
