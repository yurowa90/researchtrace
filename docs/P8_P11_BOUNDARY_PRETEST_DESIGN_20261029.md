# P11 private clipped-alpha leaf 경계 선테스트 계약 제안

2026-10-29 / 읽기 전용 설계 / HEAD `7a4f2002e6962947de6d2e90831e6905298b50c3`.
산출물은 이 문서와 `tests/fixtures/record-extract/p11-boundary-pretest-proposal.mjs` 두 개다. 제품·저장소 테스트 수정, 브라우저 실행, 네트워크, 모델/하위 에이전트, CI, 커밋은 하지 않았다. 공개 가상 입력만 다루며 실제 자료 검증은 이 작업의 대상이 아니다.

## 1. 판단과 최소 범위

기존 P11의 `P11_WITNESS_LEAF_GROUPING_RED`를 그대로 유지한다. 적용 후보는 `observePageSupportCore`의 **clippedOnly && bounded-replay && end-start===1 && tiles!==full**인 private leaf뿐이다. 같은 leaf/capture와 같은 scratch canvas 안에서 배열상 인접하고, 각 height===1, x/width가 같으며 y가 바로 이어지는 canonical run만 최대 16행까지 묶는다. reference/adaptive, 일반 4채널 leaf/P1, 부모 mask/probe, finalFrontier, selectionQuota, 원문·font binding·witness 권한 판정과 한도를 바꾸지 않는다.

공식 과거 설계는 일반 leaf 중심이며 clippedOnly를 P11 동결 전 제외했다. 이번 범위에 그대로 포괄 적용할 승인이 아니다. `docs/P8_ROW_READ_GROUPING_DESIGN.md:28-37`, `docs/P8_ROW_GROUP_OPUS_DESIGN_20261023.json:185-198`의 조건을 새 P11 한정 계약과 대조해야 한다. 특히 일반 leaf의 기존 RED를 이번 작업으로 GREEN으로 만들지 않는다.

총괄 통지 `msg_79a320bf6e8f`(2026-10-29T11:40:37Z)는 고정 PDF.js 준비 후 resource 정책 6/6 PASS와 P11 마지막 leaf>1 genuine RED 재현을 보고했다. worker가 직접 브라우저로 확인한 결과는 아니다. 이 추가 근거도 기존 한도 변경의 필요성을 지지하지 않는다.

최소 실행 코드 제안은 **기존 helper만으로 가능한 4개 테스트**(root callback fault 2개, 정책 경계 128/129 2개)다. 기존 P11 1개는 수정 없이 별도 필수 게이트로 남긴다. 나머지 leaf-targeted fault·좁은 예산·18행·비병합·trailing close는 아래 계약과 adapter를 먼저 동결해야 하며, 이 문서가 브라우저에서 전제를 확인했다고 기록하지 않는다. 최소 4개만 통과해도 구현 전 안전 계약 전체를 충족한 것은 아니다.

## 2. 현재 근거와 source fingerprint

- 실제 root/branch/HEAD, 미커밋 변경, worktree 목록을 확인했다. 사용자 변경에는 손대지 않았다. Node v24.19.0 / pnpm 11.25.0을 확인했다.
- `page-support.ts` SHA-256: `6d6ff3a2ce265e6670afc1cdd1866e89ca84371f587be100848cdbae4e1566c1`. 이는 일반 leaf 선테스트의 옛 baseline 제품 hash(:28)와 같다. HEAD 이름이 달라도 source 동일성은 별도 확인했다.
- P11 테스트 SHA-256: `33781646e8180cafe76fe5935baf1a5854009c9a6fc7c61cef977798ee8aa826`.
- 일반 leaf 테스트 SHA-256: `f133066b92983d981d9c30d527035928640b4f6522a8c5615e790b90a94d7dbb`.
- 행 설계 MD SHA-256: `0509db8bef3cc5cfc4c3380c839ead59fb843599eb4cee9cefd57c3b5e4528d7`.
- Opus 설계 JSON SHA-256: `f803b74248c3043197f7c41287e8401cf4f2a7a45d04a3ee5828526ebaf6692d`.

핵심 위치:

| 근거 | 정확한 위치와 의미 |
| --- | --- |
| 기존 P11 정상·RED | `tests/browser/captured-group-witness-leaf-grouping-pretests.test.mjs:390-465`; independent/adaptive/native oracle, 162행, registry, bytes 89248, peak 89504, frozen eligible 399, reads 4240보다 감소, leaf h>1 |
| 현재 leaf 읽기 | `lib/trace/record-extract/page-support.ts:1168-1187`; 원래 leaf raster 이후 각각 read, bounded 행순서로 sort 생략 |
| canonical mask | 같은 파일:1309-1335; 높이1의 배열상 순서 있는 run, 공유 next 배열 |
| read 선청구 | 같은 파일:1021-1055; reserve→visit→read charge/close→native→pixel→finally |
| clipped 저장비 | 같은 파일:1093-1101; nonzero pixel당 8B. 일반 pass1의 16B와 구분 |
| 원 guard/정규화 | 같은 파일:790-847; active 검사, close의 check/descriptors, LIMIT 보존, 나머지 pixel error 정규화 |
| private 정책·인증 | 같은 파일:4099-4148; >128 bounded, cap16, owner/channel/width/height/capture 결합 |
| unknown | 같은 파일:3264-3266,4296-4316; witness 밖 unknown, 미관측0 주장 금지 |
| 회수 | 같은 파일:1473-1496,1619-1627,3603-3625,4320-4347; receipt revoke, 잔여 0, 외부 실패 전파 |
| 기존 공개 비용 제안 | `docs/P8_ROW_GROUP_OPUS_DESIGN_20261023.json`의 B2/B4/B5/B6 및 P4/P6/P7/P11; 실제 구현 승인과 구분 |

## 3. 계약상 보존할 내용

1. **원본 oracle**: actual/native independent RGBA, 각 capture의 독립 clipped alpha 픽셀 집합, 증가 순서·무중복을 검사한다. decoded groups는 independent와 adaptive control 양쪽과 같다. witness 바깥은 항상 unknown이며 clipped-only receipt에 unobserved support/opaque/clear 채널을 만들지 않는다.
2. **소유권과 폰트 경계**: registry의 channel/owner/size 및 모든 capture 연결을 확인한다. 기존 P11 registry hook은 첫 capture만 직접 확인하므로 확장 하네스에서는 모든 capture의 결합 결과를 boolean으로 수집한다. 새 가상 텍스트는 같은 native font/CTM/clip으로 원본과 독립 oracle를 그린다. 이 숫자 관측을 PDF FontFace/source-font 인증으로 사용하지 않는다. font binding 검사는 기존 상위 경계로 남는다.
3. **병합 전제**: 같은 contextId만으로 충분하지 않다. leafIndex/captureId/pass/clippedOnly와 raster 생명주기도 같아야 한다. 중간 다른 x run을 건너뛰어 y만 이어 붙이지 않는다. 부모의 공유 tiles를 수정하지 않고 lookahead는 길이 확인 뒤에만 수행한다.
4. **회계**: clippedOnly 사전선택은 `resident + (4+8)*w*h + 64 <= min(currentHighWater, peakLimit)`를 사용한다는 과거 B2의 임시객체 64B 계약을 우선 제안한다. 64B 객체를 없애는 설계라면 별도 검토로 비용식을 바꾸며 기대값만 내리지 않는다. 기존 reserve와 실제 read 청구는 여전히 수행한다. 탐색·산술·임시객체 비용을 청구한다. read 총 bytes/peak/retained/paint replay는 frozen baseline과 동일하며, native read 및 callback 횟수·visits는 달라질 수 있다.
5. **거부 후 처리**: reserve/native/callback 실패 후 작은 그룹으로 재시도, 환급, latch 초기화, 성공 receipt 발급을 금지한다. 그룹을 실행하기 **전** 여유가 없어서 원래 1행을 선택하는 것은 허용한다. source guard가 실패하면 후속 읽기뿐 아니라 다음 leaf 생성·paint도 금지한다. 자원 정리의 canvas width/height=0은 일반 paint 이벤트와 구분한다.
6. **최초오류**: 원 계약은 임의 callback Error 객체를 모두 그대로 공개하는 것이 아니다. `ROW_ALPHA_FAULT`는 :842-845/:1626-1627에서 `PDF_PIXEL_INK_NOT_VERIFIED`로 정규화된다. `PDF_RASTER_LIMIT`은 원 Error를 보존해야 한다. 새로운 재시도나 cleanup 때문에 이를 witness error/다른 오류로 바꾸면 안 된다. 객체 동일성은 브라우저 안에서 boolean으로 확인하고 DTO의 문자열 동등성과 혼동하지 않는다.
7. **scratch 신뢰 경계**: createElement/getContext를 계측하면 scratch 참조를 얻을 수 있으므로 절대 비노출이라고 주장하지 않는다(B6). 정수 한 개만 받는 정상 accounting callback 및 기존 native 방법을 전제로 하며, 행 사이 scratch를 임의 paint하는 전역 공격을 새로 지원한다고 하지 않는다. 관측 wrapper는 원 native 함수를 호출하고 반환 RGBA를 조작하지 않는다.

## 4. 기존 helper 즉시 분리 방법과 최소 4개 테스트

P11 파일:16-97의 before/after와 :98-400의 run/positive를 독립 `createWitnessHarness({root})` 형태로 옮기는 것은 **총괄의 향후 작업**이다. 현재 `.test.mjs`를 그대로 import하면 브라우저 hook과 원 P11이 자동 등록되므로 하지 않는다. 팩토리는 `start/close/run/positive`를 제공하고 root를 명시적으로 받아야 한다. 임시파일 위치에서 `../../`로 root를 추측하지 않는다. Vite/Playwright는 root의 기존 의존성을 쓰며 설치하지 않는다. 두 server의 control 차이, exact source anchor 검사, origin/work 차단, 계측을 import 전에 설치하는 순서, try/finally 복구를 그대로 유지한다.

향후 테스트 wrapper는 `before(h.start)`, `after(h.close)` 후 proposal의 `registerExistingHarnessPretests({test, run:h.run, positive:h.positive})`를 호출한다. 기존 P11 테스트 본문 :402-465는 기존 파일에서 그대로 실행하거나 별도 wrapper로 문자 그대로 옮겨도 **동일 assertions를 삭제·완화하지 않는다**. 원 P11을 현재 candidate 결과에서 생성하지 않는다. 새 helper를 추출한 뒤 frozen HEAD에서 original/extracted의 공개 결과·native/charge trace 동등성을 총괄이 먼저 확인한다.

최소 4개:

- `run(false,'throw','same-pass-batched',162)` 및 `run(false,'source-dispose','same-pass-batched',162)`를 실제 test body에서 호출한다. 각각 control 성공을 먼저 확인하고 accepted=false, no decoded/alphaRows/alphaStats/registry, physical/boxes 증가 중단, released=true, 예상 pixel error를 검사한다. 실패 경로 debt≥physical만 주장한다.
- 이 주입은 :295-303의 **alphaAttempts===2**다. W128×H64와 root readbackRows16이므로 두 번째 root chunk에서 발생한다. leaf fault라고 이름 붙이지 않는다. source-dispose의 정확한 오류 문자열은 정적 경로로 예측한 것이며 총괄 실행에서 먼저 확인해야 한다; 다른 값이 나오면 소스와 경로를 재검토하고 오류 집합을 넓혀 통과시키지 않는다.
- 128/129 각각 `independent`, control adaptive, product same-pass-batched를 실행한다. 128은 alphaInput.strategy=adaptive, 129는 bounded-replay, 둘 모두 rows=16 및 native oracle/registry/revoke가 같다. 128 adaptive에서는 원래 h>1 타일이 가능하므로 h===1 요구를 넣지 않는다. 129의 h<=16만으로 cap16이 실질적으로 시험됐다고 하지 않는다.

이 4개는 현재 HEAD에서 원래 통과할 가능성이 있는 안전 회귀다. 최적화 RED는 기존 P11이 제공한다. 모든 안전 반례가 기존 HEAD에서 RED여야 한다고 강요하지 않는다.

## 5. leaf를 실제로 겨냥하는 필수 adapter 확장

기존 run은 `faultAt`의 read index와 physical만 돌려준다. 모든 native paint/read, source 변경 여부, obs.stats(), retry, fresh recovery, 최초 오류 객체, trigger 횟수, 해당 read의 leaf/box를 추가 관측해야 아래 계약을 검증할 수 있다. 스칼라·공개 문자열만 반환하고 owner/receipt 객체를 테스트 권한의 대체물로 반환하지 않는다.

`pendingLeaf`는 :204-205에서 제공되지만 leafRole은 raster **뒤**에 설정된다. 따라서 no-native-after-fault는 `fillText` 카운트만이 아니라 문서 생성/캔버스 크기/native paint/read의 공통 event timeline이 필요하다. `__witnessLeafPeak`는 reserve 직전 hook이라 준비한 region을 알 수 있으나 callback은 바꾸지 않는다. exact-once 새 observation seam은 source hash에 묶어 독립 control과 비교한다.

| 반례 | 고정 trigger와 전제 | 필수 결과 |
| --- | --- | --- |
| leaf read throw | frozen 원래 trace에서 B2가 2행 이상 허용하는 최초 private leaf의 index/x/y/w를 먼저 고정; 해당 read의 consumeReadBytes에서 한 번 throw | native read 전 거부, pixel 정규화, 이후 paint/read 0, receipt 없음, 환급 없음 |
| leaf source-dispose | 동일 고정 좌표의 read callback에서 capture lease.dispose | 현재·후속 native 0, no receipt, cleanup 0 retained |
| resource callback | 동일 위치에서 특정 `Error('PDF_RASTER_LIMIT')` 한 개 throw | 그 Error 동일성 보존, 후속 probe/재시도 없음 |
| 첫 행 중 dispose | native read 종료 뒤 first nonzero pixel의 recordLeaf visit 직전에 한 번 source dispose; 그 픽셀이 대상 첫 행에 있음을 independent oracle로 선확인 | 이미 읽은 snapshot은 취소할 수 없지만 이후 native 0, partial output 공개 없음 |
| 마지막 그룹 descriptor tamper | 대상 마지막 그룹 첫 행 pixel callback에서 source context의 save own descriptor를 교체; active stamp는 live이고 closedGuard가 검출하는 사례임을 baseline으로 선확인 | 다음 leaf raster/create/paint 전에 original close가 거부. 마지막 그룹 추가 close 누락을 검출 |
| reentry | 대상 callback에서 동일 owner 관측 재진입 후 내부 에러를 잡아도 outer가 실패해야 함 | 성공 receipt 없음, 새 owner/새 capture의 후속 독립 관측은 정상 |

fault를 찾지 못하면 `SETUP_PREMISE_ABSENT`로 실패해야 한다. `h>1`인 candidate 결과만 보고 target을 고르면 frozen HEAD에서는 주입되지 않으므로, 좌표와 leaf identity를 **그룹 전 native trace**에서 고정한다. 별도의 `merged-native-throw`는 candidate h>1 필요 조건이므로 기존 HEAD에서는 병합 RED가 먼저이며 일반 fault gate의 대체가 아니다. 실패 후 retry는 원 observation을 거부하고, 새 observation은 정상인지를 별도로 검사한다.

## 6. exact / one-short 예산: 같은 이름의 다른 경계를 분리

### Read

기존 alpha bytes 89248는 그대로 둔다. public witness 전체 physical/debt는 before/control/omission read도 포함하므로 89248를 바깥 limits.readBytes에 그대로 넣으면 안 된다. 더구나 `page-support.ts:906`은 readBytes로 selectionQuota를 계산하므로 local cap 변경은 partition을 바꿀 수 있다.

먼저 원래 public limits를 유지한 채 shared consumeReadBytes callback에 별도 누적 gate를 두고, frozen 성공 전체 trace의 R을 cap으로 써 exact 성공과 R-1 거부를 검사한다. 실패 시 target request, 이전 accepted debt, callback 순서, native 전 admission을 기록한다. **R은 현재 candidate 성공값에서 계산하지 않는다**. alpha-only gate는 `__alphaEnter` 이후에만 계수하여 89248/89247로 기존 162행 fixture를 검사할 수 있다; private alpha 반환 전에 부족해 거부하고 후속 omission native가 없어야 한다. 이 방식은 planning 입력을 바꾸지 않고 read admission을 검증한다. callback의 거부 전 누적값은 증가시키지 않으며 이미 청구된 값을 환급하지 않는다.

바깥 public limits 자체의 exact 시험은 따로 frozen source에서 경로와 native 전제가 성립한 경우에만 동결한다. 변경된 planning 때문에 다른 단계에서 실패하면 “grouped leaf one-short 성공”으로 세지 않는다.

### Peak

두 가지 결과를 구분한다.

- **관측 전체 cap P/P-1**: frozen `obs.stats().peakBytes` 및 실제 resident reserve trace로 P에서 정상, P-1에서 실제 초과 reserve 전 `PDF_RASTER_LIMIT`을 검증한다. 현재 run은 witness stats를 반환하지 않으므로 adapter 확장이 필요하다. 89504는 alpha 내부 peak로 바깥 witness cap이 아니다. source:4089-4090의 alpha local 한도는 바깥 limit에서 다른 live 비용을 뺀 값이다.
- **병합 선택 envelope E/E-1**: `resident+12*w*h+64`가 기존 high-water 내면 h행을 선택할 수 있다. E-1로 **병합만** 부족하지만 기존 1행을 읽을 수 있으면 사전에 h=1을 선택하고 정상 수락해야 한다. 이 경우 거부를 기대하면 잘못된 테스트다. 이 실험을 위해 더 큰 peak를 부여하거나 product reserve를 우회하지 않는다. 공개 fixture 중 해당 숫자 관계가 baseline에서 실제 성립하는 경우를 고정하고, 그런 native 사례가 아직 없으면 전제 미확정으로 남긴다.

reserve 후의 fallback은 두 경우 모두 금지한다. cap P-1에서 실패 위치가 constructor setup에만 머물면 전체 mandatory peak gate는 되지만 leaf 저장 중 overflow gate의 대체는 아니다. readbuffer만 넣고 pixel 저장 8B를 빼는 naive 구현을 거부할 수 있는 폭/높이·resident 사례가 필요하다.

### Visit

source:790-826은 각 visit(count)에 active lease 수 L을 더하고 close에서 `2+closingVisits`를 청구한다. private witness는 source:4107-4114에서 이 회계를 항상 연결하므로, 바깥 accounting을 생략했다고 private accounting이 없는 것은 아니다.

current candidate의 `ok.visits-1`로 exact 기대값을 만들지 않는다. 먼저 frozen 원본 event trace, lease 수 L, closingVisits C, 구현 전 검토된 묶음 범위와 탐색 비용표로 V*를 독립 산정하고 검토자에게 고정한다. readbackRows가 지정된 현 경로에서 h개의 한 행 read가 한 그룹이 될 때, 픽셀 저장은 그대로라면 제거되는 read/close 기저 비용은 `(h-1)*(5+C+6L)`이다(:1027,1034-1037,1054 및 :820-826). 여기에 사전탐색·산술·임시객체·추가 guard 청구를 더해야 한다. 이것은 전체 V*가 아니며 회원/상위 witness 작업은 별도로 포함한다.

**미해결 차단점**: 과거 설계는 lookahead 1단위와 임시객체 비용을 요구하지만 이번 private 후보의 모든 산술/loop 청구 시점 및 마지막 그룹 close의 정확한 비용표는 아직 확정되지 않았다. 이 상태에서 임의 숫자로 V*를 채우지 않는다. 총괄·Opus가 비용표/immutable manifest를 먼저 동결한 뒤 V* exact 성공 / V*-1 `PDF_RASTER_LIMIT`, 마지막 요청 총량, 원 Error 동일성, no later native를 검사한다. fragmented 입력의 visit 증가도 포함한다. 이 검증이 없으면 P11 성능 RED 하나만으로 구현 허용하지 않는다.

## 7. 16행과 비병합을 보장할 native 가상 fixture

기존 8px `M`만으로 16행 상한을 충분히 시험했다고 볼 수 없다. 새로운 가상 입력은 fillRect로 텍스트를 대체하거나 fake clipped DTO/캔버스 RGBA를 주입하지 않고 **native fillText와 clip**으로 만든다.

제안 전제 수집 절차: W256×H192, `96px monospace`, 검정 `H`를 (32,128)에 그린 독립 투명 canvas를 원 native getImageData로 읽는다. opaque glyph 내부에서 최소 4열×18행 연속 직사각형이 있는지 검사하고, row-major 최초 좌표를 선택한 뒤 공개 fixture 좌표로 동결한다. 그 영역이 없거나 font/browser가 바뀌면 SETUP 실패이며 폰트·좌표를 candidate에 맞게 자동 바꿔 통과시키지 않는다. font/브라우저 버전, glyph/CTM/clip, 독립 RGBA/alpha 및 ungrouped trace를 총괄이 고정한다. **이번 worker는 이 native 전제를 실행·확인하지 않았다.**

동결된 glyph 내부 좌표 (x0,y0)의 정수 Path2D clip을 사용한다. 129개 이상의 진짜 capture를 만들며 각 capture 자체의 독립 transparent raster도 별도로 얻는다. full source page는 기존 white opaque 배경과 실제 native paint/append/mirrorState 순서를 유지한다. 반복 capture 때문에 witness difference가 unknown인 그룹을 억지로 witnessed로 바꾸지 않는다; 독립 omission oracle와 일치하면 된다.

| 장면 | clip과 실제 관측 전제 | 검사 |
| --- | --- | --- |
| tall18 | 내부 1열×18행 stripe. 각 행 native alpha>0, parent canonical mask가 동일 x/w의 18개 인접 높이1 run, B2가 h16을 허용해야 함 | 최대16, 적어도 h16 1개와 잔여2행 읽기. source 순서/bytes/peak 동일. read 기대값은 candidate에서 생성하지 않음 |
| gap | (x0,y0,1,1), (x0,y0+2,1,1)의 clip union | 빈 y0+1을 건너뛰어 합치지 않음; independent clip loss 존재 |
| widthStep | 위 1열×1행, 다음 2열×1행의 clip union | 같은 x·연속 y여도 폭 다르면 합치지 않음 |
| intervening/twin | (x0,y0,1,2)와 (x0+2,y0,1,2)의 clip union | 같은 x의 다음 y가 있어도 배열에 다른 run이 끼면 합치지 않음 |
| capture boundary | 서로 다른 capture 2개가 같은 stripe를 공유하거나 인접한 행을 가짐; 각각 별도 raster canvas ID를 trace | 한 capture의 마지막 행과 다음 capture 첫 행을 합치지 않음; geometry 동등성을 ownership으로 쓰지 않음 |

모든 장면에서 native clip mask와 실제 parent mask를 별도 확인한다. 독립 glyph oracle만으로 canonical mask가 의도대로 나왔다고 단정하지 않는다. shared tiles를 형제들이 읽기 전/후 동일한지 확인하고 Array.prototype 경계 밖 getter는 호출0이어야 한다. 일반 leaf fixture의 fillRect/gap/widthStep 구조를 참고할 수 있으나 그대로 private text-only 경로에 넣으면 source:1001-1004에서 거부하므로 재사용하지 않는다.

proposal의 `assertFrozenLeafCoverage`는 candidate read를 단일 행으로 펼쳐 **동결 원본 trace의 순서/캡처/캔버스/폭/좌표와 비교하는 검증기**다. 원하는 양성 grouping을 생성하는 coalesce 구현이 아니다. parent/root read는 그대로 비교한다. 이 coverage 검사만으로 maximal grouping/peak/전체 native 이후 오류를 입증하지 않으며 tall18과 기존 P11 성능 단언이 별도로 필요하다.

## 8. 총괄에 넘길 차단 항목과 검증 기록

실제 API와 제안 API를 다음과 같이 구분한다. 총괄의 `msg_297688152c96` 요청에 따라 여기서 설계 범위를 더 확장하지 않는다.

| 함수/API | 존재 여부 | 입력·hand-expected·누락 preflight |
| --- | --- | --- |
| 기존 `run(control,fault,strategy,tokenCount)` | P11 파일:98에 존재하나 export 아님 | `(false,'throw','same-pass-batched',162)` / `(false,'source-dispose',...,162)`; stopReads=1, accepted=false, error=`PDF_PIXEL_INK_NOT_VERIFIED`, 이후 read 0. native 오류 정규화 확인 미실행 |
| 기존 `positive(r)` | P11 파일:390에 존재하나 export 아님 | full=true, 실제 clip 손실, debt=physical, released=true. 독립 helper 추출 동등성 미확인 |
| `createWitnessHarness({root})` | **미존재**, 향후 추출 제안 | start/close/run/positive의 수명 관리와 root 의존성 해결이 먼저 필요 |
| proposal `registerExistingHarnessPretests` | 산출물에 존재 | 실제 run을 주입하면 4개 test 등록. 아무 브라우저 hook을 자체 시작하지 않음; 현재 파일을 node --test로 실행하는 방법은 제공하지 않음 |
| proposal `assertFrozenLeafCoverage` | 산출물에 존재 | 원 baseline과 실제 trace를 비교; 필요한 chromium/contextId/leaf identity baseline 수집 미완료 |
| proposal `assertRefusalTrace` | 산출물에 존재, **현재 run 반환값과 호환되지 않음** | events/fault/nativePremise/retry/sourceUnchanged/retained/최초 resource identity 등 새 계측 필요. absent를 true/0으로 채우지 않음 |
| proposal `assertFrozenBudgetPair` | 산출물에 존재, **현재 run을 바로 적용할 수 없음** | independently frozen cap과 exact/short trace 필요. visit cap 숫자는 미정이고 peak cap은 witness stats 수집 필요 |
| 제품 `beginCapturedGroupWitnessObservation` | page-support.ts:3267에 존재 | 공개 limits/accounting 사용. 새 private API/export를 만들어 검증을 우회하지 않음 |

구현 전 최소 필수: (a) 기존 P11 RED 그대로, (b) 최소 4개 회귀의 native 전제 확인, (c) leaf-targeted throw/dispose/resource와 마지막그룹 descriptor guard, (d) read exact/short 및 peak 두 종류의 구별, (e) 독립 V* 비용표/visit exact-short, (f) tall18·gap·widthStep·intervening·capture 경계의 immutable native baseline. 기존 generic P1 분기는 비활성 상태로 남겨야 한다.

완료한 검증은 공개 5개 파일 해시·source/계측 전제 확인과 proposal의 JS 구문/읽기 전용 계약 검사다. 브라우저 관측, 새 fixture 전제, fault 실제 코드 경로, 위 비용 manifest 생성, RED 커밋, Opus 승인, 구현은 **미실행**이다. 새로운 양성 grouping 결과나 baseline 파일은 생성하지 않았다. proposal은 독립 helper 추출 후 쓸 실제 test body 4개와 향후 adapter validator를 제공하지만, 미구현 adapter를 PASS/skip으로 숨기는 standalone E2E 러너는 제공하지 않는다.

계약 검사 명령(브라우저 미실행):

```sh
node --check tests/fixtures/record-extract/p11-boundary-pretest-proposal.mjs
node tests/fixtures/record-extract/p11-boundary-pretest-proposal.mjs --check-contract ~/orca/workspaces/researchtrace/trace-p8-source-font-pretests
```

두 명령은 실제 exit 0이었다. 계약 검사 출력은 `staticOnly=true, filesChecked=5, nativeExecuted=false, frozenPositiveGroupsGenerated=false, pendingNativeContracts=8`이었다. 이는 JavaScript 구문과 파일/source 전제만 확인한 결과이며 4개 브라우저 회귀가 통과했다는 뜻이 아니다.

공식 Opus 대조와 총괄의 실제 RED 확인·선테스트 커밋 후에만 private 후보 구현으로 넘어간다. 현재 자료만으로 새 전체 경계 검증이 준비됐다고 선언하지 않는다.


## 후속 실행 기록 · helper 추출과기존4회귀

이문서의앞부분은읽기전용제안시점기록이다. 2b12568 뒤총괄/Sol이기존native helper를순수분리하고새wrapper에4개회귀를등록했다. 원P11본문2311바이트와SHA256은동일하고run/positive/start/close의TS5.9.3 AST는추출전기준과동일하다. 역사적FROZEN.p11Hash를새파일해시로덮어쓰지않고동결본문·함수AST를추가검사해현재CLI는정적7파일을확인한다.

총괄의샌드박스밖native결과는4PASS/원래P11묶음요구1RED다. 4PASS는root callback fault2개와128/129정책경계다. leaf전용fault·18행·정확예산등미완료8계약이나구현승인으로확대하지않는다. [실행근거](P8_P11_HARNESS_VALIDATION_20261029.json).
