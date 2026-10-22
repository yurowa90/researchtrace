# P8 occupied row mask 선검증 계약

기준은 분리 실험 브랜치의2c491ea다.8px 후보의 관련128개 회귀는 통과했지만 승인된 대표 PDF의 정상 추출은 실패했다. 이 문서는 다음 후보의 설계 계약이며 구현·실자료 성공·정책 채택·병합 승인이 아니다.

## 보존 범위

변경 후보는 `page-support.ts`의 bounded-replay parent mask 표현뿐이다. default adaptive16px, full-D native parent/leaf raster, 원 native CTM/clip, 실제 alpha 관측, support/clipped/opaque/clear 네 채널과 원본 source·수명·receipt 검증은 유지한다. read·peak·visit 한도를 늘리거나 LIMIT 뒤 다른 전략으로 무청구 재시도하지 않는다.

## 구간 표현과 비용

1. 원 parent의 실제 `alpha > 0` 픽셀만 사용한다. caller bbox나 최종 페이지 색은 관측 근거가 아니다.
2. 입력 타일마다 열린 구간을 초기화한다. 같은 행의 연속 x만 하나의 raw run으로 묶는다. 타일별 scan을 전역 row 순서로 가정하지 않는다.
3. raw run을 `(y,x0,x1)`로 정렬하고 같은 행의 겹침·인접만 병합한다. canonical 결과는 정렬·비중복 `height:1` Tile이며 빈 간격이나 행을 넘겨 연결하지 않는다. 세로 병합은 이번 후보 범위 밖이다.
4. raw 객체와 배열 항목은 방문·64B 예약 성공 뒤 생성한다. 정렬 비교, 복사, 병합 순회와 canonical 결과도 먼저 청구한다. raw·canonical·조상 mask·현재 bitmap/readback의 동시 생존량을 예약한다. VM 내부 메모리를 정확히 계측했다고 주장하지 않는다.
5. raw 참조를 버린 뒤 해당 예약을 반환한다. canonical mask는 두 자식이 완료되거나 실패 정리가 끝날 때까지 보유한다. 생성 중 실패에도 canvas·예약·부분 결과를 정리한다.
6. selection quota는 canonical 영역의 실제 면적으로 계산한다. 픽셀 읽기 절감과 별개로 구간 작업 비용은 생략하지 않는다. checkerboard fragmentation은 기존 한도에서 추가 할당 전에 거부한다.

## 구현 전·후 확인

- 공개 독립 native/reference 네 채널과 정확히 일치한다.129 paints 등으로 실제 parent 경유를 강제하고 height1 read 및 read-overfetch 감소를 관측한다.
- 전역 row 순서와 다른 타일 순서, 같은 행의 분리·인접 구간, 빈 행, AA, 불완전 가장자리, clip 시점 차이, clear 및 비어 있지 않은 nonadditive support를 확인한다.
- read 선청구·peak/visit 경계·fragmentation·늦은 callback 실패·dispose/reentry와 부분 결과 미발급·정리를 확인한다. default adaptive16px를 별도로 보존한다.
- 독립 선테스트의 실제 RED를 먼저 확인·커밋한다. 구현 뒤 총괄이 native 브라우저 회귀와 승인된 비공개 정상 경로를 확인한다. 학생 원문은 담당자에게 전달하지 않는다.

모든 입력에서 비용이 줄거나 기존 성공이 보존된다는 주장은 하지 않는다. 실제25건 정상 추출·원문 필드 대조, 공식 Opus 최종 검토와 정확한 최종HEAD CI가 남아 있으며 배포·운영 자료 변경은 하지 않는다.

## 첫 구현과 검증 결과

- Astra 공개 선테스트7개를 총괄 native Chromium에서4 PASS/3 RED로 확인하고a8f9610에 선커밋했다. Sol 구현 뒤 신규·인접22/22 PASS를 확인했다.
- 독립 최초 구현 검토에서 빈 canonical 배열의 `next[-1]` 접근이 상속 getter를 읽는 P2를 발견했다. 별도 가상 반례의 getter4회 RED를579c05d로 먼저 기록하고 길이 검사로 차단했다. 독립 수정 재검토1회에서 해당 P2 해결과 신규 P1/P2 없음으로 범위 한정 PASS였다.
- 총괄은e8896fe 제품에서 page-support/native-transform 대상136/136 native 검사 PASS·skip0을 확인했다. 기존 fine-mask 검사의8px 표현 고정은 독립 검토 후height1/page bounds/실제 가장자리 양행 검사로 교체했고 나머지 native oracle·정리 조건은 유지했다.
- 길이 검사 보완 전 행별 구간 후보의 승인된 대표1건 정상 경로는 accepted0/refused1(PDF_RASTER_LIMIT)이었다. 원본hash일치·코드불변·외부요청0·쓰기0·pageError0이다. 이 실패는 여전히 미해결이며136개 가상 회귀 통과로 대신하지 않는다. 보완 후 내용 없는 비용 진단은 별도 실행 중이며 아직 결과를 기록하지 않는다.

공식 Opus 최종검토와 최종CI·25건 원문 대조는 미완료다. 분리 후보는 부모/main에 병합하거나 배포하지 않았다.

## 보완 후 비용 진단 종료

보완 후 내용 없는 진단도 accepted0/refused1(PDF_RASTER_LIMIT)로 끝났다. native 방문15,999,603 /16M에서 다음479 청구가 거부됐다. 당시 support 호출의 paint 수1,842, 두 번째 pass, 내부 읽기453,702,540 /532,862,992bytes, 선택 비용210,946,660 /213,145,196bytes였다. 누적 parent52,331 /leaf9,929는 여러 호출 합으로 페이지별 처리량이나 완료율로 해석하지 않는다. 원본hash일치·검사중코드불변·외부요청0·쓰기0·pageError0을 확인했다.

원래 정상 경로와 별개인 이 진단은 내부 비용을 좁히는 근거이며 정상 추출 성공을 증명하지 않는다. 다음 독립 분석은 고정40% cutoff 선택 예산과 반복 native 재현 사이의 비용 교환이다. 추가 한도 상향·guard 제거·정책 채택은 결정하지 않았다.

## 마지막 full-support pass의 frontier 선검증

행별 구간 뒤에도 남은 native 반복을 줄이기 위한 다음 후보는 첫 pass·default adaptive·clippedOnly를 변경하지 않는다. full-support의 두 번째 pass에서만 현재 노드와 미처리 조상 right sibling 전체의 독립 leaf 읽기 상한이 실제 read 잔여량에 들어가고 모두 additive일 때 기존 quota40%/count128 대신 leaf를 직접 관측한다. hard read/peak/visit, 원 native 재현·source guard·네 채널은 유지한다.

별도 heap pending 목록 대신 재귀 scalar `deferredUpper`/`deferredAllAdditive`를 전달한다. 루트는0/true, 왼쪽은 조상값+오른쪽 paint 수×실제 next mask 면적×4, 오른쪽은 조상값 그대로다. 각 노드의 현재 상한과 합하면 미처리 frontier 전체의 보수적 읽기 상한이 된다. 모든 곱/합은 safe integer를 검사하고 unknown은 전파한다. 계산·면적 순회를 선청구하며 실제 leaf 입장 실패는 재시도 없이 전파한다. 이 조건은 native 방문량이나 peak 여유를 보장하지 않는다.

Astra 최소 공개5개를 총괄 native Chromium에서4 PASS/1 genuine RED로 확인했다.258 paint의 첫 pass 재현은 보존되며 마지막 pass의 두129-child parent를 생략하는 기대1290회에 원 코드1548회로 실패했다.3b972f6에 선커밋했다. 이 최소 fixture는 count128 경계만 입증하며, quota-only 부족·먼 조상 suffix·오른쪽 중복 계산·clippedOnly 직접 보존은 아직 추가 검증 대상이다. 이 선검증 기록은 구현·실제 추출 성공이 아니다.

## Frontier 첫 구현의 확장 회귀와 수정

최소7개는 통과했지만 확장143개에서139 PASS/4 FAIL이었다. 미관측 full-page root까지 새 drain을 허용해, 읽기 예산이 넉넉한 sparse 사례에서 원81,512 대신4,366,384bytes를 읽는 실제 회귀를 발견했다. 독립 수정 설계/재검토 후 새 drain을 private 초기 `full` 배열과 다른, 실제 parent 관측으로 만든 mask에만 허용했다. 원 root의128/quota 경로는 유지한다. 기존 row/fine/quota 검사는 약화하지 않았다.

37aeff6 제품의 확장143/143 PASS·skip0을 총괄 native Chromium에서 확인했다. 최초 확장의−1 경계 검사1건은 단독 재실행과 수정 후 확장에서 통과했지만 원인은 확정하지 않았다. 실패 시 한도/실제 비용을 남기는 공개 가상 진단 assertion을 추가했다. root 수정으로 이 별도 사례까지 해결했다고 주장하지 않는다.

수정 후 승인된 대표1건 정상 경로는 accepted0/refused1(PDF_TEXT)이었다. 별도 내용 없는 진단에서 shared READ536,870,912bytes 중536,870,460을 쓴 뒤 다음1,024bytes가 거부됨을 확인했다. 경로는 charge→consumeShared→chargeWitnessRead→private clipped-only support의 read/walk다. 이 실행에서는 native 누적 한도 거부를 관측하지 않았으며, 정상 완료를 의미하지 않는다. 원본hash일치·코드불변·외부요청0·쓰기0·pageError0을 유지했다.

다음 후보는 witness private clipped-only producer의 adaptive16px를 기존 bounded row 경로로 바꾸는 독립 선검증이다. clippedOnly frontier는 계속 제외하고, public adaptive 기본값은 유지한다. 아직 제품 정책은 변경하지 않았다. unclipped support를 근거로 clipped 바깥 관측을 생략하는 별도 안은 native 픽셀 부분집합 보장이 없어 채택하지 않았다.

## Private alpha 후보의 현재 결과 (2026-10-23 ·3254dc4)

- 독립 native 선테스트에서 실제 읽기량이 adaptive 대조군과 같다는 RED를 먼저 확인했다. 무조건 bounded로 바꾼 첫 구현은 기존 작은 입력의 방문·읽기 경계를 회귀시켰다. 기존 검사를 약화하지 않고 paint 수128 이하는 adaptive, 초과는 bounded로 제한했다. 신규128/129 경계와 witness 계열168/168 PASS·skip0을 확인했다. 이는 해당 가상 검사 범위이며 전체 검증이 아니다.
- 대표1건의 정상 경로는 accepted0/refused1(PDF_TEXT), 성적·출결·활동 추출0으로 여전히 실패했다. 별도 내용 없는 실패 위치 진단에서는 local witness 방문7,999,967/8,000,000에서 다음163 청구가 거부됐다. 당시 shared read는535,669,800bytes였다. 앞선512MiB read 소진과 현재 local visit 거부를 같은 한도로 취급하지 않는다.
- 정상 검사와 진단 모두 원본hash일치·검사중코드불변·외부요청0·쓰기0·pageError0을 확인했다. 진단은 인메모리 관측 코드를 추가하므로 정상 경로 성공 증거가 아니다.25건 원문 필드 대조는 미완료다.
- 다음 선검증은 bounded 경로의 순서 불변식을 이용한 canonical row streaming이다. 단일 full root의 row scan과 이후 정렬·비중복 height1 mask가 순서를 보존한다는 공개 코드 독립 검토를 받았다. 실제 없애는 정렬·복사·두 번째 배열의 비용만 줄이며 남은 callback·native·수명 검사를 생략하지 않는다. adaptive와 clipped raster 독립 관측은 유지한다. 아직 구현하지 않았다.

공식 Opus 최종 검토와 최종 HEAD CI 전 병합하지 않으며 배포·운영 자료 변경은 하지 않는다.

## Canonical streaming 검증 (2026-10-23 ·fd1be46)

- 신규 공개 native4개는2 PASS/2 genuine RED를 확인하고015f911로 먼저 커밋했다. 실제 원 Array 메서드에 그대로 전달하는 관측으로 bounded 복사2회·행 정렬2회·숫자 정렬387회를 확인했다. 문자열 key 정렬은 해당 계측에서 제외하며 adaptive의 실제 숫자 정렬로 관측 유효성을 확인했다.
- bounded 입력은 private 단일 full root 또는 그 관측에서 나온 정렬·비중복 height1 mask다. row 순서를 보존하는 scan에서 마지막 run을 타일 경계 너머 유지하고 같은 행의 바로 다음 x만 연장한다. raw 복사·정렬·두 번째 canonical 배열 및 bounded leaf 정렬을 제거했다. adaptive·full-D 독립 clipped 관측·남은 callback/수명 검사·선예약·실패 정리는 유지한다. 앞 절의 raw/sort 계약은 이전 구현 기록이며 현재 bounded 구현은 이 순서 귀납에 의존한다.
- 제품 최초 독립 Astra 정적 검토는 범위 한정 PASS였다. 총괄의 샌드박스 밖 로컬 native4/4, 확장315/315 PASS·skip0이다. 대표 가상 sparse의 read81,512bytes/1,034회·draw516회·read 사각형 hash·peak82,984bytes·retained30,032bytes는 전후 동일하며 visits305,324→290,696으로14,628 감소했다. adaptive 수치도 전후 동일하다. peak 감소나 모든 입력의 개선을 주장하지 않는다.
- 실제 대표1건 정상 읽기는 accepted0/refused1(PDF_TEXT), 성적·출결·활동0으로 실패했다. 별도 metadata 진단은 local witness visits7,999,852에서 다음163 청구가8M를 넘음을 확인했다. 당시 shared read535,674,356bytes다. 원본hash일치·검사중코드불변·외부요청0·쓰기0·pageError0을 유지했다. 새 가상 검사 성공이 실제 정상 추출이나25건 원문 대조를 증명하지 않는다.
- 다음은 alpha support 생산의 실제 작업과 외부 callback/lease 검사 경계를 독립 분석한다. guard 누락·한도 상향·unclipped support 추정으로 우회하지 않는다. 공식 Opus·최종 HEAD CI·25건 대조는 여전히 미완료다.
