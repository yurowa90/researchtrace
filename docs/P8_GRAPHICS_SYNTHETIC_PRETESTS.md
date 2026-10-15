# P8 도형 관측 · 독립 합성 선 회귀 명세

상태: Astra 읽기 전용 제안, 총괄 대조 완료. 공식 Opus의 구현 전 판단용이며 실행한 테스트나 승인된 계약이 아니다. [선검토 제안](P8_GRAPHICS_PRETEST_PROPOSAL.md)의 후속이다. 승인 전 성공 후보도 기존 PAGE/blank 차단을 유지한다.

## 공통 하네스와 관측

기하 단위는 100×100 viewport와 identity CTM, 새 소유 context에서 시작한다. 실제 브라우저는 공개 합성 PDF와 문서별 새 canvas·관측 세션을 사용한다. 제품의 임의 verified 입력이나 테스트 전용 공개 증명 DTO를 만들지 않는다.

source order·path 명령·기대 호출열과 실제 Path2D 신원·명령·변환·호출 상태를 대조한다. 원본 this·인수 신원·횟수·반환값·예외, 내부 증거 수·실패 latch, descriptor 복구·bitmap 해제·realm 재사용을 따로 검증한다.

## 경로와 호출열

| ID | 합성 입력·변형 | 요구 판정 |
|---|---|---|
| P01 | moveTo(10,10)→lineTo(20,20), 같은 source order에서 실제 stroke 1회 | 제한된 지역화 후보 |
| P02 | 실제 끝점만 (20,21) | 증거 거부 |
| P03 | 모양은 같지만 다른 order·페이지·인스턴스의 path/clip | 거부 |
| P04 | stroke 누락·2회·fill 대체 | 각각 거부 |
| P05 | paint 직전/직후 path 명령 추가 | 기대열 밖 변경 거부 |
| P06 | fillStroke의 동일 path fill→stroke 각 1회 | 호출 추적 정상 후보, 지역화 확대 아님 |
| P07 | P06의 순서 반전·호출 누락·추가 stroke | 각각 거부 |
| P08 | 추적 원본의 addPath 및 유한 변환 | 해당 지원 계약 승인 시에만 후보 |
| P09 | 출처 없는 path·변환 불일치·순환·과도한 파생 | 거부 |

## 실제 선폭·round 외곽·dash·AA

기준 선분 (10,10)→(20,20), 실제 linewidth 2, round cap의 연속 capsule 포함 AABB는 (9,9)–(21,21)이다. 이는 AA까지 포함한 최종 승인 경계가 아니다.

| ID | 입력 | 요구 판정 |
|---|---|---|
| G01 | 보호 영역 [60,60,10,10] | 완전한 실제 증거에서만 비교차 후보; source-only는 PAGE |
| G02 | 보호 영역 [14,14,2,2] | 교차 거부 |
| G03 | 보호 영역 [20.75,19.95,0.1,0.1] | round 끝점 침범 거부 |
| G04 | 실제 선폭 2→4, source 보정 증거 불변 | 불일치 거부 |
| G05 | source width 0.2 또는 0 hairline | 고정 PDF.js 실제 보정 연결 없으면 거부 |
| G06 | 비균등 CTM/역스케일 파생 path | 전체 연결 없으면 거부; source에 actual CTM만 적용하는 이중 스케일 검출 |
| G07 | 단일 선분 miterLimit 변경 | 불필요한 join 외곽 추가 없음, 상태 검증 유지 |
| G08 | acute join·닫힘·복수 subpath·곡선·퇴화 점 | 단일선 계약 밖은 기존 거부 |

직접 setter/gState 및 q/Q의 넓은→좁은→복원·반대 방향을 모두 검사한다. dash [2,2]와 offset 0/1/-1에서도 gap 안을 승인하지 않고 연속 외곽으로 보수적으로 차단한다. 배열 사후 변경·홀수 배열 정규화·선폭 보정에 따른 dash/offset 변화·음수/비유한/상한 초과·round의 0 길이 dash 점을 분리한다.

AA는 Opus가 먼저 좌표/coverage 계약을 확정해야 한다. 분수 위치·방향·선폭·viewport 배율·clip 인접·경계 접촉과 최소 표현 차이를 공개 투명 합성 렌더로 검사한다. 실제 coverage가 제안 경계 밖이면 지역화 불가다. 결과에 맞춘 임의 epsilon/1px 여유는 근거가 아니다.

## 초기화·흰 영역·전역 가림

빈 영역 B=[40,40,10,10]은 축소하지 않는다.

| ID | 입력 | 요구 판정 |
|---|---|---|
| F01 | 새 canvas의 첫 source operator 전 전체 흰 fillRect 1회 | 검증된 초기화 후보 |
| F02 | 같은 호출이 source paint 뒤·다른 canvas·추가 초기화·다른 CTM/효과 | 초기화 분류 금지/증거 거부 |
| F03 | 흰 fill [30,30,30,30]·[42,42,2,2]·[45,35,10,10] | 전체 포함·내부·부분 교차 각각 B 충분조건 검증 후에만 후보 |
| F04 | F03의 색·alpha·합성·filter·shadow 중 하나 변경 | 흰색 유지 증명 거부 |
| F05 | source rectangle과 실제 path 불일치 | 흰색이어도 거부 |
| F06 | B 안 glyph/stroke/image를 흰 fill로 지움 | 최종 화면 흰색이어도 거부 |
| F07 | 넓은 source text bbox만 겹치고 실제 glyph ink 비교차 | 실제 침범으로 단정하지 않음; 다른 증거 필요 |
| F08 | 미관측 draw·영향 경계 불명 | query 실패/전체 거부 |

B 한정 성공을 paint 삭제·전역 승인 플래그로 바꾸지 않는다. 다음 반례를 별도로 검증한다.

- B 밖 보호 glyph를 같은 fill이 지움: glyph-afterpaint에서 거부.
- B 밖 셀 테두리를 지우지만 glyph는 지우지 않음: source rules가 남아 있어도 전체 승인 금지.
- 테두리를 뒤에 다시 그림: 초기 계약에서는 거부. 단순 후속 stroke 존재로 복원을 가정하지 않음.
- 같은 fill에 B1 비교차·B2 잉크 침범: B1 결과를 B2/페이지 승인으로 재사용하지 않음.

## 실패·복구·예산

설치 도중 descriptor 실패, 원본 메서드 예외, 렌더 중 취소, fulfilled 뒤 후처리 실패, descriptor 변조 후 원복, 복구 실패를 각각 검사한다. 원본 동작 보존과 실패 latch 유지가 필요하며 취소는 task settlement 뒤 복구·bitmap 해제를 마친다. 복구 실패 realm은 다음 생성에 재사용하지 않는다.

path 객체·누적 명령/좌표·파생 path·paint 호출·query마다 상한과 상한+1을 검사하고 기존 PAGE output_limit을 보존한다. malformed/자원 제한은 구분하되 외부 예외는 고정 오류로 축약한다.

단일선 회귀 통과는 fill·구조 테두리 보호·최종 25건 성적/출결/세특 대조를 대체하지 않는다. Opus는 실제 path 연결, AA 포함 외곽, B query와 전역 구조 보호의 경계를 먼저 확정해야 한다.
