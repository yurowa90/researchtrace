# Drive 학생부 가져오기 설계 (로드맵 3단계 3-0~3-5)

**기준일** 설계 조사 2026-09-26, 문서화 2026-10-01.

**상태 (2026-10-05)** 3-1은 [PR #18](https://github.com/yurowa90/researchtrace/pull/18)·`748c416`로 main에 병합됐다. 2026-10-04 공식 Opus 5.5의 API·UI·통합 독립 검토와 수정 재검토 1회에서 API 및 UI/통합 모두 PASS를 받았다. 수정 후 `check:release` exit 0(서버 1245/1245, 화면 67/67, 엄격 lint·format·typecheck, 3종 빌드·Google/D1 산출물 검사)을 확인했다. 최종 HEAD CI와 PR 병합은 아래 링크에서 확인한다. [PR #19](https://github.com/yurowa90/researchtrace/pull/19)는 최종 HEAD `d9b6c02` CI 성공 후 `34ffd87`로 병합했다. [PR #20](https://github.com/yurowa90/researchtrace/pull/20)은 최종 HEAD `21bc0ac` CI 성공 후 `ad05ae0`으로 main에 병합했다. 수정 후 최종 HEAD CI는 [PR #19 Checks](https://github.com/yurowa90/researchtrace/pull/19/checks)·[PR #20 Checks](https://github.com/yurowa90/researchtrace/pull/20/checks)가 정본이다. 2026-10-05에는 3-3a에서 아래 복구 동선을 보완한다. 가상 900명 list44/import46 fetch는 전송 모방 결과다. 한 번에 최대 20건은 시제품 가드이며 실제 Google quota·CPU·실행 시간 통과를 보장하지 않는다. 실제 Google 검증·설치·배포·실자료는 미실행이고 3-4는 아직 승인하지 않았다. main 병합 추가 승인은 필요 없고 배포·Worker 비밀값·실학생 자료·결제는 별도 승인이다.

**근거** 2026-09-26 설계 조사 기록. 에이전트 8개가 참여했다. 분야별 조사 6개(삭제된 API 초안과 요구사항, 대입 자료실 탐색 방식, 학생부 PDF 저장·열람 경로, 학생 명부, Apps Script RPC 추가 방법, 규모·개인정보·실패 제약)를 종합 1개가 설계로 묶었고, 반박 검증 1개가 종합의 주장 27건을 코드와 대조했다(확인 20, 틀림 5, 확인 불가 2, 정정 9건). 반박 검증이 바로잡은 내용은 바로잡힌 쪽으로 적었다. 조사는 코드·문서 읽기만 했고 테스트·빌드는 실행하지 않았으며, 실제 Drive와 학생 자료에는 접근하지 않았다.

**코드 기준** 원본 기록에는 기준 커밋이 적혀 있지 않다. 조사일(2026-09-26)의 마지막 `main` 커밋은 `a82978f`이고, 기록에 인용된 줄 번호(`lib/trace/service.ts:654`의 `attach`, `lib/trace/model.ts:36`의 `accountId`, `app/school/portal.tsx:1894-1901`, `docs/DEVELOPMENT_HANDOFF.md:76·133` 등)가 직전 커밋 `23f504b`가 아니라 `a82978f`와 일치하는 것을 문서화하면서 확인했다. 이 문서의 `파일:줄`은 따로 밝히지 않으면 `a82978f` 기준이다. 그 뒤 `main`(`119ae96`)에서 바뀐 점은 해당 자리나 §3.2에 덧붙였다.

측정하지 않은 수치는 (추정)으로, 코드로 확인하지 못한 동작은 (추측)으로 표시했다.

## 1. 무엇을 만드는가

기존 Drive에 학년·반 폴더별로 쌓인 학생부 PDF(파일 이름 `5자리 학번 + 이름.pdf`)를 TRACE 학생에게 연결하고, 같은 파일 이름으로 명부에 없는 학생을 묶음 등록하는 흐름이다. 2026-09-26 결정으로 PDF 내용 자동 추출도 범위에 들어왔지만, 추출 설계는 [PDF 내용 추출 설계](PDF_EXTRACTION.md)에 따로 둔다. 이 문서는 연결과 명부만 다룬다. 추출은 이 흐름으로 TRACE 보관본이 생긴 뒤의 단계다.

설계의 뼈대는 기존 직접 등록을 바꾸는 것이다. 지금 직접 등록(`SchoolService.attach`)은 Worker가 PDF 바이트를 받아 `putBlob`으로 저장한 뒤 계정·명부·학생 문서를 가드로 묶어 커밋한다(`lib/trace/service.ts:654-711`). 가져오기는 바이트 업로드 대신 Apps Script가 Drive 안에서 원본을 복사·검증하게 한다. 사본을 기존 형식(기록 폴더 아래 `trace-original-<blobId>`, `_trace_blobs` 행 `{driveId, sha256, size}`)으로 두면 교사 열람과 백업 경로는 고치지 않아도 된다(`google/SchoolStore.gs:95-104, 132-138`, `google/SchoolBackup.gs:70, 86`). 반박 검증은 "`putBlob` 자리만 바꾸면 된다"는 종합의 결론을 과장으로 판정했다. `attach`에는 Worker가 가진 바이트에 기대는 검사가 여럿 있어 이를 옮겨야 한다(§4.6).

## 2. 사용자 결정

### 2.1 확정된 결정

**2026-09-25 이전 확인**
- 2·3학년 학생부 PDF는 모두 2026학년도 현재 학번 기준이다([학생부 PDF 안내](STUDENT_FILES.md)의 2026-09-25 정리).

**2026-09-26**
- 범위는 세 가지다. 학생부 PDF 연결, 파일 이름으로 학생 묶음 등록, PDF 내용 자동 추출. 추출 결정은 요구사항의 "자동 추출을 전제로 하지 않는다"를 대체했다. 추출은 Google 안이나 관리자 기기 안에서 하고 외부 AI로 보내지 않는다([요구사항 §7](PRODUCT_REQUIREMENTS.md)).
- 학생 명부의 출처는 생기부 파일 이름뿐이다.
- 원본 최상위 폴더는 TRACE와 같은 계정의 내 드라이브에 있고 소유자만 접근한다. 원본 PDF는 글자가 선택되는 나이스 출력본이다. 원본 위치는 비공개 설정(`studentSourceFolderId`)에 고정하고 화면에서 받지 않는다.
- 학년도·학번·이름·폴더의 학년·반이 모두 맞고 학생당 후보가 하나인 정확 일치 항목은 관리자가 확인 한 번으로 일괄 연결할 수 있다. 첫 실행은 한 학급 표본을 확인한 뒤 넓힌다. 잘못 연결한 파일을 해제하는 기능을 먼저 갖춘다.
- 보관본 파일명은 실명 대신 학년도 이름을 쓰고, 원본 파일명은 관리자 전용 출처 기록에 둔다. 학생당 후보가 둘 이상이면 검토 대상으로 둔다. 학급 그룹은 학번으로 만들고 담당 교사 배정은 관리자가 한다(로드맵 3단계에 기록).
- 같은 날 "교사용 가등록(계정 없는 학생)과 나중의 계정 연결"을 3-R로 기록했다가(16시 커밋 `3e01e2e`), 한 시간 뒤(`21c3680`) 학생 아이디 로그인(3-A, [학생 아이디 로그인 설계](STUDENT_ID_LOGIN.md))으로 대체했다. 학생은 이메일·생년월일 없이 학번·이름·학년도로 등록하고, 인증키를 받기 전에는 로그인하지 못하지만 담당 교사의 열람·평가 대상은 된다. 그래서 로드맵의 3-4R도 "가등록"에서 "묶음 등록(3-A)"으로 바뀌었다.

**2026-09-27**
- 큰 문서를 저장할 때 결과 폴더에 명단 사본이 쌓이는 기존 문제의 수정(3-P)은 학생 테스트 뒤로 미룬다. 가상 자료용 별도 Google 계정에서 먼저 검증해야 하기 때문이다(§10의 명부 사본 위험과 관련).

### 2.2 구현 경과 (결정이 아니라 기록)

- 3-0 순수 분류 모듈 병합(#8, 2026-09-27). `lib/trace/student-files.ts`와 `Attachment.source` 선택 필드.
- 3-A1~3-A5 병합(#9~#13, 2026-09-27), 3-A6 병합(#14, 2026-10-01). 묶음 등록 `registerStudents`(3-A3)와 학급 키 발급 `issueStudentKeys`(3-A4)가 여기서 생겼다. 모두 배포 전이다.

### 2.3 남은 결정

종합이 사용자에게 물은 14개 가운데 위 결정으로 정리되지 않은 것에, 분야별 조사와 반박 검증이 남긴 질문을 더했다.

1. **원본 경계: 소유자 전용으로 결정(2026-10-02 기술 결정).** 확인된 같은 계정·소유자 전용 원본 정책에 맞춰 원본과 전체 조상 경로에 소유자 전용을 요구한다. 공유되거나 검사할 수 없으면 거부하며 공유 폴더 지원으로 범위를 넓히지 않는다. 아래는 조사 당시 판단 기록이다. **원본 경계 함수가 원본에도 소유자 전용을 요구할 것인가.** 반박 검증은 이 함수를 짜기 전에 정하라고 했다. 원본의 공유 상태를 모르던 조사 당시 종합은 원본 공유를 허용하고 사본만 소유자 전용으로 두는 쪽을 권했다. 그 뒤 원본이 소유자 전용으로 확인됐으므로 요구하는 쪽(공유되면 실패)도 가능해졌고, 이 경우 harness로 시험할 수 있다. 공유를 허용하면 상위 폴더 공유가 상속되는 사례를 지금 harness로 시험할 수 없어, harness를 확장하거나 3-4 실측을 완료 기준에 넣어야 한다(§4.4).
2. **폴더 이름에서 학년·반을 읽지 못한 정확 일치를 일괄 선택에 넣을 것인가.** 3-0 구현은 이를 `exact`로 두고 `folderUnknown`으로 따로 센다. 결정 문구는 "폴더의 학년·반이 모두 맞을 때"이고, 반박 검증은 폴더 이름 해석에 실패하면 검토 대상으로 떨어뜨리라고 권했다. 3-3 화면의 일괄 선택 범위에서 정한다.
3. `Attachment.year`를 2·3학년 모두 2026 하나로 둘 것인가.
4. 가져온 파일을 관리자 표본 확인 전까지 교사에게 숨기는 "공개 대기" 단계를 둘 것인가(선택 사항).
5. 로드맵 1-1(Google 경로 PDF 전송 측정)을 3-5보다 먼저 할 것인가(권장).
6. 실제 복사의 실행 시간대(방과 후 등).
7. 1학년 명부의 출처. 명부 출처는 생기부 파일뿐인데, 조사 당시 Drive 자료는 2·3학년분뿐이었다. 3-A3 묶음 등록 화면에 `학번,이름`을 붙여 넣는 경로는 있다.
8. 대상을 Google 학교 모드로 한정할 것인가(권장), D1 후보에도 둘 것인가.
9. **3-1 기술 결정:** 복사·해시 계산은 쓰기 잠금 안에서 한다. 재시도 중복 방지와 기존 저장소의 직렬화 계약을 우선했다. 실제 잠금 대기·실행 시간은 1-1/3-4에서 측정한다(§10).
10. 복사 뒤 커밋이 실패해 남은 사본(고아 사본)을 정리하는 절차.
11. 기존 직접 등록이 원본 파일명을 URL 쿼리와 `Attachment.name`에 그대로 쓰는 문제(§4.7)를 이번에 함께 고칠 것인가. 제약 조사가 물었고 아직 답이 없다.

## 3. 조사 시점의 코드 상태

### 3.1 `a82978f` 기준

**삭제된 API 초안.** `app/api/trace/student-files/route.ts`(43줄)는 `c8b8585`에서 추가되고 `0535ed2`에서 배포본에서 제거됐다. GET(capabilities)은 세션과 `requireAdmin`을 거친 뒤, 교사 시험판(`TRACE_PILOT_MODE=teacher-review`)이거나 저장소가 google이 아니면 `{available:false}`를 돌려주고, 그 밖에는 `trace.studentFiles` RPC의 `capabilities`가 `available===true`일 때만 사용 가능으로 답했다. RPC 예외는 삼켜 "준비 중"으로 보였다. POST는 origin 검사와 `requireAdmin`을 거친 뒤 교사 시험판이거나 google 저장소가 아니면 503으로 거부했고, 4000바이트 이하 본문을 zod strict 판별 유니온으로 검사해 결과를 가공 없이 반환했다. 응답 형태는 정의하지 않았다. 입력은 다음과 같았다.

- `start {id: uuid, folderId: /^[A-Za-z0-9_-]{3,100}$/, year: 2000~2100}`
- `step`·`status`·`cancel {id}`
- `import {id, fileId, studentId, requestId}`: 한 번에 파일 1개, 지문·버전 값 없음

`folderId`와 `fileId`를 브라우저에서 받는 방식은 "원본 위치는 비공개 설정으로 전달한다"는 원칙(`docs/DEVELOPMENT_HANDOFF.md:133`)과 어긋나 폐기한다. `c8b8585`에는 학교 식별 정보가 든 파일이 있다는 기록이 있으므로, 복원할 때는 route 파일 내용만 가져오고 커밋 전체를 병합하지 않는다.

**Apps Script.** `traceDispatch`에 `trace.studentFiles` 분기가 없어 `UNKNOWN_OPERATION`으로 끝난다(`google/SchoolStore.gs:105-142`). 쓰기 잠금 대상은 `tracePost`의 고정 배열이고(`:150`), `trace.library`만 action별 예외가 있다(`:151`). `lib/trace/store.ts:20`에는 로그용 진단명만 있다. `google/SchoolStudentFiles.gs`, `app/school/student-drive-import.tsx`, 관련 테스트는 없다.

**학생부 저장·열람.** `putBlob`은 기록 폴더(`recordsFolderId`)에서 `trace-original-<id>`를 먼저 찾고 없을 때만 만든 뒤, `_trace_blobs` 행 `{driveId, sha256, size}`를 `traceCommit`을 거치지 않고 직접 쓴다(`SchoolStore.gs:125-139`). 해시는 SHA-256 base64url(패딩 없는 43자)이다. `traceBlob`은 행이 있고, 파일의 직접 부모가 `recordsFolderId`이며, 소유자 전용이고 휴지통에 없어야 통과한다(`:95-104`). 원본 학년·반 폴더에 있는 파일은 이 조건을 통과하지 못하므로 원본을 제자리에 둔 채 연결할 수 없다. 백업은 학생 문서 `files[].blobId`로 `traceBlob`을 찾아 원본을 복사하고 크기·해시를 대조한다(`SchoolBackup.gs:70, 86-87`).

**직접 등록과 열람.** `attach`는 관리자, 점검 모드, 학년도 2000~2100 범위, 20MB, `.pdf`, `%PDF-` 헤더를 확인하고 재학생만 대상으로 한다(`service.ts:663-678`). 학년도는 범위만 보고 학생의 학년도와 대조하지 않는다. `requestId`를 파일 ID이자 blob ID로 쓰고, 같은 `requestId`가 다시 오면 이름·학년도·크기·`hash(bytes)`가 같을 때만 성공으로 본다(`:681-692`). 감사 행과 영수증은 쓰지 않는다. 열람(`file`, `:713-735`)은 학생이면 404, 계정 재확인 뒤 원문을 받아 길이와 해시를 `Attachment.bytes`·`sha256`과 대조하고, I/O 뒤에 계정·명부·학생 문서 revision을 다시 확인한다. 이때 원문 전체가 base64로 Worker를 지난다(`store.ts:317-323`). `view()`는 학생에게 `files`를 빈 배열로 주고 교사에게는 `Attachment` 전체를 준다(`service.ts:185`).

**없는 것.** `Attachment`에는 `id·year·name·bytes·sha256·contentType·blobId·createdAt`뿐이고 출처 필드가 없다(`model.ts:79-88`). 첨부를 해제하는 쓰기 action이 없다. 쓰기 action은 `service.ts:279·337·359·422·456·527·624·644`뿐이고 `files`를 바꾸는 곳은 `push`(`:693`) 하나다. 시트 직접 편집은 지원하지 않는다(`docs/SCHOOL_DEPLOYMENT.md:36`). 코드 어디에도 유니코드 `normalize`가 없다.

**경계 함수.** `traceWithin`은 최대 24단계 조상마다 소유자 전용(`assertOwnerOnly`)을 요구하고 부모가 둘 이상이면 실패한다(`SchoolLibrary.gs:19-30`). `assertOwnerOnly`는 상속 권한과 게시 권한까지 본다(`Code.gs:75-98`). `assertPrivateStorage`는 설정 ID 6개(`folderId`·`recordsFolderId`·`referencesFolderId`·`resultsFolderId`·`backupsFolderId`·`spreadsheetId`)만 검사한다(`Code.gs:99-103`). Apps Script는 Drive 전체 범위 권한을 가진다(`google/appsscript.json`).

**학생 등록.** 등록 한 건이 계정 생성이었다. 이메일·생년월일이 필수이고(`service.ts:54-71, 367-368`, `roster.ts:97-106, 140-146`), 계정 ID는 이메일의 MAC(`service.ts:376`), `Student.accountId`는 필수 문자열이었다(`model.ts:36`). 명부 화면은 행마다 `register`를 순서대로 불렀다(`app/school/roster-panel.tsx:90-107`). 그래서 조사 당시에는 파일 이름만으로 로그인 가능한 학생을 만들 수 없다는 결론이었다.

**설치 패키지와 시험 도구.** 패키지는 고정 5개 파일(`.gs` 4개와 `appsscript.json`)로 만들고(`scripts/prepare-school-package.mjs:25-31`), harness 로드 목록(`tests/trace-script-harness.mjs:331`)과 release 테스트 기대값 5(`tests/trace-release.test.mjs:88`), 설정 검사(`scripts/check-school-settings.mjs:39-48`)도 고정 목록이다. 새 시트는 `traceTables`(`SchoolStore.gs:20`)에 넣고 `setupTraceSchool`을 다시 실행해야 생긴다.

**D1.** D1 저장소는 모르는 RPC를 503으로 거부한다(`lib/trace/d1-runtime.ts:74`). `DirectDriveClient`의 범위는 root·records·references·results·backups로 고정이고, `copyVerified`는 해시 검증을 위해 원본과 사본을 Worker로 내려받는다(`lib/trace/drive.ts:773-865`).

### 3.2 그 뒤 `main`(`119ae96`)에서 바뀐 점

- 3-0: `lib/trace/student-files.ts`(파일 이름 해석, 분류, 사전 등록 후보)와 `Attachment.source?: {kind:"drive", fileId, fingerprint, version?, scanId?}`가 들어왔다. 반박 검증은 이런 선택 필드가 기존 백업·복구와 호환된다고 확인해 두었다. `Attachment`를 strict로 검사하는 코드가 없고, 백업·복구는 `id·blobId·sha256·bytes`만 읽는다(`SchoolBackup.gs:70, 204`, `d1-backup.ts:523-531`, `blobId` 검색 범위 안에서).
- 3-A2: `Student.accountId`가 `string | null`, `Account.email`·`Member.email`이 `string | null`이 됐다. `access.ts`의 학생 분기와 `SchoolBackup.gs`의 재학생-계정 연결 검사가 키 미발급 학생을 받도록 바뀌었다.
- 3-A3: `registerStudents`(학번·이름·학년도 묶음 등록, 명부 한 번 쓰기, 학급 그룹 자동 생성)와 `TraceError`의 선택 인자 `code`가 생겼다.
- 3-A4: 학급 단위 키 발급 `issueStudentKeys`와 인쇄 쪽지가 생겼다.
- NFC 정규화가 `student-files.ts`·`student-roster.ts`·`key-policy.ts`에 들어왔다.
- `service.ts`가 늘어나 `attach`는 1040행, `view()`의 `files` 처리는 209행으로 옮겨졌다.
- 여전히 없는 것: `google/SchoolStudentFiles.gs`, `app/api/trace/student-files/route.ts`, `app/school/student-drive-import.tsx`, 첨부 해제 action.

## 4. 구조

### 4.1 역할 분담

**계정 소유자**는 원본 최상위 폴더 ID를 비공개 설정 `TRACE_CONFIG`의 새 키 `studentSourceFolderId`에 넣고 Apps Script를 설치한다. 브라우저는 폴더 ID나 Drive 파일 ID를 임의로 지정하지 못한다.

**Apps Script**(`google/SchoolStudentFiles.gs`, RPC `trace.studentFiles`)는 Drive 원본을 다루는 일만 한다. 학생 문서와 명부는 쓰지 않는다. 관리자·`credentialVersion`·활성 상태를 다시 확인하고 점검 모드에서는 쓰기를 거부한다(`traceLibraryActor`, `SchoolLibrary.gs:3-14, 203` 방식).

- `capabilities`: 설정 키가 없거나, 원본 루트가 TRACE 루트 안에 있거나 TRACE 루트를 품으면 사용 불가로 답한다.
- `scan-start`·`scan-step`·`scan-status`·`scan-cancel`: 자료실 탐색 구조를 따르되 경계 검사와 폴더 생성 부분은 새로 쓴다(§4.4). 폴더 큐에서 한 페이지 20개씩 읽고 단계마다 `traceCommit`한다. 파일마다 `student-source/<fileId>` 행에 이름, 학년·반 폴더 이름 경로, mimeType, 크기, version, 수정 시각, 부모, 지문, scanId, present를 적는다. 마지막 mark 단계에서 이번 탐색에 나오지 않은 원본을 `present=false`로 표시한다.
- `list`: 원본 행을 페이지 단위로 돌려준다. 잠금을 잡지 않는다.
- `copy`: §4.5의 검사를 거쳐 기록 폴더로 복사하고 `_trace_blobs` 행을 쓴다.

**Worker**(`app/api/trace/student-files/route.ts`, `SchoolService`, `lib/trace/student-files.ts`)는 권한과 판단을 맡는다. 원본 행과 현재 명부를 순수 함수로 대조해 후보 상태를 붙이고(§4.3), 가져오기 요청마다 관리자·점검 모드·재학생 여부·후보 상태를 다시 계산한 뒤 Apps Script에 `copy`를 요청하고, 돌아온 `{id, sha256, bytes}`(여기서 `id`는 blobId)로 `Attachment`를 추가한다.

### 4.2 데이터 흐름

**탐색.** 관리자 화면이 `scan-start {id, year}`를 보내면 Worker가 origin·세션·`requireAdmin`·교사 시험판·저장소 종류를 확인하고 서명 RPC로 넘긴다. Apps Script가 소유자 전용 시트에 작업 행과 원본 행을 쓴다. 화면은 `scan-step`을 반복 호출하고, "현재 묶음 후 중단"과 작업 번호로 재개하기를 지원한다(`app/school/library-panel.tsx:176-246`의 패턴). 종합은 상태를 시트에 남기는 방식을 골랐다. 이유를 따로 적지는 않았지만, 원본 행이 가져오기 기록(`imported`)과 mark 단계의 기준이 된다. Apps Script 조사는 상태 없이 폴더 한 페이지씩 조회하고 서명된 커서와 가져오기 시점의 조상 재검사로 경계를 지키는 방식(쓰기 없음)을 열린 질문으로 남겼으나, 종합은 이를 비교하지 않았다.

**미리보기.** `GET list?cursor`로 Apps Script가 원본 행 묶음을 보내고 Worker가 명부와 대조해 상태를 붙인다. 화면은 상태별 표를 보여 준다. 명부가 바뀌면 다시 계산되므로 묶음 등록 뒤 새로고침하면 반영된다.

> 문서화하면서 덧붙인 점(원본 기록에 없음): 3-0의 `classifyStudentSources`는 넘겨받은 원본 전체에서 학번별 후보 수를 세어 `duplicate`를 판정한다. 목록을 페이지 단위로 분류하면 페이지를 걸친 중복을 놓치므로, 분류는 원본 행 전체를 기준으로 하고 화면 표시만 페이지로 나눠야 한다. 3-2에서 확인한다.

**가져오기.** 관리자는 `exact`만 일괄 선택할 수 있고, 검토 대상은 학생을 직접 지정하고 확인란을 체크해야 한다. 화면은 한 건씩 순서대로 `import {requestId, sourceId, revision, fingerprint, studentId, mode}`를 보낸다(`mode`는 `exact` 또는 `manual`, `manual`은 확인 플래그 필수). `requestId`는 `작업번호_순번`이다. 서버 처리 순서는 Worker의 `getMany` 1회(계정·명부·학생 문서·원본 행) → Apps Script `copy` → Worker 커밋이다. 커밋 가드는 계정·명부·학생 문서·원본 행의 revision이고, 같은 커밋에 감사 행과 원본 행의 `imported {studentId, attachmentId, fingerprint}`를 쓴다. 원본이 바뀌면 `changed`(새 버전 후보)로만 표시하고 자동 교체하지 않는다.

**되돌리기.** 관리자 전용 `detachFile`(감사 기록 포함)로 잘못 연결한 `Attachment`를 해제하고 원본 행의 `imported`를 비운다. 사본은 지우지 않는다.

**명부.** 미리보기의 `no_student` 항목을 묶음 등록으로 넘긴다(§5).

**경계.** 가져오기 동안 PDF 바이트는 Google 밖으로 나오지 않는다. Worker와 브라우저는 메타데이터 JSON만 다룬다. 교사 열람은 기존 경로라 원문이 base64로 Worker를 지나며, 이 CPU 문제는 1-1의 몫이다. D1 후보와 교사 시험판에서는 `capabilities`가 `available:false`이고 POST는 503이다. 에이전트는 가상 폴더 트리·가상 이름·가상 PDF로 harness에서만 시험하고, 실제 탐색(3-4)과 복사(3-5)는 관리자가 사이트 화면에서 실행한다. 에이전트에게는 상태별 건수만 전달한다.

### 4.3 후보 상태 (3-0 구현 기준)

파일 이름은 NFC로 바꾼 뒤 `^(\d{5})[\s_-]*([^\d\s_-].*?)\.pdf$`(대소문자 무시)로 학번과 이름을 나눈다. `10101 가상학생.pdf`, `10101가상학생.pdf`, `10101_가상학생.pdf`는 같은 학번·이름으로 읽힌다. 학번은 `parseStudentNumber`를 통과해야 하고, 이름 끝의 ` (1)` 같은 표시는 사본으로 본다. 폴더 경로에서는 `20NN학년도`, `N학년`, `N반`, `N-M` 꼴을 읽어 학년도는 작업 학년도와, 학년·반은 학번과 대조한다. 하나라도 충돌하면 `mismatch`, 학년과 반을 모두 읽었으면 `match`, 그 밖에는 `unknown`이다.

상태는 아래 순서로 먼저 걸리는 것 하나를 붙인다.

| 상태 | 사유 코드 | 조건 | 일괄 선택 |
|---|---|---|---|
| `missing` | `SOURCE_MISSING` | 이번 탐색에서 원본이 보이지 않음(삭제·이동) | 불가 |
| `unsupported` | `UNSUPPORTED_FILE` | mimeType이 PDF가 아니거나 확장자가 `.pdf`가 아니거나 20MB 초과 | 불가 |
| `excluded` | `INVALID_FILE_NAME` | 파일 이름이 규칙에 맞지 않음(학번이 없는 학급 통합 PDF 등) | 불가 |
| `imported` | `SOURCE_IMPORTED` | 같은 지문으로 이미 연결됨 | 불가 |
| `changed` | `SOURCE_CHANGED` | 연결된 원본의 지문이 바뀜(새 버전 후보) | 불가 |
| `duplicate` | `DUPLICATE_CANDIDATE` | 같은 학번의 지원 가능한 후보가 둘 이상이거나 사본 표시가 있음 | 불가 |
| `no_student` | `NO_STUDENT` | 작업 학년도 재학생 명부에 그 학번이 없음 | 불가(묶음 등록 대상) |
| `name_mismatch` | `NAME_MISMATCH` | 학번은 있으나 NFC 이름이 다름 | 불가 |
| `folder_mismatch` | `FOLDER_MISMATCH` | 폴더에서 읽은 학년도·학년·반이 학번과 충돌 | 불가 |
| `exact` | `EXACT_MATCH` | 위 어느 것에도 걸리지 않음 | 가능 |

다른 학년도 학생, 졸업생, 없는 학번은 모두 똑같이 `no_student`로 나와 졸업생의 존재가 드러나지 않는다. 연결 정보도 작업 학년도 재학생 것만 본다. 사유 코드는 이름을 담지 않는 고정 대문자 코드다. 폴더를 읽지 못한 `exact`의 처리는 §2.3의 2번으로 남아 있다.

조사 당시 종합이 제시한 정확 일치 조건은 작업 학년도 일치, 5자리 학번 일치, NFC 이름 정확 일치, 폴더 학년·반 일치, 학생당 후보 1개, PDF, 20MB 이하였다. 같은 SHA-256이 서로 다른 학생에게 걸리는 경우도 검토 대상으로 두자는 제안(제약 조사)이 있었으나 3-0은 메타데이터 지문만 다루며, 내용 해시 대조는 3-1의 `copy` 단계에서만 가능하다. 제약 조사는 연결 기록에 출처 ID·버전과 함께 연결 당시의 학번·이름 스냅숏을 남기자고도 했다. 3-0의 `Attachment.source`에는 `fileId`·`fingerprint`·`version`·`scanId`만 있어 스냅숏은 들어가지 않았고, 넣을지는 정해지지 않았다.

### 4.4 원본 경계

원본 루트는 비공개 설정에 고정하고, 매 단계 원본이 그 아래에 있는지 확인한다. 이유는 Apps Script의 Drive 전체 범위 권한이다. 초안처럼 브라우저 입력을 믿으면 관리자 세션 하나로 소유자 Drive의 임의 PDF, 예컨대 TRACE 기록·백업 폴더에 있는 다른 학생의 원본을 특정 학생에게 연결해 담당 교사에게 노출할 수 있다.

자료실 탐색(`traceLibraryScan`, `SchoolLibrary.gs:86-133`)을 그대로 가져다 쓰면 안 된다. 반박 검증이 "루트 ID·키 접두어·대상 시트만 바꾸면 된다"는 종합의 판단을 틀렸다고 판정한 근거는 두 가지다.

- `scan-start`가 탐색 루트 안에 `_TRACE 게시본` 폴더를 만든다(`:92-93`). 원본 폴더에 폴더가 생기면 "원본을 바꾸지 않는다"는 원칙과 충돌한다. 학생부 탐색에서는 이 부분을 뺀다.
- `scan-step`이 폴더와 파일마다 부르는 `traceLibraryUnder`·`traceInside`(`:105, 110`)는 TRACE 루트 안에 있고 소유자 전용일 것을 요구한다. TRACE 밖의 원본에서는 모두 실패한다.

그래서 새 경계 함수(종합의 이름으로는 `traceStudentSourceUnder`)를 쓴다. REST GET으로 부모 체인을 따라 올라가 설정된 원본 루트에 닿아야 하고, 도중에 TRACE 설정 ID 6개 가운데 하나를 지나거나 원본 루트가 TRACE 루트를 품으면 거부한다. 원본에도 소유자 전용을 요구할지는 §2.3의 1번이다. 원본이 공유돼 있을 때 소유자 전용 검사를 빼면 공유 편집자가 가져오기 전에 파일을 바꿔치기할 여지가 생기고, 넣으면 담임과 공유된 상위 폴더 하나 때문에 그 아래 파일이 모두 실패한다. 자료실 탐색은 범위 안의 파일 하나만 공유돼 있어도 그 파일을 건너뛰지 않고 탐색 전체를 실패시키므로(`tests/trace-library.test.mjs:123-124`) 같은 페이지에서 계속 막힌다. 자료실 조사는 파일 단위로 건너뛰고 보고하는 기능이 없다는 점을 공백으로 꼽았다. 2026-09-26 확인으로 원본은 소유자 전용이다.

### 4.5 복사 검사, 중복 방지, 재시도, 복구

**`copy` 검사.** 자료실 게시(`SchoolLibrary.gs:155-166`)의 순서를 따른다. 원본 행 지문과 live 메타데이터를 복사 전에 대조하고, 부모 체인이 원본 루트에 닿는지 확인한다. 같은 이름(`trace-original-<blobId>`)의 사본을 먼저 찾아 없을 때만 `makeCopy`한다. `%PDF` 헤더, 20MB 이하, 사본의 소유자 전용 여부와 부모 폴더, 원본·사본 SHA-256 일치를 확인하고 복사 뒤 지문을 다시 대조한 다음 `_trace_blobs` 행을 쓴다. 지문은 원본의 `id·name·mimeType·bytes·version·modifiedAt·parentId`를 JSON으로 묶은 SHA-256이다(`SchoolLibrary.gs:41-46`).

**결정적 blobId.** `blobId`는 현재 구현에서 `traceHashText('student-copy/' + sourceId + '/' + fingerprint)`로 만든다. 응답이 유실돼 다시 요청해도 같은 사본과 행을 다시 쓴다. `_trace_blobs` 행 쓰기는 공통 helper `traceWriteBlobRow`로 분리해 `putBlob`과 `copy`가 함께 쓴다.

**중복 연결 방지.** 원본 행의 `imported`만 믿으면 안 된다. 반박 검증에 따르면 원본 행은 백업 대상이 아니다. 백업 시트 목록(`SchoolBackup.gs:39`)과 키 필터(`:68`, `student|archive|entry|history|audit|library…`)에 새 시트나 `student-source/`가 없다. 복구하면 `imported` 기록은 사라지고 `Attachment`만 남는다. 이때 같은 원본을 다시 가져오면 같은 결정적 `blobId`를 쓰는 `Attachment`가 둘 생기고, Google 복구 리허설의 "blobId당 originals 1건" 검사(`SchoolBackup.gs:150-160, 185-186`)와 D1 복구(`lib/trace/d1-backup.ts:526-530`, 키 중복 거부 `store.ts:122`)가 실패한다. 그래서 서버는 학생 문서의 `Attachment.source`(백업됨)도 함께 확인해 "blobId 하나에 Attachment 하나"를 지킨다. 다른 `requestId`로 같은 원본·학생을 보내도 중복 첨부가 생기지 않아야 하고, 다른 학생에게 이미 연결된 원본은 해제 전까지 거부한다.

**재시도.** 종합은 "Worker는 쓰기 RPC를 자동 재시도하지 않는다"고 적었으나 반박 검증이 바로잡았다. `trace.commit`은 content 단계의 일시 오류에서 한 번 자동 재시도하며 커밋 원장 덕분에 멱등이다(`store.ts:151-163, 270-279`). `putBlob`·`library`·앞으로의 `studentFiles copy`는 재시도하지 않는다. 따라서 가져오기의 마지막 커밋은 자동 재시도해도 안전하고, `copy` 응답이 유실된 경우에만 화면에서 같은 `requestId`로 다시 보내 복구한다. v2 요청에는 nonce 재사용 방지 캐시가 없으므로(`Code.gs:50-60`, `SchoolStore.gs:145-149`) 새 쓰기 action은 결정적 ID와 영수증으로 멱등해야 한다.

**고아 사본.** 자료실 게시는 복사와 매핑 커밋을 한 Apps Script 호출 안에서 끝낸다(`SchoolLibrary.gs:174-177`). 이 설계는 `copy`(Apps Script)와 커밋(Worker)을 다른 RPC로 나누므로, 복사 뒤 커밋이 실패하면 연결되지 않은 학생부 사본이 기록 폴더에 남는다. 이 위험은 설계에서 새로 생긴다(반박 검증). 같은 `blobId` 재시도로 대부분 재사용되지만 자동 삭제는 하지 않으며, 정리 절차는 따로 정해야 한다. 저장 경로 조사는 `traceCommit`이 `_trace_blobs`에 쓰지 못하는 점(`SchoolStore.gs:22, 88`)을 들어, `traceTable`을 넓히거나 자료실처럼 접두어 키를 두고 `traceBlob`에 대체 조회를 더해 사본 색인과 학생 문서를 한 번에 커밋하는 방법도 적었다. 종합은 이 방법을 택하지 않았다.

### 4.6 `attach`에서 옮겨야 할 검사

`attach`를 뼈대로 쓰더라도 검사 순서와 가드는 새로 설계한다. Worker가 바이트를 갖지 않으므로 다음 검사를 옮겨야 한다.

- 크기·`%PDF` 검사(`service.ts:670-674`) → Apps Script `copy`가 확인하고 결과 `{id, sha256, bytes}`(여기서 `id`는 blobId)의 형태(id 일치, sha256 43자, bytes 범위)를 `GoogleStore.copySource`가 검증한다.
- 재요청 판정의 `hash(bytes)` 비교(`:686-687`) → 지문과 `blobId` 비교.
- `putBlob` 결과 해시와 Worker 계산값 대조(`store.ts:306-314`) → Apps Script 안의 원본·사본 해시 대조.

추가로 후보 상태 재계산, 원본 행 가드, 감사 행(`audit/<studentId>/<requestId>`, `service.ts:611-619` 패턴)이 들어간다. 열람 경로가 사본의 크기·해시를 `Attachment` 값과 대조하므로(`service.ts:727-729`) 두 값은 `copy` 결과를 그대로 써야 한다.

### 4.7 실명이 퍼지지 않게

- 보관본의 `Attachment.name`은 "2026학년도 학생부.pdf" 같은 학년도 이름으로 하고, 원본 파일명은 관리자 전용 출처 기록에만 둔다(2026-09-26 결정). 원본 파일명을 그대로 넣으면 실명이 학생 문서, 백업, 다운로드 파일명(`app/api/trace/files/route.ts:45`)으로 퍼진다.
- 비관리자에게 가는 `view()` 응답에서는 `Attachment.source`를 뺀다(`a82978f`의 `service.ts:185`, `main`의 209행).
- 새 코드의 `TraceError` 문구, console, Apps Script 오류에 파일명·이름·폴더 ID를 넣지 않는다. 행 번호, 순번, 고정 코드만 쓴다. 오류 코드는 `Code.gs:63-64` 허용 목록에 이미 있는 것(`CONFLICT`, `INVALID_STATE`, `MISSING_FILE`, `HASH_MISMATCH`, `FORBIDDEN`, `STORAGE_LIMIT`, `PRIVATE_STORAGE_REQUIRED`)을 재사용한다. 새 코드를 만들면 `Code.gs`와 Worker 로그 목록(`store.ts:26-47`)을 함께 고친다.
- 후보 목록이나 작업 상태를 한 문서에 몰면 30,000자를 넘는 순간부터 단계마다 실명 목록이 담긴 Drive JSON이 새로 생기고 지워지지 않는다(`SchoolStore.gs:50-58`). 원본 행을 파일별로 나누는 이유다. 완료된 작업 상태에는 세부를 남기지 않는다.
- 기존 직접 등록은 실명이 들어갈 수 있는 파일명을 URL 쿼리(`name=`)로 보내 `Attachment.name`과 다운로드 파일명에 쓴다(`app/school/portal.tsx:1894-1901`, `app/api/trace/files/route.ts:18-26, 45`). `main`(`119ae96`)에서도 같은 코드가 2140행 부근에 남아 있다. 이 설계 범위 밖의 기존 문제이며, 함께 고칠지는 §2.3의 11번이다.
- 에이전트가 Drive 커넥터로 실제 폴더를 조회하거나 명단을 채팅에 옮기면 실명·학번이 대화 기록에 남는다. 개발·시험은 가상 자료로만 한다.

## 5. 명부: 조사 당시 선택지와 지금의 경로

조사 당시에는 학생 등록에 이메일·생년월일이 필수여서 종합이 다섯 가지 선택지를 냈다.

- **A. 명부 초안 CSV.** 탐색 결과의 `no_student`로 기존 7열 형식 CSV를 만들고(이름·학번·학년도만 채움) 관리자가 이메일·생년월일을 채워 기존 명부 일괄 등록으로 넣는다. 서버 변경이 없어 권장 기본안이었다.
- **A'. A + 브라우저 병합 도우미.** 관리자가 학적 명부와 이메일 목록을 붙여 넣으면 브라우저가 (학번, NFC 이름)으로 대조해 7열 행을 만든다.
- **B. 계정 미연결 학생(가등록).** `Student.accountId`를 선택 필드로 바꾸고 계정 연결 action을 새로 만든다. 권한·인증·백업 검증을 동시에 건드리는 가장 큰 변경이어서, 교사 열람을 학생 계정보다 먼저 시작해야 할 때만 권했다. 반박 검증은 B안의 수정 대상 인용 가운데 `lib/trace/recovery.ts:30`과 `lib/trace/d1-backup.ts:41`이 계정 행 스키마 검사라 관계가 없다고 보고, 실제 대상을 `SchoolBackup.gs:197`, `auth.ts:239-241`, `SchoolLibrary.gs:6`, `d1-library.ts:241`, `access.ts:14`, `service.ts:141·548`로 바로잡았다.
- **C. 생년월일 선택 항목화.** 학생 본인 확인이 약해지고 이메일은 여전히 필요해 권하지 않았다.
- **D. PDF 본문에서 생년월일 추출.** 당시 요구사항("자동 추출을 전제로 하지 않는다")과 충돌하고 이메일 문제를 풀지 못해 채택하지 않았다. 추출 금지 조항은 2026-09-26 결정으로 바뀌었지만, 3-A로 이메일·생년월일이 필요 없어져 이 선택지 자체가 의미를 잃었다.

2026-09-26에 사용자는 B 계열(가등록, 3-R)을 골랐다가 같은 날 학생 아이디 로그인(3-A)으로 대체했다. 3-A2가 B안의 모델 변경(`accountId` null 허용)을 학생 아이디 로그인의 일부로 구현했다. 지금의 경로는 다음과 같다.

1. 3-0의 `preregistrationCandidates(result)`가 `no_student`이고 폴더 충돌이 없는 항목을 `{sourceId, number, name(NFC), grade, className, year}`로 돌려준다.
2. 3-3 화면이 이 목록을 미리보기로 보여 주고, 관리자가 확인하면 `registerStudents {year, students:[{number, name}], classGroups}`로 보낸다. 한 요청은 1~500명이고 `splitRegistration`으로 나눠 보낸다. 3-A 설계는 "파일 이름 선택 입력(3-0의 `parseStudentFileName`)은 3-3 화면에서 연결한다"고 적어 두었다.
3. `classGroups`가 참이면 학급 그룹 `class-<학년도>-<학년>-<반 두 자리>`가 교사 없이 생긴다. 담당 교사 배정은 관리자가 한다.
4. 미리보기를 다시 계산하면 등록된 학생의 항목이 `exact`로 바뀐다.
5. 학생 로그인이 필요해지면 학급 단위로 `issueStudentKeys`(한 번에 1~40명)로 키를 발급하고 쪽지를 인쇄한다. PDF 연결과 교사 열람은 키 발급과 무관하다(`access.ts:9-19`).

`registerStudents`는 학년도 범위·무효 행·입력 안 중복·기존 학번과의 이름 충돌·과거 학번 재사용 가운데 하나라도 걸리면 아무것도 쓰지 않고 `YEAR_OUT_OF_RANGE`, `INVALID_ROWS`, `DUPLICATE_NUMBERS`, `NAME_CONFLICT`, `ALIAS_RETIRED`를 돌려주며, 자동 학급 그룹이 기존 그룹과 어긋나면 `GROUP_CONFLICT`다(`main`의 `service.ts:751-830`, `student-roster.ts`의 `planRegistration`). 같은 학년도에 같은 학번·이름으로 이미 있는 학생은 건너뛰므로 같은 목록을 다시 보내도 중복 등록되지 않는다. 명부의 출처가 파일 이름뿐이므로 파일 이름의 오타는 그대로 명부 이름이 된다. 조사 당시 B안의 단점으로 지적된 내용이며, 이를 걸러 낼 다른 명부가 없으므로 등록 전 관리자 확인과 3-5 표본 열람이 확인 수단이다.

## 6. 바꾸거나 새로 만들 파일

종합의 목록에 반박 검증의 정정을 반영했다. 3-0에서 끝난 부분은 표시했다.

- **`google/SchoolStudentFiles.gs`(새 파일)**: `traceStudentFiles(config, input)`가 `capabilities`·`scan-start`·`scan-step`·`scan-status`·`scan-cancel`·`list`·`copy`를 처리한다. 새 경계 함수, 관리자 재확인, 점검 모드 거부, 복사·검증 뒤 `_trace_blobs` 행 쓰기를 둔다.
- **`google/SchoolStore.gs`**: `traceDispatch`에 `typeof traceStudentFiles === 'function'` 가드로 분기를 넣는다(설치 전이면 `UNKNOWN_OPERATION` → 화면은 "준비 중"). `tracePost`의 쓰기 판정에는 `scan-start`·`scan-step`·`scan-cancel`·`copy`만 넣는다. `traceTables`에 `_trace_student_sources`를 추가하고 `traceTable`이 `student-source/`를 새 시트로, `student-scan/`과 `student-files-state`를 `_trace_jobs`로 보내게 한다. 지금 그대로 쓰면 `_trace_documents`로 간다(`:22`). `_trace_blobs` 행 쓰기를 helper로 분리한다.
- **`lib/trace/student-files.ts`**: 3-0에서 파일 이름 해석, NFC, 분류, 사전 등록 후보까지 끝났다. API zod 스키마와 상태별 화면 문구가 남았다. 종합의 "명부 초안 CSV 생성"은 3-A로 대체돼 만들지 않았다.
- **`app/api/trace/student-files/route.ts`(초안 기반 새 파일)**: GET은 `capabilities`와 `list`(Worker가 분류해 반환), POST는 `scan-*`과 `import`. `writeOrigin`, 세션, `requireAdmin`, 교사 시험판·google 외 저장소 차단, 본문 4000바이트, strict 스키마. `start`는 `{id, year}`만 받는다.
- **`lib/trace/service.ts`**: `importDriveFile(actorId, input)`과 관리자 전용 쓰기 action `detachFile`(감사 기록, 원본 행 `imported` 해제). `view()`에서 비관리자에게 `source`를 뺀다.
- **`lib/trace/model.ts`**: `Attachment.source`는 3-0에서 들어왔다. `Store` 인터페이스에 선택 메서드 `copySource?(input): Promise<{id, sha256, bytes}>`를 더한다.
- **`lib/trace/store.ts`**: `GoogleStore.copySource`가 `rpc('trace.studentFiles', {action:'copy', …})`를 부르고 결과 형태를 검증한다.
- **`app/school/student-drive-import.tsx`(새 파일)**: `capabilities` 표시, 탐색 반복·중단·재개, 상태별 후보 표, `exact` 일괄 선택과 확인 단계, 검토 항목의 수동 지정, 순차 가져오기 재개와 "현재 건 후 중단", 명부에 없는 항목의 묶음 등록 연결. `library-panel.tsx`와 `roster-panel.tsx`, `student-register-panel.tsx`의 반복 패턴을 따른다.
- **`app/school/portal.tsx`**: 관리자 메뉴에 가져오기 화면을 연결한다. 학생부 PDF 탭에 관리자용 "연결 해제" 버튼과 출처 표시를 넣고, 학생·교사·학생 관점 미리보기에서는 숨긴다.
- **`scripts/check-school-settings.mjs`**: `checkGoogleConfig`가 `studentSourceFolderId`를 선택 키로 받아 형식과 "기존 6개 ID와 다름"을 검사한다. 반박 검증에 따르면 `preparePackage`는 비공개 설정 전체를 `TRACE_CONFIG`에 넣으므로(`prepare-school-package.mjs:36-37`) 새 키를 싣기 위해 패키지 스크립트를 고칠 필요는 없다.
- **`scripts/prepare-school-package.mjs`**: 파일 목록에 `SchoolStudentFiles.gs`를 추가한다.
- **`tests/trace-script-harness.mjs`**: 로드 목록에 새 `.gs`를 넣고 `config.studentSourceFolderId`와 TRACE 루트 밖의 가상 원본 트리를 만들 수 있게 한다. REST 목록은 이미 `name`·`parents`를 돌려주므로(`:260-268`) 보강할 필요가 없다. `file()` 생성 함수는 export되지 않지만 `files`·`folders` 맵이 노출돼 있어 `createFolder` 뒤 부모를 바꾸는 방식으로 TRACE 밖 트리를 만들 수 있다.
- **새 테스트 `tests/trace-student-files*.test.mjs`, `tests/trace-student-files-fixture.mjs`**: 순수 분류(3-0에서 `tests/trace-student-files.test.mjs` 병합), Apps Script harness, 서비스 통합(harness 저장소 + `SchoolService`), 라우트 권한. 가상 이름, NFD 변형, 학급 통합 PDF, ` (1)` 사본, 작년 학번 파일, 20MB 초과 파일을 쓴다.
- **`tests/trace-fixture.mjs`**: `MemoryStore`에 가짜 `copySource`.
- **`tests/trace-release.test.mjs`**: 패키지 파일 수 기대값 5 → 6, `SchoolStudentFiles.gs` 포함 확인.
- **`tests/browser/school.test.mjs` 또는 새 브라우저 테스트**: 가져오기 화면 검사(§8 3-3).
- **문서**: `docs/STUDENT_FILES.md`, `docs/DEVELOPMENT_HANDOFF.md`, `docs/ROADMAP.md`, `docs/GOOGLE_SETUP.md`, `docs/SCHOOL_DEPLOYMENT.md`, `README.md:68`, `AGENTS.md`의 `.gs` 목록(조사 시 38행)에 새 설정 키, `setupTraceSchool` 재실행, 여섯 번째 `.gs`, 정확 일치 기준, 해제 기능을 적는다.

## 7. 재사용할 기존 코드

- `SchoolLibrary.gs:86-133` `traceLibraryScan`: 작업 행, 폴더 큐(최대 500), 페이지 20개, `nextPageToken` 커서, `<prefix>-step-<job>-<revision>` 커밋 ID와 CAS, mark 단계. 한 단계의 변경은 최대 22건으로 `traceCommit` 한도 100건 안에 든다. 경계 검사와 `_TRACE 게시본` 폴더 생성은 빼고 쓴다(§4.4).
- `SchoolLibrary.gs:35-46` `traceLibraryDrive`·`traceLibraryFields`·`traceLibrarySource`·`traceLibraryFingerprint`: Drive REST v3 목록·단건 조회와 지문. harness가 REST 목록을 흉내 내므로 DriveApp iterator보다 시험하기 쉽다.
- `SchoolLibrary.gs:155-166` 게시 로직: 대상을 `recordsFolderId`와 `trace-original-<blobId>`로 바꿔 쓴다.
- `SchoolLibrary.gs:3-14, 203` 관리자 재확인과 점검 모드 거부.
- `SchoolLibrary.gs:144-147, 177` 요청별 영수증(`*-op/<actor>_<requestId>` + 입력 digest).
- `SchoolStore.gs:125-139` `putBlob`의 고정 이름 재사용과 `_trace_blobs` 행 쓰기, `:66-93` `traceCommit`의 CAS와 요청 원장.
- `SchoolBackup.gs:3` `traceBackupPrivate`, `SchoolBackup.gs:24` `traceInside`, `SchoolStore.gs:60-61` `traceHashBytes`: 사본의 위치·권한·해시 검증.
- `service.ts:654-711` `attach`(§4.6의 조정 필요), `:713-735` `file`, `:611-619` 감사 행 패턴.
- `lib/trace/student-number.ts:2-14` `parseStudentNumber`.
- `lib/trace/access.ts` `canReadStudent`·`assignedTeachers`: 오연결 시 누가 보게 되는지 계산하는 데 쓴다.
- `app/school/library-panel.tsx:106-120, 176-246`: `requestId` 재사용 재시도, 작업 번호 재개, "현재 묶음 후 중단".
- D1용 참고: `drive.ts:450-475` 경계 검사, `:376-377, 447` 요청 단위 캐시, `:773-865` `copyVerified`. D1을 지원하려면 `DriveConfig`에 원본 범위를 새로 둬야 한다.
- D1 자료실의 서명된 불투명 커서(`app/api/trace/library/route.ts:81-94`, `lib/trace/library-cursor.ts`): Drive `pageToken`을 브라우저에 넘길 때 폴더·조회자에 묶는 방법.
- 시험 도구: `tests/trace-script-harness.mjs`(가짜 DriveApp, `makeCopy`, shared·trashed·version 플래그, `failBatch`·`loseBatch`), `tests/trace-library-fixture.mjs`, `tests/trace-fixture.mjs`, `h.context`의 함수를 바꿔 호출 수를 세는 방식(`tests/trace-library-read-efficiency.test.mjs:6-19`).

## 8. 작업 순서와 완료 기준

순서는 3-0 → 3-1 → 3-2 → 3-3 → (Apps Script 설치·Worker 배포) → 3-4 → 3-4R → 3-5다. 3-1·3-2는 선 테스트와 교차 검토를 거치는 ★ 항목이다([로드맵](ROADMAP.md) §1). 승인 지점은 3-3 뒤의 설치·배포, 3-4의 실자료 접근, 3-4R의 실자료 등록, 3-5의 실자료 복사다.

### 3-0 선행 결정과 순수 분류 로직 — 병합(#8, 2026-09-27)

범위: `lib/trace/student-files.ts`의 파일 이름 해석·NFC·명부 대조 분류·정확 일치 기준과 `Attachment.source`. Apps Script와 화면은 건드리지 않는다.

조사 당시 선 테스트 목록은 다음과 같았다. 구분자 세 가지(공백·붙임·밑줄)의 같은 해석, NFD 이름과 NFC 명부의 정확 일치, 학급 통합 PDF·비PDF·바로가기·Google 문서·20MB 초과의 제외, 이름 불일치의 일괄 선택 제외, 같은 학번 2개·` (1)` 사본·후보 2개의 `duplicate`, 다른 학년도·졸업생·없는 학번의 `no_student`와 졸업생 비노출, 폴더 학년·반 충돌의 `folder_mismatch`, 같은 지문 `imported`와 바뀐 지문 `changed`, 분류 문구에 이름 대신 순번·코드. 명부 초안 CSV 항목은 3-A 결정으로 `preregistrationCandidates`로 바뀌었다.

병합 기록: 선 테스트 17/17 통과, 가상 자료 추가 단언(20MB 경계, 입력 불변성·결정성, 삭제·미지원 우선순위와 중복 제외, 과거 학년도·졸업생 연결 ID 비노출, 잘못된 파일명), lint·typecheck·학교 빌드·산출물 검사 통과([개발 인계](DEVELOPMENT_HANDOFF.md)). 구현은 종합 본문과 두 군데 다르다. 본문의 상태 목록에 없던 `unsupported`를 `excluded`와 나눠 두었고(선 테스트 목록에는 "excluded 또는 unsupported"로 적혀 있었다), 폴더를 읽지 못한 `exact`를 허용하면서 `folderUnknown`으로 센다(§2.3의 2번).

### 3-1 Apps Script `trace.studentFiles`와 harness 테스트 — 소스 구현·로컬 검증 완료

범위: `google/SchoolStudentFiles.gs`(capabilities·scan·list·copy), `SchoolStore.gs`의 분기·쓰기 판정·시트 라우팅·`_trace_blobs` helper, 패키지 목록, `checkGoogleConfig` 선택 키, harness 로드 목록, release 테스트 파일 수. 가상 트리로만 시험한다. §2.3의 1번은 소유자 전용으로 결정했다. 원본·조상 검사는 실패 시 닫으며, 시작 당시 원본 루트를 작업과 개별 원본 행에 기록해 설정 변경으로 과거 원본이 섞이지 않게 한다.

2026-10-02 구현 계약(후속 API의 기준):

- 모든 action은 현재 관리자·활성 상태·인증 버전을 검사한다. `capabilities/list/scan-status`는 읽기이며 쓰기 잠금을 잡지 않는다. `scan-start/scan-step/copy`는 점검 모드에서 거부한다. `scan-cancel`은 잠금을 잡되 점검 모드·루트 변경 뒤에도 취소를 허용하고 다른 작업의 state를 바꾸지 않는다.
- 시작 입력은 `{id, year}`, 진행·상태·취소는 `{id}`, 공개 작업 결과는 `{id, status, stage, year, done}`다. 큐·폴더 이름은 작업 결과에 포함하지 않는다. source 행은 파일별로 저장하며 `rootId`, `configHash`, 학년도 `year`, 하위 폴더 이름 `path`와 ID `pathIds`를 포함한다. 같은 이름의 다른 폴더로 이동해도 감지한다.
- 탐색은 깊이 우선 방식이며 한 step의 전체 하위 항목 20개·폴더 프레임 20개·다음 프레임을 시작하는 시간 예산 1.5초로 제한한다. 시간 예산은 루트 확인·현재 프레임·마지막 재검사를 중단시키는 hard timeout이 아니다. 900개 학생 하위 폴더의 가상 트리에서 완료를 확인했다. 직렬화한 작업·행은 30,000자, 하위 폴더 경로는 8단계로 제한한다. 깊고 넓은 트리나 긴 폴더명·토큰은 30,000자에 닿아 `STORAGE_LIMIT`으로 멈출 수 있다. 자동으로 원본을 바꾸지 않으며 작업 취소 후 범위를 재검토해야 한다. 요청 안의 루트·사전 폴더 검사는 검증된 메타데이터·ACL을 재사용하지만 요청 간 캐시하지 않는다. 모든 파일 I/O 뒤에는 처리한 각 폴더·조상을 캐시 없이 다시 확인한다. 각 자식은 현재 메타데이터·권한·직접 부모를 검사한다. 실제 Drive 지연·메모리 한도 검증은 남아 있다.
- `scan-step` 재호출은 현재 커밋된 다음 페이지를 진행할 수 있다. 원본 행과 진행 상태가 한 배치로 저장되어 **중복 없이 완료 상태로 수렴**하며 동일한 step 응답을 재현하는 계약은 아니다. `scan-start`의 ID 재사용은 학년도와 루트가 같을 때만 허용한다.
- `list {cursor?}`는 `{rows, nextCursor}`(최대 25행)를 반환하며 현재 루트의 행만 보여 준다. 이 관리자 전용 원본 목록을 학생·교사 응답에 그대로 연결하지 않는다.
- `copy {sourceId, fingerprint}`는 `{id, sha256, bytes}`를 반환한다. `id`가 결정적 blobId이며 `traceHashText('student-copy/' + sourceId + '/' + fingerprint)`로 계산한다. 기존 사본도 최신 원본·사본 검사를 통과해야 한다. 구형 원본 행에 경로 ID 등이 빠졌으면 `CONFLICT`로 거부하고 재탐색을 요구한다. 같은 이름의 사본이 여러 개면 임의 선택하지 않고 거부한다. 원본 행·학생 문서·첨부는 여기서 변경하지 않는다.
- `year`는 해당 원본 행을 마지막으로 탐색한 학년도이며 이력 보존 필드가 아니다. 다음 학년도로 재탐색하면 바뀌고 결정적 blobId에는 학년도가 포함되지 않는다. 3-2는 학생·학년도·첨부 연결을 별도로 검증해야 한다. 탐색 중 폴더 내용이 바뀌어 version/modifiedTime이 달라지면 `INVALID_STATE`로 현재 단계를 거부할 수 있으며, 변경이 안정된 뒤 같은 작업의 단계를 재시도한다.
- 원본 루트 설정 변경은 진행 중 작업 재개·상태 조회와 옛 원본의 복사를 거부한다. 옛 작업을 취소한 뒤 새 탐색을 시작한다. 고아 사본은 자동 삭제하지 않는다.
- 배포 패키지는 `.gs` 5개 + `appsscript.json`의 6개 파일과 해시 manifest다. `studentSourceFolderId`는 선택 설정이며 미설정은 기존 기능을 막지 않는다. 설정 저장 후 `setupTrace` → `setupTraceSchool`을 실행해야 요청 설정과 새 시트가 반영된다. 설정·권한 경계·새 시트가 준비되지 않았으면 capabilities는 사용 불가이며 scan-start는 작업 상태를 쓰기 전에 거부한다. `GOOGLE_ERROR`·`DRIVE_ACCESS_CHECK_FAILED` 조회 오류는 capabilities에서 사용 불가로 숨기지 않고 호출자에게 돌려준다. 2026-10-03 승인 보완에서 학생 전용 메타데이터 조회의 HTTP 404는 `MISSING_FILE`로 분류해 capabilities가 사용 불가를 반환하도록 했다. 429·5xx는 `GOOGLE_ERROR`를 유지하고 공통 자료실 래퍼는 바꾸지 않았다. 3-2/3-3은 설정 사용 불가와 재시도 오류를 구분해야 한다. 설치는 이번 로컬 구현과 별개다.

**2026-10-03 승인 보완 (`a778b11`):** 없는 루트의 404 분류, 잘못된 큐 `[null]` 등 즉시 거부, 여러 프레임 테스트의 고정 시계 적용을 마쳤다. 손상 큐는 Drive 조회·진행 상태 저장 전에 `INVALID_STATE`로 거부하며, 별도 시간 예산 만료 검사도 유지한다. 대상 31개·관련 회귀 154개·전체 서버 1082개·화면 55개 검사가 통과했다. Opus 추가 검토 1회는 승인된 세 수정의 차단 결함이 없다고 판정했다. 후속 의견과 처리 상태는 [개발 인계](DEVELOPMENT_HANDOFF.md)에 남긴다. 사후 조상 조회 중복 최적화는 이번 승인 범위에서 제외했고, 시간 예산은 전체 실행 시간 상한이 아니다.

**2026-10-03 최종 가드 보완 (`2e2baa1`):** HTTP 200 메타데이터 본문은 JSON 파싱·객체 형태·요청 ID 정확 일치를 검사한다. 실행 중 작업의 stage·done(0 이상 정수)·markRow(2 이상 정수)는 Drive I/O 전에 검사하고 손상 상태를 즉시 거부한다. 취소는 유지한다. 선 테스트 `835a97f`는 49개 중 4개 통과·45개 실패였고, 구현 후 대상·인접 회귀 **203/203**과 `pnpm check:release`(서버 **1131/1131**, 화면 **55/55**, lint·format·typecheck·세 모드 빌드·학교 산출물 검사, **exit 0**)를 통과했다. 실제 Opus 5.5/medium 추가 검토 1회는 PASS·차단 결함 없음으로 판정했다. [PR #18](https://github.com/yurowa90/researchtrace/pull/18)은 최종 필수 CI SUCCESS 뒤 총괄 판단으로 `748c416`로 main에 병합됐고 병합 main CI도 SUCCESS다. 현재 3-2 API·3-3 화면은 로컬 검증을 마치고 필수 독립 검토를 기다리며, 실제 Google 검증·Apps Script 설치·Worker 배포·실학생 자료 작업은 이 결과에 포함하지 않는다. 배포·Worker 비밀값·실학생 자료·결제는 별도 승인이다.

가상 규모 비교(2026-10-02): 같은 3개 학년 × 10개 반 × 학생별 폴더 30개, PDF 900개에서 `scan-start`부터 완료까지 계수했다.

| 항목 | 첫 보완 `ac6aee1` | 최종 보완 |
|---|---:|---:|
| scan-step 횟수 | 1,009 | 137 |
| 가상 메타데이터 REST GET | 30,525 | 8,970 |
| 가상 목록 REST GET | 964 | 1,008 |
| `assertOwnerOnly` 호출 | 32,545 | 9,246 |

이는 **네트워크 지연 없는 harness의 연산 수**다. `assertOwnerOnly`는 실제 권한 HTTP·페이지 수를 재현하지 않으므로 합계를 실제 HTTP 측정이나 무료 할당량 충족으로 해석하지 않는다. 실제 지연 때문에 한 step이 한 프레임에서 멈출 수 있으며 실시간·쿼터 검증은 3-4에 남는다.

메타데이터·부모·버전 필드와 ACL 조회는 [Google Drive 파일 문서](https://developers.google.com/workspace/drive/api/reference/rest/v3/files)·[권한 조회 문서](https://developers.google.com/workspace/drive/api/reference/rest/v3/permissions/list)를 대조했다. 실제 Google의 상속 권한·소유권 이전·쿼터·실행 시간은 가상 harness 통과만으로 검증되지 않는다.

선 테스트:
- 설정 키가 없으면 `capabilities`가 `available:false`다. 원본 루트가 TRACE 루트 안에 있거나 TRACE 루트를 품으면 사용 불가다.
- 교사·학생·비활성 계정, `credentialVersion` 불일치, 점검 모드에서는 scan과 copy가 `FORBIDDEN` 또는 `CONFLICT`로 거부된다.
- 학년/반 2단계 가상 트리를 탐색하면 파일마다 `student-source` 행과 폴더 경로가 생긴다. 바로가기와 Google 문서는 건너뛰고, TRACE 설정 폴더를 만나면 탐색이 실패한다.
- `scan-start`가 원본 루트 안에 폴더를 만들지 않는다(반박 검증 반영).
- `scan-step` 응답 유실(`loseBatch`) 뒤 같은 step을 다시 불러도 행이 중복되지 않는다. cancel과 status가 동작한다.
- 원본을 휴지통으로 보내거나 이동한 뒤 다시 탐색하면 mark 단계에서 `present=false`가 된다.
- `list`는 관리자에게만 페이지 단위로 답하고 잠금을 잡지 않는다. `scan-step`과 `copy`는 쓰기 목록에 있다.
- `copy`가 성공하면 기록 폴더에 `trace-original-<blobId>`와 `_trace_blobs {driveId, sha256, size}`가 생기고, `trace.getBlob`으로 같은 바이트가 나온다. 원본의 이름·부모·shared 플래그는 바뀌지 않는다.
- 지문 불일치(version 변경), 원본 휴지통, 원본 루트 밖으로 이동, `%PDF` 아님, 20MB 초과, 기록 폴더 공유 상태에서는 복사 전에 거부된다.
- 같은 `blobId`로 다시 요청하거나 응답 유실 뒤 재시도해도 사본은 1개다.
- 패키지 결과에 `.gs`·json 6개와 manifest가 있고 release 테스트 기대값이 6이다.
- 새 파일을 로드하지 않은 harness에서는 `capabilities`가 `UNKNOWN_OPERATION`을 돌려준다.

완료 기준: 새 harness 테스트와 기존 `trace-library`·`trace-school`·백업 테스트 통과, typecheck·lint 통과, 기존 오류 코드만 사용, 로그·오류에 파일명·이름 없음, 실제 Drive 접근 없음.

harness의 한계: 3-1에서 파일별 owners·공유 드라이브·복사 제한·다중 부모·생략된 parents·크기 메타데이터를 표현하고 사본 MIME을 보존하도록 보강했다. 상위 노드를 공유 상태로 바꾸는 거부 검사는 있지만 Google의 실제 ACL 상속·소유권 이전·Drive REST 복사 일관성·체크섬을 재현하지 않는다. 실행 시간·할당량·실제 페이지 토큰도 미측정이다. `loseBatch`는 Sheets batch 응답 유실이며 전체 doPost 네트워크 응답 유실을 직접 흉내 내는 것은 아니다. 3-1 통과는 운영 동작을 보증하지 않으며 3-4·3-5에서 별도 검증한다.

**사본 손상·휴지통 복구:** 이미 인덱스된 사본이 공유·이동·휴지통 상태면 자동 재생성·매핑 교체를 하지 않고 거부한다. 계정 소유자가 기존 사본을 휴지통에서 복원하고 소유자 전용 기록 폴더로 되돌린 뒤 재시도한다. 영구 삭제·바이트 손상으로 원래 사본을 복구할 수 없으면 승인된 백업·복구 절차로 넘어간다. 해결을 위해 시트 행을 지우거나 휴지통을 자동 비우지 않는다. 아직 연결되지 않은 고아 사본의 정리는 별도 결정이다. 현재 백업은 `_trace_jobs`·`_trace_student_sources`를 복사하지 않으며 `_trace_blobs` 전체를 일괄 보존하지 않는다. 학생·졸업생 문서 또는 자료실 판본이 참조하는 사본만 백업한다(`SchoolBackup.gs`의 sources·records·blobs 목록). 따라서 탐색 상태는 다시 만들고, 아직 첨부되지 않은 사본의 복구를 백업이 보장한다고 표시하지 않는다. 이 제외 정책의 소스 확인과 별개로 새 가져오기·복구 왕복은 3-2/3-5에서 확인한다.

사용자 할 일: 없음. Apps Script 설치는 3-3 뒤 배포 묶음에서 한다.

### 3-2 API 연결, 가져오기·해제, 권한 거부 테스트

**진행 상태:** `748c416`에서 분기한 `codex/3-2-student-file-api`. 공식 Opus 5.5/medium 새 print 세션에서 핵심 사례 20개를 제안받아 총괄 분류 후 선 테스트 5개 파일을 `2659bd8`로 커밋했다. 총괄 직접 실행은 **161개 중 78개 통과·83개 실패(exit 1)**이며 미구현 서비스/API/GoogleStore·version 2·list 100·직접 업로드 ID 방어 계약의 실패다. strict lint·Prettier·문법·diff 검사는 통과했다. 제품 `3b988b2`의 소스 구현·로컬 검증을 마쳤다. 대상·인접 415개·복구 사본 ID 유지 1개·서버 1218개·화면 55개와 `check:release` exit 0을 확인했다. 아래는 검토 수정을 포함한 제품 계약이다. Opus API 재검토는 PASS이며 최종 HEAD CI·병합은 PR Checks에서 확인한다. 실제 Google 검증은 아직 수행하지 않았다. 선 테스트와 후검토는 블라인드 연구 감사가 아니다.

**필수 제품 검토 및 부모 병합 (2026-10-04):** PR #19는 최종 HEAD `d9b6c02` CI `37173980489` 성공 후 `34ffd87`로 main에 병합했다.  2026-10-04 공식 Opus 5.5의 API·UI·통합 독립 검토와 수정 재검토 1회에서 API 및 UI/통합 모두 PASS를 받았다. 수정 후 `check:release` exit 0(서버 1245/1245, 화면 67/67, 엄격 lint·format·typecheck, 3종 빌드·Google/D1 산출물 검사)을 확인했다. 최종 HEAD CI와 PR 병합은 아래 링크에서 확인한다. 부모의 수동 연결에서 exact 후보를 다른 학생에게 연결하는 경로와 Conflict 분류를 보완했고 관련 257개 검사를 통과했다. 2026-10-03 21:57 KST의 한도 대기는 과거 기록이며 API·유료·다른 모델 우회 없이 공식 Opus 검토를 재개했다. 수정 후 최종 HEAD CI는 [PR #19 Checks](https://github.com/yurowa90/researchtrace/pull/19/checks)·[PR #20 Checks](https://github.com/yurowa90/researchtrace/pull/20/checks)를 확인한다. 최대 2회 수정·재검토 후 미해결 보고, 부모 먼저 병합 → 자식 main retarget·검사/최종 CI 갱신 → 총괄 판단 병합 순서를 유지한다.

범위: `app/api/trace/student-files/route.ts`, `SchoolService.importDriveFile`·`detachFile`, `GoogleStore.copySource`, `view()`의 `source` 숨김, 실제 GoogleStore와 서명된 Apps Script 가상 하네스를 결합한 통합 테스트. `MemoryStore.copySource` 구현은 범위에 포함하지 않는다.

소스 구현 계약(2026-10-03, 제품 `3b988b2`, 가상 로컬 검증 완료):

- 요청은 중첩 payload 없이 평면 action이다. `import`는 `{action, requestId, sourceId, fingerprint, studentId, year, mode, confirmed?}`, `detach`는 `{action, requestId, studentId, fileId}`를 받는다. 4000바이트·strict 스키마를 유지한다.
- capabilities는 backend version 2를 확인한다. backend `list` 한 페이지의 상한은 100·기본은 25다. GET list는 현재 완료 scan 전체를 수집·분류하며 단일 backend 페이지와 구분한다. 공개 GET의 선택적 `cursor`/`limit`은 입력 형식만 검증하며 응답을 나누지 않는다. 화면 쪽에서 전체 분류 결과를 페이지로 표시한다. source 가져오기도 완료 scan 전체와 snapshot guard를 사용한다.
- 중복 판정에는 재학생과 보관된 졸업 자료를 포함한다. 같은 학생의 이미 연결된 원본은 `unchanged`, 다른 학생에게 연결된 원본은 거부한다. 감사 기록과 백업에 보존되는 영수증을 사용하며 옛 영수증 재시도는 `STALE_REQUEST`로 거부한다.
- detach는 사본을 삭제하지 않는 논리 해제다. 일반 직접 업로드 첨부와 source 행이 없는 기존 첨부도 해제를 명시적으로 허용한다. 백업 복구가 백업 이후 detach 기록까지 보존한다고 가정하거나 그 기록을 새로 만들어 넣지 않는다.
- 직접 업로드의 새 request ID는 UUID로 제한해 Drive 사본의 43자 해시 ID와 이름 공간 충돌을 막는다. 기존 직접 업로드끼리 UUID를 재사용하는 문제는 이번 범위 밖이다.
- 선 테스트 시점의 기존 가상 백업 하네스 `ready → backupCandidate → activate` 성공은 별도 기록이며 그 결과만으로 새 API의 전체 왕복이나 실제 Google 성공으로 확대하지 않는다.
- 복구 blob 바이트 읽기·백업 보관 original-name 호환을 보완했다. size/bytes 충돌 2건은 RED 후 GREEN, 복구 → 해제 → 재연결 때 indexed driveId 유지 1건은 GREEN을 확인했다. source 행이 복구되지 않아도 기존 첨부 근거로 중복을 보존한다.
- 초기 메타데이터는 `getMany`로 묶고 version 2 list snapshot을 사용해 별도 job/capabilities 조회 중복을 줄인다. 가상 900명·900개 source에서 list 22 RPC/44 fetch, import 23 RPC/46 fetch로 확인했으며 실제 Google 성능 통과를 뜻하지 않는다.

추가 호출 예산 선 테스트(`4634f9e`, 기존 RED 161개와 별도): 총괄 작성 `tests/trace-student-import-budget.test.mjs` 2건은 실제 route에 가상 학생 900명·source 900개와 Google POST 302/ContentService GET 전송을 넣는다. source 전체 9페이지·성공 결과·fetch 50회 이하를 단언하며 구현 전 미구현 route로 **2건 RED**다. 2026-10-03 총괄이 대조한 [공식 Workers 제한](https://developers.cloudflare.com/workers/platform/limits/)의 Free 외부 요청 50회에는 리다이렉트 각 hop이 포함된다. 가상 전송 계수와 실제 Google quota·CPU·지연 검증을 구분하며 후자는 미실행이다.

추가 회귀·한계: 총괄의 `8e330aa` 2건은 구현 도중 GREEN이었던 회귀이며 RED로 집계하지 않는다. 900개를 넘는 추가 행·리다이렉트 hop·재시도는 fetch 예산을 늘릴 수 있으므로 50회 이하를 보장하지 않는다. 실제 Google quota·CPU·지연은 미검증이다. 백업 복구는 백업 이후 detach 기록까지 보존하지 않으며 그 기록을 새로 만들어 넣지 않는다.

선 테스트·회귀 계약:

- 비로그인 401, 교사·학생 403, origin 불일치 거부. 교사 시험판·D1 저장소는 GET `available:false`, POST 503.
- 본문 4000바이트 초과와 알 수 없는 필드(`folderId` 등)는 strict 스키마로 거부된다.
- `mode=exact`는 서버 재분류 결과가 `exact`이고 학생이 일치할 때만 성공한다. `name_mismatch` 항목을 `exact`로 보내면 거부된다.
- `mode=manual`은 확인 플래그가 필요하고, 졸업생이나 다른 학년도 학생에게 연결할 수 없다. 서버에서 exact로 판정한 후보를 다른 학생에게 수동 연결할 수 없게 보완했다. folderUnknown의 서버 exact 허용 계약은 유지하되 UI에서는 수동 확인을 요구한다.
- 같은 `requestId` 재시도는 멱등이고, 다른 `requestId`로 같은 원본·학생을 보내도 중복 첨부가 생기지 않는다. 다른 학생에게 이미 연결된 원본은 해제 전까지 거부된다.
- 백업 복구로 원본 행이 사라진 뒤 같은 원본을 다시 가져오면 보존된 `Attachment.source`로 중복을 판정한다. 같은 학생은 `unchanged`, 다른 학생은 거부하며 새 첨부를 만들지 않는다("blobId 하나에 Attachment 하나", 반박 검증 반영).
- 가져오는 도중 명부가 바뀌면 Conflict가 나고, 새로 불러와 재시도하면 성공한다.
- 통합: 가져온 파일을 담당 교사는 `file()`로 열람하고, 미배정 교사와 학생은 404를 받는다. 학생 관점 미리보기의 `files`는 빈 배열이고 교사 응답에는 `source`가 없다.
- 통합: 백업을 실행하면 가져온 원본이 originals에 들어간다.
- `detachFile`은 관리자만 할 수 있다. 감사 행이 생기고, 해제 뒤 교사 열람은 404가 되며 원본 행의 `imported`가 비워진다.
- 점검 모드에서는 import와 detach가 거부된다.

완료 기준: 새 테스트와 기존 `trace-school`·`trace-review-privacy`·`trace-pilot-files`·백업 테스트 통과, typecheck·lint·build 통과, 로그에 고정 코드만 남는지 확인. 분류를 원본 행 전체 기준으로 하는지도 확인한다(§4.2의 덧붙인 점).

사용자 할 일: 없음.

### 3-3 관리자 가져오기 화면과 배포 묶음

**진행 상태 (2026-10-04):** `codex/3-3-student-file-ui`, 동결 부모 `3cde7ca`에서 분기한 [PR #20](https://github.com/yurowa90/researchtrace/pull/20)(base `codex/3-2-student-file-api`). 2026-10-04 공식 Opus 5.5의 API·UI·통합 독립 검토와 수정 재검토 1회에서 API 및 UI/통합 모두 PASS를 받았다. 수정 후 `check:release` exit 0(서버 1245/1245, 화면 67/67, 엄격 lint·format·typecheck, 3종 빌드·Google/D1 산출물 검사)을 확인했다. 최종 HEAD CI와 PR 병합은 아래 링크에서 확인한다. 첫 제품 DTO `d5d5a41`·UI `0c415fa` 뒤 검토 수정 `0c3dfe2`와 부모 수정 `d9b6c02`를 일반 병합했다. 자식은 capabilities의 activeScan으로 새로고침 후 탐색 상태를 복구하고 canResume=false이면 재개 없이 취소만 허용한다. directoryRevision DTO, 졸업/다른 학생에게 이미 연결된 원본의 선택 제외, 큐 명시적 중단·확정 실패와 결과 불명 오류 구분, 최대 20건과 같은 학생의 여러 PDF 별도 확인을 보완한다. 백엔드 대상 99개·화면 회귀 12개를 통과했다. 처음 화면 3건 실패는 버튼 숨김·상태 설명 추가에 맞춘 선택자 수정으로 해결했다. 전체 검사 중 상태 reason의 문자열 타입 오류 1건은 `SOURCE_IMPORTED` 코드로 고친 뒤 위 전체 검사를 다시 통과했다. 수정 후 최종 HEAD CI는 [PR #20 Checks](https://github.com/yurowa90/researchtrace/pull/20/checks)를 정본으로 확인하며 부모 검토·병합 뒤 자식 main retarget·검사/최종 CI를 갱신한다.

**관리자 목록 DTO 보완:** 기존 목록 응답의 import 필수 fingerprint 누락을 확인해 `StudentFileSourceResult` 각 항목에 `source {fingerprint, name, path, bytes}`를 제공하도록 최소 보완한다. 내부 root/config/pathIds·권한·저장 구조는 바꾸지 않는다. 가상 회귀 `tests/trace-student-import-view` 3건은 1pass/2fail → 3pass이며 부모는 동결 유지, 보완은 자식 API·통합 독립 검토에 포함한다. 이 결과는 UI·전체 검사 통과를 뜻하지 않는다.

**첫 검토 전 로컬 검사 (2026-10-03):** 새 브라우저 **8/8**, DTO **3/3**(선 실행1통과2실패), import 회귀 **90/90** 통과. `fnm` 지정 Node의 `pnpm check:release` **exit 0**: 서버 **1221/1221**, 브라우저 **63/63**, 엄격 lint·format·typecheck, 레거시/Google/D1 빌드·Google/D1 산출물 검사 모두 통과했다. 1차 옛 auth mock의 경로 단언에서 발생한 unhandled event·파일 실패는 수정 후 해결했다. 모바일 표 가로 넘침 검사 포함 학교 브라우저 **55/55**도 별도 통과했고 가상 캡처 6장을 생성하고 그중 5장을 직접 확인했다. Google/D1 Wrangler dry-run은 각각 **exit 0**이며 실제 배포·앱 반영은 하지 않았다. manifest 6파일/SHA 검증은 기존 가상 서버 테스트의 결과이며 실제 개인화 패키지 생성·조회는 하지 않았다. 이 결과를 현재 수정 후 최종 통과로 사용하지 않는다.

**현재 UI 계약·한계:** capabilities의 activeScan으로 페이지 새로고침 뒤 탐색을 복구한다. canResume=false인 작업은 재개하지 않고 취소만 제공한다. 탐색 복구와 달리 가져오기 큐·요청 번호는 페이지 메모리에만 남으며 새로고침 후 이어진다고 보장하지 않는다. directoryRevision으로 명부 변경을 확인하고, 보관된 학생/다른 학생에게 연결된 원본은 연결 후보로 제공하지 않는다. 명시적 큐 중단과 확정 실패·결과 불명 오류를 구분하며 같은 학생의 여러 PDF 연결은 별도 확인을 받는다. 가상 900명 list44/import46 fetch는 전송 모방 결과다. 배치 작업의 최대 20건은 시제품 가드이며 실제 Google quota·CPU·실행 시간 통과를 보장하지 않는다. 실제 Google 검증·설치·배포·실자료는 미실행이고 3-4는 아직 승인하지 않았다.

**3-3a 복구 보완 (2026-10-05):** 탐색 409 뒤 capabilities를 다시 조회해 activeScan을 복구한다. 조회 실패 시 알려진 작업 번호와 취소 경로를 유지하고 재개를 잠근 채 다시 확인하도록 안내한다. folderUnknown exact는 서버가 분류한 학생만 지정하되 원본 연결 확인 체크는 별도로 받는다. 학생 ID가 없는 imported 행은 이미 연결됐음을 설명한다. 연결 해제 409 뒤에는 최신 파일·권한·점검 상태를 확인하고 확인 체크와 요청 번호를 새로 받는다. 결과 불명 503·네트워크 실패는 기존 요청 번호로 재시도한다. 선 회귀 4건 RED를 `d5928cb`로 기록했다. 최종 검토·검사 상태는 [로드맵](ROADMAP.md)의 3-3a를 따른다.

**3-3a 검토·검증:** [PR #21](https://github.com/yurowa90/researchtrace/pull/21) · 제품 커밋 `b9737c7`. 공식 Opus 5.5/medium 첫 검토와 수정 재검토 1회 PASS. 첫 전체 로컬 검사 서버1245·화면70 통과, 추가 보완 후 대상 화면15·정적 검사·Google 빌드·dry-run 통과. 마지막 재검토의 비차단 후속은 거절된 새 탐색 번호에 대한 취소 안내(실제 다른 탐색을 취소하지 않으며 ‘다시 확인’으로 복구), 잘못된 서버 응답의 activeScan ID 문자열형 검사 강화, SCRIPT_OUTDATED 등 일부 상태 안내 중복이다. 이번 후보의 차단 결함은 없으며 최종 전체 CI는 항목 PR에서 확인한다.

**남은 한계:** 관리자 `view()`는 source를 유지하므로 직접 등록 여부에 따른 해제 안내는 실제 계약과 일치한다. 오래된 직접 업로드 재시도의 영구 거부가 503으로 보이는 오류 품질 문제는 이번 UI 범위에 포함하지 않았다. 실제 Google 처리량·잠금 시간은 3-5 표본 검증 전까지 미확인이다. 개인화 설치물·Google 산출물·승인 순서는 [배포 후보 준비](IMPORT_RELEASE_PREPARATION.md)를 따른다.

**지원 여부 보완:** D1에서 capabilities가 false이면 PDF 연결 해제 버튼을 숨기는 provider를 추가했다. 탭당 1회 조회하며 미리보기 권한에서는 노출하지 않는다. 역할/예산 예외를 추가하지 않았다.

UI 완료 확인 목록(가상 로컬 전체 검사·Opus 재검토 통과, CI·설치/배포 구분):

- [x] 관리자에게만 메뉴·가져오기·해제 동작을 제공하고 교사·학생·학생 미리보기·교사 시험판의 노출을 막는다.
- [x] capabilities 사용 불가와 조회 오류·재시도·로딩을 구분하고 세션/관점 변경 시 이전 응답·선택·진행 표시가 섞이지 않는다.
- [x] 탐색 시작·취소·재개·새로고침 activeScan 복구와 canResume=false 취소 전용 상태, 완료 scan의 전체 분류 결과·상태별 건수를 표시한다.
- [x] folderUnknown을 제외한 `exact`만 일괄 선택하고 나머지는 수동 확인하며, 졸업/다른 학생 연결 원본 제외·여러 PDF 별도 확인·학년도/지문/명부 변경 거부를 정해진 API로 처리한다.
- [x] 순차 가져오기 중단·같은 작업 번호 재개·응답 유실 재시도·중복 방지·논리 해제를 확인한다.
- [x] 명부에 없는 후보의 묶음 등록은 관리자 검토를 거치며 이름·원본 등 정보를 허용된 화면 밖에 노출하지 않는다.
- [x] 가상 브라우저·관련 회귀·전체 검사·산출물 검사 결과와 API/UI/통합 독립 검토 범위를 각각 기록한다.
- [x] 부모 수정 반영·부모 먼저 병합·자식 main retarget 후 최종 HEAD CI를 확인한다.

한계·승인: 정해진 API를 사용한다. 기존 API 소비에 필요한 최소 DTO 누락 보완은 자식 diff에 명시하고 API·통합 검토에 포함한다. 인증·스키마·저장소 재설계와 새 ★ 선 테스트 생략을 승인한 것이 아니다. 부모의 900명 가상 요청 계수나 3-2 CI는 UI 성공·실제 Google quota/CPU·설치/배포·실학생 자료 검증을 대신하지 않는다. 개인화된 비공개 패키지는 계속 사용자가 직접 만든다. 기존 도구가 지원하는 비밀값 없는 가상 dry-run·일반 manifest 검사는 그 결과 범위만 기록할 수 있다. 실제 패키지 설치·Worker 배포·비밀값·실자료·결제는 별도 승인을 유지한다.

범위: `app/school/student-drive-import.tsx`와 `portal.tsx` 연결. 탐색 반복·중단·재개, 상태별 후보 표, `exact` 일괄 선택과 확인 단계, 검토 항목 수동 지정, 순차 가져오기 재개, 명부에 없는 항목의 묶음 등록 연결, 학생부 PDF 탭의 해제 버튼. 이어서 배포 묶음(패키지 생성, Worker 빌드·dry-run)을 준비한다.

선 테스트(브라우저, 가상 자료):
- 탐색을 시작·중단·재개하면 진행 수와 상태 요약이 맞게 표시된다.
- "정확 일치 선택"은 folderUnknown을 제외한 `exact`만 고른다. 검토 대상은 체크할 수 없거나 개별 지정 화면으로만 간다.
- 가져오기 도중 중단한 뒤 같은 작업 번호로 재개하면 남은 건만 처리된다.
- 명부에 없는 항목을 묶음 등록으로 넘겨 등록하면, 새로고침한 미리보기에서 해당 항목이 `exact`로 바뀐다. (조사 당시에는 "명부 초안 CSV를 내려받아 가상 이메일·생년월일을 채우면 명부 일괄 등록을 통과한다"였고 3-A로 바뀌었다.)
- 교사·학생·학생 관점 미리보기에서 가져오기 메뉴와 해제 버튼이 보이지 않는다.
- `capabilities`가 거짓이면 "준비 중" 안내와 직접 등록 안내만 보인다.

완료 기준: 브라우저 테스트 통과, `pnpm check:release` 범위(lint·format·typecheck·test·build·build:school·산출물 검사·e2e) 통과. 패키지는 사용자가 `work/` 아래에 직접 만들고, 에이전트는 manifest의 파일 목록과 해시만 확인한다.

사용자 할 일: Apps Script 설치(§9의 2~4)와 Worker 배포를 각각 승인한다. 로컬 테스트나 커밋만으로 배포 완료로 보지 않는다.

### 3-4 실제 폴더 미리보기 (읽기만, 사용자 입회)

범위: 운영 사이트에서 관리자가 직접 `capabilities`를 확인하고 탐색을 실행해 미리보기 표를 본다. 복사는 하지 않는다. 에이전트는 실제 목록을 보지 않고 관리자가 알려 준 상태별 건수, 단계 소요 시간, 오류 코드만 받는다.

선행: 3-1~3-3 테스트가 배포본과 같은 커밋에서 통과했고, `capabilities`가 `available:true`다.

완료 기준: 탐색이 complete로 끝난다. 상태별 건수(`exact`, `name_mismatch`, `no_student`, `duplicate`, `folder_mismatch`, `excluded`, `unsupported`)가 사용자가 예상한 규모와 맞는다. `scan-step` 한 번이 55초보다 충분히 짧다. 학급 통합 PDF는 모두 `excluded`다. 실자료 복사나 학생 문서 변경은 없다. 반박 검증의 권고에 따라 폴더 이름 해석에 실패한 건수(`folderUnknown`)를 따로 센다. NFD 파일명 수와 PDF 크기 합계도 이 단계에서 건수·합계로만 확인한다(§11).

사용자 할 일: 실자료 접근을 승인하고 입회한다. 관리자 화면에서 탐색을 실행하고 건수만 에이전트에게 전한다. 원본 폴더의 소유·공유 상태를 다시 확인한다.

### 3-4R 명부에 없는 학생 묶음 등록 (관리자 직접)

범위: 3-4 미리보기의 `no_student` 항목 가운데 실제 재학생을 3-3 화면에서 묶음 등록(`registerStudents`)으로 넣고 미리보기를 다시 계산한다. 학급 그룹은 묶음 등록이 학번으로 만들고 담당 교사는 관리자가 배정한다. 조사 당시 범위였던 "명부 초안 CSV 내려받기 → 이메일·생년월일 보완 → 기존 명부 일괄 등록"은 3-A로 대체됐다.

선행: 명부에 없는 항목 → 묶음 등록 → `exact` 전환의 브라우저 테스트가 개발 단계에서 통과했다. 3-A2(Apps Script 설치 포함)와 3-A3이 배포돼 있다.

완료 기준: `no_student` 가운데 실제 재학생이 모두 등록돼 `exact`로 바뀐다. 남은 `no_student`는 전학·오타 등 사유를 관리자가 확인한다. 등록 뒤 결과 폴더에 명단 JSON이 쌓였는지 관리자가 건수로 확인한다(§10, 3-P 연기 상태).

사용자 할 일: 등록을 직접 실행한다. 실제 명단을 채팅에 붙여 넣지 않는다. 학생 로그인이 필요할 때 학급 단위 키 발급과 쪽지 인쇄를 한다.

### 3-5 검토된 선택 항목만 실제 복사 (단계적)

범위: 먼저 한 학급만 `exact` 일괄 선택으로 가져온다. 담당 교사 화면에서 열람해 표본 PDF 내용이 학생과 맞는지 확인한 뒤 나머지 학급으로 넓힌다. 검토 대상은 관리자가 개별 지정한다. 방과 후처럼 사용량이 적은 시간에 실행한다.

선행: `detachFile`이 배포돼 있고 표본 1건으로 해제·재연결을 확인했다. 권장 선행은 로드맵 1-1로 15~20MB PDF의 교사 열람이 가능한지 확인하는 것이다.

완료 기준: 선택한 항목만 연결되고 중복 연결은 0건이다. 실패 건은 오류 코드와 함께 재개 목록에 남는다. 담당 교사 열람 성공과 학생 차단을 확인한다. 건당 소요 시간과 쓰기 잠금 대기 오류(다른 사용자 저장 실패) 여부를 기록한다. 가져온 뒤 백업을 실행해 originals에 포함되는지 확인한다. 불일치·중복·`changed` 항목은 자동 확정되지 않았다.

사용자 할 일: 실자료 복사를 승인하고, 한 학급 표본을 확인한 뒤 확대 여부를 정한다. 검토 항목을 수동으로 지정한다. 복사 뒤 백업을 실행하고 Drive 용량을 확인한다.

### 로드맵 1-1(PDF 전송 측정)과의 관계

가져오기는 Google 안에서 복사하므로 Worker CPU를 쓰지 않지만, 교사 열람은 원문 전체가 base64로 Worker를 지난다(`store.ts:317-323`). Google 경로의 `putBlob`·`getBlob`은 Worker 안에서 파일 전체의 SHA-256과 base64 변환을 하고, 열람 때는 해시를 두 번 계산한다(store와 service). Google 경로의 CPU 초과 여부는 측정하지 않았다. D1 시험 Worker에서는 15MB PDF가 업로드 546ms, 첫 다운로드 895ms를 썼고, 재다운로드는 515ms에서 `exceededCpu`·HTTP 503으로 끊겼다(`docs/IMPLEMENTATION_ACCEPTANCE.md:71, 73`). 무료 한도는 요청당 CPU 10ms, 메모리 128MB, 외부 요청 50회로 기록돼 있다(`docs/D1_DEVELOPMENT.md:81`). 1-1이 끝나지 않은 채 3-5를 하면 가져온 대용량 PDF를 교사가 열지 못할 수 있다. 그래서 종합은 1-1을 3-0과 병행해 3-5 전에 끝내라고 권했다(§2.3의 5번). 초안 조사는 측정값으로 한도나 전송 구조를 정하는 로드맵 1-2(사용자 결정)도 함께 선행 후보로 꼽았다.

## 9. 계정 소유자·관리자가 직접 할 일

1. **원본 폴더 확인**: Drive 화면에서 원본 최상위 폴더의 소유 계정, 위치(내 드라이브·공유 드라이브), 공유 여부를 확인하고 예/아니오로만 알려 준다. 폴더 ID·파일명·학생 이름은 채팅에 적지 않는다. (2026-09-26에 같은 계정·내 드라이브·소유자 전용으로 확인됐다. 3-4 전에 다시 확인한다.)
2. **비공개 설정 수정**: `work/` 아래 비공개 Google 설정 파일에 `studentSourceFolderId`를 직접 넣는다(에이전트는 `work/`를 열지 않는다). 이어서 `pnpm prepare:school --config <비공개 설정> --output work/<새 폴더>`로 새 설치 패키지를 만든다.
3. **Apps Script 설치(계정 소유자)**: 데이터 시트에 연결된 Apps Script 프로젝트에서 바뀐 파일을 교체하고 `SchoolStudentFiles.gs`를 새로 추가한다. 아직 설치하지 않은 변경분(조사 당시 2026-09-26 패키지, 이후 3-A2의 `SchoolBackup.gs` 변경)이 함께 들어가므로 같이 검토한다. `setupTrace`를 실행하고(doPost는 Script Properties만 읽으므로 새 키를 적용하려면 반드시 필요, `Code.gs:30, 45`), 권한 범위가 바뀌었다고 나오면 다시 승인한다. `setupTraceSchool`을 실행해 `_trace_student_sources` 탭을 만든다(없으면 `NOT_CONFIGURED`, `SchoolStore.gs:24-27`).
4. **웹 앱 갱신**: 새 배포를 만들지 말고 기존 웹 앱 배포를 "새 버전"으로 갱신해 `/exec` 주소를 유지한다. 새 배포를 만들면 주소가 바뀌어 사이트 연결이 끊긴다.
5. **Worker 배포**: 승인한 커밋으로 Google 학교 Worker를 빌드·배포하고, 가져오기 화면의 `capabilities`가 "사용 가능"으로 바뀌는지 확인한다. Worker만 배포하면 계속 "준비 중"이다.
6. **3-4 입회**: 관리자 화면에서 탐색을 실행하고 상태별 건수, 소요 시간, 오류 코드만 에이전트에게 전한다.
7. **명부 보완(3-4R)**: 가져오기 화면에서 명부에 없는 학생을 묶음 등록한다. 학생 로그인이 필요해지면 학급 단위로 키를 발급하고 쪽지를 인쇄한다. 1학년 명부는 출처를 정한 뒤 묶음 등록 화면에서 넣는다(§2.3의 7번).
8. **학급 그룹과 담당 교사**: 묶음 등록이 만든 학급 그룹에 관리자 화면에서 담당 교사를 배정한다. 교사 배정을 추정해 자동으로 넣지 않는다.
9. **3-5 실행**: 방과 후에 한 학급을 `exact` 일괄 선택으로 가져오고, 담당 교사 계정으로 열람해 표본 PDF 내용을 확인한다. 이상이 없으면 넓힌다. 불일치·중복 항목은 개별 지정하거나 원본 파일 이름을 바로잡은 뒤 다시 탐색한다.
10. **가져오기 뒤**: 백업을 실행하고 Drive 저장 용량(원본 + 보관본 + 백업)을 확인한다.

## 10. 위험

**오연결 피해.** 파일이 다른 학생에게 연결되면 그 학생의 현재 그룹 담당 교사와 전교 조회 교사가 다른 학생의 학생부 원문(성적·출결·행동특성 등)을 보게 된다(`access.ts:9-19`). 정작 해당 학생의 담당 교사에게는 자료가 없어 상담·모의평가가 잘못된 근거로 진행되고, 오연결은 백업에도 그대로 전파된다. 조사 당시 해제 기능이 없었으므로 `detachFile`을 3-5보다 먼저 배포하고 한 학급 표본 뒤 확대한다. 오연결 경로로는 학급 통합 PDF 오인, 파일 이름 오타나 다른 학생 파일을 복사해 이름만 바꾼 경우, 작년 폴더·작년 학번 파일 혼입(학번 재사용), 동명이인, ` (1)` 같은 중복 파일, NFD 정규화 불일치, 전학·미등록 학생이 꼽혔다.

**파일 이름만으로 판단하는 한계.** 파일 이름과 PDF 본문이 다르면 감지하지 못한다. 조사 당시에는 본문 분석이 요구사항 밖이어서 표본 열람만이 보완책이었다. 2026-09-26 결정으로 내용 추출이 범위에 들어왔고, [PDF 내용 추출 설계](PDF_EXTRACTION.md) §11.2는 PDF 속 성명과 해당 학년 반·번호를 연결 학생과 대조하는 대책을 둔다. 다만 추출은 연결 뒤의 단계라 3-5 시점에는 여전히 표본 열람이 확인 수단이다.

**원본 경계.** §4.4. 원본 루트를 브라우저 입력으로 받거나 부모 체인 검사를 빼면 소유자 Drive의 임의 파일을 학생에게 연결할 수 있다.

**원본 공유·위치 (2026-09-26 확인으로 줄어듦).** 원본이 담임과 공유되거나 공유 드라이브·다른 계정 소유이면 기존 소유자 전용 검사가 전부 실패하거나, 목록 호출이 `supportsAllDrives`·`includeItemsFromAllDrives` 없이 파일을 빠뜨릴 수 있다(`SchoolLibrary.gs:35-40`, 추측). 같은 계정·내 드라이브·소유자 전용으로 확인돼 이 위험은 줄었지만, 뒤에 원본을 공유하면 §4.4의 선택에 따라 탐색이 실패하거나 바꿔치기 여지가 생긴다.

**한글 정규화 (추측).** macOS에서 올린 파일 이름은 NFD일 수 있다. 3-0과 묶음 등록은 NFC로 맞추지만, 실제 파일의 NFD 여부는 3-4에서 이름을 출력하지 않고 `name !== name.normalize('NFC')`인 개수만 세어 확인한다.

**처리 시간과 잠금 (추정).** 가져오기는 건당 Worker RPC 3회(`getMany`, `copy`, 커밋)이고 doPost는 정상일 때 대체로 2~5초다(`docs/IMPLEMENTATION_ACCEPTANCE.md:178`). 복사·해시 시간이 더해지면 600건 안팎에 1~3시간이 걸릴 수 있다(종합 추정). 제약 조사는 300~900개를 RPC당 1개, 개당 2~5초로 잡아 쓰기 잠금 점유를 약 10~75분으로 추정했다(55초 시간 초과와 재시도 제외). `copy`가 학교 전체의 쓰기 잠금을 잡는 동안 다른 사용자의 저장은 20초를 기다린 뒤 실패할 수 있다(`SchoolStore.gs:150-155`). 제약 조사는 점검 시간이나 방과 후에 실행하고 한 단계의 처리량을 바이트 기준으로 제한하자고 했다. 대안으로 복사·검증은 이름 기반 멱등 처리로 잠금 밖에서 하고 행 쓰기와 CAS만 잠금 안에서 하는 방식이 제시됐으나, 동시 요청이 사본을 중복으로 만들 수 있어 잠금 안에서 다시 확인해야 한다(설계 추정, §2.3의 9번). 3-5 표본에서 잰 뒤 필요하면 학급 단위 묶음 복사로 바꾼다. Apps Script 시간 기반 트리거로 Google 안에서 끝까지 처리하는 방식도 거론됐으나, 자료실 운영 정책은 예약 작업을 설치하지 않는 것이다(`docs/SCHOOL_DEPLOYMENT.md:58`).

**탐색 단계 시간 (추정).** Apps Script `scan-step`에는 경과 시간 점검, 백오프, 할당량 오류 구분이 없고 페이지 크기로만 작업량을 제한한다. 경계 검사가 조상마다 권한 조회 UrlFetch를 하면 학년/반 2단계 구조에서 파일당 약 7회, 20개 페이지에 약 140회가 될 수 있어 Worker의 55초 제한(`store.ts:150`)을 넘길 수 있다. 이 경우 브라우저에는 오류가 보여도 Apps Script는 계속 실행돼 커밋할 수 있다. CAS가 있어 재시도는 안전하다.

**Apps Script 할당량 (추정, 외부 문서 확인 필요).** 900개 규모에서는 일일 UrlFetch 할당량에 다가갈 수 있다. 소진되면 작업이 중간에 멈추므로 다음 날 이어서 할 수 있어야 한다.

**Apps Script 메모리 (추정).** 게시 방식의 복사는 원본과 사본에 `getBlob().getBytes()`를 한 번씩 한다(`SchoolLibrary.gs:159, 164`). 20MB에 가까운 파일에서의 안정성은 검증되지 않았다.

**응답 유실.** Google 연결은 간헐적인 404와 55초 시간 초과를 보인 기록이 있다(`docs/STORAGE_RELIABILITY_DECISION.md:8`). §4.5의 결정적 `blobId`와 기존 `_trace_blobs` 확인으로 수동 재시도가 멱등이어야 한다.

**고아 사본.** §4.5. 정리 절차가 따로 필요하다.

**가져오기 중 명부 변경.** 학교 전체 명부·그룹이 `directory` 문서 하나에 있고 가져오기 커밋이 그 revision을 가드로 쓰므로, 가져오는 동안 명부나 그룹을 바꾸면 Conflict가 연달아 난다(`service.ts:703-707`).

**명부 사본 누적 (코드 기반 추정).** `directory`가 30,000자를 넘으면 쓸 때마다 명단 전체(이름·학번 등)가 든 JSON이 결과 폴더에 새로 생기고, 이를 정리하는 코드가 없다(`SchoolStore.gs:53-58`, `setTrashed` 검색 결과 없음). 학생당 약 400바이트로 가정하면 70~80명쯤에서 30KB를 넘는다(추측). 조사 당시 행마다 `register`를 부르던 구조에서는 수백 개가 쌓일 수 있었다. 3-A3의 묶음 등록은 요청 한 번에 명부를 한 번만 쓰므로 사본 수가 요청 수로 줄지만 구조는 그대로다. 수정은 3-P로 분리돼 2026-09-27 결정으로 학생 테스트 뒤로 미뤄졌다. 3-4R 전에 현재 `directory` 크기를 확인한다. `directory` 한 문서의 1MB 상한(`SchoolStore.gs:52`)은 같은 가정으로 수천 명까지 버틴다(추측).

**열람 CPU.** §8의 1-1 항목.

**실명 노출 경로.** §4.7.

**배포 불일치.** Worker만 배포하면 `capabilities`가 계속 "준비 중"이다. Apps Script는 파일 교체, `setupTrace`, `setupTraceSchool`, 기존 웹 앱 배포의 새 버전 갱신이 모두 필요하다. 아직 설치하지 않은 변경분도 같은 패키지에 들어간다.

**용량 (추정).** 원본과 보관본이 함께 남고 백업 한 벌이 더 생긴다. 문서의 추정은 학생부 900명 × 45MB ≈ 40.5GB, 백업 포함 약 81GB다(`docs/SCHOOL_DEPLOYMENT.md:69`). 최악의 경우(15MB × 900) 보관본만 13.5GB, 백업까지 약 27GB가 더 든다. 실제 파일 크기는 확인하지 않았다. 복사 도중 Drive 용량이 바닥나면 부분 실패로 이어진다. Drive 구독은 API 한도나 Worker CPU를 늘려 주지 않는다.

**졸업생·학번 재사용.** 원본 폴더에 작년 졸업생 파일이 섞여 있으면 같은 학번의 현재 학생과 이어질 수 있어 이름 대조가 필수다. 후보 화면과 오류 응답은 관리자 전용으로 둬 졸업생의 존재가 드러나지 않게 한다.

**그룹 자동 배정.** 폴더 구조로 학급 그룹을 만드는 것은 괜찮지만 담당 교사를 추정해 넣으면 권한 오부여가 된다.

**정책 해석.** 조사 당시 "하나하나 넣지 않기"라는 사용자 바람과 "불일치·중복 자동 확정 금지", "전체 자동 등록 금지" 문구가 부딪칠 수 있어 확인이 필요했다. 2026-09-26 결정으로 정확 일치 일괄 연결이 정책 안에 들어왔다.

**harness 한계.** §8의 3-1 항목.

## 11. 확인이 필요한 사항과 확인할 사람

- **원본 폴더 이름 형식(학년·반 표기)**: 저장소에 기록이 없어 반박 검증이 확인 불가로 판정했다. 실제 폴더를 보지 않으면 폴더 해석이 맞는지 알 수 없다. 사용자가 3-4 입회 때 `folderUnknown`·`folder_mismatch` 건수로 확인한다.
- **파일 이름의 구분자 형식과 NFD 여부, 괄호·추가 표기**: 사용자가 3-4에서 이름을 노출하지 않는 건수로 확인한다.
- **PDF 크기 분포와 총량, 소유자 계정 Drive 용량**: 사용자(관리자)가 3-4의 합계와 Drive 화면으로 확인한다.
- **Apps Script 일일 UrlFetch·Drive 복사·동시 실행 한도**: 네트워크 금지로 공식 문서를 보지 못했다. 다음 개발 담당이 `docs/GOOGLE_SETUP.md:31`의 링크로 확인하고, 3-5에서 실측한다.
- **Google 학교 Worker의 요청 로그(Workers Logs) 설정**: 저장소에서 확인되지 않는다(D1 미리보기 산출물만 observability를 끈다, `scripts/prepare-d1-preview.mjs:166`). 켜져 있으면 기존 직접 등록의 URL 쿼리(`name=`)에 실명 파일명이 기록될 수 있다(추정). 사용자가 Cloudflare 대시보드에서 확인한다.
- **원본 복사 가능 여부**: 교육청 도메인 정책 때문에 소유자 계정이 원본을 복사하지 못할 수 있고, 원본에 다운로드·복사 금지 설정이 걸려 있으면 `makeCopy`가 실패할 수 있다는 지적이 있었다(둘 다 추측). 원본과 TRACE가 같은 계정으로 확인돼 가능성은 낮지만, 사용자가 3-5 첫 표본에서 확인한다.
- **Drive `sha256Checksum` 메타데이터**: D1에서 바이트를 내려받지 않고 해시를 확인하는 데 쓸 수 있다는 의견이 있었으나, 필드의 존재와 표기는 외부 지식에 근거한 추측이다. D1을 대상에 넣기로 할 때 확인한다.

## 12. 조사 중 발견한 문서·인용 불일치

- `docs/STUDENT_FILES.md:12`의 표는 "API 진입점 초안만 존재한다"고 적었지만 같은 문서 40행과 커밋 `0535ed2`는 초안이 제거됐다고 기록한다(반박 검증 확인). 2026-10-01 현재도 그대로다.
- `README.md:13`은 최신 학교 코드가 `codex/researchtrace-stabilization` 브랜치에 있다고 적고 있다(명부 조사). PR #1 병합 뒤로 기준은 `main`이며, 2026-10-01 현재도 문구가 남아 있다.
- 제약 조사 에이전트는 자기 세션에 주입된 `AGENTS.md`와 디스크의 `AGENTS.md`가 다르다고 기록했다. 원인은 기록에 없고, 그 에이전트가 인용한 `AGENTS.md` 줄 번호는 디스크 파일 기준이다.
- 종합의 인용 가운데 쓰기 action 목록에서 `maintenance`(`service.ts:644`)가 빠졌고, B안 인용 두 곳이 잘못됐다(§5). 결론은 바뀌지 않는다.

## 원본 기록

- 로컬 보관: `work/design-archive-20260926/wf_5647bc8c-874.journal.jsonl`(Git 제외, 이 컴퓨터에만 있음). JSON Lines 형식이며 `{"type":"result"}` 줄 8개가 분야별 조사 6개, 종합 1개(`architecture`·`rosterOptions`·`components`·`reuse`·`steps`·`risks`·`userDecisions`·`manualUserSteps`·`keyClaims`), 반박 검증 1개(`checked`·`corrections`)의 결과다. 나머지 줄은 실행 시작 기록이다.
- 관련 문서: [제품 요구사항 §7](PRODUCT_REQUIREMENTS.md), [학생부 PDF 안내](STUDENT_FILES.md), [학생 아이디 로그인 설계](STUDENT_ID_LOGIN.md), [PDF 내용 추출 설계](PDF_EXTRACTION.md), [로드맵 3단계·1단계](ROADMAP.md), [개발 인계 §4.2](DEVELOPMENT_HANDOFF.md), [Google 설정](GOOGLE_SETUP.md), [학교 배포](SCHOOL_DEPLOYMENT.md).
