# 일반 P1 전체 방문 기록의 다음 구현 계약

2026-11-01 Sol의 읽기 전용 조사에 따른 후속 작업안이다. 아래 후속 상태를 제외하면 설계안이며, 전체 manifest·제품 구현·공식 최종 검토는 미완료다. 제품과 P11은 유지하고, `4f49321`의 공식 선 테스트 계약 및 `04e31f0`의 독립 계산기를 입력으로 사용한다.

기존 frozen 자료의 charge에는 type/n/receiver·argc만 있고 leaf/pass/pixel 역할과 마지막 read 종료 위치가 없다. native 로그도 호출 전 기록이라 성공 반환과 throw를 구분하지 못한다. 일부 read header를 숫자로 식별한 현재 계산기 검사를 전체 방문 manifest 증명으로 확대하지 않는다.

## 다음 범위

- hash 검증된 `6d6ff3a2…` 원본을 별도 reference 모듈로 로드한다. 기존 gzip을 덮어쓰지 않고 새 fixture를 만든다. source·transform·Chromium·scene hash와 accounting·readbackRows 값 및 `e=value!==undefined`를 기록한다.
- 실제 외부 callback charge 배열과 순수 audit 경계 배열을 분리한다. `chargeOffset`은 그 지점 이전 호출 수이고 span은 `[start,end)`다. visit 누적과 read byte 누적도 별개다. audit 자체를 과금에 넣지 않는다.
- `visitProbe`는 실제 consume 호출 직전에 원래 count/L/C를 연결한다. `leaf.ready/readsEnd`, `read.enter/exit`, `chunk.beforeReserve/nativeReturn`, `recordLeaf.begin/end`를 최소 관측으로 둔다. 기존 local 변수의 scalar 복사만 하며 추가 guard·native·visit·재진입을 만들지 않는다.
- leaf.ready는 tiles.length·cap·다음 Tile 필드를 먼저 읽지 않는다. read.enter도 Tile 필드를 읽지 않는 위치 marker다. 성공 geometry는 원래 native 인수에서 얻는다. 그래야 T0/T1 선청구 순서의 검증을 계측이 가로채지 않는다.
- planner의 rowIndex/rowCount를 사용해 원래 pixel span의 객체·순서를 유지한다. 묶인 header만 교체하고 T0/T1/T2를 넣는다. T3는 마지막 묶음의 pixel 뒤 readsEnd 주소에 read callback이 있는 모드만 삽입한다. visits-only에는 추가 close가 없다. off charge는 빈 배열이고 ineligible 경로는 원본과 같아야 한다.
- 경계를 완전히 분류하지 못하면 SETUP으로 거부한다. 같은 maskId를 실제 부모 관계라고 추정하지 않는다. P9의 부모 관계에는 별도 walk nodeId/parentId 근거가 필요하다.
- 오류 주입 주소는 case/pass/leaf/group/startByte/pixel/stage와 실제 callback ordinal·누적 budget을 함께 보존한다. LIMIT sentinel 동일성은 같은 브라우저 realm에서 비교한 boolean으로 확인한다. 비LIMIT의 원래 정규화 규약을 유지한다. native 호출 시도·반환·throw도 구분한다.
- frozen hook on/off에서 네 채널 값·stats·accepted/error·callback 순서·native 전체 순서의 중립성을 먼저 확인한다. 양쪽에 같은 외부 native wrapper를 둔 비교와 wrapper까지 제거한 출력/stats 비교를 구분한다. 후자는 관측하지 않은 native 순서의 증거가 아니다.

전체 manifest·새 frozen coverage·메모리 경계·주소화 오류·row-mask 개정을 검증하고 선 테스트를 커밋한 뒤 제품 분기를 구현한다. 실제 학생부 정상 추출·사람 검수와 최종 P8 검토는 별도다. 원격 CI·push·병합·배포·운영자료 변경 보류를 유지한다.

## 첫 구현·검증 상태

공개 frozen reference 하네스와 무오류 관측 선 테스트12개를 별도 두 파일로 구현했다. 최초 native 실행은 가상TS모듈 변환 누락으로12개 모두 assertion 전 SETUP 실패였다. 본체 두 변형과 pinned 의존성 두 모듈을 명시적으로 JS변환한 뒤 총괄의 샌드박스 밖 Chromium 재검사12/12가 통과했다(133065.564667ms, skip/cancel0). 변환 전 TS와 emitted JS hash를 분리했다.

Sol이 두 파일을 작성했고 Astra는 읽기 전용으로 원소스/AST 보존·추가 getter 없음·관측 오류 분리·loader를 검토해 새 차단0을 반환했다. 현재 도구는 일반 P1 최적화 전 원본 실행의 read/leaf/pixel 경계를 수집한다. frozen 네 입력의 값·callback/native 순서와 source hook on/off 중립성, visits-only·readbackRows 차이, mixed clear/opaque/AA 전제를 확인했다. wrapper를 모두 끈 비교는 출력/stats만 증명한다.

다음 구현은 이 원본 trace에서 전체 방문 manifest를 만들고 기존 pixel span을 보존한 채 T0/T1/T2·조건부T3와 묶인 read header를 합성하는 것이다. 주소화 오류·메모리 경계·재진입·실패 cleanup을 검증하고 제품 선 테스트를 커밋한 뒤 최적화를 구현한다. 아직 제품은 바꾸지 않았으며 기존 일반P1 native4RED와 실제 PDF_TIMEOUT은 남아 있다. [총괄 검증 기록](P8_GENERAL_LEAF_HARNESS_VALIDATION_20261101.json).

## 전체 manifest 후속 구현 상태

일반 P1의 전체 callback 검증 도구를 구현하고 공개 동결5종·가상 단위 합계20/20을 확인했다. 마지막 read의 여러 chunk 사이 paint 누락을 보완했으며, 모드별 순서와 retained 메모리 증가의 독립 단언을 추가했다. 공식 Opus 후속 판정은 `PASS_SCOPED_TEST_ORACLE`이다. 첫 요청은 출력 한도 오류로 판정이 없었고, 완결된 최초 검토의 F1은 원본 근거 재대조 후 철회, F2는 fail-closed 유지, F3는 순서 검증 보강으로 해결했다. 제품·native 메모리·P8 최종 승인은 아니다. [검증](P8_GENERAL_LEAF_MANIFEST_VALIDATION_20261101.json), [검토 원문](P8_GENERAL_LEAF_MANIFEST_OPUS_REVIEW_20261101.json).

frozen 원본 callback 주소에 ordinary/LIMIT 오류를 주입하는 별도 도구와 총괄 native6개를 구현했다. 처음에는 반환 DTO를 잘못 비교한5개가 실패했으며, 비교 두 곳을 보완한 뒤 샌드박스 밖 로컬 Chromium에서6/6·42108.764167ms·skip/cancel0을 확인했다. 정확 prefix·실패 전 committed 합·최초 오류·추가 paint/read 차단·harness dispose 전 scratch 정리·같은 page 새 capture 회복을 확인했다. 동일 lease 회복이나 미래 T-stage/64B/메모리 한도 검증은 아니다. [실행 근거](P8_GENERAL_LEAF_NATIVE_FAULT_VALIDATION_20261101.json).

다음은 미래 후보의 callback/native 주소 연결, 조건부 T3·메모리·재진입·descriptor 실패 및 row-mask 선 테스트다. 이를 실제 실행·커밋한 뒤 일반 P1 제품 분기를 구현한다. 현재 제품은 `733a016`과 같으며 일반P1 원4RED·구형API8개·실제 정상 reader의 PDF_TIMEOUT·사람 검수1/269쪽은 남아 있다. 원격CI·push·병합·배포·운영자료 변경 보류를 유지한다.
