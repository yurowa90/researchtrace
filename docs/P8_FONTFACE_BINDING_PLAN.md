# P8 실제 FontFace 생성 바이트 연결

상태: 별도 `codex/p8-fontface-byte-binding`에서 선 테스트 진행. 부모 `bd2bed9`와 픽셀 관측 계약 검토 입력은 동결한다. 병합·배포하지 않는다.

## 범위와 근거

앞선 공식 Opus 픽셀 설계 제안 S2가 요구한 독립 항목이다. 현재 family/status/face identity 검증에 실제 FontFace 생성 바이트의 비공개 연결을 추가한다. 픽셀 support·canvasLoss·marker admission 의미는 변경하지 않는다. 추가 Opus 설계 검토는 사용자 승인됐지만 2026-10-18 공식 CLI에서 주간100%, usage credits OFF를 확인해 아직 호출하지 않았다. API나 추가 과금으로 전환하지 않는다.

## 재현과 구현 전 검사

총괄은 기존 관련 Node5파일225/225 통과를 확인했다. 새 브라우저 선 테스트는 pinned PDF.js의 생성 호출 지점에만 가상 인자를 전달한다. PDF font.data와 실제 constructor lease는 그대로 두며 실제 native font가 로드됐는지 먼저 검사한다. 같은 bytes 정상 사례는 통과했고, 생성 source 뒤4 zero bytes를 추가한 사례도 기존 코드가 받아들여 거부 assertion이 실패했다. 이 RED를 `69150a0`에 먼저 기록했다. 실제 학생 자료나 외부 요청은 사용하지 않았다.

## 유지할 계약

- realm별 단일 lease, ownerDocument.defaultView·FontFaceSet·원 descriptor 고정. 별도 realm은 독립이다.
- native 생성자를 정확히1회 호출하고 원 arguments·newTarget·반환 identity·예외를 보존한다.
- 실제 face 객체에 exact source byte range의 소유 사본을 비공개로 연결한다. URL·공유/가변/분리 buffer 등 증명 불가능한 source는 증거로 쓰지 않는다.
- 생성 전/후 range와 bytes가 변하면 capture는 무효다. 호출 뒤 caller source가 바뀌어도 보유 사본이 바뀌지 않는다.
- coercive family·descriptor accessor가 native source 소비 도중 바이트를 바꾸었다가 되돌릴 수 있다. 단순 전후 equality만으로 안전하다고 선언하지 않는다. 고정 loader 입력 범위를 정하고 비인증 입력은 native 호출을 보존하되 evidence에서 거부한다.
- face/family/생성 bytes와 PDF font binding의 exact bytes를 연결한다. hash·cmap·family만 같다는 이유로 승격하지 않는다.
- 기존 PDF font.data mutation 검사와 bounded font 예산을 유지한다. constructor capture 메모리도 별도로 제한하고 해제한다. glyph마다 전체 bytes를 재비교하지 않는다.
- 종료·취소 때 원 constructor를 복원하고 소유 참조를 해제한다. 외부 교체를 덮어쓰지 않는다. 복원 불능은 명시적으로 거부하고 오염 realm을 무조건 재사용하지 않는다.
- 프로덕션에 mock fallback을 넣지 않는다. 기존 테스트 mock만 실제 constructor 이벤트를 갖도록 옮긴다.

## 검증과 남은 게이트

정상/불일치 실제 native FontFace, exact subarray/DataView, mutation, preexisting/bypass face, constructor semantics, lease·복원·취소, 기존 반복 bytes 비교 예산을 검사한다. 총괄이 선 테스트 RED를 커밋한 뒤 제품을 구현하고, 실제 로컬 Chromium에서 기존 calls·pixels 및 새2개를 재검증한다.

이 항목의 성공은 실제25건 정상 추출·원문 전체 대조나 전체 P8 승인과 다르다. 부모 픽셀 계약 보완, 추가 설계 검토·최종 Opus, 최종 HEAD CI, 실제25건 전체 대조가 남아 있다.

## 2026-10-18 로컬 보완 결과

실제 constructor family와 bytes를 private face registry에 연결했다. primitive family와 noncoercive dictionary만 인증하며 native 생성자·원 인수·newTarget·반환·예외를 보존한다. 별도 capture 상한은2,048건/32MiB이고 font당4MiB와 기존 PDF binding 예산은 유지한다. foreign constructor 변경은 덮어쓰지 않고 복원 불능은 Reader destroy의 정규화된 오류로 전파한다.

Astra 선 테스트 뒤 총괄은 초기Node358개340PASS/18RED와 실제브라우저2개1PASS/1RED를 확인했다. 추가4개는 수정 전89d1811 별도 기준 worktree에서4RED를 확인했다. 재검토의 constructor family 정규화 지적은2개 RED를 `aa74988`에 기록한 뒤 exact 비교로 수정했다. capture-only byte 예산 회귀도 수정 전에는 초과 거부 누락으로 실패하고 수정 후에는 정확32MiB 허용·초과 거부로 통과했다.

최종 후보의 총괄 실제 검사: 전체Node2,894/2,894, 로컬Chromium25/25(새생성자2·기존glyph6·Reader/세션17), 전체lint·typecheck·format, Google학교 build와학교산출물 검사 통과. 브라우저는 허용된 샌드박스 밖 로컬에서 프로젝트 Playwright API로 실행했다. 원문/실계정/Google응답/운영배포 검사는 수행하지 않았다.

Astra 재검토2회 후 추가 모델 검토는 요청하지 않았다. 마지막 지적1건은 총괄의 RED/보완/재검증으로 해결했으며, 그 이후 Astra PASS나 공식 Opus PASS를 받은 것으로 기록하지 않는다. 이 범위의 원격최종CI·공식Opus와 부모픽셀계약·실제25건 정상대조는 여전히 미완료다. 부모/main으로 병합하지 않는다.

### 학교 UI와 나머지 빌드 모드 추가 확인

동일 기능 코드 `c195fc0`에서 총괄은 학교 UI 회귀9/9를 추가 확인했다. native PDF4종, 검수값 저장/분석/복원,2015 경고 재확인, 재열기 disposal barrier, 미확인 비고2개 흐름이다. OAuth/Drive는 가상 경계이며 실제 자료·외부 요청·운영 저장 검사가 아니다. 앞선 모듈/Reader/세션25개와 별도의 대상 UI9개이며 전체 E2E 성공으로 부르지 않는다.

레거시 `pnpm build`와 `pnpm build:school:d1`, D1 학교산출물 검사도 통과했다. 기존 Google학교 빌드/산출물 통과와 합쳐 세 빌드 모드의 로컬 호환성을 확인했다. 운영 D1 전환은 승인하거나 실행하지 않았다. 추가 Opus 입력에는 이 미병합 후보의 공개 constructor capture 코드를 보충해 준비했으며, 주간한도100% 때문에 모델 호출은 하지 않았다.
