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


## 실제 버튼 취소 측정 · 적용 결정 대기

공개depth16을정책별cold-page1회/warm-page2회측정했다. host의실제render진입통지뒤100ms후Playwright로HTML취소버튼을클릭했다. abort는onclick에서만실행했다. 제품소스와PDF hash는전후불변이다.

| 정책 | 회차 | 클릭호출 대기 ms | heartbeat 최대gap ms | cleanup 전 클릭 | native 중단 관측 |
|---|---:|---:|---:|:---:|:---:|
|original|0|1612|1496|아니오|아니오|
|original|1|1515|1507|아니오|아니오|
|original|2|1493|1493|아니오|아니오|
|candidate|0|1846|1649|예|예|
|candidate|1|1790|1669|예|예|
|candidate|2|1769|1632|예|예|

모든실행은bridge/outside보유0과canvas해제를확인했고부분결과는없었다. original은한도거부/cleanup뒤버튼이처리되어취소성공의증거가아니다. candidate는abort후nativepromise reject를관측했지만PDF.js가중단한세부명령까지확정하지않는다. 클릭호출대기는protocol/actionability도포함하며순수입력지연과동일하지않다. 동기JS구간지연이확인되어즉시취소/hardpreemption을주장하지않는다.

총괄은이관측을사용자에게제시해시험판지연허용과실행분리우선중선택을요청했다. 응답전제품정책변경은보류하며선테스트보강·기록만계속한다.

선테스트독립검토의P2세건은도달전제·실제native누적counter·bridge자체정리검사로보완했다. 총괄재실행에서기존공유16M exact/잔여/full-form3건PASS,새정책3건genuine RED를확인했다. nativecounter는원래closure를읽기전용으로관측하며counter대입은하지않는다. 실제정책구현이없으므로양성의새상한하위assertion은아직PASS하지않았다.

가상fixture재생성기도추적했다. 현재기존Python/reportlab/font로54,461bytes를완전히동일하게재생성했고두번째실행은덮어쓰기를거부했다. 생성manifest에는운영경로·계정·실자료를넣지않는다. 원본렌더검증과파일생성검증은분리한다. 선테스트correction1 독립정적재검토는PASS이며사용자응답전제품적용보류를유지한다.

## 기존 prefix/suffix 회귀의 공개 진단

원래 제품 정책의 공개 prefix-background 회귀는 control을 통과한 뒤 첫 native render 이후 거부됐다. 내부 catch 직전의 읽기 전용 관측에서 native tracker의 `visit → replayNativeTransform → copyTransform → replayAdditive → walk` 한도 예외를 확인했다. 메모리 관측은 resident16,881,074·peak16,883,106 bytes, reads6,300,000 bytes였으며 메모리 한도 부족으로 분류하지 않는다.

같은 공개 회귀를 source 파일 변경 없이 Vite 메모리 변환의 shared32M/native 누적16M 후보로 재실행하자 control·prefix·suffix 전체 assertion1/1 PASS였다. 두 pass native RGBA, prefix의 실제 composed witness와 suffix의 가려진 기여 미승인, 원문/명령 동등성·정리 조건을 유지했다. 단일 재현·planner/witness 등 다른 한도는 변경하지 않았다. 이 결과는 공개 가상 진단이며 정상 제품 정책의 통과나 실제25건 추출 성공이 아니다. 제품 정책은 사용자 응답 전까지 그대로 유지한다.
