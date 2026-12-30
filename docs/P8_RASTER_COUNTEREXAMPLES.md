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

## 2026-10-17 추가 승인과 입력 확인

사용자가 추가 Opus 설계 검토1회를 명시적으로 승인했다. 첫 실행은 사용자 중단 뒤 실행 핸들·결과 파일·writer 프로세스를 확인했으며 결과가 없어 완료 검토로 계산하지 않았다. 같은 승인 범위로 재실행한다. 공식 Claude Max 로그인과 usage credits OFF를 직접 확인했으며 재시작 전 주간 사용량은97%다. 한도 부족 시 API/추가 과금으로 전환하지 않는다.

총괄 로컬에서 기존 명세25개와 가명 PDF25개의 존재·크기 일치를 확인했고269쪽 모두 로컬 PDF reader로 열렸다. 보완 전 바이트 해시를 Git 제외 비공개 위치에 기록했으며 원본은 수정·복제·삭제하지 않았다. 이 입력 확인은 정상 추출이나 필드 대조 통과가 아니다.

최신 원격CI `39033238544`/`62be034`는 실패다. 서버2,831 PASS/1 파일 로딩 FAIL이며 미구현 diagonal-marker.ts로 인해 해당 선 테스트 내부 사례는 미실행이다. 빌드·브라우저 후속 단계 및 최종 전체CI는 통과하지 않았다.

## 추가 설계 검토 반환과 선 테스트

공식 `claude-opus-5-5` 추가 설계 검토가 정상 반환됐다. 제안은 실제 context 전후 RGBA 차분·동일 상태 재생 비교·투명 배경 support 관측·전체 shadow checkpoint를 결합한다. 기하 capsule과 measureText는 후보 범위에만 사용한다. 이는 설계/선 테스트 제안이며 P8·병합·배포 승인이나 실제25건 통과가 아니다.

브라우저 선 테스트2개 파일을 먼저 작성했다. 첫 로컬 실행은57개 모두 신규 pixel-observer 모듈이 없어서 before hook에서 실패했다. 따라서 RED 초기화 실패이며 각 거부 사례를 개별 실행한 결과가 아니다. 두 번째 PDF.js harness에는 외부 요청0 검사1개를 추가했다. 실제 브라우저는 허용된 로컬 실행으로 구동했다.

총괄은 제안의 배경 전체 fill 예산, 테두리와 사선의 같은 색 겹침, 내부/외부 wrapper descriptor 계약을 Astra에 읽기 전용으로 독립 점검하도록 배정했다. 확인된 모순을 해결한 계약과 선 테스트 없이 제품 관측기를 구현하지 않는다. 기하 후보의 기존 RED 검사는 별도 담당이 공개 코드로만 구현하며 그 결과를 픽셀 증거로 승격하지 않는다. 실제25건 원문 대조와 최종 HEAD CI·최종 Opus는 계속 미완료다.

### 총괄·Astra의 반환 설계 점검

공식 응답을 그대로 구현하기 전에 다음 모순을 확인했다. 최종 Opus 통과로 기록하지 않는다.

- 동일색 non-text 겹침을 무조건 미검증 처리하면, 명시적으로 관측한 테두리에 닿는 사선 긍정 사례도 거부된다. 글자 가림과 검증된 테두리 위 사선 겹침의 계약을 분리해야 한다.
- 기본 ROI 262,144 pixels보다 큰 페이지 전체 배경칠과 확장 probe는 시작부터 제한을 넘을 수 있다. 배경/큰 paint 타일 관측과 누적 read·peak·evidence 메모리 예산을 명시해야 한다.
- pixel wrapper descriptor 고정 확인과 그 위의 glyph wrapper 설치는 충돌한다. 정상 합성과 악의적 교체를 구별하는 명시적 합성 계약이 필요하다.
- 투명 배경 clearRect는 alpha support가 비어 있어 실제 지우기 변화와 맞지 않는다. 지우기 coverage를 별도로 관측하고 native 호출 보존을 검증해야 한다.
- probe 두 크기의 결과가 같아도 작은 hint 밖의 분리된 subpath가 기존 동일색 잉크에 가려진 경우 전체 support를 증명하지 못한다. ROI 안정성만으로 admission하지 않는다.
- canvas 밖 support를 y×W+x로 표현하면 서로 다른 좌표가 충돌한다. 외부 support 좌표와 내부 pixel index 계약을 분리해야 한다.
- finish 뒤 retained=0은 scratch 해제만을 뜻할 수 있다. 살아 있는 evidence와 grid index를 포함한 메모리 계측을 별도로 유지해야 한다.
- descriptor 일치는 prototype native 우회 호출 부재의 증거가 아니다. 고정 PDF.js 호출 경로 검증은 별도 조건이다.

PDF.js 선 테스트의 공유 harness는 총괄이 `page.evaluate(body)`로 연결했다. 제안 원문의 이름 불일치는 수정했으나 실제 모듈이 없어 아직 행동 검증은 실행되지 않았다. 추가 계약 보완과 선 테스트를 준비하며 기하 후보만 병렬 구현한다.
