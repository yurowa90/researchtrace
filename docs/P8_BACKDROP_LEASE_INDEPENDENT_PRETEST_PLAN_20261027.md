# Backdrop pool lease 독립 선테스트 전략

상태: **공개 코드의 정적 확인과 실행 계획만 작성. 테스트 코드·제품 수정 및 실행 없음.**

확인 worktree: `~/orca/workspaces/researchtrace/trace-p8-backdrop-pool-lease`, branch `codex/p8-backdrop-pool-lease`, 시작 HEAD `5a74f699850b194d26463abb474b0da58755cdcf`.

- bridge와 frozen `tests/fixtures/record-extract/two-pass-bridge-before-backdrop-lease.txt`: `2044b02a5a7bb043b65611a65dded78c6bc4f13c2411e36e16afcbee7fa6fbb5`.
- sparse: `7779dc9cca25d76f059940277f79aa915c2753d31390d10cb17aa8cd72be1025`.
- 입력 설계: `docs/P8_BACKDROP_POOL_INDEPENDENT_DESIGN_20261027.md`, 특히 §7.3, §7.6, §7.7.
- 실제 자료·자원 수치·공식 Opus 응답은 입력받지 않았다. 기존 공개 source/native/Canvas 계약을 유지하는 계획이며, 총괄이 브라우저를 직접 실행한다.

## 1. 고정할 계약과 두 검증 층

대상은 초기 `charge(candidateCount*pageBytes*6)` 및 `reserve(P)`를 유지한 채, **setup을 끝낸 뒤 run1의 비활성 기간에만 P를 반환**하는 변경이다. planner/sparsePool 선택과 source/native 입력은 그대로다. candidate의 실제 backdrop 지원 관측 전에 P를 다시 확보하고, observation과 support가 모두 성공적으로 dispose된 뒤에만 P를 반환한다. 두 witness 선택식에만 idle shadow를 사용한다. 실제 reserve/release, read/visit debt와 peak에는 shadow를 쓰지 않는다.

검증은 다음 두 층을 합산하지 않고 보고한다.

1. **실제 browser/public PDF 통합:** 고정 공개 PDF → pinned replay → 실제 Canvas native → 기존 bridge. 실제 candidate 선택, 정상 source/frame, 활성 lease, 정상 teardown 및 오류 때 결과 비노출을 증명한다.
2. **실제 source-body VM conformance:** frozen과 후보에서 AST로 추출한 `reserve/release/check/closeBackdrop`, witness 선택 callback 및 필요한 private 수명 조각을 VM에서 실행한다. private 숫자 회계·분기·정리 순서·중복 호출 계약을 검사한다. 테스트 소유 disposable/callback을 써도 실제 native helper의 메모리가 해제됐다는 증거가 되지 않는다.

VM에서 bridge 전체를 fake Canvas로 성공시키거나 helper를 `{fullRGBAEqual:true}` 같은 값으로 바꾸지 않는다. 새로운 제품 `observeLease()/getBudget()/reset()` API는 가정하지 않는다. 계측은 기존 Vite `transform` 패턴을 따르는 시험 전용 관측 adapter다.

## 2. 이미 존재하는 실행 기반

| 기존 공개 파일 | 재사용할 요소 | 사용하지 않을 가정 |
| --- | --- | --- |
| `tests/browser/two-pass-pixel-bridge.test.mjs` | `createServer({configFile:false, root, optimizeDeps:{noDiscovery:true}})`, `chromium`, localhost만 허용하는 route, PDF.js `6.3.289`, `createPinnedPageReplay`, `snapshotPdfOperators`, `collectPageStructure`, `createTwoPassPixelBridge(document)` | 테스트 파일명만으로 지금의 성공·candidate 존재를 인정하지 않음 |
| `tests/browser/bridge-sparse-lifetime-budget.test.mjs` | 단일 anchor와 reserve/release/read/native phase 관측, 실제 cap을 낮추는 fault, final verification→owned copy→pool release 관측 | sparse 수명 결과를 backdrop teardown 결과로 대체하지 않음 |
| `tests/browser/bridge-mode2-glyph-group-pretests.test.mjs` | 실제 mode2/source-slot/native 결합, `__PUBLIC_WITNESS_INPUT__`, `finishPeakAccounting.selectPeakLimit/retainBytes/releaseBytes`, 원 reserve/charge 관측, native alpha/read와 성공 lease 대응 | callback이나 receipt를 성공 결과로 바꾸지 않음 |
| `tests/browser/native-backdrop-observation-pretests.test.mjs` | `createPageSupportOwner`, `createPageCapture`, `captureFrom`, `observePageSupport`, `beginActualBackdropObservation`, 실제 scratch/native RGBA oracle | 직접 native helper 검사를 bridge candidate 선택 증거로 대체하지 않음 |
| `tests/browser/native-backdrop-state-pretests.test.mjs` | 실제 intrinsic save/restore 상태, 실제 before/control/final RGBA와 receipt binding 대조 | native 상태 강제변경으로 정상 입력을 만들어주지 않음 |
| `tests/browser/witness-first-failure-pretests.test.mjs` | producer/catch/cleanup 경계와 실제 scratch 회수 관측 방법 | 기존 witness의 오류 우선순위가 backdrop에도 같다고 가정하지 않음 |
| `tests/browser/mode2-marker-minimal-pretests.test.mjs` | 공개 minimal mode2+marker page, 원 source·font·최종 frame 및 marker 소비 경로 | candidate/witness 동시 존재는 이번 실행 이벤트로 먼저 확인 |

OLD와 NEW는 별도 Vite server/cache 및 새 browser page/realm에서 실행한다. OLD server의 bridge transform만 같은 제품 module 경로에서 frozen `.txt`의 TS source로 대체한다. 그러면 상대 import 경로는 원래 `record-extract/`에 남고, 모든 dependency는 동일한 현재 public checkout을 사용한다. NEW는 실제 제품 source다. 두 dependency graph의 차이는 bridge 후보와 시험 관측 adapter뿐임을 기록한다. 반환 성공을 흉내 내는 fake dependency는 통합 층에 금지한다.

새 시험의 cache/output은 총괄이 지정한 `/tmp/p8-backdrop-lease-<run>/` 아래에 둔다. 기존 시험이 `work/`를 만든다는 이유로 이번 설계 담당이 이를 열거나 실행하지 않는다. 기존 파일을 import하면 top-level test/server hook도 실행되므로, 미래 시험 파일에는 필요한 harness 코드만 명시적으로 옮기고 각 라이선스/프로젝트 관례를 유지한다.

후속 실행 명령의 형태는 `fnm exec --using=.node-version node --test tests/browser/<새 backdrop 시험>.test.mjs`다. **총괄의 샌드박스 밖 로컬 경로에서만** 브라우저를 실행한다. 이번 문서는 새 파일이 이미 존재하거나 명령이 통과했다고 주장하지 않는다.

## 3. 계측 adapter: 성공 경로를 바꾸지 않는 관측점

각 source hash·AST 위치/anchor의 cardinality를 검증한다. 원 guard·throw·catch·native call은 보존하고, 원 branch 앞/뒤에 숫자/boolean 이벤트를 추가한다. 관측 함수는 정상 모드에서 예외·reentry·비동기 작업을 만들지 않는다. callback 부재를 optional chain으로 숨겨 필수 관측을 PASS시키지 않고, 테스트 초기화 단계에서 설치 여부를 확인한다.

이벤트는 public synthetic run 안에서 다음을 기록한다. 아래 필드는 **시험 전용 기록 형식**이며 제품 API 추가 요구가 아니다.

- stage, pass, synthetic paint ordinal, candidate boolean, nominal P, 원본 lifetime window 여부, 실제 held amount, observation/support 존재 여부.
- reserve/release 원 request·before/after resident·peak·reads·effectVisits·compositionVisits. P와 숫자가 같다는 이유만으로 P lease로 분류하지 않고 **호출 위치와 실행 단계**로 분류한다.
- initial candidateCount·pageBytes·backdropReferenceLimit·upfront read charge, planner workspace/plan/statistics, sparse available/pool 및 `requiredPassOneWorkspaceBytes`.
- witness constructor hint와 selector 계산 입력/반환값, finishExtraHint·selectedFinishExtra, actual retain/release 성공 여부.
- 각 dispose attempt/return/throw, groupPool release, original terminal backdrop close, window end, sparse.finish/final verification, image/source/helper lease 정리.
- 최종 공개 결과/동일 source-native 호출열, physical `getImageData` 횟수와 read debt. 전체 RGBA는 테스트 내부 비교하고 보고서는 차이 count/hash로 충분하다.

baseline에는 분리된 held 변수가 없으므로, 초기 `reserve(backdropPool)` 성공과 원 terminal `release(backdropPool)`로 OLD held를 추론한다. `backdropPool` nominal만 보고 실제 helper가 active라고 표시하지 않는다. 후보의 private 변수 이름은 미정이며 테스트 관측 adapter는 실제 생성/획득/반환 구문에 붙인다. expected event semantics를 후보 구현에 맞춰 사후 변경하지 않는다.

대상 원 위치: bridge 초기 예약 :2012–2017, planner :2142, sparse :2276–2335, run1 직전 :2358, candidate helper 생성 :958–998, paint close :1146, terminal `groupPool→closeBackdrop→backdropPool` :2359–2366, witness :1350–1380, outer finally :3063 이후. 행 번호만으로 치환하지 않고 AST/원문 anchor를 함께 검증한다.

## 4. 실제 fixture 확보와 premise gate

우선 이미 존재하는 다음 공개 fixture를 관측-only 정상 실행한다.

- candidate 없음 대조: `synthetic-glyph-clamp.pdf`, `synthetic-native-2022.pdf` 중 candidateCount=0을 실제 확인한 것.
- candidate 및 비candidate 혼합 탐색: `synthetic-marker-observation-cell-down.pdf`, `synthetic-marker-observation-text-first-tile.pdf`, `synthetic-marker-observation-text-second-tile.pdf`.
- witness+candidate 탐색: `synthetic-mode2-marker-minimal-normal.pdf`와 covered/control, `synthetic-native-mode2-small-2022.pdf`.

파일명으로 candidate 존재를 판정하지 않는다. 현재 eligibility는 authenticated geometry-stroke, callOrdinal0, 단일 diagonal segment, minimum-device stroke, round cap/miter join, dash 없음, 원 `constructPath/stroke`의 단일 M/L이며 하나의 source order에 다른 paint가 없는 조건이다(:1644–1693). 정상 실행에서 원 `backdropCandidates`와 원 witnessGroups를 실제 확인한다.

필요한 paint 배열 C/N 패턴이 없으면 `scripts/generate-marker-observation-fixtures.mjs`, `scripts/generate-mode2-marker-minimal-fixtures.mjs`, 기존 공개 PDF stream 재작성 helper의 방식을 참고해 **새 공개 PDF**를 별도 생성한다. font dictionary·FontFile2·ToUnicode는 원문 그대로 유지하고 source stream 자체에 정상 N/C 순서를 넣는다. `operationsFilter`로 임의 생략하거나 `backdropCandidates.add`, witnessGroups, sourceSlot, native state, receipts를 직접 주입하지 않는다.

필수 패턴은 P=0, C, N→C, C→N, C→C, C→N→C다. witness=0과 witness>0을 따로 고정한다. 각 frozen fixture에 대해 PDF SHA, 실제 candidate ordinal, 정상 최종 frame equality, 두 pass의 source/native join, 페이지 크기와 P 산식을 먼저 저장한다. 이런 prerequisite가 없으면 `PREMISE_ABSENT`이며 capability RED가 아니다.

## 5. 예산 경계와 setup parity

### B0. 정상 baseline / P=0

충분한 원 cap에서 OLD/NEW가 같은 source/native 출력, effects·assessment·origins를 소비한 public queries, pristine 최종 RGBA, read/visit debt를 갖는지 비교한다. P=0이면 새 P reserve/release가0이고 witness 선택값도 exact다. setup의 planner reserve가 이미 전체 peak를 결정할 수 있으므로, **최종 peak가 반드시 P만큼 줄어야 한다는 assertion은 금지**한다. 정상 total peak는 비증가, local inactive resident 차이가 핵심이다.

### B1. 초기예약/setup 보존

두 구현에서 초기 P reserve·upfront read charge6page/candidate, marker/groupPool, witness basePool, planner workspace 및 실제 plan 전체, sparse available/oldSparsePool/sparsePool, text sideband와 measured prelude가 exact해야 한다. 초기 P exact cap·1부족, planner/sparse admission 전후의 낮춘 cap에서 같은 첫 거부 지점/요청/읽기0 여부를 확인한다. setup 중 먼저 P를 반환하거나 sparsePool을 더 크게 선택하면 실패다.

### B2. inactive local exact / one-short

OLD 정상 control에서 target **비candidate paint의 특정 before 또는 after read reserve**를 고정한다. target에 P>0, 두 backdrop 객체 없음, window=true, read request b>0, 원 resident R, cap M을 관측한다. source/paint 수집과 setup은 이미 동일하게 완료됐어야 한다.

시험 전용 Vite fault는 target reserve 직전에 `maxPeak = Math.min(maxPeak, L)`만 적용한다. reserve predicate·request·charge·native read는 변경하지 않는다. OLD의 exact local bound는 `Lold=R+b`, one-short는 `Lold−1`; NEW의 같은 idle 지점 기대 resident는 `R−P`, local bound는 `Lnew=R−P+b`다. 수치를 최초 OLD control에서 도출해 동결하고 사후 NEW 결과에 맞추지 않는다.

- OLD one-short가 **바로 그 reserve**에서 실패하고 해당 native read가0인지 확인한다. `charge(b)`가 reserve보다 앞이므로 실패에도 원 read debt 증가가 보존돼야 한다.
- NEW 같은 `Lold−1`은 original request/native read를 통과해야 한다. `Lnew`는 그 local reserve 수락, `Lnew−1`은 같은 지점 거부여야 한다.
- 낮춘 cap은 다시 높이지 않는다. 이후 reacquire/다른 guard가 실패하면 target passage와 최종 failure를 따로 기록한다. 이를 최종 page 성공으로 표시하지 않는다.
- 최종 성공까지 보이는 capability는 OLD control의 남은 실행 phase별 resident/request를 기준으로, 후보의 idle−P/active 동일 projection의 최대치가 L 이내인 fixture를 먼저 고정한다. 그 전제가 없는 fixture에서 임의로 cap을 복원하거나 검증을 생략하지 않는다.

### B3. active exact / one-short

candidate 여부만으로 active라 부르지 않는다. **P 재획득 성공 후 실제 observation/support가 존재하는 구간**의 동일 read/finish request를 target으로 정한다. OLD/NEW resident·request·한도와 one-short 첫 실패 지점이 같아야 한다. 이 구간에 idle shadow를 실제 credit처럼 적용하면 원래 실패가 성공하므로 잡힌다. candidate 이전 tile-before 수집은 아직 active가 아닐 수 있어 별도 phase로 기록한다.

### B4. acquire 실패 / no acquire

원 candidate helper 생성 직전, 새 acquire가 실행될 자리에서 cap을 `Ridle+P−1`로 낮춘다. NEW는 reserve에서 거부하고 **이번 backdrop support/observation 생성0**, P 성공획득0·반환0이어야 한다. global pass0 support와 backdropSupport를 혼동하지 않는다. OLD는 이 시점에 이미 P를 보유하므로 같은 실패를 강요하지 않는다. 이 case는 새 branch의 safety 거부이며 OLD paired 성공 기준이 아니다.

원본 대응으로 초기 P reserve one-short를 별도 검사한다. initial acquire 자체가 실패했을 때 release(P)0이다. P=0/비candidate-only/no target invocation에서도 반환0이다.

### B5. lease cadence

정상 C, C→C, C→N→C에서 각 candidate의 성공 acquire1회, observation→support 성공 dispose 이후 release1회, 최대 동시 held=P를 확인한다. 초기예약을 run1 전 반환하는1회와 candidate별 반환을 구분한다. `closeBackdrop()`를 paint 종료와 terminal/outer finally에서 다시 호출해도 이미 완료된 lease를 반환하지 않는다. D 목록·추가 tile·marker 저장 및 pending.borrowed는 자신들의 기존 charge 아래 남으며 P와 함께 credit 처리되면 실패다.

## 6. witness 두 hint와 shadow 검증

### 자연 native 경로에서 가능한 검사

정적 확인상 `finishExtraHint`는 run1 흰 background의 afterGeometry(:1346 이후), `selectPeakLimit`는 전체 paint render 완료 후 `witnessObservation.finish()`(:1475, page-support :3993)의 호출이다. paint별 `closeBackdrop()`(:1146)가 먼저 끝난 정상 흐름에서는 **둘 다 idle**다. 따라서 active witness를 만들려고 render 순서를 바꾸거나 helper close를 생략하지 않는다.

실제 witness>0 + P>0 fixture에서 두 위치의 actual held0·window=true를 먼저 관측한다. OLD resident와 NEW `actual resident+P`가 같고 다음이 exact여야 한다.

- `finishExtraHint`, `witnessFinishPeakLimit`, 실제 selector의 available, selectedFinishExtra와 반환 peak.
- 실제 finish retain/release amount·순서·횟수, fullRGBAEqual·groups·source/native omission 근거, native alpha/read 호출과 debt.
- 실제 reserve는 **actual resident**만 사용한다. selector 직후 cap을 더 낮춰 실제 retain이 거부되는 case에서 selected hint가 admission으로 오인되지 않아야 한다. 성공한 retain이 없으면 release0.
- repeat `finish()`는 원 helper lifetime guard 결과를 유지한다. selector의 반복을 시험하려고 실패한 native observation을 재사용하지 않는다.

### active / 반복 / window 종료는 VM 경계검사로 분리

실제 source에서 hint initializer와 `finishPeakAccounting.selectPeakLimit`, retain/release callback body를 AST로 추출한다. active 상태에 자연 도달하는 native 경로가 관측되지 않으면 `NOT_REACHABLE_IN_BASELINE`이라고 기록하고, 그 branch는 VM에서만 검증한다.

테스트 소유 numeric fixture 예: M=400, witnessBase=160, P=80, OLD R=300. inactive NEW R=220이면 selectionResident=300, hint=100, selector extra=50이어야 한다. shadow 없이 계산하면 hint160/extra90이 되어 차이를 드러낸다. active R=300이면 shadow0으로 같은100/50이다. window 종료 후 양쪽 R=220이면 hint160/extra90이며 P를 계속 더하면 틀린다. 이 숫자는 제품 cap 변경이나 실제 page resource 값이 아닌, 추출한 순수 산식의 경계 입력이다.

추가 VM case: P=0; available0/1/2의 half floor; finite integer 검사; available<0; abort/disposed check; 반복 selector(실제 ledger/debt 변화0); selector 뒤 pressure 증가로 retain 거부; 정상 retain 후 release1회; double release 거부; 성공 retain 뒤 abort/dispose에서 cleanup 반환1회. initializer를 단순 재작성한 모델이 아니라 **실제 후보 source-body**를 실행한다. VM에 전달할 테스트 변수만 바꾸며 public source/owner/native proof를 성공으로 바꾸지 않는다.

### window 경계

원 정상 순서 `run1 완료 → groupPool release → closeBackdrop → original backdropPool release 위치`를 유지한다. 단순 run1 반환이나 groupPool release만으로 window를 끝내지 않는다. 대응 terminal backdrop teardown 성공과 실제 held0 확인 뒤 window=false이며, sparse.finish·final copy에는 shadow0이다. shadow는 실제 release 대상이 아니고, 모든 이벤트에서 `peak/reads/debt`를 직접 늘리거나 줄이지 않는다.

## 7. cleanup faults와 첫 오류: 통합/VM 공통 matrix

기본 matrix는 **(주처리 정상 / 원 resource failure / 원 native failure) × (observation dispose 정상/throw) × (support dispose 정상/throw)** 12조합이다. OLD를 먼저 돌려 producer·catch·최종 public code와 cleanup 순서를 고정한 뒤 NEW를 비교한다. 원 `closeBackdrop`는 finally의 support 오류가 observation 오류를 덮을 수 있고 outer finally의 cleanupFailed도 public 오류를 바꾼다. 따라서 “최초 error 객체가 언제나 public으로 그대로 나온다”는 잘못된 assertion을 두지 않는다.

### 허용 fault 구현

- **budget fault:** 실제 남은 cap만 낮춘다. 원 reserve/read request·read/visit debt·guard는 변경하지 않는다. helper peak/read limit을 키우거나 return true, fallback 성공, alias/lazy read로 통과시키지 않는다.
- **throw-only lifecycle fault:** 총괄의 추가 지시에 따라 시험 전용 Vite wrapper가 dispose 호출 **전 1회 throw** 또는 원 dispose가 정상 반환한 **후 1회 throw**하도록 하는 음성 fault를 제안한다. source/receipt가 유효하다는 positive 결과를 주입하지 않는다. 원 disposal object가 frozen일 수 있으므로 객체 method를 덮어쓰지 않고 bridge의 실제 call site 앞/뒤를 감싼다.
- **native failure:** source/native 정상 control을 먼저 통과한 정확한 호출의 original native delegate 이전에 throw-once wrapper를 건다. fake getImageData/RGBA나 허위 support를 반환하지 않는다. 모든 descriptor는 finally에서 복원한다.
- **abort/dispose:** 기존 AbortController와 bridge.dispose를 관측 stage에서 호출한다. 새 success callback/API를 만들지 않는다.

VM은 원 close/outer-finally 관련 source-body와 테스트 소유 disposables로 같은 12조합을 실행한다. budget성 오류 token은 추출한 원 reserve가 낮은 cap에서 실제 생성하게 할 수 있다. native/dispose sentinel은 테스트 소유 실패일 뿐 native 자료 해제 증거가 아니다.

### 조합별 필수 assertion

1. observation 시도 → support 시도 순서. observation throw 때문에 support 시도를 건너뛰면 실패.
2. 원본 producer/error의 내부 identity/constructor 횟수는 실제 비교 가능한 경계에서만 검사. public code와 first producer attribution은 OLD와 exact로 고정한다. wrapper/finally가 만들어낸 정상적인 원 wrapping을 제거해 identity를 맞추지 않는다.
3. dispose 하나라도 throw한 close에서는 **그 close에 의한 P early refund0**. 정상 return 증거 없는 참조를 undefined로 바꿨다는 사실만으로 held0/credit을 만들지 않는다.
4. before-throw는 실제 dispose가 실행되지 않았으므로 teardown 미입증이다. 원 observation 참조가 finally에서 사라질 수 있으므로, 다음 close가 두 참조undefined만 보고 새 lease를 정상 종료 처리하면 실패다. 반복 close 상태를 추적해야 한다.
5. after-throw는 내부 원 cleanup이 완료됐을 수 있지만 close 자체의 실패를 무시하고 새 작업을 허용하면 안 된다. 보수적 계약은 성공적으로 완료한 close 이후에만 refund다. 후보가 다른 계약을 원하면 구현 전에 별도 명시/검토한다.
6. terminal cleanup 이후 partial result/receipt0, invoke는 failure로 남음. same bridge/새 bridge의 후속 정상 호출은 기존 수명 규칙대로 별도 확인한다.
7. 반복 outer close/double bridge.dispose는 이미 반환한 P를 재반환하지 않는다. 실패한 acquire를 반환하지 않는다. numeric resident가 음수가 아닌지도 계측으로 확인하되, 그것만으로 실제 native 메모리 해제를 주장하지 않는다.

**통합의 실제 해제 증거:** observation.stats().retainedBytes0, 저장해 둔 receipt 접근 거부, support receipt 접근 거부, 실제 scratch canvas의 width/height0을 각각 확인한다. page-support cleanup은 finally에서 retained0을 설정하므로 **retained0 단독으로 scratch 해제를 입증하지 못한다**. wrapper의 before-throw로 남은 실제 helper는 시험 종료 후 별도 cleanup하되, 그것을 제품 cleanup 성공/credit으로 집계하지 않는다. 이 cleanup 때문에 첫 실패가 덮이지 않도록 시험 보고를 분리한다.

## 8. abort·double-close·첫 실패의 구체적 timing 목록

- run1 idle release 직전/직후 abort: acquire0, helper0, 결과0. 초기 P 성공예약은 정리 대상이며 실패한 재획득과 구분한다.
- candidate acquire 직전 abort / acquire one-short: 새 backdropSupport0·observation0, 새 반환0.
- acquire 성공 후 support 생성 실패: observation0, 성공 획득한 의무를 terminal 경로가 보유한다. support 부분생성의 실제 cleanup 근거를 먼저 확인한다.
- support 성공 후 observation 생성 실패: support dispose 시도1, observation 성공객체 없음. teardown proof 이전 P credit0.
- observation 성공 후 before/after native read LIMIT·native throw·abort: 원 producer와 read 순서를 확인하고 observation→support 정리.
- receipt.finish/visit 도중 throw-only fault: D/tile 일부만 모인 상태에서 sparse commit/결과노출0. P 외 데이터 charge를 무상 반환하지 않음.
- paint close 정상 직후 abort: P 이미 반환1; outer close는 반환0.
- observation/support dispose 각각 before/after throw1회, 두 곳 동시 throw: 12 matrix와 결합. 재시도 횟수는 OLD 실제 동작과 후보의 보수적 의무를 함께 기록.
- terminal groupPool release와 original backdrop 종료 사이 abort/dispose: shadow window를 조기에 credit으로 해석하지 않음; final/sparse에 진행하지 않음.
- witness selector·retain·release·finish 단계 abort: 선택은 실제 credit이 아니며 성공 retain만1회 반환. backdrop shadow에 대응하는 release는0.

## 9. 실행 순서와 판정

1. public pins/AST adapter 자체 검사, OLD 정상 PDF/source/native/frame premise 확립.
2. P=0, C/N 및 witness 유무 schedule를 관측-only로 고정. fixture/cap 숫자 동결.
3. OLD exact/one-short 및 target 최초 throw 위치·native read0 확인. 실패가 setup/source/RGBA 또는 누락 API면 `PREMISE_ABSENT`다.
4. frozen 선테스트 작성 뒤 총괄이 원본 RED를 실행·확인·명시적으로 commit. 설계 문서만으로 이 절차를 완료 처리하지 않음.
5. 최소 구현 뒤 NEW native 정상/pressure control, VM lifecycle/shadow, 통합 cleanup faults 순서로 실행.
6. 관련 기존 native/backdrop/witness/lifetime/reader 회귀와 최종 검토는 총괄이 별도 진행한다. 기존 test cap이나 예외 assertion을 새 후보에 맞춰 조용히 약화하지 않는다.

보고는 `SETUP_ERROR`, `PREMISE_ABSENT`, `GENUINE_CAPABILITY_RED`, `SAFETY_FAILURE`, `PASS`, `NOT_REACHABLE_IN_BASELINE`, `NOT_EXECUTED`를 구분한다. 핵심 browser capability는 “inactive original reserve 실제 거부 + source/native 정상 premise + 후보 같은 cap에서 해당 원작업 수락”이다. tail까지 성공하지 않으면 local admission으로만 표현한다.

지금은 **모든 실행 항목 NOT_EXECUTED**다. 실제 후보 fixture의 C/N schedule, exact cap, 자연 witness>0+P>0 도달, cleanup 실제 오류 우선순위 및 최종 페이지 성공은 미확인이다. 이 계획은 새API·source 권한 변경·alias/lazy 방식·cap 확대·실자료 접근을 승인하거나 실제 추출 완료를 증명하지 않는다.
