# P8 직사각형 clip 관측 · 독립 선 계약

Astra 독립 설계와 pinned PDF.js ABI 조사를 바탕으로 한다. 기존 stroke 제품 `258e5a8`을 보존하고 실제 clip을 별도 opt-in으로 지원한다. Astra 선 테스트 → 총괄 RED·테스트 커밋 → Sol 구현을 따른다. 공식 Opus·최종 HEAD CI 전 병합하지 않으며 배포·운영 자료 변경도 하지 않는다.

## 목표와 신뢰 경계

`getOperatorList()`와 실제 `render()`는 intent/cacheKey가 달라 원본 배열의 cached Path2D 객체가 실제 clip 인자와 같다고 가정할 수 없다. opaque Path2D의 instance·metadata·bbox만으로 모양을 승인하지 않는다. 실제 생성/변경 명령을 관측해 동결 숫자 경로와 대조한다.

이 계약은 고정 PDF.js와 통제된 native realm을 신뢰한다. 계측 전 저장된 원본 mutator의 직접 호출이나 같은 realm의 임의 적대적 스크립트까지 증명하지 않는다. 실제 학생 자료는 총괄의 승인된 비공개 로컬 대조에만 사용한다.

## API와 source 계획

observer input에 `supportedClips?: "rectangular-end-path"`를 추가한다. 누락하면 기존 clip 거부를 유지한다. collector 5/6인자 API와 glyph DTO는 바꾸지 않는다. caller의 bbox/Path2D/verified 증거를 받지 않는다.

observer 내부가 불변 source snapshot에서 clip 계획을 만든다. clip/eoClip 바로 다음 constructPath(endPath)만 지원한다. source mode·paint 결합·빈 경로·중간 연산·곡선·복수 subpath를 clip으로 승인하지 않는다. 숫자 경로는 moveTo, lineTo×3, closePath 하나이며 네 꼭짓점·축 정렬·양의 면적·원래 minMax와 재계산 bounds가 정확히 일치해야 한다. 기존 epsilon 직사각형 판별을 증거로 재사용하지 않는다.

계획은 선언/소비 index, rule, 정확한 명령열, source CTM과 source clip-chain을 갖는다. source q/Q는 CTM/chain을 복구한다. clip-chain은 immutable parent node 등 구조를 공유해 glyph마다 전체 배열을 복사하지 않는다. source CTM은 viewport와 결합해 실제 clip 시점 CTM과 정확히 대조한다. 새 epsilon/fround 규칙은 넣지 않는다.

## 실제 Path2D와 clip 연결

렌더 구간에 ownerDocument.defaultView의 Path2D constructor와 모든 prototype 경로 변경 메서드를 원본 위임 계측한다. zero-arg 생성과 실제 성공한 moveTo/lineTo×3/closePath 명령을 WeakMap에 기록한다. 생성·변경·소비는 같은 소비 operator에 속해야 한다. SVG/copy 생성, addPath·다른 메서드, cached/추적 밖 객체, 추가 변경, 위조 metadata는 거부한다.

clip 선언 때 native 호출을 기대하지 않는다. 지정한 endPath 소비 index에서 실제 ctx.clip이 정확히 한 번 실행돼야 한다. nonzero는 clip(path) 한 인자, evenodd는 clip(path,"evenodd") 두 인자다. 올바른 this·Path2D 신원·명령열·rule·실제 CTM을 대조한다.

실제 clip CTM은 유한·비특이·축 정렬이어야 한다. clip 시점의 음수 a/d를 허용하며 glyph의 양수 CTM 제한을 재사용하지 않는다. 실제 CTM으로 네 꼭짓점을 변환한 뒤 현재 실제 clip과 교차해 다음 실제 clip을 계산한다. 빈 교집합은 초기 범위에서 거부한다. 아직 증명하지 않은 수치 차이는 거부한다.

## 상태와 전체 ink

native ctx.save/restore 전체를 계측해 실제 clip-chain stack을 유지한다. source q/Q와 호출 횟수를 일대일 대응하지 않는다. renderer 내부 저장/복원은 허용하되, glyph paint 시점의 실제 chain node가 source 계획과 일치해야 한다. stack 변경은 원본 호출 성공 뒤에 반영한다.

fill/stroke 각각의 실제 ink bbox 전체가 현재 실제 clip과 viewport 안에 있어야 한다. 경계를 아주 조금이라도 넘으면 거부한다. bbox를 교집합으로 축소하거나 표 셀을 clip으로 대신하지 않는다. 기존 font·spacing·source/actual·stroke 기하 검사는 유지한다.

## 위임·상한·정리

constructor/mutator/clip/save/restore는 원래 this·인수·반환값·예외를 보존한다. 실패 latch가 native 호출을 생략하거나 중복시키지 않는다. 다른 receiver/추가 인수도 실패를 기록한 뒤 원래 호출을 그대로 위임한다.

realm 단위 단일 lease와 객체·명령·clip·source/native stack 상한을 둔다. 구체 상한은 source200,000연산·source stack64·clip10,000개·추적 Path2D10,000개·객체별 정상 명령5개·native save stack128이다. 초과 뒤에도 이미 진입한 native 호출은 그대로 위임하되 결과를 거부한다. source 계획·native trace는 source 크기에 비례해야 하며 clips×glyphs 복사/검색을 만들지 않는다. 종료 시 descriptor 무결성을 검사하고 렌더 settle 후 global/prototype/context를 모두 복구한다. 부분 설치·취소·예외·복구 실패에서도 정리를 시도하고 성공 결과를 반환하지 않는다. canvas 해제는 관측 복구 뒤에 한다. clip 미선택 시 global Path2D를 변경하지 않는다.

## 필수 검증과 남은 범위

독립 합성 선 테스트로 정상 직사각형/negative axis/내부 save·restore/경계 포함을 검증한다. 같은 bbox의 다른 모양, 생성·명령·소비 순서/횟수, cached/SVG/copy/addPath, 부분 clip, mode2 stroke만 넘침, source/native chain 불일치, CTM·rule·this·인수 오류, native 예외·취소·복구·상한·동시 lease를 거부한다.

총괄은 공개 합성 clip PDF에서 별도 baseline 문서와 관측 문서의 실제 호출·인수·픽셀 보존 및 Path2D/ctx descriptor 복구를 브라우저로 확인한다. 소스 배열의 Path2D cache를 실제 렌더의 모양 증거로 사용하지 않는다. 모듈 성공은 학교 UI 연결·가림 판정·실제25건 정상 추출·공식 Opus·CI 완료가 아니다.
