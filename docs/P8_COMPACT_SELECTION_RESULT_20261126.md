# P8 로컬 후보의 처리 방식 선택 보존 · 2026-11-26

## 결과와 범위

기준 `d46b4ce`, 브랜치 `codex/p8-local-context-ui`에서 compact 픽셀 복사 후보의 메모리 절감 때문에 처리 방식이 달라져 기존 성공 입력이 거부되는 문제를 보완했다. 선 테스트 `dcc9e9b` 뒤 구현 `0fc22fd`를 기록했다. 새 `preserveSelection=true`를 명시한 로컬 후보만 적용되며 제품 원본, 기본값, 기존 compact 옵션의 출력은 그대로다.

입력 목록 검증을 모두 마친 후에만 복사본 절감량 D를 누적하고, 실제 메모리 예약과 별개로 원본과 같은 여유량을 사용해 dense/band와 행 수를 선택한다. cap 10,668~10,853의 186개 가상 경계에서 원본 성공·기존 compact 실패를 재현했고 새 후보가 원본과 같은 결과·방문 수·선택을 유지한다. 실제 예약·상한·원문 검사·오류 순서는 완화하지 않았다. 원본 실패 입력까지 오류가 같다고 보장하지 않는다.

## 담당과 검증

- Sol: 공개 코드 기반 독립 선 테스트 작성. 총괄이 두 fixture 전제를 독립 확인해 수정한 뒤 RED를 동결했다.
- Astra: D 회계·선택 계약 읽기 전용 검토, 다음 수명 축소 설계의 코드 근거 점검. 실제 자료와 브라우저에는 접근하지 않았다.
- 총괄: RED 실행·명시적 커밋·후보 구현·로컬 순수 및 브라우저 검사·타입 진단 대조·결과 통합.
- 공식 Claude Opus 5.5: 구독 인증, medium, 도구 비활성 새 세션에서 공개 코드·가상 사례만 선·최종 검토. 설계 PASS_DESIGN, 최종 PASS_SCOPED·차단 0. 검토 후 공식 사용량 화면은 주간 47%, 추가 크레딧 꺼짐이었다. 검토자는 테스트를 직접 실행하지 않았다.

| 검사 | 실제 결과와 한계 |
|---|---|
| 선 테스트 | 27개 중 18 통과·9 실패, import/setup 오류 없이 구현 전 요구 동작의 RED를 동결 |
| 구현 후 선 테스트 | 27/27 통과 |
| 관련 순수 회귀 | 118/118 통과, skip/TODO 0. 기존 compact 모드의 알려진 거부를 기록한 테스트도 유지 |
| 별도 동결 원본 oracle | 기존 200 seed의 assertion을 유지한 1개 테스트 통과. 합계 순수 검사 119개 |
| 새 200회 반복 | 서로 다른 입력은 30종이다. 위 별도 동결 200 seed와 구분 |
| 공개 3쪽 브라우저 | off/on/off 1/1 통과. 원본 RGBA·성적 4·출결 2·활동 7·수명/정리 동일 |
| 실제 native 글자 겹침 가상 대조군 | 1/1 통과. constrained/below-cap 사례는 이번에 재실행하지 않음 |
| 타입 진단 대조 | 기존 21개·후보 21개, 파일·코드·메시지 기준 추가/제거 0. 전체 타입 검사 통과가 아님 |
| 대상 lint·diff 검사 | 통과 |

브라우저 2개는 총괄이 샌드박스 밖 로컬에서 localhost 외 통신을 차단하고 순차 실행했다. 기존 관측 계측을 포함한 검사이며 무계측 증거는 아니다. 첫 stage 명령은 잘못된 이름 필터로 정상 검사를 선택하지 못해 해당 작업만 종료하고 제외했다. 정확한 이름으로 실행한 후속 검사만 위 1/1에 포함한다.

재현 명령은 `.node-version`의 Node 24.19.0과 pnpm 11.25.0을 사용한다. 현재 셸 Node 24.21.0 대신 `fnm exec --using=.node-version`으로 고정했다.

```sh
fnm exec --using=.node-version node --test tests/trace-planner-compact-*.test.mjs tests/trace-owned-source-memory-observer.test.mjs
fnm exec --using=.node-version node --test work/planner-selection-frozen-oracle-20261126.test.mjs
```

브라우저 명령은 아래 실행 경계에서 각각 실행했으며 `work/` 하네스·로그는 Git 제외다.

```sh
/usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network-outbound)(allow network-outbound (remote ip "localhost:*"))' fnm exec --using=.node-version node --test --test-concurrency=1 work/planner-selection-native-20261126.test.mjs
/usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network-outbound)(allow network-outbound (remote ip "localhost:*"))' fnm exec --using=.node-version node --test --test-concurrency=1 --test-name-pattern='stage budget: genuine control observes allocations, release and unchanged native frames' work/planner-selection-stage-20261126.test.mjs
```

## 실제 자료와 남은 순서

이번 보완은 branch 선택 이후의 거부 회귀를 해결한다. 마지막 실제 1건 검사(2026-11-04)는 그 이전인 6쪽 입력 예약에서 PDF_RASTER_LIMIT로 거부됐으므로, 같은 실패를 해결했다고 주장하거나 실제 자료를 재실행하지 않았다. 정상 reader의 1건 성공·25건 전체 추출은 아직 미완료다. 앞선 kordoc 25건 로컬 대조·검수 화면의 메모리 저장/재조회는 별개 성과이며 영구 저장·운영 반영이 아니다. S001 전체 차이 없음이라는 사용자 확인과 앱의 1쪽 기록도 별도로 유지한다.

후속 기본 비활성 수명 후보는 선 테스트 `e97e049`·구현 `ceb6257`에서 진행했다. 공식 Opus 설계·최종 검토와 별도 로컬 검증 결과는 [후속 결과](P8_PREFIX_RETIREMENT_RESULT_20261126.md)를 따른다. 이 문서의 선택 보존 검사와 구분하며, 실제 1건의 최신 상태도 후속 결과에서 확인한다.

**원격 CI·push·병합·배포·운영 자료 변경은 하지 않았다.** 전체 P8 회귀·빌드·영구 저장·출시 검증도 남아 있다.

[로컬 검증](P8_COMPACT_SELECTION_LOCAL_VALIDATION_20261126.json) · [선 테스트 RED](P8_COMPACT_SELECTION_PRETEST_RED_20261126.json) · [공식 설계 검토](P8_COMPACT_SELECTION_OPUS_DESIGN_20261126.json) · [공식 최종 검토](P8_COMPACT_SELECTION_OPUS_FINAL_20261126.json) · [이전 실제 1건](P8_PLANNER_COMPACT_ACTUAL1_LOCAL_20261104.json)
