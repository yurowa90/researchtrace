# P8 교사용 로컬 분석 설정 UI · 첫 범위

기준 `aa495f0`, 별도 브랜치 `codex/p8-local-context-ui`. 현재 부모의 전체 브라우저 검사를 보존한다. 아직 구현하지 않았다. 원격 CI·push·병합·배포·운영 자료 변경은 보류한다.

## 목표와 완료 기준

기존 관리자 로컬 검수 영역에서 성적·출결 설정 JSON을 직접 작성하지 않고 교육과정과 표 종류를 선택해 기존 분석기를 실행할 수 있게 한다. 성적·출결 두 문맥만 다루며 세특·복합 과목·이어짐 문맥은 기존 고급 JSON 입력을 유지한다. 선택과 실제 분석 성공, 원문 정확성, 사람 확인을 구분한다.

완료 기준은 독립 literal 문맥과 분석 결과 동등성, 잘못된 고급 JSON 보존, busy/본문 편집/학생·검수자 전환 검증, 다섯 문맥 초안 저장·재조회/거부 롤백, 실제 로컬 합성 브라우저 검사와 공식 범위 검토다. 실제 원문 의미 승인·영구 저장은 이 UI의 완료 조건에 포함하지 않는다.

## 현재 진입점

현재 `portal.tsx`의 연결은 admin·비preview·비pilot·비readonly·비maintenance 조건의 학생부 추출 검토 영역이다. 이 UI는 교사가 이해할 수 있는 설정 방식의 로컬 후보지만, 이번 변경으로 일반 교사에게 공개되는 것은 아니다. 일반 교사 공개는 별도 권한 설계와 검증 범위다. 컴포넌트 합성 시험의 viewerId는 역할 인증 증거가 아니다.

## 기존 입력 계약

- 성적: `{curriculum:2015|2022|null, tableKinds:{[실제 blockId]:main|career|sports|liberal}}`. curriculum 생략과 내부 null은 미확인이다. 전체 문맥 null은 분석 미선택이며 서로 다르다. 실제 분석기는 section·학년 표지·헤더를 계속 검사한다.
- 출결: 정확히 `{tableKinds:{[실제 blockId]:attendance}}`. 다른 root 키를 추가하지 않는다. 기존 2단·15열 헤더와 셀 병합 규칙을 바꾸지 않는다.
- 나머지 세 문맥 문자열은 바이트 그대로 유지한다. 특히 세특 courseContext는 curriculum null을 허용하지 않으므로 성적 선택을 자동 복사하지 않는다.

## 최소 화면 동작

1. 간편 선택은 기존 JSON textarea처럼 변경 즉시 해당 문맥 문자열만 갱신한다. 별도 숨은 미적용 초안은 만들지 않는다. 분석·저장은 기존 버튼으로 실행한다.
2. 전체 문맥 null은 명시적 시작 전 선택 비활성이다. 교육과정 기본값을 추정하지 않고 ‘미확인’부터 시작한다. 빈 tableKinds를 자동 null로 바꾸지 않는다.
3. 현재 candidate의 실제 table ID만 사용한다. 순번으로 새 ID를 만들거나 제목·표 모양으로 종류를 자동 확정하지 않는다. 표 미리보기는 텍스트로만 렌더링한다.
4. malformed·중복 키·unknown key/value·없는 ID·비표 ID는 원문 보존과 간편 선택 비활성으로 처리한다. 명시적 초기화 없이 고급 문맥을 고치거나 키를 버리지 않는다. 열기·동일 값 재선택은 원문을 재직렬화하지 않는다.
5. JSON은 기존 65,536바이트 범위 안에서만 다룬다. 간편 선택은 안전하게 왕복 가능한 보수적 부분집합만 지원한다. 문자열 밖 공백 제거 후 canonical JSON 대조 등의 방법을 검토하며, 유효하지만 표현할 수 없는 고급 JSON도 그대로 보존한다. 기존 파서의 수락 규칙은 변경하지 않는다.
6. 변경은 결과와 주소 강조를 무효화하되 candidate/seen/provenance/revision을 바꾸지 않는다. 연속 성적·출결 변경은 최신 다른 문맥을 보존한다.
7. busy·본문 dirty 동안 잠그고 핸들러도 재확인한다. 파일 교체·재조회·scope 전환 뒤 이전 이벤트가 새 설정을 덮지 않게 현재 작업 세대와 연결한다.

## 독립 선 테스트

- 합성 성적의 수기 literal `{"curriculum":2022,"tableKinds":{"p1-b2":"main","p1-b3":"liberal"}}` 및 별도 출결 양성과 결과 전체·지문을 대조한다. 생성기 출력으로 기대값을 만들지 않는다.
- 전체 null, 내부 null, curriculum 생략, 2019, malformed/unknown/duplicate/missing ID를 구분한다. 미확인에서 기존 CONTEXT_CURRICULUM_MISSING을 보존한다.
- 애매한 학년·알 수 없는 heading·변형된 출결 헤더는 선택 후에도 기존 판정 유보/미지원 결과를 유지한다.
- 같은 ID의 서로 다른 후보 교체, busy/dirty 중 이벤트, 성적·출결 연속 변경, scope 복귀를 확인한다.
- 유효한 다섯 문맥 저장·재조회, malformed 다른 문맥으로 저장 거부 후 기존 revision 보존을 확인한다. 기존 store가 의미상 stale issue를 저장하는 동작은 변경하지 않는다.
- seen·신원·원문 미검증 불변, 외부·운영·PDF 요청 추가0을 확인한다.

Astra가 독립 선 테스트 계약을 제안했고 Sol이 공개 스키마/fixture를 대조했다. 출결 양성은 빈 tableKinds인 통합 fixture만으로 검사하지 않고 `trace-local-attendance.test.mjs`의 실제 합성 표를 사용한다. 공식 Opus 설계, 총괄 선 테스트 작성·RED·커밋 다음에 구현한다.

## 공식 Opus 설계 검토 후 확정한 상세 계약

공식 `claude-opus-5-5`, medium, 1 turn, 74,568ms 검토의 B1~B5 조건을 아래 계약으로 반영한다. 설계 조건 반영이며 구현·최종 검토 통과를 뜻하지 않는다. Argon CLI 1.4.12의 요청 모델 `gemini-4-argon-medium`에서 문구 제안을 받았으나 응답에 실제 모델 ID는 없었다. 원문·학생 자료는 검토 입력에 포함하지 않았다.

1. **간편 편집 가능 부분집합**: 65,536 UTF-8 바이트 이내 JSON을 파싱한 뒤 정확한 root/값/현재 table ID를 검사한다. 그 부분집합에는 문자열 내부 공백이 없으므로 `[ \t\r\n]`만 제거한 입력이 `JSON.stringify(JSON.parse(raw))`와 바이트 동일해야 한다. 중복 키·이스케이프 표현·2022.0 같은 숫자 표현은 고급 입력으로 보존하고 간편 편집을 잠근다. 기존 분석기의 수락 여부는 바꾸지 않는다.
2. **직렬화**: 성적은 curriculum, tableKinds 순서, 출결은 tableKinds만 쓴다. tableKinds 키는 현재 candidate.blocks 순서다. 실제 값 변경 때만 compact JSON을 만든다. curriculum 생략 상태에서 다른 표 선택을 실제 변경하면 curriculum:null로 명시한다. 같은 값 재선택·화면 열기에서는 공백·키 순서를 포함한 입력 전체를 보존한다.
3. **미확인과 시작**: curriculum 생략/null은 미확인이다. 잘못된 숫자/문자열은 미확인으로 축약하지 않고 편집 불가다. 시작값은 성적 `{"curriculum":null,"tableKinds":{}}`, 출결 `{"tableKinds":{}}`다. 전체 null은 시작 전 비활성이다.
4. **해제·초기화**: 표 선택 해제는 그 키만 삭제하며 빈 tableKinds는 null이 아니다. 초기화는 해당 설정을 시작값으로 바꾸는 유일한 파괴적 간편 동작이며 화면 안 확인/취소를 거친다. 취소는 무변경이다. 전체 문맥 null로 돌아가는 방법은 기존 textarea를 비우는 동작으로 유지한다.
5. **동시 변경**: 기존 textarea와 간편 선택은 functional setContexts를 사용해 최신 다른 네 문맥을 보존한다. 간편 action은 updater의 최신 target 문자열을 기준으로 검증·변환한다. React updater 안에서 다른 상태 변경·IO를 하지 않는다. 기존 generation/alive/running 및 candidate.contentDigest를 사용해 오래된 후보의 이벤트를 거부한다. 별도 승인 상태나 파서/저장소는 만들지 않는다.
6. **UI 한정**: 성적·출결만 편집한다. 표 미리보기는 처음 3행·각 행 처음 3셀·셀별 80 UTF-16 단위 이하의 text만 표시하며 원문으로 오인할 수 있는 자동 요약을 하지 않는다. 생성 문자열이 바이트 상한을 넘으면 반영하지 않고 상태를 보존한다. busy/dirty 때 선택·초기화·분석 핸들러도 거부한다. 나머지 세특·복합·이어짐 및 provenance/seen/revision은 자동 변경하지 않는다.

총괄이 공개 선 테스트를 작성·실행해 실제 동작 RED를 기록하고 커밋한 다음 구현한다. 부모의 전체 브라우저 검사가 끝날 때까지 별도 브라우저를 실행하지 않는다.

## 상태 게시의 구현 제약

Astra의 추가 읽기 검토에서 same-tick 문맥 변경, dirty 입력, 즉시 분석/저장 및 오래된 이벤트 경합을 분리했다. 새 state를 늘리지 않고 단일 live ref의 contexts/dirty/candidateDigest를 이벤트·성공 콜백에서 동기 게시한다. 모든 문맥 변경은 순수 patch를 선계산해 no-op을 구분한 뒤 `setContexts(prev => patch(prev))`로 게시하며 updater에는 ref 쓰기나 다른 setter를 넣지 않는다. 파일 초기화·재조회 복원도 같은 게시 경로를 따른다. 렌더 때의 generation/digest stamp를 캡처하고 분석/저장은 live 최신 문맥을 사용한다. 실제 batching·stale-event 성공 여부는 브라우저 검사로 확인하며 설계 제안만으로 통과 처리하지 않는다.

초기화 확인은 준비 당시 target raw에 연결한다. 그 뒤 raw가 바뀌면 이전 확인 핸들러는 새 입력을 지울 수 없다. 시작 버튼은 최신 target이 전체 null인 경우에만 시작값을 만든다. 이는 동시 입력 보존의 일부이며 새 권한/승인 상태를 만들지 않는다.


## 최초 구현 후 독립 검토: StrictMode 수명 (2026-11-01)

Astra가 렌더 중 `generation.current` 읽기의 lint 위반과 최초 effect 재설정 뒤 업로드 거부를 지적했다. 실제 샌드박스 밖 Chromium에서 root `setup → cleanup → setup` 후 부모의 상태 재렌더 없이 최초 업로드가 거부되는 선 테스트 RED1건을 확인했다. 기본6개 UI는 통과했지만 부모 readiness 상태 갱신이 이 문제를 가릴 수 있었다.

최소 수정은 async 취소 세대와 UI 이벤트 세대를 분리하는 것이다. 기존 `generation`은 async token/cleanup 계약을 유지한다. `interactionGeneration` state를 렌더에서 캡처하고, 단일 live ref의 같은 필드와 비교한다. `perform` 시작에서 새 token을 state/live에 동시에 게시한다. cleanup은 async token과 alive만 갱신한다. 최신 ref로 오래된 핸들러 stamp를 다시 만들거나 lint 예외를 넣지 않는다.

StrictMode의 최초 업로드·기존 digest에서 이전 핸들러 거부·새 핸들러 허용·저장/재조회와 기본6개 회귀를 함께 검증한다. 공개 선 테스트 커밋 후 두 제품 파일 담당자만 최소 수정한다.


## 이번 단계 상태

제품 `4a69ec4`에서 순수35/35·전체서버4,439/4,439·신규UI7/7·기존검수6/6·기존IR25건메모리왕복25/25와 학교2종 빌드/산출물을 확인했다. 공식 Opus의 범위 한정 최종 검토는 비차단 의견을 동반한 승인이다. 전체 P8·운영 저장·사람 원문 검수 완료가 아니며 원격 작업은 보류한다. 상세 근거와 후속 의견은 `P8_LOCAL_CONTEXT_UI_VALIDATION_20261101.json`, `P8_LOCAL_CONTEXT_UI_OPUS_FINAL_20261101.json`에 기록한다.
