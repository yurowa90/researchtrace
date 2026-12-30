# P8 composition planner 비용 감사

2026-10-22 공개 코드 읽기 전용 조사. 제품·테스트 수정, 실행, 브라우저·모델 호출 및 실제 자료 접근은 하지 않았다. 총괄이 전달한 고정 실패 위치는 `text-composition-plan.ts:233`의 `subset(a,b)` 안 `step()`이다. 원문이나 실제 입력·예산 수치는 제공받지 않았다. 따라서 현재 확인은 어느 공개 루프가 잔여 방문 예산을 소진했는지까지이며, 특정 실제 문서의 복잡도나 다른 검사가 모두 통과했다는 판정이 아니다.

## 공유 예산 경계

- planner 자체 `step`은 `visits >= visitLimit`면 LIMIT를 던진다(`text-composition-plan.ts:50–53`). 입력 상한은 8M 이하이고 0도 거부한다(80–84행).
- bridge는 `visits: 8_000_000 - compositionVisits`를 넘긴다(`two-pass-pixel-bridge.ts:1900`). 성공한 planner 비용은 같은 `compositionVisits`에 더한다(1905행). 잔여가 8M보다 작다는 사실은 한도 설정 오류가 아니다. 실패 시 부분 결과를 승인하거나 비용을 다른 독립 풀로 옮기지 않는다.
- native transform lifetime의 `consumeVisits`도 같은 카운터에 청구한다(1068–1076행). 그 밖에 glyph/group 선택(1773–1781행), mode2 witness union 순회(1799–1855행) 등이 planner 이전 비용이다. support 관측의 모든 alpha 픽셀 비용이 이 카운터에 자동 포함된다고 단정하지 않는다. 실제 연결된 native transform accounting과 명시적 `visitComposition` 호출을 구별해야 한다.
- planner 직후 future pair visits(1921–1937행) 및 witness 잔여(1941–1948행)도 같은 총량에 의존한다. planner 단독 8M 성공이 정상 bridge 성공을 뜻하지 않는다. shared peak 실패와 visit 실패는 별개다.

## 실제 반복과 중복의 성격

기호: `S/C/O/F`는 모든 paint의 support/clipped/opaqueOverwrite/fullyCleared 원소 수 합, `T`는 text support 합, `N`은 paint 수다. 슬롯·문자열·TJ 항목 비용은 별도다.

| 위치 | 실제 작업과 반복 |
| --- | --- |
| planner:116–137, 187–205 | 네 배열의 own data descriptor를 읽어 private 배열로 복사한다. 원소마다 array loop와 `number()`가 각각 step하여 2회 청구한다. typed input도 복사한다. caller 필드/iterators/getters를 신뢰하지 않는 투영 경계다. |
| 219–228, 254–260 | 복사된 네 배열을 다시 읽어 안전 정수·유한 page 범위·엄격 오름차순/중복 없음 검사. 각 원소 1 step. 원래 `number()`의 유한수 검사보다 강한 별도 검증이다. |
| 230–239, 261 | `clipped ⊆ support`: clipped 각 원소 1 step, support를 전진하는 각 원소에도 step. 양 cursor의 ordered membership 증명이다. 길이 동일만으로 대체 불가. |
| 262–263 | `opaqueOverwrite ⊆ clipped`, `fullyCleared ⊆ clipped`를 각각 cursor 0부터 검증. 서로 다른 두 하위 집합이므로 하나의 포함 검사를 버릴 수 없다. 공통 clipped를 두 번 스캔할 수는 있다. |
| 320–350 | mode0 fill·무clip·무clear·state 조건을 정하고, strict-slot에서만 support의 advance 영역 포함을 추가 검사한다. bridge의 source-faithful 정책은 이 별도 strict-slot support 순회를 실행하지 않는다. |
| 351–361 | 모든 support를 순회해 dense pixel history의 text count/first/second 또는 latestNontext를 갱신한다. 배열 검증과 역할이 다르며, 이후 paint 정보가 필요하다. |
| 379–399 | text support를 다시 읽어 비문자 시간순서 접촉·3중 겹침·비인접 overlap을 거부하고 privateCount/shared를 만든다. 여기서는 모든 paint history가 완성되어 있어야 한다. 단순 첫 순회 병합은 후속 nontext를 놓칠 수 있다. |
| 401–428 | shared가 있는 인접 edge의 source-slot/state/signature 조건과 양 endpoint의 전체 opaqueOverwrite를 검사. 중간 paint의 overwrite는 좌우 edge에서 최대 두 번 스캔될 수 있다. 현재 safe가 false여도 opaque 순회는 실행한다. |
| 430–446 | invalid endpoint를 queue에 한 번씩 넣고 실제 adjacent shared edge를 통해 전파하는 frontier/closure. 한 endpoint는 한 번 enqueue되므로 선형 O(N). 전체 closure를 매 seed마다 새 BFS하는 구조가 아니다. |
| 454–475 | surviving shared pixels를 frozen 결과로 복사하고 eligible IDs 생성. 반환 pixel copy의 실제 순회에는 명시적 step이 없지만 bytes는 선청구한다(456행). 이 부분을 새로 공짜 처리한 것으로 제안하면 안 된다. |

이 planner에는 공간 buckets 자료구조가 없다. dense `counts/first/second/latestNontext`가 pixel history index이며(93–97행), `shared[i]`는 native 순서상 인접 paint edge별 overlap 목록(363행)이다. marker geometry나 다른 module의 bucket/closure 비용을 이 실패 위치의 비용으로 합치지 않는다.

성공 경로의 projection+list는 대략 `3*(S+C+O+F)` step, subset 세 개는 `C+O+F`에 support 최대 S 및 clipped 최대 2C의 cursor 전진을 더한다. history는 S, text second pass는 T다. 따라서 all-text source-faithful 입력에서 이 구간만의 기본 하한은 `5S+4C+4O+4F`이며 cursor 전진·slot·opaque edge·queue 등은 추가다. 이 식은 실제 실패 시점의 전 원소 처리를 뜻하지 않으며 정확한 runtime 비용 모델로 사용하지 않는다.

## 공개 가상 재현 입력 제안

기존 `tests/trace-extract-p8-text-composition-plan.test.mjs`의 plain paint/state 형태를 사용한다. planner 입력은 numeric candidate일 뿐 native proof가 아니다. 새 테스트는 아직 작성하지 않았다.

1. **큰 동일 support/clipped:** 512×512 페이지, 한 mode0 text-fill, strictly sorted `support=clipped=[0..L-1]`, overwrite/clear 빈 배열, boundary=false, source-faithful. L을 16K/32K/64K로 증가시킨다. copy/list/subset/history 두 순회가 선형 증가하며, 동일 배열 값이어도 private projection을 거친다. 순서·subset 검사를 생략하지 않는다. 약 10L의 pixel 관련 step에 슬롯/고정비가 추가된다. 충분한 peak와 visits로 먼저 양성 전제를 확인한 뒤, 실행 관측으로 잡은 잔여에서 subset의 실패 위치를 고정한다. 실제 문서 수치를 흉내내지 않는다.
2. **clipped 공통 재스캔:** geometry-fill, S=C=L, O는 뒤쪽 픽셀, F는 O와 다른 뒤쪽 픽셀로 둔다. F의 subset은 일반 입력 검증 경계상 허용되는 numeric 경우일 뿐 실제 fill clear를 증명하지 않는다. 두 subset이 각각 긴 clipped prefix를 전진함을 계측한다. 둘 중 한 값을 clipped 밖으로 바꾸면 여전히 거부해야 한다.
3. **단일 누락/중복/역순:** support/clipped/overwrite/clear 각각에 page 밖·비정수·중복·역순·subset 누락을 독립 주입한다. typed Uint32와 plain array의 기존 prototype/descriptor 거부도 유지한다. `array`와 `list`를 합치는 후보의 guard 회귀를 검출한다.
4. **opaque 양옆 edge:** 기존 A–B–C chain에서 중간 paint의 private opaque pixel과 shared opaque pixel을 각각 만든다. endpoint별 한 번 scan 캐시가 두 edge의 원래 결과와 동일한지 검증한다. bbox나 Unicode로 다른 paint 캐시를 빌리지 않는다.
5. **frontier/closure:** N을 늘린 인접 chain의 한 endpoint를 unsafe로 만들고 모든 연결 edge 전파가 기존과 같은지 비교한다. 세 번째 경쟁 text 및 뒤 nontext touch를 넣어 두-pass history 검사를 없애는 잘못된 최적화를 검출한다.
6. **shared 잔여:** 같은 numeric 입력에 8M보다 작은 positive visits를 전달해 단독 planner 거부를 관측한다. bridge 정상 진입에서는 기존 선작업 청구를 유지한 채 잔여를 계측한다. 새 8M 풀이나 계산량에 비례한 한도 인상을 넣지 않는다.

단순 wall time 또는 stats 자기보고만으로 반복 제거를 주장하지 않는다. 독립 readonly sideband로 projection/list/subset-cursor/history/opaque/frontier별 원소 방문을 분리하고, 실제 처리 전 비용 예약 및 기존 예외 경계를 검증한다. 실제 원문·student field는 로그나 fixture에 넣지 않는다.

## 최소 개선 후보와 보존 조건

1. **pixel array projection+list 융합:** own descriptor를 한 번 읽은 scalar를 유한수·안전정수·범위·엄격 정렬까지 검사하며 private copy에 넣는다. 별도 list 순회를 없앨 여지는 있다. 입력 전체를 그대로 빌리거나 동일 reference라는 이유로 검사 생략하지 않는다. 실제 loop가 줄어든 뒤 비용 모델을 바꾸며, `step` 호출만 지우는 변경은 하지 않는다. peak는 private copy 및 원래 borrowed envelope를 계속 선청구한다.
2. **세 subset의 cursor 중복 최소화:** projection이 끝난 private sorted 배열끼리 ordered merge를 수행한다. clipped/support 검증과 opaque/clear의 clipped membership을 함께 검사하거나, O/F 공통 clipped cursor를 사용하되 두 하위 집합별 membership을 각각 확인한다. 필요 원소만 descriptor로 읽던 초기 오류 순서와 달라질 수 있으므로 오류 코드·fail-closed·예산 초과 전 부분 결과 없음 계약을 선테스트로 고정한다. caller getter를 새로 호출하거나 Map 전체판별로 바꾸지 않는다.
3. **opaque shared-touch scalar 캐시:** counts가 완성된 뒤 paint마다 `any(counts[pixel]>1)`를 한 번 계산해 각 adjacent edge에서 재사용할 수 있다. 캐시의 O(N) metadata·순회를 선청구하고 exact paint index에 결합한다. 기존 전역 opaque scan 의미를 intersection 전용으로 몰래 바꾸지 않는다. safe=false면 opaque scan을 생략하는 방법도 실제 최종 exclusion/closure 동등성이 입증될 때만 별도 검토한다.
4. **history 두 순회 및 linear closure 유지:** 후속 nontext·third text·private core·비인접 overlap의 의미를 바꾸는 fused history는 이번 우선 후보가 아니다. queue는 이미 선형이므로 방문 소진 위치가 subset인데 frontier 자료구조부터 재설계하는 근거도 없다.

가장 좁은 다음 작업은 projection+list 및 subset 실제 반복을 공개 가상 입력에서 먼저 계측하고, 한 단계의 독립 선테스트를 고정하는 것이다. 실제 문서 특례·한도 상향·검사 축소·unknown을 성공으로 바꾸는 방식은 제외한다. 이번 문서는 구현 승인이나 전체 P8 완료를 뜻하지 않는다.
