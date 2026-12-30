# Absolute root의 합성 reset 생략 설계

공개 `native-transform-recipe.ts`의 현재 구현을 기준으로 한 조건부 승인 설계다. 제품·테스트 변경 및 native 실행 증거는 아니다. 실제 자료의 성공이나 전체 예산 해결을 주장하지 않는다.

구현 보류: 총괄의 공개 fullform 실측에서 replay root는 relative transform 11,471회, empty 6회, absolute 0회였다. 따라서 이 설계의 합성 reset 생략은 해당 실행의 비용을 개선하지 않는다. 이는 총괄 전달 결과이며 본 문서 담당자가 native 실행을 재검증한 결과는 아니다.

## 의미와 최소 범위

private recipe의 가장 오래된 node가 `setTransform` 또는 `resetTransform`이면 그 원본 native 호출 자체가 이전 target CTM을 대체한다. 따라서 replay 앞에 추가한 **합성** reset 한 번만 제거할 수 있다. 원본 absolute 호출(인자 없는 setTransform 포함), 이후 상대 호출, 인자와 순서는 모두 보존한다. 상대 root 및 null recipe에는 합성 reset을 유지한다. matrix tuple을 setTransform 인자로 바꾸거나 중간 원본 호출을 합치는 안은 제외한다.

이는 native 원본 이력의 축소가 아니다. 단, 제거한 합성 호출의 source postcheck가 담당하던 첫 원본 호출 전 검사를 잃어서는 안 된다. 현재 target discovery 뒤 full check와 registration 검사가 그 자리에 남으므로 아래 mapping을 그대로 지키면 조건을 충족한다.

## 코드 mapping과 비용

경로: `lib/trace/record-extract/native-transform-recipe.ts`.

| 현재 위치 | 필요한 변경 또는 유지 |
| --- | --- |
| 19–26 Node | private `startsAbsolute: boolean` 추가. 외부 DTO·token에 노출하거나 외부 flag를 받지 않는다. |
| 320–350 wrapper 준비 | 새 scalar 판단/읽기 작업을 기존 visit 예약에 명시적으로 추가하여 작업 전에 청구한다. node마다 기존 `256 + args.length * 8`에 **8 bytes를 추가**하고 생성 전에 예약한다. 기존 envelope 안에 숨기지 않는다. |
| 372–380 node 생성 | `startsAbsolute = absolute ? true : (t.current?.startsAbsolute ?? false)`. 기존 absolute 판정을 재사용하면 비교를 중복 실행하지 않는다. 새 branch/parent flag 읽기 및 저장 비용은 명시한 accounting vocabulary로 청구한다. root를 찾는 추가 순회나 최초 node를 다시 검사하는 추정은 하지 않는다. |
| 260–275 save/restore | 기존 node 참조를 저장·복원한다. node flag는 생성 뒤 불변이며 stack에서 복원된 경로의 값을 그대로 재사용한다. absolute가 새 root를 만드는 기존 previous=null/depth=1 규칙을 유지한다. |
| 472–494 replay 예약 | private flag 읽기조차 선청구한다. flag 확인 후 `commandCount = depth + (startsAbsolute ? 0 : 1)`로 실제 호출 수를 정한다. 기존 cost의 `(depth + 1) * (full + 2)`만 commandCount 항으로 교체하고, 새 metadata 판정 비용을 별도 더한다. depth/path·arguments·target descriptors·final CTM 비용은 줄이지 않는다. |
| 501–509 | 같은 replay 임시 메모리 예약과 원본 path 전체 수집을 유지한다. root 확인용 두 번째 순회는 없다. |
| 513–524 | target discovery 후 `t.check(); registration();` 유지. 합성 reset만 조건부 실행하고 모든 원본 path 호출은 기존 call을 통한다. 각 native 호출 뒤 full check와 registration 유지. |
| 525–547 | 최종 target CTM exact 비교, source pure, target registration/descriptor 검사, 실패 latch/revoke, 임시 메모리 refund와 busy 해제 모두 유지한다. |

replay 선청구는 순환 계산을 피해야 한다. 먼저 limits admission 후 고정 metadata 준비 비용을 local ceiling과 shared visits 양쪽에 청구하고 flag를 읽는다. 다음으로 전체 비용을 계산하여 **metadata 비용을 포함한 합계**를 ceiling과 비교하고, shared에는 아직 청구하지 않은 나머지만 청구한다. 반환 visits도 그 합계다. 준비 비용의 이중 청구·무료 읽기·실패 시 visits 환불은 금지한다. 기존 비용 항의 임의 삭제나 별도 8M 풀 추가도 금지한다. source 생성 비용은 오히려 새 scalar/8-byte만큼 증가하며, replay 절감은 실제 제거한 한 native boundary와 그 postcheck/registration뿐이다.

## 선회귀의 최소 조건

1. 원본 setTransform(6인자/0인자), resetTransform root 각각에서 literal native 호출 trace가 **원본 호출 전부**와 일치하며 앞의 추가 reset만 없는지 확인한다. 비identity target에서 exact 최종 CTM도 검사한다. 고정 bounded budget은 기존 합성 reset 비용으로 RED, 새 경로로 PASS여야 하며 통과 stats를 그대로 oracle로 복사하지 않는다.
2. 상대 root와 null recipe는 합성 reset이 남는다. absolute→상대 chain, 상대→absolute로 root 교체, save/restore로 absolute·relative·null 경로를 오가는 경우를 포함한다. flag의 현재 global 값 대신 캡처된 recipe node의 값을 쓰는지 확인한다.
3. target discovery가 source를 변조/해제하거나 target을 등록하는 음성에서 **첫 원본 호출 전에** 거부한다. 원본 호출 사이의 source CTM/descriptor/lifetime 변조, 마지막 source check가 target을 바꾸는 경우, final descriptor 변조도 기존처럼 거부한다. 합성 reset 삭제를 이유로 native 원본 경계를 생략하지 않는다.
4. 정확 8-byte 추가 node 예약의 직전/정확 경계, metadata 준비 visits 부족, command remainder 부족, node/depth 기존 상한, reentry와 dispose의 retained-byte 반환을 확인한다. 준비 청구 후 실패도 원래 LIMIT 및 cleanup 계약을 유지해야 한다. 기존 순수/native transform 회귀를 유지한다.

숫자 비용 감소만으로 동등성을 판단하지 않는다. 원본 호출 trace·각 guard의 거부 시점·최종 exact CTM 및 공유 예산의 실제 청구가 함께 맞아야 이 최소 최적화를 수용할 수 있다.
