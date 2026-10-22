# P8 원문 재생 비용 진단과 다음 구현

기준은 a32f0ee다. 실제 학생 자료가 아닌 공개 가상 mode2 PDF의 총괄 로컬 Chromium 관측이다. 현재 정상 추출 성공이나 성능 개선을 입증한 문서가 아니다.

## 확인한 비용

| 구간 | normal 누적 composition visits | covered 누적 composition visits |
| --- | ---: | ---: |
| pass0 렌더 종료 | 407,996 | 409,372 |
| support 종료 | 5,849,044 | 5,858,468 |
| pass1 시작 직전 | 6,315,217 | 6,351,210 |
| witness에 남긴 한도 | 1,683,186 | 1,647,191 |

normal support의 실제 drawCalls는12,184다. witness는 방문1,201,739에서787,500을 추가 요청해 한도를 초과했다. covered는1,203,025에서 같은 양을 추가 요청해 초과했다. 이는 뒤의 검증까지 포함한 총 부족량이 아니다.

Vite 변환 뒤 stack 줄을 원 TypeScript 줄로 대응해 처음 추정한 captured-group helper는 실패 위치가 아니었다. 함수 범위별 관측으로 `beginCapturedGroupWitnessObservation`의 거부임을 확인했다.

witness의 B/F/control opacity3P와 full-frame RGBA 비교4P만으로7P가 필요하다. P=787,500이면5,512,500이다. 이후 guard·재생·omission 비용이 더해진다. pair ROI 미래 예약의 기존 누락 쟁점과 이 문제를 혼동하지 않는다.

## 실행할 보완 순서

### 2026-10-22 word 비교의 로컬 검증

비교 반복을4P에서P로 줄이는 보완을 진행했다. 기존 가상 선 테스트에서 확인한 shadowed buffer 우회는 intrinsic slot snapshot으로 수정했고, 독립 최초 검토가 제시한 전역 word 생성자 교체 우회도 실제 브라우저에서 재현했다. 실패 회귀는 `4c8cfeb`에 고정했으며, 외부 readback 전에 생성자와 비교용 intrinsic을 확보하는 수정 후 관련 native66개가 모두 통과했다(실패0·skip0). 이 결과는 샌드박스 밖 로컬 Chromium 검사이며 공식 Opus나 원격 CI 결과가 아니다. word 범위의 Astra 후속1 검토에서도 최초 P1 해결과 추가 차단 없음 판정을 받았다. 이는 공식 Opus 최종 검토를 대체하지 않는다.

별도 전체 mode2/수명 검사8개는5개 통과·3개 실패다. 정상/covered/수명 mode2는 모두 기존 witness 방문 한도에서 차단되며, 공개 가상 진단에서 support 비용과 witness 잔여 한도가 위 표와 동일했다. 비교 단계 이전의 opacity 읽기에서 이미 거부되므로 이번 word 절약으로 전체 추출이 성공했다고 판단하지 않는다. 실제25건 정상 경로의 성적·출결·세특 대조, reader/marker 통합, 공식 Opus 및 최종 HEAD CI는 여전히 미완료다. 병합·배포·운영 자료 변경은 하지 않았다.

관련 회귀는 `captured-group-witness-word-compare-pretests.test.mjs`와 `captured-group-witness-word-constructor-pretest.test.mjs`다. 방문 선청구·8M 공유 한도·RGBA 전체 동등성·기존 수명 검사는 유지한다.

### 후속 순서

reader의 두 소비 판정에는 현재 output의 정확한 paintId로 guarded group query를 연결했다. blank/owner/clipLoss/same-color/boundary 거부는 유지하고 실제 대체 근거가 필요한 row에서만 조회한다. normal mode2 문서1/1 및 기존 observed-read9/9가 통과했으며 최초 독립 코드 검토는 범위 제한 PASS다. 첫 수정만 되돌린 가상 mutation은 glyphHits1/pixelHits0/성적0, 둘째만 되돌린 mutation은 glyphHits1/pixelHits1/성적0으로 각각 실패해 두 소비 분기 모두의 필요성을 확인했다. marker global gate는 아직 수정하지 않았다.

covered 음성은 계속 유지한다. 제목만 덮인 fixture에서 visible 학기 문자를 허용한 뒤, 가려진 학년 제목을 raw publicLine으로 읽어 분류하는 별도 의미 anchor 검증 공백이 드러났다. 새 group query가 가려진 제목을 true로 승인한 것으로 판단하지 않는다. covered 음성1건은 아직 실패이며 semantic anchor 보호를 별도 선회귀로 보완한다. 승인된 원문1건 일반 browser 경로는 `[PDF_TEXT]`로 거부됐고 외부 요청/쓰기/pageerror는0이었다. 실제25건 정상 대조는 여전히 미완료다.

전체 문서 추가 검사에서 page1의 support 내부 읽기 한도 거부를 확인했다. 특정 페이지의 bridge 성공을 전체 문서 성공으로 확대하지 않는다. 명시적 bounded 전략의 각 helper 패스에서 선택하는 leaf 읽기 합계를 `floor(R/5)*2` 이하로 제한하고 형제들이 같은 선택 quota를 공유하도록 보완했다. 이 수치는 선택 상한이며 후속 bridge 비용의 확정 예약이나 모든 입력의 성공 보장이 아니다. 모든 실제 read/peak/native visits는 기존 장부에 계속 청구한다. half 및 quarter 가상 실험은 각각 읽기 또는 후속8M에서 실패했고,40% 선택 후보만 공개3페이지 분석기까지 도달했다.

선회귀 `336e619`의30k 양성과 `4c43c38`의 형제 누적/패스 초기화/정수 경계/정리 검증을 RED 뒤 구현했다. 총괄 native17/17 및 기존 전체 문서 `synthetic-native-2022.pdf`1/1 통과, quota 독립 코드 검토는 범위 제한 PASS다. 소비자용 새 normal/covered2개 중 covered는 통과했으나 normal은 정확 member의 group=true·fill-only=false 및 clipLoss/sameColor/boundary 없음 전제가 성립한 뒤 성적0행으로 실패했다. 이는 quota 제품 반영 이후의 실제 reader 소비 누락 RED이며, 아직 수정하지 않았다. 승인된 원문1건의 일반 browser 읽기는 거부됐고 외부 요청/쓰기/pageerror는0이었다. 실제25건 대조 성공이 아니다.

최신 로컬 결과: 명시적 `partitionStrategy` 적용 후 기본30k 예산 성공, unknown/null/reference+bounded 거부, 공개 mode2 normal/covered/수명 경로를 포함한 native42/42와 기존 witness49/49가 통과했다(skip0). 서버3,227/3,227·타입·대상 lint/format·학교 Google 빌드·학교 산출물 검사가 통과했다. opacity fusion의 독립 최초 검토와 cutoff의 P2 수정 후 후속1도 범위 제한 PASS다. 실제25건 정상 필드 대조·reader/marker 근거 소비 연결·공식 Opus·최종 HEAD CI는 미완료이며 병합·배포하지 않는다.

2026-10-22 선회귀 이후의 미커밋 구현에서 cutoff7개와 opacity/기존 witness를 합친 native82개가 통과했고, 별도 공개 mode2/수명8개도 모두 통과했다. 이는 실제25문서의 정상 추출 검증이 아니다. cutoff 최초 독립 검토에서는 작은 예산을 첫 pass가 소진하는 P2가 나왔고, 48×32의4 paint/read30,000 가상 fixture로 기존 adaptive 성공24,576 bytes 대비 새 경로 거부를 재현했다. 따라서 이 구현을 그대로 채택하지 않는다. 기본 API는 기존 adaptive를 유지하고, bridge의 partition support에만 명시적 bounded-replay 전략을 선택하는 최소 보완을 선회귀 `d1737d3` 뒤 진행한다. 기본 성공 보존과 opt-in의 전체 mode2 통과를 각각 다시 검증하며, 부분 통과를 최종 병합 조건으로 대신하지 않는다.

2026-10-22 추가 가상 실험은 제품 파일을 변경하지 않고 메모리상 Vite 변환으로 중간 parent probe를 생략한 것이다. 계측만 하는 readonly sideband와 구분하며 제품 검증 결과로 사용하지 않는다. K64에서 support read는 normal207,772,000/covered210,411,872 bytes, peak6,766,504/6,782,888 bytes였다. witness 내부 비교는 진행했지만 종료 후 공유 합산에서 normal5,824,449+4,052,840=9,877,289 visits, covered5,859,159+4,060,936=9,920,095 visits로 거부됐다. 따라서 witness 내부 한도 로그가 사라진 것을 전체 통과로 판단하지 않는다.

K128은 support read372,949,344/378,394,976 bytes, peak는 K64와 동일했다. 공유 합산은9,347,767/9,389,939 visits여서 여전히 실패했다. B의 opacity 검사를 유지하면서 F/control의 opacity와 정확 RGBA 동등성 검사를 실제 단일 pixel 순회로 합치는 추가 후보를 독립 설계 검토했다. 실제2P 순회를 없앨 수 있다면1,575,000 visits가 줄지만, 후속 비용을 제외한 추정일 뿐이며 아직 구현·통과하지 않았다. 같은 비불투명 F/control도 거부해야 하고, 기본 B/omission 검사·source guard·예산 선청구는 유지해야 한다. bounded cutoff 및 opacity 결합 각각의 가상 선회귀를 먼저 준비한다. 변환 recipe 캐시는 외부 실행 경계 사이 상태 보존 근거가 부족해 이번 구현 후보에서 제외한다.

1. 실제 witness API의 페이지 크기 차분과 모든 채널 불일치 거부를 선테스트로 고정한다. 전체 RGBA를 검증된 Uint32 view로 비교하면 실제 비교 반복이4P에서P로 줄어든다. opacity 검사와 기존 guard는 유지한다. 잘못된 길이·정렬·버퍼 범위를 거부하고 view 메모리 및 비교 비용은 작업 전에 청구한다.
2. 이 변경만으로 하한4P=3,150,000이며 현재 남은 한도보다 크다. 따라서 단독 통과를 전체 해결로 기록하지 않는다.
3. support의 반복 변환 재생을 실제로 줄일 수 있는지 별도 계약·선테스트를 마련한다. 대상 canvas별 바로 이전에 요청한 CTM과 같은 요청은normal12,928개 중9,207개, covered12,955개 중9,190개였다. mirror 요청도 포함하므로 실제 재사용률이나 절약량은 아직 미검증이다. 기존 save/restore가 target CTM을 되돌리므로 현재 코드에 단순 생략을 넣어서는 안 된다.
4. 실제 target 상태·source 수명·descriptor·변조 거부를 유지하는 opt-in 재사용 경로를 검토한다. source CTM 숫자를 다시 설정하거나 tuple 동등성만으로 권한을 부여하지 않는다. 기본 API 동작은 유지하고 재사용 실패 시 기존 정확 재생으로 진행한다.
5. 관련 native 회귀와 mode2 normal/covered를 다시 실행한다. 한도를 올리거나 별도 독립 장부로 비용을 숨기지 않는다. 성공 후 reader/marker 및 실제25건 정상 필드 대조로 이어 간다.

```mermaid
flowchart TD
  A[공개 native 실패 재현] --> B[RGBA 비교 선회귀]
  B --> C[정확한 word 비교 · 실제 반복 감소]
  C --> D[변환 재사용 계약과 거부 선회귀]
  D --> E[원문·clip·수명 검사 유지한 재생 감소]
  E --> F[고정 한도에서 mode2 전체 검증]
  F --> G[reader·marker 및 실제25건 대조]
  G --> H[공식 Opus · 최종 HEAD CI]
  H --> I[PR 병합 · 배포 보류]
```

중간 성공을 근거로 전체 페이지·가림·기여 검증을 축소하지 않는다. 실제 학생 자료를 테스트·서브에이전트·외부 모델에 제공하지 않는다. 최종 Opus와 CI 성공 전에는 병합하지 않고 배포·운영 자료 변경도 하지 않는다.
