# P8 래스터 경계 반례와 다음 검토 범위

## 직접 재현한 사실

2026-10-17 총괄이 샌드박스 밖 로컬 Chromium에서 다음을 실행했다.

`fnm exec --using=.node-version node --test --test-concurrency=1 tests/browser/ink-region-raster.test.mjs tests/browser/glyph-raster-model.test.mjs`

- 공개 선 래스터 160조건에서 기하 capsule 경계 밖 nonzero-alpha 픽셀44개(default22/frequent22). 테스트 FAIL은 모델 전제의 반례다.
- 공개 가상 PDF에서 추출한32 glyph, 모드별1,152조건에 대해 measureText 변환 경계 밖 픽셀7,511개씩. CSS크기는16/24/32다. 외부 요청0. 다만 loaded FontFace의 이름 확인은 정확한 bytes/cmap 바인딩 증거보다 약하므로 이 결과를 기존 observer 전체 경로의 직접 검증으로 과장하지 않는다.
- 검사 산출물 경로를 저장소 루트 기준으로 고정하고 폴더를 생성한다. 최소 표본 수를 assert하고 첫 위반의 glyph codepoint/font/bounds/span을 기록한다. 모든 입력은 공개 가상 자료다.

## 검토받을 대안

1. 실제 동일 context native paint 직전/직후 전체 RGBA를 비교한다. alpha1도 유지하며 기존 호출 this·인자·반환·예외·호출 횟수는 보존한다. 이 증거는 실제 변경 픽셀의 증거이지 glyph 전체 support가 아니다.
2. glyph support는 native probe와 실제 호출 관측을 분리한다. 폰트 bytes/cmap/face, transform, baseline 및 그리기 상태를 연결하고, clip·canvas 경계 손실과 기존 잉크 중첩을 검증한다. 별도 context probe만으로 실제 context와 동치라고 간주하지 않는다.
3. 같은색 중첩·clip 손실·Tj/group와 개별 glyph 귀속을 구분한다. 확인 불가능한 경우 여전히 거부한다. group 성공을 per-glyph 성공으로 승격하지 않는다.
4. readback bytes·호출수·비교pixels·peak memory·시간을 명시적으로 제한한다. 8Mpx/100kpaint를 무제한 전체 차분하면 이론상6.4TB 읽기량이므로 제품 경로로 바로 넣지 않는다.
5. 독립 선 테스트에는 alpha1외곽, 부분/전체clip, canvasedge, 중첩, 원본결과 불변, 수명주기/취소/초과예산/실패시증거미발급을 포함한다.

현재 graphics 설계는 후속검토2회 이후 새 반례가 나온 상태다. 이 새 계약은 추가 독립 검토와 선 테스트를 받은 후 구현한다. 기존25건 전체 정상 추출·최종 Opus·최종 HEAD CI·PR병합은 미완료이며 배포하지 않는다.
