# P8 빈 셀 대각선 관측 계약 제안 · 공개 선 테스트

상태: **실제 배경 관측 primitive·제한 방문·숫자 채널 구현, bridge 연결 선 테스트 RED 확인**. marker/reader 정책과 실제25건 필드 대조는 미완료다. 이 공개 선 테스트에서는 실제 자료를 읽거나 복사하지 않았다. 사용자 승인 기준인 원문 글꼴·배치·전체 렌더 재현, 모든 글자의 실제 기여 보존, 교사의 원문 확인 후 저장을 유지한다. 자연 자간·판독성 보증이나 저장 권한·배포 승인 확장이 아니다.

## 허용 범위

등록된 닫힌 빈 셀 하나, 또는 **서로 겹치지 않고 맞닿아 직사각형을 빈틈없이 채우는 등록된 빈 셀들의 합집합** 안의 단일 최소 두께 대각선이다. 첫 구현은 공개 선 테스트의 한 셀과 인접 두 셀을 반드시 포함한다. 임의 다각형·열린 셀·L자 합집합·빈 공간 연장·혼합 subpath는 범위 밖이다. 둘째 셀은 첫 셀의 bbox 확장이 아니라 독립적으로 검증한 닫힌 셀이어야 한다.

한 셀과 두 셀 합집합 모두 해당 직사각형의 반대 모서리를 정확히 연결해야 한다. 한 셀은 양 대각 방향과 endpoint 역순을 검사하고, 두 셀은 합집합의 양 대각 방향 및 endpoint 역순을 검사한다. 두 셀 내부에서 시작·끝나는 사선은 거부한다. 각 셀의 source text 부재 및 페이지 전체의 과거·미래·지워진 glyph support와 비중첩을 독립적으로 확인한다. 텍스트 추출 결과가 비었다는 것만으로 빈 셀이라고 판단하지 않는다.

합집합의 겹침·구멍 없는 정확한 직사각 coverage는 source와 native 양쪽에서 확인한다. 대각선 허용은 빈 셀의 의미를 바꾸지 않는다. 원문에 값이 없는 필드는 기존 missing/null을 유지하며 숫자 0, 이수, 성취도, 합계 등을 추론해 채우지 않는다.

## 판정 대상 정정 — 사용자 요구와 비문자 구성 과정

사용자 승인 기준은 원본 글꼴·배치·전체 렌더와 가림 이력의 일치, **각 글자의 실제 기여 보존**, 교사의 원문 확인 후 저장이다. 이를 모든 비문자 경계 픽셀의 최초 paint identity가 약화 없이 남아야 한다는 조건으로 확장한 이전 문구는 자체 계약의 과잉 조건이었다. 정상 PDF의 marker·경계 교차까지 금지하는 오류를 정정하며, 사용자 요구나 glyph 기여 검증을 완화하지 않는다.

비문자 판정 대상은 **source에 고정된 셀 경계와 단일 marker가 정상 순서로 구성한 실제 도형 및 그 전체 가림 이력**이다. 최초 구성 paint부터 마지막 구성 paint 시점 `t*`까지를 관측하고, 구성원 사이의 정상 교차와 `t*`에서 실제 도형의 존재를 검증한다. 한 셀 모서리뿐 아니라 두 셀 합집합의 공유 변 교차도 이 구성 관계에 포함될 수 있으나 source/native 증거가 필요하다. 개별 paint의 원래 픽셀 기여가 모두 무약화 상태라는 주장을 발급하지 않는다.

구성원 identities·source/native 순서·`t*`는 관측 전에 고정한다. 최초부터 `t*`까지 사건을 생략하지 않으며 무관한 erase·덮기·미확인 paint를 구성원으로 흡수하지 않는다. 실패 뒤 구성원을 추가하거나 `t*`를 뒤로 옮겨 redraw를 새 출발점으로 삼지 않는다.

초기 후속안은 이후 접촉을 무조건 거부하는 보수 정책이었다. 현재 구현은 source에 고정한 구성·순서·t*의 native 재생과 최종 reference 일치를 검사하며, 원문에 명시된 비문자 재구성이 정확히 복원된 경우 최초 비문자 identity 소실만으로 거부하지 않는다. 실제 D는 alpha 밖 AA 변화 공백을 보완한다. source/native 상태·사건 순서, 모든 glyph 기여, 고정 관측 범위의 완전성은 유지한다. 비용 부족·readback 실패·범위 밖 footprint는 unknown/거부다.

[제한 영역 계약의 후속 counterfactual 설계 검토](P8_REGION_OBSERVATION_CONTRACT.md#후속-기여-관측-설계-검토)는 영향 차이 관측의 한계를 설명한다. 그 문서의 비문자 전체 footprint 무약화 미해결 사항을 이 marker 허용 경로의 추가 필수 조건으로 적용하지 않는다. counterfactual 구현을 기다리는 대신 위의 실제 구성·가림 이력·후속 관측 조건을 별도로 검증하며, counterfactual 수치를 reader 권한으로 쓰지 않는 경계는 유지한다. 이 정정은 marker 구현·정상 사례 통과·실제25건 대조 완료를 뜻하지 않는다.

## 제안 API와 수명

총괄이 아래 API 방향을 승인했다. 세부 내부 구현은 미완료이며 새 `sourceSession` 또는 범용 handle 계층을 만들지 않는다. 호출자 DTO나 bool은 승인 권한이 아니다.

1. 기존 `bridge.observePage`가 pass1 전에 내부 후보·관측 bounds·비용을 계획한다. 실제 private source path/pen/CTM/clip/paint identity와 연결하되 계획만으로 수용 권한을 만들지 않는다.
2. pass1 후 bridge-owned `pixels.inspectMarker(paintId, sourceCellTiles)`를 질의한다. 실제 private source/native의 전체 support·경계, 고정 구성원의 정상 교차·실제 도형 존재, source/native 사건 이력과 최종 reference를 검증하고 내부 owned receipt 또는 `unknown`/`refuse`를 반환한다. pass2 전체 RGBA와 glyph 기여 보존이 완료되지 않았으면 성공 receipt를 발급하지 않는다. 호출자 bbox·`empty`/`survives`/`verified` bool·복제 DTO는 실제 관측이나 소유권을 대신하지 않는다.

질의 타일은 기존 API와 동일한 정규화 `[x,y,width,height]` 숫자 배열이다. 반환 discriminant는 `{status:"verified", ...inspection}` 또는 `{status:"refuse"|"unknown", reason:string}`이다. `verified`는 bridge inspection이며 reader authority가 아니다. 실제 source closed-cell identity·공란 의미는 reader private registry가 검증한다. dispose/실패 뒤 접근은 기존 bridge의 throw 계약을 유지한다. native `strokeStyle` 관측값을 독립 파싱한 source 선언 색으로 부르지 않는다. 실제 native 색의 정확한 일치, source/native 연결, 독립 baseline 전체 RGBA를 구분한다.

reader의 private registry는 검증된 receipt에 연결한 정확한 hazard object identity와 source order만 해제한다. 지원 대상은 단일 paint operator이며 같은 순서의 다른 hazard 또는 혼합 paint를 함께 해제하지 않는다. 복사/직렬화 가능한 receipt 값 자체는 권한이 아니다. 기존 diagonal authority를 재설계하거나 불필요한 rect/map을 추가하지 않는다. pending native path 보완은 이 계약의 별도 선행 항목이며 여기서 수정하지 않는다.

관측기는 candidate ROI와 필요한 경계 support를 pass1 전에 선청구한다. 한정된 페이지 영역·지원 픽셀·paint 수·보유 바이트 한도를 명시하고 실제 alloc 전에 확인한다. 합집합 후보가 늘어도 모든 셀 조합을 열거하지 않는다. 한도 초과, readback 실패, 관측 중단은 unknown/blocked이며 0으로 채우지 않는다. query 또는 pass2 실패·취소·dispose 뒤 관련 내부 receipt와 registry 권한을 폐기하고 재질의를 차단한다. 잔존 버퍼와 비용을 해제한다.

## 독립적으로 입증할 조건

| 조건 | 필요한 실제 증거 | 대신 사용할 수 없는 값 |
|---|---|---|
| Source | 단일 선분, 실제 source pen/CTM/clip/색/순서와 native 호출의 정확한 연결 | fixture 좌표, 호출자가 만든 DTO |
| Native footprint | 실제 renderer의 동일 stroke 입력과 상태로 얻은 완전한 support 및 RGBA; 최소 두께/round cap 정규화 포함 | 수학 capsule, bbox, 희소 flag |
| 닫힌 셀 | 등록된 각 타일의 실제 네 경계, 서로 비중첩, 공유 변의 연속성, 합집합 면적/직사각형 일치 | 둘러싼 큰 bbox, 사용자가 넘긴 empty bool |
| 관측 범위 | source 단일 M/L·정확한 셀 코너·최소 native pen에 결합된 전체 marker alpha와 owned 실제 D가 모두 고정 group ROI 안에 있고 최종 reference와 일치함. 자연 native cap/AA가 의미상 셀 밖에 있다는 이유만으로 거부하지 않음 | 임의 bbox 여백·수학 capsule·query 이후 ROI 확장 |
| Clip | 필요한 native footprint·각 경계가 clip으로 잘리지 않음 | clip bbox만 같음 |
| 텍스트 | 각 타일의 source text 부재 + 페이지 전체 glyph support와 marker 비중첩 | 현재 보이는 글자만, 최종 RGBA만 |
| 구성·시간순서 | source 고정 구성원의 최초부터 고정 `t*`까지 정상 교차·실제 도형 존재, 전체 가림 이력, source 고정 native 재생·실제 ROI D·render 완료 reference 일치 | 최종 색만 같음, `nonTextDisturbed=false`, 실패 뒤 구성원·완료 시점 재설정 |
| 원문 재현 | 독립 native baseline과 관측 렌더 전체 RGBA 동일, source/native 연결 불변 | 부분 crop만, pixel count만 |
| 글자 기여 | 각 glyph의 실제 기여 보존을 기존 관측 계약으로 검증 | marker 허용 receipt |

경계는 관측한 실제 support만 허용하며 임의 padding/epsilon으로 외곽 영역을 넓히지 않는다. 최소 선폭의 native 정규화는 pinned renderer의 실제 값과 정확히 결합한다. 정상 구성원 간 교차와 무관한 erase/redraw를 구분하며, 후자는 같은 최종 색을 복구해도 구성 이력을 초기화하지 않는다. 동일색 무변화 후속 paint라도 alpha support가 target과 겹치면 첫 보수 정책에서 거부한다. 비문자 최초 identity의 무약화를 요구하는 대신 실제 도형 존재와 전체 가림 이력을 검증하며, 모든 glyph의 기여 보존 조건은 그대로 적용한다.

기존 native geometry의 `disturbedAt=0` 또는 `disturbedAt=null`은 실제 도형 존재나 후속 관측상 무접촉의 증거가 아니다. 추적되지 않은 사건, readback 실패, 이력 누락을 무변화로 해석하지 않는다.

paint 순서는 source operator index만으로 정렬하지 않는다. 한 operator의 stroke/fill 등 여러 실제 paint는 고유한 native sequence와 identity를 갖는다. 같은 순서 값·혼합 paint·누락 사건을 임의로 합치지 않는다.

### 다음 구성 검증 방식 — 아직 제안·미검증

총괄의 다음 설계 후보는 pass0에서 각 대각선 paint의 정확한 endpoints bbox로 candidate rectangle 하나를 계획하고, 전체 source axis geometry 중 실제 사각형 경계 coverage를 증명하는 구성원을 고정하는 방식이다. bbox는 후보 계획일 뿐 closed-cell·공란·native footprint·수용 권한이 아니다. 한 셀 및 인접 두 셀의 실제 등록·공유 변·합집합 coverage 검증을 유지하며 모든 셀 조합을 열거하지 않는다.

고정 구성원 중 마지막 실제 사건으로 `t*`를 정하고, 최초 구성원 직전의 실제 ROI를 seed한 scratch에 동일 native 구성원을 순서대로 재생한 reference와 실제 `t*` ROI를 정확히 비교하는 방식을 검토한다. 원래 canvas 크기·원점·CTM·clip·native 상태·source identity와 고정 비용 한도를 유지해야 한다.

이 방식은 아직 구현·native 선 테스트로 확립되지 않았다. 구성원 선택의 정확성, 각 등록 셀의 경계 존재, ROI의 전체 target footprint 포함, 구성 중 비구성원 사건 처리, 정상 교차 범위, same-color backdrop에서 reference 일치만으로 도형 존재를 오인하지 않는 조건, 후속 alpha/D 관측 완전성과 사전 비용을 해결해야 한다. 최종 reference 일치만으로 중간 가림 이력·glyph 기여를 대체하지 않는다. 기존 공개 정상·거부 기대와 API RED 기록은 아래와 같이 유지하며 이 제안으로 통과했다고 기록하지 않는다.

## 공개 corpus와 선 테스트 경계

`marker-observation-corpus.mjs`는 손으로 작성한 기대 결과 및 PDF 그리기 지시다. 이것을 제품의 source/native/receipt 입력으로 직접 전달해서 통과시키지 않는다. `expected`는 oracle 목표이며 검증 완료 표지가 아니다.

- PDF 정상군 7개: 한 셀의 두 대각 방향·endpoint 역순 4개, 두 타일 합집합의 정확한 반대 모서리 연결·반대 방향·endpoint 역순 3개.
- PDF 거부군: 두 셀 안쪽 시작·끝 사선과 역순, 두 셀 사이 gap, 닫히지 않은 경계, 미등록 연장, 각 타일 안 글자, 과거/미래/지운 glyph, clip, overrun, 색 불일치, marker/경계 지움과 같은 색 redraw, 혼합 경로.
- Harness 거부군: 겹치는 타일, source/native path/pen/CTM/색/clip/order 변조, receipt 복사/직렬화/다른 세션·페이지·candidate 재사용, dispose·cancel·실패 후 재사용, 같은 순서의 혼합 paint, 빠진 시간순 사건, 미측정 값을 0으로 치환, 예산 초과. PDF만으로 receipt 위조나 source/native 불일치를 주장하지 않는다.
- 미래 브라우저 테스트는 각 정상군에서 native baseline 전체 RGBA, source/native 매칭, 전체 glyph 기여, 각 타일·경계·marker 관측 전제를 먼저 단언한다. 이 전제가 실패하면 제품 정책 RED가 아니다. 정상 two-cell union이 기존 단일 셀 함수에서 거부되는 것만으로 native 관측 정책 RED를 주장하지 않는다.
- 각 거부군에서 목표 실패 원인과 필요한 전제를 구분한다. 지워진 glyph는 텍스트 기여 검사도 실패할 수 있으므로 그 결과만으로 marker-global-text 검사를 검증했다고 하지 않는다. 별도 격리 하네스에서 해당 predicate를 검사한다.
- 최종 integration은 정상 reader에서 기대 필드·sourceRef·귀속을 유지해야 한다. `neis-parser.ts`의 세 `diagonal_stroke` hazard 소비 지점도 각자 모든 관련 paint의 정확한 source identity 및 registry-owned receipt를 확인해야 한다. PAGE hazard 전체 삭제나 모든 대각선 허용은 금지한다. 허용 marker와 미허용 hazard가 같은 쪽·같은 source 순서에 함께 있으면 미허용 쪽은 계속 차단한다.

부모의 `scratchPath2D` 수정·재검토는 이 범위에 포함하지 않는다. 실제 25건 정상 경로 대조, 최종 공식 Opus, 최종 HEAD CI, 교사 검수와 배포는 공개 fixture 성공으로 대체되지 않는다.

## 생성과 현재 검증 범위

기존 로컬 Python/reportlab 및 모든 합성 글자를 지원하는 font를 각각 `TRACE_SYNTHETIC_PYTHON`, `TRACE_SYNTHETIC_FONT`에 명시한다. 생성기는 설치·네트워크·비공개 입력·기존 파일 덮어쓰기를 하지 않는다. `--out-dir`로 지정한 기존 로컬 디렉터리 또는 기본 공개 fixture 디렉터리에 PDF만 생성한다.

```sh
node scripts/generate-marker-observation-fixtures.mjs --out-dir=/existing/public-scratch-directory cell-down
```

API 방향 승인 후 `tests/browser/p8-marker-observation-pretests.test.mjs`를 작성했다. 정상 7개와 우선 거부 8개를 포함하며 각 사례의 source/native·전체 RGBA·glyph 기여 전제를 먼저 검사한다. 전제가 통과한 뒤 API 부재를 capability RED로, 상태 불일치를 policy RED로, 정상 reader 결과 차이를 registry/parser integration RED로 구분한다. 이 파일은 복사/stale receipt·전체 메모리·모든 거부군을 검증한 것으로 간주하지 않는다.

총괄 보고로 명시적 Python/reportlab/font를 사용한 공개 PDF 26개 생성이 `work/p8-review/public-marker-fixtures/`에서 완료됐다. 생성은 실제 렌더 검증이 아니다. 담당자는 `/Users/yurosung/.codex/skill-runtimes/local-python/bin/python`의 reportlab 5.0.1과 `/Users/yurosung/Library/Fonts/NanumGothicCoding-Regular.ttf` 존재를 읽기 전용으로 확인했다. 생성기·corpus·브라우저 파일의 문법/ESLint/Prettier 검사는 통과했지만 브라우저는 실행하지 않았다.

테스트는 ignored 생성 경로를 직접 읽지 않는다. 총괄이 공개 생성 PDF를 명시적으로 `tests/fixtures/record-extract/pdf/`에 공급한 뒤 샌드박스 밖의 허용된 로컬 환경에서 실행한다. 먼저 최소 정상 사례를 실행할 수 있다.

```sh
fnm exec --using=.node-version node --test --test-concurrency=1 --test-name-pattern='P8 actual marker accept: cell-down$' tests/browser/p8-marker-observation-pretests.test.mjs
```

이후 같은 명령에서 `--test-name-pattern`을 제거해 우선 15사례를 실행한다. 미생성 PDF, baseline 실패, source/native 전제 실패는 제품 정책 RED가 아니다.

총괄은 공개 PDF 26개를 fixture 경로에 공급한 뒤 최소 `cell-down`을 실제 실행했다. 최초 결과는 `PDF_TWO_PASS_PIXELS_NOT_VERIFIED` 전제 실패이며 capability/policy RED가 아니다. 공개 로그는 `work/p8-review/marker-native-chief-red-20261020.log`다. 선 테스트에는 원래 예외·판정을 유지하는 bounded 진단(최대 12사건, 각 stack 최대 9줄/2,200자)을 추가했다. 최초 bridge/glyph/clip reject, render promise, callback 예외와 source/native join 단계를 구분한다. 담당자는 직접 브라우저를 실행하지 않았다. 정상 native 전제 통과·genuine RED·제품 구현은 아직 확인되지 않았다.

총괄의 최신 실제 재실행에서 최초 원인을 공개 합성 `cell-down`의 `sparse:changed-outside-clipped`로 확인했다. `cursor=633`, `pixel=384944`, packed RGBA `before=4294967295`(흰색), `after=4294901502`, `inSupport=false`, `supportCount=419`, `clippedCount=419`다. 즉 실제 native 호출이 바꾼 픽셀이 관측 support와 clipped support에 포함되지 않았다. operator 순서 실패나 테스트 packet-copy hook의 예외가 아니라 sparse provenance의 실제 포함 전제 실패다. support 수가 clipped 수와 같다는 사실만으로 완전한 native footprint를 입증할 수 없음을 이 사례가 보여 준다.

이 결과는 marker capability/policy의 genuine RED가 아니며 선 테스트 통과·제품 구현 준비 완료로 집계하지 않는다. 해당 공개 수치의 근거는 총괄 실행 로그이고 실제 학생 자료는 사용하지 않았다. 총괄 지시에 따라 이 담당 범위의 추가 테스트·제품 수정은 중단하고 원인 분석을 별도 담당에게 인계한다. 정상 7개 전체 및 거부군의 native 전제, 실제 25건 원문 대조, 공식 검토·최종 CI는 여전히 미완료다.

## 후속 공개 관측: native Path2D와 배경 차이

총괄이 같은 공개 `cell-down`을 재실행한 로그의 `PUBLIC_MARKER_UNCLIPPED_RASTER_DIAGNOSTIC`을 확인했다. 첫 단일 대각선의 실제 event Path2D와 realm intrinsic constructor로 만든 복제본을 각각 투명·흰색·검정 full-page scratch에서 그렸다(750×1050, 총 6회). 실제 lineWidth 1, round cap, native strokeStyle `#121212`, transform `[1,0,0,-1,0,1050]`, 빈 dash 및 alpha/composite/filter/shadow를 복사했고 getter 값이 정확히 일치했다. `#121212`는 실제 native 관측값이며 독립 파싱한 source 색 선언이라고 주장하지 않는다.

| 배경 | 원본/복제본 support 수 | pixel 384944의 원본/복제본 RGBA | 원본-복제본 전체 RGBA 차이 |
|---|---|---|---|
| 투명 | 419 / 419 | `[0,0,0,0]` / 동일 | 0픽셀·0채널 |
| 흰색 | 424 / 424 | `[254,254,254,255]` / 동일 | 0픽셀·0채널 |
| 검정 | 397 / 397 | `[0,0,0,255]` / 동일 | 0픽셀·0채널 |

투명 배경의 support는 alpha가 0보다 큰 픽셀 수이고, 흰색·검정 배경의 수는 각 초기 배경 RGBA와 실제로 달라진 픽셀 수다. 동일한 의미의 집합이라고 혼동하지 않는다. 모든 scratch는 0×0으로 폐기됐고 `stateExact=true`, `released=true`였다. 이 결과는 관측한 Path2D 복사 차이보다 **배경 합성·양자화에 따른 관측 차이**로 원인을 좁힌다. 특정 양자화 알고리즘의 원인을 증명한 것은 아니다.

이 관측은 `unclipped diagnostic`이다. 실제 clip 재현·타일 partition 전체 동일성·페이지 원문 전체 재현·임의 배경·모든 문서에 대한 보장을 하지 않는다. 원본과 복제본의 scratch 전체 RGBA 일치는 실제 문서 전체 RGBA 검증과 다르다. 진단의 추가 메모리·6회 raster 비용은 제품 사전 예산이 충족됐다는 증거가 아니다. 현재 정상 bridge 관측은 여전히 support 밖 변화로 실패한다.

## 다음 별도 선 테스트 설계 — 아직 코드·구현·실행 없음

목표는 alpha support를 폐기하거나 허용 범위를 넓히는 것이 아니라, **기존 alpha 관측과 실제 불투명 backdrop에서의 native 기여를 별도 증거로 유지**하는 것이다. 아래는 다음 API·선 테스트 검토용 설계이며 제품 변경 승인이 아니다.

1. **현재 반례를 독립 oracle로 고정한다.** 실제 첫 대각선의 before/after 페이지 픽셀에서 384944의 흰색→254 변화를 직접 확인하고, 같은 native 입력의 투명 alpha support에는 이 픽셀이 없음을 확인한다. source/native/state의 정확한 연결 및 두 pass 전체 RGBA 전제를 별도로 유지한다. 정상 support 관측 복구 전에는 marker 정책 RED로 이름을 바꾸지 않는다.
2. **관측 채널을 구분한다.** 기존 `alphaSupport`, clip된 alpha support, 실제 alpha 255 overwrite/clear 증거의 의미를 보존한다. 별도 `actualBackdropChanges` 후보는 해당 paint 직전 실제 backdrop과 직후 native RGBA 차이에만 근거한다. 불투명 페이지의 최종 alpha 255나 1단계 grayscale 변화로 paint 자체의 alpha 255·완전 overwrite를 추론하지 않는다. 이 채널만으로 동일색 무변화 paint의 부재나 원래 기여 생존도 판단하지 않는다.
3. **alpha support만으로 읽을 영역을 정하지 않는 선 테스트가 필요하다.** 기존 419픽셀에서만 tile을 고르면 누락을 재발견할 수 없다. 사전에 예산을 청구한 유한 페이지 범위 또는 완전성이 따로 입증된 영역에서 실제 before/after를 수집하고, 누락·빈 읽기·부분 관측은 unknown으로 남긴다. 새 영역의 완전성 및 source/native paint identity가 검증되지 않은 채 임의 padding이나 capsule의 union으로 424를 맞추지 않는다.
4. **clipLoss를 독립적으로 유지한다.** 실제 clip 경계의 약한 AA 픽셀, clip 밖 사선, 페이지 경계, 중첩 clip·save/restore를 거부군으로 둔다. 추가 backdrop 변화 픽셀을 두 집합에 똑같이 더한 뒤 길이가 같다는 이유로 clipLoss를 0으로 만들지 않는다. clip을 제거한 동일 실제 backdrop 재생과 clip을 적용한 재생의 비교를 사용하려면 기존 private clip authority와 상태 재현을 먼저 입증한다. 지원하지 못하면 unknown/거부를 유지한다.
5. **배경과 시간순서를 교차 검사한다.** 흰색·검정뿐 아니라 회색·유색·공간적으로 다른 실제 불투명 backdrop, 기존 glyph/경계가 있는 배경, 동일색 무변화 paint, 지움 뒤 같은 색 redraw를 포함한다. 배경별 실제 before/after를 oracle로 삼는다. 흰색·검정 두 극단의 합집합만으로 임의 배경 전체 support를 보장하지 않는다. marker·경계의 고정 구성·가림 이력·후속 관측 조건과 각 glyph의 원래 기여 보존을 구분하고 모든 후속 paint의 source 순서를 유지한다.
6. **partition과 예산을 별도 검사한다.** 같은 native path/state의 full-page 결과와 타일 경계·위상이 다른 관측 결과의 전체 픽셀 집합 및 RGBA를 비교한다. 부족한 사전 예산에서는 추가 scratch/readback/보유 배열을 만들기 전에 거부해야 한다. query 실패·취소·dispose 후 증거 접근 폐기 및 비용 해제를 검사하고, 사후 증분 청구나 진단 scratch 성공으로 제품 예산 보장을 대신하지 않는다.

선 테스트 통과 뒤에도 새 픽셀을 reader의 허용 marker로 연결하려면 기존 source closed-cell identity·정확한 합집합·공란·글자 비중첩·관측 수명·전체 RGBA·glyph 기여 보존 및 위에서 정정한 비문자 구성·후속 관측 조건을 모두 재검증해야 한다. 변화 채널과 alpha 채널 중 하나를 다른 하나의 완전성 증명으로 사용하지 않는다.

### 최소 API 범위 제안

**같은 기존 PageSupportOwner 아래 서로 다른 private receipt로 보유하고, bridge에서만 결합**하는 방향을 제안한다. `observePageSupport`의 투명 alpha support receipt에 backdrop 변화값을 섞어 기존 의미를 바꾸지 않고, 새 범용 session/authority 계층도 만들지 않는다. 별도 receipt의 유효성은 기존 owner·정확한 capture token·live support receipt·현재 native context·paint identity·수명에 모두 결합한다.

`page-support`에 한 paint의 실제 배경 관측을 시작/종료하는 내부 helper 한 쌍을 추가하는 것이 후보 API 범위다. 예를 들어 `beginActualBackdropObservation({owner,support,capture,context,limits})`가 사전 청구 뒤 원래 호출 직전 실제 유한 페이지 RGBA를 보유하고, `finish()`가 원래 호출 직후 동일 context를 읽어 차이 집합과 불투명 backdrop 전제를 검증한다. 정확한 이름·반환 타입은 별도 선 테스트 계약에서 확정한다. 외부 beforeRGBA 배열이나 bool로 receipt를 만들지 않는다. 기존 두 paint glyph contribution probe는 목적과 참여 조건이 달라 이 한 paint 관측의 권한으로 재사용하지 않는다.

최소 첫 범위는 source 단계에서 고정한 지원 대각선 candidate에 한정한다. 모든 paint마다 full-page buffer를 추가하거나 기존 예산을 늘리는 설계가 아니다. 후보 개수·페이지 크기·동시에 보유할 before/after·지원 집합·복사·재생 비용을 pass1 전에 청구하며 한도가 부족하면 관측 전 거부한다. 실제 backdrop이 불투명하지 않거나 동일 paint/context/replay가 확인되지 않으면 unknown이다.

`sparse-pixel-provenance`는 계속 **권한 없는 수치 계산기**로 둔다. 최소 변경 후보는 packet의 별도 `actualBackdropChanges` 숫자 집합이다. bridge가 살아 있는 private receipt를 검증한 후에만 전달하며 다음 수치 불변식을 선 테스트한다.

- 실제 tile의 before/after 차이와 변화 집합이 정확히 일치하고, 기존 before/latest 일치 검사는 유지된다. 임의 extra pixel·빠진 change·다른 paint의 집합은 거부한다.
- 과거 pixel/origin 갱신은 기존 clipped alpha와 검증한 실제 변화의 합집합을 보되, 추가 변화가 alpha 255 overwrite나 완전 clear 집합에 자동 편입되지 않는다. 1단계 AA 변화도 이전 기여를 보존하는 합성일 수 있다.
- 기존 alpha support/clipped/clipLoss 의미는 유지한다. 추가 변화 집합은 실제 clip 아래 발생한 기여만 설명하며, clip 밖에서 사라진 잠재 기여나 clipped-loss 0을 입증하지 않는다. 새 채널의 clip 완전성이 미확인인 동안 marker 허용은 계속 unknown/거부다.
- readback 오류·관측 누락·source/native mismatch·취소·dispose 후에는 양쪽 receipt를 함께 사용할 수 없으며, before buffer와 retained 비용을 해제한다.

이 설계의 안전성 범위는 **지금 관측하는 실제 페이지의 backdrop, 원래 native 호출, 정확한 replay identity, 시간순 before/latest/after 및 최종 전체 RGBA 결합**이다. 흰색·검정 probe를 근거로 모든 배경에서의 support를 복원했다는 주장은 하지 않는다. 별도 선 테스트의 첫 목표도 marker 허용이 아니라, 현재 실제 페이지의 누락된 변화 픽셀을 빠짐없이 추적하면서 기존 alpha/overwrite/clip·glyph 기여 거부 조건과 비문자 구성·가림 이력 조건을 보존하는 것이다.

### 총괄 지정 API 상세 초안 — 후속 선 테스트 고정 전

위 방향을 다음 최소 API로 구체화한다. 기존 진단 browser 파일은 동결한다. 총괄의 후속 작성 지시에 따라 별도 `tests/browser/native-backdrop-observation-pretests.test.mjs`에 최소 선 테스트를 작성했으며 담당자는 브라우저를 실행하지 않았다. 제품 구현 순서는 Astra 독립 선 테스트 → 총괄 genuine RED 확인·명시적 테스트 커밋 → Sol 구현이다.

```ts
beginActualBackdropObservation({
  owner,   // 기존 PageSupportOwner
  support, // 살아 있는 observePageSupport 반환 객체 자체
  paint,   // support에 실제 등록된 PageCapturedPaint 자체
  context, // 원래 native 호출의 실제 context
  limits: { readBytes, peakBytes },
}) => {
  finish(),  // 새 private WeakMap에 등록한 owned receipt 반환
  dispose(), // 보유 데이터 해제 및 receipt 접근 폐기
  stats(),   // 이 관측의 누적 read/peak 및 현재 retained 비용
}
```

입력은 고정 own data field를 한 번 읽어 검증한다. owner/support/paint의 동일 owner·capture identity·크기·수명 결합이 필수다. source 단계에서 고정한 지원 단일 대각선 candidate에만 bridge가 호출한다. getter를 통한 입력 교체, 임의 source 배열·bbox·bool, 복제 support/paint, 다른 context를 실제 권한으로 사용하지 않는다. 새 public session 계층을 만들지 않는다.

**호출 순서와 검증**

1. 시작 전에 필요한 메모리와 읽기 비용을 확인·예약한다. 원래 paint 직전 context의 유한 full-page RGBA를 읽어 `B`로 보유한다. 불투명 backdrop 전제와 capture/live owner/context 크기·정확한 native 상태를 확인한다. `B`는 호출자가 제공하거나 수정할 수 없다.
2. private capture token의 원래 native path/pen/transform을 `B`로 초기화한 두 full-page scratch에 각각 재생한다. 하나는 해당 paint의 기존 private clip chain을 그대로 적용하여 `C`, 다른 하나는 같은 상태에서 clip만 제거하여 `U`를 얻는다. 생성·상태 복원·clip 적용·native 호출은 기존 owner가 보유한 intrinsics를 사용한다. 새 source path 모델·capsule·임의 padding으로 대체하지 않는다.
3. `begin`은 원래 native 호출을 대신 실행하지 않는다. bridge가 기존 호출을 정확히 한 번 실행한 직후 `finish()`를 호출한다. `finish()`는 같은 실제 context의 full-page 결과 `A`를 읽고 **모든 RGBA byte에서 `A === C`**를 검사한다. 같은 paint identity/native 상태, source 순서, 그 사이 다른 paint·크기 변경·취소가 없다는 bridge의 연결 검증도 필요하다. 최종 프레임만 같다는 이유로 중간 paint의 동일성을 추론하지 않는다.
4. 성공 receipt에는 실제 변화 `D = {p | B[p] !== A[p]}`, 미적용 변화 `DU = {p | B[p] !== U[p]}`, backdrop상 clip 영향 `L = {p | U[p] !== C[p]}`를 서로 다른 의미로 보유한다. 비교는 RGBA 네 채널 전체를 사용한다. `L`은 단순 집합 크기 차이 `|DU|-|D|`가 아니다. 이 수치들은 현재 실제 backdrop에 한정되며 기존 alpha support·alpha clipLoss의 의미를 덮어쓰지 않는다.
5. 원래 alpha 증거의 alpha 255 overwrite/완전 clear 여부는 별도로 유지한다. `A.alpha=255`, opaque backdrop, 실제 변화 또는 `L=0`에서 paint의 alpha 255나 원래 기여 완전 소거를 추론하지 않는다. 기존 alpha clipLoss가 양수인데 backdrop에서 색 차이가 없다는 이유로 clip을 허용하지 않는다. reader marker 수용은 alpha 증거·backdrop 증거·source 빈 셀·glyph 기여와 고정 비문자 구성·전체 가림 이력·후속 관측 조건이 모두 검증된 뒤 별도 판단한다.

**Owned receipt와 수명**

`finish()`는 한 번만 성공할 수 있다. 반환 객체 자체를 private WeakMap의 key로 등록하며 owner/support/paint·관측 세대·capture 수명·실제 context에 연결한다. bridge는 이 직접 반환 객체를 자신의 live closure에서만 보유한다. 공개 숫자 요약·구조가 같은 객체·복사·직렬화 값으로 authority를 만들 수 없다. raw RGBA buffer와 변경 가능한 픽셀 배열을 외부에 내주지 않는다. 내부 bridge 소비 시에도 private registry의 원객체와 수명을 재검증해야 하며, 이를 위한 내부 접근자의 이름/형태는 선 테스트 고정 전에 함께 확정한다.

재진입·중복 finish·finish 전 dispose·source 취소·support/owner/capture 폐기·context 변경·읽기/재생/비교 실패는 즉시 관측을 revoke한다. 기존 성공 receipt도 이후 원수명 폐기 시 접근할 수 없다. 실패를 빈 집합·clipLoss 0·verified로 바꾸지 않는다. `dispose()`는 반복 호출에 안전하고 scratch를 0×0으로 만들며 before/after 보유 데이터와 retained 비용을 해제한다. 폐기 뒤 `stats()`를 허용한다면 비용만 반환하고 증거 접근을 되살리지 않는다.

총괄 승인 getter명은 `actualChanges`, `unclippedChanges`, `clipAffected`, `fullRGBAEqual`이다. 픽셀 집합 getter는 정렬·중복 없는 readonly indices이며, `fullRGBAEqual=true`는 `finish()`의 실제 post와 clipped replay 전페이지 exact 비교가 성공했을 때만 가능하다. `clipAffected`는 U/C의 실제 RGBA가 다른 픽셀 집합으로, 부분 clip 강도 차이를 놓치는 DU/D 집합 크기 차이가 아니다. `stats()`는 `{readBytes,peakBytes,retainedBytes}`로 구분한다. 최소 테스트의 폐기 계약은 비용 조회만 허용하여 `retainedBytes=0`을 반환하고 누적 read/peak는 유지하되, `finish()` 및 receipt getter는 throw하는 방식이다.

**사전 비용**

source candidate 계획 때 추가 read·peak·retained 상한을 기존 공유 예산에 포함한다. `begin` 전 snapshot·두 scratch backing·재생 readback·actual after readback·최대 변화 집합·receipt metadata·반환 전 복사에서 동시에 필요한 양을 계산한다. 통과 후 초과 할당하고 사후 청구하는 방식은 금지한다. `finish` 결과의 retained 비용도 사전 예약된 범위에서만 이전한다. `stats()`는 적어도 누적 readBytes, peakBytes, 현재 retainedBytes를 구분한다. 실제 네이티브 전체 heap을 계측했다는 주장과 기존 논리적 비용 장부를 혼동하지 않는다.

full-page read를 모든 paint로 확대하지 않고 전역 캡도 높이지 않는다. 후보 수가 예산을 넘거나 유한 영역의 완전성을 확보할 수 없으면 해당 관측을 거부한다. partition으로 최적화하는 것은 full-page oracle과의 별도 동등성 선 테스트 이후 항목이다.

**먼저 고정할 최소 선 테스트**

| 사례 | 실제 전제와 기대 결과 |
|---|---|
| 현재 공개 대각선 | 실제 `B→A`의 누락 픽셀 포함, `A===C` 전체 RGBA, 해당 조건에서 원래 alpha 419 보존·실제 흰색 변화 424를 독립 비교. marker 허용은 별도 미구현으로 남김 |
| 실제 비균일 불투명 배경 | full-page `B` 자체를 기준으로 `D/DU/L` oracle 비교. 흰색·검정 probe의 합집합을 사용하지 않음 |
| clip로 사라지는 약한 픽셀 | 기존 alpha clipLoss와 `U/C` 실제 RGBA 차이를 각각 검증. 둘 중 하나가 unknown이면 허용하지 않음 |
| 동일색·약한 AA·지움/재그림 | backdrop alpha 255를 overwrite 증거로 올리지 않으며 비문자 구성·가림 이력·후속 접촉 거부와 glyph 기여 보존을 구분. 기존 glyph의 기여 검사 회귀 포함 |
| 원래 호출/상태/중간 paint 변조 | `A!==C`, source/native identity 또는 chronology 불일치에서 receipt 미발급·관측 revoke. 의도적으로 같은 최종 색을 만든 경우도 순서 결합으로 거부 |
| 복제·재사용·dispose·재진입 | 원객체/owner/paint/context 수명 불일치와 중복 finish를 거부. 실패 뒤 숫자 요약으로 권한 재생성 불가 |
| 낮은 read/peak 한도·예약 실패 | 최초 추가 allocation/read 전에 거부하고 기존 예산 보존. 성공 후 dispose는 retained 0, 취소/비교 실패도 scratch·보유값 폐기 |

현재 합성 한 사례의 숫자 419/424를 다른 renderer·배경의 정답으로 강제하지 않는다. 해당 환경의 독립 native full-page oracle과 정확히 비교하고, 고정 픽셀이 더 이상 반례를 이루지 않으면 환경/fixture 전제 변화로 보고한다. 이 후속 설계는 marker의 receipt 발급, 교사 저장, 실제 25건 전체 대조 또는 배포 성공을 의미하지 않는다.

새 파일의 우선 실행 단위는 `native backdrop observation: normal`이다. 공개 corpus의 정확한 좌표와 실제 native state로 투명/흰색 stroke를 직접 재생하고 alpha 밖 실제 변화 전제를 먼저 검사한 뒤 새 export 부재를 분리한다. 정상 1개·최소 거부 8개를 작성했고 문법/ESLint/Prettier 정적검사는 통과했다. clip 재생·비균일 배경·재진입·사전 allocation 계측·copied receipt 소비 거부는 후속 범위이며 작성된 9개로 모두 검증했다고 주장하지 않는다.

총괄 샌드박스 밖 macOS 로컬 Chromium 실행에서 9개 모두 native 전제를 통과했다(alpha419·실제변화424·alpha 밖 변화5). 이후 새 export 부재로 9개가 실패했다. 이는 구현 전 API 부재 RED이며, 거부 시나리오가 구현 후 실제로 거부됨을 아직 입증하지 않는다. 로그는 `work/p8-review/native-backdrop-chief-red-all-20261020.log`다. 이 선 테스트를 명시적으로 커밋한 뒤 Sol 구현을 시작한다.

## 실제 배경 관측 primitive 구현 체크포인트

선 테스트83830f2 이후 Sol이215c528에서 단일 stroke의 실제 배경 관측을 구현했다. 총괄 native9/9·인접61/61·서버3,175/3,175를 확인했다. Astra 초기 검토에서 생성 중 getContext null/throw일 때 scratch 정리가 빠지는 P2를 확인했고, 추가 선 테스트bf93c56의 기존9PASS·신규2RED 후4c75a10에서 보완했다.

4c75a10 기준 총괄 샌드박스 밖 macOS 로컬 Chromium72/72·서버3,175/3,175·타입·대상 lint/format 통과다. Astra 후속 검토1/2는 초기P2 해결·범위 한정 새 차단 없음이다. 로그는 `native-backdrop-cleanup-chief-green-20261020.log`와 `native-backdrop-cleanup-node-chief-20261020.log`이며 모두 Git 제외 점검 경로에 있다.

이 primitive는 bridge/source 순서·원호출 exactly-once·reader 등록·marker 허용에 아직 연결하지 않았다. 부분clip·비균일 배경·재진입·사전 allocation 계측도 추가 검증이 필요하다. 기존 source alpha/clipLoss/overwrite는 변경하지 않았다. 실제25건 필드 검수·공식 Opus·최종 HEAD CI·병합·배포 완료를 뜻하지 않는다.

## 실제 배경 증거의 제한 방문 체크포인트

후속bcb9d8b에서 부분clip·비균일 불투명 배경·scratch 생성 중 support 폐기·낮은 read/peak 한도의 scratch 생성0회까지 총괄 native14/14를 확인했다. 이후23b13dc의 기존14PASS·방문 export 부재11RED를 확인하고7629a20에서 제한 방문 API를 구현했다. 총괄 샌드박스 밖 macOS 로컬 Chromium25/25 통과, Astra 독립 후속 최종2/2는 범위 한정 새 차단 없음이다.

방문은 원 receipt와 owner/support/paint/context를 검증해 private B/C의 실제 변경 픽셀만 unsigned packed RGBA로 전달한다. 두 프레임 보유 비용, 누적 visits, callback 전후 검사, 재진입·폐기·예외 시 revoke를 확인했다. 실제 배경 관측 자체가 source 순서·원호출 횟수·reader·marker 승인권한을 만들지는 않는다. 로그는 `work/p8-review/native-backdrop-visit-chief-green-20261020.log`다.

bridge의 pass0과 pass1은 서로 다른 context/capture이므로 오래된 token을 재결합하지 않는다. 다음 연결은 pass1 현재 token의 단일-paint alpha receipt를 다시 관측해 pass0과 exact 비교하고, 후보의 추가 비용을 sparse pool 계산 전에 예약하는 방식으로 검증한다. 실제변화 채널의 숫자 처리만 구현했으며, 기존 tile 밖 B/A 발급·후속 가림 이력·marker/parser 권한 연결·25건 필드 대조는 아직 미완료다.

## 실제 변화 숫자 채널과 bridge 선 테스트 (2026-10-20)

4032b06의 선 테스트는 총괄 실행에서19PASS·16RED였고, 2e64279에서 geometry-stroke에 한정된 별도 실제변화 목록을 구현했다. 이 목록은 호출자가 제공하는 숫자 데이터이며 renderer 권한이 아니다. 기존 alpha/clip/overwrite 증거를 넓히지 않고 변경 픽셀과 목록의 양방향 일치, 소유권·순서·범위·예산을 검사한다. 총괄 전체 서버3,210/3,210·인접 native19/19 통과를 확인했다. be693fd에서는 잘못된 목록의 거부를 alpha 내부에서 독립 검증하도록 고쳐 총괄36/36 통과를 확인했다. 추가된1개를 포함한 전체 서버 재실행은 아직 하지 않았다.

1e7a795의 bridge 전용 공개 사례를 총괄이 샌드박스 밖 macOS 로컬 Chromium에서 실행했다. 관측 전 별도 PDF 문서의 native baseline, 유한750×1050 RGBA·파일 SHA-256·source 연산·외부 요청0 전제가 통과한 뒤 render2에서 `PDF_TWO_PASS_PIXELS_NOT_VERIFIED`가 발생했다. 실제 선이 바꾼 픽셀이 투명 배경 alpha 목록 밖에 있어 기존 sparse 검사가 거부한 genuine 통합 RED다. marker/reader 정책 성공이나 나머지 공개 사례 전체의 전제 통과를 뜻하지 않는다. 근거 로그는 Git 제외 `work/p8-review/bridge-only-chief-20261020.log`다. 이 테스트 커밋 후 bridge 파일 한정 구현을 배정했다.

813fb0b는 연결부의 **미완료 작업 보존 커밋**이다. 현재 pass token으로 재획득한 alpha 대조·실제 배경 관측·tile 밖 변화 전달·sparse pool 이전 예약을 추가했으며 담당 타입/lint/format 검사는 통과했다. 총괄 native 재실행은 통과하지 못했다. c085b7e의 원래 거부 조건을 보존한 진단에서 geometry-stroke 재현 중 `letterSpacing`의 캡처 값 `""`와 scratch setter 이후 값 `"0px"`의 불일치를 확인했다. 이를 임의로 정규화하거나 검사를 없애지 않았으며 native 상태/설정 순서의 원인을 추가 조사한다. 기존 sparse 실패가 해결됐거나 전체 프레임 일치가 성립했다고 기록하지 않는다. 로그는 Git 제외 `work/p8-review/bridge-state-diagnostic-chief-20261020.log`다.

## native 상태 재현 보완 (2026-10-20 · 3842b48 / 04fc929)

총괄 순수 native 관측에서 초기 spacing `0px`가 save 직후 `""`로 바뀌고 restore 뒤 `0px`로 돌아오는 것을 확인했다. 처음 작성한 restore 후 빈 문자열 전제는 실패했으므로 제품 RED로 세지 않았다. d85855d는 active-save 전제·독립 stroke 전체 RGBA 동등성·owned actual/mirror 상태를 통과한 뒤 helper begin에서 genuine RED였다.

첫 무조건 scratch-save 시도는 기존25개 중15개를 실패시켜 채택하지 않았다. source가 빈 spacing 상태일 때만 scratch save를 적용한 후 기존25개와 새9개가 통과했다. Astra 후속1/2가 제안한 두 혼합 상태는50d5181에서 native getter·전체 RGBA 전제 후 정상9PASS·혼합2RED로 확인했다. 3842b48은 spacing 원값이 `0px`인데 scratch getter가 `""`인 경우만 private scratch의 `1px → 원값` 전이를 실행하고 중간·최종 native getter를 모두 정확히 검사한다. 실제 context/capture 값·모든 exact 비교·전체 RGBA 검사는 유지하며 문자열 정규화나 속성 생략을 하지 않는다.

총괄 샌드박스 밖 macOS 로컬 Chromium에서 기존25개·새11개 **36/36 PASS**, bridge 전용1개도 두 pass 전체 RGBA가 별도 문서 native baseline과 일치했다. 전체 서버 **3,211/3,211 PASS**, 타입·대상 lint/format 통과다. Astra 이 새 integration state 범위 최종 후속2/2는 새 차단 없음이며 공식 Opus 검토가 아니다.

04fc929는 테스트 source DTO의 JSON key 순서를 identity로 오인하던 전제를 고쳤다. 필드5개와 중복·누락을 엄밀 비교한다. 대표 cell-down은 native/source/fullRGBA 전제 후 `pixels.inspectMarker` 부재에서 genuine RED로 진전했다. 나머지 marker 사례 전체의 전제·API/reader 구현·25건 필드 대조는 별도이며 완료하지 않았다. 근거는 Git 제외 `backdrop-state-bridge-final-chief-20261020.log`(36PASS·진단 anchor 변화2FAIL), anchor 수정 후 `bridge-marker-state-final-chief-20261020.log`(bridge1PASS·marker API 부재1RED), `backdrop-state-final-node-20261020.log`다. 병합·배포하지 않는다.

```sh
fnm exec --using=.node-version node --test --test-concurrency=1 --test-name-pattern='native backdrop observation: normal$' tests/browser/native-backdrop-observation-pretests.test.mjs
```

전체 marker 선 테스트 후속 실행은16개 중1PASS·15FAIL이다.13개는 native/source/fullRGBA 전제 후 inspectMarker 부재 RED, clip-marker/mixed-path2개는 관측 전제 실패다. 근거는 Git 제외 `work/p8-review/marker-prerequisites-after-state-chief-20261020.log`이며 이 두 전제 실패를 정책/권한 RED로 합산하지 않는다.

## Native 원래 선 끝 정정 (2026-10-20 · 통합 검증 중)

정상 cell-up의 첫 의미상 셀 밖 픽셀(공개 합성 좌표179,557)은 실제 고정 group ROI 안에 있었다. source/native·실제 B에 동일 capture를 재생한 C와 actual after의 전체 RGBA, 모든 glyph·독립 전체 baseline 전제도 통과했다. 자연 round-cap/AA를 모두 셀 또는 grid alpha 안에 가두는 조건은 사용자 원문 재현 요구보다 강한 자체 조건이므로 source 연장과 구분한다.

현재 query는 전체 native alpha+원 receipt에서 온 D를 고정 ranges 안에서 이진 탐색한다. 의미상 셀 밖이어도 관측·최종 비교된 원래 native stroke이면 수용할 수 있다. 실제 D가 고정 관측 범위 밖이면 거부하며 범위를 뒤늦게 늘리지 않는다. 단일 source M/L·정확 corner·최소 pen·1/2실제 셀·빈 의미·glyph 기여·D 본체 존재 검사와 source overrun/extra path 거부는 유지한다. 이 정정 자체를 실제25건 대조 또는 모든 통합 검사 통과로 기록하지 않는다.

## 선행 배경 및 다중 paint 후속 경계 (2026-10-20)

2587736에서 문자 경쟁 집계와 선행 비문자 배경을 구분했다. 배경 이후 문자는 실제 배경 B 위에서 검증하며 모든 문자 paint는 적격 여부와 무관하게 집계한다. 문자 뒤의 비문자 침입과 비인접 문자 순서는 허용하지 않는다. 숫자 계획 자체는 native 기여나 reader 권한이 아니다.

같은 source glyph의 fill/stroke를 통째로 생략한 전체 크기 재생과 실제 F의 고정 witness 차이를 관측하는 후속 helper는 설계·선 테스트 단계다. 전체 control RGBA 일치가 선행되어야 하며 witness 차이0은 unknown이다. 선택 영역 밖 기여 부재나 판독성을 주장하지 않는다. 전체 backing/reset/replay 및 실제 읽는 ROI 면적을 예산에 포함하고 source·font·clip·resource 수명 및 모든 원 paint 결합은 bridge에서 별도로 증명해야 한다. 현재 해당 helper로 실제 자료를 허용하지 않았다.

## Source mode2 연결의 공개 전제 체크포인트 (79c7703)

첫 공개 입력은 source glyph365개가 mode2로 이어지는 생성기 오류였다. `0 Tr` 출력 누락을4de84c7에서 고친 뒤 mode2 glyph6개·native fill/stroke12호출을 각 operator/glyph/call/kind/fontRef/fontChar/unicode로 고유 결합했다. 원본 렌더와 양 pass의 전체 RGBA·호출열이 일치한다. 정확한 두 native 호출만 생략한 독립 원 PDF 비교의 정상 차이는 `[46,33,91,89,36,24]`, 제목 가림은 `[0,0,0,0,0,24]` pixels였다. 같은 문자라도 원 glyph가 다르면 대체하지 않는다.

확장2개는 위 전제 성공 뒤 새 bridge query 부재에서 genuine RED다. 이는 아직 제품 구현 성공이나 실제 원문 허용이 아니다. 그룹 밖 실제 text query는 false, 폐기 후 이전 member query는 거부되어야 한다. reader 두 소비 경로·marker gate와 통합 예산·spacing private invariant는 별도 검증한다. 원 assessment와 composedText의 의미는 바꾸지 않는다.

## Native witness helper 비용 보완 체크포인트 (1643dd7)

공개744×1053·그룹19개·paint500/634회는 동일8M 방문 상한 아래 각각6,970,266 / 7,453,872로 통과했다. 실제 읽기9,401,260 bytes, 논리 peak는15,808,958 / 15,843,262 bytes이며 진단용 독립 oracle 버퍼는 helper 통계에 포함하지 않는다. 폐기 후 retained0·원본 RGBA/상태 보존·외부요청0을 확인했다. 상한을 올리거나 control/read/전체 replay 방문을 생략하지 않았다.

append의 이전 member 전체 native 검사는 finish 첫 deep 검사로 미루지만 현재 member 상태와 전체 pure 활성 검사는 유지한다. 연속 native 호출의 중복 light 검사를 공유하며 clip/paint/restore 마지막 경계는 별도로 검사한다. getter 재진입·setter 뒤 lease 폐기·이전 descriptor 변경 음성 회귀를 포함해 총괄 로컬 Chromium49/49·인접32/32(분리 실행), 서버3,227/3,227·타입·대상 lint/format PASS다. Astra 최종 비용 후속2/2는 새 차단 없음이다. 이는 source/font/reader 권한이나 실제25건 추출 완료를 뜻하지 않는다.

## Native witness helper 구현 체크포인트 (c6436d8)

독립 helper의 공개 native 회귀38개와 인접32개를 분리 실행에서 확인했다. 고정 전체 capture의 원순서 재생·전체 control RGBA 일치·그룹 전체 제외·고정 witness 차이만 관측하며, zero와 영역 밖은 unknown이다. 입력 accessor·소유권/순서·실제 ROI read·수명·재진입·원본 보존 경계를 검사했다. source/font 결합과 reader 권한은 아직 bridge에 연결하지 않았다.

공개 페이지 규모744×1053/500paint/19group은 정상 native oracle 뒤8M visits에서 거부됐다. helper의 정확성 범위 후속 검토 통과를 실용성 통과로 확대하지 않는다. cap을 유지한 비용 보완·공개 규모 재검증 전 실제 자료의 허용 경로로 사용하지 않는다. 상세 실행 구분·테스트 전제 정정은 ROADMAP의 c6436d8 체크포인트를 따른다.
