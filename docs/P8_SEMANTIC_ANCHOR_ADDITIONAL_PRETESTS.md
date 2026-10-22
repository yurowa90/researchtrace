# Semantic anchor 추가 선 테스트 계약

2026-10-22. 상세설계 `0f19e12`와 counterfactual `4c43c3b` genuine RED(총괄 확인)를 바탕으로 작성했다. 이번 산출물은 신규 순수 adapter 테스트 한 파일과 이 후속 native 계약이다. 제품·기존 테스트·브라우저·실자료를 변경하거나 실행하지 않았다. 구문/lint 검증과 실제 RED 실행을 구분한다.

## 1. 이번 순수 API의 최소 계약

신규 export 이름과 3개 입력을 고정한다.

```ts
reconcileCellTextItemsWithSpans(original, painted, cells): {
  items: TextItem[];
  spans: readonly {
    outputIndex: number;
    start: number;
    end: number;
    links: readonly {paintedIndex: number; start: number; end: number}[];
  }[];
}
```

- `items`는 기존 `reconcileCellTextItems`와 text/geometry/enumerable metadata 및 거부 결과가 같다. 입력은 수정하지 않으며 반환 item은 복사본이다. 기존 export는 유지한다.
- span은 페이지 전체 **non-whitespace codepoint stream**의 half-open interval이다. links도 같은 전역 좌표다. `paintedIndex`는 이 호출에서 받은 painted 배열 index이며 operatorOrder나 paintId가 아니다. 순서를 유지하고 output별 exact intersection을 보존한다.
- 모든 output에 span 하나가 있다. 공백-only item은 start=end, links=[]이다. 이것은 빈 anchor 승인 근거가 아니다. 전체 anchor가 비었는지는 후속 private query가 거부한다.
- 밖 제목/한 셀 item의 원래 geometry와 공개 shape를 유지한다. split에서만 기존 방식의 painted geometry와 원본 whitespace slice를 사용한다. codepoint span과 UTF-16 slice offset은 다르다.
- adapter는 glyph 단위 정보를 받지 않는다. 부분 source-operator interval을 whole operator로 확대하지 않고 정확히 보존한다. 실제 atomic glyph의 일부 선택 거부는 native private query의 책임이다. 이 순수 테스트 통과를 partial-glyph 권한 검증으로 부르지 않는다.
- 순수 계산 결과는 authority가 아니다. forged callback/DTO/item을 등록하는 API를 추가하지 않는다. source identity·font·native 검증은 reader의 현재 private output과 registry에서 수행한다.
- budget charge callback이 필요하면 구현 설계에서 추가 내부 인자로 연결할 수 있지만, 3인자 호출 및 기존 wrapper는 유지한다. 공개 caller가 넘긴 callback 성공을 native 권한으로 취급하지 않는다. 이 테스트는 아직 없는 budget API 모양을 추측해 고정하지 않는다.

`tests/trace-extract-p8-semantic-spans.test.mjs`는 literal 기대 span과 literal split 결과를 사용한다. 동일 알고리즘의 테스트용 재구현이나 문자 최근접 매칭은 없다. 각 신규 성공/거부 assertion 앞에서 기존 API의 독립 전제를 먼저 확인한다.

현재 사례: 셀 밖 제목, in-cell geometry, 한 item→여러 operator, exact cross-cell split/공백, 여러 item→한 operator의 부분 interval, 반복 동일 label의 서로 다른 source 위치, whitespace-only item, astral codepoint의 UTF-16 split, 문자 누락/추가/역순/NFC 대체·잘못된 위치·불확실 split·중복 owner 거부, 기존 50,000 문자 상한이다. clone/getter/다른 page 위조는 순수 DTO 계산에서 권한이 생기는 문제가 아니므로 아래 native suite에 둔다.

현재 제품에는 신규 export가 없으므로 namespace import 뒤 명시적 `SEMANTIC_SPANS_CAPABILITY_RED` assertion을 사용한다. import 에러나 syntax 에러를 genuine API RED로 삼지 않는다. 총괄이 먼저 다음 명령으로 기존 전제와 missing-export 실패를 구분하고 커밋한 뒤 구현한다.

```sh
node --import ./tests/register.mjs --test tests/trace-extract-p8-semantic-spans.test.mjs
```

## 2. Native private query의 공통 harness

후속 새 browser 파일의 소유를 별도 확정한다. 실제 공개 PDF → pinned runtime → 정상 closed reader → 실제 finalPages 등록 경로를 사용한다. 테스트 전용 관찰 hook은 최종 등록 page 및 원래 line.items 참조를 보관할 수 있으나 새 page/item을 등록하거나 성공 receipt를 주입할 수 없다. 기존 marker/mode2 fixture 생성기·no-draw 담당 파일을 수정하지 않는다.

공통 전제는 source/font/native exact join, 원본 독립 renderer와 양 pass RGBA 일치, 현재 member별 기여 및 closed reader 정상 등록이다. bridge query true만으로 parser 의미 결합을 승인하지 않는다. 정상 mode0/정상 mode2 각각 원래 학년·숫자·서술 결과를 확인한다. fake `VerifiedPageInk`는 native 양성이 아니다.

각 테스트는 (1) source/native 전제 실패, (2) binding 실패, (3) query의 예상 거부, (4) parser output 승인 실패를 구분해 보고한다. 앞 단계 실패를 뒤 단계의 방어 통과로 세지 않는다.

## 3. Identity와 coverage 필수 행렬

| 사례 | 입력/독립 전제 | 필수 assertion |
| --- | --- | --- |
| 정상 최종 객체 | 등록 후 parser가 사용하는 실제 제목 line.items | 셀 밖 mode0 및 mode2가 허용되고 기존 의미 결과와 동일 |
| clone | 실제 item의 동일 text/bbox 복사본 | map identity 거부, native 작업/새 authority 없음 |
| getter 위조 | 미등록 객체에 text/x 등의 getter 카운터·throw, 또는 index accessor를 가진 배열 | 미등록 item getter를 읽지 않고 거부. 배열 descriptor 검증 실패도 호출 횟수로 구별 |
| 중복/역순 | 동일 실제 item 두 번, 분할 제목 items의 역순 | 거부. labelKey가 같거나 해석 가능한 문자열이어도 승인 불가 |
| 다른 page/session | 같은 문구·좌표의 별도 실제 page 또는 다른 reader item | 현재 page에서 거부. 같은 숫자 paintId로 대체 불가 |
| 반환 DTO 위조 | 순수 withSpans 결과를 복제/변조하거나 operatorOrder 필드를 붙인 item | private 등록 권한을 얻을 경로 없음. 등록 query에 넣으면 거부 |
| split/multi-operator | getTextContent 분할과 실제 source operation 경계가 다른 정상 제목 | 같은 의미 있는 문자 전체가 정확히 결합하면 허용. source interval/paint tuple 관찰로 전제 확인 |
| atomic multi-codepoint glyph | 실제 font/ToUnicode/native 검증을 통과한 다문자 glyph와 최종 item 분할 | 전체 glyph를 덮는 실제 item 집합만 허용, 일부 선택은 거부. such fixture가 producer를 못 통과하면 선행 제한으로 남김; mock glyph 성공 주입 금지 |
| 공백 | 실제 제목의 공백/no-draw whitespace와 의미 있는 문자 | 허용 가능한 원문 spacing은 유지, 공백-only/빈 선택은 거부. no-draw producer 이슈와 anchor mapping 이슈를 분리 |
| 부분 가림 | 제목의 숫자 한 glyph만 cover하고 나머지/별도 숫자는 visible | 전체 anchor 거부, 다른 visible member로 대체 불가 |
| 같은 제목 반복 | 선택된 hidden 제목과 다른 위치/page의 visible 동일 제목 | 선택된 hidden 객체만 거부. visible 객체에 대한 별도 정상 query는 허용 |

pure span fixture는 native glyph 전제를 만들지 않는다. 위 atomic glyph 정상 fixture가 아직 확보되지 않았다면 실제 partial-glyph 권한은 미검증으로 명시하고, 순수 interval 보존 테스트만 완료한 것으로 기록한다.

## 4. 실제 used yearAt와 거부 술어

- counterfactual A/B는 전체 native RGBA 동일, 정확한 hidden 제목 group=false, 별도 visible 숫자 group=true를 먼저 확인한다. 보완 후 둘 다 `UNSUPPORTED_CONTENT`이며 grades/attendance/activities에 그 근거에 의존한 승인 결과가 남지 않아야 한다.
- visible mode0/mode2 제목은 원래 결과와 동일해야 한다. 전부 거부하는 구현은 실패한다.
- `yearAt`이 실제 선택한 marker identity를 관찰한다. 정상 성적 생성뿐 아니라 continuation 구간을 끊거나 배제하는 호출도 검증 대상이다. 아직 `yearAt`을 호출하기 전의 기존 early-return은 별도 기록한다.
- **미사용 hidden label** 양성은 제목이 인식됐다는 사실만으로 만들지 않는다. 관찰로 해당 marker가 어떤 yearAt에도 선택되지 않았고, caption/reset/table-end 등 다른 결정에도 사용되지 않은 독립 fixture임을 확인한다. 이를 만족하지 않으면 이 양성으로 기록하지 않는다. 개인정보 제외 영역의 기존 정상 처리는 전역 glyph gate가 새로 생기지 않았는지 별도 확인한다.
- `group=true`와 `clipLoss`, `occludedSameColor`, `boundaryContact` 각각의 거부를 분리한다. 가능하면 실제 native 사례를 사용한다. producer에서 먼저 거부되는 조합은 source/native 거부로 기록하고, 별도의 test-only consumer fault로 해당 row flag만 거부 방향으로 설정해 술어를 검사할 수 있다. 후자는 native physical evidence라고 부르지 않고, true 증거를 주입하지 않는다.
- query 입력 bbox를 protectedCells에 섞거나 기존 cell owner 검사를 완화한 구현을 검출한다: 같은 정상 셀 밖 제목은 anchor query로만 허용되고, 기존 필드/blank의 owner 정책은 유지되어야 한다.

## 5. 수명·예산·cleanup

| 사례 | 반드시 검증할 내용 |
| --- | --- |
| query 후 reader.destroy | 저장해 둔 실제 items/query 모두 재승인 불가, destroy 반복 안전 |
| abort 전/후 | 시작 전 abort, query 성공 후 signal abort 모두 기존 session revoke. 캐시된 true 재사용 금지 |
| source-font revoke | 실제 source-font 수명 guard를 폐기하고 동일 item 재조회 거부. 단순 dispose 테스트로 대체하지 않음 |
| query 중 재진입/폐기 | 기존 허용된 test-only fault 경계에서 폐기 후 반환 성공 금지. 새로운 외부 setter나 공개 등록 API 금지 |
| source metadata 64 MiB | 기존 document-wide reserveSource에 binding/interval/map 비용이 함께 청구됨. page마다 별도 64 MiB로 재설정하지 않음 |
| source checks 8M | mapping/coverage/query가 해당 page의 기존 sourceChecks를 공유함. anchor 전용 8M 추가 풀 금지 |
| 실패 cleanup | binding 중 실패, parser 거부, abort/destroy 뒤 소유 map/index/pending spans 참조 해제. GC 실행 여부와 구분 |
| 성공 후 수명 | read 성공 직후 아직 살아 있는 query는 정상 동작, destroy 뒤에는 실패. run 종료 시 무조건 map을 지우는 구현도 검출 |

예산 테스트는 코드 문자열 개수 검사나 구현과 같은 비용 계산을 oracle로 사용하지 않는다. 실제 공유 장부의 charge 관찰로 기존 작업과 anchor 작업이 한 counter를 쓰는지 확인한다. 작은 cap을 별도 새 제품 옵션으로 만들지 않는다.

정확한 경계 검사는 test-only fault injection으로 **기존 counter**를 잔여 1/0 상태에 두는 방법을 사용할 수 있다. 이때 경계 fault와 정상 native 실행을 분리하며, native 입력이 실제로 64 MiB/8M을 소비했다는 주장으로 바꾸지 않는다. 실제 장부 mutation은 알려진 원본 선언/증가 지점에 한정하고 `.fail()`까지 잡는 generic 정규식이나 function declaration 변경을 금지한다. 어떤 성공 authority도 주입하지 않는다. 정상 실제 비용 측정은 별도 관찰 실행으로 남긴다.

metadata 할당 전 청구 실패에서는 소유 map entry 증가가 없어야 한다. readonly 크기 sideband로 실패 전후·destroy 후 0을 검사하되 private source 내용은 출력하지 않는다. 성공 결과에 budget 통과 boolean을 넣어 query 권한으로 재사용하지 않는다.

## 6. 완료 경계

이번 신규 adapter 파일은 API 결과/span 계약만 다룬다. private query, glyph atomicity, 64 MiB/8M 공유, native 수명, used yearAt 최종 gate를 아직 검증하지 않는다. 총괄 missing-export RED 확인·선 테스트 커밋 뒤 구현하며, 이후 위 native 항목의 실제 전제를 충족한 새 선 테스트를 순차 고정한다. 공개 가상 성공은 실제 25건 정상 경로 대조·공식 검토·최종 CI를 대체하지 않는다.
