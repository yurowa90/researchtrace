# 일반 leaf P1 선 테스트 계약 · 2026-11-01

공식 Opus의 조건부 선 테스트 계약을 채택한다. 이는 제품 구현 승인이나 P8 최종 통과가 아니다. 원 P1 네 건은 미구현 RED이며 private clipped P11과 별개다. [검토 원문](P8_GENERAL_LEAF_OPUS_DESIGN_20261101.json)과 [실행 근거](P8_GENERAL_LEAF_OPUS_METADATA_20261101.json)를 보존한다.

## 동결 범위와 비용

별도 일반 분기는 `!clippedOnly`, bounded-replay, 한 leaf, nonfull tiles, readbackRows 미지정 또는2 이상일 때만 고려한다. P11 분기·기존 read·한도·부모 mask·권한은 그대로 둔다. 원 P1의 동결 oracle·Chromium·원 단언도 유지한다.

| 지점 | 채택한 선청구 규범 | 순서 |
|---|---|---|
| T0 | visit(4) | tiles.length·cap·pass별 q·cursor 준비 전 |
| T1 | visit(16) | 범위 확인 후 다음 Tile의 필드 접근 전 |
| T2 | visit(24) | r≥2일 때 high-water 계산·묶음 Tile 준비 전 |
| T3 | 기존 close의 visit(2+C)와 lease 비용 | 마지막 묶음 뒤 **lastGrouped && visit.read**일 때만,64B finally 밖·canvas finally 안 |

4/16/24는 P1에 명시적으로 채택한 비용 규범이며 P11 상수에서 자동 상속하거나 정확 CPU 명령 수라고 주장하지 않는다. 각 consumeVisits에는 기존 실제 lease 수 L 비용이 더해진다.

일반 pass0은 q=12, pass1은 q=20이다. `room=현재 peak high-water−resident−64`, `h=max(1,min(r,floor(room/(q·width))))`이며 음수 room은1이다. cap=min(16,readbackRows??16), 원 배열에서 인접한 h1·같은 x/width·연속 y만 묶는다. 임시 Tile64B는 생성 전에 예약하고 finally에서 해제한다. 실패 뒤 작은 읽기로 재시도하지 않는다.

visits-only에는 원 행별 read callback의 close가 없으므로 T3를 추가하지 않는다. 이 구분을 놓치면 오류 검출 순서와 최초 오류가 바뀐다. accounting 없는 일반 bridge와 accounting 있는 검사도 구분한다.

## 독립 산술 대조에 따른 정정

검토 원문 JSON은 그대로 보존한다. 원문의 F7에서 sparse 예시를 방문 증가라고 설명한 부호는 잘못됐다. 두 h2 묶음·T1 3회·T2 2회·e=0에서 delta는 `94−C−3L`이다. 공개 frozen 첫 leaf의 read 진입2·close163에서 도출한 L=1/C=160을 대입하면 추가269−절감338=**−69**다. 총괄도 원 trace와 산술을 대조했다. 이 수치는 한 leaf의 산술이며 전체 sparse 실행의 실제 후보 방문량이 아니다.

방문 증가 가능성 자체는 유지한다. 예를 들어 한 h4 묶음·L=2·e=0인 visits-only는 추가86−절감30=**+56**이다. 원문 설명의 예시 오류를 고친 것이며 T0–T3·절감식·제품 한도 계약을 변경하지 않는다. 후보 실행에서 전체 trace를 독립 manifest와 대조하는 단계는 남는다.

## 구현 전에 필요한 증거

1. 기존 sparse/tall×accounting on/off 네 RED와 픽셀·readBytes·peak·retained·drawCalls oracle을 유지한다. frozen leaf 목표는 sparse1032→516, tall5418→3436이다. 이는 실제 미래 성능 측정이 아니다.
2. P11 계산기를 느슨하게 바꾸지 말고 일반 P1용 독립 planner·전체 방문 manifest를 만든다. readbackRows 명시 여부 e, 실제 L/C, read callback 여부, pass별 q를 입력에 담고 원 pixel callback의 identity/order를 보존한다.
3. hash가 검증된 frozen6d6ff 참조 모듈에서 새 fixture 파일로 mixed/clear/copy/AA/clip·cap/비병합·visits-only 데이터를 확보한다. 기존 frozen gzip은 덮어쓰지 않는다.
4. row-mask의 기존 h1 단언은 삭제하지 않고 부모 probe의 h1·순서와 leaf의 frozen coalesce로 분리하는 검토된 선 테스트 개정에 포함한다. 기존 debt81512 단언은 유지한다.
5. 12/20B,64B, historical peak, cap 선택의 변이 검출·정확/한 byte 부족·주소화된 오류 주입·최초 오류 객체·추가 native 차단·정리·새 관측 회복을 검사한다. ineligible 경로와 P11은 불변 회귀한다.
6. 선 테스트를 실제 로컬 브라우저에서 실행해 GREEN/미구현 RED/전제 부재를 구분하고 커밋한 뒤 좁은 제품 분기를 구현한다.

방문량은 줄어든다고 보장하지 않는다. 새 탐색 청구 때문에 accounting 경로의 총 방문량은 증가할 수 있고 기존 한도에서 새 거부가 생길 수 있다. 정확 delta와 오류순서를 동결 trace로 검증하며 한도를 올리지 않는다. 전체 비용표·모든 gate와 변이 목록은 검토 원문을 따른다.

원격CI·push·병합·배포·운영 자료 변경 보류는 유지한다. 실제 원문 대조나 최종 CI를 이 설계 승인으로 대체하지 않는다.
