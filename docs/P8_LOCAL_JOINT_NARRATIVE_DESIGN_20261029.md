# P8 복합 과목 세특 후보 · 별도 오버레이 선설계

동결한 기본 구현의 기준 커밋은 5cb0dc9다. 기존 단일 과목·본문 분할·이어짐 v1·페이지 틀 링크의 결과는 동결한다. 이 단계는 실제 원문 자동 승인이나 두 과목에 본문을 복제하는 기능이 아니다.

## 목표와 완료 기준

별도 순수 함수 `analyzeLocalJointNarratives(dataJson,narrativeContextJson)`가 같은 현재 IR과 기존 위치 힌트로 기본 세특과 성적 명부를 내부에서 다시 계산한다. 신뢰한 외부 envelope를 받지 않는다. 단일 과목이 아닌 유일한 두 과목 제목만 미검증 후보로 제시하고, 각 과목의 원시 제목 구간과 명부 근거를 보존한다. 본문은 한 번만 남긴다. 실제25건에 적용하더라도 원문 같은 쪽에서 제목·명부·본문 위치의 텍스트 대조와 사람의 시각 승인은 구분한다.

완료 증거는 독립 선 테스트 → 구현 전 실행/커밋 → 구현과 거부 사례 검사 → 공식 Opus 범위 검토 → 기존 결과 동등성 → 승인된 비공개 로컬25건 재대조다. 원격CI·push·병합·배포·운영자료변경은 보류한다.

## 판정 흐름

1. 기존 기본 API로 입력·문맥 한도, 구역, 학년, 위치 힌트, 지문과 원시 분할을 검사한다.
2. 내부에서 재계산한 세특 중 정확한 anchor와 값이 있는 본문, `JOINT_SUBJECT_DEFERRED` 위치만 후보로 삼는다. stale/거부 힌트·표제 없는 조각·개인별·빈 본문은 승격하지 않는다.
3. 같은 7번 구역 인스턴스와 학년의 명부를 재계산한다. 완전한 제목이 명부의 단일 과목명과 일치하면 가운데점이 있어도 분리하지 않는다. 해당 단일 과목의 학기/필드가 미해결인 경우에도 분리로 우회하지 않는다.
4. 원시 제목의 각 U+00B7 위치에서 정확히 두 부분으로 나누는 가능성을 검사한다. 양끝 ASCII 공백·탭만 제거하고 NFC로 비교한다. 내부 공백/유사문자/다른 구분자를 임의 정규화하지 않는다. 두 이름은 달라야 한다.
5. 각 부분에 같은 구역·학년의 정확한 명부 근거가 있고 요청된 학기가 명시됐다면 두 부분 모두 그 학기의 증거가 있어야 한다. 같은 이름의 미해결 필드를 필터로 버리지 않는다. 서로 다른 교과군/표 유형, 지원 불가 원자료, 둘 이상의 해석은 보류한다.
6. 유일한 해석만 `subjects[]`로 연결한다. 각 부분의 원시 UTF16 구간과 명부 셀 근거, 기본 grade/semester와 한 번의 원시 본문을 보존한다. 학기 미표기는 그대로 missing이다.
7. 기본 결과·ledger·coverage와 원본IR을 바꾸지 않고 별도 kind/version/digest로 반환한다. 신원 unknown/출처 unverified, SourceRef·운영 저장 객체 없음. 다른 셀 이어짐과 화면/저장 연결은 별도 후속 계약이다.

## 자원과 검증 경계

기본 전체IR4MiB, 문맥64KiB, 노드/깊이/셀/힌트 한도를 그대로 따른다. 유효한 원시 anchor와 제한된 명부에 대해서만 선형 분리 위치를 검사한다. 원시 오류 내용은 오류 코드에 반사하지 않는다. 합성 테스트의 성공은 원본PDF의 픽셀·과목 정답이나 사람 검수 완료의 증거가 아니다.

## 초기 선설계 시점의 상태

설계와 독립 선 테스트 제안 진행 중. 제품 API는 미구현이다. 기존 미추적 파일과 실제 자료는 변경하지 않았다.

## 독립 설계 대조와 최종 선 테스트 계약

Astra 공개 선테스트25개와 Opus 초기·후속 검토를 대조했다. Opus 후속은 아래X1–X6을 명시하면 GO_FOR_PRETESTS다. 전역1개 제한은 채택하지 않고 모든JOINT후보를 원본순으로 독립처리한다. Astra 학기필수 제안도 채택하지 않는다. 미표기는 missing을 유지하며 학기값을 만들지 않는다. 같은 교과군/표유형 조건은 유지한다.

API는 필수3인자 analyzeLocalJointNarratives(dataJson,narrativeContextJson,jointContextJson)다. 세번째문맥은 정확3키 parentDataDigest/narrativeContextDigest/excludedCatalogueTables다. 제외항목은 정확2키 blockId/reason이며 reason은 caller-non-catalogue-unverified다. 최대2000, 원본blockindex 엄격오름차순, UTF8 64KiB와 기존노드/깊이/문자열/decoded중복키검사를 parse전에 적용한다. 구조형식은throw, 지문/제외 의미오류는배치거부다. bounded검사 뒤 중복키검사를 해 자원청구전 할당을 방지한다.

기본API를 같은문자열로 먼저실행해 기존throw를 그대로전달한다. 세번째문맥의구조/지문 확인 뒤 동일 canonical(courseContext)로 semantic을재실행한다. base/catalogue versions를결박한다. 모든JOINT issue를 narrative순으로각각검사하되 전역결함은모두거부한다. 각후보는기존anchor/hint와정확일치·subject/caller-offset-anchor·bodyvalue·segment1개·start=anchor.end 조건이다. 다른블록의미검수조각은승인하지않지만 정상후보까지없애지않는다.

X1: 같은후보scope의모든표를 supported semantic명부표/정확한서사profile/명시제외 중하나로설명한다. 나머지는해당후보 JOINT_CATALOGUE_UNACCOUNTED. 제외는실제같은scope table·semantic gradeTables 아님·course/blockKinds 미선택·서사profile 아님·그표 semanticissue가 SECTION_UNSUPPORTED뿐일때만가능하다. 중복/역순/없음/비표/다른scope/미사용제외는 JOINT_EXCLUSION_INVALID 배치거부다.

X2: 제외셀의 NFC+전체공백접기값이 같은scope 등록명·후보전체제목·분해part명과같으면 EXCLUSION_NAME_COLLISION 배치거부다. 공백접기는거부에만쓰고긍정매칭에는쓰지않는다. 전체셀예산20000과Map조회로제한한다.

X3: semantic명부표의base strictscope가section0/grade null이면 CATALOGUE_SCOPE_DIVERGENT, CONTEXT_TABLE_UNMATCHED면 CATALOGUE_CONTEXT_INCONSISTENT로모두거부한다. semantic이조용히놓친표를자동footer로지우지않는다.

X4: 전체이름등록은학기/bound필터전에우선한다(JOINT_FULL_NAME_REGISTERED). 분해수도모든subject.value 등록명에서먼저계산하고, 유일분해의두부분에대해grade/marker/subject/group/명시학기근거와지원가능성을검사한다. 미해결동명행은버리지않는다. 원시이름256 UTF16,각NFCpart120,raw U+00B7만사용한다. NFD원시오프셋·본문slice를보존하고U+0387에서분리점을만들지않는다. Map은scope당한번이다.

X5: 두지문이base재계산값과일치해야하며불일치는 JOINT_BINDING_MISMATCH다. 제외 used는요청JOINT후보의scope에속하는지로만정의하며성공여부와무관하다. 반영결과가좋다고제외를유효화하지않는다.

X6: 출력에excludedCatalogueInputs와 assumptions:[caller-declared-non-catalogue-unverified](제외없으면[])를남긴다. 각joint의relianceOnExclusions는같은scope 제외ID 원본순이다. 이는호출자범위선언에조건부인미검증제안이며 실제원본명부완전성/사람승인이아니다.

결과는kind trace.local-joint-narratives-unverified, version TRACE-local-joint-narratives-1, baseMappingVersion/catalogueVersion/identity unknown/sourceVerification unverified, base parent/context지문과catalogue parent/context지문, jointContextDigest/jointDigest, joints/issues/coverage/excludedCatalogueInputs/assumptions다. 각joint는narrativeIndex/anchor/association/grade/semester/segment/subjects/relianceOnExclusions다. subject는 title:{text,input}, subject:{state,value,inputs}, subjectGroup/tableKind다. titleRef뒤명부subject refs 원본순, 명시학기ref는anchor뒤두부분semester refs다. 본문segment는한번만있고subjects에복제하지않는다. coverage는selected-joint-candidates-only와candidates/joined/deferred/state다.

jointContextDigest는 trace.narrative.joint.context.v1\n+canonical(세번째문맥)의SHA256이다. jointDigest는trace.narrative.joint.v1\n+canonical(envelope에서kind/identity/sourceVerification/jointDigest 제외)의SHA256이다. 에러는code/narrativeIndex만,원문반사없음. 기존base/links/goldens불변이다.

최초선테스트는전제1PASS/API부재24FAIL이었다. API부재는behavioral RED가아니다. 후속X거부사례를추가하고재실행/선커밋후구현한다. 선 테스트 계약 시점에는 제품·최종검토·실제54후보적용·화면연결이 미완료였다. 최신 결과는 아래 보완 기록과 별도 검증 기록을 따른다.


## 공식 최종 검토 최초 지적과 보완

최초 최종 범위 검토는 CHALLENGE였다. C1은 명부 자체의 공백 변형 전체이름/구성 이름을 누락 근거에서 빼는 문제, C2는 과목명이 미확정인 candidate행을 버리는 문제다. C3은 같은 큰 제목을 후보마다 반복 정규화하는 비용, C4는 초기 문서 상태의 시점 혼동이다.

공개 반례5개를6da8b09로 먼저 커밋했다. 네 가지 잘못된 수락은 각각 joined1/expected0, 반복 정규화는 같은 표의 anchor1개16회/2개18회로 실제 실패했다. 수정은 같은scope의 전체 등록명과 가능한 두부분 분해의 부정 증거에서 전체공백접기 변형도 보수적으로 남기고, 미확정 과목명이 있으면 해당scope 후보를 보류하는 것이다. 긍정 매칭은 여전히 NFC exact다. profile과 미분류/미지원 여부는 블록·scope당 한 번 계산한다. 기본 모듈이나 운영 분류는 바꾸지 않는다.

현재 제품 API는 존재한다. 34개 최초 검사와25건/54후보 대조는 최초 구현 시점 결과이며 추가 보완 뒤 다시 검증한다. 공식 재검토·최종 로컬 검사와 최신 실제 대조가 완료되기 전 최종 통과를 주장하지 않는다. UI/저장/복합 후속 셀 연결·사람의 전체 원문 검수·원격CI·병합·배포는 미완료다.


## 보완 후 최신 검증 상태

합성39/39·전체 서버4163/4163·타입·전체lint·학교 빌드/산출물 PASS다. 실제25건의 복합 후보54개·구성 이름108개·명부refs108개·본문54개를 다시 대조해 값/slice/기본 결과 변화0을 확인했다. 이는 명시적 호출자 제외 선언에 조건부인 미검증 후보이며 원본 전체 명부의 정답·사람 승인과 구분한다.

공식 Opus 후속1은 C1/C2/C3 코드 PASS, C4 문서시점 조건만 CHALLENGE로 반환했고 해당 문장을 과거 선 테스트 계약 시점으로 고치면 PASS_STATIC_SCOPE라고 명시했다. 총괄은 해당 문장과 동결 기준 표기를 수정하고 코드가 제공한 검토 snapshot과 동일함을 확인했다. 추가 모델 재검토나 전체 P8 완료 판정이 아니다. UI/저장과 복합 루트 후속 연결, 전체 사람 검수, 원격CI·병합·배포·운영 변경은 여전히 미실행이다.
