# P8 실제 문자 호출 관측기 · 선 테스트 계약

2026-10-16 Astra 독립 공개 코드 검토를 반영한 구현 전 계약이다. 실제 원문은 제공하지 않았다. 최종 공식 Opus·CI와 전체 P8 검증 전 병합하지 않고 배포하지 않는다.

## 목표와 완료 경계

기존 단일 advance 계산의 기대 글리프, 원본 snapshot의 glyph 전수, 실제 같은 canvas context의 fillText 호출을 대조한다. 같은 문서의 내장 폰트 자료·새 loaded FontFace·cmap과 actualBoundingBox 측정을 연결한다. 첫 구현은 단순 fill·초기 canvas clip만 지원한다. 이는 기반 단계이며 실제 직사각형 clip·stroke·전체 시각 연산·배경 채움과 전체25문서 지원은 후속이다. 기존 가림/차단을 해제하지 않는다.

## API

`lib/trace/record-extract/glyph-ink-observer.ts`에 `createGlyphInkDocument(ownerDocument)`를 둔다. `getDocument`보다 먼저 호출해 FontFaceSet을 기록한다.

```ts
type GlyphInk = {
  operatorOrder: number;
  glyphOrdinal: number;
  callOrdinal: number;
  fontRef: string;
  unicode: string;
  fontChar: string;
  bbox: [number, number, number, number] | null;
};

// Operators/Viewport/PaintProof는 기존 collector와 같은 구조다.
type GlyphInkDocument = {
  observePage(input: {
    operators: Operators;
    viewport: Viewport;
    OPS: Readonly<Record<string, number>>;
    resolveFont(reference: string): unknown;
    signal: AbortSignal;
    render(input: {
      canvas: HTMLCanvasElement;
      context: CanvasRenderingContext2D;
      operationsFilter(index: number): boolean;
    }): { promise: Promise<unknown>; cancel(): void };
    getTextPaints(): readonly PaintProof[];
  }): Promise<{ layoutItems: TextLayoutItem[]; glyphs: GlyphInk[] }>;
  dispose(): void;
};
```

고정 어댑터의 `render/resolveFont/getTextPaints`가 신뢰 경계다. 임의 caller의 렌더 진위를 증명한다고 주장하지 않는다. caller의 collectExpected/verified 값은 받지 않는다. 렌더 성공 뒤 getTextPaints를 정확히1회 호출하고 고정 collectTextLayouts를 내부 호출한다. 관측기가 새 canvas/context를 직접 만들며 canvas.getContext의 반환 객체가 실제 wrapper 설치 대상과 동일해야 한다. 순차 페이지만 허용하고 문서 dispose는 재진입 가능하다.

## 전수 대조와 복구

- source showText의 모든 비숫자 glyph를 fontRef와 함께 열거하고, 내부 collector 이벤트와 order/glyphOrdinal/fontRef/unicode/kind/fontChar를 대조한다. no-draw 원본의 fontChar/isInFont는 내부 결합표에서 확인한다. advance 계산기를 복제하지 않는다.
- source glyph 수=fill+no-draw, 실제 fillText 수=fill이어야 한다. 실제 호출은 fill의 callOrdinal과 대조하고 결과에 원래 glyphOrdinal을 보존한다. no-draw에 잉크·cmap 부재를 주장하거나 결과 GlyphInk를 만들지 않는다.
- operationsFilter는0부터 모든 새 index를 차례로 관찰하고 true를 반환한다. 같은 dependency 재진입만 허용한다. showText 재실행·누락·역행·비범위 index·filter 전/다른 연산의 fillText는 거부한다.
- fillText는 실제 객체만 감싸며 같은 this·인수 개수/값·반환값으로 원본을 정확히1회 호출한다. 계측/measureText 오류는 latch한 후에도 원본을 호출하고 이후 filter/종료에서 전체 거부한다. 원본 자체 예외는 wrapper에서 동일 객체를 전파하고 바깥 API는 내용 없는 `PDF_GLYPH_INK_NOT_VERIFIED`로 정제한다.
- 실제 clip/strokeText 호출도 거부 사실을 기록하면서 원본 호출을 보존한다. source clip/form/group/annotation/text-clip도 초기 범위에서 거부한다. 다른 context·임시 canvas 호출로 누락을 보충하지 않는다.
- 성공·렌더 거절·factory 예외·callback 오류·abort·dispose 모두 렌더 정리 후 finally에서 원 own descriptor 전체를 복구한다. 원래 inherited 메서드면 own property를 삭제한다. 모든 wrapper 복구가 canvas 크기 초기화보다 먼저다. abort를 factory 전/직후/promise 종료 후 확인한다. 실패 시 부분 결과가 없다.

## 폰트·실제 상태

문서별 같은 fontRef는 같은 font 객체·loadedName·data 참조/바이트·cmap과 연결한다. source no-draw만 있어도 정상 폰트를 검사한다. 로드 전 없던 고유 family의 loaded face가 정확히1개이며 측정 시점과 종료 시 같은 객체여야 한다. 첫 CSS family·clamp(fontSize,16,100)와 실제 ctx.font를 대조한다. fallback 꼬리는 허용하되 첫 family fallback은 거부한다. FontFace 내부 바이트를 읽어 비교한 증명이 아니라 고정 PDF.js 로더의 자료 연결을 신뢰한다.

systemFontInfo/cssFontInfo·missing/invalid/disableFontFace·Type3/vertical/remeasure·bold/black/italic은 초기 미지원이다. context는 alphabetic·left·ltr, alpha1/source-over, filter/그림자 없음, 불투명 단색 fill, 기본 spacing/stretch/variant, 3인자 fillText만 지원한다. 실제 CTM은 유한한 양의 축정렬로 제한한다. 상태를 호출 중 고쳐 통과시키지 않는다.

문서별 최대64폰트·총32MiB·개별4MiB, FontFaceSet 열거2048개, viewport 각축8192·면적16,777,216, source연산200,000·rawglyph/문자/기대/관측50,000을 상한으로 둔다. 원본 kerning도 rawglyph 상한에 포함한다. 기준점 오차는 device pixel 절대1e-6으로 제한하며 clip 포함 판정은 확대하지 않는다.

## 수작업 선 테스트

- x5/y10, left1/right3/ascent4/descent1, CTM[2,0,0,2,10,100] → device[18,112,8,10]. 분모는 viewport100.25×200.25이며 canvas101×201이 아니다. signed bearing을 개별 부호만으로 거부하지 않는다.
- A/kerning100/no-draw공백/B의 기준점10,80/15,80/21.5,80과 다음28.5,80; isSpace=false이면 B18.5와 다음25.5. fill/no-draw 순번·전체 source수·호출수 동시 검증.
- fill 공백의 네 metrics가0이면 호출/폰트 대응은 유지하되 bbox=null. no-draw는 GlyphInk가 없고 비공백 빈/비유한/음수 합산 범위는 거부한다.
- 부족/초과/역순/다른 문자/폰트/좌표/context, filter 전 호출, dependency 재개와 showText 반복, source/event 위조를 각각 거부한다.
- 원본 spy의 this/인수/반환/1회호출, maxWidth 거부, 측정 예외와 원본 예외, 렌더/factory 예외·각 취소 시점·descriptor 설치/복구·동시 페이지/dispose를 검증한다.
- preexisting/duplicate/loading/교체/삭제face·font객체/data교체/변경·cmap미포함·첫family불일치·각미지원flag와효과·source/실제clip·모든상한 정확값/1초과를 검증한다.

mock 성공은 실제 브라우저 성공이 아니다. 공개 합성 내장 폰트로 원본 호출수·같은context·계측 전후 픽셀 동일성·FontFace 출처·clamp·취소 복구를 별도 확인한다. 실제 학생 원문은 총괄 로컬 대조에만 사용한다.

## stroke 후속의 판단 수정

초기 독립 검토의 '별도 glyph 윤곽 파서가 필수' 판단은 공개 표준 재검토 뒤 철회했다. 같은 context의 실제 문자 측정과 stroke 상태를 연결한 보수적 기하 외접범위 경로를 후속으로 검증할 수 있다. 같은 text preparation의 shapes·텍스트 경계 및 stroke tracing을 근거로 한 포함 추론이며 정확한 잉크 픽셀·최소 경계나 raster antialiasing 보증이라고 부르지 않는다. [WHATWG 문자 정의](https://html.spec.whatwg.org/multipage/canvas.html#drawing-text-to-the-bitmap), [line styles](https://html.spec.whatwg.org/multipage/canvas.html#line-styles).

후속 후보는 실제 lineWidth/2에 square cap의√2, miter의max(1,miterLimit) 중 큰 계수를 곱해 기본 측정 범위를 확장한 뒤 실제 CTM으로 옮긴다. 양수 선폭·빈 dash·동일 font/상태/CTM·source/실제 alpha·mode2 fill→stroke 전수 대응·전체 clip 포함·충분한 공개 합성 브라우저 검증이 선행돼야 한다. mode 조건만 완화하거나 선폭만 일률적으로 반영하지 않는다.
