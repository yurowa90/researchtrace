# 학생 아이디 로그인 설계 (로드맵 3-A)

기준일: 2026-09-26. 학생은 Google 없이 `학년도+학번` 아이디와 8자리 인증키로 로그인하고, 교사·관리자는 현행 Google+인증키를 유지한다는 사용자 결정([요구사항 §2·§3](PRODUCT_REQUIREMENTS.md))을 구현하기 위한 명세다. 설계 조사 4건, 종합, 보안·정확성 반박 검증 2건을 거쳤고 코드는 `main` a82978f 기준으로 읽었다. 이 문서의 수치 가운데 **추정**이라고 적은 것은 측정하지 않은 값이다.

이 문서는 설계이며 구현·배포 상태가 아니다. 각 항목의 진행 상태는 [인계 문서](DEVELOPMENT_HANDOFF.md)에 적는다.

## 1. 구조 결정

기존 Google 로그인 흐름(`start`·`callback`·`finish`·`bootstrap`·`recover`·`transfer`)과 `session()`·`sessionWithDirectory()`는 고치지 않고, 학생 전용 경로를 옆에 추가한다. 새 경로는 런타임 값 `TRACE_STUDENT_LOGIN`이 정확히 `id`일 때만 켜진다. `TRACE_AUTH_MODE`는 옛 Sites 헤더 로그인 차단을 겸하므로 바꾸지 않는다.

1. **키 미발급은 `Student.accountId = null`로 표현한다.** 계정 행은 학급별 발급 때 만든다. 한 커밋의 변경은 100개가 상한(`google/SchoolStore.gs:67`, `lib/trace/d1-store.ts:116`)이어서, 등록 때 학생마다 계정을 만들면 수백 명을 명부 쓰기 한 번으로 등록할 수 없다.
2. **아이디→계정은 명부에서 찾는다.** 별도 `login/` 색인을 두면 커밋 한도에 걸리고 명부와 어긋날 수 있는 두 번째 원천이 생긴다. 명부에는 학생의 현재 (학년도, 학번)만 있으므로 진급이 반영되는 순간 옛 아이디는 어느 계정에도 연결되지 않는다.
3. **이메일 없는 학생 계정 ID는 `mac(secret, "student-account-id", Student.id)`다.** 기존 `mac(secret, "account-id", email)`과 목적 문자열이 달라 섞이지 않는다. 기존 `auth.ts` 호출부는 바꾸지 않고 새 코드만 `lib/trace/account-id.ts`를 쓴다.
4. **학생 키는 36자 집합의 8자리이고 입력은 대소문자·공백을 무시한다.** 숫자 `23456789`, 영문 소문자 `abcdefghjkmnpqrstuvwxyz`, 기호 `! ? @ & /`다. 세 종류가 모두 든 키만 쓰므로 공간은 1,667,929,294,080개(40.6비트)다. 대소문자를 구분하면 공간은 늘지만 휴대폰 자동 대문자와 인쇄 혼동이 생겨 대소문자 무시로 정했다(2026-09-27 사용자 결정). 기호 다섯 개는 iPhone·삼성·Gboard 한국어 자판에서 입력이 쉬운지 실기기로 확인한 뒤 확정한다.
5. **관리자가 직접 정하는 키도 같은 36자 집합으로 제한한다.** 요구사항의 "헷갈리는 글자와 입력하기 어려운 기호는 쓰지 않는다"를 그대로 적용한 것이다. 설계 초안은 ASCII 기호 대부분을 허용했으나 결정과 어긋나 고쳤다.
6. **모든 로그인 거절은 같은 403이다.** 미등록·미발급·비활성·졸업·잠금·키 불일치를 구분할 수 없어야 한다. 쓰기 유무에서 생기는 시간 차는 거절 응답의 최소 대기 시간으로 메운다.
7. **잠금은 기기 단위로 센다.** 기기 식별은 `__Host-trace-device` 쿠키이고 저장소에는 해시만 둔다. 로그인에 성공한 (계정, 기기)만 신뢰 기기가 되며, 신뢰 기기는 다른 기기의 실패로 막히지 않는다. IP는 세지 않는다(학교 NAT).
8. **미등록 아이디 시도는 저장소에 쓰지 않는다.** 쓰기는 로그인 가능하고 잠기지 않은 계정에서만 일어난다.
9. **발급 결과에는 키를 남기지 않는다.** 응답에만 담고, 영수증에는 `{saved, count, withheld: true}`만 둔다. 쪽지는 종이로만 인쇄한다.
10. **진급은 반편성 대응표로 일괄 처리한다.** 계정 행을 건드리지 않으므로 키와 세션이 유지되고 로그인 아이디만 바뀐다. 과거 (학년도, 학번)은 `Student.enrollments`에 쌓고 다시 배정하지 않는다.

## 2. 항목과 순서

| 항목 | 내용 | 선행 | Apps Script 재설치 |
|---|---|---|---|
| 3-A1 | 공용 순수 모듈(아이디·키·계정 ID·명부 판정). 런타임에 연결하지 않음 | — | 없음 |
| 3-A2 | 모델·권한·백업 불변식: 키 미발급 학생과 이메일 없는 학생 계정 수용 | 3-A1 | **있음**(`SchoolBackup.gs`) |
| 3-A3 | 학생 묶음 등록(명부 한 번 쓰기)과 아이디 학생의 학적 수정 | 3-A2 | 없음 |
| 3-A4 | 학급 단위 키 발급·재발급·직접 지정과 인쇄 쪽지 | 3-A3 | 없음 |
| 3-A5 | 학생 로그인 서버 경로와 기기 단위 잠금 방지(기본 꺼짐) | 3-A1, 3-A2 | 없음 |
| 3-A6 | 로그인 화면: 학생 아이디 카드와 교직원 Google 카드 | 3-A5 | 없음 |
| 3-A7 | 옛 이메일·생년월일 학생 등록 경로 폐쇄, 테스트 픽스처 이전 | 3-A4, 3-A5 | 없음 |
| 3-A8 | 일괄 진급·졸업 묶음. 마감 2027-01 말 | 3-A3, 3-A4, 3-A5 | 없음 |

학생 테스터(T-7)의 실제 등록은 3-A2 설치와 3-A3~3-A6 배포가 끝난 뒤다. 3-P(명단 사본 정리)는 2026-09-27 사용자 결정으로 학생 테스트 뒤로 미뤘다(가상 자료용 별도 Google 계정에서 먼저 검증해야 하므로). 3-A7과 3-A8은 그 뒤에 해도 된다. 선행 조건이던 결정 문서(#7)와 3-0 분류기(#8)는 2026-09-27 병합했다.

## 3. 3-A1 명세 (공용 순수 모듈)

새 파일만 추가하고 기존 파일은 고치지 않는다. 화면에서도 쓰므로 서버 전용 모듈을 import하지 않는다(`account-id.ts`는 서버에서만 쓴다). 외부 의존성을 추가하지 않는다. 선 테스트는 `tests/trace-login-id`, `trace-login-key`, `trace-account-id`, `trace-key-policy`, `trace-student-roster`, `trace-directory-check`와 사례 파일 `tests/directory-invariant-cases.json`이다.

### `lib/trace/login-id.ts`

- `normalizeLoginId(raw: unknown): { year: number; number: string } | null` — 문자열이고 40자 이하 → NFKC → 모든 공백(`\s`)과 대시류(`-`, U+2010~2015, U+2212, U+FE63, U+FF0D) 제거 → ASCII 숫자 9자리 → 앞 4자리 2000~2100 → 뒤 5자리가 `parseStudentNumber` 통과. 하나라도 어긋나면 `null`.
- `formatLoginId(year, number)` → `"2026-10101"`.
- `loginIdOf(student)` → 학년도·학번이 위 규칙을 통과하면 표시형, 아니면 `null`(비표준 옛 학번).

### `lib/trace/key-policy.ts`

- 상수: `KEY_DIGITS = "23456789"`, `KEY_LETTERS = "abcdefghjkmnpqrstuvwxyz"`, `KEY_SYMBOLS = "!?@&/"`, `KEY_ALPHABET = KEY_DIGITS + KEY_LETTERS + KEY_SYMBOLS`(이 순서).
- `randomLoginKey(nextByte?: () => number): string` — 바이트를 하나씩 받아 252 미만이면 `KEY_ALPHABET[b % 36]`을 붙이고, 252~255는 버린다. 8자가 되면 세 종류가 모두 있는지 보고, 없으면 초안 전체를 버리고 처음부터 다시 뽑는다. 기본 `nextByte`는 `crypto.getRandomValues`로 채운 버퍼에서 꺼낸다.
- `canonicalStudentKey(raw: unknown): string | null` — NFKC → 모든 공백 제거 → A~Z만 소문자로 → 길이 1~64가 아니면 `null`. 문자 집합은 검사하지 않는다(하이픈·비ASCII는 그대로 남는다). 발급·지정·로그인 비교가 모두 이 값을 HMAC한다.
- `validateCustomKey(raw, { year?, number, name }): { ok: true } | { ok: false; reason }` — 정규형에 대해 아래 순서로 검사하고 처음 걸린 사유 하나만 돌려준다. 결과에 입력값을 담지 않는다.
  1. `length`: 8~64자가 아님
  2. `charset`: `KEY_ALPHABET` 밖의 글자
  3. `classes`: 숫자·영문·기호 중 없는 종류
  4. `contains_number`: 5자리 학번 포함(학년도가 든 아이디 형태는 `0`·`1` 때문에 2에서 이미 걸린다)
  5. `contains_name`: 이름 변환형 포함. 이름을 NFC로 바꾸고 공백을 뺀 뒤, 한글 음절만이면 전체 이름(2음절 이상)과 첫 음절을 뺀 이름(3음절 이상일 때)을 두벌식 자판 입력형과 로마자 표기 기본형(음운 변화 없음, 받침 대표음)으로 바꾼다. 한글이 아니면 영문자만 남긴 소문자형을 쓴다. 4자보다 짧은 변환형은 검사하지 않는다. 두벌식의 겹자음·ㅒ·ㅖ(Shift 입력)는 소문자로 비교한다.
  6. `common`: `@→a, 4→a, 3→e, 5→s, 7→t, 8→b, 9→g, !→i`로 되돌린 문자열에 차단 단어가 들어 있음. 차단 목록은 `password, qwerty, teacher, student, master, secret, sarang, haksaeng, sunsaeng, trace, hakgyo, iloveyou, admin, school, korea, seoul, letmein, welcome`으로 한정하고, 바꿀 때는 테스트와 함께 바꾼다.
  7. `keyboard`: 자판 행 `qwertyuiop`, `asdfghjkl`, `zxcvbnm`에서 정·역방향으로 이어지는 4자
  8. `sequence`: 문자 코드가 1씩 늘거나 줄어드는 4자(`abcd`, `2345`, `zyxw`)
  9. `repeat`: 같은 글자 3연속, 또는 키 전체가 짧은 단위의 반복(`k7!mk7!m`)

### `lib/trace/account-id.ts`

- `emailAccountId(secret, email)` = `mac(secret, "account-id", email)`(현행 식과 같다).
- `studentAccountId(secret, studentId)` = `mac(secret, "student-account-id", studentId)`.

### `lib/trace/student-roster.ts`

- 타입 `EnrollmentStatus = "promoted" | "retained" | "corrected" | "graduated" | "left"`, `Enrollment = { year, number, grade, className, status, at }`. `corrected`는 키를 받은 학생의 학번을 학적 수정으로 고쳤을 때 옛 값을 남기는 항목이다. 3-A2에서 `model.ts`로 옮긴다.
- `normalizeStudentName(raw)` — NFC → trim → 1~80자. 숫자(`\p{Nd}`), 밑줄, 제어·서식 문자(`\p{Cc}`, `\p{Cf}`)가 있으면 `null`.
- `parseStudentPaste(text)` → `{ rows: {number, name}[], errors: number[] }`. 줄마다 탭이 있으면 탭, 없으면 쉼표로 나누고 앞의 두 칸만 쓴다. 빈 줄은 건너뛰고, 첫 비어 있지 않은 줄의 첫 칸이 `학번`이면 머리글로 건너뛴다. 칸이 모자라거나 비면 1부터 센 줄 번호만 `errors`에 넣는다. 학번 형식은 여기서 검사하지 않는다.
- `aliasIndex(directory, archiveIndex)` → `Map<"학년도/학번", studentId>`. 재학·보관 학생의 현재 값과 모든 `enrollments`를 모은다.
- `planRegistration(directory, archiveIndex, year, rows)` → `{ yearOutOfRange, add, skip, nameConflicts, retired, duplicates, invalid }`.
  - 학년도는 정수 2000~2100이고, 재학생이 있으면 재학생 최소 학년도 이상·최대 학년도+1 이하다. 벗어나면 `yearOutOfRange: true`이고 나머지는 모두 빈 배열이다.
  - 행마다: 학번이 `parseStudentNumber`를 통과하지 않거나 이름이 정규화되지 않으면 `invalid`(행 번호, 0부터). 유효한 행 가운데 같은 학번이 둘 이상이면 모두 `duplicates`(학번 한 번). 같은 학년도·학번의 재학생이 있으면 NFC 이름이 같을 때 `skip`, 다를 때 `nameConflicts`. 재학생은 아니지만 `aliasIndex`에 있으면 `retired`. 나머지는 `add`(NFC 이름).
  - `add` 밖의 결과에는 학번과 행 번호만 담는다.
- `splitRegistration(rows, jobId)` — 학번순으로 정렬해 500명씩 나누고 `requestId`를 `<jobId>_1`, `_2`…로 붙인다. 입력 순서와 무관하게 결과가 같다. 입력이 바뀌면 화면이 새 `jobId`를 만든다(같은 번호로 다른 입력을 보내면 영수증 409가 나므로).

### `lib/trace/directory-check.ts`

`checkDirectory(directory, archiveIndex): string[]`는 위반 코드를 정렬·중복 제거해 돌려준다. 이름·학번·계정 값은 담지 않는다. `student/<id>` 문서의 존재는 요구하지 않는다.

| 코드 | 조건 |
|---|---|
| `student_id_duplicate` | 학생 id가 명부와 archive-index 전체에서 두 번 이상 |
| `account_id_invalid` | `accountId`가 `null`도 43자 base64url도 아님(빈 문자열·필드 누락 포함). 재학·보관 모두 |
| `account_shared` | 두 재학생이 같은 형식 유효 `accountId`를 가짐 |
| `student_member_missing` | 형식 유효 `accountId`를 가진 재학생에 대해 그 id의 `role: student` 멤버가 정확히 1개가 아님(교사 계정에 연결된 경우 포함) |
| `member_student_mismatch` | 그 멤버가 1개인데 `studentId`가 이 학생이 아님 |
| `member_orphan` | `role: student` 멤버의 `studentId`에 해당하는 재학생이 없음 |
| `member_link_mismatch` | 재학생은 있으나 그 학생의 `accountId`가 멤버 id와 다름(키 미발급 학생을 가리키는 경우 포함) |
| `enrollment_order` | 이력이 학년도 오름차순이 아님(같은 해는 허용) |
| `enrollment_duplicate` | 같은 (학년도, 학번) 이력이 둘 이상 |
| `enrollment_invalid` | 재학생 이력 또는 보관 학생의 마지막 전 이력이 알 수 없는 상태, `graduated`·`left`, 현재 학년도보다 늦음, 또는 현재 (학년도, 학번)과 같음 |
| `archive_enrollment_mismatch` | 보관 학생의 이력이 있는데 마지막 항목이 최종 (학년도, 학번)과 다르거나 상태가 `graduated`·`left`가 아님 |

연결 규칙(`account_shared`~`member_link_mismatch`)은 재학생에게만 적용한다. 졸업하면 멤버가 지워지고 `accountId`는 남기 때문이다. 이력이 없거나 빈 보관 학생은 3-A2 이전 자료로 허용한다. 같은 (학년도, 학번)을 다른 학생이 다시 쓰는 것은 여기서 위반이 아니며, 서비스의 쓰기 직전 점검(`aliasIndex`)이 막는다.

## 4. 3-A2~3-A8 요약과 검증 반영 사항

각 항목의 선 테스트는 시작할 때 이 절을 기준으로 작성한다.

**3-A2 모델·권한·백업.** `Student.accountId: string | null`, `Student.enrollments?`, `Account.email`·`Member.email: string | null`. `access.ts`의 학생 분기는 키 발급 학생이고 행위자 id가 비어 있지 않을 때만 비교한다(지금은 행위자 id와 학생 `accountId`가 모두 `null`이면 `null === null`로 열람이 허용된다). 재적 이력은 관리자에게만 보내고, 관리자의 학생 화면 미리보기는 키 미발급이면 409로 바꾼다(지금은 `accountId || ""` 때문에 404가 나며, 이 보호를 그냥 지우면 안 된다). 복구 스키마(`recovery.ts`, `d1-backup.ts`)는 학생 계정을 "이메일 있음(id=emailAccountId, identityHash 필수)" 또는 "이메일 null(id=studentAccountId, identityHash 빈 값)" 두 형태만 받는다. `admin-transfer.ts:289`의 `email.endsWith`도 null에 대비한다. GAS `SchoolBackup.gs:197`과 인증복원 최종 단계, D1 예행연습·인증복원 최종 단계가 `checkDirectory`와 같은 규칙을 쓴다. D1 예행연습은 archive-index도 같은 단계의 staged 값을 먼저 찾는다. manifest 복원은 경고만 한다. 관리자 쓰기 직전 점검은 "이번 변경이 새로 만든 위반"만 거부한다(기존 불일치 때문에 모든 등록이 막히지 않게). 설치 직후 Google 운영과 D1 시험판에서 예행연습을 한 번씩 돌려 숨은 불일치를 확인한다. 선 테스트는 `tests/trace-unissued-student.test.mjs`와 `trace-admin-recovery`·`trace-google`·`trace-d1-backup`의 3-A2 항목이고, 가상 학생을 넣는 도우미는 `tests/trace-id-student-fixture.mjs`다.

**3-A3 묶음 등록·학적 수정.** 선 테스트는 `tests/trace-student-registration.test.mjs`와 `tests/trace-id-student-edit.test.mjs`다.

- 오류 코드: `TraceError`에 선택 인자 `code`를 더하고, `lib/trace/http.ts`의 `failure()`가 있으면 응답 JSON에 `code`를 싣는다. 쓰는 코드는 `YEAR_OUT_OF_RANGE`, `INVALID_ROWS`, `DUPLICATE_NUMBERS`(400), `NAME_CONFLICT`, `ALIAS_RETIRED`, `NUMBER_TAKEN`, `GROUP_CONFLICT`, `REQUEST_REUSED`(409)다. 기존 "요청 번호가 다른 입력에 사용되었습니다" 오류에도 `REQUEST_REUSED`를 붙인다. 메시지에는 학번과 행 번호만 넣고 이름은 넣지 않는다.
- `registerStudents`(관리자 전용, 점검 중 409): 입력은 strict `{ year: 2000~2100 정수, students: [{ number, name }] 1~500, classGroups?: boolean(기본 true) }`. `planRegistration(명부, archive-index, year, students)`로 판정하고, 학년도 범위·무효 행·중복·이름 충돌·재사용 금지 중 하나라도 있으면 아무것도 쓰지 않는다. 같은 학년도·학번·이름의 기존 학생은 건너뛴다. 새 학생은 `{ id: 무작위 UUID, name(NFC), number, grade, year, className, accountId: null, status: "active" }`이고 계정·멤버·학생 문서를 만들지 않는다.
- 학급 그룹(`classGroups`가 참일 때): 추가·건너뛴 학생이 속한 (학년도, 학년, 반)마다 id `class-<학년도>-<학년>-<반 두 자리>`, 이름 `<학년>학년 <반>반 (<학년도>)`, 종류 `class`, 교사 없음. 같은 id가 이미 있으면 종류가 `class`이고 이름이 이 규칙과 같을 때만 학생을 합류시키고 교사는 유지한다. 아니면 `GROUP_CONFLICT`로 전체를 거부한다.
- 커밋: 한 요청은 커밋 1회, 명부 값 쓰기 1회, 변경 6개 이하(관리자 guard, 명부, `audit/registration/<requestId>`, 영수증 등). 감사 기록은 `{ actorId, at, year, added, skipped }`만 담는다. 영수증 digest는 `mac(secret, "account-request/" + actorId, 요청 본문)`이다(이름을 digest로 추측하지 못하게). 결과는 `{ saved: true, added, skipped, groups }`이며 `groups`는 이번 요청의 학생이 속한 학급 그룹 수다.
- 학적 수정(`student` 작업): 계정에 이메일이 있는 옛 학생은 현행 그대로다. 키 미발급이거나 이메일 없는 계정의 학생은 `birthDate`가 오면 400, 학번은 `parseStudentNumber`를 통과해야 하고, 학년도는 바꿀 수 없다(400, 진급은 3-A8). 다른 학생의 현재 (학년도, 학번)이면 409 `NUMBER_TAKEN`, 다른 학생의 이력(보관 학생 포함)에 있으면 409 `ALIAS_RETIRED`다. 인증키·`credentialVersion`·`identityHash`는 바꾸지 않고, 이름이 바뀌면 계정과 멤버의 이름만 갱신한다. 키를 받은 학생의 학번이 바뀌면 옛 값을 `{ year, number, grade, className, status: "corrected", at }` 이력으로 남긴다(키 미발급 학생의 오타 수정은 남기지 않는다). 자동 학급 그룹에 있던 학생은 새 반의 자동 학급 그룹으로 옮긴다(없으면 만든다). 감사 기록에는 바뀐 필드만 `{ before, after }`로 남긴다.
- 졸업: `graduate: true`에 `reason: "graduated" | "left"`(기본 `graduated`)를 받는다. archive-index 항목의 `enrollments` 끝에 `{ year, number, grade, className, status: reason, at }`를 붙인다. 학생 문서가 없으면(revision 0) `student/<id>`에 null을 쓰지 않고 `archive/<id>`는 빈 문서로 만든다. 키 미발급 학생은 `account/null`을 읽지 않는다.
- 화면: 관리자 패널에 `app/school/student-register-panel.tsx`(학년도 선택, `학번,이름` 붙여넣기, 한 명 입력, 미리보기, `splitRegistration`으로 나눠 전송, 입력이 바뀌면 새 작업 번호). 학생 목록·상세에 "인증키 미발급 · 로그인 불가" 표시, 아이디 학생 학적 수정 화면에서 생년월일 칸을 숨기고 "키 유지"로 안내한다. 파일 이름 선택 입력(3-0의 `parseStudentFileName`)은 3-3 화면에서 연결한다.

**3-A4 키 발급.** 선 테스트는 `tests/trace-student-keys.test.mjs`다.

- `write` 작업 `issueStudentKeys`(관리자 전용): 입력 strict `{ studentIds: id[] 1~40(중복 불가), reissue?: boolean, releaseTrusted?: boolean(reissue일 때만), key?: string(학생 1명일 때만) }`. 규칙을 어기면 스키마 오류(400).
- 대상 검사(하나라도 걸리면 아무것도 쓰지 않는다): 모두 명부의 재학생(아니면 404) → 계정 이메일이 있는 옛 학생이면 400 `LEGACY_STUDENT`("옛 이메일 학생은 계정 재발급을 이용하세요") → 같은 (학년도, 학년, 반)이 아니면 400 `MIXED_CLASSES` → 이미 발급된 학생이 섞였는데 `reissue`가 아니면 409 `ALREADY_ISSUED`.
- 첫 발급(accountId null): 계정 id는 `studentAccountId(secret, 학생 id)`. 그 자리에 계정 행이 이미 있으면(값 또는 revision이 있으면) 409 `ACCOUNT_EXISTS`(버전 1로 되돌리면 옛 세션이 살아날 수 있으므로). 계정 `{ id, email: null, name, role: "student", active: true, allStudents: false, studentId, subject: null, credentialVersion: 1, credentialHash: mac(secret, "credential/" + id, 정규형 키), identityHash: "" }`와 멤버를 만들고 학생의 `accountId`를 채운다.
- 재발급: 계정은 이메일 없는 학생 계정이어야 한다. `credentialHash`를 바꾸고 `credentialVersion`을 1 올려 기존 세션을 끝낸다. 실패 집계는 지우지 않는다. `releaseTrusted`면 `rate/<aid>/id-login`의 `trustEpoch`를 1 올린다(다른 필드는 유지, 행이 없으면 `{ failures: 0, until: 0, devices: {}, trustEpoch: 1 }`).
- 키: `key`가 있으면 `validateCustomKey(key, { year, number, name })`를 통과해야 한다. 실패하면 400 `INVALID_KEY`이고 메시지는 사유별 한국어 안내(예: 학번 포함이면 "인증키에 학번을 넣을 수 없습니다")이며 입력을 되풀이하지 않는다. 같은 키를 여러 학생에게 주지 못하도록 `custom-key/<mac(secret, "custom-key", 정규형)>` = `{ studentId }` 색인을 두고, 다른 학생의 색인이 있으면 409 `KEY_REUSED`. `key`가 없으면 `randomLoginKey()`.
- 커밋 1회: 계정 N개, 명부(첫 발급이 섞였을 때만 값, 아니면 guard), 필요한 잠금 행·색인, 감사 `audit/key-issue/<requestId>` = { actorId, at, studentIds, reissue, custom }(키·이름 없음), 영수증. 영수증 digest는 `mac(secret, "account-request/" + actorId, 요청 본문)`이고, 영수증에 저장하는 결과는 `{ saved: true, count, withheld: true }`뿐이다.
- 응답: `{ saved: true, count, keys: [{ studentId, loginId: "2026-10101", key, custom: false }] }`. 직접 지정 키는 `key: null, custom: true`로 되돌려 주지 않는다. 응답이 유실돼 같은 요청 번호로 다시 보내면 영수증의 `{ saved: true, count, withheld: true }`를 돌려주고 키를 다시 만들지 않는다(화면은 재발급을 안내한다).
- `account` 작업: 이메일 없는 학생 계정에 `reissue`나 `personalPassword`를 보내면 다른 검사보다 먼저 400 `USE_CLASS_ISSUE`("학생 인증키는 학급 발급 화면에서 재발급하세요"). `active` 전환은 허용한다.
- 화면 `app/school/key-slips.tsx`: 학급 선택 → 학생별 발급 상태 → 미발급 학생을 기본 선택해 발급(재발급은 확인 후) → 인쇄 미리보기 → `window.print()`. 쪽지 항목은 학년도, 아이디(`2026-10101`), 이름, 공백으로 4+4를 띄운 키, 발급일, 키에 든 기호의 읽는 법, "영문 대소문자 구분 없음 · 진급해도 키 유지 · 잃어버리면 담임 선생님을 통해 재발급". JSON·CSV 내려받기, 전체 복사, 브라우저 저장소, URL·콘솔 출력 경로를 두지 않고, "인쇄 완료·화면에서 지우기"로 메모리를 비우며 페이지를 떠날 때 경고한다. 직접 지정 입력칸은 `validateCustomKey`로 먼저 검사한다. 관리자 패널에 학급 발급 진입점, 학생 상세에 "인증키 발급·재발급" 버튼을 둔다.

**3-A5 로그인 서버.** 선 테스트는 `tests/trace-student-login.test.mjs`(서비스)와 `tests/trace-student-login-routes.test.mjs`(라우트)다. 검증에서 받은 수정을 모두 반영한 계약이다.

- `SchoolAuth.studentLogin(loginId, key, deviceToken)` → `{ session, device }`. `device`는 새로 발급한 기기 값이다(성공할 때마다 바꿔, 공용 PC에 미리 심어 둔 값이 신뢰 기기가 되는 것을 막는다). `deviceToken`은 43자 base64url이어야 한다.
- 거절은 모두 `LoginRejected`(403, `LOGIN_REJECTED`)이고 문구는 "아이디 또는 인증키가 맞지 않거나 잠시 로그인이 제한되었습니다. 15분 뒤 다시 시도하고, 계속 안 되면 담임 선생님께 문의하세요."다. `LoginRejected`에 선택 인자 message를 더한다(교사 경로 문구는 그대로). 로그는 `{ event: "trace_login_rejected", reason, diagnosticId }` 한 줄이고, 사유는 `student_id_format`, `student_key_format`, `student_id_unknown`, `student_id_ambiguous`, `student_not_loginable`, `student_locked`, `student_reservation`, `credential`이다.
- 순서: 아이디 정규화(실패 시 저장소 미접근) → 키 정규화(`canonicalStudentKey`, 실패 시 미접근) → 발급 아이디 캐시 → 명부 읽기 → 재학생 일치(0명 unknown, 2명 이상 ambiguous) → `getMany([account/<aid>, rate/<aid>/id-login, rate/<aid>/trusted/<hash(기기)>])` → 로그인 가능 판정(계정 활성, role student, email null, id·studentId 일치, 43자 해시, 명부 멤버가 활성 학생) → 잠금 판정 → 예약 커밋 → 키 비교 → 성공 커밋.
- 발급 아이디 캐시: Worker 메모리에 서버 비밀별로 "로그인 아이디 → 로그인 가능/불가"를 둔다. 명부를 읽을 때마다 새로 만든다. 마지막으로 만든 지 10초가 안 됐고 아이디가 "로그인 가능"이 아니면 저장소를 부르지 않고 거절한다(없음 → unknown, 불가 → not_loginable). 그래서 없는 아이디를 대량으로 넣어도 저장소 호출은 10초에 한 번이고, 키를 막 발급한 학생은 최대 10초 동안 거절될 수 있다.
- 행: `rate/<aid>/id-login` = `{ failures, until, devices: { <hash(기기)>: 횟수 }, trustEpoch }`(로그인한 적 없는 기기의 합산), `rate/<aid>/trusted/<hash(기기)>` = `{ epoch, since, lastLoginAt, failures, until }`. 신뢰 기기는 신뢰 행이 있고 그 `epoch`가 합산 행의 `trustEpoch`(없으면 0)와 같은 기기다. 창은 첫 실패부터 15분(`until`)이고, 지나면 행을 새로 센다(`devices`도 비운다).
- 잠금: 신뢰 기기는 자기 행 `failures ≥ 5`, 그 밖의 기기는 합산 `failures ≥ 20`이거나 `devices[기기] ≥ 5`. 잠금은 쓰기 없이 거절한다.
- 예약 커밋: 신뢰 기기는 자기 신뢰 행만, 그 밖의 기기는 합산 행만 1 올린다. 예약 커밋의 **모든** 예외(충돌·응답 유실·저장소 오류)는 `student_reservation` 거절이다(503이면 발급 여부가 드러나므로).
- 성공 커밋: 새 기기 값의 신뢰 행(failures 0), 신뢰 기기였다면 옛 신뢰 행 삭제, 계정 guard, `session/<hash>` { accountId, version, expires: 8시간, revoked: false }. 합산 행과 명부는 넣지 않는다. 로그인한 적 없는 기기의 성공도 예약에서 합산 한 칸을 쓴다. 성공 커밋의 충돌은 409다.
- 관리자 잠금 해제: `write` 작업 `unlockStudentLogin { studentId, releaseTrusted?: boolean }`(관리자 전용). 합산 행을 `{ failures: 0, until: 0, devices: {}, trustEpoch }`로 쓰고, `releaseTrusted`면 `trustEpoch`를 1 올려 모든 신뢰 기기를 해제한다. 감사 `audit/login-unlock/<requestId>` = { actorId, at, studentId, releaseTrusted }. 재학생이 아니면 404, 키 미발급이면 409.
- 설정: `lib/trace/config.ts`에 `studentLoginEnabled()`(런타임 `TRACE_STUDENT_LOGIN`이 정확히 `id`)와 `studentLoginFloorMs(storage)`(`TRACE_STUDENT_LOGIN_FLOOR_MS` 0~10000 정수, 없거나 잘못되면 google 2500·d1 400). `schoolPortalFlags`와 `TRACE_AUTH_MODE`는 바꾸지 않는다.
- `lib/trace/http.ts`: `deviceCookie = "__Host-trace-device"`, `cookie(name, value, seconds?)`는 seconds가 없으면 Max-Age를 붙이지 않는다(기존 호출 출력은 같다).
- 라우트 `POST /api/trace/auth/student-login`: 플래그가 꺼져 있으면 저장소를 만들기 전에 404. 같은 출처 검사 → `parseBody(request, 2048)` → strict `{ loginId: string ≤ 40, key: string ≤ 256 }`. 기기 쿠키가 없거나 형식이 틀리면 새로 만든다. 성공: `{ ok: true }`, 세션 쿠키(Max-Age 없음), 새 기기 쿠키(Max-Age 34560000). `LoginRejected`: 요청 시작부터 floor가 지난 뒤 finish 라우트와 같은 모양의 403(`error` 끝에 진단 번호), 기기 쿠키를 새로 만든 경우에만 설정. 그 밖의 오류는 `failure(e)`. 로그아웃 라우트는 바꾸지 않는다(기기 쿠키는 남는다).
- 원래 설계의 "미등록 아이디도 같은 개수로 읽기(더미 계정 id)"는 뺐다. 캐시가 저장소 호출을 없애고, 남는 시간 차는 floor가 맡는다.

**인증 전 요청의 저장소 부하(가장 큰 위험).** 모든 Apps Script 호출은 소유자 확인용 UrlFetch를 동반하고(`SchoolStore.gs:149` → `SchoolLibrary.gs:19-29` → `Code.gs:82`), 명부가 30,000자를 넘으면 더 붙는다. 미등록 아이디 시도에도 호출이 두 번 나가므로 익명 요청 수천 건으로 그날의 UrlFetch 할당량(개인 계정 약 2만 회로 알려짐, 미확인)을 소진시켜 사이트 전체를 멈출 수 있다(추정). 3-A5의 발급 아이디 캐시가 없는 아이디 시도의 저장소 호출을 10초에 한 번으로 줄인다. 발급된 아이디를 돌려 가며 틀린 키를 넣는 공격은 계정당 15분 20회까지 쓰기를 일으키므로 전교 규모에서는 여전히 할당량을 소진시킬 수 있다(추정). 이 잔여 위험은 운영 측정 뒤 Cloudflare Turnstile이나 속도 제한 규칙(설정 변경 승인 필요)으로 다룬다.

**3-A6 로그인 화면.** 선 테스트는 `tests/browser/school.test.mjs`의 3-A6 두 항목이고, 하네스가 확인용 페이지 `/student-login-check`(`<SchoolPortal enabled studentLogin />`)를 만든다.

- `SchoolPortal`에 `studentLogin?: boolean` prop을 더하고 `app/page.tsx`와 `app/school/page.tsx` 모두 `studentLogin={studentLoginEnabled()}`를 넘긴다(루트 주소도 같은 포털을 그린다). `schoolPortalFlags()`는 바꾸지 않는다.
- 플래그가 꺼져 있으면 지금 화면 그대로다("등록된 계정으로 접속" 한 카드).
- 켜져 있으면 역할 선택 없이 두 카드를 둔다. 위 카드 제목 "학생 아이디 로그인", 아래 카드 제목 "교직원 로그인(Google)"(지금의 1·2단계, 관리자 설정·인계 도구, 옛 `?verify=student` 확인 칸을 그대로 담는다). `?verify`나 `?login=failed`로 돌아오면 교직원 카드로 스크롤해 초점을 준다. Google 경로의 접근 실패 문구에는 "학생은 학생 아이디 로그인을 이용하세요"를 덧붙인다.
- 학생 카드: 입력 "학생 아이디"(`inputMode="numeric"`, `autoComplete="username"`, 자리표시 `2026-10101`, 도움말 "숫자만 입력해도 됩니다"), 입력 중 `normalizeLoginId` 결과를 "2026학년도 1학년 1반 1번"처럼 보여 준다(입력값만으로 계산). "인증키"(`type="password"`, `autoComplete="off"`, `autoCapitalize="none"`, `autoCorrect="off"`, `spellCheck={false}`)와 "키 보기"/"키 숨기기" 전환 버튼, 제출 버튼 "학생 로그인". 본문은 `{ loginId, key }`만 `POST /api/trace/auth/student-login`로 보낸다. 실패하면 응답 문구를 `role="alert"`로 보여 주고, 아이디는 남기고 인증키는 비운다. 성공하면 포털을 다시 불러 학생 화면으로 넘어간다. 도움말: "영문 대소문자는 구분하지 않습니다. 인증키는 담임 선생님께 받은 쪽지를 확인하세요."
- 390px 폭에서 두 카드가 세로로 쌓이고 가로로 넘치지 않는다(`app/school/school-login.css`).

**3-A7 옛 학생 등록 경로 폐쇄.** 학생 `register`와 명부 파일의 학생 행을 거부하고, 테스트 픽스처를 등록·발급 경로로 옮긴다. 포털의 단건 등록 양식에서 학생 선택지를 지우고, 이메일 없는 학생 멤버에는 재발급·Google 연결 해제 버튼 대신 학급 발급 화면 링크를 보여 준다. 플래그를 켜고 실사용을 확인한 뒤 배포하며, 되돌리는 절차를 함께 적는다.

**3-A8 일괄 진급.** `closeEnrollments`(졸업·전출 30명 단위)와 `promoteStudents`(재학생 전원이 정확히 한 번, 이름 NFC 대조로 행 밀림 방지). 감사 기록에는 인원 수만 남기고, 행 상한은 요청 본문 크기(128,000바이트)에 맞춰 정한다. archive-index가 해마다 커지므로(추정 약 150KB/년) 연도별 분할을 위험 항목으로 둔다. 2027-01 말까지 가상 자료로 졸업 → 진급 → 로그인 → 백업 예행연습을 연습한다.

## 5. 사용자 결정

2026-09-27 확정:

- 학생 키는 소문자로 발급하고 입력은 대소문자를 무시한다.
- 키 재발급과 잠금 해제는 관리자만 한다(담임 위임은 테스터 단계 뒤에 다시 검토).
- 학교는 학년도 중간에 전출생의 번호를 전입생에게 다시 주지 않는다. 따라서 (학년도, 학번) 재사용 금지에 예외를 두지 않는다.

남은 결정:

- 기호 다섯 개(`! ? @ & /`)는 실기기 입력 확인 뒤 확정한다.
- 이후 항목에서: 거절 최소 대기 시간과 40명 발급 시간을 잴 운영 분리 Google 환경을 만들지, 학생 세션에 유휴 만료를 둘지, NEIS 반편성 대응 명단의 형식, 휴학 학생 표현, 기기 쿠키를 개인정보 처리 안내에 넣을지(학교 개인정보 담당 확인).

## 6. 남는 위험

- 서버 비밀과 계정 행이 함께 새면 8자 키는 오프라인 대입으로 복원될 수 있다(43자 키에는 없던 경로, 추정 수십~수백 GPU시간). 대응은 학급별 일괄 재발급이며, 느린 해시(PBKDF2)는 Workers CPU를 측정한 뒤 검토한다.
- 공용 PC에서 한 브라우저 프로필을 여러 학생이 쓰면 기기 쿠키가 같아 서로의 실패가 그 PC에서만 영향을 준다. 매일 초기화되는 PC는 늘 미신뢰 기기다. 첫 로그인은 교사가 지켜보는 수업 시간에 하도록 운영한다.
- 최소 대기 시간은 완화책이다. 꼬리 지연이나 전역 쓰기 락 경합으로 "이 학번에 발급된 계정이 있다" 정도는 드러날 수 있다.
- 기기 단위로 시간이 지나면 풀리는 잠금이 고시 제5조⑥과 교육부 지침의 5회 실패 요건에 맞는지 학교 정보보안 담당의 확인이 필요하다.
- 백업은 잠금·신뢰 기기 행을 담지 않으므로 복구하면 모든 기기가 미신뢰가 된다.
