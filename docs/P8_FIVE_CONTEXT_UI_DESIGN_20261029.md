# P8 다섯 분석 문맥의 로컬 검수·저장 연결 · 선설계

동결 기준은9a21360이다. 기존3종/4종 로컬 저장 모듈과 원시 후보·성적·출결·세특·복합/링크 API는 변경하지 않는다. 새 모듈과 기존 LocalCandidateReview 연결만 추가한다. 운영 DB/API·권한·영구 저장과는 별개다.

## 목표와 완료 기준

현재 편집한 후보의 성적·출결·세특·복합 과목·이어짐 결과를 동일 입력에서 계산하고, 후보와 다섯 문맥을 하나의 로컬 revision으로 저장·재조회한다. 원문상 기록없음 표기는 위치 기반 미검증 상태로 보존하며 원문 전체나 학생의 실제 활동 부재로 확대하지 않는다.

독립 선 테스트와 공식 Opus 설계 → 구현 전 실행·커밋 → 새 모듈/화면 구현 → 공개 거부/성공·기존 동작·원자성 검증 → 샌드박스 밖 실제 TRACE 합성 브라우저 → 실제25건 메모리 왕복/원문 구간 대조 → 공식 정적 범위 검토가 이 단계 기준이다. 수동 원문 검수·교육과정 승인·원격CI·push·병합·배포·운영자료변경은 계속 보류/미완료다.

## 공개 API와 다섯 문맥

새 `local-joint-analysis-store.ts`만 다음을 export한다.

- `LocalJointAnalysisContexts`: 정확5개 own enumerable data property grade/attendance/narrative/narrativeJoint/narrativeLinks. 각값은 string|null, 문자열 UTF8 64KiB 이하. Object.prototype 또는 null-prototype만 받는다. accessor/symbol/추가키/빠진키는 거부하고 getter를 실행하지 않는다.
- `analyzeLocalJointDraft(candidate,scope,contexts)`: 현재 편집본을 분석하는 비동기 함수.
- `createLocalJointAnalysisDraftStore()`: read/save/dispose의 창 수명 메모리 저장소. read/save 결과는 기존처럼 revision/candidate/contexts이며 contexts만5키다.

narrativeJoint 또는 narrativeLinks가 nonnull이면 narrative가 필요하다. null과 빈 문자열을 같게 보지 않는다. joint가null이면 기존 frame API로 links를 처리하고, joint가nonnull이면 joint API와 joint-frame API를 사용한다. 문맥 내용에서 jointDigest 키를 추측해 모드를 바꾸지 않는다. 모든 요청 문자열·지문·제외 선언은 그대로 보존하고 자동 결박/수정하지 않는다. 기존4키 저장소는 그대로 사용할 수 있으며 새5키 저장소가4키 레코드를 자동 변환하는 기능은 없다.

## 분석과 원자 저장 흐름

1. scope와 다섯 문맥을 첫 await 전에 복사·검사한다. candidate는 기존 minted/check 경로로 스냅샷 검증한다.
2. `materializeLocalAnalysisInput`으로 현재 편집한 blocks를 한 번 투영한다. immutable inputJson의 이전 본문을 분석하지 않는다.
3. grade/attendance/narrative를 해당 문맥이 nonnull일 때 계산한다. narrativeJoint가nonnull이면 같은 투영 입력과 narrative 문자열로 joint를 계산한다. links는 joint null 여부에 따라 기존 frame 또는 joint-frame API에 원문자열을 전달한다.
4. 분석 함수는5개 결과와 sourceRecordMarkers를 반환한다. 모든 파서가 성공하기 전 부분 결과를 게시하지 않는다. 의미 issues/stale 거부 결과는 검수 초안으로 남길 수 있지만 구조/문법/한도 throw는 실패다.
5. save는 기존 raw draft store를 private staging으로 만들고 후보를 먼저 격리한다. shared 분석 함수의 검사까지 마친 뒤 폐기 상태와 expectedRevision을 다시 확인한다. CAS와 완전한 candidate/context pair 게시 사이에 await가 없다. 실패하면 stage만 폐기해 이전 pair/revision을 보존한다.
6. read는 minted candidate와 context 복사본을 반환한다. 반환값·호출자가 나중에 변해도 내부 초안은 변하지 않는다. 다른viewer/student는 별도 키이며 dispose는 기록을 지우고 pending save도 게시하지 못한다.

## 원문상 기록없음 표기

sourceRecordMarkers는 narrative가null이면[]다. 기존 narrative 결과 중 정확히 하나의 segment가 있고, 현재 투영한 원시 셀 전체가 정확히 `해당 사항 없음`이며 start0/end=원시길이일 때만 위치 메타데이터를 만든다. trim/NFC/공백접기/부분문자열로 이 표기를 만들어내지 않는다. 원문 몸체나 과목별 본문을 복제하지 않는다.

각 항목은 정확키 narrativeIndex/input/state/verification이며 state는 source-states-no-record, verification은unverified다. base의 scalar/subject/coverage/미귀속과 직접 확인 표시는 바꾸지 않는다. base의 HINTS_STALE이 있거나 해당 블록의 hint가 HINT_REJECTED이면 표시를 보류한다. 위치 선택이 없는 raw 블록·지원불가/제외 블록·실제 내용 속 인용·제목 뒤의 같은 문구는 표기 대상이 아니다. 학생의 활동 유무·평가점수·결측0을 주장하지 않는다.

## 기존 화면과의 연결

LocalCandidateReview는 새5종 저장소와 shared 분석 함수를 사용한다. 기존4개 입력과 동작을 유지하고 raw 기술 키 narrativeJoint JSON 입력만 추가한다. 새 자연어 카피는 쓰지 않는다. jointnull 경로는 기존 frame 결과와 같아야 한다. 본문 입력·문맥 변경 즉시 결과를 분리하고, 같은 후보 편집 후에도 요청 문자열을 보존해 stale 거부를 보여준다. 파일 교체는5문맥을 초기화하며 학생/viewer 전환·unmount는 private store를 폐기한다.

분석·저장·재조회는 generation/alive/running/busy/dirty 경계를 유지한다. 잘못된5번째 문맥 저장은 이전 초안을 덮어쓰지 않고 입력을 보존한다. 재조회는 저장된5문맥과 후보를 다시 분석해 동일 raw 결과를 복원한다. 기존 운영 review POST·Store는 변경하지 않는다. 브라우저 실제 실행은 총괄만 샌드박스 밖 로컬에서 수행한다.

이 절은 구현 전 선설계 시점의 기록이다. 후속 구현과 직접 실행 결과는 P8_FIVE_CONTEXT_UI_VALIDATION_20261029.json을 따른다.


## 공식 선설계 B1–B4 결정

B1: 기존 `local-narrative-links.ts`의 export는 `analyzeLocalJointNarrativeFrameLinks(dataJson,narrativeContextJson,jointContextJson,linkContextJson)`다.9a21360에서 구현·검증한 실제 이름/순서다. joint의 의미상 JOINT_BINDING_MISMATCH는 결과의issues이며, joint-frame은 LINK_JOINT_INVALID 등의issues로 반환한다. 문법/한도 throw와 혼동하지 않고 stale 초안 저장을 허용한다.

B2: marker 대상은 기존 base가 생성한 subject와individual의 table body셀뿐이다. 정상해결된 제목 뒤 본문은 start>0이므로 대상이 아니고, subject의 unresolved 무힌트전체셀 또는individual 전체셀은 가능하다. paragraph텍스트는 제외한다. base.ledger의 excluded/unsupported 블록에는 표시하지 않는다. 실제코드의 HINTS_STALE는전역issue, HINT_REJECTED는hintIndex로원래 narrativeContext.anchorHints의blockId에대응한다. 같은정확위치(blockId,row,col,start,end)가반복되면첫 narrativeIndex만남기고, 서로다른위치는같은8글자라도각각보존한다. base의원시partition불변조건상중복은방어분기다.

B3: 새모듈의 private scopeSnapshot/contextSnapshot과 analyzeCaptured를 각각하나만둔다. 공개helper는첫await전스냅샷후analyzeCaptured를호출하고, save도같은스냅샷을첫staging.save전만든뒤minted stage후보로같은분석함수를호출한다. 복사본검사경로를둘로나누지않는다. 기존4종모듈과guard사본은건드리지않는다.

B4: 파서/후보/crypto가throw한오류를감싸거나접두어로재분류하지않는다. try/finally는stage정리만하고예외를그대로전달한다. 재조회v1복구여부로롤백을검사한다. Proxy trap실행차단까지주장하지않으며각고정키의data descriptor value만한번읽는다. UI빈문자열은기존value||null동작을유지하고라이브러리는빈문자열을그대로파서에보낸다.

공식의견은위결정전CHALLENGE,결정후GO_FOR_PRETESTS 조건부였다. B1/B2에서제공하지않은기존링크/base코드의모양은공개전제테스트와기존검증을대조해확정하며새동작을추정하지않는다. UI테스트는실제프로젝트Playwright로총괄이외부로컬에서실행한다(jsdom대체안은쓰지않는다).


## 구현 전 실행 기록

2026-10-29 Node24.19.0에서 공개 가상 서버 선 테스트48개 중 전제3개 PASS, 새 API 부재45개 실패를 확인했다(API 부재는 동작 회귀 RED가 아니다). 샌드박스 밖 로컬 Playwright의 새 joint UI 테스트1개는 narrativeJoint 필드 count0/expected1에서 실패했다. 기존3/4종 모듈 동결 전제도 통과했다. Astra 독립25개와 총괄23개 테스트, Sol UI 선 테스트1개를 구현 전에 커밋한다.


## 선 테스트 전제 보완

최초 통합 브라우저는 기존3경로 PASS/새1경로 FAIL이었다. 수정 적용 시 기존 BlockEditor가 머리글 항목으로 remount되므로, 새 테스트가 본문 대신 머리글 값을 비교한 것이 원인이었다. 본문을 명시적으로 재선택하고 저장 직전의 수정 값 전제를 확인한 뒤 같은 실패 저장·입력 보존 기대값을 유지했다. 제품 동작은 바꾸지 않았다. 파일 교체의 다섯 문맥 초기화와 합성 화면 캡처도 추가해 최종4/4 PASS다. 서버 테스트의 미사용 import1개 제거 뒤 전체lint PASS, 전체서버4340/4340을 재확인했다.


## 최종 정적 검토와 비차단 의견 처리

공식 Claude Code2.1.312 /claude-opus-5-5/high의 최종 판정은 PASS_STATIC_SCOPE, 차단0이다. 제공한 공개 소스의 새 모듈·UI 범위이며 기존 분석기 내부정확성·런타임·실제원문·CI·배포까지 승인한 판정은 아니다. 총괄은 검토 snapshot과 제품2파일 SHA256 불변을 확인했다.

기존 파일 교체 정책은 유지한다. 새 파일 선택 직후5문맥을 초기화하므로 교체가 거부되어도 이전 후보와 빈 문맥이 남을 수 있다. 이전 저장 revision과 메모리 레코드는 유지하며 재조회로 저장된 pair를 복원할 수 있고, 새 후보 저장은 그 revision 다음으로 진행한다. 무관한 재설계를 하지 않는다. 원래 UI의 빈 입력→null 정책도 유지한다.

검토자의 비차단 제안에 따라 다른 블록 수의 합성 파일로 교체 완료와 모든문맥초기화를 직접 검증한다. scope전환의key remount·dispose는 코드/저장소 단위로 검증했으며 학생/viewer전환의별도실제브라우저경로를검사했다고주장하지않는다. marker의추가JSON parse는검증된최대4MiB범위이고이번에성능재설계를하지않았다. 원문시각검수·교육과정확인·원격CI와운영변경보류는유지한다.
