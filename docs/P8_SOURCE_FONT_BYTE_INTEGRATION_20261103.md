# P8 별도 로컬 바이트 계상 후보 연결

## 승인·동결 범위

사용자는 검토를 통과한 standalone 후보를 별도 로컬 PDF 경로에 연결하고 실제1건을 비교하도록 승인했다. 바이트 검사는 모두 유지하지만 byte 비교의 방문 단위를 최대8byte로 바꾸므로 같은8M 수치가 허용하는 작업량은 최대 약8배로 늘어난다. 제품 기본값 변경이나 기존 동작 완전 동등성으로 표현하지 않는다. 원격 CI·push·병합·배포·운영 자료 변경은 보류다.

기준은 `6c7e267`, standalone fixture SHA `430e23e7d41257759b6204d49f03e1376c9ddb5c0887fe60c5623b8d48bd30a6`다. 기존 standalone23검사와 실제 reader 연결 검사는 구분한다. 원래 fixture·제품 파일은 수정하지 않고 후보 Vite 변환과 가상 테스트만 추가한다.

## 공식 Opus 설계 검토

공식 CLI2.1.317, `claude-opus-5-5`, medium의 새 세션에서 `DESIGN_ACCEPT_WITH_TESTS`를 받았다. 공개 코드와 가상 후보만 제공했다. 필수 조건은 다음과 같다.

- guard가 원 accounting의 private identity를 판별하고, 별도 flag를 bind와 comparator에 전달한다. comparator는 guard의 wrapped visit을 사용한다. wrapper에 brand를 붙이지 않는다.
- 두 제품 파일 SHA와 모든 교체 지점을 확인한 뒤 변환한다. HMR은 끄고 하나의 glyph 모듈에 factory·private WeakSet을 둔다. 후보 비교 횟수 양성·closed guard 내부 generic 비교0을 실제 실행에서 확인한다.
- sourceChecks2회, equalBytes 호출1회, bind 호출은 검토 발췌상2회였으나 전체 파일에서8회(렌더7·후속guard1)를 확인해8회로 고정하며, requested.reserve256 한 곳을 고정한다.
- 페이지 factory metadata를128B에서512B로 선청구한다. 문서64MiB 상한은 유지하지만 페이지당384B를 더 소모하는 후보 계약이다. 기준/후보의 정확·부족 경계를 각각 검사한다.

B1의 인터페이스 혼동은 기존 fixture를 조용히 바꾸지 않고 별도 runtime source의 explicit flag로 해결한다. generic 제품 comparator 본문은 그대로 보존한다. 원래23검사를 새 연결 검증으로 대체하거나 합쳐서 주장하지 않는다.

## 검증 순서

1. 독립 선 테스트 작성·실패 확인·로컬 커밋.
2. 별도 변환 구현. 원본 SHA/교체 개수, 타입·모든 byte·공유 예산·wrapper 예외 검증.
3. 샌드박스 밖 로컬 Chromium에서 원래 대조군과 후보의 native/변조/중단/재진입·페이지8M/문서64MiB 경계를 검증.
4. 승인된300초·native64M·공유128M 프로필에 byte 후보만 추가해 실제1건을 로컬 비교. 과거 source-cost probe는 brand를 바꾸므로 포함하지 않는다. 외부 요청·쓰기0, 원본/제품 SHA 불변, 실제 closed 경로 사용을 확인한다.
5. 결과를 계층별로 기록하고 공식 Opus 최종 연결 검토를 받는다. 실제1건 reader 반환과 필드 의미 대조·25건·운영 성공은 구분한다.

## 선 테스트 시점

제품의 실제 byteLength/equalBytes 함수를 추출해4099byte에4100visit이라는 기존 기준을 확인했다. 새 후보의514visit 계약과 다르며, API 부재 실패를 기존 제품 결함 재현으로 표현하지 않는다. 새 Node13개는 기준1 PASS·후보 API 부재12 FAIL이다. 구현 전 커밋에 이 상태를 남긴다.

하네스는 후보 플래그를 켰을 때만 새 경로를 쓰도록 확장했다. 샌드박스 밖 로컬에서 기본 profile의 observer4/4·slope7/7이 PASS였다. 페이지8M·문서64MiB 정확/부족·동시부족·변조·revocation 기준을 유지했다. candidate profile은 아직 실행 전이다.

연결 구현·실제1건 결과는 아직 없다.

## 후보 구현·로컬 가상 검증

선 테스트 커밋 `f267d47` 뒤 후보를 구현했다. 원 제품의 bind 호출 수는 발췌2개가 아닌 전체8개이며 렌더 중7개·후속guard1개다. 전체 SHA와8개 개수를 고정하고 후속guard 한 곳만 flag를 전달한다. fixture를 IIFE로 이식해 기존 intrinsic 이름 충돌을 피했다. factory와 brand는 같은 glyph 모듈에 있고 query suffix·HMR을 거부한다. 두 파일 적용 확인은 실제 runner가 `assertApplied()`를 호출한다.

- Node: 기존 standalone23 + 새 연결15 =38/38 PASS. 마지막 두 모듈 적용/HMR gate 검사는 최종 Opus 입력 동결 뒤 추가된 테스트이며 구현은 그대로다.
- Chromium(샌드박스 밖 로컬): 기존 profile observer선택4/4·slope7/7, 후보 profile observer전체27/27·slope7/7 PASS. 모두 가상 PDF다.
- 각 query에서4guard·각font의 `1+ceil(bytes/8)` 비용·closed guard 내 generic 비교0·guard 종료 시 활성0을 확인했다. 정상 guard의 기준/후보 비용 차이는 font 길이에서 독립 계산한 값과 일치한다.
- 가상74,664byte font에서 한 query 비용은550,998→289,674visit이었다. 차이261,324는 `4*(74664-ceil(74664/8))`와 일치했다. 그 외 본문22visit과 query별 metadata3,990,464B는 같았다. 메모리 초기값은 페이지당384B 더 청구했다. 자연 반복은 기준page8M·후보doc64MiB에서 각각 거부됐다. 시간 단축이나 실제문서 성공을 뜻하지 않는다.
- 대상 ESLint·Prettier·diff 검사 PASS. 전체 server/browser/build/원격CI 재실행 아님.

실제1건과 공식 Opus 최종 연결 검토의 결과는 아래에 기록한다.

## 실제1건 및 최종 검토 결과

공식 Opus5.5 최종 `PASS_SCOPED`, 재현 가능한 차단0이다. actual runner는 검토 입력에 없고 실제 학생 자료도 제공하지 않았다. 초기 성공 이후가 아닌 실패 후에도 active guard0을 확인하도록 테스트를 보강했다. 비-brand 실제 guard의 generic 계측, 일부 byte 비교 후 reserve에서 abort/reentry, 길이 차이, 두 모듈 적용/HMR 거부도 보강했다. 구현은 검토본과 바이트가 같고 최종 Node39/39·후보 Chromium29+7=36/36 PASS다. 기준 Chromium4+7=11/11과 구분한다. runtime모듈말미초기화·문서간 재진입의 보수적 진단오탐·제품화capability분리는 비차단 후속 범위로 남긴다.

네트워크 송신을 loopback으로 제한한 macOS 로컬 실행에서 실제1건10쪽이140.6초에 reader 반환까지 완료됐다. 원본·제품 SHA는 같고 신원은 일치하며 외부 요청·쓰기·페이지오류0이었다. closed32비교·8guard·closed내generic0·종료active0이다. 새 byte 경로가 사용된 양성 근거가 있다.

다만 **필드 추출 성공은 아니다.** 성적·출결·활동은 모두0이며 blocking283·출결경고2가 반환됐다. 표 인식79·본문 이어짐193·숫자 해석7·행 모호성2·필수 구역1·미지원 내용1이다. 진단 간 파생 관계가 있어283개의 독립 결함으로 세지 않는다. 숫자 오류도 실제 성적값이 틀렸다는 뜻으로 단정하지 않는다. 공개 코드 대조에서 native `fail()`은 모든 배열을 비우고, 일반 `issue()`와 성적그룹 거부는 제거 범위가 다름을 확인했다. 최종 unsupported-content의 정확한 분기는 결과만으로 식별되지 않는다.

25건 정상reader 확대는 하지 않았다. 다음은 해당 파서 분기의 원문 위치 진단과 가상 회귀이며, 차단을 우회하거나 빈 칸을0으로 바꾸지 않는다. 기존 kordoc25건 구조·주소 대조와 메모리 초안 저장/재조회는 별도 근거로 유지한다. 영구저장·사람검수·교육과정·운영 검증을 완료 처리하지 않는다.

[집계 검증 기록](P8_SOURCE_FONT_BYTE_INTEGRATION_VALIDATION_20261103.json). 실제 출력과 상세 수신 기록은 비공개 Git 제외 폴더에만 있고 공개 문서에는 원문·이름·성적·비밀값을 포함하지 않는다.
