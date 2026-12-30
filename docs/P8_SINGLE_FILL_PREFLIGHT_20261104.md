# 단일 fill 글자 겹침 · 독립 원문 선행조건

기준 0320e50. 정상 학생부 추출을 막는 글자 기여 거부를 보완하기 전에 공개 가상 PDF에서 단일 fill glyph의 최종 기여를 확인한다. 이번 첫 단계는 제품을 변경하지 않는 characterization다. 실제 학생 자료·비밀은 검토 입력에서 제외한다. 원격CI·push·병합·배포·운영 변경은 보류한다.

## 가상 원문과 독립 기대값

기존 최소 marker 가상 원문의 내장 폰트와 원본 PDF.js renderer를 재사용한다. 별도 새 파일/메모리 변형만 만들고 기존 fixture와 테스트 본문은 보존한다. 비겹침, 부분 겹침, 부분 겹침 뒤 앞 글자 전체를 가리는 불투명 흰 도형의 세 경우를 고정한다. 폰트·위치·배율·색·가림 영역은 후보 실행 전에 원문 상수로 고정한다. 같은 glyph 재그리기는 anti-alias 누적으로 앞 글자 기여가 남을 수 있으므로 완전 가림의 증거로 가정하지 않는다.

원본 PDF.js render에서 source mode0·두 개의 단일 fillText·주소 유일성을 확인한다. 한 호출만 생략하고 text advance, 상태, clip, 이후 모든 paint를 그대로 실행한다. 각 omission의 호출 목록은 baseline과 같고 skipped는 정확히1이어야 한다. baseline 재실행 RGBA·호출 목록 일치도 요구한다. 독립 렌더로 각각 생략한 전체 RGBA 차이를 세며 부분 겹침은 두 글자 모두 양수, 완전 가림은 앞 글자0·뒤 글자 양수여야 한다. 기대 관계를 충족하지 못하면 fixture 전제 실패이지 제품 실패가 아니다.

source bbox와 두 글자의 실제 alpha/support는 marker 타일 밖에 두어 별도 bbox HOLD와 분리한다. 부분 겹침의 실제 support 교집합이 양수임을 독립 투명 렌더로 확인한다. native 호출을 단순 발생 순번만으로 대상 source glyph에 대응시키지 않고 고정 원문 operator/glyph/native 호출·font/args·CTM을 결속한다. source-only 관측이나 제품 출력으로 독립 기대값을 만들지 않는다.

제품 bridge는 동일한 가상 원문에서 두 pass RGBA·호출 순서 동일성, 현재 assessments와 glyphGroupContribution, marker 판정을 관측한다. 아직 제품 승인 기대를 바꾸지 않는다. 원문 선언과 native 주소가 맞지 않는 경로는 실패해야 한다. 잘못된 native 호출 생략은 테스트 하네스가 불일치로 거부한다. zero/unknown을 참으로 바꾸지 않으며 학생 내용은 사용하지 않는다.

## 후속 제품 보완 후보 · 이번에는 구현하지 않음

기존 page-support witness는 단일 paint 그룹도 지원한다. first pass에서 원문 mode0과 정확한 단일 fill을 인증하고, 다음 다른 glyph fill과 support가 교차하는 경우 같은 witness 경로를 검토한다. 선택은 second pass나 omission 결과 전에 고정하며 전체 support와 정확한 한 paint를 사용한다. 원본 font/source·두 pass·전체 RGBA·자원·첫오류·cleanup 검증을 그대로 유지한다. 모든 mode0 무차별 재생으로 비용을 늘리지 않는다. 범위 밖은 기존 판정을 유지한다.

기존 composition의 다른 glyph/흰 가림 음성, source bbox·clipLoss·동색 가림·boundary 거부는 유지한다. 양수 기여는 문자 전체 판독성이나 숨긴 정보 공개를 뜻하지 않는다. 선행조건 검사 뒤 Opus가 제품 선 테스트와 안전 경계를 검토하고 RED를 커밋한 다음에만 제품 보완을 구현한다.

## Opus 선 검토 반영 조건

공식 Opus5.5는 characterization을 B1~B3 반영 조건으로 승인했으며 제품 보완은 HOLD다. B1은 독립 원본 호출의 state·source 결속으로 생략 index를 선정하고 제품 이벤트에서 index를 가져오지 않는 것이다. B2는 glyphGroupContribution뿐 아니라 composedText와 행별 assessment를 관측해 현행 composition이 이미 통과시키는 사례를 제품 결함으로 만들지 않는 것이다. B3은 정수 COVER와 앞 support의2px 여유·뒤 support 잔존을 독립 검증하고, marker 전체거부가 아닌 앞 glyph의0기여로 판정하는 것이다.

새 가상 원문은 H 두 개, mode0·font40·100Tz·0Tc/Tw/Ts·baseline900을 사용한다. 앞 x30, 비겹침 뒤 x140, 부분 겹침 뒤 x34이고, 가림은 PDF 좌표 [20,880,30,70]의 opaque 흰 사각형이다. 750×1050·scale1·기존 marker 경계와 내장 font 자원은 보존한다. glyph 전체 support는 각 원본 native 호출을 별도 투명 canvas에 같은 CTM/font/state로 그려 확보한다. 완성된 문서의 omission 차이를 glyph 전체 support로 잘못 사용하지 않는다.

앞과 뒤 glyph의 source·native 주소는 다르며 같은 H 문자열만으로 대응시키지 않는다. 별도 PDF 문서마다 loaded font 이름이 달라질 수 있으므로 각 문서의 source font와 native font를 따로 인증한 뒤 source 내용과 호출 state를 비교한다. 실제 원문이나 제품 출력으로 fixture 위치·가림 크기를 조정하지 않는다. 전제 실패는 다음 제품 수정의 RED가 아니다.

## 원문 동결

총괄이 표준 라이브러리만 쓰는 별도 생성기로 공개 PDF3종을 만들었다. 기존 control의 content object10만 변경하고 나머지 객체와 marker 명령 보존을 검사했다. 생성 SHA는 corpus에 고정했다. Astra의 읽기 전용 동결 검토는 차단0이다. 독립 원문 font의 H outline은 UPM1000·[57,-43,442,639]이며 선언한 font40/x30에서 [32.28,898.28,47.68,925.56]이다. 이는 원문 outline 산술일 뿐 native support의2px여유나 기여 검사를 대신하지 않는다.

후속 characterization에서는 앞/뒤 행 모두의 동색 가림 등을 관측한다. 앞 glyph 기여가 양수여도 뒤 glyph의 독립 거부 조건이 남으면 marker 전체 승인을 기대하지 않는다. 제품 판정과 원문 전제에 맞춰 후속 RED 범위를 정한다.

## 원본 및 현재 제품 대조 결과

동결한 세 PDF를 원본 PDF.js로 먼저 렌더한 뒤, 별도 페이지에서 TRACE 두 pass와 비교했다. 샌드박스 밖 로컬 Chromium의 새 테스트1개 안에3사례와 각2개의 하네스 음성 검사를 포함하며 최종1/1 PASS·skip0이다. 실제 학생 자료는 사용하지 않았다.

| 가상 원문 | 앞/뒤 글자 생략 시 다른 픽셀 수 | 현재 앞 글자 | 현재 뒤 글자 | 전체 표시 판정 |
|---|---:|---|---|---|
| 비겹침 | 262 / 262 | verified | verified | verified |
| 부분 겹침 | 236 / 240 | 다음 글자에 의한 변화, 기여 증명 없음 | 같은 색 덮임20 | refuse |
| 부분 겹침 뒤 흰 도형으로 가림 | 0 / 58 | 기여0, 미승격 | 같은 색 덮임20·후속 도형 변화 | refuse |

원본 반복 렌더와 TRACE 두 pass의 전체 RGBA, 자기 문서 글꼴에 결속한 호출, 원문/호출 주소가 일치했다. 글자 전체 alpha의 대상 타일 밖 위치, 앞 support2px 가림 여유, 뒤 support 잔존, 잘못된 주소·생략 거부, 미등록·비텍스트 flag 거부, assessment 불변, 해제 후 접근 거부와 잔류 메모리0을 검사했다.

첫 실행의 호출 비교 실패는 원본 `textAlign=start`와 TRACE `left`의 표현 차이였다. 고정 LTR 문서에서 원본 native 호출로 양쪽의 전체 RGBA 동일성을 먼저 입증한 뒤 해당 정렬만 정규화했다. raw state는 보고에 남기고 제품·원문을 변경하지 않았다. 대상 lint·구문·format도 통과했다.

이 결과는 부분 겹침 앞행의 추가 증명을 검토할 근거다. 뒤행의 동색 덮임20은 별도 hard guard이므로 **앞행을 보완해도 이 fixture의 marker 전체는 거부해야 한다**. 기존 설계 검토의 `partial -> marker verified` 예고는 현재 관측과 양립하지 않아 사용하지 않는다. 또 sparse의 verified=false에는 비텍스트 오염도 포함되므로 양수 omission만으로 모든 실패를 우회할 수 없다. 후속 제품 계약에서 원인 보존과 소비 범위를 확정해야 한다.

제품 변경 전 실제 자료를 다시 돌리는 검사는 반복하지 않았다. 실제1건의 정상 추출,25건 정상 reader 대조와 source bbox 예외는 미완료다. 원격 CI·push·병합·배포·운영 자료 변경 보류를 유지한다.

## 공식 최종 검토와 다음 순서

공식 Opus5.5/medium은 위 characterization을 승인했고 차단0이다. 실제 CLI 구독 인증·주간68%사용·추가 크레딧OFF를 확인했다. 학생 자료 없이 공개 코드와 가상 결과만 제공했다. 다음 RED 전에 행별 상태를 assertion으로 고정하고 font family 정확 일치/음성, source 색/가림 선언 검사를 보강한다. 주 판정은 진단 transform 없는 경로에서 검사한다.

기존3종은 전체 marker 승격의 양성이 될 수 없다. 따라서 기존 원문을 바꾸지 않고 F x30/R x45의 가장자리 겹침, 앞 도형(x30..34), 뒤 부분 가림(x20..34)3종을 별도로 동결한다. 원본 전제가 맞는지 확인한 다음 RED를 커밋하며 자동 좌표 조정을 하지 않는다. 후속 계약은 first-pass 전체 support와 backdrop 범위로 앞선 영향이 없고 뒤 교란자가 정확히 하나임을 증명한 경우만 private 증명으로 분리한다. 기존 group/composed/assessment와 모든 hard guard는 유지한다. 예산 초과 처리와 원인 배타성은 RED 재검토 전 확정하며 제품은 계속 HOLD다.
