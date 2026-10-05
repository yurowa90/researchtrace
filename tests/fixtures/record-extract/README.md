# TEST ONLY: 독립 좌표 파서 선 테스트

실제 PDF·학생 자료를 사용하지 않은 수동 합성 코퍼스다. 이름·본문·기관·수치는 모두 가상이며 주민등록번호 형태의 문자열을 만들지 않는다. 서식 머리행의 근거는 저장소 `docs/PDF_EXTRACTION.md` §3.3·3.7·3.8이다. 실제 나이스 출력물의 좌표·폰트·줄바꿈을 확인한 자료가 아니다.

- `corpus.mjs`: 공개 서식의 머리행 문구와 개별 셀 위치를 손으로 배치한 두 교육과정의 3쪽 자료. 각 영역 제목은 한 TextItem, 표는 셀별 TextItem이다. 좌표는 상단 왼쪽 기준 0~1이며 쪽 크기 메타데이터는 1000×1400이다.
- `golden.mjs`: 파서·좌표 생성기를 import하지 않는 수동 정답. 출결 합계는 사유별 숫자를 직접 합산했다. parser 결과를 golden으로 복제하지 않는다.
- 파서 계약: `parseRecord(pages, context)`는 동기 순수 함수다. 반환값은 `{data, issues, identity, lossCodes}`이며 `issues`는 `{code,severity,path,sources}`를 갖는다. 행의 `sourceRef`는 페이지별 출처 배열이다.
- source bbox는 `[x,y,width,height]`의 정규화 좌표다. 여러 쪽 서술은 각 쪽 출처를 보존한다. page는 1부터 센다.
- 불명확한 표·행은 추측 없이 경고 또는 차단하고 정상 행으로 만들지 않는다. 다학생·깨진 글자·이미지 전용·식별 불일치는 전체 반영을 막는다.
- 코드 분할·그리기 순서·NFD는 같은 수치와 귀속을 유지해야 한다. 본문 비교는 원문 문자열 보존과 별도로 NFC로 비교한다.

2026-10-05 `60ab5ba`에서 독립 파서 검사 44건과 이 코퍼스·golden·합성 PDF를 구현 전에 고정했다. 당시 `parse.ts` 부재에 따른 import 실패는 행동상 RED가 아니다. 모듈 구현 후 각 assertion까지 도달해 실패·통과하는지 별도로 확인해야 한다. 합성 좌표 통과는 실제 PDF 정확도·브라우저 통합·실자료 검수를 대체하지 않는다.

## 합성 PDF와 한글 확인

| 파일 | 교육과정 | 쪽 수 | 고정 당시 크기 |
|---|---|---|---|
| `pdf/synthetic-2015.pdf` | 2015 | 3 | 91,247바이트 |
| `pdf/synthetic-2022.pdf` | 2022 | 3 | 93,856바이트 |

생성 당시 이 맥의 `/System/Library/Fonts/AppleSDGothicNeo.ttc` 존재를 확인한 뒤 PDF에 한글 글꼴을 임베드하고 두 자료를 시각 검증했다. 실제 학생 자료나 나이스 출력본을 사용한 결과가 아니다. 합성 PDF의 한글 표시 확인과 좌표 파서의 정답 일치는 각각 별도 검사다.

재생성 도구는 `scripts/generate-synthetic-record-pdfs.mjs`다. 기본 글꼴 경로는 위 macOS 경로이며, 다른 운영체제에서 그 글꼴이 있다고 가정하지 않는다. 사용 가능한 한글 글꼴의 경로를 `TRACE_SYNTHETIC_FONT`에 지정해 실행한다.

```sh
TRACE_SYNTHETIC_FONT='/path/to/available-korean-font.ttf' fnm exec --using=.node-version node scripts/generate-synthetic-record-pdfs.mjs
```

글꼴과 렌더러 환경에 따라 PDF 바이트 크기는 달라질 수 있다. 재생성 뒤 한글 누락·줄바꿈·쪽 배치와 정답 귀속을 다시 확인한다. 도구는 현재 PDF 두 파일을 다시 쓰므로 의도한 fixture 갱신일 때만 실행한다. 미리보기는 Git 제외 경로에 기록하며 실제 자료를 입력하지 않는다.
