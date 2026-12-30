# P8 누적 읽기 자원 정책의 확인 대기 사항

현재 정책의 원문 관측·실제 charge·오류 거부를 유지한다. 최종 Opus·CI·25건 원문 대조 전 병합하지 않으며 배포·운영 자료 변경하지 않는다.

## 확인한 사실

- 현재 대표 PDF는 원512MiB 누적 읽기 한도에서 정상 추출되지 않는다. private pair 후보는 절감이 불충분했고 full-support cutoff2 후보는 실제 조기 실패로 철회했다. 가상 자료의 개선을 실제 성공으로 대신하지 않는다.
- 누적 읽기량은 동시 보유 메모리 peak와 별개의 장부다. 누적량이 커지면 native 읽기·검증 작업과 시간이 늘 수 있으며, 메모리 여유나 전체 성공을 보증하지 않는다.
- bridge의 READ_LIMIT만 바꾸면 일부 하위 producer에 전달되는 한도도 커진다. 후보를 검증하려면 support/witness 생성·finish allowance와 sparse 전달을 별도의512MiB local ceiling으로 제한해야 한다. 이미지의 bridge pool 및 기존 peak·visits·전역 charge는 별도로 유지한다.
- 실제 후속 단계의 양은 support 결과에 의존하므로 support 시작 전 모든 witness·omission 비용을 확정할 수 없다. 상류 일정 힌트와 증명된 필수 읽기를 구분한다.

## 사용자 승인과 별도 후보

2026-10-23 사용자가 “읽기 한도 확대 후보도 별도로 검증”을 승인했다. 기준3d2e082에서 codex/p8-read-budget-candidate를 분리했다. 첫 비교 후보는 페이지당 누적768MiB이며 하위 producer ceiling512MiB와 기존 memory·visits·원문 검증·개인정보 기준을 유지한다. 승인 기록 시점에는 제품을 수정하지 않았고, 이후 독립 선 테스트·RED 확인을 거쳐 아래 후보를 구현했다. 부모와 main은 변경하지 않는다.

승인 범위 안에서 독립 가상 선테스트·기능 브랜치 분리·제한/거부/누적 charge 경계·처리시간·peak·원native 결과·대표/25건 정상 경로를 별도 확인한다. 확대 후보의 성공을 운영 승인으로 간주하지 않는다.

## 후보 구현과 현재 검증 경계

- 기준3d2e082에서 분리해 승인 기록5e23446, genuine RED 선 테스트5526b60, 제품 구현f2cb7f0을 기록했다. 원 누적 charge 함수는 그대로이며 전역768MiB/local512MiB만 분리한다. support·witness 생성/finish·sparse에 local 한도를 전달하고 witness 최소량이 local512MiB를 초과하면 peak 예약 전에 거부한다. 기존 safe-integer/global 잔여 검사도 유지한다.
- 총괄 Node 숫자 장부·producer별 AST 배선·원 witness 입장 검사4/4 PASS, 전체 서버 회귀3346/3346 PASS·skip0(`work/p8-review/read-candidate-server-20261023.log`). 타입과 대상 lint PASS. 최초 제품 독립 Astra 정적 PASS, 선 테스트 보완 재검토1회 PASS다. 예약 호출 횟수 stub은 실제 메모리·native·cleanup 증거가 아니다.
- 기존 부모의 전체 브라우저 검사는14건 실패를 확인한 뒤 총괄이SIGINT로 중단했다(종료130, 집계793 pass/14 fail/17 cancelled, 전체 통과 아님). 새 후보의 브라우저 초기 실행은 같은 출처 PDF.js 배포 자산 미준비로 import에 실패해, 고정 버전 자산을 기존 준비 스크립트로 생성한 뒤 재실행 중이다. 빌드/대표 PDF/25건 비교는 아직 실행하지 않았다. 기존512MiB 경계 테스트 중 현재 후보의768MiB 전역과512MiB local 분리를 반영한 테스트는 실행 대기로 구분한다.
- 공식 Opus 최종 검토와 최종 HEAD CI는 미통과다. 원격 CI는 계정 결제/지출 한도 사유로 시작되지 않은 상태이며 결제 설정을 변경하지 않았다. 부모/main 병합·배포·운영 데이터 변경은 없다.

## 첫 브라우저·실제 비교 결과

- 고정 PDF.js 자산 준비 후 read-budget-future-frame 두 파일5/5 PASS·skip0. 공개 native 두 프레임 정상 경로와 support/witness의 future floor 정확·1byte 부족, 실제 누적 장부 fault를 확인했다. 전역768MiB와 전달 local512MiB가 구분됐다. 이 결과는 실제768MiB 물리 처리량 자체의 증명은 아니다.
- 같은 대표 원본을 수정 없는 browserRecordSession 경로로 읽었으나1/1 PDF_RASTER_LIMIT 거부였다. 입력 해시1건 일치, codeUnchanged=true, 외부 요청/쓰기/pageerror0, fieldReconciliation=false. 확대 성공으로 채택하지 않으며, 실패 위치를 구분하는 별도 로컬 숫자 진단을 진행한다. 진단 주입 실행은 정상 추출 성공 증거로 사용하지 않는다.
- 전체 lint도 PASS다. 아직 실제 성적·출결·세특 필드 대조, 새 후보 전체 브라우저/빌드, 공식 Opus와 최종 HEAD CI를 완료하지 않았다.

## 실패 원인 구분

별도 주입 진단은 native-transform-recipe의 누적 방문16000000에서 원 visit이 거부됐음을 확인했다. 따라서 이 대표 자료의 현재 다음 차단 요인은 전역 read768MiB가 아니라 native 반복 재생이다. 원 방문 한도를 높이거나 CTM 검증을 생략하지 않는다. 진단의 부분 처리와 일부 페이지 진행을 정상 문서 추출 성공으로 계산하지 않는다. 후속 observed-child-pair 최적화는6fe7742에서 별도 분리해 비교하며, 본 read-only 확대 후보와 섞어 성공 원인을 주장하지 않는다.
