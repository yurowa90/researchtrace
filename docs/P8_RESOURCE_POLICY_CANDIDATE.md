# P8 복잡 문서 자원 정책 후보 · 구현 전

제품 상수는 아직 공유16M/native tracker8M이다. 후보는 공유32M/native tracker 누적16M만을 변경하는 별도 정책이다. 단일 replayNativeTransform8M, planner/witness 및 다른component8M, read512MiB와 기존peak/node/depth를 유지한다. 문서별 예외·실패 후 자동증액·무료 별도pool·재시도는 추가하지 않는다.

## 근거와 범위

P8_RESOURCE_WORKLOAD_AUDIT.md의 공개 측정에서 depth16/20은 기존정책의 native8M에서 거부되지만 후보의 실제 전체검증은 두pass 원본RGBA와 정확히 같고 공유16,059,953/18,166,225회로 완료했다. 단일실행시간은 약3.8초이며 일반성능·취소보증이 아니다. 실제25건은 현제품0/25여서 목표미달이며, 후보가25건을 해결한다는 근거는 아직 없다.

이번개정은허용 CPU 상한을키운다. 원문판정이나보안을같다고표현하여CPU위험을숨기지않는다. 브라우저60초타이머는동기JS hard preemption이아니다. 실제사용자취소 전달 지연·최장동기구간·정리완료를측정하고 허용할사용자부담을총괄이판단하기전제품에적용하지않는다. 기다림·취소 UX를변경해야하면사용자결정이필요하다.

## 선테스트

- 기존 공개full-form renderer/font로 만든 가상 depth16 PDF를 별도 fixture로 보관한다. 입력은 공개 가상 corpus이며 원본 bytes 해시를 생성 manifest와 대조했다. 실제 학생·학교 데이터는 없다.
- composition shared-budget helper는 이fixture만선택하고 원래native/장부/판정은수정하지않는다. 정상완료·독립2pass RGBA·기존planner/witness8M clamp·메모리정리와실제16M초과작업을검사한다. 비용을측정값정확상수로고정하지않는다.
- 공유exact32M은원래callback으로차액을소비하고추가1을작업전거부한다. 이후실제native 작업도실패를전파하며부분결과를발급하지않는다. 경계fault이지실제32M작업성능측정은아니다.
- native test는기존8M control을정상수행한뒤16M constructor를요구한다. 성공후 private tracker 원래visit을읽기전용hook으로포착해exact16M/+1·shared debt 원자성·실제wrapper실패·정리/descriptor복원을검사한다. counter대입·verdict주입은없다. constructor16M+1과단일replay8M+1은계속거부한다.

현재제품에서위3조건은genuine RED다. 선테스트커밋·취소측정·정책판단후에만최소제품변경을배정한다. 공식Opus최종검토·최종HEAD CI·25건원문대조 전병합하지않으며배포/운영변경/외부AI전송/유료전환하지않는다.
