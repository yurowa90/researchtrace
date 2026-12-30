# Post-collection 공식 초기 설계 교차검토

**판정: 확정 설계 blocker 없음.** 세 Set만 제거하고 state checkpoint·정렬 private 배열·픽셀별 flag로 대체하는 공식안은 기존 독립 설계와 일치한다. 아래 원본 전제 검사와 historical assertion 보존이 완료되면 정해진 최소 구현 단계로 진행할 수 있다. 이 검토는 후보 구현/최종 PASS 또는 실제 PDF 수락 판정이 아니다.

## 대상·검증 상태

- 현재 저장소 `~/orca/workspaces/researchtrace/trace-p8-post-collection-ledger`, branch `codex/p8-post-collection-ledger`. 시작 HEAD는 `5504195c223801b4a273e7bb3fbd562fab0efc82`, 최종 읽기 시 HEAD는 `d98071707a8ce52bd4168c98ec6ca9507add54e9`였다. 담당이 커밋한 것은 아니다.
- 검토 시작 시 제품과 `tests/fixtures/record-extract/sparse-provenance-before-post-collection.ts` SHA가 모두 **`03f62c9da795e0b9409d1f2e67a52a43070049aaf9b2b08b4c24866bd514eebc`**임을 확인했다. 이 설계 검토의 source 기준은03f다. 문서 최종 해시 확인 시 live 제품은 다른 담당 작업으로 `7779dc9cca25d76f059940277f79aa915c2753d31390d10cb17aa8cd72be1025`로 변경되어 있었다. 새 구현 본문/diff는 이번 교차검토에 포함하지 않았으며 해당 후보의 통과 판단이 아니다.
- 공식 입력 `/tmp/trace-opus-p8-profile-review-20261025/post-collection-initial-parsed.json` SHA `66d40c5f6e553aa2f3eb066337b332cbf572d4149ad099290d1650a53eb601d4`. 기존 `/tmp/p8-post-collection-ledger-design.md` 및 공개 독립 safety38을 대조했다.
- 총괄 보고: 초기 공식14 baseline9 PASS/5 RED에는 뒤쪽 F03 literal 미도달 누락이 있었다. 별도 원본9 exact premise에서4개 수동 산식 오류를 발견·교정한 뒤 공식15=10 PASS/5 genuine RED, combined104=90 PASS/14 genuine RED를 확인했다고 보고받았다. independent38=35 PASS/3 RED도 총괄 보고다. 직접 실행하지 않았다.
- 최종 단계에서 historical3파일의 시작 HEAD 대비 diff와 교정된 공식 테스트를 읽었다. 제품·시험·저장소 문서 수정, 모델·브라우저·실자료 접근·실행·커밋은 하지 않았고 이 `/tmp` 문서만 작성했다.

## 설계 계약 대조

1. **메모리 Δ**. 각 push의 `Δ=8(L+O+K)`는 이미 선청구된 private 배열이 아니라 중복 Set3개의 비용이다. 수집·coverage 전까지 동일, 옛 :406 이후 commit 전까지 `newResident=oldResident−Δ`, commit 및 같은 cap의 finish lease는 동일하다는 증명이 맞다. scalar flag 이외 새 저장이 없고 실제 남는 배열/owned/padding/origin/latest 비용을 그대로 내므로 resource guard 우회가 아니다. 전체 peak 식은 한 push의 두 구간뿐이면 `max(collectionPeak,postPeak−Δ)`이고, 전체 stream/finish에는 이전 peak와 finish peak도 max에 포함해야 한다. 공식 설명의 finish-dominated 예시는 이 확장을 전제로 타당하다.

2. **guard와 검증 순서**. 옛 Set reserve 위치를 `guard("open")`로 대체하여 coverage 뒤/D 앞의 state checkpoint를 남기는 안은 적절하다. D·changed authorization·padding·history/noop·contributes·alpha·assessment의 상대 위치를 유지한다. 기존 :406 LIMIT이 DERR의 unchanged-D ERROR로 바뀌는 양성 사례가 no-bypass를 검사한다. 정상 source/byte/geometry와 N1·commit·cleanup은 변경 대상이 아니다.

3. **binary flags와 작업량**. clipped authorization만 `sortedHas(clipped,p)`로 바꾸며, overwrite/clear는 merge pixel마다 각각1회 검색해 prior-origin loop 밖의 scalar로 사용한다. `O(C log(1+L)+M(log(1+O)+log(1+K))+V)`이며 원 V 방문에 log배수를 붙이지 않는다. 기존 `&&/||`, different/nontext/noop 의미 및 originVisits charge를 그대로 유지한다. private strictly increasing 배열에 대한 boolean 동등성이 근거이며 source 권한을 새로 부여하지 않는다.

4. **기존 사전 Set 할당**. 원03f는 Set을 만든 뒤 청구한다. 이번 제거로 이 세 중복 할당은 없어지지만 이는 기존 문제의 해당 위치만 제거하는 것이다. 전역 allocation policy, 다른 ledger, cap을 고치는 범위로 확장하지 않는다.

5. **호환성의 범위**. 충분한 cap에서 같은 정상 입력은 paints/origins/finalFrame/nonpeak stats/byte trace/lease가 같아야 한다. 옛 LIMIT을 넘어 이후 paint까지 진행하는 경우에는 옛 실패 trace 전체와 같을 수 없으므로, 공식의 “trace 동일”을 그런 입력에 무조건 적용하면 안 된다. 이 경우 새 LIMIT 또는 충분한 cap의 F03와 같은 의미 결과만 허용하는 sweep oracle은 적절하다. timeout/RSS 동일은 증명하지 않는다.

## 선테스트의 근거와 미확인 경계

- 독립 `tests/trace-extract-p8-post-collection-safety.test.mjs:155`는 G64의512 byte 읽기뿐 아니라 첫 LIMIT 생성 stack을 선택한 reserve call 위치에 대조한다. 따라서 단지 수집 이후의 다른 reserve였던 경우를 capability 전제로 오인하지 않는다. :211의 all-changed exact348→324는 unchanged 압축과 다른 이번 Δ24 절감을 겨냥한다.
- :262의 AST는 중복 Set3개 제거·flag 각1회·prior loop 밖을 검사한다. :317은 packed/sortedHas/list/reserve 및 전체 owned/padding collection의 token 보존을 요구한다. 공식 static test의 문자열 shape는 이를 보완하지만 전체 diff/조건 동등성 검토를 대신하지 않는다.
- 독립 :483 이후는 alpha/subset/list 오류, :534 이후는 늦은 byte LIMIT와 validation 순서, :583은 debt exact/−1, :595는 caller 목록 mutation, :624는 finish lease, :658은 source/byte/iterator-exhaustion poison을 다룬다. 공식 poison은 swallowed nested push도 보완한다. 이 범위로 private resident의 모든 순간이나 모든 native/browser 수명을 직접 관측했다고 주장하지 않는다.
- **F03 exact9 별도 premise가 실제 오류를 발견했다.** 공식 nonempty loop는 첫 MIXED의 NEW RED에서 중단되므로 뒤8개의 F03 literal이 초기 baseline에서 실행되지 않았다. 총괄이 추가한 독립 premise가 아래4개 오류를 발견했고 교정 후 모두 exact 및 exact−1을 재확인했다고 보고했다. F03 peak/semantic/module-load/fixture 설정 실패는 신규 capability RED도 원본 결함도 아니다.
- 앞선 이 문서 초안의 “수동 산식과 모순없음” 문장은4개 계산을 충분히 확인하지 못한 잘못된 판단이어서 철회한다. 총괄의 공개 합성 결과 `/tmp/p8-post-collection-frozen-goldens.json`과 fixture의2-paint manifest, source :247의 `reserve(manifest.length*64+4)`를 읽고 아래처럼 재계산했다. 원 공식 JSON은 그대로 보존하고 실행용 전제/literal과 수정 메타데이터만 교정하는 것이 맞다.

| 사례 | 공식 잘못된 F03→NEW | 교정 F03→NEW | F03 두 번째 push의 peak 합 |
|---|---:|---:|---|
| changedToInitial | 309→301 | **373→365** | 252+16+17+8+64+16=373 |
| opaqueSame | 317→301 | **381→365** | 252+24+9+16+64+16=381 |
| clearSame | 301→285 | **365→349** | 252+24+9+16+64=365 |
| nontextSame | 301→293 | **365→357** | 252+16+9+8+64+16=365 |

모든4개 fixture에는 manifest2개가 있어 초기 charge가 `64*2+4=132`인데 공식은1개분68로 계산하여64를 누락했다. 첫 push commit 후 resident252는132+assessment64+origins40+latest16이다. 위 표의 이어지는 항은 각각 새 목록비용, 수집임시비용(U16 또는 unchanged8 + padding1), 중복 Set Δ, 새 assessment64, 추가 origin membership16(해당 경우)이다. NEW는 이 단계의 Δ8/16/16/8만 제거한다. 이는 알고리즘 오류가 아니라 선테스트 수동 literal 오류다. 나머지5쌍740→732/4268→3756/276→260/317→309/229→221은 교정 대상이 아니다. 교정된 공식파일 :401–428에서9개 독립 F03 premise와 NEW strict exact를 직접 읽었다; 실행 통과는 총괄 보고다.

## 비차단 정정 및 historical assertion 유지 조건

**G1024 이름의 표기 오류:** 원 공식 test 제목은 “padding-ledger migration dominates”지만 fixture는 width1024에 tile0..63, support=clipped0..63으로 처리한64pixel이 모두 U다. padding은 없다. peak1492는 **sameSet→sameBits의 unchanged-U 이관**이다. 산식은 base1220 + old sameSet128 + pending16 + new sameBits128 =1492이며, 원본1924·후보1492와 같은 cap finish4356 산식 자체는 맞다. 현재 실행용 테스트 제목이 “unchanged-U ledger migration dominates”로 정정된 것을 읽었다.

Historical3파일의 최종 읽은 diff는 기존8bd/704 oracle을 유지하고03f exact를 SHA-pinned F03에서 실행한다. owned-memory의740/4268/276은 F03에서 보존하고 NEW732/3756/260 exact 및−1을 추가한다. tile-memory의236/244는 F03에서 보존하고 NEW228/236 및−1, tile-safety의230은 F03에서 보존하고 NEW222 및−1을 검사한다. Δ0·N1·COMBINED lease는 변경하지 않았다. all-changed 옛 exact는 F03↔8bd에 남고 추가 NEW 역사경계 block 자체는 LIMIT도 허용하지만, 공식 새 테스트에서 같은 strokeD/changedOnly/changedToInitial에 각각309/221/**365** strict exact 및−1을 요구하므로 단순 `peak≤`로 새 절감 검증을 대체한 상태가 아니다. nonpeak 의미·byte trace assertion도 유지된다. 이는 읽은 diff의 구조 판단이며 combined104 실행은 총괄 보고다.

최종 구현 gate는 F03 모든 premise의 독립 통과·RED 원인 구분, historical 보존 및 NEW 엄격 expectation의 선커밋, 제품 변화 범위를 세 Set 제거/guard/조회 치환으로 제한하는 것이다. 이 조건 외 추가적인 전면 설계 차단은 발견하지 못했다. 실제 원문·진단 값은 입력받지 않았으며 이 판단을 실제 PDF 또는 전체25건 완료로 확대하지 않는다.
