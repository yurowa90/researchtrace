# P8 clipped-only 저장 경계 보완 후보

기준:9405283. 실제 대표1건은 정상 추출에 실패했고, 별도 metadata 진단에서 local witness 방문8M 한도 소진을 확인했다. 이 문서는 원문 대조 완료나 운영 적용을 뜻하지 않는다.

## 문제와 보류한 안

`recordLeaf`의 첫 `visit()`와 `store`의 다음 `visit()` 사이에는 `results[pass][index]` 조회가 있다. 현재 결과 컨테이너는 동적 `Array.from`과 `map`으로 만든다. accounting callback이 이를 바꾸면 Proxy·getter가 있는 결과를 공급할 수 있으므로 중간 조회를 순수하다고 가정할 수 없다. 두 검사를 그대로 합치는 안은 독립 검토에서 보류했다.

## 최소 후보와 불변식

1. clipped-only 결과는 동적 배열 생성 대신 직접 만든 `{ __proto__: null }` ordinary object의 private 인덱스 table에 보관한다. 공개 full-support 경로는 기존 결과 생성과 네 채널을 유지한다.
2. 초기화는 기존 관측 `try` 안에서 한다. 내부 정수 인덱스로 own data slot을 만들고 모든 leaf 실행 전에 완성한다. 이후 slot은 교체·삭제하지 않는다.
3. table과 이를 반환하는 closure를 외부 callback·메서드·receipt에 넘기지 않는다. 외부에 나중 제공되는 것은 개별 숫자 배열이며 table 자체가 아니다.
4. 해당 순수 조회에 한해서 기존 작업 두 단위는 `visit(2)`로 먼저 청구한다. 실제 제거하는 것은 accounting 호출 한 번과 그 호출에 필요한 active-lease 순회 한 번이다. 실제 lease 수는 내부 Map 크기이며 paint 수와 동일하다고 가정하지 않는다.
5. 픽셀의 `reserve(8)`·retained 증가·동적 `push`·이후 native/callback 수명 검사와 최종 closed guard는 유지한다. `push`·숫자-index setter·`Math.max`를 순수 연산으로 간주하지 않는다.

## 예약과 정리

- 기존128+64N association envelope는 capture/token 참조를 위한 것이다. 새 저장소 비용이 여기에 포함됐다고 재해석하지 않는다.
- 임시 table header64B와 slot당8B를 생성 전에 별도로 예약한다. 숫자 출력 배열 header64B도 배열 생성 전에 별도 예약하고 receipt 수명 동안 retained에 포함한다. 픽셀당8B는 기존과 같다. 이는 논리 소유 비용이며 정확한 JS heap 크기 주장이 아니다.
- 최종 paints가 출력 배열을 소유한 뒤 table 참조를 버리고 임시 예약만 반환한다. 출력 header·숫자 저장소는 receipt 폐기까지 유지한다. 초기화·native 읽기·callback·publication 실패에서도 table 참조 해제와 임시 예약 반환이 빠지거나 중복되지 않아야 한다.
- private table이 밖으로 유출되지 않는다는 보장과 출력 배열을 외부 callback이 보관하지 못한다는 보장은 다르다. 후자를 이 변경으로 주장하지 않는다.

## 구현 전·후 검증

- 독립 선테스트의 genuine RED를 총괄 native 브라우저에서 확인하고 선커밋한 뒤 구현한다.
- clipped 결과 생성의 동적 Array.from/map 우회 반례와 table own-slot의 상속 accessor 배제를 확인한다. 다른 초기화 단계에서 실패한 것을 전용 table 검증으로 세지 않는다.
- header/slot 예약 부족과 초기 callback throw·dispose·reentry는 native 관측·부분 receipt 전에 거부한다. 동적 push의 폐기·재진입도 기존 guard로 거부해야 한다.
- 공개 native oracle·결과 인증·읽기·재생이 같고 callback/방문량이 실제 감소하는지 비교한다. nonclipped 경로와 기존 witness 통합 회귀도 유지한다.
- 이 후보는 read 절감이나 실제 문서 성공을 보장하지 않는다. 실제 정상 경로·25건 원문 필드 대조·공식 Opus 최종 검토·정확한 최종 HEAD CI는 별도 필수 조건이다. 병합·배포·운영 자료 변경·유료 전환은 하지 않는다.

## 분리 후보의 구현·검증 결과 (2026-10-23 ·842f3fd)

- 최초5개 native 선검증은3 PASS/2 genuine RED였다.698da53에 먼저 기록한 뒤 구현했다. 상속 숫자 접근자 검증1개를 보강했고, 최초 private alpha 통합5개와 함께11/11 PASS를 확인했다.
- 구현의 최초 Astra 독립 정적 검토는 범위 한정 PASS다. 총괄 샌드박스 밖 로컬 확장321/321 PASS·skip0을 확인했다. 이후 Math.max 예약 예외2개·초기 callback 실패3개를 추가한 대상 파일11/11도 통과했다. 추가5개는 확장321개 실행 뒤의 별도 검사이며 최종 전체 E2E나 공식 Opus·CI 성공이 아니다.
- 공개 대표2-paint에서 stored pixels122·read16,384bytes/2회·draw2회는 같고, callback366→244·visits5,547→5,429다. 새 비용을 명시했으므로 retained1,232→1,360bytes·peak17,616→17,824bytes로 늘었다. 이를 비용 감소라고 표현하지 않는다.
- 실제 대표1건 정상 읽기는 여전히accepted0/refused1(PDF_TEXT), 성적·출결·활동0이다. 원본hash일치·코드불변·외부요청0·쓰기0·pageError0을 유지했다.25건 필드 대조는 미완료다.
- 별도 내용 없는 진단은 private clipped support162 paints의read/close30,726회·read2,896,304bytes에서 local witness visits7,999,954 +다음163이8M를 넘음을 확인했다. 실제lease 수는1,closingVisits는160이며 paint 수162를 lease 수로 대체하면 안 된다. 당시shared read535,674,868bytes다. 이 계측은 인메모리 코드에 숫자 관측을 더하므로 정상 추출 성공 증거가 아니다.
- 다음 독립 후보는 private >128 bounded 관측에서 공통 mask의 직접 leaf cutoff를 쓰지 않고 더 좁게 분할하는 정책이다. 매 read의 원본 검증은 유지한다. 같은 위치·섞인 위치에서는 오히려 비용이 늘 수 있어 별도 native 대조와 한도 거부를 확인해야 한다. scalar run 보완은 설계만 검토했으며 아직 구현하지 않았다.

이 구현은 분리 후보에만 있다. 부모/main 병합·운영 적용·배포는 하지 않았다.

## Private 분할 정책 보완 (2026-10-23 ·8679da6)

직접 leaf cutoff에 `!clippedOnly` 한 조건을 추가했다. 실제 producer의128 이하 adaptive와 공개 full-support cutoff/frontier는 그대로이며,128 초과 private bounded만 더 좁게 분할한다. native·read·visit·peak와 원본 guard는 모두 원래대로 청구한다. 같은 위치의 반복 paint에서는 오히려 비쌀 수 있으며 실패 후 이전 전략으로 재시도하지 않는다.

- 별도 old-cutoff control은 정확히 해당 조건 하나만 복원하고 production graph의 정책은 변형하지 않는다. 공개 ordered grid162개는2 PASS/1 genuine RED 확인·6b43960 선커밋 뒤 구현했다. 이후 overlap/shuffled를 포함한5/5 및 최종 관련 native 확장331/331 PASS·skip0이다. 최초 정적 Astra 검토도 범위 한정 PASS다.
- 공개 ordered grid의 actual read236,206→21,646회·bytes4,152,928→529,248·visits41,765,640→4,297,668인 대신 native fill324→1,364회·peak328,716→424,204bytes였다. direct private helper의 무상한 계수 대조이며 실제 witness의8M 한도 통과 근거로 쓰지 않는다.
- overlap에서는 read1,468→2,908회·bytes188,464→212,784·visits367,871→794,067로 악화됐지만 결과·장부·폐기는 일치했다. shuffled는 정확한 oracle를 유지하며 고정100k 방문 한도에서99,999 사용 후 다음54 청구를 거부하고 후속 native 작업 없이 정리했다. 모든 배치의 개선을 주장하지 않는다.
- 실제 대표1건 정상 경로는 여전히PDF_TEXT로 거부돼 필드 대조가 없다. 별도 metadata 진단으로 이번에는 private local 방문 한도가 아니라 pass1 terminal full-frame 읽기의 공유 read 한도를 확인했다. 이미535,313,976bytes를 쓴 뒤2,003,960bytes를 요청해536,870,912 상한에서447,024bytes가 부족했다. marker는 성공 읽기 뒤 reset하며 오류가 terminal pass1에서 발생했음을 구분했다. 원본hash일치·코드불변·외부요청0·쓰기0·pageError0을 유지했다.
- 다음은 앞선 하위 작업에 전달하는 read 계획 한도에서 뒤의 필수 전체 프레임 읽기 최소량을 남기는 선검증이다. floor를 실제 소비로 미리 청구하거나 환급·credit으로 만들지 않고 원 global charge를 유지한다. 다른 후기 소비까지 완료를 보장하는 예약이라고 표현하지 않는다. 아직 구현하지 않았다.

실제25건 원문 필드 대조·공식 Opus 최종 검토·최종 HEAD CI는 미완료이며 병합·배포하지 않는다.
