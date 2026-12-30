# P8 정상 reader의 픽셀 공간 질의 연결

상태: 숫자 인덱스·bridge 소유 공간 질의의 로컬 구현/검증을 마쳤다. 정상 reader 연결·정상25건 필드 대조·공식 Opus 최종 검토는 미완료다. 병합과 배포를 허용하지 않는다.

## 필요한 이유

현재 two-pass bridge는 실제 source/native 호출과 전체 페이지 최종 RGBA를 대조한다. 그러나 결과에는 glyph의 실제 bbox와 paint별 assessment만 남고, support/clipped 픽셀은 정리된다. bbox 교차로 빈 셀을 다시 판정하거나 `assessments()`만 private registry에 붙이는 것은 목표를 충족하지 않는다.

## 연결 순서와 완료 기준

1. bridge의 성공·cleanup 전에 실제 support/clipped의 소유된 공간 정보를 bounded run 등으로 보존한다. 복사 중의 중복 peak와 문서 전체 보관량, 질의·방문량을 예산에 포함한다. 임의 bbox, caller의 verified boolean, 마지막 화면의 비백색 픽셀만으로 대체하지 않는다.
2. closed reader가 PDF 폰트 로딩 전에 bridge를 생성하고 pinned replay를 연결한다. 이미지 resolver는 현재 검증된 fresh ID로 저장소를 선택한다. 전체 페이지가 성공한 뒤 기존 private WeakMap에만 등록한다.
3. 페이지 객체 identity·문서·source·viewport·generation·complete 검사는 유지한다. 보관한 공간 질의도 실패·abort·destroy 뒤에는 throw한다. 외부 등록 seam이나 public TextPage proof 필드를 만들지 않는다.
4. parser의 빈 본문, 합계 빈칸, 보호 셀 세 경로에 같은 source-bound 공간 질의를 사용한다. 원문 문자열·닫힌 셀·행수·합계·연도·과목 귀속 검사를 유지한다.
5. 공개 정상/거부 회귀를 통과한 뒤 총괄 로컬에서 기존25건의 성적·출결·세특 전체 필드와 sourceRef를 원문에 대조한다. 연산 관측 통과·부분 진단은 이 완료 기준을 대신하지 않는다.

## 테두리와 가림

`PageStructure.rules`의 좌표만으로 특정 paint를 제외하지 않는다. 셀 경계를 이루는 실제 source stroke와 operator/call 및 선분을 연결하고 그 stroke의 관측된 픽셀만 분리해야 한다. 임의 epsilon 띠, 색이 같은 다른 선/이미지, 경계와 내부 선분을 섞은 paint 전체를 면제하지 않는다.

첫 연결에서는 검증된 빈 셀 테두리의 AA 픽셀만 분리하며, 문자 support와 테두리가 겹쳐 생긴 가림 판정은 그대로 거부한다. 같은 색 겹침을 허용하려면 별도의 source/pixel 단위 계약과 선 테스트가 필요하다. 최종 흰색이어도 그 전에 문자·이미지·삭제가 있었던 이력은 지우지 않는다.

읽기 전용 조사에서 `pdf-structure.ts`의 rules 생성과 `ruled-layout.ts`의 coverage/cell 생성이 source order·segment ordinal·부분구간 정보를 보존하지 않는 것을 확인했다. `rect-clip-observer.ts`는 source별 정확한 commands·CTM·예상 call을 검증하지만 반환에는 operator/call/kind만 있다. bridge는 그 key를 paintId와 연결하고 실제 support를 소유한다. 따라서 rules 좌표를 인증 정보로 재사용하지 않고 이 연결에서 누락된 source metadata를 보완해야 한다. 여러 선분의 union인 stroke support를 특정 경계의 픽셀로 통째로 면제하지 않는다. 현재 코드에는 `rect-paint-bridge.ts`라는 파일이 없으며 실제 경로는 rect-clip observer와 native geometry owner다.

## 독립 선 테스트

- 정상 경계 stroke의 AA 픽셀과 같은 색의 별개 내부 선을 구분한다.
- 경계와 내부 선분이 같은 stroke에 섞이면 내부 픽셀을 면제하지 않는다.
- glyph bbox만 교차하고 실제 support는 외부인 경우와, 실제 한 픽셀이 내부인 경우를 구분한다.
- 문자/이미지를 그린 뒤 흰색으로 지워도 temporal 증거를 보존한다.
- fractional 경계·페이지 가장자리의 픽셀을 고정된 pixel-square 교차 규칙으로 판정한다.
- forged/다른 페이지의 경계 증거, 복제 페이지, partial 등록, 실패·abort·destroy 후 질의를 거부한다.
- checkerboard/run 폭증, 반복 질의, 소유 복사 중 예산 초과는 fail-closed 처리하고 partial 등록하지 않는다.

이 문서는 Astra의 공개 코드 선계약과 읽기 전용 연결 조사를 정리한 것이며, 실행한 테스트나 구현된 API로 오인하지 않는다.

## 첫 구현 단위: 숫자 공간 인덱스

별도 `pixel-region-index.ts`는 정렬된 source별 support/clipped pixel 집합을 소유한 행별 run으로 복사하고, device 좌표의 반열린 사각형과 양의 면적으로 교차하는 paint ID를 검색한다. bbox·색·최종 프레임에서 픽셀을 추측하지 않는다. clipped는 support의 부분집합이어야 한다.

2026-10-19 구현 체크포인트 `793179e`: 기본13개와 추가3개를 검사했다. 추가16개 중15PASS·1RED 뒤 소실되는 부동소수점 끝점을 거부하고 staging/owned 메타데이터를 별도로 과금했다. 총괄 전체 서버3,069개와 타입/lint가 통과했다. 독립 정적 후속은 숫자 모듈 한정이며 실제 PDF/reader 인증 검증이 아니다.

공유 문서 budget은 retained bytes·복사 peak·query 시도·paint/run 방문량을 각각 제한한다. 기본 상한은 retained 64 MiB, 논리 peak 128 MiB, query 100,000회, visits 8,000,000회이며 낮추기만 허용한다. 원래 입력의 숫자당 8 bytes와 새 Uint32 run·paint metadata를 복사 peak에 함께 포함한다. 이는 논리 버퍼 계산이며 RSS 측정이 아니다. 페이지 해제는 retained를 한 번만 반환하고, 누적 query/visits를 되돌리지 않는다.

이 숫자 계산기는 renderer 인증이나 parser proof가 아니다. public 입력에 verified/ignoreBorder 같은 승인 필드를 추가하지 않으며, bridge 소유 픽셀과 private registry 연결·실제 stroke 경계 증명·정상25건 대조를 후속 완료 조건으로 유지한다.

다음 bridge 연결에서는 실제 glyph bbox와 질의의 좌표계를 함께 확인해야 한다. 현재 bridge는 raster의 정수 ceil 크기로 bbox를 나누지만 기존 layout/cell은 원래 viewport 크기로 정규화한다. fractional viewport의 마지막 부분 pixel과 source cell의 대응은 공개 회귀를 먼저 정하고 수정한다. 공간 좌표계가 같다는 가정으로 연결하지 않는다.

## 다음 구현 단위: bridge가 소유하는 공간 질의

Astra 선계약의 제안 API는 page input의 opaque `regionBudget`, 결과의 `pixels.visit(normalizedRect, channel, callback)`과 `pixels.stats.regionRetainedBytes`다. 기존 assessments getter는 유지한다. 외부 budget은 빌려 쓰고 bridge가 소유한 page index만 해제한다. 미지정 시 bridge 문서가 내부 공유 budget을 소유한다. 최종 two-pass/trace/source/RGBA와 cleanup 성공 뒤에만 결과를 반환하며, 실패·abort·dispose·callback 중 수명 변경 뒤에는 공간 질의를 발급하지 않는다.

정규화는 원래 viewport Vw/Vh로 수행한다. 정수 canvas 영역은 ceil(Vw)×ceil(Vh)지만 query에는 Vw/Vh를 곱한다. 실제 glyph bbox는 관측한 clipped pixel square와 [0,Vw)×[0,Vh)의 교집합을 Vw/Vh로 나눈다. 예를 들어 Vw=2.5에서 마지막 pixel x=2의 페이지 내 normalized 구간은 [0.8,1)다. 이는 subpixel을 별도 관측했다는 뜻이 아니며 기존 boundary/outside-unknown 판정을 완화하지 않는다.

source·assessment·support paintId의 일대일 연결, shared budget 합산, cleanup 실패·최종 프레임 불일치·callback 중 취소, fractional 좌표와 bbox 대신 실제 support를 확인하는 공개 브라우저 회귀를 먼저 실행한다. 이 단계에서도 테두리 예외나 parser 승인을 추가하지 않는다.

bridge는 문서당 하나를 두고 페이지를 순차 관측한다. 외부 region budget은 retained/query 예산을 공유하며, 여러 bridge의 동시 native render working buffers 전체를 하나의 peak로 보장하지 않는다. core bridge의 논리 working 상한은128 MiB, XObject 이미지 지원을 켠 경우 별도 image pool을 포함해256 MiB다. 숫자 region budget의128 MiB peak와 구분하며 모두 RSS 측정은 아니다.


## 실제 원문 관측 체크포인트

2026-10-19 총괄 비공개 로컬에서 고정 렌더 코드로 원문25건/269쪽·해시25/25를 재검사했다. 269승인/0거부, native render538회, image25쪽의 기준 렌더 전체 RGBA 차이0이며 검사 중 코드 불변을 확인했다. 이 검사는 `normalExtraction=false`이고, 공간 질의·정상 reader·성적/출결/세특 필드 대조를 대신하지 않는다.


## bridge 로컬 구현 체크포인트

제품2081bb7에서 총괄 실제 로컬 Chromium 신규/인접23/23·숫자19/19·전체 서버3,072/3,072·타입/lint·학교 빌드/산출물 검사가 통과했다. getter 재진입과 input metadata 공존 비용의 선 회귀를 보완했고 독립 정적 후속은 이번 범위 새 차단 없음이다. 실제 원문1쪽의 hash/두 pass/기준 RGBA/코드 불변 pilot도 통과했다. 숫자/bridge 통과는 정상 reader의 registry/parser 연결이나25건 필드 대조 완료를 뜻하지 않는다. source clip·마지막 부분 glyph의 native fixture coverage도 남아 있다.
