# P8 정상 reader의 픽셀 공간 질의 연결

상태: 공개 코드 독립 선계약 정리. 구현·정상25건 필드 대조·공식 Opus 최종 검토 완료가 아니다. 병합과 배포를 허용하지 않는다.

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

## 독립 선 테스트

- 정상 경계 stroke의 AA 픽셀과 같은 색의 별개 내부 선을 구분한다.
- 경계와 내부 선분이 같은 stroke에 섞이면 내부 픽셀을 면제하지 않는다.
- glyph bbox만 교차하고 실제 support는 외부인 경우와, 실제 한 픽셀이 내부인 경우를 구분한다.
- 문자/이미지를 그린 뒤 흰색으로 지워도 temporal 증거를 보존한다.
- fractional 경계·페이지 가장자리의 픽셀을 고정된 pixel-square 교차 규칙으로 판정한다.
- forged/다른 페이지의 경계 증거, 복제 페이지, partial 등록, 실패·abort·destroy 후 질의를 거부한다.
- checkerboard/run 폭증, 반복 질의, 소유 복사 중 예산 초과는 fail-closed 처리하고 partial 등록하지 않는다.

이 문서는 Astra의 공개 코드 선계약과 읽기 전용 연결 조사를 정리한 것이며, 실행한 테스트나 구현된 API로 오인하지 않는다.
