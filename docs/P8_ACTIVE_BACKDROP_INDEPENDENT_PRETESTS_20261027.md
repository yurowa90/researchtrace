# 활성 backdrop A 예약: 독립 선테스트 전략

FROZEN. 공개 source 정적 교차검토만 수행했으며 blind 감사가 아니다. 제품·시험 수정, Node/browser 실행, 실제 자료 접근 없음.

대상 tree: ~/orca/workspaces/researchtrace/trace-p8-active-backdrop-peak. branch/HEAD는 총괄 전달값 codex/p8-active-backdrop-peak / 88bbb91이며 git 명령은 실행하지 않았다. 직접 읽은 bridge SHA는 0f24739a7850c4b8ab473fbb4a73dccde4f8fb151cdd48e2468c539b95b52da9, page-support SHA는 6d6ff3a2ce265e6670afc1cdd1866e89ca84371f587be100848cdbae4e1566c1이다.

## 판단과 추가로 고정할 조건

**A=max(S,R+Q)=P−2B를 반박하는 확정 수명 반례는 발견하지 못했다. 선테스트 준비 가능, 구현/실제 개선 판정은 보류.** 기본 증명은 공개 설계 docs/P8_ACTIVE_BACKDROP_INDEPENDENT_DESIGN_20261027.md와 일치한다. 독립 확인한 핵심은 다음이다.

- bridge :1713–1721의 R은 candidate들의 4096+8Σ(네 배열 길이) 최댓값이다. support :921의 receipt 192와 :1087–1091의 8바이트 store를 연결하면, bridge :988–1004 원 대조를 **통과한 뒤에만** retained=192+8Σ≤R이다. 대조 전에는 S 전체로 덮어야 한다.
- support reference read/free :1046–1048 / :1148–1154는 정상 반환 전에 끝난다. constructor 미완료 cleanup은 이 증명의 예외이며 A를 strand해야 한다.
- ABO finish :2282–2306은 새 after와 세 배열을 만든다. Q는 constructor뿐 아니라 finish/visit/close까지 유지한다. bridge :1053/:1063/:1079/:1098/:1120의 tile/D/marker 비용은 A 밖의 원 예약으로 유지한다.
- B>0이면 Q−2B=17B+4096>0이므로 A≥S이다. P=0/no-candidate에 무조건 A=P−2B를 적용해 음수 lease를 사용하지 않는다. 기존 검증된 P/B 산술로 충분하며 새로운 stats/getter/Math.max 호출을 추가해야 한다는 전제는 없다.
- OLD0f 대비 setup/idle resident 차이는 0, active만 2B, 정상 close 뒤 다시 0이다. setup P가 peak를 이미 정할 수 있으므로 최종 peak의 **엄격 감소**를 요구하면 거짓 RED다.

## 기존 89/36 계약의 명시적 진화

현재 Node 파일 SHA 100ca84cd1012a0a2f23a2f3737e1cdae615651817ee6935c41ca4d89f3a502a, native 파일 SHA bad3a693a9cca196b6d73001914f540863ec312ec6afdf69035d961229d5c40a를 읽었다. 실행 개수/성공은 총괄 기록이며 여기서 재실행하지 않았다.

tests/trace-backdrop-lease-contract.test.mjs :188–244의 P=80/B=4/S=100/maxPeak=400은 수명 double이다. 실제 B=4만으로 Q=4172이므로 **A72는 generic ledger 전이값일 뿐 helper memory proof가 아니다.**

- 과거 2044→0f의 hard-P assertion/golden을 보존하고 frozen0f 대상으로 재현하는 명시적 경로를 둔다. module/overlay 선택은 hash pin과 무fallback 원칙을 유지한다.
- 새 suite의 OLD는 frozen0f다. P7은 acquire/held=P→A, P9는 window 안 P−held 보정으로 바뀐다는 계약을 먼저 고정한다.
- P1–P6/P8의 guard/ready/detach/try-finally 및 오류·source·read·visit·receipt assertion은 유지한다. 금액 P만으로 lease 이벤트를 식별하지 말고 candidate/site/phase로 식별한다.
- 새 A scalar가 setup에서 초기화되면 source-body 하네스도 **실제 setup 문장을 추출 실행**해야 한다. 기존 P/S 수동 대입 때문에 A가 0인 실패는 SETUP_ERROR이지 capability RED가 아니다.
- close-only sentinel matrix의 P80 모델은 독립적으로 보존할 수 있다. 새 유효 S/Q 경계 시험과 섞지 않는다.

## 최소 Node/source-body 8묶음

미래 구현의 AST 원 setup/entry/acquire/close/terminal/selector/reserve를 사용한다. double은 native 권한/해제 증거가 아니다.

| 묶음 | 필수 premise·oracle |
| --- | --- |
| 1. 유효 산식/setup | 수동 literal B4/R4096 → S4104/Q4172/P8276/A8268. B/R 다른 조합 및 candidate0. OLD/NEW setup P 예약·6B×후보수 read charge·planner/sparse 선택 동일. A≥S, A≥R+Q, P−A=2B. |
| 2. 실제 guard 경계 | 정상 setup 이후 idle r1000. cap9268: OLD P 거부/NEW A exact 수락. cap9267: 둘 다 거부. cap9276: 둘 다 수락. 거부 시 producer1/helper0/성공 lease0/refund0. OLD 전제를 각각 먼저 실행. |
| 3. 수명 전이 | C→N→C, C→C, P0. acquire 직전 Δ0, 이후 Δ2B, release 이벤트 직전 Δ2B, 이후 Δ0. held=0 detach와 반환 완료를 구분. groupPool→close→window 종료 순서 보존. peak≤OLD. |
| 4. support 대조 | 네 배열 각각 length mismatch와 같은 길이 value mismatch, clipLoss/boundary mismatch. S 내이지만 R보다 큰 returned-support 모델 포함. reject가 ABO보다 먼저, ready=false, A strand, retry credit0. 통과한 row만 retained≤R 증명. |
| 5. cleanup matrix | support before/partial/undefined, validation, ABO before/partial, ready 후 obs/sup dispose before/after/undefined, primary sentinel. OLD/NEW 호출 순서·해당 scope의 sentinel/undefined override 동일. 실패는 각각 P/A strand. 잘못된 P refund mutation은 2B 가짜 credit으로 검출. |
| 6. shadow/live 분리 | 실제 paired resident로 두 selector의 idle/active/종료 값 동일. active NEW는 2B shadow. 반복 selector는 pure. reserve/retain은 live resident exact 경계 사용. strand는 실제 A debt 유지+선택용 P 과대계상; 실패 prefix의 selector 동등성은 요구하지 않음. |
| 7. 불변 source pin | S/Q/read/visit 인수, 네 배열 대조, 단일 ready=true, source/receipt binding, 원 read 순서 및 try/finally 보존. page-support SHA 유지. Q 축소·support 조기 dispose·setup P→A mutation을 거부. |
| 8. tail/큰 경계 | 원 setup admission을 만족하는 큰 B/R와 P0 검사. invalid/NaN/overflow 모델을 public numeric API 계약으로 확대하지 않음. cap=A exact 수락 후 공통 +8 tail 거부 모델: local admission과 결과 미발급/LIMIT을 동시에 확인. cap 복원0. |

## 최소 공개 native 4묶음 — 총괄 실행

1. **정상/계측 control:** 기존 여섯 fixture의 OLD0f/NEW, bare/instrumented 대조. A의 C→C, C의 C→N, B witness, P0 premise를 고정한다. source/native frame/read/visit/결과 동일·peak≤OLD·no-candidate exact를 확인한다. fillText만 기록하면 전체 geometry trace라고 부르지 않는다. 계측이 native 메서드·추가 draw/read로 증거를 바꾸지 않아야 한다.
2. **S→R+Q 전이:** support 정상 반환→네 배열 검증 완료→ABO 진입 순서, matched retained≤R, Q 및 local limits 동일, support live binding이 finish/visit까지 유지됨을 확인한다. scratch 해제·숫자 retained·receipt 접근은 별도 증거다. 관측을 위해 배열/canvas를 전역에 보관하여 수명을 늘리지 않는다. 새 getter 관측은 bare 대조를 통과해야 한다.
3. **acquire local capability:** 정상 OLD trace의 candidate acquire 직전 r/P로 A를 독립 계산하고 그 지점에서 cap=r+A 또는 r+A−1로 낮추기만 한다. OLD 원 reserve(P) 거부/helper0, NEW reserve(A) exact/one-short를 확인한다. target 뒤 tail의 실제 결과는 별도 기록한다. **계산상 tail 불가능 추정만으로 NEW 실패를 강제하지 않는다.** NEW 성공이면 전체 oracle, 실패면 최초 후속 guard/결과 비노출과 local admission만 보고한다. 부모 inactive T1은 새 active capability가 아니다.
4. **fault/finish 회귀:** 기존 T6 실제 partial-allocation+release-failure·undefined·abort·ready 후 disposer fault를 A debt로 유지한다. fault 도달/잔존 scratch/ready/late refund0 premise를 분리하고 하네스 cleanup은 관측 후 수행한다. native-backdrop-observation-pretests :526–538의 D/U/clip oracle, :628의 exact B/C visit를 보존한다. Q exact/Q−1의 원 preflight와 finish retained=2B+4096+16Σarrays≤Q를 확인한다. 세 배열이 mutually-exclusive라고 가정하지 않는다. 작은 clip fixture의 낮은 관측 peak를 Q 추가 축소 근거로 쓰지 않는다.

## 판정 경계

Missing anchor·새 scalar 미초기화·fixture 실패는 RED가 아니다. predicate 부재, 수치 capability RED, guard GREEN, native premise 실패를 구분한다. 정상 cap full-page, 낮은 고정 cap의 target admission, 그 cap의 wholefinish, 실제 자료 완료는 별도 주장이다. **현재 새 Node/native 실행 결과는 모두 미확인**이다. 조건부 정적 설계 외 전체 P8/실제 개선/CI 완료를 주장하지 않는다.
