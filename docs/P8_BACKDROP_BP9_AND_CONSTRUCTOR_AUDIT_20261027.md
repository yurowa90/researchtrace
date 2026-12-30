# P8 backdrop lease BP9 독립 정적 감사

상태: FROZEN — 공개 코드 정적 감사 및 constructor 환급 추가 검토. 제품 구현 승인이나 실제 PDF 성공 판정이 아니다.

## 판정

**BP9의 핵심 차단 조건인 ‘bridge reserve/retain LIMIT을 정상 fallback으로 흡수하여 원본 페이지가 성공하는 경로’는 검토한 run(1) 호출 그래프에서 발견되지 않았다. BP9를 이유로 retainBytes에 selectionResident 기반 shadow debit을 추가할 필요는 현재 없다.** 따라서 BP9 자체는 universal variant의 공개 선테스트 진행을 막지 않는다. 다만 아래 추가 검토에서 **constructor 미완료 lease의 무근거 환급은 별도 설계 차단**으로 확인했다. 이 보완 없이 공식 initial 알고리즘을 구현 승인하지 않는다. BP1–10 전체, cleanup fault matrix 및 T1–T5를 통과한 것으로 확대하지 않는다.

공식 응답의 “Nothing in run1 catches ... and continues adaptively”는 표현을 좁혀야 한다. native 및 glyph wrapper는 오류를 catch하고 원 native 호출/반환을 계속하는 경우가 실제로 있다. 그러나 실패를 영구 latch하고 최종 observePage 성공을 막는다. **‘즉시 모든 실행이 중단됨’이 아니라 ‘오류를 흡수한 정상 성공 fallback이 없음’**이 코드로 뒷받침되는 주장이다.

검토 기준 checkout: `~/orca/workspaces/researchtrace/trace-p8-post-collection-ledger`, branch `codex/p8-post-collection-ledger`, HEAD `5a74f699850b194d26463abb474b0da58755cdcf`; `git status --short` 출력 없음. bridge SHA-256 `2044b02a5a7bb043b65611a65dded78c6bc4f13c2411e36e16afcbee7fa6fbb5`, sparse SHA-256 `7779dc9cca25d76f059940277f79aa915c2753d31390d10cb17aa8cd72be1025`. 이하 경로는 이 checkout의 `lib/trace/record-extract/` 기준이다.

## reserve/retain 실패의 실제 전파

| 경로 | 공개 코드 근거 | BP9 판단 |
| --- | --- | --- |
| bridge reserve 자체 | `two-pass-pixel-bridge.ts:504` 한도 검사가 resident 증가보다 먼저 실행된다. `:301` resourceError는 private producer 오류를 만들고 현재 invocation에 출처를 기록한다. `:306` registerCall은 catch 시 sink에 실패를 기록하고 같은 오류를 재던진다. | 실패한 예약에 credit 없음. caller가 catch해도 등록된 glyph sink의 실패 기록은 취소되지 않는다. |
| native bitmap 보관 | bridge `:1242`는 native lifetime retainBytes에 reserve를 전달한다. glyph `:794`–`:802`에서 accounting callback을 invokeBridge로 감싼다. `glyph-ink-observer.ts:977` retain 성공 후에만 `:980` bitmapBytes를 설정한다. | 실패는 미획득 bitmap lease로 처리되며 대체 저메모리 bitmap 경로가 없다. |
| native tracker 보관 | `native-transform-recipe.ts:219`–`:230` charge는 local guard 후 retainBytes를 호출하고 성공 후 retained를 증가시킨다. `:382`, `:414`는 실패를 latch하면서 native 호출/반환을 계속할 수 있다. `:125` latch 및 `:248` fail/`:260` pure는 실패를 지속시킨다. | 이것은 정상 fallback이 아니다. bridge callback 실패는 glyph sink에도 먼저 전달되며 tracker의 후속 latch가 이를 성공으로 덮어쓰지 않는다. |
| glyph 최종 성공 금지 | `glyph-ink-observer.ts:728`–`:744` 최초 실패/자원 출처를 기록한다. native glyph hook catch `:1419`, `:1439`도 latch 후 native 결과를 반환할 수 있으나 hooksAlive `:805`가 후속 hook을 제한한다. `:1474` 및 최종 cleanup 뒤 `:1805`에서 failed이면 rejectFailure. `:1728` catch는 latch/cancel/reject이며 성공 return이 아니다. candidate adapter `:490`은 core.observePage를 await하고 재시도하지 않는다. | render adapter가 hook 오류를 삼키거나 native 반환값을 받아도 성공 페이지가 되지 않는다. 최초 resource 판정은 private invocation sink를 통해 보존된다. 외부 bridge 경계에서는 아래처럼 오류 객체가 새로 만들어질 수 있다. |
| witness finish lease | `page-support.ts:3997`은 selector를 한 번 호출한다. `:4008` retain 후에만 finishHeld 기록 및 effectivePeakLimit 확대. `:4346` catch→`:3622` failed(error)는 phase failed, cleanup, throw. bridge `:1475` witness.finish는 `:1511` finally closeWitness로 감싸지며 fallback catch가 없다. | retain 실패 시 extra=0 전략으로 재시도하거나 unknown receipt를 반환하지 않는다. cleanup 실패가 원 오류를 대체할 가능성과 정상 fallback 성공은 다르다. |
| marker group의 세 catch | bridge `:1024`, `:1214`, `:1464` → stopGroup `:476`. dispose 후 오류 message가 LIMIT이면 `:480` 재throw한다. | semantic 검증 불가는 reason으로 남길 수 있지만 LIMIT을 정상 fallback으로 바꾸지 않는다. dispose가 실패해 원 오류를 가리는 경우도 terminal 실패다. |
| numeric contribution probe | bridge `:699` numericProbe는 closeProbe 후 `PDF_PIXEL_INK_NOT_VERIFIED`만 흡수한다. `:727`–`:730` shared visit/read/helper admission은 이 catch 바깥이다. | bridge resource LIMIT 및 다른 오류는 재throw한다. 해당 fallback의 helper 한도는 setup 시 정해져 idle resident로 재선택되지 않는다. |
| read 및 run 경계 | bridge `:604`–`:613`: charge→reserve→getImageData; read 실패는 획득한 bytes를 release하고 재throw. `:1529` observeCandidatePage await에 catch/fallback 없음, `:1540` finally helper 정리뿐이다. `:3053` 외부 catch는 LIMIT을 새 LIMIT Error로, 그 외를 reject로 변환한다. | 실패 후 다른 read/renderer로 재시도해 성공하는 경로 없음. 동일 Error 객체 보존을 public 경계까지 주장하면 안 된다. |

`run(1)`의 직접 reserve 지점은 passFixed, trace 일시 사본, geometry/paint 메타데이터, tile/borrowed read, backdrop change 메타데이터 및 witness/native accounting이다. run 내부 모든 catch를 위의 read/marker/probe/glyph/witness 경로로 추적했다. sparse finish accounting retain(`two-pass-pixel-bridge.ts:2310`)은 run(1)의 sparse.push가 아니라 뒤의 finish 단계용이며, 기존 backdropPool 종료 뒤에 사용되는 별도 계약이다.

## 두 선택 지점과 backdrop 활성 도달성

1. **초기 finishExtraHint**는 bridge `:1350`에서 pass 1의 source-null preamble afterGeometry 중 계산한다. `:1324`는 중복 background를 거부한다. 일반 paint의 before `:846`–`:853`은 background=true 전에는 거부된다. backdrop 객체 생성은 일반 candidate before `:958`–`:988`에만 있으므로, 정상 경로의 이 선택 지점에는 observation/support가 없다.
2. **실제 selectPeakLimit callback**은 bridge `:1369`에 정의되고 page-support `:3997`에서만 호출된다. 이는 witness.finish `:3907` 내부의 final/control 검증 뒤다. bridge의 호출은 render 완료 continuation `:1452` → background/!pending/!preambleEvent 검사 `:1454` → witness.finish `:1475`이다.
3. 각 정상 candidate는 after에서 backdrop.finish/receipt 소비를 완료한 뒤 bridge `:1146` closeBackdrop을 실행한다. pending을 없애는 `:1220`보다 앞이다. backdrop 객체 assignment는 `:961`, `:988`뿐이고 성공적인 close는 `:492`, `:494`에서 둘 다 undefined로 만든다. 따라서 pending 없이 정상 finish에 도달하면 두 helper도 비활성이다.
4. dispose 실패나 reentry로 close가 중단되면 이 정상 도달성 증명은 적용하지 않는다. 그런 경로는 glyph/bridge 실패를 기록하며 기존 오류 cleanup 대상으로 남는다. **오류 경로에서 selector가 절대로 호출될 수 없다는 더 강한 주장은 하지 않는다.** 실패 latch 뒤 render continuation이 진행할 가능성까지 정상 성공 증명과 혼동하면 안 된다.

따라서 정상 성공 경로에서 active-selector branch는 도달 불가로 판단한다. T4는 두 실제 선택 지점의 idle 상태를 기록해야 한다. active 상태를 강제로 만들기 위해 기존 source/phase guard를 제거하는 시험은 정상 계약의 premise가 아니다. active branch 계산 자체가 필요하면 별도의 순수 숫자 분기 시험으로 구분한다.

## shadow debit 결정과 남은 gate

원본의 nominal P 보유 기간 동안 idle P를 반환하는 후보는, 같은 성공 실행 prefix에서 `candidateResident + P = originalResident`라는 관계와 동일한 기타 lease/정리 의무를 유지해야 한다. 두 selector에만 그 관계를 사용하면 원본 성공 경로의 witness scheduling 선택을 보존할 수 있다. 실제 reserve는 live resident로 검사한다. 원본에서 reserve가 실패하는 prefix가 후보에서 진행되는 것은 허용하려는 capability 차이이며, 원본의 fallback 성공을 훼손한 사례는 아니다.

현재 증거만으로 native/witness retain에 별도 shadow debit을 넣으면 필요한 개선 경로까지 다시 거부할 수 있다. **BP9 때문에 추가하지 않는다.** 추후 새 callback/catch가 LIMIT을 흡수하고 성공 결과를 반환하는 확정 경로가 발견되면 그 지점의 shadow debit 또는 원수명 fallback을 다시 검토한다. 모든 reserve에 shadow를 적용하는 것은 이 설계의 목적과 맞지 않는다.

필수 후속 공개 시험은 다음 범위에 한정한다.

- native retain가 실패한 뒤 renderer/native wrapper가 반환을 계속해도 페이지가 성공하지 않음; 정상 control과 자원 오류 provenance를 구별한다.
- witness finish retain 실패가 zero-extra/unknown fallback 성공을 만들지 않음; 성공 retain만 정확히 한 번 release한다.
- marker 및 numericProbe의 semantic fallback control과 실제 LIMIT 전파를 각각 확인한다. 문자열 위조 오류만으로 bridge 원인 출처를 입증하지 않는다.
- 두 selector의 실제 호출 횟수·idle 상태·원본 선택값 일치. 단지 callback을 직접 호출하는 시험을 실제 witness finish 도달로 세지 않는다.
- 원래 groupPool release→closeBackdrop 순서 및 shadow 종료 시점 보존. 두 disposer 중 하나/둘 다 throw, undefined throw, 재호출에서 held P가 중복 반환되지 않음. cleanup 실패 뒤 버퍼 해제를 입증할 수 없으면 early refund 금지.

이 감사에서 코드/시험 실행, browser, 실제 PDF, 원문/실측 자원값은 사용하지 않았다. 실제 witness 유무, 실제 파일 개선 여부, candidate 구현의 cleanup/peak 등가성은 미검증이다. 공식 응답의 특정 실제 PDF groupPool 추측도 감사 근거로 채택하지 않았다. BP9 정적 차단 없음과 아래 별도 환급 차단을 구분한다.

## 추가 검토: constructor 실패와 객체 부재 — 설계 차단

공식 initial의 close는 held를 먼저 detach하고 두 optional dispose가 정상 fallthrough하면 release(held)를 한다. compatibility는 failed creation/no helper에도 terminal close가 환급한다고 명시한다. **현재 page-support constructor 계약은 ‘객체 미반환이면 모든 native backing이 확실히 해제됐다’를 보장하지 않는다.** 실패한 페이지도 cleanup 불확실 자원에 credit을 주면 안 된다는 요구에 위배되는 정적 경로가 있다.

- `page-support.ts:235` surface는 먼저 canvas를 만든다. 이후 크기/context 설정 실패 시 `:246`–`:255`에서 두 dimension을 0으로 돌리려 하지만 각각의 cleanup throw를 삼키고 최초 construction 오류를 재던진다. caller가 context를 받지 못했고 registry에도 넣지 못했다는 사실은 bitmap 해제 증거가 아니다.
- support core allocate `:948`–`:958`은 surface 실패 시 local unreserve 후 재throw한다. free `:960`–`:966`은 surfaces.delete를 먼저 수행하고 release가 throw해도 finally에서 local unreserve한다. constructor catch `:1607`–`:1615`도 free 실패를 삼키며 나머지 정리를 시도한다. 반환 객체가 없으면 bridge `backdropSupport`는 undefined지만, 실패한 native 해제의 완료를 입증하지 않는다. 이는 기존 helper의 오류 정리 동작이며 이번 작업에서 helper 자체를 고치자는 요구가 아니다.
- ABO replay `:2220`에서 surface를 생성해 scratches에 넣는다. `:2258` release가 throw하면 `:2260` delete에 도달하지 않는다. constructor catch `:2271` → failed `:2147` → cleanup `:2133`으로 간다. cleanup의 release도 throw할 수 있고, finally `:2143`은 그 경우에도 scratches를 clear하고 retained=0으로 만든다. ABO 객체는 반환되지 않는다. bridge에는 support만 남거나 두 객체가 모두 없을 수 있다.
- 이때 공식 close는 존재하는 support를 정상 dispose하거나 두 optional call을 모두 생략한 뒤 held P를 환급한다. 두 호출의 정상 fallthrough는 **반환되지 않은 constructor 내부 자원**의 cleanup 증명이 아니다. 숫자 retained=0 또는 registry 비움도 native dimension 해제 성공의 대용 증거가 아니다.

공개 가상 fault 전제: scratch surface가 양의 크기로 만들어진 뒤 context 초기화/재생을 실패시키고, 그 scratch의 width/height=0 cleanup도 실패시키는 경우를 사용한다. 원본/후보는 모두 오류가 나야 하지만 후보가 terminal close에서 P를 credit하지 않아야 한다. 이는 아직 실행한 반례가 아니라 코드상 해제 보증 부재와 공식 환급 조건의 충돌이다. 정상 native 환경에서 이 오류가 자주 난다는 주장은 하지 않는다.

### 최소 보완 후보

lease별 `ready` 상태를 acquire 전에 false로 초기화하고 **support와 ABO 두 constructor가 모두 성공적으로 반환된 뒤에만 true**로 바꾼다. close는 held와 ready를 함께 snapshot하고 외부 dispose 전에 둘 다 detach/reset한다. 기존 두 dispose의 순서·finally·throw 우선순위를 그대로 수행한 후, held가 있고 snapshot ready가 true이며 두 disposal이 정상 종료됐을 때만 환급한다. constructor 실패/중간 validation 실패의 미완료 lease는 terminal에서도 strand한다. outer close 재시도는 held=0이므로 뒤늦게 환급할 수 없다. 객체 부재를 ready로 추론하지 않는다.

이 상태로 문제의 두 constructor 누락을 막을 수 있다. **정상 반환 이후에도 ABO가 새 scratch를 만든다는 추가 반례는 없다:** scratches.add는 constructor replay `:2221`에만 있고, 정상 반환은 두 replay의 release/delete가 끝난 뒤다. finish는 새 scratch를 생성하지 않는다. 따라서 ‘ready만으로 무조건 부족하다’고 확대하지 않는다. 더 보수적으로 정상 after close에만 환급을 허용하는 방법도 있지만, 현재 확정 차단을 해결하는 필수 최소 변경이라고 주장하지 않는다.

추가 필수 선테스트는 (1) support constructor 부분할당+cleanup 실패, (2) ABO constructor 부분할당+cleanup 실패 및 support 정상 disposal, (3) allocation 전 constructor 실패도 ready=false로 유지, (4) 두 constructor 정상+dispose 두 개 정상 시 1회 환급, (5) 둘 중 disposal 실패 후 outer retry에도 환급 0, (6) undefined throw/최초 오류 우선 및 기존 두 disposal 시도 순서 보존이다. 각 test는 실제 fault가 목적 constructor와 cleanup에 도달했다는 premise를 별도로 확인해야 한다. 정상 공개 fixture가 원본부터 실패하면 SETUP/MISSING_PREMISE이며 신규 capability RED가 아니다.

최종 판정: **BP9에 의한 shadow debit 추가는 불필요. 공식 initial의 constructor 미완료 환급은 수정 전 NO-GO. ready 등 최소 보완을 선테스트로 고정한 뒤 전체 설계 gate를 다시 판단한다.**
