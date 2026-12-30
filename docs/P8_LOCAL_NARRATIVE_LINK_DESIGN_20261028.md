# P8 세특 이어짐 후보 · 독립 선 테스트 전 설계

현재 셀별 추출은 동결한다. 이 문서는 구현·검수 완료가 아니라 별도 순수 미검증 후처리의 제안이다. 기존 성적·출결·세특 결과, 원문, 운영 저장 및 권한은 변경하지 않는다.

## 목표와 API

`analyzeLocalNarrativeLinks(dataJson, narrativeContextJson, linkContextJson)`가 기존 `analyzeLocalNarratives`를 같은 입력으로 다시 호출하고, 호출자가 명시한 원문 위치끼리만 이어짐 후보를 구성한다. 외부 envelope·과목명·본문·학생 식별자를 받지 않는다.

linkContext는 정확히 parentDataDigest, narrativeContextDigest, links를 가진다. 두 digest는 현재 재분석 결과와 일치하는 소문자 SHA256이어야 한다. links는 `{from,to}` 배열이고 각 끝점은 정확히 `{blockId,row,col,start,end}`인 완전한 기존 segment input이다. 해석기 버전과 결과 kind도 고정하며 이전 출력의 digest만으로 새 버전과 호환된다고 가정하지 않는다.

이 함수는 같은 IR/context를 검증할 뿐 학생 신원을 증명하지 않는다. 호출부는 기존 scope 검사된 후보의 materialize 결과와 같은 로컬 snapshot의 context만 사용한다. identity는 unknown, sourceVerification은 unverified다.

## 허용과 거부

- 첫 노드는 subject 종류이며 학년·과목이 value인 기존 후보다. 후속은 동일 7번 구역 인스턴스·동일 학년의 anchor 없는 미귀속 본문만 허용한다.
- 자신의 anchor가 있는 미확정 과목, 공동과목 유보, 무효 hint로 취소된 셀, stale hint 결과는 이어짐으로 흡수하지 않는다. association.rule만 보지 않고 기존 ledger·issues·context를 함께 검사한다.
- 본문은 기존에 출력된 비어 있지 않은 segment의 정확한 전체 구간만 끝점으로 쓴다. 임의 부분문자열, 제외·미지원·개인별·미선택 표, header 없는 deferred 1×1 구조에서 새 본문을 읽지 않는다.
- 순서는 원본 blocks 배열 index와 같은 셀 offset이다. 페이지 번호·과목명·문자열로 정렬하지 않는다. 각 노드 in/out degree 최대1, 자가/중복/분기/합류/순환/역방향은 거부한다.
- 같은 페이지 또는 바로 다음 페이지에서 바로 뒤의 연결 가능한 본문만 허용한다. 다른 본문·알 수 없는 내용 블록·미선택 표·미지원 구조를 건너뛰지 않는다. 등록된 동일 세특 반복 header, 같은 값의 독립 학년 표지와 정확히 빈 구조만 사이에 허용한다.
- 새로운 7번 시작·다른 학년·다른 과목/학기 독립 근거·다른 문서의 구간은 거부한다. 동일학년 표지 ID 자체는 반복될 수 있으나 각각의 원문 위치에서 유효해야 한다.
- 한 링크가 잘못되면 요청 전체를 원자 거부한다. 기존 narratives/ledger/coverage를 수정하지 않는다. 오류는 고정 code와 linkIndex만 반환하고 본문을 반사하지 않는다.

## 예산과 결과

제안 예산은 linkContext UTF8 64KiB, 최대128개 링크, 최대32개 chain 구성원이다. 전체 raw 입력은 기존 분석기의 예산을 그대로 적용한다. 256개 이하 끝점과 선형 인덱스/전방 그래프 검사로 반복 전수 탐색을 피한다. 이 수치는 총괄의 보수적인 로컬 후보 설계이며 기존에 승인된 실자료 한도 확대를 의미하지 않는다.

루트는 kind:`trace.local-narrative-links-unverified`, mappingVersion:`TRACE-local-narrative-links-1`, identity, sourceVerification, parentDataDigest, narrativeContextDigest, linkContextDigest, chains, issues, coverage만 가진다.

각 chain은 root, members, association, segments다. root/members는 위의 완전한 slice 참조이며 members와 segments는 원문 순서로 1:1, root도 포함한다. association은 `{rule:"caller-location-continuation",verification:"unverified"}`다. segments의 text는 각각 원시 셀의 slice와 정확히 같다. 합친 text·추가 줄바꿈·trim·중복제거·과목/학기 복제는 하지 않는다. 귀속은 root 참조로만 표현한다.

coverage는 scope:`requested-narrative-links-only`, state, requestedLinks, acceptedLinks, rejectedLinks다. 원자 거부면 accepted0/rejected전부, 성공이면 requested=accepted/rejected0이다. 빈 요청은 partial과 LINK_INPUT_NOT_FOUND, chains 빈 배열이다. complete는 링크 요청 구조 통과이며 원문 승인·원본 미귀속 해결을 뜻하지 않는다.

## 독립 선 테스트 기준

- 알려진 과목→미귀속 조각→미귀속 조각의 동일쪽/인접쪽 양성, 원시 UTF16/CRLF/NFD slice 보존.
- 문서/구역/학년/학기/과목 경계, 페이지 건너뜀, 중간 본문/알 수 없는 블록/미선택 표 음성.
- 무힌트 본문의 과목형 문자열을 새 표제로 해석하지 않음. 무효 hint·unknown anchor·stale·deferred·개인별을 흡수하지 않음.
- 완전 segment가 아닌 구간, offset 변경, IR/context digest 변경 거부. 같은 문자열의 다른 위치를 섞지 않음.
- 자가/중복/분기/합류/순환/역방향과 유효·무효 혼합 요청 원자 거부.
- 엄격 키·escaped 중복 JSON 키·정수·바이트·링크수·chain 길이 경계, 오류 비반사.
- 기존 분석 결과·ledger·coverage 불변. SourceRef·verified·운영 저장 형식 생성 금지.

공식 Opus 선설계 후 고정 계약과 독립 선 테스트를 먼저 커밋하고 구현한다. 별도 파일이므로 기존 정적 통과 구현을 확대하지 않는다. 실제 원문 사람 검수·교차페이지 의미 귀속은 계속 별도 증거가 필요하다. 원격 CI·push·병합·배포·운영 변경은 보류한다.

## 공식 선설계 결정 기록

공식 Opus는 기존 분석기에 hard blocker 없이 D1–D6 고정 후 GO_FOR_PRETESTS 조건을 반환했다. 아래는 총괄 결정이며 구현/실자료 승인 주장이 아니다.

1. **후속 조각:** 유효 힌트 앞 prefix와, 전역 무효화가 없고 그 블록의 요청 힌트가0인 전체 셀을 허용한다. 모두 bodyState:value여야 한다. prefix는 chain 마지막만 가능하다. 무효 힌트 취소 셀은 거부한다.
2. **인접 위치:** 서로 다른 블록만 허용한다. from은 해당 셀 끝까지인 완전 segment, to는 start0인 완전 segment여야 한다. 각 방향의 나머지 ledger 구간은 empty만 가능하다. 같은 셀 링크는 거부한다.
3. **빈 본문:** 모든 구성원 bodyState:value를 요구한다. segments가 없는 빈 표제 root나 공백뿐인 root/follower는 거부하며0길이 참조를 도입하지 않는다.
4. **중간 블록:** paragraph의 text가 정확히 빈 문자열, 또는 list의 items가 없거나 빈 배열이고 text도 없거나 정확히 빈 문자열인 경우만 비내용으로 허용한다. trim으로 일반 공백/숨은 문자를 지우지 않는다. 같은 학년의 정확한 독립 `[n학년]` paragraph와 NFC/공백 제거 후 등록 과목 세특 header(`과목/세부능력및특기사항`, `과목세부능력및특기사항`)가 되는 paragraph만 추가 허용한다. heading·카테고리 부제목·모든 중간 table·그 밖의 내용은 거부한다. 기존 스캐너가 section을 닫는 empty/header heading을 우회하지 않는다.
5. **페이지:** to.page-from.page는0또는1. 중간 블록의 page도 양끝 사이이고 원본 배열 순서에서 단조 비감소여야 한다.
6. **오류:** JSON/키/정수/바이트/배열·링크수·chain길이 구조 예산은 고정 코드 throw다. 지문 불일치와 링크 의미 오류는 chains빈 결과로 원자 거부한다. 지문 오류가 우선이며 그 뒤 요청 배열에서 최초 실패 index 하나만 보고한다. degree충돌은 두번째로 충돌을 만든 요청 index, 그래프의 root결손은 해당 chain의 요청 중 최소index다. 기존 분석기의 전역 HINTS_STALE는 모든 링크를 거부한다.
7. **버전:** linkContextDigest는 `trace.narrative.links.context.v1\n` 도메인과 canonical `{mappingVersion:"TRACE-local-narrative-links-1",baseMappingVersion,baseCatalogueVersion,context}`를 SHA256한다. 두 baseVersion은 재분석 결과에서 읽으며 linkContext에 임의 주입하지 않는다. 반환 루트는 원래 정한 키를 유지한다.
8. **끝점:** 정확히5키, blockId는 기존 idPattern, row1/col0, safe 정수 start>=0/end>start, 기존 출력 segment input과 좌표 일치로 검사한다. 텍스트가 같다는 이유로 매칭하지 않는다.
9. **그래프:** 각 연결성분의 head는 적격 root, unresolved head는 거부한다. root 포함 chain32개까지,33개는 구조 한도 거부. 모든 from/to가 유일 노드인지 위치로 검사한다. chains는 원본 root block index순, links 배열순서는 digest와 오류 index에 의미가 있다.
10. **표현 정리:** 후속에는 독립 anchor가 없어야 하므로 별도 과목/학기 추측 규칙을 추가하지 않는다. 다른 문서 거부는 IR 지문 및 호출부 scope 경계로 표현하며 이 순수 함수가 학생 신원을 검증한다고 주장하지 않는다.
11. **재사용:** 동결된 세특 모듈의 private helper를 export하지 않는다. 새 모듈에 명시적 버전의 작은 입력 검증 helper를 둘 수 있으나 복제 유지보수 한계와 기존 모듈 hash불변을 기록하고 같은 엄격 키/중복키/예산 거부 테스트를 실행한다. 이후 공통화는 별도 변경이다.

실제 running header/footer나 deferred1×1은 이번 후보가 거부할 수 있다. 따라서 이 기능만으로 실제 모든 페이지 이어짐이 해결됐다고 주장하지 않는다. 이 결정 기록으로 선 테스트에 진입하며 공식 최종 검토는 별도다.

### v1 정적 검토 후 오류 순서 명확화

공식 최종은 PASS_STATIC_SCOPE이며, 오류 순서의 비차단 문서 모호함을 다음처럼 기록한다. 입력형식/128링크 상한을 먼저 검사하고 지문 불일치를 의미 오류보다 먼저 반환한다. 그 뒤 요청 배열순 edge 검사를 수행하고, 이어서 source block 순 chain을 검증한다. root 없는 여러 chain이면 먼저 source 순으로 검사한 chain의 최소 요청 index를 보고한다. chain32 상한은 결합된 유효 edge의 chain 순회에서 검사하므로, 잘못된 지문/edge가 먼저 거부된 요청에는 적용하지 않는다. 이는 전체128link 예산을 확장하지 않으며 실패를 일부 성공으로 바꾸지 않는다.

인덱싱 보완에서는 요청된 끝점만 node로 확인하고 block/cell/힌트/취소 인덱스를 한 번 만든다. 기존 base 모듈은 변경하지 않는다. 단일 반환 객체 안의 root/member/input 참조는 공유될 수 있으며 인증·불변 객체 API로 쓰지 않는다.
