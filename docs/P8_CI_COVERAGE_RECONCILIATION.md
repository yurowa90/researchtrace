# P8 브라우저 실패와 검증 이전 조건

`e47e505`의 CI39188942731은 브라우저341개 중251PASS/90FAIL로 종료했다. 앞선1ee3080과 실패 이름 집합은 같지만, 개수·이름 일치만으로 회귀 부재를 판정하지 않는다. 이 문서는 읽기 전용 대응 조사이며 테스트 삭제·skip·약화나 검토 통과를 승인하지 않는다.

| 실패 그룹 | 현재 관련 검증 | 아직 필요한 대응 |
| --- | --- | --- |
| 없는 pixel-observer 진입점의 PDF6개·canvas58개 | 실제 glyph observer, page support, two-pass bridge와 sparse provenance | 같은 native 장면·순서·변조·clip·수명 조건을 새 진입점으로 실행해야 한다. 몇 개의 정상 PDF로 전체를 대체하지 않는다. |
| graphics observer22개와 suite 실패1개 | geometry source authority, rect clip, native geometry owner의 endpoint·중복·CTM·style 거부 | 실제 각 입력/assertion을 이전하고 white fill·테두리·marker 정책을 reader에 연결한다. |
| glyph raster model1개·ink region raster1개 | 전체 유한 페이지 support·독립 native reference | 기존 선80개·문자180개 matrix 및 bbox/capsule 밖 AA 픽셀 반례를 보존한다. 실측 support의 일치·질의·clip·temporal 누락 방지를 확인한다. |
| observed pixel read1개 | private reader registry의 page identity·clone·destroy 검사 | 실제 `ink.pixels`와 공간 질의, parser 빈 본문·합계 빈칸·보호 셀 세 경로 연결이 필요하다. 단순 구 API 문제가 아니다. |

## 대체했다고 주장할 수 없는 경계

- 숫자 provenance의 same-color·erase 검사 성공은 native raster 장면 전체의 연결 검증이 아니다.
- grouped text를 관측하되 미검증으로 두는 구 제안과 현재 source owner의 거부는 같은 계약이 아니다. 의도와 native 보존을 명시한다.
- 구 deadline/checkpoint/ROI 한도와 현재 read/peak/membership/visits 한도는 같은 숫자가 아니다. 각 자원 제한의 목적을 실제 새 경계에서 검증한다.
- 유한 D 밖은 unknown이다. 구 canvasLoss의 미관측 바깥 손실량을 만들어 통과시키지 않으며 boundary contact와 downstream 거부 정책을 유지한다.
- 경계 source stroke 분리와 marker/white-noop 정책이 연결되기 전에는 현재 픽셀 계산만으로 완료라고 기록하지 않는다.

최종 조건은 정상25건의 성적·출결·세특 및 sourceRef 대조, 공식 Opus 최종 검토와 최종 HEAD의 CI 성공이다. 병합·배포는 보류한다.
