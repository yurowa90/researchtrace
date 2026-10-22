# P8 mode2 no-draw whitespace 선회귀 최소 계약

2026-10-22. 공개 코드 읽기만 수행했다. 실제 문서·비공개 work·브라우저·모델을 사용하지 않았으며 제품과 기존 테스트를 변경하지 않았다. anchor A/B 선테스트와 별개 범위다.

## 독립 판단

**검증된 source no-draw whitespace는 현재 제품이 의도적으로 지원하는 합법 경로다.** 다만 `paints.length === 0`만으로 합법성을 판단할 수는 없다.

- `pdf-text-layout.ts` 508~522행: blank는 `!unicode.trim()`, noDraw는 `blank && isInFont === false`다. nonblank에서 isInFont가 false이거나 폭이 0이면 거부한다. fontChar 형식, source transform, alpha, font state 검사는 유지된다.
- 같은 파일 600행 부근: stroke 정책에서도 no-draw event에 `kind: "no-draw-whitespace"`, `callOrdinal: null`, `reason: "pdfjs-isInFont-false"`, `paints: []`를 의도적으로 발행한다. glyph ordinal은 증가하지만 native call ordinal을 소비하지 않는다. 661행 부근의 glyph advance, TJ 간격, charSpacing/wordSpacing 진행은 여전히 적용된다.
- `glyph-ink-observer.ts` 787~813행: sourceGlyphs의 noDraw도 동일한 조건으로 생성하고 fill/stroke 예상 native 호출 목록에서는 제외한다. 1333~1359행에서 실제 source event의 order/ordinal/fontRef/Unicode/fontSize/noDraw 일치를 확인한 뒤 empty paints candidate와 private sourceSlot을 발행한다. 예상하지 않은 native draw는 이어지는 actual call 결합 검사로 거부된다.
- `two-pass-pixel-bridge.ts` 1995행 부근은 no-draw row까지 양 pass의 private sourceSlot을 명시적으로 비교한다. 반면 1799~1806행은 모든 mode2 candidate에 fill/stroke 2개를 요구해, 정상 no-draw candidate도 witness 구성 전에 거부한다.
- 공개 server 회귀 `trace-extract-p8-glyph-ink-stroke.test.mjs`에는 mode0/1/2 no-draw-only manifest, 혼합 glyph의 advance/ordinal 보존, 예상하지 않은 공백 draw 거부가 이미 있다. 이는 브라우저 bridge 통과 증거가 아니라 기존 하위 계약의 근거다.
- pinned 공개 PDF.js renderer(`public/trace-pdfjs/6.3.289/pdf.mjs` 12341행)는 contentVisible일 때 `glyph.isInFont || font.missingFile`인 경우에만 glyph를 그린다. missingFile fallback을 정상 근거로 이용하지 않는다.

따라서 현 bridge pair 검사는 하위에서 검증한 no-draw 의미와 충돌하는 것으로 판단한다. 비공개 사례가 이 조건에 속한다는 판단은 하지 않는다. 공개 native fixture에서 아래 전제를 직접 확인해야 genuine RED다.

## 최소 제품 계약 후보 — 아직 구현 승인 아님

witness의 대상은 실제로 fill/stroke를 수행한 mode2 glyph다. source 검증을 통과한 no-draw whitespace는 glyph/slot sideband와 advance를 그대로 유지하되 **기여 group을 만들지 않는다**. 없는 paint ID나 true flag를 만들거나 인접 glyph group에 합치지 않는다. 다른 실제 mode2 pair의 group/manifest/기여 판정은 불변이다.

단순 `if (!glyph.paints.length) continue`는 불충분하다. 최소 허용 조건은 private candidate의 no-draw 출처를 다시 확인할 수 있어야 한다. 현재 sourceSlot은 state/rawIndex를 보유하지만 noDraw reason을 직접 노출하지 않는다. 구현 전 다음 중 작은 쪽을 고른다.

1. 이미 source/native candidate 발행 경계에서 검증된 empty-paints+whitespace 불변식을 bridge가 사용하고, Unicode 공백 여부·sourceSlot 존재/mode2를 함께 확인한다. 해당 candidate가 외부 DTO가 아니며 생성 경로가 단일한지 재대조한다.
2. 기존 sourceSlot.rawIndex가 가리키는 pinned captured source glyph의 Unicode/isInFont와 private slot state를 정확히 확인한다. 이것이 추가 순회나 불필요한 공개 API를 만드는 경우에는 선택하지 않는다.

어느 쪽이든 nonblank empty paints, 실제 mode2의 missing fill 또는 stroke, raw source가 기대한 draw의 실종은 계속 거부한다. sourceSlot/glyphOrdinal/rawIndex/font/advance의 양 pass 비교를 삭제하거나 빈 glyph 행을 후보 배열에서 제거하지 않는다. no-draw-only 페이지는 hasMode2라는 이유만으로 불필요한 witness frame 예약을 요구하지 않는 것이 바람직하나, 기존 이미지·글자·페이지 검증을 생략하는 별도 빠른 성공 경로를 만들지는 않는다. 비용 감소는 실제 그룹·예약이 없어진 만큼만 반영한다.

## 공개 native fixture 구성

처음에는 한 페이지의 작은 공개 PDF를 사용한다. 실제 embedded font를 사용하고, source Unicode가 공백이지만 해당 encoded glyph가 font 안에 없다는 상태를 PDF.js가 실제로 반환하도록 만든다. source glyph의 `unicode.trim()===""`, `isInFont===false`, font missingFile=false를 **렌더 전 원 operator에서 관측**한다. ToUnicode만 바꾸면 isInFont가 자동으로 false가 된다고 가정하지 않는다.

가능한 생성 후보는 공개 테스트 font에 없는 code를 ToUnicode U+0020과 양의 Width에 결합하는 PDF다. 하지만 PDF.js의 glyph remapping과 embedded font 검증을 통과하는지는 미검증이다. native 전제에서 실패하면 fixture 문제로 기록하고 bridge no-draw RED로 세지 않는다. operatorList.isInFont를 테스트에서 false로 강제하거나 actual fill/stroke를 성공 방향으로 제거해 양성을 만들지 않는다.

최소 두 양성:

- mode2 `A`, 명시적 no-draw space, `B`와 TJ 수치·charSpacing·wordSpacing을 섞는다. 원 renderer는 A/B의 fill/stroke만 실행하고 B의 CTM/advance가 원본과 정확히 같아야 한다. visible A/B omission은 실제 기여가 있고 source no-draw slot은 paint ID가 없다.
- mode2 no-draw whitespace만 있는 정상 source operation. 실제 native text draw는 0이지만 source/font/slot 검증과 두 pass는 수행한다. 모든 pixel은 독립 baseline과 같고 group contribution true가 생기지 않는다. 이 테스트는 reader의 빈칸/문서 승인으로 확대하지 않는다.

원본 PDF.js full RGBA, actual native 호출 순서·횟수, source order/ordinal/rawIndex 및 뒤 glyph CTM을 각각 대조한다. 첫 pass의 no-draw 발행까지 성공하고 bridge의 2-paint 요구에서 거부됐음을 readonly sideband로 확인한 뒤에만 genuine RED로 표시한다. 브라우저 실행은 총괄이 한다.

## 필수 거부와 수명 회귀

1. nonblank Unicode + isInFont=false: 원 source 검증에서 거부. 이를 whitespace와 동일하게 skip하지 않는다.
2. whitespace이지만 isInFont=true이고 source가 native pair를 기대하는데 fill/stroke 한 개 또는 둘 다 누락: 실제 호출 omission fault로 거부. 합법 no-draw positive와 분리한다.
3. isInFont=false no-draw source에서 예상하지 않은 fill/stroke 호출 발생: native fault로 거부. source slot이나 call ordinal을 다음 glyph에 밀어 붙이지 않는다.
4. pass1에서 no-draw row의 rawIndex/advance/fontRef/mode/Unicode가 바뀜: private sourceSlot 및 동일 source 검증에서 거부. row count만 같다고 통과하지 않는다.
5. 실제 A/B pair의 순서 교환·fill 또는 stroke 누락·다른 Unicode 동일 위치: 기존 exact member 거부 유지. 공백 양성 추가로 glyphGroupFlags 권한이 확장되지 않는다.
6. no-draw-only 또는 혼합 문서의 font revoke/abort/dispose: 기존 실패·정리 유지, retainedBytes 0과 bitmap 해제, 중복 dispose 안전. source/font evidence를 공백이라는 이유로 생략하지 않는다.
7. mode0/mode1 기존 no-draw 양성과 mode2 visible pair의 기존 native 회귀를 유지한다. 모든 glyph 전역 skip 또는 모든 empty paints 거부를 양쪽 대조로 검출한다.

## 다음 승인 단위

먼저 공개 PDF에서 실제 no-draw source 전제를 만들 수 있는지 확인할 신규 generator/fixture/test 소유를 총괄이 확정한다. 하위 mock server fixture 통과만으로 native bridge 문제를 해결했다고 보고하지 않는다. 최초 선회귀는 mixed-mode2 positive 한 개와 nonblank/expected-draw 음성 대조를 우선한다. 공개 native RED가 동결된 뒤 witness selector의 최소 수정만 별도 승인한다. 제품 상한·원문 의미·blank admission·실자료 처리 범위는 그대로다.
