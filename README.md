# ResearchTrace · TRACE

한 학교에서 학생의 탐구 계획·활동·성찰을 기록하고, 담당 교사들이 학생부 근거를 살펴보며 상담·모의 서류평가·토론을 이어 가는 서비스다. 학생에게는 자신의 연구 기록과 공개된 피드백을 제공한다. 학생부 원문과 교사의 서류평가·토론은 학생에게 공개하지 않는다.

개발 방향은 작은 프로토타입을 교사들에게 배포하고 사용 의견을 받아 반복 개선하는 것이다. 유료 AI나 API 지식 없이 핵심 기능을 사용할 수 있어야 한다.

## Codex·Claude가 처음 읽을 문서

1. [확정 요구사항](docs/PRODUCT_REQUIREMENTS.md): 사용자의 구상, 사용자 흐름, 역할별 권한과 바뀌면 안 되는 정책.
2. [개발 인계](docs/DEVELOPMENT_HANDOFF.md): 현재 작업본, 구현·배포·검증의 구분, 중단 지점과 다음 작업.
3. [공통 작업 규칙](AGENTS.md): 협업 방식, 개인정보 보호, 검사와 변경 범위. [CLAUDE.md](CLAUDE.md)는 이 문서들을 연결한다.
4. [연구·개발 협업 절차](docs/AGENT_WORKFLOW.md): Codex 총괄, GPT-6.1 Sol 기본 구현·GPT-6 Astra 필요 시 배정, 별도 공식 Claude Code 새 세션의 Claude Opus 5.5 독립 검토와 인증 확인. [지시·검토 양식](docs/AGENT_TASK_TEMPLATES.md)을 함께 쓴다.

**공동 작업 기준:** 최신 원격 `main`에서 항목별 브랜치를 만들고 PR로 병합한다. 작업 상태·최종 HEAD CI·병합 커밋은 해당 PR과 [로드맵](docs/ROADMAP.md)을 확인한다. 다른 worktree의 미커밋 변경은 자동 공유되지 않는다.

**현재 운영 상태 (2026-10-09 재조회 기준):** 2026-10-07 승인된 테스트 명부 1건 교체와 PDF 25/25건 연결, Google Worker·기존 Apps Script 웹 앱 버전 4 반영을 확인했다. 변경 후 백업은 `complete`·81/81(기록 56건·PDF 25개)이며 같은 백업의 별도 복구 `complete`·새 인증 파일의 `authRehearsed=true`·점검 종료 `maintenance=false`를 확인했다. 원문 추출·성적/세특 실자료 검수·역할별 실계정 검증과 Google 간헐 응답 문제는 남아 있다. [운영 기록](docs/CLASS_VALIDATION.md)을 따른다. 분리 복구 성공은 운영 복원이나 복원된 계정의 실제 로그인 시험을 뜻하지 않는다. PDF 25/25 연결·지정 1건 교체와 다른 24명 불변은 10월 7일 검증이며 오늘 재실행한 결과가 아니다.

## 현재 구조와 과거 구조

| 구분 | 실행·저장 구조 | 사용 범위 |
|---|---|---|
| 현재 학교 사이트 | Cloudflare Workers + Google OAuth + Apps Script + Google Sheets/Drive | `/school`, Worker `researchtrace-school`. 2026-10-07 설치·배포와 2026-10-09 후속 검증 범위는 [운영 기록](docs/CLASS_VALIDATION.md)을 참고한다. |
| 별도 D1 후보 | Cloudflare Workers + D1 + 비공개 TRACE Drive | Worker `researchtrace-school-d1-preview`. 가상 자료로 개발·검증하며 실제 학교 자료의 전환은 보류 중이다. |
| 레거시 Sites | Sites 인증 + 기존 D1/R2 및 Google 전환 계층 | 기존 관리자·교사·학생 분리 포털. 현재 학교 기능의 기본 개발 대상이 아니다. |

Google 학교와 D1 시험판은 주소·설정·계정 저장소가 다르다. 한쪽 로그인 성공이나 인증키가 다른 쪽의 성공을 보장하지 않는다. D1 시험판의 `teacher-review` 모드에서는 원본 PDF와 자료실 파일 전송을 제한한다.

```mermaid
flowchart LR
  U[한 주소로 접속] --> L[Google 계정 확인 · 인증키]
  L --> A[서버에서 등록 신원과 대상 학생 권한 검사]
  A --> S[학생 연구 기록 · 공개 피드백]
  A --> T[담당 교사 평가 · 상담 · 토론]
  A --> M[관리자 명부 · 배정 · 자료 관리]
  S --> API[학교 API]
  T --> API
  M --> API
  API --> G[현재: Apps Script · Sheets · Drive]
  API -. 별도 시험 설정 .-> D[후보: D1 · Drive]
```

## 확정한 사용자 흐름

- 한 학교의 공통 주소에서 **Google 계정 확인 → 인증키** 순서로 로그인한다. 학교 아이디·학교 공통 비밀번호·로그인 역할 선택을 다시 요구하지 않는다. 서버가 사전 등록된 계정의 권한을 결정한다.
- 관리자는 명부를 등록하고 학급·동아리·희망 진로·1학사 그룹에 교사와 학생을 배정한다. 교사·학생 모두 여러 그룹에 속할 수 있다. 교사 전교 조회 권한은 별도이며 졸업 자료는 관리자만 본다.
- 학생은 계획·활동·성찰·질문을 작성한다. 1학년은 완성된 학생부 없이 시작할 수 있다. 교사는 담당 학생의 기록을 보고 상담과 학생용 피드백을 작성한다.
- 교사 공동 모의 서류평가에서는 성적·출결·창체·세특과 출처를 확인하고, 각자의 초안을 공유해 관점을 비교·토론한다. 학교 전체 집계와 대학·학과별 과거 지원자 비교 자료는 출처와 모집단을 구분한다.
- 대입 자료는 TRACE Drive에서 가져와 관리자가 자료와 공개 범위를 확인한 뒤 게시한다. 개인 학생부는 이 공개 자료실과 분리한다.

## 구현 상태를 읽는 방법

| 기능 | 현재 확인된 범위 |
|---|---|
| 공통 로그인·명부·학번 자동 입력·그룹 | 로컬 구현 및 기존 Google 학교 배포 기록이 있다. 사용자 로그인 성공도 확인했으나 장기 안정성과 전체 계정 검증을 뜻하지 않는다. |
| 공동 서류평가·표·그래프·근거·기록 지도 | 학교 코드와 가상 자료 검사, 별도 교사 시험판 기록이 있다. 세부 범위는 [평가](docs/MOCK_DOCUMENT_REVIEW.md)·[기록 지도](docs/RECORD_MAP.md) 문서를 본다. |
| 학생부 PDF 독립 탭 | 운영 배포 후 관리자 화면의 등록 표시를 확인했다. 원문 다운로드 내용과 실계정 역할별 열람 검증은 남아 있다. |
| 기존 Drive 학생부 자동 가져오기 | 백엔드·API·관리자 화면·복구 보완은 PR #18~#21로 병합·배포했다. 2026-10-07 승인된 한 학급 25/25건 연결과 지정한 테스트 명부 1건 교체를 재조회로 확인했다. 다른 24명의 명부·파일 연결은 불변이다. 지연·간헐 응답 실패와 남은 검증은 [운영 기록](docs/CLASS_VALIDATION.md)을 따른다. |
| PDF 내용 자동 추출·성적/활동 자동 채우기 | E-0~E-7은 공식 Opus 파서 APPROVED·저장/UI PASS, 가상 검증 및 최종 HEAD `4ab7296` [CI 성공](https://github.com/yurowa90/researchtrace/actions/runs/37455527668) 후 [PR #23](https://github.com/yurowa90/researchtrace/pull/23)을 `f089ec2`로 main에 병합했다. 2026-10-07 코드 운영 배포는 완료했으며 P3 후속 2건과 E-8 실자료 검수·E-9 교사 제공 및 실계정 권한 검증은 남아 있다. 당시 대상은 1MB 미만 글자층 PDF의 지원 서식이다. [G33 로컬 후보](docs/G33_G36_LOCAL.md)에서 크기 조건을 16MiB 이하로 조정했다. OCR은 하지 않는다. [완료 기준](docs/PDF_EXTRACTION_DELIVERY.md)을 따른다. |
| 이메일 테스트 명부 교체 | [PR #25](https://github.com/yurowa90/researchtrace/pull/25): 교체 제품 `fdca029`는 공식 Opus 수정 재검토 2회 PASS이며, 기존 재조회 실패의 CSV 초안 유실 LOW 1건은 후속으로 남겼다. 독립 CSV 선 회귀 `dd08e7c` 5/5 RED 뒤 신규 5/5·인접 36/36 화면 검사를 통과했다. 제품 `fdca029`의 전체 릴리스는 exit 0(서버 1472/1472·화면 103/103·정적 검사·3종 빌드·학교 산출물 검사)이다. PR #25 병합 후 2026-10-07 설치·배포·지정 1건 교체와 PDF 25/25건 연결을 확인했다. 변경 후 백업은 complete·81/81이며 별도 복구 complete·새 인증 파일 authRehearsed=true·maintenance=false를 확인했다. [교체 계약](docs/LEGACY_STUDENT_REPLACEMENT.md)을 따른다. |
| 실제 자료 D1 이전 | 보류. 가상 자료 검증과 운영 전환을 구분한다. |

완료 여부는 [개발 인계](docs/DEVELOPMENT_HANDOFF.md)를 먼저 확인하고, [완료 기준과 과거 검증 기록](docs/IMPLEMENTATION_ACCEPTANCE.md)을 대조한다. 과거 테스트 수치를 현재 작업본 전체의 통과 결과로 사용하지 않는다.

## 코드 지도

| 작업 | 시작할 파일·디렉터리 |
|---|---|
| 학교 화면·로그인·명부·PDF | `app/school/page.tsx`, `app/school/portal.tsx`, `app/school/roster-panel.tsx` |
| 학교 서버 API | `app/api/trace/` |
| 인증·서버 권한·도메인 모델 | `lib/trace/auth.ts`, `lib/trace/access.ts`, `lib/trace/model.ts`, `lib/trace/service.ts` |
| 저장소 선택·Google 요청 | `lib/trace/http.ts`, `lib/trace/config.ts`, `lib/trace/store.ts`, `lib/trace/google-response.ts` |
| Google 서버 처리 | `google/Code.gs`, `google/SchoolStore.gs`, `google/SchoolLibrary.gs`, `google/SchoolBackup.gs`, `google/SchoolStudentFiles.gs` |
| D1 후보·Drive | `lib/trace/d1-*.ts`, `lib/trace/drive.ts`, `migrations/trace-school/` |
| 서류평가·근거·기록 지도 | `app/school/document-review.tsx`, `app/school/review-evidence.tsx`, `app/school/record-map.tsx`, `lib/trace/review-*.ts`, `lib/trace/record-map-*.ts` |
| 모드별 실행·빌드 | `scripts/school-framework.mjs`, `scripts/run-framework.mjs`, `vite.config.ts` |
| 테스트 | `tests/trace-*.test.mjs`, `tests/browser/`, 가상 자료용 fixture/harness |

레거시의 `db/schema.ts`, `lib/data.ts`, `lib/google-school.ts`, `lib/school-permissions.ts`는 별도 모델이다. 새 학교 기능을 추가할 때 레거시 테이블·인증과 혼용하지 않는다.

## 개발과 검증

`.node-version`의 Node **24.19.0**, `package.json`의 pnpm **11.25.0**을 따른다. 셸에서 버전을 먼저 확인한다. 이 맥의 fnm 환경에서 다른 Node가 잡히면 `fnm exec --using=.node-version pnpm <명령>`으로 명시한다. 개인 머신의 절대 경로는 설정에 넣지 않는다.

```sh
pnpm install --frozen-lockfile
pnpm dev:school                  # 현재 학교 모드 개발
pnpm build:school                # Google 학교 모드 빌드
pnpm check:school-artifact       # 방금 만든 산출물 검사

pnpm lint
pnpm typecheck
pnpm test
pnpm exec playwright install chromium
pnpm test:e2e

pnpm build:school:d1             # 별도 D1 후보 빌드
pnpm check:school-artifact
pnpm check:release              # 세 모드 빌드와 전체 검사, 실제 배포 없음
```

`pnpm test:e2e`는 설치된 고정 버전 PDF.js의 같은 출처 자산을 먼저 준비한 뒤 전체 브라우저 검사를 실행한다. 검사 파일을 직접 `node --test`로 실행하는 별도 검증 폴더에서는 `node scripts/prepare-pdfjs-assets.mjs`를 먼저 실행한다. 준비 실패를 제품 동작 실패나 테스트 통과로 처리하지 않는다.

학교 모드 실행에는 OAuth·HTTPS origin·저장소 설정이 필요하다. 설정 없이 `dev:school`을 실행한다고 관리자 로그인이 제공되지는 않는다. 설정의 종류는 [학교 설정 예시](docs/school.env.example)·[D1 예시](docs/d1.env.example)와 [설치 안내](docs/SCHOOL_DEPLOYMENT.md)를 참고하고, 실제 값은 Git 제외 환경 파일이나 호스트 비밀 설정에 둔다. 가상 테스트는 운영 자격증명 없이 실행한다.

`pnpm dev`·`pnpm build`·`pnpm check`는 레거시 기본 빌드를 사용한다. 현재 학교 변경은 `build:school` 검사까지 필요하다. 로그인 없는 `TRACE_ENABLE_LOCAL_DEMO=true pnpm dev`도 가상 자료용 레거시 데모이며 학교 Google 인증을 대체하지 않는다.

빌드와 브라우저 테스트는 공유 산출물·Vite 캐시 충돌을 피하도록 순차 실행한다. CI 정의는 `.github/workflows/ci.yml`이며 PR·main push 검사에 사용한다. 로컬 검사 통과와 GitHub Actions 실행 결과는 별도로 확인한다. CI에는 실제 배포나 운영 데이터 이전 단계가 없다.

## 배포·보안·운영 문서

GitHub는 소스 관리, 현재 학교 배포 대상은 Cloudflare Workers다. GitHub 연결이나 push만으로 배포가 끝나지 않는다. 학교 빌드·산출물 검사·배포 사전 검사 후 승인된 대상에 반영하고 원격 버전과 실제 동작을 확인한다. Apps Script 변경은 Worker와 별도로 설치·배포해야 한다.

- [Cloudflare 연결과 배포 기록](docs/CLOUDFLARE_START.md)
- [로그인·인증키·권한 운영](docs/AUTH_OPERATIONS.md)
- [학생부 PDF와 Drive 가져오기](docs/STUDENT_FILES.md)
- [백업·복구](docs/BACKUP_RECOVERY.md)
- [D1 후보 검증](docs/D1_DEVELOPMENT.md) · [교사 프로토타입](docs/TEACHER_PILOT.md)
- [개발 명세 인사이트와 적용 범위](docs/SPEC_INSIGHTS_REVIEW.md)
- [안정화 기록](docs/STABILIZATION.md) · [배포 전 점검](docs/PREDEPLOY_READINESS.md)

저장소에는 공개 여부와 관계없이 소스와 가상 테스트 데이터만 둔다. 실제 학생부·명부·개인정보·학교 식별 정보·자격증명·Google 연결값·백업을 커밋하지 않는다. `work/`, `.env*`, `.dev.vars*`, `.wrangler/` 등 Git 제외 경로는 다른 개발자에게 자동 전달되지 않는다. 유료 전환은 사용자 승인 사항이고, 실제 운영 저장소 이전은 승인 범위와 최신 백업·복구 검증이 필요하다.

## 레거시 참고 문서

다음 문서는 Sites 및 이전 단계의 기록이다. 확정 요구사항과 현재 학교 구현에 충돌하는 설명을 새 기능의 기준으로 적용하지 않는다.

[Google 전환](docs/GOOGLE_SETUP.md) · [Work 분석](docs/WORK_ANALYSIS.md) · [지도 기능](docs/GUIDANCE.md) · [1단계](docs/PHASE_1_BASELINE.md) · [2단계](docs/PHASE_2_SHARED_FOUNDATION.md) · [3단계](docs/PHASE_3_ADMIN_SITE.md) · [4단계](docs/PHASE_4_TEACHER_SITE.md) · [5단계](docs/PHASE_5_STUDENT_SITE.md) · [6단계](docs/PHASE_6_ADMIN_EXPANSION.md) · [7단계](docs/PHASE_7_INTEGRATION.md) · [초기 검토](docs/GRILL_REVIEW.md)
