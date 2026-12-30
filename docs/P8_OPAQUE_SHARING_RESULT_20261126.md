# P8 검증 완료 픽셀 복사본 공유 후보

## 변경과 범위

선 테스트 `74e8209` 뒤 구현 `cb3d6e6`에서, 검증 완료 후 내용이 같은 support와 opaque 소유 복사본을 공유하는 별도 기본 off 로컬 후보를 추가했다. 원래 픽셀별 검증·입력 조회·borrowed 비용·분기 선택·자원 한도를 유지하고, 기존 retirePaint의 단일 guard 이후 한 번만 회수한다. 빈 목록도 포함하며 prefix whole 회수에는 공유하지 않는다. 원 제품 파일과 운영 기본값은 변경하지 않았다.

## 총괄 검증

- 선 테스트 12묶음: 기존 동작1 PASS·행동 RED10·API 부재1 skip을 확인하고 커밋한 뒤 구현했다. 보완 후12/12 PASS, 관련 전체 순수214/214 PASS·skip0.
- 타입 진단은 기존21·후보21의 정확한 multiset 동일, 새/제거0·planner0이다. 전체 프로젝트 타입 PASS는 아니다. 대상 lint·format·diff 검사 PASS.
- 샌드박스 밖 로컬 Chromium·localhost-only 통신으로 가상 브라우저1/1 PASS. upstream을 동일하게 둔 sharing 기본off/on/명시off의 전체 reader 결과·원본6프레임 RGBA·cleanup·canary가 같았다. 가상 성적4·출결2·활동7을 유지했다.
- 첫 브라우저 실행은 기존 가상 PDF의 alias 실행 횟수가0인 것을 확인하고 coverage assertion에서 실패했다. 이를 제품 오류나 절감 성공으로 해석하지 않았다. 원 PDF 검사는 유지하고 그 이후 별도 가상 planner 호출에서 실제 alias2회·704B 절감·낮은 고정 cap에서 성공을 확인했다. PDF 자체가 새 분기를 실행했다고 주장하지 않는다.
- 정확히 한 paint의 기존 peak는 동일하며, 여러 paint의 최종 peak는 낮아질 수 있다. 기존 성공의 결과·visits·선택을 보존하며 자원 부족 실패가 새 성공으로 바뀔 수 있다는 계약이다. RSS·처리속도 개선이나 모든 PDF 완료를 보증하지 않는다.

## 공식 검토와 실제 1건

공식 Opus5.5 medium 설계 재검토 PASS_DESIGN·최종 정적 검토 PASS_SCOPED·차단0을 확인했다. 모델은 제공된 코드와 가상 검증만 검토했으며 실행 결과는 총괄이 확인했다. 같은 실제1건을 승인된 로컬 한도 그대로 다시 확인했다. 약94.0초 후6쪽에서 PDF_RASTER_LIMIT로 거부됐다. 공유 동작은 실행됐고 alias오류0이지만 정상 추출을 해결하지 못했다. 완료5쪽·전체11프레임의 비교 기록과 바이트 지표가 직전 진단과 정확히 같았다. 원본/제품 불변·외부/쓰기/페이지오류0·정리 성공을 확인했다. 이번 후보에는 이전 charge 역할 진단을 연결하지 않았으므로 현재 최초 거부를 이전 SLOT_OBJECT와 같은 호출로 단정하지 않는다. 실제 수치 상세는 Git 제외 비공개 로컬에만 보관했다. 실제 정상 추출1건·정상 reader25건·그 결과의 필드 대조는 미완료이며25건으로 확대하지 않았다. 이 후보의 로컬 검사 성공을 실제 정상 추출·영구 저장 완료로 처리하지 않는다. 기존 kordoc25건 대조·사용자 시각 확인·로컬 메모리 저장 후보는 별도 성과다.

## 재현과 제한

순수: `fnm exec --using=.node-version node --test tests/trace-planner-*.test.mjs tests/trace-owned-source-memory-observer.test.mjs work/planner-charge-bridge-wrapper-20261126.test.mjs`.

브라우저: 허용된 샌드박스 밖에서 localhost-only 네트워크 정책과 `fnm exec --using=.node-version node --test --test-concurrency=1 work/planner-opaque-native-20261126.test.mjs`를 사용했다. 하네스·가상 실행 기록은 Git 제외 `work/`에 남겼다. 전체 빌드·전체 서버/화면 회귀·원격 CI는 재실행하지 않았다.

원격 CI·push·병합·배포·운영 자료 변경은 보류한다. 학생 자료와 실제 파생 수치는 Opus·서브에이전트에 제공하지 않았다.

[검증 기록](P8_OPAQUE_SHARING_VALIDATION_20261126.json) · [공식 최종 검토](P8_OPAQUE_SHARING_OPUS_FINAL_20261126.json) · [실제1 결과](P8_OPAQUE_SHARING_ACTUAL1_20261126.json)
