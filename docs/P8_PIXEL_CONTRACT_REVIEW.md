# P8 픽셀 관측 계약의 미해결 결정

상태: 설계 검토 필요. 제품 admission 구현·실제25건 정상 대조·P8 최종 Opus·최종 CI는 미완료다. 배포하지 않는다.

## 목적과 유지할 완료 기준

승인된25문서의 정상 읽기 경로에서 성적·출결·세특 전부를 원문과 정확히 대조한다. 일부 문서만 처리하거나 정상 문서를 영구 거부하는 것을 완료로 삼지 않는다. 실제 자료는 총괄의 로컬 검증에만 쓰고 외부 검토에는 공개 코드·가상 사례만 제공한다.

## 확인한 결함과 근거

공식 Opus5.5 추가 설계 제안은 실제 context 전후 차분·재생 일치·투명 probe·shadow checkpoint를 제시했다. 그러나 총괄·Astra 대조에서 다음을 확인했다.

1. ROI 확대 두 회의 support 일치는, ROI 밖의 분리된 subpath가 기존 동일색 잉크에 가려진 경우 전체 support를 증명하지 못한다. 실제 delta와 최종 shadow도 이 경우를 놓친다.
2. canvas 내부 전체 타일 probe는 내부 support의 완전 관측이 가능하지만, canvas 밖의 unclipped support까지 빠짐없이 관측했다는 별도 보장은 아니다. 현재 font-cmap 검증은 cmap/maxp 매핑이며 outline/hinting의 renderer envelope를 제공하지 않는다. FontFace bytes와 source path 명령의 동일성만으로 이 빠진 보장을 주장하지 않는다.
3. 모든 paint마다 full-page probe를 수행하는 방식은 기존 read 예산과 성능 목표를 넘을 수 있다. 캐시나 batch 최적화도 정확성 계약·최악 비용을 먼저 정해야 한다.
4. latest owner 하나는 non-text 가림 출처를 동일색 text 덧칠로 잃을 수 있다. provenance 또는 shared-ink dependency를 보존해야 한다.
5. text 가림과 관측된 border 위 marker stroke 겹침은 분리해야 한다. 나열한 검증된 동일색 border 외 기원은 허용 근거가 아니다.
6. 큰 배경 paint는 제한된 타일 관측이 필요하다. clearRect는 alpha 감소 coverage로 별도 관측한다. wrapper 합성은 내부 trusted factory가 설치한 최종 descriptor를 검사해야 한다.

## 이미 준비한 선 테스트

공식 제안의 브라우저 파일2개와 Astra의 추가 사례6개를 커밋 전에 총괄 로컬 브라우저로 실행했다. 신규 모듈 부재 때문에 before hook에서 RED이며 개별 observer 동작은 아직 실행되지 않았다. 추가 사례는 잘못된 ROI 밖 숨은 component, 관측 예산 소진, 동일색 text 가림 세탁, clearRect coverage, clip 경로 변경 후 snapshot, 큰 페이지의 작은 타일 처리다. 별도 native 실행에서 가상 font glyph들의 불투명 교집합239 pixels와 지우기 대상 잉크75 pixels를 확인해 사례 전제를 검증했다. 이 수치는 실자료가 아니다.

기하 후보는 기존 marker30개·ink33개 총63/63 통과하고 타입/대상 lint를 통과했다. parser와 연결하지 않았으며 관측된 pixel 증거가 아니다.

## 다음 독립 검토의 구체적 질문

- 고정 renderer에서 지원 가능한 유한 paint-domain과 canvas 경계 손실 판정을 어떤 검증 가능한 입력·연산으로 정할 것인가? 임의 padding, measureText/capsule의 raster 증거 승격, 확대 안정성만으로 완전성을 선언하는 방식은 제외한다.
- 기존 요구에 무한 평면의 unclipped support 보장이 불필요하게 포함됐다면, 원문 정확성·가림/clip 검증을 그대로 지키는 대체 유한 계약을 정확히 제시할 것. 요구사항 변경과 단순 구현 보완을 구분하고 승인 없이 의미를 바꾸지 않는다.
- 정상25문서 처리 가능성을 해치지 않는 full-support 관측·정확 cache/batch·provenance/marker 검증 API와 공개 선 테스트를 제안할 것. 결과를 성공 또는 거부 중 어느 쪽이든 통과시키는 식으로 설계하지 않는다.
- 실제 native 호출 횟수·this·인자·반환·예외·RGBA, clip/path snapshot, source order, revocation과 실제 메모리/계산량 예산을 유지할 것.

## 검토와 배포 경계

이 문서는 계약을 확정하거나 admission을 허용하지 않는다. 기존 반복 검토 제한 이후 승인된 추가 설계 검토1회는 이미 반환됐다. 새로운 추가 Opus 설계 호출은 자동으로 진행하지 않는다. 어떤 설계를 택하든 최종 Opus와 최종 HEAD CI 및 실제25건 전체 원문 대조가 남아 있다. API·추가 과금·운영 자료 변경·배포는 하지 않는다.
