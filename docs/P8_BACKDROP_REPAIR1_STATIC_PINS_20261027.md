# Backdrop lease repair1 정적 pin

FROZEN. 판정: **RP-S1/S2, RP-H, RP-P에서 추가 설계 차단을 발견하지 않았다. ready + 정상 dispose fallthrough 보완안의 선테스트 고정을 진행할 수 있다.** 제품 구현·브라우저 선테스트 통과·실제 PDF 성공을 승인한 결과는 아니다.

대상: `~/orca/workspaces/researchtrace/trace-p8-backdrop-pool-lease`. 공개 코드 읽기 및 문자열/호출 경로 정적 확인만 수행했다. 모델·CLI·브라우저·시험 실행과 제품 수정 없음. 공식 입력은 `/tmp/trace-opus-p8-profile-review-20261025/backdrop-lease-repair1-result.txt`이다.

읽은 소스 SHA-256:

- `lib/trace/record-extract/two-pass-pixel-bridge.ts`: `2044b02a5a7bb043b65611a65dded78c6bc4f13c2411e36e16afcbee7fa6fbb5`
- `lib/trace/record-extract/page-support.ts`: `6d6ff3a2ce265e6670afc1cdd1866e89ca84371f587be100848cdbae4e1566c1`
- `lib/trace/record-extract/glyph-ink-observer.ts`: `b6f02ae4d72399123338c3a5b34a1dda9e66eafc9203fc01922775aca0a9fe64`

## RP-S1: support 정상 반환은 release/free 실패를 흡수하지 않는다

이하 `page-support.ts` 기준.

- `:948` allocate → `:952` surface → `:953` surfaces.add. catch `:955`는 local unreserve 후 재throw한다. `:960` free는 surfaces.delete 후 `:963` release, finally `:965` unreserve이다. **finally는 오류를 흡수하지 않는다.** 이미 지운 context에 대한 재호출이 no-op이어도 앞선 release 오류는 아래 외부 catch에서 다시 던져진다.
- `:968` raster는 정상 시 context를 반환한다. 재생 실패 catch `:980`는 free 후 재throw한다. reference 모드의 모든 raster 소비는 `:1148`–`:1154`의 try/finally free로 끝난다. bridge backdrop support는 바로 이 `mode: "reference"` 경로(`two-pass-pixel-bridge.ts:966`)이다.
- partition도 확인했다. leaf `:1169`–`:1176` finally free, child `:1280`–`:1306` finally free, mask `:1284`–`:1298` finally free. parent는 bounded-replay `:1338`, adaptive `:1418`에서 재귀 진입 전에 free한다. parent catch `:1426`–`:1428`은 필요 시 free하고 항상 재throw한다. 어느 경우도 release 실패 후 정상 반환으로 돌아가지 않는다.
- `:1598`의 close는 canvas 해제가 아니다. `observeSupport`의 lexical close `:820`–`:828`이며, accounting이 없으면 즉시 반환하고 있으면 최종 visit/source guard를 실행한다. 실패를 흡수하는 catch가 없다. accounting callback catch `:799`, `:834`도 failed를 설정하고 재throw한다. 바깥 `:842` catch는 LIMIT 재throw 또는 fail()이고 성공 반환이 아니다.
- release 오류를 삼키는 곳은 constructor 외부 catch `:1607`–`:1615`이다. 남은 surfaces 해제를 계속 시도하지만 `:1626` LIMIT 재throw 또는 `:1627` fail()로 끝난다. 따라서 **정상 반환 안전성은 확보되지만 constructor 미반환 안전성을 뜻하지 않는다.** initial 설계의 unready 환급 차단은 계속 필요하다.

## RP-S2: 모든 native surface 할당은 반환 전에 끝난다

support core의 직접 allocate 호출은 정확히 세 곳이다: raster `:969`, parent `:1267`, mask `:1284`. raster 호출은 reference `:1148`, partition leaf `:1169`, partition child `:1280`이다. walk 호출은 constructor 루프 `:1431`과 그 내부 재귀뿐이다. 최종 정상 반환 `:1496`/`:1606` 뒤에 호출 가능한 반환 객체에는 allocate/raster/walk가 노출되지 않는다.

반환된 full-support 객체의 getters(`:1527`–`:1579`)는 live 확인과 private 결과 접근만 하고, dispose(`:1584`–`:1595`)는 receipt/배열 참조 제거와 retained 반환을 수행한다. clipped-support도 `:1448`–`:1484`가 같은 성격이다. stats 객체 자체 생성은 native surface 할당과 구별한다. 따라서 정상 constructor 이후 살아 있는 support 결과는 숫자 배열/receipt 보관 의무를 갖지만, 숨은 scratch surface 해제 의무는 남지 않는다. 그 결과 배열은 여전히 정상 dispose까지 보관되어야 한다.

## RP-H: before throw 이후 다음 candidate before는 호출되지 않는다

- bridge 등록 호출 catch는 `two-pass-pixel-bridge.ts:306`–`:325`에서 sink에 오류를 기록한 뒤 재throw한다. glyph `:728`–`:735`의 reportFailure/latch는 `failed=true`를 지속시킨다. `throw undefined`도 실패 기록을 건너뛰지 않는다.
- `glyph-ink-observer.ts:805`–`:806`: `hooksAlive = () => !failed && !disposed && !cancelRequested && !input.signal.aborted`.
- text beforeNative는 `:1418`에서 hooksAlive일 때만 호출한다. catch `:1419`–`:1420`은 latch한다. 이후 native 호출 자체는 계속될 수 있지만 afterNative도 `:1437`에서 hooksAlive 조건을 사용한다. 다음 text paint도 같은 guard를 거친다.
- geometry에는 `:1134`–`:1137`에서 `active: hooksAlive`를 제공한다. beforeGeometry wrapper `:1147`–`:1152`도 catch 후 latch/rethrow한다. 실제 `native-geometry-owner.ts:133`은 event 생성과 beforeGeometry 호출 `:161` **전에** active를 검사한다. catch `:163`은 fail을 기록하며, 후속 native 호출을 수행해도 `:180`의 active 검사 때문에 afterGeometry로 진행하지 않는다.
- bridge의 paint before 진입은 `:1281` text hook과 `:1313` geometry hook이다. 따라서 정상 공개 호출 그래프에서 최초 before 실패 후 추가 candidate before가 진행되어 새 held guard에서 원본과 달라지는 경로는 없다. glyph 최종 `:1474`, `:1805`도 실패 페이지의 성공 반환을 막는다.

이것은 native 호출 자체가 즉시 멈춘다는 주장이 아니다. T6의 실제 cand-before 개수 대조는 별도로 실행해야 한다. private hook을 직접 호출하거나 source guard를 제거한 하네스는 이 경로의 증명이 아니다.

## RP-P: bridge peakBytes는 결과 통계이며 선택 입력이 아니다

공개 `lib`, `app`, `components`, `scripts`, `tests`의 JS/TS 소스에서 `peakBytes` 및 bridge 통계 접근을 정적으로 검색했다. 실제 학생 자료·work·환경 파일은 검색하지 않았다.

- bridge의 outer peak는 `two-pass-pixel-bridge.ts:499`에 선언되고 reserve `:508`, 첫 support 통합 `:1585`에서 갱신되며, `:3033` 결과 stats로 노출된다. 이 high-water 숫자를 재예약·한도 선택·수락 분기 입력으로 읽는 경로는 발견되지 않았다. `helperPeakFor`의 local peak 및 `group.peak`/`pair.peak`는 다른 비용 계산값으로, outer peak와 혼동하지 않는다.
- `observed-read.ts:183`, `:590`, `:599`는 stats getter를 호출하여 lifetime을 검증한다. `:637`은 guarded forwarding이며 peak 숫자 비교를 하지 않는다. `app`/`components`에는 peakBytes 직접 참조가 없었다.
- bridge `:1506`의 witness stats.peakBytes 상한 검사, `:1585`의 support peak 통합, `page-support.ts:4119`–`:4121`의 alpha peak 검사/회계는 각각 subordinate helper 통계 소비다. 이들을 삭제하거나 완화하는 변경은 이번 설계에 포함되지 않는다.
- 기존 명시적 bridge peak 동일성 assert는 `tests/browser/bridge-sparse-lifetime-budget.test.mjs:535`이다. 비교는 같은 제품의 정상 control과 region-pressure 실행이며 fixture 선택은 `:227`의 `synthetic-native-2022.pdf`이다. 부모가 고정한 no-candidate 공개 control에 해당하므로 이번 변경의 예외로 assertion을 완화하지 말고 회귀 그대로 유지한다. 이 감사에서는 재실행하지 않았다.
- 신규 draft `tests/browser/bridge-backdrop-lease.test.mjs:586`은 candidate peak ≤ baseline을 요구하고 `:649`에서 값을 기록한다(읽은 시점 줄 번호; 다른 담당이 수정 중). 나머지 검색된 exact-peak 시험은 planner/sparse/support 등 개별 helper 회계 또는 frozen fixture 계약이며 bridge pool lease 변경의 수치 교정 대상으로 삼지 않는다.

정적 검색은 외부 소비자나 동적 computed-key 접근의 전 세계 부재를 입증하지 않는다. 현재 공개 제품 호출 그래프에서는 bridge peak 감소를 안전성 판정으로 잘못 해석하는 소비처가 확인되지 않았다. no-candidate exact 통계 보존, candidate 정상 출력/부채 동일성 및 peak 비증가를 실제 회귀로 검증해야 한다.

**종료 경계:** RP-S1/S2 정상 반환, RP-H callback 차단, RP-P 공개 소비처 정적 조건은 통과. repair1 전체 테스트 논리, T6 Chromium premise, VM predicate pins, 실제 제품 diff와 최종 CI는 이 문서의 검증 대상이 아니며 미완료다.
