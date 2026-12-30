# P8 명시 페이지 틀을 포함한 이어짐 후보 · 선설계

기본 링크 v1은 그대로 유지한다. 실제 자료의 중간 페이지 틀을 처리하려면 별도 후보가 필요하다. 이 문서는 독립 Astra 제안과 총괄의 결정이며 구현·선 테스트·원문 승인이 아니다.

## API와 의미

같은 파일의 private 공통 엔진을 내부 고정 mode로 사용하되 두 public export를 분리한다.

- analyzeLocalNarrativeLinks: v1 context·결과·kind·version·digest·거부 동작 불변. 새 키도 계속 거부.
- analyzeLocalNarrativeFrameLinks: 기존3인자, linkContext에 선택적 pageFrameHints만 추가. kind `trace.local-narrative-frame-links-unverified`, mappingVersion `TRACE-local-narrative-frame-links-1`, 결과는 v1 키+skippedInputs다.

pageFrameHints는 `{blockId,profile:"kordoc-bottom-left-footer-1"}`의 배열이다. 텍스트·bbox·페이지·신원은 받지 않는다. 생략과[]은 정규 context에서 같은 기본값이다. v2 linkContextDigest는 독립 도메인 `trace.narrative.frame.links.context.v1\n`와 canonical `{mappingVersion,baseMappingVersion,baseCatalogueVersion,context:{parentDataDigest,narrativeContextDigest,links,pageFrameHints}}`의 SHA256이다.

프로파일은 **호출자가 지정한 위치**를 좌하단 원점/PDF point 단위로 해석하는 계약이다. 도구 이름이나 bbox 존재로 실제 좌표계·PDF 잉크·페이지 틀 의미를 자동 검증했다고 주장하지 않는다. 단순히 같은 모양이라는 이유로 블록을 자동 삭제·생략하지 않는다. 같은 형태의 내용표를 caller가 지정할 수 있다는 한계를 unverified로 유지한다.

## 틀 구조와 위치

- hint 최대256개. 링크·원문·context 바이트/깊이 등 v1 한도는 유지. 새 context도 UTF8 64KiB다.
- bbox 정확키 page/x/y/width/height. page는 블록 pageNumber와 같고 각 수치는 finite, x/y>=0, width/height>0, 각 좌표와 합산값<=10,000,000이다. 도착/출발 본문 bbox도 같은 검사. 페이지 치수가 없으므로 전체 페이지 폭/높이 안임을 증명하지 않는다.
- frame은 소비하는 링크의 **출발 페이지**이고 0<=y, y+height<=80이어야 한다. frame을 소비하는 링크는 바로 다음 페이지로만 가능하다.
- 각 frame을 동일 페이지의 본문 bbox와 비교한다. 동일 페이지 source/target 본문 바닥 y는 사용 frame들의 최고 y+height 이상이어야 한다. 수평으로 떨어졌다는 이유로 이 수직분리 조건을 대체하지 않는다. 양의 면적 교차는 거부, 경계접촉은 허용한다. 서로 다른 페이지의 y좌표는 직접 비교하지 않는다.
- table은 정확1×3 또는1×6. 선언과 실제 직사각형 일치, 모든 셀 string text·rowSpan1·colSpan1. 셀원시길이64/전체원시길이합256 UTF16단위까지. 병합·추가행·중첩표·그 외 모양은 거부한다. 문자열은 자르거나 정규화해 길이를 줄이지 않는다.
- paragraph 원시길이12 UTF16단위까지. 양끝 ASCII space/tab만 선택적으로 허용하고 내용은 다음 유한 문법만 허용한다: 1~300의 앞0없는1~3자리 정수, 단독 `/`, 또는 `정수/정수`(각각1~300, slash앞뒤공백없음). NBSP·줄바꿈·숨은문자·임의문장·다른문장부호는 거부한다. 숫자/구분자의 분리 블록을 다루는 규칙이며 값 자체가 실제 페이지 번호임을 증명하지 않는다.

## 사용과 원자성

- v1이 이미 허용하는 중간 블록은 v1 규칙을 그대로 쓴다. 거부하는 블록을 건너뛰려면 해당 위치 hint가 하나씩 있어야 하며 모든 제한을 통과해야 한다.
- 중복·없는ID·구간밖·끝점 자체·다른7번구역·다른학년·도착페이지·선택된 세특/성적표·미사용hint는 원자 거부한다. 정확빈문단처럼 v1으로 통과해 hint가 필요 없던 블록에 hint를 붙여도 미사용으로 거부한다.
- 새절/학년변경/알수없는본문/8×6등내용표를 hint로 무효화하지 않는다. 기존scope·페이지단조·완전segment·지문·루트/후속/graph 검사를 우회하지 않는다.
- 모든검사가 끝나기 전 chains/skippedInputs를 게시하지 않는다. 의미거부면 둘다빈배열이며accepted0/rejected전부. 구조형식/한도는 고정code throw, 나머지거부는code/linkIndex만이다. hint글/좌표는오류에반사하지않는다.
- skippedInputs는 실제사용한 `{blockId}`만 원본blocks순으로 반환한다. 원문·bbox·identity/sourceRef/운영저장객체는 추가하지 않는다.
- chain의본문slice·기본narratives/ledger/coverage/미귀속수는 그대로다. 틀도 원본IR에서 삭제하지 않는다. 링크승인은 검수자에게 남는다.

## 선 테스트와 실제 적용 기준

인접페이지의 명시한1×3/1×6/숫자/구분자 프레임 양성, 누락·무힌트·하나미지원시전체거부, 8×6/2×3/병합/본문표 음성, bbox·page·unit전제·원시문자열·힌트수경계, 다른구역/학년/페이지역전·구간밖·미사용음성, 결과비반사·원문불변, v1전체결과동등성을 검사한다.

상대분리의 구체경계는 frameTop35/bodyBottom50양성, frameTop35/bodyBottom35접촉양성, bodyBottom34.9음성(수평으로떨어져도거부), frameTop20/45두개와bodyBottom40음성이다. 도착페이지본문의y를 출발페이지frame과비교해서통과시키는오류를막는다.

실제입력에자동제안힌트를만들어로컬비교할수있어도, 그것은사람의페이지틀지정/이어짐승인이아니다. 내용표는남기고거부한다. 원문PDF대조·사람검수·미귀속조각전체해결이최종목표로남는다. 원격CI·push·병합·배포·운영자료변경보류유지.

## 공식 선설계 F1–F8 결정 기록

공식 Opus는 hard blocker 없이 아래 계약을 고정한 뒤 GO_FOR_PRETESTS 조건을 반환했다.

1. **v1 동작 고정:** 공통 private 엔진으로 refactor하기 전 기존28가상테스트의67호출(중복제거62입력)과새키거부1입력, 총63입력의 전체 결과/오류를 `local-narrative-link-v1-golden.json`에 저장했다. 별도golden검사63/63을총괄확인했다. sourceSHA256도기록하며 refactor뒤전체동등성검사와공식정적재검토가필요하다. 기존base세특모듈은동결한다.
2. **bbox 범위:** 실제frame을소비하는edge에서만source와target본문bbox형식을검사한다. frame/source는같은출발페이지이므로상대분리를검사한다. targetbbox는형식/page일치만검사하고다른페이지y와비교하지않는다. 무힌트v2호출은bbox없이도v1과같은chains/issues/coverage가나와야한다.
3. **선택 내용표:** base.ledger에어떤상태로든등장하는blockId나narrativeContext.courseContext.tableKinds의키는framehint로사용할수없다. 제외/미지원선택도틀로우회하지않는다. table의정확row/col/cells/단위span과cell허용키(text,rowSpan,colSpan)를검사해중첩내용을거부한다.
4. **오류 순서:** 구조형식/한도throw → LINK_BINDING_MISMATCH → LINK_BASE_STALE → LINK_INPUT_NOT_FOUND → hint존재/중복 → 요청순edge와frame검사 → source순graph검사 → 미사용hint. hint오류에는code만, edge/graph오류는기존linkIndex규칙만있다. hintIndex나내용필드를추가하지않는다.
5. **중복 hint:** 구조throw가아닌의미거부이며chains/skippedInputs빈배열이다.
6. **순서와 digest:** hints배열순서는digest에의미가있으며[ A,B ]/[ B,A ]는다른digest다. 같은유효위치목록의skippedInputs는항상원본block순이다. 생략/[]만동일기본값이다.
7. **페이지 문자열:** 전각숫자/0/301/01/1 /2/1/ 2는거부한다. 양끝ASCII space/tab만허용하고그길이도원시12한도에포함한다. 단독slash도bbox와다른모든hint사용조건을통과해야한다.
8. **실제 범위:** 출발하단틀만지원한다. 도착상단머리말/반복header표·본문내용표·무표제deferred구조를처리하지않는다. 이후보만으로전체실제이어짐완료를주장하지않는다.
