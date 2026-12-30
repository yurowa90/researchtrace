# 마커 빈 타일과 원문 글자 support: 미검토 계약 제안

작성일: 2026-11-04. 공개 코드 조사 기준: `427e54f`.

이 문서는 기존 bbox 거부를 실제 glyph support와 구분하기 위한 **미검토 제안**이다. 자동 승인, 구현 완료, 마커 등록 성공 또는 추출 성공을 의미하지 않는다. 제품·테스트는 변경하지 않았고, 이 조사에서 Node 테스트와 브라우저/native 검증을 새로 실행하지 않았다. 근거는 공개 코드와 공개 가상 fixture의 테스트 내용으로 한정한다.

## 1. 현재 두 bbox 거부의 의미

| 위치 | 현재 관측과 거부 | 해석의 한계 |
| --- | --- | --- |
| `lib/trace/record-extract/pdf-structure.ts:287–295,442–464` | PDF.js operator별 recorded bbox를 `textPaints={bbox,order,visible}`로 보존한다. bbox 누락은 PAGE fallback과 `unresolved_text_bbox`, 숨은 글자는 `hidden_text`, 글자 clip은 `text_clip`을 남긴다. | operator의 외접상자는 각 glyph의 실제 alpha support가 아니다. |
| `lib/trace/record-extract/observed-read.ts:1363–1371` | `prepareMarkers()`가 모든 원문 `textPaints` bbox와 후보 타일의 겹침을 검사하고, 겹치면 bridge 호출 전에 제외한다. | visible 글자만 검사하는 경로가 아니다. 실제 ink 무접촉만으로 hidden/미해결 원문을 제외할 수 없다. |
| `lib/trace/record-extract/two-pass-pixel-bridge.ts:2815–2818` | `inspectMarker()`가 복사한 원문 `sourceTextPaints` bbox와 타일의 겹침을 다시 거부한다. | reader와 bridge에서 서로 다른 승인 범위를 만들면 안 된다. |

`pdf-structure.ts:300–334,442–451`의 공백 예외도 유지해야 한다. 원문 glyph 배열·유한 kerning·공백 Unicode와 empty recorded box를 함께 확인한다. empty bbox 하나만으로 빈 원문이라고 판정하지 않는다.

`two-pass-pixel-bridge.ts:2366–2375,2809`의 `global-glyph-support-contact`는 다른 검사다. 전역 glyph support와 **마커 footprint**의 접촉을 검사하며, 실제 backdrop 변화의 접촉도 포함한다(`:1157–1161`). 이것만으로 마커 선에 닿지 않는 타일 내부 글자까지 배제할 수는 없다.

## 2. 중복 개발 없이 재사용할 기존 경로

1. **원문 glyph와 native event 결속** — `glyph-ink-observer.ts:1509–1540`은 event/source glyph 개수와 operator order, glyph ordinal, font reference, Unicode, no-draw 종류를 대조한다. 검증된 no-draw-whitespace는 별도 event로 취급한다.
2. **source slot과 실제 support** — `two-pass-pixel-bridge.ts:1566–1605`는 paint별 source slot을 결속하고 native capture token으로 `observePageSupport()`를 수행한다. support 관측 전후 source-font guard가 존재한다.
3. **support/assessment/source의 정확한 주소 결속** — `two-pass-pixel-bridge.ts:2569–2600`은 paintId, operator order, glyph ordinal, call ordinal, paint kind를 모두 대조한 뒤 지역 인덱스 입력을 만든다. 배열 위치만으로 결속하지 않는다.
4. **기존 실제 픽셀 지역 조회** — `two-pass-pixel-bridge.ts:2620–2625,2971–3023`의 `pixels.visit(rect,"support"|"clipped",callback)`은 실제 support에 닿는 paintId를 제공한다. `pixel-region-index.ts:343–364`는 픽셀 run과 타일의 교집합을 검사한다.
5. **clip과 경계 구분** — `page-support.ts:1613–1655`는 unclipped support, clipped support, clipLoss, 페이지 경계 접촉을 구분한다. 이 구분을 최종 합성 화면 하나로 대체하지 않는다.

따라서 새 renderer, 별도 전역 글자 마스크 또는 중복 공간 인덱스부터 만들 필요는 없다. 기존 native capture/support/index와 provenance 결속을 소비하는 계약을 먼저 검증해야 한다.

`two-pass-pixel-bridge.ts:2530–2558`의 glyph paint bbox는 실제 clipped support의 외접상자다. operator bbox보다 좁을 수 있어도 정확한 support 그 자체는 아니다. 정확한 지역 조회를 또 다른 외접상자로 대체하면 무잉크 영역의 오탐이 남을 수 있다.

## 3. 유지해야 할 소비 계약

다음은 bbox 겹침을 곧바로 승인으로 바꾸지 않기 위한 최소 조건 제안이다. 충족 여부가 불명확하면 기존 거부를 유지한다.

### 원문 owner를 실제 픽셀로 다시 선택하지 않는다

`observed-read.ts:687–732`는 실제 glyph pixel을 보기 전에 source layout로 expected owner를 고정한다. 같은 operator가 여러 owner를 걸치거나 유일한 owner를 확보하지 못하면 모호함을 유지한다. `:1478–1488`도 의미 있는 glyph의 owner 누락·모호함·실제 owner 불일치를 거부한다.

bbox 침범 예외가 필요하더라도 실제 glyph 위치로 source owner를 새로 선택하면 이 계약을 바꾸게 된다. 더 세밀하고 독립적으로 검증된 원문 소유 계약이 없다면 해당 경우는 미확정으로 남겨야 한다. 단순히 두 bbox 검사를 제거해도 이 문제는 해결되지 않는다.

### 원문 전체 피복과 source/font 결속을 확인한다

해당 operator의 일부 glyph만 골라 무접촉을 주장하지 않는다. 원문 전체 glyph 순서와 native paint/source slot의 피복을 확인하고, fill/stroke 각각의 call identity도 유지해야 한다. 기존 전체 스트림 확인(`observed-read.ts:1110–1175`)과 source/paint 결속을 재사용할 수 있는 범위를 검증한다.

의미 있는 glyph의 paint 누락은 무잉크 증명이 아니다. 이미 검증된 no-draw-whitespace만 기존 범위에서 취급한다. 숨은 원문, 잘못된 render mode, text clip, 미해결 bbox의 PAGE fallback을 “최종 화면에 alpha가 없음”으로 승인하지 않는다.

현재 source-font guard의 원문·폰트 변경, abort, 재진입 방어를 유지한다(`glyph-ink-observer.ts:1630–1676`, `two-pass-pixel-bridge.ts:2704–2721`). 예외 판정에서 guard를 생략하거나 성공 결과를 다른 source/session에 재사용하지 않는다.

### 마커 선뿐 아니라 타일 전체에 text support가 없어야 한다

고정된 원문 타일 전체에 대해 실제 glyph support와 clipped support의 무접촉을 확인해야 한다. 마커와 글자의 접촉이 없다는 사실, 최종 RGBA가 같다는 사실, query hit가 없다는 사실 하나만으로 빈셀을 승인하지 않는다.

실제 glyph가 타일 안에 있으나 마커 선과는 떨어진 경우, clip 또는 이후 paint로 글자가 가려진 경우도 계속 구분해야 한다. 관측 해상도의 픽셀 사각형과 타일이 교차하면 서브픽셀 무접촉을 추정하지 않는다. 경계 접촉을 임의 epsilon으로 없애지 않는다.

### 기존 blank-cell과 마커 등록 계약을 보존한다

`observed-read.ts:1330–1362`의 원문 빈셀, 정확한 1–2개 타일/직사각형 union, 닫힌 원문 경계 조건을 유지한다. `:1382–1433`의 모든 마커 이웃, boundary paint, 원래 hazard object identity 결속도 그대로 필요하다.

기존 blank 경로는 실제 text support hit를 거부하고 닫힌 경계를 요구한다(`observed-read.ts:1445–1452,1513–1531`). 무접촉 조회를 독립적인 빈셀 승인서로 쓰지 않는다. 또한 `unsupportedPixels()`는 처음에 `prepareMarkers()`를 호출하므로(`:1442`), 이를 `prepareMarkers()` 내부에서 그대로 호출하는 구조는 피해야 한다.

원래 native footprint·최종 프레임·clip·경계·paint 상태 판정은 이 제안의 완화 대상이 아니다. glyph-contribution 진단의 추가 설계는 이 문서 범위에서 제외한다.

## 4. 기존 가상 증거가 입증하는 것과 입증하지 않는 것

`tests/browser/marker-bbox-alpha-characterization.test.mjs:219–278`은 공개 grouped/split/TJ 입력에 다음 assertion을 둔다.

- page2 전체 RGBA가 세 variant에서 동일하다.
- glyph-only의 실제 alpha가 존재하지만 표적 타일과 경계 envelope에는 없다.
- marker-only의 실제 alpha도 존재하며 glyph alpha와 접촉하지 않는다.
- 표적 원문 glyph가 `12`이고 source width가 500임을 확인한다(`:145–167`).

이는 독립 renderer에서의 픽셀 동일성과 지정 영역의 실제 alpha 무접촉을 검증하도록 작성된 테스트다. 원문 좌표나 글자 bbox를 ink oracle로 사용하지 않는다.

다만 recorded bbox는 `:259–282`에서 **수치 기록만** 한다. bbox 차이, 타일 침범 자체, 마커 등록, reader 승인 또는 제품 수정의 인과관계를 assert하지 않는다. grouped/split의 bbox가 다르다고 주장할 근거도 아니다. 이 조사에서는 해당 브라우저 테스트를 재실행하지 않았으므로 현재 실행 통과를 새로 확인했다는 의미가 아니다.

실제 접촉 대조군은 `tests/browser/p8-marker-observation-pretests.test.mjs:2578–2657`에 있다. native 양 pass의 동일 glyph와 실제 alpha 접촉을 확인하지만 거부 이유는 앞선 `native-group-not-verified`로 고정한다. 후단 `global-glyph-support-contact`가 실행됐다는 증거로 쓰면 안 된다.

`tests/browser/mode2-marker-minimal-pretests.test.mjs:670–682`의 blank-target도 실제 target text가 있음을 확인하지만 앞선 native group 거부에 걸린다. 후단 `source-text-in-target-tiles`의 실행 증거는 아니다.

## 5. 최소 선 테스트 제안

| 검사 | 필요한 독립 기대값 |
| --- | --- |
| bbox 침범·실제 support 무접촉 | 기존 5PDF를 재사용하되, source operator bbox의 타일 침범을 명시적으로 고정하고 전체 source 결속 및 실제 support 무접촉을 함께 확인한다. 현재 alpha characterization만으로 제품 승인을 기대하지 않는다. |
| 타일 내부 글자 | 마커 선에 닿지 않는 실제 glyph가 타일 내부에 있으면 거부한다. 선 접촉 검사만으로 통과하지 않음을 확인한다. |
| 실제 접촉과 경계 | 마커 선 접촉, 타일 경계 픽셀 접촉, 인접 타일 글자를 구분한다. 기존 정확 타일/경계/union 검사를 유지한다. |
| hidden/no-draw/clip | Tr3, text clip, 의미 있는 no-paint, clipped-away glyph, unresolved PAGE bbox는 무alpha만으로 통과하지 않는다. 검증된 공백 no-draw만 기존 허용 범위를 유지한다. |
| 원문 피복·결속 | glyph/paint 누락·중복, 다른 operator/ordinal/call/font/source slot 차용, source/font 변경을 거부한다. 일부 glyph의 무접촉으로 전체 operator를 승인하지 않는다. |
| owner 모호함 | operator가 여러 source owner를 가로지르면 픽셀 무접촉만으로 owner를 선택하지 않는다. 독립 원문 소유 계약이 없으면 미확정으로 유지한다. |
| 수명·한도 | abort/dispose 뒤 조회, callback 재진입, query/visit/메모리 한도 초과의 기존 폐기·거부를 유지한다. native 인자/호출 순서와 전체 결과 불변도 별도로 확인한다. |

새로운 빈 타일 예외를 구현하기 전에 위 기대값을 동결한 선 테스트와 독립 검토가 필요하다. 특히 source operator 전체 피복과 owner 모호함을 해결하지 못한 경우는 bbox 거부를 유지한다.

## 6. 이번 작업의 검증과 남은 게이트

- 수행: 공개 제품 코드와 공개 가상 테스트의 읽기 전용 추적, 이 문서 작성 및 문서 내용 확인.
- 미수행: 제품·테스트 수정, Node 테스트 실행, 브라우저/native 실행, 실제 입력 대조, 개선안 구현·승인.
- 남음: 최소 소비 계약 검토, 독립 기대값을 갖춘 선 테스트, source/owner/hidden 및 수명·한도 회귀, 허용된 로컬 환경에서의 native 검증.

이 문서의 작성은 구현 진행이나 거부 조건 완화를 승인하지 않는다.


## 총괄 후속 검증

2026-11-04 총괄이 기존 독립 alpha 검사에 원래 표적 타일 `[.24,.485,.52,.53]`과 각 variant의 source operator bbox가 실제로 교차하는 assertion을 추가했다. 샌드박스 밖 로컬 Chromium 1/1 PASS다. 실제 glyph alpha 무접촉·전체 RGBA 동일 조건도 유지했다. 이제 bbox 침범과 alpha 무접촉은 같은 가상 실행에서 확인됐으나, grouped/split bbox 차이나 제품 원문 owner·등록 성공은 여전히 증명하지 않는다. 위 조사 당시 미검증 기록과 구분한다.
