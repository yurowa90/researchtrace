# P8 도형 차단 선검토 제안

상태: 설계 제안. 구현 승인·Opus 검토 통과가 아니다. 제품 변경 기준은 `5e7e7aa`, 현재 문서 CI 통과 기준은 `6483a42`이다. 기존 페이지 전체 hazard와 blank graphics 거부는 유지한다.

## 문제와 검증 범위

정상 읽기의 성적 합계 빈 영역이 source fill과 페이지 전체 `diagonal_stroke`에 걸리는 사례를 비공개 로컬 대조에서 확인했다. 문자 glyph 침범이 없다는 사실만으로 도형이 무해하다고 판단할 수 없다. 색·실제 fill 영역을 입증하지 않은 bbox를 흰 배경이라고 가정하지 않는다.

현재 `pdf-structure.ts`는 CTM·clip·alpha를 보존하지만 linewidth/cap/join/miter/dash/color는 상태로 보존하지 않는다. `paints`의 bbox/order에는 실제 색·복합 경로의 내부·정상 합성 증거가 없다. `constructPath` bounds 또한 stroke 외곽이라는 보장이 없다.

총괄이 승인된 비공개 로컬25건의 정상 읽기를 진단 계측으로 재실행했다. 25건 모두 PAGE diagonal과 blank graphics를 포함했다. 성적 합계150개 그룹 모두 graphics/hazard 교차가 있었고 실제 glyph 침범은0개였다. diagonal hazard는175개, blank와 교차한 fill 인스턴스는375개였다(빈 영역 전체 포함205·내부128·부분 교차42). 이 첫 집계는 blank 그룹별 연관 인스턴스 단위다. 후속 전체 bbox 대조에서는 문서·페이지·source order로 중복을 제거했고 결과도375개였다. PDF 전체 fill 수와는 다른 단위다. 이 계측은 거부 조건을 변경하지 않았고 외부/쓰기 요청0이었다. 필드 정확성·무해한 배경·실시간 권한을 증명하는 수치가 아니다.

별도의 원시 PDF content 연산 진단에서는25건3,984,412개 연산 안의 fill19,192개가 모두 흰색·단일 `re` 직사각형 경로였다. 이는 pypdf 기반 원시 연산 분류다. PDF.js의 실제 fill 호출·색·투명도·합성·clip·전체 도형 순서와 연결한 증거가 아니며, 앞 집계375개와도 범위/중복 단위가 다르다. 흰 직사각형이라는 이유로 배경 승인이나 blank 예외를 추가하지 않았다.

## 분리할 두 변경

1. **대각선 위험의 지역화:** hazard를 삭제하지 않고 충분히 입증된 전체 stroke 외곽만 지역 bbox로 표현한다. 보호 셀과 교차하면 계속 거부한다.
2. **빈 영역의 fill 판정:** 별도 증거와 선검토가 필요하다. 첫 변경이 통과해도 fill 차단을 함께 해제하지 않는다.

## 대각선 지역화의 최소 후보 계약

- 하나의 moveTo와 lineTo, 유한하고 비퇴화한 선분, 순수 stroke만 후보로 한다.
- 실제 렌더에서 보정된 양의 유한 linewidth와 round cap, alpha 1, 정상 합성만 우선 후보로 한다. 단일 열린 선분에서는 miter join이 작용하지 않는다. dash가 있어도 빈 dash 간격을 승인하지 않고 전체 연속 capsule을 보수적 영향 영역 후보로 삼는다.
- 곡선·닫힘·복수 subpath·fillStroke·효과·패턴·마스크·불확실 상태는 제외한다. source hairline/얇은 선은 실제 PDF.js 보정 경로와 선폭이 입증되지 않으면 제외한다.
- 직접 setter와 gState 양쪽을 검증하고 q/Q 복원 및 배열 소유 복사를 검증한다.
- 같은 성공 렌더의 실제 stroke 호출·상태·순서와 source가 연결되어야 한다. 누락·추가·불일치는 승인하지 않는다.
- 전체 외곽이 페이지와 검증된 실제 clip 안에 있어야 한다. clip 교집합으로 임의 축소하지 않는다.
- 수학적 stroke 외곽과 실제 래스터 영향 범위의 관계를 선검토에서 확정한다. 임의 epsilon이나 경험적인 1px 보정만으로 승인하지 않는다.
- 기존 상태·연산·출력·비교 예산을 유지한다. 증거 부족·상한 초과 시 기존 거부를 유지한다.

이 계약이 확정되기 전 source의 지역 bbox는 진단 후보일 뿐 PAGE hazard를 대체하지 않는다.

## 독립 합성 선 테스트 요구

| 공개 가상 사례 | 요구 결과 |
|---|---|
| 보호 셀에서 먼 단일 대각선 | 증명된 경로에서만 비교차. source-only는 PAGE 유지 |
| 보호 셀 안으로 이동한 같은 선분 | 거부 |
| 중심선은 셀 밖이지만 두꺼운 외곽이 침범 | 거부 |
| tiny diagonal·닫힘·복수 subpath·fillStroke·곡선 | 제한 조건 밖이면 PAGE 유지 |
| width 0/얇은 선 보정·음수/비유한·cap/dash/phase 변경 | 실제 보정 입증 없으면 거부, q/Q 양방향 복원도 검사 |
| 실제 stroke 누락·추가·CTM/width/순서 불일치 | 지역화 금지 |
| 부분 clip·페이지 밖 외곽·상한 초과 | 잘라서 승인하지 않음 |
| 지역화 가능한 대각선과 blank 내부 fill 공존 | fill로 계속 거부 |
| 이전 문자·이미지·선·테두리 위 흰 fill | 배경으로 승인하지 않음 |
| 상태·bbox·dash 사후 변경 | 소유 복사·봉인 유지 |

공개 PDF의 브라우저 검사는 원본 호출·인수 보존과 관측 누락 거부를 포함한다. 픽셀 변화가 없다는 사실 하나만으로 관측 증거를 대신하지 않는다.

## fill 판정에 부족한 증거

같은 렌더의 색 공간·실제 fillStyle·alpha·합성·clip·단순 경로와 순서가 필요하다. 과거 도형이나 문자를 지우지 않았다는 증거도 필요하며 fill끼리 서로 승인해서는 안 된다. 초기 후보에서 테두리에 영향을 주는 fill은 거부한다. 기존 `P8_INK_PROOF_DESIGN.md`의 미구현 계약을 유지한다.

합성 선 회귀의 구체적 입력과 판정은 [독립 명세](P8_GRAPHICS_SYNTHETIC_PRETESTS.md)에 기록한다. 이 명세도 공식 Opus 승인·실행 결과가 아니다.

## 다음 게이트

공식 Opus에 공개 코드·이 제안·가상 사례만 제공하여 증거 충분성, 외곽 수치 계약, 필수 거부 사례를 먼저 검토받는다. 총괄이 승인된 선 테스트의 RED를 확인하고 커밋한 뒤 구현한다. 이후 실제25건 정상 경로의 원문/필드 대조를 다시 수행한다. 현재 제안은 실제 추출 성공·최종 검토·병합·배포를 뜻하지 않는다.

## 실제 렌더 추가 진단과 계약 보완

총괄이 동결된 로컬 원문25건을 정상 브라우저 읽기로 재실행했다. 실제 Canvas 호출30,809개 중 fill19,192개, 초기화 등을 포함한 fillRect269개, stroke11,348개였다. 모든 호출은 source-over·filter 없음·shadow 없음·유한 CTM이었다. fill 계열19,461개는 white/opaque였고, 보이는 stroke9,234개는 round cap이었다. 페이지 전체 diagonal175개는 각각 하나의 실제 opaque solid round stroke와 연결됐으며 실제 CTM은 axis-uniform이었다. 별도 source 진단에서175개 모두 move1·segment1·열린 비곡선 경로였다. 이는 butt 전용 계약을 철회할 근거이며, 실제 승인 증거를 대신하지 않는다.

고정 PDF.js6.3.289의 `getScaleForStroking`/`rescaleAndStroke`는 얇은 선의 최소 장치 선폭 보정을 수행한다. 비균등 보정에서는 `addPath`의 역스케일 경로도 사용하므로 source 좌표에 실제 CTM/선폭만 적용하면 중복 스케일 위험이 있다. 우선 계약은 실제 경로와 보정 상태가 연결된 단일 round line을 다룬다. 지원 밖의 경로는 기존 거부를 유지한다. 실제 AA 영향 경계의 충분성은 선검토에서 확정해야 한다.

375개 고유 blank 연관 fill의 전체 bbox와 이전 잉크를 비교했다. 넓은 source text bbox로는129개가 겹쳤지만 같은 렌더의 실제 glyph bbox로 대조하면0개였다. 연속 round stroke 외곽 후보와의 교차0개, 미분류 이전 stroke0개, 해당 페이지의 image0개였다. 이 진단은 path 내용·clip·래스터 영향의 완전한 검증이 아니며, 흰 fill의 무해성 승인이나 최종 필드 대조가 아니다. 최종 정상 결과는 여전히25건 모두 차단, 성적·출결·활동0개였다. 외부 요청·쓰기 요청·페이지 오류는 모두0이었다.

기존 `rect-clip-observer.ts`의 realm lease·WeakMap path trace·descriptor 복구·clip chain을 재사용하는 방향을 우선 검토한다. 두 번째 전역 Path2D 관측기는 설치하지 않는다. 현재 clip 전용 consumed 상태는 fill→stroke 같은 기대 호출열과 누락/추가 호출 검증으로 확장해야 하며, 경로/좌표/파생 path/호출 예산을 명시한다. caller의 verified 플래그나 공개 path 증명 DTO를 받지 않는다.

빈 영역 B에 한정한 흰색 유지 증명은 전역 paint 승인과 분리한다. B가 흰색이어도 같은 fill이 B 밖의 표 테두리를 지우면 source rules가 실제로 사라진 닫힌 셀을 제공할 수 있다. 따라서 B query만으로 paint/hazard/protected 영역 검사를 제거하지 않는다. 전역 예외에는 문자뿐 아니라 구조적으로 사용한 선·테두리의 후속 가림도 별도로 증명해야 한다.

추가 필수 회귀: round 끝점과 AA만 침범하는 경우, 보정된 최소 선폭, dash/offset과 연속 외곽, 초기 page fillRect와 문서 중간 fillRect 구별, B 안/밖의 지워진 glyph, B 밖 지워진 테두리, 다른 인스턴스 path/clip 혼용, fillStroke 기대 재사용과 추가 호출, 정리 실패 뒤 realm 재사용 거부. 원본 native 호출의 this/args/result와 복구 순서를 보존한다.

### 실제 path 대응 후속 진단

25건의 실제 Path2D paint30,540회 모두 기존 관측기 WeakMap trace가 있었고 생성 order와 paint order가 같았다. fill19,192회는 move/line/line/line/close, visible stroke9,234회는 move/line, alpha0 stroke2,114회는 직사각형 경로였다. 실제 fill 경로 좌표에 native CTM을 적용한 bbox는 source paint와19,192회 모두 정확히 같았다(신규 오차 허용 없음). 이는 아직 봉인된 제품 증거가 아니라 읽기 전용 진단이다.

375개 blank 연관 fill과 이전 glyph bbox/연속 stroke 외곽 후보는 각각 viewport 픽셀 기준 L-infinity bbox 간격2px 이상이었다. 이 집계는 AA 승인 여유를 정한 것이 아니며, 임의2px를 허용 경계로 쓰지 않는다. 기존 glyph 관측도 제품 픽셀 스캔이 아니라 measureText 실제 metric과 선폭 기하를 사용한다. Opus 선검토에는 문자/도형에 일관된 렌더링 가정, 구체적 반례 및 구현 가능한 충분조건을 함께 요청했다. 별도 canvas replay의 backend/readback/bitmap clip 차이를 숨기지 않는다.
