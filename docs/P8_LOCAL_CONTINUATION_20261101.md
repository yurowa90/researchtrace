# P8 로컬 후속 검증 · 2026-11-01

이 문서는 실행 순서대로 누적한 기록이다. 초기 기준은 `733a016`이며, 마지막 절의 후속 검증부터 일반 P1 제품 분기가 추가되었다. 운영 한도는 계속 유지했다. 실제 원문은 총괄의 비공개 로컬 브라우저에서만 다루고, 모델 검토에는 공개 코드와 가상 PDF만 전달했다.

## 실제 학생부 1건

최신 `browserRecordSession`의 일반 경로는 수락0·거부1이며 최종 고정 오류 코드는 **PDF_TIMEOUT**이다. 첫 실행의 넓은 오류 집계는 별도 보존하고, 오류 메시지의 고정 코드만 식별하도록 진단을 좁혀 다시 실행했다. 성적·출결·세특 출력은0이다. 원본 사전/사후 해시는 승인 원본과 같고 외부 요청·쓰기·페이지 오류는0, 로컬 PDF GET은1이다. 이는 운영 계정 권한 검사가 아니다. 같은 실패를 25건 반복하거나 기존 자동 대조 성공으로 덮지 않았다.

2026-10-29의 kordoc IR25건 분석·문맥·초안 저장/재조회 일치25/25는 별도 경로의 과거 검증이다. 이 저장은 화면 컴포넌트 수명 내 메모리이며 영구 저장이 아니다. 오늘 다시 실행한 결과로 쓰지 않는다. 현재 사람 검수 기록은1/269쪽이고 새 승인은0이다. 교육과정2022 가정은 사용자 확인 대기다.

2026-11-01 현재 제품과 동일한 공개 격리본에서 kordoc 후보 어댑터를 다시 검사했다. 저장/재조회48/48·샌드박스 밖 TRACE 합성 UI5/5가 통과했으며 잘못된5문맥 저장의 원자적 거부·학생/검수자 전환 뒤 초안 비부활을 확인했다. 컴포넌트 메모리 저장이며 실제IR25건 재실행·운영 쓰기·영구 저장 검증은 아니다.

## 공개 회귀와 독립 분석

- Astra는 구형8개가 현재 API에서 그대로 동등 이식될 수 없음을 확인했다. 페이지 안 기여의 `verified`와 reader의 경계 접촉 거부를 구분하고, 옛 폭1/butt 사선과 현 지원 pen 정책, caller border 목록과 source 경계를 혼동하지 않는다. 기존8개 등록은 유지한다.
- 아직 실행되지 않은 `global-earlier-glyph`를 위한 공개 선 테스트2개를 준비했다. 같은 형태의 `union-corners` 양성, 실제 alpha 교집합과 source/native 결합, 무관 glyph 보존, marker 권한 거부·reader 차단·dispose를 확인한다. 기존278개 assert 호출의 본문은 보존했다. 총괄의 실제 native2/2가 통과했다. 음성의 실제 alpha 교집합은6px이며 앞선 native-group-not-verified에서 거부됐다. 후행 global-glyph-support-contact 분기에 도달했다고 주장하지 않는다.
- Sol은 일반 P1 네 RED와 이미 구현된 private clipped P11을 분리했다. 일반 pass0/1은 픽셀당12/20B high-water를 따로 고려해야 하며, readbackRows 명시 여부와 선택적 read callback에 따라 방문 비용이 달라진다. 별도 선 테스트 비용표·동결 manifest 없이 P11 상수를 그대로 복사하지 않는다. 공식 Opus는 보완된 선 테스트 계약을 조건부 승인했다. visits-only의 close 추가가 최초 오류 순서를 바꿀 수 있다는 지적을 반영해 T3를 read callback 존재 시로 제한했다. 제품 구현은 아직 승인하지 않았다. [선 테스트 계약](P8_GENERAL_LEAF_PRETEST_CONTRACT_20261101.md)을 따른다.

일반 P1 원 브라우저4개를 동일 제품의 격리 snapshot에서 총괄이 다시 실행했다. 모두 픽셀·원문 oracle·고정 peak/read/debt 전제를 지난 뒤 `P1_LEAF_COALESCE_RED`로 실패했으며 취소·skip은0이다. 새 계산기는 독립 구현16개와 기존P11 21개를 합쳐37/37 통과했다. Astra의 별도5개 손계산도 일치하고 차단 의견은0이다. 공개 frozen sparse/tall의 네 입력에서 예상 leaf1032→516/5418→3436을 재현했지만 이는 실제 후보 native 성능 측정이 아니다. 구현 전 전체 방문 manifest와 주소화된 오류 주입은 남는다.

Opus F7의 sparse 예시 부호 오류는 원문을 보존한 채 계약의 정정 절에 명시했다. 실제 frozen L1/C160에서는 한 leaf의 증가량이−69이며, visits-only의 증가 가능성과 구분한다. 제품 동작을 바꾼 것이 아니다. 계산기와 선 테스트는 `04e31f0`에 로컬 커밋했다. [검사·검토 근거](P8_GENERAL_LEAF_PLANNER_VALIDATION_20261101.json).

원격CI·push·병합·배포·운영 자료 변경은 보류한다. 전체 최종 브라우저 재실행, P8 공식 최종 검토, 실제25건 정상 추출·원문 필드 대조·사람 검수는 완료하지 않았다. 상세 실행 수치는 같은 이름의 JSON에 기록한다.

다음 전체 방문 관측은 [후속 구현 계약](P8_GENERAL_LEAF_MANIFEST_PLAN_20261101.md)에 따라 기존 trace의 경계 부족을 보완한다. 이 문서는 읽기 전용 설계이며 새 native 성공 증거가 아니다.

## 글자 접촉 검사 후속 검토

공식 Opus5.5/medium 최초 검토와 후속1회 모두 `PASS_STATIC_SCOPE`다. 최초 검토의 reason 허용 집합·bridge 관측을 native 직접 관측으로 부르는 표현·미확인 이벤트 kind 처리를 보완했다. 거부 사유를 실제 관측한 `native-group-not-verified`로 고정하고, 이벤트 kind/글꼴 누락은 별도 관측 오류로 남긴다. 총괄 재검사2/2(105372.9835ms, skip/cancel0)가 통과했다. 뒤쪽 global-glyph-support-contact 분기의 실행 증거는 여전히 없다.

후속 검토에 생략된 `contactNativePrerequisites`의 관측 오류 단언은 총괄이 현재2514행에서 확인했다. 새로운 제품 수정은 필요하지 않았다. 후속 검토는 출력 상한8000·최대1turn을 해당 프로세스에만 적용했고22.218초/1turn으로 반환됐다. 주간 사용량은 전후53%이며 표시된 가격표 비용을 실제 API 청구액으로 해석하지 않는다. [검토 원문](P8_MARKER_CONTACT_OPUS_REVIEW_20261101.json), [실행·제한·근거](P8_MARKER_CONTACT_OPUS_METADATA_20261101.json).

승인된 실제 PDF25건의 읽기 전용 해시 재확인은25/25 일치·누락0·불일치0다. 이는 새 원문 필드 대조나 사람 검수 완료를 의미하지 않는다.

일반P1의 frozen reference 관측 하네스와 선 테스트12개를 구현했다. 가상TS변환의 SETUP 실패를 고친 뒤 총괄 샌드박스 밖 native12/12·구문/lint/format이 통과했고 Astra 범위 정적 검토 차단0이다. 원본 결과·callback/native 순서의 중립성과 read/pixel 경계를 검증한 것으로, 제품 최적화·전체 방문 manifest·오류 주입·실제PDF 정상 추출을 완료한 것은 아니다. 다음은 동결 trace 기반 전체 방문 manifest와 주소화 오류 선 테스트다. [실행 근거](P8_GENERAL_LEAF_HARNESS_VALIDATION_20261101.json).

## 전체 방문 검증과 주소화 오류 전제 후속

일반 P1의 전체 callback 검증 도구를 구현하고 공개 동결5종·가상 단위 합계20/20을 확인했다. 마지막 read의 여러 chunk 사이 paint 누락을 보완했으며, 모드별 순서와 retained 메모리 증가의 독립 단언을 추가했다. 공식 Opus 후속 판정은 `PASS_SCOPED_TEST_ORACLE`이다. 첫 요청은 출력 한도 오류로 판정이 없었고, 완결된 최초 검토의 F1은 원본 근거 재대조 후 철회, F2는 fail-closed 유지, F3는 순서 검증 보강으로 해결했다. 제품·native 메모리·P8 최종 승인은 아니다. [검증](P8_GENERAL_LEAF_MANIFEST_VALIDATION_20261101.json), [검토 원문](P8_GENERAL_LEAF_MANIFEST_OPUS_REVIEW_20261101.json).

frozen 원본 callback 주소에 ordinary/LIMIT 오류를 주입하는 별도 도구와 총괄 native6개를 구현했다. 처음에는 반환 DTO를 잘못 비교한5개가 실패했으며, 비교 두 곳을 보완한 뒤 샌드박스 밖 로컬 Chromium에서6/6·42108.764167ms·skip/cancel0을 확인했다. 정확 prefix·실패 전 committed 합·최초 오류·추가 paint/read 차단·harness dispose 전 scratch 정리·같은 page 새 capture 회복을 확인했다. 동일 lease 회복이나 미래 T-stage/64B/메모리 한도 검증은 아니다. [실행 근거](P8_GENERAL_LEAF_NATIVE_FAULT_VALIDATION_20261101.json).

다음은 미래 후보의 callback/native 주소 연결, 조건부 T3·메모리·재진입·descriptor 실패 및 row-mask 선 테스트다. 이를 실제 실행·커밋한 뒤 일반 P1 제품 분기를 구현한다. 현재 제품은 `733a016`과 같으며 일반P1 원4RED·구형API8개·실제 정상 reader의 PDF_TIMEOUT·사람 검수1/269쪽은 남아 있다. 원격CI·push·병합·배포·운영자료 변경 보류를 유지한다.

## P8 일반 읽기 최적화 구현·로컬 검증 (2026-11-01 후속)

- 선 테스트 `fb21d84` 뒤 일반 leaf/P1 분기 57줄을 구현했다. pass0/1의 12/20B, 임시64B, 최대16행과 historical peak를 적용하며 원 read·private P11·자원 한도는 바꾸지 않았다.
- 총괄 샌드박스 밖 로컬 Chromium에서 새 후보20/20, 기존 P1·row-mask·P11 회귀17/17을 확인했다. 원P1 네 RED가 모두 GREEN이며, 타입·전체lint·변경포맷·보호 소스2/2도 통과했다. 전체 브라우저/서버/빌드를 다시 실행한 결과는 아니다.
- Astra는 코드 차단 사항을 찾지 못했고 공식 Opus5.5/medium은 변경57줄의 `PASS_STATIC_SCOPE`를 반환했다. 전체P8·실제자료 정확성·출시 승인이 아니다. 일부 추가 fault/변이/비대상 경로 검사는 여전히 남는다.
- 바뀐 제품으로 실제 원문1건을 총괄 비공개 로컬에서 다시 읽었으나 **PDF_TIMEOUT**이었다. 원본 전후 해시일치·외부 요청0·쓰기0이며 성적/출결/세특 출력은0이다. 같은 실패를25건 반복하지 않았다. 기존 kordoc 화면·메모리 왕복과 구분한다.
- 다음은 실제 읽기의 단계별 시간 관측과 남은 일반P1 안전 경계 검사다. 사람검수1/269쪽·교육과정 확인·정상reader25건·구형8개·전체검사/P8최종검토는 미완료다. 원격CI·push·병합·배포·운영자료 변경 보류를 유지한다. [실행 근거](P8_GENERAL_LEAF_PRODUCT_VALIDATION_20261101.json), [공식 검토](P8_GENERAL_LEAF_PRODUCT_OPUS_REVIEW_20261101.md).

- 공개 복사본에서 q12/20 역전 두 사례·64바이트 여유 제외·묶음32행·T3 누락/무조건 호출의 변이6개를 모두 지정 geometry/전체 callback assertion으로 검출했다. setup 실패0이며 복사본과 작업트리의 제품 해시를 확인했다. 전체 fault/변이 coverage 완료를 뜻하지 않는다.
