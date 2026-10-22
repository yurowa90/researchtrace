# 후보가 없는 numeric composition 계획의 단계 분리

기준: `623a388`. 설계만 동결하며 제품·테스트 수정이나 실행 증거는 아니다. bridge에서 planner 호출 자체를 생략하는 안은 폐기한다. 아래 분리는 가능하다. 단, 모든 입력의 기존 검증을 끝낸 뒤에만 빈 결과를 반환한다.

## 최소 변경과 동등성

`planTextCompositions`가 검증·복사한 원래 paint 순서를 유지한다. 연속한 두 paint가 모두 `kind === "text-fill" && sourceSlot.state.mode === 0`인 곳이 있는지만 보수적으로 기록한다. 원본 배열에서 이웃이어야 하며 mode0 paint만 추려서 이웃을 만들지 않는다. 후보를 발견해도 나머지 입력 검증을 중단하지 않는다.

이 조건은 실제 pair의 필요조건이다. 기존 `safe`는 mode0 text-fill만 허용하고, 최종 pairs는 `i, i+1` 두 endpoint가 모두 invalid가 아닐 때만 생성한다. 따라서 위 이웃이 하나도 없으면 pairs와 eligiblePaintIds는 모두 빈 배열이다. mode0 fill이 0개 또는 1개인 경우도 포함된다. 반대 방향은 주장하지 않는다. 이웃이 있더라도 signature·slot·overlap 등으로 실제 pair가 없을 수 있으므로 기존 전체 계산을 수행한다. unsafe fill까지 후보로 세어도 안전한 보수적 오탐일 뿐이다.

## 현재 코드 대응표

경로는 `lib/trace/record-extract/text-composition-plan.ts`, 행은 기준 HEAD 기준이다.

| 현재 위치 | 새 단계와 보존 조건 |
| --- | --- |
| 38–91 | limits, policy, own data descriptor, plain prototype, width/height/area, raw array와 100K 상한을 그대로 첫 단계에서 검사한다. 0 budget 거부도 유지한다. |
| 93–99 | `area * 13`과 네 dense 배열만 후보 판정 뒤로 이동한다. 최소안은 `n * 128` envelope 및 invalid 배열을 검증 전에 유지하고 privateCount 할당만 후보 분기로 옮긴다. envelope를 쪼개 줄이는 추가 최적화는 하지 않는다. |
| 100–231 | object/string/array/slot/state projection 전체 유지. signature 65536, fontRef 200, TJ 50000, 행렬·벡터 길이, optional end, finite number, typed array 실제 brand/prototype, own descriptor, pixel 정수·범위·엄격 증가를 생략하지 않는다. |
| 237–277, 278–346 | 모든 paint의 ID 중복·정수·kind·glyph ordinal, C⊆S/O⊆C/F⊆C, slot/state 의미 검증을 끝낸다. terminal cursor guard도 그대로다. |
| 348–378 | safe/invalid 분류와 strict-slot support 범위 순회도 첫 단계에서 유지한다. source-faithful 선택 의미도 바꾸지 않는다. 검증된 현재·직전 paint에서 후보 boolean을 기록하되 추가 판단 작업은 step으로 청구한다. |
| 379–395 | 검증 loop에서 분리해 후보가 있을 때만 owned paints의 원래 순서로 실행한다. 새 바깥 순회 작업도 청구한다. seenText는 이 단계 시작에 한 번 false로 초기화하고 stroke/unsafe를 포함한 모든 text에서 닫는다. 기존 prefix history 생략만 유지한다. |
| 396–503 | 후보가 있으면 shared, equalState, privateCount, adjacency, overwrite, queue/closure, pairs/eligible 계산을 그대로 수행한다. 후보가 없으면 이 작업과 전용 할당을 실행하지 않는다. |
| 505–509 | 빈 분기도 같은 frozen result shape와 실제 누적 stats를 반환한다. 빈 pairs/eligible 및 result/stats의 고정 envelope를 할당 전에 청구한다(기존 결과의 64-byte envelope를 유지). 권한·native proof를 만들지 않는다. |

검증은 선언된 스키마의 기존 검증을 뜻한다. 기존에 무시하던 unknown field를 새로 모두 검사한다는 주장은 하지 않는다. raw 입력을 두 번째로 읽지 않고 첫 단계의 private projection만 후속 단계에서 사용한다.

## 예산과 거부 의미

실제로 제거하는 작업은 dense 초기화·history와 후속 후보/closure 계산이다. projection의 pixel당 두 청구 및 subset cursor의 실제 청구는 그대로 남긴다. 후보 확인·분리된 history 순회의 새 작업은 실행 전에 청구한다. 기본 8M visits/128MiB planner peak 및 bridge의 더 작은 잔여 예산을 올리거나 새 풀을 만들지 않는다. 이미 청구한 projection·metadata는 빈 결과라고 환불하지 않는다. 빈 결과 stats를 0으로 꾸미지 않는다.

첫 단계에서 projection과 dense allocation의 순서가 바뀌므로 동시에 malformed이고 예산도 부족한 입력의 첫 오류 순서는 달라질 수 있다. 충분한 예산에서 기존 malformed 거부 코드를 유지하고, 부족한 예산에서도 성공으로 바뀌지 않아야 한다. 후보가 있는 경로는 새 순회 비용 때문에 경계 예산에서 더 일찍 LIMIT가 날 수 있으므로 기존 bounded 양성을 확인해야 한다.

## 최소 선테스트 계약

1. **고정 낮은 peak의 실제 RED:** 1024×256, peak 64KiB, visits 100000의 공개 가상 입력으로 빈 paint, 단독 mode0 fill, mode2 fill/stroke, mode0–geometry–mode0를 각각 검사한다. supports는 작은 literal sorted pixel 배열이며 slot/state도 유효하다. 기존 코드는 upfront dense 3407872 bytes 때문에 LIMIT여야 한다. 새 코드는 검증을 끝내고 literal `pairs: [], eligiblePaintIds: []`를 반환해야 한다. 정확 peak를 구현에서 복사한 oracle로 삼지 않고 `0 < peak <= cap`, 실제 projection visits 하한을 확인한다. 후보가 없다는 이유로 예산 0을 허용하지 않는다.
2. **모든 side guard 음성:** 위 후보 없는 입력에 마지막 paint까지 포함하여 단일 변이를 적용한다. signature 초과, duplicate ID, 잘못된 kind/ordinal, getter descriptor, typed spoof, pixel 소수/범위 초과/중복/역순, C⊄S, O⊄C, F⊄C, slot 누락, matrix/origin/end 길이 오류, NaN, fontRef/TJ 상한, mode/alpha 범위 오류를 각각 충분한 예산에서 기존 거부 코드로 확인한다. 앞쪽 정상 paint만 보고 조기 반환하는 구현을 잡는다. getter 호출 횟수는 0이어야 한다.
3. **후보 경계와 literal 출력:** mode0 fill을 geometry 또는 stroke가 가로막으면 원래 이웃이 아니므로 빈 결과다. 반대로 실제 인접 mode0 pair는 기존의 구체적인 IDs/pixels 출력과 함께 유지한다. 그 뒤의 interleave/later nontext, 세 text 접촉, overwrite, clip/boundary, signature/state/cursor 불일치 및 closure 전파 음성을 유지한다. 모든 입력 검증 뒤의 빈 결과와 단순 실패 완화를 구별한다.
4. **기존 회귀:** planner 19, fused-validation 16, subset-fusion 20, prefix-history 18과 기존 bridge/native mode0·mode2 회귀를 총괄이 실행한다. 새 phase 순회 비용까지 포함한 실제 cap을 확인하며, 절약 stats 숫자만으로 의미 동등성을 주장하지 않는다. mandatory pixel projection 하한은 유지한다.

## bridge 경계

`two-pass-pixel-bridge.ts` 1805–1903의 mode2 witness 구성, 1911–1950의 planner 호출과 잔여 비용 연결, 양 pass 검증은 그대로 둔다. 2163에서 빈 eligible IDs는 composedFlags를 켜지 않는다. 별도 glyphGroupFlags와 기존 mode2 witness 검증을 제거하거나 composed 권한으로 합치지 않는다. 특히 C⊆S 및 signature 상한은 upstream native 생성만으로 대체되지 않으므로 반드시 planner 첫 단계에 남는다. 이 문서는 numeric optional 계획의 작업 감소만 설계하며 실제 입력 전체의 성공·native 검증 완료를 보증하지 않는다.
