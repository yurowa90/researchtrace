# P8 full-support 작은 묶음의 읽기 비용 정책

## 목적과 범위

같은 공개 입력·512MiB 읽기 상한에서 원 네 채널 native oracle·독립 렌더·청구·guard를 유지하며, full-support bounded 직접 leaf cutoff를128에서2로 줄이는 성능 정책이다. private clipped 정책과 pass1 final frontier는 바꾸지 않는다. count3–128의 parent 관측을 더 수행하며 재생·메모리가 증가할 수 있다.

## 선검증

`66f4ce8`의11개 중9PASS·2genuine RED를 확인했다. 정상 ordered/shuffled162의 원native 네 채널·실제 부채 전제는 통과했으나 무변형 production 읽기8,305,856bytes가 후보4,681,568bytes와 달라 성능 목표에서 실패했다. 후보의 visits83,619,100→46,106,064, native fills648→1,560, peak368,828→411,260bytes를 함께 기록한다. 직접 helper 계측이며 실제 bridge·witness cap 입장 증거로 쓰지 않는다.

겹친162개에서는 read376,928→391,520bytes·visits807,623→1,103,899로 악화됐다. 같은/먼 위치2개는 비용이 같다. count3의 parent 추가작업과 후기 방문량 부족 시 선청구 후 native 미실행·부채 비환급·부분결과 없음·cleanup을 확인했다.

고정5MiB에서 legacy도 성공했다. 적응형 quota 때문에 예산별 전략은 비단조적일 수 있으므로 기존 실패/후보 성공을 강요하지 않는다. 비교 진단과 실제512MiB 성능 목표를 구분한다. 앞선5MiB legacy 거부 가정과 방문량 거부 시 debt=physical 가정은 준비 오류였고 genuine RED로 계산하지 않는다.

## 구현 후 조건

한 줄 정책 수정 뒤11개 선회귀·기존 clip/clear/비가산·128/129·frontier·native 통합을 검증한다. 실제 대표 PDF의 원 browserRecordSession을 재확인하고, 성공하면25건 성적·출결·세특의 원문 필드 대조로 이어간다. 실패가 다른 단계로 이동하면 해결로 기록하지 않는다.

최종 공식 Opus·최종 HEAD CI·25건 대조 전 병합하지 않으며 배포·운영 자료 변경하지 않는다. ## 실제 결과와 채택 철회

`a7fc04b` 한 줄 구현 후11/11 PASS·정적 검사와 최초 Astra 정적 검토 PASS를 확인했다. 그러나 실제 대표1건은 더 이른 PDF_RASTER_LIMIT로 거부됐다. 숫자 진단은805paint full-support에서525,996,696bytes를 소비한 뒤 bridge 공유량530,761,592/536,870,912bytes에 후속backdrop12,023,760bytes를 청구하려다 거부됨을 확인했다. 입력digest1 일치·외부요청/쓰기/pageerror0이며 정상추출·필드대조 성공이 아니다.

따라서 `c8eb2d2`에서 기존128을 복원했다. 가상 read 절감만으로 실제 정상 경로를 개선했다고 주장하지 않는다. 이 파일의 과거 성능 RED는 철회된 후보의 역사적 근거로 보존하며, 현재 production에는 후보 비용 달성을 강요하지 않는다. 원 4채널 native oracle·실제 청구·거부·cleanup은 유지한다. 이관한 두 과거 control 테스트는 private128과 현재 full threshold를 명시적으로 구분한다. 철회 후 관련 공개 비교/정책21/21 PASS를 확인했다.

다음은 단계 간 예산 배분의 구조 검토다. 원문 관측·guard를 줄이거나 같은 실패 후 다른 전략으로 무청구 재시도하지 않는다.
