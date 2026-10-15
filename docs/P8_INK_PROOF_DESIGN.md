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
