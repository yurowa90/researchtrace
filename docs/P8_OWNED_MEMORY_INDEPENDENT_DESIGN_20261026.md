# Owned unchanged U 임시 저장 축소: 독립 설계와 반례

## 결론 / 관측 경계

**조건부로 가능하다. 최소 권고는 padding ledger를 그대로 두고 unchanged-U 전용 seen 저장을 분리하는 방식이다.** changed U만 기존16B Map에 남기고, unchanged U는 전용 Set8B 또는 그 Set 자체의 절감분으로 선청구 가능한 bounded bitset에 기록한다. unknown U는 byte를 읽기 전 기존과 같이16B를 먼저 청구한다. 정상 unchanged의 재구성은 검증된 `latest/initial`과 pixel별1회 merge 불변식에 근거한다. caller bytes를 재읽거나 missing tile을 unchanged로 취급하지 않는다.

**padding과 unchanged-U seen Set을 단순 합치는 안은 채택하면 안 된다.** 현재8bd는 padding을 이미8B/bitset으로 줄였으므로, 예전704 원본의16A 상한을 재사용할 수 없다. 합친 threshold가 이관을 앞당겨 현재 원본의 성공을 LIMIT으로 만드는 실제 합성 반례를 아래에 기록했다.

기준: `[isolated owned-stage worktree]`, branch `codex/p8-sparse-owned-workspace`, product base `5d4b32c` (read-only stage HEAD `1528f9d`); 제품 SHA `8bd1d18a90164b0dd869bac1e4ae911a438d036e2fb6c956fd8fc899af60ef99`. 제품/저장소 파일은 수정하지 않았다. 공개 코드·가상 사례만 사용했다. 총괄의 후속 허용으로 `/tmp` 반례만 Node로 실행했으며 아래 제안의 완성 구현·시험은 하지 않았다.

공개 진단 `docs/P8_SPARSE_NEXT_REFUSAL_DIAGNOSTIC_20261026.json`은 현재 `:352 reserve(16)` U admission 거부를 표시한다. U 수·unchanged 비율·남은 예산은 관측하지 않았고 debuggerTimingPerturbed=true다. 앞선 group mismatch가 최종 원인이라는 인과도 확정하지 않는다. 관련148/전체3432 PASS, 실제1PDF 거부는 총괄 보고이며 **이번 변경이 실자료를 개선한다는 근거가 아니다.** 처음 거부된 U 이전에 성공적으로 관측한 unchanged U가0개라면 이 설계는 그16B admission을 개선할 수 없다.

## 1. 합친 ledger dominance의 실제 반례

입력: page1024×1(B=128), text source1개, support=[0],clipped=[],D없음, tile x0,width17,height1, 모든 before/after white. 즉 unchanged U1개와 padding16개다. 유효한 partial-clipped numeric packet이며 정상 결과는 verified=false,clipLoss1,origins없음이다.

- 현재8bd: constructor68+list8+U16+padding16×8+assessment64 = **284**. padding-only Set은16개가 되어도 이관은 다음 padding 삽입 직전에 일어나므로 이 packet에서는 이관하지 않는다.
- 합친 Set: U0가8B seen으로 들어가고 padding15개 뒤 총16개가 되어 다음 padding에서128B bitset을 만든다. transient =68+8+16×8+128 = **332**. 이후 resident는 낮아져도 이미 peak332다.

실행 파일 `/tmp/trace-p8-owned-combined-ledger-counterexample/reproduce.mjs`, 결과 `result.json`: 원본284 성공/283 LIMIT, 합침284 LIMIT/332 성공/331 LIMIT, 충분한 budget의 결과·readBytes136·memberships1·originVisits0는 peak 외 동일. 실행 `fnm exec --using=.node-version node /tmp/trace-p8-owned-combined-ledger-counterexample/reproduce.mjs` exit0. 원본 SHA 전후 불변 확인. 프로토타입 SHA `4ea0366a5854083323c33e3ba96295aff6354d07df197808f6b94f3eb67e7b38`.

프로토타입은 합친 ledger의 이 fixture 경로만 검증한다. clipped/D가 비어 미도달인 unchanged-byte 재구성 소비부는 구현하지 않았으며 완성 후보라고 부르지 않는다. 반례는 메모리 산식상 이관 조건만을 겨냥한다.

## 2. 권고 알고리즘: padding 유지 + 별도 unchanged-U seen

기호: U=support∪D, C=관측된 changed U, I=관측된 unchanged U, P=padding. 기존 `padSet/padBits/padChanged`의 단가·전환 조건·검증 위치는 그대로 둔다.

새 owned 저장은 `changedBytes: Map(pixel,[before,after])`와 `sameSeen`이다. sameSeen은 우선 Set8B로 시작한다. B=ceil(count/8), B≤기존 BITSET_MAX_BYTES일 때만 **sameSeen 자신의 원소 수 I_m에 대해8I_m≥B**이면 별도 bitset으로1회 이관한다. padding 수를 이 임계값에 더하지 않는다. 단순 Set8B만 쓰는 1단계도 완전한 대안이며 동일 의미 증명으로 U당8B 절감을 얻는다. bitset은 추가 압축이 필요한 경우의 독립 ledger다.

각 U pixel 처리 순서:

1. owned membership은 기존 owned sorted 목록으로 판정한다. changedBytes 또는 sameSeen에 이미 있으면 byte 읽기와 새 reserve 전에 duplicate를 거부한다.
2. **reserve(16)**을 현재 위치에서 수행한다. byte 값이 아직 unknown이므로 바뀌지 않을 것이라고 미리8B만 내지 않는다.
3. 기존대로 before4channel→after4channel을 각1회 읽고, 두 packed 읽기 후 open guard를 수행한다(아래 N1). before는 현재 latest/initial과 exact continuity 검증한다.
4. different면 기존과 같이 pair를 Map에 저장하고16B를 유지한다. 같으면 pair 배열을 만들지 않는다. Set 경로는 id만 넣고 예약16 중8을 환급한다. 이미 bitset이면 bit를 세우고16 전부 환급한다.
5. unchanged이며 이관 조건에 도달한 경우: pending16을 유지한 채 reserve(B)→전용bitset 생성→기존 sameSet의 id 이관→기존 Set8I_m 환급/clear→현재bit기록→pending16 환급. 두 환급은 각각 다른 실제 보유분이다. 이관은 성공paint 안에서 되돌리거나 재시도하지 않는다.

padding 처리와 U 처리의 duplicate 구조는 분리해도 안전하다. U 목록이 이미 owned·immutable snapshot이라 같은 id가 같은 push에서 padding과U 사이를 이동하지 않는다. caller 목록 mutation으로 분류를 바꿀 수 없다. 추가 field/getter/iterator/caller freeze를 도입하지 않는다.

## 3. byte 재구성과 의미 보존 조건

`latest`가 push 중 안정적인 이유는 E1–E6가 nested push/finish를 poison하고 `:378` guard 이전에는 permanent latest를 수정하지 않기 때문이다. 정상 post검증에서는 caller callout이 없으며, merge `:439–447`는 clipped∪D 각pixel을 정확1회 처리한다. 다른 pixel의 latest 갱신은 현재 pixel의 값을 바꾸지 않는다.

따라서 changed entry가 없고 **sameSeen에 실제 관측 증거가 있을 때만**, `v=latest.get(p) ?? initial`을 읽어 before=after=v로 재구성할 수 있다. 해당 merge iteration의 latest 변경 전에 local scalar로 얻어 사용한다. 누락된 id에 default initial을 적용하거나, 전체 after 목록을 새로 만드는 방식은 금지한다. 검증 byte의 신뢰는 continuity+sameSeen+busy/guard에 한정되며 source 권한이 아니다.

| 기존 소비 위치(현재 source) | 필요한 대체 계약 |
|---|---|
| support coverage :379 | changedBytes.has(p) 또는 sameSeen.has(p). 둘 다 없으면 거부. |
| D 검증 :384–387 | D pixel은 changedBytes에 있어야 함. sameSeen에만 있으면 unchanged D라 거부. **모든 tile/coverage/기존 Set reserve 뒤**의 원래 위치에서 검사. |
| changed/unchanged :388–399 | changedBytes만 기존 tile삽입 순서로 순회해 D/clipped 허가검사. padChanged는 원래 위치에서 거부. 전체unchanged는 changedMap이비고 !padChanged일 때만. |
| contributes :411–415 | clipped에 changedBytes entry가 있는지. changed 없는 text를 기여했다고 만들지 않는다. |
| overwrite/clear :416–417 | 관측된 owned after scalar를 조회한다. unchanged여도 alpha255/0 검사를 생략하지 않는다. |
| merge :446–506 | changed면 보관pair, sameSeen이면현재v를 before/after로 사용. 이후 origins/verified/disturbedAt/live membership/latest 처리는 그대로. |

특히 unchanged는 “아무 일도 안 함”이 아니다. unchanged text/stroke는 기존 origin을 추가하거나 nontext contamination을 승계할 수 있고, opaque same-colour redraw는 이전text를 훼손할 수 있다. clear는 unchanged alpha0에서도 origin을 제거한다. geometry-fill noop만 기존 earlierTextSupport·support==clipped·전체unchanged 조건을 충족할 때 예외다. 역사 support bitset과 current origins를 합치지 않는다. D∩clipped merge1회, D-only latest, changed U가 initial로 돌아오며 latest가 삭제되는 경우를 보존한다.

## 4. 현재8bd에 대한 accounting/dominance 증명

일반 정상 prefix에서 base를 이전 permanent+목록 등 공통부분, Q(P)를 현재padding ledger의 비용으로 두면:

- 원본: `base +16C+16I+Q(P)`.
- 제안: `base +16C+S(I)+Q(P)`; Set일 때S=8I, bitset일 때S=B≤8I.
- 다음 U의 unknown16 선청구는 양쪽 같은 순서·같은16이므로 차이 `16I−S(I)≥0`를 보존한다. changed면차이유지, unchanged면차이가늘어난다.
- 전용sameSet 이관 transient는 `8I_m+B+pending16≤16I_m+pending16`. 조건B≤8I_m이므로 원본의 같은U 선청구까지 이미 지불한 양 안에 든다. padding 비용은 바뀌지 않으며 합친ledger 반례와 달리 padding 절감분을 빌리지 않는다.
- 기존 post Set/assessment/merge의 reserve·free와 permanent 결과가 같으면 차이는 post단계에서도 유지된다. commit에서 양쪽 `resident=startResident+permanent`가 되어 임시 절감분은 없어진다. 같은cap의 finish lease/retainedfinalframe 회계는 같아야 한다.

따라서 non-reentrant 동일 관측 입력에서는 새 logicalpeak≤현재8bd peak, all-changed U에서는같고, 기존성공→신규성공, 기존의 동일단계검증ERROR→신규ERROR를 기대할 수 있다. raw byte/caller state에 부작용이 있는 poison경로는 다음 N1의 명시적 수정 계약으로 분리한다. 엔진RSS/Map실할당/GC를 증명하지 않는다. 새 emptySet/Map의 엔진header는 현재 logical per-entry 모형에 포함되지 않는다는 정책을 그대로 명시해야 한다.

최초U 또는 그전 I=0인 prefix에서는16선청구가같아 실패를옮길수없다. 반환peak 감소량은 끝시점8I/bitset절감과항상같지않다. transient최댓값과후반permanent가peak를결정할수있다. 실제 observed U reserve가 어느prefix인지는현재진단으로모른다.

## 5. N1은 후속안에서 필수 해결

총괄이 전달한 부모 scoped 최종검토는 dispose/swallowedpoison 뒤 현재loop가계속되어padding이관 `resident-=8*Set.size`에서−6까지 가능하다는N1을 nonblocking으로 기록했다. E3가최종성공을막는것과 poisoned중간경로가budget slack을만들지않는것은다르다. 이문서는그경로의cap엄수를완료로표현하지않는다.

후속권고:

- `reserve`가 state!==open이면 NOT_VERIFIED로먼저거부한다. 기존padding이관의선청구가poisoned resident를사용하지못하게한다.
- **새 unchanged-U 환급 전에는별도open guard가필요하다.** bytegetter가같은pixel에서dispose하면pending16도revoke로지워졌는데, 다음reserve없이resident-=8/16을할수있다. reserveguard만으로새환급은보호되지않는다. 두 packed읽기직후·continuity/환급전에open을확인하는최소위치를권고한다.
- 기존E3/E4와pushing소유권,catch의state우선,finishwhilepush거부는유지한다. 최종failed/disposed상태에서부분결과를발행하거나retrycredit을주지않는다.

이것은 poisoned outer의더늦은읽기/환급을중단하는명시적계약이다. 정상입력의읽기순서·stats는같고, poison뒤outertrace전체동일은요구하지않는다. 학생자료·원문을보내거나한도를늘리는결정과무관하다.

## 6. 최소 가상 선테스트 제안

모든 차등 원본은 **현재8bd frozen source**여야 한다. 예전704는이번개선의dominance 기준이아니다. 아래 수치는 합침 반례 외에는 수동 산식이며 아직 실행하지 않았다.

1. **genuine U resource RED:** count64, support0..63,clipped=[],전tileunchanged text. 현재 exactpeak1668, 제안 전용bitset exact652(651 LIMIT) 예상. cap1000에서현재는일부U를읽은후reserve16에서LIMIT,제안은finish성공·verifiedfalse/clipLoss64/origins없음을고정한다. readBytes는양쪽512선청구이며actualbyte읽기횟수와구분한다. 변경이진짜oldU admission을넘는지확인한다.
2. **unchanged와changed혼합:** 위fixture에서clipped=[63],pixel63만black. 현재exact1740,제안740 예상;cap1000에서oldU reserveRED. contributes는있지만clipLoss63으로verifiedfalse인literal을유지. 별도로support=clipped64개에1changed를넣으면기존5268/제안4268예상으로완전coverage/verifiedtrue와전체origin을검사한다. 데이터권한성공과혼동하지않는다.
3. **분리 ledger 반례 고정:** 실제count1024의284원본성공을후보도수락하고peak≤284로요구한다. 별도sameSet만이면276예상이며U1개로는samebitset threshold미도달. 합친ledger의332회귀를반드시잡는다. sameSet이관전/정확/직후,후속changedU,중복unchangedU의byte0,큰B는Set유지,兩bitset공존도검사한다.
4. **관측증거없음≠unchanged:** support/D tile누락,unchangedU중복,unchangedD,clipped안이지만D누락변화,unchangedD다음invalidbyte를넣는다. D거부를tile수집중으로앞당기지않고bytes읽기/오류우선이원본과같아야한다. changedpadding은여전히ERROR.
5. **alpha/temporal 의미:** 첫paint로비initial latest를만들고다음paint같은색unchangedU재구성;후속pixel의priorlatest를초기값으로오인하면실패하는literal. unchangedopaque255/잘못된alpha, unchangedclear0/잘못된alpha,clear후동일색text·nontext오염,noop역사교차,changed후initial복귀를기존공개fixture와함께검사한다. unchangedpixel을merge에서빼는잘못된최적화를잡는다.
6. **읽기/부채/lease:** normalrawdescriptor4회,각bytebefore4→after4한번,caller list/byte mutation불변, read/membership/originexact/−1,all-changed U의원본전체stats동일,normal572/lease172control동일. missingsameSeen에서initial을꺼내는fallback은금지한다.
7. **N1/새환급:** padding 이관직전과ownedunchanged환급직전에dispose/swallowednested실패를넣어모두NOT_VERIFIED·poison을고정한다. 제안reservestateguard가작동하면이관할당0/새credit0이어야한다. reserveguard만있고환급전guard가없는후보를잡기위해현재pixel의beforebyte에서dispose한뒤after==before를반환하는경우가필수다. finalfailure만으로negative중간debt가없었다고판정하지말고시험전용공개수치계측/할당sentinel로경계도검사한다.

원본LIMIT이던입력의뒤쪽byte읽기와SUCCESS/ERROR/LIMIT변화는새compression의의도된능력경계다. 다만current8bd원본성공을메모리회귀로바꾸는것은허용하지않는다. N1로poison경로의읽기중단이앞당겨지는변경은별도로기록한다. 부모최종scopedPASS와이번설계가능성은전체P8/25수락/원문대조/CI승인을뜻하지않는다.
