# Pass1 작업 공간을 먼저 고려한 sparse pool 선택

공개 코드만 검토한 설계다. 제품·테스트 변경 및 native 검증 기록이 아니다. 총괄 전달 최초 실패는 bridge read의 reserve에서 요청 2,003,960, resident 266,506,195, maxPeak 268,435,456으로 74,699 bytes 부족했다. 이 실패는 sparse.finish의 borrowed-frame 부족과 다른 단계다. 실제 25건의 24 TEXT/1 LIMIT/0 accepted도 총괄 전달 상태이며 이 설계로 해결됐다고 보지 않는다.

## 현재 비용과 공백

경로 `lib/trace/record-extract/two-pass-pixel-bridge.ts`의 현재 의미 기준으로 대응한다(후속 finishAccounting 변경에 따라 행은 이동할 수 있다).

| 위치 | 실제 작업과 현재 계약 |
| --- | --- |
| 277–278 | 이미지 허용 시 imageSnapshotPool=32MiB, maxPeak=128MiB+128MiB. 이미지 없는 기존128MiB 및 read512MiB는 그대로다. |
| 668–683 run 시작 | geometryCallPool을 source operator별로 합산하고 `pageBytes + imageSnapshotPool + geometryCallPool + rawTextEntries*2048`를 pass마다 reserve한다. pass0 예약이 끝났다고 pass1 비용이 사라지지 않는다. |
| 479–496 read | 실제 읽기 직전 readBytes 및 live frame bytes를 청구한다. 정상 반환된 frame은 caller가 해제할 때까지 resident에 남는다. |
| 800–830, 908 이후 | pass1 support tile의 before 프레임들을 모아 보유한 채 after 프레임도 읽는다. tile metadata/occupied set 및 backdrop 추가 pixel도 공간을 쓴다. 따라서 단일 read 최대치만 남겨도 전체 hook peak를 보장하지 않는다. |
| 2030–2066 부근 | helper 동시 최대 예약은 먼저 확보한다. sparsePool은 남은 공간 절반(최대64MiB)에서 helper가 있으면 pageBytes를 빼는 heuristic이다. run1 고정 예약·text sideband·hook 최대 임시공간을 명시적으로 제외하지 않는다. |
| sparse 생성 직후 | text bitset 두 개와 paint당32+8 bytes를 추가 예약한다. 이후 pass1 수행 후에야 helper/group/backdrop 등이 해제된다. |

## 최소 단계안

1. **고정 비용 계산 재사용:** run이 쓰는 geometryCallPool 산식을 하나의 순수 내부 계산으로 정리하고 동일 captured operators/rawTextEntries로 pass1 계획과 실제 run 예약에서 재사용한다. 기존 constructPath/setGState/pen 산식·상한을 바꾸지 않는다. 별도 source 순회를 추가하면 그 실제 작업의 기존 적합한 장부 청구도 필요하다. 가능하면 pass0에서 이미 계산한 불변 합계를 보관하여 재순회를 피한다. source 검증이나 원래 native 비용을 대체하지 않는다.
2. **pool 선택 직전의 잔여를 분리:** `available = maxPeak - resident`. 이미 resident에 들어간 group/backdrop/helper는 다시 빼지 않는다. 아직 실행하지 않은 pass1 fixed 비용을 F, sparse 이후 sideband를 T=`2*ceil(WH/8)+40*paintCount`, 별도 미예약 native/read scratch 계획을 H로 둔다. 각 항·합계는 비음수 안전 정수여야 한다.
3. **기존보다 커지지 않는 pool:** 현재 식으로 구한 oldPool을 유지하고 `newPool = min(oldPool, max(0, available-F-T-H))`로 제한한다. F+T+H 자체가 available을 넘으면 필수 작업 계획 불가로 LIMIT다. 작은/0 pool은 sparse 생성의 기존 manifest 최소공간 검사에서 여전히 거부할 수 있다. oldPool에 포함된 helper용 pageBytes 감산을 H에서 무조건 또 빼는 식으로 누적하지 않는다. oldPool 제한과 독립적인 전체 F+T+H 요구를 두 조건으로 비교한다.
4. **이중 청구 방지:** 최소안은 위 계산을 headroom 선택 조건으로만 사용하고 F/T/H를 resident에 가산하지 않는다. 실제 run/read/sideband reserve는 기존 위치에서 수행한다. 이것은 강제 격리된 reservation lease가 아니라 admission 계획이므로, 이후 예측하지 않은 metadata가 여유를 소비하면 기존 실제 reserve에서 거부한다. F/T/H를 실제 선예약으로 바꾸려면 별도 소유 lease 및 consume 계약이 필요하다. 그 경우 기존 reserve에 선예약분을 다시 더하면 안 되므로 이번 최소안과 섞지 않는다.
5. **sparse 용량과 동시 peak를 함께 평가:** pool 감소는 sparse push의 latest/origins/assessment 보유 또는 finish 비교를 먼저 막을 수 있다. 전체 정상 성공을 보장하지 않는다. 기존 fixed sparse push 한도를 우회하거나 모든 push에 extra accounting을 확대하지 않는다. finish 전용 추가 예약 설계는 후속 별도 단계이고 pass1 도중의 부족을 해결하지 않는다.

## H를 정하는 데 필요한 구분

최소 H=pageBytes는 full-page read 하나의 공간만 보장한다. 이 값으로 전체 pass1 headroom 보장이 됐다고 표현하지 않는다. support가 이미 있으므로 각 paint의 실제16×16 occupied tile 합계로 before+after 최대 동시 bytes와 tile/header/occupied envelope를 계산하는 보수적 계획이 가능하다. 이 계획 순회 자체도 선청구하며 private support를 재사용한다. backdrop outside-tile 추가분, pass1 임시 trace 문자열, native node/capture metadata와 동시에 살아 있는 helper는 별도 비용이다. helper는 이미 전역 reserve된 경우 H에 재포함하지 않는다.

추가 총괄 관측에서 pageBytes=2,003,960으로 요청과 정확히 같고, pass1 시작 resident=226,820,515에서 실패까지39,685,680 증가했다. 일반 support tile 한 개(최대1024 bytes)의 문제가 아니다. `run(1)` preamble afterGeometry의 `initial=read(context,0,0,width,height)`(기존1200행 부근)를 우선 대상으로 삼는다. 정확 caller stack은 별도로 확인하되, 최소 선회귀는 **pass1 fixedstart와 초기 full-page scratch pageBytes를 동시에 남기는 계획**으로 좁힐 수 있다. 초기 프레임은 검사 뒤 finally에서 반환되므로 이 H는 영구 보유량이 아닌 해당 단계의 peak다. 후속 final/tiles의 동시수명 보장까지 확대해 주장하지 않는다.

## 다음 공개 native fixture와 판정 기준

- 공개 가상 fixture에서 imagesEnabled=true, 같은 해상도·유한 geometry/operator 규모·충분한 support를 구성하되 실제 원문 형태를 복제하지 않는다. 최초 요청 단계가 같은지 확인하기 전에는 대표 실패 재현이라고 부르지 않는다.
- 원문 없이 pool 선택 직전 resident, old/newPool, F/T/H, helper/group/backdrop, run1 고정 예약 전후 resident, 최초 실패 read의 호출 위치·폭높이·bytes, pending before/after 합계만 관찰한다. 문자열·glyph·PDF byte는 기록하지 않는다.
- **진짜 RED:** 기존 코드에서 해당 pass1 read reserve가 먼저 LIMIT이고, sparse 생성/push·source/native 전제가 정상임을 확인한다. 새 코드에서 같은 검증과 원래 read를 끝내는 양성을 기대한다. sparse push가 대신 실패하면 개선 완료가 아니라 자원 스케줄이 여전히 불가능한 결과다.
- F/T/H 산식과 실제 예약 항이 일치하는 숫자 단위 회귀, 이미지 off/on, helper0/유, 안전정수·정확경계/1 byte 부족, pool이 oldPool보다 커지지 않음, 기존 default 정상 출력·거부·cleanup 회귀가 필요하다. 고정 비용을 이름만 바꿔 실제 장부에서 제거하지 않는다.
- 전역128/256MiB·read512MiB·모든 판정 유지. 여유가 부족하면 LIMIT와 cleanup을 유지한다. 정상 fixture 성공도 실제25건 필드 대조나 기존 TEXT 오류 해결을 대신하지 않는다.

우선순위는 read 호출자의 정확한 lifetime 확인과 F/T의 재사용 가능한 계획이다. H를 임의 배수로 크게 잡거나 sparse pool을 무조건 늘리는 안은 이 설계에 포함하지 않는다.


## 후속: native prelude의 실제 구간 peak 재사용

첫 F/T/read만의 구현은 공개 native에서 pool 계획 조건은 만족했지만 preamble 전 실패했다. glyph observer는 별도 bitmap을 생성 전에 lifetime accounting으로 예약하고, native tracker는 설치·stack·node·capture 비용을 추가한다. 37b18a1은 첫 pass에서 독립 관측한 native prelude와 initial read까지 남겨야 하는2건 genuine RED다.

후속 최소안은 run0의 F 실제 reserve 직전 resident를 기준으로 시작하고, 각 원래 reserve 이후 resident의 구간 최대를 기록한다. 초기 white-frame read 검증과 finally 반환까지 마친 뒤 `preludeExtraPeak = intervalPeak - baseline - F`를 고정한다. 계획은 F+T+preludeExtraPeak이며, canvas/read가 이미 이 값에 포함되므로 pageBytes를 다시 더하지 않는다. 전체 run0 종료 retained나 기존 전역 peak는 사용하지 않는다. 본문 glyph의 후속 보유량을 과도하게 전부 넣지 않는다.

미관측·불안전 정수·음수는 거부하고, 실패/취소 시 측정 상태를 정리한다. 고정 헤더 상수나 caller override는 없다. pass1 실제 reserve/release·source/native 서명·픽셀 검증과 기존 상한을 그대로 유지한다. 이 값은 같은 source 준비 구간의 admission 추정이며, pass1 전용 작업이나 실행 차이로 이를 넘으면 원래 실제 예약이 계속 LIMIT를 낸다. 전체 정상 성공 보장으로 표현하지 않는다.
