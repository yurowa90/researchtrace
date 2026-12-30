# P8 공개 3쪽 글자 기여 대조 · 다음 로컬 검사

상태: 공개 3쪽의 독립 원본·두 pass·source/native 텍스트 주소 결속 및 F/D 단독·공동 생략까지 로컬에서 확인했다. 제품 수정·전체 계약 완료는 아니다. [새 관측 결과](P8_SOURCE_ROW_CONTRIBUTION_20261104.json), [이전 진단](P8_SOURCE_ROW_REJECTION_20261104.json), [이전 진단 검토](P8_SOURCE_ROW_REJECTION_REVIEW_20261104.json)를 구분한다.

## 목표와 입력

공개 가상 `synthetic-source-capacity.pdf`의 3쪽에서 후속 paint의 영향을 받은 글자가 최종 원문 화면에도 기여하는지 독립적으로 확인한다. PDF SHA256은 `7da9b278dbb5dc9d1c86d2fa89c01244ace0ebda30c1a2d90660e18fe11ec528`이며, 이전 `P8_SOURCE_ROW_REJECTION_20261104.json`의 `sourceFixtureSha256`, 새 결과 JSON의 `result.fixtureSHA` 및 실제 파일과 비교한다. 구현자는 문서에 복사한 해시만 믿지 않고 현재 추적 파일과 계약을 대조한다.

- 기존 B8 후보와 원 제품, PDF 내용·글꼴·배치·한도를 그대로 둔다.
- 실제 학생 자료는 사용하지 않는다. 원격 CI·push·병합·배포·운영 쓰기는 보류한다.
- 기존 전체 문서 결과는 성적·출결·활동 0건, `UNSUPPORTED_CONTENT`다. 화면 재현이나 한 글자 기여 성공을 전체 추출 성공으로 바꾸어 기록하지 않는다.

## 검사 순서

1. 원문 PDF의 3쪽을 직접 연다. 원본 전체 render와 반복 render를 독립 브라우저 문맥에서 실행한다. 원본 분기에는 TRACE 모듈을 import하지 않는다. `single-fill-preflight.test.mjs`의 원본 native forwarding·omission 부분만 재사용한다. 그 파일의 계측 plugin이 적용된 bridge 실행을 원본 무계측 실행이라고 부르지 않는다.
2. 별도 문맥에서는 PDF 글꼴이 로드되기 전에 기존 bridge를 생성한다. 원본 operators·실제 글꼴·기존 `createPinnedPageReplay`를 사용해 두 pass를 실행한다. 두 pass의 전체 RGBA를 독립 원본과 비교한다. 새 renderer나 모조 source slot을 만들지 않는다.
3. 원문에서 정한 본문 영역과 실제 query/owner 결속을 확인한다. `operatorOrder + glyphOrdinal + callOrdinal + kind`로 source/assessment를 찾고, 실제 native 호출은 operator별 call ordinal·method·args·font·상태까지 유일하게 대조한다. `glyphOrdinal`을 native call ordinal로 대신하지 않는다. invalid-font의 문자열 전체 호출은 명시적으로 구분한다.
4. 첫 거부 글자 F와 최초 후속 영향 paint D를 결속한다. 기존 전체 진단에는 F/D 식별자가 없으므로 단지 같은 flags라는 이유로 같은 글자라고 선언하지 않는다. 일치 연결이 없으면 별도 공개 사례로 보고한다. 실제 현재 paint flags와 D의 종류, 기존 plan 선정 여부, composition 결과, marker 전용 single-fill proof의 존재 여부를 구분한다. 새 제품 API로 proof를 노출하지 않는다.
5. 표본은 실행 전에 F/D 한 쌍, 원문 순서에서 뒤따르는 다른 disturbed 글자 최대 2개, 첫 verified 글자 1개로 고정한다. 해당 사례가 적으면 그 수를 그대로 기록하고 좌표나 선택 기준을 바꾸지 않는다. 독립 원본 렌더에서 F 한 호출, D 한 호출, F+D를 각각 생략한다. 나머지 호출·clip·상태·뒤따르는 모든 paint는 원래 순서대로 실행한다. 전체 RGBA의 차이와 source support 안팎의 차이를 기록한다. 생략할 주소가 유일하지 않거나 다른 호출까지 바뀌면 검사를 중단한다. 판정 기대값을 제품의 계산 결과에서 만들지 않는다.
6. 기존 `apart/partial/covered` 의미를 유지한다. 잘못된 생략 주소는 거부하고, 반복 원본은 차이 0이어야 한다. 일부 기여가 있다는 관측만으로 기존 sameColor/clip/완전가림 거부를 완화하지 않는다. 이 검사는 허용 기준 변경 승인이 아니다.

## 완료 기준과 중단 기준

완료는 원문·font/source 결속, 두 pass 전체 화면, 유일한 native 주소, 전체 후속 history를 보존한 omission 차이, 원래 첫 오류·정리·폐기 후 사용 거부까지 확인했을 때다. 전체 10쪽의 revoke 10회 조건을 1쪽 검사에 그대로 복사하지 않는다. 해당 1쪽 실행의 수명을 별도로 검증한다.

결속 실패, 반복 원본 불일치, 실제 제한 초과, 첫 오류 변경, 가림·clip·boundary 등 다른 분류, 외부 요청·쓰기, cleanup 실패가 있으면 미확정으로 남긴다. 좌표·밀도·한도를 조정해 통과시키거나 뒤의 paint를 잘라내지 않는다. 최종 제품 수정은 독립 선 테스트·공식 Opus 검토 대상이며 이 문서만으로 승인하지 않는다.

## 실행한 범위와 다음 경계 (2026-11-04)

새 하네스는 동결 PDF의 3쪽을 직접 읽는다. TRACE를 import하지 않은 원본 기본 start 렌더와 관측용 left 렌더를 전체 RGBA로 대조했다. 실제 텍스트 호출의 방향은 ltr이고 wrapper는 상태를 변경하지 않는다. 초기 상태 해시 차이는 이 정렬 전제 차이였으며, 제품이나 기대 필드를 수정하지 않고 별도 원본 대조로 검증했다. B8 두 pass도 원본 전체 RGBA와 같았다.

선정한 disturbed 글자 3개의 단독 생략 차이는49·33·26픽셀, verified 대조 글자는14픽셀이다. 첫 쌍의 원본 native 주소를 각각 고유하게 연결했으며 F49·D48·공동96픽셀, 단독 차이의 합집합96·교집합1픽셀을 관측했다. 공동 차이는 합집합과 같았다. 잘못된 operator·call ordinal·call hash·source hash·font index·kind를 거부했고, 생략 뒤 원본 전체 화면과 텍스트 호출·operator 순서가 원래대로 같았다. 정리 잔존0과 폐기 후 접근 거부를 확인했다. 이 숫자는 가상 원문 관측 결과이며 제품의 반환값을 기대값으로 삼지 않았다.

남은 조건은 실제 reader의 query/owner 및 최초 거부 주소 연결, 제품 source support 안팎의 독립 비교, 비텍스트 native 호출의 세부 감사다. 현재 body 표본은 bbox로 정했으며 owner 결속을 대체하지 않는다. private plan/marker single-fill proof는 미관측이다. 전용 support 열거 결과는 수집하지 않았고, 기존 visit 질의의 범위·비용 계약을 먼저 확인한 뒤 제한된 membership 비교가 가능한지 검토한다. 이 관측만으로 보안·가림 거부를 완화하지 않는다.

원문 용량 한도 반례와 source 소유권 설계의 별도 과제도 남아 있다. 기존 kordoc 대조·검수 성과는 유지하며, 정상 browser reader의 실제1건 성공·25건 확대로 기록하지 않는다. 원격 CI·push·병합·배포·운영 쓰기는 보류한다.

하네스 재현성은 `source-row-runtime-pins.json`의327파일·28개 전이 모듈을 실행 전후 대조했다. 실제 실행에 사용된 제품 모듈은18개이며 type-only 의존성도 보수적으로 고정했다. 설치된 외부 의존성 및 Node/Chromium 바이너리 바이트 전체를 인증한 것은 아니다. 픽셀 수치는 PASS 여부에서 추정한 것이 아니라 별도로 기록된 원본 omission 관측값이다.

공식 Opus5.5 최초·보완 검토는 모두 PASS_SCOPED·차단0이다. 검토자가 native를 실행한 것은 아니다. 총괄은 최종 서식 바이트에서도 native1/1을 재실행했다. baseline/repeat에서 실제 ltr/left를 확인한 텍스트 호출은 각각1,223회다. wrapper의 상태 쓰기0 표시는 코드 구조로 확인한 내용이며 별도의 mutation 계측값이 아니다. [공식 검토와 한계](P8_SOURCE_ROW_CONTRIBUTION_REVIEW_20261104.json)를 따른다.

## 후속 연결·membership 관측 (2026-11-04)

고정10쪽의 실제 reader 거부 분기에서 이미 계산된 숫자만 기록했다. 첫 주소는3쪽/operator289/glyph1/call1/text-fill/paint363, disturbedAt364였다. reader owner1·ambiguous=false·본문 칸[0.04,0.085,0.96,0.895]과 query2개를 관측했고 생략표본과 원본주소가 일치했다. 원문 bbox만으로 reader owner를 추정한 결과가 아니다. 단 별도 고정 실행 간 숫자 결속이며 제품의 새로운 권한 증거를 만들지 않는다. 전체parser는 여전히RED다.

새 하네스는 원본F/D/공동 생략에서 얻은 변경 mask만 전달한다. 동일product session의 기존visit로 각pixel 내부의 정규화 사각형을 support/clipped에 각각 질의했다. F49·D48·공동96픽셀은 해당 영역 안에 있었고, 공동 차이의 합집합 밖0·겹침1이었다. 실제192질의·957,812방문, 추가retained/peak0을 기록했다. 픽셀목록의 유한상한은 작업량 한도내 완료 보장이 아니며, 자원오류를 삼키거나 별도budget으로 바꾸지 않는다. Node18/18과membership native1/1을 확인했고, 공식Opus5.5 검토는 테스트 진단 범위 PASS_SCOPED·차단0이며, 검토한 최종 코드로 native1/1을 다시 통과했다.

남은 것은 비텍스트 native 세부 이력, private composition 계획/marker proof와 이 글자 거부의 관계, 안전한 제품 보완이다. 관측한 변경픽셀의 포함 여부는 전체support 완전성이나 다른 글자의 기여·가림까지 보증하지 않는다. 원문 구조 예약의 용량 문제도 별도다. glyph 객체의 동일모양 반복 발생이 비용에 영향을 줄 수 있다는 정적 가설은 있으나, 새 고밀도 가상문서를 만들거나 현실성·native 성공을 주장하지 않았다. 기존동결10쪽/한도/제품을 유지한다.

## 계획 선정·증명 발급 진단 (2026-11-04)

고정 공개3쪽의 F363/D364를 실제 private plan 단계에서 관측했다. 전체 plan은 eligible77·pair39였지만 해당 두 글자는 eligible 할당과 pair 생성 대상이 아니었다. 최종 composed flag는 둘 다0이다. markerGroups0이며 single-fill 관측·proof 발급도0이었다. 완료된 발급 단계와64개 상한 내 숫자 event8개를 확인했으므로 이 실행에서의 부재를 판정할 수 있다. 기존 public composedText는 F에2회 호출됐고 marker consumer는 호출되지 않았다. 새 Map 조회·query·판정을 넣지 않았다.

총괄의 관련 순수검사26/26과 샌드박스 밖 로컬 Chromium1/1(약28.5초)이 통과했다. 원본/두pass 전체RGBA와 이전 동결 실행의 stats·pair·membership·표본·cleanup을 대조해 동일함을 확인했다. 소스에서 해당 쌍은 서로 다른 text operator289/292이며 일반 plan의 같은 operator 조건에 맞지 않는다. planner 내부의 정확한 short-circuit 분기를 추가로 관측한 것은 아니다. 검사 자체를 완화하거나 일반 텍스트에 marker proof를 바로 적용하지 않았다.

별도 원문 구조 예약 문제는 [최소 owned-source 초안](P8_OWNED_SOURCE_MINIMAL_DESIGN.md)을 공식 Opus에 설계·선테스트 검토 요청했다. 이 진단과 별도 범위이며 아직 제품 구현·정상 추출 성공을 뜻하지 않는다. [관측 기록](P8_SOURCE_ROW_PLAN_OBSERVATION_20261104.json)을 기준으로 후속 제품 보완의 범위를 정한다. 원격CI·push·병합·배포·운영변경 보류는 유지한다.

## 구조 예약 후속 선검토 (2026-11-04)

공식 Opus5.5의 첫 요청은480초 무응답으로 판정이 없었고, 범위를 줄인 재시도는129.7초에 CHANGES_REQUIRED를 반환했다. pure 비용 RED → 기존3쪽 native 정합성 순서는 조건부 승인했으며 새 고밀도 PDF를 착수 gate로 요구하지 않는다. 정상 전체문서 capacity 주장은 계속 보류한다. 후보 구현에는 closed identity 연결, descriptor template 계상, session 이전/폐기의 멱등성, metadata 예약 순서 보완이 필요하다. B1의 raw frozen accounting 지적은 기존 B8의 실제 closed brand 삽입을 제공하지 않은 발췌 한계와 구분해 재확인한다.

총괄은 현재 raw same/owned/snapshot/reserveSource/step을 그대로 추출한 가상graph에서 control1 PASS·의도적RED1을 확인했다. 7680개의 서로 다른9-key 가상글자를8회 비교하려는 고정 조건이며7회차64바이트 예약이 실패했다. 원래64MiB·8M 한도와0부터 시작한 누계를 유지했다. 이는 실제 PDF/query 횟수 증거가 아니라 [순수 비용 반례](P8_OWNED_SOURCE_COST_RED_20261104.json)다. [공식 검토](P8_OWNED_SOURCE_MINIMAL_REVIEW_20261104.json)의 차단 항목을 해소하기 전에는 후보 구현하지 않는다.

## 다음 구현 착수 조건 · 설계 재확인 반환 (2026-11-04)

공식 Opus 5.5의 65.8초 재확인에서 B1–B4는 설계 수준에서 해소됐다. 원래 B8의 `closedComparison`과 같은 private WeakSet을 유지하고 일반 accounting으로 최적화를 넓히지 않는다. descriptor template의 64바이트 예약, 단일 page handle의 멱등 폐기, working 선청구 → 최종 retained M 발급 순서를 고정했다. [재확인 원문과 총괄 판단](P8_OWNED_SOURCE_DESIGN_RECHECK_20261104.json)을 따른다. 검토자가 인용한 glyph-only 비용 9,891,840바이트와 root를 포함한 실제 full-pass 비용 9,892,176바이트를 구분했다.

선 테스트와 진단의 로컬 커밋은 `eda5c61`이다. 다음은 P2–P7의 producer admission·closed 권한·generic 불변·예산·첫 오류·두 pass와 폐기 수명을 검증할 선 테스트를 고정하고, B8 prepared 출력 위에만 가역 layer인 기본 off 후보를 구현하는 일이다. 새 Vite pre plugin을 순서가 불명확하게 연결하지 않는다. 공개 3쪽 native off/on/off와 공식 최종 검토 뒤에만 이미 승인된 실제 1건을 재비교한다.

이번에는 실제 PDF를 새로 읽지 않았고, 정상 1건·25건·P8 완료로 보고하지 않는다. 원격 CI·push·병합·배포·운영 변경 보류는 유지한다.
