# P8 미검증 의미후보의 로컬 검수 연결 · 미구현 계약

공개 코드에 대한 Sol 읽기 전용 기술검토와 총괄 재확인이다. UI 구현·저장 검증·브라우저 통과 결과가 아니다. 새 문구의 카피라이팅은 별도 지정 Gemini 검토 범위다.

## 현재 경계

`portal.tsx`의 RecordExtraction mount는 admin, !preview, !pilot, !readonly, !maintenance, 숫자 revision 조건이다. scope/파일/판본 key 변경은 subtree를 다시 만든다. `record-extraction.tsx`는 local panel에 viewerId/studentId만 전달한다. 이는 클라이언트 mount 근거이며 서버 권한 검증을 대체하지 않는다. 이번 단계에서 이 조건이나 운영 Store/API를 변경하지 않는다.

LocalCandidateReview는 컴포넌트 수명의 메모리 Store와 running ref, generation, alive로 비동기 결과·폐기를 다룬다. raw 초안의 저장·재조회는 이미 존재하지만 의미후보/context의 저장·무효화가 구현됐다는 뜻은 아니다.

## 먼저 필요한 분석용 원본 투영

`editLocalBlock()`은 현재 blocks[].json을 수정하고 원본 inputJson은 유지한다. 따라서 편집한 뒤 candidate.inputJson을 그대로 분석기에 전달하면 편집 전 내용을 분석한다. inputJson의 원본 provenance 의미를 바꾸지 말고 별도 `materializeLocalAnalysisInput(candidate,scope)`가 필요하다.

새 함수는 기존 minted/digest snapshot·scope 경계를 통과한 후보만 받고, 원래 IR의 blocks를 현재 blocks[].json으로 원순서 대입한 분석용 JSON 문자열을 반환하는 순수 계약이다. 구조·문자열·노드·전체 셀·분석 바이트 한도를 다시 검사한다. 원본/후보/seen 표시를 바꾸거나 신원·SourceRef를 승격하지 않는다. 원본 파일1MiB와 편집 core4MiB를 혼동해 정상 편집을 다시1MiB로 축소하지 않는다. 이 API는 아직 없다.

## 상태와 지문

소비 상태는 scope, sourceGeneration, materialized dataJson, 세 분석 context, 각 결과와 status를 분리한다. contentDigest는 seenBlocks까지 포함하므로 단독 분석 원본 지문으로 쓰지 않는다. 직접 확인 표시만 바뀌어도 분석 입력·귀속을 바꿔서는 안 된다.

성적·출결·세특의 parent digest는 각각의 목적과 투영이 다르므로 서로 같은 값이라고 비교하지 않는다. UI sourceGeneration과 각 API의 parent/contextDigest 및 mappingVersion을 함께 추적한다. missing/ambiguous/invalid를0이나 확정값으로 바꾸지 않는다.

실제 편집/새 파일/학생 전환은 모든 결과와 세특 힌트를 무효화한다. 교육과정/성적 표 선택 변경은 성적과 그 catalogue를 쓰는 세특을 무효화한다. 출결 선택만 바뀌면 출결만 갱신할 수 있다. pending 편집 중 분석·저장·재조회는 잠그고 이전 generation/scope 결과는 반영하지 않는다.

## 저장·재조회는 별도 원자 계약

현재 LocalSavedDraft는 candidate만 저장한다. 의미후보 연결을 완료하려면 candidate와 검증한 context를 같은 로컬 revision으로 원자 저장하고 재조회 때 같은 결과를 재계산해야 한다. 결과 자체를 저장할 경우에도 context·mappingVersion·parent/contextDigest의 결합 검사가 필요하다. 기존 save 반환값에 임의 속성을 붙이거나 React 상태만 별도로 보관해 저장 완료라고 표현하지 않는다.

첫 소스 투영과 원자 context Store는 별도 검증 단위다. 어느 쪽도 서버 쓰기·영속 저장·교사 권한 확대를 포함하지 않는다. 잘못된 scope/판본/폐기 상태를 거부하고 입력 스냅샷은 hash await 전에 고정해야 한다.

## 필요한 검증

- 편집 후 최신 셀/원순서/UTF-16 문자열을 분석용 JSON으로 복원, 원래 inputJson 불변.
- seen 표시만 변경하면 동일 분석 입력, 실제 편집은 지문 변경 및 오래된 세특 힌트 거부.
- 원본/분석 중 편집·파일/학생 전환·unmount 후 늦은 결과가 표시·저장되지 않음.
- 저장→context/후보 변경→재조회가 저장 시점의 후보와 context를 함께 복구·재계산.
- scope/revision conflict/dispose·후보/context 변조 거부.
- 직접 확인 표시가 신원·출처·필드 상태를 승격하지 않음.
- 운영 API/외부 네트워크/자동 영속 저장 호출 없음. 실제 브라우저 검사는 샌드박스 밖 로컬에서 총괄 실행.
