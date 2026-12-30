# P8 선행 배경 이력 생략의 범위

2026-10-23. 제품 구현 전 독립 설계와 총괄의 순수 숫자 보조 검증 기록이다. 실제 학생부·native 렌더 검증을 대신하지 않는다.

현재 planner는 각 pixel에 마지막 nontext paint index+1을 저장하고, 이후 `latestNontext[pixel] > first[pixel] + 1`로 text를 무효화한다. 이 배열의 쓰기와 읽기는 각각 한 경로다.

전체 paint 목록에서 첫 text paint의 index를 t라 하자. 그 이전 nontext index j는 j<t다. 어떤 pixel의 최초 text index f도 f>=t이므로 j+1<=f다. 따라서 prefix nontext의 저장값은 해당 무효화 조건을 참으로 만들 수 없다. 초기값0으로 남겨도 판정은 같다. 첫 text 이후 nontext가 같은 pixel을 덮으면 기존대로 마지막 값을 기록한다.

허용하는 변경은 첫 text 이전 nontext의 **이력 쓰기 순회 자체**를 생략하는 것뿐이다. 모든 source projection·정렬·범위·세 부분집합 검사와 paint/slot 검증은 먼저 수행한다. `text-fill`뿐 아니라 `text-stroke` 및 나중에 unsafe로 판정될 text도 즉시 경계를 닫는다. 첫 eligible text, pixel별 첫 text 또는 숨은 원문 판독을 기준으로 확대하지 않는다.

기존 dense 배열 크기·peak 청구, 이후 text history·adjacency·opaque history·closure, 공유8M 및 실제 수행 작업의 방문 청구는 유지한다. numeric prefix가 실제 native backdrop으로 승인됐다고 주장하지 않는다.

총괄은 길이1~8의 모든 가상 paint 순서87,380개를 열거했다. 각 paint의 text/nontext와 단일 pixel 접촉 여부를 독립적으로 조합하고, text가 그 pixel을 만나는77,540개 조건에서 기존 마지막 nontext와 prefix 생략 후 값의 판정을 비교했다. 차이0이다. 이는 위 부등식의 보조 검증이며 실제 planner 결과·가상 회귀·정상 PDF·25건 대조를 입증하지 않는다.

필수 후속 검증은 독립 literal 결과를 갖는 고정 예산 양성, 여러 prefix, stroke/unsafe text 경계, 중간·후행 nontext의 shared/private pixel 접촉 거부, 잘못된 prefix 입력 거부다. 기존 테스트의 ‘prefix history 작업은 필수’라는 하한은 실제로 제거한 작업에 한해서만 정정하고, 남는 projection 비용은 유지한다.
