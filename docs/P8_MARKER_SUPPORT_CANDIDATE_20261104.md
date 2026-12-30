# P8 빈 칸 표식의 원문 owner와 실제 글자 범위 교집합

기본 꺼짐인 별도 로컬 B7 후보다. 원 제품 bridge/reader 파일, 원문, 운영 기본값과 한도는 변경하지 않는다. 새 proof API·renderer·공간 index를 만들지 않는다. B4의 양pass source proof 비교는 검토된 별도 후보의 변환을 재사용한다. 앞선 배경 fill 후보와의 조합은 이번 단독 검증과 구분한다.

## 선행 증거

- 동결 H0 원문은 기록 bbox가 표적에 걸치지만 원본 glyph alpha는 사전 고정 envelope와 닿지 않는다. H1은 두 glyph의 원문 layout owner와 실제 paint owner가 같은 비표적 셀임을 확인했다.
- 현재 원제품으로 H0의 실제 `inspectMarker` 호출은 정확히 `source-text-in-target-tiles`에서 거부된다. 읽기 전용 관측 유무의 전체 reader 결과와 6개 native RGBA·정리가 같다(샌드박스 밖 로컬 Chromium 1/1).
- [B4](P8_SOURCE_PROOF_PARITY_20261104.md)는 동결 선 테스트 후 구현·공식 검토를 통과했다. 이것만으로 B7나 실제 필드 정확성을 증명하지 않는다.

## 좁은 허용 조건

reader에서 bbox가 겹치는 모든 source row를 확인한다. 페이지의 `finalHazards`에 `diagonal_stroke` 외 이유가 하나라도 있으면 이 예외는 사용하지 않는다. 해당 row는 visible이며 PAGE fallback이 아니어야 한다. 기존 `expectedOwners`가 유일하게 고정한 owner가 있어야 하며 모든 target tile과 양의 면적으로 겹치면 안 된다. 인접 셀의 공유 경계는 허용한다.

같은 order의 private `output.glyphs`가 실제로 존재해야 한다. 모든 glyph와 모든 paint를 순회하며 actual paint의 `uniqueOwner`가 원문 owner와 같아야 한다. 의미 있는 글자의 무paint·null bbox는 거부한다. paint가 없는 공백만 허용하고, paint가 있으면서 bbox가 null인 공백은 보수적으로 거부한다. 픽셀에서 expected owner를 새로 고르지 않는다. 원래 source/native 전수 결속과 의미 있는 누락 검사는 재사용한다. 추가로 glyphOrdinal의 0부터 연속·유일성과 같은 order의 layout 원문 문자열 완전 일치를 확인한다. 문자 비교는 offset으로 진행하고, layout 문자열을 만들 때는 기존 source 예산을 먼저 청구한다. bbox가 겹치는 모든 행은 **동일한 하나의 원문 셀**에 속해야 한다. 두 개 이상의 겹치는 행에 서로 다른 owner가 있을 때 거부하는 보수적인 첫 후보 제한이다.

bridge는 source bbox 겹침이 있을 때만 예외 검사를 수행한다. 두 pass proof 일치가 필수이며, 비교가 실제 끝난 뒤에만 page 전용 parity 증인을 세우고 정리 때 폐기한다. source proof에 hidden/PAGE 행이 있으면 예외를 거부한다. 기존 내부 `pageRegion.visit()`로 **모든 target tile 전체**의 support와 clipped 채널을 조회한다. bbox가 겹친 order만으로 조회 대상을 좁히지 않는다. 반환된 ID를 기존 assessment와 결속하고 text-fill/text-stroke, source text order에 속한 paint, 숫자 glyphOrdinal이 있는 paint 중 하나라도 있으면 지역 flag로 거부한다. 정상적인 text 발견을 throw해 공유 index를 폐기하지 않는다. 기존 group·native 기여·clip·동색 가림·경계 검사는 유지한다. 기존 font 검증도 Type3를 거부한다(`glyph-ink-observer.ts:403`).

## 좌표·수명·비용

viewport와 canvas/index의 정수 치수가 같아야 한다(축별 최대4096, 면적 최대8,000,000). normalized xywh에서 `l=xW`, `r=(x+w)W` 등을 계산한다. 방문할 pixel-square의 최소 index는 `floor(l)-1`, 최대는 `ceil(r)`이며 양 끝을 포함한다. 폭은 `max-min+1`이다. 제한된 치수에서 부동소수점 산술 오차가 1pixel 미만임을 독립 dyadic rational oracle로 확인한다. 페이지 밖 확장은 clamp하지 않고 미확정 거부한다.

H0의 사전 고정 target은 device `[180,509.25,390,556.5]`다. 조회는 xywh `[179,508,212,50]`, 즉 기존 독립 alpha envelope `[179,508,391,558]`와 같다. 정수 경계·모서리 접촉도 포함한다.

새 순회는 기존 `step`/`visitMarker`, index 질의는 기존 shared query/visit 한도에 청구한다. 호출 인수 객체를 만들기 전과 최대 두 조회 사각형·callback을 만들기 전에 bounded scratch를 선청구한다. 기존 page working `reserve`를 사용하며 query마다 region lease를 쌓지 않는다. 이 보수적 청구는 세션 동안 누적되며 개별 query 종료 시 반환되거나 peak가 0이 된다고 주장하지 않는다. 새 font/source 확인은 기존 guard와 reserve/visit으로 전후 검사한다. 공개 `pixels.visit()`를 내부에서 호출하지 않는다. callback 오류를 삼키거나 새 오류로 덮지 않고 기존 revoke/cleanup 경로를 유지한다. 비교·검사 증가로 이전보다 일찍 자원 거부될 수 있으며 한도를 늘리지 않는다.

## 선 테스트·완료 판단

양성의 사전등록 기대는 H0의 실제 marker verified 및 reader 등록이다. 후행 `glyph-contribution-not-verified`가 발생하면 양성 전제 미충족으로 기록하며 해당 검사를 완화하지 않는다. grouped/TJ와 실제로 겹치는 두 행이 서로 다른 owner인 RO-4는 계속 등록이 금지된다. owner 없음·복수·actual 불일치·두 번째 glyph/paint 누락·hidden/PAGE·페이지 text-clip·타일 내부/경계/모서리 support 또는 clipped 접촉을 독립 반례로 다룬다. 예산·수명·재진입·오류 보존과 기본 꺼짐 경로도 확인한다.

원본에서 실제 거부를 확인하고 선 테스트를 커밋한 뒤 구현한다. 공식 Opus 검토와 가상 native 검증 후 승인된 실제1건을 대조하고, 정상 필드 추출이 성립할 때25건으로 확대한다. 운영 자료 변경·외부 실자료 전송·원격 CI·push·병합·배포는 보류한다.

## 공식 설계 검토 반영

[공식 Opus 사전 검토](P8_MARKER_SUPPORT_PRETEST_REVIEW_20261104.json)는 `CHANGES_REQUIRED`이며 X1~X8의 선 테스트 보완·RED·커밋 후 구현을 허용하는 조건이다. 최초 선 테스트는 `6170aaa`에 고정했다(원본 native 정확한 bbox 거부 RED 1건, Node API 부재 18건·산술 전제 PASS 1건). reader 등록 단언 X2는 검토 입력 이후 이미 보강했다. 추가 반례는 bridge private helper의 양 채널·페이지 범위·ID 결속·치수·선청구·오류 보존과 reader 호출부의 페이지 hazard·같은 owner·glyph 전수성을 다룬다. helper 테스트를 native 세션의 중단·재진입 검증으로 확대 해석하지 않는다.

검토 예제 SV-10은 타일 밖 ID를 훼손해 callback에 도달하지 않는 경우가 있으므로, 실제 타일 안의 ID를 훼손하고 callback 도달을 확인한다. `glyphOrdinal=null`인 정상 geometry는 text로 오인하지 않는다. B4의 기존 코드 조각을 그대로 보존하되, parity 증인과 예외 분기의 조건문은 삽입 목록을 역으로 제거해 원본 복구를 검사한다.

보완 선 테스트는 `deb8a98`에 고정했다(Node 34개 중 독립 산술 전제 1 PASS, 후보 부재 33 premise RED; native 실제 거부 RED는 앞선 최종본 1건). 첫 구현 검사에서 공식 예제 SV-4가 `clipped ⊆ support`라는 기존 index 불변식을 위반해 helper 진입 전에 실패함을 확인했다(`pixel-region-index.ts:275–292`). 제품 검증을 완화하지 않고 유효한 동일 support/clipped 입력에 **첫 채널 callback 억제라는 가상 fault**를 주입하도록 테스트만 정정했다. 둘째 clipped 채널의 실제 callback 도달과 거부를 검사하며, 실제 clipped-only 픽셀이 가능하다는 증거로 쓰지 않는다.

## 구현 후 독립 검토·전제 정정

[공식 Opus 최종 코드 검토](P8_MARKER_SUPPORT_FINAL_REVIEW_20261104.json)는 `PASS_SCOPED`, 차단 결함0이다. 공개 코드·가상 테스트만 제공했으며 실행·필드 정확도·병합 승인을 뜻하지 않는다. 많은 marker/font에서 늘어나는 검증 비용, font guard 실패/abort의 세부 위치, 배경 후보와의 조합은 추가 runtime gate다. 원 제품 파일은 바꾸지 않았다.

첫 native 검사에서는 split의 등록 거부 기대가 실패했다. 제품이 만든 결과를 정답으로 쓰지 않고, 앞서 동결된 원본 PDF.js 전용 `marker-native-bbox-reference.json`(SHA256 `7a581da136dd21265b1608e6d316f75b97766ac144bdc2df16c8f7f8cadde9f1`)을 대조했다. 두 번째 행의 bbox x최소0.53515625는 target의 x최대0.52보다 크므로 겹치지 않는다. raw/candidate 전수 관측에서도 겹치는 source order는 첫 행 하나뿐이었다. 각 PDF/PDF.js 해시와 원본 bbox를 검사하도록 보강하고 split을 **교차 행 하나인 양성 대조군**으로 정정했다. 서로 다른 두 교차 owner를 거부하는 RO-4는 유지한다. 이 수정은 테스트 전제 정정이며 코드 완화가 아니다.

직접 `inspectMarker`의 native 오류·중단 검사는 별도 파일에서 실행한다. helper 내부와 직접 호출 경계의 오류 동일성을 확인하며, 이미 완료된 `observePage`의 오류 정규화까지 확인한 것으로 확대하지 않는다.
