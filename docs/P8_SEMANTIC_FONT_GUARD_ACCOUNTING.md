# Semantic source-font guard 비용 연결 설계

2026-10-22. 제품 수정 없는 최소 후속 설계. 대상은 `glyph-ink-observer.ts`의 원래 `assertSourceFonts`, bridge의 내부 capability, reader의 semantic query 연결이다. 모든 pixel query의 수명 정책을 확대하거나 별도 권한/token/HTTP API를 만들지 않는다. 이번 산출물은 이 문서 한 파일이며 구현·브라우저 재실행 결과가 아니다.

## 확인된 선행 증거

총괄 실행의 공개 `work/p8-review/font-lifetime-three-20261022.log`를 확인했다. 실제 원본 RGBA/제목 member/최종 registry/정상 query 및 원래 source-font guard 전제 뒤 다음 세 경우가 기대 assertion에서 실패했다.

- 정확히 결합된 FontFace 삭제 및 원래 guard 거부 뒤에도 semantic query가 예외 없이 반환했다.
- 정상 title 배열의 index descriptor trap 안에서 같은 삭제를 수행해도 query 끝에 거부하지 않았다.
- 기존 page `sourceChecks`를 7,998,000으로 설정했지만 query가 `PDF_INK_GEOMETRY_LIMIT`를 내지 않았다. 제목 본문 자체의 비용 <2,000, 선택 font byte 길이 >2,000, font와 원래 guard 정상이라는 전제를 구분했다.

이 증거는 앞뒤 검사 및 실제 공유 비용 청구가 필요하다는 범위다. 64MiB 경계, 모든 입력의 성공, 다른 glyph query의 font 수명까지 검증한 것은 아니다.

## 1. 호출 경계

bridge output의 내부 pixels에 `assertCurrentSourceFonts` capability를 둔다. 기존 일반 `checked()`에 전체 source 비교를 넣지 않는다. 동작은 다음 순서다.

1. 기존 `checked()`로 현재 bridge/session/region lifetime 확인.
2. 재진입 latch 설정 후 first와 verification output의 **원래** `assertSourceFonts`를 각각 호출.
3. 기존 `checked()` 및 latch 상태 재확인 후 반환.
4. 어떤 실패도 현재 bridge session과 관련 region budget을 revoke한다. latch는 finally에서 정리하며 이미 revoke된 상태를 복구하지 않는다.

reader `hasUnsupportedSemanticAnchor`는 기존 `guarded()` 내부에서 첫 capability 호출 → `unsupportedSemanticAnchor(items)` → 끝 capability 호출 → 결과 반환 순서로 실행한다. 내용상 `true`인 경우도 정상 반환 전에 끝 검사를 거친다. 본문이 이미 예외를 던졌다면 추가 guard 실행으로 원래 LIMIT을 덮지 않는다. query 입력의 own-descriptor trap에서 font가 삭제되는 경우 첫 검사는 통과하고 끝 검사가 거부한다. 정상 결과/visibility를 캐시해 다음 query를 승인하지 않는다.

## 2. 최소 accounting 전달

원래 guard에 내부 optional accounting 경로를 추가하는 방식을 권고한다. 기존 무인자 render/finish 호출의 동작은 유지한다. accounting은 reader의 같은 page `step`과 문서 공통 `reserveSource`에 연결한다. callback의 성공 자체는 권한이 아니며 검증을 생략하는 플래그로 쓰지 않는다. 실제 source/font 확인은 항상 수행한다.

- `visit()`은 기존 page `sourceChecks`에 연결한다. 새 8M pool이나 guard별 counter reset을 금지한다.
- `reserve(bytes)`는 기존 document-wide 64MiB `reserveSource`에 연결한다. 비용 예약은 해당 배열/map/임시 key 목록 생성 전에 한다. 기존 누적 장부에 임의 refund를 추가하지 않는다.
- callback을 API 호출마다 caller가 선택하는 정책으로 노출하지 않는다. bridge와 reader의 내부 연결에서만 제공하고 `VerifiedPageInk`의 외부 소비자에는 accounting 옵션을 넘기지 않는다.
- 최초 구현은 각 실제 접근 직전의 방문 청구를 권고한다. 신뢰된 상한을 미리 산출해 한꺼번에 예약하는 방식도 가능하지만, mutable 현재 font/배열의 증가를 놓치지 않는 별도 증명이 필요하므로 이번 최소안에 혼합하지 않는다.

guard 1회에 step 1개만 청구하거나, 모든 작업을 완료한 뒤 stats만 더하는 것은 불충분하다. font bytes를 1KiB당 한 방문 등으로 새로 환산하는 것도 이 설계의 비용 단위가 아니다.

## 3. 원래 helper별 비용과 보존 조건

| 경로 | 청구·검증 위치 | 반드시 남기는 동작 |
| --- | --- | --- |
| `same(source, owned)` | node 진입 및 각 array index/object key를 읽기 전에 visit. key 목록은 생성 전 reserve. 현재 array 길이는 owned 길이와 먼저 대조 | primitive/NaN 수치 동등, array 길이, own key 개수·존재, 모든 child의 원래 값 비교. shape/count/hash만으로 대체 금지 |
| string 비교 | 타입·길이부터 대조. 같은 참조/primitive fast path와 실제 문자열 비교를 구분하되, 긴 비교는 bounded 문자열 길이 기준의 보수적 선청구 가능 | 원문 Unicode 값 동등성 유지, NFC 변환 등 추가 금지. 이 청구는 JS 엔진의 실제 CPU cycle 측정이 아님 |
| `equalBytes` | intrinsic byteLength와 pinned 길이/range 확인 후, 매 byte 접근 전 visit | byte content 전부 비교. buffer/range identity만으로 대체하거나 최초 검증 결과 재사용 금지 |
| font binding | reference 순회/resolve 및 scalar·descriptor 비교 전에 visit | 동일 font object, loadedName, matrix, buffer/offset/length, pinned bytes 결합. assertion 중 새 binding을 생성하지 않음 |
| fontMatrix | 현재 값 한 번 확보, 허용 배열/typed brand와 **길이 6을 allocation/iteration 전에** 확인. 6원소의 저장공간 reserve 후 각 읽기 전 visit | 현재의 유한수·대각 양수·나머지 0 및 pinned matrix 동등. 임의 iterator를 `Array.from`으로 끝까지 실행한 뒤 길이를 검사하지 않음 |
| `faces(fontSet)` | 배열 header 선예약, 각 iterator advance/원소 저장 전에 visit/reserve, 기존 최대 2,048 유지 | 원래 current set에서 실제 FontFace identity/family/status 조회. 이전 목록을 현재 membership의 대용으로 재사용 금지 |
| face matching | filter/includes/descriptor map/some의 실제 방문 전에 visit; 결과 배열 생성 전 reserve 또는 같은 의미의 계수 순회 | family에 정확히 한 face, loaded status, 초기 face 제외, pinned face identity, 모든 기존 FACE_DESCRIPTORS 동등 |
| guard 행정 검사 | 양끝 source/document/state/latch 검사에 필요한 접근도 청구 | cleanupSucceeded, sourceSignal, assertDocument/capture 안정성, sourceInput/OPS/viewport identity와 내용 검사 유지 |

원래 source guard는 deep source/OPS/viewport 비교를 앞뒤 두 번 한다. semantic query 양끝에서 양 pass guard를 호출하면 source 비교가 최대 여덟 번, 각 pass의 font byte 비교가 합계 네 번 발생한다. 이 작업을 의도적으로 청구하며, font 4MiB/문서 font 합32MiB/64개 reference라는 기존 상한은 공유 8M 방문 승인을 뜻하지 않는다.

## 4. source snapshot·현재 입력·메모리 경계

원래 snapshot의 node 2M/depth32/array200K/object keys2048/string·typed bytes32MiB bound를 유지한다. 이는 생성 당시 owned snapshot의 bound다. 나중에 mutable 현재 객체가 커졌는데 owned 크기만 예약하고 현재 전체를 열거하면 사전 청구가 아니다.

reader의 실제 captured source는 소유·동결된 자료이므로 이 경로의 안정성을 먼저 확인하고 같은 private snapshot을 비교에 재사용한다. callback이나 새 source DTO를 authority로 등록하지 않는다. 일반 observer 경로까지 강화하려면 mutable object의 key 열거가 생성할 메모리를 bounded하게 처리하는 설계를 별도 검토한다. `Object.keys(source)` 후 길이 검사만으로 그 열거의 선예약이 완료됐다고 주장하지 않는다. unknown Proxy trap/내부 엔진 할당의 임의 비용까지 제한한다고도 주장하지 않는다.

fontMatrix는 현재 코드가 `Array.from(...)` 후 길이를 검사하므로 accounting 경로에서 위 6원소 선검증을 반드시 적용한다. font.data의 새 view는 허용된 PDF.js 동작이지만 pinned buffer/range/길이와 실제 bytes 비교를 유지한다. 초기 face binding이 없는 상태에서 late guard가 새 bytes/cmap를 할당해 승인하는 우회는 거부한다.

same의 key 목록, face 목록/matching, descriptor 배열, 6원소 matrix, 신규 accounting closure/reference envelope를 reserveSource에 포함한다. 기존 guard metadata의 자체32MiB 한도도 없애지 않는다. 같은 메모리에 대한 서로 다른 장부가 각각 기존 책임을 가질 수 있으나 이를 새 독립 여유 pool로 해석하지 않는다.

## 5. 변경·재진입·실패 수명

- `checkingSourceFonts`와 `sourceGuardFailed`의 원래 의미를 유지한다. accounting callback 실행 전에도 재진입 latch가 설정돼 있어야 한다. 재진입은 현재 guard 실패로 latch되고 외부 호출이 이후 정상 반환하지 못한다.
- FontFaceSet의 current membership/identity 검사는 매 guard 호출마다 수행한다. 현재 set 크기만 캐시하거나 동일 family라는 이유로 다른 face를 허용하지 않는다. set이 검사 중 커지면 bounded iteration에서 거부하고, 목표 face가 사라지거나 교체되면 검증 실패다.
- native FontFace 속성이나 runtime font 필드의 접근 중 변경 가능성은 새 성공 권한이 아니다. 기존 descriptor pinning과 원래 후검사를 유지한다. 임의 callback getter가 마지막 검증 직후 변경하는 모든 JS 프로그램을 원자적으로 차단한다는 보장은 하지 않는다. 필요한 추가 방어는 native descriptor/intrinsic 접근과 caller accessor 거부를 실제 PDF.js 형태에 맞춰 선회귀한 뒤 별도로 넣는다.
- 이번 Proxy 선회귀는 **query 입력 descriptor trap**이 target face를 삭제하고 복구하지 않는 경우다. query 끝의 원래 guard가 이를 검출한다. 중간 변경 후 원상복구 이력까지 검출했다는 뜻은 아니다.
- 실패는 원래 source guard를 failed 상태로 latch하고 bridge/session revoke 및 reader bindings/pending/map 정리로 이어져야 한다. destroy 반복은 안전해야 하며 partial 결과를 반환하지 않는다.

현재 원래 guard catch는 모든 오류를 glyph generic reject로 바꾼다. accounting callback에서 온 `PDF_INK_GEOMETRY_LIMIT`는 이 catch와 bridge catch를 통과해 reader까지 보존해야 한다. 아무 외부 getter가 같은 문자열을 던졌다는 이유로 신뢰된 LIMIT으로 승격하지 않는다. 내부 callback wrapper가 자신의 실패를 기록하고 catch에서 동일 오류 identity/고정 허용 code만 보존하는 방식이 가능하다. 다른 오류는 기존 scrub 정책을 유지한다. LIMIT 보존과 failed latch/revoke는 둘 다 필요하다.

## 6. 구현·검토 gate

1. 총괄이 확인한 font lifetime 세 genuine RED를 유지하고 구현 뒤 같은 native suite로 재검증한다. metadata64MiB native 경계는 아직 별도 미검증이다.
2. source equality/byte compare를 생략하거나 모든 pixel visit에 full guard를 넣지 않았는지 독립 정적검토한다. step/reserve는 실제 작업·할당보다 앞에 있어야 한다.
3. 기존 정상 mode0/mode2, hidden-year counterfactual, private identity query, abort/destroy, source guard 및 bridge 관련 회귀를 총괄이 확인한다. 새 비용으로 정상 입력이 LIMIT라면 위치와 비용을 보고하며 한도나 검사를 줄이지 않는다.
4. 최소 최초 검토 및 수정 재검토는 기존 최대2회 규칙을 유지한다. 해결되지 않은 문제는 남은 gate로 반환한다.

이 설계는 native source-font 현재성 및 semantic query 비용 연결에 한정한다. 모든 문서 성공, 다른 glyph capability 전체 수명 보완, 실제25건 대조·공식 검토·최종 CI 완료는 주장하지 않는다.
