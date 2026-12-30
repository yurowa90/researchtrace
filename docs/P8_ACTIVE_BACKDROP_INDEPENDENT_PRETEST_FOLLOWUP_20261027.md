> Local checkout path redacted for publication; review was recorded while C1 was still running. Root completed C1 afterward in the separate classification record.

# P8 active-peak 선테스트 독립 재점검

상태: **읽기 전용 코드·기록 대조 완료. B1/C2–C8에 새 코드 차단 사유는 발견하지 못했다. C1 전체 재실행 gate는 미완료다.** 이 결과는 공식 Opus 대체/통과 또는 구현·병합 승인 아니다. 최종 Opus/CI 전 merge/deploy 금지를 유지한다.

## 범위와 기준

- checkout: isolated local worktree; branch `codex/p8-active-backdrop-peak`, HEAD `20e0bf36618588a2e2932218890a4556b70a65e7`.
- 제품 bridge SHA: `0f24739a7850c4b8ab473fbb4a73dccde4f8fb151cdd48e2468c539b95b52da9`; 직접 확인했다. 제품 수정 없음.
- 검토 요구: `docs/P8_ACTIVE_BACKDROP_OPUS_RED_REVIEW_20261027.md`의 B1 및 C2–C8에 한정했다. 새 구조·최적화 제안은 하지 않는다.
- 지정된 네 테스트/하네스 파일을 읽었다. C7/C8의 기록 여부를 확인하기 위해 관련 공개 `docs/P8_ACTIVE_BACKDROP_PRETEST_RESULTS_20261027.json`의 후속 결과/한계 항목과 provenance 스크립트의 머리말·기준 SHA만 추가 확인했다.
- 시험·Node 프로그램·브라우저·모델을 실행하지 않았다. 아래 실행 수치는 총괄 공개 기록에서 읽은 것으로, 독립 재실행 결과가 아니다. 비공개 자료/원문/`work`/`.env` 접근 없음. 저장소 파일 수정·commit 없음.

아래 줄 번호는 이번 읽기 시점의 파일을 기준으로 한다. 경로 약칭: **native**=`tests/browser/bridge-backdrop-active-peak.test.mjs`, **harness**=`tests/fixtures/record-extract/backdrop-browser-harness.mjs`, **contract**=`tests/trace-backdrop-lease-contract.test.mjs`, **oracle**=`tests/trace-backdrop-active-oracle.test.mjs`, **results**=`docs/P8_ACTIVE_BACKDROP_PRETEST_RESULTS_20261027.json`.

## 항목별 판정

| 항목 | 판정 | 현재 코드·기록 근거와 제한 |
| --- | --- | --- |
| **B1** | 코드 차단 해소. 실행은 총괄 premise 기록으로 한정 | native:43–94는 각 candidate에 정확히 한 `constructors-returned`가 있음을 확인하고 ready/obs/sup=true, supportRetained 안전정수≥0 및 ≤R, observationRetained=Q, 합≤A를 **assert**한다. B는 `pageBytesOf`로 얻는다. native:190–193은 parent/product 양쪽 모두 capability assertion 앞에 호출한다. harness:173–175의 support-return은 대조 전이며 B1 입력으로 쓰지 않는다. 실제 B1 입력은 :183–188의 pending 직전 이벤트로서 두 constructor/validation 후다. 총괄은 양버전 각각2후보 premise PASS를 전달했고 results:177 이후에 기록했다. 이 4개 관측을 모든 native 입력/물리 heap 안전성 증명으로 확대하지 않는다. |
| **C2** | 해소 | 두 번째 N4는 native:640의 **N7**로 변경됐고 :678의 로그도 N7이다. :638–639에서 N2 candidate0/short와 같은 경계이며 독립 numeric RED 증거가 아님을 명시한다. 향후 전체 manifest도 N7을 별도 새 capability로 중복 계수하지 않아야 한다. |
| **C3** | 해소 | harness:804–814는 단일 `p-charge-before.pageBytes`를 읽어 양의 안전정수 B를 검증하고 A=P−2B를 계산한다. 관측점은 원 `charge` 바로 앞(:103–106)이다. native:197의 2B premise도 이 B를 쓴다. viewport dims로 B를 재구성하지 않는다. native:234는 A=Q+R 대입식 자체를 live-helper 증명으로 부르지 않고 B1의 실제 retained assertion에 의존한다. |
| **C4** | 해소 | contract:251–252와 :438–439의 두 VM 함수 본문이 strict-mode다. :205–224의 P12는 close와 같은 owner block의 선언 목록 **및 실제 standalone VariableStatement**에 `let backdropActivePool = 0;`가 있는지 요구한다. :859–868이 CURRENT P12까지 검사한다. :199–204는 separate let, P 직후/A→reserve(P) 순서, terminal P0→A0 source 형태를 명시한다. P10(:216–220)·P11(:221) 및 inverse(:1167–1191)가 그 제한을 함께 검사한다. 위치 독립 inverse 하나로만 선언을 인정하던 틈은 막혔다. 현재 제품에는 A 선언이 없으므로 predicate/declaration failure는 구현 전 분류로 남는 것이 맞다. |
| **C5** | 해소 | harness:32는 실제 working-tree bridge의 SHA를 읽는다. overlay:279–282는 변환 입력 code의 SHA와 variant를 `loaded`에 넣는다. native:33–41은 모든 product 호출 결과를 `product:${WORKING_SHA}`와 비교한다. parent identity 검사는 :157–160에 별도로 남았다. 구현 전 working SHA와 parent SHA가 같을 수 있어 부적절한 SHA 불일치 조건을 강요하지 않는다. namespace 및 실제 bytes 결합이 요구다. |
| **C6** | 해소, oracle 범위 유지 | oracle:9–21은 현재 harness의 실제 classifyTail AST 본문을 정확히 하나 추출한다. 기존5개에 추가된 :119–179의 거부 mutation은 refund/read-native after deny, held≠0, ready=true, win=false, bytes≠A, missing/late cand-before, intervening reserve, earlier paintId를 포함한다. same-target(:89–94)와 earlier(:174–179)가 later paintId≤target을 나눠 검사한다. :181–185는 각 mutation을 거부하게 한다. :187–200의 stable-position case는 제목/주석에 **local row-copy model**임을 명시한다. 실제 harness leaseRows 바인딩을 직접 실행한 시험이라고 확대하지 않는다. |
| **C7** | 요구된 명시 한계로 수용; 추가 lifecycle PASS 아님 | native:302의 N2 exact 및 :419–429의 N3 exact는 tail을 classifyTail에 맡긴다. harness:904–915의 non-acquire 분기는 거부 단계만 기록하고 refund/strand를 별도로 검증하지 않는다. 이 제한은 숨겨지지 않았고 results:149–150에 exact는 local admission/constructor completion만, resource 실패 환급 lifecycle은 raw2044 기준 **T5 resource own-one-short 셀**의 별도 증거라고 명시했다. 따라서 N2/N3 exact를 lifecycle 통과로 집계하면 안 된다. T5 resource 셀의 이번 전체 재실행 결과는 C1에서 확인해야 한다. 이 재점검에서 T5 파일 전체/실행을 독립 재검증하지 않았다. |
| **C8** | provenance 분리로 수용 | `tests/fixtures/record-extract/active-peak-oracle-counterexamples.mjs`는 `.test.mjs`가 아니며, 머리말의 origin은 이전 native/harness SHA를 고정한 과거 반례다. results:136,151은 이를 historical provenance로만 취급하고 suite/current-source/native 증거에서 제외한다. 현재 실행되는 oracle는 별도 `.test.mjs`이며 현 harness AST를 읽는다. 향후 커밋도 이 용도 구분을 유지해야 하며 과거 스크립트 실행을 새 suite PASS에 더하면 안 된다. |

## 실행 근거와 아직 남은 gate

총괄 공개 기록에서 확인한 것은 다음 범위다.

- results:132–136: oracle **17 PASS / 0 FAIL / 0 SKIP**, actual classifier AST mutation과 local row-copy의 범위를 분리했다.
- results:138–146: Node **188 = 177 PASS + 9 numeric RED + 1 predicate-absent + 1 declaration contract RED**, unexpected failure0. predicate에는 새 P12가 포함된다.
- results:168–175: 서버 전체 **3707 = 3696 PASS + 11 expected failures**, `EXPECTED_RED_NOT_PASS`로 적혀 있다. 전체 GREEN으로 읽지 않는다.
- 총괄 전달 및 results:177 이후: B1 양버전 각2후보의 retained premise PASS. **새 활성 pool 제품의 동등성 또는 native 전체 suite PASS가 아니다.** 현재 제품은 부모0f다.

**C1은 아직 열려 있다.** 읽은 results:161–166은 full native 두 suite를 `RUNNING`, counts `pending`, commitGate `not cleared`로 명시한다. 따라서 기존61/19/42를 최신 결과로 재사용하면 안 된다. 이번 읽기에서는 총괄 session33363을 직접 관측하거나 기다리지 않았다.

남은 필수 확인은 범위를 늘리는 새 시험이 아니라 이미 요청된 다음 절차다.

1. N5 수정·N7 재명명·B1 assertion·현재 frozen 파일로 두 browser suite 전체가 끝나야 한다. 현재 파일 SHA와 실행 대상의 일치를 확인한다.
2. 각 test-id를 PASS / genuine numeric RED / aggregate / predicate-absent / declaration-absent / PREMISE / SETUP으로 분류한다. parent aggregate 실패를 독립 RED로 늘리지 않고 N7 중복 경계도 따로 표시한다.
3. N5/N6 및 bare/instrumented control, B1 premise는 해당 정상 범위에서 PASS인지 확인하고, C7이 의존하는 T5 resource 셀의 결과를 별도 표시한다. 예상 capability RED와 새 설정 실패를 섞지 않는다.
4. 이 재점검과 최종 분류를 공식 Opus의 GO_PRETEST_COMMIT 재검토에 제공한다. 이 문서만으로 선테스트 커밋/제품 구현 GO를 선언하지 않는다. 최종 Opus/CI 전 병합 금지는 그대로다.

## 읽은 입력의 동결 SHA

| 파일 | SHA256 |
| --- | --- |
| Opus RED review | `8f314c61a380095b817035a5c5aefc7018ccecd01e08a3c7753907bb616488fa` |
| native | `6db220e49c66b54ecd97a3b266d926ba3841534b922e1d164fd404ad964a1761` |
| harness | `52f02c195eba2a452742b6d2250b951057a9a5d80c92bd7df0262664c55020e7` |
| contract | `cf0452ad7b4dc8ad9caca40bd53bd5ff6fdffd801286785e302185d965f7f187` |
| oracle | `2ef981ee704f79208ecb6b4deaacf46886fba773bbe189dbf972bacb21a3c5b8` |

products/tests/docs의 기존 수정과 untracked 파일은 총괄 작업으로 보존했다. 이 담당자의 유일한 쓰기 결과는 본 `/tmp` 문서다.
