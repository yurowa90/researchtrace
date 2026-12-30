# P8 제한 영역 실제 변화 관측

상태: 43efd58 선 테스트·395a561 구현 뒤 3320530 비용 선회귀 3건을 추가했다. 총괄 34PASS/3RED 확인 후 최소비용 선검사·누적 제한 이진 탐색으로 보완했으며, 독립 후속1에서 두 P2 해결·새 차단 없음으로 검토됐다. marker 허용 증거가 아니며 기존25건 필드 검수·공식 Opus·최종 HEAD CI 조건을 유지한다.

## 목적과 경계

현재 실제 배경 helper는 단일 paint의 페이지 전체 B/U/C/A를 비교한다. 이후 모든 paint에 같은 전체 페이지 읽기를 반복하지 않고, 이미 확정한 제한 영역의 실제 전후 변화 이력을 관측할 수 있도록 별도 primitive를 둔다.

공개 한 셀 사례의 실측은 sparse pool 직전 resident78,101,588·reads92,268,256 bytes다. 이 중 기존 backdrop pool66,164,896 bytes가 예약돼 있으며, 닫힌 사각형 변을 덮는 축방향 source paint5개를 찾았다. 이는 허용 판정이 아니다. 아직 관측하지 않은 경계의 비용을 초과라고 단정하거나 전체 mask가 확보됐다고 주장하지 않는다. 근거는 Git 제외 `work/p8-review/marker-budget-chief-20261020.log`다.

## 최소 API

```ts
beginActualRegionObservation({
  owner, paint, context,
  ranges: readonly (readonly [pixelStart: number, length: number])[],
  limits: { readBytes, peakBytes, visits },
})
// -> finish(), dispose(), stats()

visitActualRegionChanges(receipt, { owner, paint, context }, callback)
// callback(pixel, beforePackedRGBA, afterPackedRGBA)
```

owner/capture는 기존 live 소유권이고 context는 그 capture의 실제 native context여야 한다. begin과 finish에 크기·전체 캡처 상태·수명을 검증한다. 원호출은 외부 source adapter가 정확히 한 번 실행해야 하며 이 primitive가 그 횟수를 인증하지 않는다.

ranges는 비어 있지 않은 정렬·비중첩 정수 span이다. 각 span은 한 행 안에 있어야 하며 인접 span은 허용한다. bbox 확장·padding·epsilon을 추가하지 않는다. 입력의 own data field를 검사하고 범위를 private copy로 보유한다. 관측 중 호출자 배열 변경이 범위를 바꾸지 않는다. 알려진 필드만 읽으며 외부 객체의 전체 key 목록을 예산 청구 전에 만들지 않는다.

첫 버전은 지정 영역의 B와 A 모두 불투명 sRGB/unorm8이어야 한다. 투명해지는 clear는 실패·receipt 미발급이며 무변화 성공이 아니다. 실제 canvas를 빌리며 dispose에서 크기를 바꾸지 않는다.

receipt는 원객체 identity와 owner/paint/context의 exact binding에 묶인다. 변화 픽셀만 오름차순으로 방문하며 raw frame은 노출하지 않는다. 복제·상속·foreign binding·중복 finish·재진입·폐기·실패 후 재사용을 거부한다. callback 예외·폐기도 후속 방문을 차단한다.

## 선청구

페이지 크기 W×H, 총 span 픽셀 A, span 수 R에 대해 다음 보수적 논리 작업 공간을 첫 할당·읽기 전에 확인한다.

```text
peak = 4WH + 12A + 32R + 4W + 4096
readBytes = 8A
```

4WH는 빌린 canvas이며 private retained와 구분한다. private B/A packed 배열·최대 변화 목록·범위 copy·한 행 readback·고정 관리 공간을 포함한다. 기존 전역128MiB/512MiB 상한과 caller 잔여 한도보다 크게 잡지 않는다. 방문은 callback 전에 누적 청구하고 callback 뒤에도 live 상태를 검사한다. dispose 뒤 retained0과 누적 비용 조회는 유지한다. JS heap/RSS 전체 보장으로 부르지 않는다.

## 다음 연결의 필수 조건

이 primitive만으로 ROI 밖 변화 부재, source 사건 완전성, native alpha/clip의 완전성, 원래 기여 생존 또는 최종 전체 RGBA를 증명하지 못한다. 숫자 receipt를 reader 허용권한으로 사용하지 않는다.

후속 bridge 연결은 모든 관련 실제 사건·순서·누락 검사를 별도로 갖추고 target footprint가 ROI 안에 완전히 포함됨을 먼저 입증해야 한다. 동일색 무변화 합성이 원래 기여를 약화시키는 문제는 별도 contribution 증거가 필요하다. 최종 색 일치·nontext disturbedAt null·호출자 survives bool로 이 공백을 메우지 않는다. 기대하는 marker/경계의 모서리 교차도 실제 관측과 source identity를 통해 별도 판단한다.

## 실행과 독립 검토

총괄 샌드박스 밖 macOS 로컬 Chromium에서34개 모두 독립 native ROI 전제 후 API 부재 RED였다. 395a561 추가307줄은 기존 backdrop helper를 변경하지 않는다. 총괄 같은34개 native 검사 PASS, 담당 타입·대상 lint/format PASS다. 근거는 Git 제외 `work/p8-review/native-region-chief-red-20261020.log` 및 `native-region-chief-green-20261020.log`다.

독립 초기 검토는 다음 P2 두 건을 확인했다. 배열의 미청구 선할당이나 잘못된 픽셀 발급으로 확대하지 않는다.

- A≥R이므로 R만으로도 최소 read/peak 한도가 부족함을 알 수 있는데 첫 scan이 모든 tuple descriptor를 먼저 읽는다. 불필요한 CPU·입력 접근을 최소비용 검사로 선차단해야 한다.
- 반복 방문마다 앞쪽 range를 선형 재탐색하고 callback 방문 한도 검사도 그 뒤에 있다. 늦은 단일 변경 픽셀의 반복 방문이 누적 탐색 비용을 증폭시킨다. 소진 전 선검사와 제한된 조회가 필요하다.

3320530의 추가 회귀 3개는 최소비용 부족 시 tuple 접근·native 읽기0, 반복 방문의 제한된 range 탐색, 방문 예산 소진 뒤 추가 탐색0을 측정한다. 총괄 보완 후 신규37개와 인접36개 총73/73 PASS, 전체 서버3,211/3,211 PASS를 확인했다. 근거는 Git 제외 `work/p8-review/native-region-cost-adjacent-chief-20261020.log`와 `native-region-final-node-20261020.log`다.

최소 read=8R, peak=4WH+44R+4W+4096을 tuple scan 전에 검사한다. private range의 packed prefix를 기존32R 논리 예약 안에 보관하며, callback 예산을 조회 전에 검사한다. 이진 탐색의 `rangeVisits`도 별도 누적8,000,000회로 제한한다. 이는 전체 JS heap·실행시간 상한이나 bridge 시간순 기여 보존의 완료가 아니다.

## 후속 기여 관측 설계 검토

상태: **설계 검토만 완료, 현재 미구현·native 선 테스트 미작성·미실행**. e6eb1f4의 실제 ROI B/A 관측과 비용 검증을 보존하며 아래 제안으로 marker/경계 생존, reader 허용, 저장·배포 권한을 확대하지 않는다.

후보는 target의 실제 B/A 및 전체 backdrop exact receipt를 private binding으로 연결하고, target 직전 B에서 시작한 without-target ROI 상태를 별도로 유지하는 방식이다. 각 후속 paint마다 실제 B를 seed한 scratch에 동일 native capture를 재생하여 실제 A와 정확히 대조한다. 별도 without-target 상태에도 같은 paint를 재생하고 두 경로의 픽셀별 차이 변화를 기록한다. 이는 **target을 생략했을 때 관측 RGBA가 구별되는지에 관한 증거**이며 원래 합성 기여가 전혀 약화되지 않았다는 권한이 아니다.

필수 전제는 다음과 같다.

- actual 경로의 이번 B와 이전 A를 연결하고 모든 관련 source/native 사건·순서·누락을 검증한다. without-target 경로를 이후 실제 B로 덮어쓰거나 지움·redraw 때 재시작하지 않는다. 소실·미확인 이력은 최종 차이가 남았다는 이유로 취소하지 않는다.
- 실제 경로의 control 일치는 exact private capture·native 상태·경로·clip·불변 자원 검증에 추가하는 조건이다. 같은 색 backdrop에서는 잘못된 replay 입력도 실제 A와 우연히 같을 수 있으므로 control만으로 입력을 인증하지 않는다. font 문자열만으로 glyph 재생을 인증하지 않는다.
- 원래 크기·원점의 canvas와 동일 CTM을 유지한다. 첫 지원 범위는 불투명 sRGB/unorm8 backdrop, 검증된 source-over와 고정 solid-color path/fill 등 국소성이 입증된 paint로 제한하는 후보이다. filter·shadow·미지원 composite·self-copy 및 canvas 기반 drawImage·변할 수 있는 pattern/gradient·ROI 밖 내용을 읽는 paint는 입증 전 거부한다. text는 기존 실제 font binding을 별도로 연결해야 한다.
- target footprint가 ROI에 완전히 포함됨과 alpha/clip 완전성은 별도 증거로 요구한다. 픽셀별 RGBA 또는 채널별 차이를 비교하며 packed RGBA 정수의 산술 차이를 기여량으로 사용하지 않는다. 일부 픽셀의 차이를 전체 footprint 생존으로 승격하지 않는다.
- 기존 read/peak cap 안에서 두 경로의 보유·재생·읽기·방문 비용을 시작 전에 예약한다. 한도 초과·읽기 실패·취소·수명 불일치는 거부하며 epsilon·footprint 확장·글자 누락으로 통과시키지 않는다.

미해결 사항은 두 가지다. target 생성 시 B=A인 footprint 픽셀은 처음부터 구별 가능한 영향이 없으므로 이 방법만으로 생존을 확인할 수 없다. 또한 RGBA 양자화가 약한 합성 차이를 숨길 수 있어 관측 차이가 유지됐다고 원래 합성 기여의 무약화를 일반적으로 증명할 수 없다. 초기 결과는 구별 가능한 영향의 유지·변화·소실·미확인 관측으로 제한해야 한다. 기존 alpha·overwrite·clip·glyph 기여 조건이나 최종 전체 RGBA 검증을 대체하지 않는다.

다음은 아직 작성·실행하지 않은 최소 합성 native 선 테스트 목록이다.

| 사례 | 필요한 검증 |
| --- | --- |
| 1. target 이후 무관한 paint | 실제 control 정확 일치와 without-target 차이 유지 |
| 2. 같은 색 부분 source-over | 실제 B/A가 같아도 counterfactual 차이가 줄어드는 사례 검출 |
| 3. 같은 색 완전 overwrite | 실제 색이 같아도 target 차이 소실 검출 |
| 4. 지움 후 동일색 redraw | 원래 identity 소실 이력 유지, 경로 재시작 금지 |
| 5. footprint 일부 overwrite | 나머지 차이가 남아도 전체 생존으로 승인하지 않음 |
| 6. 생성 당시 일부 픽셀 B=A | 해당 픽셀을 생존 확인으로 집계하지 않음 |
| 7. 실제 backdrop에서 오류가 가려지는 replay 상태 | control 일치와 별개로 exact-state 검사에서 거부 |
| 8. ROI 가장자리 AA·비균일 배경·부분 clip | 단계별 실제 crop/control 일치 및 독립 full-page oracle로 국소성 전제 확인 |
| 9. 양자화에 가려지는 약한 합성 | 관측 차이 유지와 합성 기여 무약화를 구분 |
| 10. 사건 누락·순서 교체·자원 변경·취소·예산 초과 | receipt 폐기, 빈 변화 또는 생존 성공으로 변환하지 않음 |

제한된 paint 집합의 이중 경로 관측은 구현 후보이지만, 전체 alpha footprint의 원래 기여 보존 판정은 위 미해결 사항 때문에 아직 확립되지 않았다. 실제25건 대조·공식 Opus 검토·최종 HEAD CI 또는 운영 준비 완료를 뜻하지 않는다.
