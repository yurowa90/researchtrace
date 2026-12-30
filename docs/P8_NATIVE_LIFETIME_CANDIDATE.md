# P8 native 누적 방문 한도 비교 후보

## 승인과 기준

2026-10-23 사용자는 native 누적 한도32000000의 별도 로컬 비교를 승인했다. 기존 읽기 확대 후보55747a7에서 codex/p8-native-budget-candidate를 분리했다. observed-pair 최적화는 포함하지 않아 읽기 확대만의 기준과 native 확대의 효과를 구분한다. 원본은 승인된 불변25건이며 총괄의 비공개 로컬 검증에만 사용한다.

## 변경 계약

native-transform-recipe의 constructor 최대 누적 방문과 bridge의 native 요청값만16000000에서32000000으로 변경한다. 호출자가16000000을 요청하면 그 local cap은 유지한다. 개별 replay8000000·전체 composition 공유32000000·메모리·원 CTM recipe와 descriptor/source/native 검증·global read768MiB/local512MiB를 변경하지 않는다.

local 입장 후 기존 consumeVisits callback이 동일한 공유 composition 장부를 사용한다. pass가 바뀌거나 tracker가 생성돼도 공유 부채를 환급/초기화하지 않는다. local32M은 독립32M credit이 아니며 다른 단계가 사용한 만큼 실제 여유가 줄어든다. standalone의 최악 처리량·취소 지연이 전과 같다고 보장하지 않는다.

## 순서와 완료 조건

독립 Astra 선 테스트와 설계 → 총괄 실제 RED·명시적 선 커밋 → Sol 최소 구현 → 총괄 숫자/원 native·공유 거부/부채/cleanup·두 pass 통합 → 대표/25건 수정 없는 정상 reader → 원문 성적·출결·세특 필드 대조 순이다. source-hook 진단과 일부 페이지 진행을 정상 문서 추출로 세지 않는다. 실제 필드·개인정보를 소스·로그·모델 검토에 넣지 않는다.

최종 공식 Opus 검토·최종 HEAD CI 성공 전 부모/main PR 병합하지 않으며 배포·운영 데이터 변경·유료 전환은 하지 않는다. GitHub CI가 결제/지출 한도 사유로 시작되지 않은 문제는 우회하지 않는다.

독립 선 테스트에서 caller16M 양성 및32M admission·source AST의 genuine RED2개를 확인해3543159에 선 커밋했다. 이후 두 수치를 구현했고 총괄의 샌드박스 밖 로컬 native 전용3/3 PASS, 타입·대상 lint·format 및 최초 Astra 제품 정적 PASS다. 아직 실제 reader·두 pass 통합·전체 회귀는 검증하지 않았다.

## 추가 검증 결과 (2026-10-23)

샌드박스 밖 로컬에서 native 전용·composition component·공유 장부 통합 검사를 순차 실행해12/12 PASS, 실패·취소·생략0을 확인했다. 공개 depth24 PDF는 기존 depth16의 양성 부하 전제가 더 이상 충족되지 않는 문제를 보완한다. 기존 공유16M/native8M 초과 검증은 유지하며, 실제 native 작업16M 초과 양성 검증과 숫자32M admission 검증을 구분한다. 생성기의 기본 depth16 파일은 그대로 유지한다.

서버 검사는3346/3346 PASS다. 실제 대표 문서를 수정 없는 정상 reader로 읽은 별도 유휴 재검증은 PDF_TIMEOUT으로 거부됐다. 이 결과는 전체25건 또는 필드 대조 완료가 아니다.

제품60초를 변경하지 않은 별도 비공개180초 진단에서는4쪽 완료 후5쪽에서 공유 composition32M 장부의 방문 거부가 먼저 발생했다. 이후 observer 정규화가 원인을 PDF_TEXT로 감췄다. 따라서 글자층 손상을 확정할 수 없다. 이 진단은 정상 추출 성공으로 세지 않으며, 공유 한도32M·제품60초를 확대하는 승인도 아니다. 다음 보완은 알려진 내부 자원 거부의 분류를 보존하면서 일반 예외·검증 실패·cleanup·receipt 거부를 유지하는 것이다.

공식 Opus 최종 검토, 최종 HEAD 원격 CI, 실제25건 정상 추출과 성적·출결·세특 대조는 미완료다. 부모/main 병합·배포는 하지 않았다.

같은 후보에서 전체 lint와 typecheck를 재실행해 통과했다. 샌드박스 밖 로컬 `node --test --test-concurrency=1 tests/browser/mode2-marker-consumer-pretests.test.mjs`는 정상·control·covered·blank-target4/4 PASS, 실패·취소·생략0이다. 이4개는 앞선12개와 별도 실행이며 전체 E2E 성공을 의미하지 않는다. 원 native/최종 frame·기여·폐기·메모리 반환 assertion을 유지한 검사다.

학교용 build:school과 check:school-artifact도 같은 로컬 후보에서 통과했다. 산출물 검사는 Google 인증 경로·D1/R2 미결합·추가 build-time 값 부재를 확인하며 실제 운영 로그인이나 배포 성공의 증거는 아니다.

## 현재 정상 reader 전체25건 실행 (2026-10-23 ·f94c0da 제품 기준)

총괄이 승인된 불변 원본25건 모두를 수정 없는 browserRecordSession으로 한 건씩 순차 실행했다. 진단용180초나 source hook을 쓰지 않았고 제품60초·현재 자원 상한을 유지했다. 원본 해시25/25와 전체 추출 소스 불변을 확인했다.

정상 추출0/25, 거부25/25다. 거부 코드는 PDF_RASTER_LIMIT19, PDF_TIMEOUT5, PDF_TEXT1이다. 외부 요청·쓰기 요청·page error는 모두0이며 승인된 로컬 파일 GET25회를 확인했다. livePermissionsVerified=false이고 운영 권한을 시험한 결과는 아니다. full reader 성공이 없으므로 성적·출결·세특의 원문 필드 대조는0건이며, 중간 페이지·진단 부분 결과를 완료로 세지 않는다.

이 결과는 과거 후보의25건 기록을 재인용한 것이 아니라 현재 후보 전체 재실행 결과다. 더 큰 고정 로컬 프로필은 승인 대기이며 적용하지 않았다. 글자 검증 오류1건은 처리 한도 오류라고 추정하지 않고 별도 숫자 위치 진단을 진행한다.

정상 결과의 PDF_TEXT1건을 별도60초·숫자 위치 진단으로 확인했다. 2쪽에서 bridge의 witness consumeVisits 공유 한도 거부가 먼저 발생했고, witness replay의 finally restore가 apply→light→sharedState를 다시 호출하면서 일반 witness 거부로 바뀌었다. 원래 자원 오류가 glyph/상위 경계를 지나 PDF_TEXT로 보인 것이다. 따라서 이1건을 글자층 손상으로 단정할 수 없다. source hook 진단이며 정상 결과25건의 코드 집계를 덮어쓰지 않는다. 진단 대상 원본 해시·코드 불변과 외부/쓰기/page error0을 확인했고 원문·필드는 기록하지 않았다.

공개 [현재 정상25건 집계](P8_CURRENT_NORMAL25_RESULT_20261023.json)에는 식별자·원문·성적 값 없이 정상/거부와 접근 차단 집계만 남겼다. identityMatched=0·필드 수0은 reader가 완료되지 않았다는 뜻이지25건의 신원이 불일치하거나 원문 자료가 비었다는 뜻이 아니다.
