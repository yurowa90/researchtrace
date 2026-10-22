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

## 실행 결과

- `eecf5cb`에서 정상 native/receipt/부채 control을 통과한 뒤 selector 미호출 등5묶음의 genuine RED를 확인했다.
- `dcbed27`은 own callback 고정·finish 유효 한도·공통 charge와alpha 계획·bridge 연결만 변경했다. 타입·대상 lint·format·최초 Astra 정적 검토 PASS다.
- `33d4c19` 기준 standalone7/7 PASS다. 원 local cap 확대 금지와 F/control 이후 alpha 선거부를 포함한다. Omission 단독 후기 부족은 아직 별도 테스트하지 않았다.
- 원 public mode2 whole-reader 연결1/1 PASS다. 생성 후 다른 실제 소비가 진행된 뒤 finish ledger가115,753,888에서123,386,424bytes로 바뀐 시점의 실제 잔여−P를 선택했다. 선택 자체 장부 변화0·두 원 native 프레임 RGBA 동등성·추출 결과·정리를 확인했다. 이전 source의 넓은 native336/336 PASS와 수정 후 넓은 native343/343 PASS·skip0을 구분한다.
- 실제 대표1건 정상 경로는 여전히PDF_TEXT다. 별도 숫자 진단은 terminal 전체 읽기 전 alpha 하위 read 한도2,370,780bytes를 모두 사용한 뒤 추가36bytes 요청이 거부됨을 확인했다. 기존 alpha 완료 소비2,487,224bytes보다 작은 한도이며 안전한 조기 거부이지 정상 추출 해결이 아니다. digest1 일치·외부요청/쓰기/pageerror0, 필드 대조 미완료다.

## 채택하지 않은 작은 cutoff 실험

공개 원native oracle 비교5개는 통과했지만 제품 변경은 하지 않았다. private count2 직접 leaf 후보는 ordered/shuffled162의 read529,248→528,640bytes(-608)에 그쳤고, 같은 위치2개는164,144→327,680bytes, 먼 위치2개는164,448→327,680bytes로 악화됐다. guard·원 청구·독립 렌더는 유지됐으나 현재116,444bytes 부족을 해결한다는 근거가 없어 채택하지 않는다. 이는 feature RED나 실제 witness8M 입장 성공이 아닌 별도 공개 비용 실험이다.

현재 상류 full-support의 읽기 계획과 후속 최소 소비를 조사 중이다. 공식 Opus 최종 검토와 최종 HEAD CI 및25건 원문 대조 전 병합하지 않으며 배포·운영 자료 변경하지 않는다.
