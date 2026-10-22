# P8 omission first-fit · 선설계

## 확인한 병목

clipped-only 후보는 대표 정상 읽기에서 alpha를 완료했지만 witness omission의 replayNativeTransform/copyTransform/replay 중 원래 공유16M visits admission이 거부됐다. 읽기 전용 aggregate에서 그룹81·next-fit 묶음9를 확인했다. 다른 marker region 검증을 제거할 근거는 없다.

## 최소 변경 계약

그룹 입력 순서는 유지한다. eligible인 그룹에 한해 생성 순서의 이전 묶음을 탐색하고 실제 clipped support와 disjoint인 첫 묶음을 사용한다. 빈 support 또는 W⊄S는 재사용 불가능한 singleton이다. 각 묶음의 omitted 이외 paint는 기존 원순서로 전부 재현하고 F/control·W 픽셀·source/font/native CTM 검증을 유지한다. 반환은 원래 group index 순서다.

모든 묶음 검색·교차 픽셀 방문·occupied 저장과 배열/Set 보유를 원래 visit/planReserve에 선청구한다. 검색 예산 초과를 무시하거나 미완성 계획으로 진행하지 않는다. quota를 늘리지 않는다. first-fit이 모든 입력에서 비용을 줄인다고 주장하지 않는다.

## 구현 전 native 전제

공개 native M 글자의 실제 support를 관측해 A-B-C-D 인접끼리만 겹치는 배치를 먼저 찾는다. 독립 omission 결과와 현재 결과는 같지만 현재4묶음이 목표2와 달라 RED다. 중간에 실제 빈 paint와 W 불일치 singleton을 삽입한 사례도 결과·unknown 판정이 일치한 뒤 현재5와 목표3에서 RED다.

동일 chain의 visits/peak/read 정확 한도는 성공하고1부족은 부분 결과 없이 정리되는3건이 기존 구현에서 PASS다. 이는 신규 first-fit의 검색 선청구 검증을 대신하지 않으며 후보에서 다시 실행한다. source revoke·omission native 실패·증가한 검색 방문의 경계는 독립 선테스트 검토 후 보강한다. 선테스트 커밋과 필요한 보강 전에는 제품을 수정하지 않는다.

실제 자료는 총괄 로컬에만 두고 모델 입력은 공개 코드·가상 사례로 제한한다. 실제25건 원문 대조·공식Opus·최종CI는 미완료이며 병합·배포·운영 변경하지 않는다.

Astra 선테스트 보강 의견에 따라 alpha 완료 뒤 workCount 전 첫 planner callback의 throw/삼킨 reentry/dispose3건을 추가했다. 기존 구현에서3/3 PASS이며 alpha 완료·workCount 미도달·부분 결과 없음·후속 native read/text 호출 없음·surface cleanup을 확인했다. 구현 후 각 batch 검색 및 membership/Set 삽입의 선청구는 정적 검토로 별도 확인한다.

## 최초 후보 검증

총괄 unrestricted local Chromium 선테스트8/8와 전체witness85/85 PASS·skip0다. 기존 next-fit의 shuffled 비용 우위 assertion은 first-fit에서 두 순서 모두2묶음이 되어 성립하지 않는다. 이를 삭제하지 않고 실제 batch.indices를 읽기 전용으로 관측해 ordered 첫4개[[0,2],[1,3]], shuffled[[0,1],[2,3]]과 독립 결과 일치를 직접 검사했다. 실제 paint 재생 순서와 group 반환 순서 조건은 유지한다.

Astra 제품 최초 정적검토는 차단 결함 없음이다. 실제 대표1건은 묶음9→2로 감소했지만 원래 공유16M visits에서 여전히 PDF_TEXT 거부된다. 정상 경로의 원본/코드hash불변·외부요청0·쓰기0다. 실제25건 대조·공식Opus·최종CI를 완료한 상태가 아니다.


5488a43 최종 로컬 검사에서 서버3342/3342·타입·학교빌드·산출물 PASS를 추가 확인했다. clipped-only+first-fit 위에서 bounded-replay로 바꾼 진단 전용 정책 variant는 alpha 완료 전 원래 공유16M visits에서 거부됐다. 제품에 채택하지 않으며 정상 추출 성공이나 현행 제품 결과로 기록하지 않는다. 다음은 반복되는 native 재현·원본 유효성 검사의 실제 비용 조사다.
