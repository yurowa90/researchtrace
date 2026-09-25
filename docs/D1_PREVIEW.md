# D1 원격 합성시험 설정 준비

이 도구는 별도 시험 Worker에 사용할 설정 파일만 만든다. Cloudflare 로그인, 권한 승인, DB 생성·스키마 적용, secrets 등록, 배포를 실행하지 않는다. 실제 학생·계정 이전과 운영 전환, 유료 변경도 포함하지 않는다.

## 입력과 생성 위치

먼저 `.node-version`의 Node 24.19.0으로 `pnpm build:school:d1`와 `pnpm check:school-artifact`를 실행한다. 준비 도구는 `dist/server/wrangler.json`의 로컬 placeholder DB와 Google 인증·D1 모드, 알려진 빌드 설정을 다시 검사한다. 기존 `check-school-artifact.mjs`의 제한은 그대로 유지된다.

별도 시험용 실제 account ID와 D1 UUID는 승인된 계정에서 확인해야 한다. 형식 검사는 해당 DB의 존재, 계정 소유권, 비어 있는 상태 또는 무료 요금제를 증명하지 않는다.

```sh
node scripts/prepare-d1-preview.mjs \
  --account-id <확인한-32자리-account-id> \
  --database-id <별도-시험-D1-UUID> \
  --storage-id trace-d1-preview-<새-UUIDv4> \
  --origin https://researchtrace-school-d1-preview.<확인한-subdomain>.workers.dev \
  --output work/private-d1-preview/<새-폴더명>
```

예시의 꺾쇠 부분은 설명용이다. 실제 입력으로 바꾸기 전 명령을 실행하지 않는다. 비밀값·OAuth 토큰은 인자로 받지 않는다. storage ID는 기존 Google 시트 ID와 별도로 발급하는 시험 식별자다.

출력은 Git에서 제외된 `work/private-d1-preview/` 아래의 **새 디렉터리**에 있는 `wrangler.json` 하나다. 디렉터리는 0700, 파일은 0600으로 만든다. 기존 파일을 덮어쓰지 않으며, 심볼릭 링크·경로 이탈·빌드 파일 누락을 거부한다. 원본 `dist` 및 마이그레이션 파일은 수정하지 않는다.

## 원격 설정의 고정 조건

- Worker 이름과 `database_name`: `researchtrace-school-d1-preview`.
- D1 바인딩: `TRACE_SCHOOL_DB` 하나. 실제 시험 DB UUID를 별도 기대값과 비교한다.
- main, assets, migrations 경로: 현재 저장소의 `dist/server/index.js`, `dist/client`, `migrations/trace-school` 절대 경로.
- vars: `TRACE_AUTH_MODE=google`, `TRACE_SCHOOL_STORAGE=d1`, 시험용 `TRACE_SCHOOL_STORAGE_ID`, 정확한 `TRACE_PUBLIC_ORIGIN` 네 개만.
- R2·다른 DB·서비스·큐·KV·route·환경별 override·임의 빌드 명령·추가 변수는 허용하지 않는다.
- 공개 주소는 해당 시험 Worker의 HTTPS `workers.dev` 주소 하나다. 경로·쿼리·인증정보·별도 버전 미리보기 주소를 허용하지 않는다. 자동 관측 로그는 꺼진 설정으로 만든다.

생성한 파일을 다시 검사할 때는 동일한 기대 식별자와 `--check work/private-d1-preview/<폴더명>/wrangler.json`을 주고 `--output`은 제외한다. 이 검사도 원격 명령을 실행하지 않는다. 코드에서 사용할 때는 `checkD1PreviewConfig(config, expected)`가 오류 목록을 반환한다. 기대값은 검사 대상 JSON에서 역으로 읽지 말고 확인한 계정·DB·주소 계획에서 전달해야 한다.

설정은 빌드 파일을 복사하지 않고 절대 경로로 가리킨다. 이후 다른 모드로 다시 빌드하거나 checkout을 옮기면 재검사가 필요하다. 이 검사만으로 JavaScript 번들 전체가 승인된 커밋과 일치하거나 비밀을 전혀 포함하지 않는다고 증명하지 않는다. 배포 담당자는 실제 업로드 직전에 빌드·검사 결과와 대상 config를 함께 확인한다.

## 실제 원격시험의 선행 조건과 판정

DB 생성·적용·배포는 이 도구 밖에서, 사용자 승인과 계정 무료 플랜을 확인한 후 진행한다. 기존 운영 Worker·DB·폴더를 재사용하지 않는다. 마이그레이션은 별도 시험 DB가 비어 있는지 확인하고 적용한다. 시험용 인증·백업 비밀도 별도로 준비하고, Worker secrets 등록 시 대상 config를 명시한다. secrets 등록 자체가 원격 버전을 바꿀 수 있으므로 단순 로컬 준비로 취급하지 않는다.

Google 로그인 callback은 시험 주소를 등록해야 한다. Drive 연결에는 별도 소유자 동의가 필요하며, 기존 TRACE 안의 시험 전용 자식 폴더와 그 아래 records·references·results·backups 폴더를 사용한다. 앱 자체의 소유자·공유·경로 검사를 유지한다. 이 설정 생성기는 Google 승인이나 Drive 폴더 검사를 하지 않는다.

원격 결과는 실제 Google 로그인, 관리자·교사·학생 권한, 합성 15MB 파일 해시, 검토 후 게시·철회, 암호화 백업·별도 복구를 확인한 뒤 기록한다. 로컬 통과와 원격 성공을 구분하고, 학생 로그인용 시험 계정이 없으면 그 항목은 미검증으로 남긴다. Free CPU·메모리·외부 호출·D1 사용량을 실측하기 전에는 무료 운영 가능 판정을 내리지 않는다. 한도 문제 때문에 요금제를 자동으로 올리지 않는다. [개발 결과와 제한](D1_DEVELOPMENT.md)

## 최초 계정과 후속 실제 검증

빈 시험 D1의 최초 설정은 검증된 `@goedu.kr` Google 계정으로만 가능하다. 시험용 초기 설정키로 별도 학교를 생성하고, 응답의 개인 발급키로 일반 로그인을 완료해야 관리자 세션이 생긴다. 이후 초대한 Gmail 계정으로 Google 확인·인계 수락을 실행한다. 운영 학교의 계정·비밀번호는 복사되지 않으며 원하는 교사 비밀번호 지정은 별도 사용자 입력 단계다. Google 확인은 10분 만료하므로 승인 대기 중 만료되면 확인부터 다시 진행한다.

직접 Drive CLI가 만든 파일은 앱의 학생·자료실에 자동 등록되지 않는다. 실제 Worker 검증에서는 가상 학생에게 15MB PDF를 앱으로 첨부하고, 가상 대입자료를 관리자 검토 후 게시해 D1 파일 매핑을 만들어야 한다. 다운로드 해시와 담당/비담당 접근 제한을 확인한 뒤 백업을 실행한다.

백업은 점검 모드에서 시작하고 `status=complete`, `rehearsalStatus=complete`, 인증 복원 후 `authRehearsed=true`를 별개로 확인한다. 그 사이 계정·학생·그룹 변경이나 점검 종료를 먼저 하면 같은 명부 상태를 검증할 수 없다. 백업 취소는 점검 모드를 자동 해제하지 않는다.

현재 화면의 복구 연습은 같은 D1의 `restore/<작업번호>/` 영역을 재구성한다. 인증 복원 성공도 실제 복구본 로그인 성공을 의미하지 않는다. 독립 DB용 `restoreFromManifest()`는 합성 통합 테스트에서 검증됐지만, 실제 원격 독립 D1으로 가져와 로그인하는 운영 도구와 검증은 남아 있다. 이 제한을 해결하기 전 원본 상실 후 복구까지 완료했다고 판정하지 않는다. `scripts/school-local-backup.mjs`는 v2 암호화 사본 다운로드·오프라인 검증에 사용할 수 있으며, 기존 `pnpm backup:rehearse`는 다른 ZIP 형식용이다.

2026-09-20 별도 D1·시험 Worker에서 최초 등록, Gmail 관리자 인계, 관리자·교사 일반 재로그인과 담당/비담당 접근 제한을 확인했다. 실제 앱의 합성 15MB 첨부·최초 다운로드 해시는 통과했으나 후속 다운로드가 CPU 초과(HTTP 503, Error 1102)로 중단돼 무료 파일 전송 안정성은 미통과다. 자료실 게시·백업·독립 복구와 학생 Google 실로그인은 후속 단계다. 유료 전환이나 기존 운영 사이트 변경은 하지 않았다. 최신 근거는 [구현 완료 기준](IMPLEMENTATION_ACCEPTANCE.md)에 기록한다.
