# P8 자원정책의 분리 실험

이 브랜치는495c43a에서 분리한 로컬 개발 후보다. 부모 브랜치의 공유16M/native 누적8M 정책은 변경하지 않는다. 시험판 지연 허용과 실행 구조 분리 중 사용자 선택을 기다리는 동안 근거를 확보하며, 이 실험은 정책 채택·병합·배포·운영자료변경·유료 전환 승인이 아니다.

후보 범위는 공유 누적32M/native tracker 누적16M뿐이다. 개별 replay·planner·witness8M, 원래 읽기·peak·source/native/frame·owner/capture/수명 검증은 유지한다. 실제 학생 자료는 총괄만 승인된 비공개 로컬 경로에서 읽으며, 외부 요청·쓰기·원본 변경을 허용하지 않는다.

## 선검증

- 기존 pinned PDF.js 로컬 자산 준비 후 원래6개 검사는 기존3 PASS·새정책3 RED였다. 자산이 없어서 발생한 앞선 import 준비 실패는 RED 근거에서 제외했다.
- Astra 검토 후 기존3개를 명시적인 lower-quota16M/8M control로 보존했다. 새정책 경로는 별도 Vite module graph에서 원 production 코드와32M/16M 실제 요청을 검사하며, lower-quota 변환은0회여야 한다.
- 원래 callback으로31,999,900까지 소비해 planner 잔여100을 검증하는 새 정책 음성을 추가했다. 제품 변경 전 전체7개는 control3 PASS·후보4 RED·skip0임을 총괄이 로컬 Chromium에서 확인했다. 아직 후보 구현·정상 추출·25건 필드 대조 성공이 아니다.

공식 Opus 최종검토·정확 최종HEAD CI와 원문 대조 완료 전 병합하지 않고 배포하지 않는다.

## 분리 후보의 첫 native 검증

Sol은 제품2파일의3줄만 변경했다. 누적 shared32M, native lifetime 요청16M, tracker 생성 시 누적 visits 상한16M이다. 단일 replay/planner/witness8M과 nodes/depth/read/peak 및 원본 검증은 변경하지 않았다. Astra 최초 정적 검토는 이 범위에서 PASS였다.

총괄의 로컬 Chromium 검사는7/7 PASS·skip0이다. lower-quota control3개와 production 후보4개를 구분한다. 실제 depth16 full native oracle, tracker 사용량8M 초과·16M 이하, shared32M/+1, production 잔여100의 원래 거부, cleanup을 포함한다.

최초 실행의 native 경계 테스트는 원 wrapper의 설계와 충돌하는 직접 throw를 기대했다. 독립 검토에서 부모와 동일한 원 wrapper가 명령을 전달하고 검증 권한 발급을 거부하는 계약임을 확인했다. 제품 wrapper를 바꾸지 않고, 소진 후 실제 유한 translate의 CTM 변화와 반환값·capture 실패/미발급·visits/공유 부채/retained 불변·descriptor 복원을 검사해 통과했다. 이 검사는 임의 native 명령 전반의 호출 횟수나 저장된 latch 오류의 객체 동일성을 증명하지 않는다.

실제 자료의 정상 추출·필드 대조와 광범위 회귀는 아직 미완료다. 부모 정책의 채택 보류는 유지한다.

## 첫 실제 정상 경로 재확인

7c4f644 제품 후보에서 총괄의 순수 서버 검사3342/3342·skip0을 확인했다. 승인된 비공개 로컬 대표1건을 원래 `browserRecordSession` 경로로 읽은 결과 accepted0/refused1·PDF_RASTER_LIMIT1이었다. 원본hash1건 일치·실행중코드불변·외부요청0·쓰기0·pageError0·파일읽기1이었으며 성적/출결/활동은 생성되지 않았다.

이는 후보의 정상 추출 성공이나25건 필드 대조가 아니다. 이 실제 거부의 세부 자원 분기는 아직 확정하지 않았고, 앞선 공개 prefix 진단의 native 한도 원인을 그대로 대입하지 않는다. 다음은 원 guard·한도·결과를 바꾸지 않는 내용 없는 비용/실패 위치 관측이다. 원문은 총괄의 승인된 로컬 경로에만 둔다.

## 내용 없는 실패 위치 재확인

총괄은 원래 throw와 한도·결과를 유지한 로컬 진단에서 대표1건의 실패를 native tracker 누적 visits로 좁혔다. 사용15,999,526 / 한도16,000,000에서 다음479 청구가 거부됐다. 같은 지점의 읽기는4,007,920bytes, resident32,488,126bytes / peak32,490,150bytes였다. 이는 메모리 한도 부족의 증거가 아니다.

호출 경로는 `page-support.ts`의 `replayAdditive` → `replayCapturedPaint` → `copyTransform` → `native-transform-recipe.ts`의 `replayNativeTransform`이었다. 진단은 원래 오류를 그대로 반환했고 codeUnchanged·원본hash일치·외부요청0·쓰기0을 확인했다. 진단 자체를 정상 추출 성공이나 성능 개선으로 계산하지 않는다.

다음 검토 범위는 공개 소스와 가상 사례를 이용한 반복 replay 비용의 독립 설계 감사다. 원본 native 명령·정확 CTM·source/target descriptor·owner·수명 검증을 보존해야 하며, 추가 cap 증대나 guard 제거를 해결로 확정하지 않는다. 제품 변경 전 독립 선 테스트와 RED 확인을 유지한다. 부모 정책과 병합·배포 보류는 그대로다.

## 반복 관측 비용 분리

총괄의 후속 진단은 누적 parent paint replay27,175 / leaf replay4,312, cutoff 노드1,660 중 quota 거부1,404를 관측했다. 이는 여러 support 호출의 합이며 학생·페이지별 수치로 해석하지 않는다. 실패 중인 호출은 두 번째 support pass, 내부 읽기498,370,032 / 허용532,862,992bytes였다. 앞선 bridge reads4,007,920은 support 완료 전의 별도 값이므로 전체 읽기 비용으로 합성하지 않는다.

공개 기존 bounded-cutoff/quota fixture에 숫자만 추가한 관측 실행8/8 PASS·skip0을 총괄의 로컬 Chromium에서 확인했다. 원래 assertion·guard·한도는 유지했고, 호출별 집계에서 quota가 남은 read와 별도로 parent fallback을 유발함을 확인했다. 작은 공개 fixture의 성공은 실제 PDF 성공이나 전체 회귀 성공이 아니다.

실제 호출은 읽기 잔여도 약34MB이므로 quota 해제나 native 한도만 늘리는 수정은 해결로 확정할 수 없다. 다음은 leaf 읽기 면적과 parent 반복 사이의 비용 교환에 대한 가상 선검증이다. 제품 알고리즘은 아직 변경하지 않았다.

## 8px occupied mask의 첫 보완

Astra의 독립 선테스트6개를 총괄의 native Chromium에서 실행했다. 최초4 PASS/2 FAIL 중 callback 오류 문자열 기대1건은 원 API의 정규화 계약과 달라 테스트만 바로잡았다. 재실행5 PASS/1 genuine RED(8px readbox 요구)를 확인하고7990bf5로 먼저 커밋했다.

Sol은 bounded-replay의 occupied mask만8px로 바꾸고 default adaptive16px는 유지했다. columns/key/좌표/페이지 끝 크기에 같은 격자를 사용한다. full-D canvas·원래 native CTM/clip·네 결과 채널·quota/read/peak/visit·key별 예약/해제는 변경하지 않았다.04363e5이며 독립 Astra 정적 검토에서 범위 한정 PASS, 총괄의 신규6+인접9=15/15 native 회귀 PASS·skip0을 확인했다. 큰 recipe 방문량 절감·dense 최악 비용은 이15개가 증명하지 않는다.

승인된 대표1건을 진단 변형 없는 정상 경로로 다시 읽었지만 accepted0/refused1(PDF_TEXT)이었다. 원본hash일치·실행중코드불변·외부요청0·쓰기0·pageError0이다. 별도 내용 없는 진단에서는 native16M 소진이 계속 관측됐고, 내부 최종 오류는 PDF_GLYPH_INK_NOT_VERIFIED였다. 오류 코드 변화만으로 정상 추출이 개선됐다고 판단하지 않는다.

8px 관측 집계의 parent replay25,252 / leaf4,552이며 마지막 support 내부 읽기481,430,512bytes였다.16px 이전 집계와 실행 단위가 같더라도 정상 완료가 없으므로 문서 전체 성능·정확성 결론은 보류한다.25건 필드 대조·최종 Opus·최종HEAD CI는 계속 미완료다.

## 보완 후 확장 회귀와 다음 선검증

총괄이 같은8px 제품에서 page-support 및 native-transform 전체 대상128/128 native 검사 PASS·skip0을 확인했다. 이는 앞선15개를 포함한 대상 회귀이며 저장소 전체 E2E/학교 빌드/최종CI가 아니다. 공식 Claude Code는 claude.ai/Max 로그인, API key 미설정 상태만 확인했고 최종 모델 검토는 실행하지 않았다.

독립 후속 설계 감사는 고정격자를1px까지 반복 축소하는 대신 실제 parent alpha의 occupied row 구간을 보존하는 후보를 제안했다. 현재는 공개 가상 선테스트 단계이며 제품 구현은 하지 않았다. 구간 생성·정렬·병합의 선청구, 재귀 조상/임시 메모리, fragmentation 한도와 실패 정리가 새 설계의 필수 조건이다. 원래 full-D raster·native CTM·clip·leaf 네 채널은 유지한다. 실제25건 대조 완료나 정책 채택을 뜻하지 않는다.
