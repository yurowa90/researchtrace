# P8 로컬 planner 픽셀 복사본 축소 설계

상태: 공식 Opus 독립 선 설계 PASS_DESIGN, blockers 0. 선 테스트 RED 커밋32ef063 후 구현·로컬 검증 완료, 공식 최종 검토 PASS_SCOPED 후 실제1건을 재검증했으나 정상 추출은 미완료. 기본 비활성 로컬 후보만 대상으로 한다.

## 목적과 범위

현재 planner는 입력의 네 픽셀 목록을 내부 일반 배열로 복사한다. 입력 비용(일반 배열 원소8B / 정확한 Uint32Array 원소4B)은 그대로 계상하고, 내부 복사본만 작은 저장 형식으로 보관한다. 실제 학생 자료, 원본 모듈, 운영 기본값, 한도, native/source 권한을 변경하지 않는다. 이는 메모리 회계가 나타내는 논리적 비용이며 RSS의 실측값이 아니다.

## 제안

- 별도 `scripts/p8-planner-compact-candidate.mjs`의 기본 비활성 Vite 변환. raw planner SHA256 `f21324781cb0bfb04a416f78aea99bf7fc481ee028abc7e5d772dec455583771`를 검사하고 정확한 변경/역변환 증거를 남긴다.
- pixel helper만 분리한다. generic slot/matrix/TJ 배열은 원래 함수를 유지한다.
- 입력 length/prototype/own-data descriptor/borrowed 비용 검사를 기존 순서로 수행한다. 각 원소마다 기존 `step`, finite number, integer, 범위, 엄격한 오름차순 검증을 모두 마친 뒤 저장한다.
- `area <= 2**24 && length >= 64`인 픽셀 목록만 내부 Float32Array에 복사한다. 해당 범위의 모든 허용 정수(0 이상 area 미만)와 -0는 정확하게 표현된다. Float32Array를 입력으로 새로 허용하지 않는다.
- 내부 Float32Array 생성자, defineProperty, Object.create는 모듈 초기화 때 확보한다. length descriptor는 null-prototype 객체로 만들어 상속 get/set을 참조하지 않는다. 내부 목록의 length를 own data로 고정해 typed prototype의 length getter를 새로 실행하지 않는다. 내부 픽셀 순회 다섯 곳은 index 방식으로 바꾸고 기존 step 위치와 횟수를 유지한다. 새 typed iterator를 실행하지 않는다.
- compact 목록은 allocation 전에 `128 + length*(4+borrowed)`를 청구한다. 128B는 view32 + buffer32 + own-length slot32 + 임시 descriptor32의 보수적 envelope다. 다른 목록은 기존 `32 + length*(8+borrowed)`를 유지한다. L>=64에서 감소량은 목록당 `4L-96`B이다.
- 빈/작은 목록 및 area>2**24는 일반 배열 복사를 유지한다. 입력 참조를 빌려 쓰거나 별도 검사 없이 재사용하지 않는다.
- 내부 자료형만 `number[] | Float32Array`가 된다. 최종 pairs/eligiblePaintIds 구조·동결·숫자(-0 포함)는 유지한다.
- 감소한 resident 때문에 dense/band 선택과 band 행 수가 바뀔 수 있다. 동일 분기의 visit 동일성과 분기 전환에서의 결과 동일성을 구분한다. 모든 실제 step과 원래 visit 상한을 유지한다. 전 입력에서 visits 총계가 같다고 주장하지 않는다.

## 선 테스트와 완료 기준

1. 원본 해시를 고정한 oracle과 candidate-off 동일성; 허용 영역 밖 입력/모듈/중복 또는 쿼리 ID 거부; 정확한 역변환.
2. 길이63/64/65, 면적2**24 및 초과, 큰 정수·-0에 대한 완전한 결과 비교. JSON만으로 -0를 비교하지 않는다.
3. no-candidate geometry fixture에서 독립 peak 산식과 visits 검증. L64 일반입력 old2874B/new2554B, typed입력 old2362B/new2042B; visits392. 이는 코드상 독립 계산으로 실행 전 검증 대상이다.
4. 네 목록의 양수예산 getter/hole/중복/역순/음수/area이상/NaN/소수/2**32/다른 typed/subclass 거부; 변환 전에 검증하고 accessor를 실행하지 않음.
5. 뒤 paint의 descriptor trap이 앞 입력을 바꿔도 이미 복제한 목록/결과 불변. 내부 Float32 prototype length/iterator 변조가 새 호출을 만들지 않음.
6. 실제 compact backing byteLength와 논리적 charge를 별개로 관측해 단순한 회계 할인 방지.
7. 공개 pair/chain/가림/전이무효/strict-slot/source-faithful/dense/band fixture 대조, 각 cap 경계 거부. byte/native 권한은 기존 공개 브라우저 회귀로 확인.
8. 공식 Opus 선 테스트 의견 → 실제 RED·명시적 로컬 커밋 → 최소 구현 → pure/native 테스트 → 공식 최종 검토 → 승인된 동일 실제1건 재검증. 정상 추출이 되면 필드 대조 후 25건으로 확장한다.

원격 CI·push·병합·배포와 운영 자료 변경은 계속 보류한다. 이 설계 자체는 정상 추출 성공 증거가 아니다.

## 선 검토 의견 대조

첫 요청은 300초 무응답 시간초과였고, 축소한 두 파일 요청은 129.189초에 반환되었다. 실제 모델은 claude-opus-5-5, 주간69% 사용 및 추가 크레딧 꺼짐을 확인했다. 리뷰의 index loop 제안은 원래 pixel load가 body step보다 앞선다는 점을 바로잡아 load→step을 유지한다. 전역 ArrayIteratorPrototype.next는 기존 비픽셀 순회가 계속 사용하므로 전역 호출0을 기대하지 않는다. 새 Float32 iterator/length 경로의 호출0만 확인한다. fallback의 모든 전역 prototype 오염까지 새로 해결한다고 주장하지 않는다.

## 구현 전 실행 기준

- 원본 planner 관련 pure 회귀: 111/111 PASS, skip/TODO0. 로그는 Git 제외 work/planner-compact-baseline-20261104.log.
- 샌드박스 밖 로컬·localhost-only에서 원본 stage budget genuine control: 1/1 PASS, 15.750초. 실제 native 두 연결과 전체 frame/계획 픽셀 비교를 확인했다. planner peak 14,669,397B. 후보 통과 증거는 아니다.

## 로컬 구현 검증

가상 pure90/90(skip0), 고정원본200seed 대조 및 공개 native2/2가 통과했다. 기존111회귀를 후보로실행하면 옛peak동일성1건은 실패하며 이를 삭제하지 않았다. 별도200seed검사에서 원본결과 전체와 입력기반절감D를 대조했다. source-faithful뿐 아니라 strict-slot·비어있지않은 opaque의 다섯순회도 추가 검증했다. 정상-reader off/on/off에서 실제Float32복제는 on1096회,off0회였다. 타입진단은기존21/후보21이며 파일·코드·문구기준추가0이다. 전체깨끗한 typecheck를뜻하지않는다. 실제자료재확인과전체P8/최종CI는완료되지않았다.

최신 관측·한계·다음 단계는 [결과 보고](P8_PLANNER_COMPACT_RESULT_20261104.md)를 따른다.
