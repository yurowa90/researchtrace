# P8 실제 잉크와 학교 읽기 연결 · 선 계약

상태: 독립 Astra 설계를 정리한 구현 전 계약이다. 실제 문자 모듈269쪽 통과를 학교 추출 완료로 확대하지 않는다. 공동 과목 세특 의미 해석은 별도이며 여기서 변경하지 않는다. Astra 선 테스트 → 총괄 RED·테스트 커밋 → Sol 구현을 적용하고, 공식 Opus 최종 검토와 최종 HEAD CI 전 병합하지 않는다. 배포·운영 자료 변경은 하지 않는다.

## 증거 분리

기존 `textPaints`는 showText operator별 unique order와 Unicode coverage에 유지한다. 실제 glyph별 bbox를 여기에 중복 대입하거나 첫 glyph만 남기지 않는다. 실제 텍스트 가림·빈 셀 침범은 관측된 모든 glyph paint로 판정한다. broad text bbox가 글자 사이 빈 공간을 덮는다는 이유만으로 실제 빈 셀을 차단하지 않는다.

source graphics paints·hazards·images와 hidden text 차단은 유지한다. actual ink 부재가 미관측이나 실패를 뜻하면 통과시키지 않는다. observer가 입증한 no-draw 공백과 zero-metrics fill만 무잉크로 인정하며, mode2의 fill·stroke는 둘 다 보존한다. 관측 실패 뒤 legacy 경계로 재시도하지 않는다.

## 닫힌 reader와 소유권

새 observed reader는 고정 PDF runtime과 ownerDocument를 받아 실제 document/page의 숫자 snapshot·viewport·render를 직접 사용한다. 외부 render callback, observer 결과, `verified` 또는 caller의 textInk를 받아 승인하지 않는다. observer는 PDF 폰트가 로드되기 전에 생성한다. 필요한 source 폰트 준비·실제 render·기록 bbox 수집과 observer 성공을 같은 흐름에서 수행한다.

전 페이지 관측·coverage·profile 선택·reconcile을 reader 내부에서 완료한 후 최종 TextPage·items·structure를 동결하고 비공개 WeakMap에 등록한다. 등록 정보는 reader session/generation, 실제 document/page 신원, page 번호, snapshot, viewport 및 전체 숫자 paint manifest를 포함한다. 등록 API는 외부에 제공하지 않는다. 전체 페이지가 같은 활성 session의 연속된 집합인지 strict parse 진입점이 검사한다. 복제·다른 페이지·변조·누락·취소된 generation은 실패하며 legacy 혼용을 금지한다. 외부에는 ParseResult와 집계 diagnostics만 반환한다.

기존 plain 합성 fixture용 legacy parser는 보존한다. 임의 textInk 필드를 붙여 실제 관측 증거로 취급하지 않는다. browser의 fetch·파일 제한·해시·권한 경계와 미리보기 API는 유지한다. 실제 관측 취소·settle·descriptor 복구·bitmap 해제·PDF 자원 정리 순서를 보장하며 이전 session 정리 전 새 관측을 시작하지 않는다. 렌더 fulfilled 뒤 재취소는 하지 않는다.

## 공간 인덱스

순수 숫자 기하 helper는 verified 증거를 만드는 API가 아니다. 고정 격자로 후보를 좁힌 뒤 원래 bbox의 정확한 양의 면적 교차를 검사한다. 접하는 경계는 교차가 아니며 epsilon 확대·축소를 하지 않는다. 동일 operator의 여러 glyph/paint를 전부 서로 다른 row ID로 보존한다. query 내 버킷 중복만 ID로 제거하며 제거 전 방문도 예산에 포함한다.

상한은 페이지 glyph50,000·paint100,000, 문서 전체 인덱스 등록1,000,000·후보 방문4,000,000·실제 교차 비교2,000,000이다. 모든 index가 같은 문서 예산을 공유하며 초과 시 고정 제한 오류로 전체 읽기를 거부한다. 일부 glyph 생략·임의 bbox 합집합·broad fallback은 없다.

## 검증 순서

1. pure 공간 인덱스의 정확 교차·순서·동일 order 보존·그리드 경계·복사 소유·상한 거부를 독립 합성 선 테스트로 고정한다.
2. 닫힌 reader/sidecar의 소유권·전 페이지 완전성·변조·stale·취소·fallback 거부를 검증한다.
3. parser 가림·빈 셀 소비를 실제 ink와 legacy 경로로 분리하고 기존 hazards를 유지한다.
4. 학교 read 호출부터 parser 결과까지 공개 합성 PDF로 실제 로컬 브라우저 통합을 검증한다.
5. 승인된 실제25건을 비공개 로컬에서 정상 읽기 경로로 재실행하고 성적·출결·세특 값/귀속/누락을 원문과 대조한다. 부분 모듈·진단 성공은 이 단계의 대체가 아니다.

## pure 계산 검증 체크포인트

`0f33733`은 독립67개 및 총괄 전체 서버2,487개를 통과했다. 이 helper는 관측 증거를 승인하지 않는다. 정적 후속검토에서 복잡도는 O(등록 + 방문 + 1024×(index 수 + query 수))로 확인했으며, 닫힌 reader는 index/query 호출 수도 유한하게 제한해야 한다.

## parser 소비 · 독립 선 계약

`visibleText`는 초기 source association용 visible broad text index로 유지한다. 관측된 실제 ink와 구분한다. 두 빈 셀 검사에서는 source graphics/hazards/images/hidden text를 유지하고 visible broad text만 actual ink로 바꾼다. 최종 visible text 가림은 모든 glyph fill/stroke의 실제 bbox로 검사한다.

sidecar의 `hasOccludedGlyph(protectedBoxes)`는 페이지당 호출 시도 1회만 허용하고 빈/실패 입력도 회수를 소비한다. reader 내부에서 보호 영역 index를 만들며 4개/page·160개/doc와 기존 공통100,000 query·공유 geometry budget을 적용한다. glyph/order/bbox를 합치거나 첫 paint만 남기지 않는다. strict positive 교차를 사용하고 plain fixture 기존 경로는 유지한다. caller textInk·mixed/stale/누락 집합·관측 실패를 legacy로 재시도하지 않는다.

공개 실제 브라우저 선 회귀에서 native 원본/빈 표/canonical/실제 glyph cover 차단/픽셀 oracle은 통과하고 gap fixture는 grade[]로 RED다. gap은 원본 픽셀과 동일하고 cover는 실제 픽셀이 다르다는 별도 oracle을 통과했다. mode2 stroke-only·두 번째 glyph 가림·정확 경계/극소 교차·빈 셀 ink 침범·단일 query 재호출 및 공유 예산의 추가 회귀를 통합 검토에 포함한다. 이 계약은 학교 UI나 실제25건 대조 완료를 뜻하지 않는다.

## 학교 read 연결 · 선 경계

`browser.ts`의 권한 fetch·same-origin/no-store·1MB 미만·크기/magic/SHA-256·40쪽·60초·암호·미리보기 경계는 유지한다. observer factory는 getDocument 이전에 생성하고 fontExtraProperties를 켠다. 기존 페이지 수집/parse 중복은 reader로 대체하되 실패 시 legacy 재시도하지 않는다. 추출 성공 뒤 PDF는 미리보기용으로 유지한다.

정리는 abort → reader 및 preview 정리/settle → loadingTask.destroy 순서로 한다. outer read.catch가 destroy를 기다리므로 destroy는 outer read promise를 다시 기다리지 않는다. idempotent closing promise와 최초 stopReason을 유지한다. getPage/getOperatorList/getTextContent의 미응답 취소와 read/parse 고정 오류 구분은 독립 선 회귀로 검증 후 보완한다. 원본 예외 메시지는 UI에 전달하지 않는다.

UI는 이전 세션 정리 뒤 새 세션을 만들고 비동기 권한/결과/catch/finally마다 요청/세션 신원을 확인한다. close→새 mount 재열기는 module 또는 상위 disposal barrier로 이전 정리와 직렬화한다. 기존 관리자/학생/명부 판본 검증과 확인 전 저장 금지·자동 POST 없음은 유지한다.

## source association 계산량 후속

`809664a`는 독립34개 선 회귀 RED 후 기존 EPS source association을 shared spatial index로 옮겼다. `intersectsAnySource(queryPaint)`의 최종 판정은 index target을 첫 인수로 한 기존 EPS식 그대로다. 인수를 뒤집으면 부동소수점 경계 결과가 달라지는 합성 반례를 보존한다. actual ink의 strict 교차는 변경하지 않는다.

단일 sidecar 메서드는 `hasUnsupportedProtectedPaint`로 이름을 바꾸고, 보호영역 index 생성 후 모든 source paint의 보호영역/broad visible text 관계를 먼저 확인한다. 이후 실제 glyph 모든 paint의 후속 가림을 검사한다. 두 단계의 조회가 같은 100,000회 query·공유 방문/비교 예산을 소비하며4 index/page·160/doc를 유지한다. plain legacy의 기존 source loop는 그대로다. 총괄 actual Chromium7/7과 담당 source+pure101/101은 통과했다. 독립 취소 선 회귀3개는 별도 미완료이며 최신 전체Node는2564PASS/3FAIL이다.
