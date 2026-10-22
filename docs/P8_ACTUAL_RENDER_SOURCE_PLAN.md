# P8 실제 렌더 연산과 이미지 자원 결합

상태: Astra 독립 선계약과 공개 회귀의 RED 확인 단계. 구현·최종 검토 완료가 아니다.

## 확인한 문제

고정 PDF.js에서 `getOperatorList()`의 OPLIST intent와 `page.render()`의 DISPLAY intent는 서로 다른 목록·이미지 자원을 가질 수 있다. 공개 direct JPEG 회귀에서 실제 draw source는 DISPLAY 자원과 동일하지만, OPLIST 자원과는 달라 기존 동일성 검사가 거부했다. 같은 픽셀이라는 이유로 객체 동일성 검사를 제거하지 않는다.

## 검증 계약

- 반환된 native task의 `_internalRenderTask`, `operatorList`, fn/args 배열과 페이지의 `objs/commonObjs` identity를 결합한다. 고정 버전 전용 접근이며 일반 PDF.js API로 보장하지 않는다.
- wrapped `operationsFilter`가 실제 현재 연산을 확인한 뒤 기존 observer를 호출한다. streaming의 아직 도착하지 않은 꼬리를 미리 요구하지 않는다.
- 새 연산 index는 순차 소비한다. dependency 재진입만 허용하며 observer에는 한 번만 전달한다. paint 반복·건너뛰기는 거부한다.
- canonical 이미지 ID와 실제 dependency 슬롯의 대응은 잠정 정보다. 실제 paint의 ID·치수·인수를 확인한 현재 이미지에만 resolver 권한을 부여한다. 대응은 일대일이며 바이트·native source 검사는 별도로 유지한다.
- 숫자 path는 실행 전에 비교한다. 실행 후 고정 renderer의 path cache 치환만 허용하며 다른 인수 변경을 허용하지 않는다.
- 성공하려면 `lastChunk === true`, 전체 목록 길이 일치와 전체 연산 소비를 확인한다. native promise 완료만으로 승인하지 않는다.
- 실패·abort 뒤 proof와 resolver를 폐기한다. native cancel은 원래 receiver로 한 번 전달하고 settlement까지 기다린다. 관측한 일시적 변경을 원복해도 실패는 해제되지 않는다.

## 검사와 남은 경계

공개 가상 Node 계약은 DISPLAY 자원 동일성, streaming, dependency 재진입, path 변경, 일대일 대응, 전체 소비, identity 변경과 취소를 다룬다. 공개 Chromium direct/scaled JPEG·변조 거부 회귀를 함께 검증해야 한다. 가상 검사 성공은 실제25건 정상 reader의 성적·출결·세특 대조 완료를 뜻하지 않는다. 공식 Opus와 최종 HEAD CI 전에는 병합하지 않으며 배포하지 않는다.
