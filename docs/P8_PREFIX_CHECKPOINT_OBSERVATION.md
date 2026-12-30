# P8 omission 재생의 prefix 비용 관측

## 관측 범위

2026-10-23 총괄이 샌드박스 밖 로컬에서 공개 depth24 PDF 2페이지의 기존 resource-positive 경로를 실행했다. 제품 원 알고리즘·한도·native 검증을 바꾸지 않고 control/omission 재생의 진입·정상 반환, 첫 생략 위치와 종료 stats만 계측했다. session별 추정을 분리해 다른 pass/witness의 화면을 재사용한다고 계산하지 않는다. 기존 독립 native RGBA·두 frame·기여·receipt·정리 assertion을 유지한1/1 PASS·skip0이다.

## 수치와 해석

- 실제 replay 시도/완료1908/1908, omission batch2, 완료 witness session1.
- 관측한 반복 prefix 합598회. 순서를 유지하며 이전 prefix를 이어 만드는 경우의 추정 prefix 합302회, 차이296회다.
- light112572회·guard1359회, 해당 witness 종료 read12665108 bytes·peak15925550 bytes·retained175550 bytes·visits3134361이다. 종료 retained는 receipt 수명 중의 값이며 전체 bridge 폐기 후 retained0 assertion을 별도로 통과했다.

296은 제거 가능한 replay 횟수의 추정이며 전체 native guard 방문 수 절감이나 시간 개선이 아니다. 추가 checkpoint full-frame read/put·메모리·guard 비용을 아직 포함하지 않았다. 실제 학생부에 같은 절감률을 적용하거나25건 완료를 보장할 수 없다.

## 별도 후보 설계 전제

검토할 후보는 omission batch의 첫 생략 직전까지 원 native 순서로 그린 실제 prefix 화면을 private checkpoint로 보관하고 suffix를 원순서로 재생하는 것이다. 모든 member의 독립 save/state/native CTM/paint/restore 및 전체 control RGBA를 유지한다. 첫 생략 위치가 뒤로 가면 원 baseline부터 다시 구성한다.

추가 native read와 원 private buffer의 실제 메모리·transient peak·검사 비용을 선청구해야 한다. source/context/descriptor/clip/가림/기여·원 native 검증을 생략하거나 CTM tuple로 대체하지 않는다. 부족 예산·변조·재진입·취소·정리·미발급을 포함한 독립 선 테스트와 실제 RED를 먼저 확인한다. 아직 제품 구현이나 개선 채택을 하지 않았다. 현재 비교 상한은 유지하며 더 큰 로컬 프로필은 별도 사용자 승인 대기다.
