# P8 문자 외곽선 관측 · 선 테스트 계약

기준 제품은 `2170878`, 문서 기준은 `ac9fa92`다. 기존 fill-only 관측기를 보존하고 외곽선 지원을 명시적으로 선택하는 계약이다. Astra 독립 선 테스트 → 총괄 RED 확인·테스트 커밋 → Sol 구현을 따른다. 공식 Opus 최종 검토·최종 HEAD CI 전 병합하지 않으며 배포하지 않는다.

## 목표와 API

고정 PDF.js의 일반 내장 FontFace 수평 문자에서 mode1 stroke와 mode2 glyph별 fill→stroke를 실제 같은 context 호출에 연결한다. 기존 5인자 배치와 6인자 함수 callback은 그대로 유지한다. 기존 callback의 mode1/2 거부를 해제하지 않는다.

신규 collector 여섯째 인자는 `{ supportedPaints: "fill-and-stroke", onExpectedGlyph }` 객체다. 단일 advance 반복문을 공유한다. observer input에도 같은 정책을 명시하며 누락 시 기존 동작·DTO를 유지한다. 새 glyph 결과는 `paints:[{kind,callOrdinal,bbox}]`를 사용한다. caller의 verified/bbox/선폭 증거는 받지 않는다.

원본 glyph 하나당 기대 이벤트 하나를 만든다. glyphOrdinal은 showText마다 숫자 kerning 제외·공백 포함 순번이다. callOrdinal은 같은 showText의 fill/stroke 합산 호출 순번이다. mode2 A/B는 A-fill0,A-stroke1,B-fill2,B-stroke3이며 전부 fill 후 전부 stroke는 거부한다. 정확한 source isInFont=false와 검증된 공백만 무호출로 허용하고 advance는 유지한다.

## source와 실제 상태

source mode/font/선 상태/alpha를 save·restore하며 standalone과 GState의 LW/LC/LJ/ML/D를 동일하게 해석한다. 기본 LW1, butt/miter, miterLimit10, 빈 dash·offset0이다. 이번 범위는 유한 양수 LW·ML, 정수 cap/join0~2, 빈 dash·offset0만 지원한다. hairline0·invalid setter는 거부한다. source ca/CA와 실제 globalAlpha는1이어야 한다. stroke에는 실제 불투명 단색 strokeStyle을 검사한다.

고정 renderer의 예상 실제 선폭은 `sourceLW / hypot(textMatrix[0],textMatrix[1]) / (fontSize/clamp(fontSize,16,100))`이다. 실제 선폭과 대응을 확인한 뒤 기하에는 실제 값을 사용한다. clamp 보정을 중복 적용하지 않는다.

## 보수적 범위와 거부

실제 measureText의 bbox B를 실제 선폭/2에 cap·join 계수를 곱한 R만큼 확장한다. cap 계수는 square일 때 sqrt(2), 나머지1이다. join 계수는 miter일 때 max(1,miterLimit), 나머지1이다. R에는 두 계수의 최댓값을 사용한다. 이는 기하 포함 추론이며 정확한 픽셀/최소 bbox가 아니다. stroke 측정의 폭·높이가0 이하면 초기 범위에서는 거부한다.

수동 정답: x5,y10,left1,right3,ascent4,descent1,LW4,miterLimit3이면 R6, local[-2,0,14,17]이다. CTM[2,0,0,3,10,20] 후 xywh는[6,20,32,51]이다.

기존 양수 축정렬 CTM과 전체 viewport 포함을 유지한다. 실제 clip/form/group/annotation은 아직 거부한다. baseline 연결 예산은 ink/clip/셀 포함을 완화하지 않는다. mode2 두 호출 사이 font·좌표·CTM·선 상태 변화를 거부한다. 원본 wrapper는 실패 시에도 같은 this/인수로 정확히 한 번 위임하고 반환/예외를 보존한다. 렌더 settle 뒤 복구하고 canvas를 비운다.

기존 raw/expected glyph50,000 제한은 유지한다. paint 호출은 별도로100,000까지이며 기대·실제 전수가 같아야 한다. overflow·비유한 기하를 clamp해 승인하지 않는다.

## 검증과 완료 경계

독립 합성 선 테스트는 기존 계약 보존, 모드별 전수/순서, 공백, 선폭·clamp, 수동 기하, source/actual 불일치, 효과·alpha·dash·hairline 거부, 위임·정리와 자원 한도를 다룬다. 총괄은 이후 공개 합성 PDF의 실제 Chromium 호출/픽셀 동일성과 거부 경로를 직접 검증한다.

이 계약과 모듈 성공은 학교 추출 UI 연결·시각적 가림 판정·실제25건의 정확성 완료가 아니다. 원문은 총괄의 승인된 비공개 로컬 집계·대조에만 사용하며 테스트·문서·에이전트에 포함하지 않는다. 최종 P8에는 성적 미해결 행과 활동 귀속, 실제 경로 연결, 공식 Opus 및 CI가 남는다.

## 현재 모듈 검증

제품 `258e5a8`의 전체 서버2,283개와 실제 로컬 Chromium4개를 총괄이 직접 통과 확인했다. 공개8쪽 중 새stroke1쪽은9glyph/15paint이며 계측 전후 호출 종류·순서·인수·픽셀을 보존했다. 신규51개에는 실제100,000paint 경계와 측정 중 상태 변경, 정확한float32 표현 대응과 작은viewport 초과 거부가 포함된다. 최종source 선폭/miter 대응은 양수 유한 double 또는 정확한fround(expected)만 허용한다. 실제상태 연속성은 엄격 비교하고 기하는actual을 사용한다. 중간 반올림이나 다른 브라우저 내부 동작은 증명하지 않는다. 공식 Opus와 새HEAD CI, 학교경로 연결·실제25건 정상 추출은 별도 미완료다.

제품 `258e5a8`의 Astra 후속1차 정적 검토에서 추가 차단은 발견하지 못했다. 총괄은 최종 제품의 전체 lint/typecheck도 재실행해 통과했다. 독립 정적 검토는 브라우저 재실행이나 공식 Opus를 대체하지 않으며, 브라우저 픽셀 보존은 glyph별 외접범위의 독립 픽셀 포함 증명을 뜻하지 않는다.
