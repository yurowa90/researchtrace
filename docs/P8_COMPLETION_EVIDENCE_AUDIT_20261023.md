# P8 완료 근거 대조 — 미완료

2026-10-23, 로컬987adea에서 기존 근거와 외부 상태를 다시 확인했다. 이 감사 문서는 실제25건 재실행이나 원문 대조 결과를 새로 만들어내지 않는다. 제품·운영 자료·한도·결제 설정은 변경하지 않았다.

| 완료 조건 | 확인한 실제 근거 | 판정·다음 필요 근거 |
| --- | --- | --- |
| 불변 원본25건 사용 | P8_CURRENT_NORMAL25_RESULT_20261023.json의documents25·digestMatches25, P8_NATIVE_LIFETIME_CANDIDATE.md의f94c0da 기준 기록 | 해당 실행 당시25건 해시 일치. 최종 후보에서도 실행 전후 불변 확인 필요 |
|25건 정상 reader 완료 | 같은 집계의readAccepted0/readRefused25, timeout5/resource19/text1 | 미완료. f94c0da의 과거 실행을987adea 재실행으로 표현하지 않음 |
| 성적·출결·세특 원문 대조 | fieldReconciliation=false, grades/attendance/activities0 | 미완료. 정상 추출 후 각각 원문 위치·행/열·과목·학기·값·누락을 대조해야 함.0은 원문이 비었다거나 신원이 불일치했다는 뜻이 아님 |
| 확인 오류의 가상 재현·수정 | F1은e78721d에서수정, 공식F1 Opus PASS 및 후속provenance24/24. witness는987adea에서원shared guard·정리전제뒤identity genuine RED | 일부 완료. witness 최초 오류 소실은 제품 미수정이며 역방향3개도 미검증 |
| 공식 Opus 전체 최종 검토 | P8_RESOURCE_F1_OPUS_REVIEW_20261023.json의scope=F1 only/PASS. metadata manifest의제품4파일과현재hash전부일치 | F1 범위검토만 완료. 전체P8 최종승인이 아님. 추가된양성테스트는검토후버전임도유지 |
| 최종 HEAD 필수 CI 성공 | run39872615017 completed/failure, HEADa72483d. check-run120150435924 annotation에서계정결제/spending limit사유로job미시작 | 미완료. 로컬검사를최종원격CI로대체하지않음. 결제설정변경없이실행경로복구와최종HEAD검사필요 |
| 검토·CI 뒤 PR 병합 | PR40 OPEN/draft HEAD495c43a, PR41 OPEN/draft HEADa72483d를실시간조회 | 미병합. 현재로컬후보가두PR의HEAD라고가정하지않음 |
| 배포·운영 자료 변경 금지 | 현재수정은공개제품/가상회귀/문서에한정. 이번감사는읽기전용외부조회와문서만 | 유지. 실제자료전송·한도확대·결제변경·병합·배포미실시 |

## 다음 실행 경계

witness 최초 오류 보존의 제품 보완·필요 공식 검토는 별도 승인 대기다. 처리량을 높이는 고정 로컬 프로필 제안도 미승인이며 적용하지 않는다. 진행 가능한 조사·공개 선회귀는 원래 보호 기준을 유지해야 한다. 이 문서나 일부 통과 테스트로 정상25건과 원문 필드 대조를 대체하지 않는다.

## 후속 확인: witness 보완 및 실제25건 재실행

위 표는987adea 당시 기록이다. 사용자 추가 승인으로 witness 본문 최초 오류를 guarded restore 뒤에도 보존하도록90f3800에서 보완했다. 공식 Opus 설계1회·최종1회를 수행했고 범위 최종PASS(차단0)다. 관련 브라우저209/209, 서버3346/3346 및 타입/lint/학교빌드/산출물검사가 통과했다.

90f3800 정상 reader 재실행은25건 모두 거부(자원16·시간9)됐다. 코드불변과 원본25건의 실행전후 해시일치, 외부요청0·쓰기0을 확인했다. 새 집계는 `P8_WITNESS_FIXED_NORMAL25_RESULT_20261023.json`이다. 원문 성적·출결·세특 대조, 전체P8 공식 최종검토와 최종HEAD CI는 여전히 미완료다. 과거 표의 witness 승인대기/미수정 상태는 이번 범위에서 해소됐으나 전체 완료 판정은 바뀌지 않는다.

상한은 변경하지 않았다. 공개코드 비용절감 후보는 효과가 확인되지 않은 조사 결과이며 구현·채택하지 않았다. 기존CI 차단과 legacy 회귀 공백은 해소되지 않았고 병합·배포하지 않았다.
