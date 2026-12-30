# P8 반복 구조 비교의 로컬 후보

상태: 기본 off인 B8 후속 후보. 제품 파일·운영 기본값·원래 메모리/방문 상한은 수정하지 않았다. 실제 학생 자료와 비밀은 검토 입력이나 추적 파일에 포함하지 않는다. 원격 CI·push·병합·배포·운영 쓰기는 보류한다.

## 변경과 근거

- 기존 source snapshot과 모든 값 비교를 유지하며, 생산한 own-data 복사에 한해 private 구조 메타데이터를 재사용한다. generic `same`·`snapshot`·원래 public factory와 adapter 본문은 바이트 불변이다.
- 실제 B8 composer의 prepared 출력에만 적용한다. 기본/명시 off는 B8 출력이며 역변환으로 원본 바이트가 복구된다. 제품 설정에 자동 연결하지 않는다.
- 생성 중 구조 메타데이터를 먼저 예약하고 같은 region budget에서 retained M을 발급한다. 현재 페이지 M은 중복 청구하지 않으며 폐기 시 해제한다. 이 비용은 명목 회계이며 JavaScript heap/RSS 보증이 아니다.
- 설계의 M 외에 lease.stats 관측 객체64B와 입력 descriptor4개 각각64B를 추가 선청구한다. guard는 기존 누적 예산을 쓰고 관리 경로는 임시 working 예약·반환을 쓴다. 반복 4키 배열은 제거했다. 전체 guard 할당이 0이라는 뜻은 아니다.
- 마지막 generic 비교의 visit callback이 문서를 폐기하면 성공으로 돌아가던 반례를 재현했다. 성공 직전 추가 콜백·할당 없는 현재 수명 검사로 차단한다.

## 총괄이 실행한 검사

- 선 테스트 커밋 `ed0dc5f`, 초기 후보·새 반례 동결 `384bfb9`. 수정 전 actual native 마지막 방문163782에서 revoke1회·정리0인데 guard가 성공하는 RED를 확인했다. binding 선 검사도 control1 PASS/6 RED였다.
- 보완 후 대상 pure56개와 인접63개, 합계119/119 PASS·skip/TODO0. 같은7680 glyph graph의8회 비교는 모든 leaf 방문을 유지하며 반복 구조 예약0을 확인했다. 이 결과는 pure graph 비용 증거이며 실제 PDF 성공 증거가 아니다.
- 샌드박스 밖 로컬 Chromium, 외부 네트워크 차단·localhost만 허용한 대상 브라우저3개 PASS. 가상3쪽 원본 렌더와 각6프레임RGBA가 일치하고 off/on/off 전체 추출 결과4성적·2출결·7활동이 같다. 실제 guard718회도 같았다.
- native 전용/일반/다른 runtime accounting, 입력 재사용·3번째 등록·page/doc 폐기·abort 거부 및 마지막 방문 폐기 반례를 검증했다. direct factory abort 직후에는 retained가 남을 수 있으며 explicit disposal 이후0을 확인한다. bridge의 abort listener와 구분한다.
- 가상 전체 타입 비교는 B8기준21개/후보21개 진단이며 파일·코드·해당 소스·메시지상 신규0·제거0. 전체 타입 검사가 깨끗하다는 뜻은 아니다. 대상 구문·lint·format은 PASS다.

첫 native 실행의 두 실패는 검수 도구 가정 오류였다. session.revoke가 먼저 detach한 뒤 들어가는 event14는0이 맞고, direct factory abort는 guard 거부와 즉시 메모리 회수를 구분해야 한다. 기대 원문·RGBA·필드와 마지막 방문 폐기 거부 조건은 바꾸지 않았다.

## 공식 검토와 남은 gate

공식 Claude Code2.1.318의 구독 인증(claude.ai/firstParty, status max), 사전 주간69%·추가크레딧 off 확인 후 Opus5.5 medium 새 세션으로 검토했다. 실제 modelUsage도 claude-opus-5-5이며 **PASS_SCOPED·차단0**이다. 코드/가상자료14파일만 전달했고 학생 자료·비밀값·API전환은0이다. 상세는 [공식 검토](P8_OWNED_SOURCE_OPUS_FINAL_20261104.json).

비차단 한계: lease 관측 실패는 두 pass binding을 함께 영구 거부한다. 정리 과정에서 예외가 나면 owned 수명은 먼저 종료되지만 남은 전체 cleanup 성공을 보증하지 않는다. page handle의 가변성, 마지막 수명 확인 시 lease 재관측 없음, typed-view 지원 엔진 차이, 키 불일치 방문순서 및 closure/오류경로의 명목회계 한계도 남긴다. 문서 전체 M이 누적되므로 단순 source 예약 감소만으로 실제 capacity 개선을 주장하지 않는다.

승인된 실제1건 로컬 비교는89.261초에 종료됐다. **정상 추출0/1**이며6번째 페이지 처리 중 `text-composition-plan`의 메모리 charge에서 `PDF_RASTER_LIMIT`로 거부됐다. source 누적 예약은1,149,864B였고 해당 예산 거부는 없었으나, 앞선 B8의10쪽 처리와 달리 이번에는6쪽에서 멈췄으므로 전체 비용·성능 개선으로 해석하지 않는다.

기존 동결 B8 결과와 완료 prefix를 비교했다. 렌더11개 이미지 해시와5쪽의 assessment/effect 관측이 모두 일치했다. 나머지9개 렌더와 전체 필드는 비교하지 못했다. global region retained 최대19,667,303B·peak23,326,883B, bridge reserve 계정 최대268,435,456B이며 실제 heap 측정값이 아니다. source quota0거부·region 한도여유만으로 bridge/planner의 동시 working 여유를 보장할 수 없다. 원본/제품 바이트불변·외부요청0·쓰기0·페이지오류0·세션/캔버스/context정리 성공이다. [실제1건 집계](P8_OWNED_SOURCE_ACTUAL1_LOCAL_20261104.json).

Astra의 공개 코드 독립 점검에서는 현재 M을 앞선 페이지 retained와 함께 새 페이지 working에 포함하는 것이 설계된 보유 비용이라고 판단했다. `nowRetained`의 currentM 차감은 나중 재집계의 중복 방지여서 앞선 planner예산에서 M을 지울 근거가 아니다. 총괄이 직접 관측한 실패는 planner charge이며, 구체적인 동시 생존량별 분해는 아직 하지 않았다.

다음은 실제자료를 다시 돌리기 전에 같은 공개 입력에서 이전 liveM·현재M·planner직전 resident·workspace·첫실패 charge를 대조하는 것이다. 각 원장에1회 반영된 비용이면 삭제하거나 상한을 올리지 않고, 메타데이터 구조 또는 보유 수명 변경을 별도 설계한다. 후보는 기본off 유지하며25건 정상reader 재실행은 이번에 진행하지 않았다. 기존 kordoc25건 대조·TRACE 메모리 저장/재조회·사용자 S001 전체 차이 없음 진술과 앱의쪽별 검수 기록을 혼합하지 않는다. 전체 P8 회귀·영구 저장·원격 CI·병합·배포는 완료되지 않았다.
