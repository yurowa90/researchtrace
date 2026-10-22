# P8 자원 정책 · 공개 작업량 측정 시작

2026-10-23. 제품 한도 변경안이나 정상 추출 완료 기록이 아니다.

## 정책 원천

P8_COMPOSITION_SHARED_BUDGET_REVISION.md는 기존8M을 개발 중 정한 계약으로 설명하며 두 pass의 실제 누적 비용을 근거로 공유16M을 도입했다. PRODUCT_REQUIREMENTS.md와 AGENTS.md에는 고정16M 요구가 없다. 현재 hard cap은 여전히 집행해야 하며 정책·선테스트·위험 검토 없이 수치를 바꾸지 않는다. 기존 개별8M/read512MiB/peak와 원문·CTM·font·F/control·W·수명 검증을 유지한다.

## 첫 공개 측정의 범위

captured-group-witness-batch-pretests의 공개 native M fixture와 같은 경로를 사용했다. 페이지256×128, 그룹별2paint, disjoint1batch다. 그룹8/16/32와 실제 native translate(0,0)8회 또는0회로 원래 recipe depth를 독립적으로 바꿨다. 마지막 CTM이 같다는 이유로 명령을 합성하거나 검사를 생략하지 않았다. 실제 source는5488a43, 계측 실행 시 제품 소스는 변경하지 않았다.

총괄 unrestricted local Chromium에서6/6 PASS. 실제 read bytes와 witness callback 합계, visit 합계, surface cleanup을 검사했다. 아래 시간은 단일 로컬 실행의 page 생성·준비를 포함한 경과이며 CPU 보증·브라우저 일반 성능·취소 응답 시간으로 해석하지 않는다.

| 그룹 | recipe 깊이 | witness visits | native tracker visits | 경과 ms |
|---:|---:|---:|---:|---:|
|8|0|181744|25339|133|
|8|8|181744|78131|97|
|16|0|288380|57467|96|
|16|8|288380|177075|98|
|32|0|623604|128603|119|
|32|8|623604|396691|123|

witness와 native tracker는 별도 장부다. 이 fixture는 전체 bridge의 두 pass·planner·marker를 포함하지 않으므로 위 값을 전체 composition 비용·새 상한의 산정값으로 쓰지 않는다. 짧은 실행에서 시간 차이보다 명령수/실제 visit 계측을 우선한다. 첫 실행의 준비 비용과 JIT도 영향을 준다.

## 다음 필수 근거

전체 통합 경로에서 페이지 면적·paint 수·recipe depth·clip 수·겹침을 독립 변화시키고 같은 크기의 고비용 사례를 포함한다. phase별 actual visits/native calls/read/peak 및 실제 취소 전달을 측정해야 한다. 동기 JS 타이머를 hard preemption으로 주장하지 않는다. 새 정책은 유한한 공유 hard cap, 개별/read/peak 유지, exact/+1 선차단·누적/환급 없음·부분 결과 미발급·실패 cleanup 선테스트를 포함해야 한다.

현재25건 정상 읽기0/25라는 사실은 목표 미달의 증거이지 특정 새 상한의 근거가 아니다. 제품 상수는 변경하지 않았으며 공식Opus·최종CI·원문대조 조건도 해제하지 않는다. 배포와 운영 자료 변경은 하지 않는다.
