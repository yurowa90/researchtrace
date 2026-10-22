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

## 전체 통합 경로의 첫 측정

동일 공개 synthetic-mode2-marker-consumer-normal.pdf의2페이지를 composition-shared-budget 선테스트와 동일한 bridge/pinned native 경로로 측정했다. 기본scale1에서operator1208, nativeRGBA3,150,000bytes, 실제 두pass 모두 독립 원본RGBA와 정확일치, sharedVisits7,670,001, witness 진입counter3,120,434, 실제witness허용8M, 종료보유0이었다. page 생성/로딩 포함 단일로컬경과3,572ms이며 CPU/취소보증은 아니다.

scale0.75는bridge판정 자체는성공했지만 baseline 비교frame2개가일치하지 않아 정상 동등성 양성에서 제외한다. scale1.25는PDF_RASTER_LIMIT로거부됐고shared4,089,364 단계여서 공유16M부족의양성자료가아니다. 위 두 변형의검사프로세스종료코드0은정상PDF성공을뜻하지않는다. 이 전제불일치/별도한도를먼저규명하기전 페이지크기독립축 측정으로채택하지않는다.

측정은현제품코드·한도를변경하지않았다. 현재확인된전체통합양성은기본크기1조건이며, 새공유상한산정·25건원문대조완료의근거는아직부족하다.

### 페이지 크기 비교 전제 보완

최초 profile의baseline canvas는소수viewport를대입해floor했지만bridge는ceil이었다. 공개계측의baseline을제품과같은Math.ceil(width/height)로수정했고제품코드는변경하지않았다. 재측정scale0.75와1은두frame모두원본과정확일치하며성공했다. scale1.25는거부전완료한첫frame은일치하지만별도PDF_RASTER_LIMIT로거부됐다.

| scale | native RGBA bytes | 통합 visits | 정상 완료 | 원본 frame 일치 | 경과 ms |
|---:|---:|---:|:---:|:---:|---:|
|0.75|1774576|6507617|예|2/2|3286|
|1|3150000|7670001|예|2/2|3563|
|1.25|4926376|4089364|아니오|완료1/1|2469|

이표는1208operator동일공개PDF의면적축이다. 두정상조건과거부조건을구분하며,1.25의낮은visits는일찍거부된값이므로더효율적이라는뜻이아니다. 다음은가상paint/transform복잡도축의별도자료가필요하다.

scale1.25의정확거부원인도읽기전용으로확인했다. bridge reserve가103,470,456bytes를요청할때resident32,212,958bytes·기존limit134,217,728bytes여서거부됐다. 공유visits부족과구분하며메모리상한을변경하지않는다. 이진단은현재16M정책변경의필요비용근거로쓰지않는다.
