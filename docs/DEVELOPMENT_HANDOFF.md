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

## P8 mode2 첫 연결 미완료 인계 (2026-10-20 · WIP23e1877)

- 공개 mode2 입력의 모드 누출을4de84c7에서 수정했다. 원본6glyph/12native의 정확 결합·전체 native baseline·그룹별 whole omission 전제 성공 뒤79c7703 선테스트2개 genuine API RED를 확인했다.
- source-group bridge 첫 구현23e1877은 총괄 native2FAIL이다. 실제 CTM을 mirror에 숫자/DOMMatrix/transform으로 복사하면 a성분의 native 정밀도가 바뀌어 append guard가 거부한다. 실제 source canvas를 변경하거나 오차 허용을 넣지 않았다. 공개 최소3호출 recipe는 CTM/RGBA exact를 재현했다.
- 다음 담당은 native transform prefix의 private 소유권·save/restore branch·clip 시점·pass0 support·mirror 연결의 독립 선 테스트부터 진행한다. 같은 글자 그룹 조회를 reader 두 소비 경로와 marker에 아직 연결하지 않았다. pair 미래 visits의 ROI count 누락 P2도 미해결이다. reader covered 계약 진단은 work에 보관하며 검증된 테스트로 집계하지 않는다.
- 現23e1877에서 전체 서버3,227/3,227·타입·대상 lint/format PASS, 신규 native 브라우저2FAIL이다. 전체 브라우저·빌드·원격 CI는 현재 구현에서 통과한 것으로 기록하지 않는다.
- 실제25건 대조·최종 공식 Opus·최종 HEAD CI 전 병합하지 않고 배포·운영 변경하지 않는다. 최신 완료 원격9101881 CI39422878226도 계정 제한 steps0 FAILURE였으며 이 WIP의 CI가 아니다.

## P8 witness 비용 보완 인계 (2026-10-20 · 1643dd7)

- 후속 공개 입력 `cd99a2e`는 `--mode2-only`로 생성한 소수 fill+stroke/제목 가림 PDF2개다. 기존 normal 바이트 불변과 생성기 정적 검사만 확인했고 native 결합·reader 검증은 미실행이다. 최신 원격c802993 CI39422625456도 동일 계정 제한으로 steps0 FAILURE였다.
- 별도 P8 worktree에서 독립 선 테스트·총괄 native 실행·Sol 보완·Astra 비용 범위 최종 후속2/2를 수행했다. 공개500/634 paint·19그룹은 고정8M 한도 안에서 통과했다. 신규49/49·인접32/32(분리 실행)·서버3,227/3,227·타입·대상 lint/format PASS다.
- helper만 보완한 상태다. 실제 대표 자료 정상 경로의 성적/출결/활동0건과25건 원문 대조 미완료는 바뀌지 않았다. 다음은 소수 mode2 공개 PDF로 정확한 source glyph의 fill/stroke 결합·render 종료 전 관측·reader 두 경로와 marker 소비를 검증하는 것이다. 다른 glyph의 동일 문자로 증거를 대신하지 않는다.
- 마지막 원격a567187 CI39417810426은 계정 제한으로 steps0 FAILURE이며 현 제품1643dd7 CI가 아니다. 공식 Opus와 최종 HEAD CI 전 병합·배포하지 않는다. 운영·실자료 변경과 유료 호출 없음.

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

계획 단계와 실제 RGBA 기여 판정을 분리한 테스트는 총괄 샌드박스 밖 macOS Chromium 3/3과 Astra 범위 한정 독립 소스 검토를 통과했다. 제품 허용 기준은 변경하지 않았다. Linux 수정 후 성공은 아직 확인하지 않았다.

새 공개 대각선 사례의 최초 실패는 실제 native stroke의 미세 RGB 변화가 isolated support 밖에 발생한 것이다. 순서 오류나 테스트 픽셀 복사 예외로 판정하지 않는다. 다음 작업은 같은 source stroke의 reference/partition과 투명·불투명 배경, 원 path/clone, native state를 구분하는 관측이다. 가상 PDF 생성이나 이 전제 실패를 marker 정책 RED·실자료 필드 성공으로 세지 않는다.

추가 native 관측에서 동일 path/state의 투명 배경 support419, 흰 배경 변화424, 검정 배경 변화397을 확인했다. 문제 픽셀은 투명 배경에서는 alpha0, 흰 배경에서는 RGB254였다. 원 path와 native clone의 전체 RGBA는 세 배경 모두 동일했고 scratch 폐기를 확인했다. 배경 합성 차이로 좁혀졌지만 clip·partition 전체·임의 배경 보증은 아니다. 다음 선 테스트는 alpha 증거와 실제 배경 기여를 구분해야 한다.

CI 39382696669(20e26ba)의 정적·서버·빌드는 성공했고 브라우저 shard3 실패·나머지 실행 중으로 확인했다. 590dd98의 최종 CI는 아니다. 25건 원문 필드 대조·공식 Opus·최종 HEAD CI가 남아 있으며 병합·배포하지 않는다.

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

P8 제목 보완 제품 체크포인트: `7875690`의 원격 CI38799724813 SUCCESS를 확인했다(서버2,580·브라우저149 포함). 이후 문서는 도형·비고 선검토와 비공개 진단 집계를 기록한 것이며 P8 최종 완료/최신 문서 HEAD CI로 간주하지 않는다. 실제25건 정상 출력0·공식 Opus 최종 검토 미완료 상태는 유지한다.

P8 단일 등록 과목의 제목 줄바꿈 보완 `5e7e7aa`: Astra 독립 선계약·총괄 RED 선 테스트 뒤 같은 셀의 제목 전용 줄을 다음 본문에 연결했다. 학년 표지·공백 줄 경계 두 건도 독립 지적과 총괄 RED 확인 후 수정1회로 보완했다. 총괄 관련27/27·수정 전 기본 구현의 전체 서버2,578/2,578·실제 로컬 가상 PDF4/4, 수정 후 범위 한정 Astra 정적 PASS다. 최신 전체 로컬 릴리스는 서버2,580/2,580·브라우저149/149·lint/format/typecheck·각 모드 빌드/산출물 검사까지 통과했다. **실제25건 도형 차단과 공동 과목/콜론 해석·전체 필드 대조는 여전히 남아 있다.** 공식 Opus·최종 HEAD CI 전 병합하지 않고 배포하지 않는다. [세특 재현과 보완 경계](P8_SHARED_SUBJECT_FINDINGS.md), [도형 선검토안](P8_GRAPHICS_PRETEST_PROPOSAL.md)을 참고한다.

P8 정상 읽기/UI 연결 `b772f61`: 학교 읽기를 닫힌 reader로 연결하고 패널 취소·재열기를 정리 barrier로 직렬화했다. 총괄 실제 Chromium reader+session17/17·학교UI7/7, 전체 서버2,567/2,567을 확인했다. **실제25건 정상 읽기는 모두 구조 분석 차단이 남아 필드 출력0**이며 추출 완료가 아니다. source graphics/페이지 전체 diagonal hazard와 합계 빈 영역 차단의 공개 재현·bounded proof, 세특 의미 해석·원문 전체 대조가 남는다. 전체 로컬 릴리스도 서버2,567/2,567·브라우저148/148·lint/format/typecheck·세 모드 빌드/산출물 검사까지 통과했다. 공식 Opus·최신 HEAD CI 전 병합하지 않고 배포하지 않는다. [현재 증거와 남은 게이트](P8_NORMAL_READ_CHECKPOINT.md)를 우선 참고한다.

P8 독립 후속검토 차단: `5ddc346`의 초기 source opaque association은 기존 EPS 의미를 유지하지만 paint×보호영역×text 순회가 공통 계산 예산을 경유하지 않는다. 많은 겹치는 도형에서는 새 실제 잉크 검사 전에 과도한 비교가 가능하다. 실제 로컬 가상7/7·서버2,530/2,530 통과와 별개인 미해결 차단이며, source association 의미를 보존하는 유한 검사량 선 회귀를 준비한다. `139f575` CI38792702376은 진행 중으로 최종 성공을 선언하지 않는다. 공식 Opus·최종 CI 및 실제25건 정상 경로 대조 전 병합·배포하지 않는다.

P8 actual ink 소비 체크포인트 `5ddc346`:  닫힌 reader의 visible source association은 broad bbox로 유지하고, 실제 가림/빈 셀 검사는 관측된 모든 fill/stroke paint로 연결했다. protected query는 페이지당 시도1회·최대4 index/page 및160/doc·기존 공통 예산/100,000 query로 제한한다. 총괄 전체 서버2,530/2,530 및 실제 샌드박스 밖 로컬 Chromium의 닫힌 reader7/7이 통과했다(native 일반/빈 표/gap 허용/cover 차단/canonical 두 형식/픽셀 oracle). 기존 cover는 동일 Tj의 후속 glyph를 가려 첫 glyph만 검사하는 구현을 구별한다. 학교 UI 연결·실제25건 정상 경로 원문 대조·추가 경계 회귀·공식 Opus·최종 CI는 남아 있다. 병합·배포하지 않는다.

P8 닫힌 읽기 체크포인트 `219d451`: 독립 선 테스트와 총괄 RED 확인 후 오류 message getter를 한 번만 읽도록 보완하고, opt-in 관측 manifest에 그리지 않는 공백을 `paints: []`로 보존했다. 총괄 전체 서버2,530/2,530·전체lint·문자 모듈 실제 로컬 Chromium6/6 통과다. 새 닫힌 reader의 실제 브라우저 검사는7개 중6개 통과하며, 글자 사이 빈 공간의 도형을 broad bbox가 오차단하는1개가 RED로 남는다. native 일반/빈 표·canonical 두 형식·실제 글자 가림 차단·가상 fixture 픽셀 oracle은 통과했다. `bba9869` CI38788594503 SUCCESS는 이전 체크포인트이고 현재 HEAD의 최종 CI가 아니다. 다음은 actual ink의 parser 소비·학교 UI 연결·25건 정상 읽기 원문 필드 대조이며, 공식 Opus 최종 검토와 최종 HEAD CI 전 병합하지 않고 배포하지 않는다.

P8 실제 잉크 가림 인덱스 `0f33733`: 독립67개 RED(2PASS/65FAIL)를 총괄 확인·커밋 후 pure 숫자 기하를 구현했다. 총괄67/67·전체 서버2,487/2,487 통과, 담당자 타입/lint/서식과 독립 정적 후속검토 PASS다. 아직 native reader/parser에 연결되지 않았다. 복잡도는 등록·방문 예산 외에도 1024×(index 수+query 수) 항이 있으므로 닫힌 reader에서 호출 수를 제한해야 한다. 이전 `0b932e5` 최종 CI SUCCESS를 확인했고 새 HEAD CI/공식 Opus는 별도다. 병합·배포하지 않는다. [연결 선 계약](P8_OBSERVED_READ_PLAN.md)을 따른다.

P8 dash/수명주기 체크포인트 `3f83457`: 점선 설정을 source 상태로 저장·q/Q 복원하고 실제 stroke glyph에서만 solid를 요구하도록 보완했다. 독립71개 RED(52PASS/19FAIL)와 공개 native PDF RED 뒤 구현했다. 총괄 dash+stroke122/122·전체 서버2,420/2,420·실제 샌드박스 밖 로컬 Chromium6/6·전체lint/typecheck가 통과했다. 독립 정적 후속 검토도 범위 한정 PASS다. 승인된 원문25건269쪽의 무계측 모듈 재진단은269쪽 승인·0쪽 거부(371,863glyph/375,188paint)다. 이는 실제 문자 관측 모듈 결과이며 학교 UI 정상 추출·가림 검사 통합·성적/출결/세특 필드 대조 완료가 아니다. 공식 Opus 최종 검토와 새 HEAD CI 전 병합하지 않고 배포하지 않는다.

P8 수명주기 `c514832`: 정상 fulfilled 렌더의 후처리 실패가 완료 작업을 재취소하지 않도록 최소 보완했다. 독립 선 테스트4개 중3개 RED를 총괄 재현·커밋 후 수정했으며 총괄66/66·실제 Chromium5/5 통과, 독립 정적 후속검토는 범위 한정 PASS다. 실제269쪽의 거부226쪽은 별도 로컬 최초 실패 진단에서 collector dash 설정 검사로 좁혔다. 표선 dash와 실제 glyph stroke 시점의 상태를 구분하는 선 테스트를 준비 중이며, 신규 공개dash PDF는 구현 전5PASS/1RED로 확인했다. 공식 Opus·최종 CI 전 병합하지 않고 배포하지 않는다.

P8 사각형 clip 체크포인트 `0c2afda`: 독립 합성62개·전체 서버2,345개·실제 로컬 Chromium5개가 통과했다. 복구 실패 시에도 bitmap 양축 해제를 시도하며, 브라우저 save/restore descriptor 복구 검사를 추가해5개를 재통과했다. 총괄 lint/typecheck도 통과했다. 승인된 원문25건269쪽의 모듈 진단은43쪽 승인·226쪽 거부이며 학교 정상 추출 성공을 뜻하지 않는다. UI 연결·거부 원인·활동 귀속 대조가 남는다. 공식 Opus 최종 검토·새 HEAD CI 전 병합하지 않고 배포하지 않는다.

P8 외곽선 관측 `258e5a8`: Astra 독립 선계약과 단위40개 RED(5PASS/35FAIL) 후 opt-in stroke를 구현했다. 실제 Chromium에서 확인한 선폭 float32 표현 차이는 추가6개 선 회귀 RED(49PASS/2FAIL) 뒤 최종 수치 대응만 보완했다. 총괄 직접 전체 서버2,283/2,283·실제 로컬 Chromium4/4(공개8쪽, 신규9glyph/15paint 호출·인수·픽셀 보존)·대상 서식 검사를 통과했다. 전체lint/typecheck는 수치 보완 직전 통과했고 보완 후 담당자 재검사도 통과했다. 기존 실제 UI/clip/가림·25건 정상 추출은 미완료이며 공식 Opus·새 HEAD CI 전 병합하지 않고 배포하지 않는다. [선계약](P8_GLYPH_STROKE_PLAN.md)을 따른다.

P8 외곽선 선 테스트 체크포인트: 총괄 직접 가상 단위40개에서5PASS/35FAIL을 확인해 `ca72f69`로 먼저 커밋했다. 실제 로컬 Chromium은 기존 합성3개 PASS·신규stroke1개 RED이며 `6b610c1`에 공개 fixture/브라우저 회귀를 기록했다. 제품 구현 전 RED이며 완료가 아니다. 이전 HEAD `ac9fa92`의 [CI38775965197](https://github.com/yurowa90/researchtrace/actions/runs/38775965197)는 SUCCESS 확인했다. 이후 커밋의 최종 CI와 공식 Opus는 별도이며 병합·배포하지 않는다.

P8 외곽선 후속 선계약 `957534a`: 기존 fill-only 계약을 유지하는 명시적 stroke opt-in을 정했다. Astra 합성 선 테스트 작성 중이며 제품 구현·RED 확인·실제 브라우저 검증은 아직 완료하지 않았다. 실제 원문은 총괄 비공개 로컬 집계에만 사용했다. 공식 Opus 최종 검토와 최종 HEAD CI 전 병합하지 않으며 배포하지 않는다. [선계약](P8_GLYPH_STROKE_PLAN.md)을 따른다.

P8 실제 브라우저 기반 `2170878`: pinned PDF.js의 fresh font view·초기 canvas 상태·save 뒤 빈 spacing getter·baseline 수치 차이를 공개 선 회귀로 재현하고 보완했다. 총괄 직접 전체 서버2,232개·실제 Chromium3개(공개7쪽, 문자 호출/인수/같은ctx/픽셀 보존·16/100clamp·비영 간격 거부·실제 취소 정리)·lint/타입/대상 서식 검사 통과, Astra 후속1차 추가 차단 없음이다. UI 연결·clip/stroke·실제25건 정상 추출은 미완료이며 기존 제품 차단을 해제하지 않았다. 이전 `ad1b4fa` CI는 SUCCESS, 새 HEAD CI·공식 Opus는 별도다. 병합·배포하지 않는다. [실제 연결 계약](P8_GLYPH_INK_OBSERVER_PLAN.md)을 따른다.

P8 문자 관측 기반 `dd926e7`: 원본 snapshot·기대 글리프·동일 context 실제 fillText 대조 모듈을 추가했다. 총괄 직접 신규100/100·전체 서버2,162/2,162·타입/대상 lint/서식 검사를 통과했다. 반복 폰트 선택의 전체 바이트 재비교는 선 회귀 RED(원본 크기 조회66회) 후 보완했고 Astra 후속2차에서 해당 결함 해소를 확인했다. 이는 mock 기반이며 UI/PDF.js 연결·실제 FontFace/픽셀/clip/stroke 검증은 미완료다. 실제25문서 정상 추출은 여전히 차단된다. `6723b15` 원격 CI 성공은 이전 버전이며 새 HEAD CI·공식 Opus 최종 검토는 별도다. 병합·배포하지 않는다. [관측 계약](P8_GLYPH_INK_OBSERVER_PLAN.md)을 따른다.

# TRACE 개발 인계

P8 공백 후속 `5241d9c`: 그리지 않는 공백의 원문 순번/advance를 보존하고 fill 호출 순번을 분리했다. P8 471개·전체 서버2,062개·정적 검사 통과, Astra 후속 검토 추가 차단 없음이다. 실제269쪽의 callback167쪽 통과/102쪽 mode 거부는 배치 진단이며 정상 추출 또는 실제 ink 검증이 아니다. renderer·FontFace·ink·clip 연결, 성적2행과 활동 귀속, 최종CI·공식Opus가 남는다. 병합·배포하지 않는다. [현재 근거](P8_SOURCE_VALIDATION.md)를 따른다.

P8 비고 후속 `7f211f3`: 선 테스트51개 RED/구현/독립 후속 검토를 마쳤다. P8 399개·전체 서버1,990개·가상 native 브라우저2종 통과이며, 앞선 전체 릴리스1,939/123과 구분한다. 비공개 철회 전 후보는750/752행·5,025필드와 분포2,625값이 독립 원문 기준과 일치했다. 정상 추출 성공은 아니며 남은2행·활동 귀속·실제ink/clip·최종CI·공식Opus가 남는다. 병합·배포하지 않는다. [검증 범위](P8_SOURCE_VALIDATION.md)를 따른다.

P8 문자 증거 후속: `fa59f79` 기대 글리프 callback·`d891375` 대각선 hazard·`ca9f133` 위험 항목 상한 보완을 구현했다. Astra 선 설계/RED/수정/후속 정적 검토를 거쳤고 P8 348개 통과이며, 2026-10-16 최종 로컬 릴리스 exit0(서버1,939·브라우저123·정적 검사·세 빌드·학교 산출물 검사)을 확인했다. 실제 잉크/FontFace/clip 연결은 미완료이며 실제25건의 정상 추출 성공을 뜻하지 않는다. `ac62cba` 원격 CI는 SUCCESS, 후속 최종 CI·공식 Opus 검토는 별도다. 병합·배포하지 않는다. [증거·한계](P8_INK_PROOF_DESIGN.md)를 따른다.

P8 추가 진행: `aa97f7b`까지 빈 교양 표/두 줄 과목명/정확 병합 합계와 독립 검토의 우회2건을 보완했다. `aa97f7b` 전체 로컬 릴리스는 서버1,879·브라우저123·정적 검사·세 빌드·산출물 검사 통과다. P8 288개와 가상 native 읽기2종을 포함한다. 격리된 **그룹 철회 전 진단 후보**743행·4,976필드와 분포2,590값이 원문 기준과 일치했으나 정상 제품은25문서 모두 차단된다. 이전225행과 진단 층위가 다르다. 남은9행·활동 전체 귀속·실제 잉크/시각 연산 증거·공식 Opus·최종 CI를 완료해야 병합한다. 배포하지 않는다. [현재 근거](P8_SOURCE_VALIDATION.md)를 따른다.

P8 최신 체크포인트: `2f88934` 연속 성적표 합계/그룹 철회와 P8 179개 통과. 진단 부분 성적225행·1,350필드 대조 일치이나 전체752행은 미완료다. `20c63d7` 전체 로컬 릴리스는 서버1,770·브라우저122 및 정적 검사·세 빌드·산출물 검사 통과다. 가상 native PDF 읽기/저장 차단/취소를 포함하며 실제25건은 여전히 모두 차단된다. `0b68e5a` CI SUCCESS는 이전 HEAD의 결과이며 후속 최종 CI·공식 Opus 검토 전 병합하지 않고 배포하지 않는다. [검증 경계와 남은 작업](P8_SOURCE_VALIDATION.md)을 따른다.

2026-10-15 후속: `5fb058c`의 로컬 릴리스는 서버1,698·브라우저121 및 세 빌드 통과다. 출결 진단 650칸 대조는 일치했으나 문서 전체 정상 추출은 미완료다. 두 줄 교과 보완 `535fd18`의 전체 서버1,708·P8 117 검사는 통과했다. 이수여부 표·학점 합계·두 줄 과목명·창체/세특 연결·실제 글자 가림 증거 보완을 계속한다. 최종 Opus·최종 HEAD CI 및 실제 25건 값/귀속 대조 전에는 완료·병합하지 않는다.

추가 후속: `e1a4043` CI 성공 확인 후 이수여부·제한된 합계행·폰트 cmap 증거 모듈을 구현했다. 원문 비교 기준은 752행으로 확장했고 숫자 합계125개는 일치, 빈 합계25개는 빈 상태로 보존한다. 부분 성적44행 진단 비교와 전체 원문 검증을 구분한다. [연속 표/빈 표 선 테스트](P8_CONTINUED_TABLE_PLAN.md)와 실제 브라우저 잉크 연결이 남아 있다.

## P8 로컬 원문 점검 · 2026-10-14 진행 중

승인된 PDF 25건을 별도 `codex/p8-record-source-validation`에서 로컬 점검한다. 공식 Opus 선 테스트 후 가상 RED와 코드 보완을 진행 중이며 25건·269쪽의 렌더 구조 수집을 마쳤다. 실제 하단 날짜/쪽 번호 분절과 기본사항 머리글 차이를 발견했다. 성적·출결·세특 필드 정확성은 아직 검증 중이다. [확인 사실·완료 기준](P8_SOURCE_VALIDATION.md)을 따른다. **공식 Opus 최종 검토와 최종 HEAD CI 통과 후 병합하며 배포·운영 자료 변경은 하지 않는다.**

## 2026-10-13 P7 교사 교과 분석 인계

[PR #38](https://github.com/yurowa90/researchtrace/pull/38)은 기존 교사용 평가에 교과군별 이수량·비중, 학년/척도/이수 단위 필터, 가중·단순평균, 같은 projection의 그래프·표·CSV를 통합한다. 제품 `52d4aa4`, 공식 Opus5.5 수정 재검토 PASS와 총괄 직접 계산20/20을 확인했다. 최종 HEAD CI·병합 커밋은 PR을 정본으로 확인하고, [계약·개발/운영 구분·환경 실패·비차단 후속](ADMISSIONS_WORKBENCH.md)을 따른다. 기존 권한·저장·학생용 공개 정책은 유지한다. 운영 배포는 하지 않았다.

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

## P1 학생 포트폴리오 · 2026-10-10 가상 종단 검증 PASS

`codex/p1-student-portfolio`는 최신 main `2b35bf9`에서 분기했다. 학생 기록→담당 교사 초안·명시 게시→학생 자기 기록 수정→인쇄를 가상 자료로 검증한다. [계약과 현재 검증 상태](STUDENT_PORTFOLIO.md)를 따른다. 총괄이 서버·API·포털을 통합하고 Sol이 신규 포트폴리오 컴포넌트, Astra가 읽기 전용 권한 감사를 담당했다. 공식 Opus 재검토의 지적을 보완하고 사용자 예외 승인으로 추가한 최종 검토 1회에서 HEAD `38f5b66`의 가상 종단 범위 PASS를 받았다. [PR #31](https://github.com/yurowa90/researchtrace/pull/31)은 초안이다.

선 실패 테스트 커밋은 `54c71e2`·`d8b7760`·`5e839cf`·`36028f9`다. 코드 커밋 `fc6bc70`의 CI [38030669871](https://github.com/yurowa90/researchtrace/actions/runs/38030669871)은 서버 1522/1522·화면 113/113·정적 검사·3종 빌드·산출물 검사 SUCCESS다. 같은 커밋의 전체 로컬 브라우저도 113/113이며, 총괄이 제한 샌드박스 밖의 허용된 로컬 실행 경로에서 직접 실행했다. 기존 두 제목 중복 선택 실패는 기록 영역으로 선택 범위를 제한해 해결했다. 최종 CSS의 40개 가상 기록 인쇄 PDF 첫·끝 페이지와 300개 제한 안내를 확인했고 공개 정책 회귀는 17/17이다. 초기 재실행의 개발 서버 준비 시간 초과는 통과로 계산하지 않는다. 문서 후속 커밋의 최종 HEAD CI는 PR 최신 검사 결과를 따른다. HEAD `38f5b66`의 CI `38031545993`도 서버 1522/1522·브라우저 113/113 SUCCESS다. 추가 검토는 승인된 1회만 수행했다. 운영 구버전 접근 차단 확인은 배포 전 조건이며, 검토 게이트 전에는 목표 완료·병합 준비 완료로 표시하지 않는다.

실제 PDF 오류 원인 확정·실자료 분석·운영 배포·외부 유료 모델 품질 평가는 이 P1 결과에 포함하지 않는다. 기존 운영 상태를 아래 과거 기록과 구분한다.

**현재 운영 상태 (2026-10-09 재조회 기준):** 2026-10-07 실제 관리자 로그인, Google Worker·기존 Apps Script 웹 앱 버전 4 반영과 지정한 테스트 명부 1건 교체를 완료했다. PDF 25/25건 연결과 다른 24명의 명부·파일 연결 불변을 확인했다. 변경 후 백업은 `complete`·81/81(기록 56건·PDF 25개)이며 같은 백업의 별도 복구 `complete`·새 인증 파일의 `authRehearsed=true`·점검 종료 `maintenance=false`를 확인했다. 원문 열람·추출·성적/세특 실자료 검수·역할별 실계정 검증과 Google 간헐 응답 실패·지연은 남아 있다. [운영 기록](CLASS_VALIDATION.md)을 정본으로 확인하며, 로그인 개발·검증 이력은 [로그인 검증 기록](LOGIN_RELIABILITY.md)을 따른다. 분리 복구 성공은 운영 복원이나 복원된 계정의 실제 로그인 시험을 뜻하지 않는다. PDF 25/25 연결·지정 1건 교체와 다른 24명 불변은 10월 7일 검증이며 오늘 재실행한 결과가 아니다.

갱신일: **2026-10-09**. Claude·Codex가 다음 작업을 시작할 때 읽는 상태 요약이다. 기본은 최신 원격 `main`의 항목별 브랜치이며, 사용자 승인된 한도 대기 후속 한 단계는 동결 부모 커밋을 기준으로 분기한다. W-1의 분기 기준 `main`은 `ba2b613`이며, 이후 병합 결과는 아래 PR 기록과 실제 Git 상태로 확인한다. 아래 날짜별 구현·검사 기록과 운영 배포·실자료 검증을 구분한다.

**2026-10-09 백업·복구 재조회:** 교체·마지막 PDF를 포함하는 변경 후 백업은 `complete`·81/81(기록 56건·PDF 25개)이다. 같은 백업의 별도 복구 `complete`·새 인증 파일의 `authRehearsed=true`와 점검 종료 `maintenance=false`를 확인했다. 운영 저장은 재개됐고 재학생 25명을 재조회했다. 분리 복구 성공은 운영 저장소 복원이나 복원된 계정의 실제 로그인 시험을 뜻하지 않는다. 이는 총괄이 새로 조회해 전달한 운영 상태이며 이번 문서 정리에서 운영 자료나 원문을 직접 조회한 결과가 아니다.

**당시 운영 인계 (2026-10-07):** 검증한 후보의 Google Worker를 100% 활성화하고 `SchoolBackup.gs`만 기존 웹 앱 버전 4에 갱신해 해시를 대조했다. 관리자 로그인, 교체 전 백업 75/75(기록 51건·원본 24개), 별도 복구 complete·인증 복구 3계정의 `authRehearsed=true`, 점검 종료를 확인했다. 지정한 테스트 명부 1건을 새 UUID의 인증키 미발급 명부로 교체했고 이전 계정 비활성·인증 판본 증가·교체 보관 관계와 다른 24명의 명부·파일 연결 불변을 확인했다. 재학생 명부는 25명이며 PDF 연결 25/25건을 확인했다. 원문 열람·추출은 실행하지 않았고 반영 후 백업·복구는 미완료다. 실제 성적·세특 원문 대조·실계정 권한·교사 제공 검증과 Google 전송 오류·지연도 남았다. 상세 결과는 [운영 기록](CLASS_VALIDATION.md)을 따른다. 아래 날짜별 기록은 당시 상태이며 최신 결과를 대신하지 않는다.

제품의 기준은 [확정 요구사항](PRODUCT_REQUIREMENTS.md), 작업 규칙은 [AGENTS.md](../AGENTS.md), 실행 명령과 코드 지도는 [README](../README.md)다. 아래 날짜별 증거를 요구사항의 대체물로 사용하지 않는다.

**추출 병합·교체 통합 인계 (2026-10-06):** 공식 Opus 파서 `6dc3d34` APPROVED·저장 PASS·UI `4442f4f` PASS다. 빈 학년 표 반복과 옛 활동의 학점 문구 P3 각 1건은 후속 과제로 유지한다. 추출 제품 `4442f4f`의 전체 릴리스는 exit 0(서버 1435/1435·화면 90/90·정적 검사·3종 빌드·학교 산출물 검사)이었다. [PR #23](https://github.com/yurowa90/researchtrace/pull/23) 최종 HEAD `4ab7296`의 [필수 CI `37455527668`](https://github.com/yurowa90/researchtrace/actions/runs/37455527668) SUCCESS 후 `f089ec2`로 main에 병합했다(2026-10-06 11:32 UTC). E-0~E-7은 병합·가상 검증 완료이며 E-8 실자료 표본 검수·E-9 운영 배포는 미실행이다. [검토·수정 기록](OPUS_EXTRACTION_REVIEW.md)을 따른다. 이전 `07ca405` CI·최종 검토 대기 기록은 과거 상태다.

**테스트 명부 교체 PR #25:** 교체 제품 `fdca029`는 공식 Opus 수정 재검토 2회 PASS이며, 기존 재조회 실패의 CSV 초안 유실 LOW 1건은 후속으로 남겼다. 독립 CSV 선 회귀 `dd08e7c` 5/5 RED 뒤 신규 5/5·인접 36/36 화면 검사를 통과했다. 제품 `fdca029`의 전체 릴리스는 exit 0(서버 1472/1472·화면 103/103·정적 검사·3종 빌드·학교 산출물 검사)이다. PR #25 병합 뒤 2026-10-07 설치·배포·지정 1건의 실제 교체를 완료했다. PDF 연결 25/25건을 확인했다. 2026-10-09 변경 후 백업 complete·81/81을 확인했고 별도 복구 complete·새 인증 파일 authRehearsed=true·maintenance=false를 확인했다. 최초 검토→반례→수정·재검토 이력과 잔여 한계는 [교체 기록](LEGACY_STUDENT_REPLACEMENT.md)을 따른다.

**당일 메타데이터 확인 (2026-10-06):** 지정한 한 학급의 Drive PDF 25개를 메타데이터만 재조회했다. 파일 크기는 685,117~851,231바이트로 모두 1MB 미만이다. 원문·글자층·지원 서식·추출 성공을 확인한 결과는 아니다. 운영 PDF 연결은 24/25건 그대로이며 테스트 명부의 교체와 25번째 연결, 실제 역할별 열람 검증, 가져온 PDF를 포함한 새 백업·복구 검증이 남았다. 사용자 테스트 항목 확인은 완료됐고 운영 로그인·후속 실행 결과는 별도로 기록한다.

**당시 운영 인계 (2026-10-05):** 3-3a [PR #21](https://github.com/yurowa90/researchtrace/pull/21)은 최종 HEAD `aecbc76`의 [전체 CI](https://github.com/yurowa90/researchtrace/actions/runs/37249716152) 성공 후 `94b3aa2`로 병합했다. 이후 승인된 설치·Google Worker 배포·커밋과 지정한 한 학급의 실제 가져오기·검증을 `codex/3-4-class-validation`에서 진행한다. 설치물 6개 재조회 일치·두 setup 완료·기존 웹 앱 버전 2 갱신·Worker 100% 활성화·관리자 로그인을 확인했다. **백업과 별도 복구 연습 완료, 같은 탐색 재개 후 PDF 25건·신규 명부 24명 등록 완료.** 기존 명부 이름 불일치 1건은 사용자가 테스트 계정임을 확인했으나 안전한 계정 교체 경로가 없어 보류했다. 표본·20건·3건 처리 후 전체 목록을 재조회해 **PDF 연결 24건·보류 1건**을 확인했다. 관리자 학생 상세에 PDF 등록 1건과 파일 메타데이터가 표시된 화면을 확인했다. PDF 다운로드 내용·실제 역할별 열람·가져온 PDF를 포함하는 새 백업은 미확인이다. 자동 내용 분석은 E-0~E-7의 PR #23 병합·가상 검증을 마쳤으며 운영에는 미반영이다. Google 결과 응답의 302 거부·404·55초 timeout 이력이 있고, 같은 작업 재개는 성공했으나 간헐 실패·지연은 해결되지 않았다. 해당 운영 재개에서는 앱 코드나 배포를 추가 변경하지 않았다. 상세는 [한 학급 운영 검증](CLASS_VALIDATION.md)을 따른다. 아래의 미승인·미배포·실제 연결 미실행 기록은 해당 날짜의 과거 상태다.

**추출 개발 당시 인계 (2026-10-05, 제품 `1c589f7` 동결):** 성적 그래프·세특 분석까지 연결할 E-0~E-7 개발은 [통합 완료 기준](PDF_EXTRACTION_DELIVERY.md)을 따른다. `codex/pdf-record-analysis`는 main `94b3aa2`에서 시작하고 운영 기록 PR #22 병합 `29c51ed`를 fast-forward로 반영했다. 사용자가 “해 너가 이어서 계속해”라고 승인해 Astra 독립 선 테스트 → 실패 확인·커밋 → Sol 구현으로 진행한다. 공식 Claude Code 구독 인증(`claude.ai`/`firstParty`/`max`)·주간 사용량 100%·사용량 크레딧 꺼짐을 확인한 시점에는 모델 호출을 하지 않았다. 당시 표시된 초기화는 10월 9일 05:59 Asia/Seoul이며, 당시 Opus 최종 검토는 한도 회복 후 수행할 예정이었다. 현재 검토·병합 결과는 위 2026-10-06 인계가 정본이다.

- **선 테스트 `9afb47a`:** 독립 저장·수치 계약을 고정했다. 최초 저장 10건 중 5건 실패·5건 통과였으며 실패 5건은 행동상 RED다. 수치 모듈 부재로 인한 import 실패는 행동상 RED와 구분한다.
- **브라우저 자산 `cdf0c94`:** PDF.js 6.3.289를 고정하고 같은 origin의 정적 자산을 준비했다. 해시·라이선스 검사 1건 통과. 파서·관리자 화면의 통합 성공을 뜻하지 않는다.
- **파서 선 테스트·가상 자료 `60ab5ba`:** 독립 파서 44건, 수동 좌표 코퍼스·golden, 2015·2022 합성 PDF를 고정했다. 두 PDF는 각 3쪽·91,247/93,856바이트다. 로컬 AppleSDGothicNeo 존재 확인 후 임베드·한글 시각 검증을 수행했다. 실제 자료는 사용하지 않았다. 당시 `parse.ts`가 없는 상태의 import 실패는 행동상 RED가 아니다. 이후 구현·실행 결과는 아래 `30d4f4d` 기록을 따른다. 재생성 환경은 [fixture 안내](../tests/fixtures/record-extract/README.md)를 따른다.
- **백엔드 `a3bffd0`:** E-3·E-4·E-7의 v1/v2 호환, 출처·명부·파일 판본 검증, CSV 손실 동의, 복원·철회 감사, 근거·지도 상태를 구현했다. 총괄의 서비스·백업·근거·지도 등 6개 파일 재검사는 67/67, 구현 담당 관련 7개 파일 검사는 94/94와 typecheck·ESLint 통과다. 범위가 겹치므로 검사 수를 합산하지 않는다. 백업 2/2는 기존 허용 패턴의 기준선이며 억지로 실패시킨 RED가 아니다.
- **순수 파서·진단 `30d4f4d`:** 구현 4개 파일의 고정 검사 52/52와 합성 PDF의 PDF.js → 파서 → golden 비교 1/1 통과. 2015·2022 성적·출결·활동 7건과 금지 정보 카나리 비포함을 확인했다. 실제 학생 자료 검수가 아니다.
- **백엔드 회귀 보완 `652cf78`:** 앞선 D1 조회 상한·감사 시각 회귀 5건을 모두 해결했다. 조회를 100키 단위로 나누고 서버 ISO 감사 시각과 재시도 시 동일 시각 보존을 반영했다. 관련 72/72·당시 서버 전체 1326/1326 통과. 이는 아래 신규 회귀를 추가하기 전 기준선이며 현재 전체 통과 결과가 아니다.
- **변이 회귀 `d9ca9f1` → `2be4a1c`:** 읽기 전용 변이 감사에서 발견한 계속 쪽 학생명·분리 영역·미지 과목 오귀속·본문 신원 처리의 레이아웃 4/4 RED를 `2be4a1c`에서 해결했다. 당시 3 RED·2 PASS였던 브라우저 어댑터 보호 검사도 현재 5/5 통과했다.
- **어댑터·UI `906ba9d`:** 관리자 검수·저장, 교사 그래프·활동, 복원·철회 연결을 포함한 8개 파일을 구현·커밋했다. 앞선 작업본에서 추출 단위 89/89와 합성 PDF → 관리자 검수·저장 → 교사 그래프 2.43·활동 7건 → 복원·철회 등 대상 브라우저 5/5를 통과했다. 1440px·390px 화면의 가로 넘침 0, 한글·그래프 렌더링을 확인했다. 이후 취소 후 digest 비동기 POST·출결 학년 변경 확인 경로의 독립 선 회귀 `82ad817` 2건 RED를 수정해 대상 화면 7/7을 통과했다. 실제 학생 자료 결과가 아니다.
- **첫 전체 릴리스 검사 (제품 `906ba9d`):** `check:release` exit 0. 서버 1335/1335·화면 78/78, lint·format·typecheck, 레거시/Google/D1 빌드와 Google/D1 산출물 검사 2개를 통과했다. 아래 렌더 경합 선 회귀 추가 전의 검사 결과다.
- **마지막 렌더 경합 `a468c7e` → `1c589f7`:** 원문 쪽을 빠르게 바꿀 때 생기는 렌더 경합을 Astra 독립 선 회귀 1건 RED로 고정했다. Sol 용량 오류로 총괄이 `browser.ts`를 최소 보완했고 제품 `1c589f7`로 커밋했다. 다른 API·모델을 대체 호출하지 않았다. 대상 추출 브라우저 8/8 통과, Astra의 해당 diff 읽기 보조 검토에서 차단 결함 없음. 이 보조 검토는 공식 Opus 최종 검토를 뜻하지 않는다.
- **최종 전체 릴리스 검사 (제품 `1c589f7`):** 마지막 렌더 경합 수정 뒤 `check:release` exit 0. 서버 1335/1335·전체 브라우저 79/79, lint·format·typecheck, 레거시/Google/D1 빌드와 Google/D1 산출물 검사 2개를 모두 통과했다. 검사 로그는 로컬 `/tmp/trace-extraction-release-final.log`에 있다. 첫 검사 78/78과 더 앞선 서버 1326/1326은 당시 결과로 보존하며 최종 검사 수와 합산하지 않는다.
- **당시 후속 경계:** E-0~E-7의 로컬 구현·당시 전체 검사는 완료했다. 당시 Opus 한도 회복·최종 검토 대기는 현재 PR #23의 검토·병합 완료 기록으로 대체됐다. 당시 E-8 실자료 표본 검수·E-9 운영 배포는 미실행이었다. 현재 배포·검증 상태는 위 2026-10-07 운영 인계를 따른다. 지원은 1MB 미만 글자층 PDF의 등록 서식으로 제한하며 OCR은 하지 않고 오류 행 제외 후 부분 반영 확장은 보류한다.

**당시 보류된 실제 테스트 명부 교체 (2026-10-06 이력):** 사용자가 이름 불일치 기존 명부를 테스트 항목이라고 확인하고 Drive 학생으로 교체하도록 요청했으며 이 확인은 완료됐다. 단순 이름 정정은 이메일·기존 자료를 유지하므로 별도 신원 교체 경로를 PR #25에서 구현·보완했다. 이 기록 시점에는 공식 수정 재검토 PASS·지적 0건 뒤 통합 전체 검사 중이었으며 실제 계정·명부·마지막 PDF는 변경하지 않았다. 과거 화면의 기록·PDF·검토 자료 0건 표시는 전체 과거 이력 부재를 증명하지 않는다. 이후 운영 교체는 권한·계정 연결·자료·별칭을 다시 검사하고 새 신원과 이전 이력을 분리했다. 현재 설치·배포·교체·PDF 연결 결과는 [2026-10-07 운영 정본](CLASS_VALIDATION.md#2026-10-07-설치배포명부-교체-결과)을 따른다.

**현재 협업 인계:** [PR #17](https://github.com/yurowa90/researchtrace/pull/17)은 2026-10-02 사용자 승인과 최종 CI 통과 뒤 `13a30c7`로 `main`에 병합됐다. **Codex 총괄·Sol/Astra 작업 배정·Opus 5.5 독립 검토**가 현재 규칙이다. 기존 Claude 총괄 지시는 새 작업에 적용하지 않는다. 3-1은 이 커밋에서 분기해 소스 구현·검토·최종 CI를 마친 뒤 [PR #18](https://github.com/yurowa90/researchtrace/pull/18)에서 `748c416`로 main에 병합됐다. 2026-10-03 사용자 지시로 `main` 병합은 Codex 총괄이 필수 검토·차단 결함 해결·최종 HEAD 필수 CI 성공·민감정보 점검을 확인한 뒤 PR을 통해 자체 판단하며 추가 사용자 승인 요청은 필요 없다. `main` 직접 push·강제 병합·보호 규칙 우회는 하지 않는다. 배포·Worker 비밀값·실제 학생 자료·결제는 계속 별도 승인 대상이다. 3-2·3-3은 공식 Opus API·UI·통합 검토와 수정 재검토 PASS, 수정 후 전체 로컬 검사 서버1245·화면67 통과다. 3-2는 최종 HEAD `d9b6c02`의 CI `37173980489` SUCCESS 후 PR #19를 `34ffd87`로 병합했다. 3-3 PR #20은 최종 HEAD `21bc0ac` CI `37174536290` SUCCESS 후 `ad05ae0`으로 main에 병합했다. 최종 병합 SHA·시각은 PR 정본에서 확인한다.

- **3-3a 복구 보완 (2026-10-05, 코드·독립 검토·로컬 검증 완료 / 운영 전):** [PR #21](https://github.com/yurowa90/researchtrace/pull/21) · 제품 커밋 `b9737c7`. 최신 main `ad05ae0`에서 `codex/3-3a-import-recovery`로 분기했다. Sol은 가져오기 TSX, Astra는 브라우저 회귀, 총괄은 배포 문서·검증·독립 검토·PR을 담당한다. 기존 API만 사용하고 인증·스키마·저장소는 변경하지 않는다. 충돌 후 탐색 복구, folderUnknown exact 대상 제한, 이미 연결된 파일 설명, 확정 해제 실패 뒤 상태 재확인이 범위다. 선 회귀 4건 모두 의도한 실패를 확인해 `d5928cb`로 기록했다. 배포 자료와 현재 Google/D1 산출물 구분은 [배포 후보 준비](IMPORT_RELEASE_PREPARATION.md)에 정리한다. 설치·배포·비밀값·실자료 작업은 하지 않았다.
  - 공식 `claude-opus-5-5`/medium 새 세션 첫 검토와 수정 재검토 1회 모두 PASS, 차단 결함 없음. 첫 검토의 maintenance 반환 확인 조건은 `publicDirectory` 코드와 실제 가상 서비스 브라우저 성공으로 해결했다. 실행 CLI는 `--version` 2.1.287, 별도 TUI 2.1.289로 표시됐으며 각각 구분해 기록했다. 구독 Max/firstParty·추가 사용량 꺼짐을 확인했다. 계정 전체 `/usage`는 세션10%→11%·주간97%→97%이며 작업 전용 소비량으로 환산하지 않는다. 공식 응답의 입력·캐시 생성·출력 토큰과 모델 ID, 입력 해시는 Git 제외 `work/agent-review-3-3a-20261005/`에 남겼다.
  - 첫 UI 보완에서 전체 `check:release` exit 0: 서버1245/1245·화면70/70, lint·format·typecheck, 레거시/Google/D1 빌드와 산출물 검사. 추가 검토 수정 후 관련 화면15/15·lint·typecheck·대상format, Google 재빌드·산출물·Wrangler dry-run exit 0. 최초 대상 검사 1건 실패는 설정 변경 후 취소된 작업의 status 조회에도 원래 설정 일치가 필요한 테스트 계약을 바로잡아 해결했다. 최종 HEAD 전체 CI와 병합은 항목 PR이 정본이다.
  - 추가로 연결 사용 불가 응답에서 기존 탐색 번호 보존, 탐색 완료 후 목록409는 목록만 새로 조회, 졸업생 해제 재확인의 관리자 archive 조회를 검증했다. 재검토가 남긴 비차단 안내·입력형 강화 항목은 [가져오기 설계 §8](STUDENT_FILE_IMPORT.md)에 명시했다. 개인화 설치 패키지는 만들거나 조회하지 않았다.

- **2026-10-04 검토 기록:** 공식 Claude Code 2.1.289·실제 `claude-opus-5-5`/high·빈 도구/MCP·새 세션으로 API/UI/통합 첫 검토 및 API와 UI/통합 수정 재검토 1회를 수행했다. 최초 큰 API 입력의 시간 초과는 검토 완료로 세지 않았다. 검토 입력·응답·해시·사용량·RED/GREEN 로그는 Git 제외 `work/agent-review-resume-20261004/`에 보관한다. 시작/종료 별도 `/usage`는 계정 전체 세션28%→86%·주간71%→78%, 추가 사용량 크레딧 꺼짐이었다. 수치 차이를 이번 작업만의 소비량으로 환산하지 않는다. API·유료 대체와 실제 학생 자료 전송은 없었다. 재검토가 남긴 복구 안내·문구 개선은 [가져오기 설계 §8](STUDENT_FILE_IMPORT.md)의 후속 목록으로 남겼으며 차단 결함 없음과 모든 기능 결함 없음은 다르다.

- **3-3 관리자 가져오기 UI (2026-10-04, Opus 재검토 PASS / 전체 로컬 검사 통과)**: 사용자 추가 승인으로 Opus 한도 대기 중 후속 한 단계만 진행한다. 동결 부모 [초안 PR #19](https://github.com/yurowa90/researchtrace/pull/19) HEAD `3cde7ca` → `codex/3-3-student-file-ui`, [초안 PR #20](https://github.com/yurowa90/researchtrace/pull/20)(base `codex/3-2-student-file-api`). 제품 커밋은 DTO `d5d5a41`·UI `0c415fa`다. 부모는 [CI `37125220644`](https://github.com/yurowa90/researchtrace/actions/runs/37125220644) SUCCESS였으며 이는 첫 독립 검토 전 동결 부모의 기록이다. 정해진 API의 관리자 화면·탐색/미리보기·선택/확인·순차 가져오기/해제·권한/상태 표시가 범위다. 기존 API 소비에 필요한 최소 DTO 누락 보완은 자식 diff에 명시하고 API·통합 검토에 포함한다. 인증·스키마·저장소 재설계와 새 ★ 선 테스트 생략을 포함하지 않는다.
  - **현재 검토·수정:** 2026-10-04 공식 Opus 5.5의 API·UI·통합 독립 검토와 수정 재검토 1회에서 API 및 UI/통합 모두 PASS를 받았다. 수정 후 `check:release` exit 0(서버 1245/1245, 화면 67/67, 엄격 lint·format·typecheck, 3종 빌드·Google/D1 산출물 검사)을 확인했다. 최종 HEAD CI와 PR 병합은 아래 링크에서 확인한다. 자식은 capabilities의 activeScan으로 새로고침 후 탐색 상태를 복구하고 canResume=false이면 재개 없이 취소만 허용한다. directoryRevision DTO, 졸업/다른 학생에게 이미 연결된 원본의 선택 제외, 큐 명시적 중단·확정 실패와 결과 불명 오류 구분, 최대 20건과 같은 학생의 여러 PDF 별도 확인을 보완한다. 백엔드 대상 99개·화면 회귀 12개를 통과했다. 처음 화면 3건 실패는 버튼 숨김·상태 설명 추가에 맞춘 선택자 수정으로 해결했다. 전체 검사 중 상태 reason의 문자열 타입 오류 1건은 `SOURCE_IMPORTED` 코드로 고친 뒤 위 전체 검사를 다시 통과했다. 가상 900명 list44/import46 fetch는 전송 모방 결과다. 한 번에 최대 20건은 시제품 가드이며 실제 Google quota·CPU·실행 시간 통과를 보장하지 않는다. 실제 Google 검증·설치·배포·실자료는 미실행이고 3-4는 아직 승인하지 않았다.
  - **검토 전 구현·검사·인계 (2026-10-03)**: Sol이 제품 UI, Astra가 상태 처리·테스트, 총괄이 DTO와 버튼 지원 여부를 보완해 UI 구현을 마쳤다. 새 브라우저 **8/8**, DTO **3/3**(선 실행1통과2실패), import 회귀 **90/90** 통과. 가상 스크린샷을 확인했으며 실제 앱 반영은 하지 않았다. 최종 `fnm` 지정 Node의 `pnpm check:release` **exit 0**: 서버 **1221/1221**, 브라우저 **63/63**, 엄격 lint·format·typecheck, 레거시/Google/D1 빌드·Google/D1 산출물 검사 모두 통과했다. 1차 옛 auth mock의 경로 단언으로 발생한 unhandled event·파일 실패는 수정 후 해결했다. 모바일 표 가로 넘침 검사 포함 학교 브라우저 **55/55**도 별도 통과했고 가상 캡처 6장을 생성하고 그중 5장을 직접 확인했다. Google/D1 Wrangler dry-run은 각각 **exit 0**이며 실제 배포는 하지 않았다. 개인화된 비공개 패키지는 생성하거나 조회하지 않았고 기존 가상 서버 테스트의 6파일/SHA manifest 검사만 통과했다. [초안 PR #20](https://github.com/yurowa90/researchtrace/pull/20)을 부모 브랜치 기준 draft로 공유했다. 최종 HEAD CI 결과는 [PR #20 Checks](https://github.com/yurowa90/researchtrace/pull/20/checks)를 정본으로 확인하며 문서의 로컬 검사 수치와 구분한다. 이후 첫 독립 검토를 완료했고 현재는 수정·최종 재검토 단계다. 위 검토 전 검사 수치를 수정 후 성공으로 사용하지 않는다. 부모 수정을 강제 push 없이 반영하며 부모 PR 먼저 병합 → 자식 main retarget·검사/최종 CI 갱신 → 총괄 판단 병합 순서를 지킨다. 실제 설치·배포·실학생 자료·결제는 별도 승인이다.

  - **해제 버튼 지원 여부:** D1에서 capabilities가 false일 때 PDF 연결 해제 버튼을 숨기는 provider를 추가했다. 탭당 1회 조회하고 미리보기 권한에서 노출을 막는다. 인증·스키마·저장 구조를 재설계하거나 역할/예산 예외를 추가하지 않았다.
  - **관리자 목록 DTO 보완:** 기존 목록 응답에 import 필수 fingerprint가 빠진 계약 결함을 확인했다. `StudentFileSourceResult`의 각 항목에 `source {fingerprint, name, path, bytes}`를 반환하도록 최소 보완하며 내부 root/config/pathIds·권한·저장 구조는 바꾸지 않는다. 가상 회귀 `tests/trace-student-import-view` 3건은 1pass/2fail → 3pass다. 동결 부모는 유지하고 자식 API·통합 독립 검토에 포함한다. UI·전체 검사 완료 근거로 사용하지 않는다.

- **3-2 학생부 가져오기 API (2026-10-04, main 병합 `34ffd87` / 운영 전)**: `main 748c416` → `codex/3-2-student-file-api`. 담당은 Codex 총괄·Sol 구현·Astra 설계·공식 Opus 선 테스트/독립 검토다. 범위는 관리자 API 연결, 가져오기·해제, 백업·복구 후 중복 방지와 권한 거부 테스트다. 완료 기준은 관리자 전용 API와 학생별 첨부/해제, 복구 후 재가져오기 중복 거부, 권한 경계의 선 테스트·구현·회귀 검증이다.
  - **현재 검토·수정:** 2026-10-04 공식 Opus 5.5의 API·UI·통합 독립 검토와 수정 재검토 1회에서 API 및 UI/통합 모두 PASS를 받았다. 수정 후 `check:release` exit 0(서버 1245/1245, 화면 67/67, 엄격 lint·format·typecheck, 3종 빌드·Google/D1 산출물 검사)을 확인했다. 최종 HEAD CI와 PR 병합은 아래 링크에서 확인한다. 부모의 수동 연결에서 exact 후보를 다른 학생에게 연결하는 경로와 Conflict 분류를 보완했고 관련 257개 검사를 통과했다. 일반 직접 업로드도 사본을 보존하는 논리 해제를 명시적으로 허용한다. folderUnknown은 서버의 exact 계약에 포함하지만 UI는 수동 확인을 요구한다. route·회귀 테스트·source 비노출 권한 검사는 이미 존재하며 새로 없는 것으로 취급하지 않는다. 수정 후 CI는 [PR #19 Checks](https://github.com/yurowa90/researchtrace/pull/19/checks)를 확인한다.
  - **선 테스트 제안 수령**: 공식 Claude Code print 새 세션의 실제 `claude-opus-5-5`/medium 호출은 exit 0, 99.91초, 입력 73,924바이트로 완료했다. 핵심 사례 20개의 단위 테스트 코드를 제안했고, Codex 총괄이 제안 오류를 분류한 뒤 Sol에 테스트 작성을 배정했다. 선 테스트 제안과 구현 후 코드 검토는 블라인드 연구 감사가 아니다.
  - **선 테스트 RED (`2659bd8`)**: 테스트 5개 파일만 커밋했다. 총괄 직접 실행의 최종 결과는 **161개 중 78개 통과·83개 실패(exit 1)**다. 신규 서비스/API/GoogleStore 경로 부재, backend version 2·list 100 상한·직접 업로드에서 43자 Drive 사본 ID를 거부하는 방어 미구현으로 실패했다. ESLint 경고의 if/else 보완 뒤 strict lint·Prettier·문법·diff 검사는 통과했다. 기존 백업 하네스의 가상 `ready → backupCandidate → activate`도 총괄이 직접 확인했으며 실제 Google 검증이 아니다.
  - **추가 호출 예산 선 테스트 (`4634f9e`)**: 총괄이 `tests/trace-student-import-budget.test.mjs` 2건을 별도로 작성·커밋했다. 실제 route에 가상 학생 900명·source 900개를 넣고 Google POST의 302와 ContentService GET을 모방해, source 전체 9페이지·성공 응답·fetch 50회 이하를 단언한다. 구현 전 미구현 route로 **2건 RED**이며 위 161개 결과와 합산하지 않는다. 2026-10-03 총괄이 [공식 Workers 제한](https://developers.cloudflare.com/workers/platform/limits/)에서 Free 외부 요청 50회와 리다이렉트 각 hop의 포함을 확인했다. 가상 전송 계수 테스트이며 실제 Google quota·CPU·지연은 미검증이다.
  - **제품 구현·로컬 검증 완료 (`3b988b2`)**: 관리자용 평면 action API·4000바이트 제한·version 2·전체 완료 scan 분류/snapshot guard·감사와 백업에 보존되는 영수증·사본을 남기는 논리 해제·직접 업로드 UUID 경계를 구현했다. Sol 대상·인접 회귀 **415/415**, 최신 복구 사본 ID 유지 검사 **1/1**을 통과했다. 총괄의 `8e330aa` 추가 2건은 구현 중 처음부터 GREEN인 회귀이며 선 테스트 RED로 집계하지 않는다. size/bytes 충돌 2건은 RED 후 GREEN을 확인했다. source 복구 행이 없어도 첨부를 기준으로 중복을 막고, 복구 → 해제 → 재연결 때 기존 indexed driveId를 유지하는 것을 가상 하네스로 확인했다.
  - **전체 로컬 검사**: 총괄 `pnpm check:release` **exit 0**. Git 제외 `work/agent-review-3-2-20261003/release.log`에서 서버 **1218/1218**, 화면 **55/55**, strict lint·format·typecheck, 레거시/Google/D1 빌드·두 학교 산출물 검사 완료를 확인했다. 이는 실제 Google·운영 배포 검사가 아니다.
  - **가상 호출 예산·제한**: 900명·900개 source에서 list **22 RPC/44 fetch**, import **23 RPC/46 fetch**를 확인했다. Google POST 302/ContentService GET을 모방한 결과이며 실제 quota·CPU·지연은 미검증이다. 900개를 넘는 추가 행·리다이렉트 hop·재시도는 이 예산을 늘릴 수 있어 50회 이하를 보장하지 않는다. source 전체 완료 scan 분류와 backend 페이지 상한 100·기본 25는 별개다.

  - **인증·사용량**: 공식 상태는 `claude.ai`·firstParty·Max, API override 존재 없음, 추가 사용량 크레딧 꺼짐이었다. 계정 전체 사용량은 시작/종료 세션 80%→85%·주간 64%→65%이며 차이를 이번 호출의 비용이나 소비량으로 환산하지 않는다.
  - **검토 전 한도 대기 기록 (2026-10-03 21:57 KST, 현재는 첫 검토 완료)**: 당시 공식 `/usage`는 세션 100% 사용·주간 67% 사용, 세션 reset 2026-10-04 00:19 KST를 표시했다. 당시 선 테스트 호출은 완료했지만 제품 검토는 호출 전 한도 대기였다. API·유료·다른 모델로 우회하지 않는다. 제품 `3b988b2`의 검토 입력을 준비했으며 정확한 크기·해시는 검토 manifest를 정본으로 확인한다. 이는 검토 호출이나 통과가 아니다. 소스·전체 로컬 검사는 완료했고 [초안 PR #19](https://github.com/yurowa90/researchtrace/pull/19)로 원격 공유했다. PR 최종 HEAD `3cde7ca`의 [필수 CI `37125220644`](https://github.com/yurowa90/researchtrace/actions/runs/37125220644)는 SUCCESS다. 코드 변경 뒤에는 새 HEAD 결과를 확인한다. 당시에는 draft로 남겼다. 이후 API 수정 재검토와 최종 CI를 마치고 PR #19를 병합했다. 사용자 승인으로 3-3 UI는 동결 부모의 별도 후속 한 단계에서 로컬 구현·검증을 마치고 당시 독립 검토를 기다렸다. 당시의 순서는 범위별 수정·재검토 → 최종 CI·부모 병합 → 자식 main retarget·최종 CI → 총괄 판단 병합이었다. main 병합 승인을 추가로 묻는 대기는 아니다.
  - **현재 범위**: 3-1의 성공 결과를 3-2 검증으로 사용하지 않는다. API 구현 지시 계약은 [가져오기 설계](STUDENT_FILE_IMPORT.md) §8의 3-2를 따르며 제품 `3b988b2`의 소스·가상 로컬 검증 상태를 반영했다. 구현·가상 통합 검증 대상은 실제 GoogleStore와 서명된 Apps Script 하네스이며 `MemoryStore.copySource` 구현을 포함하지 않는다. GET list는 현재 완료 scan 전체를 분류하며 backend 페이지 limit 100·기본 25와 구분한다. 복구 blob 바이트 읽기·백업 보관 original-name 호환을 보완했고 size/bytes 충돌 거부·복구 후 사본 ID 유지 검사를 통과했다. 백업 이후 detach 기록까지 복구가 보장한다고 가정하지 않는다. 3-3 관리자 화면은 위 승인 범위로 별도 진행하며 배포·Worker 비밀값·실학생 자료·결제는 별도 승인 대상이다.

- **3-1 학생부 Drive 백엔드 ([PR #18](https://github.com/yurowa90/researchtrace/pull/18), 2026-10-03, main 병합 완료 `748c416` / 운영 설치 전)**: `main 13a30c7` → `codex/3-1-student-files`. Codex 총괄, Sol 구현, Astra 설계 검토, 공식 Claude Opus 5.5 선 테스트·독립 검토 절차를 적용했다. 선 테스트 `09aaee9`는 16개 중 13개가 미구현 RPC·설정 검사·패키지 개수로 실패하고 기존 3개는 통과했다. 구현 `f8eb28e`와 보완 `ac6aee1`·`34ea002`는 관리자 전용 capabilities/scan/list/copy, 소유자 전용 원본·조상과 TRACE 경계, 파일·폴더 변경 감지, 결정적 PDF 사본·해시 검증, 재시도·취소와 패키지 6파일을 포함한다. 원본과 학생 문서는 변경하지 않는다.
  - **승인된 추가 보완 완료 (`a778b11`)**: 2026-10-03 사용자가 승인한 3건과 Opus 재검토 1회를 진행했다. 학생 전용 메타데이터 HTTP 404는 `MISSING_FILE`로 분류하고 capabilities는 사용 불가를 반환한다. 429·5xx는 `GOOGLE_ERROR`를 유지하며 공통 자료실 래퍼는 변경하지 않았다. 잘못된 큐·프레임은 Drive I/O·진행 상태 변경 전에 `INVALID_STATE`로 거부한다. 여러 프레임 검사는 고정 시계로 바꾸고 별도 deadline 종료 검사를 유지했다. 수정 전 404 오류와 `[null]` 큐의 100ms VM 시간 초과를 재현한 뒤 수정했다.
  - **앞선 로컬 검증 (`a778b11`)**: 대상 **31/31**, 관련 회귀 **154/154**. `pnpm check:release` 전체 명령 **exit 0**: 서버 **1082/1082**, 화면 **55/55**, lint·format·typecheck, 레거시/Google/D1 빌드, Google/D1 산출물 검사. Opus 뒤의 변경은 404 테스트가 정확히 `MISSING_FILE`만 받도록 단언을 좁힌 것뿐이며 대상 31개·ESLint·포맷을 다시 통과했다. 제품 코드는 Opus 제공본과 같다. 전체 원격 CI는 PR의 최종 HEAD Checks를 기준으로 확인한다. 앞선 `34ea002`·`440ff06`의 서버1079·화면55 결과와 구분한다.
  - **앞선 독립 검토·범위 (`a778b11`)**: 최초 검토·재검토 2회 뒤 승인받은 추가 검토 1회는 `claude-opus-5-5`/medium, 공식 Claude Code 2.1.288, 새 세션·빈 도구/MCP·safe mode로 실행했고 응답 모델 ID를 확인했다. 약 78초, 제공 코드·harness·테스트 8개와 diff 범위의 코드 검토이며 블라인드 연구 감사가 아니다. **승인된 3건에 차단 결함 없음**으로 판정했다. HTTP 404 단언 보완 1건은 반영했다. `singleFrameStep`의 deadline 전 시계 호출 추가가 테스트를 바꾼다는 의견은 0·1·2회 삽입 가상 실험에서 재현되지 않았다.
  - **마지막 두 거부 가드 완료 (2026-10-03, 제품 코드 `2e2baa1`)**: 학생 전용 메타데이터의 HTTP 200 본문은 JSON 파싱 성공·객체 형태·요청 파일 ID와 정확한 일치를 검사한다. 실행 중 작업의 stage, done(0 이상 정수), markRow(2 이상 정수)는 Drive I/O 전에 검사하며 잘못된 상태를 즉시 거부한다. 취소 동작은 유지한다. 선 테스트 `835a97f`의 49개 중 4개 통과·45개 실패를 확인한 뒤 구현했고, 대상 49개와 인접 회귀를 합친 **203/203**을 통과했다.
  - **최신 전체 로컬 검증**: `pnpm check:release` **exit 0**. Git 제외 `work/agent-review-3-1-final-guards-20261003/release.log`에서 서버 **1131/1131**, 화면 **55/55**, lint·format·typecheck, 레거시/Google/D1 빌드, Google/D1 산출물 검사 완료를 확인했다. 앞선 서버 1082개 결과와 구분한다. 실제 Google·운영 배포 검사는 아니다.
  - **최종 독립 검토·병합 판단**: 실제 `claude-opus-5-5`/medium 추가 검토 1회는 마지막 두 가드에 **PASS·차단 결함 없음**으로 판정했다. 문구 보완 2건(필수 CI 표현 통일, PR을 통한 `main` 병합·직접 push 금지)은 Codex 총괄이 반영했다. 검토의 V8 실행 가정은 `google/appsscript.json`의 `runtimeVersion: V8` 확인과 일치한다. PR 최종 HEAD의 [필수 CI `37121400478`](https://github.com/yurowa90/researchtrace/actions/runs/37121400478) SUCCESS 확인 후 Codex 총괄 판단으로 [PR #18](https://github.com/yurowa90/researchtrace/pull/18)을 `748c416`로 main에 병합했다. 병합 main의 [CI `37121920433`](https://github.com/yurowa90/researchtrace/actions/runs/37121920433)도 SUCCESS를 직접 확인했다. 추가 병합 승인 대기는 없다. 사후 조상 조회 중복 최적화는 범위 밖으로 남기며 실제 Sheets·Drive 검증은 미실행이다. 현재 소스 작업은 위 3-2 API 연결·중복 첨부 방지·해제다.
  - **인증·사용량 (`a778b11` 검토 시점 기록)**: 호출 직전 같은 셸·전용 디렉터리의 공식 상태 명령은 `claude.ai`·Max·firstParty였고 지정 API 키/토큰/provider 환경변수는 없었다. 별도 대화형 세션의 사용량은 시작 세션24%·주간57%, 종료 세션33%·주간58% 사용, 추가 사용량 크레딧 꺼짐이었다. 계정 전체 수치라 차이를 이 검토만의 소비로 계산하지 않는다. CLI 자동 갱신이 시작 대화형 2.1.287 → 실제 호출·종료 대화형 2.1.288 사이에 관측됐으며 호출 직전 인증을 다시 확인했다. 관리형/helper 전체 유효 구성은 unknown, 인증 파일은 열지 않았다. API·유료 대체를 사용하지 않았다.
  - **인계·운영 구분**: 최신 검토·검사 기록은 Git 제외 `work/agent-review-3-1-final-guards-20261003/`, 앞선 검토 원문·모델/usage·해시·로컬 로그는 `work/agent-review-3-1-approved-20261003/`, 이전 회차는 `work/agent-review-3-1-20261002/`에 보존한다. 실제 Drive·학생 자료·운영 설정은 조회하거나 변경하지 않았다. `year`는 최근 탐색 학년도이고, 사본 손상은 수동 복구하며, 탐색 상태·미첨부 고아 사본의 백업을 보장하지 않는다. 900개 폴더의 가상 규모 비교는 [학생부 가져오기](STUDENT_FILE_IMPORT.md) §8에 있으며 실제 성능 근거가 아니다. 이 문단은 3-1 종료 당시 기록이며 현재 3-2·3-3 상태는 위 최신 인계를 따른다. Apps Script 설치·Worker 배포·실자료 작업은 각각 별도 승인이다.

- **W-1 총괄 전환 (2026-10-02)**: Astra(`gpt-6-astra`, high)의 역할 설계 검토와 Sol(`gpt-6.1-sol`, high)의 문서 수정을 실제 실행했다. 이는 현재 대화 엔진을 자동 교체한 것이 아니다. 공식 `claude update`로 로컬 CLI를 2.1.278 → **2.1.287**로 갱신했다. 역할·양식·로드맵 문서 7개를 보완했으며 학교 앱 변경은 없다.
  - **Opus 검토**: 저장소 밖 전용 디렉터리에서 공식 `claude -p`, 명시 모델 `claude-opus-5-5`, medium, safe mode, 빈 도구·MCP 목록, 새 세션으로 최초 검토와 재검토 1회를 실행했다. 응답 JSON 두 건의 `modelUsage`에서 실제 모델 일치를 확인했다. 최초 5건(중간 3·낮음 2)을 수정했고 재검토는 차단 결함 없음으로 판정했다. 재검토가 남긴 기록·표현 보완 5건은 Codex가 반영해 문서 검사로 확인했으며 세 번째 모델 검토는 하지 않았다.
  - **인증·한도 증거**: 검토 호출과 같은 셸·전용 디렉터리의 `claude auth status`에서 `claude.ai`·Max·firstParty를 확인했다(재검토 직전 재확인). 지정 API 키·토큰·provider 환경변수는 없었다. 같은 디렉터리·모델·safe mode의 **별도 대화형 세션** 시작 화면은 Opus 5.5/medium·Claude Max를 표시했고, 검토 전후 `/usage`에서 잔여 한도와 추가 사용량 크레딧 꺼짐을 확인했다. 이는 `-p` 프로세스 자체의 `/status` 확인이 아니다. 관리형 설정·helper의 전체 유효 구성은 `unknown`이며 인증 파일은 열지 않았다. Codex도 공식 로그인·사용량 조회에서 ChatGPT 인증과 사용 가능 상태를 확인했다. 결제 설정을 바꾸거나 API로 대체하지 않았다.
  - **범위·기록**: `workflow_review`, `blind_status=not_performed`, 실제 연구 감사 아님. Opus가 제공 문서 밖 코드·CLI 설정·원문을 검증한 것은 아니다. 원본 입력·응답·해시·토큰 사용량·실행 시간은 Git 제외 `work/agent-review-w1-20261002/`에 보존했다(검토당 약 54초·49초). `costBasis=list` 가격표 산정값을 실제 결제액으로 보고하지 않는다. 링크·공백·추가 줄 민감정보 패턴 검사 통과. 기존 코드의 검사·CI는 아래 `5139734` 기록과 구분하며 `bdadb1a`의 [전체 CI](https://github.com/yurowa90/researchtrace/actions/runs/36988188677)는 통과했다. 사용자 main 반영 승인(2026-10-02)을 받았고, 마감 문서의 최종 CI와 병합 기록은 PR Checks에서 확인한다.

- **W-1 초기 구현 기록 (2026-10-02, `5139734` 시점)**: 아래는 총괄 전환 전의 검사 기록이며 역할·CLI 버전·인증과 사용량 확인 상태는 위 최신 기록으로 대체됐다. `codex/w1-research-review`에서 [연구·개발 협업 절차](AGENT_WORKFLOW.md)와 [지시·검토 양식](AGENT_TASK_TEMPLATES.md)을 추가했다. 당시에는 Claude의 작업 배정과 Codex의 주 구현 역할을 유지하면서 packet 검토와 원문 독립 감사를 구분했다. 공식 CLI 상태 조회로 Codex의 ChatGPT 인증과 Claude Code의 구독 인증을 확인했다(Codex 0.159.2, Claude Code 2.1.278). `scripts/prepare-research-audit.mjs`는 ID·상태만 읽어 세 종류 계획 파일을 만들며 원문·모델·네트워크를 호출하지 않는다. Node 24.19.0 / pnpm 11.25.0에서 가상 자료 검사 **10/10**, 전체 `pnpm lint`, 대상 Prettier, 문서 상대 링크·`git diff --check`가 통과했다. 별도 Codex 검토에서 차단 결함은 없었으며 중립 별칭 조건을 문서에 보강했다. **이 검토는 Claude 독립 연구 감사가 아니다.** 당시 모델 실호출·한도/추가 과금 설정·Claude 교차 검토·전체 앱 로컬 빌드/e2e는 미실행이었다. 이 커밋의 [GitHub CI](https://github.com/yurowa90/researchtrace/actions/runs/36952654822)는 통과했다. 이후 문서 변경의 CI·검토·병합과 구분한다. 앱 코드·운영 인증·비공개 설정·실제 자료에는 접근하거나 변경하지 않았다.

- **3-A 학생 아이디 로그인 (2026-10-01, 설계 [STUDENT_ID_LOGIN.md](STUDENT_ID_LOGIN.md))**: 3-A1~3-A6이 모두 `main`에 병합됐다(#9~#13 2026-09-27, #14 2026-10-01, `main` `119ae96`). 각 항목은 Claude가 선 테스트를 먼저 쓰고(3-A1·3-A4·3-A5는 별도 참조 구현으로 충족 확인) Codex가 구현했으며, Node 24.19.0 / pnpm 11.25.0 샌드박스 밖에서 `pnpm check:release`(3-A6 기준 서버 1037/1037, 브라우저 55/55)와 헤드리스 Chromium 화면 확인(1360px·390px)을 통과했다. **운영 배포는 아직 하지 않았다.** 학생 테스터까지 남은 순서: ① 계정 소유자가 Apps Script 세 파일(`SchoolStore.gs`·`SchoolBackup.gs`·`SchoolLibrary.gs`)을 설치 — 설치 파일은 Codex worktree의 Git 제외 `work/google-school-package-20260927/`(`Code.gs`·`appsscript.json`은 현재 설치본과 같음) → ② 관리자 화면 "점검과 백업"에서 백업·복구 검증으로 명부 불변식 확인 → ③ 운영 Worker 배포(학생 로그인 꺼짐, 아래 검토에 따라 ①·②보다 먼저 해도 된다) → ④ 관리자가 학생 묶음 등록·학급별 키 발급·쪽지 인쇄(실자료, **Apps Script 설치 뒤에만**) → ⑤ Worker 설정 `TRACE_STUDENT_LOGIN=id`(별도 승인). 뒤로 미룬 항목: 3-A7(옛 이메일 학생 경로 폐쇄), 3-A8(일괄 진급, 2027-01 말까지), 3-P(넘침 사본 정리, 학생 테스트 뒤).
- **3-A 배포 전 검토 (2026-10-01, 읽기 전용)**: `main` `119ae96`을 호환성·보안·무결성 세 관점에서 검토하고 발견마다 반박 검증을 붙였다. 가상 자료와 git의 옛 Apps Script 판(`ef689a6`)으로 재현했으며, 운영 설치본(09-20판)과 같은 규칙인지는 `work/`를 열지 않아 추정이다. 23건 모두 실제로 확인됐지만 **학생 로그인을 끈 배포를 막는 문제는 없었다.** 처리 시점별로 나누면 다음과 같다.
  - 순서 조건: 옛 Apps Script가 깔린 채 학생을 등록하거나 키를 발급하면 백업의 복구 검증이 `INVALID_STATE`로 멈춘다. 자료는 상하지 않고 새 `SchoolBackup.gs`를 설치하면 통과한다. 화면에는 막는 장치가 없으므로 위 ①·②를 마치기 전에 ④를 하지 않는다.
  - 당시 발견한 문제(현재 **#16 `fa5a529`에서 수정·병합 완료**): (a) 학급 키 발급 한 요청이 저장소를 `학생 수 + 6`회 호출한다. RPC 한 번이 fetch 두 번이므로 미발급 20명 이상인 반은 Workers Free의 요청당 하위 요청 50회를 넘어 실패한다(쓰기 전에 실패해 자료는 남지 않음, 요금제는 [배포 기록](CLOUDFLARE_START.md)의 '무료' 기준 추정). 현재 학생 읽기는 `getMany`로 묶였다. (b) 졸업 커밋이 학생 문서 revision 0일 때 `student/<id>` guard를 빼서, 같은 순간 저장된 첫 기록이 보관되지 않고 남는다(3-A3 회귀). 현재 revision 0 guard도 복원됐다. 관련 회귀 검사는 #16 기록을 따르며 운영 예행연습 성공을 뜻하지 않는다.
  - ⑤ 전에 고칠 것: 인증 전 요청에 전역·IP 단위 제한이 없어 저장소 할당량 소진과 새 기기 로그인 차단이 가능하다(설계의 잔여 위험). 저장소 오류 때 발급 아이디만 최소 대기 없이 503을 돌려준다. Google 최소 대기 2500ms가 RPC 3회보다 짧을 수 있다(실측 필요). 플래그를 다시 꺼도 기존 학생 세션은 최대 8시간 유효하므로 되돌리기 절차에 학급 재발급을 넣는다.
  - 뒤로 미룰 것(low): 직접 지정 키 색인 `custom-key/`가 D1 백업에 없다(Google 백업 포함 여부는 두 검토의 결론이 달라 재확인 필요). 옛 이메일 학생에게도 '로그인 잠금 해제' 버튼이 보이지만 Google 로그인 잠금은 풀리지 않는다. 옛 단건 등록·이메일 학생 학적 수정이 은퇴 학번을 검사하지 않는다. 설계 문서의 '관리자 쓰기 직전 `checkDirectory` 점검'이 구현돼 있지 않다. 자동 학급 그룹 이름을 바꾸면 그 반 등록이 `GROUP_CONFLICT`로 거부된다. 학적 수정 감사 기록에 이름·학번 변경 전후 값이 평문으로 남는다. 미신뢰 기기 로그인마다 신뢰 행이 쌓인다. 옛 영수증 digest가 키 없는 SHA-256이다(3-A 이전부터).
  - 되돌리기: 아이디 학생 계정이 생긴 뒤 Worker를 `a15c2ed0`으로 되돌리면 인증 복구 검증이 이메일 없는 계정을 거부한다. 단순 롤백은 ④ 이전까지만 안전하다.
  - 검토 원문은 Claude worktree의 Git 제외 `work/review-archive-20261001/`에 있다(이 컴퓨터에만 있음).
- **설계 기록 복원 (2026-10-01)**: 2026-09-26 설계 조사 결과 가운데 임시 폴더에만 있던 것을 문서로 옮겼다 — [Drive 학생부 가져오기](STUDENT_FILE_IMPORT.md)(3-1~3-5), [PDF 내용 자동 추출](PDF_EXTRACTION.md)(E단계), [넘침 사본 정리](OVERFLOW_CLEANUP.md)(3-P), [로그인 보안·법령 검토](LOGIN_SECURITY_REVIEW.md). 원본 조사 기록은 Claude worktree의 Git 제외 `work/design-archive-20260926/`에 보관한다(이 컴퓨터에만 있음).
- **작업 방식 (2026-10-01 당시 기록, 총괄 방식은 위 10-02 결정으로 대체)**: 당시 Codex는 `codex exec -m gpt-6.1-sol -c model_reasoning_effort="high"`로 실행했다. 현재는 [협업 절차](AGENT_WORKFLOW.md)에 따라 Sol/Astra를 배정한다. 비공개 설정(연결키 포함)은 Codex worktree의 Git 제외 `work/`에 있으며 모든 지시문에 열람 금지를 명시한다.
- **T-7a (2026-09-25, `codex/t7a-feedback-mode`)**: 의견 전용 `TRACE_FEEDBACK_MODE=open`과 중립 문구·별도 버전 `tester-feedback-0.1`을 로컬 구현했으며 배포 전이다. 파일·자료실 제한과 기존 버전은 교사 시험판에만 유지하고 학생 제출은 거부한다. Node 24.19.0 / pnpm 11.25.0에서 선 테스트·기존 의견 테스트 직접 실행 20/20, lint·format:check·typecheck·Google 학교 빌드·산출물 검사 통과, 두 모드의 저장 버전과 병용 우선순위도 가상 자료로 확인했다. 의견 모드 브라우저 검사 1건을 추가했으나 전체 test·test:e2e·브라우저 검사는 로컬 포트 제한에 따라 미실행이며 Claude의 샌드박스 밖 검토가 남아 있다.

PR #23 최종 HEAD CI·main 병합은 위 2026-10-06 기록으로 확정했다. PR #25는 제품 `fdca029`의 공식 두 번째 재검토 PASS·기존 CSV 초안 유실 LOW 1건 유지, 최종 HEAD 필수 CI 성공 후 `067fd98`로 병합됐다. 통합 검사와 2026-10-07 운영 반영은 위 기록을 따른다. 로컬 가상 검증·원격 CI·운영 배포·실자료 검수는 각각 구분한다.

## 1. 먼저 같은 코드에서 시작하기

| 항목 | 2026-09-25에 확인한 상태 |
|---|---|
| GitHub | `https://github.com/yurowa90/researchtrace` 비공개 저장소(2026-09-25 전환), `origin` 연결과 원격 조회 확인 |
| GitHub `main` | `ef689a6` — 2026-09-25 PR #1 squash 병합. 학교 코드·테스트·문서의 공동 작업 기준 |
| 이전 작업 브랜치 | `codex/researchtrace-stabilization`은 PR #1로 병합 완료. 새 작업은 최신 `main`에서 분기한다 |
| `main` worktree (Claude) | `~/Projects/researchtrace`. 병합본으로 동기화했고, 이전 미커밋 파일 6개는 로컬 전용 `backup/main-local-20260925`에 보존 |
| GitHub 공유 범위 | 이 작업본의 학교 코드·검사·설정·인계 문서를 함께 공유. 운영 배포·실자료 이전은 포함하지 않음 |

작업 전 다음 읽기 명령으로 실제 위치와 차이를 확인한다.

```sh
pwd
git rev-parse --show-toplevel
git branch --show-current
git status --short
git worktree list
git log -1 --oneline
git ls-remote --heads origin
```

`HEAD`가 같아도 미커밋 파일은 다를 수 있다. `app/school/portal.tsx`, `lib/trace/`, 이 문서가 없는 체크아웃은 현재 학교 작업본이 아니다. 새 worktree나 GitHub clone에는 기존 worktree의 미커밋 코드가 포함되지 않는다.

GitHub 공동 작업은 이 브랜치의 코드·필요 문서·테스트·빌드 설정을 함께 사용한다. README만 복사하면 연결된 새 파일들이 빠진다. 별도 `main` worktree의 미커밋 변경은 이번 공유에 합치지 않는다. 기존 `main` worktree의 사용자 변경을 강제로 덮어쓰지 않는다. 공유 기준 커밋이 생긴 뒤 각 개발자가 별도 브랜치/worktree로 나누고 PR에서 통합한다.

공개 전에는 커밋 후보의 실제 diff를 검사한다. 환경 예시는 가상 값이어야 하며 설치 도구·기존 운영 문서의 고정 계정/리소스 식별자도 검토 대상이다. 공개 준비 과정에서 소스·문서의 고정 운영 식별자를 점검하고 예시·비공개 설정 입력으로 바꾼다. 패턴 검사가 모든 개인정보나 비밀의 부재를 보장하지는 않는다. Git 제외 `work/`의 비공개 설정·학생 자료·로그·백업을 GitHub로 옮기지 않는다. Claude 측 GitHub 앱의 접근 권한은 이 저장소의 remote 설정만으로 확인되지 않는다.

## 2. 현재 실행 경로

| 경로 | 프론트엔드·API | 저장소와 구분 |
|---|---|---|
| Google 학교 | `app/school/`, `app/api/trace/`, Google 로그인·인증키 | `lib/trace/http.ts` → `GoogleStore` → 서명된 Apps Script RPC → Sheets/TRACE Drive. 학교 기본 빌드에는 D1/R2 바인딩 없음 |
| D1 후보 | 동일 학교 UI/API, 별도 Worker·설정 | `D1SchoolStore` + Drive 어댑터, `TRACE_SCHOOL_DB`. 로컬 빌드는 placeholder DB이며 실제 운영 전환은 보류 |
| Sites 레거시 | 기존 `app/` 포털, Sites 인증 | 기존 `lib/data.ts`, Drizzle/D1/R2 및 Google 전환 코드. 학교 모드의 인증·데이터 모델과 혼용 금지 |

Google 학교의 Worker 이름은 `researchtrace-school`, 격리된 시험판은 `researchtrace-school-d1-preview`다. 같은 Google 이메일을 사용해도 두 저장소의 계정·인증키·세션은 다르다. `TRACE_PILOT_MODE=teacher-review`의 파일 기능 제한은 별도이며 D1 자체의 모든 모드가 같은 제한이라는 뜻은 아니다.

## 3. 지금까지 확인된 상태

| 작업 | 상태와 증거 | 남은 범위 |
|---|---|---|
| 단일 학교 로그인 | 학교 ID·학교 비밀번호·역할 선택 제거, ‘인증키’ 문구. Google 학교 배포 기록 있음 | 권한 완화 없이 유지 |
| 다른 컴퓨터 로그인 | 시험판 주소 혼동 확인 후 Google 저장 응답 복구도 반영. 실제 서버 로그인·조회 성공 및 사용자의 화면 성공 확인 있음 | Google 응답 지연·간헐 오류의 장기 안정성, 전체 역할 실계정 검증 |
| 학번·명부 | 5자리 학번의 학년/반 자동 해석, CSV/TSV·Numbers/Excel 표 붙여넣기와 서버 검사 구현·배포 기록 | 실제 명부 등록 결과를 가상 검사와 구분 |
| 새 그룹 버튼 | 작성란 열기·초점 이동·초기화·실패 입력 유지 개선. 9월 21일 Google 학교 배포 기록 | 실제 운영 배정의 정확성은 별도 확인 |
| 서류평가·기록 지도 | `review-*`, `record-map-*` 코드와 교사 시험판·검증 문서 존재 | 외부 교사 체험, 실제 구조화 자료 확인·사용성 개선 |
| 학생부 PDF 탭 | 독립 탭·관리자 등록·교사 읽기 전용 구현. 2026-10-05 배포 후 관리자 실제 학생 상세에서 등록된 PDF 1건·파일 메타데이터 표시 확인 | 다운로드된 원문 내용·실제 교사 권한·대용량 파일 안정성은 미확인 |
| Drive 학생부 가져오기 | 2026-10-07 지정 테스트 명부 교체와 마지막 PDF 연결 완료. 승인된 한 학급 25/25건의 목록·저장소 메타데이터와 새 학생 상세의 PDF 등록 1건을 확인. 다른 24명의 명부·연결 불변 | 2026-10-09 변경 후 백업 complete·81/81, 별도 복구 complete·새 인증 파일 authRehearsed=true·maintenance=false. 원문 열람·역할별 실계정 검증 미확인. 최신 [운영 기록](CLASS_VALIDATION.md) 참조 |
| PDF 추출·성적/세특 분석 | E-0~E-7 공식 Opus 파서 APPROVED·저장/UI PASS, 가상 전체 검사 및 최종 HEAD `4ab7296` CI SUCCESS 후 PR #23 main 병합 `f089ec2`. 2026-10-07 코드 운영 배포 완료 | P3 후속 2건 유지. E-8 실자료 표본 검수·E-9 교사 제공과 실계정 권한 검증 미완료 |
| 실제 자료 D1 이전 | 무료 범위 후보 개발·가상 검증만 승인됨 | 운영 이전 보류, 별도 승인과 백업·복구 필요 |

학생부 PDF 보관은 자동 내용 분석을 뜻하지 않는다. 성적·출결·창체·세특 표와 그래프에는 [구조화 시트 등록](REVIEW_SHEETS.md) 또는 관리자가 원문 대조 후 반영한 추출 결과가 필요하다. 추출 코드는 배포했지만 E-8 실자료 검수·E-9 교사 제공과 실계정 권한 검증은 아직 하지 않았다. 대입 자료실의 파일 가져오기와 개인 학생부 연결 기능도 서로 다르다.

### T-7b 학생 테스터 의견 (2026-09-26)

- **로컬 구현, 배포 전** — 학생 제출 플래그·관리자 전용 목록·학생 5건/전체 300건/UTF-8 512KiB·충돌 최대 5회 재검사·학생 화면과 브라우저 회귀 추가. 선 테스트 4파일은 수정 없이 직접 실행 36/36 통과. 영수증·충돌·응답 유실 추가 검사와 기존 저장소 회귀 145/145 통과(Google harness·로컬 SQLite, 실서비스 아님). lint·format:check·typecheck·Google 학교 빌드·산출물 검사 통과. 전체 test·e2e는 지시에 따라 미실행이며 추가 저장소 검사의 Miniflare 런타임 항목은 샌드박스 대기로 중단 후 제외했다. 각 CAS 시도에 새 commit id를 쓰며 저장 항목의 작성자·요청 번호·본문 해시로 중복을 방지한다. 실패한 CAS는 Google/D1 모두 영수증을 남기지 않음을 소스와 가상 검사로 확인했다. Claude의 샌드박스 밖 전체 검사·브라우저 검토가 남아 있으며 push·배포·실자료 접근은 하지 않았다.

### 배포·검사 증거의 시점

- **2026-09-26 학교 운영 사이트 갱신**: `main` `a82978f`을 `researchtrace-school`에 배포했다(활성 `a15c2ed0`, 되돌릴 버전 `d2ca54bb`). 의견 모드는 꺼 두었다(`TRACE_FEEDBACK_MODE` 없음). 배포 전 운영 버전의 설정 9개(일반 변수 1·비밀값 8)를 확인했고 배포 뒤에도 같다. 비로그인 원격 점검 19항목 통과, **사용자가 관리자 로그인 성공을 확인**했다. Apps Script는 아직 2026-09-20판이다(갱신 절차는 아래 항목).
- **2026-09-26 학생 단계 배포 준비 (배포 전)**: `main` `23f504b`로 Google 학교 모드 빌드·산출물 검사·dry-run(업로드 없음)과 로컬 비공개 설정 형식 검사(`check-school-settings --phase after-bootstrap`)를 통과했다. 대상 Worker `researchtrace-school`, 바인딩 없음, 변수는 `TRACE_AUTH_MODE`뿐이다. 운영 중인 버전은 여전히 `d2ca54bb`이며 되돌릴 기준도 이것이다.
- **Apps Script 설치 파일**: Git 제외 `work/google-school-package-20260926/`(0700/0600)에 만들었다. 2026-09-20 설치본과 비교해 `Code.gs`(연결 설정·키 포함)와 `appsscript.json`(권한 범위)은 같고, `SchoolStore.gs`·`SchoolBackup.gs`·`SchoolLibrary.gs` 12줄만 다르다. 이 차이 가운데 **백업·복구가 모의 서류평가(`review-*`)와 기록 지도(`review-map*`) 자료를 포함하도록 한 변경**이 있다. 설치 전까지 Google 학교 사이트의 백업에는 이 자료가 빠지므로 교사가 이 사이트에서 평가·기록 지도를 쓰기 전에 설치한다. 나머지는 복구 시 판본 번호 보존·저장 요청 검증 강화와, 자료실에서 허용되지 않은 항목을 판본을 읽기 전에 거르는 변경이다(옛 판도 결과에서는 제외하고 있었다).
- **Apps Script 갱신 절차(계정 소유자)**: 데이터 시트의 Apps Script에서 위 세 파일 내용을 교체·저장 → `setupTrace` 실행(연결키·시트·열 구조가 바뀌면 중단하는 점검이며 없는 시트만 추가) → 배포 관리에서 **기존 웹 앱 배포를 새 버전으로** 갱신(새 배포를 만들면 주소가 바뀐다) → 사이트에서 연결 확인.
- **2026-09-25 D1 교사 시험판 배포**: `main` `ef689a6`을 `researchtrace-school-d1-preview`에 배포했다(코드 버전 `ac95d188`, 초기 설정키 삭제 뒤 활성 버전 `b4a3e403`, 되돌릴 버전 `6f861c62`). 미적용 D1 마이그레이션은 없었고 `TRACE_PILOT_MODE`는 유지된다. 배포 전 대상 계정·DB·저장소 ID·주소를 설정 파일과 별개의 출처에서 확인해 대조했고, 산출물 검사와 dry-run을 통과했다. 비로그인 원격 점검: `/school` 200, 화면 자산이 새 빌드와 일치, 보호 API 10개 거부(백업은 POST만 받아 GET 405, 미인증 POST 403/401), 제거한 `student-files` 404, 로그인 시작 302 → accounts.google.com, 새 인증키 안내 문구 있음·옛 학교 아이디 문구 없음. 실제 교사 계정 로그인은 아직 확인하지 않았다. Google 학교 사이트는 `d2ca54bb` 그대로다.
- 마지막으로 기록된 Google 학교 배포는 **2026-09-21 `d2ca54bb-32d2-4e70-842f-62a971697b62`**, 새 그룹 화면 수정이다. 직전은 `ab74fea4-ffb3-4dfb-b9b1-05d8da065b7a`다. 이번에 Cloudflare 배포 목록을 새로 조회한 것은 아니다.
- [배포 기록](CLOUDFLARE_START.md)은 당시 그룹 회귀 2/2, lint·타입·빌드·산출물·dry-run, 원격 기본 응답·UI 자산 검사 8/8을 기록한다. 실제 학생 그룹을 시험 삼아 만들지 않았다.
- 로컬 `work/group-editor-browser.log`의 2/2와 `work/student-pdf-browser.log`의 5/5 요약을 문서 정리 중 읽어 확인했다. 이는 9월 21일 실행 결과이고 새로 실행한 검사가 아니다. Git 제외 로그는 다른 clone에 없을 수 있다.
- 로그인 복구 시점의 서버 890/890 등은 해당 시점의 결과다. 이후 미완성 Drive API가 추가된 현재 작업본 전체의 통과 결과로 사용하지 않는다.
- D1 후보에서 15MB PDF 전송의 무료 Worker CPU 초과 기록이 있다. 로컬 성공이나 작은 PDF 성공으로 이 제한이 해결됐다고 판정하지 않는다. [D1 개발 기록](D1_DEVELOPMENT.md), [완료 기준](IMPLEMENTATION_ACCEPTANCE.md) 참고.

### GitHub 공유 전 로컬 검증 (2026-09-25)

- Node 24.19.0 / pnpm 11.25.0으로 전체 lint·typecheck, 서버 **893/893**, 브라우저 **51/51** 통과.
- 레거시·Google 학교·D1 후보 빌드와 Google/D1 산출물 검사를 통과했다. Google 실계정 로그인이나 운영 배포 검증은 실행하지 않았다.
- 별도 빈 임시 폴더에 설정 파일 4개만 복사한 `pnpm install --frozen-lockfile`도 성공했다. 기존 checkout의 의존성 폴더는 교체하지 않았다.
- 첫 브라우저 실행은 Chromium 미설치로 시작하지 못했다. 해당 버전의 Chromium을 설치한 뒤 전체 회귀를 재실행해 통과했다.
- 공개할 소스·문서의 실제 운영 이메일·Google 연결 식별자를 비공개 설정 참조나 가상 값으로 바꿨다. 스테이징 대상의 자격증명 형식·알려진 운영 식별자 패턴 검사와 `git diff --cached --check`를 통과했다. 이 검사는 전체 이력의 비밀 부재나 운영 보안 인증을 뜻하지 않는다.
- 소유자 연결 CLI는 `TRACE_DRIVE_OWNER_EMAIL`을 비공개 환경에서 지정해야 한다. 기존 운영 계정·자격증명·학생 자료는 변경하지 않았다.
- 검사 로그는 Git 제외 `work/github-publish-*`에 있으며 GitHub CI 결과는 PR에서 별도로 확인한다. CI 실패 시 로컬 성공만으로 병합하지 않는다.

### 1차 테스터 배포 전 정리 (2026-09-25, 로컬)

- 공개 문서 6개에서 실제 학교명과 운영 Workers 주소를 비공개 설정 참조로 바꿨다. 해당 학교명·운영 도메인 검색은 0건이다. 소유자 문자열의 전체 검색에는 공개 GitHub 링크 4줄이 남는다. 수정 금지된 로드맵의 링크도 포함되므로 전체 문자열 0건 조건은 충족하지 못했다.
- Drive 학생부 가져오기 API 초안을 삭제하고 README·학생부 문서·아래 §4.2의 상태를 맞췄다. 삭제에 따른 코드 import·테스트 참조 정리는 필요하지 않았다. 복원 대상 커밋의 파일 존재도 확인했다.
- 의견 수집 조사만 수행했다. 기본 Google 학교 모드에서는 `page.tsx`가 `pilot=false`를 전달하므로 의견 UI가 숨겨지고, `PilotFeedbackService.scope()`는 404로 거부한다. `teacher-review`는 저장소 종류와 무관하게 의견 UI를 열지만 PDF API GET/POST와 자료실 파일·탐색 시작/진행·게시 API를 503으로 막고, 전체 자료실 UI를 숨긴다. 학생 로그인·연구 기록 권한 자체를 바꾸거나 저장소를 D1으로 전환하지는 않는다.
- 실사용 학교에는 의견 수집 전용 플래그를 따로 두고 페이지/포털의 표시 조건과 서비스의 허용 조건만 연결하는 방식을 권장한다. 교사·관리자 제출, 관리자 목록, 학생 거부, origin·세션·명부 검사는 유지한다. 현재 총 100건 한도와 교사 시험판 전용 버전·문구도 후속 검토 대상이다. 이 기능 코드는 수정하지 않았고 Google 실서비스 저장은 검증하지 않았다.
- Node 24.19.0 / pnpm 11.25.0. `pnpm lint`, `pnpm typecheck`, `pnpm build:school`, `pnpm check:school-artifact`는 통과했다. 생성된 서버 JS의 삭제 API 경로 참조는 0건이었다.
- `pnpm test`는 런타임 테스트 대기로 종료되지 않아 중단했다. 뒤에 제한시간 인수를 붙인 시도도 종료되지 않아 중단하고, Node 옵션 위치를 앞에 둔 `pnpm exec node --test-timeout=30000 --import ./tests/register.mjs --test tests/*.test.mjs`로 전체 집계를 얻었다: **852 통과 / 41 실패 / 893개**. D1 런타임 1개·Drive workerd 12개·OAuth workerd 4개는 제한시간 초과와 `listen EPERM 127.0.0.1`, 소유자 연결 24개는 로컬 서버 오류가 감싸진 `CONNECTION_FAILED`였다. 실제 계정 연결을 시도한 결과가 아니다.
- 전체 `pnpm test:e2e`는 레거시 테스트가 내부에서 금지된 Wrangler CLI를 실행하므로 실행하지 않았다. `pnpm exec node --test --test-concurrency=1 tests/browser/school.test.mjs tests/browser/trace-auth-cookies.test.mjs`로 허용되는 부분을 시도했으며 **0 통과 / 44 실패**였다. 모두 로컬 서버 시작의 `listen EPERM 127.0.0.1`로 막혔다. 레거시 7개는 미실행이다. 샌드박스 우회는 하지 않았다.
- 이번 로그는 `/tmp/trace-pretester-{lint,typecheck,build,test,test-bounded,test-timeout,e2e}.log`에 있다. 위 실패는 전체 검사 통과나 배포 승인의 근거로 바꾸지 않는다.
- 네트워크·push·배포·Wrangler CLI·실제 계정/학생 자료·비공개 설정을 사용하지 않았다. 로드맵은 수정하지 않았다.
- Claude 재검사(샌드박스 밖, 대상 `0535ed2`, Node 24.21.0 — `.node-version`은 24.19.0): `pnpm check:release` 통과(lint·typecheck·서버 893/893·레거시/Google 학교/D1 빌드·산출물 검사·브라우저 51/51), `pnpm test:e2e` 재실행 51/51. 위 샌드박스 실패는 로컬 포트 바인딩 금지에 따른 환경 문제로 확인됐다.
- 저장소를 비공개로 전환했다(포크·별표 0). 전환 뒤 비로그인 접근은 저장소·커밋 모두 404다. 학교명이 들어간 커밋 `c8b8585`는 PR 브랜치 이력에만 있고 `main`에는 없다.
- D1 교사 시험판 원격 점검(읽기 전용): 배포 버전 `6f861c62`(2026-09-21), 미적용 D1 마이그레이션 없음, `TRACE_PILOT_MODE` 비밀값 등록됨, 초기 설정키 `TRACE_BOOTSTRAP_KEY`가 남아 있다(코드는 설정된 학교에 409로 거부). 운영 Google 학교 Worker(`d2ca54bb`)에는 초기 설정키가 없다.

## 4. 다음 작업 순서와 완료 기준

### 0. 공동 작업 기준 공유

최신 학교 코드와 문서를 이 브랜치에 함께 공유한다. 완료 기준은 원격 브랜치의 커밋 일치 확인과 PR 생성이며, Claude·Codex가 같은 기준 커밋과 필요한 파일을 보는 것이다. `work/`의 비공개 설정은 전달되지 않는다. Claude는 PR 병합 전 이 브랜치를 명시적으로 선택한다.

로드맵의 실행 순서는 [ROADMAP.md](ROADMAP.md)를 우선한다. 이 절의 1~4번은 기능별 세부 범위를 설명하며 로드맵의 PDF 전송 한계 측정이나 승인·교차 검토를 건너뛰라는 뜻이 아니다.

2026-09-25 기준선 확인:

- `c8b8585`에 263개 파일을 기록했고, 비공개 `work/`·환경 파일은 커밋에 포함하지 않았다. 로컬과 원격 기준선 해시가 일치한다.
- [draft PR #1](https://github.com/yurowa90/researchtrace/pull/1), [GitHub CI 성공](https://github.com/yurowa90/researchtrace/actions/runs/36099412607)을 확인했다. CI 완료 시각은 2026-09-25 14:43:57 KST다.
- 이는 로드맵 0-1·0-2의 당시 실행 결과다. 당시에는 Claude의 기준선 검토와 사용자 `main` 병합 승인이 남아 있었다. 현재 상태·병합 정책은 문서 상단의 최신 협업 인계를 따른다.
- 이번 상태 갱신에서는 기능 코드를 수정하지 않았고 앱 검사도 재실행하지 않았다. 현재 Git·원격·커밋 포함 경로와 문서 링크/공백을 확인했다. 위 893/893·51/51은 기준선 작성 때 실행한 결과다.
- 다음 실행 항목은 0-3(worktree 이동)이지만 이번에는 수행하지 않았다. 로드맵·인계·AGENTS의 진행 문서는 로컬에만 반영하고, 추가 push 승인 지점에서 멈춘다.

### 1. PDF 등록 동선 마무리

프론트엔드는 학생 선택 → **학생부 PDF** → 학년도·파일 선택 → 보관 경로를 검토한다. 백엔드는 기존 `app/api/trace/files/route.ts`, `SchoolService.attach()`/`file()`의 관리자 등록·담당 교사 열람·학생 차단을 유지한다.

완료 기준: 가상 파일로 저장·재조회·다운로드 내용 일치, 실패 후 입력과 재시도 보존, 학생·미배정 교사·학생 미리보기 차단, 대상 Google 학교 빌드·산출물·배포 확인. 20MB는 코드상 제한이며 실제 15MB급 파일 성능 통과를 별도로 확인한다.

### 2. 기존 Drive 학생부 가져오기 연결

**3-0 순수 분류 모듈 (2026-09-26, 로컬 구현)**

- 기준 `c4a5de6`, 브랜치 `codex/3-0-source-classifier`, Codex worktree. `lib/trace/student-files.ts`에 NFC 파일명 파싱, 상태 우선순위 분류, 폴더 대조, 상태별 집계, 사전 등록 후보 추출을 구현했다. `lib/trace/model.ts`에는 기존 자료와 호환되는 선택 필드 `Attachment.source`만 추가했다. Apps Script·API·화면 연결은 하지 않았다.
- 삭제·미지원 원본은 중복 후보 수에서 제외한다. 연결 정보도 작업 학년도 재학생에 한정해 다른 학년도·졸업생의 존재나 ID가 드러나지 않게 한다. 읽힌 폴더 정보 중 하나라도 충돌하면 mismatch이며, 충돌 없이 학년·반 중 일부가 없으면 unknown으로 집계하되 exact를 허용한다. reason은 이름 없는 고정 대문자 코드다.
- Node 24.19.0 / pnpm 11.25.0. 선 테스트 `tests/trace-student-files.test.mjs`를 수정하지 않고 지정 Node 명령으로 직접 실행해 **17/17 통과**했다. 가상 자료 추가 단언으로 20MB 경계, 입력 불변성·결정성, 삭제/미지원 우선순위와 중복 제외, 과거 학년도·졸업생 연결 ID 비노출, 잘못된 파일명을 확인했다.
- `pnpm format`, `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm build:school`, `pnpm check:school-artifact` 통과. 선 테스트와 `docs/ROADMAP.md`가 기준 커밋과 동일함을 확인했다. 전체 `pnpm test`·`pnpm test:e2e`는 지시와 샌드박스 제약에 따라 미실행이다.
- 네트워크·패키지 설치·push·배포·Wrangler CLI·비공개 설정 열람·실자료 접근은 하지 않았다. Claude의 교차 검토와 샌드박스 밖 전체 검사가 남아 있다. 로드맵 3단계 표에는 아직 3-0 항목이 없으며, 사용자 지시에 따라 수정하지 않았다. 아래 API·Apps Script·화면 작업은 그대로 남아 있다.

API 초안은 배포본에서 제거했다. 커밋 `c8b8585`의 `app/api/trace/student-files/route.ts`는 구조 참고 자료이며, 임의 folderId를 받던 계약을 그대로 복원하지 않는다([현재 설계](STUDENT_FILE_IMPORT.md) §3·§4). `lib/trace/store.ts`의 RPC 진단명 추가는 유지한다. 제거한 초안은 관리자 인증·origin 검사 후 `trace.studentFiles`에 `capabilities/start/step/status/cancel/import`를 전달하고 capabilities 오류는 준비 중으로 표시하며 D1·교사 시험판은 지원하지 않는 구조였다. **3-1 Apps Script 처리는 PR #18·`748c416`로 main에 병합됐다. 3-2 API는 `34ffd87`로 main 병합했고, 3-3 호출 화면은 소스·전체 로컬 검사·Opus 재검토를 완료했다. PR #20/Checks에서 최종 병합·CI 상태를 확인한다.**

`google/SchoolStudentFiles.gs`, Google dispatch·writer lock, 패키지와 가상 harness는 3-1에서 구현했다. 3-2 API 연결은 로컬·CI 검증을 마쳤고 `app/school/student-drive-import.tsx`는 3-3에서 진행한다. API 초안을 배포된 완성 기능으로 취급하지 않는다.

확정 입력과 작업 범위:

- 원본 최상위 폴더는 사용자가 이미 제공했고, 2·3학년 자료 모두 **2026학년도 현재 학번** 기준이라고 확인했다. 공개 문서에 실제 폴더 ID·학생명·개별 파일명을 남기지 않는다. 원본 위치는 승인된 비공개 설정에서 전달한다.
- 폴더는 학년/반별이며 개인 파일명은 `5자리 학번 + 이름.pdf` 규칙이다. 상위의 학급 통합 PDF는 개인 자동 매칭에서 제외한다.
- 지정 폴더 하위만 분할 탐색하고 학년도·학번·이름·폴더 맥락을 대조해 후보를 보여 준다. 불일치·중복·충돌은 자동 확정하지 않는다.
- 관리자 검토 후 선택한 파일만 TRACE 학생부 폴더로 복사·연결한다. 원본 이동·이름·공유 권한 변경이나 전체 자동 등록을 하지 않는다.
- 파일 권한·원본 버전·크기·해시와 최신 계정·명부 권한을 확인한다. 같은 요청의 중복 연결을 막고 부분 실패를 재개한다. 큰 원문을 Worker를 거쳐 다시 Google로 전송하기보다 Google 내부 복사 구조를 검토한다.

완료 기준: 가상 자료로 관리자 전용 탐색·등록, 학번 충돌, 변경된 원본/권한 차단, 중복·부분 실패 복구, 담당 교사 열람과 학생 차단을 검증한다. Worker와 Apps Script를 각각 반영하고 실제 폴더의 연결 미리보기를 확인한다. 실제 복사는 검토된 선택 항목에 한정한다. [학생부 문서](STUDENT_FILES.md)에 세부 기준이 있다.

### 3. 교사 프로토타입 피드백

새 기능을 모두 완성할 때까지 기다리지 않고, 사용할 수 있는 범위를 명시한 시험판에서 학생 선택 → 근거 확인 → 평가 공유 → 동료 관점 비교 → 토론을 체험한다. 실제 참여 교사 계정·담당 범위를 사전 등록하고 학생 자료의 접근을 검증한다. 추가 참여 교사 목록은 이 대화에서 확정되지 않았다. 반복되는 막힘과 근거 찾기 시간을 모아 다음 UI 수정을 결정한다.

### 4. 안정성·운영 전환 판단

Google 간헐 실패·응답 지연, PDF 용량/CPU, 권한 회수, 백업·복구를 점검한다. D1 가상 규모 검사와 실사용 동시 접속의 차이를 기록한다. 실제 자료 이전·유료 요금제 변경은 현재 후보 개발에 포함되지 않는다.

## 5. 협업 인계 양식

동시에 작업할 때 각 작업에 아래 내용을 남긴다. 공유 컴포넌트·모델·빌드 설정을 둘이 동시에 수정하지 않는다. 빌드와 브라우저 검사는 한 번에 한 개발자만 실행한다.

```text
작업 / 담당:
기준 커밋 / 브랜치 / worktree:
수정할 파일:
목표와 완료 기준:
변경 요약:
실행한 검사와 결과 / 실행하지 않은 검사:
운영 반영 여부와 근거:
남은 문제 / 다음 작업:
```

Claude에 전달할 코드·절차 검토 시작 문구 예시(블라인드 연구 감사에는 [별도 양식](AGENT_TASK_TEMPLATES.md#b-새-세션의-선별추출-검토)을 사용):

> Codex가 전달한 요구사항·문서·대상 diff·검사 근거를 읽기 전용으로 검토해 주세요. 지정 범위의 결함·근거 위치·심각도·미확인을 반환하고, 파일 수정·모델 재호출·커밋·병합은 하지 마세요. 로컬 구현·CI·운영 검증을 구분하고 추가 자료가 필요하면 Codex 총괄에게 보고하세요.
