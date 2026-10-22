# P8 같은 pass witness 배치 · standalone 선테스트 설계

2026-10-23. 비용 연결7d92846 뒤 다음 구현 범위다. 실제 문서 추출 성공이나 bridge 통합 완료가 아니다.

## API와 보존 조건

`beginCapturedGroupWitnessObservation`에 own data `strategy?: "independent" | "same-pass-batched"`를 추가한다. 기본은 기존 independent다. caller가 제공한 support/인증 boolean/bbox는 받지 않는다. 기존 `limits.readBytes/peakBytes/visits`가 alpha 관측·계획·omission 전체의 한도이며 각각 기존512MiB/128MiB/8M 최대를 유지한다. 이 옵션은 성능 전략이며 원문·FontFace·native CTM/clip authority를 대체하지 않는다.

1. 모든 append 완료 뒤 기존 deep guard·actual final 읽기·전체 control replay·fullRGBA/opacity 대조를 그대로 수행한다.
2. control readback 참조와 불필요한 scratch를 해제한 다음, 정확한 현재 pass의 group text token으로 `observePageSupport`의 partition/adaptive를 실행한다. 원점 full-D 부모 alpha와 독립 leaf를 유지한다. alpha visits는 기존 witness visit에 연결한다.
3. private SupportReceipt가 현재 owner/크기와 정확 token→capture에 연결됐음을 확인한다. nonzero clipped support 합집합 S를 사용하며 opaqueOverwritePixels는 사용하지 않는다.
4. W⊆S를 실제 검사한다. 빈 S 또는 subset 미충족은 기존 singleton omission이다. 인증·수명·입력 오류를 fallback으로 삼키지 않는다.
5. source-over/locality를 확인하지 못한 paint가 있으면 기존 independent 경로를 유지한다. 확인된 그룹은 원래 순서의 next-fit으로 묶되 같은 batch의 전체 S가 교차하지 않아야 한다.
6. batch마다 B에서 복원해 모든 나머지 paint를 원래 순서·원 native guard로 재생한다. 각 group의 기존 box·W를 별도로 읽고 checked/different/status/outside를 원래 순서로 반환한다. 빈 support를 기여 없음으로 단정하지 않는다.
7. alpha receipt는 검증과 omission·결과 생성 동안 유지하고 성공/실패/dispose에서 정리한다. 소비 후 font·source 수명과 기존 receipt guard를 약화하지 않는다.

## 비용 계약

현재 bridge는 base witness read `12P+Σ4×group.box`를 선청구하고 종료에 정확 등식을 확인한다. peak도 기존20P+metadata만 예약한다. **이번 standalone 전략을 bridge에 바로 켜지 않는다.** bridge의 추가 read/peak admission·정산은 별도 통합 범위이며, 기존 예약에 alpha 비용이 들어 있다고 가정하지 않는다.

standalone에서는 전체 limits 안에서 base 실제 읽기+alpha 실제 읽기를 통계로 보고한다. alpha 작업 전 잔여 read limit을 배정하고 native read 전에 해당 한도 부족을 거부한다. alpha 동안 살아 있는 B/F/borrowed actual/metadata 및 남아 있는 scratch를 포함해 `liveWitnessBytes + supportPeak + plannerBytes`를 확인한다. support 보유 후 omission 단계의 retained support·planner·scratch·ROI readback도 동시 peak에 포함한다. 기존20P를 무조건 재사용 가능한 여유로 취급하지 않는다.

지원 배열/receipt·planner의 새 key/entry/행은 할당 전에 방문·메모리 비용을 청구한다. source recipe의 기존 공유 native 비용은 별도로 유지하고 support callback의 visits를 통계에서 재합산하지 않는다. next-fit의 현재 점유 집합은 키 연산 논리 계수 O(P+G)이며 엔진 내부 hash/GC/정렬의 실행시간 보장이 아니다. full support 합집합·W subset·교차·배정·정리까지 실제 방문 합계가 한도 안에 들어가야 한다.

## 공개 native 선테스트

256×128 canvas에 서로 떨어진32개 text group(각2개 paint)을 실제 native recipe로 캡처한다. 원 native M glyph alpha로 W를 준비한다. 기존 independent omission을 oracle로 fullRGBAEqual과 그룹별 모든 scalar를 대조하고, finish 중 실제 native fillText 호출을 계수한다. control+추가 alpha+omission을 모두 포함한 호출이 감소해야 새 기능 RED가 된다.

W가 자기 S 밖 다른 그룹을 가리키는 경우, 실제 support가 교차하는 경우, 뒤 흰 paint에 가린 경우, nonadditive 조건 미충족·빈 support·잘못된 전략을 대조한다. 정확 read/peak/visits 및1부족, source 폐기/resize/reentry와 cleanup도 확인한다. 독립 설계는 이 단계별 admission과 순절약을 입증하기 전 실제16M 병목 해결로 보고하지 말 것을 요구했다.

## 선제 독립 검토의 추가 조건

같은 capture/receipt는 FontFace 자원 안정성까지 인증하지 않는다. standalone 공개 회귀는 안정된 native/font 환경을 전제로 하며, 통합 adapter가 font/resource 안정성을 보장하지 못하면 scope3에서 batching을 선택하지 않는다. 기존 font/source guard를 유지한다. source/state 변조를 성능 fallback으로 숨기지 않는다.

alpha에는 뒤의 필수 ROI read 합계를 제외한 잔여만 넘긴다. support의 peak를 성공 후에만 확인해 선입장을 대체하지 않는다. control 참조뿐 아니라 scratch surface도 실제 해제한 뒤 alpha를 시작한다. 선행 native oracle 준비 비용은 fixture 준비로 분리하되 실제 전략의 alpha 비용은 순절약 계수에 모두 포함한다. 32그룹의 실제 nonzero support 비접촉을 native로 먼저 확인하고 폰트 크기/격자만으로 가정하지 않는다.

## 2026-10-23 총괄 로컬 검증 중간 결과

standalone 후보의 실제 Chromium 선테스트21개가21개 통과했다. alpha 실제 read 합계·visit callback debt·동시 peak 하한, 늦은 source 변조·reentry·receipt 정리까지 포함한다. 이것은 가상 회귀 결과이며 bridge 활성화나 실제25건 원문 대조 완료가 아니다. 기존 witness 회귀까지 넓힌 Chromium 검사96개도96개 통과했다(신규21개 포함). 제품 diff의 독립 검토는 진행 중이다.

총괄만 기존 동결 원문1건의 첫 pass support를 읽기 전용 진단했다.81그룹 모두 W subset이며 빈 support는 없었다. 첫 pass 지원 집합으로 계산한 next-fit은9묶음, first-fit은2묶음이었다. 이 집합은 두 번째 pass의 authority가 아니며 진단·비용 추정에만 사용한다. 정상 추출은 기존 composition16M 한도에서 PDF_TEXT로 거부됐으며 성적·출결·활동 결과는 생성되지 않았다. 원문·후보 소스 hash 불변, 외부 요청0·쓰기0·브라우저 오류0을 확인했다.

따라서 다음 통합 범위는 실제 read/visit 공유 예산과 추가 peak 선입장을 먼저 연결하고, bounded first-fit의 비용·실패 경로를 가상 선테스트로 검증한다. 단순 next-fit21개 성공을 실제 자료 성능 개선으로 치환하지 않는다. 한도 인상·실패 삼키기·첫 pass support 재사용은 하지 않는다.

### scope2 제품 검토와 수정

최초 독립 제품 검토는 group 첫 member-ID 정렬이 입력 순서 next-fit 계약을 바꾸는 P2를 발견했다. 총괄은 paint순서 A,B,C,D와 group순서 A,C,B,D, A/B·C/D 각각 실제 native support가 겹치는 가상 사례를 추가했다. 원문 replay와 independent scalar 대조를 통과한 뒤 기대 배치 절약 assertion만 실패함을 확인하고 a845a47로 커밋했다.

수정은 group 정렬과 그 정렬만의 비용 청구를 제거했다. 총괄 native22/22 통과, 독립 correction1 정적 재검토 PASS를 확인한 제품은9191561이다. 이는 공식 Opus 최종 검토가 아니며 bridge는 아직 independent 경로다.

원격7d92846 CI39821261692는 completed/failure다. 두 검사 작업 모두 steps0이며 GitHub annotation은 계정 결제 실패 또는 spending limit 증가 필요로 작업을 시작하지 못했다고 명시한다. 로컬 성공을 원격 성공으로 간주하지 않으며 결제 설정은 변경하지 않았다.
