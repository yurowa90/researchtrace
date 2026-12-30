# P8 글꼴 바이트 작업량 후보 · 2026-11-03

제품에 연결하지 않은 가상 실험이다. 일반 PDF reader, kordoc 검수 화면, 운영 기본값은 변경하지 않는다. 원격 CI·push·병합·배포·운영 쓰기는 보류한다.

## 확인한 문제와 독립 검토

기준 `de335ef`에서 학년 표식은 `usedYears` Set으로 중복 제거된다. 파서는 표식마다 한 번 호출하며, 호출 전후에 first/verification pass의 source/font guard를 실행한다. 같은 items를 캐시하는 방식으로 해결할 제품 중복 호출은 확인되지 않았다. 공개 slope 테스트의 parser 전 추가 query는 제품 호출과 구분한다.

Sol의 호출 추적과 Astra의 설계 검토 뒤, 공식 Claude Code 2.1.317 / `claude-opus-5-5` / medium으로 코드 발췌의 독립 설계 검토를 받았다. 판정은 **NEEDS_CONTRACT_CHANGE**다. 제품 구현의 최종 PASS가 아니다. 공식 `claude.ai`·`firstParty` 구독 인증과 같은 디렉터리의 주간 사용량67%·추가 크레딧 꺼짐을 확인했다. 학생 자료·비밀값은 검토 입력에 포함하지 않았다.

단순 캐시는 resolver·FontFace·callback 사이 변조를 놓칠 수 있다. 페이지 배치도 한 호출의 네 guard를 유지하므로 이전 실패를 해결한다고 보장할 수 없다. 권고 후보는 일반 callback 경로를 보존하고 내부 고정 counter에서만 바이트 검사 작업 단위를 바꾸는 것이다.

## 후보의 범위

- 테스트 fixture에만 구현한다. `lib/`·`app/`에서 import하지 않는다.
- 고정 counter를 직접 소유한 객체만 식별한다. 임의 `visit` 함수를 신뢰 객체로 등록하는 API는 없다.
- 일치하는 길이 N의 일반 경로는 `1 + N`, 후보 경로는 `1 + ceil(N / 8)`회 청구한다. 최대8바이트를 오름차순으로 모두 비교하며 첫 불일치에서 중단한다.
- counter는 고정8,000,000이며 source 비교와 일반 `visit()`이 같은 상태를 소진한다. 복사 객체·Proxy·prototype 파생 객체는 빠른 경로 권한을 얻지 못한다.
- 후보의 shared/resizable/detached buffer는 지원하지 않는다. intrinsic 범위를 사용하여 own-property 위장을 피한다.
- generic callback의 바이트별 mutation·예외 순서는 보존한다. 실제 guard wrapper의 abort·재진입·resolver·FontFace 수명은 이 순수 후보 검사로 입증하지 않는다.

**8M 숫자가 같아도 허용 작업량은 증가한다.** 기존 예산과 동등하다고 표현하거나 실제 읽기에 조용히 적용하지 않는다. 메모리 한도나 원문 검증을 바꾼 것은 아니지만, 제품 연결에는 변경된 비용 계약과 새 경계 검증이 필요하다. 바이트 읽기 횟수 자체는 줄지 않으므로 처리 시간 감소도 주장하지 않는다.

바이트 비교에만 예산을 쓴다는 가정에서도 허용량은 약64M byte 비교로 최대8배가 된다. 실제로는 길이 검사와 다른 작업도 같은 counter를 사용하므로 이보다 적다. Node24.19.0에서 검증했으며 `ArrayBuffer.prototype.resizable/detached` intrinsic getter가 없으면 후보는 모든 입력을 거부한다. 다른 런타임의 지원 범위는 미검증이다. shared/resizable/detached 거부는 **closed 경로의 두 인자**에 적용하며 generic 경로의 기존 동작을 바꾸지 않는다. unsupported 입력도 첫 visit1회를 소진한다.

## 비교 기준

현재 제품의 `equalBytes`·`byteLength` 함수만 TypeScript AST로 추출해 가상4,099바이트를 비교했다. 결과는 일치이며 visit4,100회다. 제안 비용514회와 다르다. 이는 새 비용 계약에 대한 동작 RED이며 기존 제품 오류 판정이 아니다. 신규 모듈 부재로 생기는 import 실패와 구분한다.

현재 제품의 가상 단위검사109/109, 샌드박스 밖 로컬 Chromium의 `local-context-form`11/11과 `semantic-source-font-slope` natural-repeat1/1을 확인했다. 마지막 검사는 정상 native/등록 전제를 확인한 뒤 기대한 예산 거부·권한 폐기를 검증한다. 실제 학생부 정상 추출 성공이나 전체 브라우저 PASS를 뜻하지 않는다.

## 후보 구현과 결함 보완

독립 선 테스트17개를 `f2beb31`에 먼저 커밋했다. 모듈 부재17실패는 API RED로 기록하고 위의 기존 함수 비용 비교와 구분한다. 가상 후보 구현 뒤17개가 통과했지만 Astra 정적 검토에서 바이트가 아닌 typed array의 prototype 위장 결함을 발견했다.

총괄은 `Float64Array(+0)`와 `Float64Array(-0)`의 실제 backing bytes가 다른데도 후보가 같다고 판정하는 반례를 실행했다. 위장 prototype과 own `Symbol.toStringTag` 두 실패를 `c10c884`에 선 커밋한 뒤, intrinsic typed-array tag로 실제 Uint8Array 여부를 검사하도록 보완했다. 이후 **19/19 PASS·skip0**이다. 이는 순수 가상 후보 범위이며 기존 제품 parser의 결함을 발견했다는 의미는 아니다.

공식 Opus 첫 후보 검토도 같은 타입 식별을 차단했다. 해당 보완과 Astra 정적 재검토 뒤, Opus의 비차단 권고를 따라 owned 인자의 속성 위장과 실제 제품 함수 대비 generic 차등 trace를 추가했다. 현재 **21/21 PASS·skip0**이다. 차등 검사는 원 함수 두 개의 SHA-256을 고정하고 callback 교체·바이트 변경·동적 length·undefined를 포함한 예외를28개 가상 조합에서 비교한다. 모든 입력·환경에 대한 동등성 증명은 아니다.

## 남은 조건

후보의 독립 바이트 oracle·변조·정확/부족 예산·generic callback 검증과 공식 최종 범위 검토를 기록한다. 제품 연결은 아직 하지 않는다. 실제1건 재실행과25건 정상 reader 대조는 후보의 결과만으로 완료 처리하지 않는다. kordoc 경로의 기존25건 로컬 대조와도 구분한다.

로컬 검수의 저장·재조회는 같은 component 수명 안의 메모리 왕복이다. 파일 내보내기·재시작 후 복구·운영 영구저장이 아니다. 다른24건의 사람 검수, 학년 귀속 의미·교육과정 확인, 구형 marker 회귀와 전체P8 검증은 남아 있다.

## 최종 범위 검토와 상태

공식 Opus 후속 **PASS_SCOPED·차단0**, Astra 타입 보완 정적 PASS다. 검토된 fixture 구현 SHA는 `430e23e7d41257759b6204d49f03e1376c9ddb5c0887fe60c5623b8d48bd30a6`이며 그대로다. 검토 후 비차단 권고인 unsupported 첫1회 청구와 타 realm Uint8Array 두 테스트만 추가해 총괄이 **23/23 PASS·skip0**를 확인했다. 대상 lint·형식·diff 검사도 통과했다. 테스트의 최종/검토 당시 SHA와 검증 구분은 [구조화 기록](P8_SOURCE_FONT_BYTE_REVIEW_20261103.json)에 남긴다.

제품 연결 전에 factory 접근 범위, 같은 페이지 geometry와 공유할 counter, 실제 guard wrapper와 첫 오류·abort·재진입, intrinsic 호출 고정, 새 비용 경계를 검토해야 한다. 후보 비용 계약의 로컬 적용은 승인 대기로 남긴다. 이번에는 실제 자료 재추출·전체 서버/브라우저·빌드·원격 CI를 하지 않았으며 제품·운영 값도 그대로다.

## 후속 승인·별도 로컬 연결

위 비연결 상태 이후 사용자가 별도 로컬 후보 연결과 실제1건 비교를 승인했다. 원 fixture는 그대로 유지하며 별도 Vite 변환으로 검증했다. 10쪽 reader 반환은 관측했지만 파서 차단으로 필드 추출은 실패했다. [후속 결과](P8_SOURCE_FONT_BYTE_INTEGRATION_20261103.md)를 현재 상태로 따른다. 제품 기본값·운영 변경·원격 CI·병합·배포는 보류다.
