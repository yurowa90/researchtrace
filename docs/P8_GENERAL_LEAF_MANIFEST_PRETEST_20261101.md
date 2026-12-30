# 일반 P1 전체 방문 manifest 선 테스트 계약 · 2026-11-01

이 문서는 총괄이 지정한 `207714b` 작업 상태를 입력으로 한 Astra 1회차 독립 설계다. 구현자는 별도이며, 제품 구현·전체 manifest 구현·후보 native 통과를 뜻하지 않는다. [공식 계약](P8_GENERAL_LEAF_PRETEST_CONTRACT_20261101.md), [관측 계획과 하네스 상태](P8_GENERAL_LEAF_MANIFEST_PLAN_20261101.md), `tests/fixtures/record-extract/p1-independent-leaf-plan.mjs`, `tests/fixtures/record-extract/p1-frozen-browser-harness.mjs`, `tests/browser/p1-frozen-manifest-premises.test.mjs`를 입력으로 사용한다. 기존 선 테스트·frozen gzip·제품·P11·한도를 수정하지 않는다. 수정·재검토 최대 2회 규칙을 유지한다.

## 1. 증거와 적용 범위

전체 manifest는 성공한 무오류 frozen 실행의 외부 accounting callback 순서를 미래 일반 P1 계약에 맞게 합성하는 순수 oracle이다. 후보의 callback이나 결과에서 기대값을 역산하지 않는다. 원 trace의 `type/n` 숫자 패턴으로 read·pixel·close를 탐색하지 않는다. 실제 audit 경계, 원소스의 호출 순서, 실제 `visitProbe.count/L/C`, native geometry를 연결해 먼저 분류하고 그 뒤 숫자를 검증한다.

원소스는 압축 해제 SHA-256 `6d6ff3a2ce265e6670afc1cdd1866e89ca84371f587be100848cdbae4e1566c1`인 `tests/browser/fixtures/p11-page-support-frozen-6d6ff3a2.ts.gz`다. 아래 줄은 이 동결 TS의 줄 번호다.

| 근거 | 원소스 위치 | 합성에 필요한 사실 |
|---|---|---|
| visit / track / close | 790–840 | visit마다 실제 L 추가, read callback 뒤 close, close는 visit(2+C) |
| read | 1021–1057 | entry → 선택적 chunk-loop → row scan → pixel scan → native boundary → 선택적 read/close → native → pixel callbacks |
| store / recordLeaf | 1087–1117 | pass0 조기 return과 clippedOnly 조기 return도 성공 pixel span의 끝 |
| 일반 partition leaf | 1166–1176 | 빈 tiles는 raster 이전 return, raster 뒤 try 안 read loop, finally에서 canvas 해제 |

`leaf.ready`는 raster가 끝난 뒤 try 안, `leaf.readsEnd`는 마지막 read가 끝난 뒤 canvas finally 이전, `leaf.exit`는 free 뒤다. T0는 ready에, T3는 readsEnd에 대응한다. leaf 준비/raster와 해제 뒤 작업, parent probe와 마지막 전체 close는 이 교체 구간 밖에 남긴다. 같은 maskId를 부모 관계로 해석하지 않는다.

입력은 공개 가상 장면만 사용한다. 총괄이 수집한 sparse-both-e0 / sparse-visits-e0 / sparse-off-e0 / mixed-both-rb4 / tall-both-rb16은 원본 관측 자료다. 최초 3종의 첫 leaf를 설계 중 직접 대조했다. 다른 장면의 전제와 전체 합계는 구현 검증에서 각각 확인한다. 임시 capture 경로를 저장소 테스트의 암묵적 의존성으로 만들지 않는다. 새 공개 fixture가 필요하면 provenance와 압축/해제 hash를 함께 동결한다.

## 2. 입력과 반환 계약

합의된 인터페이스는 `buildP1VisitManifest(reference)`다. 아래 필드명과 주소 의미를 유지한다.

- 입력에는 `charges`, `audit.events/visits/leaves/reads/pixels/native`, 성공 여부와 auditStatus, accounting mode, readback 의미, source/helper/scene/browser/transform/dependency provenance가 필요하다. mode/partitionStrategy/page bounds도 명시하거나 검증된 fixture의 실행 설정으로 연결한다. 지원하지 않는 metadata는 기본값으로 추정하지 않는다.
- `charges`는 전체 미래 callback 배열이다. 보존하는 항목은 원 입력의 `charges[j]` 객체 자체를 넣는다. synthetic 항목만 새 `{type,n,thisOk:true,argc:1}` 객체로 만든다. 원 객체에 tag를 추가하거나 clone하지 않는다.
- 별도 동일 길이 `origins`에 `{kind:'original', ordinal}` 또는 `{kind:'synthetic', leafId, pass, index, groupOrdinal, rowIndex, stage, ...}`를 둔다. header stage는 entry/chunk-loop/scan-rows/scan-pixels/native-boundary/read/read-close로 구분한다. T1에는 inspectedRowIndex, T2에는 runLength를 연결한다.
- `leafPlans`에는 원 `[start,readsEnd)`와 output 범위, eligibility, L/C와 그 probe 주소, e/q/cap, 원 readIds, groups, 원 pixelIds, delta를 보존한다. off의 L=C=0은 계산용 값이며 관측된 lease 상태라는 뜻이 아니다.
- `totals`는 원/합성 visit 합, read byte 합, visit/read callback 수, native read 수 예측, 각 차이를 별도로 반환한다. `coverage`는 원 ordinal별 보존/제거 분류와 원 pixel span별 output 대응을 담는다. native 호출 수와 read accounting callback 수를 혼용하지 않는다.
- 원 origin의 `ordinal`은 원본 charge 배열 주소다. 합성 결과에서의 주소는 `charges`/`origins` 배열 위치이며 원본 `ordinal`과 구분한다. synthetic의 `index`는 capture index, `groupOrdinal`은 해당 leaf의 group 순번이다. stage 발생 순번과 byteStart 등 세부 주소도 해당 stage에 연결한다. 누적 visits/readBytes는 각 callback 전후를 별도로 계산한다. 이를 실제 실패 시 committed budget으로 부르지 않는다. 현재 입력은 성공 무오류 trace다.

배열 길이·주소·합·곱은 음이 아닌 안전 정수 범위를 검사한다. 산술 overflow, sparse array, 미지원 enum, 잘못된 pass/alpha/box는 SETUP 오류다. 입력을 변경하지 않는다.

## 3. 합성 전 완전성 검증

해시 검증은 동결 자료의 출처를 확인하고, 구조 검증은 경계와 내용의 일관성을 확인한다. 둘 다 필요하다. hash만 바꿔 재서명한 외부 입력을 자동 신뢰하지 않는다.

1. `accepted===true`, audit 오류 없음, source/native hooks 활성, faultInjection=false와 검증된 provenance를 요구한다. native attempt/return이 같은 op/context/canvas/box 및 실제 순서로 대응하고 throw가 없어야 한다. read 반환 marker 없는 trace를 finally의 chunk.exit만 보고 성공으로 취급하지 않는다.
2. audit event ordinal은 0부터 빠짐없는 순서, chargeOffset은 단조 비감소이고 범위 안이다. 이벤트의 prefix visitTotal/readTotal은 원 charges의 prefix 합과 맞아야 한다. `audit.visits.ordinal`은 **charge ordinal**이고 `audit.events.ordinal`은 **event ordinal**이다. 둘을 혼용하지 않는다.
3. 모든 visit charge에 정확히 하나의 visitProbe 및 audit.visits 레코드가 대응해야 한다. count/L/C, 현재 leaf/read/pixel scope가 일치하고 `n=count+L`, `thisOk===true`, `argc===1`이다. read charge는 해당 chunk의 read header 위치에서만 허용한다. off는 charges/visit probes가 비어 있어야 한다.
4. 이벤트를 stack/state machine으로 순회한다. leaf.ready → read.enter → chunk.beforeReserve → native attempt/return → chunk.nativeReturn → pixel.begin/end 반복 → chunk.exit → read.exit 반복 → leaf.readsEnd → leaf.exit를 원 이벤트/native 배열의 연결 정보로 검증한다. native 이외 draw 등의 원 이벤트도 순서를 유지한다. leaf 밖 read는 허용하되 그 안의 parent callback을 recordLeaf라고 추정하지 않는다.
5. ID는 유일하고 연결 배열은 누락/중복/고아가 없어야 한다. read.leafId/rowIndex/context/canvas, pixel.readId/leafId/chunkOrdinal/pass/index가 실제 열린 scope와 일치해야 한다. 여러 leaf가 같은 capture `index`를 가질 수 있으므로 leafId를 index로 대체하지 않는다.
6. leaf의 readIds는 실제 등장 순서와 같고 비어 있지 않다. 첫 read.start=leaf.start, 인접 read.end=다음 read.start, 마지막 read.end=readsEnd다. 성공 leaf 경계는 start≤readsEnd≤end이며 교체 구간끼리 겹치지 않는다. 부모 read는 leaf 구간에 중첩하지 않는다. 빈 tiles는 원소스에서 ready 전 return하므로 빈 eligible leaf를 만들어 T0를 과금하지 않는다.
7. 모든 read/chunk에는 성공 끝 경계가 있고 geometry와 bytes=4wh, offsetY, byteStart 연속성, 전체 stats.readBytes가 일치한다. 각 read는 같은 x/w의 연속 chunk이며 rows 제한과 마지막 잔여 높이를 확인한다. 원 tile h>1은 chunk들을 합쳐 원 tile 높이를 복원하되 이를 h1 타일 여러 개로 바꾸지 않는다. admission은 read.enter의 실제 resident/peak/limit이고 0≤resident≤peak≤limit이다.
8. leaf의 pixel spans는 각 chunk.nativeReturn 뒤 원 호출 순서로 연속하며 마지막 span.end=chunk.end다. pixel이 없으면 nativeReturn=chunk.end다. chunk header/픽셀 사이 또는 pixel 사이/끝에 분류되지 않은 charge 하나라도 있으면 거부한다. read.exit와 마지막 chunk.end도 일치한다. leaf 밖 parent read의 payload는 원 read span 전체로 보존하므로 recordLeaf의 pixel 완전성 규칙을 적용하지 않는다.
9. accounting on에서 한 leaf의 모든 probe L/C는 일정해야 한다. visits-only의 C도 probe에서 읽는다. close 호출이 없다는 이유로 C=0, paint 수로 C 추정, 다른 leaf의 L/C 재사용은 금지한다. 변동이면 현재 planner 계약 밖이므로 SETUP 거부한다.
10. readback의 `e`는 실제 값이 undefined인지로 정한다. 직렬화 DTO의 `{own:true,value:null,e:0}`은 하네스가 undefined를 표현한 명시적 인코딩이지 제품에 null을 전달한다는 뜻이 아니다. e=0을 own=false로 제한하지 않는다. e=1은 page height 안의 양의 정수 값이어야 한다. mode/e/실제 header 간 불일치는 거부한다.

accounting off에서는 모든 span이 `[0,0)`일 수 있다. 이는 overlap 오류가 아니다. ID와 event 순서로 nesting/연속성/완전성을 판단한다. 0 길이 span을 임의 정렬하거나 deduplicate하지 않는다. 이 모드에서도 원 pixel 레코드 순서와 원 native geometry의 검증은 생략하지 않는다.

## 4. 원 read와 pixel 분류

한 chunk만 있는 read의 원 header는 `[read.start, chunk.nativeReturn)`다. 원소스 순서에 따라 다음을 검증한다. V(k)는 실제 charge가 `visit(k+L)`, R(b)는 `read(b)`라는 뜻이다.

| 모드 | 한 chunk의 완전한 header 순서 |
|---|---|
| both | V(1), e=1이면 V(1), V(h), V(w·h), V(1), R(4w·h), V(2+C) |
| visits-only | V(1), e=1이면 V(1), V(h), V(w·h), V(1) |
| off | 외부 charge 없음 |

첫 V(1)은 read entry, e=1의 V(1)은 chunk loop다. 다중 chunk 원 read는 entry 한 번, 각 chunk마다 loop/scan/native/read-close 순서다. read.enter→beforeReserve 경계와 각 chunk의 beforeReserve→nativeReturn 경계를 따로 검증한다. 마지막 close는 native 이전이지 pixel 이후가 아니다. 이 분류는 source order와 probe로 확인하며 n 값으로 경계를 찾지 않는다.

`pixel.begin/end`가 가리키는 원 charge slice를 보존 단위로 삼는다. 일반 pass0은 V(1),V(1), pass1은 여기에 조건부 store V(1) 하나가 붙을 수 있다. clippedOnly는 V(2) 하나다. off에는 charge가 없지만 pixel 레코드는 남는다. pass1의 제3 store는 실제 method/composite와 alpha 전제가 연결된 경우에만 semantic assertion을 추가한다. alpha=255만으로 모든 composite가 opaque 채널에 간다고 가정하지 않는다. early return 이후의 존재하지 않는 charge를 만들지 않는다.

## 5. 전체 stream 합성 알고리즘

먼저 원 charge 배열 전체에 대해 완전성 검증을 끝낸다. 부분 manifest를 성공 반환하지 않는다. leaf는 실제 event 등장 순서로 처리한다.

1. cursor=0으로 시작한다. 각 leaf 직전에 원 `charges[cursor:leaf.start]`를 같은 객체로 append한다. 이는 raster, parent probe, track, 정렬 등의 원 charge를 전부 보존한다.
2. eligible은 `!clippedOnly && mode==='partition' && partitionStrategy==='bounded-replay' && !full && (readbackRows===undefined || readbackRows>=2)`다. ineligible이면 `[leaf.start,readsEnd)`를 원 객체 그대로 append하고 synthetic stage를 만들지 않는다.
3. eligible이면 원 native box/read admission/byteStart와 leaf pass, 실제 L/C로 독립 planner 입력을 만든다. planner의 rowIndex/rowCount는 원 read의 연속 slice 주소다. 원 tile/parent mask를 정렬·수정하지 않는다. cap=min(16,readbackRows??16), q는 pass0=12/pass1=20이다.
4. T0를 첫 read보다 먼저 한 번 append한다. 각 group 앞에 그 시작 rowIndex에 속한 T1들을 원 탐색 순서로 append하고, r≥2면 T2를 append한다. mismatch를 발견한 T1도 과금한다. cap/end에 도달해 다음 후보를 읽지 않았다면 T1을 만들지 않는다. fallback 후 남은 row에서 다시 탐색하는 T1을 이전 검사와 중복이라는 이유로 제거하지 않는다.
5. group.rowCount===1이면 해당 원 read의 **전체 span**을 같은 charge 객체로 append한다. height>1, gap, peak fallback도 포함한다. eligible leaf이므로 T0 및 해당 탐색 T1/T2는 남을 수 있다. 비병합을 ineligible과 혼동하지 않는다.
6. group.rowCount≥2이면 원 h1 reads의 header만 제거한다. x/w/연속 y가 같고 `h=rowCount≤cap`이므로 새 read는 한 chunk다. 위 표의 w/h/e/L/C로 새 header를 append한다. 그 뒤 group이 가리키는 원 reads 순서로, 각 read의 원 pixelIds 순서로, 각 `[pixel.start,pixel.end)`의 원 charge 객체를 append한다. pixel 레코드 자체도 원 참조를 순서대로 연결한다. 픽셀을 정렬·재계산·중복제거하거나 n=1 패턴에서 재생성하지 않는다.
7. 마지막 group.rowCount≥2 **그리고 accounting==='both'**일 때만 T3=V(2+C)를 append한다. 주소는 원 readsEnd다. 마지막 group의 pixel 전체 뒤, 임시64B 해제 뒤, canvas finally 앞이다. 중간 group마다 T3를 넣지 않고, 마지막이 fallback/singleton이면 앞서 merge가 있었어도 넣지 않는다. visits-only/off에는 T3가 없다. 기존 함수 말미의 전체 close는 삭제하지 않는다.
8. cursor=leaf.readsEnd로 옮긴다. 다음 leaf 전의 원 slice와 마지막 tail `charges[cursor:]`를 같은 객체로 append한다. `[readsEnd,leaf.end)`도 일반 tail 규칙에 포함하며 과금이 없다고 추정해 버리지 않는다.

`READ_SAVING`은 산술 대조값이며 runtime refund/음수 callback이 아니다. planner.steps를 그대로 callback 배열로 map하지 않는다. off는 planner의 geometry를 검증하지만 T0–T3/header를 외부 charge로 만들지 않아 전체 배열은 빈 배열이다.

## 6. 산술·identity 불변

한 h행 병합의 제거 visit 합은 both에서 `(h−1)·[4+e+C+(5+e)L]`, visits-only에서 `(h−1)·[2+e+(4+e)L]`, off에서 0이다. 새 탐색 visit은 T0/T1/T2와 조건부 T3 각각 `amount+L`이다.

- `sum(manifest.visit.n)−sum(original.visit.n) = Σ leafPlanner.deltaVisits`를 전 stream에 대해 확인한다.
- merged h1 reads의 header는 각각 `(6+e)` callbacks(both), `(4+e)` callbacks(visits-only)다. 합성 총 callback 수는 원 수 + 추가 T-stage 수 − Σ(h−1)·해당 header callback 수다. off는 0이다.
- visit callback 수 절감은 both에서 `(h−1)(5+e)`, visits-only에서 `(h−1)(4+e)`다. read callback 절감은 both에서만 h−1이다. native read 절감은 모든 모드에서 h−1이다. byte 합은 모든 모드의 native geometry 기준 동일하고, read callback byte 합은 both에서만 그 값이다.
- 원 ordinal은 정확히 한 번 보존하거나 merged header로 정확히 한 번 제거한다. 그 외 제거는 없다. 원 pixel span charge와 leaf 밖 charge는 각각 `===` identity와 원 상대 순서를 모두 검사한다. 값만 deepEqual인 clone으로 바꾼 변이는 실패해야 한다. JSON을 다시 읽은 경우 identity는 해당 입력 객체 기준이며 다른 실행과의 메모리 identity를 주장하지 않는다.
- 각 group 진입 admission은 원 read.enter snapshot을 사용한다. q/64B envelope가 peak를 올리지 않고 retained 증가 순서도 보존한다는 전제가 다음 group의 frozen snapshot 사용을 정당화한다. manifest 합성만으로 실제 후보의 reserve/free 또는 high-water 불변을 증명했다고 주장하지 않는다. 후보 native 메모리 경계 검증이 별도로 필요하다.

직접 대조한 sparse e0 첫 leaf는 rows `(7,1,3,1),(7,2,3,1),(97,80,4,1),(97,81,4,1)`, L=1/C=160이다. 처음 두 행에는 총6개의 pass0 pixel spans, 뒤 두 행에는 0개가 있다. both의 원 구간은 `[5774,5810)`, visits-only는 `[5772,5800)`, off는 `[0,0)`이다. group은 h2 두 개, T1 3회, T2 2회다.

| 모드 | 추가 visit 합 / T-stage 수 | 제거 visit 합 | deltaVisits | native 제거 / read callback 제거 | 원→합성 leaf callback 수 |
|---|---|---|---|---|---|
| both e0 | 269 / 7 | 338 | −69 | 2 / 2 | 36→31 |
| visits-only e0 | 106 / 6 | 12 | +94 | 2 / 0 | 28→26 |
| off e0 | 0 / 0 | 0 | 0 | 2 / 0 | 0→0 |

이 표는 첫 leaf 손계산이며 전체 실행 예상 합계를 대신하지 않는다. both의 T3=163은 마지막 두 행의 pixel이 0개여도 존재한다. visits-only의 C=160은 관측되지만 header/T3 과금에 쓰이지 않는다.

추가 독립 손계산: w8의 연속 h1 네 행, L2/C320, resident1000, pass0 peak1448/pass1 peak1704, limit10000이면 h4 하나다. both pass0 e1은 추가410−절감1011=−601, both pass1 e0은410−1002=−592, visits-only pass1 e0은86−30=+56, visits-only pass0 e1은86−39=+47, off는0이다. both 추가 stage6/native 제거3/read callback 제거3, visits-only 추가 stage5/native 제거3/read callback 제거0이다. pass별 q 변이는 같은 room에서 허용 높이가 달라지는 별도 좁은 admission으로 검출한다.

## 7. 최소 선 테스트 목록

| 시험군 | 반드시 확인할 계약 |
|---|---|
| 원 전체 trace | 공개 5종을 각각 순차 처리; prefix/interleaf/tail 보존; 합계·byte·callback 수·pixel identity/order; 원 capture hash 유지 |
| accounting/e | off/visits-only/both × e0/e1, own undefined와 미지정 의미 일치; readbackRows=1 ineligible; visits-only C 실제 관측과 T3 부재 |
| pass/pixel | pass0 두 charge, pass1 두/세 charge, clear alpha0·source-over opaque·AA partial 전제; 빈 pixel row, 마지막 빈 pixel group의 T3 |
| group 경계 | cap2/4/16, 17행 remainder, x/w/y gap, h>1 원 tile, 첫/중간/마지막 singleton, 마지막 fallback이면 T3 없음 |
| admission | r≥2이지만 room 부족해 h1 fallback, 일부만 h≥2, 정확 경계/1B 부족, historical peak와 limit 구별, q12/20·64B·cap 상수변이 |
| ineligible | full/clippedOnly/reference/adaptive/readbackRows1의 전체 원 charge identity 및 synthetic0; P11 최적화 결과를 frozen 일반 oracle로 재분류하지 않음 |
| 단일 leaf 외부 | 같은 maskId/다른 leaf 또는 pass, parent read·raster·마지막 close 포함 원 stream의 complement 보존 |
| 오류/주소 | 각 synthetic stage와 원 pixel의 source/output 주소·prefix budget 구별; 실제 오류주입은 후속 native gate |

현재 frozen 실행이 지원하거나 실제 발생시켰다고 확인되지 않은 full/clippedOnly/reference, 의도적 gap/h>1/fallback·정확 메모리 한계는 먼저 **명시적 synthetic 순수 oracle 시험**으로 준비할 수 있다. 실제 frozen capture 없이 native coverage PASS로 쓰지 않는다. 행정상 테스트 이름에 장면을 넣는 것만으로 전제가 충족되지 않는다. 원래 하네스의 장면/정책을 바꾸거나 전제 부재를 assertion 완화로 해결하지 않는다.

필수 거부 변이는 각각 독립 fixture 사본에서 한 조건만 바꾼다. 해시 거부 시험과 구조 검사 시험을 분리해 전자가 후자의 assertion을 가리지 않게 한다. 구조 시험은 trusted fixture를 읽은 뒤 내부 validator 입력을 한 번 변조하는 명시적 test 경로를 사용하며 운영 검증 우회를 export하지 않는다.

- ready/readsEnd/read.exit/pixel.end/nativeReturn 하나 삭제; 중복 ready/end; dangling open scope; 원 배열에는 ID가 있으나 event에는 없음 및 그 역방향.
- read/pixel span overlap·역전·다른 leaf/chunk로 이동; readIds/pixelIds 중복·누락·순서 swap; accounting off의 `[0,0)` 경계 event 순서 swap.
- 원 charge 하나 추가/삭제, header에 미분류 charge, pixel 사이/끝 charge, read 밖의 read accounting charge; probe ordinal/count/L/C/scope 하나 불일치.
- leaf 내 L/C 변경, visits-only C 누락, 다른 pass의 admission 재사용, geometry gap을 contiguous로 위장, box/bytes/byteStart/native identity/return 순서 변조.
- e/value/accounting/provenance 불일치, auditError, native throw, failed/incomplete trace, 정수 overflow; full/clippedOnly를 일반 eligible로 오표기한 내부 oracle 변이.
- 구현 mutation으로 T0/16/24, q, cap, 64B, T3 조건/위치, read와 close 순서, e-loop를 바꿈; 원 charge clone/sort, original tail 삭제, READ_SAVING을 음수 callback으로 방출함.

거부는 테스트 SETUP/입력 검증 실패다. 제품의 RESOURCE_LIMIT 또는 정규화 오류와 섞지 않는다. 이유와 case/leaf/read/pixel/원 event·charge 주소를 간단히 반환하되 원문이나 비공개 정보를 포함하지 않는다.

## 8. 후속 native gate와 완료 표현

이 문서 작성에서는 제품 수정·브라우저 실행·실자료 접근을 하지 않았다. 소스 순서와 공개 frozen 첫 leaf 경계를 읽어 설계한 것이며 전체 manifest 구현 실행 결과가 아니다.

구현 후 순수 선 테스트는 위 합계·identity·거부를 검증하고, 총괄은 허용된 샌드박스 밖 로컬 환경에서 후보와 독립 manifest의 **전체 callback 순서**를 대조한다. 출력 4채널·readBytes·peak/retained·draw/native 순서의 기존 oracle을 함께 유지한다. success trace 일치가 오류/재진입 안전성을 대신하지 않는다. 주소화된 throw/revoke/reentry, LIMIT 최초 객체 동일성, 비LIMIT 정규화, 추가 native 차단, 64B·chunk·canvas cleanup 및 새 관측 회복은 별도 실제 오류 주입 증거를 요구한다. 실패 trace는 성공 manifest builder로 억지 완성하지 않는다.

기존 일반 P1 네 RED, row-mask 선 테스트 개정, 실제 자료 대조, 공식 Opus 최종 검토와 최종 HEAD CI는 각자의 gate로 남는다. 이 문서는 제품·native·실자료·P8 전체 완료 승인이 아니다.
