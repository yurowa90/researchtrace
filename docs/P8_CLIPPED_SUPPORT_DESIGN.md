# P8 witness 전용 clipped support · 선설계

## 실제 다음 병목과 범위

stripe 후보는 대표 정상 읽기에서 기존 alpha local peak 거부를 해소했다. 읽기 전용 단계 관측에서 alpha ENTER 뒤 DONE 이전에 원래 공유 visits admission이 거부됐다. 같은 pass의 batch 선택 이전이므로 first-fit 구현은 보류한다. 기존 bounded-replay만 선택한 로컬 정책 variant도 같은 단계에서 거부됐고 제품에 채택하지 않았다. 진단 variant를 정상 추출 성공으로 간주하지 않는다.

Astra 공개 코드 조사에서 witness가 실제로 사용하는 것은 exact clipped nonzero support인데, 일반 observePageSupport는 unclipped·clipped·opaque·clear 채널과 clipLoss·boundary까지 계산함을 확인했다. 다음 범위는 필요 없는 실제 관측을 제거하는 전용 내부 producer다. scope3d의 finish 예약/selector나 이미 검증한 stripe 정책을 재수정하는 범위가 아니다.

## 별도 내부 계약

- 공개 observePageSupport의 타입·모든 출력 채널·기본 호출과 reference/partition/bounded-replay 의미를 유지한다. 공개 input에 channel 권한을 추가하지 않는다.
- module-private producer와 별도 타입을 둔다. 반환은 readonly paints:{id,clipped}[]·stats·dispose다. 미관측 support/clipLoss/opaqueOverwritePixels/fullyClearedPixels/pageBoundaryContact를 0·빈 배열로 만들지 않고 타입과 실제 필드에서 제외한다.
- 별도 private receipt registry가 owner·정확 token→capture 연결·width/height·channel=clipped-nonzero·수명을 인증한다. witness는 이 registry만 사용하며 genuine 일반 receipt·복제/위조 객체도 대신 사용하지 못한다.
- 공통 내부 core의 관측 채널은 module 내부 literal/capability로만 선택한다. 일반 caller 객체의 값으로 채널을 바꾸지 않는다. 반환 타입과 registry 등록·폐기는 full/private 경로에서 분리한다.
- active observation 재진입 상태와 capture/descriptor/source guard는 공통으로 유지한다. private→public 또는 public→private callback 재진입도 바깥 관측을 실패시켜야 한다.
- 현재 witness가 확인한 text-only·source-over/locality 적격 경로에만 사용한다. 실제 clip/paint-time native recipe와 full-D raster·원점·stripe16·전체 픽셀 scan을 유지한다. 부적격 입력은 빈 S로 통과시키지 않는다.
- unclipped pass와 불필요 sideband 저장/병합을 실제로 생략한다. 남아 있는 clipped 배열·tile mask·canvas·readback·registry/연결 메타데이터는 실제 read/visit/peak 장부에 선청구한다. 절약을 단순 계수 변경이나 사후 환급으로 만들지 않는다.
- F/control의 전바이트 비교·nonzero S·W⊆S·empty/subset-miss singleton·overlap/next-fit·입력 순서·font/source/원문 권한 경계를 그대로 유지한다.

## 선테스트와 채택 조건

공개 native clipped oracle 및 일반 full 결과의 clipped와 정확히 일치하는지 비교한다. 회전 text/stroke·clip-time 차이·stripe 경계의 반투명 잉크·빈 support·교차 support를 포함한다. 실제 unclipped raster/read와 opaque/clear 저장이 사라지는지 native calls/read/visits/peak를 함께 계측한다. 절약량을 정확히 절반이라고 가정하지 않는다.

고정 공개 예산에서 기존 full이 alpha 도중 거부하고 전용 producer가 같은 예산에서 완료하는 실제 전제를 먼저 확보한다. alpha 완료만으로 witness 전체나 실제 추출 성공을 선언하지 않는다. genuine full receipt·다른 owner/capture/size·복제 객체 치환을 정확 registry 거부 지점까지 관측한다. callback LIMIT·revoke·resize·삼킨 재진입·read/visit/peak exact와1부족에서 부분 receipt 없음과 cleanup을 검증한다.

기존 일반 API 회귀 및 witness의 모든 독립 omission 결과·순서·권한 검사를 유지한다. 총괄 RED 확인·테스트 커밋 전에는 구현하지 않는다. 현재 문서는 Astra 선제 설계 제안이며 구현/Opus 최종검토/실제25건 원문 대조를 완료한 기록이 아니다. 실제 자료는 총괄 로컬에만 두고 외부 모델·서브에이전트에 제공하지 않는다. 배포/운영 변경/유료 전환은 하지 않는다.

## 최초 native 전제 확인

총괄은 공개 witness fixture에서 완주와 독립 omission 결과를 먼저 확인한 뒤, 같은 정확 capture token으로 일반 full 관측을 따로 실행했다. clipped 배열은 완전히 같았고 공개 full API의 모든 채널도 존재했다. 기존 제품은 전용 채널 필드 제한과 실제 native replay 절약 assertion에서2/2 RED였다. 이 두 개만으로 채널 위조·고정 예산·수명 경계 검증이 완료됐다고 보지 않으며 추가 선테스트를 보강하기 전 구현하지 않는다.

## 구현 전 고정 경계 확인 · 2026-10-23

총괄의 샌드박스 밖 로컬 native 브라우저 검사에서 새 계약9건은 기존 구현 기준5 RED·4 PASS였다. RED는 미관측 필드 노출, 실제 replay 비용 미절감, 일반 full receipt 수용, 고정 alpha600,000 visits 초과, 실제 clip 손실 사례의 미관측 필드 노출이다. 일반 full 독립 관측은718,427 visits여서 고정 예산의 배제 전제를 확인했다. 복제·다른 owner·크기·capture의 genuine receipt 거부4건은 기존 보호를 확인했다.

clip 사례는 independent와 batched 결과 일치 및 실제 unclipped/clipped 차이를 먼저 통과하고 전용 채널 필드 assertion에서 실패했다. 독립 전략에는 alpha 입력이 없으므로 full oracle은 batched 전략에서만 실행하도록 선테스트 준비 오류를 고쳤다. 이 수정 뒤의 RED만 구현 전 근거로 사용한다. 실제 학생 자료는 사용하지 않았다.

## 최초 후보 검증 · 2026-10-23

Sol 구현 후 총괄 unrestricted local Chromium에서 새9건과 기존 witness 전체77/77 PASS·skip0를 확인했다. 일반 관측 호출 hook은 공유 wrapper의 private 인자 추가에 맞추되 실제 호출·callback·oracle을 유지했다. Astra 최초 정적 검토는 차단 결함 없음이다. 공식 Opus 최종검토를 대체하지 않는다.

실제 대표1건 정상 browserRecordSession은 여전히 PDF_TEXT다. 원본/코드hash불변·외부요청0·쓰기0·pageError0였다. 읽기 전용 단계 진단에서는 이번에 alpha ENTER와 DONE을 모두 관측했고, 그 뒤 COMPOSITION 공유 visits가16,000,000 한도에서 거부됐다. alpha 완주를 전체 PDF 추출 성공으로 보고하지 않는다. 일반 API 확대회귀와 실제25건 필드 대조·공식검토·최종CI는 아직 미완료다.

총괄 확대검사: 일반 page-support native86/86 PASS·skip0, 서버3342/3342·타입·학교빌드·학교산출물 PASS. witness77과 일반86은 서로 다른 파일 집합이다. 테스트9개는 witness77에 포함되므로 중복 합산하지 않는다. 원격CI 성공·공식Opus 최종검토와는 구분한다.


### 후속 병목의 함수 단위 재확인

compiled 진단 줄번호를 원본 파일의 동일 줄번호로 해석하면 다른 함수로 오인할 수 있어 실제 함수명 stack을 추가 관측했다. 거부 호출은 consumeVisits → visit → replayNativeTransform → copyTransform → replay → witness finish다. alpha DONE 뒤 marker region-group가 새로 실행된다는 추정은 채택하지 않는다. 다음 조사는 witness omission replay의 실제 배치/재현 횟수로 한정한다. 원문/프레임 검증 생략이나 quota 인상은 하지 않는다.

추가 bridge stage/shared/support-bound native19/19 PASS·skip0다. 앞선 witness77·일반86과 별도 파일 집합으로 총182건을 실행했다. 실제25건 필드 대조와 공식Opus·원격CI 조건은 그대로 미완료다.
