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

현재는 설계와 선검증 단계이며 제품에 적용하지 않았다.
