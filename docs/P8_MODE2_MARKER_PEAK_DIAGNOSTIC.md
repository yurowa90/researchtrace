# P8 full-form mode2 + marker 공유 peak 관측

2026-10-22. 공개 코드 읽기와 별도 readonly diagnostic 테스트 작성 및 총괄 native 실행 로그의 재열람을 수행했다. 이 담당자는 브라우저를 실행하지 않았다. `7fe46c8`의 보존된 full-form fixture가 대상이다. 제품·기존 테스트·fixture는 수정하지 않았다.

## 현재 코드에서 구별할 수 있는 원인

- bridge의 `reserve`는 `bytes > maxPeak - resident`에서 거부한다(400행 부근). 이미지 없는 페이지의 `maxPeak`는 128 MiB다. 이는 논리 작업 버퍼 장부이며 RSS/GC 측정값이 아니다.
- pair helper는 pass1 native 재생 도중 `probeBefore`에서 필요할 때 예약한다(566–575행). `helperPeak`는 `max(pageBytes+12*count+704, 2*pageBytes+16*roiArea+4*count+704)`다. 시작점이 끝점보다 먼저 처리되어 A–B/B–C의 두 probe가 동시에 존재할 수 있으며, `closeProbe`가 해제한다(523–528행). 동시 pair를 하나만 세면 안 된다.
- marker group pool은 모든 열린 group의 유지 공간 합계와 한 번에 실행되는 최대 transient workspace를 미리 예약한다(1748–1762행). 모든 group의 transient 합계로 바꾸는 것도, group별 유지 공간을 최대 하나로 바꾸는 것도 현재 수명과 맞지 않는다.
- backdrop은 `19*pageBytes + 4096 + backdropReferenceLimit`를 pass1 이전에 예약한다(1767–1768행). witness도 `20*P + metadata`를 pass1 이전에 예약하고 finish 이후 해제한다(1867행 부근). 이들은 예약 상한이며 그 순간 해당 최대 작업이 동시에 실행된다는 뜻은 아니다.
- sparse pool은 그 시점 남은 공간의 절반을 최대 64 MiB까지 예약한다(1947행). 그 전에 future pair **visits**는 계산하지만(1918–1943행), future pair **peak bytes**의 공간을 확보하는 규칙은 없다. 따라서 sparse pool 선택 이후 발생하는 pair helper가 남은 절반보다 크면, 개별 helper 자체가 128 MiB 미만이어도 공유 reserve에서 거부될 수 있다.
- 첫 pass bitmap/source leases, 두 pass capture metadata, support retained, planner 결과, text masks 및 region retained도 resident에 남는다. `resident`에서 이름 있는 pool 합계를 뺀 잔여를 누수로 단정하면 안 된다. source lease는 끝의 cleanup에서 해제되며 native recipe 및 source/font 수명을 위해 유지된다.

## readonly 측정 파일과 실행

새 파일은 `tests/browser/mode2-marker-peak-diagnostic.test.mjs`다. 총괄만 허용된 샌드박스 밖 로컬 환경에서 다음을 실행한다.

```sh
fnm exec --using=.node-version pnpm exec node --test --test-concurrency=1 tests/browser/mode2-marker-peak-diagnostic.test.mjs
```

보존된 `synthetic-mode2-marker-consumer-normal.pdf`의 page2를 기존 full-form C3 테스트와 같은 scale 1 및 pinned replay로 관측한다. 독립 RGBA/omission oracle을 새로 입증하는 테스트가 아니라, 기존 실패의 예산 진입을 측정하는 진단이다. public fixture/로컬 자산만 허용하며 외부 요청과 pageerror는 실패다. 판정·반환값·예산·native 호출을 대체하지 않는다. 모든 source anchor는 정확히 한 곳이어야 한다.

출력 `PUBLIC_MODE2_MARKER_PEAK`에는 최근 reserve 64개, helper 직전 최대 256개, 최초 실제 shared reserve 초과를 담는다. 각 행은 요청 bytes, 호출 전 resident/maxPeak/peak, witness/backdrop/group/sparse 예약, sparse 실제 생존 여부, 활성 pair 수·peak 합계 및 최대 16개 pair의 정확한 paint ID/peak/probe 생존 여부를 담는다. helper 행은 원래 계산된 `roiArea/count/helperPeak`를 그대로 읽는다. reserve stack은 공개 가상 실행의 호출 위치를 구분하기 위한 것이다. 문자열·원문·폰트 데이터·실자료는 출력하지 않는다.

실패 시 실제 reserve 초과 행과 산술 부등식, 같은 resident/bytes를 가진 helper 직전 행을 요구한다. 외부 오류는 내부 `PDF_RASTER_LIMIT` 또는 기존 wrapper가 이를 scrub한 `PDF_TWO_PASS_PIXELS_NOT_VERIFIED`만 허용한다. 외부 오류 코드만으로 예산 원인을 추정하지 않는다. helper 도달 이전 실패, 환경 실패, 다른 오류는 이 진단의 성공으로 세지 않는다. 성공 시에도 helper 도달과 128 MiB 상한 유지 및 borrowed canvas 해제를 확인한다. 테스트 PASS는 추출/marker 성공을 뜻하지 않는다.

## 최초 native 실측과 오류 계층

총괄의 `work/p8-review/mode2-marker-peak-first-20261022.log`를 직접 재열람했다. 최초 실제 reserve 거부의 값은 다음과 같다(모두 bytes).

| 항목 | 값 |
| --- | ---: |
| maxPeak | 134,217,728 |
| 호출 전 resident | 128,351,042 |
| 남은 공간 | 5,866,686 |
| 요청 helperPeak | 6,300,724 |
| 초과량 | 434,038 |
| witnessPool | 15,925,550 |
| backdropPool | 66,164,896 |
| groupPool | 6,569,024 |
| sparsePool (live=true) | 14,692,672 |
| 당시 다른 live pair 수 / peak 합 | 0 / 0 |
| 해당 pair earlier/later paintId | 310 / 311 |
| 해당 pair roiArea / count | 1 / 1 |

해당 helper 직전 행과 실제 reserve 실패 행의 resident/bytes가 동일하고 reserve→probeBefore→beforeNative stack이 남았다. 따라서 **이 실패 지점**은 기존 동시 pair 때문이 아니라 새 helper 하나가 공유 잔여를 434,038 bytes 초과한 경우다. 다른 native 구간의 최대 동시 pair 수/peak를 0 또는 6,300,724로 일반화할 수 없다. 이름 있는 네 pool의 합은 103,352,142이며 남은 resident 24,998,900은 다른 정당한 유지 공간도 포함한다.

반환된 외부 오류는 `PDF_TWO_PASS_PIXELS_NOT_VERIFIED`였다. 최초 진단은 외부 오류가 반드시 LIMIT라고 가정한 assertion 때문에 실패했지만, 원래 reserve 초과 계측은 유효하다. 테스트는 원인 reserve와 공개 scrubbed code를 분리하도록 정정했다. 정정 후 native 재실행은 총괄에게 남아 있다. no-draw 보완은 이 full-form fixture의 현재 실패 원인으로 입증되지 않았다.

## 결과 분류와 예산 상향 없는 후보

1. **실제 동시 pair 공간 부족:** helper 직전 `resident + helperPeak > maxPeak`, 다른 활성 pair의 합계가 양수인지 본다. 원래 A–B/B–C 수명을 단축할 수 있다는 별도 증거 없이 겹침 비용을 제거하지 않는다.
2. **미래 공간 미고려:** sparse 예약은 성공했지만 다음 helper가 실패하고, 실패량이 sparse 예약과 관련되는지 수치로 대조한다. 최소 구조 후보는 planner의 고정 pair 목록에서 시작/끝 순서에 따른 최대 동시 helper 공간을 먼저 계산하여, sparse pool을 선택할 때 그 공간을 남기는 것이다. sparse 실제 최소 필요 공간까지 검증해야 하며, 모자란 pool을 주고 뒤 실패하는 것을 개선으로 부르지 않는다. 계산 자체의 visit/metadata 비용도 기존 장부로 청구해야 한다.
3. **보수적 workspace 중첩:** marker/group/backdrop/witness의 transient workspace가 pair helper와 동시에 실제 사용되는지 native 경계별 수명으로 확인한다. 서로 실행되지 않는 transient 구간을 별도 고정 예약 합계가 아닌 공유 workspace로 설계할 가능성은 있지만, 유지 이미지·receipt·source identity는 별개다. 새 pool·무상 대여·비용 삭제 없이 소유권과 재진입 차단을 증명하는 독립 선테스트가 필요하다.
4. **borrowed frame 중복:** pair helper 주석은 실제 D를 의도적으로 다시 예약한다고 명시한다(576–577행). 이를 제거하는 것은 관측 수정이 아니라 helper peak 계약 변경이다. 실제 backing store와 caller/helper 소유분을 분리한 증거, 오류/재진입/동시 probe 검증 전에는 중복 오류라고 단정하지 않는다.

## 미래 최대 동시 helper peak의 안전한 산출 제안

이는 후속 설계안이며 제품 변경 승인이 아니다.

1. 현재 planner가 고정한 각 pair의 pixel 목록으로 ROI와 count를 한 번 검증하고, 기존 `probeBefore`와 동일한 식으로 `H(pair)`를 계산한다. 기존 futurePairVisits의 ROI 순회를 함께 사용할 수 있다. 모든 곱·합·차는 안전한 정수여야 하며 새 metadata와 계산 visits는 기존 장부에 선청구한다. Unicode/bbox를 identity 근거로 사용하지 않는다.
2. manifest의 실제 paintId 순서로 sweep한다. 해당 paint의 시작 pair를 **먼저** 활성 합계에 더하고 최대치를 갱신한 뒤, 해당 paint의 종료 pair를 뺀다. 원래 코드가 beforeNative에서 next를 열고 afterNative에서 prior를 닫으므로 A–B/B–C의 순간 중첩도 이 순서로 포함한다. native failure로 조기 close될 가능성은 공간을 줄이는 근거로 쓰지 않는다. 끝의 활성 합계가 0인지 검사한다. 가능한 여러 pair를 단순 최대 하나나 모든 pair 총합으로 대체하지 않는다.
3. 이 최댓값 `futurePairPeak`를 sparse 선택 전에 가용 공간에서 남겨 둔다. 예를 들어 기존 선택 상한보다 늘리지 않으면서 `min(64MiB, floor(max(0, maxPeak-resident-futurePairPeak-futureCorePeak)/2))`를 후보로 삼을 수 있다. 단 `futureCorePeak`가 없으면 안전 보장이 아니다. 두 번째 run의 bitmap/capture 및 geometry/source-signature/native-transform 예약, text masks 등 아직 늘어날 비용도 별도로 상계해야 한다. 현재 실측은 이 추가 예약이 이미 발생한 시점이다.
4. `futureCorePeak`는 현재 첫 pass의 동일 immutable trace/metadata에서 정확히 재현 가능한 부분과 보수적 최대가 필요한 부분을 분리한다. 각 reserve 위치의 생존 구간을 그려 확정해야 한다. 근거 없는 여유 상수나 434,038만 뺀 특례를 넣지 않는다. sparse 자신의 실제 최소 필요 workspace도 유지해야 하며 둘이 안 들어가면 원래 fail closed를 유지한다.
5. 기존 helper의 실제 `reserve/release`는 계속 수행한다. headroom을 남기는 선택 계산과 실제 소비를 두 번 청구하거나, 반대로 headroom을 예약했다는 이유로 실제 비용을 누락하지 않는다. runtime의 helper 계산값이 계획값과 같은지 검증하며 수명·예외·guard 동작을 바꾸지 않는다.

필수 독립 선테스트는 ① A–B/B–C 같은 paint 순간 중첩, ② 여러 비중첩 pair, ③ 큰 ROI pair가 뒤에 등장, ④ sparse 최소 workspace와 계획 여유가 충돌하는 fail-closed, ⑤ second-run metadata 증가, ⑥ 안전정수/예산 한계와 실패 cleanup이다. full-form native 성공과 기존 marker/mode2 회귀도 모두 필요하다. 특정 pool을 원인으로 단정하거나 이번 관측만으로 성공을 약속하지 않는다. semantic anchor, no-draw, consumer 정확성 및 실제 25건 정상 경로는 별도 gate다.
