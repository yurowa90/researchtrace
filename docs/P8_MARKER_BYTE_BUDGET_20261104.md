# P8 B8 표식 검사와 글꼴 바이트 비교의 공통 예산

상태: 공식 Opus 설계 검토는 option (b)의 제한 조건을 요구했다. 실제 native RED를 먼저 커밋한 뒤 별도 후보를 구현했다. Node 24개와 관련 회귀 107개 통과, 공식 Opus 정적 최종 검토 PASS_SCOPED·차단0이며 native/경계 최종 묶음14개가 통과했다(산술 보조1개 포함). minimumVisits 실제 native 분기와 source-mismatch 경쟁 검사도 통과했으며, 로컬 실제1건 진단 읽기와 제품 채택·배포 승인을 구분한다. B7 `959d99c`에서 이어지는 별도 로컬 후보이며 원 제품과 운영 기본값·원문·한도를 변경하지 않는다. 모든 바이트를 비교하면서 8바이트당 한 방문으로 계산하는 승인된 로컬 비교 계약을 새 guard에도 연결한다. 이 회계 단위는 실제 CPU 시간의 보증이 아니다.

## 문제와 유지할 경계

B7의 `markerAccounting`은 일반 객체여서 기존 closed 비교 경로를 사용하지 않는다. 글꼴 byte마다 기존 `visitMarker`가 증가한다. 그 callback의 실제 `PDF_RASTER_LIMIT` 오류도 glyph guard가 일반 검증 오류로 바꿀 수 있다. 일반 외부 accounting의 오류 정책을 전역 완화하거나 오류 문자열만으로 내부 오류의 소유권을 인정하지 않는다.

- 모든 기존 표식 방문, weighted 방문, 글꼴 검사와 잔여량 검사는 **동일한 누적 800만 회 예산**을 쓴다. guard별 counter·초기화·별도 상한·검사 결과 캐시는 금지한다.
- 기존 바이트 비교 순서와 불일치 검출을 보존한다. lane·tail·미정렬 위치의 바이트를 건너뛰지 않는다. generic 객체는 원래 방문 순서를 유지한다.
- 타입·길이·buffer 안정성 검사를 유지한다. detached/resizable/shared buffer는 closed 경로에서 거부한다.
- 원문 글꼴·배치·기여·가림·clip·두 렌더 검증과 memory/read/native/shared 한도는 유지한다. counter의 소유권과 바이트 방문 단위만 별도 후보 안에서 다룬다.

## 확정할 구현 계약 (공식 검토 D1–D11)

canonical glyph runtime의 고정 factory가 marker counter를 유일하게 소유한다. 외부 visit/counter/initial/cap/unit이나 기존 객체의 브랜드 등록 API는 제공하지 않는다. 기존 bridge 방문과 잔여량 조회를 이 한 객체로 연결한다. factory와 관련 closure는 기존 reserve 초기화 이후 선청구하고 만든다. 기존 resourceError 생성 경로와 객체 정체를 보존한다.

- 별도 marker 브랜드를 만들지 않고 기존 private closed WeakSet 하나를 쓴다. factory는 `createClosedMarkerAccounting(reserve, fail)` 두 인자만 받고 0에서 시작하는 고정 800만 counter를 소유한다. `visit(n=1)`은 invalid·초과 때 count를 바꾸지 않는다. 실패 callback이 throw하면 이후 남은 양의 방문이나 `visit(0)`은 기존 의미대로 허용한다.
- fail이 정상 반환하면 고정 `SOURCE_FONT_MARKER_FAIL_RETURNED`로 실패하고 이후 방문도 거부한다. fail 실행 중 재진입은 `SOURCE_FONT_MARKER_REENTRY`로 거부한다. WeakSet add, safe-integer, freeze intrinsic을 초기화 시 캡처한다. 기존 source factory의 같은 WeakSet 등록도 캡처된 add를 사용하여 그 경로의 위조를 막되 정상 방문 의미는 유지한다.
- reserve 정의 직후, native/session 자원 생성 및 active=true 이전에 고정 512바이트를 선청구하고 페이지당 counter를 정확히 한 번 만든다. 이때 resident=0, maxPeak는 고정 128MiB 이상이다. factory TypeError가 기존 outer catch에 정규화되지 않도록 try 밖에 두며 정상 callback 인자는 두 함수로 고정한다. 인위적인 factory 실패는 기존 signal.check보다 먼저 관측될 수 있다. 기존 B7 호출부 384바이트는 보수적 청구로 유지한다. 모든 marker 방문과 minimumVisits 잔여량 확인이 같은 count를 쓴다. 원본 markerVisits token은 4개다. 고정 H0에서 초기 resident의512 청구와 planner resident+512/workspace-512 보존을 확인한다. 원본 planner가 남은 공간을 모두 예약하므로 전체 peak는 같으며, stats나 regionRetainedBytes가512 증가한다고 해석하지 않는다.
- 오류 복원 위치는 bridge-private fontGuard wrapper 한 곳이다. guard 실행 중 counter의 원래 resourceError가 발생했을 때만 최초 객체를 보관한다. 내부가 오류를 다른 값으로 바꾸거나 삼켜도 wrapper가 그 객체를 던진다. 재진입·source mismatch·abort·reserve 실패가 먼저면 기존 generic 오류 정책을 유지한다. glyph catch 본문은 바꾸지 않는다.
- reserve 초과가 glyph guard 안에서 generic으로 바뀌는 기존 동작은 이번 범위에서 고치지 않고 characterization 검증과 후속 항목으로 남긴다.
- 별도 candidate는 기본 off, HMR false, canonical ID, 세 원본 및 fixture hash pin, 정확한 역복구를 요구한다. 원 제품과 기본 Vite 구성은 수정하지 않는다. 생성 결과의 편집 기록은 `manifest.layers=[{module, edits:[{before,after}]}]`로 제공하며 역순 복원하면 직전 layer와 최종 원본이 정확히 같아야 한다. B7 삽입은 pure insertion이고 B8 counter 교체는 pin된 replacement라서 이를 pure insertion이라고 부르지 않는다.
- test hook은 테스트 transform에만 존재하고 실제 counter.visit를 호출한다. 제품 후보에는 진단 hook을 포함하지 않는다. 정상 렌더·실제 두 guard·정리·producer 소유권과 generic 음성을 별개로 관측한다.

## 선 테스트와 다음 순서

독립 Node 초안은 고정 경계·가중 방문·공유 누적·모든 byte 위치·위조 브랜드·generic 동작을 확인한다. native 초안은 원본 H0와 같은 두 렌더를 사용하고, 첫째 또는 둘째 추가 font guard 안에서 동일 counter를 정확히 소진한 뒤 원래 guard를 호출한다. callback에서 발생한 genuine resource 오류와 최종 오류의 정체·정리·재사용 거부를 비교한다. fabricated 사전 throw는 대체 증거가 아니다.

공식 선 테스트 제안 반영 → 실제 RED 확인·명시적 커밋 → 별도 후보 구현 → 로컬 Node/native 검사 → 공식 최종 검토 → 승인된 실제1건 대조 순서다. API 부재는 premise RED로 분리한다. 실제1건 정상 필드 대조 전25건으로 확대하지 않는다. 원격CI·push·병합·배포·운영자료 변경은 보류한다.

## 구현 전 실제 실패 확인

샌드박스 밖 로컬 Chromium에서 외부 요청을 막고 기존 B7 + 원래 glyph로 가상 H0 4개 검사를 실행했다. 정상 대조와 generic 오류 그룹은 통과했다. 첫째·둘째 추가 font guard 2개는 실제 동일 marker counter를 800만으로 채운 뒤 원래 guard가 한도를 넘을 때 **의도한 behavior RED**였다. 원래 producer가 생성한 resource 객체를 glyph callback이 그대로 잡았지만 bridge로 전달할 때 `PDF_GLYPH_INK_NOT_VERIFIED`로 바뀌었다. 둘째 guard 이전 두 query 완료도 확인했다. 이 검사는 post-observe 직접 inspectMarker 경계이며 전체 reader/원문 정확성 검증은 아니다. 실행 50,484ms, 2 PASS / 2 RED, skip 0.

Node API 부재 RED는 별도로 기록하며 동작 실패의 대체 근거로 삼지 않는다.

## 관측 위치 해석

Astra와 native 테스트 설계 대조로 공식 의사코드의 두 표현을 좁힌다. guard1 이후 guard2 시작까지에는 query/helper 방문 비용이 있으므로 연속 합에 이를 포함한다. minimumVisits 검사는 post-observe guard보다 앞선 observePage 단계다. 또한 guard 전체 비용의 마지막 방문이 반드시 byte chunk는 아니므로 late-byte 한도 초과는 실제 closed-byte visit 위치를 별도 관측해 입증한다. glyph/bridge 내부 generic 정규화는 유지하고 새 private wrapper가 복원한 이후 경계에서만 원래 resource 객체의 동일성을 기대한다.

고정 baseline RED 재현 파일은 내용 변경 없이 `tests/browser/marker-byte-budget.red.mjs`로 이름만 옮긴다(SHA256 `1d9d9a7d36a2fdb04d87181595fb7bf114ac8d530e5c36e5bd10c0dbeb4cdf5b`). 기존 B7의 결함을 의도적으로 다시 재현하는 수동 검사이므로 일반 `*.test.mjs` 회귀와 분리한다. 실행 명령은 `P8_MARKER_BYTE_MODE=baseline node --test tests/browser/marker-byte-budget.red.mjs`이며 예상은 2 PASS / 2 RED다. 수정 후보의 통과 판정은 별도 `marker-byte-candidate.test.mjs`에서 동일한 실제 overflow와 최초 오류 객체를 확인해야 한다.

## H0 메모리 기대값 정정

첫 native 후보 실행은 11/12 PASS였고, 유일한 실패는 전체 peak가512 늘어야 한다는 사전 기대였다. 기대를 바꾸기 전에 수치 관측만 추가한 재실행으로 B8 첫 reserve=512·직전 resident0·init resident/peak512를 확인했다. planner 직전 resident는 baseline88,686,062/candidate88,686,574이고 workspace는45,531,666/45,531,154로 정확히512 줄었다. 원본 bridge2481의 `workspace=min(PEAK_LIMIT,maxPeak-resident)` 예약으로 양쪽 peak는 고정134,217,728이다. 메모리 누락이 아니라 잘못된 peak 기대였다. 따라서 초기512 실제 청구·planner까지 유지된512차이·workspace의512감소·고정 cap·동일 read/retained를 검사하도록 수정했다. 제품 후보 바이트는 바꾸지 않았다. 공식 검토 G2의 peak 표현은 이 실제 관측으로 정정하며, 최종 검토가 수정된 테스트를 다시 실행했다고 주장하지 않는다.

## 실제1건 비교

승인된 실제1건을 약136.9초에 다시 비교했다. 10쪽·20프레임·bridge 반환10회를 마쳤고 이전 동결 B7의 전체 렌더·페이지 관측과 같지만 **정상 추출은 미완료**다. 후속 원문 검증의 `PDF_INK_GEOMETRY_LIMIT`가 확인됐고 browser는 `PDF_TEXT`를 반환했다. 최초 자원 위치는 생성 reader558행이며, 원본 observed-read422행의 `reserveSource` 검사다. 실제 실행의 probe 입력 해시와 다시 생성한 코드를 대조해 일치했다. 잘못된 예약값 또는 누적64MiB 초과 중 어느 조건인지는 아직 수치 관측 전이며 source 방문 counter 초과로 단정하지 않는다. 반환 필드 배열이 없어 성적/출결/활동0이라는 정상 결과로 취급하지 않는다. 외부요청·쓰기·페이지오류0, 원본/제품 불변, canvas/context/cleanup 정상이다.25건으로 확대하지 않았다. 다음은 메모리 한도를 유지하고 예약 크기·누적 예약량·호출 위치만 제한된 숫자 진단으로 관측해 실제 거부 조건과 반복 예약을 구분하는 것이다.


## 최종 로컬 검증 범위

샌드박스 밖 로컬 Chromium·localhost 전용 네트워크에서 최종 native/경계14개 통과, 실패/skip0,139,231ms다. 산술 보조1개를 포함한다. 실제 minimumVisits 진입 허용/거부와 한도 직전 첫 source byte 불일치도 실제 코드 분기에서 확인했다. unsupported-buffer native 주입은 하지 않았고 독립 Node 거부 검사는 통과했다. 전체 프로젝트 빌드·전체 브라우저 회귀·원격CI는 미실시다. 실제1건 비교 뒤 후속 G1/source-mismatch 검사가 완료된 순서도 검증 기록에 남긴다. 공식 검토는 코드의 제한된 PASS이며 모든 runtime gate나 P8 완료 승인이 아니다.
