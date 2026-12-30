# P8 witness 정리 과정의 최초 오류 보존 — 선 테스트 계획

기준은 e78721d다. 정상 reader의 잔여 오류 분류를 확인하기 위한 공개 가상 회귀 계획이며, 제품 수정이나 전체 P8 완료 판정이 아니다. 실제 학생 원문·내용·계정은 포함하지 않는다.

## 확인한 소스 경로

`page-support.ts`의 `consumeShared`는 accounting callback 오류를 재투척하며 sharedFailed를 설정한다. witness replay 본문의 finally가 apply(restore)를 호출하면 light→visit→sharedState가 새 generic 거부를 던질 수 있다. 별도 비공개 진단에서 관측된 실제 shared guard 최초 오류 소실과 연결되지만, 새 공개 반례가 해당 경로를 실제 실행했는지 별도로 확인해야 한다.

## 독립 선 테스트 설계

Astra가 공개 소스를 읽고 제안했다. 총괄은 정상 control에서 독립 native RGBA·두 frame·결과와 정리를 확인한 뒤, 별도 fault 실행에서 witness replay의 실제 save 완료 직후 try 내부에 진입했는지 확인한다. 원 bridge accounting 함수로 원 공유 장부의 남은 방문량을 정확히 청구하고 다음 원 witness visit이 실제 guard에서 거부되도록 한다. 이는 숫자 fault로 경계를 검사하는 것이며 실제 CPU 작업량으로 계산하지 않는다. guard·분기·원 예산·결과를 바꾸거나 오류 객체/브랜드를 제조하지 않는다.

consumeShared catch의 최초 오류와 replay finally 진입, witness 경계의 반환 오류를 읽기 전용으로 관측한다. 원 shared guard의 양수 요청 거부·정확 소진·부채 비환급, 최초 오류 identity 보존, 외부 LIMIT 분류를 검사한다. 후속 paint/read·부분 receipt/assessments 없음과 scratch·retained·finish lease 정리를 확인한다. native restore는 그 전 light에서 막힐 수 있으므로 반드시 실행됐다는 assertion은 넣지 않는다.

## 남은 역방향과 수정 경계

일반 본문 오류 후 cleanup LIMIT, 본문 throw undefined 후 cleanup LIMIT, 본문 성공 후 최초 restore LIMIT는 별도 direct-witness 검증이 필요하다. 정식 구현은 최초 값이 undefined여도 첫 실패를 보존하면서 모든 기존 정리 시도를 유지해야 한다. failed(error)의 cleanup 자체가 원 오류를 덮는 경로는 별도 반례로 도달을 확인한 뒤 포함 여부를 정한다. 새 소유 범위나 메시지 기반 인증을 추가하거나 source/CTM/기여 검증을 완화하지 않는다.

이번 단계는 공개 테스트 작성·실패 확인까지다. 별도 witness 제품 보완은 승인 대기이며, F1 한정 Opus PASS로 이를 승인·검토 완료라 계산하지 않는다. 실제 25건 정상 추출·원문 성적/출결/세특 대조, 전체 공식 최종 검토·최종 HEAD CI가 남았다. 한도 확대·실자료 전송·운영 변경·병합·배포는 하지 않는다.

## 총괄 로컬 재현 결과

총괄이 샌드박스 밖 로컬 Chromium에서 `fnm exec --using=.node-version node --test tests/browser/witness-first-failure-pretests.test.mjs`를 실행했다. 별도 정상 control의 native/RGBA·두 frame·기여·결과·정리가 통과했다. fault 실행도 실제 save 후 try 내부 진입, 원 consumer의 정확32M 소진, 다음 양수 요청의 원 가드 LIMIT, finally 진입1회, 후속 read/paint 없음·부분 receipt/assessments 없음·부채32M 유지, scratch 폐기·retained/finish lease0을 통과했다.

마지막 최초 오류 identity 검사 WITNESS_FIRST_SHARED_FAILURE_IDENTITY_RED에서1/1 genuine RED, 취소/skip0이었다. 공개 진단값을 assertion에 추가한 같은 반례의 재실행도1/1 genuine RED다. 최초 shared 오류는 PDF_RASTER_LIMIT, witness 경계는 PDF_CAPTURED_GROUP_WITNESS_NOT_VERIFIED, bridge 외부는 PDF_TWO_PASS_PIXELS_NOT_VERIFIED로 바뀌었다. 따라서 import/setup 실패나 단순 소스 추정이 아니다. 마지막 bridge 기대 LIMIT assertion은 앞선 identity 실패 때문에 실행되지 않았지만 실제 외부 오류값은 위 진단으로 확인했다.

제품 소스는 e78721d 그대로다. 역방향3개와 failed(error) cleanup 자체 예외는 아직 검증하지 않았다. 최소 후속 범위는 replay 본문/정리의 첫 오류 보존이며, 원 guard·native 순서·부채·모든 정리 시도와 한도를 유지해야 한다. 이 별도 쟁점의 제품 보완 및 필요한 공식 설계/최종 검토 범위는 다음 승인에서 확정한다.

## witness 보완 승인

사용자가 witness 정리 과정의 최초 오류 보존 제품 보완과 공식 Opus 설계·최종 검토를 각각1회 승인했다. 일반 오류·undefined가 먼저인 역방향 검증을 포함한다. 한도 확대·실자료 전송·유료 전환·병합·배포는 포함하지 않는다. 앞의 승인 대기 기록은 이 승인 전 상태다.

총괄이 da06a88의 공개 선회귀를 다시 실행하고, 공식 CLI2.1.309의 firstParty/claude.ai/Max 인증·주간44%·추가크레딧OFF 및 API/helper/provider 우회 설정 부재를 확인한 뒤 공개 source2개·회귀1개·계획1개만 공식 설계 검토에 제공했다. tools/MCP 비활성·safe-mode·no-session-persistence·medium으로 한정했다. 설계 결과와 실제 응답 모델은 반환 후 기록한다. 이번 단계는 전체P8 최종 검토가 아니다.

공식 설계 검토는 실제claude-opus-5-5·170,628ms·1turn·web0으로 APPROVE_WITH_CONDITIONS를 반환했다. [설계 원문](P8_WITNESS_OPUS_DESIGN_20261023.json)과 [범위·사용량](P8_WITNESS_OPUS_DESIGN_METADATA_20261023.json)을 보존한다. witness replay의 bodyFailed boolean/bodyError로 최초값을 보존하고 원 guarded restore를 시도한 뒤, 본문 실패가 있을 때만 후속 restore 오류를 버리는 최소 계약이다. save 실패는 기존처럼 restore를 시도하지 않으며 trailing light는 완전 성공 때만 실행한다.

필수 조건은 RED 커밋 전에 fragile finally 관측을 restore-call 관측으로 바꾸고, 단일 guarded restore 정적 검사를 넣으며, 정상 control/T1 본문LIMIT/T2 일반오류먼저/T3 undefined먼저/T4 restore최초LIMIT를 구분하는 것이다. T4는 수정 전에도 GREEN이어야 하며 RED로 계산하지 않는다. failed(error)/cleanup 및 bridge-level cleanup의 별도 잠재 오류는 이번 수정에서 제외하고, 실제 원가드 경로로 별도 도달이 입증되기 전 임의 포괄 수정하지 않는다. 제품 보완 범위는 page-support.ts의 해당 replay closure 하나뿐이다.

공식 설계에 맞춰 restore-call 단일 관측과 역방향을 RED 전에 고정했다. 총괄 샌드박스 밖 로컬 Chromium 전체5개 실행은2 PASS/3 FAIL·취소/skip0이다. T0 정상control과 T4 본문성공후restore최초LIMIT는 GREEN-before, T1 본문LIMIT/T2 일반오류먼저/T3 undefined먼저는 모두 원shared가드·부채·cleanup 전제를 통과한 뒤 WITNESS_PRIMARY_FAILURE_IDENTITY에서 genuine RED였다. import/setup 실패가 아니며 T4를 신규결함RED로계산하지않는다. 이 상태를 선커밋한 후 page-support의 해당replay만수정하고 같은 테스트파일을 수정없이 GREEN 재실행한다.

최소 제품 보완은 해당 replay closure의 +11/−1이다. 원 save/try 인접·단일 guarded restore·첫 실패 boolean·undefined 보존·성공 경로 trailing light를 유지했다. failed/cleanup·bridge·원 가드·한도·차감은 변경하지 않았다.

총괄 실제 로컬 브라우저에서 선회귀5/5, 기존 captured-witness/container168/168, F1 provenance/native/component/shared36/36을 확인해 총209/209 PASS·취소/skip0이다. 선회귀 파일 SHA-256은 RED 커밋b3e108b의7fa9cbce4e52f6e64e61bed965f7a22d0db7a156ece290e1023df0be9e9f317b와 동일하며 GREEN을 만들기 위한 후속 테스트 수정은 없었다. 전체 서버3346/3346·타입·lint·학교용빌드·학교 산출물 검사도 PASS다. 전체E2E·최종원격CI나 실제25건 원문필드 대조 성공은 아니다.

승인된 공식 최종 검토1회에는 최종 공개 source4개·고정 회귀·공식 설계와 최소diff만 제공했다. 도구/MCP없음·safe-mode·no-session-persistence·medium, 공식CLI2.1.309·firstParty/claude.ai/Max·주간44%·추가크레딧OFF와 우회 API/helper설정 부재를 확인했다. 판정·실제모델·입력해시는 반환 후 기록한다.

공식 최종 검토는 실제claude-opus-5-5·99,395ms·1turn·web0으로 해당 witness replay 범위 PASS를 반환했다. [최종 원문](P8_WITNESS_OPUS_FINAL_20261023.json)과 [범위·입력해시·사용량](P8_WITNESS_OPUS_FINAL_METADATA_20261023.json)을 보존한다. 입력제품4파일과현재소스해시가일치한다. 사전/사후주간44%·추가크레딧OFF이며 가격표산정값을실제결제근거로표현하지않는다.

차단finding은없다. 비차단LOW는 본문실패/restore성공의직접양성검증 공백, 복원관측hook의향후유지보수주의, 최초control-replay fault가finish lease/alpha receipt생성전이라live lease반환을직접증명하지못한다는범위제한이다. 별도cleanup구현이나새권한계약을추가해이검토범위를확대하지않았다. 일반/undefined-primary+실제restoreLIMIT5개검증과기존수명회귀를이추가경로전체검증으로표현하지않는다.

이PASS는전체P8최종승인이아니다. 정상reader의실제25건과성적/출결/세특원문필드대조, 남은legacy/옛상한계약, 전체공식검토·최종HEAD CI가여전히필요하다. source를동결해새정상25건재실행을진행하며한도·운영자료·배포는변경하지않는다.
