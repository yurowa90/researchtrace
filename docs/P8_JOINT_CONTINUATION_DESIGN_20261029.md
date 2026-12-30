# P8 복합 과목 루트의 본문 이어짐 · 선설계

동결 기준은 b9f8408의 복합 후보와 기존 두 링크 API다. 기존 frame 전체95호출/95고유입력의 결과·오류는 97bae91에 캡처·검증했다. v1 기본 링크의 전체66고유입력도 기존대로 유지한다. 새 기능이 단일 과목 상태나 기본 미귀속 coverage를 고치는 방식은 사용하지 않는다.

## 목표와 완료 기준

현재 조건부 복합 과목 후보에서 출발하는 다음 셀·다음 쪽의 원시 본문을 명시적 위치 요청으로 연결한다. 연결은 여전히 unverified이며 실제 과목 정답·사람 승인·운영 저장으로 승격하지 않는다. 성공 기준은 독립 선 테스트·공식 Opus 선설계, 선 테스트 실행과 커밋, 구현 뒤 거부/성공·기존 전체 결과 동등성, 실제25건 원시 구간 대조와 공식 범위 검토다. UI/저장 연결은 후속으로 남긴다. 원격CI·push·병합·배포·운영자료변경은 보류한다.

## API와 내부 모드

새 export `analyzeLocalJointNarrativeFrameLinks(dataJson,narrativeContextJson,jointContextJson,linkContextJson)`를 추가한다. 외부 joint envelope는 받지 않는다. 기존 링크 파일의 공통 private 엔진에 내부 고정 모드만 추가하고 기존 두 public export의 인자·키·kind·version·digest·오류·출력은 그대로 둔다. 새 모드 선택은 세번째 문자열이 undefined인지로 추정하지 않는다. 새 export는 고정된 joint-frame 모드로 진입하고 문자열 부재는 실제 analyzer가 거부한다.

새 linkContext는 기존 frame 문맥에 필수 `jointDigest`만 추가한다. 정확키 parentDataDigest/narrativeContextDigest/jointDigest/links와 선택 pageFrameHints다. 기존 두 API는 이 새 키를 계속 거부한다. 같은 IR과 narrativeContext로 기본 세특과 joint API를 재계산하고, 실제 jointDigest·base/context/version이 맞는지 확인한다. 전달받은 지문을 계산된 값으로 자동 고치지 않는다.

## 판정 흐름

1. 기존 linkContext 구조·decoded 중복키·UTF8 64KiB·128link/256frame/32chain 한도를 그대로 검사한다. 새 digest는 lowercase64hex다.
2. 같은 원문 문자열로 base와 joint를 재계산한다. 새 모드의 jointContext 구조 오류는 전파한다. 이후 link-parent/context 지문 불일치 → base stale → jointDigest 불일치 → joint 전역결함 → 빈 요청 순서로 거부한다. 기존 모드의 오류 순서는 바꾸지 않는다.
3. joint 결과의 기본 지문·문맥·기본버전·명부버전이 base와 다르면 전체 거부한다. joint.issues에서 narrativeIndex null인 전역 오류가 있으면 전체 링크를 거부한다. 개별 후보 오류가 있어도 다른 정상 복합 루트나 단일 루트는 유지할 수 있다.
4. endpoint 위치로 요청된 base segment만 노드로 만든다. 단일 루트는 기존 규칙 그대로다. 복합 루트는 내부 joint.joints의 정확한 segment/input과 같은 narrativeIndex인 경우만 허용한다. 본문이나 scalar subject.state를 변경하지 않는다.
5. 복합 anchor가 있는 노드는 후속 follower가 될 수 없다. 새 제목을 이전 chain에 흡수하지 않는다. prefix/무힌트 조각은 기존의 정확한 follower 규칙을 유지한다. 서로 다른 학년·7번 구역·지원불가 범위와 본문표 장벽도 유지한다.
6. frame 건너뜀은 기존 pageFrameHints로만 허용한다. joint의 명부 제외 선언을 링크 간격 통과권으로 쓰지 않는다. 기존 bbox·원시 모양·출발쪽 하단·사용/미사용·중복 규칙은 유지한다.
7. 모든 edge와 chain·틀 검사를 통과한 뒤 게시한다. 한 요청의 한 edge라도 거부되면 chains/skippedInputs 전체를 비운다. 원시 본문은 base segment들을 순서대로 한 번씩 보관하며 삽입·정규화·과목별 본문 복제를 하지 않는다.

## 새 결과 계약

kind는 trace.local-joint-narrative-frame-links-unverified, version은 TRACE-local-joint-narrative-frame-links-1이다. 기존 frame envelope 필드와 실제 jointMappingVersion/jointDigest/jointContextDigest를 추가한다. identity unknown/sourceVerification unverified다. coverage.scope는 requested-joint-aware-narrative-links-only다.

각 chain에는 기존 root/members/association/segments와 rootAttribution을 둔다. 단일은 `{kind:"single",narrativeIndex}`, 복합은 `{kind:"joint",narrativeIndex,jointIndex}`다. jointIndex는 같은 jointDigest 결과의 joints 배열 인덱스다. 과목명이나 본문을 rootAttribution에 복제하지 않는다. 소비자는 일치하는 joint 결과로만 표시한다.

새 linkContextDigest는 trace.narrative.joint.frame.links.context.v1\n과 canonical `{mappingVersion,baseMappingVersion,baseCatalogueVersion,jointMappingVersion,jointDigest,context}`의SHA256이다. context의 pageFrameHints 생략/[] 기본값은 기존 frame처럼 같다. jointDigest는 실제 재계산값이며 요청 불일치는 허용하지 않는다. 기존 digest 도메인과 결과에는 새 키를 넣지 않는다.

## 선 테스트와 한계

복합/단일 혼합 chain, 여러 정상루트, joint 아닌 ambiguous anchor 거부, stale joint 문맥·digest와 전역 제외 오류, 개별 후보 오류의 독립성, 실제 raw UTF16/NFD/CRLF·몸체1회, 복합루트의 follower 금지, catalogue 제외와 frame 통과권 분리, 내용표/학년/구역 장벽, chain/links/frames 상한·원자거부, 기존 두 API 신규키 거부와 전체 출력 동등성을 검사한다.

기존 frame 프로파일의 의미는 미검증 호출자 위치 선언이다. 추가 metadata 내용·문단/이미지 명부·원본 좌표와 실제 제목 의미·전체 사람 검수까지 자동 검증했다고 주장하지 않는다. 원문/학생자료는 총괄 로컬에서만 대조한다.

초기 선설계 시점에는 구현과 실제 후속 연결 결과가 없었다. 아래 최신 검증 상태와 별도 기록을 따른다.


## 공식 선설계 H1–H5에 대한 총괄 결정

H1: private mode를 base/frame/joint-frame 고정 리터럴로 한다. 기존 전체66/95 출력의 JSON.stringify 값도 비교하여 필드 추가·키 순서 변화까지 차단한다.

H2: 구조/한도 → base throw → joint throw → LINK_BINDING_MISMATCH → LINK_BASE_STALE → LINK_JOINT_BASE_MISMATCH → LINK_JOINT_DIGEST_MISMATCH → LINK_JOINT_INVALID → 빈 요청 순서다. joint와 base 버전/지문 불일치는 내부 결정론상 방어 분기이며 공개 의존성 주입으로 재현하지 않는다. chain33은 기존처럼 throw다.

H3: base의 JOINT_SUBJECT_DEFERRED anchor와 대응하는 서술 segment는 합류 성공 여부와 관계없이 follower가 될 수 없다. prefix 조각은 별도 서술이므로 기존 규칙을 유지한다. 기존 base의 caller-offset-anchor 모양은 선 테스트 전제로 확인한다.

H4: Opus는 명부 제외와 framehint의 겹침을 전부 금지하자고 제안했으나 이 부분은 채택하지 않는다. 동일한 하단표는 명부 계산에서는 비명부 선언이 필요하고, 다음 쪽 연결에서는 별도의 모양·bbox·구역·사용성 검사를 통과해야 한다. 두 역할은 서로를 대신하지 않으며 둘 다 독립적으로 통과할 때만 같은 ID를 사용할 수 있다. 겹침 금지는 정상 하단표가 있는 복합 루트 다음 쪽 연결을 차단하므로 목적과 맞지 않는다. 명부 제외만 선언하면 링크 간격은 거부, framehint만 선언하면 복합 후보의 명부 범위가 미완성이라 루트 자격 없음, 둘 다 독립 검사에 통과하면 수용하는 가상 반례를 선 테스트로 고정하고 공식 최종 검토에서 대조한다.

H5: 새 digest 재료는 위 명세대로 실제 joint version/digest와 요청 context를 모두 포함한다. 거부 시에도 envelope는 실제 jointMappingVersion/jointDigest/jointContextDigest를 표시한다. 개별 오류까지 들어간 jointDigest와 요청 값이 정확히 같아야 한다. joint 전역 오류는 단일루트 요청도 배치 거부하며, 단일만 필요한 호출자는 기존frameAPI를 사용할 수 있다. rootAttribution은 새모드 chain의 association 뒤에만 둔다.

선설계 응답은 H1–H5 조건부 GO_FOR_PRETESTS였다. H4의 총괄 이견을 보존하며 이를 공식 검토 통과로 기록하지 않는다. 구현/최종 검토 전 기본모드·원본 자료·운영 상태는 바꾸지 않는다.


## 구현 후 최신 상태

고정3모드와 새4문자열 API를 구현했다. 기존 v1/frame의 전체66/95 결과와 직렬화 순서를 보존했다. 초기 새29개 중2실패는 insertGap의 순차 ID 이동이 새 endpoint 선언을 지우던 가상 전제 오류였고 총괄이 같은 현상을 재현해2e398f1로 테스트만 고쳤다. 기대한 학년·내용 장벽 코드는 바꾸지 않았다. 수정 뒤 새29+기존161=190개가 통과했고 Opus 비차단 권고5개를 추가한 최신 새34개도 통과했다.

공식 Opus 최종은 PASS_STATIC_SCOPE다. H4의 두 선언 독립 검사를 확인하고 전면 겹침 금지를 철회했다. 실제25건의105개 요청은25문서에서 구조 수용됐고95chain/200segment의 원시slice 불일치0이다. 전체561서술은 단일377·복합54·후속105·원문상 기록없음25로 중복/미분류0인 별도 집계다. 기본 미귀속184나 sourceVerification을 바꾸지 않는다.

원본 텍스트 대조에서는200segment가 해당 쪽에 존재했고 포함하는 전체셀 문맥도200/200 유일했다. 짧은 조각1개의 쪽 내 단독 중복은 전체셀과 정규화 위치로 구분했다.416틀의1151개 비어 있지 않은 값도 원본 하단80pt에 존재했다. 이 검사는 실제 렌더 잉크/좌표/과목 정답이나 사람 승인과 다르다.

원문상25개 기록없음 표기는 모두2학년의 전체셀과 정확히 같고 원본 해당쪽에서 각1회 존재했다. 학생이 실제로 활동하지 않았다는 뜻으로 해석하거나 점수0/빈 기록으로 대체하지 않는다. 수동 확인은1/269쪽을 유지한다. 새 모드의 UI/원자 저장 연결과 전체 사람 검수·원격CI·병합·배포·운영자료변경은 미완료다.
