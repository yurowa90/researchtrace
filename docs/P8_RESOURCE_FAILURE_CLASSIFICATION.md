# P8 내부 자원 거부의 오류 분류 보완

## 문제와 경계

native 누적32M 후보의 비공개 진단에서 공유 composition 방문 한도 거부가 glyph observer의 catch/finally를 거쳐 글자층 검증 오류로 정규화됐다. 제품60초의 정상 reader 성공과 별개인 진단 결과이며, 원문 손상을 확정하는 근거가 아니다. 이 보완은 처리량 확대나 실패 무시가 아니라 거부 이유의 정확성을 목표로 한다.

## 구현 전 독립 선 테스트 계약

공개 코드와 가상 PDF만 사용한다. 내부 자원 거부 생성기가 만든 객체의 identity를 private WeakSet으로 식별한다. 일반 오류를 등록하는 API는 제공하지 않는다. 판별은 입력 message·getter·prototype·instanceof에 의존하지 않는다. 실제 자원 guard 발생점만 생성기를 사용하며 native/source 검증 실패를 자원 오류로 바꾸지 않는다.

observer는 최초 실패의 분류와 불투명 오류 객체를 보존한다. cancel·settle·정리의 후속 오류가 최초 source 실패를 resource로 바꾸거나 최초 resource를 일반 glyph 실패로 바꾸지 않아야 한다. 원 native 호출 전달과 기존 실패 latch, 모든 정리 시도, lease·receipt 미발급 정책은 유지한다. 자원 부채를 환급하거나 pass/tracker별 공유 장부를 새로 만들지 않는다.

검증 대상은 정상 native control, 원 reserve/consumeVisits/read의 실제 거부, render 완료 witness/terminal 거부, render/font/hook/cancel의 같은 문자열 위조, message getter 부작용, 최초 실패 순서, 정리·미발급이다. 존재하지 않는 API import 실패를 동작 RED로 세지 않는다. 실제 guard의 분기·원 장부를 우회해 성공을 주입하지 않는다.

## 현재 상태

Astra 독립 선 테스트 작성 중이다. 제품 구현은 시작하지 않았다. 공유32M·개별 replay8M·제품60초·읽기/메모리·원문/CTM 검증은 유지한다. 총괄 RED 확인·선 커밋 후 최소 구현하고, 공식 Opus 최종 검토와 최종 HEAD CI 전에 병합하지 않는다. 배포·운영 데이터 변경은 하지 않는다.

## 독립 선 테스트 RED (2026-10-23)

Astra가 신규 공개 가상 선 테스트를 작성했고 총괄이 샌드박스 밖 로컬 브라우저로 재현했다. 정상 native RGBA·source 수명, render/font/hook/cancel의 같은 문자열 위조, message getter 미호출, 최초 일반 실패 후 실제 자원 실패 우선순위는7/7 통과했다. 원 native tracker 방문 장부를 실제 함수로 소진한 자원 실패1개만 `PDF_GLYPH_INK_NOT_VERIFIED`로 바뀌어 genuine RED다. 숫자 fault는 실제 CPU 작업량의 측정이 아니다. 테스트는 c9b9355에 선 커밋했다.

처음 실행에서 후속 자원 오류에 도달하지 않은 테스트 조건1개를 발견해 cancel 경로로 바로잡았다. 최종 RED는8개 중7 PASS/1 FAIL이며 import·setup 실패가 아니다. witness/terminal read와 실제 bridge 공유 장부 통합은 별도 검증이 남는다.

최소 구현은 glyph 경계의 identity 보존으로 한정한다. bridge의 기존 문자열 분류 두 곳은 다른 미등록 producer의 거부 분류를 회귀시키지 않도록 유지한다. 따라서 이번 보완을 bridge 전체 오류 출처 인증이라고 표현하지 않는다.

## 구현·보완과 현재 검증

실제 native/bridge 자원 guard의 생성기를 private WeakSet identity로 교체하고 glyph에서 최초 실패를 보존했다. 최초 구현의8/8 성공 후 clip 상태 콜백과 geometry 전·후 콜백의 전달 누락을 추가로 발견했다. 각각9번째 및10·11번째 가상 회귀에서 원 guard 거부·native 전달·부채·정리 전제를 통과한 genuine RED를 확인해80dc51d·791d074에 선 커밋한 뒤 보완했다.

두 번의 보완 후 Astra 최종 정적 재검토 PASS이며, 총괄의 샌드박스 밖 로컬 신규11개·공유/component/native12개 통합은23/23 PASS, 실패·취소·생략0이다. 실제 공유32M 경계에서 원 native 작업이 원 장부 거부에 도달한 뒤 최종 PDF_RASTER_LIMIT를 요구하는 assertion도 통과했다. 기존 source-hook은 실제 factory 발생점을 그대로 관측하도록 정비했으며 guard나 charge를 바꾸지 않았다.

이는 오류 분류 보완의 로컬 증거다. 렌더 종료 read/witness 거부의 별도 분류 검증, 전체 회귀·빌드 재검증, 실제 PDF 재확인과25건 원문 필드 대조, 공식 Opus·최종 HEAD CI는 남아 있다. 제품 자원 한도나60초를 추가 확대하지 않았다.

기존 예산/메모리 수명 source-hook4파일의 실제 브라우저 회귀10/10 PASS·skip0을 확인했다. 같은 실제 대표 PDF의 기존180초 비공개 진단도 재실행했다. 원본 해시와 코드 불변이 확인됐고 거부 결과가 이전 PDF_TEXT에서 PDF_RASTER_LIMIT로 바뀌었다. 외부 요청·쓰기·page error는0이다. 제품60초와 shared32M은 그대로이며 진단1건은0건 승인/1건 거부, normalExtraction=false·fieldReconciliation=false다. 정상 추출·25건 완료로 계산하지 않는다.

전체 서버 재실행에서는 VM에 원 함수를 추출하는 숫자 선 테스트3개가 새 오류 생성기를 제공받지 못해 ReferenceError로 실패했다. 실제 생성기를 VM에 주입하도록 하네스만 정비한 뒤 대상4/4를 통과했다. 한도·원 guard·assertion을 변경하지 않았으며 전체 서버 재확인을 진행한다.

하네스 보완 후 전체 서버3346/3346 PASS·skip0, 전체 lint·typecheck·build:school·check:school-artifact PASS를 확인했다. 전체 E2E의 기존 미해결8개와 실제25건 정상 대조를 이 결과로 대체하지 않는다. 공식 Opus 최종 검토와 최종 HEAD 원격 CI도 미완료다. 원격 PR41의 기존 CI는 GitHub 계정 결제/지출 한도 안내로 steps0에서 미시작한 상태를 재조회했으며 결제 설정을 변경하지 않았다.

수정된 제품의 marker consumer 정상/control/covered/blank-target 회귀도4/4 PASS·skip0으로 재확인했다. 기존 Canvas 전체53개는45 PASS/8 FAIL이며8개는 위 legacy API import 문제로 남아 있다. 제품 marker4개 성공으로 이8개를 이식 완료라 하지 않는다.

## 공식 Opus 범위 검토와 미해결 사항

공식 Claude Code2.1.309의 Max 구독·firstParty·claude-opus-5-5/medium으로 공개 원문7파일과 diff만 검토받았다. tool·MCP·재귀 호출을 비활성화했고 학생 자료는 입력하지 않았다. 시작/종료 사용량 화면에서 추가 크레딧 꺼짐과 주간43%→44%를 확인했다. 이 비율 변화를 해당 호출만의 소비량으로 단정하지 않으며 가격표 산정값을 실제 청구액으로 표시하지 않는다.

결과는 **CHANGES_REQUIRED**다. [원문 판정](P8_RESOURCE_OPUS_REVIEW_20261023.json)과 [입력 해시·모델/사용량 기록](P8_RESOURCE_OPUS_REVIEW_METADATA_20261023.json)을 보존했다. 이것은 오류 분류 보완의 범위 검토이며 전체 P8 최종 검토나 실제 필드 정확성 검토가 아니다.

지적은 기존 다른 실행에서 생성된 resource 객체를 현재 glyph callback에 재사용하는 문제와 native tracker/glyph 사이 최초 실패 순서 문제다. 총괄이 공개 원 guard 반례를 실제 로컬 브라우저로 실행해 정상 대조군1 PASS·반례5 FAIL·취소/skip0을 확인했다. 모두 도달·원 native·장부·미발급·정리 전제를 확인한 뒤 최종 오류 분류 assertion에서 실패했다. 해당 재현은 direct glyph API이며 표준 bridge 경로의 도달을 입증한 것은 아니다. 이를 혼동해 제품 전체 exploit이나 실자료 손상으로 단정하지 않는다.

기존 수정·재검토2회 이후의 추가 보완/검토는 사용자 승인 대기다. 제품을 더 수정하지 않았고 통과·병합하지 않았다. 정적 PASS였던 Astra 결과가 Opus의 두 새 반례까지 해소했다는 의미가 아님을 정정한다.

실제 정상 경로의 잔여 PDF_TEXT1건에서도 추가 소실 경로를 숫자 위치 진단으로 확인했다. bridge consumeVisits의 원 PDF_RASTER_LIMIT 뒤 witness replay의 finally restore가 apply→light→visit→sharedState를 호출해 generic refuse로 덮었다. 이는 direct glyph 반례와 별개로 정상 reader에서 확인된 최초 오류 보존 문제다. 진단은 제품60초·상한을 유지하며 원문 값을 출력하지 않았다. 제품은 변경하지 않았고 추가 설계·수정·검토 승인 대기 범위에 이 실제 경로의 미해결 근거도 함께 보고한다.

## 추가 보완 승인과 재현 기준

사용자는 공식 Opus가 지적한 다른 실행 오류 객체 재사용과 native 최초 실패 순서 두 쟁점에 한해 추가 설계·보완, Astra 검토1회와 공식 Opus 재검토1회를 승인했다. 상한 추가 확대·실자료 전송·유료 전환·배포는 포함하지 않는다. 총괄은 현재 제품에서 공개 counterexamples6개를 샌드박스 밖 로컬 재실행하여 정상1 PASS·반례5 genuine RED·취소/skip0을 확인했다. 기커밋된 원 guard·native 전달·부채·정리 전제를 보존하고 두 쟁점을 보완한다.

실행별 분류 권한은 glyph의 private 경계에 두고 public PageInput·render·lease·receipt·오류 속성에 scope나 분류기를 추가하지 않는다. native 최초 실패는 undefined를 포함해 별도 boolean으로 보존하고, 원 native 호출 전에 기록된 실패를 동기적으로 전달하되 원 native 전달은 유지한다. bridge의 진짜 guard는 새 동기 호출 내 원 producer가 생성하고 실제 탈출한 오류만 인증하며 일반 callback의 기존 오류를 재등록하지 않는다. await 전체에 전역 실행 scope를 유지하지 않는다. 이 계약은 아직 구현·검증 완료 판정이 아니다.

현재 승인 범위는 위 두 쟁점이다. 실제 witness finally restore의 별도 원인 소실과25건 정상 추출/필드 대조의 미완료를 이 승인이나 로컬 가상 회귀로 해소했다고 계산하지 않는다. 원 한도·원문/CTM/기여·회계와 최종 공식 검토/CI 조건을 유지한다.

추가 공개 선회귀4개를 보강했다. 원 PDF.js FontFace를 B observer 생성 전에 재사용하면 기존 font 보안 전제에서 막히는 준비 문제를 찾아, A 폐기 후 B observer를 먼저 만들고 같은 공개 PDF를 새 loading/page/font/source/pinned replay로 구성했다. 제품 font guard·기존 assertion·원 resource guard는 바꾸지 않았다.

총괄 최종 RED 재실행은10개 중 정상1 PASS/반례9 FAIL·취소/skip0이다.9개 모두 donor 분류·native 최초 실패 분류의 목표 assertion에 도달했고 setup/import 실패는 없었다. 폐기한 page A의 실제 LIMIT를 새 page B의 font/render/hook에 재투척하는3개와 native 최초 undefined 후 후속 실제 resource 거부1개도 genuine RED다. 해당 선회귀를 명시적으로 커밋한 뒤 제품 보완을 진행한다.

## 실행별 보완의 첫 로컬 검증과 총괄 추가 반례

네 제품 파일에서 glyph private firstFailure/resourceFlag, native owned-context 채널·hasFailure·최초 실패 동기 전달, bridge 내부 함수 등록표와 동기 호출별 born identity를 구현했다. 일반 callback은 현재 실행의 분류 권한을 공급하지 않는다. render continuation은 실행 시 새 동기 invocation을 열고 await 중 ambient 상태를 유지하지 않는다. legacy factory/predicate는 별도 unscoped producer로 유지하되 현재 glyph 인증에 쓰지 않는다.

총괄 샌드박스 밖 로컬 신규10+기존11은21/21 PASS다. native32/component/shared 통합은12개 중6개가 먼저 PASS, 나머지6개는 구형 latch 진단 anchor 때문에 import 전에 실패했다. 최초 대입을 관측하는 읽기 전용 anchor만 reportFailure의 실제 대입 위치로 옮긴 뒤 같은6개 모두 PASS했다. guard·장부·판정·assertion은 바꾸지 않았다. 따라서 제품 동일 상태의 통합12개도 통과했지만 전체 E2E/실제25건/최종 CI 성공은 아니다.

승인된 Astra 추가 정적검토1회는 위 두 쟁점 범위 PASS였다. 그 후 총괄은 mutable WeakMap.get으로 미등록 hook 조회를 바꿔 private glyph failure sink를 받게 하는 경로를 추가 발견했다. 원 independent replay donor·현재 미소진 장부·native 전달·정리와 실제 공격/hook 도달 전제 뒤 REGISTRY_LOOKUP_RESOURCE_SINK_RED를1/1 재현했다. 이는 같은 오류 재사용 분류 경계의 잔여 문제이며 한도 우회나 실제 학생 자료 노출을 확인한 것이 아니다.

공식 Opus 재검토 전 이 반례를 선 커밋하고 새 provenance 조회가 가변 collection 메서드/생성자를 따라가지 않도록 보완한다. 이 후속 소스는 Astra가 앞서 본 정확한 버전과 다르므로 앞선 PASS를 최종 소스 검토로 재사용하지 않는다. 공식 Opus에 최종 변경과 이 반례를 함께 제공한다.

## 추가 승인 보완 · 최종 로컬 재검증

새 provenance 권한이 사용하는 WeakMap/WeakSet 생성자·조회/등록/소유 판정·Reflect.apply를 모듈 초기화에 고정했다. bridge 등록 대상 descriptor 열람도 고정했다. 이는 초기화 후 callback의 가변 prototype 조회를 따라 private sink를 노출하던 잔여 경로의 보완이며 초기화 전 realm 신뢰나 제품 전체 intrinsic 보안을 보증하지 않는다. API·실제 상한·원 차감·native 전달은 바꾸지 않았다.

총괄이 샌드박스 밖 로컬에서 동일 소스로 provenance22/22, native32/component/shared12/12 PASS·취소/skip0을 확인했다. mutable registry lookup 회귀는 수정 전 genuine RED에서 수정 후 PASS로 바뀌었다. 전체 타입·lint, 학교용 빌드·산출물 검사도 PASS다.

서버 첫 실행은3343/3346 PASS였다. 실패3개는 숫자 VM 하네스가 기존 factory 이름만 주입해 새 resourceError closure를 해석하지 못한 ReferenceError다. 실제 source guard·assertion·cap·부채 계산은 유지하고 현재 실제 producer의 createError만 VM에 연결한 뒤 대상4/4, 전체3346/3346 PASS·skip0을 재확인했다. 이 숫자 하네스는 오류 출처 인증이나 실제 Canvas 통합의 증거가 아니며 앞의 브라우저 검사와 구분한다.

승인된 공식 Opus 추가 재검토1회에 최종 공개 소스4개·공개 브라우저 회귀2개와 이전 검토 이후 diff만 전달했다. 입력에는 실제 학생 자료가 없으며 범위는 오류 재사용과 native 최초 실패 순서 두 쟁점이다. 별도 전용 디렉터리 공식 CLI2.1.309, firstParty/claude.ai/Max 인증·주간44%·추가 크레딧OFF를 새로 확인했다. safe-mode·MCP없음·tools없음·no-session-persistence·medium을 사용했다. 판정과 실제 모델 ID는 반환 후 기록한다. 이 호출은 전체P8 최종 검토를 대체하지 않는다.

원격 기존 실행39872615017은 현재도 failure다. check-run annotation을 재조회해 계정 결제 또는 spending limit 문제로 job이 시작되지 않았음을 확인했다. 이번 소스의 최종 HEAD CI는 아니다. 결제 설정·한도를 바꾸거나 보호 규칙을 우회하지 않았다. 실제25건 정상 추출/원문 필드 대조·별도 witness finally 오류 소실·legacy 회귀8개·전체 최종 검토/최종CI가 남아 병합·배포하지 않는다.

공식 추가 재검토는 실제 응답 모델claude-opus-5-5·1turn·web0·164,223ms로 반환됐고 CHANGES_REQUIRED였다. [판정 원문](P8_RESOURCE_SUPPLEMENTARY_OPUS_REVIEW_20261023.json)과 [범위·사용량 기록](P8_RESOURCE_SUPPLEMENTARY_OPUS_METADATA_20261023.json)을 보존했다. 최초undefined실패 순서 보존은 인정했지만, 현재 관측 context의 토큰을 외부 replay에서 caller 지정visits0으로 거부시키면 tracker 전용 producer가 관측 채널에보고하는 F1 HIGH가 남았다. 사전/사후 주간44%·추가크레딧OFF이며 가격표환산값을실제결제로표현하지않는다.

인접 source/font·sparse 수명27개도 총괄 로컬 재실행했다. 최초24PASS/3FAIL은 구factory·copy helper 이름을 관측하는 테스트 anchor mismatch로 import전에실패했다. 같은 실제reserve/copy위치로만 anchor를맞추고 기존guard·계측·assertion을 유지해27/27PASS·취소/skip0을 확인했다. 두 실패실행을제품반례RED로계산하지않는다.

추가승인한Astra검토1회와공식Opus재검토1회는모두소진했다. 새F1공개반례를확인하고현상태를동결하며, 추가제품수정·공식재검토를통과한것으로처리하지않는다.

F1 반례를 실제 브라우저로 확인했다. 첫 시도는 렌더 시작에 replay 거부를 일으켜 후속 native 호출이 중단되었으므로 마지막 분류 assertion에 도달하지 못했다. 이를 genuine RED로 세지 않았다. 같은 원 PDF 렌더와 RGBA 동등성 확인 뒤 현재 context 토큰의 replay 한도0을 호출하도록 옮겼다. 정상 native 호출 수·원 RGBA 동등성·render task 완료·현재 장부 미소진·replay 전후 부채 불변·resourceFaults0·정리 전제가 모두 통과한 뒤 CURRENT_TOKEN_CALLER_REPLAY_LIMIT_RED에서 기대 generic 대신 실제 PDF_RASTER_LIMIT로1/1 실패했다. F1은 정적 추정이 아닌 실제 공개 반례로 확인됐으며 제품 수정 없이 보존한다.

## 현재 토큰 replay F1 한정 후속 승인

사용자가 F1 결함 보완과 공식 Opus 재검토1회를 추가 승인했다. 기준e91647e의 공개 현재 토큰 반례를 총괄이 샌드박스 밖 로컬에서 다시 실행해 CURRENT_TOKEN_CALLER_REPLAY_LIMIT_RED 1/1을 확인했다. 같은 native 원문 렌더·RGBA 동등성·관측 장부 미소진·replay 전후 부채 불변·실제 replay 거부·정리 전제를 유지한다.

범위는 caller 지정 replay ceiling과 tracker 자체 자원 소진의 출처를 분리하는 최소 수정이다. 실제 tracker guard의 owned producer·최초 실패, native 전달·CTM·메모리·기여·장부와 모든 원 상한을 유지한다. 승인 범위에 상한 확대·실자료 전송·유료 전환·병합·배포는 없다. 공식 Opus는 최종 소스와 공개 반례를 새 세션에서 검토하며 전체P8 최종 게이트와 구분한다.

F1 제품 수정은 native-transform-recipe.ts 한 파일이다. caller replay cost/ceiling 거부만 module-private unscoped producer로 만들며, tracker 실제 guard의 producer·부채·최초 실패와 catch t.fail 정리를 보존한다. 총괄 로컬 Chromium에서 현재토큰 회귀는 genuine RED→PASS, provenance23/23·native recipe10/10·현재32M/component/shared12/12 PASS·skip0을 확인했다. 서버3346/3346·타입·대상lint/포맷·학교용빌드·산출물검사도 PASS다.

추가로 실행한 옛 resource policy1개는 자체16M 정확경계/다음1회 차감·native전달·정리 assertion 이후 constructor16M+1 거부 기대에서 실패했다. 기준e91647e도 constructor 상한은 이미32M이었고 F1 diff는 그 경계를 바꾸지 않았다. 옛16M 전역 상한과 승인된32M 후보의 계약 불일치이며 테스트를 삭제·skip하거나 기대값을 완화하지 않았다. 전체E2E 통과는 아니다.

공식 F1 재검토는 실제 응답 모델claude-opus-5-5·52,493ms·1turn·web0으로 PASS를 반환했다. [판정 원문](P8_RESOURCE_F1_OPUS_REVIEW_20261023.json)과 [입력 범위·사용량 기록](P8_RESOURCE_F1_OPUS_METADATA_20261023.json)을 보존했다. 사전/사후 Max·주간44%·추가크레딧OFF를 확인했다. 판정은 F1 출처 분리와 기존undefined-first/provenance 보존에 한정되며 실제25건·별도witness 오류 소실·전체E2E·최종CI 승인이 아니다.

Opus의 LOW 비차단 검증 공백 제안에 따라, 동일현재token의 정상replay가 충분한caller한도에서허용되고 원tracker장부를정확히소진한뒤 같은replay가실제t.visit에서LIMIT로거부되는 별도 양성회귀를 추가했다. source의원visit진입을읽기전용hook으로관측하며 branch·카운터·결과를바꾸지않는다. 이 추가테스트는 Opus가 직접 본 버전에 포함되지 않으며 제품 소스는 검토 시점과 동일하다. 총괄 실제 결과는 다음 검증 기록을 따른다.

추가양성회귀를포함한최종provenance24/24 PASS·취소/skip0을 총괄 샌드박스 밖 로컬 Chromium에서 확인했다. 충분한caller한도의정상동일tokenreplay비용과실제부채증가가일치했고, tracker정확소진후원visit진입·LIMIT·부채비환급·다음1회거부·원native/RGBA·정리전제를통과했다. 제품4파일의해시는공식Opus입력manifest와전부일치했다. 추가테스트만검토이후보강됐으며정식추가Opus호출은하지않았다.
