# P8 예약 종류별 로컬 진단 계약

기준: `b9c9687` · 2026-11-26. 기본 off 진단 후보이며 제품·원문 검증·한도·운영 기본값을 변경하지 않는다. 실제 자료는 총괄의 비공개 로컬 검사에만 사용한다. Opus와 담당자에게는 공개 코드와 가상 사례만 제공한다.

## 목적과 경계

예약 크기만으로 호출 지점을 추측하지 않고, 원래 `charge`가 실제로 거부한 역할과 그 전까지 성공한 종류별 예약량을 관측한다. 이것은 원문 정확성 승인이나 새 자원 정책이 아니다. 논리적 예약과 브라우저 RSS를 구분한다. 원문·필드·paint ID·픽셀·오류 message/stack은 수집하지 않는다.

원본 planner SHA는 `f21324781cb0bfb04a416f78aea99bf7fc481ee028abc7e5d772dec455583771`, 현재 네 플래그 후보 출력 SHA는 `2d00dc8fa6887a27de4712270f759d4614a2a4992b1087f431a574f2fb21ac4b`다. 새로운 `scripts/p8-planner-charge-observer.mjs`는 이 둘만 읽기 전용 변환하며 기존 observer ABI를 수정하지 않는다. 역변환과 모든 charge/helper 호출 대응을 검사한다.

## API와 비간섭

- `createPlannerChargeObserver({root, enabled=false, variant="raw"})`, variant는 `raw` 또는 `validation-retirement`다. 입력 옵션·원본·변환 입력 해시를 검증한다. 기본 off는 변환하지 않는다.
- `initPlannerChargeObserver()`는 외부 참조 없는 함수로 VM 또는 브라우저 초기 스크립트에서 실행한다. 고정 숫자 버퍼와 고정 sink를 nonwritable/nonconfigurable 속성으로 설치한다. 실행 전 sink를 포착하며 임의 callback을 받지 않는다.
- helper와 charge 끝에 숫자 role만 추가한다. array 호출은 모두 다섯 인자로 만들고 네 번째는 원래 typed의 명시적 false/true, 다섯 번째는 role이다. 기존 인자의 값·평가 순서·횟수는 유지한다. 전역 current-role이나 원본 재조회는 사용하지 않는다.
- 원래 charge guard와 갱신 본문을 try/catch로 감싼다. 원 guard의 Error 생성까지 성공한 뒤 표지를 바꾸고 같은 객체를 throw한다. Error 생성 자체의 예외는 foreign-before로 구분한다. resident 갱신문 직후 불리언을 기록해 0바이트 갱신도 실행 단계로 구분한다. 값의 변화로 위치를 추정하지 않는다. 오류 객체를 관측기에 전달하지 않고 그대로 재throw한다. 모든 sink 호출의 인자 평가까지 원래 try 밖의 별도 inline try/catch로 보호한다. sink 오류는 제품에 전파하지 않는다.
- 전체 planner 오류를 잡지 않는다. 원래 step guard와 init-limits guard의 실제 throw 직전에 각각 별도 비트를 기록한다. data/reject/그 밖의 예외는 미표시 종료로 모호함을 남기며 charge 거부나 성공으로 추론하지 않는다. 최근 상태와 실제 최초 charge 실패 상태를 구분한다.
- 완료 paint 수는 검증과 retirement까지 성공한 루프 끝에서만 증가한다. n은 원래 검증 뒤에만 기록한다. 완료 전 D를 보충하거나 미래 R을 추정하지 않는다.

## 고정 숫자 ABI

`__p8PlannerChargeNumbers`는 Float64Array(9420), 총 75360바이트다. 이 고정 관측 비용과 실행 시간은 제품 논리적 예약 밖의 진단 오버헤드이며, 실제 메모리가 완전히 같다는 주장은 하지 않는다. 매 charge마다 새 객체·배열·문자열을 만들지 않는다.

헤더 12개: version=1, capacity=64, used, overflowCalls, bucketCapacity=40, roleCount=29, rowHeader=27, bucketColumns=3, stride=147, invalidEvents, sinkFailures, initStatus=1. 초기화 실패는 별도 숫자 `__p8PlannerChargeInitFailure=1`로 알린다. 부재·포화·불완전 관측을 정상적인 0으로 표시하지 않는다.

각 행은 `12 + row*147`에서 시작한다. 0 stateBits(started1/completed2/chargeFailed4/stepGuard8/initLimit16), 1 variant(raw0/candidate1), 2 검증된 n(-1 미확인), 3 완료 paint, 4~9 최근 resident/peak/visits/cap/D/R, 10 최초 실패 role(-1 없음), 11 실패 bytes, 12 bytesKind(유한0/NaN1/+Inf2/-Inf3/비숫자4; 비유한 bytes는0), 13~20 실패 직전 resident/peak/visits/cap/n/completed/D/R, 21 최초 실패 site(-1 없음), 22~23 실패 후 resident/peak, 24 failKind(없음0/원래 guard1/resident 갱신문 실행 후 foreign2/실행 전 foreign3), 25~26 마지막 완료 paint의 boundaryD/boundaryR. raw variant의 D/R 및 boundaryD/R는 모두 -1이다.

chargeFailed 비트4는 charge 본문 안의 모든 예외이며, 원래 메모리 guard 거부는 failKind1을 함께 확인할 때만 판정한다.

bucket은 행+27+role*3에 시도 횟수·성공 횟수·성공 bytes를 둔다. role 0~28은 순서대로 PAINTS_ENVELOPE, PAINT_OBJECT, SOURCE_OBJECT, SOURCE_KIND, SIGNATURE, SUPPORT_PIXELS, CLIPPED_PIXELS, OPAQUE_PIXELS, CLEAR_PIXELS, SLOT_OBJECT, SLOT_ORIGIN, SLOT_ADVANCE, SLOT_END_DESCRIPTOR, SLOT_END_ARRAY, SLOT_TJ_ARRAY, SLOT_TJ_OBJECT, STATE_OBJECT, STATE_FONT_REF, STATE_FONT_MATRIX, STATE_DEVICE_MATRIX, EMPTY_RESULT, DENSE_WORKSPACE, DENSE_SHARED, BAND_WORKSPACE, BAND_SHARED, PROPAGATION_QUEUE, INCLUDED_FLAGS, PAIR_RESULT, FINAL_RESULT다.

site는 정적 role+variant로 정한다. 1 envelope/2 object/3 string/4 array/5 end descriptor/6 empty result/7 dense workspace/8 dense shared/9 band workspace/10 band shared/11 queue/12 included/13 pair/14 final/15 후보 pixels helper. site15는 compact뿐 아니라 ordinary fallback도 포함한다.

## 실행 순서와 성공 기준

공식 Opus 설계·거부 선 테스트 → 총괄 선 테스트 RED 확인·커밋 → 구현 → 순수/타입/로컬 브라우저 검증 → 공식 최종 검토 → 실제1 숫자 진단 순서다. 같은 길이의 서로 다른 역할·nested TJ, 원래 오류 identity와 평가 한 번, exact/one-short, step 선행 실패, D/R 완료 경계, sink 부재·오류·65번째 호출을 검증한다. 기존 필드·전체 렌더·정리·원본 불변·외부 요청0을 보존한다.

새 observer와 기존 planner observer를 무조건 중첩하지 않는다. 실제 하네스 연결은 변환 순서·해시·역변환을 따로 검증한다. 원격 CI·push·병합·배포·운영 변경은 하지 않는다. 최초 공식 Opus 설계 검토는 CHANGES_REQUIRED였다. optional typed 인자 위치·미표시 종료 구분·관측 오류 비전파·완료 경계 D/R·기존 observer 분리를 위와 같이 보완했고 두 번째 보완 재검토는 PASS_DESIGN·차단0이다. Error 생성 후 표지, 완전한 역할 inventory, return 객체 생성 후 완료 표지를 최종 구현 검토 조건으로 유지한다. 지원 범위는 두 variant만이며 중간 후보 세 가지까지 확대하지 않는다. 구현은 로컬 후보에 한정한다. 선 테스트와 구현·공식 최종 검토 결과는 별도 검증 기록에서 구분하며, 진단 성공을 실자료 정상 추출로 주장하지 않는다.

관측 health의 invalidEvents에는 충돌하는 종료 비트도 포함한다. sinkFailures는 고정 sink 내부에서 잡힌 오류만 세며 외부에서 주입한 throwing sink의 오류 전체를 세었다고 주장하지 않는다. step 표지의 visits는 원래 +1 증가 및 guard로 visitLimit에 도달했음을 나타낸다. 타입 검사는 입력/출력 진단 multiset과 삽입 identifier 결속을 확인한다.
