# P8 기존 Canvas 회귀와 현재 API의 차이

2026-10-19, f6629a7 기준 총괄 샌드박스 밖 로컬 실행: `node --test tests/browser/p8-pixel-observer.test.mjs`는58개 중36PASS/22FAIL/skip0이다.22개는 삭제된 `pixel-observer.ts`의 동적 import에서 실패한다. 이 사실은 해당 동작이 현 제품에서 성공하거나 거부된다는 증거가 아니다.

## 분류와 이번 이식 범위

| 기존 계약 | 현재 실제 경로 | 판단 |
|---|---|---|
| implicit current-path clip 거부 | source/native rect-clip owner | 실제 adapter 연결을 이식한다 |
| readBytes 소진 거부 | observePageSupport의 낮춘 readBytes | 실제 소진·native 출력·복원을 이식한다 |
| 세션 종료 후 잔류 없음 | capture/support 폐기·scratch0×0·region budget 해제 | 실제 소유 수명 검사를 이식한다 |
| canvas 밖 손실 | 유한 페이지 boundaryContact·outsidePage unknown | 기존 canvasLoss 수치를0으로 채우지 않는다. 유한 영역 계약으로 별도 검토한다 |
| invalid limits5종 | support/region budget에 유효성 검사 존재 | 다른 API를 같은 계약이라고 표기하지 않는다. 대상 진입점과 상한을 다시 특정해야 한다 |
| paints/roiPixels/deadline/checkpoints 설정 | 기존 옵션과 동일 계약 없음 | 다른 예산을 대신 줄여 통과로 만들지 않는다 |
| GPU/default context 거부 | 현재 capture는 해당 설정만으로 거부하지 않음 | 과거 전제와 현 실제 관측을 구분한다 |
| translucent initial base 거부 | 현재 numeric provenance는 해당 조건만으로 거부하지 않음 | source/native 전체 초기 프레임의 계약을 따로 확인한다 |
| diagonal marker 승인·거부7종 | source 후보 검사만 존재, 관측 픽셀 승인 API 없음 | source 후보 함수를 actual ink 판정으로 대체하지 않는다 |

현재 첫3개를 현 API로 이식했다(2d59c5c). 총괄 로컬 재실행58개 중39PASS/19FAIL/skip0이며19개는 삭제된 API import 실패로 남는다. budget 자동 해제를 명시적 lease 정리보다 먼저 확인하도록 독립 초기 검토의 false-positive1건을 보완했고 후속 검토를 통과했다. 전체58개 성공이 아니다.

이번 파일 수정은 첫3개만 대상으로 한다. 나머지는 자동 삭제·skip·dummy throw·가짜 proof로 성공 처리하지 않는다. 정책의 유효성, 제품 누락, 폐기된 구현 전제를 구분한 뒤 필요한 독립 선 테스트와 최종 검토를 받는다. 이 문서는 과거 계약을 복원하거나 새로운 제품 요구사항을 확정하지 않는다.

## 검사 원칙

- 기존36개 actual native/support/source-owner 검사를 보존한다.
- 현재 API의 진짜 입력·상한·반환·정리 경로를 실행하고, 실패에 실제 검증 대상을 명시한다.
- 원문25건 필드 대조·공식 Opus·최종 HEAD CI는 별도이며 일부 이식 성공으로 대체하지 않는다.

## 2026-10-20: 중단된 API 계약 5개 한정 등록 종료

위 실행 수치와 첫3개 이식 범위는 당시 기록이다. 이후 현재 API 검사는 native/source40개와 pixel-region budget5개로 늘었다. 총괄은 아래5개에 한해 앞선 자동 삭제 금지 방침의 예외를 승인했다. 사용자 요구인 원문 글꼴·배치·전체 렌더·가림 이력의 일치, 각 glyph 기여 보존, 교사 확인 후 저장을 변경한 것이 아니다.

삭제된 `createPixelObserver`의 외부 context 및 사용자 지정 옵션은 현재 API 요구가 아니다. 해당 API를 테스트를 위해 복원하지 않고 아래 테스트의 등록을 종료한다. 과거 실패는 모두 삭제된 `pixel-observer.ts` import 오류였으며, 해당 기능의 실제 거부 성공을 관측한 결과가 아니다.

| 과거 실패명 | 계약 종료 이유 |
|---|---|
| `P8 pixel observer refuses a GPU/default-mode context` | 외부 `willReadFrequently:false` context를 받는 삭제 API의 거부 계약이다. 현재 소유 context 생성 정책과 동일하지 않다. |
| `P8 paints exhaustion fails with limit, native kept` | 삭제 API의 사용자 지정 `paints:2` 옵션이다. 현재 고정 paint 상한을 같은 옵션으로 표현하지 않는다. |
| `P8 roiPixels exhaustion fails with limit, native kept` | 삭제 API의 사용자 지정 `roiPixels:64` 옵션이다. 현재 범위·read/peak 예산과 동일한 계약이 아니다. |
| `P8 deadline exhaustion fails with limit, native kept` | 삭제 API의 `deadlineMs:0` 옵션이다. 현재 visits·Abort 검사는 벽시계 실행시간 상한을 보증하지 않는다. |
| `P8 checkpoints exhaustion fails with limit, native kept` | 삭제 API의 `checkpointEvery`/`checkpoints` 옵션이다. 현재 query/visit 예산으로 동등 이식했다고 주장하지 않는다. |

등록 종료 전 코드와 assertion은 Git `facc381:tests/browser/p8-pixel-observer.test.mjs`에 보존돼 있다. 이번 변경은 해당5개 등록만 종료하며 skip·가짜 오류·대체 budget 성공으로 처리하지 않는다. 따라서 테스트 수 감소5개는 통과 증가나 이식 완료로 집계하지 않는다.

현재 별도 검사는 유지한다. 소유 scratch의 `willReadFrequently:true` 생성 정책은 제품의 현재 경로이며 외부 GPU context 거부 보증이 아니다. 실제 readBytes 소진·유한 support/peak 예산·pixel-region budget 유효성/수명·source Abort 취소/정리·source audit 검사는 각자의 실제 API와 assertion으로 유지한다. read512MiB/peak128MiB 등 각 API의 상한과 누적 visits는 자원 경계이지 전체 JS heap/RSS 또는 벽시계 시간 보증이 아니다.

등록은 총53개가 남는다: 현재 API 검사45개와 아직 이식할 marker7개·canvas-edge1개다. marker의 실제 허용/거부와 페이지 경계의 실제 reader 차단은 제품 요구가 남아 있으므로 종료 대상이 아니다. glyph 보호나 다른 현재 assertion도 변경하지 않는다. 이 수치는 등록 수이며 새 브라우저 실행 결과가 아니다.

## 2026-10-23 현재 후보 재실행

native 후보 b5e4c71의 실제 로컬 브라우저 실행은53개 중45 PASS/8 FAIL/취소0/skip0이다. 실패8개는 canvas-edge1과 marker7 모두 삭제된 pixel-observer 모듈 import에서 발생했다. 이것은 현 제품이 해당 사례를 실제 거부하거나 승인한 결과가 아니다.

다음 이식에서는 기존 corner의160×128 좌표·선폭·색·cap·native 순서를 현재 source-authenticated fixture로 재현하는 전제를 먼저 확인한다. 현재 cell-down fixture의 승인만으로 원래 사례와 정확히 동등하다고 선언하지 않는다. erase-only2종과 glyph 교차의 현재 corpus 입력은 실제 실행 전제가 더 필요하며, missing-border의 실제 선 부재와 옛 caller ID 목록 누락은 다른 계약이다. 기존45개 native 검사를 보존하며 자동 삭제·skip·예외 주입으로8개를 통과 처리하지 않는다.

## 2026-10-23 erase-only 공개 관측 보강

총괄이 샌드박스 밖 로컬 Chromium에서 다음 명령을 실행했다.

```sh
fnm exec --using=.node-version node --test --test-concurrency=1 --test-name-pattern='^P8 actual marker (accept: cell-down|reject: marker-erase|reject: border-erase)$' tests/browser/p8-marker-observation-pretests.test.mjs
```

3/3 PASS, 실패·취소·skip0, exit0. 정상 cell-down은 허용하고 marker-erase/border-erase는 각각 refuse/native-group-not-verified를 반환했다. 두 erase-only 사례는 양 native pass에서 실제 source stroke→white fill 순서, 실제 target support와 dark→white→최종 white 픽셀의 교차, 후행 target redraw 부재를 먼저 확인했다. 전체 RGBA와 독립 native 기준, 원본 pen/CTM 연결, glyph 기여와 정리 전제도 기존 assertion을 유지했다. 추가 snapshot은 테스트 진단 읽기이며 제품 예산 보증 근거가 아니다. 현재 제품 latch/error 전달을 보존하도록 진단 hook anchor만 맞췄다.

이는 현재 공개 corpus의 erase-only 거부 근거이며 옛160×128 사례와 정확히 동등한 이식은 아니다. 기존 legacy8 실패를 삭제·skip하거나 해결로 재분류하지 않았다. 실제25건 정상 추출, 자원 오류 최초 원인 보존, 공식 Opus 최종 검토와 최종 HEAD CI는 여전히 미완료다. 제품 변경·병합·배포·실자료 변경은 하지 않았다.

## 기존 marker 허용 계약의 정책 충돌

독립 읽기 전용 검토 후 총괄이 현재 소스를 대조했다. 옛 fixture는160×128, border 폭3·대각선 폭1, 검정·butt인 원 native 그림을 사용한다. 현재 two-pass-pixel-bridge의 후보 등록은 minimumDeviceStroke이면서 round cap인 단일 stroke로 제한한다. rect-clip-observer의 최소폭 조건은 declared.width===0 또는 scaled<1이다. 그러므로 단위 CTM에서 폭1/butt인 옛 정상 사례는 현재 후보 정책과 다르다. round나 최소폭으로 바꾸거나 후보를 주입한 검사를 정확한 동등 이식으로 부르지 않는다. 원 그림 재현만으로 정상 허용이나 나머지 음성의 개별 보호 성공을 증명하지도 못한다.

옛 missing-border는 실제 그림을 유지하고 caller의 borders ID 목록만 줄인 사례다. 현 inspectMarker는 paintId와 sourceCellTiles를 받아 private source 경계를 검사하며 caller border ID 목록 입력이 없다. 실제 PDF 경계 stroke 제거와 caller 증거 목록 누락은 별도 계약이다. 현 API에서 존재하지 않는 입력을 주입해 거부를 꾸미지 않는다. 기존 회귀의 정책 결정·이식은 미완료로 유지하며 제품 지원 정책은 이번 문서 확인으로 변경하지 않았다.

## ae2d373 보완 후 동일 실패 원인 대조

총괄이 오류 출처 보완 커밋 ae2d373에서 샌드박스 밖 로컬 브라우저로 `fnm exec --using=.node-version node --test --test-concurrency=1 tests/browser/p8-pixel-observer.test.mjs`를 새로 실행했다. 결과는53개 중45 PASS/8 FAIL·취소0·skip0이다. 동일한 개수뿐 아니라 실패 위치와 원인도 대조했다. canvas-edge1개, corner 정상 marker1개, markerOverrun/markerGray/markerBorderErased/markerErased/markerOverGlyph/markerMissingBorder6개가 모두 삭제된 pixel-observer.ts의 동적 import에서 실패했다. 제품 동작 assertion에는 도달하지 않았다.

이는 현재 구현의 추가8개 회귀 통과나 실제 거부 성공이 아니다. 기존45개 실제 검사가 이번 오류 출처 보완 후에도 통과한 근거와, 남은8개의 진입점 이식이 미완료라는 근거를 구분한다. 제품·지원 정책·기존 assertion·테스트 등록을 변경하지 않았다. 옛 width1/butt와 현재 minimumDeviceStroke/round 정책의 차이, caller border 목록과 실제 source 경계의 차이를 자동으로 동등 취급하지 않는다.

현재 제품 소스는 추가 Opus 검토가 지적한 현재 토큰 replay 오류 분류 F1의 후속 승인 대기 상태로 동결했다. 이 문서 확인은 해당 승인이나 정상25건 원문 대조·공식 최종 검토·최종 HEAD CI를 대신하지 않는다. 병합·배포·운영 자료 변경은 하지 않았다.

## 2026-12-29 · G15에서 남은 8건을 현행 판독 경로로 이식

위 기록은 당시의 실패 원인이다. 693290a에서 누락된 모듈을 호출하는 8건을 다시 실행해 같은 import 실패를 확인했다. 기존 45건과 나머지 8건의 등록 이름을 유지하고, 호출되지 않던 옛 관측기를 제거했다. 제품의 PDF 코드와 한도는 그대로다.

- 경계 검사에서는 기존 M(-8, 80)의 왼쪽 잉크가 페이지 밖에 존재하는지 확장 캔버스로 확인한다. 실제 유한 영역에서 관측한 기여와 원본 RGBA도 대조한다. 유한 영역 안에서 기여가 확인돼도 경계 밖은 미확인이다. 별도의 공개 내장 글꼴 PDF에서 음수 좌표는 등록 전 거부되고, 같은 글자가 내부에 있을 때와 하단 경계에 닿을 때 판독기의 근거 사용 판정이 달라진다. 등록 직전후의 동작을 바꾸지 않고 파서 호출 직전 등록 페이지를 관찰한다.
- 표시선 7건은 새 문서로 그린 독립 기준 화면과 두 번의 재현 결과를 모든 RGBA 바이트에서 비교한다. 실제 표의 두 칸, 경계 7개와 그리기 순서, 표시선 식별자를 확인한다. 정상은 union-corners, 거부는 overrun·grayscale-mismatch·border-erase·marker-erase·global-earlier-glyph·missing-border다. 지우기 두 건은 덮은 대상과 뒤이은 칠이 같은 픽셀에 있고 최종 색이 흰색인지 확인한다. 글자 교차는 선행 글자와의 접촉을 확인한다.
- 실제 왼쪽 선을 제거하면 오른쪽 칸만 복원되고 관측 단계에서 actual-marker-body-not-present로 거부된다. 정상 자료에서 한 칸을 빼고 질의하는 별도 검사는 source-corners-do-not-match-tiles로 거부된다. 없는 페인트 ID와 글자 ID도 승인되지 않는다. null·빈 배열·NaN 질의는 각각 독립 세션에서 기존 판정과 재질의까지 폐기하는지 확인한다.
- 옛 폭 1·butt 선을 승인하는 기능이나 호출자가 경계 ID 목록을 직접 넘기는 계약을 복원하지 않았다. 현행 합성 PDF는 폭 0.525·round 선이다. 과거 좌표의 글자 상자와 새 PDF의 칸을 같은 것으로 간주하지 않는다. 복제한 위험 요소의 권한 거부와 실제 글리프 교차는 별도 `p8-marker-observation-pretests.test.mjs`의 등록 및 접촉 검사에서도 확인했다.

총괄이 macOS 샌드박스 밖 로컬 Chromium에서 `fnm exec --using=.node-version node --test tests/browser/p8-pixel-observer.test.mjs`를 실행했다. 53개 통과, 실패·건너뛰기·취소 0개다. 합성 자료의 결과이며 운영 판독과 구분한다.
