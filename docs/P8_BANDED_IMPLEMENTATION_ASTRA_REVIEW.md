# P8 banded history 구현 정적 계약 검토

## 판정과 범위

**지정 범위에서 구현을 차단할 확정 결함이나 의미 반례를 발견하지 못했다.** 앞선 설계 검토의 work bound 상수1 문제는 현재 코드에서 수정되었다. 신규 메모리 선청구·owned projection·epoch·min/second-min/max·opaque 누적·빈 history 처리는 아래 전제하에서 계약과 일치한다. 이는 공개 소스 정적 검토이며 전체 P8 승인 또는 실제 자료 성공 판정이 아니다.

검토 저장소: `codex/p8-planner-workspace checkout`, branch `codex/p8-planner-workspace`. 검토 시 HEAD `63f5b75`(구현 커밋 `d3a54c1`), 작업트리 clean. 대상 `lib/trace/record-extract/text-composition-plan.ts` SHA256 `f21324781cb0bfb04a416f78aea99bf7fc481ee028abc7e5d772dec455583771`은 총괄 지정값과 일치한다. 비교 기준은 `76017bb`의 공개 원본이다. 제품·시험 수정, 테스트 실행, 브라우저, 실자료/work 접근, 모델 호출, 커밋을 하지 않았다. 작성 파일은 이 `/tmp` 검토서뿐이다.

총괄 실행 보고는 독립 재실행과 구분한다: 보충 시험 원본30 nested 중10 PASS/9 leaf resource RED/11 parent FAIL, 후보30/30 PASS, frozen dense200 seed 결과·stats 일치, 서버3390건/type/lint PASS. 본 검토자는 코드와 시험 assertion의 의미를 대조했으며 이 실행 결과를 직접 생성하지 않았다.

## 1. 메모리 선청구와 부채 — 정적 적합

- planner `:44–52`의 charge/step guard 및 누적 resident는 변경되지 않았다. 실패한 charge는 resident를 더하지 않고, 이미 성공한 이전 청구를 환불하거나 다른 R로 재시도하지 않는다. 함수 바깥 callback이나 failure-stats 반환은 없다.
- `:391–397`은 complete projection 이후 available을 계산하고 dense13area가 들어가면 즉시 기존 dense 청구를 한다. band prescan이나 신규 buffer를 dense 성공 경로 앞에 두지 않는다.
- banded는 `:476–486`에서 fixed=`17n+4(rowSpan+1)+256`, payload=`15W*rows`를 한 번 청구한 **뒤** `:487–501`에서 배열을 생성한다. 네4byte paint 배열+hit1byte는17n, band 배열은1+2+4+4+4=15byte/slot, head는4*bands≤4(rowSpan+1)이다. privateCount/shared는 코드 주석처럼 기존 n×128 envelope를 계속 사용한다. logical accounting을 V8 실제 heap bytes라고 해석하지 않는다. fixed256은 고정 header envelope라는 기존 설계 전제다.
- tailUpper는 R 선택용 headroom일 뿐 resident에 이중 청구하지 않는다. 실제 tail은 `:575,659,680,684,694`에서 각각16J,8n,n,64P+8K,8n+64로 계속 청구된다. 합계 `16J+8K+64P+17n+64`; K≤J≤T, P≤n−1이므로 `24T+81n+128` 안에 든다.
- 한 행조차 부족하면 rows가1로 clamp된 후 `:486`에서 거부하며 그 뒤 신규 buffer 생성은 없다. minpeak 산식은 충분한 visits와 rowSpan>0일 때 `residentBefore+fixed+15W+tailActual`이다. peak가 바뀌면 R/visits도 달라질 수 있으므로 서로 다른 peak에서 전체 성공이 단조라는 보장은 여전히 없다. dense tail 거부 창도 유지된다.

한계: 이 검토는 logical debt와 코드상 선후관계를 확인했다. 할당 API fault injection, 실제 heap/RSS/GC, 외부 bridge reserve/release 또는 native descriptor lifetime을 검증한 것이 아니다.

## 2. owned projection과 validation — 정적 적합

`76017bb` 대비 제품 diff는 최초 workspace 지점 이후에서 시작한다. limits/zero/dimension/area/n 상한, typed brand·prototype, own data descriptor, scalar/정렬/부분집합/source/slot 검증, `hasCandidate`와 no-candidate 조기 반환은 그대로다(`:54–390`).

새 경로 `:451–611`은 `paints`의 owned 객체·배열만 읽는다. raw/input/caller typed-array iterator나 descriptor를 다시 조회하지 않는다. f는 첫 safe mode0가 아니라 첫 `source.kind.startsWith("text-")`다. 따라서 text-stroke/unsafe text 및 그 이후 nontext도 history에 참여하고 prefix nontext만 생략된다. 새로운 phase2가 triple text/private core/비인접 원 index 판정을 그대로 수행한다. raw paintId 정렬이나 후보 압축은 없다.

새 work가 더 작은 visits 한도에서 먼저 실패할 수 있다는 사실을 이전 projection 단계의 실패 순서와 혼동하지 않는다. 검증 완료 전 새 workspace admission을 수행하는 변경은 발견하지 못했다.

## 3. 새 work bound — 상수1 수정 확인

`text-composition-plan.ts:517–519`는 이제 `2n+1-f+2*bands+3B+E+T+O`, 따라서 `≤2n+1+2rowSpan+4E+T+O`라고 명시한다. 이는 현재 명시적 step 위치와 일치한다.

| 작업 | 현재 step 합계 | 위치 |
|---|---:|---|
| 첫 text 탐색 | f+1 | 452–455 |
| 범위/T scan | n−f | 460–468 |
| 초기 head | bands | 504–506 |
| paint 초기 bucket 배치 | n−f | 508–515 |
| band 방문 | bands | 520–524 |
| phase1/2/3 occupied bucket 방문 | 3B | 527–528,557–558,595–597 |
| history support 소비 | E | 534–551 |
| text 재분류 | T | 562–578 |
| text opaque 소비 | O | 582–591 |

hasCandidate이면 text가 존재하여 f<n이고, 각 occupied paint-band에서 support를 적어도1개 소비한다. 최초/재배치 band는 다음 support pixel로 계산하고 target>band를 검사하므로 B≤E다. 각 support는 history에서1회, text일 때 분류에서1회 읽으며 opaque cursor도 단조 증가한다. 빈 band는 head loop+band loop만 소비하고 paints 전체를 매번 훑지 않는다. rowSpan0에서는 초기 bucket/band 영역 자체가 없어 f 탐색+scan=n+1로 더 작다.

이 bound는 새 history 영역만의 비용이다. 기존 projection/subset/equalState/pair/flood/eligible 비용을 포함한 전체 visits 식으로 확대하면 안 된다. typed-array implicit zeroing은 `:502–503`처럼 logical buffer 모델에 포함된다는 정책이며 wall-clock 비용이0이라는 뜻은 아니다. 새로운 명시적 loop의 청구 누락은 발견하지 못했다. 기존 `Array.from(shared)` 등의 inherited accounting 정책까지 새 증명으로 승인하는 것은 범위 밖이다.

## 4. epoch/min/second-min/max 및 bucket 연결 — 정적 적합

- `:470–484`에서 rowSpan≤height≤16384, bands≤rowSpan≤16384를 검사한다. epoch=band+1은1..16384라 Uint16 wrap/zero sentinel 충돌이 없다. slot 인덱스는 global pixel−base이며 최종 shared에는 local k가 아닌 원 pixel을 저장한다(`:564–576`). 마지막 부분 band end는 실제 rowSpan 끝으로 잘린다.
- 초기 bucket은 정렬된 support의 첫 pixel band에 넣고, 후속은 아직 소비하지 않은 첫 pixel band에 넣는다(`:508–515,600–604`). 이것으로 phase1의 k는 현재 band 범위 안이고 이전 pixel을 재소비하지 않는다. phase1/2 동안 next/head는 변하지 않는다. phase3는 successor를 저장한 뒤 next를 갱신하며 다른 current bucket paint의 연결을 건드리지 않는다.
- 새 epoch 첫 방문은 stamp/cnt/late를 초기화한다(`:537–540`). first/second는 즉시 전부0으로 지우지 않지만 첫 text에서 first를 덮어쓰고, 두 번째 text에서 second를 설정한다. phase2가 text pixel을 읽을 때는 phase1이 완료되어 count≥1이다. 따라서 유효 count2 상태에서 stale second를 읽는 경로는 없다.
- `:543–550`의 갱신은 방문 순서와 무관한 두 최소 원 text index를 유지하며 count는3에서 포화한다. first보다 작은 새 index는 이전 first를 second로 이동한다. nontext는 `Math.max(...,i+1)`이고 index0/zero sentinel과 원본 `late>first+1` 비교를 보존한다. reverse prepend나 재삽입 순서로 결과가 바뀌는 반례는 발견하지 못했다.
- 모든 band에서 공유 pixel은 원래 first paint에서만 push되고 band·support 순서는 오름차순이므로 각 shared 배열의 global pixel 순서도 유지된다. 원 pair 순서와 flood는 `:627–699`에서 전역으로 수행한다.

## 5. opaque 누적과 rowSpan0 — 정적 적합

`opaqueCursor`는 paint당 유지되며 phase2에서 opaque<end를 소비한다(`:580–591`). 선행 `opaque⊆clipped⊆support` 검증과 support cursor의 band 배치 때문에 해당 opaque는 현재 paint가 방문하는 band에 있고 지난 band의 opaque를 뒤늦게 읽지 않는다. stamp mismatch는 reject하므로 미관측 값을0으로 허용하지 않는다. counts>1일 때만 hit=1이며 hit를 band 사이에 초기화하지 않는다.

pair 루프 `:645–652`가 banded에서 두 endpoint의 누적 hit OR를 사용한다. 이는 원본의 “각 endpoint 전체 opaque 목록에서 전체 text count>1 여부”와 같다. 현재 pair의 shared 목록만으로 제한하지 않으며 private opaque count1은 허용한다. 새 경로는 shared pair가 없는 text의 opaque도 방문하므로 visits 변화는 허용된 banded 비용이며 opaque 거부 의미를 완화하지 않는다.

rowSpan0은 `rows=0,bands=0`, payload0으로 `:486`에서 fixed만 청구하고 paint별 privateCount/shared/hit만 만든 뒤 band 배열 생성을 건너뛴다. 모든 text support가 빈 상태이며 opaque도 부분집합 검증상 비어 있다. privateCount0으로 모든 해당 text가 invalid가 되고 shared가 없으므로 빈 frozen 결과로 이어진다. prefix nontext의 support가 커도 f 이전은 rowSpan 계산에서 제외되어 원본 의미와 같다. R=1의15W 비용을 빈 history에 강제하지 않는다.

## 6. 변경된 두 기존 시험 — 안전 assertion 완화로 판단하지 않음

### Prefix 시험

`tests/trace-extract-p8-prefix-background-plan.test.mjs:214–253`은 기존 “13area보다1 작은 peak에서 반드시 LIMIT”을 다음으로 교체했다.

1. 동일 capped input의 bounded 성공·원 pair·peak≤cap.
2. 더 부족한 budget에서는 여전히 LIMIT.
3. 정상/dense, bounded 성공, 부족한 budget 모두 top-level paint own-descriptor trace가 동일.

이는 새로운 능력이 의도적으로 없앤 dense admission 거부를 그대로 요구하지 않는 합리적인 교체다. 해당 fixture는 n=2,J=K=P=1로 dense tail=186bytes다. 부족 cap=`denseReportedPeak−13area`는 residentBefore+186이다. support는 width8의 같은 한 행9..13이므로 fixed=`34+8+256=298`, 한 행 payload120, 새 workspace admission418bytes가 필요하다. 따라서 이 cap은 projection을 끝낼 수 있지만 새 workspace를 담지 못한다. 정적 산식상 정확히 의도한 단계의 거부다.

주의: 이 trace는 paint 객체에만 Proxy를 씌우므로 자체적으로 모든 중첩 descriptor 횟수나 실제 allocation0을 입증하지 않는다. 완전한 입력 재조회 금지는 변경되지 않은 projection 코드 및 다른 getter/subset 시험과 함께 판단한다. 초기 n×128 선청구 시험(`:200–211`), dense13Δarea 시험(`:191–197`), exact reported visits/peak와−1 시험(`:256–268`)은 유지된다.

### Endpoint 시험

`tests/trace-extract-p8-slot-endpoint.test.mjs:201–232`는 explicit endpoint2개와 legacy absent endpoint 사이의 비용을 **정확히192bytes**로 새로 고정한다: endpoint당32 metadata+(32+2×16) copied array=96. 원 caller array를 바꿔도 반환 plan이 바뀌지 않는 검사는 유지된다. explicit dense 보고 peak exact 성공/−1 LIMIT도 유지·명시했다.

이 fixture도 J=K=P=1,n=2이므로 dense tail186bytes다. legacy dense 총 peak를 explicit 입력에 적용하면 extra projection192 때문에 dense workspace admission available은13area−6이다. 즉 dense가 아닌 banded로 넘어가는 것이 설계상 맞으며, 예전의 무조건 LIMIT assertion은 endpoint 비용 증거가 아니게 되었다. 새 비교는192를 실제로 청구하면서 낮은 budget에서 pair/peak 한도를 보존함을 요구한다. explicit peak−1에서는 available≥13area여서 기존 dense tail 거부 창도 검사한다. 예산 확대·endpoint 복사 비용 삭제·검증 getter 허용으로 통과시키는 변경은 아니다.

## 남은 증거 경계

- 후보 보충30/30, frozen dense200 seed 비교 및 서버 전체 검사는 총괄 실행 보고다. 본 검토는 재실행하지 않았다. frozen oracle 시험은 현재 파일 `tests/trace-extract-p8-planner-banded-history.test.mjs:406–424`에서 fixture SHA·rows200·nonEmpty16과 stats 포함 deep equality를 실제 assertion으로 갖고 있음을 확인했다.
- 단일 strip의 최소 peak 이분탐색 시험(`:341–363`)을 모든 입력·모든 visit budget의 성공 단조성 증거로 일반화하지 않는다. R 증가 시 occupied bucket 수가 증가할 수 있다는 이전 정적 제한은 유지된다.
- source/native 인증, PDF 두 pass pixel 일치, lease/descriptor cleanup, 실제 학생부 수락/원문 대조, 공식 최종 검토/CI/병합은 본 결과에 포함되지 않는다. 새 planner가 옛 workspace 거부를 통과한 뒤 다른 가드에서 거부될 수 있다.

확정적인 새 제품 반례를 발견하지 못했으므로 실행 금지 범위를 넘어 가상 입력을 직접 실행하거나 임의 패치를 제안하지 않았다.
