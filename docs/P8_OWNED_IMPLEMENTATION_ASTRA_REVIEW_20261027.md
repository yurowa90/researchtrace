# Owned memory 후보 독립 구현 검토

**결론: 확정 blocker 없음.** 후보는 공식 선설계의 분리 ledger·unknown16 선청구·pending16 이관·seen 기반 재구성 및 N1 guard 계약을 충족한다. 총괄의 동결 후보 회귀 검증 및 후속 공식 검토를 진행할 수 있다. 이 결론은 실제 PDF 성공·전체 P8·25건 원문 대조 완료 판정이 아니다.

## 검토 대상과 실행 경계

- 저장소 `~/orca/workspaces/researchtrace/trace-p8-sparse-owned-workspace`, branch `codex/p8-sparse-owned-workspace`, 선테스트 HEAD `4424c031efa00259774460ec70b45e831ca94755`.
- 후보 `lib/trace/record-extract/sparse-pixel-provenance.ts` SHA256 **`03f62c9da795e0b9409d1f2e67a52a43070049aaf9b2b08b4c24866bd514eebc`**.
- HEAD 원본과 frozen fixture SHA 모두 `8bd1d18a90164b0dd869bac1e4ae911a438d036e2fb6c956fd8fc899af60ef99` 확인. `git diff HEAD -- 해당 TS`는52삽입/24삭제이며, 확인 시 tracked diff는 이 제품 한 파일이다.
- 공개 공식 설계·교차검토와 두 선테스트를 대조했다. 선테스트 main SHA `be7e5e078098c22e0c26b5cdac648bf272b40af6837f0c403415267b1133eafa`, safety SHA `17201b3726d9541f6c3f8bbbbd002e4f1e349d42f6e793ced6506e56816e593a`.
- 직접 수행: source/diff/테스트 읽기, SHA 확인, 체크리스트 및 이 문서 작성. 제품·테스트 수정, 테스트 실행, 모델·브라우저·실자료 접근 없음. 총괄의 baseline33=19 PASS/14 genuine RED는 전달 결과다. 검토 완료 시 총괄은 후보145/145(33+기존112), 전체3465/3465, full lint/type/scoped format PASS를 보고했다. 이 담당이 재실행한 결과는 아니다. 공식 scoped final은 진행 중으로 전달받았다.

아래 행 번호는 위 후보 TS다. 검토 기준은 `/tmp/p8-owned-final-review-checklist.md`에 별도 보존했다.

## Blocker: 없음 — 주요 판정 근거

1. **pending16과 환급 소유권**(:354–392). 중복 검사 후 원16 선청구를 유지한다. changed는 pair16을 남기며, unchanged Set은8만 환급, existing bitset은16만 환급한다. migration은 pending16이 살아 있는 상태에서 B reserve→allocate→old sameSet copy→`8*sameSet.size` 환급→clear→current bit→pending16 환급 순서다. old Set 크기는 clear 전에 사용하며 두 환급은 서로 다른 소유분이다. reserve/allocate가 실패하면 뒤 환급으로 진입하지 않는다.

2. **분리 회계와 transient 상한**(:314–321, :362–392). `padSet/padBits`와 `sameSet/sameBits`가 별개다. unchanged 이관 조건은 sameSet만의 `8I_m≥B` 및 기존 BITSET_MAX_BYTES이며 padding 원소를 섞지 않는다. 정상 prefix에서 `new=base+16C+S≤base+16C+16I=old`, 이관 순간 `8I_m+B+16≤16I_m+16`이 구현의 실제 순서와 일치한다. sameBits가 생기면 다시 이관하지 않는다. 큰 domain에서는 Set을 유지하고 인덱스는 Math.floor(pixel/8)를 써32bit alias를 만들지 않는다. all-changed에서 same ledger entry/bitset 비용은0이라 원 logical peak와 같다.

3. **N1·새 환급 차단**(:210–214, :372–397). reserve의 stateopen 검사가 cap 및 resident 증가보다 앞에 있다. post-packed guard(:374)는 continuity·changed pair 저장·unchanged Set/bit write·새 환급·padding 저장보다 앞이다. caller의 byte/property callback이 same-pixel pending16을 revoke했더라도 이 guard를 통과하지 못하므로8/16을 환급하지 않는다. 기존 padding migration은 bytes 이전이지만 바로 앞 reserve의 state guard로 poison을 거부한다. guard에서 환급까지 private 수치/owned collection 연산만 수행하며 caller bytes를 재조회하지 않는다. 마지막 tile iterator의 callback은 유지된 수집 후 guard(:401)가 차단한다.

4. **source poison·수명**. source snapshot/검증·list·busy ownership·catch의 state 우선·finally·finish/lease/revoke는 diff상 변경하지 않았다. source getter에서 dispose 또는 swallowed nested failure가 발생한 뒤 list의 reserve(길이0 포함) 또는 이후 reserve는 새 state guard로 거부된다. source getter를 미리 읽는 새 code도 없다. safety:495의 실제 getter는 push 전에 spread되지 않고 정상 control과 함께 사용된다. 중첩 호출이 outer flag를 지우거나 poisoned session을 commit할 새 경로는 발견하지 못했다.

5. **관측된 unchanged만 재구성**(:402, :434–441, :470–475). coverage는 changed 또는 sameSeen을 요구한다. observedAfter와 merge는 둘 다 Map miss 때 sameSeen을 확인하고서만 latest/initial을 읽는다. merge의 sorted union 방문1회는 그대로이고 현재 pixel의 latest 변경 전에 before/after scalar를 정한다. unchanged pair 배열·전체 after buffer·추가 caller byte 읽기는 없다. 다른 pixel의 prior color를 current initial로 오인하는 shortcut도 없다.

6. **D·alpha·temporal 의미와 실패 순서**(:402–441). D 검증은 수집 후 guard→coverage→원 세 Set 생성/청구 뒤에 남고, sameSeen-only D는 실패한다. changed Map 순회는 원 변화 pixel의 삽입 순서를 유지한다. padChanged 거부는 같은 단계다. contributes는 clipped의 changed entry, unchanged/noop는 changed Map emptiness와 padChanged로 계산한다. overwrite/clear는 재구성된 after로 원 alpha 검사를 유지한다. 이후 origin sharing·disturbance·nontext contamination·clear·latest·history·permanent 로직은 diff에 변경이 없다.

7. **한도·부채 보존**. read/membership/originVisit의 cap·charge 식, BITSET_MAX_BYTES, byte/geometry/source validation을 바꾸지 않았다. 새 순회는 sameSet migration1회이며 B≤8I_m 조건이 zero-init 비용까지 이미 관측한 I_m에 묶는다. 정상 commit의 임시 resident 제거 및 영구 회계는 원본과 같다. 원본 성공/ERROR 보존과 old LIMIT에서 새 성공/ERROR/LIMIT으로 이어질 수 있는 capability를 구분한다. poisoned path 조기중단은 별도 명시된 N1 변경이다.

## Non-blocker / 증거를 과장하면 안 되는 점

- main N1의 lateReads7/0은 이 후보가 실제로 선택한 post-two-packed guard 위치와 일치한다. 더 이른 guard를 배제해야 하는 보편 안전 계약은 아니다. safety의 prefix oracle은 더 이른 중단도 허용한다.
- main/safety allocation·collection sentinel은 **숫자 resident 환급 및 이미 만든 bitset 직접 write를 관측하지 않는다.** 이번 no-post-poison-refund 판정은 위 지배관계와 단일 소유분의 정적 검토에 근거하며 “resident 동적 관측 PASS”라고 부르지 않는다.
- huge-domain tiny fixture는 Set 경로와 high-id 구분을 검증한다. 8I≥B까지 실제 도달한 초대형 threshold의 runtime 증거는 아니다. 구현의 BITSET_MAX_BYTES 조건은 정적으로 확인했다.
- 새 empty Set·helper closure의 엔진 header/GC/RSS는 기존 logical working-buffer 모형에 포함되지 않는다. 논리 peak dominance를 물리 메모리·wall-clock 동등성으로 확대하지 않는다.
- earlierTextSupport의 기존 >>>3 사용(B4), clipped/overwrite/clear Set 생성 뒤 청구의 기존 순서는 바꾸지 않았다. 이번 범위의 새 해결로 보고하지 않는다.

## 미검증 / 총괄 인계

- 후보145 및 전체3465·lint/type/scoped format PASS는 위 총괄 보고로 기록한다. 공식 최종 독립 검토 결과는 아직 미수신이다. 선테스트 수치·guard 이름만으로 미수신 검사의 PASS를 추론하지 않는다.
- 실제 Chromium reader/native descriptor·lease 통합, 모든 예외 cleanup, 실제 PDF 수락 및 필드 원문 대조를 이 정적 검토로 증명하지 않았다. main의 특정 finish lease3944 사례도 전체 cleanup 증거가 아니다.
- 승인된 로컬 진단의 완료 prefix I>0은 이 가설의 진행 근거다. 전체 U의 비율·절감량·실제 PDF 개선 여부는 여기서 판단하지 않는다.

검토 완료 시 SHA를 다시 확인했으며 후보는 **03f62c9da795e0b9409d1f2e67a52a43070049aaf9b2b08b4c24866bd514eebc로 불변**이다. 보고받은 총괄 회귀 결과와 정적 검토 사이에 **추가 구현 차단은 없다.**
