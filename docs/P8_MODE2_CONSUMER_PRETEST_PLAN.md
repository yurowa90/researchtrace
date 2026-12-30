# P8 mode2 소비 경로 독립 선 테스트 계획

2026-10-22. 공개 코드 읽기와 선 테스트 설계만 수행했다. 검토 중 HEAD는 `9701826`에서 `d1737d3`으로 이동했으며 아래 함수·분기 이름을 기준으로 한다. 제품 구현·테스트 작성·브라우저 실행·실자료 접근은 하지 않았다. 기존 mode2/lifetime 8 PASS는 총괄 전달 결과이며 이 문서 작성자가 재실행한 결과가 아니다.

## 1. 확인한 누락과 작업 범위

- `browser.ts`: 파일 권한 응답, 크기·해시, 취소 상태를 확인하고 `createObservedRecordReader(...).read(...)`를 호출한다. 이 정상 진입을 유지한다.
- `observed-read.ts`의 `unsupportedPixels`: 첫 번째 glyph/paint 순회(검토 시 1273행 부근)와 두 번째 support/clipped hit 순회(1294행 부근)가 `composedText`를 text-fill에만 적용한다. mode2 fill/stroke 동일 member의 기여 증거를 소비하지 않는다.
- `two-pass-pixel-bridge.ts`의 `inspectMarker`: 전체 text assessment 순회(2395행 부근)가 `composedFlags`만 검사한다. marker 밖의 정상 mode2 문자도 자기 stroke에 의한 fill disturbance 때문에 marker admission을 막을 수 있다.
- 같은 bridge는 이미 정확히 결합한 mode2 group의 receipt가 witnessed이며 차이 픽셀 수가 양수일 때에만 각 `expected.paintIds`에 `glyphGroupFlags`를 부여한다(1247행 부근). `pixels.glyphGroupContribution(paintId)`는 `checked()` 뒤 이 flag를 조회한다(2607행 부근). 새 DTO, 공개 flag, 등록 API가 필요한 문제가 아니다.

변경 후보는 이 세 소비 분기뿐이다. `observePageSupport` cutoff·예산 최적화, mode2 producer의 증명 범위, parser 서식 지원 범위는 이 계획에서 변경하지 않는다.

## 2. 최소 통합 계약

1. Reader는 **현재 output의 guarded query에 현재 assessment의 정확한 paintId**를 전달한다. 이미 source/native로 결합한 row를 사용하며 Unicode·bbox·이웃 glyph·다른 페이지의 같은 숫자 ID로 증거를 빌리지 않는다.
2. 비어 있지 않은 보호 영역의 text-fill/text-stroke에 한해, 해당 member의 `glyphGroupContribution(...) === true`를 기존 fill-only `composedText`와 별개의 유효 기여 근거로 인정한다. 기존 composedText의 text-fill 제한은 유지한다.
3. 이 대체 근거가 완화하는 것은 기존 `!row.verified` 및 `row.disturbedAt !== null` 두 조건뿐이다. `!row`, `clipLoss`, `occludedSameColor`, `boundaryContact`, source owner의 부재·모호함·불일치, paint 부재, source hazard는 그대로 거부한다. assessment 자체를 verified로 덮어쓰거나 disturbance를 지우지 않는다.
4. `blank === true`에서는 mode2/composed 증거로 문자 존재를 허용하지 않는다. 닫힌 경계, 문자 bbox 중첩 및 support/clipped 검사는 기존 strict 정책을 유지한다. marker admission의 전체 문자 검사가 정상 mode2를 인정해도, marker 대상 tiles 안의 문자를 빈칸으로 인정하지 않는다.
5. Marker 전체 문자 검사도 동일 member 기여를 허용하되 앞뒤 `checked()`와 실패 시 revoke를 유지한다. bridge 내부에서는 같은 private flag를 기존 guarded 검사 안에서 소비할 수 있다. 현재 output의 query와 동등한 수명·정확한 ID 경계를 만족해야 하며, 외부에서 전달한 boolean이나 캐시된 과거 true는 근거가 아니다.
6. Group 증거는 관측한 witness의 기여이다. `outsideWitness: unknown`을 전체 glyph의 완전 가시성, 원문 문자 정확성, clip 무손실 증명으로 확대하지 않는다. 읽은 원문 문자와 source/font 결합은 별도 기존 검증을 계속 통과해야 한다.

## 3. 선 테스트 공통 전제

`bridge-mode2-glyph-group-pretests.test.mjs`의 공개 normal/covered fixture와 독립 원본 PDF.js renderer 방식을 출발점으로 사용한다. 기존 작은 fixture가 reader의 전체 서식을 만족하지 않으면 공개 ruled corpus에서 별도 완전한 가상 fixture를 만든다. reader 실패를 회피하려고 페이지 수를 줄이거나 parser·cell ownership·필수 필드를 우회하지 않는다.

각 성공 후보는 먼저 다음 전제를 확인한다.

- 원본 PDF의 mode2 source slot, operatorOrder/glyphOrdinal/callOrdinal/kind, fontRef/fontChar/Unicode가 양 pass의 native fill/stroke 호출 및 assessment와 유일하게 결합한다.
- 독립 baseline과 두 pass의 RGBA 및 원래 native 호출 순서가 일치한다. 정확한 fill/stroke 두 호출만 omission한 독립 결과의 차이 유무가 query 결과와 맞는다. 원본 CTM·clip·text advance·후속 paint를 보존한다.
- 자기 stroke에 의해 `verified=false` 또는 `disturbedAt`이 발생하는 정상 mode2 사례를 실제로 포함한다. 해당 paint의 composedText가 false이며 group query만 true임을 확인해 기존 경로로 우연히 통과하는 양성을 배제한다.
- 테스트 서버의 sideband는 관찰과 아래의 음성 fault injection만 수행한다. assessment/query/receipt에 성공 값을 주입하거나 observed proof를 등록하지 않는다. anchor는 정확히 한 곳에 일치해야 한다.
- 모든 요청은 공개 fixture 및 로컬 자산만 허용하고 외부 요청·pageerror를 별도 실패로 기록한다. 제품 비용 상한·region pool·문자/페이지 상한을 올리지 않는다.

## 4. 필수 선 회귀 행렬

| ID | 사례와 소비 지점 | 기대 결과·구별할 실패 |
| --- | --- | --- |
| C1 | 정상 mode2 공개 문서 → closed reader → parser. 첫 glyph/paint 순회에서 정확한 member 증거가 필요한 문자 | 원문 fixture의 문자·숫자·셀·필드 값과 결과가 일치한다. 글자 누락/대체/중복을 성공으로 인정하지 않는다. 구현 전 실패가 이 소비 분기의 거부임을 sideband로 확인한다. |
| C2 | 정상 mode2의 support/clipped hit가 두 번째 text 순회에 도달하는 문서 | 첫 순회 통과 뒤 두 번째 순회에서도 member 증거를 소비해야 성공한다. 첫 분기만 고친 구현과 둘째만 고친 구현을 각각 검출할 수 있도록 분기 도달·원인 assertion을 둔다. |
| C3 | 대상 tiles 밖 정상 mode2 문자 + 독립적으로 유효한 marker와 완전히 닫힌 source boundary | `inspectMarker`의 global glyph gate까지 도달하고 기존 glyph-contribution 거부만 해소한다. marker 등록을 거친 실제 reader 결과도 확인한다. source-text-in-target-tiles나 미완료 marker 때문에 앞에서 거부된 실행은 이 테스트의 RED로 세지 않는다. |
| N1 | covered mode2 및 같은 Unicode의 다른 visible member | 독립 omission 차이 0인 covered member는 false, visible member는 true. 동일 문자라는 이유로 covered 필드를 추출하거나 marker gate를 통과시키지 않는다. 모드 밖 nonmember도 false를 유지한다. |
| N2 | source 문자/폰트/owner 또는 paint 결합 불일치 | 원본 문자와 source/native 결합을 유지하지 못하면 거부한다. 다른 Unicode로 바꾸고 결과 문자열만 맞추거나 잘못된 셀에 재배치하여 통과할 수 없다. |
| N3 | member 기여 true와 동시에 clipLoss, boundaryContact, occludedSameColor 중 하나 존재 | 세 flag를 각각 독립 시험하여 두 reader 분기와 marker global gate 모두 거부한다. native로 만들 수 없는 조합의 flag-only fault는 소비자 술어 회귀로만 표시하고 native 증거라고 부르지 않는다. |
| N4 | mode2 문자/paint가 빈칸 후보 또는 marker tiles 안에 존재 | group true여도 blank admission 거부. 열린 경계도 거부. 정상 무문자 닫힌 빈칸은 기존처럼 허용하여 전부 거부하는 구현을 검출한다. |
| N5 | same-color occlusion, 다른 glyph/group가 뒤에서 덮음, 서로 다른 member ID | same-color 및 covered 거부 유지. 다른 곳의 true flag가 현재 row를 승인하지 않는다. 자기 fill/stroke 정상 사례와 뒤의 외부 paint 가림을 구분한다. |
| N6 | mode0 fill-only 및 기존 composedText 양성/음성 | 기존 fill 합성 허용과 거부 결과 유지. group query 도입을 이유로 모든 text-stroke 또는 미지원 mode를 허용하지 않는다. |
| L1 | bridge dispose/reader destroy/AbortSignal 취소 또는 source-font 수명 폐기 | 이미 true를 조회한 뒤에도 새 소비 호출은 거부. marker reply 접근과 저장해 둔 observed ink 접근도 폐기 후 거부. retainedBytes=0, borrowed surface 해제, 반복 destroy 안전성을 확인한다. |
| L2 | browser 정상 진입의 파일 조회 거부, 해시 불일치, 처리 도중 취소 | 가상 로컬 응답으로 검증한다. group true가 파일 권한·판본·취소 경계를 우회하지 않는다. 권한 실패를 빈 성공 결과로 바꾸지 않으며 실제 학교 계정/자료는 쓰지 않는다. |
| B1 | 기존 read/visit/peak 상한 및 실패 cleanup | 기존 group/source-guard/예산 회귀를 유지한다. reader 성공을 만들기 위해 상한, 2-pass 요구, 증거 수명 또는 오류 scrub을 낮추지 않는다. |

N3의 일부 조합이 producer에서 먼저 거부되는 경우에는 그 native 거부를 유지하면서 별도 소비자 fault로 하위 술어를 검사한다. 앞 단계 거부만으로 세 소비 분기의 방어를 검증했다고 기록하지 않는다. C1/C2의 분리 관찰을 위해 첫 분기 성공을 위조하지 않으며, 각각을 변경에서 제거한 로컬 mutation이 대응 assertion을 깨는지도 구현 후 총괄이 확인한다.

## 5. RED와 실행 순서

1. 총괄이 현재 HEAD와 기존 사용자 변경을 기록하고, 새 공개 테스트/fixture 파일 범위를 확정한다. 이 문서는 테스트 파일을 작성하지 않는다.
2. 독립 전제 assertion이 모두 성립한 뒤 C1/C2/C3의 현재 소비 누락에서 실패하는 genuine RED를 각각 확인한다. 환경 실패·폰트 누락·parser 서식 실패·예산 선행 실패는 소비 누락 RED가 아니다. N/L/B는 기존 거부 유지 기준으로 구분한다.
3. 선 테스트를 명시적으로 커밋한 뒤 최소 세 소비 분기를 구현한다. DTO 확장, assessment 변경, cutoff 재수정은 포함하지 않는다.
4. 총괄이 샌드박스 밖 허용된 로컬 환경에서 프로젝트 Node/pnpm 버전으로 새 브라우저 선 테스트와 기존 `bridge-mode2-glyph-group-pretests`, `bridge-text-composition`, `bridge-composition-source-guard`, `bridge-composition-budget`, `bridge-composition-stage-budget`, `bridge-composition-retained`, `p8-marker-observation-pretests`, `observed-read`, `observed-pixel-read` 관련 회귀를 직렬 실행한다. 정확한 실행 파일·명령·HEAD·pass/fail/skip 및 native 전제 결과를 기록한다. 현재 문서는 실행 결과를 제공하지 않는다.
5. 새 성공 경로와 거부·수명·예산 회귀 통과 후 독립 코드 검토를 받는다. browser.ts의 기존 권한 회귀도 확인하며 실제 서버 권한 검증을 가상 브라우저 응답 검증과 혼동하지 않는다.

## 6. 완료 범위와 남는 조건

이 단계의 성공은 공개 가상 자료에서 mode2 member 증거가 기존 reader/marker 소비 경로에 연결되었음을 뜻한다. DTO shape 정상이나 bridge 8 PASS만으로 reader 결과를 승인하지 않는다.

실제 25건은 총괄만 승인된 비공개 로컬 환경에서 **일반 browser → reader → parser 경로로** 원문 문자·필드·가림·clip·시간순서까지 대조해야 한다. subset, 특정 페이지 진단, fixture 성공, 증거가 없는 unknown을 0으로 치환하는 방식으로 대체하지 않는다. 최종 공식 Opus 독립 검토와 최종 HEAD CI 전에는 전체 P8 완료·부모/main 병합·운영 배포 준비 완료로 판정하지 않는다. 이 문서는 실자료 접근·배포·외부 전송을 새로 승인하지 않는다.
