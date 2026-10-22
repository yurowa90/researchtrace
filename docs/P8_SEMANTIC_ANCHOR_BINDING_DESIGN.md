# P8 사용 학년 anchor의 private source binding 상세 설계

2026-10-22, 공개 코드 읽기 기준 HEAD `6602425`. 제품·테스트 변경, 브라우저 실행, 실자료 접근 없이 작성했다. `4c43c3b`의 동일 native RGBA/숨은 제목 기여 false/visible 숫자 true 전제와 학년 differential genuine RED는 총괄 확인 결과다. 이 문서는 독립 재실행 결과가 아니다. 기존 `P8_SEMANTIC_ANCHOR_PRETEST_PLAN.md`의 정책을 실제 함수 구조로 구체화한다.

## 1. 현재 identity 경로와 손실 지점

현재 `observed-registry.ts` 파일은 없다. `observed-read.ts`의 module-private `registry: WeakMap<TextPage, Registration>`, `registration`, `requireObservedInk`, `assertObservedPageSet`이 실제 등록 경계다. 새 공개 등록 API나 같은 이름의 파일을 만들 필요가 없다.

| 실제 코드 | 현재 보존/손실 | 필요한 연결 |
| --- | --- | --- |
| `pdf-text-layout.ts`의 `TextLayoutItem = TextItem & {operatorOrder:number}`, `collectTextLayouts` | showText별 문자열과 operatorOrder. glyphOrdinal은 numeric TJ 이동을 제외한 glyph 순번이며 공백/no-draw도 source 순서에 포함 | operator 단위 layout과 source glyph의 정확한 ordered span 결합 |
| bridge `output.layoutItems`, `output.glyphs`, `output.pixels.assessments` | source/font/native 검증된 결과. glyph는 order/ordinal/font/unicode/paint callOrdinal·kind, assessment는 정확한 paintId 보유 | 현재 output만 사용해 private `GlyphRef` index 구성 |
| reader `textItems` | PDF.js getTextContent item의 text/geometry만 복사. source order는 없음 | 이것을 authority로 취급하지 않고 reconciliation의 ordered coverage로 연결 |
| `paintedTextItems` | operator를 순회하지만 반환 TextItem에는 order 없음. NFC 결과를 주로 전체 문자열 대조에 사용 | 이 함수의 결과를 anchor identity 원천으로 재활용하지 않음. native reconciliation은 이미 `layoutPages[i] = output.layoutItems` 사용 |
| `reconcileCellTextItems`의 `stream`, `links` | whitespace 제외 전체 stream 동등성, 원본 item과 painted item의 ordered overlap을 검증. `links`는 종료 시 폐기 | 실제 span intersection을 private 보조 결과로 반환 |
| 같은 함수의 `placement.contained===1 || placement.intersected===0` | `{...originalItem}` 반환. 특히 셀 밖 제목은 operatorOrder를 잃음 | 복사한 결과 index에 original span 전체와 source intersections 연결 |
| 같은 함수의 split 분기 | `{...painted[p], text:slice}` 반환. 단순 operatorOrder가 남아도 glyph/문자 범위는 없음 | 정확한 분할 결과의 stream 범위를 보존 |
| reader `owned(pages)` | page/items를 deep clone하므로 이전 item WeakMap은 무효 | 검증된 결과 index를 최종 item 객체에 한 번 결합 |
| `linesForPage` / parser `years` | line.items는 기존 item 객체를 보존함. `fragments`는 복사하므로 binding 입력으로 쓰면 안 됨 | years의 원래 `line.items`를 그대로 전달 |

## 2. 권장 내부 형태: 계산 결과와 권한을 분리

`read-adapter.ts`에는 순수 내부용 `reconcileCellTextItemsWithSpans(original, painted, cells)`를 추가하거나 기존 함수의 공통 구현을 추출한다. 기존 `reconcileCellTextItems`의 반환값·거부 정책은 그대로 둔다. 신규 결과의 개념적 형태는 다음과 같다.

```ts
type ReconciledSpan = {
  outputIndex: number;
  start: number; end: number; // 페이지의 non-whitespace codepoint stream, half-open
  links: readonly { paintedIndex: number; start: number; end: number }[];
};
type Reconciled = { items: TextItem[]; spans: readonly ReconciledSpan[] };
```

이 DTO는 순수 계산 결과이며 권한이 아니다. 외부에서 같은 객체를 만들더라도 registry나 query에 등록할 방법이 없어야 한다. reader가 직접 호출한 결과만 현재의 `output.layoutItems` 참조와 함께 받는다. 공개 `TextItem`에 paintId·verified·anchor token 필드를 추가하지 않는다.

reader의 각 native page closure는 다음 private 상태를 소유한다.

- `layoutIndex → {operatorOrder, nonWhitespaceStart/end}`: 현재 guarded output에서 직접 읽고 검증한 index.
- `GlyphRef`: `{operatorOrder, glyphOrdinal, sourceStart/end, unicode, paints:[{callOrdinal,kind,paintId}]}`. font identity는 bridge가 검증한 현재 glyph와 source 원본으로 확인하며 caller가 공급하지 않는다.
- `finalItemBindings: Map<TextItem, ItemBinding> | undefined`: 실제 최종 등록 page의 item 객체만 key. Map을 선택하면 destroy 때 명시적으로 clear할 수 있다. 데이터는 closure-private이며 `Registration`에 getter로 노출하지 않는다.
- `boundFinalPage: TextPage | undefined`와 binding 완료 여부. 기존 Registration의 page/session/generation/document 확인과 함께 적용한다.

`Registration`에 별도 authority DTO를 넣지 않는다. 기존 `ink`의 private closure가 map을 가지며, binder/disposer는 reader 내부 배열에만 보관한다. 최종 등록 단계의 `bindFinalHazards[i](finalPages[i])` 옆에 `bindFinalItems[i](finalPages[i], reconciledSpans[i])`를 추가하는 형태가 가장 작은 연결이다. binder는 외부 export하지 않는다.

## 3. ordered span을 만드는 구체 절차

1. 기존 `stream`의 codepoint 순회, whitespace 판정(`/^\s$/u`), UTF-16 slice용 `offsets`를 그대로 쓴다. codepoint index와 UTF-16 offset을 혼용하지 않는다. 기존 비교를 NFC/labelKey 비교로 느슨하게 바꾸지 않는다.
2. 기존 ordered links 생성 시 `max(source.start, rendered.start)`부터 `min(source.end, rendered.end)`까지의 실제 교집합을 보존한다. 원본 item을 그대로 복사하는 경우에도 이 교집합들을 결과 index에 연결한다. split 분기는 현재 허용하는 정확한 painted boundary만 유지하며 새로 bbox를 잘라 문자 위치를 추정하지 않는다.
3. 결과별 모든 의미 있는 codepoint에 gap/중복 없는 coverage가 있는지 검사한다. painted index와 span은 현재 호출의 배열 범위 안이어야 한다. 서로 같은 Unicode인 다른 위치를 검색해 메우지 않는다.
4. reader는 현재 `output.layoutItems`를 operatorOrder별로 유일하게 index한다. source의 해당 showText args에서 숫자 TJ 이동을 건너뛰고 glyph object 순서로 glyphOrdinal을 재구성한다. raw Unicode의 concatenation과 해당 layout text가 정확히 같은지 검증한다. bridge `output.glyphs`를 `(operatorOrder,glyphOrdinal)`로 결합하고 unicode/font identity·모든 paint의 callOrdinal/kind를 확인한다. 의미 있는 source glyph의 누락/중복은 거부한다. 숫자 raw-array index를 glyphOrdinal로 쓰지 않는다.
5. `prepare().keys`의 `order/ordinal/callOrdinal/text-kind`로 assessment를 찾고, source tuple 및 paintId와 동일함을 검사한다. 다른 페이지의 같은 paintId는 사용할 수 없다. index는 tuple 조회용일 뿐 현재 output의 source/font 수명 검사를 대체하지 않는다.
6. page-wide non-whitespace stream에서 glyph 범위와 item 결과 범위를 결합한다. 순회는 정렬된 interval의 두 cursor로 진행해 전체 Cartesian product를 피한다. Unicode 문자열 자체를 key로 쓰지 않는다.
7. `owned(pages)` 직전 결과 items와 span 배열을 함께 보존한다. clone 후 page/items 수와 각 index의 text·geometry·선택 필드가 보존됐는지 확인하고, 그 index의 **새 최종 item 객체**를 map에 넣는다. 최종 page 구조 동결도 확인한다. index zip은 동일 reader가 방금 실행한 검증된 clone 경계에서만 허용하며, 새 임의 배열을 index로 승인하지 않는다.
8. 모든 binder와 registry 등록이 끝난 다음에만 기존 `session.complete=true`를 수행한다. 중간 실패 시 아직 파서에 capability를 전달하지 않는다.

## 4. split·multi-glyph·공백의 경계

- 여러 original item이 하나의 source operator에 연결되어도 정확한 ordered span으로 표현할 수 있다. 하나의 item이 여러 operator/glyph를 포함해도 모두 연결한다. 단순한 일대일 item/operator 가정은 금지한다.
- 한 glyph가 여러 codepoint를 가진 경우 glyph는 atomic paint 단위다. 각 item의 interval은 부분 glyph와 교차할 수 있지만 query가 선택한 모든 item의 합집합이 해당 의미 있는 glyph 범위를 완전히 포함해야 승인한다. 여러 item을 함께 골라 완전한 ligature를 구성하는 양성은 허용하고, 일부만 선택한 경우는 거부한다.
- NFC가 codepoint 경계를 합치거나 바꾸는 사례를 묵시적으로 재배치하지 않는다. 현재 reconciliation의 정확한 stream 비교가 거부하는 경우 그대로 거부한다. 정규화가 필요한 입력 지원은 별도 producer span 계약/선회귀 범위다. 제목용 `labelKey` 정규화는 문자열 선택이며 source 권한이 아니다.
- whitespace-only source operator나 no-draw whitespace에 pixel 증거를 요구해 정상 제목을 전부 거부하지 않는다. 의미 없는 공백은 span 위치 구분으로만 취급한다. whitespace-only/빈 query 전체는 승인 불가다. 의미 있는 문자를 포함한 glyph에는 paint가 반드시 있어야 한다.
- 공백을 제외한 전체 순서가 맞더라도 source/rendered geometry overlap 등 기존 reconciliation 검사는 유지한다. query item 순서도 해당 private ordered span 순서와 일치해야 한다. 반복 item·겹치는 선택·뒤집힌 순서·부분 ligature는 거부한다. 정상 split 제목을 위한 양성과 함께 검증한다.

## 5. 내부 query: cell owner를 요구하지 않는 대신 exact source를 요구

`VerifiedPageInk.hasUnsupportedSemanticAnchor(items: readonly TextItem[]): boolean`를 내부 parser 경로에 추가한다. 공개 HTTP/JSON API가 아니며 임의 bbox를 받지 않는다.

- 기존 `guarded()` 안에서 수행하고 진입/반환 시 bridge `checked()`를 거치는 `output.pixels.stats` 확인을 유지한다. query는 현재 boundFinalPage가 session의 해당 page이고 registry 등록과 generation이 일치하는지 확인한다.
- 배열·길이·중복 item을 검사하고 모든 입력 객체가 해당 page map의 key인지 확인한다. `{...item}` 복제, 다른 page/document/session item, caller paintId/token/boolean은 즉시 거부한다. map에서 찾기 전 caller item의 getter나 text 필드를 읽지 않는다.
- 순서·coverage·atomic glyph 조건 검증 뒤, 각 선택 glyph의 정확한 모든 text-fill/text-stroke row를 검사한다. 기본 verified 또는 현재 fill-only composedText 또는 해당 mode2 member의 glyphGroupContribution을 인정할 수 있다. 대체 근거는 `!verified`와 `disturbedAt` 조건만 완화한다. clipLoss·occludedSameColor·boundaryContact·source mismatch·의미 있는 glyph의 paint/bbox 부재는 계속 거부한다.
- 정상적인 셀 밖 heading에 `expectedOwners/uniqueOwner`를 요구하지 않는다. 기존 `unsupportedPixels`의 owner 조건을 전역 완화하거나 제목 bbox를 protectedCells에 밀어 넣지 않는다. exact item→span→glyph→paint 관계가 별도 anchor 경로의 필수 조건이다.
- 숨김/가림/미검증 기여 등 내용의 거부는 `true`로 반환해 parser가 `UNSUPPORTED_CONTENT`와 빈 결과로 처리한다. 위조·수명·budget 위반은 기존 guarded 예외 및 session revoke 정책을 따른다. 예외를 true/false 성공으로 바꾸거나 LIMIT을 삼키지 않는다.
- source hazard 판정은 선택 glyph와 결합된 원본 operator/layout 범위에 한정해 기존 `hasUnsupportedSourceHazard`와 함께 적용한다. 이 최초 학년 작업에서는 설명되지 않은 겹치는 hazard를 fail closed로 거부하며 새 marker/nontext 무해 판정은 만들지 않는다. 비문자 후속 덮개는 해당 glyph assessment의 disturbance/기여 거부로 검출한다. 단순 bbox 겹침만으로 cover를 무해하다고 판정하지 않는다.
- 중복 anchor의 결합 자료만 캐시할 수 있다. visibility true를 캐시해 source-font revoke 뒤 재사용하지 않는다. 매 호출 현재 guarded 상태와 bridge query를 다시 확인한다.

## 6. 예산과 정리: 기존 장부에 실제 추가 비용 청구

현재 reader는 document 전체 `reserveSource` 64 MiB 누적 metadata 상한, page closure의 `sourceChecks/step` 8M source 검사, 별도 geometry budget 및 query 상한을 이미 사용한다. anchor용 새 독립 8M 풀은 만들지 않는다.

- page의 기존 `step()`을 mapping 구축·interval merge·각 glyph/paint query에도 공유한다. adapter 공통 구현에 내부 charge callback을 전달하는 경우 기존 API wrapper에서는 종전 동작을 유지하며, reader의 native 신규 경로에서만 실제 같은 step을 사용한다. callback은 권한이 아니고 caller-supplied DTO를 승인하는 데 쓰지 않는다.
- 배열·Map·interval 보관 전에 `reserveSource`로 선청구한다. 구현 시 고정 envelope를 문서화한다(예: item binding 128B, layout entry 96B, glyph reference 128B, interval 32B, paint link 32B, 필요한 추가 문자열 2×UTF-16 length). 이미 소유한 source 문자열을 재복사하지 않으면 중복 청구 대신 reference envelope를 계산한다. 가변 수를 검증하고 안전한 정수 합산 뒤 할당한다.
- 기존 50,000 문자/item 제한과 40페이지 제한을 유지하고, query의 길이/횟수 및 순회도 기존 source 검사 장부로 청구한다. 외부 input 배열을 처리하는 검증 역시 bounded해야 한다.
- binder용 pending spans는 최종 map 결합 후 참조를 버린다. peak 중첩 할당은 실제 생존 기간에 맞춰 모두 청구한다. reserveSource는 현재 high-water/누적 상한으로 환급 API가 없으므로 임의 빼기로 공간을 부풀리지 않는다.
- reader scope의 private idempotent disposer 목록에 각 page map과 index를 등록한다. run 실패/abort, guarded 실패의 session revoke, destroy에서 map.clear 및 보관 참조 해제를 수행한다. 성공 read 직후에는 capability 수명이 남으므로 map을 지우지 않는다. 성공 여부 boolean만 남겨 과거 item을 승인하지 않는다.
- WeakMap registry가 있다는 사실만으로 closure가 가진 map이 해제된다고 가정하지 않는다. destroy 후 쿼리 거부와 버퍼/참조 정리는 서로 다른 검증 항목이다.

## 7. parser: 실제 yearAt 의존성만 등록

`years` 후보 생성은 그대로 두고 `yearAt`을 block 함수로 바꾼다. 현재 reverse/find 선택 규칙은 유지한다.

```ts
const usedYears = new Set<(typeof years)[number]>();
const yearAt = (position: Position) => {
  const selected = /* 현재와 동일한 before/reverse/find */;
  if (selected) usedYears.add(selected);
  return selected?.grade ?? 0;
};
```

선택 marker의 실제 page와 원본 `items`를 보존한다. 숫자 grade별 중복제거는 하지 않는다. 같은 숫자의 다른 제목은 다른 의존성이다. 원본 반환값/선택 우선순위를 변경하거나 hidden anchor를 이전 visible 제목으로 대체하지 않는다.

현재 호출부는 성적 header(1085행 부근), 과목 서술 header(1591), pending continuation 구분의 `yearAt(line)`(1603), 개인별 서술 body(1747)다. 특히 출력 행을 만들지 않고 continuation을 끊은 호출도 의미 결정이므로 등록한다. 앞에서 주어진 조건 때문에 호출되지 않은 후보는 검증하지 않는다.

최종 protectedCells 검사 직전 또는 같은 최종 검증 블록에서 usedYears를 page별로 묶고 각 marker의 원본 items를 query한다. 여러 marker를 한 배열에 섞어 순서/ligature 조건을 우회하지 말고 marker 단위로 검사한다. 하나라도 unsupported면 즉시 기존 `fail("UNSUPPORTED_CONTENT")`를 반환한다. 현재 fail은 grades/attendance/activities를 모두 비우므로 이미 계산한 숨은 학년 기반 필드가 부분 승인으로 남지 않는다.

현재 `return result`의 초기 경로(472행)는 years/yearAt 정의 이전이다. 사용 anchor 생성 이후의 조기 반환을 구현 시 다시 확인하고 최종 성공 반환이 anchor gate를 우회하지 않게 한다. parse 내부 예외는 reader의 기존 scrub 경계를 유지한다.

`gradeKindAt`의 latestYear, tableEvents의 종료 경계, publicLine의 직접 continuation 제목 판정은 별도 소비 경로다. 이번 좁은 구현은 **yearAt 호출에서 선택된 학년 근거만** 닫는다. 이들을 자동으로 모두 완료했다고 기록하지 않는다. 전체 publicLine/years 후보를 검증해 미사용 label·개인정보 제외 영역을 새 거부 대상으로 만들지 않는다.

legacy/non-native는 `requireObservedInk`가 undefined인 기존 계약을 유지한다. native page set이 한 번이라도 등록되어 있으면 기존 `assertObservedPageSet`을 통과해야 하고 선택 anchor의 해당 page capability가 없으면 거부한다. fake observed ink나 문서 숫자 필드로 native 성공을 만들 수 없다.

## 8. 구현 순서와 필수 확인

1. adapter의 정확한 span 보존 + reader 최종 clone 재결합을 먼저 구현하고, non-native API 결과 불변·split/multi-operator 정상·partial ligature/중복/clone/타 page 거부를 고정한다. authority를 주는 query를 아직 외부에 열지 않는다.
2. 같은 reader closure에 guarded anchor query를 추가한다. visible mode0/mode2·동일 Unicode 다른 member·일부 숫자 cover·clip/same-color/boundary·destroy/font revoke·budget 실패를 검사한다.
3. yearAt used marker 등록과 최종 gate를 연결한다. 총괄 확인 differential RED A/B는 둘 다 UNSUPPORTED_CONTENT이고 출력 필드가 비어야 한다. 정상 원문 학년/숫자/서술은 유지한다. 미사용 제목과 제외 영역 음성을 함께 둔다.
4. 기존 C1/C2·C3 및 원문/native/예산 회귀를 재검증한다. 전체 서식 C3의 공유 peak 실패는 별도 미해결 사항이며 이 설계로 해결됐다고 하지 않는다.

본 문서는 설계 산출물이다. 구현·공개 native 통과·실제 25건 정상 경로 대조·공식 독립 검토·최종 HEAD CI는 각각 남은 gate다.
