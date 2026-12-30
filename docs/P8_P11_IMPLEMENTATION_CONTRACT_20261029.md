# P11 private clipped-alpha leaf · 구현 전 계약 1

공식 Opus 선설계 검토의 `GO_FOR_PRETESTS(조건부)`를 받아 총괄이 다음 선 테스트의 기준으로 고정한다. 제품 코드는 아직 변경하지 않았으며 구현·최종 PASS가 아니다. [검토 원문](P8_P11_OPUS_DESIGN_REVIEW_20261029.md)은 반환문이고, 이 문서는 총괄의 채택 범위다.

## 좁은 적용 범위

`clippedOnly && partitionStrategy === "bounded-replay" && end-start === 1 && tiles !== full` 및 K≥2인 leaf만 후보로 한다. K는 `min(16, readbackRows ?? 16)`이다. 일반 leaf/P1, adaptive/reference, 부모 mask, 권한·font/source 검증, 기존 한도는 바꾸지 않는다. 내부 소유 배열의 순서상 인접한 height1·동일 x/width·연속 y만 묶는다. 배열이나 Tile을 직접 수정하지 않는다.

## 선택과 실패

run 길이를 r이라 할 때 `room = peak-resident-64`, `h = room<0 ? 1 : min(r,floor(room/(12*w)))`이며 h<2면 원래 한 행 경로를 택한다. 12B는 읽기4B와 최악 출력8B를 포함한다. 64B는 임시 Tile을 만들기 전에 예약하고 정상 예약 뒤에만 순수 finally 반환한다. 중간 실패 후 fallback·재시도·이미 청구한 read/visit 환급은 금지한다. read 예산 기반 fallback도 추가하지 않는다.

후보 leaf는 index loop를 쓰고 length를 처음 한 번만 읽는다. 다음 index가 length보다 작은지 확인한 뒤 접근한다. 마지막으로 실행한 그룹이 h≥2일 때만 정상 read 뒤 `close()`를 한 번 더 실행한다. 중간 그룹은 다음 read의 기존 close가 보호한다. trailing close는 finally 밖에 둬 최초 오류를 덮지 않는다.

## 작업 전 청구 표

| 이름 | 시점 | 청구 |
| --- | --- | --- |
| T0 | 후보 leaf 진입, length/K/loop 준비 전에 한 번 | visit(4) |
| T1 | 실제 검사할 다음 Tile의 필드 접근 전에 매번 | visit(16) |
| T2 | r≥2일 때 room/h/임시 객체 준비 전에 한 번 | visit(24) |
| T3 | 마지막 그룹 h≥2의 정상 read 뒤 | 기존 close()의 visit(2+C) |

각 visit는 기존 active lease 수 L도 청구한다. T1의 종료 비교는 직전 T0/T1/T2 선청구에 포함한다. 기존 read/recordLeaf/close 비용은 유지하고 순수 해제에 외부 콜백을 추가하지 않는다. 이 상수는 이 후보의 검토된 논리 작업 비용 정책이며 추상적 CPU·메모리 충분성 보장으로 표현하지 않는다.

## 다음 선 테스트의 승인 조건

1. source hash `6d6ff3a2…`가 같은 플랫폼에서 실행되는 별도 frozen-reference를 만든다. 현재 adaptive control은 원본 reference가 아니다. candidate 출력에서 정답·visit 한도를 만들지 않는다.
2. frozen trace와 독립 계산기의 정확한 그룹 크기·순서·주소, 비leaf 불변, 원문 oracle·read/peak 불변을 비교한다. 계산기·청구 표·trace·V*·cutoff의 provenance와 해시를 동결한다.
3. 누적 alpha byte offset으로 그룹 시작과 내부 행에 각각 실제 throw/resource-error/dispose를 주입한다. 기존 4개 테스트의 첫 행 좌표는 보조 lifecycle 근거이며 이 G4 전체를 대체하지 않는다.
4. 마지막 그룹 뒤 descriptor 변조, prep/trailing visit cutoff, 독립 V*/V*-1, read R/R-1, peak P/P-1 및 사전 peak fallback을 구분해 검사한다. 자원 오류 객체 동일성·추가 native 차단·정리를 실제 관측한다.
5. native strokeText/clip의 독립 oracle로 tall18의16+2, gap·widthStep·intervening을 확인한다. 전제 부재는 SETUP 실패이며 skip·가짜 캔버스·candidate 맞춤 좌표 변경으로 통과시키지 않는다.
6. 형제 Tile 불변과 guard 위치는 별도 diff 리뷰도 필요하다. 기존 원P11 단언과 4개 기본 회귀를 삭제·완화하지 않는다.

Mac에서 동결한 bitmap/좌표가 다른 운영체제에서도 같다고 주장하지 않는다. 다른 플랫폼은 같은 플랫폼의 frozen-reference로 검사하고 provenance를 명시한다. 기존 원P11의 플랫폼 의존 고정값은 별도 차이로 남긴다.

위 선 테스트와 구현 후 공식 최종 검토·전체 로컬 검사 전에는 P11 완료로 판정하지 않는다. 사용자가 보류한 원격 CI·push·병합·배포·운영 자료 변경은 계속 실행하지 않는다. 실제 학생부는 이 공개 native 테스트나 검토 입력에 포함하지 않는다.

## 실제 계수 관측의 정정

동결 원본의 현재 가상162 paint는 같은 lease를 공유하여 실제 L=1, C=160이다. Opus 원문의 L=162 설명을 그대로 상수로 쓰지 않는다. 계산기와 전체 visit 예측은 각 leaf의 실제 관측 L/C를 소비한다. T0–T3 표와 일반 공식은 유지한다. 상세 trace·예측·미완료 cutoff는 별도 검증 기록을 따른다.

## 공식 manifest 대조의 P2 위치·동결 조건

T0는 leaf raster 뒤와 새 tiles.length 읽기 사이에 둔다. T3는 임시64B 예약의 finally 밖이면서 캔버스 free의 try 안, 즉 타일 루프 뒤에 둔다. 이 위치를 맞추려고 하네스 앵커를 바꾸지 않는다. 두 독립 계산기 해시와 같은 플랫폼의 고정 V*/cutoff/변환 trace를 런타임에 대조하며, frozen run의 bounded-replay·readbackRows16을 먼저 단언한다. 구현 diff는 page-support.ts의 좁은 leaf 분기 하나로 제한하고 하네스·선 테스트·gz·정책 표는 기준 snapshot과 같아야 한다. [공식 대조 반환](P8_P11_OPUS_MANIFEST_CORROBORATION_20261029.md)은 최종 검토가 필요한 구현 진행 판정이다.
