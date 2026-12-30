# Owned memory 공식 선설계 교차검토

**판정: 조건부 구현 가능. 독립안 및 실행한 합친-ledger 반례와 대조했을 때 현재 설계를 막는 확정 반례는 없다.** 아래 계약을 선테스트에 명확히 고정하고 원본 premise/신규 RED를 총괄이 확인한 뒤, 해당 범위의 한 파일 구현으로 진행할 수 있다. 공식 응답의 `FEASIBLE_CONDITIONAL`, 16건·10 RED·6 guard 및 peak 수치는 실행 결과가 아니다. 이 담당은 이번 검토에서 코드·테스트를 수정하거나 실행하지 않았다.

입력은 `/tmp/trace-opus-p8-profile-review-20261025/owned-memory-initial-design-result.txt`(SHA256 `c5746953566f0f1fbcb12a778afeb36209dbe77b9227ab83a7d46671e3777f23`), 기존 `/tmp/trace-p8-owned-memory-independent-design.md`, 공개 제품이다. 제품 경로는 `~/orca/workspaces/researchtrace/trace-p8-sparse-owned-workspace/lib/trace/record-extract/sparse-pixel-provenance.ts`, 이번 확인 SHA는 여전히 `8bd1d18a90164b0dd869bac1e4ae911a438d036e2fb6c956fd8fc899af60ef99`다. 확인 시 다른 담당의 신규 pretest 두 파일이 untracked였으며 열거나 수정하지 않았다. 아래 행 번호는 이 제품 기준이다.

## 1. 메모리 증명: 분리 ledger와 pending16이 핵심

공통 base에 이전 permanent·owned 목록·동일 padding 비용을 포함하고, 완료한 unchanged U 수를 I, changed U 수를 C라 두면 원본은 `base+16C+16I`, 후보는 `base+16C+S`다. Set에서는 `S=8I`, bitset에서는 `S=B≤8I_m≤8I`이며 `B=ceil(count/8)`. 이 관계는 정상 non-reentrant 실행의 logical working-buffer 회계에 대한 것이다.

- unknown U는 원 위치(:352)에서 양쪽 모두16을 선청구한다. byte를 읽어 unchanged임을 확인하기 전에8만 청구하는 안이 아니다.
- 이관 순간 **pending16을 유지**하면 후보 추가 live량은 `8I_m+B+16≤16I_m+16`. B의 선청구·할당·이관 후 old Set의 `8I_m`만 환급하고, 현재 unchanged bit를 기록한 후 pending16을 환급한다. 두 환급의 소유분이 다르다.
- padding의 threshold·비용·이관 시점은 그대로다. 다른 ledger의 원소 수나 절감분을 이관 조건에 더하지 않는다. 실제 합친-ledger 반례의 원본 peak284→332 회귀를 방지하는 조건과 정확히 일치한다.
- 후속 origin/latest free 및 reserve가 동일해야 공통 base 변화도 동일하다. commit(:515)의 `startResident+permanent`가 같으므로 다음 push와 같은 cap에서의 finish lease도 같다. 최종 peak 감소량을 단순8I 또는16I−B라고 단정하면 안 된다.
- 정상 all-changed U에서는 same ledger가 비어 있으므로 현재 logical 회계상 peak가 같다. Set/Map 객체 header·엔진 RSS·GC는 이 모델의 증명 대상이 아니다.

새 bitset은 count에 비례한 **상한이 있는 page bitmap**이다. 응답의 “no frame-sized typed allocation”은 RGBA frame을 새로 만들지 않는다는 의미로 한정해야 한다. page 비례 typed allocation 자체가 없다고 해석하면 부정확하다. 이관은 한 번이며 B≤8I_m이므로 zero-init·이관의 추가 작업도 O(I_m)에 포함된다. existing support/D membership 및 모든 원 byte 검사는 그대로다.

수동 산식을 재대조한 결과(이번에 실행하지 않음):

| 가상 fixture | 원본 / 후보 예상 peak | 후보의 지배 항 |
|---|---:|---|
| U64 unchanged, clipped=[] | 1668 / 652 | base580 + bitset8 + assessment64 |
| U64, changed63·clipped=[63] | 1740 / 740 | base588 + U24 + clippedSet8 + assessment64 + origins40 + latest16 |
| support=clipped64, changed1 | 5268 / 4268 | base1092 + U24 + clippedSet512 + assessment64 + origins2560 + latest16 |
| count1024, I=16/17/18 | 516/540/564 → 388/476/484 | I17부터 이관 transient가 peak 결정 |
| I17 후 padding17 | 732 / 588 | base204 + sameBits128 + padSet128 + new padBits128 |
| 실제 합침 반례 fixture, ledger 분리 | 284 / 276 | I1만8B 절감, same migration 없음 |
| HIGH의 owned2·clipped2 | 292 / 276 | 큰 domain에서 sameSet16, permanent 동일 |

COMBINED finish는 permanent132+borrowed4096=4228, cap284이면 extra3944다. finish까지 포함한 peak와 push-only peak276을 혼동하지 않는다. 모든 수치는 원본 premise 먼저 확인해야 하며 틀린 수동 literal 때문에 실패하면 신규 capability RED가 아니다.

## 2. 재구성·검증·source 계약

관측한 unchanged U에만 `sameSeen` 증거를 둔다. missing id에 initial fallback을 제공하면 coverage를 위조하므로 금지다. 정상 수집 중 latest는 변경되지 않고, sorted merge(:439–447)가 clipped∪D의 각 id를 한 번만 방문한다. 따라서 해당 iteration이 latest를 바꾸기 **전에** `v=latest.get(pixel)??initial`을 scalar로 읽으면 원 before=after를 재구성할 수 있다. 다른 id의 latest 변경은 이 값을 바꾸지 않는다. 재구성 helper가 매 unchanged마다 pair 배열을 만들거나 caller bytes를 재읽지 않도록 구현에서 확인한다.

필수 소비부 대조:

- coverage(:379)는 changed Map 또는 sameSeen, D(:384–387)는 changed Map만 허용한다. unchanged D는 실패지만 **tile 수집·coverage·기존 Set reserve 뒤의 원 시점**까지 앞당기지 않는다. `unchangedDLaterBad`와 trace 대조는 조기 D 거부를 잡는 적절한 premise다.
- changed Map은 원 변화 pixel의 삽입 순서를 유지한다. 변경 허가(:389–396)와 padding rejection(:399)의 위치를 보존한다. 전체 unchanged와 contributes는 각각 Map emptiness/changed entry 여부로 대체할 수 있다.
- overwrite/clear alpha(:416–417)는 observed after를 재구성해 검사한다. unchanged라는 이유로 검사하거나 merge할 필요가 없다고 판단하면 안 된다. same-color origin, opaque disturbance, nontext contamination, clear, geometry-fill noop 및 history debt를 유지한다.
- source는 `source()`(:66–75)가 getter를 읽은 뒤 private frozen primitive 객체로 만든다. 새 메모리 표현이 source 권한을 주는 것은 아니다. `source(packet.source)`(:280) 이전/도중의 caller callback도 reentry를 일으킬 수 있다. reserve의 state guard는 이후 list reserve(:260, 길이0도 포함) 또는 다음 reserve에서 중단하고 원 catch의 state 우선(:518)을 유지해야 한다. source field를 늦게 재조회하거나 source getter를 제거하는 변경은 이 설계에 없다.

16개 제안에는 source getter poison 자체의 별도 literal이 없다. 최소 추가 확인은 packet.source 또는 그 필드 getter에서 dispose / swallowed nested push를 일으키고, 유효한 primitive source를 계속 반환하는 공개 synthetic case다. outer와 후속 finish는 NOT_VERIFIED, byte admission/새 ledger buffer allocation·refund·commit은 없어야 한다. 원 source snapshot 객체 생성까지 모두 없다는 주장은 하지 않는다. 테스트용 `{...packet}`/`{...source}`로 getter를 push 전에 호출해 premise를 없애지 않는다. 이는 기존 reentry 계약의 작은 보완이며 API 전면 재설계 요구가 아니다.

## 3. 새 환급과 N1: guard 위치 및 검증의 한계

reserve 시작의 `state!==open` 거부는 기존 N1에서 poison 이후 padding migration이 환급해 resident를 음수로 만드는 경로를 차단한다. 그러나 같은 pixel의 bytes에서 dispose하면 이미 낸16도 revoke로 사라진다. **reserve guard만 추가해서는 새 unchanged 환급을 보호할 수 없다.** before/after 두 packed 뒤·continuity/storage/refund 앞의 open guard가 필요하다는 공식안은 독립안과 일치한다. 원 E3/E4, nested push의 flag 소유권, finally, catch state 우선과 finish/release는 그대로 유지한다.

제안 N1의 `lateReads=7`은 첫 before channel에서 poison된 뒤 나머지 before3+after4를 읽고 위 guard에서 멈추는 **특정 구현 위치의 exact expectation**이다. 일반 안전 계약은 poison 뒤 부분 성공·commit·할당/저장/환급이 없고 읽기가 안전한 경계에서 중단되는 것이다. 더 이른 안전 중단을 선택하면0..7의 더 작은 값도 가능하므로, 7을 보편 요구로 고정하여 더 안전한 구현을 실패시키면 안 된다. 다만 사전에 post-two-packed 위치를 구현 계약으로 선택한 현재 후보라면7 exact는 타당하다. 정상 non-reentrant의 byte 순서/횟수 동일성은 별도로 유지한다. property poison의0도 해당 선테스트의 triggering property와 owned reserve 도달 premise에 의존한다.

N1의 intrinsic sentinel은 Uint8Array 생성 및 Set.add/Map.set을 관측한다. **숫자 resident refund나 이미 만든 bitset에 대한 직접 write는 관측하지 않는다.** 따라서 test 제목의 “no refund”를 sentinel PASS만으로 입증하면 안 된다. 새 refund와 bit write까지 마지막 caller read 이후의 open guard가 지배하고, guard와 환급 사이에는 caller callout이 없다는 코드 검토를 구현 gate에 포함한다. 내장 객체를 임의 패치하여 새 재진입을 만드는 모든 경우까지 이번 범위를 확대하지 않는다. 기존 정상/poison 선테스트와 이 정적 지배관계 검토의 결합이면 현재 범위에서 충분하다.

## 4. 검증 범위와 구현 gate

큰 domain Set fallback을 “검증하려면 약2^23 unchanged가 필요하다”고 일괄 표현하는 것은 부정확하다. `B>2^26`인 page에 owned pixel1개만 놓아도 거대 bitmap을 만들지 않고 Set에 저장·재구성하는 경로를 작게 검증할 수 있다. HIGH는 큰 id가32bit alias 없이 보존됨도 확인한다. 다만 **8I≥B라는 이관 threshold까지 넘긴 뒤 상한 조건이 실제로 이관을 막는 동적 경계**는 이 tiny case로 보증하지 않는다. 그 큰 premise와 cap 조건의 정적 검토를 구분한다.

공식 traced fixture는 명시적으로 own-data tile을 spread하므로, 정상 byte/tile get trace 대조에는 유효하지만 accessor geometry·source callback 전체의 검증 증거는 아니다. N1은 별도 hooked fixture를 직접 사용한다. 이 전제를 문서화하고 기존 descriptor/reentry 회귀를 그대로 유지한다.

구현 시작 조건은 (1) frozen8bd fixture SHA, (2) 각 RED 앞 원본 cap/의미/byte premise 통과, (3) 원본 성공/ERROR 및 정상 읽기 보존, 원본 LIMIT 이후 읽기·결과 변화와 poison 조기중단을 명시적으로 구분, (4) 분리 ledger·unknown16·pending16 이관·seen-only 재구성·D timing·환급 guard를 구현 범위로 고정하는 것이다. 16예측을 최종 PASS로 취급하지 않는다. 총괄이 완료 prefix의 I>0을 확인했다는 사실은 가설 진행 근거일 뿐 전체 U 분포·메모리 절감량·실제 PDF 수락을 보증하지 않는다. 실제 진단 수치·학생 자료는 이 검토에 제공받지 않았다.
