# P8 테스트 계측 보완 · 공식 Opus 정적 검토

공개 가상 코드만 제공한 범위 제한 코드 검토다. 실자료 검수·전체 P8 승인·브라우저 실행을 대신하지 않는다. 모델·입력 해시와 실행 근거는 [검증 기록](P8_BROWSER_DIAGNOSTIC_SEAMS_VALIDATION_20261029.json)을 따른다.

# 판정: **PASS_STATIC_SCOPE**

요청하신 대로 도구, 실행, 파일 작성, 추가 모델 호출 없이 정적 검토만 했습니다.

---

## 1. `tests/browser/bridge-composition-source-guard.test.mjs` (glyph-observer 분기)

- **앵커 일치:** 새 앵커는 `glyph-ink-observer.ts:1728-1733`과 들여쓰기(8/10/10/10/8/10칸)까지 바이트 단위로 일치합니다. `split(...).length === 2` 정확히 1회 단언도 유지됩니다.
- **원본 오류 동일성:** 치환 결과는 `latch(error)` → `reportPublicSlotGuardError(error)` → `cancel()` → `return rejectFailure()` 순서입니다.
  - 프로덕션의 `latch(error)`가 진단보다 먼저 실행되므로, 진단 콜백이 어떻게 동작하든 latch되는 오류는 바뀌지 않습니다.
  - 콜백에는 catch된 동일 참조가 전달됩니다.
- **cancel/finally 보존:** 진단 예외는 헬퍼 내부 `catch {}`에서 흡수됩니다. 따라서 `cancel()`, `rejectFailure()`, `finally { pageOpen = false; ... }` 경로는 그대로입니다.
  - 이전 패치는 콜백 예외가 catch 블록 밖으로 탈출할 수 있었으므로 오히려 개선입니다.
- **모듈 상단 prepend:** ESM에서 import 선언은 호이스팅되므로 import 앞의 `const` 선언은 문법상 유효합니다. `enforce: "pre"` 단계에서 들어간 `error: unknown` 주석은 이후 TS 변환에서 제거됩니다.
- **치환 문자열:** `$` 특수 패턴이 없어 `String.prototype.replace` 치환 부작용이 없습니다.

## 2. `tests/browser/bridge-text-composition.test.mjs` (glyph-observer 분기)

- **앵커 일치:**
  - `catchAnchor`: `1728-1733`과 일치합니다.
  - `nativeBefore`: `1418-1420`(16/14/16칸)과 일치합니다.
  - `nativeAfter`: `1439-1441`(18/16/18칸)과 일치합니다.
  - 세 앵커 모두 원본 소스 기준 정확히 1회 단언이 유지됩니다.
- **연쇄 `.replace` 안전성:** 각 치환으로 삽입된 텍스트는 이후 앵커(`afterNative?.(event, result);` 또는 `latch(error);\n          cancel();`)를 새로 만들어내지 않습니다. 따라서 오매칭이나 중복 매칭이 없습니다.
- **native 동작 보존:** before/after 모두 `latch(error)`가 먼저 실행되고 그 뒤에 진단이 호출됩니다. 진단 예외는 흡수되므로 `Reflect.apply(original, this, args)` 호출 여부, 횟수, 결과(`1423-1429`)와 `return result`에 영향이 없습니다.
- **cause 전달:** stage 문자열만 추가되고 오류 참조는 동일합니다.

## 3. `tests/browser/bridge-composition-stage-budget.test.mjs` (dense 진단)

- **앵커 일치:** 새 앵커는 `text-composition-plan.ts:396-402`와 정확히 일치합니다(2/4/4/4/6/6/4칸).
- **원문 보존:** 치환 결과는 앵커 원문을 그대로 재현한 뒤 `planner-arrays` 이벤트만 덧붙입니다. 프로덕션의 `charge(area * 13)` → 실제 typed array 할당 순서는 변경되지 않습니다.
- **실제 dense 배열만 관측:** 이벤트는 `if (area * 13 <= available)` 블록 내부, 즉 실제 `counts/first/second/latestNontext/privateCount` 할당 직후에만 발생합니다.
  - 관측값은 해당 배열의 `length`/`byteLength`를 읽은 것뿐입니다.
  - band fallback(`448행~`) 경로에서는 이벤트가 발생하지 않습니다.
  - 따라서 band 할당을 dense로 위조할 수 없습니다.
- **단언 강도 유지:** `planner-arrays` 정확히 1회, `[1,4,4,4] × 750×1050` 형상, `bytes` 합계, `plannerChargedBytes >= dense.bytes` 단언이 모두 그대로입니다. 프로덕션이 band 경로로 가면 테스트는 실패합니다.
- **블록 스코프:** `first/second/latestNontext`가 블록 `const`이고 이벤트도 같은 블록 안에 있어 스코프상 정상입니다.

## 4. 약화 여부

- 정확히 1회 앵커 단언, `successful()` 및 각 test 본문, 자원 한도(`128 MiB` ceiling, stage/whole cap), source/native/pixel oracle 단언은 제시된 범위에서 변경이 없습니다.
- 제품 `lib/app` diff가 비어 있다는 전제와도 모순되는 점을 찾지 못했습니다.

---

## 비차단 참고 (결함 아님)

- **재진입 가드는 동기 전용입니다.** `active` 플래그 하나를 공유하므로, 진단 콜백 내부에서 중첩 실패가 나면 그 보고는 누락됩니다. 진단 전용이며 latch에는 영향이 없습니다. 브리프에 명시하신 대로 보안 잠금이 아닙니다.
- **`map: null`과 상단 prepend:** 변환된 모듈의 스택 트레이스 행 번호가 헬퍼 길이만큼 밀립니다. 진단 가독성에만 영향이 있습니다.

## 한계

- 실행하지 않았습니다. 패치 적용 상태의 전체 8개 브라우저 실행과 native 검증은 chief 쪽 별도 확인 사항이며, 본 검토는 그 결과를 주장하지 않습니다.
- 제품 파일은 제시된 발췌만 보았습니다. 전체 파일에서의 앵커 유일성은 제가 직접 확인한 것이 아니라 런타임 정확히 1회 단언에 의존합니다. SHA256은 대조하지 않았습니다.
- `once()` 헬퍼, `run()`, `sourcePrerequisites()`, `eventsOf()` 정의와 테스트 내부 콜백 구현은 제공되지 않았습니다. 따라서 "콜백이 동기적으로 문자열만 추가한다"는 전제를 그대로 수용했습니다.
- 변경되지 않은 다른 변환 분기(예: `two-pass-pixel-bridge.ts` catch의 비가드 `__PUBLIC_COMPOSITION_CAUSE__` 호출)는 범위 밖이라 평가하지 않았습니다.
- HEAD `fe7a44a` 대비 본문 바이트 동일성은 제출자의 root verification 진술을 신뢰했습니다.
