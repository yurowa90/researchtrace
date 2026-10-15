# P8 문자 잉크 경계 · 독립 설계 메모

2026-10-15 Astra가 고정 PDF.js 6.3.289 공개 소스를 읽고 제안했다. 구현·브라우저 검증·Opus 승인을 뜻하지 않는다. 실제 원문은 검토자에게 제공하지 않았다.

## 해결해야 할 문제

`recordedBBoxes`는 글꼴 전체 bbox를 글리프마다 적용할 수 있고 canvas 크기로 정규화한 뒤 1/256 격자로 바깥쪽 양자화한다. 문자 배치의 em/advance 영역을 실제 잉크 경계로 바꾸어 사용하거나, 닫힌 표 칸을 실제 clip으로 가정해서는 안 된다. 실제 겹침의 증거가 불명확하면 현재 차단을 유지한다.

## 구현 전 필수 증거

1. `fontExtraProperties: true`로 변환된 내장 폰트 자료를 보존한다. 고정 worker가 생성하는 cmap Windows 3/1 format 4 및 3/10 format 12만 범위·중복·길이·maxp glyph 수와 함께 검증한다. 둘 다 존재하는 BMP 문자는 같은 유효 nonzero glyph ID여야 한다. 자료·테이블·문자·연산 수의 상한을 둔다.
2. 문서 로드 전 FontFaceSet을 기록하고 새 고유 loadedName, 정확히 하나인 loaded face, 보존된 같은 폰트 자료, 실제 문맥의 첫 font family, 각 fontChar의 cmap 포함 및 `isInFont`를 연결한다. systemFontInfo, cssFontInfo, missing/invalid/disableFontFace, Type3, vertical, remeasure 등 미지원 경로는 차단한다. `document.fonts.check()` 또는 loaded 상태만으로 통과시키지 않는다. PDF.js가 붙이는 fallback family 꼬리 자체는 오류가 아니다.
3. `operationsFilter`로 그리기 직전 연산 순서를 관찰한다. dependency 재개로 같은 filter가 다시 불릴 수 있음을 구분한다. 실제 렌더에 쓰는 같은 context의 `fillText`를 감싸 원본 호출을 그대로 보존한다. 같은 시점 fontChar·좌표·font·transform·measureText actualBoundingBox를 수집하고 기대 글리프와 일대일 대조한다. 누락·초과·잘못된 문자/문맥/순서는 차단한다.
4. 단순 fill만 지원한다. stroke, accent, pattern, maxWidth, 미지의 baseline/정렬/효과/합성 상태는 차단한다. 측정한 잉크 네 꼭짓점을 실제 문맥 변환으로 옮기고 viewport 크기로 정규화한다. canvas ceil 크기 기준의 기존 경계와 혼동하지 않는다.
5. 잉크 전체가 검증된 실제 활성 clip 안에 있어야 한다. 잘린 글리프를 교집합으로 줄여 전체 Unicode로 인정하지 않는다. 새 증거는 가림 검사에만 사용하며 기존 hazard 검사를 우회하지 않는다. 성공·실패·취소 모두 wrapper를 복구하고 미완성 결과를 반환하지 않는다.

## 독립 선 테스트의 수동 정답

- 실제 ink `[40,40,10,10]`, broad bbox `[35,35,25,25]`, 나중 채움 `[55,35,5,25]`: 완전한 증거가 있을 때만 분리 허용. 채움을 `[49,40,5,10]`으로 바꾸면 차단한다.
- 배치 bbox만 분리되거나 셀 경계만 분리된 경우에는 차단한다. 부분 clip도 차단한다.
- `x=5,y=10,left=1,right=3,ascent=4,descent=1`, CTM `[2,0,0,2,10,100]`의 device bbox는 `[18,112,8,10]`이다. viewport `100.25×200.25`, canvas `101×201`에서도 정규화 분모는 viewport다.
- 글리프 2개에 호출 1개/3개, 역순·다른 문자/좌표/문맥, 폰트 미로드·중복 family·cmap 미포함·fallback, 지원 밖 렌더링을 각각 거부한다.
- 계측 유무의 합성 렌더와 원본 호출 수가 같아야 한다. 예외·취소 후 복구, 정확한 상한과 1개 초과를 검사한다.

mock 측정값 단위 테스트와 고정 PDF.js·공개 합성 내장 폰트의 실제 브라우저 검증을 구분한다. 총괄의 RED 확인·커밋 전에 구현하지 않으며, 공식 Opus 최종 검토와 최종 HEAD CI 전에 병합하지 않는다. 배포하지 않는다.

## 변환 폰트 선 테스트의 수동 정답

- format 4: U+0041, rangeOffset 0, delta -64 → gid 1. glyph 배열 값 7에 delta 2 → gid 9. 배열 값 0은 delta가 있어도 0으로 남아 거부한다. modulo 결과 0도 거부한다.
- format 12: U+10000..U+10002, start gid 4, numGlyphs 7 → gid 4·5·6. 역순/겹친 그룹, 코드포인트·glyph 범위 초과와 잘린 배열을 거부한다.
- format 4/12의 같은 BMP 문자 매핑이 다르면 거부한다. gid 0 또는 maxp 범위 밖, 중복 encoding/cmap/maxp, 미등록 컨테이너, 잘린 directory와 잘못된 offset/length를 거부한다.
- 새 face는 문서 로드 전 목록에 없어야 하고 측정과 종료 때 같은 객체여야 한다. 폰트 자료·폰트 객체·face의 캐시 수명은 같은 문서에 한정한다. 이름만 같은 교체 객체를 인정하지 않는다.

이는 고정 로더가 같은 보존 바이트로 FontFace를 생성한다는 소스 연결을 신뢰하는 계약이다. FontFace 내부 바이트를 브라우저 API로 직접 읽어 비교한 증명이라고 표현하지 않는다. 실제 브라우저에서 전체 연결을 별도로 검증한다.

## 첫 증거 모듈 체크포인트

`3770c03`은 보존된 sfnt의 cmap/maxp 구조와 glyph 포함 관계를 검증하는 모듈만 구현했다. 수동 fixture 17개와 P8 159개가 통과했다. 잘못된 구조는 생성 단계에서, 정상 구조의 미포함 glyph는 조회 단계에서 실패하도록 테스트를 분리했다. 실제 FontFace의 출처·수명·동일 문맥 측정·clip·호출 대응은 아직 구현하지 않았다. 따라서 이 모듈을 근거로 가림 차단을 해제하지 않는다.

## 후속 관측 API 선 테스트 계약

Astra의 공개 소스 독립 검토에 따른 구현 전 계약이다. 실제 canvas/context에 observer를 설치하고 operationsFilter로 현재 order를 기록한다. fillText wrapper는 같은 this·인수로 원본을 정확히 한 번 호출한다. 렌더 promise 성공 후에만 기존 collectTextLayouts의 동일 글리프 반복문에서 기대값 callback을 만들고 관측값과 대조한다. 기대값 생성용 별도 advance 계산기를 만들지 않는다. 모든 종료에서 원래 property descriptor를 finally로 복구한다.

기대 DTO는 operatorOrder/glyphOrdinal/fontRef/fontChar/unicode/fontSize/device baseline이며 숫자 kerning은 ordinal에 포함하지 않는다. 공백도 callback을 낸 뒤 텍스트 선택에서만 제외한다. 관측 DTO는 order/ordinal/fontChar, fillText x/y, 당시 CTM/font, actualBoundingBox의 left/right/ascent/descent다. FontFace 객체·상태는 observer 내부에서 검증하며 caller의 verified=true를 증거로 받지 않는다. 최종 GlyphInk는 글리프별 정규화 bbox다. 글리프 사이 빈 공간까지 연산 단위 합집합으로 가림 판정하지 않는다.

기존 계산의 advance 증가 전 start=state.x+hscale*progress, baselineY=state.y+rise, M=viewport×CTM×textMatrix를 사용한다. 실제 관측 기준점은 observed CTM을 fillText x/y에 적용한다. PDF.js의 font-size clamp는 scale과 호출 x에서 상쇄되므로 기대 기준점에 재적용하지 않는다. 실제 ctx.font의 크기는 clamp(fontSize,16,100)과 검증한다.

독립 수동 숫자: viewport100.25×200.25, V=[1,0,0,-1,0,200.25], C=[2,0,0,3,10,20], T=[1,0,0,1,4,5]이면 M=[2,0,0,-3,18,165.25]다. state.x=7,y=11,rise=2,fontSize=10,fontMatrix[0]=.001,hscale=.5,charSpacing=1,wordSpacing=3이며 A폭500/kerning100/space폭250/B폭600의 기준점은 [32,126.25]/[37,126.25]/[43.5,126.25], 다음 showText 첫점은 [50.5,126.25]다. 실제 16px CTM=[.625,0,0,1.875,32,126.25], 호출 x=0/8/18.4이며 B 측정 left2/right6/ascent8/descent2의 device ink는 [42.25,111.25,5,18.75]다. canvas101×201이어도 분모는 viewport다. 상한 fontSize200은 browser100/scale2이며 첫점[10,180.25], 다음glyph x110, fillText x50을 별도로 검증한다.

누락/초과/역순/다른문자·위치·문맥, callback전 호출, non-showText, FontFace 교체/중복/미로드, cmap 미포함, fallback, maxWidth/효과/패턴/비유한 측정, 지원 밖 스타일은 거부한다. 같은 dependency order 재진입과 실제 showText 재실행을 구분한다. 별도 임시 canvas로 렌더링한 호출은 원래 context의 측정으로 대체하지 않는다. 원본 예외/측정 예외/렌더거절/취소에서 복구 및 부분 증거 미반환, 관측·기대·문자·폰트·바이트 상한과 한 개 초과를 검증한다. 잉크는 clip 전이며 실제 clip 전체 포함 판정을 별도로 유지한다.

## 2026-10-16 미포함 공백의 무호출 계약 · callback 구현/observer 미구현

실문서 선 진단과 고정 renderer 공개 소스 재검토에 따라, 위의 공백 전체에 `isInFont=true`와 실제 호출을 요구하는 관측 계약을 수정해야 한다. PDF.js는 `contentVisible && (glyph.isInFont || font.missingFile)`일 때만 그리며, 호출 여부와 무관하게 advance를 적용한다. `isSpace`는 wordSpacing 선택에만 사용한다. 기존5인자 경로는 그대로 유지하고 선택 callback의 미연결 계약만 후속 RED로 갱신한다.

공통 DTO의 원본 `glyphOrdinal`을 유지하고 `kind: "fill"`에는 `callOrdinal: number`와 단일 scalar fontChar, `kind: "no-draw-whitespace"`에는 `callOrdinal: null`, `reason: "pdfjs-isInFont-false"`를 둔다. 그리기 ordinal은 각 showText의 fill에만 증가한다. no-draw는 검증된 whitespace Unicode와 정확한 `isInFont=false`에만 허용하고, 정상 embedded font·단순 fill·alpha1·accent 없음·상한 검사는 유지한다. 비공백 미포함, missingFile, 숨김·optional content/group/mask는 계속 거부한다. no-draw의 raw fontChar는 빈 문자열 또는 단일 scalar만 지원하며 cmap 부재나 잉크 경계를 주장하지 않는다.

observer는 원본 snapshot의 모든 비숫자 glyph와 이벤트를 열거 대조하되 advance를 재계산하지 않는다. 전체 원본 glyph 수는 fill+no-draw 이벤트 수, 실제 fillText 수는 fill 수여야 한다. caller가 제출한 no-draw/verified 표시만으로 호출 누락을 승인하지 않는다. no-draw에도 원본 ordinal·기준점·문자 상한을 적용하며 실패 시 전체 잠정 이벤트를 폐기한다.

독립 수동 선 테스트: viewport100×100, V=[1,0,0,-1,0,100], 시작점(10,20), size10, fontMatrix[0]=.001, hscale1, charSpacing1, wordSpacing3. A폭500/kerning100/미포함 공백폭250/B폭600의 기준점은 [10,80]/[15,80]/[21.5,80], 다음 showText는 [28.5,80]이다. 원본 ordinal은0/1/2, 호출 ordinal은0/null/1이다. 공백의 isSpace=false이면 B는[18.5,80], 다음은[25.5,80]이다. 포함 공백은 실제 호출3개를 요구하고 미포함 공백의 초과 호출은 거부한다. 선행·후행·연속·공백만 있는 연산, 위조된 원본/event 대응, 비공백·missingFile·모드/alpha 우회, 상한50000/50001, 뒤쪽 실패와5인자 회귀를 RED로 고정한 뒤 구현한다.

첫 observer는 내부 생성 새 canvas의 초기 clip만 지원하는 foundation으로 시작할 수 있다. 실제 ctx.clip/form/group/annotation은 거부한다. 후속 직사각형 clip은 기존 구조 반복문에서 declaration/consumePath 시점·원래 좌표·save/restore를 보존하고 실제 ctx.clip order/CTM/Path2D 연결과 전체 ink 포함을 대조해야 한다. 표 셀을 clip으로 간주하거나 bbox를 잘라 허용하지 않는다. 이 제한은 P8 전체 목표를 축소하지 않는다.

실제 fillText의 같은 this/인수/반환값·정확한1회 호출을 보존하고 예외·취소·실패에도 descriptor를 복구한다. 문서 로드 전 FontFaceSet, 같은 embedded data/loadedName/새 loaded face/첫 CSS family/cmap/실제 context 측정의 연결은 observer 내부에서 확인한다. actualBoundingBox와 실제 CTM을 사용하고 viewport를 분모로 삼는다. 원본 호출·순서·폰트·source/event·초기 clip·효과 상태·취소/복구·상한을 spy 선 테스트와 공개 합성 폰트 실제 브라우저에서 각각 검증해야 한다. 이 설계는 구현·공식 Opus 승인 또는 실제 잉크 검증 완료가 아니다.

callback 체크포인트: `52dca47`의 기존/신규107개에서71 PASS/36 RED를 확인하고 `5241d9c`에서 fill/no-draw union과 두 ordinal을 구현했다. 총괄 P8 471/471·전체 서버2,062/2,062 통과, Sol lint/format/typecheck 통과, Astra 후속 정적 검토에서 추가 차단 없음이다. 실제 observer는 연결하지 않았다. 총괄 비공개 재진단에서25개/269쪽 중167쪽의 callback이 성공했고102쪽은 strict 단순 fill 모드에서 거부됐다. 기존5인자 경로는269쪽 모두 통과한다. 성공한 잠정 이벤트352,112개 중 공백83,409개를 포함하지만 실제 호출·잉크·clip의 증명이 아니다. 제품 오류 문구·실패 시 전체 폐기·기존 차단 정책은 유지한다.

## 2026-10-15 기대 글리프·대각선 체크포인트

`1726aa7`의 기대 글리프 선 테스트35개는 총괄 직접 확인에서5 PASS/30 RED였다. `fa59f79`는 기존 advance 반복문에 선택적 여섯 번째 callback을 추가한다. `ExpectedGlyph`의 baseline은 증가 전 device 좌표이고 fontChar와 원문 Unicode를 구분한다. 공백도 전달하며 숫자 kerning은 ordinal에서 제외한다. callback 경로만 단순 fill·불투명도·폰트 포함·단일 scalar를 요구하고 기존5인자 경로는 유지한다. 새35개와 기존16개가 모두 통과했다. 이벤트는 잠정적이므로 전체 호출이 실패하면 모두 폐기한다. 성공도 실제 FontFace·렌더 호출·잉크·clip 검증을 뜻하지 않는다. 브라우저 소비자는 아직 연결하지 않았다.

별도 Astra 선 설계에 따라 `5b46057`의 대각선22개에서11 PASS/11 RED를 확인했다. `d891375`는 visible stroke의 원본 선분 양 좌표가 모두 달라지면 경로당 `diagonal_stroke` PAGE hazard를 남긴다. 닫힘 선분·혼합 경로·partial clip·미소한 비축 선분을 포함하고 투명 stroke와 정상 empty sentinel은 유지한다. 새22개와 기존 geometry16개가 통과했다. 굵은 축정렬 선·퇴화 stroke·미소비 rule의 영향은 여전히 미해결이다. 전체 시각 연산 무해성이나 배경 예외를 승인하는 변경은 아니다.

Astra 후속 정적 검토에서 기존 hazard 배열의 상한 도달 후 PAGE 위험 표시가 사라지는 결함을 찾았다. `b6c63de`·`a2c3cf7`의 상한 회귀25개 중2개 RED를 총괄이 재현했고 `ca9f133`에서 만석의 마지막 항목을 복사된 PAGE `output_limit`으로 치환했다. 정확한 상한·상한 직전·초과 후 정리·반환 bbox 변경 격리를 검증했다. 재검토에서 해당 결함 해결·추가 차단 없음으로 판정했으며 공식 Opus 검토를 대체하지 않는다. 총괄 직접 P8 회귀348/348·전체 서버1,939/1,939·typecheck를 통과했다. 이전 제품의 전체 릴리스 로그는 서버1,936·브라우저123 통과와 세 빌드·산출물 검사 완료를 보여 주지만 프로세스 핸들이 종료돼 exit 코드는 다시 회수하지 못했다. 상한 보완 후 전체 릴리스는 별도 실행 중이며 이전 결과를 최종 제품의 전체 검사로 대체하지 않는다.

2026-10-16 최종 확인: 상한 보완 후 제품 `ca9f133`을 포함한 `3bd11df`에서 `fnm exec --using=.node-version pnpm check:release`가 exit0으로 종료했다. 서버1,939/1,939·브라우저123/123, lint/format/typecheck, 레거시·Google학교·D1학교 빌드와 학교 산출물 검사가 통과했다. 브라우저는 제한 샌드박스 밖의 허용된 로컬 환경에서 실행했다. 위 실행 중 기록을 대체하며 실제 문서 추출·공식 Opus·원격 최종 CI의 증명은 아니다.

## 배경 채움 예외는 아직 구현하지 않음

Astra의 추가 정적 검토에서 paints는 bbox/order만 보존하고 당시 대각 stroke는 rules에서 제외되며 별도 위험 증거도 남지 않음을 확인했다. 위 보완은 그 누락을 차단하지만, 실제 glyph ink와 문자 전수 대응만으로 빈 영역의 전체 시각 연산이 무해하다고 증명할 수는 없다. 현재 blank영역 paint 거부는 유지한다.

향후에는 stroke를 포함한 모든 시각 연산을 수집하거나 미수집 범위를 거부해야 한다. 예외 후보는 같은 성공 렌더의 연산에서 증명한 단일 직사각형 불투명 단색흰fill/source-over/효과·마스크없음으로 제한하고, 원래 전체bbox가 실제clip과하나의닫힌빈셀안에 포함되어야 한다. 셀로clip하거나paint를삭제하지 않는다. 테두리를 덮으면 이후에 실제 테두리stroke가 있다는 별도증거가 필요하다. 이전·이후모든glyphink/이미지/도형/미지원stroke/hazard와의 교차·누락은 거부하며 fill끼리 서로승인하는 순환증거를 금지한다.

이전글자→흰fill, 이전대각선→흰fill, 미복구glyph→흰fill, partialclip, 셀밖fill, 테두리whiteout, 이미지/마스크, observer중복/누락을 반드시 음성으로 고정한다. 이 계약과 RED 없이 배경 예외를 만들지 않는다.
