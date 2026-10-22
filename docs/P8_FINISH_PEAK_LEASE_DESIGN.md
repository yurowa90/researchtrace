# P8 finish 추가 peak lease · scope3c

기존 base limits.peakBytes는 확보된20P+metadata envelope다. 선택적 finishPeakLimit은 base 이상·128MiB 이하의 전체 component ceiling이며, finishPeakAccounting의 own retainBytes/releaseBytes 함수와 receiver는 첫B 전에 고정한다. ceiling만으로 추가 공간이 확보되지 않는다.

full control 비교와 실제 scratch 해제 뒤, alpha/planner 할당 전에 extra=finishPeakLimit-base를 한번 retain한다. callback 성공 직후 해제 의무를 기록하고 phase·수명·재진입을 검사한다. retain 내부 dispose·삼킨 재진입 뒤 정상 반환도 성공예약을 한번 반환해야 한다. retain throw는 원자적 실패로 release0회다. 기존 한도와 native/source 인증은 유지한다.

확보한 전체 envelope 안에서 alpha·planner·omission 실제 동시 peak를 검사한다. alpha의 내부 예약을 전역에 다시 청구하지 않는다. stats.peakBytes는 실제 관측 peak이며 allowance가 아니다. extra 자원에 대한 reference·support receipt·scratch를 해제한 뒤 release한다. 최종 결과 retained가 base 안에 들어가면 finish 반환 전에 반환하고, 그렇지 않으면 dispose까지 유지한다. release 의무는 callback 전에 소진하여 throw 때 재시도하지 않는다. 실패하면 부분 receipt를 발급하지 않는다.

공개 native32group fixture에서 independent base B=729100, batched 실제R=865020이 관측됐다(가상 native 환경의 진단값). 테스트는 현재 충분한 한도의 B/R을 매번 독립 대조하고 R>B를 먼저 확인한다. base=B·finish ceiling=R 양성/1부족, 더 큰 ceiling의 실제통계, unfunded옵션,retain throw·dispose·재진입,alpha후오류,고정함수·접근자·release throw를 검사한다. planner 해제는 native surface만으로 대체하지 않고 private 보유 상태를 읽기 전용 관측하고 제품 diff와 대조한다.

이번 범위는 standalone lease다. bridge의 finish ceiling 선택·공유 reserve/release 연결과 같은 pass 활성화는 다음 통합 선테스트 대상이며, first-fit은 포함하지 않는다. 실제25건 정상 추출·원문 대조나 공식 Opus/CI 통과를 주장하지 않는다.
