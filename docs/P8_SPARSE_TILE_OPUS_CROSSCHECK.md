# Sparse tile Opus 설계 교차검토 — 구현 전 차단 조건

**결론: 현재 설계 그대로의 보편적 dominance/작업량 주장은 성립하지 않는다.** Q1의 동적 geometry getter 동작을 승계하면서 U pixel마다16B를 선청구하면 원본 성공→신규 LIMIT 반례가 생긴다. 원본 LIMIT 입력의 읽기 중단 시점 변경만 승인받는 것으로는 이 문제가 해결되지 않는다. 아래1을 먼저 설계 결정하고,2의 residual 이관 규칙을 명확히 해야 한다. 코드/시험을 수정하거나 실행하지 않았다.

입력은 `/tmp/trace-opus-p8-profile-review-20261025/planner-final-sparse-design-parsed.json`의 sparseDesign, child `docs/P8_SPARSE_TILE_INDEPENDENT_RISKS.md`, 공개 원본/신규 선테스트다. child HEAD `174a5a5e67d7edac3fcc72e0485ab23c24ac777f`; 원본 `lib/trace/record-extract/sparse-pixel-provenance.ts` SHA256 `704598a6f6d1bb276aeafc942398d252a51d42d0da9e7bdabd8b1e812c4d13d6` 확인. 총괄이 보고한3건=2 PASS/1 capability RED 및 원본64tile peak1236/1000 LIMIT은 본 검토자가 재실행한 결과가 아니다. 현 baseline 시험에는 아래 동적 getter/residual 전제가 없다.

## 1. 확정 설계 반례: 실제 방문 수가 선청구 area를 넘음

원본 `:296–303`은 tile.width를 validation/area 계산에서4회 읽는다. `:314–317`은 loop 조건과 offset에서 다시 읽는다. 따라서 Q1은 비정수/범위 밖 id만의 문제가 아니다. **width getter가 최초4회1, 이후2를 반환**하면 area=1을 청구하고 서로 다른2pixel을 방문한다. 설계 dominance의 `삽입 pixel≤A_k`, work의 `실제 방문 수≤readBytes/8`가 모두 거짓이다.

실행 담당자용 공개 가상 입력(텍스트 명세, 미실행):

- page width64,height1, initial=[255,255,255,255], manifest는 source id0의 text-fill1개. read/membership/origin cap은 충분히 크게, peak cap308.
- packet support=clipped=[0,1], overwrite/clear=[], boundaryContact=false,outsidePage='unknown', D 없음.
- tile.x=tile.y=0,tile.height=1. tile.width만 위 접근 횟수 getter다.
- beforeRGBA는 `{length:4}`에 index0..7을 모두255로 가진 일반 ArrayLike. afterRGBA도 length4지만 index0..7은 두 번의 [0,0,0,255]를 가진다. 배열/typed-array 길이 제약을 임의로 추가하지 않는다. 원본은 ArrayLike를 허용한다.
- 초기 width 검사4회는1, 첫 loop 조건부터2. 두 pixel의 offset은0과4이므로 모든 읽은 channel이 유효하다. 두 pixel 모두 support/clipped에 들어가고 변화·continuity·coverage를 충족한다. finish는 finalRGBA 없이 수행한다.

원본 논리 peak 산식은 constructor68 + lists32 + tile16 + clippedSet16 + assessment64 + permanent(2×56) = **308**. readBytes는8, memberships는4,currentOriginMemberships는2,originVisits는0이다. 신규 U Map은 두 pixel에32를 청구하므로 동일 나머지 경로에서 **324**가 필요하다. cap308이면 원본 성공/신규 LIMIT, 충분한 cap에서도 신규 peak324>원본308이다. 이 계산은 소스에서 도출했으며 실행 결과로 표현하지 않는다.

필수 추가 시험: 이 입력의 원본 exact308 성공·307 LIMIT와 읽기 trace를 먼저 고정한 후 신규의 동일 결과/peak dominance를 요구한다. 해결책은 아직 정해지지 않았다. geometry snapshot/새 거부는 Q1 동치 계약을 바꾸고, 실제 저장량 청구를 생략하면 신규 메모리 모델을 약화한다. 일반 입력을 stable-geometry로 제한한 조건부 보증으로 바꾸려면 현재 API 전체 성공 보증을 철회하는 별도 결정이 필요하다. 낮은 원본 LIMIT 경로만의 승인으로 묵시 처리하지 않는다.

## 2. Residual 이관의 transient 증명에는 추가8X를 넣을 수 없음

정상 고정 geometry로 실제 방문 수≤A가 성립하더라도, 이관 시 Pm개의 기존 Set 중 X개가 residual이면 이관 구현을 분명히 해야 한다.

- 같은 Set을 유지하면서 bitset에 옮긴 정수 id만 삭제: transient `8Pm+B≤16Pm`(이관 조건 B≤8Pm), 이후 `B+8X`. resident 감소는 **8(Pm−X)**다. 이는 단가 모델 내 증명이 가능하다.
- residual을 별도 Set/배열에 복사한 뒤 기존 Set을 clear: transient `8Pm+B+8X`. 설계 peak 식에는 실제 이 항이 있지만 dominance 문장에서는8X를 빠뜨렸다. B≤8Pm만으로16Pm 이하를 증명할 수 없다.

가상 임시 중복 반례: count1024→B128, Pm=16개가 모두 서로 다른 fraction id, X=16, 다음 padding 삽입 직전 이관. 복사형 transient384B 대 원본 현재 tile area17의272B. 빈 support text packet이면 원본 전체는 constructor68+272+assessment64=404, 복사형 이관은68+384=452까지 올라갈 수 있다. 정수 geometry 검증 뒤 x getter만 fractional 값을 내는 Q1 입력으로17개 다른 half-integer padding을 만들고 bytes는 모두unchanged로 둔다. 이것은 **residual을 복사하는 방식에 대한 조건부 반례**이며 미구현 설계가 실제 그 방식이라고 단정하지 않는다.

필수 시험: 전환 직전/정확 threshold/다음 삽입, residual0/전부/혼합, 두 번째 전환 없음, 이관 뒤 동일 NaN·fraction·범위 밖 id의 duplicate를 byte read 전에 거부. NaN은 Set/Map SameValueZero로 한 key이고 −0/+0도 같다. geometry getter는 문자열 id도 만들 수 있으므로 non-number도 residual로 보존해야 한다. U의 owned 목록은 안전 정수만 포함한다. 이분탐색에서 `<`/`>`가 모두 false면 equality로 처리하는 구현은 NaN을 잘못 U로 분류할 수 있다. 정확 equality/정수·범위 판정은 저장 분류에만 쓰고 새 입력 거부로 바꾸지 않는다.

## 3. 필수 추가 시험 — 기존3건에서 빠진 경계

1. **원 read 순서 그대로.** geometry getter와 tiles iterator 자체에 trace를 달고 width/y/x/height 값이 달라지는 사례를 위1과 함께 검사한다. 현재 시험 `traced`는 `:32`에서 `{...t}`를 먼저 수행하고 `:38`에서 `p.tiles.map`을 사용한다. 이를 동적 getter/원 iterator 사례에 그대로 적용하면 원 accessor를 미리 평가·snapshot하여 반례를 지운다. 기존 정적 tile proxy trace는 유용하지만 Q1 증거가 아니다. before4→after4, continuity, duplicate의 byte 접근0도 각각 고정한다.
2. **D·padding·최초 오류.** D-only 변화→다음 paint의 continuity, D∩clipped origin1회, D에unchanged/누락tile, clipped에 있어도 D에서 빠진 변화, 마지막changed padding 뒤 invalidbyte/duplicate, coverage 누락+changedpadding, D검사 실패+changedpadding을 묶는다. padChanged는 모든tile byte검사→support coverage→기존sets/reserve→D검사 다음에만 거부한다(`:325–340`). padding을 값 미보관 대상으로 삼더라도 전체unchanged/geometry noop은 유지한다. Q3 Set생성/청구 순서는 이번에 바꾸지 않는다.
3. **count/B/bit offset.** width×height×4의 safe integer 상한을 그대로 유지하고 B는 Math.ceil(count/8)로 계산한다. `>>>3` 같은32bit 잘라내기로 B 또는 byte index를 만들지 않는다. count가2^32 이상인 page에서 아주 작은 text tile, 낮은 peak, far global pixel duplicate를 고정하면 거대한 bitset을 불필요하게 할당하거나 id를 wrap하는 오류를 잡을 수 있다. manifest는 geometry-fill을 사용하지 않아 기존 earlierTextSupport 경로와 섞지 않는다. count8k±1과 B threshold exact/−1도 포함한다.
4. **회계/작업/폐기.** readBytes는 기존 area×8 선청구, list memberships는 snapshot길이, originVisits/live membership·permanent merge는 원본대로 둔다. binary search 비용을 membership/originVisits로 추가 청구하면 원본 성공을 false LIMIT으로 만들므로 설계의 “새counter 없음”과 일치하지 않는다. 대신 실제 방문 수V를 써서 `O(V log(s+d+1)+Pm+B)`라고 조건을 명시한다. Q1 아래 V≤readBytes/8은 보장되지 않는다. 실패한 push 이후 push/finish/result publication 거부, 성공뒤 caller변이 불변, 두 paint의 temporary 반환과 누적 debt 유지도 원본과 대조한다. 브라우저 lease 검증은 별도다.

## 수락 경계

원본에서 성공/ERROR인 모든 공개 입력의 동일 결과·동일 caller read를 보장하려면 위1의 반례가 해소되어야 한다. 원본 LIMIT에서만 SUCCESS/LIMIT/ERROR 및 읽기 중단 위치 변화 허용이라는 현재 정책은 아직 이 반례를 포함하지 않는다. 사용자 승인 대기 상태와 구현 보류를 유지할 근거가 있다.

U만 저장하고 D를 owned binary search로 대체하며 padding 검증을 원래 시점에 하는 큰 방향 자체에서 추가 semantic 반례를 발견한 것은 아니다. 다만 현재 proof의 적용 범위와 residual 메모리 계산은 수정이 필요하다. 공개 산술 관측 API의 기존 허점을 source/native 권한이나 검증 강화로 설명해서는 안 된다. 이 문서는 planner scoped PASS나 실제 P8 수락을 재판정하지 않는다.
