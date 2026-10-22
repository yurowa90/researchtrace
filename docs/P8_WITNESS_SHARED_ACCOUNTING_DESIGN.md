# P8 witness 공유 비용 · 다음 통합 계약

2026-10-23. standalone batching 뒤 scope3a 선테스트 설계다. bridge 활성화·추가 peak 예약·first-fit 구현은 별도 단계다.

## 실제 사전청구

witness의 선택적 own data accounting은 consumeReadBytes와 consumeVisits 함수를 첫 B read 전에 검증·고정한다. accessor·inherited·null·missing method는 getter 실행 없이 거부한다. Reflect.apply로 원래 receiver를 유지하며 함수 own call 교체에 의존하지 않는다. 무옵션 기존 결과와 한도는 유지한다.

B/F/control/group ROI 및 내부 alpha의 모든 실제 read는 local admission과 공유 callback 성공 후 native read를 실행한다. alpha의 read/visit도 witness를 통해 정확히 한 번 청구한다. 성공 통계는 수락한 callback 합계와 같아야 하며, 사후 stats 합산으로 선입장을 대체하지 않는다. 거부·dispose 시 수락된 shared 비용을 환급하지 않는다. shared callback 실패를 fallback으로 삼키지 않는다.

## 독립 선테스트 요구

가상 native fixture에서 무옵션·옵션의 결과를 대조한다. native read 직전 실제 청구량을 관측하고 전체 성공 시 read/visit 합계 등식을 확인한다. 첫 B의4WH exact와1부족은 각각 첫 native1회·0회로 구분한다. alpha 최초 read 경계도 실제 경로에서 exact/1부족을 확인한다.

alpha read callback의 늦은 throw 및 alpha scan의 visit throw 후 해당 native/후속 omission·부분 receipt가 없어야 한다. 생성 뒤 메서드 교체·call poison에도 고정 함수만 호출한다. finish callback에서 삼킨 재진입·dispose도 바깥 작업을 실패시키고 모든 임시 surface를 정리한다. 생성 중에는 아직 반환되지 않은 witness를 재진입하는 허구의 시험을 만들지 않는다.

## 이후 bridge 단계

현재 upfront witnessReadLimit 청구와 종료 방문 합산을 실제 callback 청구로 교체해야 한다. image와 witness/alpha는 동일 global ledger에서 경쟁하며 한도512MiB·component8M·global16M을 유지한다. 추가 alpha/planner peak는 기존 funded witness pool과 중복되지 않는 extra lease를 작업 전에 확보하고 finally에서 한 번 해제한다. 이 계약과 실패 회귀 전에는 batching을 bridge에서 켜지 않는다.

first-fit 후보는 인증 support 조건을 유지하고 pixel→batch association을 선청구한다. 최악 충돌 비용은 이차일 수 있으므로 선형이라고 주장하지 않는다. 별도 선택적 계획 예산 소진만 미처리 singleton으로 전환 가능하며 shared LIMIT·인증·메모리 실패는 거부한다.

## scope3a 검증 결과

19개 신규 공유 장부 테스트는9191561 고정 소스를 원래 모듈 경로에 제공한 읽기 전용 baseline에서 모두 실패했다. 실제 소스 편집과 겹친 중간 실행은 RED 근거에서 제외했다. 실패는 누락 callback·잘못된 옵션 무시·alpha/중간 경계 미거부였고 기본 native 결과 대조는 유지됐다.

구현9cc5db0은 첫 B 전에 callback을 고정하고 실제 read/visit을 사전 청구한다. 내부 alpha read의 사후 통계 합산을 제거했다. source closure는 native read와 최종 결과 경계에서 callback 뒤 변조를 검사하며 성공한 비용을 실패·dispose 때 환급하지 않는다.

총괄 unrestricted local Chromium41/41 신규·관련 회귀와 확대 witness/support168/168(skip0), 총괄 타입 검사 PASS. 구현 담당 순수3342/3342·lint·format PASS 보고와 별개로 총괄이 native 결과를 확인했다. 최초 독립 제품 정적 검토는P1/P2 없이 PASS이며 공식 Opus 최종 검토는 아니다. bridge는 여전히 기존 전략이므로 실제25건 추출 완료로 보고하지 않는다.

## scope3b: bridge 실제 장부 연결 선테스트

다음 단계는 independent 전략과 기존20P+metadata peak를 유지한 채 bridge read/visit만 연결한다. 필수 baseRead는 입장 검사량으로 유지하고 upfront charge는 제거한다. witness 시작 시 component read allowance는 현재 공유 잔여 이하로 제한하되 credit으로 간주하지 않는다. 실제 callback에서 원래 charge와 composition 장부를 다시 검사·증가시키고 성공 누적과 종료 stats를 대조한다. 종료 read 정확등식과 visits 사후 합산은 제거한다. native tracker의 기존 공유 청구는 유지한다.

공개 synthetic-native-mode2-small-2022.pdf native·source·frame 양성을 재사용했다. 실제 witness 입력, 원래 charge/reads, 성공 callback 경계, native read 직전, 실제 stats를 읽기 전용 hook으로 관측한다. 정상 결과를 확인한 뒤 bridge accounting 미전달에서 RED가 발생했다. 원래 charge로 첫 B 잔여 exact/1부족을 조작한 가상 한도 시험에서는 exact1 native 진입은 통과하고,1부족에서도1회 읽는 문제가 RED였다(총3개 중1PASS2RED). fault 소비는 작업량으로 해석하지 않는다.

배치 활성화·추가 peak는 이 범위에 포함하지 않는다. 이후3c에서 finish 단계 추가 peak admission API와 lease 실패·해제를 선테스트한 뒤 같은 pass 전략을 연결한다. 기존 원문1건의 pass1 시작 resident 압박을 고려해 큰 추가 pool을 미리 전부 확보하는 방식을 자동 채택하지 않는다.

### scope3b 총괄 결과와 남은 회귀

최초 보강 계측은 try블록 밖에서 compositionVisits getter를 생성해 범위 오류를 일으켰다. 이 실행의6개 실패는 제품 결함 근거에서 제외했다. getter를 실제 composition 장부와 같은 lexical 범위에서 캡처한 뒤 후보7/7 native PASS다. 수정된 동일 계측에9cc5db0 bridge 원본을 제공한 baseline은5개 중1PASS4RED였으며 native/source 양성 후 실제 미연결·경계 실패를 확인했다. 최초 독립 제품 정적 검토PASS, 총괄 서버3342/3342 PASS다.

이미지·공유composition 확대 회귀17개 중14PASS, 기존 stage-budget3개는 native 전 Vite 관측 anchor 오류로 실패했다. reserve의 prelude 측정 추가 이전 문자열을 찾으며9cc5db0와 후보 모두 그 anchor0개다. 최신 reserve를 계측해도 planner 배열의 오래된 anchor가 다음으로 실패했다. 제품 한도나 판정을 완화하지 않고 시험의 소스 이관을 별도 남은 검증으로 기록한다. 이3개를 통과했다고 보고하지 않는다. 전체 P8·최종 CI 성공은 아직 미확인이다.

### stage-budget 계측 이관 후 재검증

공개 시험의 reserve 계측에 실제 prelude peak 갱신을 보존하고 planner dense 선언의 privateCount 배열을 누락 없이 이관했다. 기존 cap·독립 native pair oracle·판정 assertion은 변경하지 않았다. 총괄 unrestricted local Chromium3/3 PASS(skip0), 실행 전후 전체 추출 소스 hash 불변을 확인했다. 따라서 앞서 확대17개 중 미완료였던 stage3개는 이 이관 후 별도 실행에서 모두 통과했다. 서로 다른 실행을 단일17개 run 통과로 표현하지 않는다.
