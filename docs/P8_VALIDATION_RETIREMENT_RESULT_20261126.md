# P8 검증 전용 복사본 수명 후보 · 2026-11-26

## 변경과 범위

첫 글자 이전 복사본만 해제한 후보로는 실제1의 6쪽 예약 거부가 남았다. 공개 코드에서 마지막 검증 뒤 사용하지 않는 `clipped`·`fullyClearedPixels` 두 소유 복사본을 확인하고, 선 테스트 `7951d9c` 뒤 구현 `9895788`에 별도 기본 off 옵션 `retireValidationOnly`를 추가했다.

기존 prefix는 네 목록, 첫 text와 이후 paint는 두 목록만 한 번씩 해제한다. 모든 subset·safe·strict-slot·인접성 검사를 마친 뒤 실행하며 원본과 borrowed 비용은 유지한다. support·opaque의 후속 가림 판정, 기존 처리 방식 선택·방문 수·오류 검사·상한과 제품 기본값을 유지한다. 논리 예약 회수이며 실제 RSS나 GC 시점의 증명이 아니다.

## 검증 결과

- Sol의 독립 가상 선 테스트 27개를 총괄이 구현 전 3 PASS·24 RED로 확인·커밋하고 구현 후 27/27을 통과했다. Astra 지적에 따라 음수 virtual available 사례 1개를 구현 후 추가해 현재 28/28이다. 추가 사례를 선 테스트로 소급하지 않는다.
- 관련 순수 회귀 175/175와 해시만 연결한 관측 코드 검사 1/1, 합계176개 통과. skip/TODO0이다.
- 실패 전에 잔량을 차감하는 의도적 변형은 실패 직후 잔량3286과 기대3670의 차이로 검출됐다. assertion은 바꾸지 않았다.
- 공개3쪽 브라우저 off/on/off는 원본 전체RGBA·성적4/출결2/활동7·수명/정리 동일성을 통과했다. on에서 전체660회·부분1058회, 회수 회계1,334,352B다.
- 공개 겹침 글자 브라우저 대조군도 통과했다. 전체364회·부분523회, 회수643,976B이며 매 청구·해제·마지막 잔량과 역사적 peak를 독립 길이 회계로 대조해 불일치0이다.
- 브라우저 두 검사는 총괄이 샌드박스 밖 로컬·localhost 외 통신 차단·순차 실행했다. 계측된 가상 사례이고 below-cap native 변형은 이번에 재실행하지 않았다.
- 타입 진단은 기존21/후보21, 파일·코드·메시지 기준 추가/제거0, planner 진단0이다. 전체 타입 검사 PASS가 아니다. 대상 lint·diff 검사 통과.
- Astra는 코드·테스트의 읽기 전용 검토에서 차단결함을 찾지 못했다. 공식 Opus5.5 설계 PASS_DESIGN·차단0, 최종 정적 PASS_SCOPED·차단0이다. 독립 검토자가 실행을 재현한 것으로 표시하지 않는다.

## 재현 명령

Node24.19.0·pnpm11.25.0. 가상 native 하네스와 로그는 Git 제외 `work/`에 보존한다.

```sh
fnm exec --using=.node-version node --test tests/trace-planner-compact-*.test.mjs tests/trace-planner-prefix-retirement.test.mjs tests/trace-planner-validation-retirement.test.mjs tests/trace-owned-source-memory-observer.test.mjs
fnm exec --using=.node-version node --test work/planner-validation-observer-20261126.test.mjs
fnm exec --using=.node-version node work/planner-validation-typecheck-20261126.mjs
/usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network-outbound)(allow network-outbound (remote ip "localhost:*"))' fnm exec --using=.node-version node --test --test-concurrency=1 work/planner-validation-native-20261126.test.mjs
/usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network-outbound)(allow network-outbound (remote ip "localhost:*"))' fnm exec --using=.node-version node --test --test-concurrency=1 --test-name-pattern='stage budget: genuine control observes allocations, release and unchanged native frames' work/planner-validation-stage-20261126.test.mjs
```

## 실제 자료와 남은 검사

이 새 후보도 최종 검토를 통과한 동일 코드로 실제1을 읽었으나 약95.6초 후 **6쪽 PDF_RASTER_LIMIT로 거부**됐다. 앞5쪽·11개 관측 프레임은 prefix 후보와 완전히 같았다. 실패 전 예약17,921,818B/상한17,921,857B에서256B 요청이 거부됐고, 단일 요청 부족217B는 전체 완료 필요량이 아니다. 원본·제품 불변, 외부/쓰기/페이지 오류0·정리 성공이다. 정확한 할당 호출 위치와 전체 남은 예약량은 미관측이다. 성적·출결·세특 정상 필드가 반환되지 않아 필드 대조와 정상25 확대를 하지 않았다. 정상 반환하면 기존 로컬 독립 추출 기준과 필드를 대조하고 정상 reader25건으로 확대한다. 기존 kordoc25건 대조·사용자 시각 확인·메모리 저장/재조회와 구분하며 영구 저장·운영 성공으로 표현하지 않는다.

**원격 CI·push·병합·배포·운영 자료 변경은 보류**한다. 전체 P8 회귀·빌드·출시 검증은 이번 범위의 성공에 포함하지 않는다.

[선 테스트](P8_VALIDATION_RETIREMENT_PRETEST_RED_20261126.json) · [설계 검토와 전제 보정](P8_VALIDATION_RETIREMENT_OPUS_DESIGN_20261126.json) · [로컬 검증](P8_VALIDATION_RETIREMENT_LOCAL_VALIDATION_20261126.json)

## 검토 후 처리와 해석 한계

공식 검토의 제안 중 원본이 모든 cap에서 성공할 것이라는 전제는 가상 실행으로 정정했다. 원본은10085/10086/11308에서 메모리 거부,11307에서만10384B/1187visits로 성공한다. 직접 동등성은 성공cap에서 확인하고 나머지는 충분한cap의 원본 의미 결과와 비교하도록 테스트를 보강했다. 완료paint 개수의 일치, whole/partial 양쪽의 전역 변조 검사도 보강해 관련175개가 다시 통과했다. 제품/후보 코드는 그대로이고, 보강한 테스트의 새 바이트는 공식 검토 입력에 포함되지 않았다.

stage의 ONE_RELEASE_PER_PAINT라는 기존 label은 native hook 전후 짝의 개수를 확인할 뿐 입력paint 수 자체의 증명이 아니다. paint당 한 번 해제는 별도의 입력 길이 기반 pure ledger에서 검사한다. post-loop AST 검사도 property access 범위이며 요소 접근/구조 분해 전체를 탐지하는 범용검사가 아니다. 동결 원본과 고정 변환 범위에서 해석한다.

[공식 최종 검토와 총괄 정정](P8_VALIDATION_RETIREMENT_OPUS_FINAL_20261126.json)

[실제1 숫자 결과](P8_VALIDATION_RETIREMENT_ACTUAL1_LOCAL_20261126.json)
