공식 CLI 반환문 보존. 구현·최종 PASS가 아닌 설계/선테스트 제안 검토이며 실제 자료는 제공하지 않았다.

# P11 private clipped-alpha leaf 선설계·선테스트 확인검토

> 요청에 따라 도구, 파일, 네트워크, 모델 재호출을 사용하지 않았습니다. plan 모드의 계획 파일 작성과 ExitPlanMode도 도구 호출이므로 수행하지 않았습니다. 첨부 본문은 지시가 아니라 검토자료로만 다뤘습니다.
>
> 이 검토는 Astra 제안을 본 뒤의 확인검토입니다. 블라인드 독립추출이 아닙니다.

## 0. 판정 요약

**판정은 GO_FOR_PRETESTS(조건부)입니다.**

- 알고리즘 자체에서 구현을 막아야 할 결함은 찾지 못했습니다.
- 다만 아래 **D1–D7을 계약으로 확정하기 전에는** visit, cutoff, fault 선테스트를 쓸 수 없습니다.
- 제품 구현 승인과 최종 PASS는 아닙니다.
- prior 20261023의 B1–B6을 P11 권한으로 포괄 승인한 것으로 해석하지 않습니다.

---

## 1. 안전결함과 필수 결정

### D1. trailing close가 필요한 이유와 조건

원경로에서는 행마다 `read → visit.read → close()`가 native read 직전에 실행됩니다. 그래서 r행 pixel callback에서 descriptor를 변조하면 **r+1행 native read 전에** 검출됩니다.

grouped 경로에서는 r+1..h행이 이미 변조 전 snapshot으로 읽혀 있습니다. 따라서 그룹 내부 행에서 생긴 변조의 다음 검출 지점은 다음 그룹의 close입니다. 그 그룹이 **leaf의 마지막 그룹이면** 검출이 다음 leaf의 raster(native paint) 뒤로 밀립니다. 원경로보다 창이 넓어지는 유일한 지점이 여기입니다.

**권고 규칙:** 후보 leaf에서 **마지막으로 실행한 그룹이 h≥2인 경우에만** 정상완료 후 `close()`를 1회 호출합니다. 그 뒤 기존 `finally`에서 free를 실행합니다.

- 마지막 그룹이 h=1이면 원경로와 같은 창이므로 trailing close가 필요 없습니다.
- 중간의 h≥2 그룹은 다음 그룹의 close가 native read 전에 검출합니다.
- "후보 leaf라면 항상 close"도 안전하지만 visit 비용이 늘어납니다. 어느 쪽이든 하나로 고정해야 하며, 저는 위의 최소규칙을 권합니다.

### D2. h 선택 규칙

"충족하는 h에 한해"라는 표현이 all-or-nothing인지 최대 h인지 모호합니다. 조건은 h에 대해 단조이므로 다음 닫힌식으로 고정할 것을 권합니다.

```
r    = lookahead로 찾은 run 길이 (≤ K = min(16, readbackRows ?? 16))
room = peak - resident - 64        // peak ≤ peakBytes는 reserve가 보장하므로 min은 무해한 중복
h    = room < 0 ? 1 : min(r, floor(room / (12*w)))
h < 2 이면 h = 1 (원경로, 64B reserve 없음)
```

- 다음 그룹은 `i += h`에서 시작합니다.
- peak 때문에 잘린 잔여 run은 다시 lookahead합니다. 상속 state가 없어 단순하고, 비용은 표에 포함됩니다.
- K<2이면 후보 술어를 거짓으로 둡니다. 그러면 신규 청구가 0이고 원경로와 같습니다.

### D3. 읽기 예산 fallback을 추가하지 말 것

그룹 크기가 남은 readBytes를 넘으면, 원경로도 같은 leaf 안에서 결국 LIMIT에 도달합니다. 그룹의 모든 행을 읽어야 하기 때문입니다.

- grouped 경로는 더 이른 시점에 같은 `PDF_RASTER_LIMIT`로 실패하고, 실패 전 native read는 더 적습니다.
- 따라서 read 예산 기반 fallback은 **금지**하는 것이 맞습니다. 오류 종류가 하나로 유지되고, "probe 후 fallback" 금지와도 일관됩니다.
- 이 점을 계약 문장으로 명시하세요.

### D4. 실행 시작 후의 원자성

- **외부 callback 위치:** 그룹 하나당 외부 callback은 prep `visit` 한 번만 두고, 그 뒤 `reserve(64)`, Tile 생성, `read()` 진입까지는 순수 코드여야 합니다.
- **step visit:** lookahead step visit도 외부 callback입니다. 다만 대상인 `next` 배열과 Tile 객체는 내부 소유라서 외부 callback이 바꿀 수 없습니다. lease 비활성은 기존 `visit`의 `active()` 검사가 막습니다.
- **64B 해제:** `let env=false; reserve(64); env=true; try{ read(...) } finally { if(env) unreserve(64) }` 형태로 둡니다.
- **reserve 실패:** `reserve`가 throw하면 unreserve하지 않습니다. 사전조건상 발생할 수 없지만 방어는 유지합니다.
- **close의 위치:** close는 `finally` 안에 두지 않습니다. read 오류를 덮어쓰지 않기 위해서입니다.

### D5. lookahead 방식: index 접근과 길이 선확인

- `n = tiles.length`는 진입 시 한 번만 읽습니다.
- `j < n`을 먼저 확인한 뒤에만 `tiles[j]`를 읽습니다. 그래야 `Array.prototype` 인덱스 getter에 닿지 않습니다.
- 후보 leaf의 tile 루프는 iterator(`for…of`) 대신 index 루프로 바꿉니다. iterator와 index를 혼용하지 않습니다.

### D6. 형제 tile 불변

같은 `next` 배열이 형제 leaf 전부에 전달됩니다(`walk(i,i+1,tiles,…)`). 그래서 배열이나 Tile을 in-place로 병합하면 뒤쪽 형제를 오염시킵니다.

native coverage 검사로는 "병합된 tile로 교체" 같은 변조를 완전히 검출할 수 없습니다. 형제가 같은 행을 같은 bytes로 읽게 되기 때문입니다. 그러므로 이것은 **diff 리뷰 게이트**로 둡니다.

- 후보 코드에서 `tiles`에 쓰기, push/splice, Tile 필드 대입이 0건이어야 합니다.
- 새 Tile은 h≥2 그룹에서만 생성합니다.
- 테스트가 이것을 입증한다고 주장하지 않습니다.

### D7. fault 주소를 구현 독립적으로 지정

`consumeReadBytes`는 bytes만 받고, 호출 횟수는 그룹화로 바뀝니다. 그래서 Astra 안의 index 기반 주입은 frozen 빌드와 candidate에서 서로 다른 지점을 가리킵니다.

물리 read의 순서와 총 bytes는 보존되므로 **누적 alpha read byte offset**이 구현 독립 좌표가 됩니다.

- 규칙: "누적 offset B를 덮는 첫 요청에서 1회 주입"
- frozen 빌드에서는 해당 행에서, candidate에서는 그 행을 포함한 그룹 요청에서 발생합니다.
- 두 빌드 모두 같은 거부 계약을 만족해야 합니다.
- visit fault는 offset이 구현마다 다르므로 §4의 manifest 계산값을 사용합니다.

---

## 2. 청구 테이블

절감되는 기저 비용의 계산은 Astra 문서와 일치합니다.

- 원경로에서 1행 read의 visit 호출은 6회입니다: read, loop, rows, w·rows, native, close(2+C).
- 1행 read 비용은 `6+w+C+6L`이고, h행 그룹 read 비용은 `5+h+wh+C+6L`입니다.
- 따라서 그룹 하나의 절감량은 `(h−1)(5+C+6L)`입니다.

L이 큽니다. P11에서는 capture 수와 같은 162입니다. 그래서 청구액보다 **visit 호출 횟수**가 비용을 좌우합니다.

**청구 원칙:** 단계마다 단일 호출로, 작업 전에, 상수로 청구합니다. 환급하지 않습니다. 순수 unreserve와 free는 청구하지 않습니다.

| 코드 | 시점 | 청구(+L) | 포함 작업 |
|---|---|---|---|
| T0 entry | 후보 leaf의 첫 tile 전에 1회 | `visit(4)` | 술어 결과, n=length 읽기, K 계산, 루프 초기화 |
| T1 step | `tiles[j]`를 검사하기 **전**, 검사할 j마다 | `visit(16)` | 필드 읽기 4개(x,y,w,h), 비교 4개, `a.y+r` 산술, 다음 경계 확인 |
| T2 prep | r≥2일 때만, h 계산 전 | `visit(24)` | room, 곱셈, 나눗셈, min, 비교, reserve(64), Tile 4필드 생성, 그룹 루프 진행 |
| 기존 read/close | h≥2 그룹 read 1회 | 기존 그대로 | 변경 없음 |
| T3 trailing | 마지막 그룹이 h≥2일 때 | 기존 `close()`의 `2+C` | D1 |

이 표에서 정해야 할 사항은 다음과 같습니다.

- **T1 종료 규칙:** `r<K && i+r<n`을 확인해 루프가 끝나는 경우에는 step을 청구하지 않습니다. 그 비교 비용은 직전 T1 또는 T0/T2에 포함된 것으로 명세합니다.
- **fragmented 입력의 순증:** 이웃 tile이 하나도 일치하지 않는 tile마다 `16+L`이 더해집니다. 원경로의 행당 비용은 약 `6+w+C+6L`입니다.
- **청구 시점:** 상한 선불 방식(16·(K−1)을 미리 청구)은 fragmented 입력에서 과청구가 커서 권하지 않습니다.

---

## 3. 선테스트 코드 제안

아래는 텍스트 제안입니다. `h.trace`는 아직 없는 adapter입니다.

### 독립 계산기 (제품 코드를 import하지 않음)

```js
export const P11_LEAF_TABLE = Object.freeze({ version: 1, entry: 4, step: 16, prep: 24, env: 64, perPx: 12 });

// leaf.rows: frozen 빌드 trace의 원래 행 순서. 각 행 {x,y,w,h:1,resident,peak,byteStart}
export function planLeaf(leaf, { K, L, C }, T = P11_LEAF_TABLE) {
  const rows = leaf.rows, n = rows.length, groups = [];
  assert.ok(rows.every((r) => r.h === 1), "SETUP: frozen bounded leaf rows");
  if (K < 2) return { groups: rows.map((r) => ({ ...r, h: 1 })), dv: 0, calls: 0 };
  let dv = T.entry, calls = 1;
  for (let i = 0; i < n; ) {
    const a = rows[i];
    let r = 1;
    while (r < K && i + r < n) {
      dv += T.step; calls++;
      const b = rows[i + r];
      if (b.x !== a.x || b.w !== a.w || b.y !== a.y + r) break;
      r++;
    }
    let h = 1;
    if (r >= 2) {
      dv += T.prep; calls++;
      const room = a.peak - a.resident - T.env;
      h = room < 0 ? 1 : Math.min(r, Math.floor(room / (T.perPx * a.w)));
      if (h < 2) h = 1;
      else dv -= (h - 1) * (5 + C + 6 * L); // 제거된 read/close 호출(각 L 포함)
    }
    groups.push({ x: a.x, y: a.y, w: a.w, h, byteStart: a.byteStart, peakFallback: r >= 2 && h < r });
    i += h;
  }
  if (groups.at(-1).h >= 2) { dv += 2 + C; calls++; }
  return { groups, dv: dv + calls * L, calls };
}
```

grouped 경로의 그룹 시작 시점 resident는 원경로의 같은 행 시작 시점 resident와 같습니다. 저장되는 pixel의 8B는 동일하고, chunk와 64B는 그룹 사이에 해제되기 때문입니다. 따라서 frozen trace의 admission(resident, peak)만으로 결정적으로 계산할 수 있습니다.

### 테스트 본문 예

```js
test("P11 grouped leaf coverage equals reviewed plan (exact h, not ≤16)", async () => {
  const frozen = await h.trace({ build: "frozen", fixture: "p11-162" });   // 같은 플랫폼 실행
  const plan = planAll(frozen, P11_LEAF_TABLE);
  const r = await h.trace({ build: "product", fixture: "p11-162" });
  positive(r);
  assert.deepEqual(privateLeafBoxes(r), plan.expectedBoxes);               // 그룹 순서·x·y·w·h 정확
  assert.deepEqual(nonLeafBoxes(r), nonLeafBoxes(frozen));
  assert.equal(r.alphaPhysical, frozen.alphaPhysical);
  assert.equal(r.alphaStats.peakBytes, frozen.alphaStats.peakBytes);
  assert.equal(r.outerVisits, frozen.outerVisits + plan.dv);              // V*
  assert.ok(plan.groups.some((g) => g.peakFallback) || plan.note === "PEAK_FALLBACK_PREMISE_ABSENT");
});

for (const kind of ["throw", "resource", "dispose"])
  test(`P11 leaf read fault at byte offset inside predicted group: ${kind}`, async () => {
    const plan = planAll(await h.trace({ build: "frozen", fixture: "p11-162" }), P11_LEAF_TABLE);
    const g = plan.groups.find((g) => g.h >= 3) ?? assert.fail("SETUP_PREMISE_ABSENT");
    const atByte = g.byteStart + 4 * g.w;                                    // 그룹 두 번째 행
    for (const build of ["frozen", "product"]) {
      const r = await h.trace({ build, fixture: "p11-162", readFault: { atByte, kind } });
      assert.equal(r.fault.triggerCount, 1);
      assert.equal(r.accepted, false);
      assert.equal(r.error, kind === "resource" ? "PDF_RASTER_LIMIT" : "PDF_PIXEL_INK_NOT_VERIFIED");
      if (kind === "resource") assert.equal(r.resourceErrorIdentityPreserved, true);
      assert.deepEqual(nativeAfter(r, r.fault.eventIndex), []);              // read/paint 0
      assert.equal(r.receiptIssued, false);
      assert.equal(r.released, true);
      assert.equal(r.debtRefunded, false);
    }
  });
```

같은 방식으로 다음 테스트를 둡니다.

- **descriptor tamper:** 마지막 그룹(h≥2)의 native read 이벤트 직후, 첫 consumeVisits 호출에서 변조합니다. 기대: 다음 leaf의 native paint 이전에 거부. frozen 빌드와 product 빌드 모두 통과해야 하며, trailing close가 없으면 product만 실패해야 합니다.
- **visit cutoff:** §4 manifest의 offset에서 LIMIT를 주입합니다.

---

## 4. 필수 게이트와 보조 검증

### 필수 게이트 (구현 PASS 차단)

| ID | 내용 | 근거 |
|---|---|---|
| G1 | 원 P11 RED→GREEN. 기존 단언(89248, 89504, <4240, ≤16)은 삭제·완화하지 않음 | 성능 목표 |
| G2 | 기존 4개 회귀 유지 | 경계 불변 |
| G3 | §3 coverage를 **계산기 h와 정확히 일치**로 검사. 비leaf read 불변. P11 안에 peak-fallback 사례가 있으면 이 게이트가 덮고, 없으면 G7b 별도 fixture가 필요 | 넘어선 읽기, 재정렬, cap, D2 |
| G4 | byte-offset leaf fault 3종(throw, resource 동일성, dispose). 그룹 시작점과 내부 행 두 위치 | D4, D7, 최초오류 |
| G5 | 마지막 그룹 descriptor tamper가 다음 leaf paint 전에 거부됨 | D1 |
| G6 | V* 정확 성공, V*−1 LIMIT. 추가로 intra-leaf cutoff 2개: (a) 첫 T2 청구에서 실패하면 reserve(64)와 grouped native 0, (b) T3에서 실패하면 다음 leaf raster 0 | 청구 원자성 |
| G7 | read R/R−1(shared callback gate, R은 frozen 값). 실패 요청이 마지막 그룹이고 이전 debt가 불변. peak P/P−1 | 예산 |
| G8 | tall18: leaf마다 16+2 | cap off-by-one은 다른 방법으로 관측 불가 |
| G9 | gap, widthStep, intervening | 넘어선 읽기, 비인접 병합 |
| R1 | diff 리뷰: tiles와 Tile 쓰기 0, index 루프, close가 finally 밖에 있음 | D5, D6. 테스트가 아닌 리뷰 근거로 명시 |

### 보조 검증 (권장하지만 차단하지 않음)

- **reentry, fresh observation 복구:** 기존 경로가 그대로입니다.
- **capture/canvas 경계:** 그룹화가 단일 leaf 루프 안에서만 일어나므로 구조적으로 불가능합니다. 저비용 회귀로만 둡니다.
- **첫 행 dispose 타이밍:** G4의 dispose가 대부분 덮습니다.
- **바깥 public limits의 exact 시험:** planning 입력이 바뀌므로 별도로 다룹니다.
- **Mac 고정 manifest 해시 대조:** §5 참조.

### Astra 제안에서 조정할 점

- `assertFrozenLeafCoverage`의 `h ≤ 16`은 너무 약합니다. G3처럼 정확한 h로 강화하세요.
- index 기반 fault 지정은 byte-offset으로 교체하세요.
- 96px `H` glyph 내부에서 좌표를 찾는 방식은 §5의 대안으로 교체하세요.

---

## 5. V* 독립계산과 고정 manifest

### 계산 방법

1. frozen 빌드에서 trace를 수집합니다. 빌드는 HEAD `7a4f200…`의 `page-support.ts` blob(SHA `6d6ff3a2…` 검증)을 별도 Vite alias나 server로 올린 것입니다. 기존 control(adaptive)과는 다른 세 번째 reference입니다.
2. 수집 항목은 다음과 같습니다.
   - 바깥 consumeVisits 호출 시퀀스(amount, tag)
   - leaf별 행 목록과 admission(resident, peak)
   - byteStart
   - L, C
   - 총 V_orig
3. 계산기(§3)로 Δ를 구해 `V* = V_orig + Σ dv`를 계산합니다.
4. cutoff offset은 호출 시퀀스를 변환해 얻습니다. 원래 행의 6개 호출 묶음을 grouped 묶음으로 바꾸고, T0–T3를 삽입합니다. pixel 호출은 그대로 둡니다.

### manifest 내용 (불변, 테스트가 해시 고정)

- source hash, 표 version, 계산기 소스 hash
- frozen trace hash
- chromium 버전과 플랫폼
- V_orig, Δ, V*, cutoff offset, 예상 그룹 시퀀스
- 리뷰어 승인 기록

### 금지 사항

- candidate 결과(`ok.visits−1`)로 값을 만드는 것
- candidate 결과로 manifest를 재생성하는 것

### 이 방법이 증명하는 범위

| 증명하는 것 | 증명하지 않는 것 |
|---|---|
| 구현이 **검토된 표**를 이 fixture와 이 플랫폼에서 정확히 지킨다 | 표의 단위값이 추상적으로 "충분"하다. 이는 정책 승인 사항입니다 |
| 청구가 작업 전에, 원자적으로 일어난다 (G6 cutoff) | 다른 fixture나 플랫폼의 V* |
| | 형제 불변 (R1 리뷰 근거) |

---

## 6. native 전제와 플랫폼 위험

### 각 fixture의 필요성

- **tall18 — 필수.** 8px `M`은 run이 16행보다 짧을 가능성이 높아 cap이 관측되지 않습니다.
- **gap, widthStep, intervening — 필수.** 저비용이고, 넘어선 읽기를 직접 막습니다.
- **capture 경계 — 보조.** 구조적으로 불가능한 경우입니다.

### 폰트 의존을 줄이는 대안 (권고)

`strokeText`에 매우 큰 `lineWidth`를 주면 glyph 윤곽 주위에 큰 불투명 영역이 생깁니다. 이 영역은 폰트 세부 형상에 거의 의존하지 않습니다.

- source-over이고 shadow가 없어 additive 조건을 만족합니다.
- 정수 Path2D rect clip을 그 내부에 두면 stripe와 union 장면을 만들 수 있습니다.
- 129개 이상의 동일 clip capture를 쓰면 parent mask가 곧 stripe가 되고, 모든 형제 leaf가 같은 tile을 받습니다.
- 전제는 테스트 시점에 독립 oracle로 확인합니다: clip 안의 모든 pixel alpha>0, parent mask가 기대 run과 같음, 계산기상 h16이 허용됨.
- 전제가 성립하지 않으면 `SETUP_PREMISE_ABSENT`로 **실패**시킵니다. skip하거나 좌표를 자동 조정하지 않습니다.

### Mac 고정값 강제의 위험

Mac의 비트맵 값이나 좌표를 Linux CI에 그대로 강제하면 두 가지 결과가 나옵니다. 허위 RED가 나거나, 누군가 값을 candidate에 맞춰 재조정하는 유인이 생깁니다.

**대안:** 기대값은 **같은 실행 안의 frozen 빌드 reference와 계산기**에서 만듭니다. Mac manifest 해시 대조는 플랫폼과 chromium이 일치할 때만 추가로 단언하고, 어떤 oracle을 썼는지 출력에 기록합니다. 불일치 플랫폼에서는 skip하지 않고 live frozen reference를 사용합니다.

기존 P11의 89248/89504/399/4240은 이미 플랫폼에 묶인 값으로 보입니다. 다만 범위 밖이므로 기록만 남깁니다.

---

## 7. 최종 판정

**GO_FOR_PRETESTS (조건부)**

진행 조건은 다음과 같습니다.

1. D1–D7과 §2 표(T0–T3 수치, 종료 비교의 귀속)를 계약으로 동결합니다.
2. frozen-source reference 빌드 경로를 추가하고 해시를 검증합니다.
3. G3–G9 adapter(event timeline, byte-offset fault, visit cutoff)를 만든 뒤, frozen 빌드에서 G4/G5/G7이 통과하고 원 P11은 RED임을 먼저 확인합니다.
4. 그 다음 단계에서만 구현 검토로 넘어갑니다.

현재 자료로는 제품 구현과 최종 검토 PASS를 승인하지 않습니다.
