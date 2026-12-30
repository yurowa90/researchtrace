# P8 앞부분 비문자 픽셀 복사본 수명 설계

상태: 선 테스트 `e97e049`와 구현 `ceb6257`, 관련 순수 148개·계측 native 2개 검사를 마쳤다. 공식 Opus 5.5 설계 PASS_DESIGN·최종 PASS_SCOPED·차단0이며 실제 1건 재확인은 6쪽 메모리 제한으로 거부되어 정상 추출은 남아 있다. 제품 기본값은 유지한다. [최종 결과와 한계](P8_PREFIX_RETIREMENT_RESULT_20261126.md)·[선 검토와 총괄 정정](P8_PREFIX_RETIREMENT_OPUS_DESIGN_20261126.json)을 따른다.

## 목표와 범위

첫 text-fill 또는 text-stroke 이전 nontext만 대상으로, 모든 입력 검사를 끝낸 후 사용이 끝난 소유 픽셀 복사본의 참조를 끊는다. 원본 support/planInput, borrowed 비용, signature/source/id/순서/invalid, 원문·가림·수명 검증과 실제 cap은 유지한다. 운영 기본값은 바꾸지 않는다.

## 옵션 계약

새 해제 옵션은 기본 false이며 `enabled && preserveSelection`일 때만 true를 허용한다. 옵션 타입·잘못된 조합은 파일 읽기 전에 거부한다. false/미지정에서는 기존 코드·manifest가 바이트 단위로 같아야 하며 true일 때만 해당 옵션 표시를 추가한다.

## 수명 계약

- projectPaint/source/id/kind/subsets/safe/invalid 및 기존 mode0 step·hasCandidate·previousMode0Fill 갱신까지 완료한 다음에만 해제한다.
- 첫 fill 또는 stroke는 빈 support, unsafe, mode 비0 여부와 무관하게 prefix를 영구히 닫는다. 그 뒤 geometry/image는 해제하지 않는다.
- 저장 Paint의 네 픽셀 필드만 null tombstone으로 바꾸고, 기존 검증 구간은 nonnull LivePaint로 유지한다. 해제는 루프의 마지막 문장으로 유지한다. 해제 이후에도 지역 변수 타입은 LivePaint이므로 뒤에 읽기 코드를 추가하지 않는다. 후속 읽기는 livePixels(value)가 null이면 기존 composition 오류를 던져야 한다. 빈 배열·optional chaining·0 채우기로 숨기지 않는다.
- 네 목록이 모두 살아 있는지 먼저 확인하고 소유 목록 길이로 회수량을 계산한다. 안전정수·0 이상·resident 이하와 누적 R의 안전정수를 검사한 뒤, 네 참조를 끊고 resident와 누적 R을 한 번만 갱신한다. 중복 해제는 credit 없이 거부한다. 회계 갱신 이후에는 실패 가능한 작업을 두지 않는다. 새 목록 순회나 paint별 metadata를 추가하지 않는다. 실패한 paint나 finally에서는 해제하지 않는다.

## 공개 코드 근거

text-composition-plan.ts의 dense history는 첫 text 전 source만 확인하고 continue한다. dense 분류는 text만 읽고, band는 첫 text 위치 f 이후만 처리한다. pair opaque 검사는 실제 두 text의 shared가 있는 쌍만 읽는다. 결과/전파는 source/id/invalid/shared/privateCount를 사용한다.

bridge의 planner 입력은 원본 support 목록을 참조하며 planner 이후에도 원본 support/opaque/clear를 다시 읽는다. 따라서 원본과 borrowed 비용은 해제할 수 없다. page-support의 signature는 capture마다 JSON.stringify로 생성되므로 문자열 내용 동등성을 backing 공유로 가정할 수 없다.

## 회계

- compact 목록 회수 R: 96+4L. 기존128 header 중 임시 descriptor32는 보수적으로 유지한다.
- ordinary 목록 회수 R: 32+8L. 빈 목록의 소유 header도 포함한다.
- borrowed4L/8L는 계속 유지한다. peak는 과거 최고값이므로 해제 시 내리지 않는다.
- 누적 compact 절감 D와 회수 R을 모두 보정해 selectionAvailable=cap-resident-D-R을 사용한다. 음수 값은 clamp/거부하지 않는다.
- 수명 해제 후 D<=resident/2 증명은 재사용 불가. 입력 상한으로 D+R<=4n(32+8area)<=102400012800000<2^53을 별도 증명한다.

## 완료 기준과 선 테스트

첫 fill/stroke 경계와 그 뒤 nontext 보존, malformed/subset/id/boundary/마지막step 실패한 paint의 해제 이벤트0(앞서 정상 해제한 paint의 누적량은 유지), compact/ordinary/typed/빈목록 회수 산식, tombstone 강제접근 거부, D+R의 dense/band/rows 선택 보존, peak 직전 최댓값 보존, caller 값·descriptor·identity 불변과 후속 원본읽기, 연속호출 reset, 비활성 바이트 동일성을 가상 사례로 검증한다. 이후 타입·native 원본 비교와 같은 실제1건에서 숫자 회수량/정상 반환을 확인한다.

메모리 해제로 원본이 먼저 거부하던 입력이 이후 malformed 오류까지 진행할 수 있다. 모든 실패 입력의 첫 오류를 원본과 같다고 약속하지 않는다. 기존 검증·읽기·step 순서와 이미 발생한 오류를 가리지 않는 조건, 원본 성공 공통 입력의 결과·방문·선택 보존을 각각 검증한다.

실제 문서에서 회수 가능한 양과 성공 여부는 아직 모른다. 원격 CI·push·병합·배포·운영 자료 변경은 보류한다.

## 선 검토 뒤 구체화

회수량은 소유 목록의 length와 기존 compact 조건으로만 계산한다. instanceof·전역 typed 판별·prototype getter를 새로 사용하지 않는다. 후속 픽셀 읽기는 기존 step과 continue 이후 같은 위치에서 한 번 livePixels로 확인한다. 매 charge 직후에는 아직 검증 중인 목록의 D가 누적되지 않았으므로 resident+D+R 원본 동일성을 무조건 주장하지 않는다. 완성된 paint 경계 또는 입력에서 독립 산출한 pending saving을 포함해 대조한다. peak는 모든 charge 시점의 후보 최대값으로 검증한다.

실제 원본 reader가 아직 실패하므로 존재하지 않는 정상 결과와의 동일성을 요구하지 않는다. 같은 실제 문서의 후보가 반환하면 기존 로컬 원문 대조 결과와 필드를 비교하고, 완료 prefix는 동결 원본 관측과 비교한다. 후보 planner 자체 타입 진단0과 기존 프로젝트의 별개 진단을 분리한다.
