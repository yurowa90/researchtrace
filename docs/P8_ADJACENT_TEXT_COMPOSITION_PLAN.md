# P8 인접 글자 합성의 제한 검증 계획

## 현재 통합 경계 (2026-10-19)

고정 필드 숫자 계획기는 총괄19/19와 사용자가 추가 승인한 Astra 최종 정적 재검토를 마쳤다. 미선언 키 전체 열거·확장 값 복사는 제거했고 실제 계산에 필요한 필드만 예산 청구 후 소유 복사한다. 이는 source/native 인증이 아니다. source slot·native font guard는 별도 검증된 관측 경로로 연결해야 한다.

통합 선 테스트45af1e8은 실제 공개 PDF의 원문/native·두 pass·전체 RGBA 사전조건을 모두 통과한 뒤 composedText API 부재에서3RED였다. 관측기는 PDF 글꼴 로딩 전에 생성해야 한다. sourceSlot이 enumerable이 아니므로 JSON/spread 비교로 두 pass 일치를 주장하지 않는다.

bridge 구현의 다음 조건을 함께 유지한다.

1. 첫 pass glyph의 소유 sourceSlot을 실제 paint key로 연결하고, 둘째 pass와 모든 slot·state·TJ 필드를 명시 비교한다. 두 pass 사이 바뀐 source metadata는 거부한다.
2. 계획기는 모든 실제 paint 참여 이력과 모든 이웃의 support 합집합을 검사한다. 인접 양의 fill slot의 정확한 공유 경계, 자기 slot 접촉, 독립 support를 요구하며 clip·opaque shared pixel·clear·제3 paint를 허용하지 않는다.
3. 두 번째 실제 렌더의 A 직전/직후 및 B 직전/직후에서 bound font guard를 확인하며 native contribution probe를 수행한다. native 호출을 생략·중복·변경하지 않는다.
4. 동시에 살아 있는 A–B/B–C probe의 peak·읽기·방문 비용을 기존 bridge의 페이지 작업 예산에 함께 사전 청구하고, 발급 후 보관하는 합성 결과는 문서 공유 retained 예산에 청구한다. 고정 helper 한도를 probe마다 독립 제공해 총합 예산을 우회하지 않는다. 문서 region budget은 retained/query/region visits 공유 계약이며 페이지별 native read 카운터와 구분한다. 문서 전체 native read 누적 검증을 했다고 주장하지 않는다.
5. 두 pass·전체 이력·final RGBA·source/font·cleanup이 모두 확인된 뒤에만 비공개 결과 질의를 제공한다. 최종 가림 이력은 지우지 않는다. 등록 결과와 버퍼는 페이지/문서/abort/공유 예산 폐기 때 함께 무효화한다.
6. reader는 합성으로 설명된 공유 픽셀에 한해서만 기존 disturbed 판단을 보완한다. 잘못된 cell owner·clip·opaque·빈칸·boundary 거부는 유지한다. 실제 source guard·기여 소실·제3 paint·dispose·combined budget 거부 회귀 후에만 정상 parser를 재검사한다.

현재 bridge/reader 통합과25건 정상 필드 대조·최종 공식 Opus·최종 HEAD CI는 미완료다. 병합·배포하지 않는다. 아래 과거 조사에서 미구현으로 적힌 부분은 당시 상태이며 이 최신 경계가 후속 구현의 기준이다.


2026-10-19. 설계 후보이며 승인된 면제나 구현 완료가 아니다. 기존 clip·가림·셀 귀속 차단을 유지한다.

## 실제 공개 자료에서 확인한 원인

공개 기준 PDF의 인접 glyph 두 개는 동일 source operator의 순번0·1이다. 실제 native clipped support의 교집합은1픽셀이며, 앞 glyph 뒤 회색245가 다음 glyph 뒤195로 바뀐다. 양쪽 opaque overwrite는 false다. 따라서 기존 sparse provenance가 disturbance를 기록하는 것은 관측 오류가 아니다.

별도 source 관측에서 첫 glyph의 device x구간은459.75~464.2499997, 다음 구간은464.2499997~468.7499994다. 공유 픽셀(464,94)의 square는 정확한 공통 경계와 접한다. 이 사실만으로 예외를 허용하지 않는다.

변환된 browser font의 hmtx를 읽어도 독립 원본 font metric이라고 볼 수 없다. 현재 font binding은 실제 FontFace·cmap·native 호출의 결합이지 문자의 시각적 의미나 독립 자연 advance 인증이 아니다.

## 검토할 제한 계약

독립 자연 font 배치를 보증한다고 주장하지 않고, 원문이 선언한 glyph slot과 실제 native 합성 사이의 제한 관계를 별도로 인증하는 대안을 검토한다.

1. expected source origin·advance·TJ 이동·font/state와 실제 native 호출을 각각 보유한다. TJ 이동을 slot 폭에 흡수하지 않는다. 같은 고정 device 좌표계의 양의 수평 slot이 순서대로 놓이고, 해당 두 slot의 경계가 정확히 같아야 한다.
2. 각 glyph의 전체 support가 자신의 slot과 접하는 pixel square에만 있어야 한다. 기대 layout cell과 실제 glyph cell도 같아야 한다. 실제 bbox에서 기대 owner를 역산하지 않는다.
3. 공유 픽셀의 전체 참여 이력은 정확히 두 인접 glyph여야 한다. 같은 픽셀에 세 glyph/다른 run/geometry/image가 참여하면 거부한다. 초기 지원에서 비공백 glyph의 모든 support가 공유 픽셀뿐인 경우도 거부한다.
4. 예외 후보는 공유 경계와 접하는 그 픽셀뿐이다. opaque overwrite·clear·clip·경계 밖 변화는 거부한다. 같은 operator·셀·작은 변화량·임의 alpha 임계값으로 면제하지 않는다.
5. 이전 glyph의 실제 기여 보존을 추가 입증해야 한다. 후보는 source-bound native capture를 재생해 앞 glyph 직전 배경 위에 뒤 glyph만 그린 counterfactual과 실제 두 glyph 합성의 RGBA를 비교하는 방법이다. 둘 다 opaque=false라는 사실만으로 보존을 단정하지 않는다. 배경·좌표 위상·clip·FontFace·source state와 자원 수명을 고정하고 추가 할당·읽기·연산을 기존 예산에 사전 청구해야 한다.
6. 기존 disturbedAt 이력은 지우지 않는다. 새 증거는 정확한 source pair와 pixel 집합에만 결합하며, 이후 제3 paint가 바꾸면 무효화한다. fill+stroke·다른 배치·판독성·Unicode 모양 보증으로 확장하지 않는다.

## 구현 전 공개 선 회귀

정상 인접 글자와 같은 조건에서 역방향 TJ·zero advance 중복·한 픽셀에 세 양의 slot·공유 support뿐인 작은 glyph·완전 덮기/반올림 손실·다른 run의 동색 paint·white cover·clip·잘못된 cell·폐기된 source의 거부를 구분한다. 슬롯 검사와 contribution 검사는 별개로 RED를 확인한다. 단순 reference에 악성 원문 배치를 그대로 복사해 정당화하지 않는다.

현재 이 계약은 미구현이다. 공개 정상 base/wide와 noop-gap 회귀,25건 정상 성적·출결·세특/sourceRef/귀속 대조는 여전히 미완료다. 공식 Opus 최종 검토·최종 HEAD CI 전 병합하지 않고 배포하지 않는다.

## 2026-10-19 코드 연결 조사와 선 테스트 범위

source slot의 원천은 pdf-text-layout.ts의 순수 glyph advance/start/end 및 expected baseline 계산이다. 현재 expected event에는 end·순수 advance·별도 TJ 이동이 보존되지 않는다. observer의 baseline 허용 비교를 exact slot 경계 증거로 취급하지 않는다. slot sideband를 추가한다면 기존 source key 대조 이후에만 native paintId/capture와 결합하고 비용을 청구해야 한다.

독립 선 테스트는 먼저 source-bound native 기여 관측 helper만 다룬다. A 직전 실제 배경, A 직후 CA, B 직후 CAB를 같은 context에서 읽고, 같은 배경에 B만 재생한 CB를 비교한다. 요청한 각 픽셀에서 CAB가 CB와도 CA와도 달라야 두 글자의 기여가 남았다고 제한적으로 판단한다. 하나라도 같으면 전체 요청 집합을 거부한다. caller가 RGBA·verified를 제출하는 구조는 사용하지 않는다.

이 helper 결과는 최종 등록 proof가 아니다. expected slot/cell 일치, 정확히 두 paint만 참여한 전체 이력, 최종 제3 paint 무효화는 bridge/reader의 별도 계약이다. context·capture 수명, 불변 state, 정수 pixel phase, 조기 예산 청구와 재생 자원 정리를 독립 거부 시험에 포함한다. 현재 제품에는 helper도 인접 글자 면제도 구현하지 않았다.

기여 helper의 읽기는 요청 픽셀을 포함한 정수 ROI로 한정하되 native scratch는 전체 D 크기·원래 좌표 위상을 유지한다. 국소 source-over/solid text와 filter·shadow 없음만 지원한다. 전체 D scratch 할당은 peak에, 실제 ROI 읽기와 비교는 읽기·방문 예산에 포함한다. 처음에는 C0 ROI가 완전 불투명한 sRGB/unorm8 배경만 지원하고, identity/no-clip 상태에서 원위치 복원한 직후 RGBA를 다시 읽어 왕복 일치를 확인한다. 배경 왕복 손실을 앞 글자 기여로 오인하지 않는다. 이 helper와 별도로 source slot·셀 소유권·제3 paint 전체 이력의 통합 검증이 여전히 필요하다.

source slot 보존 구현224bdda는 총괄 관련63개 검사를 통과했다. 슬롯·배열·state는 소유 복사 후 깊게 동결하며 기존 callback의 enumerable 형태를 유지한다. 아직 observer에 명시 복사하거나 reader 허용에 쓰지 않는다. trailing TJ는 다음 glyph가 같은 operator에 없으면 tjBefore로 남지 않고 이후 origin에 반영되므로 operator 사이 이동의 완전한 이력으로 취급하지 않는다.
