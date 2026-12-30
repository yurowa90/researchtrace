# Post-collection 후보 독립 구현 검토

**판정: 확정 blocker 없음.** 후보는 세 중복 Set 및 해당 비용 제거, state checkpoint 유지, private sorted membership과 pixel별 flag 치환의 승인된 설계를 그대로 구현했다. 총괄 회귀 결과 확인 및 별도 공식 최종 검토로 진행할 수 있다. 실제 PDF 수락·전체 P8·25건 원문 대조 완료 판정은 아니다.

## 고정본과 관찰 범위

- 저장소 `~/orca/workspaces/researchtrace/trace-p8-post-collection-ledger`, branch `codex/p8-post-collection-ledger`, HEAD `d98071707a8ce52bd4168c98ec6ca9507add54e9`.
- 검토 제품 `lib/trace/record-extract/sparse-pixel-provenance.ts` SHA256 **`7779dc9cca25d76f059940277f79aa915c2753d31390d10cb17aa8cd72be1025`**.
- frozen F03 fixture SHA256 `03f62c9da795e0b9409d1f2e67a52a43070049aaf9b2b08b4c24866bd514eebc` 확인.
- `git diff HEAD -- 해당 TS` 및 line-number source를 대조했다. 확인 시 미커밋 변경은 제품 한 파일9삽입/10삭제이며 시험 변경은 없다. 아래 행 번호는 후보 기준이다.
- 이 담당은 읽기·해시 확인과 본 `/tmp` 문서 작성만 수행했다. 제품/시험/저장소 문서 수정·실행·모델·브라우저·실자료·커밋은 하지 않았다. Sol의199/199 PASS는 총괄이 전달한 보고이며 직접 실행한 결과가 아니다. 총괄 전체/정적 검사와 공식 최종 검토는 작성 시 진행 예정 또는 진행 중이다.

## Blocker 없음: 실제 diff 근거

1. **source 검증·정렬 목록의 소유권**. `list`(:255–270), subset·kind/source/geometry 검증은 변경하지 않았다. private 복사본의 id는 safe integer·page 범위 내·엄격 증가로 검증된다. caller가 목록을 이후 변경해도 이 복사본에 접근하지 못한다. 따라서 Set의 membership과 unchanged `sortedHas`(:96–104)가 같은 boolean을 낸다. NaN/비정수는 사전 거부되고 −0/0도 동등하게 비교되어 membership 차이를 만들지 않는다. caller 배열 재조회·재정렬·새 snapshot이나 권한 변경은 없다.

2. **checkpoint·원 검증 순서**. coverage(:402) 뒤, D loop(:404) 바로 앞에 `guard("open")`(:403)를 남겼다. 삭제한 reserve의 state 확인을 함께 없애지 않았다. D는 여전히 changed entry를 요구하며, 수집/coverage를 지나기 전에 unchanged D를 거부하지 않는다. changed authorization(:412)은 D 분기를 그대로 두고 clipped 분기만 sortedHas로 치환한다. padChanged/history/noop/contributes/alpha/assessment 순서와 `observedAfter`의 sameSeen 조건은 그대로다. 원 reserve LIMIT을 넘어선 뒤에도 D/alpha 등을 빠뜨리는 경로는 없다.

3. **flags는 pixel당 한 번, prior loop 밖**. :473–474에서 isOverwrite/isCleared를 각1회 계산한다. 위치는 pixel·before/after/different 확보 후이며 `origins.get` 및 :478 prior-origin loop 전이다. prior마다 binary search를 반복하거나 flag 결과를 새로운 ledger에 저장하지 않는다. :479 originVisits charge 횟수/위치도 그대로다. 추가 검색은 private numeric 배열에만 접근하므로 원 caller byte/descriptor/iterator 읽기를 늘리지 않는다.

4. **기존 boolean 구조 보존**. overwrite 조회4곳과 clear 조회2곳이 동일값 flag로만 바뀌었다. 원 논리식은 각각 `(different || overwrite) && priorText`, `!different && currentSize && (nontext || overwrite)`, `nontext && !(different && overwrite)`, `cleared || (different && overwrite)`, `!cleared && !noop`로 동일하다(:481/:490/:493/:497/:507). unchanged opaque의 verification 훼손/공유 origin, nontext contamination, unchanged clear, different opaque의 제거·재추가 의미를 바꾼 조건 뒤집힘이나 괄호 누락은 없다. alpha는 merge flag로 대신하지 않고 :437–438의 원 시점에서 검사한다.

5. **메모리 Δ만 제거**. 없앤 것은 clipped/overwrite/cleared Set3개와 `reserve(8*(L+O+K))`다. 목록의 선청구8B/entry는 그대로며 신규 Set/Map/bitset/배열·refund를 넣지 않았다. 수집까지 원 resident가 같고, 옛 reserve 이후 commit 직전까지 후보 resident는 `Δ=8(L+O+K)`만큼 작다. 나머지 reserve/free/permanent가 동일하며 commit(:542)에서 양쪽 resident가 같아진다. 그래서 logical peak는 비증가이고 Δ0은 exact 동일, 이후 push와 같은 cap의 finish lease는 같다. 이전부터 있던 Set 사전 할당 문제를 이3개 구조 제거로 없앤 것이며 다른 allocation 정책을 고친 주장은 아니다.

6. **unknown16·cap·debt·수명 불변**. owned/padding 수집 전부와 unknown16 admission, pending16/sameSet 환급, N1 reserve/post-packed guard는 diff에 변경이 없다. 모든 MAX/cap, read/membership/originVisit charge, input/live membership 분리, origin/latest 영구 회계, source snapshot, busy/catch-state/finally, finish retain/release/revoke도 그대로다. 제거 비용 외에 실패를 catch해서 계속하거나 state를 되돌리거나 cap을 늘린 코드가 없다.

## 비차단 설명 및 남은 검증

- prior-origin O(V)는 유지하고 별도 검색은 `O(C log(1+L)+M(log(1+O)+log(1+K)))`다. scalar flags는 기존 logical per-entry 모형에 새 ledger 비용을 만들지 않는다. RSS/GC/wall-clock 동등성을 증명하지 않는다.
- all-changed도 중복 Set 비용 Δ가 있었으면 peak가 낮아지는 것이 이번 단계의 의도다. 앞선 historical3파일의 F03 exact 보존 및 NEW strict literal은 설계 교차검토에서 따로 확인했고, 이번 제품 diff는 그 시험을 변경하지 않았다. 교정된2-paint literal4개는 manifest 비용+64 누락을 바로잡은 전제이며 제품 변경에 맞춘 임의 완화가 아니다.
- scoped199 PASS는 구현 담당 보고다. 총괄 전체 회귀·정적 검사 및 공식 최종 독립 검토 결과는 별도로 받아 이 exact SHA에 연결해야 한다. 독립 선테스트의 AST/byte/lease/poison 범위만으로 모든 reader/native 수명 또는 실제 PDF 결과를 보증하지 않는다.
- 이번 정적 검토에서 제기할 추가 구현 수정은 없다. 후보 hash가 바뀌면 이 결론을 자동 승계하지 않는다.
