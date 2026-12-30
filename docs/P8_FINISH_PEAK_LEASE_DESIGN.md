# P8 finish 추가 peak lease · scope3c

기존 base limits.peakBytes는 확보된20P+metadata envelope다. 선택적 finishPeakLimit은 base 이상·128MiB 이하의 전체 component ceiling이며, finishPeakAccounting의 own retainBytes/releaseBytes 함수와 receiver는 첫B 전에 고정한다. ceiling만으로 추가 공간이 확보되지 않는다.

full control 비교와 실제 scratch 해제 뒤, alpha/planner 할당 전에 extra=finishPeakLimit-base를 한번 retain한다. callback 성공 직후 해제 의무를 기록하고 phase·수명·재진입을 검사한다. retain 내부 dispose·삼킨 재진입 뒤 정상 반환도 성공예약을 한번 반환해야 한다. retain throw는 원자적 실패로 release0회다. 기존 한도와 native/source 인증은 유지한다.

확보한 전체 envelope 안에서 alpha·planner·omission 실제 동시 peak를 검사한다. alpha의 내부 예약을 전역에 다시 청구하지 않는다. stats.peakBytes는 실제 관측 peak이며 allowance가 아니다. extra 자원에 대한 reference·support receipt·scratch를 해제한 뒤 release한다. 최종 결과 retained가 base 안에 들어가면 finish 반환 전에 반환하고, 그렇지 않으면 dispose까지 유지한다. release 의무는 callback 전에 소진하여 throw 때 재시도하지 않는다. 실패하면 부분 receipt를 발급하지 않는다.

공개 native32group fixture에서 independent base B=729100, batched 실제R=865020이 관측됐다(가상 native 환경의 진단값). 테스트는 현재 충분한 한도의 B/R을 매번 독립 대조하고 R>B를 먼저 확인한다. base=B·finish ceiling=R 양성/1부족, 더 큰 ceiling의 실제통계, unfunded옵션,retain throw·dispose·재진입,alpha후오류,고정함수·접근자·release throw를 검사한다. planner 해제는 native surface만으로 대체하지 않고 private 보유 상태를 읽기 전용 관측하고 제품 diff와 대조한다.

이번 범위는 standalone lease다. bridge의 finish ceiling 선택·공유 reserve/release 연결과 같은 pass 활성화는 다음 통합 선테스트 대상이며, first-fit은 포함하지 않는다. 실제25건 정상 추출·원문 대조나 공식 Opus/CI 통과를 주장하지 않는다.

## 총괄 검증 결과

초기11개 native 회귀는 기존 구현에서 모두RED, 후보에서11/11 PASS였다. 독립 선테스트 검토에 따라 release callback 내부 dispose·삼킨 재진입과 실제 omission scratch가 살아 있는 실패를 추가했다. 최초 omission 시험은 normal 지원 집합의 ceiling을 overlap 변형에 적용해 fault 도달 전 한도가 소진됐다. 같은 overlap 형상의 독립 oracle에서 B/R을 다시 측정한 뒤 실제 fault 도달·scratch 생존 전제를 확인했다. 이 도달 전 실패는 제품 결함으로 세지 않는다. 추가3개는6b1ef2a 고정 원본에서RED였다.

최초 독립 제품 정적 검토PASS. 총괄 unrestricted local Chromium 전체 witness/support182/182 PASS·skip0에는 finish lease14개가 포함된다. planner·support·scratch 정리 후 단일release와 정상 결과 접근·폐기 경계까지 확인했다. 구현 담당 순수3342/3342·타입·lint·format PASS와 총괄 native 결과를 구분한다.

다음 bridge 연결은 추가 힌트를 min(base,128MiB-base,현재 공유 peak 여유)로 제한하고, 실제 finish retain 때 원래 reserve가 다시 검사하도록 한다. 이 힌트는 예약 크레딧이나 충분성 증명이 아니다. constructor에서 추가 pool을 확보하지 않으며 정상 finish의 추가 자원 해제는 다음 final-frame read 전에 확인한다. 같은 pass batching 활성화와 실제25건 정상 추출은 아직 미완료다.

## scope3d bridge 연결 선테스트

bridge는 기존 base를 유지하고 constructor의 추가 힌트를 min(base,128MiB-base,max(0,공유 여유))로 제한한다. finishPeakLimit=base+hint는 credit이 아니다. constructor에서는 extra를 reserve하지 않는다. finish retain에서 원래 bridge reserve(extra)를 호출하고 release는 원래 release로 반환한다. 실제 잔여가 줄었으면 원래 LIMIT로 거부하며 independent fallback으로 숨기지 않는다. 추가 lease를 별도 bridge cleanup에서 이중 반환하지 않는다. next-fit을 사용하고 first-fit은 포함하지 않는다.

공개 mode2 정상·가림 native/source/frame oracle를 보존하며 실제 입력의 배치 전략·ceiling·callbacks,原reserve/release의 resident 차이, 실제 alpha read의 사전청구, 추가 해제 뒤 다음 original final-frame read를 관측한다. 원래 reserve로 finish 직전 여유를 extra exact/1부족으로 만드는 명시적 가상 pressure를 사용하고 시험이 보유한 압박 lease도 원래 release로 정리한다. pressure 소비는 실제 작업량으로 해석하지 않는다.

총괄 기존 independent bridge에서 신규3개가 모두RED였다. 정상 source/native/frame 전제는 통과하고 same-pass 전략 미설정 또는 peak retain 미진입에서 실패했다. 이 결과는 추가 메모리가 실제 자료 실패를 해결했다는 증명이 아니라 아직 없는 bridge 연결의 선테스트다. 실제25건 정상 추출·원문 대조는 이후 별도 확인한다.

## scope3d correction1 · finish 시점 ceiling 선택

큰 constructor 힌트를 그대로 예약한 후보는 기존 public full-form 양성을 거부했다. 6b1ef2a bridge 대조는 PASS이고 배치 후보는 원래 shared reserve에서 LIMIT였다. actual alpha 필요량을 측정하기 전에 큰 예약을 거부한 것이므로 한도 상향이나 frame 증거 생략으로 해결하지 않는다.

Astra 독립 선테스트 제안에 따라 finishPeakAccounting의 선택적 own data 함수 selectPeakLimit을 생성 때 receiver와 함께 고정한다. control 전바이트 비교와 scratch 해제 후, 추가 retain/alpha/planner 전에 한번 호출한다. 반환은 base 이상 constructor ceiling 이하인 안전한 정수여야 한다. clamp나 미확인 credit을 만들지 않는다. 원래 shared reserve는 selected-base를 실제 retain할 때 다시 검사한다. selector가 throw/dispose/재진입하면 추가 예약하지 않고 거부한다. 생략하면 기존3c 계약을 유지한다.

bridge의 선택은 현재 shared 여유와 이미 성공한 native 임시 예약의 최대 단일 요청을 정책 힌트로 사용할 수 있다. 이 힌트는 이후 native 요청의 충분성·실제 동시 보유량을 증명하지 않으며 모든 원래 native/shared admission을 유지한다. full-frame 비교와 원문·font·clip·read·visits 경계는 변경하지 않는다.

총괄의 공개 native 테스트는 큰 ceiling/작은 실제 envelope 양성, shared 1부족, selected local 1부족, selector throw/dispose/재진입, accessor/inherited, 반환 범위 오류를 먼저 실행한다. 원래3c 회귀와 public full-form 양성을 보존하며 실제25건 대조는 별도 미완료다.

### correction1 검증 기록

総괄 로컬 Chromium에서 초기8개 모두RED → 후보8/8 PASS를 확인했다. selector의 고정 함수/call poison·source descriptor 변조·selected==base 추가4개도1d24285 고정 원본에서4RED, 후보4/4 PASS였다. 기존55개와 신규12개 standalone 합계67개는 통과했으며 구현 담당 순수3342/3342·타입/lint/format과 Astra 독립 정적PASS를 구분한다.

통합 full-form 양성은 아직 실패한다. 읽기 전용 관측에서 base15,925,550·constructor ceiling19,445,194에 선택값이base와 같아 extra0이었다. 과거 tracker의 최대 단일 요청을 임시 workspace 상한처럼 사용하는 정책은 충분성 증명이 아니며, 이 후보는 완주하지 못했다. bridge 후보는 미완료로 유지하고 독립 selector 계약과 구분한다. 실제 기존1건 정상 browserRecordSession도PDF_TEXT로 거부되고 필드 대조는 미완료다. source/original hash불변·외부요청0·쓰기0이었다.

### scope3d correction2 선테스트

공개 full-form 읽기 전용 관측에서 available2,064,922에 과거 이미지 보관 요청3,150,000을 빼 extra0이 선택됐다. tracker의 모든 retain 요청은 임시 workspace가 아니므로 과거 최대값을 미래 필수여유로 취급하지 않는다. Astra 제안에 따라 min(constructorExtraHint,floor(currentAvailable/2))를 제한된 배분 정책으로 시험한다. 절반 여유는 충분성 증명이 아니며 실제 retain과 후속native/local/shared admission을 전부 유지한다. 가상 source variant만 full-form 완주를 보였고 실제 제품 성공과 구분한다.

기존 정상 full-form oracle·640평가·12기여·full-frame2회·cleanup0 조건을 유지하고 실제 선택값이 위 현재여유 식과 같은지 읽기 전용 관측을 추가했다. 총괄 native RED를 먼저 확인하고 테스트를 보관한다. 독립 모듈의 shared exact/1부족·local1부족·선택함수 수명12개 및 기존3c 거부 회귀는 유지한다. 이 correction2 뒤에도 미해결이면 반복검토 제한에 따라 보고하며 자동으로 새 범위라고 재명명하지 않는다.

### correction2 총괄 검증

가상 source variant와 구분해 실제 제품 후보를 로컬 Chromium에서82/82 PASS·skip0로 검증했다. standalone67개·bridge12개·shared/full-form3개이며, 정상 full-form640평가·12기여·두 frame 일치·cleanup0과 선택량 대조를 포함한다. scope3c 테스트의 읽기 전용 훅을 실제 selectedFinishExtra 인자명으로 이관하고 alpha의 보유량 대조도 constructor ceiling이 아닌 실제 선택 예약량을 사용했다. 원래 reserve exact/1부족 fault는 selector 이후 retain 직전에 적용하므로 atomic 재검사가 그대로 검증된다. Astra correction2 정적PASS를 받았으며 공식 Opus 최종검토가 아니다.

추가 stage/container/consumer10개 중7PASS·3FAIL이었다. 같은3개를6b1ef2a bridge 고정 대조에서도 확인했다. normal/covered는 동일한 gate.textOverlap 미제공(undefined vs false) assertion, blank-target은 동일한 후속marker 거부 사유 assertion이다. 실제 groupResults·inspection·gate 출력이 모두 같고 바뀐 항목은 진단 stack/비용/visit 관측뿐이었다. 실패 개수만으로 기존 실패라고 판단하지 않았으며 이 파일의 오류를 이번 lease 변경에서 대량 수정하지 않는다. 최종 전체CI 성공 조건은 유지된다.

실제1건은 여전히PDF_TEXT로 거부됐다. 현재 후보의25건 전체 정상 읽기는 별도로 재실행 중이며 결과나 필드 정확성을 선행 주장하지 않는다. 원문 대조·공식 Opus·최종HEAD CI는 여전히 미완료다.

### 4dc46b5 · 승인된25건 정상 경로 재검증

현재 제품 후보의 browserRecordSession으로25건을 모두 재실행했다. accepted0/refused25, PDF_TEXT25이며 성적·출결·세특은 생성되지 않아 원문 필드 대조는 미완료다. 코드 불변과 승인 원본 hash25건 일치, 외부요청0·쓰기0·pageError0을 확인했다. 부분 진단이나 가상82개 성공으로 실자료 완료를 대신하지 않는다.

대표1건의 읽기 전용 진단은 alpha 단계에서 공유 composition 관측이15M대까지 진행한 후 거부되는 것을 보였다. 다음 최적화 판단 전에 거부한 원래 한도 위치를 추가 확인한다. first-fit 정책은 별도 가상 설계 제안만 확보했으며 아직 구현·정상 성공을 주장하지 않는다.

최신 제품에서 총괄 순수3342/3342·타입PASS다. 4dc46b5 원격CI39834924671은 계정 결제/지출한도 때문에 job 미시작 FAILURE·browser SKIPPED이며 설정을 변경하지 않았다. 최신 전체빌드·공식 Opus·최종CI와 실제 원문대조는 남아 있다.

## 기존 consumer 관측 계약 이관 · 2026-10-23

후속 독립 조사에서 textOverlap은접촉발견시true만설정하는optional내부flag이고,gate hook은해당거부분기뒤실행됨을확인했다. consumer normal/covered의엄격false assertion은undefined또는false로명시했고minimal의Boolean검사도같은엄격형태로맞췄다. 잘못된다른타입을일괄false로취급하지않는다. blank-target은실제native-group-not-verified 선행거부를정확히요구한다. 임의거부reason허용이나성공값주입은없다.

총괄 unrestricted local Chromium에서 consumer4·minimal4 총8/8 PASS·skip0다. 제품코드변경없이원native/frame일치·권한있는glyph·기여결과·source text존재·gate미도달·정리조건을유지했다. blank-target은후행source-text-in-target-tiles 분기도달coverage가아니며그분기를검증했다고주장하지않는다. 기존3실패의관측불일치는해소됐지만다른전체E2E/최종CI성공을대신하지않는다.
