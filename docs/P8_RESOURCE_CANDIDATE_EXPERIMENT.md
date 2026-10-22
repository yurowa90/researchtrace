# P8 자원정책의 분리 실험

이 브랜치는495c43a에서 분리한 로컬 개발 후보다. 부모 브랜치의 공유16M/native 누적8M 정책은 변경하지 않는다. 시험판 지연 허용과 실행 구조 분리 중 사용자 선택을 기다리는 동안 근거를 확보하며, 이 실험은 정책 채택·병합·배포·운영자료변경·유료 전환 승인이 아니다.

후보 범위는 공유 누적32M/native tracker 누적16M뿐이다. 개별 replay·planner·witness8M, 원래 읽기·peak·source/native/frame·owner/capture/수명 검증은 유지한다. 실제 학생 자료는 총괄만 승인된 비공개 로컬 경로에서 읽으며, 외부 요청·쓰기·원본 변경을 허용하지 않는다.

## 선검증

- 기존 pinned PDF.js 로컬 자산 준비 후 원래6개 검사는 기존3 PASS·새정책3 RED였다. 자산이 없어서 발생한 앞선 import 준비 실패는 RED 근거에서 제외했다.
- Astra 검토 후 기존3개를 명시적인 lower-quota16M/8M control로 보존했다. 새정책 경로는 별도 Vite module graph에서 원 production 코드와32M/16M 실제 요청을 검사하며, lower-quota 변환은0회여야 한다.
- 원래 callback으로31,999,900까지 소비해 planner 잔여100을 검증하는 새 정책 음성을 추가했다. 제품 변경 전 전체7개는 control3 PASS·후보4 RED·skip0임을 총괄이 로컬 Chromium에서 확인했다. 아직 후보 구현·정상 추출·25건 필드 대조 성공이 아니다.

공식 Opus 최종검토·정확 최종HEAD CI와 원문 대조 완료 전 병합하지 않고 배포하지 않는다.
