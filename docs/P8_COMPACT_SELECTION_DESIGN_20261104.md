# P8 compact 선택 정책 보완 설계

범위: 기본 비활성 로컬 후보의 선택 정책만 보완한다. 제품 원본, 운영 기본값, 실제 cap과 charge/step, 원문 검사와 borrowed 비용은 유지한다.

현재 compact가 줄인 resident 때문에 원본 band 성공 입력에서 dense를 골라 tail 예약에 실패한다. 가상 pair128x2 cap10668..10853 전체186개에서 원본10384B/1187visits 성공, 기존 후보 거부를 재현했다.

제안: 기존 createPlannerCompactCandidate에 선택 인자 preserveSelection=false를 추가한다. true는 enabled=true에서만 허용하고 이 새 후보의 manifest에 명시한다. per-call scalar compactSavedBytes=0을 선언하고 compact pixels의 모든 원소 검증·저장이 끝난 후 compactSavedBytes += 4*length-96. branch의 available만 peakLimit-resident-compactSavedBytes로 바꿔 dense와 band rows 모두 원본 기준을 사용한다. 실제 resident/peak/charge/visit에는 가산하거나 빼지 않는다. 음수 available을 거부하지 않는다. 기본 false는 기존 후보와 바이트 동일이다.

원본 projection이 들어가는 공통 입력에서는 resident+D=원본 resident이다. 같은 branch/rows와 후속 방문을 보존한다. D는 성공한 compact 목록에만 생기고 0<=D<=resident/2: compact 비용128+L*(4+borrowed), borrowed>=4, D=4L-96. 따라서 128MiB 제한 아래 안전정수다. scalar용 별도배열/객체 할당 없음. validation이 실패하면 가산 이전에 그대로 거부한다.

독립 선테스트: 186개 경계에서 raw success→new success/전체 결과 동결/signedzero/visits 보존, cap10900은 새 후보9744/1187(기존10854/1176과다름), visits1176은raw/new거부1187은통과. disjoint64 lists256x1 cap11406 rawdense11406/1161 new10766/1161. negative virtual disjoint128 lists1x256 cap12000 rawprojection거부 newband11843/3468; resident10412,D1664,available=-76. D0/fallback/mixedtyped/area cutoff, validation failure before accumulation, call-local reset, charge-before-allocation와 raw200seed 결과/visits/independent D를 검사한다.

목표는 원본-success 보존이다. 기존 compact가 추가로 얻던 성공·성능을 모두 유지하는 약속은 아니다. 원본 자체 dense tail의 cap 비단조성은 별도이며 여기서 고치지 않는다. 실제1건의 branch전 메모리거부 해결로 주장하지 않는다.

## 이후 보관량 보완 후보 — 아직 구현하지 않음

문자열 내용의 동등성만으로 payload 비용을 없애지 않는다. `page-support.ts:455`는 capture마다 JSON.stringify를 실행하고, `text-composition-plan.ts:106`은 문자열을 새로 만들지 않고 입력 값을 그대로 반환하면서 그 보관량을 청구한다. 따라서 공유 backing이나 불필요한 복사 2벌을 가정하는 할인은 근거가 없다. glyph별 slot/state/matrix도 `pdf-text-layout.ts:544`에서 새로 만들어지고, bridge의 glyph당 copyOwned 이후 같은 glyph의 paint 사이에서만 공유된다.

독립 검토에서 다음 최소 후보를 찾았다: 첫 text-fill 또는 text-stroke 이전 nontext에 한해 모든 기존 project/subset/safe/mode0 검사를 끝낸 뒤, 이후 읽지 않는 소유 픽셀 복사본 참조만 끊는다. dense는 seenText 이전을 건너뛰고 band는 첫 text 이전을 건너뛴다. 원본 support/planInput과 borrowed 비용·signature·source·방문 검사는 유지한다. 빈 배열로 바꿔 관측이 없던 것처럼 처리하지 않고 null tombstone을 사용해 잘못된 후속 읽기를 거부하는 계약이 필요하다. compact의 임시 descriptor32 비용은 유지하고 live view/buffer/length96+4L만 회수하는 보수안을 검토한다.

이는 공개 코드상의 수명 분석이며 실제 문서에서 회수 가능한 양이나 추출 성공을 측정한 결과가 아니다. 공식 선 검토·가상 RED·수명/오류순서·native 검증 전 실제 경로에 연결하지 않는다. 선택 정책의 D는 이 후속 수명 해제분까지 자동 보상하지 않으므로 결합 계약도 별도로 검토해야 한다.
