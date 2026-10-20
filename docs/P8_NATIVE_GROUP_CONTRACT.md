# P8 고정 native 구성 그룹 관측

상태: 7f1ab39 공개 native17개 genuine capability RED 뒤 7c3ba6b 구현, dffa1a7 접근 수명2개 RED 뒤 88e99c2 보완. 총괄 신규19+인접73=92/92 PASS·서버3,211/3,211 PASS, Astra 후속1에서 초기 P2 해결·새 차단 없음이다. source/marker 연결은 미구현이다. marker 허용·실제25건 대조 완료가 아니다.

## 목적

사용자가 요구한 각 글자의 실제 기여 보존과 전체 원문 재현을 유지한다. 정상적인 표 경계·대각선 교차는 고정 source 구성원의 합성 결과로 검증한다. 비문자 최초 paint의 모든 픽셀 성분이 무약화 상태여야 한다는 과잉 조건으로 정상 PDF를 영구 차단하지 않는다. source 도형·공란·glyph·가림 이력·최종 전체 RGBA 검사는 별도로 유지한다.

## 최소 관측 API 초안

```ts
beginCapturedGroupObservation({
  owner, firstPaint, context,
  memberIds, // 최초 호출 전에 고정한 paint ID 순서; 이후 추가 불가
  ranges, // 정렬·비중첩·행 안의 실제 픽셀 span
  limits: { readBytes, peakBytes, visits },
})
// append(currentPaint): 다음 member의 실제 native 호출 직전
// finish(): 마지막 member의 실제 native 호출 직후
// stats(), dispose()
```

각 member의 현재 pass capture는 그 사건 직전에만 만들어지므로 미래 token 배열을 미리 요구하지 않는다. begin에서 첫 capture와 전체 ID 계획·범위를 검사·복사하고 이후 append는 다음 ID의 정확한 owner/context/live/native state를 확인한다. 이전 capture는 identity/live를 재검사하며 이전 state를 현재 context와 비교하지 않는다. 기존 bridge의 두 pass source/native 대조와 실제 호출 1회 검증을 이 API가 대신하지 않는다.

최초 B의 ROI만 private하게 보관한다. finish는 원래 크기·원점의 native scratch 하나에 ROI B를 seed하고, 등록한 capture를 순서대로 재생한다. 각 capture는 독립 save/restore 범위에서 자기 clip과 전체 state를 정확히 복원해야 한다. 기존 active-save spacing·동일값 setter cache의 native 정규화 문제를 다시 도입하지 않는다. 현재 실제 종료 ROI와 replay ROI의 모든 RGBA byte를 비교한다. 초기 범위는 불투명 sRGB/unorm8, 고정 solid stroke, source-over, filter·shadow 없음이다. image·text·pattern·gradient·비국소 합성은 이 첫 helper에서 지원하지 않는다.

성공 receipt는 live 원객체에 묶인 `rgbaEqual=true`, `observedPixels`, `memberCount`, `outsideRegion="unknown"`만 제공한다. raw frame·marker 허용·경계 존재·source 사건 완전성·중간 이력 무간섭을 인증하지 않는다. 순서 변경·누락·외부 capture·state mismatch·조기/중복 finish·취소·재진입·폐기는 실패/영구 revoke이며 실제 canvas는 변경하지 않는다.

## 비용 초안과 검증 경계

W×H 전체 page, A ROI 픽셀, R span, N member에 대해 첫 읽기·할당 전에 실제 canvas borrow 4WH, scratch 4WH, ROI 작업 배열 16A, span 32R, member 256N, 고정4096 bytes를 보수적으로 예약하는 초안이다. 256N은 기존 capture에 대한 고정 association의 논리 비용이며 가변 path/clip 자료의 전체 비용을 이 상수로 대체하지 않는다. capture 원소유자가 이미 청구한 보유량과 helper의 신규 보유량을 bridge 전체 예산에서 구분·합산해야 한다. 읽기는 B/replay/실제 종료 각각4A로 총12A다. 방문·입력 탐색·replay도 누적 제한한다. 정확한 구현의 동시 보유량·native seed 임시 배열과 reentrancy를 선 테스트 및 검토에서 대조해야 한다. 전체 JS heap/RSS나 시간 상한으로 부르지 않는다.

## 성공해도 입증하지 못하는 것

검정 B 위 검정 group이나 서로 다른 member 색도 replay와 실제가 같을 수 있다. 이는 관측기의 정상 성공일 수 있으며 marker 존재·동일 색 정책은 별도다. 중간 erase를 되돌려 최종 ROI가 같아지는 것도 이 helper만으로 배제되지 않는다. bridge는 최초 구성원부터 고정 완료 시점 t*까지 모든 사건을 검사하고, 비구성원 간섭과 이후 접촉을 별도로 sticky 거부해야 한다.

후속 marker 연결은 source에 고정된 각 셀 경계 coverage·단일 대각선·native footprint/clip·색·실제 도형 존재·공란 registry·전체 glyph 비중첩/기여·독립 baseline 및 최종 페이지 RGBA를 함께 검증해야 한다. 실제 시작 B/reference 일치만으로 빠진 경계나 배경과 같은 색의 보이지 않는 도형을 허용하지 않는다. 이 설계는 실제 자료·저장·배포 또는 외부 AI 전송 범위를 넓히지 않는다.

## 현재 검증과 미해결 접근 수명

총괄 샌드박스 밖 macOS Chromium에서 정상 member별 clip/state·검정 B 무변화·다른 색의 독립 native 전제를 확인한 뒤 API 부재17RED를 재현했다. 구현 뒤 신규17개와 기존 backdrop/state/region73개 모두90PASS, 전체 서버3,211PASS다. Git 제외 근거는 `work/p8-review/captured-group-chief-red-20261020.log`, `captured-group-adjacent-chief-20261020.log`, `captured-group-node-chief-20261020.log`다.

독립 초기 검토의 P2는 완료 receipt getter의 access guard가 실행되는 동안 busy 잠금과 외부 호출 뒤 수명 재검사가 없다는 점이다. 원본 native 결과를 그대로 전달하는 one-shot getContextAttributes 계측에서 동일 getter 재진입 또는 observation.dispose() 후 정상 attributes 반환을 각각 재현하는 선 회귀를 추가한다. 정상90PASS만으로 접근 수명 보완을 완료했다고 기록하지 않는다. 실제25건 원문 대조·공식 Opus·최종 HEAD CI·병합 조건은 유지하며 배포하지 않는다.

접근 수명 선 회귀 dffa1a7은 총괄 실제19개17PASS/2RED였다. 원본 native attributes를 그대로 반환하는 one-shot hook에서 첫 단일 getter가 두 경우 모두 true를 반환했다. 88e99c2는 접근 잠금과 외부 호출 뒤 원객체/등록/phase·context 소유/크기·capture 수명 재검사를 추가했다. 총괄 수정 후92/92·전체 서버3,211/3,211 PASS, Astra 후속1은 초기 P2 해결·새 차단 없음이다. 근거는 `work/p8-review/captured-group-access-chief-red-20261020.log`, `captured-group-access-adjacent-chief-20261020.log`, `captured-group-access-node-chief-20261020.log`다. 공식 Opus나 최종 HEAD CI 성공을 뜻하지 않는다.
