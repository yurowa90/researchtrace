# Sparse finish 전용 추가 예약

설계 동결용 문서다. 제품·테스트 구현 또는 native 성공 기록이 아니다. 공개 정상 fixture의 총괄 계측은 sparse resident 2,281,172 + borrowed final 3,150,000 > pool 5,240,040으로 191,132 bytes 부족했다. bridge 전역 잔여가 이를 수용하는지는 별도 선테스트 전제다.

## 선택: 생성 시 고정한 finish accounting callback

`finish({ finalRGBA })`에 caller가 지정하는 `extraPeakBytes`, 성공 boolean, 임의 token을 받지 않는다. 대신 sparse 생성 입력에 선택적 `finishAccounting` 계약을 추가하는 안을 권고한다. 두 메서드는 `retainBytes(bytes): void`, `releaseBytes(bytes): void`이며 bridge가 자신의 기존 reserve/release를 닫은 함수로 제공한다. 정확 callback 참조를 생성 시 own data descriptor로 한 번 읽고 보관한다. accessor·누락·비함수는 거부하고 finish 때 입력 객체를 다시 읽지 않는다.

이는 일반 호출자에게 native 권한을 발급하는 API가 아니다. sparse 자체는 원래부터 비인증 숫자 검증기다. 일반 호출자가 가짜 accounting을 제공한 sparse 결과는 bridge 증거가 될 수 없다. bridge는 자신이 생성한 sparse 인스턴스와 자신의 closure만 사용하며 외부 sparse·callback·receipt를 주입받지 않는다. 이 경계가 유지되지 않는 경로가 발견되면 본 안을 중단하고 별도 private factory capability가 필요하다. exported 옵션을 단지 TypeScript private이라고 부르지 않는다.

callback 미제공 시 기존 fixed limits와 거부 시점은 유지한다. 제공 시에도 push용 peakBytes, readBytes, memberships, originVisits는 그대로이며 추가 공간은 finish의 borrowed final frame 비교에만 유효하다. 새 공간으로 push·origin 저장·다른 allocation을 허용하지 않는다.

## 단계별 알고리즘

1. **bridge 생성 시점**(`two-pass-pixel-bridge.ts:2061–2075`): 기존 sparsePool을 기존 resident에 reserve하고 동일한 limits로 sparse를 생성한다. callback은 별도 숫자 풀 없이 동일 전역 reserve/release를 사용한다. retain 전에 bridge check 및 해당 sparse의 finish 단계·중복 reservation 부재를 확인한다. 성공한 retain의 bytes를 private 상태에 기록한다. reserve 실패는 상태를 바꾸지 않고 원래 LIMIT를 전파한다.
2. **bridge finish 준비**(`:2090–2144`): pass1 종료의 helper 예약 해제, group/backdrop 해제, 두 pass/source 검증 및 전체 frame 비교를 그대로 수행한다. final frame은 기존 read에서 이미 전역 장부에 보유된다. sparse.finish 직전에만 private finish-stage를 연다. finally에서 닫는다. getter나 다른 caller가 그 단계를 열 수 없다.
3. **sparse 입장**(`sparse-pixel-provenance.ts:433–451`): open/finishing/cursor 검사, finalRGBA 속성 한 번 읽기, 각 외부 읽기 후 guard, read 비용 및 정확 길이 검사를 그대로 수행한다. 단순 null/undefined option은 추가 예약을 만들지 않는다. final 없으면 기존 경로다.
4. **정확 부족량 계산**: `extra = max(0, resident + length - limits.peakBytes)`를 안전한 비음수 정수로 검사한다. 0이면 callback을 호출하지 않는다. 양수이면 callback이 없을 때 기존 LIMIT다. 있을 때 기존 readonly fixed limit은 수정하지 않고 `retainBytes(extra)`를 먼저 호출한다. 성공 반환 뒤에만 local reservation lease를 성립시킨다. callback이 던진 LIMIT identity/종류를 기존 실패 규약대로 보존하며 부분 결과를 반환하지 않는다.
5. **callback 이후 검증**: 외부 callback이 dispose/재진입할 수 있으므로 open, finishing 및 latch를 다시 확인한다. 재진입 호출은 원래 실패를 latch하여 내부에서 예외를 삼켜도 바깥 finish가 성공하지 못하게 한다. 성공 retain 뒤 이 검사가 실패하면 extra를 정확히 한 번 release한다. 실패한 retain에는 release하지 않는다. callback의 계약은 원자적 retain(throw이면 예약 0), 비예외·비재진입 release다. 기존 native accounting과 같은 신뢰 경계이며 임의 callback 내부의 거짓 자원 보고까지 검증했다는 주장은 하지 않는다.
6. **비교 전용 local 예약**: `resident += length` 후 peak를 갱신한다. 이 한 번의 borrowed-frame 예약에 한해 검증한 `limits.peakBytes + extra`를 사용한다. 일반 reserve 함수와 fixed limit은 바꾸지 않는다. 기존 full-D packed 비교와 매 읽기 guard를 모두 수행한다. peak 통계는 실제 비교 중 resident를 그대로 보고하며 원래 fixed pool보다 커질 수 있다. 추가 공간이 생겼다고 read 또는 visits를 환급하지 않는다.
7. **해제**: 비교의 finally에서 local borrowed 길이를 정상 open 상태에 한해 반환한다(이미 revoke가 resident=0으로 만들었으면 재차 빼지 않음). 외부 extra lease는 local resident와 독립된 단일 소유자로 관리하여 성공·불일치·getter throw·dispose·재진입 모두에서 한 번만 반환한다. dispose가 callback 실행 도중 발생해도 성공 반환 뒤 acquired lease를 버리지 않는다. finish 결과를 만들기 전 extra는 해제되어야 한다. bridge outer cleanup은 이미 해제된 extra를 다시 반환하지 않는다.

## 동일 frame의 두 장부와 상한

bridge는 final frame을 이미 전역 resident에 보유하고 sparsePool도 별도로 예약했다. sparse 내부는 borrowed frame을 local peak에 포함한다. 본 안은 그 보수적인 중복 accounting을 제거하지 않는다. **부족한 extra만 전역에 추가 예약**하여 local pool 확장을 전역 장부로 뒷받침한다. full frame을 다시 전역 reserve하거나 sparsePool 전체를 다시 청구하지 않는다. 따라서 실제 메모리를 덜 센다는 근거 없는 alias credit도 없고, 기존 maxPeak 상한 상향도 없다. 대신 필요 이상으로 보수적일 수 있으며 전역 여유가 없으면 그대로 LIMIT다.

firstFrame 조기 반환은 이 최소안에서 제외한다. first.final 등의 같은 배열 참조 수명을 함께 끊지 않은 장부 반환은 허용하지 않는다. 기존 surviving assessments copy 예약은 finish 다음의 별도 전역 예약으로 유지한다.

## 선테스트와 거부 기준

- **공개 native 정상 RED**: 원래 두 frame의 실제 동등, manifest push 완료, composition 16M 이내, 기존 finish의 정확 191,132 부족을 전제한다. 동일 실행에서 finish 직전 전역 잔여가 extra 이상임을 확인해야 한다. 새 경로는 callback에서 정확 extra만 예약하고 full-D 비교 후 반환하며 기존 결과를 검증한다. 전역 여유가 부족하면 이 안의 성공 전제가 성립하지 않은 것이다.
- **standalone 유지**: callback 없는 기존 borrowed-frame peak/read 거부, final property 한 번 읽기, 변조/reentry/dispose 회귀를 그대로 유지한다. 기존 fixed peak에 맞는 입력은 callback 호출 0회다.
- **경계**: 전역 잔여 exact extra는 성공, extra−1은 비교 전 LIMIT. read 부족은 retain 전에 LIMIT. callback retain throw는 release 0회; 성공 후 final mismatch/읽기 throw/dispose는 release 1회. 숫자 allowance나 clone token으로 bridge reservation을 우회할 경로가 없어야 한다.
- **재진입**: retain 안에서 finish/push/dispose를 시도하고 예외를 삼키는 음성도 바깥 성공을 막는다. 실패 후 재호출 및 반환된 옛 결과 접근은 기존 수명 정책대로 거부한다. bridge stage 밖 retain, 이중 retain 및 잘못된 release 금액은 거부한다.
- **장부**: reserve 직전/직후 및 release 이후 실제 bridge resident를 관찰하여 extra만 증감하고 sparsePool·final frame·helper 반환이 중복되지 않음을 확인한다. sparse stats peak는 비교 시 실제 local peak를 보고한다. 정상 종료/abort/LIMIT 모두 retained cleanup을 확인한다.

이 설계는 finish 예약의 단계별 자원 계약만 보완한다. source/native/가림/clip/순서 판정이나 full-frame 비교는 줄이지 않는다. 선테스트 genuine RED와 구현 후 독립 검토 전에는 해결 완료로 취급하지 않는다.
