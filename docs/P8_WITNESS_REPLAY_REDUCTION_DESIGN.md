# P8 witness 반복 재생 감소 · 설계 조사

2026-10-23, 기준 `60f7e44`. 구현 승인·정상 추출 완료 기록이 아니다.

## 현재 확인한 병목

총괄의 비공개 로컬 진단에서 둘째 pass의 전체 paint 수집이 끝난 뒤 witness finish에서 공유 composition16M을 초과했다. 따라서 append 역사 검사만 줄이거나 기존 이미지 예약 보완을 성공시킨 것으로 이 문제를 해결했다고 판단하지 않는다. 정상 경로 대표 입력은 여전히 거부됐으며 성적·출결·세특 필드 대조가 완료되지 않았다.

현재 `beginCapturedGroupWitnessObservation.finish`는 전체 control을 재생한 다음 각 group마다 그 group만 제외한 원래 paint 이력을 재생한다. paint 수 N, group 수 G일 때 재생 수는 `N + Σg(N−|g.members|)`다. omission 결과 읽기는 group.box이지만, 나머지 paint 재생은 전체 이력이다. 전체 control RGBA/opacity 비교·baseline 복원·각 group 독립 차이 검사와 원 native CTM/clip/font/image 수명 검증을 보존해야 한다.

## 독립 타당성 분석: support 기반 batch

Astra 읽기 전용 분석과 총괄 소스 대조 결과, 현재 API만으로는 안전한 batch가 성립하지 않는다.

- caller의 witnessPixels는 선택한 검사 영역이며 group의 전체 영향 범위를 인증하지 않는다. ROI가 떨어졌어도 실제 glyph support가 교차할 수 있다.
- 첫 pass의 private support receipt는 그 pass의 정확한 paint 객체에 연결된다. 둘째 pass paint로 이전할 capability가 없다.
- 현재 capture signature의 최종 CTM tuple이나 clip rule/matrix/order는 실제 native transform 명령 이력·Path2D 내용을 모두 대조하는 증명이 아니다.
- 최종 frame 동등만으로 전이를 허용할 수 없다. 위치나 clip이 바뀐 paint가 뒤의 덮개로 가려지면 최종 그림은 같아도 group별 영향 범위가 다를 수 있다.
- font/image guard만으로 전체 capture의 동등성을 대신할 수 없다.

이 안을 개발하려면 원 source/order/method/args, paint와 clip의 실제 native 명령 이력, clip path/rule, state/font/image, owner/context/document/수명의 정확한 private 결합과 전체 support 교차 검사의 선청구가 먼저 필요하다. 같은 batch의 다른 omission이 해당 ROI에 영향을 주지 않고 후속 paint가 다른 픽셀을 그 ROI로 전달하지 않는 조건도 증명해야 한다. 현재는 이 capability를 추가하지 않았다.

필수 회귀는 개별 omission oracle과 batch 결과의 exact 일치, ROI만 분리된 교차 support, 동일 tuple/다른 명령 이력, 동일 clip signature/다른 path, font/image 변경, 반투명·stroke 확장·가림·clip 경계, revoke/resize/reentry 및 비용·메모리 선청구다. 전체 support를 새로 group별 full-page scan하는 우회도 비용을 숨기지 않는다.

## 다음 조사 범위

더 작은 후보로 native recipe의 불변 path 구성 비용과 매번 필요한 native 실행·경계 검사 비용을 구분한다. private path를 캐시하더라도 실제 native 명령 실행, source descriptor/CTM/수명 검사와 target 검사 횟수를 임의로 줄이지 않는다. 현재 청구의 대부분이 필수 native 경계라면 캐시만으로 해결된다고 주장하지 않는다. 공개 코드 독립 분석 후 안전성이 성립하는 변경만 선테스트 RED부터 진행한다. 한도 상향이나 숫자 CTM 대체는 이 설계의 해결책이 아니다.

## 최신 전체 검사와 남은 게이트

`60f7e44`에서 총괄 로컬 `pnpm test` 서버3,342/3,342, `pnpm typecheck`, `pnpm lint`가 통과했다. Node v24.19.0·pnpm11.25.0을 실제 확인했다. 이 검사는 브라우저 전체·실제25건 정상 필드 대조·공식 Opus·원격 CI 성공을 대신하지 않는다. 이전 원격 CI는 실행 전 계정 결제/사용한도 제한으로 실패했으며 설정을 변경하지 않았다. 최종 Opus와 정확한 최종 HEAD CI, 실제25건 정상 원문 대조 전에는 병합하지 않고 배포·운영 자료 변경도 하지 않는다.

### 독립 분석 반환 결과

Astra 공개 소스 분석은 previous 연결에서 path 배열을 만드는 부분만 캐시할 수 있다고 판단했다. 원 native reset과 root→leaf 명령, 명령별 source full check·target 등록 확인, 원 인자의 실행 비용은 남는다. 깊이 D인 같은 recipe를 R회 재생할 때 관리 비용을 제외한 절약 상한은 `(R−1)×D` visits다. 현재 주요 항 `(depth+1)×(full+2)`를 삭제할 수 있는 안이 아니다. 공개 fixture의 D 분포와 이 상한을 먼저 계측하고 해결량에 못 미치면 채택하지 않는다.

캐시를 만들더라도 private token/node identity만 키로 삼고, 보유 배열 bytes를 선예약해 dispose에서 한 번 반환해야 한다. prefix마다 전체 path를 보유하면 최악 이차 메모리가 된다. 현재 제품 캐시는 구현하지 않았다.

### 총괄 로컬 비용 상한 관측

`fad1955` 제품 소스를 변경하지 않는 읽기 전용 진단에서, 기존 공유 한도 거부에 도달할 때까지 recipe replay33,849회·명령 경로 깊이 합92,477·최대 깊이5·recipe 청구11,992,383 visits를 관측했다. 동일 private node의 반복 path 구성 제거 상한은90,761 visits로 관측된 recipe 비용의 약0.76%다. 새로운 캐시 관리 비용은 포함하지 않은 낙관 상한이다. 원 native 호출 경계126,326회와 source check 비용6,189,974는 경로 캐시로 제거되지 않는다.

이 수치는 거부 전 관측 범위이며 문서 끝까지의 총량이나 향후 성공을 뜻하지 않는다. 제품·원본 해시 불변, 외부 요청0·쓰기0·page error0·로컬 파일 GET1을 확인했다. 정상 대표 결과는 계속 `PDF_TEXT` 거부·추출 필드0이다. 이 진단은 정상 경로 성공이나 원문 필드 대조 증거가 아니다. 작은 경로 캐시 구현은 현재 병목 해결안에서 보류하고, 정확한 private pass 결합 및 안전한 replay 감소 설계로 조사 범위를 옮긴다.

### prefix checkpoint 대안의 비용 한계

추가 readonly 진단에서 기존81개 group 중11번째 omission을 시작한 뒤 공유 한도에 도달함을 확인했다. group의 첫 멤버 순서는 단조 증가하지만, 이를 근거로 prefix 캐시 성공을 보장할 수 없다. 독립 분석은 매 group full-frame checkpoint를 읽고 원 opacity 검사를 수행하면 checkpoint만으로 약40.6M pixel visits가 필요해 local8M을 초과한다고 지적했다. 중간 clear/비불투명 prefix가 최종 opaque로 바뀌는 경우도 있어 최종 opacity를 중간 prefix에 소급할 수 없다. 원 검사 생략이나 비불투명 read/put의 exact 보존을 가정하지 않는다. 매 group checkpoint 안은 구현하지 않는다.

다음 좁은 후보는 첫→둘째 pass support 이전 대신, 둘째 pass의 정확한 text capture들에 기존 full-D native alpha partition을 직접 적용해 같은 pass의 private support receipt를 얻는 것이다. full clipped support가 서로 교차하지 않는 그룹만 batch한다면 source-over/locality 조건 아래 각 ROI를 개별 omission과 대조할 수 있다. 이 후보 역시 추가 alpha replay/read/보유 bytes·교차 비교를 기존 공유 장부에 반영해야 하며, 비용·안전성 독립 설계와 선회귀 전에는 구현하지 않는다. caller ROI나 명목 text bbox로 support를 대체하지 않는다.

### 최신 통합 브라우저 회귀

`fad1955`에서 총괄 샌드박스 밖 로컬 Chromium으로 공유composition·component상한·pass1workspace·sparsefinish·이미지권한·이미지공유읽기·two-pass bridge의 대상7파일을 함께 재실행했다. `node --test --test-concurrency=1` 결과46/46 PASS, fail/skip0이다. 이는 공개 가상 입력의 관련 회귀 범위이며 전체 E2E·실제25건 정상 대조·최종 Opus·원격 CI가 아니다.

### 같은 pass alpha partition 후보 · 독립 검토 결과

Astra는 기존 native alpha partition을 둘째 pass의 정확한 token들에 직접 적용하는 안을 조건부 타당으로 판단했다. 첫 pass 증거 전이가 없어 새 clip transcript/recipe 동등성 capability는 필요하지 않다. 원점 full-D의 독립 leaf와 private receipt의 정확한 token→capture 결합을 유지한다. 그룹별 full clipped nonzero-alpha support를 합치고, 서로 교차하지 않는 그룹만 batch하며 각 그룹의 원 witnessPixels 결과를 별도로 판정한다. opaqueOverwritePixels로 대체하면 반투명 경계를 놓치므로 허용하지 않는다.

locality가 확인되지 않는 nonadditive paint는 기존 개별 경로를 유지한다. 최종 control RGBA/opacity 비교, 원순서 replay, 각 group의 box 읽기·차이 판정, font/clip/native 수명 검사를 유지해야 한다. ROI만 분리되거나 clipped support의 반투명 가장자리가 교차하는 경우는 같은 batch에 들어갈 수 없다.

첫 구현 범위는 alpha support의 내부 순회 방문 비용 연결이다. 현재 `observePageSupport`는 read/peak 제한만 받으며, native tracker 비용만으로 alpha scan·결과 저장·tile/receipt·교차 비교의 모든 비용이 사전청구되지는 않는다. 새 optional 내부 accounting의 원 함수 참조를 고정하고 callback 실패·재진입·폐기 시 정리하는 선회귀부터 설계한다. 이 단계만으로 batching 또는 실제 문서 성공을 주장하지 않는다. 이후 batch 계획·same-pass receipt 결합·추가 read/peak 동시 수명·순절약을 각각 선회귀와 통합 검증으로 증명한다.

학교 Google 빌드와 `check:school-artifact`도 `9a167b7`에서 총괄이 재실행해 통과했다. 운영 배포는 하지 않았다.

### batch 판정의 추가 필수 조건

전체 support끼리 교차하지 않는 것만으로는 caller가 선택한 모든 witness 픽셀의 독립성이 성립하지 않는다. 같은 pass에서 인증한 그룹 support를 S_g, 기존 witnessPixels를 W_g라 할 때 **W_g가 S_g의 부분집합인지도 실제로 확인**해야 한다. W_g가 자기 support 밖의 다른 그룹 영역을 포함하면, 함께 생략한 다른 그룹의 변화가 자기 기여로 잘못 판정될 수 있다. 이 경우는 기존 singleton omission으로 평가하며, receipt/수명 오류는 fallback으로 삼키지 않고 거부한다. 부분집합 검사와 집합 병합·교차 비용도 사전청구한다.

계획 알고리즘의 첫 후보는 원래 그룹 순서의 next-fit이다. 현재 batch의 점유 픽셀 집합만 보유하고 다음 그룹과 교차하면 batch를 닫는다. 논리 키 검사·삽입·정리 및 결과 배정은 support 총량과 그룹 수에 선형이며, 최적 batch 수를 보장하지 않는다. 일반 first-fit의 pixel→batch 색인은 같은 픽셀에 몰릴 때 이차 검사로 커질 수 있으므로 첫 구현에서 추가하지 않는다. 빈 support는 곧바로 기여 없음으로 판정하지 않고 기존 singleton 결과를 유지한다. 아직 제품 배치는 구현하지 않았다.
