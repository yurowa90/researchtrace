# TEST ONLY: 독립 좌표 파서 선 테스트

실제 PDF·학생 자료를 사용하지 않은 수동 합성 코퍼스다. 이름·본문·기관·수치는 모두 가상이며 주민등록번호 형태의 문자열을 만들지 않는다. 서식 머리행의 근거는 저장소 `docs/PDF_EXTRACTION.md` §3.3·3.7·3.8이다. 실제 나이스 출력물의 좌표·폰트·줄바꿈을 확인한 자료가 아니다.

- `corpus.mjs`: 공개 서식의 머리행 문구와 개별 셀 위치를 손으로 배치한 두 교육과정의 3쪽 자료. 각 영역 제목은 한 TextItem, 표는 셀별 TextItem이다. 좌표는 상단 왼쪽 기준 0~1이며 쪽 크기 메타데이터는 1000×1400이다.
- `golden.mjs`: 파서·좌표 생성기를 import하지 않는 수동 정답. 출결 합계는 사유별 숫자를 직접 합산했다. parser 결과를 golden으로 복제하지 않는다.
- 파서 계약: `parseRecord(pages, context)`는 동기 순수 함수다. 반환값은 `{data, issues, identity, lossCodes}`이며 `issues`는 `{code,severity,path,sources}`를 갖는다. 행의 `sourceRef`는 페이지별 출처 배열이다.
- source bbox는 `[x,y,width,height]`의 정규화 좌표다. 여러 쪽 서술은 각 쪽 출처를 보존한다. page는 1부터 센다.
- 불명확한 표·행은 추측 없이 경고 또는 차단하고 정상 행으로 만들지 않는다. 다학생·깨진 글자·이미지 전용·식별 불일치는 전체 반영을 막는다.
- 코드 분할·그리기 순서·NFD는 같은 수치와 귀속을 유지해야 한다. 본문 비교는 원문 문자열 보존과 별도로 NFC로 비교한다.

2026-10-05 `60ab5ba`에서 독립 파서 검사 44건과 이 코퍼스·golden·합성 PDF를 구현 전에 고정했다. 당시 `parse.ts` 부재에 따른 import 실패는 행동상 RED가 아니다. 이후 `30d4f4d`의 순수 파서·엄격한 진단 구현에서 고정 검사 52/52와 합성 PDF의 PDF.js → 파서 → golden 비교 1/1을 통과했다. 두 교육과정의 성적·출결·활동 7건 및 금지 정보 카나리 비포함을 확인했다. 합성 자료 통과는 실제 PDF 정확도·전체 브라우저 통합·실자료 검수를 대체하지 않는다.

후속 회귀는 원문 귀속·식별 정보·비동기 취소·쪽 전환의 렌더 경합을 검증한다. `1c589f7`에서 마지막 렌더 경합 수정 후 대상 브라우저 검사와 최종 전체 릴리스 검사를 통과했다. 합성 PDF의 관리자 검수·저장, 교사 그래프·활동, 복원·철회와 데스크톱/모바일 한글 렌더링을 확인했다. 상세 커밋·RED/GREEN·전체 검사 이력은 [개발 인계](../../../docs/DEVELOPMENT_HANDOFF.md)를 따른다. 실제 학생 자료 검수는 별도다.

초기 추출 대상은 1MB 미만 글자층 PDF의 등록된 지원 서식이었다. [G33 로컬 후보](../../../docs/G33_G36_LOCAL.md)는 크기 조건을 16MiB 이하로 조정했다. 이 합성 자료는 모든 실제 출력 변형을 대표하지 않는다. 스캔 OCR과 오류 행 제외 후 부분 반영 확장은 포함하지 않는다.

## 합성 PDF와 한글 확인

| 파일 | 교육과정 | 쪽 수 | 고정 당시 크기 |
|---|---|---|---|
| `pdf/synthetic-2015.pdf` | 2015 | 3 | 91,247바이트 |
| `pdf/synthetic-2022.pdf` | 2022 | 3 | 93,856바이트 |

2026-10-06 `0a26db1`에서 본문 TEST ONLY 표식만 제거해 다시 생성했다. 현재 크기는 2015 91,153바이트, 2022 93,764바이트이며 각 3쪽이다. PDF.js → 파서 → golden 검사와 두 PDF의 6쪽 한글 렌더링을 확인했다. 파일명·이 문서·코퍼스의 TEST ONLY 표시는 유지하며 실제 자료를 사용하지 않았다. 현재 이미지가 포함된 PDF는 위치를 검증하기 전까지 자동 추출을 차단한다.

생성 당시 이 맥의 `/System/Library/Fonts/AppleSDGothicNeo.ttc` 존재를 확인한 뒤 PDF에 한글 글꼴을 임베드하고 두 자료를 시각 검증했다. 실제 학생 자료나 나이스 출력본을 사용한 결과가 아니다. 합성 PDF의 한글 표시 확인과 좌표 파서의 정답 일치는 각각 별도 검사다.

재생성 도구는 `scripts/generate-synthetic-record-pdfs.mjs`다. 기본 글꼴 경로는 위 macOS 경로이며, 다른 운영체제에서 그 글꼴이 있다고 가정하지 않는다. 사용 가능한 한글 글꼴의 경로를 `TRACE_SYNTHETIC_FONT`에 지정해 실행한다.

```sh
TRACE_SYNTHETIC_FONT='/path/to/available-korean-font.ttf' fnm exec --using=.node-version node scripts/generate-synthetic-record-pdfs.mjs
```

글꼴과 렌더러 환경에 따라 PDF 바이트 크기는 달라질 수 있다. 재생성 뒤 한글 누락·줄바꿈·쪽 배치와 정답 귀속을 다시 확인한다. 도구는 현재 PDF 두 파일을 다시 쓰므로 의도한 fixture 갱신일 때만 실행한다. 미리보기는 Git 제외 경로에 기록하며 실제 자료를 입력하지 않는다.

## 출결 불일치 실 PDF 회귀

`pdf/synthetic-2022-inconsistent-attendance.pdf`는 기존 가상 2022 PDF의 출결 필수 14칸을 다음 줄에 복제하고 수업일수만 0으로 바꾼 3쪽 가상 문서다. 첫 유효 출결 행은 남고 둘째 행은 `INCONSISTENT_TOTAL · attendance/1`로 차단돼야 한다. 글자층만 조작하지 않으므로 PDF 문자/그리기 일치 검사도 적용한다. 기존 가상 출결 특기사항 카나리는 원본 행에만 둔다.

`rebuild-inconsistent-attendance.py`로 재생성한다(pypdf 필요). 생성기는 기준 PDF SHA-256을 확인하고 입력 경로나 실제 자료를 받지 않는다.

## P8 native 가상 PDF

`pdf/synthetic-native-2022.pdf`는 `ruled-corpus.mjs`의 손으로 만든 가상 표선·본문만 PDF로 그린 3쪽 fixture다. 실제 학생부에서 가져오지 않았다. 표선을 글자보다 먼저 그리며 본문·신원·카나리는 모두 기존 가상 코퍼스를 따른다. 기존 canonical PDF 두 개는 변경하지 않는다.

생성기는 `scripts/generate-synthetic-native-pdf.mjs`이며 로컬 Python의 reportlab과 모든 글자를 지원하는 TrueType 한글 폰트가 필요하다. 이 맥에서는 NanumGothicCoding-Regular.ttf를 확인했다. `TRACE_SYNTHETIC_PYTHON`과 `TRACE_SYNTHETIC_FONT`로 사용 가능한 실행 파일과 폰트를 지정한다. 패키지를 자동 설치하지 않으며 없는 글리프는 생성을 거부한다. 재생성 후 실제 브라우저의 native PDF 읽기 검사를 다시 실행한다.

`pdf/synthetic-native-empty-liberal-2022.pdf`는 같은 공개 코퍼스의 교양 body 내용을 비우고 실제 닫힌6칸과 빈 합계4칸을 유지하는 별도3쪽 가상 PDF다. 생성기는 두 native fixture를 생성하며 canonical 자료는 변경하지 않는다. 숫자0이나 P과목을 합성하지 않고 실제 브라우저에서 과목3건·기존 성적/출결 및 확인 전 저장 차단·취소를 검사한다. 원문 실제 빈 표가 배경/글자 가림 검사까지 통과한다는 의미는 아니다.

## 공개 다쪽 source 용량 문서

`source-capacity-corpus.mjs`는 실제 자료 없이 작성한 10쪽·14,163자 원문 선언이다. 성적14행, 출결2행, 창체3·과목활동14·개인세특1·행동1을 포함한다. `pdf/synthetic-source-capacity.pdf`는 이 선언만 렌더링한다. 전체 필드 기대값은 parser 실행 전에 고정한 원문이며 출력에서 역산하지 않는다.

`node scripts/generate-source-capacity-fixture.mjs --source-only`는 고정된 쪽별 글자·행 수와 구조를 확인한다. PDF 생성에는 기존 `TRACE_SYNTHETIC_PYTHON`·`TRACE_SYNTHETIC_FONT`가 필요하고 목적 파일이 이미 있으면 덮어쓰지 않는다. 숨은 글자·font padding·가짜 query·한도 변경은 사용하지 않는다. 실행 결과와 무관하게 최초 목표를 유지하며 3쪽 GREEN 회귀와 다쪽 용량 검사를 구분한다.

## 실제 문자 관측 · 크기 clamp 합성 PDF

`pdf/synthetic-glyph-clamp.pdf`는 기존 공개 `synthetic-native-2022.pdf`의 내장 폰트 자원만 재사용하고 본문을 가상 `ABC` 두 줄로 교체한 1쪽 PDF다. 원본 학생 자료나 로컬 학생 파일을 사용하지 않는다. fontSize 10/200을 요청해 pinned PDF.js의 실제 canvas fontSize 16/100 및 문자 호출·픽셀 보존을 검증한다. 성적·출결 파서 fixture가 아니다.

재생성은 `TRACE_SYNTHETIC_PYTHON=<기존 pypdf 사용 가능한 Python> fnm exec --using=.node-version node scripts/generate-synthetic-glyph-pdf.mjs`로 한다. 패키지는 자동 설치하지 않는다. 실브라우저 검사는 `fnm exec --using=.node-version node --test --test-concurrency=1 tests/browser/glyph-ink.test.mjs`이며 실제 학교 UI/Google·실자료 검증과 구분한다.

`pdf/synthetic-glyph-stroke.pdf`는 같은 공개 합성 폰트에 가상 ABC 세 줄만 넣은1쪽 자료다. source mode1/font10, mode2/font32, mode2/font200과 양수 선폭을 사용한다. 동일 생성기가 만들며 실제 학생부를 읽지 않는다. 관측 전후 같은 문자9개·paint15회의 종류/순서/인수·픽셀 보존을 실제 Chromium에서 검사하기 위한 fixture다. 기존 세 PDF의3/3 통과와 신규 stroke 사례의 거부를 구현 전 RED로 확인했다. 이것은 stroke 구현 성공이나 실제 원문 검증 완료가 아니다.

`pdf/synthetic-glyph-clip.pdf`는 같은 공개 가상 폰트와 ABC 세 줄에 nonzero/evenodd 중첩 직사각형 clip 및 q/Q 복원을 더한1쪽 자료다. source font32/32/10, mode0/2/1을 사용하며9glyph/12paint를 검사한다. 같은 생성기가 만들고 실제 학생 자료를 사용하지 않는다. 브라우저 baseline은 별도 PDF 문서로 읽어 서로 다른 intent/cache의 Path2D를 같은 객체로 오인하지 않는다. 구현 전 기존4개 PASS·신규clip1개 RED를 확인했으며 clip 지원 완료가 아니다.

`pdf/synthetic-glyph-dash-state.pdf`는 같은 공개 합성 폰트와 ABC 세 줄에 점선 그림, 점선 상태의 fill 문자, solid로 복원한 mode2 문자와 q/Q 뒤 mode1 문자를 포함한1쪽 자료다. 본문은9glyph/12paint이며 실제 학생 자료를 사용하지 않는다. 같은 생성기로 만들고 실제 Chromium에서 호출·인수·픽셀 보존을 비교한다. 구현 전 기존5개 PASS·신규dash1개 RED를 확인했다.

## P8 실제 빈 공간과 가림의 native 대조 PDF

`pdf/synthetic-native-ink-gap.pdf`와 `pdf/synthetic-native-ink-cover.pdf`는 공개 native2022 합성 원본의 둘째 쪽에 흰색 사각형 하나만 추가한다. 선택 가능한 텍스트·성적·출결은 바꾸지 않는다. gap은 가상 세특 제목의 공백 안, cover는 첫 가상 과목 글자 위에 둔다. 일반 pinned renderer의 픽셀 비교에서 gap은 원본과 동일하고 cover는 픽셀이 달라지는 것을 별도 확인한다. 생성기 `scripts/generate-synthetic-native-ink-cases.mjs`는 기존 합성 PDF의 실제 Tf/Tz 상태와 subset 폭·ToUnicode만 사용하며 외부 폰트·학생 자료를 읽지 않는다. 독립 픽셀 oracle은 첫 좌표의 가림을 발견해 수정한 뒤 통과했다. closed reader와 가림 소비 성공을 의미하지는 않는다.

## Resource policy depth16 fixture

`pdf/synthetic-resource-depth-16.pdf` contains only the existing public normal corpus,
with sixteen native identity-translation/save levels. It is not a student record.
`nativeValidated` in a generated manifest remains false until an independent native
browser comparison has run; file generation is not extraction validation.

Regenerate into a new existing directory, using explicit existing Python/reportlab
and a font that covers the public corpus. No dependency installation or overwrite
is performed:

```sh
TRACE_SYNTHETIC_PYTHON=/absolute/path/to/python \
TRACE_SYNTHETIC_FONT=/absolute/path/to/NanumGothicCoding-Regular.ttf \
fnm exec --using=.node-version node scripts/generate-resource-policy-fixture.mjs --out-dir=/absolute/path/to/new-output
```

The generator reuses `generate-mode2-marker-consumer-fixtures.mjs` and fails if its
renderer anchors change. With the local Python3.14.7/reportlab5.0.1 and the specified
font, regeneration matched the tracked 54,461-byte PDF exactly. A second generation
into that directory was rejected and the original remained unchanged. Other tool
or font versions must be verified rather than assumed byte-identical.


### 선택적 depth24 비용 경계 후보

생성기는 `--depth=N` 선택 인자(정수1..64)를 받는다. 생략하면 기존 depth16과
`resource-policy-manifest.json` 이름을 그대로 유지한다. 출력 디렉터리는 여전히 명시적
단일 `--out-dir`이며 기존 PDF/manifest를 덮어쓰지 않는다.

```sh
TRACE_SYNTHETIC_PYTHON=/absolute/path/to/python \
TRACE_SYNTHETIC_FONT=/absolute/path/to/NanumGothicCoding-Regular.ttf \
fnm exec --using=.node-version node scripts/generate-resource-policy-fixture.mjs --out-dir=/absolute/path/to/new-output --depth=24
```

이 입력의 새 출력은 `synthetic-resource-depth-24.pdf`와
`resource-policy-depth-24-manifest.json`이며 kind와 recipeDepthInput도24에 대응한다.
기존16 PDF/manifest는 변경하지 않는다. resource-positive browser 검사는 이24 후보를
선택하되 기존 shared>16M/<=32M 및 native>8M/<=16M, 독립 native RGBA·witness·cleanup
assertion을 유지한다. 현재 최적화에서16 입력이 더 이상 옛 한도를 넘지 않는다는 관측에
따른 별도 fixture 후보이며,24의 실제 비용·새 상한 내 성공은 생성/실측 전 미확인이다.
범위를 벗어나면 assertion을 낮추거나 통과로 기록하지 않는다. 파일 생성은 native 검증이 아니다.

2026-10-23 chief validation: the default depth16 generation retained its original
SHA-256 exactly. The new depth24 PDF was generated separately (54,479 bytes), and
the page2 native two-frame resource-positive test passed without lowering the old
shared16M/native8M reachability assertions or the candidate32M/16M upper bounds.
This validates page2 only, not all pages or real student documents. Second generation
into the same output was refused and left its existing PDF unchanged.
