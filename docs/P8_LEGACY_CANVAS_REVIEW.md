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
