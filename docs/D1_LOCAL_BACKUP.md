# D1 백업의 로컬 암호화 사본

`scripts/school-local-backup.mjs`는 기존 Google 백업 v1과 D1 백업 v2를 지원한다. D1 v2에서는 Drive에 저장된 암호문을 다운로드한 후 별도 로컬 키로 다시 AES-256-GCM 암호화한다. 파일별 서명 cursor는 요청에만 사용하고 로컬 인덱스에 보관하지 않는다. 실제 운영 연결과 다운로드는 관리자 승인을 받은 환경에서 수행한다.

키 파일은 다음처럼 구별한다. 아래 예시의 경로는 자리표시자이며 실제 비밀값을 명령행 인자나 저장소에 넣지 않는다.

| 인자 | 내용 | 필요 시점 |
| --- | --- | --- |
| `--key-file` | 로컬 사본 전용 32바이트 키의 base64url 문자열 | 다운로드와 모든 오프라인 검증 |
| `--token-file` | 관리자 백업 내보내기 토큰 | 다운로드만 |
| `--drive-key-file` | 해당 백업을 암호화한 `TRACE_BACKUP_SECRET` 원문 문자열 | D1 v2 복호화 및 원본 내용 검증 |

백업마다 전용 비공개 출력 폴더를 사용한다. 기존 인덱스가 있는 폴더를 다른 백업 작업으로 덮어쓰면 거절한다. 중단 후에는 같은 작업 ID, 폴더, 로컬 키로 실행하면 이미 저장된 암호문을 재검증하고 남은 파일만 내려받는다. 로컬 키 파일이 없으면 다운로드 실행 시 생성하지만 `--verify` 실행 시에는 생성하지 않는다. 새 폴더는 `0700`, 새 암호문·키 파일은 `0600` 권한으로 만든다. 키는 백업 사본과 별도 안전한 위치에 보관한다.

```sh
node scripts/school-local-backup.mjs \
  --origin https://YOUR_TRACE_HOST \
  --job BACKUP_JOB_ID \
  --output /PRIVATE/BACKUP_DIRECTORY \
  --key-file /PRIVATE_KEYS/local-backup.key \
  --token-file /PRIVATE_KEYS/export-token.txt
```

다운로드 뒤 운영 서버나 Google에 접속하지 않고 검증한다.

```sh
node scripts/school-local-backup.mjs \
  --verify \
  --output /PRIVATE/BACKUP_DIRECTORY \
  --key-file /PRIVATE_KEYS/local-backup.key \
  --drive-key-file /PRIVATE_KEYS/trace-backup-secret.txt
```

`--storage-id EXPECTED_STORAGE_ID`를 선택하면 내보낸 저장소 식별자와 일치하는지도 확인한다. Drive 백업 키는 base64url을 디코딩하지 않은 서버 설정 문자열 그대로 사용한다. 키 교체 전 백업에는 당시 키가 필요하다. 키를 변경하거나 운영 데이터를 복구하는 명령은 이 도구에 없다.

출력은 파일 개수와 검증 결과만 포함한다.

- `hashesVerified: true`와 `ciphertextVerified: true`: 로컬 AES 인증, 암호문 크기·SHA-256, 파일 descriptor, manifest 및 연속 인덱스에 누락이 없음을 확인했다.
- `plaintextVerified: false`, `chainVerified: false`: 별도 Drive 백업 키가 없어 암호문 내부의 연결과 원본 내용은 확인하지 않았다. 이것만으로 복구 가능하다고 판단하지 않는다.
- 키를 제공해 두 값이 `true`이면 AES-GCM/AAD, 복호화 해시, 모든 이전 descriptor 연결, manifest 집계, 원본 조각 누락·중복·해시, 학생 문서와 자료실 원본 참조, directory 요약을 확인했다. 원본은 최대 20 MiB, 원본 조각은 최대 8 MiB, 각 프레임의 메타데이터는 최대 4 MiB로 제한한다. 암호문에는 프레임과 AES 인증 정보만큼의 크기가 추가된다.
- `restoreVerified`는 항상 `false`다. 이 도구는 실제 D1 재구성, 계정 복구, 권한별 로그인, 앱의 전체 자료 참조 관계를 검사하지 않는다. 별도의 독립 복구 연습과 계정 복구 검증이 필요하다.

v1은 기존 manifest·페이지·원본 매핑 검증을 유지한다. v1에 `--drive-key-file`은 필요하지 않는다. 오류가 나면 기존 암호문과 키를 보존하고 원인을 확인한다. 오류 출력에는 서버 본문, 파일 이름, 학생 자료, 키, 토큰을 포함하지 않는다.
