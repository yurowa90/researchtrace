# P8 세특 로컬 후보 설계 · 독립 선 테스트 전

Astra의 공개 코드 기반 독립 설계와 총괄의 API 제안이다. 구현·행동 RED·실자료 승인 결과가 아니다. 성적/출결의 정적 통과 코드는 변경하지 않는다. 기존 25건 전체 연결·원문 대조 목표는 유지하며, 최초 셀 내부 후보 뒤 페이지 간 이어짐과 검수 UI 연결도 남은 작업이다.

## 목표와 안전 경계

`analyzeLocalNarratives(dataJson, contextJson)`는 별도 순수 미검증 후보를 만든다. 결과 kind는 `trace.local-narrative-unverified`, mappingVersion은 `TRACE-local-narrative-1`, identity/sourceVerification은 unknown/unverified다. 운영 SourceRef·bbox·수동 승인·저장 DTO를 만들지 않는다. 교사용 로컬 원문을 다루는 기능이며 학생 공개나 외부 AI 전송을 허용하지 않는다.

같은 셀 안에 있는 동일한 `과목:` 문자열만으로 표제와 본문 인용을 항상 구별할 수 없다. 따라서 정규식으로 본문을 자동 재분할하지 않는다. caller가 **입력 위치만** 가리키는 anchorHints로 분할을 요청하고, parser는 원문 위치·교과 구역·학년·같은 입력의 과목 목록을 재검사한다. 이 요청은 원문 구조가 검증됐다는 증명이 아니다. 결과의 귀속 근거에도 `rule:"caller-offset-anchor", verification:"unverified"`를 유지한다.

## 제안 context

```json
{
  "blockKinds": {"p1-b4":"subject"},
  "courseContext": {
    "curriculum":2022,
    "tableKinds":{"p1-b2":"main","p1-b3":"liberal"}
  },
  "anchorHints":[
    {"blockId":"p1-b4","row":1,"col":0,"start":0,"end":14}
  ]
}
```

숫자14는 형식 예시이며 실제 fixture는 원시 문자열에서 계산한다. 과목명·본문·학년·학기값을 context에 직접 넣지 않는다. 최상위·중첩 키를 엄격하게 검사한다. courseContext는 기존 성적 API의 명시 교육과정/표 종류 계약이며 같은 dataJson으로 함수 내부에서 과목 catalogue를 계산한다. 외부 성적 결과·문자열 사전을 그대로 신뢰하지 않는다.

## 구역과 프로필

- 독립 heading/list/paragraph의 정확한 `7. 교과학습발달상황`에서만 진입한다. 번호 없는 제목은 자유본문의 진입 근거로 쓰지 않는다.
- 다음 번호 절, 알 수 없는 독립 heading에서 종료한다. 소수 `1.5`를 절 제목으로 오인하지 않는다. 공개 교과 부제목과 정확한 학년 표식만 heading 예외다.
- 재진입 때 학년과 연결 상태를 초기화한다. 정확한 독립 `[1학년]`/`[2학년]`/`[3학년]`만 근거로 사용하며 본문 속 표지는 쓰지 않는다.
- 최초 지원 표는 정확한 2행×1열·모든 셀1×1이다. 첫 셀은 등록 과목 헤더(`과목/세부능력및특기사항` 또는 `과목세부능력및특기사항`), 둘째 셀은 본문이다. 개인별은 정확한 별도 헤더로 구분한다. 접미사·다른 병합·추가 행은 추측하지 않는다.
- 선택이 잘못된 구역을 가리키면 본문을 읽어 반환하지 않고 block 위치와 코드만 남긴다. 정형 개인정보 구역 제외와 자유 본문 속 개인정보 자동 익명화는 다른 기능이다. 후자는 보장하지 않는다.

## 과목·학년·학기

같은 raw IR로 계산한 성적 후보 중 새 모듈의 엄격한7번 구역 안에 있으며 grade/subject/subjectGroup이 value이고 입력 참조가 존재하는 행만 과목 근거다. 명시 학기가 있으면 같은 학기 행도 필요하다. 원점수·등급 오류 때문에 정상 과목 존재 근거까지 버리지는 않는다. 동일 과목이 서로 다른 교과에 걸리면 귀속을 모호 처리한다.

힌트는 들여쓰기·명시 학기(선택)·과목명·마지막 콜론까지의 **표제 전체**를 가리킨다. 셀 시작/실제 행 시작만 허용하고 UTF-16 반개구간 `[start,end)`와 surrogate 경계를 확인한다. 괄호는 짝이 맞아야 하고 명시 학기는1/2만 허용한다. 과목명은 NFC로 비교하되 내부 공백을 삭제하지 않는다. 중복·겹침·역순·없는 입력·다른 셀·본문 중간·제목 일부/본문 포함 힌트는 거부한다.

학기 없는 표제는 missing/null이며 이전 후보나 성적표의 유일한 학기로 채우지 않는다. 개인별 subject/semester는 not-applicable/null이고 과목 힌트를 받지 않는다. 공동 표제는 필요한 동학년·교과·표 종류·학기 근거를 연결하기 전에는 ambiguous/unsupported로 남긴다.

## 원문 분할과 회계

후보는 grade/semester/subject의 상태·값·입력 참조와 원래 순서의 segments를 가진다. 각 segment는 `{text,input:{blockId,row,col,start,end}}`이며 text는 원시 셀 문자열의 slice와 정확히 같아야 한다. 본문 NFC 변환·trim·줄바꿈 삽입·중복 제거·과목명 정렬을 하지 않는다. 입력 참조는 검증된 PDF 위치가 아니다.

선택 표의 header와 body를 ledger로 기록한다. 유효한 셀은 header/anchor/body/empty 구간이 원래 문자열 전체를 겹침/누락 없이 덮어야 한다. 제외·미지원 구조는 원문 텍스트 없이 block/cell 위치와 excluded/unsupported 코드로 남긴다. coverage는 선택 세특 입력 범위만 뜻하며 문서 전체 추출 완료가 아니다.

분할은 검증된 offset 목록으로만 수행한다. 힌트 없는 내부·행 시작 과목형 문자열은 본문 그대로 남긴다. 첫 힌트 전의 텍스트를 첫 과목에 자동 부착하지 않는다. 중간 힌트가 틀리면 무시하고 앞 과목에 흡수하지 않고 해당 셀을 미귀속/partial로 보존한다. 표제만 있고 본문이 비면 정상 본문 후보로 세지 않는다. 동일 과목·본문의 반복도 별도 위치로 보존한다.

다른 셀/페이지 사이의 자동 결합은 최초 단계에서 하지 않는다. 미귀속 조각을 버리지 않고 partial로 보존하며 이후 명시 continuation 입력 위치·같은 구역/학년·중간 단절 부재를 검증하는 단계가 필요하다. 자동 힌트 생성은 원문 대조/검수 단계와 분리해 기록한다.

## 선 테스트와 완료 조건

공개 fixture `local-narrative-corpus.mjs`에 복수 과목 표제, 힌트 없는 동일 과목형 인용, CRLF·이모지·분해형 한글을 넣었다. 현재 확인은 입력 오프셋 slice·문법뿐이며 API 구현 통과가 아니다.

필수 선 테스트: 복수 과목 순서/구간 회계, 내부 콜론 비분할, 잘못된/겹친/역순/오래된 힌트, 다른 학년·교과·학기 충돌, 7번 밖 선택 비반사, 재진입 학년 초기화, 개인별 비과목화, 누락 학기, 중복 보존, UTF-16/CRLF/NFD 보존, 금지 context 주입, 공유 입력 한도와 결정성이다. API 부재는 API_ABSENT 전제로 구분한다.

공식 Opus 설계 확인 → 독립 선 테스트 작성/총괄 실패·전제 확인/로컬 커밋 → 구현 → 실제25건 조각/과목/학년/이어짐 대조 → 공식 최종 검토를 거친다. 원격CI·병합·배포·운영 자료 변경은 사용자 보류를 유지한다.

## 공식 Opus 선설계 조건의 총괄 결정

최초 공식 판정은 아키텍처 거부가 아니라 결정 미확정으로 BLOCKED였다. 아래 결정을 기록하면 재설계 없이 GO_FOR_PRETESTS가 된다는 조건을 반환했다. 이는 구현/최종 통과가 아니다.

1. **바인딩:** `fingerprintLocalNarrativeInput(dataJson)`는 입력 제한을 검사하고 파싱한 IR의 `canonical({mappingVersion:"TRACE-local-narrative-1",data})`에 `SHA256("trace.narrative.parent.v1\n" + ...)`를 적용한다. 기존 로컬 후보가 inputJson을 재직렬화해도 같은 IR이면 바인딩이 유지돼야 한다. 셀 원문 문자열은 변환하지 않으므로 offset 관련 변경은 계속 검출한다. 원본 파일 바이트 해시나 PDF 검증을 뜻하지 않는다. 신원/원문 승인 토큰이 아니다. context의 선택적 `parentDataDigest`는64자리소문자hex다. 힌트가 있는데 토큰이 없거나 제공 토큰이 현재 입력과 다르면 HINTS_STALE로 모든 과목 힌트를 거부하고 각 적격 셀을 미귀속 처리한다. 미리보기의 힌트 없는 요청은 토큰 없이 가능하다. contextDigest는 기본화한 선택·courseContext·힌트·바인딩을 포함하고 객체 키 순서에는 독립적이다.
2. **오류/중복 키:** 원시 JSON/문자열·구조 키·안전 정수 타입·금지 키·중복 context JSON 키·한도 초과는 내용 없는 코드로 throw한다. context 중복은 escaped-key도 같은 디코딩 키로 검사한다. 유효한 모양의 선택/힌트 의미 오류는 envelope에 코드로 남긴다. 성적 API의 코드 예외는 전파하고 초기 partial 반환은 catalogue 사용 불가로 구분한다.
3. **한도:** 원시입력4MiB, context64KiB, 깊이32/노드200000/문자열100000/셀20000을 유지한다. 선택 blockKinds64개, 전체힌트256개, 셀당힌트64개다. 힌트 위치는 safe integer이며 지원 대상은 body row1/col0뿐이다. 잘못된 row/col은 힌트 의미 오류다. 문자 순회와 힌트 검증은 O(본문+힌트)로 한다.
4. **구역:** NFC 후 양끝공백을 제거한 `7. 교과학습발달상황` 또는 `7.교과학습발달상황`만 진입한다. 학년은 같은 처리의 정확한 `[1학년]`/`[2학년]`/`[3학년]`다. 내부 공백을 삭제해 표지를 만들지 않는다. 숫자 절 경계는 소수와 구별하고, 전각 숫자 등 닫힘 경계는 보수적으로 처리하되 ASCII7 진입 허용을 넓히지 않는다. 각7번 진입은 별도 구역 인스턴스이며 학년·연속 상태를 초기화한다.
5. **catalogue:** 새 모듈 자신의 엄격한 구역 지도 안에 있는 성적 표만 사용한다. 성적 grade 입력표지 ID는 해당 성적 표 위치에서 새 모듈이 인정한 표지 ID와 같아야 한다. 세특과 같은 구역 인스턴스·같은 학년이어야 한다. 명시 학기가 있으면 그 학기로 먼저 좁히고, 남은 동명 과목의 교과 또는 tableKind가 다르면 ambiguous다. 제목/단독 학년 표지는 서로 다른 블록에 반복될 수 있으므로 세특과 성적 표의 학년 표지 ID 자체가 같을 필요는 없다. 입력별 위치에서 인정한 표지와 일치해야 한다.
6. **catalogue 결손:** 미일치 과목을 찾을 때 그 학년의 선택 성적 표/행이 미지원이었다면 CATALOGUE_SOURCE_UNSUPPORTED, 정상 목록에서 없는 경우 SUBJECT_NOT_FOUND를 구분한다. 관련 원점수 오류만으로 과목 존재를 버리지 않는다. 결과의 catalogueVersion은 사용한 성적 mappingVersion, 호출하지 않았다면 null이다. blockKinds와 courseContext.tableKinds는 겹치면 안 된다. 과목이 필요한데 courseContext가 없으면 코드·partial이며 외부 사전을 받지 않는다.
7. **표제 문법:** 실제 행 시작에서만 허용하고 ASCII space/tab 들여쓰기는 범위 안에 포함한다. LF/CRLF/단독CR만 줄 경계이며 CR과LF 사이·surrogate 사이를 자르지 않는다. 선택 학기는 기존 공개 파서 호환을 위해 짝맞는 `(1학기)`/`(2학기)` 또는 `1학기`/`2학기`이고 뒤 ASCII공백은0개이상 허용한다. 과목명은 catalogue와 NFC 정확일치·내부공백보존, 콜론 전 ASCII공백0개이상 허용, 콜론은 `:：∶﹕`만 허용한다. hint.end는 콜론 바로 뒤다. 괄호 불균형·3학기는 정상 표제로 해석하지 않는다.
8. **힌트 의미 오류:** 중복·역순·겹침·잘못된 범위/경계·표제 일부/본문포함은 해당 셀 전체를 미귀속 처리하고 그 셀 모든 힌트의 거부 인덱스를 보고한다. 다른 셀/없는 블록/개인별/제외 구역을 가리켜 대상 셀을 확정할 수 없는 힌트가 있으면 모든 과목 셀의 힌트를 보수적으로 거부한다. 제외/미지원 선택은 위치와 코드만 반환하고 문자열·길이·힌트 내용을 반사하지 않는다.
9. **힌트 권한 한계:** 문장 중간 힌트는 거부한다. 그러나 실제 행 시작의 표제와 동일한 인용 문자열을 caller가 명시했다면 구조적으로 유효한 분할 요청일 수 있다. parser가 이를 진짜 표제라고 증명하지 못하며 결과는 계속 caller-offset-anchor/unverified다. 힌트가 없는 동일 문자열은 분할하지 않는다.
10. **구조는 맞지만 귀속 불명:** 표제 구간은 분할하되 subject는 ambiguous/null과 코드로 남긴다. 잘못된 구조의 힌트를 무시하고 앞 과목 본문에 흡수하는 것과 구분한다. 학기 없음은 missing/null이다. 개인별 subject/semester는 not-applicable/null/[]다.
11. **공동 표제:** 단일 catalogue 과목명이 `사회·문화`처럼 중점을 포함하는 경우 정확한 단일 이름 일치를 먼저 허용한다(기존 파서와 같음). 정확한 단일 일치 없이 `A·B`를 조합해야 하는 경우는 이번 단계에서 JOINT_SUBJECT_DEFERRED로 ambiguous 처리하며 확정된 두 과목으로 합성하지 않는다.
12. **구간:** anchor 끝 다음 문자부터 다음 anchor 시작 전까지가 body이며 앞 공백과 직전 CRLF를 그대로 포함한다. 첫 힌트 이전 비공백 부분은 별도 미귀속, 공백 부분은 empty ledger다. 같은 셀 안에서만 분할하고 다른 셀은 이전 후보를 상속하지 않는다. header 없는1×1 선택은 CONTINUATION_SHAPE_DEFERRED 위치만 남겨 후속 이어짐 단계로 넘긴다.
13. **빈 본문/생략 표:** entry의 bodyState는 value 또는 missing이다. 표제 뒤 구간이 없거나 공백/줄바꿈뿐이면 missing·NARRATIVE_BODY_MISSING이며 정상 본문 항목으로 세지 않는다. 실제로 있는 공백 구간은 원문 segment/body ledger로 유지하고, 길이0이면 segments는 빈 배열이다. 선택이 비어 있으면 NARRATIVE_INPUT_NOT_FOUND/partial이다. 엄격7번 구역 안의 등록 세특 표가 미선택이면 위치만 있는 UNSELECTED_NARRATIVE_INPUT으로 partial을 강제하되 선택 ledger에 합산하지 않는다.

### 고정 결과 형태

루트 키는 kind/mappingVersion/identity/sourceVerification/parentDataDigest/contextDigest/catalogueVersion/narratives/ledger/issues/coverage다. 필드는 `{state:"value"|"missing"|"ambiguous"|"not-applicable",value,inputs}`이며 value 상태만 값이 있다. 입력 참조는 block 또는 cell 또는 UTF-16 slice의 완전한 형태다.

entry 키는 kind/grade/semester/subject/association/bodyState/segments다. association.rule은 caller-offset-anchor, individual-section, unresolved 중 실제 사용 근거이며 verification은 unverified다. bodyState는 value/missing이다. 알려진 학년·과목이 있어도 sourceVerification을 승격하지 않는다.

ledger는 선택 키마다 정확히1개다. mapped/partial은 blockId/disposition/cells, excluded/unsupported는 blockId/disposition/code만 가진다. cell partition은 input:{blockId,row,col},length,ranges:[{start,end,kind:"header"|"anchor"|"body"|"empty",narrativeIndex:number|null}]다. header/body셀의 ranges는 원문 전체를 정확히 덮고 body range와 segments는1:1이다. 빈 셀은 empty[0,0) 하나다. 제외/미지원에는 length/cells/text를 반환하지 않는다. 유효하지 않은 입력 범위를 다시 근거로 내보내지 않는다.

issues는 `{code,input?,hintIndex?}`만 허용하며 코드에 제목/본문/힌트 내용을 붙이지 않는다. input도 검증한 block/cell/slice 형태만 쓴다. 원문 구역이 없거나 실제 학년 표지가 없으면 미귀속 본문을 반환하지 않고 각각 excluded/SECTION_EXCLUDED 또는 unsupported/GRADE_CONTEXT_MISSING으로 처리한다.

coverage는 scope:"selected-narrative-inputs-only",state와 selectedBlocks/mappedBlocks/partialBlocks/excludedBlocks/unsupportedBlocks/associatedEntries/unassignedEntries/emptyBodyEntries를 갖는다. selectedBlocks=ledger.length이며4종block count합계다. bodyState:missing은 emptyBodyEntries, 나머지에서 학년value+과목value(개인별은 과목not-applicable)는 associatedEntries, 그 외는 unassignedEntries다. narratives.length는세entry count합계다. associated는 파싱상귀속이며 원문승인이아니다. complete는선택이1개이상·모든block mapped·unassigned/emptyBody/issue0일때만가능하며학기missing자체는정상지원이다.
