# P8 의미 결정 anchor의 가시성 계약과 선회귀 계획

2026-10-22. 읽기 기준은 HEAD `6a78102`와 `observed-read.ts`의 두 reader 판정 변경이다. 이번 작업은 설계 문서만 작성한다. 제품·테스트·브라우저·실자료·비공개 work에는 접근하거나 변경하지 않았다. 아래 native 실행 결과는 총괄 전달 사항이며 이 문서 담당자의 재실행 결과가 아니다.

## 확인한 현상과 코드 원인

총괄은 기존 공개 covered mode2 문서에서 `[1학년]` 제목만 흰 덮개로 가려지고 실제 학기 숫자 `1`은 보이는 상태인데도, full reader/parser가 `UNSUPPORTED_CONTENT` 없이 성적을 추출함을 확인했다. visible mode2의 정확한 member 증거를 두 reader 분기에서 소비하는 보완 뒤 드러난 문제다. 이 두 분기의 코드 검토는 통과했으며, covered 제목의 true 오승인이 확인된 것은 아니다.

현재 `neis-parser.ts`의 `publicLine`(59행)은 원문 TextItem 문자열을 정해진 label과 비교한다. `years` 구성(893행)은 학년 제목의 items를 `consumed`로 표시하고 `grade`를 만든다. `yearAt`은 이것을 성적·과목 서술의 학년 결정에 사용한다(1085, 1591, 1747행 부근). 그러나 `readCell`(335행)이 하는 `protectedCells.add`에 해당하는 제목 보호 등록은 없다. 마지막 pixel 검사는 `protectedCells`의 cellBox만 `hasUnsupportedProtectedPaint`에 전달한다(1809행 부근). 문자열 소비 여부와 가시성 증명은 다른데, 현재 제목은 전자만 충족할 수 있다.

이 코드 경로는 가려진 제목이 검증 영역에서 빠진다는 설명을 뒷받침한다. 실제 covered 제목의 assessment/query 및 소비 분기 미도달은 별도 선회귀 sideband로 확인해야 한다. 먼저 제목의 group query가 false인지, 보호 영역 밖인지 기록한다. 정상 숫자 member의 true를 숨은 제목의 승인 증거로 해석하지 않는다.

## 가장 먼저 고정할 독립 반례

기존 공개 3페이지 covered mode2 PDF를 원본으로 A를 만들고, B는 **덮개 아래 해당 제목의 source 문자열만 `[1학년]`에서 `[2학년]`으로** 바꾼다. 다른 숫자·과목·표·폰트·그리기 순서·덮개는 바꾸지 않는다. subset font에서 문자 코드가 Unicode 숫자와 같다고 가정하지 않는다. 새 공개 fixture 생성 시 정확한 ToUnicode/source slot 및 실제 PDF text extraction 결과로 차이를 확인한다. 기존 fixture를 덮어쓰지 않는다.

다음 전제가 모두 충족되어야 consumer의 genuine 반례로 기록한다.

1. 독립 원본 PDF.js renderer로 A/B 전체 페이지의 크기·RGBA가 byte 단위로 같다. DOM screenshot이나 제목 ROI만 비교하지 않는다. 관측 bridge의 양 pass도 각 원본 baseline과 같고 native text 호출은 해당 숨은 제목의 변경을 정확히 반영한다.
2. source/native join에서 두 제목의 정확한 operatorOrder/glyphOrdinal/callOrdinal/kind가 각각 결합한다. 제목의 fill/stroke만 omission한 독립 render는 원본과 차이가 0이며, 두 제목 member query는 모두 false다. 실제 학기 숫자 등 visible mode2 member의 true는 별도 ID로 확인한다.
3. normal visible `[1학년]` 대조군은 기존 원문 숫자·과목·학년·필드 값을 정확하게 추출한다. A/B의 다른 표 데이터와 page 수는 원본과 같다.
4. 현재 parser에서 A/B의 선택된 year anchor와 그로부터 만들어진 grade 값 및 최종 결과를 관측한다. **동일 visible RGBA인데 emitted grade가 달라지고 둘 다 승인되는 경우**를 핵심 RED로 고정한다. 최종 기대는 두 hidden-anchor 문서 모두 `UNSUPPORTED_CONTENT`로 거부하고 해당 근거에 의존한 필드를 승인 결과로 내보내지 않는 것이다.
5. B가 다른 parser 정합성 검사에서 먼저 거부되거나 양 결과가 같으면 위의 differential RED는 성립하지 않는다. 이를 성공으로 세지 않고, 기존 A의 hidden-anchor 승인 반례와 B의 정확한 선행 실패를 분리한다. 다른 필드를 조작하거나 parser 검사를 우회해 차이를 만들지 않는다.

기존 A의 가려진 제목 승인은 이미 총괄 native 결과가 있지만 A/B differential은 아직 실행되지 않았다. 동일 RGBA·다른 semantic output이 확인되기 전에는 증명 완료라고 쓰지 않는다.

## 정책: 결과 해석에 실제 사용한 anchor만 검증

대상은 원문 숫자·과목·서술의 **의미나 범위를 정하는 데 실제 사용한** source label이다. label 문자열의 allowlist 일치는 anchor 후보를 찾는 방법일 뿐 가시성 권한이 아니다.

- 최초 범위는 실제 선택된 학년 제목이다. `yearAt`에서 선택한 marker의 items를 의존성으로 기록한다. 선택된 학년으로 출력되는 성적과 과목 서술, 그 학년으로 구간을 끊거나 제외하는 결정도 포함한다.
- 같은 종류의 누락을 남기지 않도록 실제 사용 지점을 목록화한다: section `markers/bounds`의 구간 결정, `gradeKindAt`의 선택된 caption과 이를 reset한 latestYear, `tableEvents` 중 실제 종료 경계로 선택한 항목, subject/individual heading으로 선택한 서술 구간. 이 항목들은 후속 작은 구현·선회귀 단위로 나눌 수 있지만 학년 제목 하나를 고쳤다고 semantic-anchor 전체 완료로 기록하지 않는다.
- 전체 `publicLine`을 자동 검증하는 전역 hook이나 모든 text glyph의 일괄 차단은 하지 않는다. 결과 의미에 사용하지 않은 template label, 기존 정책으로 제외된 영역·마스킹 개인정보를 새로 읽거나 거부 조건으로 추가하지 않는다. 이미 cell 경로로 보호되는 label은 중복 가시성 청구를 피하되 private source 결합을 생략하지 않는다.
- 화면에 없는 anchor의 의미를 추측하거나 이전 학년으로 조용히 대체하지 않는다. 실제 선택된 anchor가 미검증이면 해당 결과 승인을 거부한다. 가시성 확인 전에도 계산은 내부에서 할 수 있지만 실패한 근거에 의존한 결과를 반환하지 않는다.

## 최소 내부 capability 후보

`hasUnsupportedProtectedPaint`에 제목 bbox를 합치는 수정은 적절하지 않다. `observed-read.ts`의 기존 `expectedOwners/uniqueOwner`는 닫힌 cell 안의 고유 소유자를 요구한다. 정상적인 셀 밖 학년 제목도 owner가 없어 거부될 수 있다. 셀의 소유권 검사를 완화하는 대신 **등록된 page의 정확한 anchor items를 검사하는 별도 내부 경로**가 필요하다.

최소 호출 형태의 후보는 현재 `VerifiedPageInk`에 붙는 `hasUnsupportedSemanticAnchor(items: readonly TextItem[]): boolean`이다. 이름은 선테스트 승인 때 고정한다. 이것은 JSON DTO, 공개 boolean proof, paint ID 등록 API가 아니다. `requireObservedInk(page)`로 얻은 현재 page capability만 사용하며 입력은 해당 등록 page의 실제 item 객체다. 임의 bbox·문자열·다른 문서의 같은 내용으로 권한을 만들 수 없다.

1. reader는 `reconcileCellTextItems` 및 `owned(pages)` 뒤 최종 등록 page items의 **객체 정체성**에 private source mapping을 결합한다. registry/session generation에 귀속하고 dispose 때 해제한다. deep clone된 최종 items를 예전 객체 WeakMap으로 조회하는 실수를 방지한다.
2. mapping은 이미 검증된 원문 순서·Unicode coverage와 `output.layoutItems`의 operatorOrder, 해당 output의 glyphOrdinal/paint key 결합을 사용한다. `read-adapter.ts`의 reconciliation은 원문 전체와 rendered stream 동등성 및 ordered span links를 확인하지만 최종 복사에서 밖의 제목은 operatorOrder를 잃을 수 있다(273행 이후). 이 기존 span 관계를 private로 보존하거나 같은 경계에서 검증된 결합을 만든다. 좌표 최근접·같은 Unicode 검색·ID 숫자 추측으로 대신하지 않는다.
3. 한 TextItem이 여러 source operation에 걸치거나 한 glyph가 여러 codepoint를 가진 경우 실제 character span 전체를 정확히 포함해야 한다. 부분 ligature나 중복/모호한 span을 임의 분할하지 않는다. 매핑 불가능은 명시적 거부다. whitespace-only anchor와 빈 선택도 성공 증거가 될 수 없다.
4. query는 reader `guarded`와 bridge `checked()` 수명을 유지한다. 선택된 item의 모든 의미 있는 glyph가 source/font/native 결합 및 paint 존재를 충족해야 한다. 같은 문자의 이웃 member, 다른 페이지나 이전 session의 true를 빌리지 않는다.
5. 각 정확한 text-fill/text-stroke row에 기존 정상 기여를 인정한다. 필요한 경우 mode0 fill-only `composedText`, mode2 해당 member `glyphGroupContribution`을 인정하되, 이것으로 `!verified`와 `disturbedAt` 외의 거부 조건을 지우지 않는다. clipLoss·same-color occlusion·boundaryContact·source mismatch·font 수명 오류는 그대로 거부한다. 모든 glyph 중 하나만 visible하면 전체 문자열을 승인하는 검사는 금지한다.
6. 이 경로는 **cell owner 없음만 정상 heading에서 허용**한다. 대신 등록 page/item→source span→glyph→paint 결합을 반드시 확인한다. 고유 cell owner가 필요한 기존 필드·blank 경로는 전혀 완화하지 않는다. 선택 anchor와 실제로 충돌하는 source hazard/nontext paint도 기존 source/native 증거로 판정하며, 숫자 bbox 중첩만으로 무해함을 추정하지 않는다.
7. `outsideWitness: unknown`을 전체 glyph 완전가시성 증명으로 확장하지 않는다. 여기서는 기존 mode2 소비 계약을 동일하게 적용하며 별도의 원문 문자/폰트 결합, clip·occlusion 거부를 계속 요구한다.

이 설계의 선행 구현 과제는 최종 item 정체성과 ordered source span의 private 결합이다. 현재 public TextItem에 이미 완전한 source identity가 있다고 가정하지 않는다. 단순 method 추가만으로 해결됐다고 세지 않으며, mapping 설계가 구현 전에 확정되지 않으면 해당 구현을 보류한다.

## parser의 호출 지점

`years`에서 모든 후보를 일괄 승인하지 않고, `yearAt(position)`이 실제 반환할 marker를 선택할 때 해당 marker의 page/items를 의존성 집합에 넣는다. 같은 marker를 반복 사용하면 private identity로 중복 등록하지 않는다. yearAt의 단순 숫자 반환은 내부적으로 유지할 수 있으나, 선택한 marker를 잃기 전에 의존성을 남긴다.

parser는 결과를 승인해 반환하기 전에 page별 사용 anchor를 위 capability로 확인한다. 가장 작은 연도 제목 보완에서는 기존 `protectedCells` 최종 검사와 인접한 위치에서 수행할 수 있다. 한 page의 실패로 이미 만든 다른 학년 row를 부분 성공처럼 반환하지 않도록 기존 `fail("UNSUPPORTED_CONTENT")` 결과 정책을 대조한다. 빈 표/제외 판정 또는 조기 성공 반환이 이 final gate를 우회하지 않는지 선회귀로 고정한다.

legacy/non-native 경로는 native capability가 없다는 이유로 가시성을 새로 인증하지 않는다. 해당 경로의 기존 지원 계약은 그대로 두고, 이번 성공 주장은 등록된 native reader에 한정한다. parser 단독 synthetic test가 fake observed ink를 주입해 native 양성을 만들게 해서는 안 된다.

## 필수 선회귀와 구별할 실패

| 사례 | 반드시 관측할 결과 |
| --- | --- |
| visible 제목 mode0 / 정상 mode2 / 기존 composed 양성 | 셀 owner가 없어도 source/native exact 결합 후 같은 정상 학년·과목·숫자·서술 결과. 전부 거부하는 구현을 배제한다. |
| covered A/B differential | 위 native 전제와 현재 누락의 RED. 보완 뒤 둘 다 거부; visible numeric member true로 숨은 제목을 승인하지 않음. |
| 제목 안 숫자 하나만 가림 | 남은 글자들이 visible이어도 해당 anchor 전체 거부. 원문에 있는 숨은 숫자로 학년을 만들지 않음. |
| 같은 `[1학년]`이 다른 위치/페이지에 visible | hidden selected anchor는 거부. 선택하지 않은 visible title로 권한을 대체하지 않음. |
| group true + clipLoss / boundary / same-color | 각각 거부 유지. producer에서 먼저 거부된 경우 consumer 술어 도달 증거와 구별. |
| source/font/문자 span 불일치·복제 item·다른 page/session item | native 작업 전에 가능하면 거부, 어떤 경우에도 새 anchor 권한을 부여하지 않음. |
| 모호한 split·ligature·중복 Unicode span | 추정 결합 금지. 정상 ordered multi-item 제목 양성과 함께 시험. |
| masked/excluded 개인정보 및 사용하지 않은 template label | 기존 정상 결과 불변. 전역 glyph gate나 전체 publicLine 일괄 차단이 없음을 확인. |
| 선택된 caption/reset/year/table-end anchor | 해당 해석 결정이 실제 검증 의존성을 남기는지 별도 단계에서 확인. 목록만 쓰고 모두 커버했다고 주장하지 않음. |
| query 후 destroy/abort/source-font revoke | 저장된 item과 capability로 다시 승인 불가. reader destroy 반복 안전, private map/retained budget 해제. |
| 예산/실패 cleanup | 매핑·span 순회·보관은 기존 read/source/geometry 공유 장부에 맞춰 선청구. 새 8M 풀이나 무한 identity map을 만들지 않음. |

기존 C1/C2 reader·C3 marker와 mode2 producer/native replay의 통과는 유지해야 한다. 이번 계약은 marker global gate 수정이나 producer 증명 확대를 승인하지 않는다. C3 담당 파일과 작업을 공유하지 않는다.

## 승인과 완료 경계

다음 순서는 총괄이 새 공개 A/B fixture와 최소 선테스트 파일 소유를 확정하고, 브라우저 native 전제 및 genuine RED를 먼저 기록하는 것이다. 그 후 private mapping과 사용 anchor 검증을 좁은 구현 단위로 승인한다. 각 단계는 parser 서식 지원이나 source 권한을 넓히지 않는다.

이 문서는 테스트 실행·A/B differential 재현·제품 구현의 완료가 아니다. 공개 가상 reader 성공 이후에도 실제 25건 일반 경로 대조, 독립 공식 검토와 최종 HEAD CI는 별도 gate다. 실자료 처리·배포·병합 권한을 새로 부여하지 않는다.
