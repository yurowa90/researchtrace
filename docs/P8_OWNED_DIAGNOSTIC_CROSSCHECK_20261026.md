# Owned reserve 진단 독립 교차검토

판정: **현재 고정본에서 공개 browser paired 시험 진행을 차단할 확정 결함은 찾지 못했다.** 총괄의 공개 Node 결과 확인 후 별도 개발 serve에서 정상/거부 합성 browser paired 시험으로 진행할 수 있다. 이것은 실제 PDF 성공, owned 최적화 효과, 전체 P8 또는 25건 원문 대조 완료 판정이 아니다.

검토 완료 시 총괄 추가 보고: 같은 b6 고정본 Node 41/41 PASS, 원본 sentinel 25건 중 20 PASS/5 신규 관측 계약 RED. 샌드박스 밖 로컬 Chromium의 실제 Vite/namespace import에서 baseline·diagnostic 각각 normal/natural cap164 paired PASS; stats/lease/byte trace 동일, 정상 slot 6개 -1, 거부 `[164,149,16,1,1,2]`, 거부 현재 pixel/tail byte 읽기 0. 첫 harness의 dispose 뒤 getter 읽기 오류는 dispose 전 JSON copy로 고쳐 재실행했으며 제품 변경은 없었다고 보고받았다. 이는 총괄 실행 결과이고 이 담당의 직접 브라우저 관측은 아니다. 이 추가 결과와 정적 검토 사이에 남은 확정 차단 문제는 없다. 승인된 실제 1PDF의 숫자 진단에 대한 기술적 차단을 새로 제기하지 않으며, 실제 자료 접근·실행은 총괄의 기존 승인 범위에서만 판단한다.

## 확인한 고정본과 검토 범위

- 저장소 `[isolated owned-stage worktree]`, branch `codex/p8-sparse-owned-workspace`, HEAD `7dfffa7ff2b18bab66a477b7a38cb11087e163ba`; 확인 시 `git status --short` 출력 없음.
- `/tmp/trace-p8-owned-diagnostic-impl/owned-diagnostic.mjs`: SHA256 `b6e790bbd7935c9d69ce99a9c4e571f1c131ffb56121b7c18aee5400ae32ab13`.
- 제품 `lib/trace/record-extract/sparse-pixel-provenance.ts`: SHA256 `8bd1d18a90164b0dd869bac1e4ae911a438d036e2fb6c956fd8fc899af60ef99`.
- `/tmp/trace-p8-profile-plugin/local-completion-profile.mjs`: SHA256 `702e3550f1209af66860fa5c90e290ca8b5c6807442f1af46a870b87690d288c`.
- 계획서 및 `/tmp/trace-p8-owned-diagnostic-pretests/{helpers,behavior.test,contracts.test}.mjs`를 구현과 대조했다. 아래 제품 행 번호는 위 저장소의 해당 TS, 플러그인 행 번호는 위 MJS 기준이다. 이번 담당은 읽기·해시 확인과 본 문서 작성만 수행했다. 41 PASS 및 원본 sentinel 20 PASS/5 RED는 다른 담당의 전달 결과이며 직접 재실행하지 않았다.

## 차단 여부를 결정한 근거

1. **원 guard·throw·회계 보존.** 플러그인 :49–59가 `push`의 owned reserve와 저장점을 고르고 :65–68만 관측을 삽입한다. 원 `reserve`(:210–214), 실제 `reserve(16)`(:352), read charge(:340), byte 읽기(:367–369), 후속 validation·commit·catch/finally(:378–520)는 그대로다. 추가 비교는 복사·검증된 private `limits`(:175–176)와 resident의 숫자 연산이며 원 reserve까지 새 caller callout이 없다. 관측용 catch/new Error/throw/회계 charge를 추가하지 않는다. `contracts.test.mjs:25`의 call/new/throw 비교와 :81의 독립 AST 제거 후 전체 바이트 복원은 적절한 구조 oracle이다.

2. **오류 identity는 원래의 의미로 보존한다.** 원 push는 reserve에서 만든 LIMIT Error를 `failed()`(:239–245)에서 새 Error로 감싸므로, 최초 guard Error가 public throw와 동일하다고 주장하면 안 된다. `behavior.test.mjs:14`는 두 번 생성·두 번째 객체 반환 전제를 검사하고 helpers의 fingerprint는 반환 객체의 생성 순번을 비교한다. `contracts.test.mjs:67`의 동일 sentinel 검사는 격리된 reserve 자체에만 해당한다. finish의 retain failure identity와 release 경로는 `behavior.test.mjs:129`의 공개 API paired 사례로 별도 확인하도록 되어 있다. 이 검증 구분을 유지하면 차단 문제 없음.

3. **완료 prefix만 기록.** push 진입 guard 뒤 새 private counter 3개를 초기화(:64); UMap set 이후 equality를 계산하고 padding 삽입 뒤 증가(:67–68)한다. reserve 앞 snapshot(:65)은 현재 pixel byte를 읽지 않는다. `cap/used/16/unchanged/changed/padding` 6개만 ESM numeric binding으로 공개(:11–16); 최초 cap 기록 후 모듈 내 불변이다. 현재 거부 pixel, 뒤쪽 tail, 다른 push의 count는 포함하지 않는다. `behavior.test.mjs:45,56,61,65,120`은 각각 수동 prefix, zero prefix, 후속 padding validation 미완료, push 간 초기화, module first-only를 다룬다. 기록된 padding/U는 삽입 완료일 뿐 최종 승인된 paint가 아니다.

4. **poison·cleanup에 새 개입 없음.** snapshot은 `state === "open"`을 요구한다. nested push/finish/dispose 이후 counter가 private하게 더 증가할 수 있어도 새 resource 기록은 하지 않으며 원 :518의 state 우선 오류 및 :520의 flag cleanup은 유지한다. `behavior.test.mjs:104`는 세 reentry action, :26은 iterator·정상 revoke, :129는 finish 성공/불일치/dispose/retain-throw를 paired 비교한다. 기존 N1의 poison 이후 loop 지속 및 padding migration transient resident 음수 가능성은 이 진단으로 해결되지 않는다. 따라서 이번 검토를 N1 해소나 poisoned 실행의 cap 엄수 완료로 확대하면 안 된다.

5. **고정 원문·변환 경계.** 생성 시 source/profile pin(:23–28), 매 target transform의 disk/profile/input pin(:126–128)이 drift·이중 변환을 거부한다. edit의 exact inverse(:75–84)와 독립 test(:81)는 원 조건·throw·cleanup의 뜻만 비교하는 것보다 강한 근거다. 생성기 내부 inverse는 header를 제외한 body를 복원하므로, header의 정확한 6 exports 및 private 숫자 변경만 허용하는 독립 AST 검사도 함께 통과해야 한다. 원본 pin이 있어 느슨한 새 버전 anchor에 자동 적응하지 않는다. 다른 파일은 null 반환(:123–124).

6. **serve/receipt는 실행 증거의 일부다.** `apply:'serve'`, development/root 조건, profile-before-diagnostic 순서(:107–116), 동일 resolved config를 가진 server 확인(:118–120), `assertLoaded`(:136–138)는 개발 serve 연결용이다. 직접 transform은 receipt 배열에 들어가지만 serverConfigured=false라 assertLoaded를 만족하지 못한다. manifest `runtimeEvidence:false`와 :93은 의도에 맞다. 다만 JS hook/config 객체는 수동으로 흉내 낼 수 있고 profile 순서는 이름으로 확인한다. 따라서 이 검사는 실제 Vite·브라우저 실행의 인증 장치가 아니다. 총괄은 pinned profile factory를 실제 설치하고, 실제 서버 receipt와 브라우저 namespace import/read를 별도 확인해야 한다. 이 조건을 유지하는 현재 공개 paired 단계의 차단 결함은 아니다.

## 총괄 다음 검증과 남은 한계

- 실제 Vite의 새 cache/module instance에서 baseline/diagnostic 정상 합성 결과·stats·byte 순서·lease/revoke를 대조한다. 거부 합성은 `behavior.test.mjs:45`의 `[164,149,16,1,1,2]`처럼 원본 거부 지점·현재 pixel 읽기 0이라는 전제가 있는 사례를 사용한다. 정상은 6개 모두 -1, diagnostic 거부는 정확한 6개 숫자만 settle/cleanup 후 읽는다.
- served module이 예상 변환을 거친 것과 브라우저가 그 module instance를 사용한 것을 별도 연결한다. 기존 3모듈 진단 receipt나 직접 Node transform PASS로 sparse runtime load를 대체하지 않는다. source transformed SHA와 후속 Vite transpilation 후 served JS SHA는 서로 같은 종류의 해시가 아니므로 구분한다.
- 이번 테스트의 정상 lease/cleanup 일부 경로를 전체 reader/native descriptor 수명·모든 예외 cleanup의 실행 증거로 확대하지 않는다. 추가 counter의 시간 비용 때문에 wall-clock/timeout 동등성도 주장하지 않는다.
- 관측 성공 후에도 I>0은 **거부한 push의 이미 처리한 prefix**에만 해당한다. 전체 U의 unchanged 비율, 현재 거부 pixel의 값, 향후 메모리 개선량 또는 실제 PDF 수락 가능성은 미확인이다. code/test/plugin 수정이나 실제 자료 실행 승인을 이 문서로 추가하지 않는다.
