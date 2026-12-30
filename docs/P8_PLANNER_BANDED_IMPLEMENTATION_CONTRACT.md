# P8 banded history 구현 계약

공식 Opus 선설계와 독립 Astra 교차검토를 대조한 총괄의 구현 전 결정이다. 제품 코드는 아직 원본이다. 기존 회귀79/79, 공식 선테스트13 중2 PASS/11 자원거부 RED를 확인했다. 새 원본 고정 oracle을 추가한14개는3 PASS/11 RED다. 200개 dense seed 중16개는 비어있지 않고8개 수동 literal도 확인했다. 원래 공식 assertion은 유지했다.

- dense history13×area가 현행 avail에 들어가면 기존 처리·청구·입력 접근·결과·통계를 유지한다. 원본 고정200개 결과/통계 oracle과 기존 회귀로 검증한다. dense tail에서 거부되는 기존 창도 유지한다.
- 그렇지 않을 때만 공식 banded fallback을 사용한다. 첫 text-* 전 nontext만 생략하고 원 paint index/global pixel id/모든 text·nontext 이력/opaque/private/unsafe 전파를 보존한다. 원본 owned projection 전에는 새 스캔을 하지 않는다.
- F=17n+4(rowSpan+1)+256, tail 상한 Lub=24T+81n+128은 현재 tail charge 목록에 대한 보수적 상한이다. 모든 할당에 먼저 청구한다. Lub는 R 선택의 여유이며 resident에 중복 청구하거나 실제 tail charge를 제거하지 않는다. rowSpan0에서는 band payload0이고15W를 더한 최소 peak식을 사용하지 않는다.
- 최소 peak·메모리 단조 주장은 visits가 충분하고 같은 banded 영역에서만 다룬다. 다른 peak의 R 변화에 따라 bucket 방문 수가 달라질 수 있으므로 총성공이 항상 단조라고 주장하지 않는다. fixed peak의 visits exact/−1은 별도로 검증한다.
- 새로운 history 단계의 각 loop 반복을 step으로 먼저 청구한다: 첫text 탐색, n-f prescan, head 초기화, 초기 bucket배치, band loop, 각3phase bucket방문, support분류·opaque방문. B=occupied paint-band 수≤E이므로 이 단계 상한은 2n+1+2rowSpan+4E+T+O이다. 공식 초안의2n은 첫text 탐색 상수1을 누락할 수 있어+1로 보정한다. 이 식은 변경하지 않은 projection/pair/flood/output visits를 포함하지 않는다. 전체는 그대로8M 안에서 검사한다. 식에 맞추려고 step을 생략하지 않는다.
- epoch는 nb≤height≤16384이므로 Uint16에 들어간다. 현재 상한·정수·bounds·empty band를 명시 확인한다. bucket prepend의 순서 반전을 고려해 first/second=min 두 원 index, late=max(index+1)를 사용한다. 시간·GC·hash 순서에 의존하지 않는다. 숨은 재시도·상한 확대·새 의존성·픽셀 확인 생략을 하지 않는다.

Sol 담당 파일은 lib/trace/record-extract/text-composition-plan.ts 한 파일이다. 테스트·문서·bridge·native·원문·work는 수정하지 않는다. 총괄은 구현 통합 후 검증하고 공식 Opus 최종 검토와 최종 HEAD CI 전에는 병합하지 않으며 배포하지 않는다. 실제25건 정상 추출과 원문 성적·출결·세특 대조는 여전히 미완료다.
