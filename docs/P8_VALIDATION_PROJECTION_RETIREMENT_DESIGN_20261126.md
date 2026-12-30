# P8 검증 전용 픽셀 복사본 수명 보완 설계

상태: Astra 공개 코드 독립 정적 검토에서 수명 종료 근거를 확인했다. 선 테스트7951d9c·구현9895788과 로컬 검증을 마쳤다. 공식 Opus 5.5 선 검토 PASS_DESIGN·최종 정적 PASS_SCOPED·차단0이며 실제1 재확인은 6쪽 메모리 제한으로 거부됐다. 정상1·정상25는 남아 있다. prefix 후보의 PASS에 포함되지 않는다.

## 목표와 범위

prefix 후보 `ceb6257`을 유지하며, 모든 paint 검증의 마지막 문장에서 이후 사용하지 않는 clipped와 fullyClearedPixels 소유 복사본만 회수하는 별도 기본 off 옵션을 제안한다. 제품 원본·원본 목록·borrowed 비용·시간/메모리/방문 한도·안전 판단은 그대로 둔다. 실제 자료의 내용이나 진단은 설계 입력으로 쓰지 않는다.

## 공개 코드 근거

`lib/trace/record-extract/text-composition-plan.ts`에서 두 목록은 projectPaint의 복사, subsets의 검증, safe 판정의 clear.length와 support/clipped.length 비교까지 사용된다. 그 이후에는 실제 읽기가 없고 band의 opaque subset clipped subset support 문장은 부분집합 관계의 주석이다. support와 opaqueOverwritePixels는 후속 분석에서 사용하므로 기존 prefix 경계 밖에서는 해제하지 않는다. 첫 text 이전 prefix는 기존과 같이 네 목록을 해제한다.

## 최소 변경 계약

- 새 boolean 옵션 `retireValidationOnly`는 기본 false이고 true이면 enabled, preserveSelection, retirePrefix가 모두 true여야 한다. 잘못된 옵션은 파일 읽기 전 거부한다. false/미지정은 기존 생성 코드·manifest 바이트를 그대로 유지한다.
- 기존 `retirePaint(p)`를 새 후보에서만 `retirePaint(p, whole)`로 바꾼다. whole=true면 기존 네 목록, false면 clipped/fullyClearedPixels 두 목록만 회수한다. 같은 paint에 두 회수 함수를 순차 호출하지 않는다.
- 기존 마지막 mode0 step·hasCandidate·previousMode0Fill 후 첫 text 여부로 prefixOpen을 갱신한 다음, 회수 함수를 딱 한 번 호출한다. 검증 실패 paint와 finally에는 적용하지 않는다.
- 모든 대상 목록의 livePixels 확인·길이 읽기·회수량 산출·안전정수/잔량/R 범위 검사를 참조나 회계 변경 전에 끝낸다. 검사 통과 뒤 대상 필드만 null, resident 감소, R 증가 순서로 처리하고 실패 가능 작업을 두지 않는다.
- compact 소유 회수량96+4L, ordinary32+8L과 borrowed/임시 descriptor32 유지 정책은 기존과 같다. D+R 상한과 완료 paint 경계의 rawResident=candidateResident+D+R, 선택의 cap-resident-D-R은 유지한다.
- 원본 성공 입력의 최종 의미 필드·방문·dense/band/rows를 유지하고 peak는 실제 보유 예약의 과거 최대값이다. 원본이 자원 부족으로 실패한 입력의 최초 오류까지 같다고 보장하지 않는다.
- 지원되는 모든 text mode, unsafe, empty, geometry/image를 포함한다. 부분 회수 뒤 support/opaque는 살아 있어야 한다. prefix의 네 목록은 한 번만 회수한다. caller, sourceSlot, signature, source, invalid, 순서는 유지한다.
- 해제는 여전히 검증 루프 마지막 문장이다. 그 뒤 local LivePaint를 읽지 않는다. 기존 아홉 후속 livePixels 가드는 그대로 둔다.

## 검증 순서

1. Astra 공개 코드 독립 검토와 공식 Opus 선 검토에서 설계·필수 반례를 확정한다.
2. 원본과 현재 후보 기준의 가상 성공/거부·원자성·실제 잔량·peak·호환성·중복 해제 선 테스트를 만들고 RED를 확인해 커밋한다.
3. 별도 기본 off 후보만 구현한다. 관련 순수 회귀·타입 진단 대조·대상 lint, 샌드박스 밖 localhost-only 공개 원문 브라우저 검사를 수행한다.
4. 공개 코드·가상 사례로 공식 최종 검토 후, 승인된 로컬 실제1 비교 경로에만 연결한다. 정상 반환 뒤 독립 로컬 기준과 필드를 대조하고 정상25로 확대한다.

새 한도 확대·원격 CI·push·병합·배포·운영 자료 변경·외부 실자료 전송은 포함하지 않는다. 효과는 가상 회계와 로컬 실행으로 측정하며 RSS 또는 실제 정상 추출 성공을 미리 보장하지 않는다.

## Astra 독립 검토의 필수 반례

1. clear가 비어 있지 않거나 clipped가 support의 진부분집합인 text의 invalid 판단을 해제 전에 보존한다. fill/stroke·mode·unsafe별 의미와 방문 수를 raw와 비교한다.
2. 길이0/63/64/65, Array/Uint32Array 혼합, 면적 cutoff, caller 필드 간 alias에서 소유 복사본별 회수량을 독립 계산한다. 원본 값·identity는 유지한다.
3. prefix→text→geometry에서 네 목록과 두 목록 회수 경로가 상호 배타적인지, malformed/subset/slot/마지막 step 실패와 R overflow·재해제 직후 실제 잔량·참조가 원자적으로 보존되는지 확인한다.
4. dense/band/rows 경계·음수 virtual available·후속 geometry 가림·text opaque 겹침에서 support/opaque 소비와 의미·선택을 유지한다.
5. 해제 직전 peak가 최종 잔량보다 큰 사례의 exact/one-short cap, false의 기존 코드/manifest, 잘못된 옵션, 호출 초기화를 확인한다.

기존 prefix 전용 관측 hook은 새 부분 해제를 증명하지 못한다. 새 두 경로를 구분하는 독립 길이 회계가 필요하다. 실제 문서 성공을 예측한 검토가 아니다.

[공식 선 검토와 총괄 정정](P8_VALIDATION_RETIREMENT_OPUS_DESIGN_20261126.json). 문서의 행번호에 의존하지 않고 선 테스트가 AST로 마지막 소비와 후속 읽기를 확인한다.

## 선 테스트 전제 보정

공식 검토의 손계산 수치는 기대값으로 바로 복사하지 않는다. cap에 따라 dense에서 band로 바뀌므로 같은 분기·rows가 유지되는 exact/one-short 경계를 별도로 확정한다. 후속 geometry는 [A,B,G] 순서에서 G의 겹침/비겹침 대조로 support 생존을 검증한다. [A,G,B]는 인접성이 이미 끊겨 가림 검사가 공허하다. clipped 길이65에는 support도65 이상이어야 한다. 부분 해제 후 support와 opaque 길이는 각 원래 길이를 유지하며 서로 같다고 가정하지 않는다. 전역 변조는 단일/마지막 paint helper 또는 즉시 복구 범위에서만 실행해 다음 projection의 기존 거부와 구분한다.
