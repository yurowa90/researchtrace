# Planner pixel validation 융합 선 테스트

2026-10-22. 공개 `P8_COMPOSITION_PLANNER_COST_AUDIT.md` 및 현재 `text-composition-plan.ts`를 대조한 독립 설계다. 새 순수 테스트만 작성하며 제품·기존 테스트·브라우저·실자료를 변경하거나 실행하지 않는다. 이 문서 작성 시 genuine RED 실행은 총괄 대기다.

## 선택한 최소 변경

네 pixel 배열 `support/clipped/opaqueOverwritePixels/fullyClearedPixels`의 **private projection과 안전정수·범위·엄격 오름차순 검증을 같은 순회에서 수행**한다. 현재 `array(...number,true)`가 끝난 뒤 `list()`가 private 배열을 다시 읽는다. 이 별도 list 순회만 없앤다. 세 subset cursor, source-slot 수치/행렬 projection, history 두 순회, opaque edge 판정, closure, 결과 복사/소유는 변경하지 않는다.

원소당 기존 projection loop와 scalar 검사의 두 `step()` 청구를 유지하는 보수적 후보다. 단지 step 호출을 지우거나 list 검사를 삭제하는 구현은 수용하지 않는다. descriptor에서 읽은 같은 scalar에 유한수·안전정수·`0 <= pixel < area`·`pixel > previous`를 모두 적용하고 private 배열에 저장해야 한다. 타입/순서 실패를 clamp·sort·deduplicate하거나 Uint32 coercion으로 교정하면 안 된다. 세 subset merge는 별도 후속 후보이며 이번 변경에 넣지 않는다.

## 유지해야 할 입력·비용 경계

- plain Array의 정확한 prototype, own length와 index data descriptor, hole/accessor 거부를 유지한다. caller getter/iterator를 실행하지 않는다.
- Uint32Array만 기존 intrinsic brand와 정확한 prototype으로 허용한다. subclass, Int32/Float64/DataView, 가짜 prototype/toStringTag는 거부한다. 입력을 빌리거나 reference 동일성으로 검증을 생략하지 않는다.
- private copy와 borrowed-envelope peak를 기존대로 **할당 전** 청구한다. typed/plain별 envelope 차이도 유지한다.
- 방문 한도는 최대 8,000,000이다. bridge의 기존 공유 장부에서 제공한 잔여를 그대로 받으며 새 독립 예산을 만들지 않는다. list 실제 순회가 없어지는 분량 이외의 기존 청구를 삭제하지 않는다.
- malformed 입력은 `PDF_TEXT_COMPOSITION_NOT_VERIFIED`, 비용 부족은 `PDF_RASTER_LIMIT`이며 부분 결과를 반환하지 않는다. 조기 정수/정렬 검사로 malformed+작은 잔여의 최초 오류 순서가 바뀔 수 있으므로 혼합 실패의 옛 위치까지 고정하지 않는다. 충분한 예산에서 malformed 원인과 정상 입력의 비용 부족을 분리한다.
- numeric 후보 계획은 source/native/reader 승인 근거가 아니다. source-faithful에서도 다른 검증을 약화하지 않는다.

## 새 선 테스트의 독립 oracle

파일: `tests/trace-extract-p8-planner-fused-validation.test.mjs`.

| 테스트 | 고정 기대와 구분 |
| --- | --- |
| 3-pixel 정상 | paint IDs 41→7, 공유 pixel 2 하나, eligible [41,7]. 큰 비용 사례보다 먼저 실제 기본 후보가 가능한지 확인 |
| 850,000-pixel / 고정 8M | 1024×1024 page, 첫 text support `[0..849999]`, 둘째 `[849999,850000]`, 두 source slot은 정확 연속. literal 공유 pixel 849999 하나. plain/Uint32 모두 동일. 기존 약 10L 경로는 8M 내 불가, list 2L 제거 후보는 약 8L+고정비로 가능해야 함 |
| 32,768-pixel / 고정 잔여 300,000 | 먼저 같은 입력의 8M 정상 결과 pixel 32767을 확인한 후, 미리 정한 300,000을 적용. 기존 결과에 맞춰 한도를 조절하지 않음. bridge 잔여 자체를 늘리는 테스트가 아님 |
| 실제 경계 | 작은 정상 입력에서 관측한 stats.visits/peakBytes 그대로 성공, 각각 1 적으면 LIMIT. 자기보고 경계 일관성 검사이며 독립 반복 제거 증거라고 부르지 않음 |
| 최상한 | visits 8,000,001 거부, 0은 LIMIT. 한도 상향을 통과 조건으로 삼지 않음 |
| 네 배열 음성 | 비정수/음수/NaN/Infinity/page 밖/unsafe integer/중복/역순, accessor/hole/typed spoof를 독립 검사 |
| 세 subset | clipped⊆support, overwrite⊆clipped, clear⊆clipped 각각 누락 및 동일 길이 다른 membership 거부. 서로 대체할 수 없음 |
| 후속 history | shared pixel을 뒤 nontext가 건드리거나 세 번째 text가 점유하면 pairs/eligible 둘 다 빈 배열 |
| 결과 소유 | unknown getter/iterator를 호출하지 않고 caller 배열 mutation 후에도 literal pair 보존, 결과와 중첩 배열 frozen |

8M 큰 양성의 stats 하한 6,800,000, 잔여 양성의 하한 262,144는 기존에 남기는 projection 두 청구·subset·history 작업의 보수적 하한이다. 상한만 맞추려고 scalar 비용까지 지우는 구현을 검출하기 위한 것이다. exact runtime stats를 테스트 알고리즘으로 재구현하지 않는다. 출력 기대는 literal ID/pixel이며 `plan()` 결과를 다른 `plan()`의 의미 oracle로 삼지 않는다. typed/plain 각각 작은 premise 이후 큰 bounded assertion으로 진행한다.

## 실행·검토 순서와 미검증

총괄이 다음 명령으로 네 bounded 성공 테스트의 genuine LIMIT RED와 나머지 음성/소유/한도 전제를 구별한다. 전제 실패가 있으면 먼저 테스트 결함인지 확인하고 그 상태를 최적화 RED로 세지 않는다.

```sh
node --import ./tests/register.mjs --test tests/trace-extract-p8-planner-fused-validation.test.mjs
```

선 테스트 동결·RED 커밋 뒤 제품 구현은 pixel projection/list 융합만 한다. 최초 독립 정적검토에서 (1) list 실제 순회 제거, (2) 같은 원소 scalar 검사 보존, (3) 두 projection 청구 및 모든 잔여 순회 청구, (4) 선 peak 예약과 private copy를 확인한다. stats만 줄어든 구현은 거부한다. 필요하면 알려진 원본 루프에 읽기 전용 계측을 붙여 descriptor projection/list/subset/history 원소 방문을 구분한다. generic 정규식으로 reject/fail 선언을 건드리지 않는다.

본 테스트는 wall time, 실제 문서 비용, native bridge 후속 witness 잔여, 전체 문서 성공을 보장하지 않는다. 작은 잔여 300,000은 공개 numeric 설계 조건이며 실자료에서 읽은 값이 아니다. 순수 planner 성공 후에도 bridge 공유 비용·정상 native·25건 정상 경로·공식 검토·최종 CI는 각각 남는다.
