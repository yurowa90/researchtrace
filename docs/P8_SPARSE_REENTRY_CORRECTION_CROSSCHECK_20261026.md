# Sparse 재진입 E1–E6 보완안 교차검토

## 현 범위 판정

**E1–E6에서 구현을 원천적으로 차단할 새 확정 반례는 발견하지 못했다.** 앞선 geometry-only 실증의 source 귀속/64B 회계 누락은 nested push가 cursor·permanent를 바꾸기 전에 거부하고, poison된 outer가 merge에 들어가지 못하게 하는 이 구조로 차단된다. 총괄의 선테스트 변환·원본 RED 확인·커밋, G0 및 이미 논의한 계약 승인 경계가 충족되면 E1–E6의 제한된 구현 단계로 진행할 수 있다는 **정적 판단**이다. 구현 후 GREEN이나 전체 sparse/P8 승인은 아니다.

검토 입력: `/tmp/trace-opus-p8-profile-review-20261025/sparse-reentry-correction-result.txt`, 공개704598 원본, 앞선 snapshot 점검표 및 실제 descriptor 재진입 결과. 이번에는 파일/코드 치환·시험 실행을 하지 않았고 이 문서만 작성했다.

## 1. busy 소유권과 중첩 finally

E2의 `if(pushing) return failed(...)`가 **try/finally보다 앞**에 있으므로 nested push는 pushing을 설정하거나 finally에서 해제하지 않는다. flag를 설정한 outer만 E5 finally를 실행한다. 따라서 오류를 삼킨 두 번째 nested 호출도 진행 중인 outer의 flag를 우회하지 못한다. failed()는 disposed를 유지하고 그 외에는 failed로 만든 뒤 revoke하므로, trap이 nested ERROR를 삼켜도 outer의 state는 open으로 복구되지 않는다.

이미 failed/disposed인 stream에서 새 외부 push가 오면 pushing=true 뒤 원래 guard에서 거부하고 finally로 false가 된다. packet 접근보다 먼저 거부하는 기존 상태 경계는 유지된다. push-during-finish도 기존 finishing 검사→poison→own finally 경로를 유지한다.

두 번째 nested 호출 시험은 flag와 failed 상태의 **결합 효과**를 검사한다. flag가 중첩 finally에서 잘못 해제되지 않았다는 단독 증거는 코드 구조로 확인해야 한다는 보완안의 한계 설명이 맞다.

## 2. E3/E4의 마지막 callout 경계

E3는 tile `for..of`가 끝난 뒤이고 support coverage보다 앞이다. 현재 원본 및 제안 snapshot 구조에서 그 뒤의 coverage/Set/D/changed/assessment/merge/history는 owned 자료만 읽는다. 원본 객체의 tiles iterator가 마지막 `next()`와 `done`을 반환하는 callout도 **for..of 종료 전에** 수행되므로 E3가 포함해 막는다. “마지막 callout이 마지막 byte/length뿐”이라는 rationale은 iterator까지 포함하도록 문구만 보완하면 된다.

E4는 최종 `resident=startResident+permanent`와 cursor 증가 바로 앞에서 open을 다시 확인한다. 현재 E3–E4 사이에 caller callout이 없으므로 중복 방어이지만, 최종 commit 조건을 국소적으로 표현한다. 이것이 임의의 미래 callout 추가까지 자동으로 안전하게 한다고 일반화하지 않는다.

**읽기 중단 계약:** 이 안은 poison된 즉시 모든 outer byte 읽기를 중단하지 않는다. descriptor/byte/iterator가 오류를 삼키면 남은 tile 읽기와 임시 reserve가 E3 또는 그 전에 발생하는 예외까지 이어질 수 있다. 약속하는 것은 nested packet 접근0, poisoned outer의 정상 반환/owned permanent merge/최종 commit 금지다. descriptor 하나마다 즉시 중단을 요구한다면 이 E1–E6보다 강한 별도 변경이 된다. 현재 R1–R5는 즉시 중단을 요구하지 않으므로 이것을 새 제품 차단으로 보지 않는다.

## 3. catch 상태 우선과 finish while push

E5는 state가 open일 때 기존 error를 failed에 전달하므로 ordinary LIMIT/ERROR 경로를 유지한다. nested 실패/dispose 뒤에는 나중 read/peak LIMIT이 발생해도 NOT_VERIFIED를 반환한다. 이는 R3의 명시된 예외 우선순위 변경이며 단순 dispose guard 변경보다 넓은 계약이지만 이미 compatibilityBoundary에 포함되어 있다. revoke와 finally는 state를 open으로 바꾸지 않는다.

E6 `if(finishing || pushing) reject()`는 finishing=true 설정과 result 생성 전에 nested finish를 거부한다. finish의 catch가 poison하므로 outer는 E3/E4에서 거부한다. nested finish의 기존 finally가 finishing=false로 정리하더라도 pushing은 outer 소유로 남는다. finish lease/afterRead guard는 그대로라 push-during-finish에 관한 기존 정리 규칙을 바꿀 근거가 없다. R3는 active push의 catch 규칙이며 finish의 retainFailure/LIMIT identity 경로까지 확대해 바꾸지 않는다.

## 4. 정상572/lease172 대조

기존 합성 sequential source0→source1에서 E1/E3/E4/E6는 caller read·reserve·charge를 추가하지 않고 E5는 정상 경로에 영향을 주지 않는다. 따라서 readBytes264,peak572,memberships2,currentOriginMemberships1,originVisits0,lease172/172와 paints `[0 false,1 true]`는 그대로여야 한다. U만 있고 D/padding이 없는 같은 fixture는 뒤 sparse 저장 최적화에도 메모리 delta가 없어 동일 수치가 유지된다는 예측이 타당하다. 실제 후보 구현 실행은 총괄의 후속 검사 대상이다.

이 control이 바뀌면 “lifecycle 보강의 부수 효과”로 수용하지 말고 멈춰야 한다. 앞선 실증의 descriptor-only Proxy(원본에서는trap0)를 후보에 다시 넣어 supplied IDs[0,0]가 source1 verified 또는 origin[1]로 발행되지 않는지도 확인하면 원래 결함을 직접 닫을 수 있다.

## 5. 선테스트 전달물의 수정/보강 사항

- **개수 오기:** codeLines에는 geometry/byte2개 + membership/double-nested/dispose/finish/limit5개 = **RED7개**, happy path1개, 총8개가 있다. expectedMatrix의 RED8/총9는 코드와 맞지 않는다. 수량만 바로잡고 허구의 시험을 통과로 세지 않는다.
- geometry helper는 x의 get 또는 descriptor에서1회 실행하므로 원본 RED와 snapshot 후 GREEN 비교에 적합하다. 다만 순수 descriptor-only 실증과 y/width/height 지점은 이 helper 하나로 각각 입증되는 것은 아니다. E2는 어느 callout에서도 동일 entry guard이므로 이 누락 자체에서 구조적 결함은 찾지 못했다. 총괄이 요청한 네 지점 확인은 공개 tiny 시험으로 보강할 수 있다.
- membership getter는 packet 생성 시 spread로 support를 미리 읽지 않고 `support`를 그대로 연결하므로 caller callout 전제가 유지된다. double-nested의 nested packet trace0, limit-after-poison의 ERROR 우선 assertion도 해당 계약을 직접 검사한다.
- 기존14시험의 byte-dispose guard만 push 성공→NOT_VERIFIED throw로 바꾸되 finish 거부는 유지하는 조정은 필요하다. 단, 공개 저장소에서 추가로 poisoned outer 성공을 요구하는 시험이 발견되면 목록을 보고하고 그때만 범위를 결정한다. 다른 ordinary resource/getter/source/lease assertion을 완화할 근거는 없다.
- descriptor trap에서 직접 dispose/finish하거나 trap이 error를 삼키는 경우, iterator의 마지막 done callout에서 dispose하는 경우도 동일 guard 위치를 확인하는 작은 보강이다. 정상 own-data/frozen/Proxy geometry 계약과 caller mutation 금지는 이전 선테스트대로 유지한다.

## 종료 조건

현 수정의 추가 명시 계약은 이미 R1–R4에 들어 있다: 모든 active-push nested push 거부·poison, nested finish 거부, dispose/실패 후 outer 성공 금지, poison 이후 LIMIT보다NOT_VERIFIED 우선. 이 밖의 새 cap 확대·source 권한·즉시 byte-read 중단·일반적인 모든 JavaScript 재진입 안전성 계약은 필요하다고 결론 내리지 않았다.

현재 범위에서 정적 차단 문제는 없다. 구현 전 RED/정상 control과 E2 구조를 고정하고, 구현 후 해당 GREEN 및 기존 finish/lease 회귀를 확인하는 조건으로 진행한다. whole P8·실자료·병합·배포 승인과 분리한다.
