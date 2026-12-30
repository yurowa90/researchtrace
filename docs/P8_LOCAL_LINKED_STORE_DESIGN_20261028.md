# P8 연결 후보의 로컬 저장·화면 계약

기존 3-context 저장소는 파일·동작 그대로 두고 `local-linked-analysis-store.ts`의 `createLocalLinkedAnalysisDraftStore`를 추가한다. 정확히 grade/attendance/narrative/narrativeLinks 네 context와 같은 후보를 같은 메모리 revision으로 저장한다. 운영·권한·영속 저장은 바꾸지 않는다.

- context는 Object.prototype 또는 null prototype의 객체이며 Reflect.ownKeys가 정확4개다. 각 키는 enumerable own data descriptor이며 값은 null 또는 UTF8 64KiB 이하 문자열이다. accessor·symbol·비열거 추가키도 거부한다.
- links가 nonnull인데 narrative가 null이면 LOCAL_ANALYSIS_CONTEXT로 첫 await 전에 거부한다. 빈 문자열은 null로 변환하지 않으며 해당 분석기에 그대로 전달해 JSON 오류가 나면 저장 실패다.
- scope→contexts→revision 순으로 캡처/검사하고, private draft staging이 후보를 await 전에 복사한다. materialize 결과 문자열 하나를 모든 분석기에 사용한다.
- grade/attendance/narrative는 각각 nonnull일 때만 검사한다. narrativeLinks가 nonnull일 때만 `analyzeLocalNarrativeFrameLinks(data, narrative, narrativeLinks)`를 정확히 세 인자로 호출한다.
- 반환된 의미 issues(stale 포함)는 저장할 수 있다. 구조/문법/한도 throw는 전체 저장 실패다. 분석 결과·반환 digest는 버리고 요청 원문/digest를 재바인딩하거나 보정하지 않는다.
- 기존처럼 CAS 직전 dispose 확인과 동기 단일 map 게시 사이에 await가 없다. read/save 반환 복사본 변조는 저장본에 영향이 없고, 폐기/실패/경합은 이전 record를 보존한다.
- read/save/dispose 형태, safe integer revision 범위, 고정 오류 코드, 메모리 수명은 기존 계약과 같다. 기존 private helper는 복제 유지보수 한계를 명시한다.

화면은 같은 후보 편집 시 네 요청을 보존하고 결과를 입력 시점부터 지운다. 같은 문자열 재입력은 실제 변경이 아니다. context 편집도 변경된 경우에만 결과를 즉시 지운다. 새 파일은 네 값을 null로 초기화하고 scope/unmount는 store를 폐기한다. 재조회는 같은 revision의 네 요청을 복구해 같은 후보로 재분석한다. generation/alive/running·dirty 잠금은 유지한다.

새 자연어 카피는 작성하지 않고 네 번째 입력은 원시 기술 키 `narrativeLinks`를 쓴다. 교사용 문구는 별도 Gemini 작업이며 여기서 대체하지 않는다. 기존 mount·역할·운영 API를 변경하지 않는다.

## 공식 선설계 G1–G3 결정

공식 Opus는 세 인자 전달 여부·호출 조건·UI label을 고정하면 GO_FOR_PRETESTS 조건을 반환했다. 위에 G1=세 인자 전달, G2=nonnull일 때만 실행/빈 문자열 그대로, G3=원시 기술 키를 기록했다. 나머지 권고도 위에 명시했다. 문자열은 JS primitive라 동일 객체 참조를 추적하는 대신 한 materialize 변수의 같은 값을 사용하고 실제 결과로 검증한다. 외부 분석기 stub 주입 경로는 만들지 않는다.

독립 선 테스트는 4-context 정확성/용량/의존성, 원문 후보 snapshot, 정상·stale 왕복, malformed 전체 불변, CAS/microtask/dispose/복사 격리를 다룬다. UI는 샌드박스 밖 로컬 브라우저에서 검증하며 운영쓰기0·원격CI/push/병합/배포 보류를 유지한다.
