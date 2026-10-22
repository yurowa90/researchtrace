## P8 학년 근거 연결 검증 중 · 자원 보완 진행 (2026-10-22)

- 0b83a77에서 최종 등록 item 객체와 ordered source glyph/paint 구간을 private로 결합하고 실제 yearAt 사용 제목을 검사한다. 총괄 native 정상 mode2·숨은 제목 A/B2/2PASS, query전체는11PASS/1test전제실패였다. 동시realm fontcapture가금지된기존계약에맞춰07ea80b에서live B에이전 A의실제item을전달하는검사로수정했고 해당재검사1/1PASS다. 다른버전결과를최신전체12/12로합산하지않는다.
- 독립최초검토는 source identity/atomic범위/공유예산/cleanup/usedYears에서 추가차단없음이지만, query에source-font재검증이연결됐는지확인되지않아계약전체PASS를유보했다. 실제font-revoke native선회귀를준비한다. partialglyph와64MiB/8M경계등추가native검사는미완료다.
- 9119084는 pixelprojection과정수/범위/정렬검증을같은순회로합쳐실제list재순회만제거했다. 총괄기존·신규35/35PASS·타입/lint/format·독립최초정적PASS다. 기존두projection청구·3subset·history·8M상한은유지한다. 실제원문1건은여전히LIMIT이므로전체정상추출해결이아니다.
- helper미래동시공간의공유사전예약은473d1c1설계·13a6844실제nativeRED뒤구현중이다. 기존메모리상한·기여·source검증은완화하지않는다.
- 5792c4d CI39793235563은계정결제/사용한도제한으로steps0 FAILURE·브라우저SKIPPED이며annotation을재확인했다. 결제설정변경없음. 최종공식Opus·최종HEAD CI·25건정상필드대조전병합하지않고배포/운영자료변경하지않는다.

## P8 공백·문자 구간 보완 (2026-10-22 · 제품 8b242ba)

- 1d798f5의 실제 pinned PDF.js no-draw 공백 선회귀6개는4PASS/2RED였다. 7c205d4는 source/native가 인증한 비어 있지 않은 whitespace의 empty paints만 witness group 생성에서 제외한다. 원glyph/sourceSlot/ordinal/양pass 검증은 유지한다. b9625f9에 실제 그려지는 공백 양성·한/두 호출 누락·예상외 호출 거부를 추가했고 총괄 native10/10PASS다.
- 실제 원문1건은 공백 보완 후에도 정상 추출되지 않았다. 고정 코드/digest/외부쓰기0 진단의 최초 제한은 text-composition-plan.ts의 step(원본51행)이며 잔여 visit 한도 소진이다. memory charge 실패와 혼동하지 않는다. 공개 full-form marker의 shared peak 실패와는 별도다. 필드 대조는 미실시다.
- 4dc33ab의 신규 순수span19개는1PASS/18missingexport RED 뒤8b242ba로 구현했다. 신규19/19·관련Node50/50·타입/lint/format 통과, 최초 독립 정적검토는 범위 한정PASS다. 이 descriptor는 native 권한이 아니다.
- 8301147의 private query 선회귀에서 mode2 visible 사례의 실제 native RGBA/source/정상추출 전제 뒤 missing capability RED를 총괄 확인했다. reader/parser의 최종 item identity와 source span 결합 구현을 진행한다. 다른 native 위조·수명·budget 사례와 hidden-year 회귀의 최종 성공은 아직 없다.
- 공식 Opus 최종 검토·최종 HEAD CI·25건 정상 필드 원문 대조 전 병합하지 않으며 배포·운영자료 변경하지 않는다.

## P8 실제25건 추출 진입 재검사 (2026-10-22 · 제품 6aea19c)

- 총괄 비공개 로컬 browserRecordSession 진단으로 기존25건을 고정 코드에서 재검사했다. 입력 digest25/25·제품 코드 불변·외부 요청0·쓰기0·페이지 오류0·로컬 PDF GET25를 확인했다. 운영 권한 실검증이나 필드 정확성 대조가 아니다.
- 정상 추출0/25, 거부25/25다. 고정 오류 집계는 PDF_TEXT24·PDF_RASTER_LIMIT1이며 빈 paints mode2 candidate 검증 거부 위치를 확인했다. 추출된 성적·출결·활동은0이므로 원문 값/sourceRef/귀속 대조는 미실시다. 공백 처리를 고친 뒤 전체25건을 다시 검사한다. 원문·학생별 정보는 소스/테스트/로그에 기록하지 않았다.
- marker 기존 전체 실행은20PASS/1FAIL이었다. 해당 final-reference 실패는 C3 분기 원복 baseline에서도 동일했으며, lifetime 해제 경로의 관측 누락을0f19e12에서 보완했다. 동일 캔버스의 실제 width/height0과 검증 뒤 해제 순서를 native 재검사1/1로 확인했다. 서로 다른 버전의 결과를 최신 전체21/21로 합산하지 않는다.
- C3 독립 최초 정적검토는 범위 한정 PASS다. 공식 Opus 최종 검토·최종 HEAD CI·실제25건 정상 필드 대조는 남아 있다. 병합·배포·운영 자료 변경하지 않는다.

## P8 marker 기여 연결 검증 (2026-10-22 · 제품 6aea19c)

- 전체 서식 예산 실패를 그대로 보존한 채 최소 native C3 회귀를 추가했다(6602425). control/covered/target-text 3PASS와 정상1RED를 먼저 확인했다. 정상은 전체 native RGBA·정확 source/member·두 paint omission·기여 true·기존 hard flag 없음·실제 global glyph gate 도달 전제를 충족했다.
- 6aea19c는 marker global glyph gate에서 검증이 부족한 해당 row에만 private exact mode2 group flag를 대체 근거로 소비한다. target blank·source text·clip·samecolor·boundary·수명 거부는 유지했다. 총괄 로컬 native minimal4+기존 bridge2=6/6PASS, 타입·대상 lint/format 통과다. 최초 독립 정적 검토는 요청 중이며 공식 Opus 최종 검토가 아니다.
- 가려진 학년 제목 A/B의 전체 native RGBA 동일·숨은 title member false·visible numeric true 전제 뒤 학년 출력이 달라지는 genuine RED를 4c43c3b에 커밋했다. private source-span 연결 설계와 no-draw whitespace native 선회귀를 진행한다. 실제25건 필드 대조는 미완료다.
- 985d9d5 원격 CI39789196743도 계정 결제/사용한도로 steps0 FAILURE·브라우저 SKIPPED다. 최종 HEAD 성공 증거가 아니며 결제 설정은 변경하지 않았다. 검토·CI·원문 대조 전 병합하지 않고 배포·운영 자료 변경도 하지 않는다.

## P8 reader 소비 연결 · 정상 원문 대조 차단 조사 (2026-10-22 · 제품 a7e82d7)

- bounded 선택량을 helper pass별 공유 quota로 제한한 884f817 뒤 native 대상17/17을 통과했다. reader의 두 소비 분기는 6a78102의 실제 RED 뒤 a7e82d7에서 정확한 mode2 member 증거를 소비한다. 정상 공개 추출 양성 및 분기별 원복 mutation 실패로 두 연결의 필요성을 확인했다.
- covered mode2의 가려진 학년 제목을 parser가 분류에 쓰는 별도 공백이 드러났다. 기존 negative는 실패 상태로 유지하며, 의미 결정 anchor의 private source 결합·가시성 선회귀를 진행 중이다. 정상 양성만으로 전체 안전 검증을 통과했다고 하지 않는다.
- marker C3의 전체 서식 대조군1개는 PASS, 신규3개는 global gate 전 PDF_RASTER_LIMIT다. 최초 glyph catch를 관찰해 공유 peak 예약에서 거부됨을 확인했다. 전체 실패 사례를 보존하고 최소 native C3 전용 사례를 별도로 준비한다. 제품 예산은 올리지 않는다.
- 총괄의 비공개 로컬 정상 원문1건은 입력 digest 일치·외부/쓰기/페이지 오류0이며 추출은 거부됐다. mode2 candidate의 paints 배열이 비어 있는 구조에서 bridge의 두 paint 필수 조건에 걸린다. no-draw whitespace 발행 경로와의 계약 불일치 가능성을 가상 선회귀로 확인하기 전 제품 조건을 변경하지 않는다. 원문 필드 대조는 미실시다.
- 제품 a7e82d7 전체 서버3,227/3,227·학교 Google 빌드·학교 산출물 검사 PASS다. 원격 PR40은 f8ea278 초안이며 CI39782916484는 계정 결제/사용한도 제한으로 steps0 FAILURE·브라우저 SKIPPED다. 결제 설정은 변경하지 않았다. 최종 공식 Opus·최종 HEAD CI·25건 전체 필드 대조는 미완료이며 병합·배포·운영 자료 변경하지 않는다.

## P8 공개 mode2 전체 경로 통과 · 실제25건 대조는 미완료 (2026-10-22)

- 전체 RGBA 동등성과 불투명성을 실제 한 번의 pixel 순회에서 검사하고, bridge support에만 명시적 bounded-replay 전략을 선택했다. 기본 adaptive는 유지한다. 작은 예산 첫 pass 소진 회귀는 가상 RED 뒤 수정했으며 unknown/null/reference+bounded 거부도 확인했다.
- 총괄 샌드박스 밖 로컬 Chromium 통합42/42·기존 witness49/49(총91, skip0), 서버3,227/3,227, 타입·대상 lint/format·학교 Google 빌드·학교 산출물 검사 통과다. 공개 mode2 normal/covered 및 실제 공개 PDF 수명8/8도 포함한다. opacity 독립 최초 및 cutoff 후속1 검토는 범위 제한 PASS다. 공식 Opus 최종 검토가 아니다.
- 실제25건 정상 성적·출결·세특 대조는 아직 완료하지 않았다. 다음은 reader의 두 근거 소비 판정과 marker의 global glyph 판정에 guarded mode2 group 증거를 연결하는 선회귀다. 최종 Opus·정확한 최종 HEAD CI 성공 전 병합하지 않고 배포·운영 자료 변경도 하지 않는다. [계산량 보완과 증거](P8_NATIVE_REPLAY_COST_PLAN.md)를 따른다.

## P8 RGBA 비교 보완 · 전체 추출은 미완료 (2026-10-22 · 64bca24)

- 전체 RGBA의 실제 word 비교와 비용 선청구를 구현했다. shadowed buffer 및 전역 생성자 교체 우회를 가상 브라우저 RED로 먼저 확인했고, intrinsic snapshot 보완 뒤 관련 native66/66·서버3,227/3,227·타입·대상 lint/format이 통과했다. Astra word 범위 후속1은 P1 해결·추가 차단 없음이다. 공식 Opus 검토는 아니다.
- mode2/수명 별도8개는5PASS/3FAIL이다. 공개 진단의 support 비용·witness 잔여 한도는 이전과 동일하며 비교 전 opacity 읽기에서 차단된다. 실제25건 정상 성적·출결·세특 대조는 여전히 미완료다. 다음은 [실제 재생 비용 감소](P8_NATIVE_REPLAY_COST_PLAN.md)의 독립 설계·선회귀다.
- 원격64bca24의 CI39779875828은 계정 결제/사용한도 제한으로 두 작업 steps0 FAILURE·브라우저 SKIPPED다. 결제 설정은 변경하지 않았다. PR40은 초안이며 공식 Opus·정확한 최종 HEAD CI 전 병합하지 않고 배포·운영 자료 변경도 하지 않는다.

## P8 PDF 수명 연결 중간 검증 · 미완료 (2026-10-22)

- 원문 source bitmap·native tracker를 support 소비 종료까지 유지하고, paint-time/clip-time recipe를 mirror·공통 support·backdrop·group·witness 재생에 연결했다. 공유 방문/메모리 장부를 유지하며 원문 canvas를 source cleanup과 함께 해제한다. 기본 glyph 관측의 즉시 정리 정책은 유지한다.
- 최초 독립 검토의 cleanup P1은 ab0c72c의 실제 공개 PDF height-setter 실패 선회귀 뒤 수정했다. native height 예외에서도 width 초기화·bitmap 반환·token 폐기를 확인했다. 기존 default 중복 reset 두 서버 회귀도 해결했다. Astra 후속1은 이 P1 해결·새 차단 없음이며 전체 통합 PASS 판정은 아니다.
- 총괄 샌드박스 밖 로컬 Chromium 관련49개=46PASS/3FAIL, skip0. 실패는 기존 mode2 normal/covered와 새 mode2 수명 사례이며 모두 전체페이지 witness 예산 초과가 남는다. CTM·clip·abort/settle·cleanup 관련 통과를 전체 PDF 추출 성공으로 확대하지 않는다. 전체 서버3,227/3,227·타입·대상 lint/format PASS다.
- 승인된 원본25건의 해시는25/25 일치했다. 실제25건 성적·출결·세특 정상 경로 대조, reader/marker 연결, 공식 Opus 및 정확한 최종 HEAD CI는 미완료다. 병합·배포·운영 자료 변경은 하지 않았다. 다음은 고정8M 한도 내 실제 중복 계산을 줄이는 설계와 가상 회귀다.

## P8 실제 PDF 수명 연결 선회귀 (2026-10-22 · cefac9a)

- 실제 공개 가상 PDF를 원 native baseline과 대조하는 선테스트5개를 추가했다. 총괄 샌드박스 밖 로컬 Chromium 실행은 기존 default cleanup1PASS·새 lifetime 기능부재4RED이며, native 렌더 및 clip/paint 시점 차이 전제를 먼저 확인했다. RED 확인 후 테스트를 커밋했다.
- 제품3파일의 bridge 전용 원문 canvas/tracker 수명·공유 장부·clip/paint 각각의 private recipe 연결을 구현·동결했다. 총괄 native 첫19개는15PASS/4FAIL이며 기존glyph12개는통과다. 테스트의 성공output·bitmap별장부·clip path/rule·할당전거부 검사를 강화한 뒤 수명5개는4PASS/1FAIL이다. 기존mode2 두건과 새mode2 수명사례는 여전히실패다.
- 공개가상진단에서 CTM mismatch0·pass0 support12,271·양pass mirror594회를 관측했으나 witness helper가 visits1,201,739/limit1,683,186 상태에서787,500을추가요청하여PDF_RASTER_LIMIT로중단됐다. 전체페이지검증성공이아니다. Vite변환후stack줄만으로처음추정했던group helper가아니라함수별계측으로witness helper임을확인했다. 고정상한을늘리지않고계산량·예약을진단중이며제품최초독립검토도진행중이다. 실제25건 정상 필드 대조는 미완료다.
- 최신 원격 de7731c CI39771987791은 결제/사용한도 제한으로 실행 steps0 FAILURE, 브라우저 SKIPPED다. 결제 설정을 변경하지 않았다. 로컬 검사 성공으로 이를 대체하지 않는다. 공식 Opus와 최종 HEAD CI 전 병합하지 않으며 배포·운영 자료 변경은 하지 않는다.

- 제품 최초 Astra 독립 검토에서 source canvas.height 초기화 예외가 width 초기화와 bitmap 예약 반환을 중단하는 P1을 발견했다. 실제 공개 clip PDF의 성공한 source lease에만 own setter 오류를 주입해 width750·height1050·예약3,150,000 잔류를 총괄 native에서 재현하고 선회귀 ab0c72c로 커밋했다. 수정·후속 검토 중이며 PASS가 아니다. 전체 서버 첫 검사는3,225PASS/2FAIL로 default cleanup의 중복 dimension 초기화도 기존 회귀에서 확인했다. 타입 검사는 통과다.

## P8 공유 예산 연결 모듈 검증 (2026-10-22)

- 선테스트 dd38b70에서 기존 동작 대조1개 PASS·공유 장부 미호출7개 genuine RED를 확인한 뒤 optional accounting을 구현했다. 함수 참조를 data descriptor로 고정하고 초기·후속 방문 및 메모리 예약/반환을 공유 장부에 연결했다.
- 총괄 샌드박스 밖 로컬 Chromium 기존21개+공유 예산8개=29/29 PASS, 실패·skip0. 거부 시 native 작업 차단, 재진입, callback 중 폐기와 예약 단일 반환을 검사했다. Astra의 이번 범위 최초 독립 검토는 PASS다. 실패한 consume/retain의 원자성 및 release의 순수·비예외·비재진입은 호출자 계약이다.
- 전체 서버3,227/3,227·타입·대상 lint·diff 검사는 PASS다. 제품 PDF bridge에는 아직 연결하지 않았다. pass0 bitmap/tracker 수명 및 기존 bridge 예산 통합, clip 시점별 재생, reader/marker 연결과 실제25건 정상 필드 대조가 남는다.
- 공식 Opus와 정확한 최종 HEAD CI는 미완료다. 병합·배포·운영 자료 변경·유료 호출은 하지 않았다.

## P8 초기 비용 보완 완료 · 화면 문구 분담 (2026-10-22)

- 사용자의 추가1회 승인 후 초기 native snapshot 비용을22로 선예약하고 source 설치 descriptor행 own16/delegate12를 반복 전에 예약했다(450a5df). cap21에서 native 조회가 실행되는 문제와 정상 등록 하한 미달을 선회귀2c900bf에서4genuine RED로 재현했다.
- 총괄 샌드박스 밖 로컬 Chromium 변환21/21 PASS, 전체 서버3,227/3,227·타입·대상 lint PASS. 고정8M 한도와 원 native 흐름을 유지했다. 새 Astra 최종 추가검토1회는 초기 등록 비용 범위 PASS다. 공식 Opus 검토를 대체하지 않는다. 기존 승인 대기였던 초기 비용 쟁점은 해결됐다.
- 다음 통합은 성공한 pass0 bitmap·transform tracker의 private lease와 기존 bridge 메모리 예약 수명을 함께 연장하는 것이다. 일반 glyph 관측의 즉시 정리·만료된 event guard·source/font/clip 권한은 유지한다. 아직 제품에 연결하지 않았다.
- 사용자 요청으로 프론트엔드 카피라이팅을 Gemini 앱의 Argon 보통에 배정하고 실제 모델 표시·응답을 확인했다. 현재 문구1차 범위와 의미 보존 대조는 [화면 문구 검토](UI_COPY_REVIEW.md)를 따른다. Gemini 문구 적용 후 총괄 로컬 Chromium 로그인·교사 인증키·역할 제한6/6, 전체 서버3,227/3,227·타입·대상 lint PASS다. UI 문자 이외의 처리 분기·진단 코드·검증 조건은 유지했다.
- 실제25건 정상 필드 대조·reader/marker 연결·공식 Opus·최종 HEAD CI가 남는다. 병합·배포·운영 자료 변경은 하지 않았다.

## P8 공유 pair 예산 선회귀의 전제 미충족 (2026-10-20)

- 독립 읽기에서 pass1 ROI 계산 순회의 `count`가 미래 allowance에 빠진 기존 P2를 확인했다. 필요한 미래 비용은 pair당 `5 × count + 3 + 2 × ROI`다. 계획 시점의 ROI 순회는 이미 현재 누적값에 들어가므로 다시 더하지 않는다.
- 총괄 로컬 Chromium에서 공개 mixed pair/witness 진단을 실행했다. 독립 native baseline prefix·두 pass 시작·mixed plan은 성립했으나 실제 pass1 ROI 순회/예약에 도달하지 못했다. 따라서 예산 부등식 genuine RED가 아니며 제품 수정 근거로 쓰지 않는다. 이 진단만으로 정확한 중단 paint와 원인까지 확정하지 않았다.
- 미완성 선테스트는 Git 제외 work 진단으로 보관하고 공개 CI 테스트에 추가하지 않았다. native 변환 초기 비용 보완의 추가 승인과 PDF 변환 통합 뒤 실제 ROI 전제를 재검증한다. 초기 비용 누락·최종 Opus·최종 HEAD CI·25건 정상 필드 대조의 완료 조건은 그대로다.

## P8 변환 비용 보완 후 최종 재검토 잔여 쟁점 (2026-10-20 · 0e8baa0)

- 독립 실제 descriptor/CTM 조회 하한 회귀2개는 wrapper84<88·delegate89<101 genuine RED였다. 1973984에 선테스트를 커밋한 뒤 각 실행 경로의 실제 scan·성분·인수·node·stack 비용을 명시해 보완했다. 총괄 로컬 Chromium15/15 PASS, 타입·대상 lint PASS다. 초기13개에 새 비용2개를 더한15개이며 중복 합산하지 않는다.
- 최종 Astra 후속2/2에서 초기 identity 등록의 exact 성분 비교6회 미청구가 남았다. 기존15개는 등록 이후 delta를 검사하므로 이 문제의 통과 증거가 아니다. 추가 수정·재검토는 AGENTS.md의 최대2회 규칙에 따라 중지하고 보고한다. 이 항목을 해결한 것으로 기록하지 않는다.
- 실제 PDF 연결 선회귀 b680655의 공개2건은 계속 FAIL이다. normal의 pass0 mirror594회·pass1 266회 및 pass0 support12,184회에서 원문 결합을 관측했고 actual→mirror의 exact CTM 손실을 확인했다. 실패를 API 부재 RED나 정상 추출로 세지 않는다.
- 기존 clip 입력에 paint CTM/활성 clip CTM·순서의 독립 baseline 대조를 추가했다. 총괄 native glyph12/12 PASS(clip 입력2개 모드 포함), paint와 clip 시점 CTM 차이·원문 native/전체 RGBA 보존을 확인했다. 서로 다른 두 clip CTM의 반례나 새 recipe 통합 성공은 아니다.
- 실제25건 필드 대조, source-group 비용/reader/marker 연결, 공식 Opus와 최종 HEAD CI는 남는다. 병합·배포·운영 자료 변경·유료 호출하지 않았다.

## P8 native 변환 재생 독립 모듈 중간 검증 (2026-10-20 · 9b3e3df)

- 원 native 호출 순서를 보존하는 private recipe를 추가했다. 숫자 CTM 복사의 오차 허용이나 실제 source canvas 변경은 넣지 않았다. mirror/pass0 support/clip/PDF 경로에는 아직 연결하지 않았다.
- 총괄의 샌드박스 밖 로컬 Chromium 검사13/13 PASS: 기본10, 마지막 getter/descriptor 변조2, 공개 규모 반복1. 기존 마지막 경계2FAIL과 반복6,249회 중단을 각각 재현·테스트 커밋한 뒤 보완했다. 보완 후12,642회 완료·고정8M 한도·원본 RGBA 불변·폐기 후 retained0·외부 요청0을 확인했다. 이 수치는 전체 PDF 비용이나 필드 정확성을 뜻하지 않는다.
- 같은 수정본에서 서버3,227/3,227·타입·대상 lint/format PASS. 후속 독립 검토1에서 관측 wrapper와 delegate state의 descriptor 순회 비용 일부 미청구가 발견되어 추가 회귀 작성 중이다. 이 모듈은 최종 검토 통과 상태가 아니다.
- 승인된 비공개 로컬25개 PDF의 해시25/25 일치·선언269쪽을 재확인했다. 성적·출결·세특25건 대조는 여전히 미완료다. source-group bridge2FAIL, reader 두 소비 경로·marker 미연결, pair ROI count 누락도 남는다.
- 원격 CI39426540049는 이전 c07b83e 대상이며 실행 step0 FAILURE·브라우저 SKIPPED다. 새 커밋의 최종 CI 성공이 아니다. 공식 Opus·정확한 최종 HEAD CI 전 병합하지 않으며 배포·운영 데이터 변경·유료 호출하지 않는다.

## P8 mode2 bridge 첫 연결의 남은 차단 (2026-10-20 · WIP23e1877)

- source 고정 그룹·전체 pass1 capture·live canvas 종료 전 witness·공유 pool 예약과 별도 query를 연결했지만, 총괄 공개 브라우저2개는 모두 native 검증 단계에서 FAIL이다. 통과나 실제 원문 허용으로 기록하지 않는다. reader 두 경로와 marker 소비는 미연결이다.
- 원 native CTM의 a성분 `0.28124998323619366`이 mirror 복사 뒤 `0.2812499701976776`으로 달라져 정확한 append 상태 검사가 거부한다. 숫자 setTransform·DOMMatrix overload·transform 복사 모두 같은 손실이었다. 간격 문제로 추정하거나 epsilon으로 허용하지 않았다.
- 공개 최소 사례의 translate→scale→scale 호출 순서를 그대로 재생하면 CTM6성분과 native RGBA가 정확히 일치했다. 이는 그 사례의 관측이며 모든 transform/clip의 증명이 아니다. 다음은 private·수명 결합 native 변환 prefix, save/restore 분기와 clip 시점 재현의 독립 선 테스트다. pass0 support와 mirror도 함께 재현해야 한다.
- 초기 Astra 검토에서 기존 pair ROI 계산 순회의 방문 count를 미래 allowance에 빠뜨린 P2도 남았다. 원문/native CTM 보완과 공유 visits 경계 회귀 후 재검토한다. 미확정 covered reader 진단은 Git 제외 work에 보관했고, 강제 실패 placeholder를 공개 CI 테스트로 넣지 않았다.
- 현재23e1877 전체 서버3,227/3,227·타입·대상 lint/format PASS다. 현재 신규 브라우저2FAIL과 구분하며 전체 브라우저·빌드·정확한 최종 CI 성공을 뜻하지 않는다.
- 실제25건 원문/성적/출결/세특 대조·공식 Opus·최종 HEAD CI는 미완료다. 이전49+32 브라우저 PASS는1643dd7 비용 보완 증거이며 현재 WIP 연결의 PASS가 아니다. 병합·배포·운영 자료 변경하지 않는다.

## P8 source mode2 그룹 연결 선행 검증 (2026-10-20 · 79c7703)

- 신규 공개 PDF의 첫 native 실행에서 source mode2 glyph365개가 관측되어 기대6개와 달랐다. 생성기의 새 text object에서 mode0 캐시 때문에 실제 `0 Tr` 출력이 빠져 렌더 모드가 이어진 입력 오류였으며 API 부재 RED로 집계하지 않았다.
- 생성기4de84c7로 비선택 text object의 실제 `0 Tr`을 보장했다. 다른 정상 PDF 바이트 불변을 확인했고, 수정 입력의 두 pass·원본 native 호출열·전체 RGBA와 source/native6glyph·12호출의 정확한 조인이 일치했다.
- 독립 원 PDF의 각 glyph fill/stroke 두 호출만 제외한 비교에서 정상6개 모두 차이가 남고, 제목 가림은5개 차이0·다른 위치 숫자1개만 양수다. 동일 unicode의 다른 glyph가 증거를 대신하지 않는 전제다.
- 확장 선테스트2개는 해당 전제를 모두 통과한 뒤 `glyphGroupContribution` API 부재로 총괄 로컬 Chromium에서 genuine RED(exit1)를 확인했다. 그룹 밖 query false·dispose 후 query 거부도 선행 기준에 포함했다. bridge 구현·reader 두 경로·marker 소비 연결·실제25건 대조는 아직 미완료다. 공식 Opus·최종 HEAD CI 전 병합·배포하지 않는다.

## P8 native witness 비용 보완 (2026-10-20 · 1643dd7)

- 후속 입력 `cd99a2e`: 소수 항목만 fill+stroke인 공개 가상 PDF와 제목 가림 PDF를 별도 생성했다. 기존 normal PDF 바이트 불변·생성기 정적 검사를 확인했다. 새 PDF의 브라우저/native source 결합·reader 검증은 아직 하지 않았다.
- 공개744×1053·그룹19개에서 paint500/634회 모두 기존8M 방문·128MiB peak·512MiB read 한도 안에서 통과했다. 방문 수는 각각6,970,266 / 7,453,872다. 실제 원문 규모의 성공으로 확대하지 않는다.
- 반복 replay guard와 append의 과거 전체 native 재검사를 줄였다. 현재 capture의 상태 검사, 최종 전체 deep 검사, 연속 native 경계와 마지막 clip/paint/restore 검사는 유지한다. 상한·전체 control 비교·실제 읽기 면적을 완화하지 않았다.
- 총괄 샌드박스 밖 로컬 Chromium 신규49/49·인접32/32(분리 실행)·서버3,227/3,227·타입·대상 lint/format PASS. Astra 비용 범위 최종 후속2/2 새 차단 없음이며 공식 Opus 검토가 아니다. 실제25건 원문 대조·source/font 그룹 결합 및 reader 연결·공식 Opus·최종 HEAD CI는 미완료다. 병합·배포하지 않는다.

## P8 동일 글자 그룹의 native witness 관측 (2026-10-20 · c6436d8)

- 같은 source glyph의 모든 paint를 함께 제외한 전체 크기 재생과, 관측 전에 고정한 witness를 비교하는 독립 helper를 추가했다. 전체 control RGBA가 먼저 일치해야 하며 witness 차이0은 unknown이다. helper는 source/font/reader 권한을 발급하지 않고 아직 bridge에 연결하지 않았다.
- 신규 선 테스트36개는 실제 native 전제 성공 뒤 API 부재 RED를 확인·커밋했다. 첫 구현36PASS 뒤 독립 초기 검토에서 마지막 paint 이후 정상 state 변경 거부와 receipt 마지막 size getter에서 capture 만료를 놓치는 문제를 찾았다. 두 선회귀를 추가하고 보완했다.
- 정상 state 회귀의 첫 RED는 finish가 아니라 save 뒤 spacing cache의 빈값으로 append가 실패한 전제 문제였다. 이를 기록하고 첫 paint 전2px→1px 전환 뒤 전체 state·actual/mirror·독립 native frame 일치를 요구했다. 이전 finish guard 한 줄을 통제 복원한 mutation에서 해당 사례만 RED, 원본 소스 해시 복구와 최종8PASS를 확인했다. 이를 수정 전 HEAD 전체의 native 증거로 확대하지 않는다.
- 총괄 샌드박스 밖 로컬 Chromium: 초기 확장70개48PASS/22FAIL 기록은 보존했다. marker21개는 테스트 hook의 함수 범위 불일치를 교정해21PASS, lifecycle8개는 전제를 교정해8PASS다. 보완 전후 실행을 구분하면 최종 신규38·인접32 모두 분리 실행에서 PASS이며 단일 최종70개 재실행이나 원격 CI 성공을 뜻하지 않는다. 전체 서버3,227/3,227·타입·대상 lint/format PASS다. Astra 해당 정확성 범위 후속2/2는 새 차단 없음이며 공식 Opus가 아니다.
- **실용성 미완료:** 공개744×1053·native paint500회·그룹19개는 독립 전체 control과19개 whole-group omission 전제가 모두 성립했지만 helper finish에서8M 방문 한도에 걸렸다. 원본 RGBA/상태·폐기 후 retained0·외부요청0을 확인했으며 성공으로 세지 않는다. 예산 상한을 올리지 않았다. 다음은 반복 guard 비용 보완과 같은 공개 규모 재검증, 이후 정확한 mode2 source 결합·render 완료 전 관측·reader 연결이다.
- 실제 대표 자료의 최근 정상 경로 성적/출결/활동0건과25건 원문 대조 미완료 상태는 바뀌지 않았다. 새 helper로 실제 자료를 허용하지 않았다. 원격8f661d3 CI39414999948은 계정 제한으로 실행 전 FAILURE(steps0)다. 공식 Opus·최종 HEAD CI·25건 대조 전 병합하지 않고 배포·운영 변경하지 않는다.

## P8 선행 배경과 같은 글자 다중 paint 점검 (2026-10-20 · 2587736)

- 선행 셀 배경을 경쟁 문자로 세던 오류를 수정했다. 모든 문자(테두리·부적격 문자 포함)는 계속 경쟁 대상으로 세며 중간/후행 비문자 간섭을 거부한다. 숫자 회귀47/47, 전체 서버3,227/3,227 PASS다.
- 총괄 샌드박스 밖 로컬 Chromium: 인접 검사28 PASS 뒤 관측 hook 변경으로 실패한3개를 수정·별도 재실행해3 PASS, 신규 선행/후행 배경 native1 PASS다. 합계32개를 별도 실행에서 확인했으며 전체 브라우저 묶음이나 원격 CI 성공을 뜻하지 않는다. 타입·대상 lint/format도 통과했다.
- 승인된 비공개 로컬 대표1건은 읽기·신원일치에 성공했지만 성적/출결/활동은 각각0건이다. 진단상 배경 수정 후 후보 계획은0→18로 진행했으며 남은 차단은 같은 source glyph의 채움과 테두리 paint 사이 간섭이다. 25건 원문 필드 대조 완료가 아니다.
- 후속 설계는 전체 크기로 모든 capture를 재생한 control을 실제 전체 RGBA와 먼저 비교하고, 해당 glyph의 모든 paint를 생략한 재생에서 고정 witness 차이가 있으면 기여 존재만 입증한다. 차이0은 unknown이다. 아직 helper/bridge/reader에 이 승인을 구현하지 않았다.
- 신규 공개 native 선 테스트6개는 총괄 실제 브라우저에서 독립 전제 성공 후 missing API RED를 확인했다. 독립 검토에서 전체 control 불일치 음성 사례 누락1건을 발견해 추가 중이다. 이전 전체 생략 prototype의 native 다중 paint 전제 실패는 보존했으며 성공으로 재분류하지 않는다.
- 원격66a6cc2 CI39409922208은 완료 FAILURE다. 계정 실행 제한으로 테스트가 시작되지 않았으며 최신2587736의 CI 결과가 아니다. 공식 Opus 최종 검토·최종 HEAD 원격 CI·25건 원문 대조가 남는다. 병합·배포·운영 변경하지 않는다.

## P8 marker native 통합 재검증 (2026-10-20 · c037de8)

- 총괄 샌드박스 밖 로컬 Chromium21/21 PASS·skip0이다. 정상8종·흰 사선 비가시성 거부·지우기/다시 그리기·침입 거부·실제 render 완료 및 reader 원객체/수명 검사가 통과했다. clip-marker/mixed-path2개는 marker 권한 발급 이전의 정확한 subset/provenance 거부·원 native 호출 완료·독립 전체 baseline·reader 실제 등록0/parse0·canvas 해제를 확인했다. 기존 실패를 단순 재분류하지 않고 공개 source/native 증거를 추가한 뒤 실제 재실행했다. 테스트 등록 계측 P2도 Astra 후속1/2에서 해결 확인했다.
- 실제 native 선 끝/AA와 변화 픽셀은 사전에 고정한 관측 ROI 안에서만 인정하며, 사후 범위 확대나 수학 padding을 쓰지 않는다. 흰 배경의 흰 marker는 본체의 실제 변화가 없어 거부한다. 동기 그룹 scratch의 최대 공존량으로 예산을 보완했다. Astra 범위 한정 독립 정적 검토는 새 차단 없음이며 공식 Opus 검토와 구분한다.
- 최신 c037de8 전체 서버3,211/3,211·타입·대상 lint·포맷 검사는 PASS다. 정상 가상 reader 성공은 실제25건 필드 정확성의 증거가 아니다. 승인된 비공개 로컬 대표1건부터 정상 경로를 재확인한다.
- 승인된 비공개 로컬 대표1건 정상 browserRecordSession 재검증: 입력 해시·코드 불변, 읽기1/1·신원일치1/1, 성적/출결/활동 각각0건·차단 있음이다. 외부요청/저장요청/페이지오류0이다. 진단 실행은 최종 보호영역 거부 분기1841과 marker의 glyph-contribution-not-verified를 확인했다. 해당 첫 glyph는 verified/composed=false·disturbed=true이며 clip/동일색가림/경계접촉=false였다. 실제 글자 기여 실패인지 합성 검증 누락인지 아직 판정하지 않았으며 전역 gate를 완화하지 않는다. 결과값 원문 대조와 정상 저장 가능 상태는 미완료다. 같은0결과를 늘리는25건 전수 실행보다 거부 원인 진단을 먼저 진행한다.
- 다음 진단은 glyph 전체 기여와 모든 overlap 픽셀 기여를 구분한다. 공개 코드 검토상 현 pair 조건은 후자이므로 전자보다 강한 충분조건이다. 최종 원본 F와 특정 glyph의 모든 native paint만 생략한 F-minus-g의 차이를 검사하는 설계는 후속 전체 paint/clip/state·개별 glyph identity·고차 가림·읽기 예산을 별도로 입증해야 한다. 아직 선 테스트나 제품 허용 기준을 바꾼 것이 아니다.
- 원격 CI 계정 제한은 아래 기록과 같다. 최종 Opus·최종 HEAD 원격 CI·25건 대조 미완료이며 병합·배포·운영 변경하지 않는다.

## P8 bridge·reader 연결 첫 통합 점검 (2026-10-20 · 구현 중)

- bridge의 고정 source/native 그룹 관측·최종 reference·inspectMarker와 reader의 최종 hazard 원객체 등록 및 parser3소비점 연결을 구현했다. 정적 검사와 parser80회귀는 통과했으나 총괄 첫 실제 공개 PDF20개는1PASS/19FAIL이다. API 구현이나 타입 성공을 native/실제25건 성공으로 기록하지 않는다.
- 테스트 보고가 폐기 뒤 inspection getter를 읽는 문제는 생존 중 plain 보고 사본을 만드는 방식으로 수정했다. 이 사본은 reader 권한으로 사용하지 않는다. 수정 후 좁은3검사는0PASS/3FAIL이며 정상 group의 첫 native RGBA 불일치를 source 표 모서리에서 확인했다. 정상 이웃 축의 구성 누락을 보완 중이다.
- reader/parser 초기 독립 검토는 새 차단 없음이다. bridge 초기 독립 검토는 흰 배경의 흰 경계/marker를 실제 도형으로 인정할 수 있는 P1을 발견했다. 공개 source 동일형상 white variant를 추가했고 정상 control 해결 뒤 native 재현·보완한다. 아직 해결되었다고 보지 않는다.
- 현재 Canvas53개는45PASS/8FAIL/skip0이다. 중단된 옵션 계약5개 등록 종료를 통과 증가로 세지 않는다. native line census160개 중 현재 CPU80개 전수 owned-support/독립alpha/전체RGBA/원호출/정리 비교는 총괄 native PASS다. 수학 capsule이 모든 native 픽셀을 포함한다는 거짓 보편 명제를 현재 API 검증으로 교정했으며 실제 학생 자료 검증이 아니다.
- 실제25건 원문·성적·출결·세특/sourceRef 대조, 남은 브라우저 실패, 공식 Opus와 최종 HEAD 원격 CI가 남는다. 병합·배포·운영 변경하지 않는다.

## P8 실제 렌더 완료 연결 선 테스트 (2026-10-20 · facc381)

공개 cell-down의 source/native·독립 전체 RGBA 전제를 통과한 뒤 실제 owned 최종 reference group 호출이 없어 실패하는 통합 선 테스트를 추가·커밋했다. 실제 마지막 paint → render 완료 → 최종 group 비교 → canvas/capture 해제 순서를 검사한다. 총괄 로컬1 genuine RED 확인 뒤 source 고정 후보 계획과 실제 bridge 연결을 구현 중이다. 테스트 성공·reader 허용·실제25건 대조 완료를 뜻하지 않는다.

## P8 원격 CI 실행 제한 확인 (2026-10-20 · cca9235)

직전 d20cfdc CI39400199155의 실제 실행은 서버3,211PASS·브라우저641개603PASS/38FAIL이다. group19개는 Linux에서도 모두 PASS이며 이전2ae의38실패와 이름·오류·파일·stack이 동일하다(시간 제외). 모든 shard가 정상 종료했고 skip/cancel0이다. 별도 집계 job은 계정 제한으로 시작되지 않았다. 이후 추가한 finalReference7개는 이 CI에 없다.

최신 CI39402764879는 테스트 실행 전에 GitHub 계정의 최근 결제 실패 또는 지출 한도 안내로 차단됐다. 모든 job step이 비어 있고 로그도 생성되지 않아 서버/브라우저 및 group26의 원격 통과·실패 수는 없다. 두 사유 중 어느 것인지는 미확인이다. 결제·한도 설정을 변경하지 않으며 사용자에게 사유 확인을 요청했다. 로컬 구현·검증은 계속하되 최종 HEAD 원격 CI 성공 전 병합하지 않는다. 이전2ae의 실제 테스트38실패도 이 실행 제한으로 해결된 것이 아니다.

## P8 최종 native reference 보완 (2026-10-20 · 진행 중)

- 선 테스트54df1c4: 기존19PASS/신규7 genuine RED를 총괄 실제 브라우저로 확인한 뒤 opt-in 최종 ROI 비교를 구현했다. 기본12A 유지·opt-in16A 사전 예약·검증 reference 한 번 비교/해제·재진입/폐기 거부를 포함한다. 총괄 샌드박스 밖 macOS Chromium 신규26+인접73=99/99 PASS, 전체 서버3,211/3,211 PASS, 정적 검사 통과. Astra 초기 독립 검토 새 차단 없음이며 공식 Opus는 별도다.
- cc230f5 이웃 셀 공개 fixture2개는 native 전제를 통과한 뒤 inspectMarker 부재에서2 capability RED다. 정상/침입 사례의 reader 공개 계약 검사를 보강했으나 정확한 hazard 귀속 registry 검증은 남는다.
- d20cfdc CI39400199155는 이번 확인 시 정적/서버/빌드 성공, browser3묶음 실패·1묶음 진행 중이다. 최종 집계가 아니며 새 최종 reference 구현은 포함하지 않는다.
- 다음: 실제 render 완료 지점에 최종 reference 연결 → source 셀/marker 귀속 → 실제25건 원문·추출 대조. 전체 CI 실패 해결·공식 Opus·최종 HEAD CI 전 병합하지 않고 배포·운영 변경하지 않는다. [구현 경계와 검증 근거](P8_NATIVE_GROUP_CONTRACT.md).

## P8 source 고정 native 구성 관측 (2026-10-20 · 88e99c2)

- 사용자 기여 보존 대상은 각 glyph다. 정상적인 표 경계·대각선 교차까지 비문자 최초 모든 성분의 무약화로 확장했던 자체 계약을 정정했다(47cc50c). 원문 전체 RGBA·glyph 기여·공란·가림 이력 조건은 유지한다.
- 고정 current-pass capture 순서를 실제 시작 ROI에서 native 재생해 종료 ROI와 비교하는 도구를 추가했다. Astra 선 테스트17개 genuine RED 뒤 구현했고, 초기 독립 검토의 receipt 접근 수명 P2는 추가2개 genuine RED 뒤 수정했다. 총괄 샌드박스 밖 로컬 Chromium 신규19+인접73=92/92, 서버3,211/3,211·타입·대상 lint/format PASS, 독립 후속1 차단 없음이다. [경계와 근거](P8_NATIVE_GROUP_CONTRACT.md)를 따른다.
- 최신 완료 원격2ae893c CI39396569432는 최종FAILURE다. 정적/서버/빌드 성공, 브라우저622개584PASS/38FAIL, native-region37개 Linux PASS다. 실패는 구 API import13, marker API부재13, marker관측전제2, 기존 native/pixel oracle10이며 이전 실패와 이름·오류를 대조했다. 이후 새 group 구현은 이 CI에 포함되지 않는다.
- 다음은 이 관측을 실제 source 셀·경계·marker와 연결하고 정상 한 셀/두 셀 및 한 페이지 여러 marker의 공유 접촉을 검증하는 일이다. 새 도구 자체는 marker/reader 권한이 아니다. 실제25건 성적·출결·세특/sourceRef/귀속 대조·공식 Opus·최종 HEAD CI가 남으며 병합·배포·운영 변경하지 않는다.

## P8 제한 영역 관측 비용 보완 (2026-10-20 · e6eb1f4)

- 추가485721b: 투명 초기 bitmap/bootstrap 거부를 실제 bridge로 이식했다. 최초 정상 control 실패는 fixture의 fillStyle 원복 누락으로 확인해 기존 정상 bootstrap 순서로 수정했다. 총괄 native1/1, 전체 Canvas58개45PASS/13FAIL/skip0이며 남은13개는 삭제된 구 모듈 import 실패다. 반환 객체 미발급·native bootstrap 보존·wrapper 복원·정리를 검사했고 Astra 후속1 차단 없음이다. 빈 source 초기화 계약에 한정하며 실제 PDF 전체 검증이 아니다. 근거는 Git 제외 `work/p8-review/transparent-bootstrap-chief-followup-20261020.log`, `pixel-observer-resume-full-chief-20261020.log`다.
- 비용 회귀3320530의34PASS/3RED 뒤 입력 tuple 접근 전 최소비용 검사·방문 소진 전 검사·누적 제한 이진 탐색을 구현했다. Astra 범위 한정 후속1은 두 P2 해결·새 차단 없음이다. 공식 Opus 최종 검토가 아니다.
- 총괄 샌드박스 밖 macOS 로컬 Chromium 재검사73/73, 전체 서버3,211/3,211·타입·대상 lint/format PASS. 근거: Git 제외 `work/p8-review/region-resume-chief-20261020.log`, `region-resume-node-20261020.log`, `region-resume-typecheck-20261020.log`.
- 구 graphics 검사 현재 API 이식01589e9는 로컬25/25, pixel region invalid-limit 이식bab55f1은5/5다. Canvas 전체는44PASS/14FAIL이며, 남은14개는 삭제된 구 모듈 import 단계 실패다. 이식된 graphics 관측 성공을 과거 reader 거부 정책 검증으로 확대하지 않는다.
- 최신 원격87357d2 CI39391004795는 최종FAILURE: 서버3,211PASS, 브라우저585개518PASS/67FAIL. 이전52실패는 이름·파일·오류·stack을 대조해 동일했고, 신규15실패는 marker API 부재13개와 source/native 전제 실패2개다. 이후 로컬 커밋은 해당 원격 CI에 없으므로 수치를 상쇄하지 않는다.
- 다음은 실제 bridge 초기 투명 프레임 거부 검사의 이식과 marker/테두리 후속 기여 보존 설계다. 제한 영역 B/A·최종 색 일치만으로 기여 보존을 승인하지 않는다. 기존25건 성적·출결·세특/sourceRef/귀속 원문 대조, 공식 Opus와 최종 HEAD CI가 남는다. 부모/main 병합·배포·운영 자료 변경은 하지 않았다.

## P8 실제 배경 연결 재현 통과 (2026-10-20 · 3842b48 / 04fc929)

- 총괄 macOS 로컬 native에서 배경 관측 기존25개+active-save/혼합상태·거부11개=36/36 PASS, 공개 PDF의 두 pass 전체 RGBA와 별도 native baseline 일치1PASS를 확인했다. 실제 context 값이나 exact 검사를 완화하지 않고 private scratch의 native 상태 전이를 재현했다. 전체 서버3,211/3,211·타입·대상 lint/format PASS다.
- Astra 새 integration state 범위 최종 후속2/2는 새 차단 없음이다. 공식 Opus 검토를 대체하지 않는다.
- marker 전체 실행16개는1PASS·15FAIL:13개는 native/source/fullRGBA 전제 후 inspectMarker 부재 genuine RED, clip-marker/mixed-path2개는 관측 전제 거부다. 실패를 모두 같은 API RED로 세지 않는다. 다음은 marker 관측과 reader private registry의 정확한 hazard 해제 연결이며 실제25건 필드 대조·최종 CI·공식 Opus는 미완료다.
- 원격bcb9d8b CI39386901383은 서버 성공·브라우저547개 중495PASS/52FAIL이다. 위 로컬 수정본의 CI가 아니다. 병합·배포·운영 자료 변경하지 않는다. [상세 근거](P8_MARKER_OBSERVATION_CONTRACT.md).

## P8 실제 배경 연결 점검 (2026-10-20 · 제품813fb0b)

- 총괄 macOS 로컬 native 실행에서 별도 문서 baseline·원본 해시·source·외부 요청0 전제를 먼저 확인한 뒤 bridge 통합 실패를 재현해1e7a795에 선 테스트를 커밋했다. 실제 선이 바꾼 alpha 밖 픽셀을 별도 경로로 연결하는813fb0b는 미완료 보존본이다. 후속 실행은 `letterSpacing` native 상태 재현 불일치에서 거부되며 이를 임의 정규화하거나 검사 완화로 처리하지 않았다.
- 숫자 채널의 독립 허용·거부 검사36/36은 총괄 로컬 PASS다. 전체 서버3,210/3,210과 인접 native19/19는2e64279 시점이며 최신 제품 전체 통과로 합산하지 않는다.
- 원격bcb9d8b CI39386901383은 최종 FAILURE: 서버3,175PASS, 브라우저547개 중495PASS·52FAIL·skip0. 이전 run의52개 실패와 이름·오류 본문·위치·stack이 실행 시간 제외 동일하며 신규14개 native backdrop 검사는 Linux PASS다. 후속 로컬 변경의 최종 CI는 아니다.
- 실제25건 원문/성적/출결/세특 필드 대조·marker/reader 연결·공식 Opus·최종 HEAD CI가 남는다. 병합·배포·운영 자료 변경하지 않는다. 세부는 [관측 계약](P8_MARKER_OBSERVATION_CONTRACT.md)을 따른다.

## P8 대각선 관측 선행 검증 (2026-10-20 · 테스트590dd98)

- 실제 글자 기여 판정을 계획 단계와 분리한 합성 테스트를 보완했다. 총괄 샌드박스 밖 macOS Chromium 3/3 통과, Astra 독립 소스 검토에서 범위 한정 새 차단 문제 없음이다. 수정 후 Linux 검증은 별도 미완료다.
- 빈 셀 대각선 공개 가상 PDF 26개를 생성했다. 최소 사례의 실제 native stroke에서 1단계 RGB 변화가 관측 support 밖에 생겨 sparse 이력 검사가 거부했다. 테스트 hook 예외나 marker 기능 부재 RED가 아니다. 투명 isolated raster·partition·native path/state 재현을 구분해 측정하며 검사 완화나 임의 padding을 하지 않는다.
- 추가 native 관측: 동일 path/state의 투명 배경 support419, 흰 배경 변화424, 검정 배경 변화397이다. 원 path/native clone의 전체 RGBA는 세 배경 모두 동일하고 scratch 폐기를 확인했다. 배경 합성 차이로 좁혀졌으나 clip·partition 전체·임의 배경 보증은 아니다. alpha 증거와 실제 배경 기여를 구분하는 후속 선 테스트가 필요하다.
- CI 39382696669(20e26ba)는 정적·서버·빌드 성공, 브라우저 shard3 실패·나머지 실행 중으로 확인했다. 이는 로컬590dd98의 최종 CI가 아니다.
- 실제25건 필드/sourceRef/귀속 대조·공식 Opus 최종 검토·최종 HEAD CI는 미완료다. 병합·배포·운영 자료 변경하지 않는다.

## P8 단일 테두리 cap 및 CI 분류 (2026-10-20 · 제품15f2b28, 진단af311d1)

- Astra 독립 cap 선회귀9222150은 native/source/fullRGBA·실제 interior 전제를 통과한 정상 round/square2RED와 거부13PASS였다. 단일 선분 cap에만 butt/round/square를 명시하고 닫힌 사각형은butt만 유지했다. 전역 text-support 비접촉·원문/native·CTM·최소 폭·clip·가림 조건은 유지한다.
- 총괄 샌드박스 밖 로컬 cap15/15, 서버3,175/3,175 PASS. 범위 한정 Astra 초기 검토에서 추가 차단 없음이다. 이는 공식 Opus·전체 최종 HEAD CI가 아니다.
- 글꼴 회귀0d4ccae는 measureText의 잘못된 잉크 enclosure 전제를 제거하고32glyph×3size×3scale×4offset×2mode=2,304개에서 독립 native 전체 support/bbox/분할/폐기를 정확 대조했다. 총괄 실제 브라우저와 독립 후속 검토 통과다. 실제 잉크가 metric 밖인 반례도 남기며 padding·허용 오차를 추가하지 않는다.
- 기존 Canvas 검사3건을 이식했다(2d59c5c): clip·readBytes·실제 정리/접근 폐기. 총괄58개39PASS/19FAIL/skip0, 독립 후속 검토 통과.19개는 구 API 계약으로 남으며 [분류](P8_LEGACY_CANVAS_REVIEW.md)를 따른다.
- 원격 f6629a7 CI39226554173 최종FAILURE: 정적/서버/빌드 성공, 브라우저518개463PASS/55FAIL/skip0. 구 graphics 계약22하위+부모1, 제거 API22, glyph metric1, stage control+전제연쇄3과 나머지 실제 assertion6을 구분했다. 후속 로컬 수정은 해당 CI 성공으로 표시하지 않는다.
- Linux stage의 후보 선정과 최종 실제 기여 검증은 다른 단계다. 불일치 쌍의 실제 predicate·기여·최종 composed 진단을 추가했고 mac3/3은 통과했다. assertion은 완화하지 않았으며 Linux 원인과 genuine 반올림 부정 선회귀는 아직 미완료다.
- 대표 실제 원문은cap보완 후에도 읽기/신원/해시1/1·코드불변·외부/쓰기0이나 반환 필드0이다. 추가 차단 위치 진단 중이며25건 필드 대조 성공으로 합산하지 않는다. native scratch 중 Path2D 변조 쟁점은 추가 검토 승인 대기다. 공식 Opus·최종 CI 전 병합하지 않고 배포·운영 변경하지 않는다.

## P8 시간순 배경·native 선 두께 체크포인트 (2026-10-19 · a093d0d)

- 원문 재현·기여 보존 승인 기준으로 시간순 text-support와 무변화 배경 판정을 보완했다(f4b7a78). 숫자 선회귀61개52PASS/9RED 확인·0b14909 커밋 뒤 구현했고, 총괄 샌드박스 밖 로컬 Chromium13/13·전체 서버3,175/3,175·독립 Astra 초기 범위 검토를 통과했다. 늦은 동일색 덮기·실제 변화 배경·clip 거부는 유지한다.
- 실제 native setter/getter 정규화로 선 두께를 정확 비교한다. 정상1.25배 포함 reader5/5와 native8/8, 최종 native+기존 보호 셀17/17이 통과했다. 계측 anchor만 갱신한 합성 단계 예산3/3도 통과했다. 검사는 각각 다른 스냅샷에서 실행했으므로 전체 최종 HEAD CI 성공으로 합치지 않는다.
- **미해결 차단:** native width의 Astra 최종 후속2에서 최초 scratch factory 중 Path2D 추가 선분 변경이 원래 source metadata와 달라질 수 있는 경로를 발견했다. restore 재진입·실제 pen 변경은 보완됐으나 이 경로는 아직 선회귀·수정 전이다. AGENTS 재검토2회 제한에 따라 이 쟁점만 추가1회 승인을 요청했으며 완료 또는 Opus 통과로 표시하지 않는다.
- 총괄 비공개 대표 원문 재검사: 정상 읽기·학생 일치·원본 해시1/1, 코드 불변·외부/쓰기/페이지 오류0이나 필드0이다. 무변화 배경 이후 차단은 최소 두께 단일 표 테두리7건이다. 선 끝 모양 butt 조건만 불일치하고 source/native/CTM·global text 비중첩·clip/가림 검사는 통과했다. round/square의 공개 합성 독립 선 테스트를 별도로 준비한다. 원문 자체 내용·좌표·개인정보는 기록하지 않는다.
- 실제25건 필드/sourceRef/귀속 대조·서술형 경계·나머지 회귀·공식 Opus 최종 검토·최종 HEAD CI가 남는다. 원격 dad6fac CI39220441635 FAILURE가 최신 조회 결과다. 부모/main 병합·배포·운영 변경하지 않는다.

## P8 원문 재현·기여 보존 후속 (2026-10-19 · 구현 진행 중)

- 사용자 승인 기준은 원본 글꼴·배치·전체 렌더·가림 이력과 각 글자의 실제 기여 보존이다. 글자의 자연스러운 자간이나 판독성은 자동 보증하지 않으며 교사의 원문 확인 후 저장을 유지한다.
- 최소 source 테두리와 단일 셀의 명시적 MLLLZ 사각형을 제한적으로 보완했다(42b9668/eaaed97). 총괄 로컬 Chromium14개 중13PASS이며 실험적1.25배는 정책 전제 실패다. 열린 반환 L 경로·다중 셀 사각형·두꺼운선·내부선 거부는 통과했다. 서버3,151/3,151·타입 검사는 eaaed97에서 통과했다.
- 합성 단계 예산 검사는 고정 macOS 픽셀 번호 대신 완전한 실제 native raster oracle과 두 연결의 동시 관측으로 보완했다(420ca87). 총괄 Chromium3/3·독립 범위 검토 통과이며 Linux CI 성공은 아직 확인하지 않았다.
- 대표 실제 자료의 정상 읽기·학생 일치·원본 해시 각1/1, 외부/쓰기0이나 필드 반환0이다. 읽기 성공을 필드 검수 성공으로 세지 않는다. 관측 전용 진단에서 무변화 배경7건은 실제 이전 글자와 겹치지 않지만 미래 글자까지 합친 전체 support와 겹치는 것으로 판정됐다. 제품 판정은 아직 바꾸지 않았다.
- Astra 독립 선 테스트0b14909: 숫자61개 중52PASS/9RED. 실제 브라우저의 무변화 배경 긍정 전제와 늦은 덮기·변화 배경 거부를 확인했다. 빈 공간 fixture 생성 시점 불일치는 재생성해 별도2개 genuine RED로 확인했다. Sol은 시간순 support·무변화 배경 origin·글자 실제 기여를 보완 중이다.
- 실험적1.25배의 최초 실패는 source 기대 선 두께0.8과 native getter0.800000011920929의 차이다. epsilon으로 허용하지 않고 실제 native 정규화 계약의 독립 선 테스트를 준비한다.
- 원격 dad6fac CI39220441635는 최종 FAILURE: 정적/서버/빌드 성공, 브라우저4개 shard와 집계 실패. 현재 새 로컬 커밋의 최종 CI는 미실행이다. 실제25건 필드/sourceRef/귀속 대조·서술형 경계·남은 회귀·최종 공식 Opus·최종 HEAD CI가 남는다. 병합·배포·운영 변경하지 않는다.

## P8 GState dash 후속 보완 (2026-10-19 · 9f063b1)

- Astra 초기 검토의 정상 D 입력 거부를 독립 선 회귀91dcdd4에서 확인했다(기존14PASS·정상2RED·변조1은 정상D 전제실패). 일반 재귀 depth 제한을 넓히지 않고 D에만 고정 스키마·최대32행/32dash·중첩 identity/length/scalar 변경 검사를 적용했다.
- 총괄 샌드박스 밖 로컬 Chromium17/17, 전체 서버3,151/3,151, 전체 타입 검사 PASS. 담당 대상 lint/format PASS이며 Astra 범위 한정 후속1에서 새 상위 차단 없음이다. 적대적 custom render의 native heap 전체 상한은 계속 미입증이며 이를 정상 pinned 회계 결함 또는 해결된 보장으로 기록하지 않는다.
- 정상 reader 최소 테두리 정책은 미구현이다. 선 테스트4411c79의 scale1은 원문/source/native/fullRGBA 전제 후 정책 RED1, 실험적1.25배는 PDF_OBSERVED_READ_NOT_VERIFIED 전제 실패다. 두 결과를 합쳐 정책 RED2로 세지 않는다.
- 실제25건 필드/sourceRef/귀속 대조·서술형 경계·미이식 회귀·최종 공식 Opus·최종 HEAD CI가 남는다. 병합·배포·운영 변경하지 않는다.

## P8 source/native pen 로컬 체크포인트 (2026-10-19 · cd30eb4)

- 독립 선 테스트14개 genuine RED(ca6b1ec) 뒤 source pen 상태·q/Q 복원·native exact 대조·두 pass metadata 비교·최종 DTO·비용 선청구를 구현했다. 부분 OPS는 segment-only이며 실제 bridge의 stroke에는 pen을 필수로 요구한다. reader의 테두리 허용 정책은 아직 변경하지 않았다.
- 총괄 샌드박스 밖 로컬 Chromium 신규14/14·인접 source 연결3/3, 전체 서버3,151/3,151 PASS. 담당 전체 타입·대상 lint/format PASS다. 공식 Opus 검토가 아니다.
- Astra 초기 정적 검토는 GState dash 정상 입력의 바인딩 depth 거부1개를 확정했다. source 기반 pool은 선청구되므로 native dash를 정상 회계 누락으로 단정하지 않는다. 단 custom render의 적대적 native heap 상한은 미입증이며 선예약만으로 해결됐다고 주장하지 않는다. D 정상 회귀·보완 전 완료 처리하지 않는다. 후속 reader 선 테스트는 scale1 native/fullRGBA/metadata 전제 통과 후 정책 RED1, scale1.25는 PDF_OBSERVED_READ_NOT_VERIFIED(후속 렌더 취소) 전제 실패라 정책 RED로 세지 않는다. 이 구분을4411c79에 선 테스트로 기록했다.
- 실제25건 읽기는 이전 동결 제품2c6ab05의 결과다. 새 pen 구현으로25건 필드 검수가 성공했다고 합산하지 않는다. 공식 Opus·최종 HEAD CI 전 병합하지 않고 배포·운영 변경하지 않는다.

## P8 정상 읽기 25건 재검사 (2026-10-19 · 고정 제품 2c6ab05)

- 가용 공간 분할 보완 후 별도 동결 worktree에서 승인된25건을 정상 browserRecordSession으로 재실행했다. 읽기25/25·학생 일치25/25·원본 해시25/25·검사 중 코드 불변·외부/쓰기/페이지 오류0을 확인했다. 이는 읽기 성공이며 필드 대조 성공이 아니다.
-25건 모두 보호 셀 판단에서 차단되어 반환 성적/출결/활동0, 차단 없는 문서0이다. 공개 정상 parser에서도 얇은 source 테두리의 native 최소 두께/AA 픽셀을 내부 침범으로 판정하는 사례를 확인했다. source/native pen 결합 선 테스트를 준비하며 두꺼운선·혼합경로·내부선·가림 거부를 유지한다. 공개 생성기의 실제 source 폭.525와 pinned replay로 정상 전제를 확립한 뒤14개 genuine RED(메타데이터 누락8·변조 미차단6)를 확인해 ca6b1ec에 커밋했다. 구현은 별도 담당이 두 source/bridge 파일만 수정한다.
- 공식 Claude Code2.1.296 전용 빈 디렉터리·safe-mode·Opus5.5 medium 세션의 /usage에서 주간100%와10월23일05:59(Asia/Seoul) 재설정을 확인했다. 이번 확인은 모델 입력/출력0이며 최종 검토를 실행하지 않았다. API·추가 과금으로 전환하지 않는다.
- 13d5d5e CI39216681962는 최종 failure다. 서버·빌드 성공, 브라우저475개 중407PASS/68FAIL/skip0이며 모든4개 shard와 집계 gate가 실패했다. Linux native 픽셀 전제 차이와 미이식/정상 parser/UI 실패를 구분하며 수만 비교해 회귀 부재를 주장하지 않는다. 남은22개 legacy canvas 사례, 정상 parser, 전체 필드/sourceRef/귀속과 서술형 경계, 공식 Opus 최종 검토·최종 HEAD CI가 미완료다. 병합·배포·운영 변경하지 않는다.

## P8 가용 작업 공간 분할 (2026-10-19 · 8c58bb9 / 695f96c)

- 실제 다중 페이지 진행 중 read 버퍼 예약이 거부돼, sparse pool을 기존64MiB와 현재 가용 논리 작업 공간 절반 중 작은 값으로 한 번 고정한다. 동일 금액을 예약·sparse 내부 상한·해제에 쓰며 전역128MiB/read/visit 상한을 올리지 않는다. 이는 보수적 분할이며 전체 heap 측정이나 모든 정상 PDF 지원 보장이 아니다.
- 독립 공개 pressure 선 테스트 genuine RED(2015c91) 후 보완했다. 총괄 샌드박스 밖 Chromium에서 adaptive3·stage3·lifetime3 모두 PASS; 실제 source/assessment·독립 native baseline의 전체 RGBA와 부족 시 거부/정리를 확인했다. 내부 한도 관측도 sparse 실제 input 값으로 확인했다. Astra 범위 한정 후속1 새 차단 없음이다. 실제 대표 원문 재검사는 실행 중이며 정상 필드 대조 성공을 아직 주장하지 않는다.
- canvas 이식은36/58 PASS, 나머지22개는 legacy API 부재 FAIL이며 skip0이다. 합성 source 소유권·native 호출검증을 PDF 전체 인증으로 확대하지 않는다. single-active와 single-use, 단일 fill 상태와 전체 clip-stack의 차이는 별도 경계다. marker·구 예산·GPU 등22개 이식은 남았다.
- 원격 e7b1db8 CI39213055756은20분 제한으로 cancelled 종료했다. 4shard CI 보완은 커밋했으나 실제 최종 HEAD 통과는 아직 없다. 정상 public parser13개 중3개 실패와 실제25건 필드 대조·서술형22건·공식 Opus 최종 검토는 계속 미완료다. 병합·배포·운영 자료 변경은 하지 않는다.

## P8 작업 공간 수명 보완 (2026-10-19 · b70aa32 / d3ee3fb)

- 실제 대표1건의 region 생성 전 메모리 거부를 숫자 전용 계측으로 확인했다. 원문 최종 RGBA 검증·owned assessment 사전 예산 청구·deep copy 후 sparse를 폐기하고 두 참조를 비운 뒤64MiB 예약을 반환한다. frame/trace/capture/support 비용은 임의 환급하지 않는다. 공개 선 테스트3개 genuine RED(8b427e7)→제품 보완(b70aa32)→총괄 샌드박스 밖 로컬 Chromium3/3 PASS, Astra scope후속1 새 차단 없음이다. JS heap/RSS/GC 상한 증명이 아니다.
- 실제 대표1건 재검사는 정상 결과를 반환하지 못했다. 표시 오류는 PDF_TEXT이며 최초 원인은 다중 페이지 진행 중 read 버퍼2,003,960바이트 예약 거부다(resident133,191,158 / cap134,217,728). 이후 cleanup 검증 실패가 뒤따라 최초 오류가 일반 안내로 가려진다. 실제 sparse 생존량과64MiB 최악치 예약의 차이를 검토하며 전역 한도를 올리지 않는다. 외부/쓰기0·원문 해시1/1 유지이며25건 성공으로 세지 않는다.
- 전체 서버3,151/3,151·타입·대상 lint/format을 확인했다. canvas fixture는20/58 PASS, 미이식38개 missingAPI 실패를 숨기지 않는다. 정상 public parser와 거부경계13개는10PASS/3FAIL이다. 정상 테두리 AA 픽셀을 내부 잉크로 오인하는 공개 사례를 확보했으며 source geometry·가림·두꺼운선/추가선 차단을 유지하는 계약을 검토한다.
- CI 검사는 동일 전체 browser 파일을 native Node4개 shard로 나누고 모든 build/artifact와 전체 shard 성공을 기존 이름의 집계 gate에서 요구하도록 보완했다(7892d07). 테스트 제거/skip/타임아웃 확대는 없다. 실제 shard CI는 아직 실행·통과하지 않았다.
- 실제25건 정상 필드 대조·서술형22건·공식 Opus 최종 검토·최종 HEAD CI는 미완료다. 병합·배포·운영 자료 변경은 하지 않는다.

## P8 원문 재현 기준 연결 (2026-10-19 · d869a16)

- 사용자 승인에 따라 source-faithful 숫자 후보를 실제 support receipt·원본 글꼴 재검사·기여 보존 probe에 연결했다. 자연 자간·판독성·tiny-width 배치의 자동 보증은 하지 않으며 교사의 원문 확인 후 저장 조건을 유지한다.
- 총괄의 샌드박스 밖 로컬 Chromium에서 글꼴 수명/변경 회귀50/50, 정상 overhang·동시 메모리 회귀3/3, source-slot/retained/단계 예산/세 번째 글자·가림 회귀10/10을 통과했다. support helper512바이트와 실제 support retained 비용을 예산에 포함했으며 전역 한도를 올리지 않았다. Astra 범위 한정 정적 검토에서 새 차단 결함은 발견되지 않았다. 공식 Opus 최종 검토는 아니다.
- 실제25건 정상 추출·전체 필드 원문 대조와 서술형22건 구간 검토는 미완료다. 대표1건 정상 reader를 고정 코드로 재검사했으나 PDF_RASTER_LIMIT로 계속 거부됐다(원문 해시1/1·외부/쓰기0). 공개 회귀 성공을 실제25건 성공으로 합산하지 않는다. 구 테스트 API 이식도 남았다.
- 기존 PDF 픽셀 fixture6개를 현재 two-pass API로 이식해 총괄 로컬 Chromium6/6을 통과했다. 독립 native 전체 RGBA·글자별 support·최종 nonwhite 설명·dispose/revoke를 확인했다. abort는 정상 baseline 완성이 아닌 취소1회·settle 계약이다. canvas fixture 이식은 계속 남아 있다.
- 원격 최종 CI는 미통과 상태다. 공식 Opus·최종 HEAD CI 전 병합하지 않으며 배포·운영 자료 변경은 하지 않는다.

## P8 후속 상태 (2026-10-19 · 제품 b881eab, 문서 f865517)

- 사용자가 원문 재현·글자 기여 보존 기준의 잉크 overhang 보완을 승인했다. 자연 자간·판독성 또는 tiny-width 배치의 안전성을 자동 보증하지 않으며, 교사의 원문 확인 후 저장 흐름을 유지한다. 현재 제품의 폭 제한은 아직 변경하지 않았다. 독립 계약/선 테스트를 준비한다.
- 현재 제품을 고정해 실제25건 정상 browserRecordSession을 총괄 로컬에서 실행했다. 해시25/25·외부/쓰기0이며25건 모두 PDF_RASTER_LIMIT, 반환 성적/출결/활동0이다. 대표1건의 제한 도달 위치는 숫자 합성 계획기의 메모리 청구다. 정상 추출·필드 대조 성공으로 세지 않는다.
- 단계별 메모리 순서 개선의 공개 선 테스트는 정상 대조와 낮은 한도 거부2건 PASS였으나 중간 한도는 fixture 조건 불성립이다. 제품 RED로 집계하거나 한도를 올리지 않는다. 유효한 회귀를 먼저 확보한다.
- 원격 b1ca5ad CI39207551653은 브라우저 단계 중20분 제한으로 cancelled 종료됐다. TAP에는 종료 전 not-ok99개가 기록됐으나 전체 실행 결과가 아니다. 그중 구 fixture2개의64개는 없는 pixel-observer.ts import로 공통 before hook에서 실패했다. 현재 API로 검증 목적을 보존해 이식하며 삭제/skip하지 않는다. 나머지 실패와 정상 parser 미해결은 별도로 다룬다.
- 최종 공식 Opus·최종 HEAD CI와25건 정상 원문 필드 대조는 미완료다. 부모/main 병합·배포·운영 자료 변경은 하지 않는다.

## P8 최신 검증 기록 (2026-10-19 · 제품 b881eab)

- 숫자 합성 계획기의 키 목록 선할당 문제는 고정 필드 descriptor 투영으로 보완했다. 사용자가 추가 허용한 Astra 검토 1회를 마쳤고 해당 쟁점의 차단 지적은 없다. 숫자 계획기19건과 정확한 source cursor endpoint9건은 총괄28/28 통과다.
- 실제 native bridge 합성과 reader의 두 소비 루프를 연결했다. 공유 retained 메모리 정상 보유·query 실패 시 즉시 해제/양쪽 접근 차단·별도 예산 보존을 샌드박스 밖 로컬 Chromium에서 신규2/2 검증했다. 테스트는 공개 합성 PDF만 사용했다.
- 현재 제품의 서버3,139/3,139·타입·전체lint·서식·Google 학교 빌드/산출물 검사가 통과했다. 정상 parser 공개9건은6PASS/3FAIL로 남는다. source cursor의 부동소수 연산 경로를 맞췄지만 실제 글자 잉크가 논리적 폭 밖으로 나오는 사례는 엄격한 현 정책에 의해 계속 차단된다.
- 폭 밖 잉크를 원문 재현·기여 보존 기준으로 허용할지는 사용자 선택 대기다. 자연스러운 자간·판독성을 자동 보증한다고 주장하지 않으며 승인 전 현 제한을 완화하지 않는다.
- 실제25건 정상 성적·출결·세특 대조는 미완료다. 과거 진단 후보 대조와 전체 렌더 기록을 정상 추출 성공으로 합치지 않는다. 최종 공식 Opus 검토·최종 HEAD CI는 미완료이며 병합·배포하지 않는다.

P8 인접 글자 후속(2026-10-19): source slot 보존과 제한 ROI 기여 관측을 추가했다. Node3,111/3,111·관련 로컬 Chromium51/51·타입/lint·학교 빌드/산출물 통과. font 환경 고정·slot/전체 paint 이력의 실제 reader 통합과25건 정상 필드 대조·최종 Opus/CI는 남았다. parser 허용을 확대하지 않았으며 병합·배포하지 않는다. [상세 근거](P8_PIXEL_CHECKPOINT_20261019.md).

P8 원문 대조 후속: 고정25건의 과거 진단 후보를 추가 대조했다. 출결50행의 원문 연결·숫자/상태/집계와 성적752행의 등급/성취도가 일치했다. 서술형516건은 bbox만으로 완전 본문을 확정할 수 없고 세특22건은 별도 구간 검토 대상으로 남긴다. 정상25건 추출은 여전히 미완료다. [범위·한계·다음 조건](P8_PIXEL_CHECKPOINT_20261019.md). 최종 Opus·CI 전 병합하지 않으며 배포하지 않는다.

## 최신 재개 상태 (2026-10-19 · 15f69d6)

- 글꼴 변경 감지와 원본 문자 슬롯 전달을 보완했다. 제품 `af4e16b` 기준 총괄의 샌드박스 밖 로컬 Chromium 관련40/40, 서버3,111/3,111, 타입/lint, Google 학교 빌드·산출물 검사가 통과했다. 현재 진행 중인 새 통합 테스트까지 통과했다는 의미는 아니다.
- 숫자 합성 계획기의 독립 선 테스트15개는12PASS/3RED였다. 미선언 상태 필드 허용과 정확한 슬롯 경계를 수정한 뒤 총괄15/15 PASS를 확인했다. 단, 독립 후속2차에서 키 목록을 예산 청구 전에 전체 할당하는 문제가 남아 계획기 구현은 미커밋·통합 보류다. 실제 bridge 신규3개는 초기 관측기 생성 순서 오류를 고친 뒤 source/native·두 pass·전체 RGBA 등 선행조건이 모두 통과하고 미구현 composedText API 부재에서3RED를 확인했다. 초기 선행조건 실패 실행은 기능 RED에 합산하지 않는다.
- 비공개 입력25건·269쪽의 동일성 확인과 과거 두 pass 렌더 기록은 유지한다. 과거 진단 후보752행의 학점·원점수·과목평균·교과군이 기존 독립 원문 오라클과 각각752/752 일치했지만, 정상 경로 결과가 아니며 출결·세특·전체 필드 대조 완료를 뜻하지 않는다. 현재 정상 경로25건 대조는 미완료다.
- 원격 `8b8906d`의 [CI39200884876](https://github.com/yurowa90/researchtrace/actions/runs/39200884876)은 브라우저 단계20분 제한으로 cancelled 종료됐다. 앞 단계 통과를 전체 CI 성공으로 바꾸지 않는다. `2f1cc26`에서 동일 테스트·직렬 실행·제한 시간을 유지하고 TAP으로 실패 상세를 즉시 출력하도록 변경했다. 최신 HEAD 최종 CI는 미완료다.
- 현 로컬 WIP를 포함한 전체 서버3,126/3,126·타입·전체lint는 재실행해 통과했다. 미커밋 계획기의 예산 차단 사항과 신규 브라우저 선행조건 실패는 이 결과로 해결된 것으로 취급하지 않는다.
- 이번 재개에서 실제1건을 현재 정상 browserRecordSession으로 다시 읽었다. 해시1/1·학생 식별1/1·외부/쓰기0, 정상 경로 안전 차단으로 성적/출결/활동 반환 각각0이다. 차단 없는 문서0/1이며 원문 필드 대조 성공이 아니다.
- 최종 공식 Opus 검토·최종 HEAD CI 성공 전에는 병합하지 않는다. 배포·운영 자료 변경·실제 원문의 외부 AI 전송은 하지 않았다.


P8 최신 체크포인트(2026-10-19): 공유 retained/실패 정리, 기대·실제 셀 소유권, 같은 색 opaque 덮어쓰기 보완을 실제 브라우저로 검증했다. 전체 Node3,099/3,099·타입/lint·학교 빌드/산출물 통과. 정상 parser와25건 전체 필드 원문 대조·최종 Opus·최종 HEAD CI는 남았다. 병합·배포하지 않는다. [검증 범위와 다음 작업](P8_PIXEL_CHECKPOINT_20261019.md).

P8 parser 연결 WIP(2026-10-19, 제품64363d1/입력fix2f214c2): 세 정상 판단 경로에 실제 픽셀 소비를 연결했다. 오라클 좌표계를 바로잡은 실제 공개9개는6PASS/3FAIL이며 정상base/wide·protected-cover 판정 도달 문제가 남는다. 기존noop-gap도1FAIL이다. getter 변조2개는RED→74da6ce→2f214c2 뒤 실제2PASS, 전체 서버3,088PASS다. expected layout owner·문서 공유 retained·정상 text disturbance 정책은 미해결이다.25건 정상 필드 대조 완료가 아니며 최종Opus/최종HEAD CI 전 병합·배포하지 않는다. [상세 차단](P8_PROTECTED_PIXEL_PLAN.md)을 따른다.

P8 공간 조회/소비 선 테스트 체크포인트(2026-10-19): 제품7a0e2ab의 실제1건 진단은748/748 질의·visits4,654,954·외부/쓰기0으로 예산 소진을 해소했다. 이는 관측 전용이며 필드 반환0,25건 정상 원문 대조 완료가 아니다. 전체 서버3,088/3,088·관련 로컬Chromium40/40·타입/lint·Google학교빌드/산출물 통과다. 공개 parser6개는 b276303에서 모두 RED(빈 셀 내부stroke 실제 오허용 포함) 확인 후 Sol이 실제3판단 경로를 구현 중이다.37a26f7 CI39193606078은 취소 상태다. 최종 공식 Opus·최종HEAD CI 전 병합하지 않고 배포하지 않는다. [현재 계획](P8_PROTECTED_PIXEL_PLAN.md)을 따른다.

P8 source 선분 연결 체크포인트(2026-10-19, 제품656476d): 검증된 stroke의 명시M/L/Z와 native paintId·두pass를 연결하고 private pixels.geometry()/reader 수명 guard로 제공했다. source선8개1PASS/7RED+실제browser3RED(0fbb35d) 뒤 구현했고, 고정viewport 회귀10개8PASS/2RED(c0f9df3) 뒤 치수·비교 peak를 보완했다. 총괄 실제 로컬Chromium30/30·전체서버3,082/3,082·타입/lint·Google학교빌드/산출물 통과, Astra 범위제한 후속2차 새 차단 없음이다. 실제1건 진단의 차단은1820행/reader 첫paint검사이고 해당fill support/clipped의검사영역침범도확인했다. bbox오거부로단정하지 않는다. source후보1건/10쪽의1,109개text항목은과거capture와문자/좌표전부동일하나필드반환0이다. 정상parser3경로 소비·검증된테두리/채움/가림 정책·25건 전체필드/sourceRef/귀속 대조·공식Opus·최종HEAD CI가남는다. [보호 셀 계획](P8_PROTECTED_PIXEL_PLAN.md)을따른다. 병합·배포하지 않는다.

P8 정상 reader 픽셀 연결 체크포인트(2026-10-19, 제품c95a0a6): Astra 선4개에서2PASS/2RED를 확인·63ad583에 커밋한 뒤 private registry에 두 native pass의 픽셀 증거·공간 질의·수명 검사를 연결했다(4bf7573). 후속 검토의 empty-query callback 결함도 실제4PASS/1RED(5bb82a4) 뒤 최소 보완했다. 총괄 실제 샌드박스 밖 로컬 Chromium14/14·전체 서버3,072/3,072·타입/lint·Google학교 빌드/산출물 검사 통과다. 원문1건 정상 browserRecordSession pilot은 해시/읽기/학생 일치1/1·외부/쓰기0이지만 기존 안전 차단으로 성적/출결/활동0이며 필드 검수 완료가 아니다. 앞선25건/269쪽 관측과 정상 reader 성공을 합산하지 않는다. parser 픽셀 소비·테두리/가림 구분·25건 전체 필드/sourceRef/귀속 대조·공식 Opus·최종HEAD CI가 남는다. [연결 계약과 검증](P8_READER_PIXEL_BINDING.md)을 따른다. 병합·배포하지 않는다.

P8 bridge 공간 질의 체크포인트(2026-10-19, 제품2081bb7): bridge가 검증된 source별 support/clipped를 소유 인덱스로 보관하고 원 viewport 기준 질의·실제 glyph bbox를 제공한다. 숫자 index stats는 질의 예산 없이 shared/index 수명을 검사한다. 선 브라우저8개 중1PASS/7RED와 stats2개 RED 후 구현했고, source metadata의 JSON key 순서 오판은5개 scalar 엄밀 비교로 보완했다. 추가10개 중9PASS/1RED(4a526ae) 뒤 rect getter 재진입과 input/staging/owned metadata 공존 예산을 보완했다. 총괄 신규/인접 Chromium23/23·numeric19/19·전체 서버3,072/3,072·전체 타입/lint·Google학교 빌드/산출물 검사 통과, Astra 제한 정적 후속2차 새 차단 없음이다. 최신 bridge의 실제 원문1건/1쪽 pilot도 해시 일치·두 pass 승인·기준RGBA 차이0·코드 불변을 확인했다. 앞선25건/269쪽 전체 통과는 렌더b6de0ca 기준이며 새 bridge 전체/정상 reader 필드 검증과 합산하지 않는다. source clip·마지막 부분 glyph fixture, 정상 reader/private registry/테두리·marker·전체 성적/출결/세특 값과 귀속, 공식 Opus·최종HEAD CI가 남는다. CI 실패 대응은 P8_CI_COVERAGE_RECONCILIATION.md를 따른다. 병합·배포하지 않는다.

P8 실제 전체 픽셀 관측 완료 체크포인트(2026-10-19): 렌더 제품b6de0ca를 고정해 승인된25건/269쪽을 총괄 비공개 로컬 Chromium에서 재실행했다. 입력해시25/25·269쪽 승인/0거부·native render538회·image25쪽·이미지 기준 렌더 전체RGBA 차이0·검사 중 렌더/bridge/가상harness 코드 불변을 확인했다. 이는 실제 관측이며 normalExtraction=false다. 정상 reader의 성적·출결·세특 전체 값/sourceRef/귀속 대조 완료가 아니다. e47e505 CI39188942731은 서버·세 빌드·산출물 단계를 지나 브라우저341개 중251PASS/90FAIL로 종료했다. 앞선1ee3080과 실패 이름 집합은 같고 pixel-observer 모듈 부재, 정상 reader 픽셀 증거 미연결, graphics/기하 가정 실패가 남는다. 실패 개수 일치만으로 회귀가 없다고 판정하지 않는다. 다음은 bridge 소유 공간질의·fractional viewport 정규화의 공개 선 회귀다. 공식 Opus·최종HEAD CI·정상25건 필드 대조 전 병합하지 않고 배포하지 않는다.

P8 공간 인덱스 체크포인트(2026-10-19, 제품793179e): Astra의 신규 숫자 인덱스 선계약13개를830c823에 커밋하고 모듈 부재 RED 확인 후92a2bab로 구현했다. 후속16개 중15PASS·1RED(dec8821) 뒤 양수 질의 끝점 소실과 staging/owned 메타데이터 복사 peak를 보완했다. 총괄 대상16/16·전체 서버3,069/3,069·전체 타입/lint 통과, Astra 범위 한정 정적 후속2차 새 차단 없음이다. 이 모듈은 순수 숫자 검색이며 bridge/reader/private registry 연결·원문 필드 대조의 인증이 아니다. 실제25건/269쪽 픽셀 관측은 고정된 렌더 코드로 재실행 중이다. 공식 Opus·최종HEAD CI 전 병합하지 않고 배포하지 않는다.

P8 실제 DISPLAY 연결 체크포인트(2026-10-19, 제품 b6de0ca): OPLIST와 실제 RenderTask의 이미지 자원 차이를 공개 JPEG로 재현한 뒤, Astra 선계약9개 RED(fc519eb)→실제 task/목록/배열/pool 결합(d925dfc)→추가17개 중16PASS·1RED(311294c)→callback false 거부(b6de0ca)를 적용했다. 총괄 대상 Node45/45·전체 서버3,053/3,053·샌드박스 밖 로컬 Chromium43/43와 Google학교 빌드/산출물 검사를 통과했다. Astra 제한적 정적 후속2차는 범위 한정 새 차단 없음이며 공식 Opus 검토가 아니다. 최신 후보의 원문25건/269쪽 픽셀 관측 재실행을 시작했으며 완료 결과는 아직 없다. 이전255+수정후14 결과를 최신 전체 성공으로 합산하지 않는다. 정상 reader/공간 질의·전체 필드 대조·최종 HEAD CI·공식 Opus는 남아 있다. 병합·배포하지 않는다.

P8 픽셀 관측 재개 체크포인트(2026-10-19): mixed 이미지 ID 대응·interpolate 재검사·native VideoFrame 지원을 보완했다. 실제 원문은 총괄 비공개 로컬에서만 확인했다. 앞선 전체 25건/269쪽 실행은 255승인·14거부이며, VideoFrame 보완 후 해당14쪽 재검사는14승인·0거부·기준 렌더 RGBA 차이0이다. 두 실행은 코드 버전이 다르므로 최신269쪽 전체 통과가 아니다. 신규 공개 direct JPEG 회귀에서 OPLIST와 실제 DISPLAY RenderTask의 이미지 ID가 달라 동일성이 거부됨을 확인했다. 동일성 검사를 완화하지 않고 실제 task 소비 연산과 자원 연결을 보완한다. 재개 후 대상 Node29/29·타입 검사가 통과했다. 정상 reader/private registry·공간별 잉크 질의와 성적·출결·세특 전체 필드 대조는 미완료다. 원격1ee3080 CI39184667259 FAILURE를 재확인했으며 현재 HEAD 최종CI가 아니다. 공식 Opus와 최종HEAD CI 전 병합하지 않고 배포·운영자료 변경도 하지 않는다.

P8 이미지 원문 결합 보완(2026-10-19): Astra 독립 선 테스트의 동작 RED를 커밋한 뒤 bitmap XObject의 원본 RGBA·pinned 축소 결과·native 정수 배치·소스 순서·private ticket을 연결했다. 캡처가 renderer의 임시 canvas 폐기 뒤에도 사본을 유지하고, image를 비문자 가림 출처로 계산한다. 경로 도형 없는 페이지는 cleanup을 생략하되 cached operator 전체/이미지 ID와 새 bbox identity를 매 pass 검사한다. SMask는 정확한 false만 중립 처리하고 기존 unsafe/alpha를 초기화하지 않는다. 총괄 샌드박스 밖 로컬 Chromium 신규/인접65/65·전체Node3,015/3,015·전체lint/types·수정서식·Google학교빌드/산출물 검사를 확인했다. 공개 이미지 PDF는 native 이미지 호출2회와 별도 기준 렌더의 전체 RGBA 일치를 확인했다. Astra 제한적 정적 후속은 새 차단 없음이며 공식Opus가 아니다. 총괄 비공개 로컬의 고정해시 실제 첫쪽은 mask 해제 오판 보완 후 두 번째 replay까지 진행하지만 mixed 도형/이미지의 fresh resource ID 재발급에 따른 전체 연산 목록 비교에서 여전히 거부된다. 기존25건/269쪽·752행 원문 문자열 연결·116,416좌표 대조 기록과 정상 reader 필드 검증을 구분한다. mixed resource 일대일 대응+실제 bytes 결합, private registry/parser 연결과25건 전체 성적/출결/세특 대조는 남아 있다. 원격 c6cb824 CI39147046265은 FAILURE(브라우저 pixel-observer 모듈 부재 등)이며 현재 보완의 최종CI가 아니다. 최종Opus/최종HEAD CI 전 병합하지 않고 배포·운영자료 변경도 하지 않는다.

P8 실제 two-pass 연결 체크포인트(2026-10-19): 별도 candidate factory로 측정 bbox 포함 사전승인만 보류하고 기존 strict 경로/font/source/clip ancestry 검증을 유지했다. 실제 source hook→scratch capture/partition→두 번째 native 전후 tile→sparse full-D final 대조를 연결했다. pinned replay는 cleanup 뒤 fresh operator 원문 일치를 확인하고 recordedBBoxes를 초기화해 새 기록 identity를 요구한다. 총괄 Node3,012/3,012·candidate111/111·인접glyph256/256·실제 로컬Chromium bridge7/7 및 인접32+19=51/51·전체lint/types·수정서식·Google학교빌드/산출물 통과다. Astra 범위별 정적 후속은 추가 차단 없음이며 공식Opus/전체E2E 통과가 아니다. 총괄 비공개 로컬에서 고정해시 원본1건의 이미지 없는 페이지1쪽이 진단 변환 없이 실제 두pass를 통과했다. 첫쪽은 unsupported drawImage에서 거부된다. 원본25건/269쪽 fresh 재조회에서 단일 paintImageXObject25개/25쪽이며 다른 image/mask/repeat op는0이다. 이미지 source/resource와 pinned scaling·snapshot/provenance 검증을 보완해야 하며 이미지를 무시하거나 header 면제하지 않는다. private registry/parser 연결과25건 정상 성적·출결·세특 전체 대조는 미완료다. 이전6bc6f17 CI39145153306은 FAILURE이며 현재 체크포인트 최종CI가 아니다. 최종Opus/최종HEAD CI 전 병합·배포하지 않는다.

P8 full-D 최종 대조 선행 보완(2026-10-19): Astra의 새 two-pass 연결 선계약에 따라, 두 렌더가 같은 paint를 함께 누락하는 경우를 잡도록 sparse 계산기에 전체 페이지 RGBA 재구성 대조를 추가했다. 초기/미방문 픽셀과 모든 RGBA byte·read/borrowed-peak 예산·폐기/reentrant finish를 확인한다. 입력값은 인증된 native 증거가 아니며 기존 인수 없는 계산 완료는 finalFrameVerified=false다. 선 테스트6건과 getter 폐기/재진입3건의 동작 RED 후 Sol 구현·총괄 관련67/67·전체Node2,999/2,999·types/대상lint/서식 통과, Astra 후속2회 마지막 범위 내 새 차단 없음이다. 순수 계산 변경으로 실제 native bridge·parser 연결·25건 정상 필드 대조는 계속 미완료다. 도형 연결의 실제 로컬Chromium21/21·학교빌드/산출물은 앞 체크포인트 검증이며 이 계산 변경 후 재실행한 브라우저/빌드 결과로 합치지 않는다. 최종Opus·최종HEAD CI 전 병합하지 않고 배포하지 않는다.

P8 도형 원문/native 연결 보완(2026-10-19): 별도 픽셀 worktree에서 M/L/Z 최대5명령 도형을 실제 native fill/stroke 인수·호출 순서에 연결했다. 소스/transform/clip 의존성 변경·중복/누락 호출·초기 배경·wrapper 변조를 거부하며 native 호출 자체는 정확히1회 보존한다. Astra 선 테스트와 후속2회에서 발견한 source dependency 및 cleanup 쟁점을 동작 RED 후 보완했다. 최종 후속의 cleanup 수정은 총괄 검증이며 추가 독립 PASS를 뜻하지 않는다. 총괄 서버2,990/2,990·관련104/104·샌드박스 밖 실제 로컬Chromium21/21·전체lint/types·수정파일서식·Google학교빌드/산출물 통과다. 실제25원본/269쪽을 새로 읽어 고정해시25/25와 기존 비공개 native 기록의 도형30,540호출 원문 명령/순서 일치를 확인했다. 기존 기록 대조이며 현재 정상reader 필드 대조나 픽셀 증거 발급이 아니다. 이전 원격fa1b34a CI39142852114은 FAILURE이며 이 변경의 최종CI가 아니다. 실제 two-pass capture/verification·private 증거 등록·parser3경로·25건 정상 성적/출결/세특·공식Opus·최종CI는 남았다. 부모/main 병합과 배포는 하지 않는다.

P8 native owner 통지 연결(2026-10-19): `73843d6`은 기존 glyph/rect 단일 native wrapper 안에 trusted raster adapter용 operation·paint 전/후·state 성공 후 통지를 연결한다. Astra 선 테스트8건 동작 RED 뒤 구현했고, 실제 context/args/result 누락3건도 추가 RED 후 보완했다. 총괄 Node2,965/2,965·관련합성79/79·실제 샌드박스 밖 로컬Chromium15/15·전체lint/types·수정서식·Google학교빌드/산출물이 통과했다. 공개6PDF에서 native 호출·인수·픽셀 보존 및 source/event 대응을 확인했으며 Astra 마지막 정적 후속은 hook 범위 차단 지적 해소다. 정상 reader pixel 증거 발급은 별도 선 테스트1건이 여전히 RED다. 도형 native/source join·두-pass capture/verification·private pixel 등록·parser3경로·실제25건 정상 필드 대조·공식Opus·최종CI는 남았다. 병합/배포하지 않는다.

P8 realm 연결 선행 보완(2026-10-19): page support의 canvas와 Path2D snapshot을 사전 발급한 opaque document owner에 묶었다. 같은 문서의 다른 token·위조/proxy/null token·main/iframe 혼합을 할당 전 거부하며, trusted bootstrap 이후 global Path2D proxy 교체에도 저장한 생성자로 복제한다. Astra 선계약·API 부재 RED 후 구현했고, 후속 지적의 bootstrap TDZ 오류도 실제Chromium RED로 확인 후 수정했다. 총괄 실제 샌드박스 밖 로컬Chromium 신규/인접30/30·서버2,952/2,952·타입 검사가 통과했고 Astra 최종 정적 후속은 해당 범위 새 차단 없음이다. native 진위 인증이나 reader 통합 완료가 아니며 `observed-pixel-read`의 증거 부재 RED는 남아 있다. 최종Opus·최종CI 전 병합하지 않고 배포하지 않는다.

P8 streaming·원문 행 연결 후속(2026-10-19): `88c1694`는 sparse 출처 스트림의 source getter 재조회·custom iterator 과금 우회2건을 동작 RED 후 보완했다. 총괄 sparse21+bounded37=58/58·전체서버2,952/2,952·전체lint/typecheck 통과다. 실제25PDF/269쪽을 총괄 로컬 재읽기해 고정해시25/25, 문자29,104조각·좌표116,416개 일치와 성적 기준752행 전체의 지정 쪽 유일한 연속 문자열 일치를 확인했다(공백 제거 비교). 표 캐시에서 연결되지 않던25행도 포함되나 필드 값/행bbox/raster/정상 추출 검증은 아니다. `4d60efd`의 실제 로컬Chromium 선 테스트는 기존 private registry 정상 대조 뒤 pixel 증거 부재에서1건 RED다. 원격 `f792860` CI39139644537은 정적/서버/3빌드 통과·브라우저 실패이며 최신 로컬HEAD CI가 아니다. 실제owner 연결·25건 정상 성적/출결/세특·공식Opus·최종CI는 남았고 병합/배포하지 않는다.

P8 coverage 후속(2026-10-19): `5c6de65`는 실제 clipped scratch leaf의 alpha255/clear sentinel alpha0에서 완전 덮기·지우기 coverage를 관측한다. source-over 아닌 alpha는 opaque 증거로 쓰지 않는다. 총괄의 신규/인접 support Chromium28/28과 기존 별도 인접25/25를 구분한다. 실제 PDF의 private source ticket/native owner 연결과25건 정상 reader 결과 대조는 아직 남았다. [초안 PR #40](https://github.com/yurowa90/researchtrace/pull/40)이며 최종 Opus·최종CI 전 병합/배포하지 않는다.

P8 픽셀 관측·출처 계산 체크포인트(2026-10-19): 별도 `codex/p8-pixel-observation`에서 유한 페이지 support와 bounded reference provenance를 구현했다. 총괄 로컬 Node2,931/2,931·픽셀 Chromium24/24·인접 Chromium25/25·전체 lint/types/format 통과다. 공개0.5Mpx/3,000paint 기준 partition은 독립 reference와 일치하며 약2.80초(기준9.19초)였다. 실제25건/269쪽은 원본 문자층29,104조각과 캐시 문자열/순서·좌표116,416개 일치까지 확인했으며 정상 reader/필드 결과 대조는 아니다. 실제 coverage/private source 결합·세 parser 경로·25건 전체 성적/출결/세특·공식Opus·최종CI는 남았다. 병합/배포하지 않는다. [완료 범위와 다음 연결](P8_PIXEL_OBSERVATION_PLAN.md).

P8 픽셀 관측 재개(2026-10-18 사용자 승인): Astra 독립 선 테스트로 픽셀 보완과25건 대조를 계속한다. FontFace 후보 `2c20f2e`에서 별도 `codex/p8-pixel-observation`을 분리했다. 총괄이 기존25PDF 크기/SHA-256 일치와269쪽 기준을 확인했다. 현재 유한 page-domain 지원·출처 보존 계약과 공개 선 테스트를 준비 중이며 정상25건 추출 완료가 아니다. 최종 Opus·최종CI 전 병합/배포하지 않는다. [실행·완료 기준](P8_PIXEL_OBSERVATION_PLAN.md).

P8 FontFace 후속 `c195fc0`: 총괄이 학교 UI9/9를 추가 확인했다(가상native4·검수저장/복원·2015 재확인·읽기 재열기·비고2). 기존 대상Chromium25와 별도이며 전체E2E/실자료 검증이 아니다. 레거시·Google학교·D1 세 빌드 모드와 학교산출물 검사도 로컬 통과했다. 부모 `bd2bed9`·main은 동결했고 공식Opus/최종원격CI·픽셀계약·25건정상대조 전 병합/배포하지 않는다. [추가 검증](P8_FONTFACE_BINDING_PLAN.md).

P8 한도 대기 중 독립 FontFace 보완: 부모 `bd2bed9`에서 `codex/p8-fontface-byte-binding`을 분리했다. 실제 생성 source bytes 불일치를 Chromium RED로 재현하고 constructor identity/family/bytes·realm lease·예산·복원을 연결했다. 총괄 Node2,894·실제 로컬Chromium25 및 정적 검사·학교빌드/산출물 통과다. 공식 Opus는 주간100%로 아직 추가 호출하지 않았고 크레딧은OFF다. 부모픽셀계약·25건정상대조·공식Opus·최종CI는 미완료이며 병합·배포하지 않는다. [범위와 증거](P8_FONTFACE_BINDING_PLAN.md).

P8 픽셀 설계 검토 반환: 공식 Opus5.5는 실제 픽셀 관측·재생 비교·투명 probe 설계와 선 테스트를 제안했으며 전체 P8 통과 판정은 아니다. 총괄·Astra 점검에서 동일색 테두리/사선 검증, 배경 ROI 예산, wrapper 합성, clearRect 및 hint 밖 support 누락 계약의 모순을 확인해 보완 중이다. 선 테스트 `6e0d955`는 모듈 미구현으로 초기화 RED다. 기하 후보 `89ff2c7`은 총괄 Node63/63·typecheck·대상lint 통과했지만 파서 미연결이며 raster 증거가 아니다. 실제25건 정상 원문 대조·최종 Opus·최종 HEAD CI 전 병합하지 않고 배포하지 않는다. [설계 반례와 보완 조건](P8_RASTER_COUNTEREXAMPLES.md).

P8 체크포인트 CI38810761730(`feed7d0`)는 신규 합성 테스트의 미사용 변수 경고3개로 lint 실패했다. 기능 실패와 구분하며 비교 의미를 유지하는 테스트 helper 정리 후 대상80/80·전체 lint 통과를 확인했다. 새 HEAD CI는 다시 실행한다. 공식 도형 후속 검토는 대각선 의미 예외를 승인하지 않았으며 추가 원문 구조 관찰을 요구한다.

P8 비고 후속 `ca58bcf`: 정규화 확인키 회귀 RED→보완, 관련218·실제 로컬 Chromium2 통과. 공식 Opus5.5 재검토1은 B1/B2/N2 범위 PASS다. 전체 P8·픽셀·25건 정상대조·최종 CI 승인이 아니며 추가 픽셀 설계 검토 승인 대기다. PR39는 초안을 유지한다.

P8 2026-10-17: 미확인 비고 보존·계산 보류·학생 공개 차단 구현 후 관련217개 통과, 실제 로컬 Chromium의 기존/신규 읽기 UI2/2 통과. 전체 서버2,830 PASS와 미구현 대각선 모듈 로딩1 FAIL을 구분한다. 래스터 경계 반례와 실제25건 정상 원문 대조는 미해결이며 추가 Opus 설계 검토 승인 대기다. 최종 Opus·CI 전 병합하지 않고 배포하지 않는다. [최신 검증 근거](P8_SOURCE_VALIDATION.md).

P8 공동 제목 공식 검토 후속: Opus가 Unicode 정규화로 추가 구분자가 생기는 반례를 지적했다. 총괄 RED 선 회귀 `00d9299` 후 `5bf6bf9` 수정1회·관련93/93을 확인했고 공식 Opus5.5 수정 재검토는 이 범위 한정 PASS다. 총괄 전체 서버2,693/2,693 통과와 전체 P8 완료는 구분한다. 도형 수치 helper는 dash 길이 경계 회귀33/33·해당 Astra 수정 재검토 PASS지만 실제 관측기에는 미연결이다. 실제25건 정상 추출·전체 P8 Opus/최종 HEAD CI 전 병합하지 않으며 배포하지 않는다.

P8 공동 제목 후속 `50360c7`: 공식/Astra 선 테스트79개 RED 확인 후 정확한 두 등록 과목의 공동 제목을 한 활동으로 보존했다. 총괄 관련92/92·담당 전체 서버2,687/2,687 및 정적 검사가 통과했다. 브라우저 회귀·공식 Opus 사후 검토는 진행 중이며 최신 HEAD CI는 아직 없다. 실제25건 정상 출력0, 도형175개는 정확한 선 범위로도 보호 셀과 겹쳐 단순 범위 축소로 해결되지 않는다. 비고 미분류의 서버 강제 확인·집계/공개 정책도 선검토 중이다. 병합·배포하지 않는다.

P8 정상 읽기 후속: `6483a42` 최종 CI SUCCESS를 확인했다(서버2,580/2,580·브라우저149/149 및 정적 검사·빌드·산출물 검사). 단일 과목 제목 줄바꿈은 독립 선 회귀·수정·Astra 최종 정적 검토를 통과했다. 실제25건은 여전히 모든 문서에서 추출 차단되므로 완료가 아니다. 추가 진단에서 blank 연관375개 흰 fill과 이전 실제 glyph의 교차는0개였지만 path/clip/래스터 증명은 미완료다. [도형 선검토안](P8_GRAPHICS_PRETEST_PROPOSAL.md)을 실제 round 선폭 보정과 테두리 가림 반례로 보완했다. 공식 Opus 도형 선 테스트·최종 검토와 최종 HEAD CI 전 병합하지 않고 배포하지 않는다.

P8 제목 보완 제품 체크포인트: `7875690`의 원격 CI38799724813 SUCCESS를 확인했다(서버2,580·브라우저149 포함). 이후 문서는 도형·비고 선검토와 비공개 진단 집계를 기록한 것이며 P8 최종 완료/최신 문서 HEAD CI로 간주하지 않는다. 실제25건 정상 출력0·공식 Opus 최종 검토 미완료 상태는 유지한다.

P8 단일 등록 과목의 제목 줄바꿈 보완 `5e7e7aa`: Astra 독립 선계약·총괄 RED 선 테스트 뒤 같은 셀의 제목 전용 줄을 다음 본문에 연결했다. 학년 표지·공백 줄 경계 두 건도 독립 지적과 총괄 RED 확인 후 수정1회로 보완했다. 총괄 관련27/27·수정 전 기본 구현의 전체 서버2,578/2,578·실제 로컬 가상 PDF4/4, 수정 후 범위 한정 Astra 정적 PASS다. 최신 전체 로컬 릴리스는 서버2,580/2,580·브라우저149/149·lint/format/typecheck·각 모드 빌드/산출물 검사까지 통과했다. **실제25건 도형 차단과 공동 과목/콜론 해석·전체 필드 대조는 여전히 남아 있다.** 공식 Opus·최종 HEAD CI 전 병합하지 않고 배포하지 않는다. [세특 재현과 보완 경계](P8_SHARED_SUBJECT_FINDINGS.md), [도형 선검토안](P8_GRAPHICS_PRETEST_PROPOSAL.md)을 참고한다.

P8 정상 읽기/UI 연결 `b772f61`: 학교 읽기를 닫힌 reader로 연결하고 패널 취소·재열기를 정리 barrier로 직렬화했다. 총괄 실제 Chromium reader+session17/17·학교UI7/7, 전체 서버2,567/2,567을 확인했다. **실제25건 정상 읽기는 모두 구조 분석 차단이 남아 필드 출력0**이며 추출 완료가 아니다. source graphics/페이지 전체 diagonal hazard와 합계 빈 영역 차단의 공개 재현·bounded proof, 세특 의미 해석·원문 전체 대조가 남는다. 전체 로컬 릴리스도 서버2,567/2,567·브라우저148/148·lint/format/typecheck·세 모드 빌드/산출물 검사까지 통과했다. 공식 Opus·최신 HEAD CI 전 병합하지 않고 배포하지 않는다. [현재 증거와 남은 게이트](P8_NORMAL_READ_CHECKPOINT.md)를 우선 참고한다.

P8 독립 후속검토 차단: `5ddc346`의 초기 source opaque association은 기존 EPS 의미를 유지하지만 paint×보호영역×text 순회가 공통 계산 예산을 경유하지 않는다. 많은 겹치는 도형에서는 새 실제 잉크 검사 전에 과도한 비교가 가능하다. 실제 로컬 가상7/7·서버2,530/2,530 통과와 별개인 미해결 차단이며, source association 의미를 보존하는 유한 검사량 선 회귀를 준비한다. `139f575` CI38792702376은 진행 중으로 최종 성공을 선언하지 않는다. 공식 Opus·최종 CI 및 실제25건 정상 경로 대조 전 병합·배포하지 않는다.

P8 actual ink 소비 체크포인트 `5ddc346`:  닫힌 reader의 visible source association은 broad bbox로 유지하고, 실제 가림/빈 셀 검사는 관측된 모든 fill/stroke paint로 연결했다. protected query는 페이지당 시도1회·최대4 index/page 및160/doc·기존 공통 예산/100,000 query로 제한한다. 총괄 전체 서버2,530/2,530 및 실제 샌드박스 밖 로컬 Chromium의 닫힌 reader7/7이 통과했다(native 일반/빈 표/gap 허용/cover 차단/canonical 두 형식/픽셀 oracle). 기존 cover는 동일 Tj의 후속 glyph를 가려 첫 glyph만 검사하는 구현을 구별한다. 학교 UI 연결·실제25건 정상 경로 원문 대조·추가 경계 회귀·공식 Opus·최종 CI는 남아 있다. 병합·배포하지 않는다.

P8 닫힌 읽기 체크포인트 `219d451`: 독립 선 테스트와 총괄 RED 확인 후 오류 message getter를 한 번만 읽도록 보완하고, opt-in 관측 manifest에 그리지 않는 공백을 `paints: []`로 보존했다. 총괄 전체 서버2,530/2,530·전체lint·문자 모듈 실제 로컬 Chromium6/6 통과다. 새 닫힌 reader의 실제 브라우저 검사는7개 중6개 통과하며, 글자 사이 빈 공간의 도형을 broad bbox가 오차단하는1개가 RED로 남는다. native 일반/빈 표·canonical 두 형식·실제 글자 가림 차단·가상 fixture 픽셀 oracle은 통과했다. `bba9869` CI38788594503 SUCCESS는 이전 체크포인트이고 현재 HEAD의 최종 CI가 아니다. 다음은 actual ink의 parser 소비·학교 UI 연결·25건 정상 읽기 원문 필드 대조이며, 공식 Opus 최종 검토와 최종 HEAD CI 전 병합하지 않고 배포하지 않는다.

P8 dash/수명주기 체크포인트 `3f83457`: 점선 설정을 source 상태로 저장·q/Q 복원하고 실제 stroke glyph에서만 solid를 요구하도록 보완했다. 독립71개 RED(52PASS/19FAIL)와 공개 native PDF RED 뒤 구현했다. 총괄 dash+stroke122/122·전체 서버2,420/2,420·실제 샌드박스 밖 로컬 Chromium6/6·전체lint/typecheck가 통과했다. 독립 정적 후속 검토도 범위 한정 PASS다. 승인된 원문25건269쪽의 무계측 모듈 재진단은269쪽 승인·0쪽 거부(371,863glyph/375,188paint)다. 이는 실제 문자 관측 모듈 결과이며 학교 UI 정상 추출·가림 검사 통합·성적/출결/세특 필드 대조 완료가 아니다. 공식 Opus 최종 검토와 새 HEAD CI 전 병합하지 않고 배포하지 않는다.

P8 진행 갱신: 사각형 clip 보완과 복구 실패 정리까지 로컬 서버2,345·native Chromium5·lint/typecheck 통과. 실제 원문269쪽의 모듈 진단43승인/226거부이며 정상 제품25건은 미완료다. 다음은 거부 코드 지점 진단·공동 과목 세특 제목의 합성 재현·학교 읽기 연결이다. 공식 Opus·최종 HEAD CI 후에만 병합하며 배포하지 않는다.

P8 외곽선 관측 `258e5a8`: Astra 독립 선계약과 단위40개 RED(5PASS/35FAIL) 후 opt-in stroke를 구현했다. 실제 Chromium에서 확인한 선폭 float32 표현 차이는 추가6개 선 회귀 RED(49PASS/2FAIL) 뒤 최종 수치 대응만 보완했다. 총괄 직접 전체 서버2,283/2,283·실제 로컬 Chromium4/4(공개8쪽, 신규9glyph/15paint 호출·인수·픽셀 보존)·대상 서식 검사를 통과했다. 전체lint/typecheck는 수치 보완 직전 통과했고 보완 후 담당자 재검사도 통과했다. 기존 실제 UI/clip/가림·25건 정상 추출은 미완료이며 공식 Opus·새 HEAD CI 전 병합하지 않고 배포하지 않는다. [선계약](P8_GLYPH_STROKE_PLAN.md)을 따른다.

P8 외곽선 선 테스트 체크포인트: 총괄 직접 가상 단위40개에서5PASS/35FAIL을 확인해 `ca72f69`로 먼저 커밋했다. 실제 로컬 Chromium은 기존 합성3개 PASS·신규stroke1개 RED이며 `6b610c1`에 공개 fixture/브라우저 회귀를 기록했다. 제품 구현 전 RED이며 완료가 아니다. 이전 HEAD `ac9fa92`의 [CI38775965197](https://github.com/yurowa90/researchtrace/actions/runs/38775965197)는 SUCCESS 확인했다. 이후 커밋의 최종 CI와 공식 Opus는 별도이며 병합·배포하지 않는다.

P8 실제 브라우저 기반 `2170878`: pinned PDF.js의 fresh font view·초기 canvas 상태·save 뒤 빈 spacing getter·baseline 수치 차이를 공개 선 회귀로 재현하고 보완했다. 총괄 직접 전체 서버2,232개·실제 Chromium3개(공개7쪽, 문자 호출/인수/같은ctx/픽셀 보존·16/100clamp·비영 간격 거부·실제 취소 정리)·lint/타입/대상 서식 검사 통과, Astra 후속1차 추가 차단 없음이다. UI 연결·clip/stroke·실제25건 정상 추출은 미완료이며 기존 제품 차단을 해제하지 않았다. 이전 `ad1b4fa` CI는 SUCCESS, 새 HEAD CI·공식 Opus는 별도다. 병합·배포하지 않는다. [실제 연결 계약](P8_GLYPH_INK_OBSERVER_PLAN.md)을 따른다.

P8 문자 관측 기반 `dd926e7`: 원본 snapshot·기대 글리프·동일 context 실제 fillText 대조 모듈을 추가했다. 총괄 직접 신규100/100·전체 서버2,162/2,162·타입/대상 lint/서식 검사를 통과했다. 반복 폰트 선택의 전체 바이트 재비교는 선 회귀 RED(원본 크기 조회66회) 후 보완했고 Astra 후속2차에서 해당 결함 해소를 확인했다. 이는 mock 기반이며 UI/PDF.js 연결·실제 FontFace/픽셀/clip/stroke 검증은 미완료다. 실제25문서 정상 추출은 여전히 차단된다. `6723b15` 원격 CI 성공은 이전 버전이며 새 HEAD CI·공식 Opus 최종 검토는 별도다. 병합·배포하지 않는다. [관측 계약](P8_GLYPH_INK_OBSERVER_PLAN.md)을 따른다.

# TRACE 로드맵

P8 공백 후속 `5241d9c`: 그리지 않는 공백의 원문 순번/advance를 보존하고 fill 호출 순번을 분리했다. P8 471개·전체 서버2,062개·정적 검사 통과, Astra 후속 검토 추가 차단 없음이다. 실제269쪽의 callback167쪽 통과/102쪽 mode 거부는 배치 진단이며 정상 추출 또는 실제 ink 검증이 아니다. renderer·FontFace·ink·clip 연결, 성적2행과 활동 귀속, 최종CI·공식Opus가 남는다. 병합·배포하지 않는다. [현재 근거](P8_SOURCE_VALIDATION.md)를 따른다.

P8 비고 후속 `7f211f3`: 선 테스트51개 RED/구현/독립 후속 검토를 마쳤다. P8 399개·전체 서버1,990개·가상 native 브라우저2종 통과이며, 앞선 전체 릴리스1,939/123과 구분한다. 비공개 철회 전 후보는750/752행·5,025필드와 분포2,625값이 독립 원문 기준과 일치했다. 정상 추출 성공은 아니며 남은2행·활동 귀속·실제ink/clip·최종CI·공식Opus가 남는다. 병합·배포하지 않는다. [검증 범위](P8_SOURCE_VALIDATION.md)를 따른다.

P8 문자 증거 후속: `fa59f79` 기대 글리프 callback·`d891375` 대각선 hazard·`ca9f133` 위험 항목 상한 보완을 구현했다. Astra 선 설계/RED/수정/후속 정적 검토를 거쳤고 P8 348개 통과이며, 2026-10-16 최종 로컬 릴리스 exit0(서버1,939·브라우저123·정적 검사·세 빌드·학교 산출물 검사)을 확인했다. 실제 잉크/FontFace/clip 연결은 미완료이며 실제25건의 정상 추출 성공을 뜻하지 않는다. `ac62cba` 원격 CI는 SUCCESS, 후속 최종 CI·공식 Opus 검토는 별도다. 병합·배포하지 않는다. [증거·한계](P8_INK_PROOF_DESIGN.md)를 따른다.

P8 추가 진행: `aa97f7b`까지 빈 교양 표/두 줄 과목명/정확 병합 합계와 독립 검토의 우회2건을 보완했다. `aa97f7b` 전체 로컬 릴리스는 서버1,879·브라우저123·정적 검사·세 빌드·산출물 검사 통과다. P8 288개와 가상 native 읽기2종을 포함한다. 격리된 **그룹 철회 전 진단 후보**743행·4,976필드와 분포2,590값이 원문 기준과 일치했으나 정상 제품은25문서 모두 차단된다. 이전225행과 진단 층위가 다르다. 남은9행·활동 전체 귀속·실제 잉크/시각 연산 증거·공식 Opus·최종 CI를 완료해야 병합한다. 배포하지 않는다. [현재 근거](P8_SOURCE_VALIDATION.md)를 따른다.

P8 최신 체크포인트: `2f88934` 연속 성적표 합계/그룹 철회와 P8 179개 통과. 진단 부분 성적225행·1,350필드 대조 일치이나 전체752행은 미완료다. `20c63d7` 전체 로컬 릴리스는 서버1,770·브라우저122 및 정적 검사·세 빌드·산출물 검사 통과다. 가상 native PDF 읽기/저장 차단/취소를 포함하며 실제25건은 여전히 모두 차단된다. `0b68e5a` CI SUCCESS는 이전 HEAD의 결과이며 후속 최종 CI·공식 Opus 검토 전 병합하지 않고 배포하지 않는다. [검증 경계와 남은 작업](P8_SOURCE_VALIDATION.md)을 따른다.

2026-10-15 후속: `5fb058c`의 로컬 릴리스는 서버1,698·브라우저121 및 세 빌드 통과다. 출결 진단 650칸 대조는 일치했으나 문서 전체 정상 추출은 미완료다. 두 줄 교과 보완 `535fd18`의 전체 서버1,708·P8 117 검사는 통과했다. 이수여부 표·학점 합계·두 줄 과목명·창체/세특 연결·실제 글자 가림 증거 보완을 계속한다. 최종 Opus·최종 HEAD CI 및 실제 25건 값/귀속 대조 전에는 완료·병합하지 않는다.

추가 후속: `e1a4043` CI 성공 확인 후 이수여부·제한된 합계행·폰트 cmap 증거 모듈을 구현했다. 원문 비교 기준은 752행으로 확장했고 숫자 합계125개는 일치, 빈 합계25개는 빈 상태로 보존한다. 부분 성적44행 진단 비교와 전체 원문 검증을 구분한다. [연속 표/빈 표 선 테스트](P8_CONTINUED_TABLE_PLAN.md)와 실제 브라우저 잉크 연결이 남아 있다.

## P8 원문 대조 · 2026-10-14 진행 중

승인된 PDF 25건을 별도 `codex/p8-record-source-validation`에서 로컬 점검한다. 공식 Opus 선 테스트 후 가상 RED와 코드 보완을 진행 중이며 25건·269쪽의 렌더 구조 수집을 마쳤다. 실제 하단 날짜/쪽 번호 분절과 기본사항 머리글 차이를 발견했다. 성적·출결·세특 필드 정확성은 아직 검증 중이다. [확인 사실·완료 기준](P8_SOURCE_VALIDATION.md)을 따른다. **공식 Opus 최종 검토와 최종 HEAD CI 통과 후 병합하며 배포·운영 자료 변경은 하지 않는다.**

## P7 교사 교과 이수·성취 분석 · 구현·Opus 검토 완료

2026-10-13 사용자 승인으로 main `1f0118b`에서 별도 `codex/p7-admissions-workbench`를 분기해 첨부 HTML의 교과군 이수량·비중, 학년 필터, 가중/단순평균, 6학기 추이·표·CSV를 기존 교사용 평가에 통합했다. 기존 근거·8항목 평가·공유/토론과 출처별 집계 비교는 유지한다. 소수 반올림·직접 선택·P 제외·판본 초기화·그래프 접근성을 보완했다. 총괄 직접 계산20/20·1차 로컬 브라우저4/4, 공식 Opus 최초 CHANGES_REQUIRED 뒤 수정 재검토 PASS를 확인했다. 최종 로컬 서버 준비 timeout과 CI 실행을 구분한다. [목표·검증·한계](ADMISSIONS_WORKBENCH.md)를 따른다. **최종 HEAD CI 성공을 병합 조건으로 유지하며, 최신 CI·병합 커밋의 정본은 [PR #38](https://github.com/yurowa90/researchtrace/pull/38)이다. 운영 배포는 하지 않는다.**

## P2~P6 통합·병합 완료 · 2026-10-13

P2~P6의 공식 Opus 5.5 PASS·통합 검사·각 최종 HEAD CI SUCCESS를 확인해 PR #32~#36을 순서대로 main에 병합했다. 제품 통합 main은 `42c5ad7`이다. [단계별 HEAD·CI·병합 커밋·실행 환경·남은 문제](INTEGRATION_P2_P6.md)를 정본으로 확인한다. **운영 배포는 하지 않았다.** 아래 개발 당시 기록은 과거 상태이며 최신 완료 상태를 덮어쓰지 않는다. 운영 상태의 마지막 실제 확인 날짜는 해당 운영 문서에 그대로 유지한다.

## 개발 당시 기록 · 2026-10-13 공식 검토 재개 결과

한도 회복을 확인한 뒤 P2 `8b564bc`·P3 `eb3fa19`·P4 `187dcdd`·P5 `61b302e`·P6 `1f61b8a`를 공식 Opus 5.5 새 세션으로 각각 검토해 PASS를 받았다. [범위·한계·비차단 후속](OPUS_P2_P6_REVIEW.md)을 따른다. P6 전체 로컬 릴리스는 서버1570·브라우저119를 포함해 exit 0이다. 항목별 독립 검토와 기준 변경 후 통합/최종 CI는 별개이며 아직 병합·배포하지 않았다. 아래 한도 대기 기록은 재개 전 이력이다.

## 개발 당시 기록 · 지도 검토 필터 P6 · 2026-10-13 개발 중

P5 `61b302e`를 동결하고 사용자 승인으로 별도 `codex/p6-map-review-filters`에서 검토 상태·근거 연결 여부 필터를 개발한다. 기존 API·저장·권한을 유지하며 [목표·알고리즘·완료 기준](MAP_REVIEW_FILTERS.md)을 따른다. P5 최종 CI `38272366166`은 서버1569·브라우저119 SUCCESS다. P6 전체 검사·최종 CI·공식 Opus 검토는 진행/대기 중이다. 검토 전 병합·배포하지 않는다.

## 개발 당시 기록 · 같은 근거의 교사 관점 비교 P5 · 2026-10-13 개발 중

사용자 승인으로 P4 `187dcdd`에서 별도 `codex/p5-evidence-perspectives`를 분기했다. 기존 두 지도 비교에서 같은 자료 판본·근거 ID에 연결된 해석을 지도별로 나란히 보여준다. 새 API·저장·권한·AI 호출은 추가하지 않는다. [목표·계산 흐름·완료 기준](EVIDENCE_PERSPECTIVES.md)을 따른다. 선 테스트 `9da2ea7`에서 기능 부재를 확인한 뒤 구현했고 Astra 소스 감사에서 차단 결함은 발견되지 않았다. 제품 `6d7b823`의 전체 로컬 릴리스는 서버1569·브라우저119를 포함해 exit 0이다. [초안 PR #35](https://github.com/yurowa90/researchtrace/pull/35)의 최종 HEAD 원격 CI·공식 Opus 검토는 남아 있다. 검토 전 병합·배포하지 않는다.

## 개발 당시 기록 · 2026-10-13 검토 재개 점검

공식 Claude Code 2.1.296의 구독 인증과 `/usage`에서 주간 전체 모델 한도 100%, 10월 16일 오전 6시(Asia/Seoul) 초기화 예정임을 확인했다. 추론 호출은 실행하지 않았다. P2→P3→P4를 각각 독립 검토하고 차단 결함을 수정한다. [검토 재개 체크리스트](PENDING_REVIEW_QUEUE.md)를 따른다. 세 PR 모두 미병합 초안이며 운영 배포는 하지 않았다.

## 개발 당시 기록 · 교사 근거 위키 주변 연결 P4 · 2026-10-11 개발 중

P3 `eb3fa19`·PR #33을 동결하고 사용자 승인으로 별도 `codex/p4-wiki-neighborhood`에서 후속 한 단계를 개발한다. 선택 항목의 직접 이웃을 기존 필터·판본·선택 흐름으로 그림에서 탐색한다. API·저장·권한 변경 없이 [P4 목표·알고리즘·완료 기준](WIKI_NEIGHBORHOOD.md)을 따른다. P3 최종 CI `38146269265`는 서버1567·브라우저119 SUCCESS다. P4 [초안 PR #34](https://github.com/yurowa90/researchtrace/pull/34)의 제품 `18ba9e4` 전체 로컬 릴리스는 서버1568·브라우저119를 포함해 exit 0이다. P4 최종 코드 `bc31607`의 원격 CI `38147984688`은 서버1568·브라우저119 SUCCESS다. 공식 Opus 검토는 대기 중이다. 검토 전 병합·배포하지 않는다.

## 개발 당시 기록 · 교사 근거 위키 P3 · 2026-10-11 개발 중

사용자 승인으로 동결 P2 `8b564bc`에서 별도 `codex/p3-evidence-map`을 분기했다. [초안 PR #33](https://github.com/yurowa90/researchtrace/pull/33)의 기준은 P2 브랜치다. 기존 기록 지도에 문서식 항목·방향별 관계·이웃·판본 근거 탐색을 추가한다. API·저장·권한 변경 없이 한 단계만 진행하며 [목표·계약](EVIDENCE_WIKI.md)을 따른다. P2 최종 CI `38144453020`은 서버1567·브라우저119 SUCCESS다. P3 로컬 전체 릴리스는 서버1567·브라우저119를 포함해 exit 0이다. P3 최종 코드 `eb3fa19`의 CI `38146269265`도 SUCCESS이며 공식 Opus 검토는 남았다. P2와 P3 모두 공식 Opus 검토 전 병합·배포하지 않는다.

## 개발 당시 기록 · 학생 본인 성적 P2 · 2026-10-11 개발 중

P2 최종 코드 `8b564bc`, [초안 PR #32](https://github.com/yurowa90/researchtrace/pull/32)의 필수 CI `38144453020`은 SUCCESS다. 서버1567·브라우저119·정적 검사·3종 빌드·산출물 검사를 통과했다. P 과목의 숫자 등급 배제 보완과 원자적 철회·권한·판본·지연 응답 검증을 포함한다. 공식 Opus 최종 검토는 미완료이며 병합·배포하지 않았다.

P1 PR #31은 `b954107`로 병합됐다. 다음 항목은 관리자 검수·명시 발행·철회 → 학생 본인 성적 대시보드·출력이며 [P2 목표와 작업 순서](STUDENT_GRADES.md)를 따른다. `codex/p2-student-grades`에서 가상 자료로 개발한다. 사용자 승인으로 Astra 선 테스트 설계→총괄 RED/구현을 진행하되 공식 Opus 최종 검토·최종 CI 전 병합하지 않는다. 운영·실자료·비밀 변경·유료 호출은 포함하지 않는다.

## 제품 흐름 중간 점검 P1 · 2026-10-10

상태: **가상 종단 검증·최종 검토 PASS, 운영 전**. 학생 계획·활동·성찰 → 교사 초안·명시 게시 → 학생 자기 기록 수정 → 포트폴리오 출력의 가상 종단 프로토타입을 진행한다. [공개·출력 계약과 검증 상태](STUDENT_PORTFOLIO.md)를 따른다. 기존 운영 학교·실제 학생 자료·비밀값·유료 호출은 변경하지 않는다.

[PR #31](https://github.com/yurowa90/researchtrace/pull/31)은 초안이다. 코드 커밋 `fc6bc70`의 CI [38030669871](https://github.com/yurowa90/researchtrace/actions/runs/38030669871)은 SUCCESS이며 서버 1522/1522·브라우저 113/113·정적 검사·3종 빌드·산출물 검사를 통과했다. 같은 커밋의 샌드박스 밖 로컬 전체 브라우저도 113/113이다. 지적 보완 후 사용자 예외 승인으로 수행한 추가 공식 Opus 최종 검토 1회는 HEAD `38f5b66`에 대해 PASS다. 문서 후속 커밋의 최종 HEAD CI는 PR의 최신 검사 결과를 정본으로 확인한다. 검토 게이트 충족 전 병합하지 않는다. 운영 구버전의 같은 저장소 접근 차단 확인은 별도 배포 전 점검이다.

총괄은 이 대화와 `codex/p1-student-portfolio`를 유지한다. Sol 담당은 독립 포트폴리오 컴포넌트, Astra 담당은 읽기 전용 권한·계약 감사, 공식 Opus는 새 세션 선 테스트와 최종 독립 검토다. 서버·포털 통합과 최종 검사·PR 판단은 총괄 담당이다. 선 테스트 커밋 `54c71e2`·`d8b7760`·`5e839cf` 이후 구현을 진행했다. 최신 전체 검사·검토·최종 HEAD CI·PR 결과가 확보되기 전 완료로 바꾸지 않는다.

**현재 운영 상태 (2026-10-09 재조회 기준):** 2026-10-07 실제 관리자 로그인, Google Worker·기존 Apps Script 웹 앱 버전 4 반영과 지정한 테스트 명부 1건 교체를 완료했다. PDF 25/25건 연결과 다른 24명의 명부·파일 연결 불변을 확인했다. 변경 후 백업은 `complete`·81/81(기록 56건·PDF 25개)이며 같은 백업의 별도 복구 `complete`·새 인증 파일의 `authRehearsed=true`·점검 종료 `maintenance=false`를 확인했다. 원문 열람·추출·성적/세특 실자료 검수·역할별 실계정 검증과 Google 간헐 응답 실패·지연은 남아 있다. [운영 기록](CLASS_VALIDATION.md)을 정본으로 확인하며, 로그인 개발·검증 이력은 [로그인 검증 기록](LOGIN_RELIABILITY.md)을 따른다. 분리 복구 성공은 운영 복원이나 복원된 계정의 실제 로그인 시험을 뜻하지 않는다. PDF 25/25 연결·지정 1건 교체와 다른 24명 불변은 10월 7일 검증이며 오늘 재실행한 결과가 아니다.

작업 순서 기준일: 2026-09-25. 협업 역할 갱신: 2026-10-02, main 병합 권한 갱신: 2026-10-03 사용자 지시. 이 문서는 **작업 순서, 담당, 사용자 승인 지점**만 정한다. 기능별 세부 요구와 현재 상태는 [제품 요구사항](PRODUCT_REQUIREMENTS.md)과 [개발 인계](DEVELOPMENT_HANDOFF.md) §4를 따르며 여기서 반복하지 않는다. 항목을 마치면 아래 표의 상태 칸과 인계 문서의 해당 상태를 함께 갱신한다.

**2026-10-07 운영 반영 (이력):** 교체 전 백업·별도 복구·인증 복구 검증을 마친 뒤 검토된 `SchoolBackup.gs`를 기존 웹 앱 버전 4에 반영하고 Google Worker를 100% 활성화했다. 점검 종료와 지정 1건의 안전한 명부 교체를 확인했다. PDF 25/25건 연결을 확인했으며 반영 후 백업과 복구·사용자 원문 대조는 미완료다. [준비 기록](IMPORT_RELEASE_PREPARATION.md)과 [운영 결과](CLASS_VALIDATION.md)를 구분한다.

**2026-10-09 백업·복구 재조회:** 변경 후 백업 `complete`·81/81(기록 56건·PDF 25개)을 확인했다. 같은 백업의 별도 복구 `complete`·새 인증 파일의 `authRehearsed=true`와 점검 종료 `maintenance=false`를 확인했다. 재학생 25명을 재조회했고 운영 저장을 재개했다.

**실자료 추출 점검 (2026-10-09):** 관리자가 표본 PDF 읽기를 시도했으나 일반 글자층 오류가 표시됐다. 실패 단계 구분 보완을 준비하며 원인 확정·원문 대조·반영은 미완료다. 스캔본 판정으로 간주하지 않는다. [점검 기록](CLASS_VALIDATION.md)을 따른다.

**현재 항목: 3-4T 교체 완료·3-5/E-8/E-9 운영 검증 계속** — PR #23·#25의 병합·개발 검증과 별도로, 2026-10-07 설치·배포·지정한 테스트 명부 1건의 교체를 완료했다. 재학생 명부 25명을 유지하고 이전 계정 비활성·인증 판본 증가·교체 보관 관계, 새 UUID의 인증키 미발급 명부, 다른 24명의 명부·파일 연결 불변을 확인했다. PDF 연결은 **25/25건**으로 재조회 확인했다. 원문 열람·추출은 실행하지 않았다. 교체와 마지막 PDF를 포함한 변경 후 백업은 2026-10-09 complete·81/81로 확인했다. 별도 복구 complete·새 인증 파일 authRehearsed=true·maintenance=false를 확인했다. 실자료 추출 검수·역할별 실계정 검증은 남아 있다. 추출 P3 두 건과 기존 재조회 실패의 CSV 초안 유실 LOW는 유지한다. [운영 기록](CLASS_VALIDATION.md)과 [개발 인계](DEVELOPMENT_HANDOFF.md)를 따른다.

**추출 개발 당시 기록 (2026-10-05, 제품 `1c589f7`):** 사용자 승인에 따른 독립 선 테스트·로컬 구현·쪽 전환 렌더 경합 수정과 당시 전체 검사를 보존한다. 당시 Opus 한도 회복·최종 검토 대기 상태는 2026-10-06 검토·PR #23 병합 기록으로 대체됐다. 당시 E-8/E-9는 미실행이었다. 현재 E-8 검수와 E-9의 교사 제공·실계정 검증은 남아 있으며 [통합 완료 기준](PDF_EXTRACTION_DELIVERY.md)을 따른다.

PR #23·#25의 최종 HEAD CI와 병합은 각 PR 기록을 정본으로 확인한다. 교체 제품 `fdca029`의 공식 재검토·가상 회귀·전체 릴리스 결과는 개발 당시 증거이며 이번 문서 갱신에서 검사를 새로 실행한 결과가 아니다. 설치·배포·실제 교체의 2026-10-07 결과와 남은 운영 검증은 위 최신 상태를 따른다.

## 1. Codex 총괄과 독립 검토

**역할.** Codex가 범위·우선순위·분기·작업 배정·인계·PR·승인 요청을 총괄한다. 기본 대량 탐색·추출·코드 구현·수정은 GPT-6.1 Sol, 어려운 설계·상충 근거·반복 실패·고위험 진단은 GPT-6 Astra에 필요에 따라 배정한다. 이 배정은 현재 대화 엔진의 자동 교체를 뜻하지 않는다. Claude Opus 5.5는 별도 공식 Claude Code 새 세션에서 읽기 전용 독립 검토를 맡는다. 작성자와 검토자를 분리하고, 연구에서는 [독립 감사 절차](AGENT_WORKFLOW.md)에 따라 선택 감사·원문 독립 추출·블라인드 추론·주장 검토를 구분한다. 기존 답을 본 조정자는 새 검토 세션 없이 블라인드 평가자가 될 수 없다.

**선(先) 테스트.** 권한·데이터·저장 경로를 바꾸는 항목(★)은 Codex가 먼저 분기하고 Claude가 거부 사례와 선 테스트 코드를 텍스트로 제안한다. Claude에 파일 쓰기 권한을 주지 않으며 Codex가 테스트 파일 작성·실패 직접 확인·테스트와 의도 커밋을 마친 뒤 구현한다. 검토자가 구현이나 테스트 변경을 제안하면 범위와 이유를 명시하고 Codex가 적용·검증한다.

**공유 방식.** Codex의 기존 두 worktree는 같은 저장소(`~/Projects/researchtrace/.git`)를 쓰므로 커밋한 브랜치는 push 없이 서로 보인다. Sol·Astra에는 별도 worktree나 겹치지 않는 파일 범위를 배정하고 다른 담당자의 파일을 수정하지 않게 한다. Claude는 승인된 검토 입력만 전달받는 저장소 밖 전용 디렉터리에서 읽기 전용으로 실행한다. 대화 기록은 자동 공유되지 않으므로 필요한 요구사항·커밋·검사 근거를 작업 지시서에 명시한다.

**단위.** 한 항목 = 한 브랜치(`codex/<항목ID>-<요약>`) = 한 PR. 기본은 최신 `main`에서 분기하되, 사용자 승인된 Opus 한도 대기 후속 한 단계는 동결 부모 커밋에서 분기하고 부모 브랜치 기준의 draft PR을 쓴다([협업 절차](AGENT_WORKFLOW.md)). 한 항목에서 다른 항목의 파일을 고치지 않는다.

**동시 작업.** 기능 구현은 한 번에 한 에이전트만 한다. 병렬 작업은 파일이 겹치지 않는 별도 트랙에 한정한다. 빌드와 브라우저 검사는 동시에 돌리지 않는다.

**검토 강도.** ★ 항목은 선 테스트와 교차 검토를 모두 거친다. 나머지 기능 항목과 인증·과금·권한·감사 절차를 바꾸는 문서는 교차 검토를 거친다. 단순 문구·문서 정리는 교차 검토를 생략할 수 있으나 최종 HEAD의 필수 CI와 3장의 Codex 총괄 병합 판단은 필요하다.

**실행 방식.** 2026-10-02 사용자 지시부터 Codex가 필요한 모델에 작업을 배정하고 공식 Claude Code의 독립 검토 결과를 받는다. Claude가 Codex를 다시 호출하거나 자동 수정·병합하지 않는다. 상호 재귀 호출을 금지하고, 동일 파일 작업을 중복 실행하지 않는다.

**인증·사용량.** 실행 전에 공식 CLI의 구독 인증과 추가 사용량 설정을 확인한다. API·추가 크레딧으로 자동 전환하지 않는다. 배정한 실제 모델 ID·effort·검토 범위와 측정 가능한 사용량을 기록한다. CLI나 요청 모델 미지원이면 검토 대기로 남기며 임의 모델·API로 대체하지 않는다. 자세한 상한·재검토 중단 조건은 [협업 절차](AGENT_WORKFLOW.md) 4~5장, 지시문은 [작업 양식](AGENT_TASK_TEMPLATES.md)을 따른다.

**검사 분담.** 과거 Codex `workspace-write`에서는 로컬 포트 바인딩(`listen EPERM`)과 네트워크 제약으로 통합·브라우저 검사가 막혔다. 현재 환경에서 가능한 검사를 실제 확인하고, 환경 제한을 모든 실행의 고정 사실로 가정하지 않는다. Codex가 가능한 환경에서 lint·typecheck·대상 검사·빌드·산출물 검사와 필요한 `check:release`·e2e를 실행하고, Claude는 결과와 diff를 독립 검토한다. 빌드와 브라우저 검사는 직렬 실행한다. 단순 문서 변경에는 불필요한 앱 검사를 추가하지 않는다. push·배포는 실행 환경의 권한과 3장의 사용자 승인 범위를 모두 따른다.

## 2. 한 항목의 순환

1. Codex: 최신 `main` 또는 위 사용자 승인 예외의 동결 부모에서 항목 브랜치 생성 → 목표·담당 모델·수정 범위·검토 범위 기록
2. (★만) Claude: 거부 사례·선 테스트 코드 텍스트 제안 → Codex: 테스트 파일 작성·실패 직접 확인 → 테스트·의도 커밋
3. Codex: 구현 → 필요한 로컬 검사 → 작업별 커밋·변경 요약 → PR 브랜치 push와 PR 설명 갱신
4. Claude Opus 5.5: 별도 공식 Claude Code 새 세션의 읽기 전용 diff·근거 검토 → 결함·미확인 목록 반환
5. Codex: 결함 수정·검증 → 재검토 요청. 수정·재검토는 최대 2회로 제한하고 남은 중대 결함·근거 부족은 미해결로 보고한다. 결함이 남으면 병합 준비 완료로 표시하지 않는다.
6. Codex 총괄: 필수 검토·최종 HEAD의 필수 CI 성공·차단 결함 해결·민감정보 점검을 확인하고 자체 판단으로 main 병합·상태 갱신. 배포·비밀값·실자료·결제 승인은 각각 별도다.

PR 설명은 [개발 인계](DEVELOPMENT_HANDOFF.md) §5의 인계 양식을 쓴다. 실행하지 않은 검사는 실행하지 않았다고 적는다.

연구를 포함하는 항목은 구현 전후 필요한 시점에 [선택·추출·추론 감사](AGENT_WORKFLOW.md)와 최초 결과 동결을 수행한다. packet 판정만 수행했으면 검증 범위를 `claim_review_only`로 기록한다. 표본 계획 생성이나 두 모델의 동의를 연구 검증 완료로 표시하지 않는다.

## 3. 사용자 승인 지점

2026-10-03 사용자 지시부터 **main 병합은 Codex 총괄이 자체 판단**한다. 필수 독립 검토와 최종 HEAD의 필수 CI 성공, 차단 결함 해결, 민감정보 점검을 확인한 뒤 병합한다. 병합은 해당 항목 PR을 통해서만 하며 main 직접 push는 하지 않는다. 이 저장소의 필수 CI는 `.github/workflows/ci.yml`의 `Lint, types, tests and build`이며, 브랜치 보호나 필수 검사를 우회하지 않는다. 작업 담당 서브에이전트·검토자는 병합하지 않는다. 아래 지점에서는 계속 멈추고 사용자에게 묻는다.

- Google 학교·Cloudflare 배포, Worker 비밀값 변경
- 실제 학생 자료 접근·복사·이전, 유료 요금제·결제 변경

PR·기능 브랜치 push와 PR 설명 수정은 2026-09-25부터 상시 허용한다(AGENTS.md에 기록). 저장소는 같은 날 비공개로 전환했다. 비공개여도 학교 식별 정보·실제 자료를 커밋하지 않는 규칙은 그대로다.

## 4. 단계별 항목

### 협업 절차 보강 (2026-10-02 사용자 요청)

| ID | 작업 | 담당 | 완료 기준 | 상태 |
|---|---|---|---|---|
| W-1 | Codex 총괄·Sol 기본 작업·Astra 필요 시 배정·Claude Opus 5.5 독립 검토, 원문 감사·사용량/인증 절차, 오프라인 표본 계획 | Codex 총괄·구현 / Claude 독립 검토 | 절차·지시 양식 연결, 가상 목록으로 블라인드 입력·재현성·덮어쓰기 거부 검증, PR 인계 | [PR #17](https://github.com/yurowa90/researchtrace/pull/17), `codex/w1-research-review`. 역할 문서 보완·Astra/Sol 실제 배정·Opus 5.5 최초 검토와 재검토 1회 완료(차단 결함 없음, 후속 기록 보완은 Codex 검사). 문서 링크·공백·민감정보 패턴 검사 통과. 기존 도구의 가상 검사 10/10·lint·포맷·전체 CI는 `5139734`, 역할 문서 전체 CI는 `bdadb1a` 통과 기록. **완료: 2026-10-02 사용자 main 반영 승인과 최종 CI 통과 뒤 `13a30c7`로 병합.** 실제 병합·검사 상세는 PR 기록 기준. 앱·운영 인증·실자료 변경 없음 |

기존 T-4·T-5와 학생 단계 배포 승인은 그대로 남는다. W-1의 모델 실호출 확인은 협업 문서 검토 범위다. 실제 원문을 사용한 선택·추출·추론 감사는 수행하지 않았다.

### 테스터 우선 트랙 (2026-09-25 결정)

사용자 결정: 교사가 먼저 체험하고 반응을 본 뒤 학생을 초대한다. 교사 체험은 가상 학생과 [15분 체험 시나리오](TEACHER_PILOT.md)가 준비된 D1 교사 시험판에서 한다. 실제 학생 자료가 생기는 학생 단계는 승인된 저장소인 Google 학교 사이트를 쓴다.

| ID | 작업 | 담당 | 승인 | 상태 |
|---|---|---|---|---|
| T-1 | 배포 전 정리: 학교 식별 정보 제거, 미완성 학생부 가져오기 API 제거, AGENTS 규칙 보완 | Codex 구현·Claude 검토 | — | 완료 — `a330419`·`4357409`·`0535ed2`, 샌드박스 밖 `check:release`·e2e 통과 |
| T-2 | 저장소 비공개 전환 | Claude | 사용자 | 완료 — 2026-09-25 |
| T-3 | PR #1 병합 → D1 교사 시험판에 최신 코드 배포, 남은 초기 설정키 제거 | Claude | 병합·배포 | 완료 — PR #1 squash 병합 `ef689a6`, 시험판 `ac95d188` → 초기 설정키 삭제 후 `b4a3e403`, 원격 점검 통과 |
| T-4 | 교사 로그인 준비: Google OAuth 동의 화면의 게시 상태 확인(테스트 모드면 교사 이메일을 테스트 사용자로 등록), 교사 1명이 먼저 실로그인해 교육청 계정의 앱 허용 확인 | 사용자 | — | |
| T-5 | 테스터 교사 등록, 인증키 개별 전달, 가상 학생 A 담당 배정 | 사용자(관리자 화면) | — | |
| T-6 | 교사 체험과 의견 수집 → 수정 순환 | Codex 구현·Claude 검토 | 배포마다 | |
| T-7 | 학생 단계 준비: 의견 수집 전용 설정 분리, Google 학교 사이트 배포, Apps Script 갱신, 학생 등록 | Codex·Claude·사용자 | 배포·실자료 | 진행 — T-7a 완료(PR #4), T-7b 학생 의견 제출 완료(PR #5 `23f504b`), 배포 준비 완료(빌드·dry-run·Apps Script 설치 파일). 남음: Apps Script 갱신(사용자), 배포·`TRACE_FEEDBACK_MODE=open` 설정(승인), 학생 등록(사용자) |

시험판 배포 설정(`work/private-d1-preview/pilot-release-20260925/`)은 Codex worktree의 `dist/` 절대 경로를 가리킨다. worktree를 옮기면 D1을 다시 빌드한 뒤 설정을 새로 만든다.

2026-09-25 당시에는 Google 학교 사이트가 09-20 Apps Script 설치본이었다. **2026-10-05에는 전체 6개 파일 설치와 기존 웹 앱 버전 갱신·Worker 활성화를 완료했다.** 현재 백업·복구와 실자료 검증 상태는 [운영 검증 기록](CLASS_VALIDATION.md)을 따른다. 학생 로그인·의견 제출 설정 변경은 이 배포에 포함하지 않았다.

### 0단계 — 기준선 확보 (기능 작업 전 필수)

| ID | 작업 | 구현 | 검토 | 완료 기준 | 승인 | 상태 |
|---|---|---|---|---|---|---|
| 0-1 | 현재 작업본 커밋 | Codex | Claude | 디렉터리 단위로 명시해 스테이징, `work/`·`.env*`·`.dev.vars*` 제외 확인, 커밋 직전 민감정보 스캔 | — | 커밋 완료: `c8b8585`, 263개 파일. 비공개 경로 제외·공개 전 패턴 검사 확인. Claude 검토 대기 |
| 0-2 | 원격 공유 | Codex | Claude | 브랜치 push, draft PR, CI 전체 통과 | push | 기존 승인으로 push·[draft PR #1](https://github.com/yurowa90/researchtrace/pull/1) 생성 완료. `c8b8585` [CI 성공](https://github.com/yurowa90/researchtrace/actions/runs/36099412607), Claude 검토 대기 |
| 0-3 | worktree를 iCloud 밖으로 이동 | 사용자·Codex | — | `git worktree move`로 `~/Projects/` 아래로 이동, Codex를 새 경로에서 재개 | — | 완료 — `~/Projects/researchtrace-codex`로 이동(2026-09-25), 시험판 배포 설정 재생성 |
| 0-4 | `main` worktree 미커밋 파일 6개 정리 | 사용자 결정 | Claude | 폐기 또는 반영 결정 후 0-2 PR 병합 | 병합 | 완료 — 로컬 `backup/main-local-20260925`에 보존 후 main 동기화 |
| 0-5 | 포매터 도입 | Codex | Claude | Prettier 추가(TS·TSX·MJS 대상, `.md`·`.gs` 제외), 포맷만 바꾼 단독 커밋, `.git-blame-ignore-revs` 등록, 검사 전체 통과 | 의존성 추가 | 완료 — PR #3 일반 병합 `93b2b54`, 동작 동일성 검증 |
| 0-6 | 검토 결함 보완 | Codex | Claude | 아래 세 가지 | — | 완료(T-1). Node 버전 항목은 `.node-version`이 24.19.0으로 고정돼 있어 수정 불필요 |

0-6의 세 가지:
- `app/api/trace/student-files/route.ts`에 교사·학생·origin 불일치 거부 테스트 추가. 또는 기능 완성 전까지 이 경로를 비활성화한다.
- AGENTS.md에 `drizzle/meta`를 임의로 편집하지 않는다는 규칙 복원.
- PR 설명과 인계 문서의 Node 버전을 마지막 검사에 실제로 쓴 버전으로 정정.

2026-09-25 상태 확인: 0-1·0-2는 이 로드맵을 적용하기 전에 사용자 승인으로 완료한 기존 `codex/researchtrace-stabilization` / PR #1을 기준선으로 유지한다. 같은 작업을 새 브랜치에서 중복하지 않는다. 이후 신규 항목은 1장의 항목별 브랜치·PR 규칙을 따른다. 이번 로드맵·인계 상태 갱신은 로컬 변경이며, 기존 PR 설명에 미공개 상태를 명시하고 추가 push 승인 전에는 원격에 올리지 않는다. 이 승인 대기는 이미 수행한 최초 push를 다시 승인받는 것이 아니다.

0-2 PR은 기존 작업 전체를 묶은 기준선이라 줄 단위 검토는 현실적이지 않다. 검토 범위는 민감정보·비밀값과 CI 통과로 한정한다. 이후 PR부터 교차 검토를 온전히 적용한다.

0-3을 커밋 뒤로 둔 이유: Git 데이터는 이미 `~/Projects/researchtrace/.git`에 있어 커밋하면 유실 위험은 사라진다. 이동은 `work/`의 대량 파일과 비공개 자료가 iCloud로 올라가지 않게 하는 후속 조치다.

0-5를 기능 작업 전에 두는 이유: `app/school` 코드의 약 20%가 200자를 넘는 줄이고 가장 긴 줄은 4,625자(`record-map.tsx`)다. 이 상태에서는 한 글자만 바뀌어도 diff에 줄 전체가 바뀐 것으로 나와 교차 검토가 어렵다. 포맷 변경은 열린 모든 브랜치와 충돌하므로 열린 브랜치가 없을 때 한 번에 한다.

### 1단계 — PDF 전송 한계 실측 (설계 결정)

| ID | 작업 | 구현 | 검토 | 완료 기준 | 승인 | 상태 |
|---|---|---|---|---|---|---|
| 1-1 | Google 경로 PDF 전송 한계 측정 | Codex | Claude | 운영과 분리된 환경에서 가상 PDF 5·10·15·20MB 전송, 크기별 CPU 시간과 오류 기록. 분리 환경이 없으면 만들지 먼저 묻는다 | 시험 환경 | |
| 1-2 | 한도와 전송 구조 결정 | 사용자 | Codex가 선택지 정리·Claude 독립 검토 | 측정값을 근거로 코드 한도 조정, 또는 Worker를 거치지 않는 직접 업로드 등 구조 변경 선택 | 결정 | |

근거: `lib/trace/store.ts`의 `putBlob`은 Worker 안에서 파일 전체의 SHA-256 계산과 base64 변환을 한다. D1 후보에서 기록된 15MB 전송 CPU 초과가 Google 경로에서도 날 수 있다(아직 검증하지 않은 추정). 결과에 따라 2단계 설계가 바뀌므로 먼저 확인한다.

### 2단계 — 학생부 PDF 등록 동선 완성 ★

[개발 인계](DEVELOPMENT_HANDOFF.md) §4의 1번 항목. 1-2 결정을 반영한다. 완료 기준은 인계 문서를 따른다. 배포는 별도 승인.

### 3단계 — Drive 학생부 가져오기 ★

[개발 인계](DEVELOPMENT_HANDOFF.md) §4의 2번 항목. 2026-09-26 사용자 결정: 학생부 PDF 연결, 파일 이름으로 학생 묶음 등록(학생은 아이디+인증키 로그인, 3-A), 정확 일치 일괄 승인, PDF 내용 자동 추출(E단계). 원본은 같은 계정의 내 드라이브·소유자 전용, 글자가 선택되는 나이스 PDF다. 설계 근거는 2026-09-26 조사(에이전트 8개, 반박 검증 포함) 결과를 따른다.

| ID | 범위 | 승인 | 상태 |
|---|---|---|---|
| 3-P ★ | 큰 문서 저장 시 결과 폴더에 명단 사본이 쌓이는 기존 문제 수정(`traceEncode`의 `@blob` 파일 정리), 이미 쌓인 사본은 개수 점검 도구만 | Apps Script 설치 | 설계 완료, 학생 테스트 뒤로 연기(2026-09-27 결정, 가상 자료용 별도 Google 계정에서 먼저 검증) |
| 3-0 ★ | 파일 이름 해석(NFC)·명부 대조 분류·정확 일치 기준 순수 함수, `Attachment.source` | — | 병합(#8, 2026-09-27) |
| 3-A ★ | 학생 아이디 로그인(학년도+학번 + 8자리 인증키). 교사·관리자는 Google 유지. 설계와 항목별 범위는 [학생 아이디 로그인 설계](STUDENT_ID_LOGIN.md). 학생 등록(T-7) 전에 3-A1~3-A6 완료 | — | 설계 완료 |
| 3-A1 | 공용 순수 모듈: 아이디 정규화, 인증키 생성·정규화·직접 지정 검사, 학생 계정 ID, 묶음 등록 판정, 명부 불변식 | — | 병합(#9, 2026-09-27) |
| 3-A2 | 모델·권한·백업 불변식: 키 미발급 학생(`accountId` null)과 이메일 없는 학생 계정 수용 | Apps Script 설치·배포 | 병합(#10, 2026-09-27), 2026-10-05 코드 배포 완료·실학생 운영 검증 남음 |
| 3-A3 | 학생 묶음 등록(명부 한 번 쓰기)과 아이디 학생의 학적 수정 | 배포 | 병합(#11, 2026-09-27), 2026-10-05 코드 배포 완료·실학생 운영 검증 남음 |
| 3-A4 | 학급 단위 키 발급·재발급·직접 지정과 인쇄 쪽지 | 배포 | 병합(#13, 2026-09-27), 2026-10-05 코드 배포 완료·실학생 운영 검증 남음 |
| 3-A5 | 학생 로그인 서버 경로와 기기 단위 잠금 방지·잠금 해제(기본 꺼짐) | 배포·설정 | 병합(#12, 2026-09-27), 2026-10-05 코드 배포 완료·실학생 운영 검증 남음 |
| 3-A6 | 로그인 화면: 학생 아이디 카드와 교직원 Google 카드 | 배포 | 병합(#14, 2026-10-01), 2026-10-05 코드 배포 완료·학생 로그인 설정은 미변경 |
| 3-A7 | 옛 이메일·생년월일 학생 등록 경로 폐쇄, 테스트 픽스처 이전 | 배포 | |
| 3-A8 | 반편성 대응표로 일괄 진급·졸업. 2027-01 말까지 가상 자료로 예행 | 배포·실자료 | |
| 3-1 ★ | Apps Script `trace.studentFiles`(탐색·목록·복사, 원본 폴더를 바꾸지 않는 새 경계 검사)와 harness 테스트 | 설치·배포·실자료 별도 | **소스 구현·로컬 검증 완료.** [PR #18](https://github.com/yurowa90/researchtrace/pull/18), 기준 `13a30c7`, 마지막 선 테스트 `835a97f`·제품 수정 `2e2baa1`. 잘못된 HTTP 200 메타데이터·손상된 진행 숫자/단계까지 거부하며 취소 유지. 관련203·전체 서버1131·화면55·전체 빌드/산출물 검사 통과. 실제 Opus 5.5 추가 검토 1회 차단 결함 없음. **병합 완료 `748c416`**, PR 최종 필수 CI `37121400478`·병합 main CI `37121920433` SUCCESS([인계](DEVELOPMENT_HANDOFF.md)). 가상 자료만 사용, API·UI는 3-2/3-3 |
| 3-2 ★ | 관리자 API 연결, 가져오기·해제, 백업·복구 후 중복 방지, 권한 거부 테스트 | 배포·실자료 별도 | **main 병합·2026-10-05 코드 배포 완료 / 실자료 검증 중.** [PR #19](https://github.com/yurowa90/researchtrace/pull/19) `34ffd87`(2026-10-04). Opus API 재검토 PASS, 수정 관련 257개 통과, 최종 HEAD `d9b6c02` [전체 CI](https://github.com/yurowa90/researchtrace/actions/runs/37173980489) SUCCESS. 병합 전 검사는 가상 자료 기준이며, 이후 설치·배포와 실제 Google 검증 상태는 [운영 기록](CLASS_VALIDATION.md)을 따른다 |
| 3-3 | 관리자 화면(`app/school/student-drive-import.tsx`)과 배포 묶음 | 설치·배포·실자료 별도 | **main 병합·2026-10-05 코드 배포 완료 / 실자료 검증 중.** [PR #20](https://github.com/yurowa90/researchtrace/pull/20) `ad05ae0`(2026-10-04), 최종 HEAD `21bc0ac` [CI](https://github.com/yurowa90/researchtrace/actions/runs/37174536290) SUCCESS. Opus UI·통합 재검토 PASS, 당시 전체 로컬 서버1245·화면67 통과. 복구 동선은 3-3a에서 보완·함께 배포 |
| 3-3a | 탐색 충돌·연결 대상·해제 실패 후 복구와 배포 후보 문서 | 설치·배포·실자료 별도 | **main 병합 완료 / 운영 반영 완료.** [PR #21](https://github.com/yurowa90/researchtrace/pull/21) · 제품 커밋 `b9737c7`. 선 회귀4건 RED `d5928cb`; Opus 최초·수정 재검토 PASS. 전체 로컬 서버1245·화면70, 최종 보완 화면15·정적 검사·Google 빌드·dry-run 통과. 최종 HEAD `aecbc76` 전체 CI `37249716152` SUCCESS 후 `94b3aa2`로 병합. [배포 후보 준비](IMPORT_RELEASE_PREPARATION.md) |
| 3-4 | 실제 폴더 미리보기 — 읽기만, 사용자 입회, 상태별 건수만 전달 | 실자료 접근 | 승인된 한 학급의 같은 탐색 재개 후 PDF 25건·중복 0건·complete 확인. 완료([기록](CLASS_VALIDATION.md)) |
| 3-4R | 미리보기의 명부에 없는 학생을 묶음 등록(3-A) | 실자료 | 신규 24명 등록 완료. 재조회 정확 일치 24건·기존 명부 이름 불일치 1건. 사용자가 테스트 계정임을 확인했다. PR #25 교체 경로의 공식 수정 재검토 PASS·통합 검사 뒤 2026-10-07 지정한 1건을 교체했다. 마지막 PDF 연결까지 완료해 25/25건을 확인했다 |
| 3-4T ★ | 기존 이메일 테스트 명부를 새 학생 신원으로 교체 | 설치·배포·실자료 | [PR #25](https://github.com/yurowa90/researchtrace/pull/25): 교체 제품 `fdca029`는 공식 Opus 수정 재검토 2회 PASS이며, 기존 재조회 실패의 CSV 초안 유실 LOW 1건은 후속으로 남겼다. 독립 CSV 선 회귀 `dd08e7c` 5/5 RED 뒤 신규 5/5·인접 36/36 화면 검사를 통과했다. 제품 `fdca029`의 전체 릴리스는 exit 0(서버 1472/1472·화면 103/103·정적 검사·3종 빌드·학교 산출물 검사)이다. PR #25 병합 후 2026-10-07 설치·배포·지정 1건 교체를 완료했다. 다른 24명의 명부·파일 연결 불변을 확인했다. PDF 연결 25/25건과 2026-10-09 변경 후 백업 complete·81/81을 확인했다. 별도 복구 complete·새 인증 파일 authRehearsed=true·maintenance=false를 확인했다. [교체 계약과 운영 순서](LEGACY_STUDENT_REPLACEMENT.md) |
| 3-5 | 한 학급 표본 가져오기 → 교사 화면 확인 → 확대 | 실자료 복사 | 실제 PDF 24건 연결 후 목록 재조회 확인. 이름 불일치였던 지정 테스트 명부 1건은 2026-10-07 교체 완료했고 마지막 PDF 연결까지 25/25건을 재조회했다. 원문 열람·추출 검수는 미실행이다. 관리자 PDF 등록 표시 확인. 2026-10-09 변경 후 백업 complete·81/81, 별도 복구 complete·새 인증 파일 authRehearsed=true·maintenance=false. 원문 다운로드·실제 역할별 열람 미확인. 다른 반 확대 제외 |

원본 위치는 비공개 설정(`studentSourceFolderId`)에 고정하고 화면에서 받지 않는다. 보관본 파일명은 실명 대신 학년도 이름을 쓰고 원본 파일명은 관리자 전용 출처 기록에 둔다. 학생당 후보가 둘 이상이면 검토 대상으로 둔다. 학급 그룹은 학번으로 만들고 담당 교사 배정은 관리자가 한다.

### E단계 — 학생부 PDF 내용 자동 추출 ★

2026-09-26 사용자 결정. 성적·출결·창체·세특을 추출해 관리자 확인 뒤 기존 시트 등록 구조로 반영한다. 설계는 2026-09-26 조사(에이전트 7개, 공개 기재요령·훈령 별지 대조, 반박 검증 포함)를 따르며 3단계 뒤에 E-0부터 번호를 붙인다. 기존 4단계(교사 시험판 피드백)와 구분하려고 E(Extraction)로 부른다.

**2026-10-06 추출 병합 완료:** 공식 Opus 파서 `6dc3d34` APPROVED·저장 PASS·UI `4442f4f` PASS, P3 후속 2건을 유지한다. 제품 `4442f4f`의 전체 릴리스 검사(서버 1435/1435·화면 90/90·정적 검사·3종 빌드·학교 산출물 검사)는 exit 0이었다. 최종 HEAD `4ab7296` CI `37455527668` SUCCESS 후 PR #23을 `f089ec2`로 main에 병합했다. 당시 E-0~E-7은 병합·가상 검증 상태이며 E-8 실자료 검수·E-9 운영 배포는 미실행이었다. 현재 상태는 아래 표와 2026-10-07 운영 기록을 따른다. [검토·수정 기록](OPUS_EXTRACTION_REVIEW.md)을 따른다.

| ID | 개발 산출물 | 완료 증거 | 현재 상태 |
|---|---|---|---|
| E-0 | 기존 정책 정리·v1 호환 확장·단계별 완료 기준 | 문서 교차 검토·미결 계약 명시 | 문서·독립 선 테스트·구현·공식 검토 완료, PR #23 병합 |
| E-1 ★ | 두 교육과정 가상 PDF·정답·교란 fixture | 금지 정보 카나리·결정성·한글 렌더링 | PR #23 병합. 수동 코퍼스·golden·합성 PDF, 한글 임베드·시각 확인 완료. 실자료 아님 |
| E-2 ★ | 브라우저 글자 획득·좌표 기반 순수 파서 | 정상·변형 정답과 미지 서식/글자 깨짐 거부 | PR #23 병합. 가상 파서·글자 획득·쪽 전환 렌더 경합 회귀와 전체 검사 통과 |
| E-3 ★ | 검산·경고·출처·서버 반영 보호 | 권한·첨부/학생/판본 변경·빈 자료 교체 거부·멱등 | PR #23 병합. 가상 검산·출처/권한/판본 보호와 전체 검사 통과 |
| E-4 ★ | v1 호환 자료 확장·성적/출결/활동 화면 | CSV·과거 근거·지도·백업 호환과 그래프/표 일치 | PR #23 병합. v1/v2 가상 자료·그래프/표·근거·지도·백업 호환 검사 통과. 실자료 검수 별도 |
| E-5 ★ | 원문 없는 구조 진단 | 정해진 코드·구조 숫자만 출력, 식별자·원문 없음 | PR #23 병합. 가상 구조 진단·식별자/원문 비포함 검사 통과. 실제 파일 진단은 E-8 |
| E-6 ★ | 관리자 원문 대조·수정·차이 검토·반영 | 가상 PDF부터 교사 화면까지, 확인 전 비노출 | PR #23 병합. 가상 관리자 검수·반영·취소/확인·원문 렌더 회귀와 전체 검사 통과 |
| E-7 ★ | 이전 판본 복원·철회 표시 | 새 판본 생성, 기존 근거 이력 유지·재검토 안내 | PR #23 병합. 가상 판본 복원·철회·근거 이력·재검토 안내와 전체 검사 통과 |
| E-8 | 실제 자료 사용자 진단·표본 검수 | 기존 전송·한 학급 검증 후 학년별 10명 원문 대조 | 미실행 |
| E-9 | 교사 배포 준비·원격 확인 | 필수 검토·CI·실제 역할별 확인·배포 승인 범위 확인 | 2026-10-07 코드 운영 배포 완료. E-8 검수·교사 제공·실계정 권한 검증은 미완료 |
| E-10 조건부 | 스캔본 보조 | 필요 시 별도 결정, 현재는 수기 입력 대안 | 기본 범위 제외 |

현재 추출 지원은 1MB 미만 글자층 PDF의 등록된 2015·2022 교육과정 서식으로 제한한다. 스캔 OCR은 하지 않으며 오류 행을 제외한 부분 반영 확장은 보류한다. 위 대상 검사 통과를 모든 실제 출력 서식의 지원 완료로 해석하지 않는다.

### 4단계 — 교사 시험판 피드백

[개발 인계](DEVELOPMENT_HANDOFF.md) §4의 3번 항목. 참여 교사 명단을 사용자가 확정한 뒤 진행한다.

### 5단계 — 안정성과 운영 전환 판단

[개발 인계](DEVELOPMENT_HANDOFF.md) §4의 4번 항목.

### P8 추가 관측 · 2026-10-22

- `3446102`는 전체 입력 검증 뒤 후보가 없을 때만 dense/history/closure를 생략한다. 선 테스트 24개 중 4개 LIMIT RED를 확인한 뒤 구현했으며, 총괄 관련114/114·전체서버3,325/3,325 PASS(skip0), Astra 최초 정적검토 PASS다. 초기 n128 공간의 tuple 읽기 전 예약 및 검증 뒤 dense 사전 예약을 각각 검사하도록 기존 순서 테스트를 정정했다. 전체25건 정상 재읽기는 해시25/25·외부/쓰기/page error0에서 여전히 LIMIT25·반환필드0이다.
- `dc378d2`의 공개 readonly 방문 계측은 정상 full-form의 composition 비용5,570,048 중 native-transform 공유 청구5,204,444, numeric planner361,958, pair helper378, 직접 호출3,268을 확인했다. 다음 병목은 native 변환 재생이다. 검증 생략 대신 absolute root 앞의 중복 합성 reset 명령 제거 가능성을 독립 설계·선 테스트로 검토하며, 상대/null root 및 모든 원본 명령·수명 검증은 유지한다.
- 2026-10-23 `623a388` 동결 코드의 전체25건 정상 무변형 `browserRecordSession` 재검사: 전체 추출 소스 해시 전후 유지, 원문 해시25/25 일치, 외부 요청0·쓰기0·page error0·로컬 mock GET25. 25/25가 `PDF_RASTER_LIMIT`로 거부되어 성적·출결·활동 반환0이다. 원문 필드 대조·실계정 권한·운영 Google 왕복 성공으로 기록하지 않는다. 이전24건 TEXT/1건 LIMIT 진단은 이 최신 상태로 대체하며 원문은 총괄 비공개 로컬에만 유지한다.
- 2026-10-23 `3bdaed8`: 객체별 keycount metadata를 제거하고 private snapshot의 scalar 계수 뒤 키 배열을 사전 예약한다. Astra 수정 재검토 PASS. 총괄 서버 3,300/3,300 PASS(skip0), native 8사례 중 7 PASS다(font3·key 예약2·resize2). 정상 full-form은 여전히 실패하며 실제 witness visits 2,571,475 + compositionVisits 5,568,768 = 8,140,243이다. read/peak는 계획값과 일치했다. 이 검사는 최종 HEAD CI·25건 대조가 아니다.
- `a73d570`의 선행 nontext 이력 생략은 독립 가상 순서 동등성 및 선 테스트 14/18 PASS·고정 예산4 RED 후 구현했다. 총괄 관련73/73과 Astra 최초 정적검토 PASS다. 실제 원문 대표1건의 정상 읽기는 소스 해시 유지·PDF 해시 일치·외부0·쓰기0에서 LIMIT이며, 후속 고정 위치 진단은 pixel projection 134행의 881,799 visits 소진으로 이동했다. 반환 필드0·대조 미완료다.
- 후보가 없을 때 bridge에서 planner 전체를 생략하는 안은 폐기했다. 독립 감사에서 planner에만 있는 `clipped ⊆ support`와 signature 길이 제한 등이 누락됨을 확인했다. 후속 설계는 모든 입력 검증을 보존하고 불필요한 history·closure 계산만 분리하는 범위다. 한도 인상·검증 생략을 대안으로 삼지 않는다.
- `dfdc307` 이후 총괄 native 6사례 중 5 PASS다. source-font 제거·query 중 제거·같은 source 방문 예산 부족은 3/3 PASS, 첫·마지막 witness scalar 직전 resize는 2/2 PASS다. 정상 witness는 groups getter 1회를 확인했지만 전체 검증 거부가 남았다. 독립 최초 검토에서 신규 keycount metadata의 문서64MiB 청구가 생성 뒤 query로 늦어지는 P2가 발견되어 구현 완료·검토 PASS를 보류한다.
- 같은 동결 코드의 기존 로컬 원문 대표1건은 전체 추출 소스 해시 유지, PDF 해시1건 일치, 외부 요청0·쓰기0·page error0에서 정상 읽기 `PDF_RASTER_LIMIT` 거부다. 별도 읽기 전용 위치 진단은 이전 subset 방문 지점에서 벗어나 `text-composition-plan.ts`의 support history 순회(379행)에 도달한 뒤 잔여 881,799 visits를 소진함을 확인했다. 성적·출결·활동 반환0이며 원문 필드 대조 완료로 보지 않는다.
- `7022424`의 고정 500k 부분집합 선 테스트는 16/18 PASS, 중복 prefix 양성 2개가 실제 LIMIT RED였다. `9c49096`에서 clipped 단일 순회로 세 포함관계를 검증하도록 합쳤다. 독립 검토가 발견한 종료 cursor의 inherited getter 읽기는 `24bae52`의 추가 2개 RED 뒤 `ce95d7c`에서 수정했다. 총괄의 관련 순수 검사 55/55 PASS이며 Astra의 최초 수정 재검토도 이 변경 범위에서 PASS다. 실제 25건 정상 경로 성공을 뜻하지 않는다.
- `5256b8e`의 공개 native witness 컨테이너 선 테스트는 2/3 PASS다. 첫·마지막 group 조회 직전 resize는 거부·부분 proof 미게시·정리에 성공했고, 정상 사례는 frozen groups getter 7회 대 요구 1회에서 RED다. scalar getter 수명 검사는 유지한 채 컨테이너만 재사용하는 보완을 진행한다.
- `f977b21`: 정상 native 렌더·등록 전제를 확인한 글꼴 수명 3개 브라우저 선 테스트가 모두 RED다. 정확한 FontFace 제거, 조회 중 descriptor trap 제거, 기존 sourceChecks 잔여 2,000에서 실제 글꼴 검증 비용 청구가 필요하다. 정상 조회는 22 visits이며 선택 글꼴은 74,664 bytes다. 구현 완료로 보지 않는다.
- 공개 full-form normal의 거부를 bridge 원본 1294줄 witness 통계 검사로 특정했다. readBytes 9,451,620과 peakBytes 15,925,550은 각각 계획 한도와 일치한다. witness visits 2,579,215와 기존 compositionVisits 5,613,168의 합 8,192,383이 고정 공유 8M을 초과한다. 임시 읽기 버퍼 여유 보완만으로 정상 경로가 통과하지 않는다.
- 총괄의 샌드박스 밖 로컬 브라우저 실행은 글꼴 0/3, full-form normal 0/1이다. 두 테스트 파일의 ESLint·Prettier·diff 검사는 통과했다. 제품 한도나 판정 조건을 완화하지 않았고, 새 진단은 원래 오류를 그대로 던진다.
- 다음은 글꼴 guard 비용 사전 청구 설계와 실제 witness 중복 작업 감소의 독립 검토다. 25건 정상 추출·필드 대조, 공식 Opus, 정확한 최종 HEAD CI는 미완료이며 병합·배포하지 않는다.

### 별도 트랙 — 문서 정리 (0-2 이후, 기능 작업과 병렬 가능)

| ID | 작업 | 구현 | 검토 | 상태 |
|---|---|---|---|---|
| D-1 | 9월 19일 이전 계획 문서(`PHASE_1~7`, `GRILL_REVIEW`, `role-audit-*`)를 `docs/archive/`로 옮기고 README 링크 정리 | Codex | Claude 독립 검토 | |
| D-2 | `IMPLEMENTATION_ACCEPTANCE.md`를 고정된 완료 기준과 날짜별 검증 기록으로 분리 | Codex | Claude 독립 검토 | |

`docs/`만 바꾸므로 기능 브랜치와 겹치지 않는다. 기능 브랜치가 같은 문서를 고치게 되면 먼저 병합된 쪽에 맞춘다.


## P8 공유 예산 개정 후 정상 경로 재확인 (2026-10-23 · dd51ecc)

- 독립 선 테스트3건의 실제 Chromium RED를 a023568에 먼저 기록한 뒤, dd51ecc에서 composition 통합 장부만16M로 개정했다. native·planner·witness 단일8M 및 다른 메모리/read/판정 한도는 유지했다. 최초 독립 정적 검토는 차단 결함 없음이며 공식 Opus 최종 검토는 아니다.
- 총괄 Chromium 검증: 정확16M/추가1 거부와 planner 공유 잔여100 적용은2PASS다. 공개 정상 full-form은 양 pass 원본 frame 동일·composition8,152,570까지 진행했으나 sparse.finish의 borrowed frame 예약에서 LIMIT다. 요청3,150,000·기존2,281,172·local pool5,240,040으로191,132 부족함을 읽기 전용 관측으로 확인했다. 기존128MiB/512MiB 한도 안의 예약 수명 보완을 검토하며 해당 검사를 삭제하지 않는다.
- 추가 개별/미래 예약 native3건은2PASS/1FAIL이다. 실패는 목표 witness precharge 도달 전제부터 재검토 중이며 전체 경계 검증 완료가 아니다.
- dd51ecc 정상 browserRecordSession 대표1건을 총괄 비공개 로컬로 재실행했다. source/input digest 불변·외부 요청0·쓰기0·page error0이며 기존 LIMIT 대신 PDF_TEXT로 거부됐다. 추출0건·필드 대조 미실시다. 이는25건 성공이나 전체 재검사를 뜻하지 않는다.
- 원격 마지막623a388 CI39802192384는 steps0 FAILURE·브라우저 SKIPPED 상태를 재확인했다. 최종 HEAD CI·공식 Opus·25건 필드 대조 전 병합하지 않으며 배포·운영 자료 변경도 하지 않는다.


### P8 추가 경계·오류 위치 확인 (2026-10-23)

- 6f09330의 실제 Chromium 추가3/3PASS: witness 공유 잔여250k·미래 예약, 미래 예약 후0 생성 전 거부, native tracker/replay/witness 개별8M+1 거부. 최초 witness-small 실패는 방문 루프보다 앞선 최소작업 preflight 거부를 잘못 예상한 테스트 전제였으며, 같은 예산에서 원래 preflight 진입/미통과·후속 방문0을 직접 관측하도록 정정한 뒤 통과했다.
- e8539e2에 sparse finish 추가 예약 설계를 동결했다. 기존 전역 한도 안에서 정확 부족분만 예약하고 비교 후 한 번 반환하는 계약이며 구현 전 독립 선테스트를 작성 중이다. 기존 standalone fixed limit과 전체 frame 비교는 유지한다.
- 대표 실제1건의 읽기 전용 내부 위치 관측은 PDF_TEXT가 glyph-ink-observer 내부 거부→two-pass→observed-read의 공통 오류 변환임을 확인했다. 최초 latch는 native geometry 소유권 경로에서 관측되었으나 구체적인 실패 조건은 아직 미확정이다. 학생 원문이나 추출 필드는 기록·전송하지 않았고 source/input 불변·외부/쓰기0을 확인했다. 진단 실행은 정상 추출 성공이나25건 필드 대조를 대체하지 않는다.


### P8 finish 선회귀 RED와 최초 peak 부족 (2026-10-23 · b5c5057)

총괄이 신규 sparse finish 선회귀를 직접 실행해15건4PASS/11FAIL을 확인하고 먼저 커밋했다. 정확 부족분·반환·재진입·callback 고정·standalone/push 한도 보존의 회귀이며 현재 구현 중이다. 작성자의16사례 보고 대신 실제 node 결과15건을 기준으로 한다. 실제 대표1건의 읽기 전용 오류 위치 관측에서는 native geometry hook의 bridge peak 예약에서 최초 LIMIT가 발생했다. 요청2,003,960·resident266,506,195·기존 imagesEnabled maxPeak268,435,456으로74,699 부족했고, 이후 glyph latch를 거쳐 PDF_TEXT로 보였다. 원문 내용/필드는 기록하지 않았다. 기본128MiB와 기존 image 추가128MiB 계약은 유지하며 더 큰 한도로 바꾸지 않는다. 아직 정상 추출·필드 대조는 미완료다.


### P8 finish 후보 직접 검증과25건 재검사 (2026-10-23)

- finish 예약 보완 후보(아직 미커밋 제품 diff)를 총괄 검증했다. sparse 단위46/46·전체 서버3,340/3,340·공유 native3/3PASS이며, 공개 정상 full-form이 양 pass frame 동등·640 assessments·기여12·retained0으로 처음 통과했다. 이 검사는 이후 callback 수정의 최종 결과가 아니다.
- 독립 검토 P2는 snapshot 함수의 mutable own `.call` 조회다. 총괄이 retain/release own call poison2건의 genuine RED를 49b1091에 먼저 커밋했다. 고정 함수 직접 호출 보완 후 재검증하며 미해결 PASS로 취급하지 않는다.
- 동일 후보를 동결한 총괄 비공개 로컬 정상 browserRecordSession 25건 재검사를 완료했다. source/input digest25/25 불변·외부0·쓰기0·page error0·로컬 mock API GET25, 정상 추출0/25, 거부24 PDF_TEXT·1 PDF_RASTER_LIMIT다. 성적/출결/활동 반환0이므로 원문 필드 대조는 미실시다. 공개 정상1건 통과로 실제25건 성공을 대신하지 않는다.
- 실제 대표1건의 최초 peak 실패는 bridge read의 임시 버퍼 reserve(당시source489)이며, pass1 고정·임시 작업 공간을 sparsePool 선택 전에 충분히 남기는 계약을 조사한다. 최종 Opus·최종HEAD CI·25건 대조 전 병합·배포하지 않는다.


### P8 finish 예약 native 경계와 pass1 원인 확정 (2026-10-23 · fe71837)

- 총괄 Chromium에서 신규 finish 경계3/3PASS를 확인했다. 실제 공유 장부에 명시 pressure fault를 예약해 정확 부족분191,132 허용/1 byte 부족 거부를 검사하고, 원래 최종 frame 비교의 실제 byte 불일치 시 예약을1회 반환·결과 미발행·retained0을 확인했다. fault 경계 검증이며 원문 처리 비용 측정은 아니다.
- font lifetime·키 예약·witness container 기존 native8/8PASS다. 직접 실행 환경은 샌드박스 밖 로컬이며 순차 node --test로 Chromium을 실행했다.
- 실제 대표1건 최초 실패의 원래 read 호출은 pass1 preamble afterGeometry의 full-page initial read(당시source1200)로 확정했다. pageBytes=request2,003,960, pass1 시작resident226,820,515, 실패resident266,506,195/max268,435,456이다. source/input 불변·외부/쓰기0의 읽기 전용 관측이며 필드 원문은 저장·전송하지 않았다.
- 2142f3b 설계에 따라 pass1 fixedstart/sideband/초기 fullpage scratch를 sparsePool 선택 전에 고려하는 명시 pressure 회귀를 작성한다. 자연 heavy fixture로같은실패를재현한것은아니다. 실제25건0accepted 상태는 여전하며 최종검토·CI·대조 전 병합/배포하지 않는다.


### P8 최신 정적 검사와25건 내부 위치 진단 (2026-10-23)

finish 후보 fe71837 제품 코드에 대해 총괄이 전체 서버3,342/3,342·typecheck PASS를 확인했다. 전체 lint는 기존 테스트의 미사용 activePage 때문에1 warning이었으며,84fcd03에서 변수와 대입만 제거한 뒤 재실행 PASS다. 독립 수정 검토는 mutable call 문제 해소·지정 범위 추가 finding 없음으로 PASS이며 공식 Opus와 구분한다.

총괄 비공개 로컬25건 내부 위치 진단은 source/input digest25/25 불변·외부/쓰기/page error0, 정상 추출0,24 PDF_TEXT/1 PDF_RASTER_LIMIT다.18문서에서 bridge peak 부족을 직접 관측했다. 나머지를 peak 외 문제로 단정하지 않는다.19문서에 pass1 preamble read 위치가 포함되지만 모든 거부 원인이 같다고 증명한 것은 아니다. 실제 필드 대조는 미실시다. 다음은 기존 상한 안에서 pass1 headroom을 고려하는 공개 pressure 선회귀다. 수정·원문 대조·공식 최종 검토·최종 HEAD CI 전 병합/배포하지 않는다.


### P8 공개 이미지 지원 정상 사례의 계획 RED (2026-10-23 · d27d309)

학교 Google 빌드·산출물 검사는 총괄 로컬 PASS다. 새 pass1 선테스트의 최초2실패는 test pressure 가정 오류로 genuine RED가 아니었다. 원래 공개 fullform에 이미지 지원을 켠 상태의 실제 available50,334,512가 가정한 pressure 목표보다 작았기 때문이다. 압박0의 자연 control과 원래 장부에1 byte만 추가하는 control로 정리한 뒤, 총괄 Chromium2건에서 정확 GENUINE_PLAN_RED를 확인하고 d27d309에 먼저 커밋했다.

이 공개 사례의 원래 실패는 pass1 초기 fullpage read보다 앞선 fixed reserve다. F38,200,176, old sparsePool22,017,256, F/T/H를 남긴 최대8,761,860이며 pass0 native frame 동등·정리 성공 전제를 확인했다. 실제 대표 원문의 preamble read 실패와 같은 호출 단계라고 주장하지 않는다. 두 경우 모두 이후 필수 작업 공간을 pool 선택 전에 고려하는 계약이 필요하다. bridge 한 파일에서 F 재사용·T/H headroom 선택을 구현 중이며 한도 상향·native 비교 생략·실자료 이전은 하지 않는다.


### P8 pass1 최소 admission 구현 후 남은 native 공간 (2026-10-23)

F를 기존 source 순회1회로 계산해 양 pass 실제 reserve에 재사용하고, F/T/H를 남기는 최소 pool 선택을 구현했다. 타입·대상 lint/format 및 독립 정적 검토는 PASS지만 native2건은 아직 실패다. pool8,761,860/8,761,859 선택 조건은 통과했고 pass1 fixed 예약도 진입했으나 preamble 전 glyph 검증에서 거부된다. glyph-ink-observer의 native lifetime이 observer canvas의 pageBytes를 별도 retain하므로, 초기 read 한 장만 남긴 H로는 이 동시 공간까지 보장하지 못한다. 추가 native header 비용은 임의 상수로 채우지 않고 실제 청구 위치를 조사한다. 코드 보완은 진행 중이며 정상 성공으로 취급하지 않는다.

원격448f91e CI39811530297은 GitHub 결제/사용 한도로 steps0 FAILURE·브라우저 SKIPPED임을 annotation으로 재확인했다. 결제 설정은 변경하지 않았다. 공식 Opus·최종 HEAD CI·25건 대조 전 병합/배포하지 않는다.


### P8 native prelude 계획 통과와 다음 read 한도 (2026-10-23 · e057f1b)

구간 peak 기반 보완 후 총괄 Chromium 공개 이미지 지원2/2PASS다. sparsePool5,608,080/5,608,079에서 원래 pass1 preamble read가 완료되고 양 pass native동등·640assessments·기여12·cleanup0을 확인했다. 독립 정적 수정 검토도 지정범위추가finding없음 PASS이며 공식 Opus와 구분한다.

동일 코드의 실제 대표1건 정상 경로는 여전히 PDF_TEXT로 거부됐다. 읽기 전용 위치 진단에서 기존 peak 단계는 지나 tile 읽기의512MiB 장부에1024청구 시 reads536,870,020으로 한도가 부족함을 확인했다. source/input 불변·외부/쓰기0이며 원문 필드는 출력하지 않았다. bridge는 이미지 읽기128MiB를 미리 청구하고 실제 이미지 모듈은 별도 실제 read를 계수한다. 기존128/512MiB 상한을 유지하며 실제 이미지 읽기를 같은 장부에 사전 청구하는 계약을 조사한다. 실제25건 대조·최종Opus·최종HEAD CI는 미완료이고 병합/배포하지 않는다.


### P8 이미지 읽기 공유 청구 설계와 실제 비용 관측 (2026-10-23 ·91fad41)

이미지 actual read를 기존 공유512MiB 장부에 사전 청구하고 bridge local128MiB 및 peak 한도를 유지하는 설계를91fad41에 동결했다. 마지막 stats 보정·이중 집계를 제거하되 원본/scaled/actual 비교와 source 수명 검사를 유지한다. 독립 선테스트 작성 중이며 제품 구현 전이다.

총괄 대표1건의 읽기 전용 계수에서 거부 시점까지 이미지 모듈의 수락된 read 청구 합계1,235,616 bytes를 확인했다. 기존 bridge는128MiB를 선청구한다. 이후 읽기까지 동일 사용량이라고 추정하거나 미래 비용을 무료로 처리하지 않는다. source/input 불변·외부/쓰기0이며 원문·이미지 데이터는 기록하지 않았다. PR40 설명도 현재 검증 범위/남은 조건에 맞춰 갱신했고 draft 유지다. 실제25건 대조·공식Opus·최종HEAD CI 전 병합/배포하지 않는다.


### P8 실제 이미지 읽기 공유 청구 통과 (2026-10-23 ·3c7cb10)

총괄이 신규 native6건 genuine RED를 f234a68에 먼저 커밋한 뒤 shared image read를 구현했다. callback own descriptor/AbortSignal 회귀2건을 추가한 Chromium8/8PASS이며, 기존 image-source/two-pass27/27도 총괄 직접 PASS다. standalone 기본·bridge local·global cap과 원본/scaled/actual 비교를 유지한다. 지정 두파일 독립 정적 검토는 추가 차단 없음 PASS이며 공식 Opus는 아니다. 선예약128MiB/최종통계후보정을 제거하고 실제 image read마다 native 작업 전에 같은 장부에 청구한다.

대표1건 정상 재검사는 여전히 PDF_TEXT로 거부됐다. 내부 원래 예외 관측에서는 읽기 한도를 지난 뒤 composition15,999,654에479를 추가하려다16M 한도를 넘었다. 실제 source/input 불변·외부/쓰기0이며 필드 원문 대조는 미실시다. phase 관측상 모든 paint 수집 뒤 비용이 증가하므로 본문 append만이 아니라 finish/replay 반복을 조사한다. 한도를 더 올리는 것으로 해결하지 않으며 caller witnessPixels를 fullsupport 증거로 취급하지 않는다. 알고리즘 비용 검토를 요청했고 실제25건 대조·공식Opus·최종HEAD CI 전 병합/배포하지 않는다.

### P8 witness 반복 재생의 다음 설계 범위 (2026-10-23)

- `60f7e44` 전체 서버3,342/3,342·타입·lint를 총괄이 재실행해 통과했다. 최신 이미지 읽기 공유 청구 변경을 포함한 검사이며 최종 브라우저/빌드/CI 증거는 아니다.
- 독립 분석에서 기존 first-pass support를 second-pass paint에 이전하는 capability가 없음을 확인했다. caller ROI 분리·최종 frame 동등만으로 batch omission을 허용하지 않는다. 현재 정상 대표 입력은 witness finish 공유16M 한도에서 거부되며 실제25건 정상 필드 대조는 미완료다.
- 다음은 불변 native recipe path 구성과 필수 native 경계 비용을 구분하는 좁은 설계 조사다. [재생 감소 설계](P8_WITNESS_REPLAY_REDUCTION_DESIGN.md)를 따른다. 최종 Opus·최종 HEAD CI 전 병합하지 않고 배포하지 않는다.

- 후속 실제 비용 계측에서 반복 recipe path 구성 제거 상한은 관측 recipe 비용의 약0.76%여서 작은 캐시 구현을 보류했다. omission11/81 시작 뒤 한도가 소진됐다. 매 group full-frame prefix checkpoint도 opacity 방문만 local8M을 초과하므로 채택하지 않는다. 현재 후보는 둘째 pass 자체의 native alpha partition으로 같은 pass support를 인증한 뒤 독립 group 검증을 묶는 방식이며, 추가 비용·안전성 설계 중이다.
- `fad1955` 대상7파일의 총괄 샌드박스 밖 로컬 Chromium 회귀46/46 PASS, skip0. 전체 E2E/실제25건/최종 Opus/최종 CI와 구분한다.

### P8 같은 pass alpha 관측 비용 연결 (2026-10-23)

- 선테스트943c2f1/6a3d826/24b97bd/87b0096에서 native oracle·분할 전제2PASS와 기능누락11RED를 확인했다. optional 방문 accounting을 구현하고, 독립 후속1의 마지막 callback descriptor 변조·입력 배열 재결합 두P2를 추가 native RED로 확인한 뒤4369119에서 수정했다.
- 총괄 로컬 Chromium 관련52/52 PASS·skip0, 독립 후속2 범위 PASS다. 기존mixed contract의 fractional CTM tuple 재설정 문제는 제품 검사를 완화하지 않고 원래40paint/native recipe·직접 원명령 alpha oracle로 테스트를 이관했다. 생성 cleanup 보완 후17/17도 통과했다. 전체 서버3,342/3,342·타입·lint를 총괄이 재실행했다. [비용 계약과 검증](P8_SUPPORT_VISIT_ACCOUNTING_DESIGN.md)을 따른다.
- 이 작업은 다음 batch 검증의 준비 단계다. 아직 witness 배치에 연결하지 않았고 실제25건 정상 필드 대조는 미완료다. batch에는 같은pass full nonzero support뿐 아니라 witnessPixels가 자기 support 안에 있다는 검증도 필요하다. 공식Opus·최종HEAD CI전 병합하지 않으며 배포하지 않는다. 최신원격415721f CI39817744640은 계정 결제/사용한도로 steps0 FAILURE·browser SKIPPED로, green이 아니다.

### P8 same-pass 배치 standalone와 공유 청구 연결 (2026-10-23)

- standalone 배치 후보의 native96/96 회귀 후 독립 검토에서 입력 group 순서를 정렬하는 P2를 발견했다. native RED a845a47 → 정렬 제거 →22/22 PASS 및 correction1 독립 PASS를 확인한 제품은9191561이다. bridge 활성화는 아직 아니다. [배치 계약](P8_SAME_PASS_WITNESS_BATCH_DESIGN.md).
- 총괄만 동결 원문1건의 첫 pass 지원 집합을 진단했다.81그룹은 next-fit9묶음·first-fit2묶음 후보이며 두 번째 pass의 인증을 대신하지 않는다. 정상 경로는 여전히 PDF_TEXT 거부다. 외부 요청0·쓰기0·소스/원문불변. 실제25건 정상 추출·원문 대조는 미완료다.
- 다음 scope3a는 witness B/F/control/ROI·내부 alpha의 실제 read/visit 공유 선청구다. 최초9개와 추가10개 회귀가9191561 고정 baseline에서19개 모두 실패함을 확인했다. 테스트·설계는4d23d74/f9dd434로 보관했고 구현은 진행 중이다. [공유 청구 계약](P8_WITNESS_SHARED_ACCOUNTING_DESIGN.md).
- 이후 bridge 추가 peak lease와 bounded first-fit을 독립 선테스트로 연결하고 실제1건→25건 정상 경로를 재확인한다. 한도 인상·실패 fallback·첫 pass 인증 재사용은 하지 않는다.
- 원격7d92846 CI39821261692는 계정 결제/사용 한도 때문에 작업 steps0으로 시작 실패했다. 유료 설정은 변경하지 않았다. 공식 Opus 최종 검토·최종 HEAD CI 성공 전 병합하지 않으며 배포·운영 자료 변경도 하지 않는다.

### P8 공유 장부 완료와 finish 추가 peak 선테스트 (2026-10-23)

- scope3a witness/alpha 실제 read·visit 연결9cc5db0: 독립 정적 검토PASS, 총괄 native41/41·확대168/168 및 타입PASS. 학교빌드·산출물 검사도 별도로PASS했다.
- scope3b bridge 연결6b1ef2a: 독립 정적 검토PASS, 총괄 서버3342/3342 및 공개PDF7/7 PASS. 원본공유장부 exact/1부족·중복청구 없음까지 검사했다.
- 확대회귀14PASS 외 stage3개는 오래된계측anchor문제를 제품sourcebaseline과대조한뒤 이관3b8d535했다. 판정·cap·native oracle유지, 총괄3/3 PASS·실행중소스hash불변.
- scope3c finish 추가 peaklease: [계약](P8_FINISH_PEAK_LEASE_DESIGN.md)과 가상native11개 RED를4feecf3으로먼저보관했고 구현중이다. 원래20P base·component128MiB/global128/256MiB를유지하고 추가공간을 alpha/planner 전에실제로확보해야한다. 이단계아직bridge배치활성화나실자료성공이아니다.
- 다음은lease검증→bridge boundedextra·nextfit연결→대표1건/전체25건정상추출→성적·출결·세특원문대조다. 공식Opus·최종HEAD CI 전병합하지않고배포·운영자료변경도하지않는다.

### P8 finish 예약의 통합 회귀와 correction1 (2026-10-23)

- scope3c standalone lease는1d24285 구현 후 총괄 native182/182 PASS·skip0와 독립 정적PASS를 확인했다. 기존3a 학교빌드 성공을 최신 통합 빌드 성공으로 대신하지 않는다.
- scope3d 배치 연결 후보는 작은 공개PDF12/12를 통과했지만 기존 full-form 정상 양성을 거부했다. 같은 fixture에6b1ef2a bridge를 대조하면 PASS다. 큰 constructor 힌트의 실제 finish 예약이 원래 공유 한도에서 실패하므로 통합 완료가 아니다.
- Astra 선테스트 제안을 반영한 finish-time 선택8개는 총괄 unrestricted local Chromium에서0/8 RED였고5abecc3으로 먼저 커밋했다. Sol이page-support/bridge만 correction1을 수행하고 총괄이 가상회귀·실제 정상읽기를 검증한다. 작은 예약 선택도 원래 local/shared 검사를 유지한다.
- 실제25건 최신 정상경로 대조·필드 정확성·공식 Opus 최종검토는 미완료다. 원격PR40의7d92846 CI39821261692는 계정 결제/지출한도 때문에 job이 시작되지 않았음을 재확인했다. 결제 설정을 변경하지 않으며 최종HEAD CI 성공 전 병합하지 않는다. 배포와 운영 자료 변경은 하지 않는다.

### P8 finish 배치 통합과25건 재검증 (2026-10-23 ·4dc46b5)

- same-pass 배치와 실제 read/visits 공유청구·finish 선택예약을 연결했다. 과거 이미지 보관량을 미래 임시workspace로 취급하던 힌트를 없애고 현재 공유여유 배분 정책을 사용한다. 원래 개별/공유 한도·native/frame/source 검증은 유지한다.
- 총괄 로컬 Chromium82/82 PASS·skip0, 순수3342/3342·타입PASS, Astra correction2 정적PASS다. 추가10개 중3FAIL은6b1ef2a bridge 고정 대조에서도 같은 assertion/값으로 재현되고 groupResults·inspection·gate도 동일했다. 전체CI에서는 이 기존 실패도 해소해야 한다. [상세 검증](P8_FINISH_PEAK_LEASE_DESIGN.md).
- 현재 후보의 승인25건 정상 browserRecordSession 재검증은 accepted0/refused25(PDF_TEXT25)다. 코드/원본hash불변25건·외부요청0·쓰기0. 성적·출결·세특 원문 대조는 여전히 미완료이며 실제 처리 성공으로 보고하지 않는다. 다음은 대표 거부의 원래 한도 위치 확인과 가상 first-fit 순절약 검증이다.
- PR40 초안에 제품 커밋을 공유했다. 4dc46b5 CI39834924671은 계정 결제/지출한도로 job 미시작 FAILURE다. 결제 변경·강제병합 없이 공식 Opus 최종검토와 최종HEAD CI 성공을 기다린다. 배포/운영자료변경은 하지 않는다.

### P8 alpha 읽기 버퍼 분할 (2026-10-23)

- 실제 거부가 batch 선택 이전 alpha local peak임을 정확히 확인하고, full-D raster/원점/전체 픽셀을 보존하는 stripe readback을 선테스트했다. 일반 API는 무옵션 legacy를 유지하고 witness 내부 alpha만 최대16행으로 읽는다. 각 chunk의 실제 read/visit/peak 선청구와 source guard를 유지한다.
- 총괄 native172개 PASS(신규/배치91·일반/단계69·bridge12), 순수3342/3342·타입·학교빌드·산출물 PASS와 Astra 최초 제품 정적PASS다. 테스트 관측 훅의 옛 read 좌표/변수명을 실제 chunk 호출로 이관했으며 준비 실패를 제품 실패나 성공으로 세지 않았다. [설계/검증](P8_STRIPED_READBACK_DESIGN.md).
- 최신 대표1건 정상 읽기는 여전히PDF_TEXT다. 기존 메모리 거부는 해소됐지만 alpha 완료 전 원래 공유 visits 한도에서 거부됐다. first-fit은 이 이후 단계이므로 보류하고, bounded-replay 단독 variant도 실패하여 채택하지 않는다. 다음은 [witness 전용 clipped 관측](P8_CLIPPED_SUPPORT_DESIGN.md)의 별도 선테스트다.
- 현재 stripe 후보의25건 정상 원문 대조·공식 Opus 최종검토·최종HEAD CI 성공은 미완료다. 최신25건0/25 기록은 이전369a54f 후보의 결과와 구분한다. 병합/배포/운영자료변경은 하지 않는다.


### P8 clipped 전용 관측 선테스트 (2026-10-23 ·04955e2)

- 공개 가상 native9건에서 새 계약5 RED·기존 receipt 보호4 PASS를 확인하고 테스트를 먼저 커밋·push했다. 실제 clip 손실과 독립 omission 결과 일치가 성립한 뒤 미관측 채널 노출에서 실패함을 확인했다. 고정 alpha600,000 visits는 구현 전 선언했으며 일반 full oracle718,427 visits를 배제한다.
- Sol은 page-support 단일 파일의 내부 producer·별도 registry 구현을 담당한다. 총괄은 테스트/실제 로컬 대조를 담당하며 공개 API의 전체 채널과 원래 공유 한도는 유지한다. 아직 제품 구현 검증이나25건 성공이 아니다.
- 04955e2 CI39840717700은 계정 결제/지출한도로 job이 시작되지 않았다. 로컬 검사로 원격 성공을 대신하지 않으며 결제 설정은 변경하지 않는다. 공식 Opus·최종 HEAD CI·25건 원문 대조 전 병합/배포하지 않는다.


### P8 clipped-only 채택 및 omission 재현 절감 선테스트 (2026-10-23)

- f5a3977 후보에서 총괄 native182/182 PASS·서버3342/3342·타입·학교빌드·산출물 PASS와 Astra 최초 정적PASS를 확인했다. 일반 API86·witness77·bridge/shared19는 별도 파일 집합이다. 실제 대표1건은 alpha를 완료했지만 omission replay에서 원래 공유16M visits 거부가 남았다.25건 필드 대조 성공으로 기록하지 않는다.
- 함수명 stack으로 witness native 재현 경로를 확정했고 그룹81/next-fit묶음9라는 내용 없는 aggregate만 기록했다. marker region-group 제거 추정은 폐기했다.
- first-fit 선테스트6fda427·2e74c77: native chain4→2와 empty singleton5→3 목표2건 RED, exact/1부족3건 및 post-alpha planner 실패3건 PASS를 먼저 커밋했다. Sol은 page-support 단일 파일의 eligible batch 재사용만 구현 중이다. 원래 native paint/반환순서·F/control·W·private receipt·quota는 유지한다.
- 공식Opus·최종HEAD CI·실제25건 원문 대조는 미완료다. 배포/운영 자료 변경은 하지 않는다.


### P8 최신25건 정상 읽기 재검증 (2026-10-23 ·67779a4)

- 총괄의 승인된 비공개 로컬 browserRecordSession 전체25건 검사가 종료됐다. accepted0/refused25이며 PDF_TEXT25다. 원본sha256 일치25·검사중코드불변·외부요청0·쓰기0·pageError0·파일읽기25였다. 추출 성적/출결/활동은 생성되지 않아 필드 원문 대조는 미완료다.
- clipped-only 및 first-fit으로 대표문서 alpha 완료·omission묶음9→2를 확인했지만 전체 정상 추출 목표는 달성하지 못했다. 이 최신 결과는 이전369a54f 결과와 별도로 현재 후보의 실제 결과다.
- bounded-replay와 cutoff8 진단 정책도 실패하여 제품에 채택하지 않았다. 독립 native 변환 조사에서 의미있는 추가 재현 감축을 확인하지 못했다. 같은state를 이유로 원본유효성검사를 생략하지 않는다.
- 다음은16M이 개발 정책으로 설정된 근거와 공개 synthetic 작업량/최대부담을 대조한 자원정책 검토다. 제품상수는 아직 변경하지 않았다. 공식Opus·최종CI·실제25건 필드 대조 완료 전 병합/배포하지 않는다.

### P8 전체 브라우저 회귀와 자원정책 결정 대기 (2026-10-23 ·8cd5abb)

- 전체 브라우저 회귀가 종료됐다.969개 중901 PASS·68 FAIL·skip0이며 제품33파일의 SHA-256 불변을 확인했다. 오래된 관측 hook의 준비 실패와 실제 보호 assertion 실패를 구분한다. 연결 이관 후 sparse lifetime3·mode2 consumer2·pass1 workspace2의7/7 PASS, overhang1·marker21·minimum stroke5·stroke cap15의42/42 PASS를 확인했다. 서로 다른49건의 로컬 재검증이며 제품 판정·한도는 변경하지 않았다. 화면 대기 문구 assertion, 추가 예산 실패 경로와 전체 재검증은 미완료다. legacy API 잔여8건은 삭제하거나 skip하지 않고 현재 source 인증 API로의 요구 대응을 별도 조사한다.
- 공개 가상 자료에서 공유32M/native 누적16M 후보는 양 pass의 원래 RGBA를 보존했다. 다만 실제 취소 버튼 클릭 대기 약1.8초가 관측되어, 시험판의 지연 수용과 실행 구조 분리 중 사용자 선택을 기다린다. 제품 한도는 공유16M/native 누적8M을 유지하며 이 가상 실험은 실제25건 정상 추출·원문 대조를 대신하지 않는다. 자세한 범위는 [자원정책 후보](P8_RESOURCE_POLICY_CANDIDATE.md)를 따른다.
- 현재 HEAD의 원격 CI39846617590을 직접 재조회했다. 두 검사 job은 steps0 FAILURE, browser는 SKIPPED다. GitHub annotation은 계정 결제 실패 또는 지출 한도로 job이 시작되지 않았다고 명시한다. 코드 검사 성공으로 취급하지 않으며 결제 설정을 변경하지 않는다. 공식Opus 최종검토·정상25건 필드 대조·최종HEAD CI 성공 전 병합하지 않고 배포/운영자료변경도 하지 않는다.

### P8 예산 실패 경로의 현재 계약 재검증 (2026-10-23)

- 추가 로컬 회귀는 adaptive sparse3·composition3·mode2 peak1의7 PASS다. composition은 원래 양성·pool 1byte 부족과 별도로, A probe가 살아 있는 동안 B helper의 로컬 읽기 한도를168→167로 낮춰 원래 guard의 실제 실패·B claim 반환·A dispose·paint856 원명령1회 전달·미반환 capability·retained0을 검증했다. 판정이나 원문 픽셀을 주입하지 않았고 제품은 변경하지 않았다. Astra 선설계/후보 정적 검토와 총괄의 실제 native 검증을 구분한다.
- 화면의 실제 정리 대기 문구와 테스트 기대 문구를 맞춘 뒤 disposal barrier 단독1/1 PASS다. 대기 gate·이전 destroy 완료 전 새 읽기 금지·후속 실제 추출 검증은 유지했다.
- 공개 prefix-background 사례는 정상 control 이후 실제 PDF_RASTER_LIMIT로 거부된다. 준비 hook 오류가 아니며 원래 보호 assertion을 완화하지 않는다. legacy API 잔여8건과 미적용 자원정책 RED3건도 남아 있다. 이 대상 재검증 성공을 전체 E2E 성공이나 실제25건 필드 대조로 기록하지 않는다.


### P8 분리 자원 후보와 정확 row mask (2026-10-23 · 로컬 후보)

- 부모495c43a의16M/8M 정책은 유지한다. 분리된 자원 실험의32M/16M 및8px·정확 row mask는 채택·병합·배포된 상태가 아니다. [분리 실험](P8_RESOURCE_CANDIDATE_EXPERIMENT.md)과 [row 계약/검증](P8_ROW_MASK_CONTRACT.md)을 따른다.
- row 선테스트7개는4 PASS/3 RED를 먼저 확인·커밋했다. 최초 독립 검토의 상속 negative-index P2는 별도 getter4회 RED 후 수정하고 재검토1회 PASS였다. 제품e8896fe 관련 native136/136 PASS·skip0이며 저장소 전체E2E/학교빌드/최종CI와 구분한다.
- 실제 대표1건 정상 읽기는 여전히 거부됐다. 보완 후 비용 진단도 native 누적16M에서 거부됐고 실제25건 정상 추출·성적/출결/세특 원문 대조는 미완료다. 공개 회귀나 오류 코드 변화를 실제 완료로 간주하지 않는다.
- PR40은 부모495c43a의draft/open이다. 원격CI39850490461은 결제/지출한도로 job이 시작되지 않았음을 재확인했다. 설정을 변경하지 않았다. 공식Opus 최종검토·최종HEAD CI·실제 원문 대조 전 병합/배포/운영자료변경하지 않는다.


### P8 마지막 full-support frontier 후보 (2026-10-23 ·37aeff6 로컬)

- 남은 모든 조상 sibling의 leaf 읽기 상한까지 실제 잔여 예산에 들어갈 때만 중간 재생을 줄이는 후보를 구현했다. 새 drain은 실제 parent 관측 mask 이후만 적용한다. 첫pass/adaptive/clippedOnly는 보존한다.
- 최소7 native PASS 뒤 확장139/143에서 root 과다 읽기를 발견해 수정했고, 수정 후143/143 PASS·skip0을 확인했다. 독립 최초/수정 정적 검토와 공식 Opus 최종 검토는 구분한다.
- 대표1건 정상 추출은 여전히PDF_TEXT로 거부됐다. 최신 비용 진단은 native 방문 한도 대신 witness clipped-only의 shared READ512MiB 소진을 확인했다.25건 필드 대조는 미완료이며 private alpha bounded-row 선검증을 다음으로 진행한다. 부모/main 병합·배포·운영자료변경하지 않았다.

### P8 private alpha 크기별 정책 (2026-10-23 ·3254dc4)

- 작은 입력의 기존 비용 경계를 보존하도록 private alpha는128 paint 이하 adaptive, 초과 bounded로 제한했다. 독립 선테스트 RED와 첫 구현의 기존 회귀를 확인한 뒤 보완했으며 witness 계열168/168 PASS·skip0이다. 전체 서버·E2E·빌드·최종 CI 성공으로 확대 해석하지 않는다.
- 대표1건 정상 읽기는 accepted0/refused1(PDF_TEXT)이며 성적·출결·세특 대조는 시작하지 못했다. 별도 metadata 진단은 local witness 방문8M 소진을 확인했다. 원본hash일치·코드불변·외부요청0·쓰기0을 유지했다. 자세한 수치·범위는 [row 계약](P8_ROW_MASK_CONTRACT.md)을 따른다.
- 분리 후보 브랜치는 원격에 보관했으나 부모/main에 병합하지 않았다. 다음은 bounded canonical 순서 기반 정렬·복사 제거의 독립 선테스트다. 남은 실제25건 정상 경로 대조·공식 Opus 최종 검토·최종 HEAD CI 조건과 배포 금지는 그대로다.

### P8 canonical streaming 보완 (2026-10-23 ·fd1be46)

- 선테스트4개에서2 PASS/2 RED 확인·선커밋 후 bounded의 실제 복사·정렬을 제거했다. 최초 Astra 정적 검토 PASS, 총괄 로컬 native 확장315/315 PASS·skip0이다. 가상 대표의 읽기·그리기·peak는 같고 visits14,628 감소했다. [계약·수치](P8_ROW_MASK_CONTRACT.md)를 따른다.
- 실제 대표1건은 여전히PDF_TEXT로 거부됐고 local witness 방문8M 한도에 걸린다.25건의 성적·출결·세특 대조는 미완료다. 다음은 callback/lease 경계의 중복 실제 작업 분석이며 guard나 한도를 완화하지 않는다.
- 부모PR40은draft/open/495c43a다. CI39850490461 annotation에서 결제/지출한도로 job 미시작을 재확인했다. 분리 후보에는 원격CI 실행이 관측되지 않았다. 공식Opus·정확한 최종HEAD CI 전 병합하지 않으며 배포·운영 자료 변경·결제 설정 변경은 하지 않는다.

### P8 clipped-only private 저장 경계 (2026-10-23 ·842f3fd)

- 동적 결과 컨테이너 조회를 순수하다고 가정한 단순 callback 융합안은 독립 검토에서 보류했다. 전용 null-prototype table과 별도 메모리 예약을 선검증 후 구현했다. 최초 정적 검토 PASS, 총괄 native 확장321/321 PASS·skip0 및 이후 추가 정리5개를 포함한 대상11/11 PASS다.
- 공개 대표의 읽기·픽셀 결과는 같고 callback은366→244로 줄었다. 명시 비용을 반영한 peak/retained는 늘었으며 [저장 계약과 수치](P8_CLIPPED_PRIVATE_STORAGE_CONTRACT.md)에 구분했다.
- 실제 대표 PDF는 여전히 정상 추출 실패·필드 대조 미완료다. 추가 metadata 진단은 private alpha의작은 read30,726회와 매번 수행하는 closing 비용160을 확인했다. 실제lease는1이며 paint162와 다르다. 다음은 private bounded의 공통 mask 직접 leaf cutoff를 줄이는 독립 선검증이다. 검증 생략·한도 상향·무청구 재시도는 하지 않는다.
- PR40 설명에 분리 후보9405283까지의 결과와 실제 미완료·최종 Opus/CI 조건을 추가했다. 부모HEAD는 그대로이며 병합·배포·운영 자료 변경은 하지 않았다.

### P8 private 분할의 read 비용 보완 (2026-10-23 ·8679da6)

- private bounded에서 공통 mask를 다수 leaf에 읽는 cutoff를 제외했다. 선테스트 RED 후 한 조건만 구현했으며, 공개 full-support와128 이하 adaptive는 유지했다. 대상5/5·관련 native 확장331/331 PASS·skip0, 최초 독립 정적 검토 PASS다. 같은 위치 overlap의 비용 악화도 숨기지 않고 [계약/비용](P8_CLIPPED_PRIVATE_STORAGE_CONTRACT.md)에 기록했다.
- 실제 대표1건은 local 방문 한도 구간을 지나 pass1 마지막 전체 프레임 읽기에서 공유 read가447,024bytes 부족해 거부됐다. 정상 추출·성적/출결/세특 대조 완료는 아니다. 원본 불변·외부요청/쓰기0을 유지했다.
- 다음은 full-support와 witness에 전달하는 소비 한도에서 알려진 후기 필수 프레임 read 최소량을 제외하는 독립 선검증이다. 전체 read 상한·guard·실제 청구는 유지한다. 원문 snapshot 재사용이나 임의 상한 상향으로 우회하지 않는다.25건 대조·공식 Opus·최종 HEAD CI 전 병합하지 않고 배포·운영 자료 변경하지 않는다.


### P8 후속 필수 읽기 한도와 종료 시점 갱신

- `e2ad895`는 support/witness 계획에 알려진 후기 필수2P/P를 남기며 원 charge·상한은 유지한다. 선테스트 RED 후 정상1개·경계4개·관련 native 확장336/336 PASS, skip0을 확인했다.
- 실제 대표1건은 여전히PDF_TEXT다. 숫자 진단의 pass1 terminal 부족은116,444bytes이며25건 원문 필드 대조는 시작하지 못했다.
- 다음은 [종료 시점 읽기 한도 계약](P8_WITNESS_FINISH_READ_CONTRACT.md)이다. 정상 native/receipt/debt 전제를 통과한 뒤 optional selector 미호출을 genuine RED로 확인해 `eecf5cb`에 선커밋했다. 공개 코드와 가상 테스트만 서브에 배정하고 제품 구현·독립 검토·총괄 정상 경로 재검증을 진행한다.
- 부모PR40은 draft/open이며 현재 필수CI는 실패 상태다. 공식 Opus·최종 HEAD CI·실제25건 성적/출결/세특 원문 대조 전 병합하지 않으며 배포·운영 자료 변경하지 않는다.


### P8 witness 종료 한도 검증과 상류 비용 비교

- `dcbed27`·`33d4c19`에서 종료 시점의 실제 공유 잔여량을 planning ceiling에 반영했다. standalone7/7·normal whole-reader1/1 및 관련 native343/343 PASS·skip0, 최초 Astra 정적 검토 PASS다.
- 실제 대표1건은 여전히PDF_TEXT이며, 별도 숫자 진단은 private alpha2,370,780bytes 소진 후 추가36bytes가 원LIMIT로 거부됨을 확인했다.25건 필드 대조는 미완료다.
- private pair cutoff 후보는6백여bytes 절감에 그치고 작은 사례에서악화되어 제품미채택이다. 상류 full-support cutoff128→2의 공개 비교6개는 ordered/shuffled에서8,305,856→4,681,568bytes 감소와 overlap376,928→391,520bytes 악화를 함께 확인했다. 아직 feature RED·제품 채택으로 보지 않으며 실제 제한 예산/2·3경계/증가비용 거부 선검증을 보강 중이다.
- 공식 Opus·최종 HEAD CI·실제25건 원문 필드 대조 전 병합하지 않으며 배포·운영 자료 변경하지 않는다.


### P8 후보 철회 후 현재 로컬 검증

- full-support cutoff2는 실제 대표 PDF가 더 이른 원읽기 한도에서 거부되어 `c8eb2d2`로128 복원했다. `399a234`에 채택 철회와 native oracle·과거 control 의미를 보존했다. 자세한 수치는 [비용 정책 계약](P8_FULL_SUPPORT_SMALL_CUTOFF_CONTRACT.md)에 있다.
- 복원 후 관련 브라우저359/359 PASS·skip0, 서버3,342/3,342 PASS·skip0, 전체 lint·typecheck·학교 모드 build·학교 산출물 검사 PASS를 확인했다. 로컬 실행이며 최종 원격 CI 성공·운영 검증으로 표현하지 않는다. 전체 test:e2e 전체 집합 실행과 최종 Opus 검토는 미완료다.
- 누적 읽기량 확대 후보의 비교 여부는 [자원 정책 선택](P8_READ_RESOURCE_POLICY_OPTIONS.md)에서 사용자 답변을 기다린다. 메모리 peak와 누적 read는 별개지만, 승인 전 상한을 변경하지 않는다. 실제25건 정상 경로 및 원문 필드 대조·최종CI·Opus 전 병합하지 않고 배포·운영 자료 변경하지 않는다.
