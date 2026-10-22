# P8 witness 종료 시점의 읽기 잔여량 갱신

기준 ef8992c. 기존 생성 시점2P/P 제외만으로 실제 대표 PDF terminal 읽기를 끝내지 못했다. 별도 숫자 진단의 부족량은116,444bytes이며 정상 추출·필드 대조는 미완료다.

## 독립 설계 후보

`accounting.selectReadAllowance?(): number`는 finish 이후 추가로 소비할 수 있는 bytes를 반환한다. 누적 cap이나 새 credit이 아니다. constructor에서 optional own data function과 receiver를 고정하며 accessor·상속·비함수는 baseline 읽기 전에 거부한다. 이후 method 교체는 고정한 함수를 바꾸지 않는다.

finish는 busy latch와 원 guard 이후, 최초 final-frame 추가 읽기 전에 한 번 선택한다. 반환값은 안전한 비음수 정수여야 한다. 유효 추가량은 원 local 잔여와 반환값 중 작은 값이며 이미 소비한 reads·shared 부채를 reset·환급하지 않는다. 이후 F/control·alpha·omission의 모든 계획과 선청구는 이 축소량을 함께 사용한다.

callback 이후 원 source/lifetime/reentry 검사를 다시 수행한다. throw·dispose·재진입·부적합 값은 추가 native 읽기와 부분 receipt 없이 정리한다. callback 미지정 standalone 동작은 유지한다.

bridge는 종료 직전 실제 공유 잔여량에서 terminal 프레임P를 제외한 값을 반환한다. 원 global charge와 native 읽기·512MiB 상한을 유지한다. 선택 이후 다른 소비가 개입하면 원 charge가 거부할 수 있으므로 전체 성공을 보증하지 않는다.

## 선검증

- 공개 정상 fixture와 실제 원 ledger 전제를 확인한 뒤 생성 이후 별도 소비와 allowance0 거부를 재현한다. setup 실패를 RED로 세지 않는다.
- 축소 양성·alpha 실제 전달·callback 미지정 control 및 native/receipt 동등성을 검사한다.
- shape·반환값·고정 함수/receiver·throw/dispose/reentry·부채/cleanup을 검사한다.
- 총괄 RED·선테스트 커밋 후에만 제품을 구현한다. 이후 독립 검토·native 통합·승인된 실제 정상 경로를 재검증한다.

현재는 설계·선테스트 단계다. 공식 Opus 최종 검토와 최종 HEAD CI 및25건 원문 대조 전 병합하지 않으며 배포·운영 자료 변경하지 않는다.
