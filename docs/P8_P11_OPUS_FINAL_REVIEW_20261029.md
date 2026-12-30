공식 Opus 반환문 보존. 공개 코드·가상 근거의 P11 범위 한정 정적 검토이며 전체 P8 승인이나 직접 실행을 뜻하지 않는다.

# 판정: **PASS_SCOPED_P11**

요청에 따라 도구, 파일, 네트워크를 쓰지 않았고 모델도 다시 호출하지 않았습니다. 그래서 계획 파일 작성과 ExitPlanMode 호출도 하지 않았습니다. 제공된 diff, 발췌 소스, 문서, 공개 native 로그만 정적으로 대조했습니다. 해시 값과 테스트 결과는 직접 계산하거나 재실행하지 않았고, 보고된 값으로 취급했습니다.

**결론:** 차단 결함은 없습니다. HB4 source 핀은 `84d4…`로 갱신해도 된다고 판정하며, 조건은 아래 (3)에 적었습니다.

---

## (1) 제품 diff 검토

### 적용 범위
- 바깥 `end - start === 1` 분기 안에 `clippedOnly && "bounded-replay" && tiles !== full && (readbackRows === undefined || readbackRows >= 2)` 조건이 있습니다.
- 이는 계약의 K = `min(16, readbackRows ?? 16)` ≥ 2와 정확히 같습니다.
- else 분기는 원래의 `for…of` 경로를 글자 그대로 보존합니다(`page-support.ts:1227-1230` 부근). 따라서 일반 leaf, P1, adaptive, full root는 불변입니다.

### 청구 위치

| 항목 | 위치 | 판단 |
| --- | --- | --- |
| T0 `visit(4)` | raster 뒤, canvas try 안, `tiles.length`를 읽기 전 | 정합 |
| T1 `visit(16)` | `i + r < n` 경계 확인 뒤, `tiles[i+r]` 필드 접근 전 | 정합 |
| T2 `visit(24)` | room, h 계산과 임시 객체 생성 전 | 정합 |
| T3 `close()` | 루프 뒤, reserve finally 밖, `free(canvas)` try 안 | 정합 |

- T1의 종료 비교는 직전 선청구로 덮입니다.
- T3 위치는 P2-1의 위치 고정과 일치합니다.

### 선택식
- `Math.max(1, …)`와 `h >= 2` 판정의 조합은 계약의 "h < 2면 1"과 동치입니다.
- `room ≥ 12wh`이면 `resident + 64 + 4wh ≤ peak ≤ peakBytes`가 성립합니다. 따라서 `reserve(64)`와 chunk reserve가 새 high-water를 만들지 않습니다.
- h ≤ k ≤ readbackRows이므로 그룹 read는 단일 chunk입니다. 헤더는 `[1,1,h,wh,1,2+C]`와 일치합니다.

### 원문과 순서
- 묶는 대상은 height 1, 같은 x와 width, 연속 y인 행뿐입니다.
- 그룹 read의 행 우선 스캔과 `(tile.y + offsetY + y) * width + x` 주소는 개별 행 read를 이어 붙인 순서와 같습니다.
- `tiles` 배열과 Tile 객체는 변경하지 않습니다. 새로 만드는 것은 지역 `groupedTile` 하나뿐입니다.
- peak fallback 뒤 `i += h`로 재시작하고 T1/T2를 다시 청구하는 동작은 독립 계획기와 같습니다. 이것은 corroboration에서 diff 리뷰 항목으로 남겼던 사항입니다.

### 메모리와 최초 오류
- `reserve(64)`는 try 밖에서, `groupedTile` 생성 전에 실행됩니다. `unreserve(64)`는 순수 finally에 한 문장으로 있습니다.
- reserve가 실패하면 환급하지 않습니다.
- read 중 오류가 나면 흐름은 다음과 같습니다.
  1. `unreserve(64)` 실행
  2. 루프 이탈, `lastGrouped` close는 실행되지 않음
  3. `free(canvas)` 실행
- 해제 경로에는 외부 콜백이 없으므로 최초 오류가 덮이지 않습니다. fallback, 재시도, 환급도 없습니다.

### source 수명과 권한
- 모든 추가 청구는 기존 `visit`을 통해 lease `active()`를 검사합니다.
- descriptor 검사는 기존 `close()`의 prepaid 경로만 사용합니다.
- 중간 그룹은 다음 read의 `visit.read → close`가 native read 전에 보호합니다.
- 마지막 그룹은 T3가 다음 leaf raster 전에 보호합니다. G5 tamper PASS가 이를 실제로 판별합니다.
- token, owner, accounting option, 한도 검증 코드는 건드리지 않았습니다.
- "최초 callback 그룹화 창"은 기존 snapshot을 raster로 획득한 뒤의 scan 구간에 한정됩니다. token, source, accounting 우회는 없습니다.

### 실측 정합

| 항목 | 값 |
| --- | --- |
| V* | 1903595 = 1912109 − 8514 |
| leaf read | 1560 → 1161 (제거 399) |
| tall18 | 2322 → 258 = 129 × (16+2) |
| alpha 물리 / peak | 89248 / 89504 불변 |

native 32개의 구성은 기존 4, frozen-reference 15, leaf-fault 4, witness 1, scene 4, premise 4입니다. 누락이나 skip은 없습니다.

### 기록만 할 사항 (차단 아님)
- **그룹 시작 Tile의 필드 접근:** 시작 Tile의 `height`, `x` 등을 처음 읽을 때 별도 T1이 없습니다. 예를 들어 r=k로 끝난 다음 그룹의 시작 Tile이 그렇습니다. 하지만 독립 계획기의 `a = rows[i]`와 원래 iterator 의미와 같습니다. 검토된 정책 안의 동작입니다.
- **`consumeReadBytes`가 없는 accounting 구성:** 이 구성에서는 원래 행 read에 close가 없습니다. 그런데 그룹 경로에서는 T3가 추가 청구와 추가 검사를 합니다. 거절 방향(fail-closed)의 차이일 뿐 우회는 아닙니다. 실제 private 경로(`page-support.ts:4130-4190`)는 항상 `consumeReadBytes`를 제공합니다.
- **기존 기록 유지:** T0/T1 개별 cutoff는 미직접 검사입니다. G4 start와 interior는 같은 콜백에서 발화합니다. 이것을 내부 행 독립 관측으로 주장하지 마십시오.

## (2) P2 준수

- **P2-1:** T0와 T3 위치가 계측 leaf 경계(`__witnessLeafRole` ~ `__witnessLeafEnd`) 안에 있습니다. T3 cutoff의 `point.leaf.index` 단언 PASS와도 정합합니다. 계약 문서에 위치도 명시되어 있습니다.
- **P2-2:** diff는 단일 파일, 단일 hunk입니다. 다음 앵커가 바이트 그대로 남아 있습니다.
  - `const amount = count + leases.size;`
  - `chunkBytes` / `reserve(chunkBytes)` 2행
  - `if (end - start === 1) {\n const canvas = raster(…)`
  - `// Bounded inputs…` 주석
  - core 호출
  - policy 정규식

  64B reserve는 `read` 밖에 있습니다. 계산기 두 모듈과 gz source의 해시는 런타임에 단언됩니다. 하네스와 테스트 파일 해시의 불변은 snapshot 대조 결과로 보고된 값에 의존합니다. 저는 그 해시를 직접 계산하지 않았습니다.
- **P2-3:** `before()`에 `strategy === "bounded-replay"`와 `rows === 16` SETUP 단언이 있습니다.
- **SETUP 실패 처리:** 전제 부재는 SETUP 단언으로 막힙니다. 가짜 캔버스, skip, 좌표 맞춤은 없습니다.

## (3) HB4: read() 불변과 핀 갱신

### 정적 근거
- 변경 hunk는 `page-support.ts:1168` 이후 `walk` 안에만 있습니다. `read` 선언(`page-support.ts:1020-1060` 부근)은 byte 불변입니다.
- HB4의 AST 단언은 모두 `read`라는 VariableDeclaration 하위만 수집합니다. 새 코드는 `read`라는 이름의 선언을 추가하지 않습니다(`n`, `k`, `lastGrouped`, `i`, `tile`, `r`, `next`, `h`, `room`, `groupedTile`). 따라서 다음 항목은 모두 영향을 받지 않습니다.
  - `core read` cardinality 1
  - `read` 안의 `reserve` / `unreserve`가 각 1개이고 인자가 `chunkBytes`
  - reserve 직후 sibling try/finally, catch 없음
  - finally 1문장
  - try 안의 `getImageData`와 `onPixel`
  - 마지막 문장의 `chunk(0, tile.height)`
- 새 `reserve(64)`는 `read` 밖에 있어 HB4의 수집 대상이 아닙니다. 게다가 같은 reserve-before-try / 순수 finally 패턴을 따릅니다.
- 따라서 현재 1 FAIL은 "source가 바뀌었으니 재검토하라"는 의도된 해시 게이트 하나뿐입니다. 이 검토가 그 재검토에 해당합니다.

### 판정: 핀 갱신 허용

다음 조건을 지켜 주십시오.

1. **HB4 한 곳만 바꿉니다.** `"6d6ff3a2…"` 문자열 하나만 `84d4e83e…` 전체 값이 아니라 정확히 `84d4d83e99bdf3b8465ea22877fc69a1e4277a85680fad7bed26d851440f00cc`로 바꿉니다. 메시지, AST 단언, 다른 기대값은 그대로 둡니다.
2. **frozen 핀은 바꾸지 않습니다.** 하네스의 `frozenSource` 해시, frozen-reference 테스트의 gz 해시, visit manifest의 `sourceSHA256`은 모두 frozen 원본을 가리키므로 `6d6ff3a2…`로 유지해야 합니다. 일괄 치환은 금지입니다.
3. **갱신 직전 실측으로 확인합니다.** 작업트리 `page-support.ts`의 실측 SHA256이 `84d4…`와 같은지 먼저 확인합니다. 다르면 이 판정은 적용되지 않습니다.
4. **전체를 다시 실행합니다.** 갱신 뒤 전체 서버를 재실행하고 4361/4361 결과를 기록합니다. 변경 커밋은 제품 diff와 분리하고, 근거로 이 검토를 명시하기를 권합니다.

## 범위 한정

이 PASS가 뜻하지 않는 것은 다음과 같습니다.
- 전체 P8 release 승인
- 실제 학생 자료의 직접 검수
- 원격 CI, push, 병합, 배포

또한 다음은 미검증으로 남습니다.
- Linux와 크로스플랫폼
- 실제 PDF 25개의 normal reader 통과

Mac에서 고정한 bitmap과 좌표는 다른 플랫폼에 대한 근거가 아닙니다. 리뷰-수정 반복 규칙은 유지되며, 저에게 자동 수정 권한은 없습니다.
