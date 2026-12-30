# P8 파서 거부 조건의 로컬 CDP 관측

## 범위와 고정 기준

`scripts/p8-parser-breakpoint-diagnostic.mjs`의 선택 사항인 `conditionDetails`를 기록한다. 공개 코드와 합성 입력에 대한 진단 도구이며 제품 모듈·파서 조건·예산·반환 결과를 수정하지 않는다. 실제 자료는 총괄의 비공개 로컬 경로에서만 확인하고, 이 문서에는 개인을 식별하지 않는 처리 집계만 기록한다.

고정된 원본 UTF-8 소스 SHA256은 다음과 같다.

| 파일 | SHA256 |
| --- | --- |
| `lib/trace/record-extract/neis-parser.ts` | `09d25629ce9e23d1fa45315305a1aa26ebb064cb417dd9e7b78356ef32a08c41` |
| `lib/trace/record-extract/observed-read.ts` | `20f18592b3be1d261a2bbf7e9ea61c6513af2b380bb2a0fe37af605997b9a8aa` |
| `scripts/p8-parser-breakpoint-diagnostic.mjs` | `81987754cc714dc904c61db5fd87f577ca68df280ed85d8c4d57651a6377db6b` |

마지막 helper 해시는 공식 정적 검토 뒤 Node 매핑 테스트를 추가한 이후에도 동일하다. 테스트 추가를 구현 변경이나 공식 검토의 범위 확대로 표현하지 않는다.

## 연결과 유효성

`attachParserDiagnostic(page, { source, conditionDetails: true, observedSource })`를 두 대상 모듈의 브라우저 import 전에 호출한다. import 뒤 같은 로컬 Vite가 제공한 두 HTTP 모듈 본문을 그대로 받아 `start({ expectedCompiled, expectedObserved })`에 전달한다. 별도로 재컴파일한 문자열을 기준으로 삼지 않는다.

원본 소스 SHA, 원본의 `issue` 54개·`fail` 36개 호출 구조, compiled 호출 순서와 코드, 실제 breakpoint 위치 범위를 확인한다. CDP `getScriptSource` 문자열은 제공받은 HTTP 본문 문자열과 정확히 같아야 하며 두 compiled SHA도 report에 남긴다. 이 비교는 디코딩한 모듈 본문에 대한 동일성이다. HTTP 압축 등 전송 계층의 바이트 동일성을 측정하는 검사가 아니다. HMR·환경 파일 로딩을 끈 로컬 테스트 서버에서 실행한다.

`report.valid === true`는 관측 전제가 충족됐다는 뜻이다. parser 결과 승인이나 실제 문서의 의미적 정확성을 뜻하지 않는다. locals가 최적화로 사라졌거나 필요한 타입이 맞지 않으면 관측을 무효로 남긴다. 이를 허용된 테스트 결과나 조건 `false`로 대체하지 않는다.

## 불리언 배열의 순서

`report.conditions`는 `{ site, flags }` 배열이다. 아래 순서는 고정이며 원문 필드값은 반환하지 않는다. 표현식의 타입 전제를 검사한 뒤 boolean만 받는다.

### `grade-required`: 7개

`neis-parser.ts:1298`의 `issue("NUMERIC_INVALID")` 호출 시 caller locals를 읽는다.

| 인덱스 | 표현식 | 의미 |
| --- | --- | --- |
| 0 | `!subject` | 정규화된 과목이 빈 문자열 |
| 1 | `!group` | 정규화된 교과가 빈 문자열 |
| 2 | `subject.length > 120` | 과목 길이 초과 |
| 3 | `group.length > 120` | 교과 길이 초과 |
| 4 | `grade < 1` | 현재 학년이 하한 미충족 |
| 5 | `semester.value === null` | 학기값 미해석 |
| 6 | `credits.value === null` | 학점값 미해석 |

원래 조건의 `raw.slice(3).some(value => value.length > 100)`는 생략한다. 따라서 7개가 모두 false여도 긴 원문 필드 때문에 같은 진단이 발생할 수 있다. 빈 문자열이나 null은 입력 자체의 오류뿐 아니라 선행 셀 소유·행 선택·문자 해석 실패의 결과일 수도 있다.

### `grade-summary`: 5개

`neis-parser.ts:1546`의 `issue("NUMERIC_INVALID")` 호출 시 caller locals를 읽는다.

| 인덱스 | 표현식 | 의미 |
| --- | --- | --- |
| 0 | `!courses.length` | 현재 그룹의 인정 성적행이 없음 |
| 1 | `courses.length !== group.rows` | 인정 성적행 수와 선택된 논리행 수 불일치 |
| 2 | `!!group.emptyPart` | 그룹에 선택 성적행이 없는 table part 존재 |
| 3 | `!!markedBlank` | 원래 코드가 계산한 비성적 칸의 paint 거부 결과 |
| 4 | `total.value === null` | 합계값 미해석 |

원래 조건 중 아래 두 항목은 생략한다.

- `summary.slice(2).some(cell => cell.items.length !== 0)`: 비성적 칸에 item 존재.
- `courses.some(row => parseNumericCell(row.rawValues!.credits!, intRule(30)).value !== row.credits)`: 개별 원문 학점을 정수 규칙으로 재검증한 결과 불일치.

따라서 5개가 모두 false여도 해당 진단은 가능하다. 공개 합성 예에서는 정상 합계의 비성적 칸에 `-` 또는 공백 item을 넣으면 첫 생략 조건으로 거부될 수 있다. 이를 `markedBlank=true`로 추정해서는 안 된다. 기존 `tests/trace-extract-p8-merged-summary.test.mjs`는 `0`·`-`·공백의 거부를 명시한다. 이 문서는 그 계약을 완화하지 않는다.

`markedBlank`는 이미 계산된 boolean만 읽는다. `hasUnsupportedBlankPaint`, hazard 판정, 이미지 검사, `parseNumericCell` 등 원래 predicate를 다시 호출하지 않는다.

### `anchor-paint-status`: 5개

`observed-read.ts`의 `checkGlyph` 안 세 번째 `return true`인 paint-status 거부 위치에서 현재 locals를 읽는다.

| 인덱스 | 표현식 | 의미 |
| --- | --- | --- |
| 0 | `!row.verified && !contributes` | 검증되지 않았고 기여 인정도 없음 |
| 1 | `row.disturbedAt !== null && !contributes` | 교란 기록이 있고 기여 인정도 없음 |
| 2 | `!!row.clipLoss` | clip loss 존재 |
| 3 | `!!row.occludedSameColor` | 동일색 가림 기록 존재 |
| 4 | `!!row.boundaryContact` | 경계 접촉 기록 존재 |

이 배열은 해당 paint-status OR 조건의 다섯 항목을 모두 포함한다. 다만 다른 세 anchor return의 내부 조건, 다른 glyph·paint, 등록·수명·font guard 전체를 설명하지 않는다. `contributes`는 원래 코드가 계산한 현재 값이며 composed-text나 glyph-group 기여 판정을 재실행하지 않는다.

### 해석 규칙

모든 flags는 **중단 시점 locals의 현재 truth 값**이다. 원래 OR 표현식에서 최초로 실행되거나 단락 평가를 멈춘 조건을 기록하는 기능이 아니다. 여러 true가 함께 반환될 수 있으며 최초 원인 하나를 임의로 선택하지 않는다. 특히 합계의 행 수 불일치는 선행 성적행 거부의 후속 결과일 수 있다.

`all false`는 관측한 항목이 현재 모두 false라는 뜻이다. `grade-required`와 `grade-summary`는 생략 조건이 있으므로 거부 원인이 없다는 결론을 낼 수 없다. paint-status의 all false는 원래 거부 OR과 모순되는 관측이므로 승인 근거로 쓰지 않고 source·locals·관측 시점을 재확인한다. 빈 `conditions`도 해당 breakpoint에서 관측이 없었다는 뜻이며 문서 전체 정상 판정이 아니다.

## Anchor return 집계

`report.anchorSites`는 `checkGlyph`의 네 `return true`를 공개 소스 순서로 대응한다. 실행 횟수가 0인 reason은 report에서 생략된다.

| reason | 거부 위치의 계약 |
| --- | --- |
| `no-paint` | glyph에 paint가 없음 |
| `source-binding` | evidence row 부재, source/order/glyph/call/kind/paint 식별 불일치 또는 paint bbox 부재 |
| `paint-status` | 위 5개 paint 상태 OR 중 하나로 거부 |
| `hazard` | 같은 operator 또는 glyph와 겹치는 hazard가 허용 집합에 없음 |

집계는 return 지점의 hit 수다. 문서 수·독립 결함 수·유일 glyph 수가 아니다. 같은 대상이 여러 query에서 다시 검사될 수 있다. 상세 flags는 paint-status에만 붙이며 다른 reason의 raw 상태·원문·좌표는 반환하지 않는다.

## 중단·정리와 관측 위험

CDP 정지는 실행시간과 scheduling에 영향을 줄 수 있다. 처리시간 개선이나 무간섭 성능 측정으로 사용하지 않는다. 출력은 정적 코드 위치·고정 reason, 횟수·세 배열 길이와 위 boolean으로 제한한다. scope·arguments·원문·좌표·paused 이벤트 전체를 저장하지 않는다.

- 각 CDP 응답·detach는 2초 제한이다. 이벤트 기본 상한은 2,000, 설정 허용 최댓값은 10,000이다. 조건 기록은 최대 64개, 배열 snapshot은 최대 20개로 제한한다.
- 평가 시 `returnByValue`, `throwOnSideEffect`, `silent`를 사용한다. 임의 callback이나 원래 predicate를 재호출하지 않는다.
- 평가·위치 대응 실패는 invalid로 남기고 finally에서 resume을 시도한다. 이벤트 초과나 resume 실패는 debugger 비활성화·detach를 시도한다.
- `start` 전제 실패도 stop을 시도한다. `stop`은 등록 breakpoint 제거·세션 detach를 수행하고 반복 호출을 허용한다. 정리 실패 역시 무효 결과다.
- 프로토콜 시간 제한은 브라우저 복구 보장이 아니다. 호출자의 별도 Node watchdog과 finally의 page/context·reader/loading·서버 정리가 필요하다. 실패 시 원래 parser 결과를 진단 결과로 대체하지 않는다.

`snapshots`의 배열 순서는 성적·출결·활동이다. `fail` 진입 직전 길이와 그보다 앞선 직접 초기화 직전 길이는 별도 기록이다. 직접 초기화 뒤 fail에 들어가면 fail 진입 snapshot은 0일 수 있다.

## 총괄 실행 검증

아래는 총괄이 실제 실행해 확인한 공개 합성 결과다. 문서 담당자는 브라우저를 실행하지 않았다.

| 검사 | 실행 환경·결과 | 확인 범위 |
| --- | --- | --- |
| `tests/trace-parser-condition-probe.test.mjs` | Node 12/12 PASS | 7/5/5 배열 타입·길이, 각 단독 true 매핑, 사라진 scalar/부모 locals 거부 |
| 기존 `tests/browser/parser-breakpoint-diagnostic.test.mjs` | 샌드박스 밖 로컬 Chromium 13/13 PASS | 기존 위치·횟수·snapshot·전체 결과 동등성과 실패/정리 회귀 |
| `tests/browser/parser-condition-diagnostic.test.mjs` | 샌드박스 밖 로컬 Chromium 5/5 PASS | 정상·정상 합계·학점 누락·합계 누락·두 오류 결합의 off/on/off JSON과 정확 flags |
| `tests/browser/parser-breakpoint-native.test.mjs` | 샌드박스 밖 로컬 Chromium 2/2 PASS | 아래 정상·가림 native 대조 |

새 condition 5개와 native 2개는 합계 7/7 PASS이며 기존 13개와 구분한다. 정상 `synthetic-protected-pixel-base.pdf`는 새 페이지 off/on/off의 전체 결과 JSON과 6개 frame의 순서·크기·RGBA SHA가 같다. 원본 render task를 그대로 반환하고 task 완료 직후 RGBA를 복사한다. 정상 native의 anchor return 관측은 0회다.

가려진 공개 합성 학년 표시의 off/on은 결과·native frame이 같고 원래 거부가 유지된다. `anchorSites`는 정확히 `[{ reason: "paint-status", count: 1 }]`, 해당 flags는 정확히 `[true, true, false, false, false]`다. 이 두 true를 최초 실행 원인 두 개나 독립 결함 두 개로 세지 않는다.

공식 Opus 5.5 결과는 **PASS_SCOPED, 정적 검토**다. 이후 Node의 단독 true 매핑 테스트 등을 추가했고 helper SHA는 위 고정값 그대로다. 정적 검토를 실제 자료 검토·전체 제품 안전성 검증으로 확대하지 않는다.

## 실제1건의 추가 확인

승인된 별도 unit8·300초 후보를 사용해 동결 PDF1건을 약136초에 읽었다. OS 외부 송신 차단·같은 로컬 origin GET 제한 아래 실행했으며 원본·제품 해시 불변, 외부 요청·쓰기·페이지 오류0이다. CDP287회는 모두 유효하고 정상 정리됐다. 전체 추출 JSON은 직전 위치 진단 실행과 동일하다. 최종 성적·출결·활동은 여전히 모두0이며 정상 추출은 아니다.

성적 합계 거부6회 모두 `markedBlank`가 true였다. 다섯 회는 관측한 다른 네 조건이 false였고, 한 회는 앞선 성적행 부재·행 수 불일치·합계 미해석도 함께 관측됐다. 필수 필드 거부1회에는 과목·교과·학기·학점 미해석이 함께 나타났다. 이는 PDF의 실제 성적값 오류를 뜻하지 않으며 행 선택·지원 서식·그리기 검사 원인을 더 구분해야 한다. 생략된 두 합계 조건은 여전히 미관측이다.

학년 표시 검사는 `hazard` return1회에서 거부됐다. paint-status return은 관측되지 않았다. hazard reason·구체 도형·등록 실패 원인은 이 CDP 결과만으로 확정하지 않는다. 성적 배열은 최종 전체 삭제 전에 이미 비어 있었고, 출결2·활동6은 최종 거부 때 비워졌다. 세특 이어짐 거부193회를 독립 결함193개로 세지 않는다.

별도로 같은 동결 PDF의 PDF.js operator list를 변경하지 않는 로컬 source geometry 집계를 실행했다. 원본 구조 수집기의 hazard7개는 모두 페이지 전체를 범위로 갖는 단일 대각선 source path였고, 다른 reason은0이었다. 이 검사는 렌더링·native bbox·원문 기여를 실행하지 않았으므로 CDP에서 거부된 hazard 객체의 원인이나 marker 허용 여부를 증명하지 않는다. 두 관측은 대각선 marker 등록 조건을 다음 조사 대상으로 좁히는 근거다.

공개 코드의 `prepareMarkers`는 정확한 빈 닫힌 셀1~2개, 단일 segment, source/native 위치와 전체 픽셀 검증 등을 요구한다. 원거리 대각선이나 더 넓은 빈 영역을 단순히 무시하는 변경은 하지 않았다. 먼저 기존 지원 marker가 미등록되는 이유를 공개 가상 사례로 재현하고, 기여·가림·경계 검증을 보존하는 선 테스트를 설계한다.

## 남은 범위

제품 코드는 수정하지 않았다. 진단 도구의 가상 검증은 추출 성공이나 기존 거부 계약의 변경 승인이 아니다. 실제 자료의 필드 정확성·완전성, 전체 문서 확대, 사람 검수·저장·재조회·영구 저장의 완료를 주장하지 않는다. 전체 서버/브라우저 회귀와 빌드의 통과 근거로도 사용하지 않는다.

원격 CI·push·병합·배포·운영 쓰기는 보류한다. 후속 제품 변경은 관측만으로 결정하지 않고 원문 의미 대조와 독립 가상 반례·회귀를 거쳐 별도로 검토한다.
