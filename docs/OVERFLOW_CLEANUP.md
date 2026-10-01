# Google 저장소 넘침 사본 정리 설계 (로드맵 3-P)

기준일: 설계 조사 2026-09-26, 문서화 2026-10-01.

상태: **설계 기록이며 구현·배포 상태가 아니다.** 2026-09-27 사용자 결정으로 학생 테스트 뒤로 미뤘다([로드맵](ROADMAP.md) 3단계 표의 3-P).

근거: 2026-09-26 설계 조사. 코드 조사 4건(넘침 값의 생성·해석 지점, 쓰기 경로와 원자성, 백업·복구·이력의 참조 여부, D1 비교와 테스트 하니스) → 종합 설계 1건 → 반박 검증 1건으로 에이전트 6개가 참여했다. 반박 검증이 틀렸다고 판정한 주장은 바로잡은 쪽으로 적었다. 원본 기록에는 커밋 해시가 없다. 조사일의 `main`은 a82978f였고, 원본이 인용한 `google/SchoolStore.gs`·`google/SchoolBackup.gs` 줄 번호가 a82978f와 맞는 것을 문서화 때 확인했다. 그래서 이 문서의 `파일:줄`은 따로 밝히지 않으면 a82978f 기준이다. 사본 누적은 가상 자료로 메모리 안의 테스트 하니스에서 재현했고, 실제 Google Drive·운영 자료에는 접근하지 않았다. 측정하지 않은 수치는 "(추정)", Google 일반 동작에 기댄 내용은 "(미검증)"으로 표시한다.

a82978f 이후 `main`(119ae96)의 변화: `google/SchoolStore.gs`는 기준선(ef689a6) 이후 바뀌지 않았다. `google/SchoolBackup.gs`는 3-A2에서 181행과 197~199행을 같은 줄 수로 고치고 끝에 함수를 덧붙였을 뿐이라 이 문서가 인용하는 줄 번호는 그대로다. `lib/trace/service.ts`·`auth.ts`·`model.ts`는 3-A로 줄 번호가 달라졌다. 영향을 주는 변화는 해당 절에 한 줄씩 덧붙였다.

## 1. 사용자 결정과 남은 정책 결정

**2026-09-27 — 3-P를 학생 테스트 뒤로 미룬다.** 참조 판정이 한 번만 틀려도 명부(`directory`) 넘침 파일이 휴지통으로 가고, 그러면 로그인·학교 화면·백업이 모두 멈출 수 있다(§3.2). 그래서 운영 설치 전에 가상 자료만 있는 별도 Google 계정에서 전체 주기를 먼저 검증한다(§10). 원본 설계는 이 스테이징을 "권장"으로 두었으나 이 결정으로 선행 조건이 됐다. 결정과 함께 정리한 사실이 하나 더 있다. 같은 날 병합된 3-A3 학생 묶음 등록(`registerStudents`)은 명부를 요청 한 번에 한 번만 쓰므로, 학생을 등록할 때 생기는 명부 사본은 학생 수만큼에서 요청 한 번에 하나로 줄었다. 다만 교사와 옛 이메일 학생을 등록하는 CSV 명부 패널은 지금도 행마다 명부를 쓴다(§2.4).

로드맵 3-P의 범위는 큰 문서를 저장할 때 결과 폴더에 명단 사본이 쌓이는 문제를 고치는 것(`traceEncode`의 `@blob` 파일 정리)이고, 이미 쌓인 사본은 개수 점검 도구만 둔다. 아래 설계도 첫 배포에는 읽기 전용 점검만 쓰고, 실제 정리는 점검 결과를 본 뒤 따로 승인받는다.

정하지 않은 정책은 다음과 같다. 모두 소유자(사용자)가 정한다.

- 휴지통 이동만 할지, 영구 삭제까지 할지. 영구 삭제라면 누가 승인하고 어떤 백업을 확인한 뒤 진행할지.
- 유예 시간 G(권장 24시간, §4.5).
- 감사·분쟁 대응에 옛 명부나 학생 문서의 과거 판이 필요한지. 코드에는 과거 상태를 읽는 경로가 없고 `audit/`는 행위 메타데이터만 저장한다(`lib/trace/service.ts:611-618`).
- 백업 폴더(metadata part 파일)와 복구 연습 폴더의 개인정보 사본 보존 기한.
- 휴지통 이동과 격리 폴더 이동 가운데 무엇을 쓸지(§6).
- 삭제한 학생 정보가 휴지통·백업·버전 기록에 남는 기간이 학교의 개인정보 파기 기준에 맞는지. 원본 조사는 이를 정책 문제로만 다뤘고 법령은 검토하지 않았다. 학교 개인정보 보호 담당자에게 확인받는다(문서화 때 덧붙인 항목).

## 2. 문제와 원인

### 2.1 사본이 쌓이는 경로

넘침 파일을 불변 객체로 설계하면서 수명 관리를 정하지 않은 것이 원인이다.

`traceEncode`(`google/SchoolStore.gs:50-59`)는 값을 JSON으로 바꾼 길이가 30,000자 이하면 셀에 그대로 넣고, 1MiB를 넘으면 `STORAGE_LIMIT`로 거부한다(52행). 그 사이이면 호출할 때마다 결과 폴더(`config.resultsFolderId`)에 `trace-document-<UUID>.json`을 새로 만들고(56행) 셀에는 `@blob:<파일 ID>`만 남긴다(58행). 같은 값이어도 재사용하지 않으며, 파일 내용은 `JSON.stringify(value)`뿐이라 키·해시 같은 메타데이터가 없다. 읽는 쪽 `traceDecode`(35-43행)도 폴더 경로·소유자 전용 권한·단일 부모·휴지통 여부만 확인하고 내용의 해시나 키는 대조하지 않는다. 그래서 파일만 보고는 어느 키의 파일인지 알 수 없고, 고아인지는 참조를 전수 조사해야만 판정할 수 있다.

호출하는 곳은 `traceCommit` 안의 `put()`(80-88행) 하나다. `traceCommit`은 요청 형식 검사와 요청 원장 조회(67-70행) → 바뀌는 키마다 `traceRead`로 현재 값을 읽는 CAS 검사(72-78행) → `put()` 루프에서 새 파일 생성과 요청 목록 구성(79-89행) → Sheets `batchUpdate` 한 번(92행) 순서로 돈다. `put()`은 A열에서 행 위치만 찾아 덮어쓰며, 덮어쓰기 전 셀 원문(`@blob:<옛 ID>`)은 읽지도 보관하지도 않는다.

주석(90-91행 "Drive overflow files are immutable")과 `docs/SCHOOL_DEPLOYMENT.md:32`의 "불변 JSON"은 파일을 바꾸지 않는다는 것만 정했다. 참조를 잃은 파일을 누가 언제 치우는지는 어디에도 없다. `google/` 전체에서 `setTrashed`·`removeFile`·삭제 호출은 0건이다(`SchoolLibrary.gs`의 `trashed`는 조회 필드뿐). 그래서 같은 키를 다시 쓸 때마다 이전 판 파일이 고아로 남는다.

배치 실패로도 고아가 생긴다. 실패 뒤 상태는 세 가지다.

- `put()` 루프 중 실패(뒤쪽 변경의 1MiB 초과, Drive 오류, `traceWithin` 실패, 실행 시간 초과): 먼저 만든 새 파일만 고아가 된다. 행과 원장은 그대로이고 옛 파일은 계속 참조된다. 크기 검사가 `traceEncode` 안에 있어 모든 변경을 미리 검사하지 않는다.
- 반영되지 않은 batch 실패: 새 파일 전부가 고아가 된다.
- 반영됐는데 200이 아닌 응답이나 예외(테스트 하니스의 `loseBatch`): 행은 새 파일을 가리키고 옛 파일은 참조를 잃으며 Worker는 `GOOGLE_ERROR`를 받는다. 실제 Google에서 이런 응답이 오는지는 하니스 모델일 뿐 실측하지 않았다.

Apps Script는 둘째와 셋째를 구분하지 못한다(`google/Code.gs:67-74`).

Worker 재시도도 고아를 만들 수 있다. `GoogleStore.rpc`는 `trace.commit` 데이터를 JSON 스냅숏으로 고정해 두고, content 단계(Apps Script가 302로 응답을 넘긴 뒤 결과를 GET하는 단계)의 `TemporaryStorageError`에서만 같은 id·같은 변경으로 한 번 재시도한다(`lib/trace/store.ts:152-163, 270-279`). 초기 POST 실패와 명시적 브리지 코드는 재시도하지 않는다. 첫 시도가 반영됐으면 원장에서 바로 `{committed:true}`를 돌려줘 새 파일이 생기지 않는다(`SchoolStore.gs:69-70`). 반영되지 않았으면 `put()`이 다시 돌아 새 파일이 생기고, 첫 시도의 파일은 고아가 된다. `CONFLICT`는 파일 생성 전(76-77행)에 나므로 충돌 뒤 새 id로 다시 시도하는 반복(`lib/trace/pilot-feedback.ts:81` 등)은 고아를 만들지 않는다.

### 2.2 가상 하니스 재현

`tests/trace-script-harness.mjs`의 `traceHarness()`를 `node --input-type=module -e`로 메모리에서만 실행했다(파일 생성 없음). 조사 단계와 반박 검증이 순서를 조금 달리해 두 번 재현했고 결론은 같았다.

반박 검증(fnm Node 24.19.0, `review-benchmarks` 키에 가상 31,000자 값)의 결과는 이렇다. 같은 키를 두 번 쓰면 파일 2개 가운데 1개만 참조된다. 이어서 `failBatch` 상태로 다시 쓰면 `GOOGLE_ERROR`가 나고 파일이 3개가 되며 옛 값은 그대로 읽힌다. `loseBatch` 상태로 쓰면 `GOOGLE_ERROR`가 나지만 실제로는 반영되어 파일이 4개가 된다. 같은 id로 재시도하면 `committed:true`가 나오고 파일은 4개 그대로, 참조는 1개다.

조사 단계(Node 24.21.0, `.node-version`의 24.19.0과 다름)는 31,000자 `directory`를 두 번 쓴 뒤 값을 30,000자 이하로 줄여 썼다. 이때 파일 2개는 그대로 남고 참조는 0개가 됐다. 이어서 배치 실패 뒤 3개, 응답 유실과 재시도 뒤 4개(참조 1개)로 위와 같았다.

참조 중인 파일을 `trashed=true`로 바꾸면 `trace.get`과 다음 커밋이 모두 `{ok:false, code:'INVALID_STATE'}`가 됐다(§3.2).

### 2.3 30,000자를 넘는 키

`traceEncode`는 키 종류를 가리지 않으므로 54개 trace 탭(`_trace_documents`, `_trace_accounts`, `_trace_blobs`, `_trace_jobs`, `_trace_library`, `_trace_library_versions`, `_trace_records_0~15`, `_trace_ephemeral_0~15`, `_trace_requests_0~15`) 어디에나 `@blob:`이 생길 수 있다(`SchoolStore.gs:20-22`). 실제 크기와 쓰기 빈도는 측정하지 않았다. 코드상 넘기 쉬운 키는 다음과 같다.

- `directory`: members(이름·이메일·역할·studentId), students(이름·학번·학년·반·accountId), groups(학생 ID 목록), references(notes 최대 20,000자)가 모두 들어간다(`lib/trace/model.ts:55-64`). 가상 명부 계산으로 50명 19,385자, 80명 30,968자, 100명 38,690자, 300명 116,510자였다. 학생 약 80명부터 넘는다(추정). 119ae96에서는 3-A2로 `Account.email`과 `Student.accountId`가 null을 허용해, 인증키를 발급하기 전 학생은 members에 계정 항목이 없다. 학적 이력 `enrollments`도 생겼다. 1인당 크기가 바뀌었으나 다시 계산하지 않았다.
- `student/<sid>`: 기록 요약(entries, 개수 상한 없음)과 첨부 목록(files)이 쌓이며 `saveEntry`·`attach` 때마다 다시 쓰인다. 졸업 처리는 `student/<sid>`를 null로 덮고 `archive/<sid>`를 한 번 쓰며 `archive-index`에 학생을 추가한다. 이때 `student/`의 마지막 넘침 파일이 고아가 된다.
- `archive-index`: 목록 전체를 다시 쓴다.
- `review-data/<sid>`: activities 최대 200개(각 text 최대 20,000자)와 grades 최대 200개, 1,000,000바이트 제한. `saveData` 때마다 새 `review-data` 파일과 `review-data-history/<sid>/<rev>` 사본 파일이 함께 생긴다.
- `review-map/<sid>`: 노드 80개×note 4,000자, 연결 120개×rationale 4,000자. 저장할 때마다 `review-map-history` 사본이 생긴다.
- `review-board/<sid>`(평가와 최대 500개 댓글), `review-benchmarks`(최대 1,000행).
- `pilot-feedback`: 최대 300건·512KB 배열을 제출할 때마다 전체 다시 쓴다. 학생 이름(`authorName`)과 의견 본문이 들어 있다.

경계 사례는 `entry/`·`history/`(body 최대 20,000자이지만 줄바꿈·따옴표 이스케이프로 넘을 수 있음)와 `library-scan/<id>`(폴더 큐 최대 500개)다. `account/`, `security`, `subject/`, `session/`, `rate/`, `secure-result/`, 원장 `{hash, at}`, `library/`, `library-version`(notes 4,000자), `backup/<id>/parts/<n>`은 넘지 않는다고 판단했다(추정).

### 2.4 명부가 다시 쓰이는 때와 사본 발생량

a82978f에서 `directory`를 다시 쓰는 곳은 register, account, student(학적·졸업), saveGroup, reference, maintenance, transferAdmin, 관리자 인계, 최초 설정, 백업 start·cancel·complete다(`lib/trace/service.ts:396-419, 505-521, 564, 599-610, 635-641, 648-649, 352-356`, `lib/trace/admin-transfer.ts:319`, `lib/trace/auth.ts:361`, `google/SchoolBackup.gs:42-43, 52-53, 95-98`). 명부가 30,000자를 넘으면 백업 한 번에 명부 넘침 파일이 최대 2개 새로 생긴다.

a82978f의 명부 일괄 등록(`app/school/roster-panel.tsx:90-95`)은 CSV 한 행마다 `register` 요청을 따로 보냈고, `register`는 매번 명부 전체를 커밋했다. 학생 N명을 등록하면 명부 전체 사본이 N개 생기고 누적 총량은 N²에 비례한다(추정).

119ae96: 3-A3 `registerStudents`는 한 요청(최대 500명)에 명부를 한 번 쓰고(`service.ts:751`에서 시작, 커밋은 810행), 3-A4 `issueStudentKeys`는 한 요청(최대 40명, 한 학급)에서 계정이 없던 학생에게 처음 발급할 때만 명부를 한 번 쓴다(`service.ts:317`에서 시작, 451행). 다만 교사와 옛 이메일 학생을 등록하는 기존 CSV 명부 패널(`RosterPanel`)은 119ae96에서도 행마다 `register`를 보낸다(`roster-panel.tsx:90-95`). 발생량은 줄었지만 생성 자체가 멈춘 것은 아니다.

### 2.5 옛 판이 남는 곳

`history/`, `review-data-history/`, `review-map-history/` 행은 각자 넘침 파일을 가지며 계속 참조되므로 보존 대상이다. 반면 `directory`, `student/`, `archive-index`, `pilot-feedback`, `review-board`, `review-benchmarks`는 통합문서 안에 이력 행이 없다. 이들의 옛 판은 결과 폴더의 고아 파일과 백업 part 파일에만 남고, 삭제한 학생의 이름·이메일·학번도 여기에 남는다.

옛 넘침 파일을 여는 코드 경로는 없다. 옛 revision은 CAS에만 쓰이고(`benchmarkRevision`: `lib/trace/review-service.ts:308-330`, `app/school/review-sheet-import.tsx:120`), 이력은 별도의 살아 있는 키가 보존한다. 따라서 정리가 기능을 깨지는 않는다(반박 검증 확인). 옛 판을 남길지는 §1의 정책 문제다.

### 2.6 D1과 비교

D1 모드에는 이 문제가 없다. 값을 D1 행에 직접 저장하고(최대 1.9MB, `lib/trace/d1-store.ts:12`) 같은 키는 `INSERT … ON CONFLICT(key) DO UPDATE`로 덮어쓰며(197-207행), 요청 원장에도 본문이 남지 않는다(`migrations/trace-school/0001_trace_school.sql:3-7, 9-18, 44-46`). D1의 Drive 쓰기는 논리 ID 기준 불변 업로드라 같은 키를 덮어써도 파일이 늘지 않는다(`lib/trace/drive.ts:677-701`). 동시 업로드 경합 때 참조되지 않는 PDF가 남을 수 있다는 점은 코드 주석이 인정한다(`lib/trace/d1-blobs.ts:7-8`, 이번 범위 밖).

운영 기본 저장 모드는 `google`이다(`lib/trace/config.ts:22`, 119ae96에서도 같음). 그러므로 지금 운영 경로에 해당한다.

## 3. 정리를 어렵게 하는 제약

### 3.1 잠금 없는 읽기

스크립트 잠금은 쓰기 연산(`trace.commit`, `trace.putBlob`, `trace.backup`, `trace.restoreAuth`, 쓰기성 `trace.library`)에만 걸린다(`SchoolStore.gs:150-157`). v2 요청은 `Code.gs:54`에서 반환되므로 57행의 `waitLock`에 닿지 않는다. `trace.get`·`getMany`·`recovery`·`export`와 library 목록·상세·파일은 잠금 없이 셀을 읽고 넘침 파일을 연다. `directory`는 로그인 세션을 확인할 때마다 읽힌다(`lib/trace/auth.ts:109`의 `getMany`).

휴지통 파일을 열면 `traceWithin`이 `INVALID_STATE`를 낸다(`SchoolLibrary.gs:24`). 영구 삭제된 파일이면 `getFileById` 예외가 `GOOGLE_ERROR`가 된다(`Code.gs:62-64`). Worker는 명시적 브리지 코드를 재시도하지 않고 503으로 실패시킨다(`store.ts:251-252`, 재시도는 `TemporaryStorageError`만 270-279행).

따라서 커밋 직후 옛 파일을 휴지통으로 옮기면, 옛 셀을 이미 읽고 파일을 열기 직전인 요청이 실패할 수 있다. 셀을 읽은 시점과 파일을 연 시점 사이에 휴지통 이동이 끼어야 실패하므로 동시 읽기가 모두 실패하는 것은 아니다(반박 검증이 "실패한다"를 "실패할 수 있다"로 좁힘). 즉시 휴지통 이동을 기각한 결론은 그대로다.

### 3.2 참조 중인 파일을 잘못 옮기면

CAS 단계의 `traceRead`(76행)가 현재 넘침 파일을 실제로 연다. 그래서 참조 중인 파일이 휴지통에 있으면 그 키는 읽기뿐 아니라 쓰기도 `INVALID_STATE`로 막힌다(하니스 재현). 백업 metadata 단계도 모든 행을 복호하므로(`SchoolBackup.gs:68`) 백업을 끝낼 수 없다.

`directory` 파일이라면 로그인(`auth.ts:145-153`의 `getMany`), 학교 화면(`app/api/trace/school/route.ts:13`의 `sessionWithDirectory`), 백업 시작(`SchoolBackup.gs:33`)이 모두 실패한다. 119ae96에서는 학생 아이디 로그인도 명부를 먼저 읽는다(`auth.ts:75`).

틀린 값을 조용히 돌려주지 않고 실패로 끝나며, 휴지통에서 복원하면 회복된다. 그래서 영구 삭제가 아니라 휴지통 이동으로 시작한다. 실제 Drive에서 휴지통 파일에 `getFileById`가 되는지는 하니스 기준이며 미검증이다.

### 3.3 응답 유실과 롤백 금지

`sheetsApi`는 200이 아니면 `GOOGLE_ERROR`로 실패한다(`Code.gs:72`). 이 때문에 다음 세 가지를 할 수 없다.

- 커밋이 실패했을 때 새로 만든 파일을 롤백 삭제하면, 실제로 반영된 경우(`loseBatch`) 참조 중인 파일을 지운다. v1 코드의 원칙(`Code.gs:172` "Never delete a possibly referenced file")과 같다.
- `put()` 루프 중이나 batch 전에 옛 파일을 지우면, batch가 실패했을 때 행이 여전히 그 파일을 가리켜 그 키를 읽지도 쓰지도 못한다. 옛 파일 처리는 `sheetsApi`가 200을 돌려준 뒤에만 할 수 있다.
- 커밋 뒤 정리 코드가 예외를 던지면 이미 반영된 커밋이 `GOOGLE_ERROR`로 보고된다. 커밋을 연달아 하는 내부 호출자(`traceRestoreAuth`, `SchoolBackup.gs:179-182`)는 뒤 단계를 건너뛴다.

커밋 안의 정리는 원장 재생 경로(옛 ID를 모름)와 "반영됐지만 오류 응답"인 경우를 놓치고, 이미 쌓인 사본도 치우지 못한다. 참조를 전수 조사하는 별도 작업이 반드시 필요하다. `batchUpdate`의 원자성(셀 전부와 원장이 함께 반영되거나 함께 반영되지 않음)은 코드 주석과 하니스가 전제할 뿐 실제 Google에서 확인하지 않았다.

### 3.4 결과 폴더의 다른 파일과 연습 설정

결과 폴더에는 `trace-document-*` 말고도 다음 파일이 섞일 수 있다.

- v1의 `trace-long-text-<uuid>.txt`: 40,000자를 넘는 셀을 `@trace:file:<id>`로 참조한다(`Code.gs:113-128`).
- v1 `putFile`의 `results/` 업로드: 사용자가 준 `originalName` 그대로 만들고 `_files`의 `driveId`가 참조한다(`Code.gs:177, 193-206`). `lib/storage-migration.ts:26-34`도 기존 파일을 `originalName`으로 올린다.
- D1 자료실 게시본 사본: D1 설정에서 같은 폴더 ID를 재사용했다면 섞인다(`lib/trace/d1-library.ts:558, 612`). D1 파일 이름은 `logicalId+.pdf/.bin`(`drive.ts:705`) 또는 `logicalId+원래 확장자`(818행)라 이름 필터로 빠진다. D1 폴더는 별도 환경값 `TRACE_DRIVE_RESULTS`(`lib/trace/d1-runtime.ts:24`)로 정하며 Google 결과 폴더와 같은지는 검사하지 않는다.

복구 연습 후보 설정(`traceCandidate`, `SchoolBackup.gs:169`)은 `resultsFolderId`를 백업 폴더 안의 연습 폴더로 바꾼다. 그 폴더에는 `record-<hash>.json`(142행), `VERIFIED.json`(132행), `originals/`가 함께 있다. `traceCommit`에 일반 정리 로직을 넣으면 후보 커밋에도 적용되어 이 파일들이 고아로 오판된다.

학생 원본 PDF(`_trace_blobs`, `recordsFolderId`의 `trace-original-*`)는 `@blob:`과 다른 체계이고 백업 originals 단계가 여러 호출에 걸쳐 참조한다(`SchoolStore.gs:95-104, 133-138`, `SchoolBackup.gs:70-71, 81-88`). 정리 대상이 아니다.

### 3.5 쓰기 잠금 대기 20초

쓰기 요청은 `waitLock(20000)`으로 기다린다(`SchoolStore.gs:153-155`). 정리 단계가 잠금을 20초 넘게 잡거나 커밋 안에 Drive 휴지통 호출을 더하면 사용자 저장이 실패할 수 있다.

## 4. 권장안: 표시 → 유예 → 휴지통 → 검증

### 4.1 구조

커밋 경로(`traceEncode`·`traceCommit`)는 의도적으로 바꾸지 않는다. 별도 관리자 작업(새 RPC `trace.overflow`)이 표시 → 유예 → 휴지통 → 검증을 거쳐 정리한다(mark-and-sweep). 삭제 동작은 `setTrashed(true)`뿐이고 영구 삭제 API는 코드에 두지 않는다. 첫 배포에는 읽기 전용 점검(audit)만 쓰고, 정리 실행은 소유자가 점검 결과를 본 뒤 승인한다.

### 4.2 점검(action=audit)

읽기 전용이고 잠금을 잡지 않는다. 시트와 Drive에 아무것도 쓰지 않고 파일 내용도 열지 않는다. 폴더 설정이 안전하지 않으면(§5의 1) 점검도 `INVALID_STATE`로 거부한다(§9의 11).

결과 폴더를 DriveApp 반복자로 한 호출에 최대 100개씩 훑고, 커서는 continuation token이다. 파일마다 이름·MIME·부모·생성 시각·크기·휴지통 여부만 본다. 참조 여부는 §4.4의 방법으로 판정한다. 결과는 다섯 갈래로 센다.

- 참조 중
- 미참조이면서 생성 뒤 G 경과(정리 후보)
- 미참조이면서 최근 생성(진행 중인 커밋일 수 있어 제외)
- 다른 종류(`trace-long-text-*`, 기타 이름)
- 이상(부모 여러 개, MIME 불일치)

후보의 바이트 합계도 함께 낸다. 응답에는 개수와 바이트 합계만 담고 파일 ID·이름·내용은 넣지 않는다. 페이지를 넘기는 동안 파일이 추가될 수 있으므로 화면에는 근사치로 표시한다.

### 4.3 정리 작업 단계

action은 `start`·`mark`·`sweep`·`verify`·`status`·`cancel`이다. 쓰기형 단계(start·mark·sweep·verify·cancel)는 작업 행을 CAS로 갱신하므로 스크립트 잠금 안에서 실행한다(`tracePost`의 writes 목록에 추가). 잠금 대기가 20초이므로 한 호출은 파일 25개 또는 약 8초에서 끊고, 화면은 백업처럼 반복 호출한다.

**start**는 다음을 서버에서 검증한다.

- 관리자 계정과 `credentialVersion`(`traceBackup`의 `SchoolBackup.gs:31-32`와 같은 검사), `confirm:true`, 최근 7일 안에 완료된 백업(`backup/<id>`의 status가 complete이고 createdAt이 범위 안).
- 설정 안전 검사: 운영 config일 것(`traceCandidate`로 바뀐 연습 설정이 아님), `resultsFolderId`가 `folderId`·`recordsFolderId`·`referencesFolderId`·`backupsFolderId`·`spreadsheetId`와 모두 다를 것, 저장 모드가 google일 것. audit과 mark도 같은 검사를 한다.
- **활성 작업은 하나만**(반박 검증 추가). `library-state`(`SchoolLibrary.gs:87-94`)나 `directory.backupId`처럼 상태 행을 둔다. 작업이 겹치면 서로의 표시를 덮어쓴다. 지우는 쪽으로 틀어지지는 않지만 revived·stopped 판단이 흐려진다.
- **다른 통합문서 검사**(반박 검증 추가). `folderId` 아래의 다른 스프레드시트를 Drive 질의로 찾는다. 백업 하위의 연습 통합문서는 제외한다. 발견되면 소유자가 명시적으로 확인하기 전까지 거부한다. 이유는 §4.7.

통과하면 작은 작업 행 `overflow/<id>`를 `traceCommit`으로 만든다. 이 행에는 단계, 커서, 개수, `markEndedAt`, G만 담는다. `traceTable`은 `overflow/`를 `_trace_jobs`로 보낸다.

**mark**는 폴더를 끝까지 한 번 훑어 §5의 2(파일 식별)·3(생성 시각) 조건을 만족하고 §4.4 판정으로 미참조인 파일의 설명(description)에 `TRACE-UNREFERENCED:<jobId>:<epoch ms>`를 적는다. 내용·이름·위치는 바꾸지 않는다. 같은 작업의 표시가 이미 있으면 시각을 갱신하지 않는다. 표시가 있는데 지금 참조되는 파일은 표시를 지우고 revived로 센 뒤 작업을 stopped로 멈춘다. 시트 직접 편집이나 버전 복원이 있었다는 신호이기 때문이다.

**sweep**은 `markEndedAt + G` 전에는 거부한다. 시작할 때 정규식 `^@blob:` 검색으로 센 셀 수와 C열 `getValues` 분할 스캔으로 센 수를 대조해 다르면 중단한다(반박 검증 추가). 그다음 폴더를 다시 끝까지 훑어 이 작업의 표시가 있고, 표시 시각이 now−G 이전이며, 휴지통으로 옮기기 직전 같은 실행 안의 재확인(§4.4)에서도 미참조인 파일만 `setTrashed(true)`한다. 같은 호출 안에서 옮긴 파일은 곧바로 다시 확인하고, 의심스러우면 즉시 `setTrashed(false)`로 되돌린다(반박 검증 추가).

**verify**는 sweep과 다른 방법을 쓴다(반박 검증이 바로잡음). 원본 설계는 verify도 정규식 TextFinder로 `@blob:` 셀을 찾게 해서 sweep과 같은 사각지대를 공유했다. 고친 설계에서는 각 `_trace_*` 시트의 C열을 `getValues`로 수백 행씩 나눠 읽고 `@blob:`으로 시작하는 문자열만 보관해 참조 집합을 만든다. 참조 집합의 파일마다 존재하는지, 휴지통에 없는지, 부모가 결과 폴더인지 확인한다. 참조 중인 파일이 휴지통에 있으면 `setTrashed(false)`로 되돌리고 incident로 보고한다. 문제가 없으면 complete로 끝낸다.

**status**는 작업 상태를 돌려준다. **cancel**의 동작, 특히 sweep 뒤의 의미는 원본에서 정의되지 않았다(§4.6).

### 4.4 참조 판정

원본 설계는 파일마다 운영 통합문서 전체에 `createTextFinder('@blob:'+id).matchEntireCell(true).matchCase(true).findNext()`를 한 번 하는 방식이었다. 학생 JSON을 메모리로 읽지 않아도 되는 장점이 있고, 스테이징에서 느리면 단계 시작 때 정규식 검색으로 참조 집합을 만드는 방식으로 바꿀 수 있게 했다. 어느 쪽이든 휴지통 이동 직전의 정확 일치 재확인은 유지한다.

반박 검증은 이 판정을 한 가지 방법에 맡기면 안 된다고 했다. 통합문서 수준 TextFinder는 이 코드베이스에서 처음 쓰는 API다(기존 코드는 범위 수준만 쓴다: `SchoolStore.gs:32`, `SchoolBackup.gs:185`). 숨긴 시트·필터된 행·보호 범위를 검색하는지 확인하지 못했고, 하니스에는 이 API가 없어 누락(거짓 음성)을 재현할 수도 없다. 거짓 음성이 한 번 나면 참조 중인 파일이 휴지통으로 가서 그 키의 읽기와 CAS가 모두 멈춘다.

그래서 "참조됨"을 두 검사의 합집합으로 정한다.

1. `traceTables()`의 각 `_trace_*` 시트 C열에 기존과 같은 범위 수준 정확 일치 검색(`'@blob:'+id`)을 한다. 54개 탭 전체를 본다. `_trace_documents`만 보면 accounts·jobs·library·records·ephemeral·requests 탭의 참조를 놓친다.
2. 통합문서 전체에서 `@blob:` 없이 파일 ID만으로 부분 일치 검색(`matchEntireCell(false)`)을 한다. v1 `_files`의 `driveId`(`Code.gs:177`), `@trace:file:`(`Code.gs:117`), JSON 안의 `driveId`까지 잡는다.

어느 쪽이든 결과가 있거나 예외가 나면 보존한다(fail closed). 부분 일치는 본문에 적힌 문자열까지 잡아 거짓 양성을 낳지만, 거짓 양성은 파일을 남기는 쪽이라 안전하고 정리 누락만 생긴다. 셀 접두어 자체는 모호하지 않다. 인라인 값은 `JSON.stringify` 결과라 `{`, `[`, `"`, 숫자, `n`, `t`, `f`로 시작하고 `@`로 시작할 수 없다. 사용자가 `@blob:x` 문자열을 저장해도 셀에는 따옴표로 시작하는 문자열로 들어간다(`SchoolStore.gs:37, 51-53`).

같은 실행 안에서 REST `batchUpdate`로 쓴 직후 SpreadsheetApp으로 읽으면 캐시된 옛 값이 나올 수 있다(추측). 참조 확인은 Sheets API `values:batchGet`으로 하거나 커밋과 별도 실행에서 해야 한다. 정리 단계는 커밋과 다른 실행이지만 스테이징에서 확인한다.

### 4.5 유예 시간 G

G는 기본 24시간, 코드상 하한 1시간이다. 이 값이 두 경합을 막는다.

생성 시각 하한(`getDateCreated() < now−G`)은 진행 중인 커밋이 방금 만들어 batch 전에 곧 참조할 파일을 보호한다. 표시 후 대기는 잠금 없이 옛 셀을 이미 읽고 파일을 열려는 요청을 보호한다. 생성 시각만으로는 부족하다. 어제 만든 명부 파일이 1초 전에 퇴역했을 수 있기 때문이다.

근거는 이렇다. 커밋은 잠금 안의 한 실행에서 파일을 만들고 batch까지 보낸다(`SchoolStore.gs:86-92`). 잠금 없는 읽기는 같은 실행 안에서 셀을 읽자마자 복호한다(47-48행). Apps Script 실행 한도는 약 6분(외부 지식, 미검증)이고 Worker 요청 제한은 55초다(`store.ts:149-150`). 조사 단계에서는 10분 이상·1시간·1일이 거론됐고, 종합 설계가 미검증 요소를 감안해 24시간으로 잡았다.

반박 검증의 판정은 "검증 불가"다. 코드상 논리는 성립하지만, 6분 한도와 "UrlFetch 시간 초과 뒤 Sheets 쓰기가 늦게 반영되는 시간 창"을 실측하지 않았다. 24시간은 충분해 보이나 근거는 추정이다.

### 4.6 사이트를 거치지 않는 되돌리기

원본 설계는 verify가 휴지통의 참조 파일을 되돌리는 것을 안전망으로 두었다. 반박 검증은 이것이 틀렸다고 판정했다. 잘못 옮긴 파일이 `directory`라면 로그인·학교 화면·백업이 모두 `INVALID_STATE`로 막혀(§3.2) 관리자 화면의 verify에 닿지 못할 수 있다. 기존 세션으로 overflow API를 직접 호출하는 경로는 남는다(관리자의 `auth.session`은 `directory`를 읽지 않음, `auth.ts:80-92`). 그러나 화면이 열리지 않으므로 운영자가 쓸 수 있는 안전망이 아니다. 그래서 다음을 더한다.

1. sweep이 같은 호출 안에서 옮긴 파일을 곧바로 다시 확인하고 의심스러우면 즉시 되돌린다(§4.3).
2. 소유자가 Apps Script 편집기에서 직접 실행하는 `traceOverflowUndo(jobId)`를 둔다. Drive 질의 `'<resultsFolderId>' in parents and trashed = true`로 이 작업의 표시가 있는 파일을 찾아 모두 복원한다. `Folder.getFiles`가 휴지통 파일을 포함하는지 미검증이라 질의를 쓴다.
3. sweep 이후 cancel과 undo의 의미를 정의하고 소유자 절차에 넣는다. 원본은 정의가 필요하다고만 했다. 정할 내용으로 sweep 뒤 cancel이 휴지통 파일을 되돌리는지, undo 뒤 작업 상태를 무엇으로 둘지, 다시 정리하려면 새 작업으로 시작하는지를 문서화 때 정리했다. 구현 전에 정한다.

`traceOverflowUndo`도 휴지통이 비워지기 전에만 쓸 수 있다. 영구 삭제 뒤의 복구 수단은 §5에서 다룬다.

### 4.7 올바름의 근거와 전제

정리 자체가 논리적으로 안전한 이유는 옛 넘침 파일을 다시 참조하는 코드가 없기 때문이다.

- 운영 통합문서에서 `@blob:`을 만드는 곳은 `traceEncode`뿐이고, 항상 방금 만든 새 파일을 가리킨다(`SchoolStore.gs:58, 86`). 다른 곳은 연습 통합문서의 records 탭(`SchoolBackup.gs:142`)뿐이며 별도 통합문서와 백업 폴더를 쓴다.
- 원시 셀을 다른 행으로 복사하는 곳은 `SchoolBackup.gs:130` 하나다. 연습 originals의 JSON을 후보 `_trace_blobs`에 복사하는 것이라 포인터가 아니고, `traceCandidate`(169행)가 후보 통합문서 ID가 `spreadsheetId`와 다르도록 강제한다. 한 커밋 안에서 같은 키가 두 번 나오면 거부한다(72-73행).
- 백업은 metadata 단계에서 그 시점의 셀을 `traceDecode`로 풀어 값 전체를 백업 part에 저장한다(`SchoolBackup.gs:66-72`). 백업 작업 상태에는 표 이름·행 커서·백업 폴더 안 part 파일 ID만 들어간다(41행). 백업과 커밋은 모두 잠금 안에서 실행되므로 진행 중인 백업이 앞 단계에서 본 옛 포인터를 뒤 단계에서 다시 여는 경로가 없다.
- 복구 연습과 내보내기는 백업 폴더의 파일만 읽는다. 기존 회귀 테스트가 연습 중 results 폴더 파일 읽기를 금지한 상태로 통과한다(`tests/trace-google.test.mjs:137-165`). `trace.restoreAuth`는 후보 통합문서에만 쓴다(`productionChanged:false`, `SchoolBackup.gs:170-183`). `trace.recovery`는 풀린 JSON 행만 주고받는다(`SchoolStore.gs:110-118`, `lib/trace/recovery.ts:38-55, 81-100`).
- `history/`·`review-data-history/`·`review-map-history/`는 옛 값을 풀어 revision 0의 새 키로 커밋하므로 새 파일이 따로 생긴다. TS 계층에는 `@blob:` 문자열이 없다.

따라서 한 파일은 최대 한 셀이 참조하고, 한 번 참조를 잃은 파일은 코드상 다시 참조되지 않는다(단조성). 생성 뒤 G가 지난 파일은 "지금 참조 중"이거나 "다시는 참조되지 않을 고아" 둘 중 하나다.

반박 검증은 이 단조성이 코드 밖의 경로로 깨진다는 점을 안전 논증의 조건으로 넣으라고 했다.

- 사람이 시트를 직접 편집하는 경우. 운영 문서는 직접 시트 편집을 지원하지 않는다고 적고 있다(`docs/SCHOOL_DEPLOYMENT.md:36`, 문서화 때 확인).
- Sheets 버전 기록으로 복원하는 경우.
- 통합문서 사본을 만든 경우.
- **같은 결과 폴더를 쓰는 다른 설치본.** 참조 검색 대상은 `config.spreadsheetId` 하나인데 결과 폴더를 한 설치본이 독점한다는 보장이 없다. `TRACE_GOOGLE_LOCATIONS`는 수동 설정이고(`lib/google-locations.ts:12-31`), `check-school-settings`는 한 config 안에서만 ID가 서로 다른지 본다(`scripts/check-school-settings.mjs:43-47`). `docs/SCHOOL_DEPLOYMENT.md:24`는 기존 TRACE 루트를 재사용하라고 한다. 스테이징 통합문서, 이전·롤백용 통합문서, 소유자가 만든 사본이 같은 결과 폴더를 가리킬 수 있다. start의 다른 통합문서 검사(§4.3)와 소유자 확인(§12)으로 막는다.

전제를 코드와 문서로 고정한다(반박 검증 추가). 운영 통합문서에 `@blob:`을 쓰는 곳이 `traceEncode`뿐이라는 회귀 테스트나 정적 검사를 둔다. 앞으로 C열 원문을 옮기는 코드(예: 아직 구현하지 않은 세션·원장 정리와 행 압축, `docs/SCHOOL_DEPLOYMENT.md:34`)는 잠금 안에서 원자적으로 실행하거나, 그동안 정리 작업을 막는다고 명시한다. 사람의 조작은 mark의 revived 중단, verify 복원, `traceOverflowUndo`로 다루고, 운영 문서에 "버전 복원 금지"를 적는다.

## 5. 휴지통으로 옮겨도 되는 조건과 실패 처리

삭제 동작은 `setTrashed(true)`뿐이다. 아래를 모두 만족해야 한다.

1. **설정**: 운영 config로 실행 중이어야 한다. `traceCandidate`로 바뀐 연습 설정이면 안 된다. `resultsFolderId`는 `folderId`·`recordsFolderId`·`referencesFolderId`·`backupsFolderId`·`spreadsheetId`와 모두 달라야 하고 저장 모드는 google이어야 한다. 이 결과 폴더를 쓰는 다른 통합문서가 없거나 소유자가 명시적으로 확인했어야 한다(반박 검증 추가).
2. **파일 식별**: 이름이 `^trace-document-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.json$`에 맞고, MIME이 `application/json`이고, 부모가 정확히 하나이며 그것이 `resultsFolderId`이고, 휴지통에 없어야 한다. v1의 `trace-long-text-*.txt`, `results/` 업로드, 백업·연습 폴더의 파일은 대상이 아니다.
3. **생성 시각**: `getDateCreated() < now−G`. 진행 중인 커밋이 막 만든 파일을 빼기 위해서다.
4. **표시와 유예**: 이 작업(jobId)이 남긴 표시가 있고 표시 시각이 now−G 이전이어야 한다. sweep은 `markEndedAt + G` 이후에만 허용한다.
5. **미참조 이중 확인**: 표시할 때 미참조였고, 휴지통으로 옮기기 직전 같은 실행 안에서 §4.4의 두 검사 모두 결과가 없어야 한다. sweep 시작 때의 셀 수 대조도 일치해야 한다.
6. **선행 조건**: 서버가 관리자 계정과 `credentialVersion`을 검증하고, start에 `confirm:true`가 있고, 최근 7일 안에 완료된 백업이 있고(AGENTS.md의 "운영 이전·삭제 전 최신 검증 백업" 원칙), 활성 작업이 하나뿐이어야 한다.
7. **영구 삭제 없음**: 코드에서 영구 삭제하지 않는다. 휴지통 자동 비움이나 소유자가 따로 승인한 수동 비움에 맡긴다.

**영구 삭제 뒤의 복구 수단(반박 검증이 바로잡음).** 원본 설계는 "파일이 영구 삭제되면 복구 수단은 백업뿐이므로 완료된 백업을 선행 조건으로 둔다"고 했다. 그러나 Google 백업은 `SchoolBackup.gs:39`의 탭(`_trace_documents`, `_trace_library`, `_trace_library_versions`, `_trace_records_*`)과 68행 정규식에 맞는 키만 담는다. 다음은 빠진다.

- `pilot-feedback`: 최대 512KiB라 넘침 파일이 될 수 있다(`docs/SCHOOL_DEPLOYMENT.md:18`). D1 백업에는 들어 있다(`lib/trace/d1-backup.ts:161, 190`).
- `_trace_accounts`, `_trace_jobs`
- `_trace_ephemeral_*`: secure-result 영수증이 있다. `register` 영수증에는 암호화된 발급키가 들어 있다(a82978f `service.ts:416-419`, 119ae96에서도 같으며 640행). 119ae96에서 새로 생긴 `issueStudentKeys`의 영수증은 키를 담지 않는다(`withheld: true`, 463행).
- `_trace_requests_*`

이 키들의 파일을 잘못 정리하면 Drive 휴지통이 유일한 복구 수단이다. 되돌릴 수 있는 기간은 휴지통 보존 기간(약 30일로 알려짐, 계정 종류와 Workspace 정책에 따라 다름, 미검증)으로 제한된다. 이 점을 운영 문서와 정리 화면에 밝힌다. 백업 선행 조건은 백업에 든 키의 복구 수단으로 유지한다. `pilot-feedback`을 Google 백업에 넣는 일은 별도 작업으로 등록한다(Google 백업 키 필터에 빠진 것이 의도인지도 확인되지 않았다).

실패하면 다음과 같이 처리한다.

- 참조 검색이나 파일 메타데이터 조회가 예외를 내면 참조 중으로 간주한다(fail closed). 해당 호출은 오류로 끝내고 커서와 작업 행은 바꾸지 않는다. 앞서 옮긴 파일은 조건을 모두 만족한 것이므로 그대로 둔다. 재실행하면 처음부터 다시 판정하므로 멱등이다.
- 표시된 파일이 다시 참조되면(revived) 휴지통으로 옮기지 않는다. 표시를 지우고 작업을 stopped로 멈춘 뒤 소유자에게 시트 직접 편집이나 버전 복원이 있었는지 확인을 요청한다.
- verify에서 참조 중인 파일이 휴지통에 있으면 즉시 `setTrashed(false)`로 되돌리고 incident로 보고한다. 그 전까지 해당 키의 읽기와 쓰기(CAS)는 `INVALID_STATE`로 실패하며(`SchoolStore.gs:37-39, 76`), 복원하면 회복된다. 사이트가 막혀 화면에서 verify를 실행할 수 없으면 소유자가 `traceOverflowUndo`를 실행한다.
- continuation token이 만료되거나 무효하면 해당 단계를 처음부터 다시 훑는다. 표시는 멱등이고 휴지통 이동은 조건을 다시 확인하므로 안전하다.
- 작업 행은 30,000자 미만이어야 하며 넘으면 fail한다. 정리 작업 자체가 넘침 파일을 만들면 안 되기 때문이다.

## 6. 대안 비교

**A. 커밋 성공 직후 옛 파일을 휴지통으로 이동** — 단독 방식으로는 기각한다. 잠금 없이 옛 포인터를 읽은 요청이 `INVALID_STATE`를 받을 수 있고, Worker는 이 코드를 재시도하지 않아 503이 된다(`store.ts:251-252`). 명부는 거의 모든 요청이 읽으므로 명부를 연달아 쓰는 작업 중에 오류가 드러난다. 200이 아니어도 실제로 반영된 경우(`Code.gs:72`, 하니스 `loseBatch`)와 put 전에 반환하는 원장 재생(`SchoolStore.gs:69-70`)에서는 퇴역 시점을 알 수 없어 고아가 남는다. put 중 실패 고아와 이미 쌓인 사본도 처리하지 못한다. 커밋 뒤 Drive 예외가 나면 이미 성공한 커밋이 `GOOGLE_ERROR`로 보고되고, 잠금 시간도 늘어난다.

**B. 키별 고정 파일을 `setContent`로 덮어쓰기** — 기각한다. 파일 내용이 CAS batch보다 먼저 바뀐다. batch가 실패하면 옛 revision 셀이 새 내용을 가리키게 되고, 잠금 없는 읽기는 revision과 값이 어긋난 결과를 받는다. "넘침 파일은 불변"이라는 원자성 전제를 깬다. Drive는 바이너리 파일의 이전 리비전을 일정 기간 보관하므로 옛 개인정보도 남는다(미검증).

**C. 주기적 미참조 파일 정리** — 권장안의 뼈대다. 표시 없이 한 번에 지우면 위의 경합을 막지 못하므로 두 단계가 필요하다.

**D. 커밋 batch에 퇴역 ID와 시각을 함께 기록하고 나중에 정리** — 보류한다. 조사 4건 가운데 3건이 이 방식을 새 쓰기에 대한 1차 방어로 제안했고, 1건은 커밋 성공 뒤 후보로만 기록하는 선택 사항으로 언급했다. `put()`에서 덮어쓰기 전 원시 셀을 읽어 `@blob:` ID를 모으고, `blob-gc/<요청id>` 같은 행으로 같은 batch에 넣으면 커밋과 원자적으로 남는다. CAS가 셀 원문만 읽도록 바꾸면 Drive 읽기도 줄어든다. 퇴역 시각을 정확히 알 수 있고 폴더 전체를 훑지 않아도 되는 장점이 있다. 그러나 가장 중요한 커밋 경로를 바꿔야 하고, 잠금이 걸린 커밋 경로에 Sheets 읽기가 늘어난다. 기록을 행마다 두면 행이 계속 늘고, 문서 하나에 모으면 30,000자를 넘어 그 자체가 새 넘침 파일을 만든다. 폴더 순회가 느리다고 측정되면 다시 검토한다.

**E. 넘침 값을 Drive 대신 시트 여러 행에 나눠 저장** — 장기 검토 대상이다. batch 안에서 원자적으로 교체되어 Drive 고아가 생기지 않는다. 그러나 읽기·백업·연습·자료실 목록 경로를 모두 바꾸는 형식 이전이고, Sheets 버전 기록에는 옛 값이 여전히 남는다.

**F. 발생량 줄이기(명부 일괄 등록을 묶음 커밋으로)** — 별도 작업으로 권장했다. 사본 수는 N개에서 N/k개로 줄지만 이미 쌓인 것은 치우지 못한다. 학생 등록은 3-A3에서 반영됐고(§2.4), 교사·옛 이메일 학생의 CSV 명부 패널은 아직 행마다 쓴다.

**G. D1 전환** — upsert라서 문제가 생기지 않는다. 시험판 후보 단계라 이번 범위가 아니다.

**격리 폴더 방식(반박 검증 제안, 비교 대상)** — 휴지통 대신 "격리 하위 폴더로 이동 → 관찰 기간 → 휴지통" 순서를 쓴다. 부모가 바뀌면 `checkedResultFile`·`traceWithin`이 실패하므로 잘못 옮겨도 fail closed이고, 휴지통 자동 비움의 시계가 돌지 않는다. 대신 개인정보 제거가 늦어진다. 선택은 §1의 정책 결정에 남겨 둔다.

표시를 어디에 둘지도 비교했다. 파일 설명(description)이 가장 단순하다. 작업 행이 작게 유지되고, 재개는 폴더 커서만으로 된다. 후보 목록을 백업 폴더의 page 파일로 두는 방식도 가능하지만 백업 수준의 분할·해시 관리가 필요하다. 시트 행에 두면 계속 늘고, 문서 하나에 두면 스스로 넘침 파일이 되므로 둘 다 기각한다. Drive `appProperties`도 description처럼 파일마다 추가 Drive 호출이 필요하다.

## 7. 이미 쌓인 사본

이미 쌓인 사본은 새 코드가 자동으로 치우지 않는다. 먼저 삭제 없이 개수만 세고, 삭제는 그 결과를 본 소유자가 승인한 뒤에 한다.

**코드 없이 확인(선택, 소유자가 직접).** Drive 웹에서 결과 폴더를 열고 `trace-document-`로 검색하면 대략의 개수와 용량을 볼 수 있다. 파일은 열지 않는다. 이번 조사는 Drive 접근이 금지되어 실제 개수를 측정하지 않았다.

**점검 도구.** 관리자 화면의 "저장소 사본 점검" 버튼이 continuation token이 없어질 때까지 audit을 반복 호출하고 §4.2의 분류별 개수와 후보 바이트 합계를 합산해 보여 준다.

**정리(승인 뒤).**

1. 점검 모드에서 백업을 완료한다. 가능하면 복구 연습까지 한다. 그다음 점검 모드를 해제한다(백업 시작은 점검 모드를 요구한다, `SchoolBackup.gs:36`).
2. start(확인, 백업 ID)로 작업을 만들고 mark를 끝까지 실행한다.
3. 24시간 이상 기다린 뒤 sweep을 끝까지 실행한다.
4. verify를 실행한다.
5. 로그인·명부·학생 화면으로 사이트 동작을 확인한다.
6. 휴지통 보존 기간 동안 이상이 없으면 자동 비움에 맡긴다. 수동으로 비우는 것은 별도 결정이다.

**결과 폴더를 정리해도 남는 사본(범위 밖, 별도 보존 정책 필요).**

- 백업 폴더의 metadata part 파일: 백업할 때마다 명부 전체가 들어간다(`SchoolBackup.gs:68-72`).
- 복구 연습 폴더의 `record-*.json`과 `trace-document-*` 파일(`SchoolBackup.gs:142, 169`)과 연습 통합문서.
- Drive 휴지통(약 30일, 미검증).
- Sheets 버전 기록: 30,000자 이하로 셀에 직접 저장된 옛 값과 옛 `@blob:` 문자열이 남는다(미검증). 누군가 버전 기록으로 시트를 되돌리면 휴지통에 간 파일을 가리키는 포인터가 되살아난다.
- 소유자가 만든 통합문서 사본.

삭제한 학생 정보를 완전히 지우려면 이 사본들의 보존 기한도 정해야 한다. 이번 작업만으로는 개인정보 제거 목표가 부분적으로만 달성된다.

**v1 경로.** `Code.gs:120-128`의 `trace-long-text-*.txt` 누적(`writeState`가 바뀐 표 전체를 다시 인코딩하므로 40,000자를 넘는 셀마다 쌓일 수 있음, `Code.gs:161-165`)은 점검에서 "다른 종류"로 세기만 하고 건드리지 않는다. v1을 실제로 쓰는지 확인한 뒤 따로 판단한다.

## 8. 변경 파일(계획)

a82978f 기준 계획이며 구현하지 않았다. 반박 검증이 더한 항목을 함께 적었다.

- `google/SchoolOverflow.gs`(신규): `traceOverflow(config,input)` 진입점과 action별 처리(audit·start·status·mark·sweep·verify·cancel). 관리자 검증은 `traceBackup`(31-32행)과 같다. 후보 판정 함수(이름 정규식·MIME·단일 부모=`resultsFolderId`·비휴지통·생성 시각 < now−G), §4.4의 합집합 참조 판정 함수(예외는 그대로 fail해 참조 중으로 간주), verify용 C열 `getValues` 분할 스캔, sweep 전 셀 수 대조, description 표시 쓰기·읽기, `setTrashed(true)`/`(false)`, 설정 안전 검사(폴더 ID가 서로 다른지, 연습 설정이 아닌지), 다른 통합문서 검사, 활성 작업 하나 제한, G 하한 1시간, 호출당 25개·8초 예산, 작업 행 30,000자 상한 검사. 소유자가 편집기에서 실행하는 `traceOverflowUndo(jobId)`. 영구 삭제 호출은 없다.
- `google/SchoolStore.gs`: `traceDispatch`에 `trace.overflow` 분기를 추가한다. `tracePost`의 writes 목록에는 action이 audit·status가 아닐 때만 넣는다(library 처리 방식과 같음, 150-151행). `traceTable`에서 `overflow/`를 `_trace_jobs`로 보낸다(22행). `traceEncode`와 `traceCommit`은 바꾸지 않는다.
- `lib/trace/store.ts`: `loggedOperations`(13-25행)에 `trace.overflow`를 추가한다. 로그에는 고정 코드만 남긴다. 재시도 규칙은 그대로 둔다. 쓰기형은 재시도하지 않고, 단계가 멱등이므로 관리자가 다시 누른다.
- `app/api/trace/overflow/route.ts`(신규): `app/api/trace/backup/route.ts:13-33`과 같은 구조(writeOrigin, 세션, requireAdmin, zod strict 스키마). 스키마는 `{id, action, cursor?(audit 전용, 길이 상한), backupId?·confirm?(start 전용)}`. `traceConfig().storage`가 d1이면 브리지를 호출하지 않고 409와 "Google 저장소에서만 필요한 작업"으로 응답한다. actorId와 credentialVersion은 서버 세션에서 채운다. 119ae96에서는 `TraceError`에 고정 오류 code가 생겼으므로(3-A3) 거부 사유도 code로 구분할 수 있다.
- `app/school/overflow-panel.tsx`(신규), `app/school/portal.tsx`: 관리자 전용 패널. "점검"은 audit을 반복 호출해 합계를 보여 준다. "정리"는 확인 대화상자, 백업 선택, 단계별 진행과 sweep 가능 시각을 보여 준다. 파일 ID는 표시하지 않는다. 오류가 나면 "다시 시도"만 제공한다. 휴지통 보존 기간이 백업에 없는 키의 유일한 복구 창이라는 점을 화면에 밝힌다.
- `tests/trace-script-harness.mjs`: 파일 객체에 `created`·`description` 필드와 `getDateCreated`·`getMimeType`(지금은 `mimeType` 속성뿐, 39행)·`getDescription`·`setDescription`·`setTrashed`를 추가한다. `createFile`이 `blob.type`을 MIME으로 기록하게 한다(지금은 `application/pdf` 고정, 88-90행). 반복자의 `getContinuationToken`과 `DriveApp.continueFileIterator`, 통합문서 수준 `createTextFinder`(`matchEntireCell`·`matchCase`·`useRegularExpression`·`findAll`·`findNext`, 반환 range는 `getRow`·`getSheet`·`getValue`)를 추가한다. TextFinder가 예외를 던지게 하는 훅과 특정 시트(숨긴 시트 흉내)를 못 찾게 하는 훅을 둔다. §9의 17·20·22를 돌리려면 셀 수를 어긋나게 하는 훅, 휴지통 파일을 찾는 Drive 질의(`trashed = true`) 흉내, `folderId` 아래 스프레드시트 검색 흉내도 필요하다(원본 목록에 없어 문서화 때 덧붙임). `getFiles`(49-51행)는 지금 휴지통 파일을 포함하므로 실제 동작이 확인될 때까지 포함·미포함 두 경우를 고를 수 있게 한다. 331행 로드 목록에 `SchoolOverflow.gs`를 추가한다. 가짜 시계는 쓰지 않고 `created`와 표시 시각을 과거로 바꿔 다룬다. `tracePost`의 180초 검사(`SchoolStore.gs:147`)와 충돌하지 않게 하기 위해서다.
- `tests/trace-overflow-cleanup.test.mjs`(신규): §9의 Apps Script 계층 테스트. `traceHarness()`와 `fixture(h.store)`(`tests/trace-fixture.mjs:60`)로 관리자·교사·학생을 만들고, 가상 대형 값은 `h.rpc('trace.commit')`으로 직접 넣는다. 기존 `tests/trace-google.test.mjs:16`과 같은 패턴이다.
- `tests/trace-overflow-route.test.mjs`(신규): `tests/trace-admin-transfer-routes.test.mjs`의 fetch→`h.context.doPost` 연결 방식으로 라우트 권한·스키마·D1 차단을 검증한다.
- `scripts/prepare-school-package.mjs`, `tests/trace-release.test.mjs`: 설치 파일 목록(25-31행)에 `SchoolOverflow.gs`를 추가하고 패키지 파일 수 단언(88행)을 5에서 6으로 바꾼다(119ae96에서도 목록과 단언은 같다). 대안으로 `SchoolStore.gs` 안에 넣으면 이 두 파일과 소유자의 "새 파일 추가" 단계가 필요 없지만, 파일이 커지고 역할이 섞인다.
- `docs/SCHOOL_DEPLOYMENT.md`, `docs/GOOGLE_SETUP.md`, `docs/ROADMAP.md`: 설치 파일 목록(`SCHOOL_DEPLOYMENT.md:28`)을 갱신한다. 32행에 넘침 파일의 수명(미참조 사본은 관리자 정리 작업으로 휴지통으로 옮김)과 점검·정리 운영 절차를 쓴다. 결과 폴더 밖에 남는 사본(백업 part, 연습 폴더, 휴지통, 버전 기록), "시트 버전 복원 금지", 같은 결과 폴더를 다른 통합문서가 쓰면 안 된다는 전제, `traceOverflowUndo` 사용법을 명시한다.

## 9. 선 테스트

테스트 이름은 원본의 영문 그대로 둔다. 1~12와 15~22는 `tests/trace-overflow-cleanup.test.mjs`, 13은 `tests/trace-overflow-route.test.mjs`, 14는 기존 테스트 파일이다. 23은 정적 검사라 둘 곳을 구현 때 정한다.

1. **overflow audit counts one unreferenced copy after a document is rewritten and changes nothing** — 가상 31,000자 값으로 `review-benchmarks`(또는 references로 부풀린 `directory`)를 두 번 커밋하고, 두 파일의 created를 2일 전으로 바꾼 뒤 커서가 끝날 때까지 audit한다. live 1, unreferencedOld 1, recent 0이어야 한다. 호출 전후로 `h.files`의 trashed·description·parent와 모든 시트 셀이 같아야 하고, 응답 JSON에 두 파일 ID와 이름이 없어야 한다. 지금은 `UNKNOWN_OPERATION`으로 실패한다.
2. **overflow audit separates recent copies and foreign files from candidates** — 결과 폴더에 방금 생긴 고아, `trace-long-text-<uuid>.txt`, 임의 이름 파일, 이름은 맞지만 MIME이 `text/plain`인 파일을 두고, 백업 폴더에 `trace-document-*.json`을 둔다. 방금 생긴 고아는 recent, 나머지는 foreign 또는 anomalous로 집계되고 정리 후보는 0이어야 한다.
3. **cleanup marks first and trashes only after the grace period** — 완료된 가상 백업 ID로 start한 뒤 mark를 끝까지 실행하면 고아에만 표시가 붙고 trashed는 0이다. 바로 sweep하면 거부되고 trashed는 0이다. 표시 시각과 markEndedAt을 G보다 과거로 바꾼 뒤 sweep하면 고아만 trashed=true가 된다. 참조 중인 파일은 그대로이고 `trace.get`이 성공해야 한다. 휴지통으로 간 파일도 `h.files`에 남아 있어야 한다(영구 삭제 없음). verify는 incident 0으로 complete가 된다.
4. **cleanup never trashes a copy referenced from any trace table** — 30,000자를 넘는 가상 값을 `student/<sid>`(`_trace_records_N`), `library-scan/<id>`(`_trace_jobs`), `directory`(`_trace_documents`)에 둔다. 전체 주기(mark → 유예 → sweep → verify) 뒤에도 이 파일들에는 표시와 휴지통 이동이 없고 모든 키가 읽혀야 한다.
5. **orphans from a failed batch are cleaned while the previous copy stays readable** — `h.failBatch()` 상태에서 다시 쓰면 `GOOGLE_ERROR`와 함께 파일이 1개 늘고 옛 값은 계속 읽힌다. 전체 주기 뒤에는 실패한 쓰기가 만든 파일만 휴지통에 가고 `trace.get`은 옛 값을 돌려준다.
6. **a lost batch response and same-id retry add no copy and the displaced copy becomes eligible** — `h.loseBatch()` 뒤 같은 id로 재시도하면 `committed:true`이고 파일 수가 늘지 않는다. 전체 주기 뒤에는 밀려난 옛 파일만 휴지통에 가고 현재 값은 읽힌다.
7. **a marked copy that becomes referenced again is unmarked and stops the sweep** — mark 뒤에 표시된 파일의 `@blob:<id>`를 빈 행에 직접 기록한다(버전 복원 흉내). 유예를 과거로 돌린 뒤 sweep하면 trashed 0, revived 1이고, 작업은 stopped, 그 파일의 표시는 지워져야 한다.
8. **reference lookup failure trashes nothing** — sweep 도중 TextFinder 훅이 예외를 던지게 한다. 응답은 `ok:false`(`GOOGLE_ERROR`)이고 휴지통으로 간 파일이 없으며 작업 행의 커서와 revision이 바뀌지 않아야 한다.
9. **verify restores a referenced copy found in the trash** — 참조 중인 파일을 직접 trashed=true로 만들면 `trace.get`과 다음 커밋이 모두 `INVALID_STATE`다(현재 동작 확인). verify 뒤에는 trashed=false, incident 1이고 `trace.get`이 성공해야 한다.
10. **cleanup rejects non-administrators, stale credentials, and missing confirmation or backup** — 교사·학생·비활성 관리자, `credentialVersion` 불일치, confirm 누락, 없는 backupId, complete가 아닌 백업, 7일보다 오래된 백업, G < 1시간이면 start·mark·sweep이 모두 거부된다. 거부 뒤 `overflow/` 작업 행이 없고 파일 표시·휴지통 변화도 없어야 한다.
11. **cleanup refuses unsafe folder configuration** — `h.config.resultsFolderId`를 `backupsFolderId`나 `recordsFolderId`와 같게 바꾸면 audit과 mark가 `INVALID_STATE`이고 표시되거나 휴지통으로 간 파일이 없어야 한다.
12. **cleanup state stays inline and write steps take the script lock** — 작업 행의 C열이 `@blob:`으로 시작하지 않아야 한다(30,000자 미만). 정리 작업 전 과정에서 결과 폴더에 새 `trace-document-*` 파일이 생기지 않아야 한다. 하니스 잠금이 잡힌 상태에서 mark는 실패하고 audit은 잠금 없이 성공해야 한다.
13. **overflow route requires a same-origin administrator and is unavailable in D1 mode** — 다른 Origin 403, 세션 없음 401, 교사 세션 403. 알 수 없는 키, start가 아닌 action의 confirm, audit이 아닌 action의 cursor는 400. `TRACE_SCHOOL_STORAGE=d1`이면 409이고 브리지 fetch가 호출되지 않는다. 관리자의 audit은 200이고 개수만 반환한다.
14. **existing overflow privacy and atomic commit tests stay green** — `tests/trace-library.test.mjs`, `tests/trace-google.test.mjs`, `tests/trace-release.test.mjs`. 하니스를 확장해도 넘침 기록의 비공개·경로 검사(`trace-library.test.mjs:309-324`)와 failBatch/loseBatch 원자성 테스트가 그대로 통과하고 패키지 파일 수는 6이어야 한다. `createFile`의 MIME 기록 변경이 기존 단언에 영향을 주는지 전체 `pnpm test`로 전후를 비교한다.

반박 검증의 수정에 따라 다음 검사를 더한다. 이름은 구현 때 정한다. 반박 검증이 검사로 직접 요구한 것은 15, 20의 `getFiles` 두 경우, 23이다. 16~19와 20의 나머지, 21·22는 수정 사항이 실제로 지켜지는지 확인하려고 문서화 때 도출했다.

15. TextFinder가 특정 시트(숨긴 시트 흉내)를 찾지 못하는 훅을 켜도 §4.4의 합집합 검사가 그 시트에서 참조되는 파일의 휴지통 이동을 막아야 한다.
16. v1 `_files`의 `driveId`나 `@trace:file:`로만 참조되는 파일 ID가 있으면, 이름 조건을 통과하더라도 부분 일치 검사로 보존되어야 한다.
17. sweep 시작 때 정규식 셀 수와 C열 스캔 수가 다르면(하니스 훅으로 어긋나게 만듦) sweep이 중단되고 휴지통 이동이 0이어야 한다.
18. verify는 TextFinder를 쓰지 않는다. TextFinder를 모두 실패시키는 훅을 켜도 verify는 C열 스캔으로 휴지통의 참조 파일을 찾아 되돌려야 한다.
19. sweep이 같은 호출 안에서 옮긴 파일을 다시 확인해, 재확인에서 참조가 잡히면 즉시 `setTrashed(false)`해야 한다.
20. `traceOverflowUndo(jobId)`는 이 작업의 표시가 있는 휴지통 파일만 복원하고, 다른 작업 표시나 표시 없는 휴지통 파일은 건드리지 않아야 한다. `getFiles`가 휴지통 파일을 포함하는 경우와 포함하지 않는 경우 모두 통과해야 한다.
21. 활성 작업이 있을 때 두 번째 start는 거부되어야 한다.
22. `folderId` 아래에 운영 통합문서 말고 다른 스프레드시트가 있으면(백업 하위 연습 통합문서는 예외) start가 거부되어야 한다.
23. 정적 검사: 운영 통합문서에 `@blob:`을 쓰는 코드는 `traceEncode`뿐이어야 한다(`google/*.gs`에서 `'@blob:'` 생성 위치가 `SchoolStore.gs`의 `traceEncode`와 연습 통합문서용 `SchoolBackup.gs`뿐인지 확인).

## 10. 스테이징 검증(가상 자료용 별도 Google 계정)

2026-09-27 결정에 따라 운영 설치 전에 반드시 거친다. 가상 자료만 있는 별도 Google 계정과 통합문서에서 점검과 전체 주기를 돌리고 아래를 기록한다. 하니스는 모의 구현이라 이 항목들을 대신하지 못한다. 별도 계정은 소유자(사용자)가 준비한다.

- 통합문서 수준 TextFinder가 숨긴 시트와 필터된 행, 보호 범위를 검색하는지(반박 검증 추가).
- `Folder.getFiles()`·`getFilesByName()`에 휴지통 파일이 나오는지(하니스는 나오는 쪽으로 흉내 냄).
- `setTrashed(false)`가 원래 부모 폴더로 복원하는지(반박 검증 추가).
- 소유 계정 종류에서 휴지통 보존 기간이 얼마인지(반박 검증 추가).
- 휴지통 파일에 `getFileById`가 되는지.
- 통합문서 전체 TextFinder와 C열 스캔의 속도, DriveApp 호출 할당량, continuation token 수명. 폴더가 수천 개 규모면 호출 수가 많다. 느리면 참조 집합 방식으로 바꾼다.
- 쓰기형 단계가 잠금을 잡는 동안 사용자 저장 대기(20초 한도)와의 관계.
- `batchUpdate` 원자성, Apps Script가 `doPost`를 마친 뒤 302를 준다는 전제(content 단계 재시도 때 첫 실행이 끝났다는 전제), UrlFetch 시간 초과 뒤 Sheets 쓰기가 늦게 반영될 가능성, Apps Script 실행 한도. G를 정하는 근거다.
- 같은 실행 안에서 REST batchUpdate 직후 SpreadsheetApp 읽기가 옛 값을 주는지.
- 잠금 없는 읽기와 명부 쓰기가 겹치는 빈도(Apps Script 실행 로그). 운영에서 측정할 항목이다.

## 11. 위험

- 참조 중인 파일을 잘못 휴지통에 넣으면 그 키의 읽기와 쓰기가 모두 `INVALID_STATE`로 멈춘다. `directory`라면 사이트 전체가 멈춘다(재현 확인). 완화책은 합집합 참조 판정, 휴지통 이동 직전 재확인, 셀 수 대조, 영구 삭제 대신 휴지통, verify 자동 복원, 사이트 밖 `traceOverflowUndo`다.
- G가 실제 실행 시간보다 짧으면 잠금 없는 읽기가 503을 받는다. 6분 한도와 Sheets 지연 반영은 미검증이라 기본값을 24시간으로 크게 잡았다.
- 시트 직접 편집, Sheets 버전 복원, 통합문서 사본, 같은 결과 폴더를 쓰는 다른 설치본은 단조성 전제를 깬다. 휴지통 자동 비움 뒤에 옛 포인터가 되살아나면 복구할 수 없다.
- 백업에 들지 않는 키(§5)는 휴지통 보존 기간이 지나면 복구 수단이 없다.
- 통합문서 수준 TextFinder의 동작과 속도, DriveApp 할당량, continuation token 수명은 실측하지 않았다.
- 쓰기형 단계가 잠금을 잡는 동안 사용자 저장이 기다린다. 호출당 예산을 넘기면 저장이 실패할 수 있다.
- description 표시는 파일의 modifiedTime을 바꾼다. 이 값에 의존하는 코드는 없지만 다른 도구가 의존하는지는 확인하지 않았다.
- 하니스 충실도의 한계: getFiles의 휴지통 포함 여부, 휴지통 파일의 `getFileById`, TextFinder 정확 일치, batchUpdate 원자성은 모의 구현 기준이다.
- `createFile` MIME 기록 등 하니스 변경이 기존 테스트 결과를 바꿀 수 있다. 전후 비교가 필요하다.
- 정리해도 삭제한 학생 정보는 백업 part, 연습 폴더, Drive 휴지통(약 30일, 미검증), Sheets 버전 기록에 남는다.
- 정리 전까지, 그리고 정리 주기 사이에도 사본은 계속 생긴다. 3-A3 뒤에도 CSV 명부 패널은 행마다 명부를 쓴다(§2.4).
- Worker만 배포되고 Apps Script를 갱신하지 않으면 `UNKNOWN_OPERATION`(→ 503)이 난다. 반대 순서면 화면에 기능이 나타나지 않을 뿐이다. 설치 순서와 확인 절차가 필요하다.
- v1 `Code.gs`의 `trace-long-text` 누적과 D1 결과 폴더 재사용(`d1-library.ts:558, 612`)은 범위 밖이며 점검에서 "다른 종류"로만 센다.

## 12. 소유자 작업 절차

원본 절차와 두 군데가 다르다. "Sites에서 빌드·버전 저장·게시" 단계는 옛 배포 방식이라 현재의 Worker 배포로 바꿔 적었다. 스테이징 검증은 원본에서 설치 뒤의 "(권장)" 단계였으나 2026-09-27 결정에 따라 설치 앞의 필수 단계(4번)로 옮겼다.

1. §1의 정책을 정한다. 휴지통 이동만 할지 영구 삭제까지 할지, G(권장 24시간), 옛 명부·학생 문서 판의 보존 필요, 백업·연습 폴더의 보존 기한, 휴지통과 격리 폴더 가운데 무엇을 쓸지. 삭제한 학생 정보의 보존 기한은 학교 개인정보 보호 담당자에게 확인한다.
2. 운영 사이트의 `TRACE_SCHOOL_STORAGE`가 google인지 확인한다. 통합문서 사본을 만들거나 Sheets 버전 기록으로 복원한 적이 있는지, **이 결과 폴더를 쓰는 다른 TRACE 통합문서(스테이징·이전·롤백용 포함)가 없는지** 알려 준다(반박 검증 추가).
3. (선택, 읽기만) Drive 웹에서 결과 폴더를 `trace-document-`로 검색해 대략의 개수와 용량을 확인한다. 파일은 열지 않는다.
4. 가상 자료만 있는 별도 Google 계정에서 §10의 스테이징 검증을 마친다(2026-09-27 결정으로 필수).
5. 코드 병합 뒤 로컬에서 `scripts/prepare-school-package.mjs`로 Git 제외 `work/` 아래에 새 설치 패키지를 만든다. bound Apps Script 프로젝트에 `SchoolOverflow.gs`를 새 파일로 추가하고 나머지 `.gs`를 교체한 뒤 저장한다. `appsscript.json`의 OAuth 범위(drive, spreadsheets 등)는 바뀌지 않으므로 재승인이 필요 없을 것으로 추정한다. Google이 승인을 요청하면 소유자가 직접 확인한다. 시간 기반 트리거는 쓰지 않으므로 `script.scriptapp` 범위를 추가하지 않는다.
6. "배포 관리"에서 기존 웹 앱 배포를 새 버전으로 갱신한다(새 배포를 만들면 주소가 바뀐다). 사이트의 연결 확인을 통과하는지 본다.
7. 운영 Worker를 배포해 새 API와 관리자 화면을 반영한다(별도 승인). Apps Script를 먼저 설치한 뒤 Worker를 배포한다. GitHub push만으로는 배포되지 않는다.
8. 관리자 화면에서 "저장소 사본 점검"을 실행해 개수와 용량을 공유한다. 정리 여부는 이 숫자를 보고 결정한다.
9. 정리를 승인하면 점검 모드에서 백업 완료(가능하면 복구 연습까지) → 점검 모드 해제 → 정리 시작(확인) → mark 완료 → 24시간 이상 대기 → sweep → verify 순으로 진행한다. 로그인·명부·학생 화면이 정상인지 확인한다.
10. 사이트가 열리지 않거나 이상이 생기면 Apps Script 편집기에서 `traceOverflowUndo(jobId)`를 실행한다(반박 검증 추가). sweep 뒤의 cancel·undo 의미는 구현 때 정한 대로 절차에 적는다(§4.6).
11. 휴지통 보존 기간에는 휴지통을 수동으로 비우지 않는다. 이상이 있으면 알려 준다. 영구 삭제나 수동 비움은 별도로 승인한다.

## 13. 미해결 질문

- 운영 결과 폴더에 쌓인 `trace-document-*` 파일 수와 용량, 그 가운데 미참조 비율. 실자료 접근이 금지되어 측정하지 않았다.
- `directory`와 `student/*` 문서의 실제 JSON 크기와 쓰기 빈도.
- 운영에 설치된 Apps Script가 저장소의 `google/*.gs`와 같은가. 인계 문서 기준으로 운영 설치본은 2026-09-20판이고, 저장소 이력에서 `SchoolStore.gs`는 기준선 ef689a6 이후 바뀌지 않았다. 그 이전 배포본의 동작은 이력으로 확인할 수 없다.
- 결과 폴더에 v1 파일(`trace-long-text-*.txt`, `results/` 업로드)이나 D1 자료실 게시본이 섞여 있는가. D1 설정에서 폴더 ID를 재사용했는가. v1 경로가 지금도 운영에서 쓰이는가.
- 실제 복구 절차에서 연습 후보 통합문서를 운영 저장소로 승격할 계획인가. 그렇다면 후보의 `trace-document-*` 파일은 백업 폴더 안의 살아 있는 데이터가 되고 백업 보존·정리 정책에 반영해야 한다. 현재 후보의 `@blob:`은 운영 `resultsFolderId` 검사(`checkedResultFile`)를 통과하지 못한다.
- 점검 모드에서도 허용되는 쓰기(인증 세션 등)가 넘침 파일을 만들지 않는가.
- 운영 중 Sheets 버전 기록 복원을 복구 수단으로 쓸 가능성이 있는가. 있다면 휴지통 보존 기간이 그 복원 창보다 길어야 한다. 설계는 "버전 복원 금지"를 운영 문서에 적는 쪽으로 정리했다(§4.7).
- CAS가 revision만 필요한데도 현재 넘침 파일 전체를 복호하는 동작(`SchoolStore.gs:76`)을 유지할 것인가. 유지하면 잘못 지운 파일을 쓰기 단계에서 빨리 발견하고, 바꾸면 Drive 읽기가 줄지만 그 안전망이 사라진다.
- Google 백업 키 필터(`SchoolBackup.gs:68`)에 `pilot-feedback`이 빠진 것은 의도인가(D1 백업에는 있음).
- D1으로 전환할 경우 Cloudflare D1 Time Travel이 덮어쓴 옛 값을 얼마나 보존하는가(외부 지식, 미검증).

## 14. 원본 기록

- 로컬 보관: `work/design-archive-20260926/wf_d2194af2-2c8.journal.jsonl`(Git 제외, 이 컴퓨터에만 있음). JSON Lines 13줄이며 `{"type":"result"}` 줄 6개가 결과다. 6~9번째 줄은 코드 조사 4건(쓰기 경로와 원자성, D1 비교와 하니스, 백업·복구·이력, 넘침 값 생성·해석 지점), 11번째 줄은 종합 설계(rootCause, design, whenSafeToDelete, existingAccumulation, changes, preTests, risks, ownerSteps, keyClaims), 13번째 줄은 반박 검증(checked, corrections)이다.
- 관련 문서: [로드맵](ROADMAP.md) 3단계 표의 3-P, [개발 인계](DEVELOPMENT_HANDOFF.md), [학교 배포 절차](SCHOOL_DEPLOYMENT.md)(넘침 파일의 "불변 JSON" 기술과 Apps Script 설치), [학생 아이디 로그인 설계](STUDENT_ID_LOGIN.md)(3-P 연기 기록과 3-A3·3-A4), [저장소 연결 신뢰성 검토](STORAGE_RELIABILITY_DECISION.md), [D1 개발 기록](D1_DEVELOPMENT.md).
