# P8 행 읽기 병합 — 미채택 설계

기준: 8611fdd 제품 소스. 공개 수치 관측은 P8_ROW_READ_OPPORTUNITY_20261023.json. 제품 구현·공식 선검토는 아직 없다. 실제25건 추출0과 원문 대조 미완료 상태를 바꾸지 않는다.

## 독립 설계와 총괄 판단

Astra는 bounded leaf 루프(page-support.ts의1167–1175)를 첫 적용 후보로 제안했다. 부모 mask 생성 루프는 변경하지 않는 후보이며, 전체 목표의 성공 기준을 leaf 검사로 축소하지 않는다. leaf만으로 실제 비용이 줄지 않으면 채택하지 않는다.

연속 canonical 항목의 같은x/폭, 다음y, 중간 다른 항목 없음, 기존 readbackRows 상한 안에서만 읽기 구간을 합친다. canonical mask 자체·정렬·원래 full-D raster·replay·CTM·clip·glyph 기여·전체 한도는 유지한다. 새 배열을 복사하지 않으며 탐색·산술·임시객체 비용을 청구한다.

기존 read의 reserve/visit/read charge/source closing/native/finally를 유지한다. 성공 물리bytes와 픽셀 처리 순서는 같아야 한다. 실제 호출이 줄어든 만큼만 native/closing 작업이 줄어야 한다. accounting callback 횟수·청구 묶음·peak는 같다고 주장할 수 없다.

## 구현 전 확인할 조건

- private scratch가 외부 callback에 노출되지 않는지 소유권 경로로 확인한다. 후행행을 먼저 snapshot하는 차이를 허용할 근거가 없으면 구현하지 않는다.
- 잔여peak와 기존행상한으로 먼저 구간 크기를 결정하고 실제reserve를 다시 거친다. 실패 후 작은 읽기로 재시도·환급·latch 초기화하지 않는다.
- 병합 중 첫행의 pixel callback이 source 변경/폐기/재진입/throw를 일으키면 원guard가 거부하며 receipt를 발급하지 않아야 한다.
- 늦은 방문량 실패에서 선청구 부채와 최초오류를 보존하고 후속native를 실행하지 않는다.

## 공식 선검토에 제시할 공개 선회귀

연속동일폭·fragmented/빈행/다른폭·16행과마지막구간·AA/clip·peak정확/부족·read callback throw/dispose/reenter·첫행source변경/폐기·후기방문량부족·callback유무 정상 oracle. 실제read/closing 수, 총방문량, 물리bytes, replay, peak, 정리, receipt 미발급을 각각 검사한다. 기존 원문검증/가드나 assertion을 삭제해 통과시키지 않는다.

현재8/8은 관측용으로 복사한 공개 fixture의 기존 검증 통과다. 이 새 알고리즘의 RED→GREEN이나 공식 Opus 승인이 아니다. 공식 선검토와 선회귀 동결 뒤에만 제품 후보를 구현한다. 최종 채택에는 실제25건 reader와 성적·출결·세특 원문 대조, 전체공식검토와 최종HEAD CI가 여전히 필요하다. 배포·운영자료변경·유료전환은 하지 않는다.

## 공식 Opus 선설계 결과 반영

공식 claude-opus-5-5/medium 1회 결과는 조건부 승인·구현 보류다. P8_ROW_GROUP_OPUS_DESIGN_20261023.json에 B1–B6과 P0–P11 제안을 보존한다. 아직 조건을 충족했다고 주장하지 않는다.

1. 기존 row-mask의 모든 비루트높이1 assertion은 부모만 유지하고 leaf는 고정 baseline의 결정적 병합과 비교하는 검토된 개정이 필요하다. 기존 부채산식은 유지한다.
2. peak선택에는 readbuffer뿐 아니라 onPixel 저장공간(전체pass1 픽셀당최대16B, 나머지8B)과 임시객체를 포함한다. 현재 peak high-water를 넘지 않도록 사전선택하고 부족하면 실행전1행을 선택한다. 실패후fallback은 금지다.
3. 병합행상한은 readbackRows 미지정에서도 명시적으로16이다. 기존 root읽기에는 이 신규상한을 소급하지 않는다.
4. accounting존재 시 leaf마지막병합그룹 처리후 다음native전에 원close검사를 실행해야 한다. callback횟수동일성은 보장하지 않는다.
5. 공유tiles는 불변이며 lookahead는 길이검사후만 수행한다. 탐색비용을 청구하고 외부상속인덱스에 접근하지 않는다.
6. scratch가 절대비노출이라고 주장할 수 없다. 기존 신뢰경계에서 accounting인자는 정수뿐이고 native행간paint가없다는 조건을 명시·검증한다. 전역가로채기를 새로 안전하다고 보장하지 않는다.

clippedOnly/witness는 별도P11을 동결할 때까지 병합비활성 조건이다. 그러나 실제25건의 비용문제와 무관한 일반leaf만 통과시켜 채택하지 않는다. 실제병목대응 여부를 재평가하고 일반경로의공유회계미사용, fragmented에서탐색비용증가도 포함한다. 현재는 P0/P1 공개baseline·선회귀 하네스를 담당자에게배정했으며 제품코드는동결했다.
