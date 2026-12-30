# P8 동일 불투명 픽셀 복사본 공유 후보

기준 f5293c6. 설계 단계이며 제품·운영·한도 변경이 아니다. 입력은 현재 compact+selection+prefix+validation-only 후보 출력 `2d00dc8fa6887a27de4712270f759d4614a2a4992b1087f431a574f2fb21ac4b` 한 종류다. root 원본 planner pin `f21324781cb0bfb04a416f78aea99bf7fc481ee028abc7e5d772dec455583771`도 확인한다.

## 최소 변경

새 `scripts/p8-planner-opaque-sharing-candidate.mjs`의 `createPlannerOpaqueSharingCandidate({root, enabled=false})`를 별도 로컬 plugin으로 둔다. enabled factory에서 동일 compact factory에 네 플래그true를 전달해 실제 upstream을 재생성·pin검증한다. Vite plugin 순서는 compact 다음 sharing이며 둘다pre다. enabled는 canonical id/query/hash/단일 적용과 input===재생성upstream을 검사한다. 기본 off는 transform이undefined를 반환하고 manifest는 {enabled:false}뿐이며 파일을읽지않는다. rawSHA256=원본pin, inputSHA256=inverseSHA256=2d00..., outputSHA256=새출력, composedInverseSHA256=원본pin과두단계역변환edits를기록한다. 타입진단을확인한다. 기존 compact 후보나 제품 파일은 수정하지 않는다.

projectPaint·subset·slot·safe·strict-slot·마지막 mode0 step과 prefixOpen 갱신을 모두 마친 기존 retirePaint(p,prefixOpen) 안에서만 처리한다. `share = !whole && livePixels(p.opaqueOverwritePixels).length === livePixels(p.support).length`를 계산한다. 기존 clipped/clear 비용에 whole이면기존support+opaque, 아니면share일때만opaque소유비용을더해 단일amount로만든다. amount의안전정수·비음수·resident이하·R+amount안전정수 guard가모두성공한뒤, whole이면기존null처리, 아니면share일때opaque를support참조로바꾼다. clipped/clear처리와 resident-=amount/R+=amount는기존한곳에서한번만수행한다. 기존borrowed청구는유지한다. prefix whole은공유하지않는다. 빈목록0===0도포함하며 suffix에서32B를회수한다. alias여부를직접검사해길이만으로공유성공을추정하지않는다.

추가 입력 조회·픽셀 순회·새 배열·Map·refcount·hash·sort·원문 임의 결합을 도입하지 않는다. 결과의 픽셀값은 support에서 나오며 support는 변경하지 않는다. dense/band/밴드 행 선택은 기존 `available = cap - resident - D - R` 그대로 두어 추가 절감분도 원래 선택을 바꾸지 않는다. 이미 일어난 peak를 소급해서 낮추지 않는다. 이후 예약량이줄어 최종stats.peakBytes가낮아지는것과 기존LIMIT가새성공으로바뀌는것은허용하는자원영역확장이다. 같은cap에서 기존성공이면새성공이고 결과·visits·branch·rows가같으며 peak_new<=peak_previous여야한다. 정확히 한 paint인 입력의 peak만 공유전투영에서발생하므로동일해야한다. 여러 paint에서는 앞 paint 절감으로 뒤 투영 peak도 줄 수 있다.

## 값과 수명 근거

기존 모든 목록은 각각 유한·범위 안·strict ascending 검증을 마쳤고 subsets가 opaque⊆clipped⊆support를 증명한다. 같은 길이면 숫자열이 동일하다. ±0의 표현 차이는 가능하지만 opaque의 이후 소비는 counts 인덱스 또는 밴드의 비교·뺄셈·typed-array 인덱스뿐이다. 출력은 support→shared에서 만들어 support의 ±0을 유지한다. 이 관찰 범위를 일반 객체 동등성으로 확대하지 않는다.

prefix가 아닌 paint에서 기존 retirePaint(p,false)는 clipped/clear 두 독립 복사본만 해제한다. 이후 opaque와 support를 따로 환급하는 경로는 없으므로 공유 참조의 이중 환급이 없다. 기존 R 상한은 paint당4개 소유 목록이며 nonprefix의 새 회수는 최대3개이므로 범위를 늘리지 않는다. 자료/원문/borrowed 버퍼는 변경하지 않는다. 한 paint를 투영할 때 원래 임시 복사본과 해당 예약은 여전히 발생한다. 정확히 한 paint인 입력의 peak를 낮춘다는 주장은 하지 않는다.

## 선 테스트와 완료 기준

1. 고정 가상 text pair·비텍스트 suffix·혼합 prefix에서 공유 전후 결과(pairs/eligiblePaintIds)·visits·분기/밴드 행이 같고, 실제 별도 소유 저장소 절감량만 R에 추가되는지 독립 계산한다. raw 미지원, baseline/current off의 exact 역변환을 확인한다.
2. support/opaque의 같은 길이지만 다른 값·중복·마지막 out-of-range·opaque가clipped밖인 입력은 충분한 cap에서 원래 검증 순서와 오류로 거부해야 한다. 새 절감으로 후속 자원 실패가 사라지는 경우까지 모든 최초 오류 동일성을 주장하지 않는다. 모든 입력 descriptor를 한 번씩 읽는 추적을 보존한다.
3. ±0 양방향·empty·ordinary64미만·compact64이상·16,777,216 경계·원본 Uint32Array/ordinary를 조합하고 caller 입력 불변을 확인한다.
빈 suffix 기존 ledger는 paint마다 +32B를 RED로 고정한다. single(0)의 R은64→96, empty first-text·empty suffix geometry·no-candidate early return도 포함한다.

4. subset/slot/strict-slot/mode0 마지막 실패 전에는 해당 paint 공유0, prefix는 기존whole 회수만1회, suffix 공유와clipped/clear회수 중복0을 검증한다.
5. 성공한 소유 예약을 독립 계산한다. D_new=D_previous, available_new=available_previous, R_new=R_previous+공유한 소유비용의 합, resident_new=resident_previous−그 합을 확인한다. 완료 paint마다 resident+D+R=raw resident이며 dense/band 선택과 rows는 같다. peak의 과거 최댓값은 소급 변경하지 않는다. 충분한 cap의 양쪽 결과 parity, 기존 cap에서만 줄어든 owned 사본으로 진행되는 비용 RED를 먼저 고정한다.
6. 공식 Opus가 거부 선 테스트를 제안·설계 검토 → 총괄 RED 실행·로컬 commit → 구현 → 관련 순수·타입·샌드박스 밖 가상 browser → 공식 최종 검토 → 승인된 실제1 재확인 순서다. 실제 통과 전25건 정상경로 확대를 하지 않는다.

## 별도 대안과 경계

글자 sourceSlot/state는 pair까지 쓰이며 객체·문자열의 nominal 청구를 임의 환급하지 않는다. tjBefore 소유 배열과 invalid text slot 배열은 별도 후보일 수 있으나 이번 공유 후보에 함께 넣지 않는다. 실자료나 관측 숫자를 외부 모델에 제공하지 않는다. 원격CI·push·병합·배포·운영 자료 변경 보류.
