# P8 banded-history 선설계 교차검토: 차단 조건

공개 입력만 검토했다. 기준 저장소는 `codex/p8-planner-workspace checkout`(branch `codex/p8-planner-workspace`), 설계는 `/tmp/trace-opus-p8-profile-review-20261025/planner-design-parsed.json`, 독립 위험은 `/tmp/trace-p8-planner-independent-risks.md`다. 제품 구현·테스트 수정·실행·브라우저·실자료 접근은 하지 않았다. 총괄이 전달한 baseline 13건=2 PASS/11 LIMIT-RED는 신규 경로 필요성의 전제이며 후보 통과나 Opus 최종 승인이 아니다. 아래 줄 번호는 현재 공개 원본에 해당한다.

## 판정

**메모리 상한 또는 의미 보존에서 이 banded 방식 자체를 폐기해야 하는 반례는 현재 공개 코드 대조에서 발견하지 못했다.** tail 상한은 현행 청구 목록에 대해 성립하며, history 집계의 min/second-min/max·epoch·전역 후처리 조건을 지키면 dense 의미를 보존할 수 있다. 이는 구현 전 정적 판단이다.

현재 문서 수준에서 먼저 해소할 차단은 두 가지다. (1) 최소 peak의 “항상 성공”을 충분한 visits의 메모리 조건으로 한정하고 rowSpan0을 분리한다. (2) loop별 step 계약을 확정하여 제안 work bound의 상수1 누락 가능성을 해소한다. 이후 항목2·3·4·6은 구현 및 검증의 필수 수락 조건이며, 발견된 확정 제품 결함이나 현 설계의 불가능 판정이 아니다. 이 조건을 흐리거나 oracle 없이 통과 처리하면 차단한다.

총괄의 추가 보고: 공식 선테스트13건 baseline2 PASS/11 resource RED, dense-only200seed 중16 nonempty, 수동 literal8개 dense 확인, scoped lint PASS. 본 검토자는 이 실행을 반복하지 않았다. 이 보고로 baseline oracle의 비공허성 전제는 보강되었으나 후보 banded 구현은 아직 보류 상태다.

## 1. 최소 peak 단조 주장을 메모리 조건으로 한정하지 않으면 차단

설계 JSON `limits.메모리`의 “P>=P*이면 항상 성공”은 **visits가 충분하고 같은 banded 영역이며 rowSpan>0**인 경우에만 메모리 산식으로 성립한다. 경로 선택이 visits와 무관하다는 사실은 같은 peak의 visits exact/−1 시험을 정당화할 뿐, 서로 다른 peak의 실행량을 같게 만들지 않는다.

구체적 반례 설계: rowLo=0으로 고정한 상태에서 상대 행2·3에 support를 둔 여러 paint를 배치한다. R=2이면 이 두 행은 같은 band, R=3이면 서로 다른 band다. 따라서 R 증가에도 paint별 bucket 방문 수가 증가할 수 있다. 별도의 비접촉 nontext support로 상대 행0·5를 유지하면 전체 nb는3→2로 감소하지만, 행2·3을 가진 paint 수를 늘려 추가 bucket 방문이 band-loop 감소를 넘게 할 수 있다. 각 text는 private 픽셀을 가지며 인접 A/B 공유 픽셀과 source 순서 조건을 충족하도록 공개 가상 fixture로 구성한다. nontext anchor는 text support와 접촉하지 않아야 한다. 충분히 큰 page를 사용해 두 peak 모두 dense 선택 전환점 아래에 둔다.

필수 oracle: 동일 입력의 R=2와 R=3을 만드는 peak를 독립 산식으로 정하고, 넉넉한 visits에서 각각 V2/V3와 의미 결과를 측정한다. V3>V2이면 visits=V2를 고정하여 낮은 peak 성공/높은 peak visit LIMIT을 확인한다. 이는 설계 가능한 반례이며 아직 실행된 실패가 아니다. 구현별 loop 청구 위치가 확정되어야 수치를 확정할 수 있다. 따라서 최소 peak 이분탐색을 모든 visit budget에 일반화하거나 “peak를 올리면 항상 성공”을 API 계약으로 두면 차단한다. 기존 신규 시험 `tests/trace-extract-p8-planner-banded-history.test.mjs:193–205`는 한 strip 입력·8M visits만 검사한다.

rowSpan=0은 별도다. 유효 mode0 인접 paint라도 support가 모두 비면 candidate 경로에 들어갈 수 있다. 이 경우 R=0이고 band payload는0이므로 P*에15W를 더하면 틀린다. 빈 support 후보의 정확 산식을 별도로 고정해야 한다. dense history는 들어가지만 tail에서 실패하는 기존 비단조 창(JSON B2)도 그대로 남는다. 서로 다른 두 비단조 원인을 혼동하지 않는다.

## 2. 모든 bucket 순서에서 min/second-min/max를 입증하지 못하면 차단

원본 `lib/trace/record-extract/text-composition-plan.ts:398–418`은 paint 인덱스 오름차순이어서 첫두 text 기록과 nontext 마지막 대입이 맞다. prepend bucket은 이를 뒤집으므로 기존 대입문 복사는 불가능하다.

필수 조건과 oracle:

- 원 paints index0을 포함한 A/B가 reverse bucket에서 B→A로 방문되어도 first=0, second=1이어야 한다. 서로 다른 band에서 bucket 재삽입 순서가 바뀌는 경우도 포함한다. paintId `[41,7]` 정렬로 대체하지 않는다.
- text 세 개가 같은 pixel에 참여하면 모든 순서에서 cnt=3으로 포화하고 안전한 pair를 만들지 않는다. unsafe/text-stroke도 참여한다. first/second를 유지한다면 최소 두 원 인덱스로 관리한다. cnt>=3에서는 결국 invalid가 되지만 그 사실로 count2 경계 오류를 허용하지 않는다.
- nontext가 여러 개일 때 late는 `max(late,i+1)`이어야 한다. 원본 `:442`의 `late>first+1`과 index0/zero sentinel을 유지한다. 높은 index nontext가 먼저, 낮은 index가 나중 방문하는 반례에서 마지막 대입은 위험하다.
- f는 첫 text-* 전체다. 첫 safe/mode0 후보까지 건너뛰면 prefix 처리와 중간 nontext 이력이 달라진다. prefix nontext, interleaved noncontact, suffix private-only 접촉을 별도로 고정한다.
- 세 phase가 끝나기 전에 next/head를 바꾸지 않는다. phase3는 기존 next를 보관한 후 다른 bucket에 넣고, 다음 bucket은 반드시 현재보다 커야 한다. 빈 support도 cursor0을 읽지 않는다.

현재 신규 의미 표는 여러 사례를 포함하지만 reverse min/max 각각의 잘못된 구현을 반드시 죽이는 독립 literal이라고 단정할 수 없다. 작은 per-global-pixel 목록 oracle 및 원본 dense와의 차등 대조가 필요하다. 코드가 미구현이므로 이 조건의 충족도 아직 미확인이다.

## 3. opaque hit/epoch/global id 전역 의미가 흐려지면 차단

원본 `:475–480`의 opaque 판정은 해당 pair의 직접 shared 목록만 보지 않는다. 두 endpoint의 **모든 opaque pixel에서 전체 text count>1**인지 검사한다. banded hit도 같은 paint 전체에 누적하고 모든 band 완료 뒤 pair 루프에서 읽어야 한다. `opaque.length>0`나 private opaque가 있다는 사실만으로 hit를 세우면 안 된다. 반대로 인접 다른 pair와 겹친 opaque를 현재 pair 교집합 밖이라는 이유로 버려도 안 된다.

필수 oracle: private opaque count1 허용 / shared opaque count2 거부 / 셋째 text 때문에 count3 거부 / 다른 band에 있는 opaque가 이전 band pair와 unsafe flood 전체에 전파 / disconnected pair 보존. 현행 privateCount0와 queue 전파 `:486–502`를 그대로 유지한다. 중간 B가 A/B와 B/C 교집합만 갖는 경우 전체 private0이어야 한다.

epoch mismatch 때 cnt·late를 초기화하고 첫 text에서 first를 반드시 덮어써야 한다. 새 epoch 첫 방문이 nontext인 경우도 포함한다. first/second의 옛 값은 현재 epoch count가 허용할 때만 읽는다. opaque⊆clipped⊆support 검증이 선행되므로 opaque 조회 stamp mismatch는 fail-closed 불변식 위반이며 정상 missing값으로0 처리해서는 안 된다. band 내 k와 출력 global pixel을 분리한다. Uint16 epoch는 nb≤height≤16384 전제가 유지될 때만 안전하다. 마지막 부분 band, 멀리 떨어진 빈 band, 동일 local offset의 서로 다른 global pixel을 oracle에 포함한다.

## 4. tail 상한은 현재 charge 목록과 맞지만 envelope/최소 경계 독립 확인이 필요

공개 원본에서 J=shared에 push된 pixel 수, K=최종 출력 pair pixel 수, P=최종 pair 수라 두면 history 이후 추가 청구는 다음과 같다.

| 원본 위치 | 청구 |
|---|---:|
| `text-composition-plan.ts:451` | 16J |
| `:487` queue | 8n |
| `:508` included | n |
| `:512` pair DTO·pixels | 64P+8K |
| `:522` eligible/result | 8n+64 |

따라서 tailActual=16J+8K+64P+17n+64다. K≤J≤T, P≤n−1이면 tailActual≤24T+81n이며 제안 `24T+81n+128`은 이 목록에 대해 보수적이다. 이 대조 자체에서 상수 누락은 발견하지 못했다. 다만 이는 현재 논리 청구 모델이며 실제 V8 heap bytes 증명이 아니다. privateCount(4n), shared 배열 헤더 등 기존 paint별 저장공간이 기존 n×128 envelope에 속한다는 정책을 명시해야 한다. 새 배열/임시 복사/배열 리터럴을 추가하고 기존 envelope에 무근거로 숨기면 차단한다. F의17n은 네4byte 배열+hit1byte, band15S는1+2+4+4+4, head는4nb≤4(rowSpan+1)이다. 추가256의 적용 대상도 명시한다.

reserve=Lub는 R 선택용 상한이지 별도 resident 청구가 아니다. charge(F+15WR)를 할당 전에 한 번 하고 기존 실제 tail charge를 유지해야 한다. Lub까지 청구한 뒤 tail을 다시 청구하거나, Lub가 이미 확보되었다고 tail charge를 없애면 stats/최소 경계가 달라진다. head.fill(-1)과 typed 초기화의 논리 work 정책도 명시한다.

rowSpan>0이고 tailActual이 R에 독립이면 P*=residentBefore+F+15W+tailActual이다. P=P*에서 (avail−F−Lub)/(15W)≤1이므로 R=1이고, R≥2가 선택되는 경우 F+15WR+Lub≤avail이라 메모리상 안전하다는 논증이 가능하다. 조건은 shared 순서·J/K/P가 모든 R에서 같고 추가 청구가 없다는 것이다. R=1 clamp 직전, R=2/3 전환점 exact/−1, rowSpan cap, rowSpan0을 독립 수치로 확인하지 않고 자기보고 peak를 유일 oracle로 삼으면 차단한다. 실패한 큰 R을 잡아서 작은 R로 재실행하는 숨은 retry도 금지한다.

## 5. work bound는 loop별 step 위치 확정 전 승인 불가

JSON은 `V_band≤2n+2rowSpan+4E+T+O`와 “모든 루프 반복 step”을 동시에 제안하지만 실제 loop body는 완성되어 있지 않다. V_band가 새 history/분류/opaque만 포함하는지, 그대로 남는 equalState/pair/flood visits까지 포함하는지 먼저 정의해야 한다. 후자를 이 식 하나로 설명할 수는 없다.

특히 f 탐색은 첫 text까지 **f+1회**, 그 뒤 전체 스캔은 n−f회라 합계 n+1이다. 초기 bucket 배치를 n−f회 청구하면 고정 부분은2n+1−f가 된다. 2n 상수를 쓰려면 다른 항의 여유를 증명하거나 중복 첫 방문을 없애는 정확한 step 계약이 필요하다.

가상 최소 점검: f=0,n=2,rowSpan=2,R=1이고 각 text support가 서로 다른 행의1pixel이면 E=T=2,O=0, occupied paint-band 수 B=2다. phase1/phase2/phase3의 모든 bucket loop 반복도 각각 step한다면 새 영역 visits는 (f탐색1+scan2+initial2)+(head2+band2)+(history픽셀2+classification2)+(3B=6)=19다. 제안 우변은4+4+8+2=18이다. 현재 설명을 문자 그대로 적용한 **상수1 반례**이며 구현의 실제 청구 실패를 실행해 확인한 것은 아니다. phase1/2 outer loop를 별도 청구하지 않는다면 이 특정 계산은 달라지므로 설계 문장과 코드를 먼저 일치시켜야 한다. 무근거로 step을 빼서 식에 맞추지 않는다.

올바른 선형성 논증의 중심은 occupied paint-band 방문 수 B≤E다. 모든 phase가 각 B를 상수번만 보고 각 support를 한 번 소비해야 하며, 빈 band마다 전체 paints를 훑는 O(n·nb) 루프가 있으면 차단한다. opaque는 subset 때문에 O≤T, cursor 단조 증가로 각 opaque를 한 번만 읽는 것을 확인한다. 별도의 sorted-key/Map/sort 임시작업도 없어야 한다. 제안 worstcase 설명의 “약 visitLimit/3”은 대략적 설명이며 정밀 work oracle로 쓰지 않는다. 동일 peak visits exact/−1, 작은 fixture 수동 step 합계, 최대 n/빈 support/큰 row gap과 위 R 경계 반례를 분리한다.

## 6. dense 불변·validation·oracle의 독립성을 증명하지 못하면 차단

선택을 기존 `:391`에서 하고 dense admission이면 prescan도 하지 않는 정책은 독립 위험 문서의 무조건 희소화 우려를 줄인다. 따라서 기존13Δarea assertion을 당연히 바꾸자는 독립 문서의 가능성 언급은 이번 설계의 승인 근거가 아니다. dense 성공 경로의 loop·step·charge·결과 순서를 그대로 유지하고 기존 tests를 우선 보존한다.

신규 시험 `:208–213`은 후보 자신의 큰 peak 결과와 exact peak 결과를 비교하므로 frozen 원본 대비 stats 불변을 단독 입증하지 못한다. 원본 함수와 후보 dense 분기의 결과·stats·descriptor trace 직접 대조 또는 변경부 구조 검증이 별도로 필요하다. banded는 원본에서 이미 workspace LIMIT이던 입력만 바꾸므로 새 작업 단계의 첫 실패 위치까지 동일하다고 주장하지 않는다. 입력 validation/owned projection/hasCandidate가 끝나는 이전 구간은 오류 우선순위·원본 descriptor 횟수·getter/iterator0을 유지해야 한다. raw input을 band prescan에서 다시 읽으면 차단한다.

seeded nonempty 전제와 수동 literal baseline은 총괄이 위 숫자로 확인했다고 보고했다. 한 테스트 중간 RED가 뒤 assertion 실행을 막을 수 있으므로 baseline13건 숫자만으로 모든 caps/getter/empty/path 전제가 검증되었다고 해석하지 않는다. 가상 사례의 충분한 dense budget 정답, banded 경로 선택 전제, 고정 budget LIMIT 원인을 각각 확인해야 한다.

이 문서는 설계 차단 조건의 정적 교차검토 결과다. 후보 구현 성공, 실제 Chromium cleanup, source/native 인증, 실자료25건의 수락·원문대조, 최종 검토/CI/병합 완료를 의미하지 않는다.
