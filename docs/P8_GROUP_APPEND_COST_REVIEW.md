# Captured group append의 역사 검사 비용 검토

공개 소스 읽기 전용 설계 판단이다. 제품·테스트 실행이나 대표 입력 성공 증거가 아니다. 총괄 전달 global composition16M 실패(15,999,654에479 추가)는 유지해야 할 한도 경계다. 이 문서는 상향을 제안하지 않는다.

**phase 정정:** 총괄 후속 계측은 pass0 805 paint 완료 뒤2M→6M, pass1 시작9,353,385, pass1 전체805 paint 완료 뒤11M에서16M 실패로 진행했다. 따라서 앞선 “본문 append 중 실패” 추정은 철회한다. mode2 그룹81이며, 현재 우선 조사 대상은 모든 paint 이후 witness finish/control/omission replay다. 아래 append 검토는 별도 조건부 후보일 뿐 현재 병목 해결안이 아니다. 알고리즘 변경은 아직 확정하지 않는다.

## 우선 조사: witness finish의 반복 replay

현재 `page-support.ts:3187–3264`는 finish 첫 deep guard→final full-D read→reset→전체 members control replay→control full-D read/동등성·opacity 검사 후, 각 group마다 reset→해당 group 멤버를 제외한 나머지 전체 members replay→group.box read를 실행한다. **group마다 full-frame read를 반복한다고 표현하면 부정확하다.** reset은 full-page B 복원을 수행하고, omission 결과 읽기는 group.box이며 원본 paint replay는 나머지 전체 이력이다.

control+omission의 replay 횟수는 `N + Σg(N-|g.members|)`다. 각 replay3100–3125의 clip별·paint-state별 copyTransform은 원래 native recipe path 전체를 다시 실행한다. 따라서 N과 group 수뿐 아니라 각 path depth·clip 수가 비용에 기여한다. 단순 membership 비교만 개선해도 native 경계 비용은 남는다.

다음 공개 관측은 begin/control replay/word compare/각 omission reset·replay·read를 phase로 구분하고, phase별 nativeTransform 방문 증분·원본 command 수·replay 횟수·pixel read bytes를 집계해야 한다. group id 내용이나 원문은 필요 없다. 삭제해도 되는 반복인지 판단하려면 각 omission이 다른 반사실적 그림이라는 점과 원래 순서·clip·합성·가림을 보존해야 한다. 서로 다른 omission을 같은 CTM이나 픽셀이라고 가정해 합치는 설계는 이 문서에서 제안하지 않는다.

선택지 위험만 기록한다. 완전한 실제 support가 인증되고 다른 group의 증거 영역에 영향을 줄 수 없음이 증명된다면 여러 group을 함께 생략한 frame 재사용을 검토할 여지는 있다. 현재 caller witnessPixels는 full support 증거가 아니므로 이를 근거로 batch하면 안 된다. first-pass support receipt를 second-pass capture에 적용하려면 실제 native recipe/CTM 이력·clip·font·bitmap 등의 정확한 private 결합이 필요하며, full-frame 픽셀 동등만으로 그 전이가 성립하지 않는다. 이를 새 capability로 구현하는 설계는 이번 범위 밖이다. second-pass alpha support를 독립 계산하는 대안도 group별 full-page scan이면 G×page 비용으로 local8M을 소진할 수 있다. 그 비용을 숨기거나 한도를 올려 해결하지 않는다.

## 확인한 비대칭과 비용의 한계

`page-support.ts:2375`의 group guard는 모든 members에 identity를 적용한다. identity(2342 부근)는 visit1, WeakMap/owner/nativeContext/크기 비교 및 capture.live를 수행한다. append2539–2555는 push 전 guard, 현재 identity/supported, push 뒤 guard(capture)를 호출한다. m번째 append에서 과거 멤버 live 검사가 반복되므로 전체 누적은 이차 증가한다.

반면 witness의 guard2998은 deep=false에서 현재 멤버만 live 검사하고 마지막에는 모든 과거 멤버의 pureIdentity를 검사한다. append3168의 두 호출만 이 모드를 사용하고 finish의 첫 guard는 deep다. 단순히 모든 역사 검사를 삭제한 선례가 아니다.

**global native 비용 절감은 아직 입증되지 않았다.** capture.live573은 createPageCapture의 check312를 호출하며, 이 check는 capture canvas 크기와 설치 descriptor를 검사한다. 여기에는 copyTransform/replayNativeTransform 호출이 없다. native replay는 syncFrom424/captureFrom444 등의 현재 캡처 경로에서 발생한다. 따라서 제공된 native-transform→signature/capture→append stack만으로 역사 live 순회가479 native 방문을 반복 소비한다고 단정할 수 없다. 삭제한 역사 identity visit를 pureIdentity visit로 대체하면 group local visits도 거의 줄지 않을 수 있다. 먼저 원본 stack의 실제 호출 위치와 비용 장부를 분리해야 한다.

## 안전성 판단

**모든 group append에 일괄 defer를 적용하는 안은 현재 근거로 승인하지 않는다.** 서로 다른 capture lease라도 같은 owner/nativeContext/크기를 가진 멤버가 들어올 수 있다. 과거 lease descriptor를 바꾸고 append 뒤 finish 전에 복구하면, 기존 append deep 검사는 실패하지만 defer+finish 검사만으로는 그 변조 구간을 놓칠 수 있다. witness에서 이미 선택한 정책을 group의 기존 시간순서 계약에 자동 이식하지 않는다.

더 좁은 후보는 **같은 capture lease의 중복 live 검사만 줄이는 것**이다. 공개 코드에는 createPageCapture282에서 한 번 생성한 `active` closure가 있고 각 Capture568–579가 같은 참조를 보관한다. 이 private 함수 참조의 동일성은 같은 lease 식별에 사용할 수 있다. 함수 실행 결과 boolean만 같다는 것은 동일 lease 증거가 아니다. 외부 DTO/id/nativeContext 동등으로 대체하지 않는다.

## 조건부 최소 알고리즘

1. append 입장 busy/phase/count/manifest 순서·정확 paint WeakMap 검사를 유지한다. 현재 capture에 identity와 supported를 적용한다. 현재의 stroke/Path/alpha/composite/filter/shadow 제약을 그대로 유지한다.
2. 최초 멤버의 private active 함수 참조를 기준으로 각 새 멤버의 active 참조를 선청구 후 비교한다. 다른 lease가 하나라도 등장하면 이후 append는 기존 deep guard를 유지하는 보수적 fallback이다. 같은 lease 판정만을 위해 역사 전체를 새로 순회하지 않는다. boolean 저장이 필요하면 기존 예산과 명시적 추가 메타데이터 비용을 정한다.
3. 같은 lease의 append에서만 현재 capture.live를 실행하여 공통 lease descriptor/크기를 검사하고, 현재 native matrix/dash/properties 및 owner/canvas/크기/color format 검사는 생략하지 않는다. append 전 현재 identity와 마지막 guard의 현재 identity를 모두 유지한다. 다른 원본 source/font/native guard나 copyTransform은 줄이지 않는다.
4. native getter가 dispose/reenter/다른 상태 변경을 일으킬 수 있으므로 guard 말미에 phase와 members/ranges/memberIds 존재 및 모든 멤버의 WeakMap/owner/context/크기/active를 pure 검사한다. 이 순회는 실제 visit 선청구한다. witness의 마지막 attributeSentinel에 해당하는 크기 확인과 그 이후 pure 폐기 검사가 group에도 필요하다. `guard(..., false)` 한 줄 교체만으로 이 보장이 생기지 않는다.
5. finish 첫 deep guard는 scratch 생성·B 복원·최종 read/replay보다 앞에 유지한다. finish 내부 deep guard/read 전후 검사, receipt access의 기존 모든 역사 검사, 실패 cleanup은 변경하지 않는다. full-D/범위 픽셀 비교와 원래 native 원본 경계도 유지한다.

이 안은 새 권한을 만들지 않는다. 다만 pure 후검사 추가와 현재 live 반복이 실제 비용을 늘릴 수도 있으므로, 구현 전 계측에서 이득이 없으면 보류해야 한다. 동일 lease 보장 없이 시간상 검사를 뒤로 미루는 더 큰 정책 변경은 이 최소안 밖이다.

## 선회귀 및 비용 관측 전제

- **비용 위치:** 공개 가상 다중 stroke group에서 append별 역사 identity 수, 현재 live 수, native-transform callback 소비량, group local visit 증가량을 별도로 관찰한다. before/after 첫 증가 stack과 source line만 기록하고 문자열·원문은 기록하지 않는다. 실제 native479 비용이 현재 capture 생성에만 있으면 이 최적화의 global16M 해결 전제는 미성립이다.
- **양성:** 같은 lease의 충분한 멤버, 원래 exact source/order/Path/CTM, opaque baseline 및 실제 group final/reference RGBA 동등을 갖춘 control에서 literal receipt 필드를 유지한다. 낮은 고정 예산 성공 RED는 실제 제거되는 비용 장부에만 설정한다. 함수 호출 개수만 줄고 청구 순회가 같으면 예산 RED를 억지로 만들지 않는다.
- **거부:** clone/foreign paint, 중복·역순·누락, 다른 nativeContext, unsupported stroke 상태, 현재 CTM/dash/properties 변조는 append에서 그대로 거부한다. 같은 lease descriptor 변조는 현재 live로 잡혀야 한다.
- **역사 lease 음성:** 동일 nativeContext지만 다른 capture lease를 구성하고 과거 lease의 descriptor를 변조한다. 기존 append 거부를 그대로 유지하며, append 뒤 복구해도 이미 실패한 관측은 되살아나지 않아야 한다. 이 사례는 일괄 defer 구현을 구별한다.
- **forwarding 음성:** 마지막 native getter에서 과거/현재 lease dispose, group dispose, 재진입 예외 삼키기, canvas 크기 변경을 각각 유발한다. append가 정상 반환하거나 finish 권한을 발급하면 실패다. finish 직전 변조와 receipt 발급 후 폐기도 기존 거부를 유지한다.
- **경계:** local8M/global16M/read/peak 그대로, 실제 추가 pure·same-lease 비교 방문 선청구, 부족 시 cleanup/receipt 미발급. 개선 후에도 전체 finish 및 기존 marker/native 음성을 총괄이 실행해야 한다.

결론은 **비용 원인 추가 구분 후 동일 lease 중복 검사에 한정한 후보 검토 가능**이다. 과거 descriptor 검사를 무조건 finish로 미루는 것과 현재 native capture 비용을 삭제하는 것은 승인하지 않는다.
