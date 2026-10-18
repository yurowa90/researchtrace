# P8 페이지 픽셀 관측과25건 원문 대조

2026-10-18 사용자 지시로 Astra 선 테스트 기반 개발을 계속한다. 별도 `codex/p8-pixel-observation`은 FontFace 후보 `2c20f2e`에서 분기했다. 최종 Opus/CI 전 병합하지 않으며 배포하지 않는다.

## 완료 기준

1. 정상 공개 PDF의 실제 native 호출·인수·this·반환·예외·RGBA와 clip/source 순서를 보존한다.
2. 페이지 내부의 완전한 실제 support와 불투명/지우기/동일색 가림의 출처를 관측한다. 후보 bbox/capsule/measureText를 래스터 증거로 승격하거나 임의 여백을 더하지 않는다.
3. 정확한 glyph/operator/call/kind 연결과 private registry를 통해서만 parser가 증거를 소비한다. 위조·clone·재사용·폐기 증거는 거부한다.
4. registered blank와 지정 border에 한정한 diagonal 검증을 모든 관련 parser 경로에 연결한다. 전역 hazard 삭제나 모든 사선 면제는 금지한다.
5. 승인된 실제25건의 정상 추출 결과를 성적·출결·창체/세특의 값·상태·학년·과목/영역 귀속·원문 위치 전체와 대조한다. 일부 후보 일치나 영구 거부는 완료가 아니다.
6. 전체 필요한 로컬 검사·최종 공식 Opus·최종 HEAD CI가 통과한 뒤 PR로만 병합한다. 운영 배포·저장/권한 변경은 하지 않는다.

## 설계 경계

이전 제안의 무한 평면 unclipped support와 canvasLoss=0은 제품 요구보다 강한 미입증 설계 가정이었다. 원문은 실제 PDF 페이지의 유한 pixel lattice D로 명시한다. D밖은 unknown을 유지하며 페이지 경계 접촉과 내부 clip 손실을 별도로 기록한다. 이 정정은 실제 페이지 내부 support·셀 귀속·가림 검사 약화를 허용하지 않는다.

완전 관측 기준 구현과 성능 최적화는 분리한다. full-page probe는 정확성 기준이지만 모든 paint에 무제한 실행하면 과도한 read량이 생기므로, 공개 한 페이지의 시간·read·peak를 먼저 측정한다. batch/partition/cache는 고정 renderer 전제와 독립 full-page oracle 대조를 통과한 뒤에만 실제25건 정상 경로에 연결한다. 느리다는 이유로 영역을 사후 축소하지 않는다.

## 작업 분담

- 총괄: 선 테스트 RED/커밋, 브라우저 native 검증, 통합, 실제25건 비공개 로컬 대조, 개인정보 점검, 인계/PR.
- Astra: 공개 코드·가상 사례로 유한 관측 계약과 선 테스트, 상충 근거/안전 경계 독립 점검.
- Sol: 선 테스트가 커밋된 뒤 독립 모듈·observer hook·reader/parser를 겹치지 않는 파일 범위로 구현.

현재는 선 테스트 계약을 준비 중이다. 제품 admission 보완과 실제25건 정상 추출은 미완료다.

## 입력 동결 확인

총괄의 로컬 메타데이터 재검사에서25건·269쪽 기준의 파일 크기 및 SHA-256이 모두 기존 기준과 일치했다. 원문은 복제·수정·삭제하지 않았고 이름·내용·식별자는 외부 모델/공개 로그에 전달하지 않았다.
