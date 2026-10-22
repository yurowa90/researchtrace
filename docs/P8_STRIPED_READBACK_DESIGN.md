# P8 full-D 알파 읽기 버퍼 분할 · 독립 최적화 범위

## 원인과 범위

finish 예약 연결369a54f 뒤 승인된25건 정상 읽기는 전부 거부됐다. 총괄의 로컬 원문 진단은 batch 선택 이전 observePageSupportCore의 readback 예약이 local peak를 넘는 것을 확인했다. first-fit은 이 첫 실패의 해결책이 아니므로 구현을 보류한다. 원본과 소스 hash 불변, 외부요청/쓰기0이며 원문 필드 대조 완료를 주장하지 않는다.

Astra는 full-D surface와 full-D 읽기 버퍼의 동시 보유를 지적하고 전체 픽셀을 고정 행 묶음으로 읽는 방식을 제안했다. scope3d의 finish 선택/예약 계약은 재수정하지 않는다. 이번 범위는 기존 알파 관측의 임시 RGBA 버퍼 수명과 실제 read 호출 비용이다.

## 보존 조건과 선택

- 모든 raster/parent/leaf는 원래 full-D 크기와 native 원점을 유지한다. caller bbox·잉크 추정으로 관측 픽셀을 생략하지 않는다.
- 같은 tile의 x/width를 유지하고 y 방향에 빈틈/중복 없는 행 묶음으로 모두 읽는다. alpha 값·원 index·정렬·clipped/unclipped/opaque/cleared 결과를 보존한다.
- 전체 tile의 남은 readBytes 검사를 유지하고 각 chunk를 실제 할당/read 이전에 peak·read·scan/row/native/loop 방문 비용으로 청구한다. 성공 청구를 실패 시 환불하지 않는다.
- canvas·readback·ancestor mask·retained 결과의 실제 동시 보유량을 유지한다. 숫자 장부에서만 조기 반환하지 않는다. LIMIT·source/native/reentry 실패를 성공 fallback으로 바꾸지 않는다.
- Astra는 내부 고정16행을 권고했다. 총괄은 일반 API의 기존 native 읽기 호출을 보존하도록 선택적 own data `readbackRows?: number`를 사용한다. 생략은 legacy이며 core의 첫 accounting callback 전에 descriptor/정수1..height 값을 고정한다. accessor/inherited/invalid는 getter나 native 읽기 없이 거부한다. 이 성능 옵션은 권한/근거가 아니다.
- witness의 내부 alpha 호출만 `min(16,height)`로 명시 사용한다. 일반 support API의 기본 결과와 읽기 순서는 바꾸지 않는다. 실제 증가 호출/guard/loop 비용을 포함하고 예산을 올리지 않는다.

## 공개 가상 선테스트

37×49 full-D 캔버스에 서로 떨어진 path와 y15/16·31/32·마지막1행을 지나는 fractional 잉크를 배치한다. Path2D clip과 clearRect sentinel도 독립 native 원문을 준비해 전체 support/clipped/opaque/cleared·clipLoss·boundary를 대조한다. reference와 adaptive partition을 모두 검사한다.

empty-ink fixture는 retained 결과를 별도로 섞지 않고 full-D surface+최대strip+receipt peak의 exact/1부족과 legacy 거부를 비교한다. 실제 canvas 크기와 모든 read 사각형·총 bytes·증가 native calls/visits를 계수한다. 2번째/마지막 read callback 오류·dispose·삼킨 재진입·잘못된 옵션·총 read quota exact/1부족에서 native 읽기 사전 차단·부분결과 없음·surface 정리를 확인한다.

초기 clear fixture의 무인자 clip은 기존 capture 계약을 만족하지 않아 Path2D 인자로 바로잡았다. 이 준비 실패를 제품 RED로 세지 않는다. 총괄이 실제 RED를 확인하고 테스트를 명시 커밋한 뒤 Sol이 구현한다. 수정 후 총괄 native/원문 정상 읽기와 독립 검토를 거친다. 공식 Opus·최종 CI와25건 원문 대조 전 병합하지 않고 배포하지 않는다.

## 총괄 RED 확인

현재369a54f 제품에서23개 native 선테스트 중19FAIL·4PASS였다. 양성4개는 legacy oracle와 native 전체 결과가 일치한 뒤 최대 read 높이 조건에서 실패했다. 옵션/peak 절약/후속 read 경계도 아직 없음을 확인했다. 기존 두 번째 callback 거부3개와 첫 read의 visits 거부1개는 이미 통과하므로 신규 RED라고 세지 않는다. Astra 선테스트 검토에 따라 visits의 후속 read 사전거부, 첫 callback에서 옵션 변경, NaN/Infinity와 invalid의 visits0, 실제 LIMIT/검증 오류 구분을 보강했다.

추가 독립 선테스트 검토에 따라 각 native read까지의 누적 선청구 debt를 대조하고, 모든 legacy tile을 기대 stripe 사각형으로 펼쳐 실제 전체 read 목록과 비교한다. witness 내부 옵션/최대 read 높이·독립 omission oracle·실제 공유 debt 연결 회귀도 추가했다.369a54f 불변 모듈을 읽기 전용 Vite 경로로 제공한24개 실행은20RED·4기존PASS였으며, 준비 실패나 WIP를 원본 RED로 오인하지 않았다.

## 제품 검증과 실제 다음 실패

후보에서 총괄 unrestricted local Chromium 신규23개와 witness68개 총91/91 PASS였다. 일반 support/예산/수명/image/realm/video·stage/shared 확대69개도 통과했다. bridge12개는 처음에 read 함수의 옛 size/좌표 문자열을 찾는 테스트 관측 훅 때문에 모듈 변환 전에 실패했다. 실제 chunkBytes/offsetY 원래 native 호출로 읽기 전용 훅만 이관한 후12/12 PASS였다. 총172개 실제 native 성공이며 전체E2E 전부의 수치가 아니다. 최초 Astra 제품 정적PASS, 총괄 순수3342/3342·타입·학교빌드·산출물 검사PASS를 확인했다.

대표1건 정상 읽기는 여전히PDF_TEXT로 거부됐다. 읽기 전용 진단에서 기존 alpha local peak 거부는 사라졌고 alpha ENTER 후 DONE 이전의 원래 공유 visits admission에서 거부됨을 확인했다. bounded-replay 정책 variant도 같은 단계에서 실패했으므로 제품에 채택하지 않는다. stripe 후 최신25건 전체 재실행/원문 필드 대조 성공을 주장하지 않는다. 다음은 [별도 clipped 지원 계약](P8_CLIPPED_SUPPORT_DESIGN.md)의 선테스트다.
