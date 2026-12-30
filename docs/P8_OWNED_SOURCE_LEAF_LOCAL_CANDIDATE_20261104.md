# P8 leaf 구조 보관량 축소 · 로컬 후보

상태: 로컬 대상 검사 및 공식 Opus 범위 한정 검토 통과. 실제1건은 여전히 거부되어 정상 추출 미완료. 후보는 기본 off다. 운영 파일·기본값·메모리/방문 상한은 변경하지 않았다.

공식 선검토 CHALLENGE의 세 조건을 설계에 반영한 뒤 선테스트를 `b2f5def`에 동결했다. 구현 전 순수83개 중25개와 native1개가 최종 assertion에서 RED였으며 API/환경 실패는 없었다.

수정은 `scripts/p8-owned-source-candidate.mjs` 한 파일에 한정했다. primitive만 갖는 객체의 child 벡터를 기존 순서로 완전히 예약·생산·동결한 뒤 참조를 끊고 해제한다. key 벡터·독립 원본 snapshot·모든 leaf 방문·page 수명은 유지한다. null 표시를 배열/undefined metadata와 구분하며 정리 중 오류가 처음 발생한 undefined/sentinel을 덮지 않도록 descriptor helper만 보완했다.

총괄 검증:

- 대상 pure164/164 PASS, skip/TODO0. 기존 독립 기대값과 검사 상한을 유지했다.
- 샌드박스 밖 로컬 Chromium·외부 네트워크 차단으로 native3/3 PASS,77.976초. 권한 거부, 마지막 방문 revoke 거부, 가상3쪽의 원본 RGBA 및 off/on/off 전체4성적·2출결·7활동 일치, guard718회 동일.
- 가상3쪽의 페이지 M은645280→569960,441000→389072,151344→120360B로 감소했다. 누적 planner workspace는75320/127248/158232B 회복했다. 이 숫자는 nominal 회계이며 RSS가 아니다.
- 대상 ESLint PASS. 가상 B8/후보 타입 비교는 기존21/후보21, 파일·소스·메시지상 새 진단0이다. 전체 typecheck가 깨끗하다는 뜻은 아니다.

기존 후보의 실제1건은6쪽에서 planner workspace가786313B 부족해 거부되었다. 이 실패의 관측과 새 가상 결과를 혼합하지 않는다. 새 후보의 실제1건 정상 추출,25건 정상 reader 원문 대조,전체 P8 회귀·영구 저장·원격 CI·병합·배포는 이 기록 시점에 완료되지 않았다.

[로컬 검증 집계](P8_OWNED_SOURCE_LEAF_LOCAL_VALIDATION_20261104.json), [선테스트 RED](P8_OWNED_SOURCE_LEAF_PRETEST_RED_20261104.json), [공식 선검토](P8_OWNED_SOURCE_LEAF_OPUS_DESIGN_20261104.json).

## 최종 검토·실제1건 재검증

공식 Opus5.5 medium 새 세션은78.596초에 PASS_SCOPED·차단0을 반환했다. 공개7입력/가상검사만 전달했다. 검토의 -0/+0 설명과 nested80 산술 및 일부 테스트 범위 표현은 총괄이 코드와 대조해 원문과 별도로 정정했다. [최종 검토와 정정](P8_OWNED_SOURCE_LEAF_OPUS_FINAL_20261104.json).

같은1건의 로컬 재검증은93.337초,정상추출0/1이다.6쪽 workspace는16517801→17921857B로1404056B 증가했다. 앞서 실패한 예약은 지나갔지만, 뒤쪽 요청3846160B 시점에남은617743B라서 여전히 PDF_RASTER_LIMIT이다. 이는 새 지점의 단일 예약 부족3228417B이며 전체 완료에 필요한 추가 메모리의 추정치가 아니다.6쪽 planner branch 선택 전 실패이고 완료5쪽/11렌더의 관측은 이전과 같다. 외부·쓰기·페이지오류0,원본·제품불변,정리성공. [실제1건 집계](P8_OWNED_SOURCE_LEAF_ACTUAL1_LOCAL_20261104.json).

다음은 불필요한 child 벡터를 더 줄일 수 있는 별도 구조 설계와 planner 투영 비용의 생존 범위 점검이다. §7의 WeakMap 역할 변경안은 아직 설계 대안일 뿐이며 authority/root·정리 증명과 공식 선테스트 없이 적용하지 않는다. 현재 한도를 늘리거나 검사를 생략해 통과시키지 않았다. 정상reader25건·전체P8회귀·영구저장·원격CI·병합·배포는 계속 미완료/보류다.
