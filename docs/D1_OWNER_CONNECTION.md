# Drive 소유자 OAuth 1회 연결 도우미

`scripts/connect-drive-owner.mjs`는 사용자가 Google에서 권한 부여를 승인한 뒤, 소유자 계정을 확인하여 서버용 refresh token을 비공개 로컬 JSON에 저장한다. 실행 자체가 배포, 자료 이전, Drive 폴더 접근 검증을 완료하지는 않는다. 실제 실행과 Google 동의는 승인된 운영 준비 단계에서 별도로 진행한다.

Google 웹 OAuth 클라이언트에 다음 redirect URI를 정확히 등록한다.

```text
http://localhost:8977/oauth/drive/callback
```

입력은 Google에서 받은 웹 클라이언트 JSON이다. 소유자만 읽을 수 있는 일반 파일이어야 하며 심볼릭 링크는 거절한다. 출력은 소유자 전용 폴더 안의 새 파일을 지정한다. 기존 출력 파일은 덮어쓰지 않는다. 입력 JSON, 출력 JSON, 키·토큰은 Git에 포함하지 않는다.

먼저 Git에서 제외된 비공개 실행 환경에 `TRACE_DRIVE_OWNER_EMAIL`을 설정한다. Google에서 승인할 Drive 소유자의 정확한 이메일이어야 한다. 저장소의 예시 이메일을 실제 값으로 커밋하거나 환경 전체를 로그에 출력하지 않는다.

```sh
node scripts/connect-drive-owner.mjs \
  --client-file /PRIVATE/oauth-client.json \
  --output /PRIVATE/drive-owner.json
```

콘솔에 안내되는 `http://localhost:8977/`을 같은 컴퓨터의 브라우저로 열고 **Google 소유자 연결 시작**을 누른다. 웹 서버는 `127.0.0.1`에서만 대기한다. `localhost:8977` Host와 정확한 경로를 검증하므로 숫자 IP 주소나 다른 포트로 페이지를 열면 거절한다. 시작 화면의 일회성 nonce와 동일한 Origin이 있어야 OAuth를 시작할 수 있다. 응답의 `Referrer-Policy: same-origin`은 정상 로컬 폼 POST의 Origin을 유지하며 외부 Google 이동에는 referrer를 보내지 않는다. Origin 누락·`null`은 허용하지 않는다.

요청 scope는 코드에 고정되어 있다.

- `openid`, `email`: Google 소유자 계정 확인
- `https://www.googleapis.com/auth/drive.readonly`: 기존 Drive 자료 읽기
- `https://www.googleapis.com/auth/drive.file`: TRACE에서 만들거나 사용자가 선택한 파일 관리

`drive.readonly`는 TRACE 폴더에만 제한된 Google 권한이 아니다. 애플리케이션의 TRACE 폴더·소유자·비공개 ACL 검증이 별도로 적용된다. 기존 폴더에 새 파일을 만들 수 있는지 등 최소 scope의 실제 적합성은 후속 읽기 검증 및 승인된 합성 파일 검증으로 확인한다. 필요한 권한이 부족해도 이 도우미는 scope를 자동 확대하지 않는다.

256비트 state와 PKCE S256, 오프라인 접근 및 명시적 동의 요청을 사용한다. 서버 시작 후 10분이 지나면 만료되며 콜백은 한 번만 소비한다. 토큰 교환과 소유자 조회에는 총 30초 제한이 있다. 리디렉션을 따라 토큰을 전달하지 않는다. 추가 scope, 누락된 scope, 다른 계정, 미검증 이메일, refresh token 누락은 저장을 거절한다. Google이 반환하는 `https://www.googleapis.com/auth/userinfo.email`은 `email`과 동등하게 인정하며 둘 다 반환된 경우도 하나의 권한으로 정규화한다. 불필요한 `profile`이나 전체 Drive 쓰기 권한은 인정하지 않는다. 콜백에 `iss`가 있으면 정확한 `https://accounts.google.com`이어야 하고 중복 issuer는 거부한다.

`TRACE_DRIVE_OWNER_EMAIL`은 필수이며, Google이 검증한 소유자 이메일이 설정값과 정확히 일치해야 한다. 성공하면 권한 `0600`인 JSON에 다음 필드를 저장한다.

```text
format: TRACE-drive-owner-oauth-v1
ownerEmail, ownerSubject
clientId, clientSecret, refreshToken
scopes: 정규화된 scope 문자열 배열
createdAt: ISO 시각
```

access token, authorization code, PKCE verifier는 저장하지 않는다. 콘솔에는 로컬 시작 URL과 성공 여부만 출력하며 콜백 HTML에도 인증정보를 넣지 않는다. 완료 또는 오류 후 서버가 종료된다. 실패한 경우 새 연결을 시작하고 Google 화면에서 계정과 scope를 확인한다. 반환된 JSON의 자격증명을 애플리케이션에 적용하거나 Cloudflare에 등록하는 작업은 이 도우미의 범위에 포함하지 않는다.

## 읽기 전용 실제 연결 점검

연결 파일이 준비되면 운영 계정이나 자료를 변경하지 않고 소유자·폴더 검증을 수행한다.

```sh
node --import ./scripts/register-local.mjs scripts/check-drive-owner.mjs \
  --credentials /PRIVATE/drive-owner.json \
  --folders /PRIVATE/drive-folders.json
```

폴더 JSON에는 `root`, `records`, `references`, `results`, `backups`, `ownerEmail`, `parentTraceRoot`, `purpose: "synthetic-test-only"`가 필요하다. 네 폴더는 시험 root 바로 아래, 시험 root는 기존 TRACE 바로 아래여야 한다. 입력 파일은 0600의 일반 파일이며, 실제 token 갱신 후 같은 Google 소유자인지 다시 확인한다. 기존 TRACE 부모와 시험 폴더 5곳의 비공개 ACL을 점검하고 대입자료 목록 1개까지 조회한다.

결과는 값·파일 이름·토큰을 제외한 성공 여부와 호출 개수만 출력한다. `writeVerified`, `copyVerified`, `remoteWorkerVerified`는 항상 false다. 이 검증만으로 실제 업로드나 게시가 작동한다고 판정하지 않는다. Connector 또는 관리자가 직접 만든 원본에 대한 업로드·복사 권한을 별도 합성 시험으로 확인한다.

My Drive는 같은 소유자의 권한에도 `permissionDetails.inherited: true`를 반환할 수 있다. 비공개 검사는 상속 여부 자체가 아니라 정확한 단독 소유자·전체 권한 목록·공유 상태·폴더 범위를 확인한다. 상세 정보의 boolean 형식 검사와 shared Drive 전용 `inheritedFrom` 거부를 유지한다. [Google Permission 명세](https://developers.google.com/workspace/drive/api/reference/rest/v3/permissions)

2026-09-20 실제 연결에서 지정 소유자와 최소 scope, refresh token 저장을 확인했고 TRACE 부모 및 시험 폴더 5곳의 비공개 권한과 대입자료 목록 읽기가 통과했다. 원격 Worker 연결이나 파일 쓰기·복사·백업 복구 성공을 의미하지 않는다.

## 승인된 합성 파일 왕복 점검

읽기 점검 뒤 실제 파일 생성·복사도 승인된 시험 환경에서만 실행한다.

```sh
node --import ./scripts/register-local.mjs scripts/check-drive-roundtrip.mjs \
  --credentials /PRIVATE/drive-owner.json \
  --folders /PRIVATE/drive-folders.json \
  --run-id <다시-사용할-시험-ID>
```

이 도구는 외부 원본 파일을 입력받지 않고 코드에서 15,000,000바이트 합성 학생부 PDF와 2,048바이트 합성 대입자료 PDF를 생성한다. records 저장·읽기, references 저장·읽기, results 복사·읽기의 SHA-256을 대조한다. 생성 전후에 소유자·폴더 비공개 권한을 검사한다. 네트워크 쓰기를 자동 재시도하거나 파일을 삭제하지 않으며, 오류 시 같은 run ID로 명시적으로 재실행하면 기존 논리 ID를 조회·검증한다. 실행 결과에는 파일 ID·비밀값을 출력하지 않는다.

2026-09-20 실제 시험 폴더에서 위 검사가 통과했다. CLI가 같은 OAuth 앱으로 만든 자료의 복사만 확인하므로 결과의 `externalSourceCopyVerified`는 항상 false다. 별도 시험으로 Drive Connector가 올린 630바이트 합성 PDF를 소유자 자격증명으로 읽고 복사하는 것도 확인했다. 이 한 파일의 성공을 모든 Google 문서 형식이나 공유 조건의 성공으로 일반화하지 않는다. 앱의 D1 학생별 파일 연결·자료실 게시·백업은 별도 검증한다.

2026-09-20 실제 Google 콘솔은 External/Testing 상태였다. 이 상태에서 Drive scope를 포함해 받은 refresh token은 일반적으로 7일 후 만료하므로 장기 운영 연결 판정과 분리한다. 앱 게시 설정을 자동 변경하지 않는다. [Google 토큰 만료 조건](https://developers.google.com/identity/protocols/oauth2#expiration)
