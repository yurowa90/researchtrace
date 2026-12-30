# 이미지 실제 읽기의 공유 장부 연결

조건부 수용 설계다. 제품·테스트 변경 또는 실제 입력의 성공 기록이 아니다. 현재 bridge는 이미지 허용 시128MiB를 읽기 장부에 먼저 청구하고 마지막 통계에서 미사용분을 제외한다. 이 보수적 예약을 **실제 이미지 읽기의 공유 사전 청구**로 바꾸되 총512MiB 및 bridge 이미지 authority의 local128MiB는 그대로 유지한다. 이미지 자원·scaled RGBA·actual RGBA 비교는 삭제하지 않는다.

## 공개 코드 mapping

| 현재 위치 | 의미 / 변경 경계 |
| --- | --- |
| `two-pass-pixel-bridge.ts:275,447–456` | imageReadPool128MiB와 imagePeakPool은 별개다. `charge(imageReadPool)`만 제거하고 authority에 accounting callback을 전달한다. local readBytes128MiB, peak 예약 및 imagesEnabled 정책은 유지한다. |
| `image-source-authority.ts:189–192` | 모든 native image read의 공통 readCharge다. 여기서 local admission과 공유 callback 청구를 끝낸 뒤에만 read로 돌아간다. |
| 같은 파일224–239 | bytes 계산→readCharge→peak reserve→원래 getImageData→check 순서를 유지한다. callback은 peak 할당/native read보다 앞선다. |
| 같은 파일692,783–784 | 원본 자원, scaled 결과, actual 결과의 세 read 호출 지점 모두 공통 경로를 통한다. 각 pass 및 반복 자원 읽기도 실제 호출마다 청구한다. |
| 같은 파일157–181,817–838 | busy/phase/check/failure 경계를 유지하고 callback 실패·삼킨 재진입 실패가 바깥 호출을 무효화하도록 연결한다. |
| `two-pass-pixel-bridge.ts:2207,2837` | 최종 stats용 actualImageReads 집계와 `reads-imageReadPool+actualImageReads` 보정을 제거한다. 공유 reads가 이미 실제 합계이므로 그대로 보고한다. 필요한 수명 검사를 제거하지 않도록 기존 getImageSourceStats 호출이 별도 guard 역할을 했다면 guard는 명시적으로 유지한다. |

행은 e057f1b 이후 현재 공개 코드 기준이다. image authority standalone 기본값은512MiB이며 bridge가128MiB를 전달한다. standalone 기본값을 이번 작업에서 바꾸거나 모든 authority가 원래128MiB였다고 설명하지 않는다.

## 선택 API와 호출 순서

선택적 `accounting?: { consumeReadBytes(bytes: number): void }`를 생성 입력에 추가한다. 생성 시 optional property 및 method를 own data descriptor로 한 번씩 읽고 객체/함수 형태를 검증한다. accessor는 실행하지 않고 거부한다. callback 참조와 receiver를 private Authority에 보관하고 이후 입력 객체를 다시 조회하지 않는다. 호출은 `Reflect.apply`로 하며 함수의 mutable `.call` 속성을 읽지 않는다. callback 없는 standalone 동작은 기존 local 장부 그대로다.

bridge가 생성한 함수는 `check()` 뒤 기존 `charge(bytes)`를 호출한다. 기존512MiB 장부 외 다른 pool을 만들지 않는다. callback은 입력 byte가 안전한 비음수 정수인지 확인하며 실패 시 원자적이어야 한다. 직접 reserve된 read 비용의 환불 callback은 제공하지 않는다.

readCharge의 단계는 다음과 같다.

1. authority live/busy 호출 경계와 amount의 안전한 비음수 정수를 확인한다. local remaining128MiB를 먼저 검사한다. local 부족이면 공유 callback을 호출하지 않고 native read도 하지 않는다.
2. callback이 있으면 정확 amount를 공유 장부에 사전 청구한다. callback throw이면 local은 증가시키지 않고 authority 실패를 latch한다. 이미 성공한 이전 읽기 비용은 어느 장부에서도 돌려주지 않는다.
3. callback 성공 반환 후 local readBytes에 amount를 더하고 authority 상태를 다시 검사한다. callback 중 abort/dispose 또는 삼킨 재진입 실패가 있으면 뒤 native read를 금지한다. 이 경우 성공한 공유·local 사전 청구는 유지한다. 이 통계는 성공한 getImageData 횟수만이 아니라 실제 시도 전에 수락한 읽기 비용이다.
4. 이후 기존 peak reserve와 native read를 실행한다. peak/native 실패여도 이미 수락한 read 비용은 환급하지 않는다. 실패로 버퍼와 ticket은 폐기하되 비용 카운터는 pass 시작·종료에서 reset하지 않는다.

callback에서 같은 authority의 public 메서드를 재호출하면 기존 busy guard가 실패를 latch하고, callback이 예외를 삼켜도 단계3이 감지해야 한다. 원래 source/viewport/resource 변경 검사는 유지한다. callback의 직접 LIMIT는 적어도 정확한 `PDF_RASTER_LIMIT` 코드로 전파하고, callback 원래 Error identity 보존을 계약으로 선택하면 failure 경로에 해당 오류만 보관하여 바깥 scrub 이전에도 identity를 보존한다. 임의 NON_PDF 오류를 LIMIT으로 바꾸지 않는다.

## 소유권과 위험

bridge는 자신의 authority와 자신의 closure만 사용한다. 외부 caller callback이 bridge의 장부를 대신하거나 ticket 권한을 발급하는 경로는 없다. standalone 호출자가 거짓 callback을 제공하는 경우까지 외부 자원 장부의 진실성을 검증한다고 주장하지 않는다. 원자적 accounting callback은 기존 trusted synchronous 계약이다.

선예약 제거는 원래 이미지에 비워 두었던 용량을 다른 read가 먼저 쓸 수 있게 한다. 따라서 나중 image read가 공유 LIMIT로 실패하는 것은 허용된 fail-closed 결과다. 성공 범위가 모든 입력에서 단조 증가한다고 보장하지 않는다. support의 `READ_LIMIT-reads` 및 cutoff 선택도 달라지므로 실제 read 순서와 native 회귀가 필요하다. 이미지 없는 입력에서 imagesEnabled만 켠 경우 실제 이미지 read가0이면 공유 청구도0이다. peak pool이나 이미지를 검증하는 비용까지 무료가 되는 것은 아니다.

## 필수 선회귀

1. **공유 연결 RED:** 공개 image fixture의 원래 getImageData 직전에 callback의 정확 bytes가 선청구됐음을 확인한다. original/scaled/actual 및 양 pass 모두 포함한다. 알려진 fixture의 literal read 총량과 native frame 동등성을 함께 검사한다. callback을 무시하는 구현은 실패해야 한다.
2. **통합 cap:** 같은 원512MiB 장부에서 이미지/비이미지 읽기를 섞어 정확 잔여 성공, 잔여1 byte 부족 거부를 검사한다. fault는 기존 장부의 명시적 negative 소비로 구분한다. 부족 시 해당 native getImageData 호출0회, 이후 ticket/query 폐기 및 cleanup을 확인한다.
3. **local cap:** global 여유가 충분해도 bridge image authority128MiB+1 거부. local admission 실패 시 공유 callback0회. standalone callback 없는 기존 한도·read/peak 거부도 유지한다.
4. **실제 사용만:** imagesEnabled지만 image 없는 공개 정상 페이지는 image callback0회, stats에128MiB 선공제/후보정 없음. image가 있으면 shared stats의 증가량이 image local stats 및 비이미지 원래 reads와 일치한다. 마지막에 image 값을 재합산하지 않는다.
5. **고정 callback/수명:** 생성 후 accounting 객체 method 교체 및 원래 함수 own call/getter poison에도 고정 원본 함수만 호출한다. accessor method는 생성 시 거부하고 getter0회. callback throw, 동일authority 재진입 예외 삼키기, abort/dispose 모두 native read 전 거부한다. global 성공청구 후 취소는 환불/reset하지 않는다.
6. **검증 보존:** bitmap/resource bytes·interpolate·scaled actual mismatch, 다른 authority ticket, clone/재사용, 양pass resource 변경, 기존 source binding 음성을 유지한다. 모든 성공/실패에서 scratch 해제와 ticket revoke를 확인한다. 원래 read512MiB/peak 한도를 올리지 않는다.

이 설계는 미사용 이미지 읽기 예약을 실제 사전 청구로 바꾸는 자원 정책 개정이다. 대표 입력의 read LIMIT가 없어질 가능성은 있지만 실제 이미지 사용량과 이후 단계까지 검증하기 전에는 해결로 보고하지 않는다.
