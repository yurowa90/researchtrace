# Backdrop P lease, design repair round 1 of 2

No tools were run and no files were edited. Everything below that is not traced to an excerpt line is a design claim and still needs root to run it.

## 1. Verdict

| Item | Decision |
|---|---|
| Initial close (`if (held) release(held)`) | **Retracted. NO-GO.** It refunds an unready lease, as the root VM counterexample shows. My compatibility line "failed creation … refunds at terminal close" was wrong. |
| Revised close (readiness and fallthrough) | **GO for pinning the pretests.** ABO normal-return safety is verified from the excerpts. Support normal-return safety is **open** (RP-S1 below). |
| BP9 shadow-debit fix in `retainBytes` | **Dropped.** The audit found no LIMIT→fallback-success path. Corrected wording: native/glyph wrappers can catch and continue the native call, but they latch the failure. No path turns a bridge LIMIT into a successful page. |
| Initial claim "PDF A groupPool probably 0" | Retracted. It was unsupported. |
| Product implementation | **NO-GO until §5 passes.** |

## 2. Revised algorithm

This is a sketch for `two-pass-pixel-bridge.ts`. Everything not shown here is unchanged from the initial design: the window, `release(backdropPool)` before run1, the post-run1 `backdropWindow = false; backdropPool = 0;`, and the precharge.

**State, at `:484`:**
```ts
      let backdropPool = 0;
      let backdropHeld = 0; // live candidate lease: 0 or backdropPool
      let backdropReady = false; // both constructors returned for the held lease
      let backdropWindow = false; // original code would still hold nominal P
```

**Close, at `:488`.** The original try/finally is kept verbatim. No catch is added.
```ts
      const closeBackdrop = () => {
        // Detach before any external call: a throwing or repeated close cannot refund.
        const held = backdropHeld,
          ready = backdropReady;
        backdropHeld = 0;
        backdropReady = false;
        try {
          backdropObservation?.dispose();
        } finally {
          backdropObservation = undefined;
          backdropSupport?.dispose();
          backdropSupport = undefined;
        }
        if (held && ready) release(held);
      };
```

**Shadow.** This is unchanged from the initial design and is used only by the `:1353` and `:1371` selectors:
```ts
      const selectionResident = () =>
        resident + (backdropWindow && !backdropHeld ? backdropPool : 0);
```

**Acquire, at `:958–998`:**
```ts
            if (pass === 1 && backdropCandidates.has(source.paintId)) {
              if (backdropObservation || backdropSupport || !backdropPool || backdropHeld || !backdropWindow)
                reject();
              backdropReady = false;
              reserve(backdropPool);
              backdropHeld = backdropPool;
              // Use this pass's exact token/context, never rebind a pass-zero receipt.
              backdropSupport = observePageSupport({ /* unchanged */ });
              /* unchanged validation loop with reject() */
              backdropObservation = beginActualBackdropObservation({ /* unchanged */ });
              backdropReady = true;
            }
```

`backdropReady` is left out of the guard. It can only be true while `backdropObservation` is set, and only close clears that, so the existing `backdropObservation` check already covers it. The explicit reset before `reserve` is the required per-lease reset.

## 3. State and cleanup proof

**L1, readiness.**
- `backdropReady = true` has exactly one assignment site. It is the statement immediately after the ABO assignment, in the same synchronous block, and comes after the reset, the acquisition, support construction, and validation.
- Close and acquire both reset it.
- So `held && ready` at close means this held lease's support **and** ABO constructors both returned normally.
- Any throw in support construction, validation `reject()`, or ABO construction leaves `ready = false`. That holds for an `undefined` throw and for a LIMIT at `:2117` before allocation. An absent object is never read as ready.

**L2, refund requires disposal fallthrough.** The refund statement comes after a try/finally with no catch. Any throw from either `dispose`, including `throw undefined`, skips it. Error identity and finally-override are the same as the original `:488–496`, because the body is byte-identical apart from the prefix and the last line.

**L3, no late refund.** `held` and `ready` are detached before the first external call. Every later close, including the outer-finally retry at `:3083`, sees `held = 0`, so a stranded lease stays stranded.

**L4, normal return leaves no internal native obligation.**
- **ABO: verified from the excerpts.**
  - `scratches.add` appears only at `:2221`, inside `replay`.
  - `replay` is called only at `:2268–2269`, inside the constructor try.
  - A normal return requires each replay's finally `:2259–2260` to complete. If `release` throws there, it overrides the error and propagates to `:2271`, so the constructor does not return normally.
  - Therefore `scratches` is empty at return.
  - `finish` (`:2277–2380`) never calls `surface` or `replay`.
- **Support: OPEN (RP-S1, RP-S2).**
  - `free` (`:960–966`) propagates a `release` throw.
  - The only swallowing shown is in the error-path catch `:1608–1614`.
  - Not shown: `raster`'s free site and `close()` at `:1598`.
  - If any normal-return path swallows a surface-release failure, `ready` does not prove release, and the design goes back to **NO-GO** for round 2.

**Paired invariant.** On baseline-success paths, every close has `ready = true`, so the initial invariant holds unchanged: `R_n = R_o − P·[window ∧ held=0]`. A strand happens only on failing pages. When it does, `held` drops to 0 but the debt stays, so `R_n = R_o`, which still satisfies admission monotonicity. Known cost: after a strand the shadow overcounts by P, which only shrinks a selector value, and only on an already-failing page.

**Open unknowns**

| ID | Question | How it is resolved |
|---|---|---|
| RP-S1 | Does the support normal-return path swallow any `free`/`release` throw? Check the body between the first `allocate` and `return result`, including `close()` at `:1598`. | Root static grep plus line excerpt |
| RP-S2 | Are all support `allocate` call sites inside the constructor body, so nothing allocates after return? | Root static grep |
| RP-H | After `before()` throws, can a later candidate `before()` still run? The baseline guard would pass (refs absent), while the product rejects on `held`. | `:805` `hooksAlive` excerpt, plus the T6 `cand-before` parity assertion |
| RP-P | Consumers of `peakBytes` (carried over from the initial design) | Root static grep |

## 4. Patches to the initial test

### Baseline harness corrections

These change only the harness. No product code changes, and the bridge SHA stays `2044…`. Root commits them separately and labels them `harness`.

**(a) Replace the inline PDFs.** Delete `pdf()`, `STROKES`, and the `PDFS` builder. Add:
```js
// Root-verified public fixtures; metadata: docs/P8_BACKDROP_PUBLIC_NATIVE_CONTROLS_20261027.json
const FIXTURE_DIR = resolve(root, "ROOT_PIN_FIXTURE_DIR");
const PDFS = {
  A: { file: "synthetic-marker-observation-cell-neighbor-up.pdf", page: 2, sourceRules: true,
       sha: "c0aa6784c87de100f75fe17c37b2d25e85bea0720d6d0f80a4654751ad8fa340" },
  B: { file: "synthetic-mode2-marker-minimal-normal.pdf", page: 1, sourceRules: true,
       sha: "79b18c839e08b808b07c416cfadb8b071efb1e18c12a56a35a441491e96ac870" },
  C: { file: "synthetic-marker-observation-global-future-glyph.pdf", page: 2, sourceRules: true,
       sha: "3ff837d31129e5d4e55dc5e5fd034cceae2f55185ebfd475a2ab0c588536b417" },
  P0: { file: "synthetic-native-2022.pdf", page: 1, sourceRules: undefined,
        sha: "45e667125973f594c9797da06cbd9577ecb10fd4bbb2836673c2dddaad7c2e5f" },
};
```

In `before()`, load and check each fixture:
```js
for (const f of Object.values(PDFS)) {
  f.bytes = await readFile(resolve(FIXTURE_DIR, f.file)).catch(() => {
    throw new Error(SETUP(`fixture missing ${f.file}`));
  });
  if (sha(f.bytes) !== f.sha) throw new Error(SETUP(`fixture SHA ${f.file}`));
}
```

In `run()`, select the fixture and pass its page and source rules into the page:
- `const fx = PDFS[opt.pdf ?? "A"];`
- route body: `fx.bytes`
- `page.evaluate(..., { ...opt, page: fx.page, sourceRules: fx.sourceRules })`

Inside the page:
- `getPage(opt.page)`
- `collectPageStructure(..., { page: opt.page, ... })`

**(b) Canonical harness.** Bridge creation already precedes `getDocument` and font loading, so keep that. I do not have the text of probe `e2efa58a…`. Mark two splice points:
- `// ROOT_SPLICE: createPixelRegionBudget(...) exactly as probe e2efa58a…`
- `sourceRules: opt.sourceRules` at the probe's exact option site

Gate: `grep ROOT_SPLICE` returns nothing, and the spliced lines match the probe byte for byte.

**(c) Native tracking.** Set `tracked = ["fillText"]`, add a comment saying geometry calls (fill/stroke) are not separately logged, and note that engine source and frame proof are unchanged.

### Test-logic patches

**(d) Lease state for instrumentation.** In `BRIDGE_PATCHES`, keep `STATE` as it is. Add:
```js
const LEASE = `held: typeof backdropHeld === "number" ? backdropHeld : null,
  ready: typeof backdropReady === "boolean" ? backdropReady : null,
  win: typeof backdropWindow === "boolean" ? backdropWindow : null`;
```
- `cand-before`: change to `{ type: "cand-before", ..., ${STATE}, ${LEASE} }` and add `${G}.__BL_CTOR__ = undefined;`.
- New anchors:
  ```js
  ["      const closeBackdrop = () => {",
   `      const closeBackdrop = () => {\n        __blE({ type: "close-enter", ${STATE}, ${LEASE} });`],
  ["              backdropSupport = observePageSupport({",
   `              ${G}.__BL_CTOR__ = "support";\n              backdropSupport = observePageSupport({`],
  ["              backdropObservation = beginActualBackdropObservation({",
   `              ${G}.__BL_CTOR__ = "abo";\n              backdropObservation = beginActualBackdropObservation({`],
  ```
- Add `const strip = ({ held, ready, win, ...e }) => e;`. Cross-variant event `deepEqual` (T2 setupDeny, P0) compares `events.map(strip)`.

**(e) Candidate minimum.** Change to `function pool(v, min = 2)` and assert `p[0].candidates >= min`. Fixture A keeps `min = 2`, and the 2-candidate cadence assertion is not relaxed.

**(f) T3a, T3b, T2, T5 on A (the default fixture).**
- T5: move `disposals` to module scope.
- In refund cells, add:
  ```js
  const ce = evs(c, "close-enter").find((e) => e.held === p.P);
  assert.deepEqual([ce.ready, ce.obs, ce.sup], [true, true, true], RED("refund close not ready/both refs"));
  ```
- In non-refund dispose cells, assert the same `ready = true` (strand caused by disposal, not readiness). Also assert that every later `close-enter` has `held = 0`.

**(g) T1 on C, with `min = 1`, and the fixed cap separated.**
- Compute `bC` and `cC` with `{ pdf: "C" }` at the normal cap, and require `successful` plus `sameOutputs(cC, bC)`. This is the normal-cap full-native control.
- Choose `t0` after the last candidate close, as now.
- Compute need over two ranges:
  ```js
  const needWin = max(R[t0..run1-end] resident+bytes) - p.P;
  const needPost = max(R[bEnd..] resident+bytes); // equal in both variants
  const tailFits = Math.max(needWin, needPost) <= cap;
  ```
- The premise check becomes only `cap < t0.maxPeak`.
- **Target admission (RED):** `afterReads(c)[t0.ordinal]` must be `{ ok: true, resident: t0.resident - P, maxPeak: cap }`.
- **Final success:**
  - If `tailFits`: require `c.failure === null`, `successful`, and `sameOutputs(c, bC)`.
  - Otherwise: log `T1_TAIL_UNFINISHABLE_AT_FIXED_CAP`. Require `c.failure === LIMIT` with the first denial after `t0`, `bytes !== P`, and `resident + bytes > cap`.
  - In the unfinishable case, do **not** report final success, and **never** raise or restore the cap.

**(h) T4 on B, with `pool(b, 1)`.**
- Natural-idle premise:
  ```js
  assert.ok(W(b).every((e) => !e.obs && !e.sup), PREMISE("witness callbacks not idle"));
  ```
- At the lowered `run1Cap`, the target is `W(cl)` starting with `W(bl)` for the rows `bl` reached, plus the hint being headroom-bound.
- If `bl` succeeds: require `cl` success, `sameOutputs`, and full `W` equality.
- If `bl` fails: report `T4_FINAL_NOT_COMPARABLE`, with no pass claim. Rely on the normal-cap B control (the existing first half of T4).

**(i) New test P0 (GREEN control).**
- `{ pdf: "P0" }`, so `sourceRules` is undefined.
- Premise: `nominalP === 0`.
- Require `successful`, `sameOutputs`, and `events.map(strip)` identical between variants.
- Require that no `close-enter` row has `held > 0`.

**Classification rule.** A test that ends in SETUP_FAIL, MISSING_PREMISE, or MISSING_ANCHOR is neither a pass nor a RED. The public 6-control PASS is regression evidence only, not evidence of lease capability.

## 5. New constructor-unready fault tests

### T6: actual native (overlay seams in the real page-support, in real Chromium)

**`SUPPORT_PATCHES` additions:**
```js
["function release(context: CanvasRenderingContext2D): void {\n  context.canvas.width",
 `function release(context: CanvasRenderingContext2D): void {\n  ${G}.__BL_REL__?.(context);\n  context.canvas.width`],
["      const context = surface(owner.value, width, height);\n      surfaces.add(context);",
 `      const context = surface(owner.value, width, height);\n      surfaces.add(context);\n      ${G}.__BL_CTORFAULT__?.("support-alloc", context);`],
["    const target = surface(owner, width, height);\n    scratches.add(target);",
 `    const target = surface(owner, width, height);\n    scratches.add(target);\n    ${G}.__BL_CTORFAULT__?.("abo-scratch", target);`],
["  const scratches = new Set<CanvasRenderingContext2D>();",
 `  const scratches = new Set<CanvasRenderingContext2D>();\n  ${G}.__BL_CTORFAULT__?.("abo-entry");`],
```

**Page-side hooks.** Add `"CTOR", "CTORFAULT", "REL"` to the cleanup key list.
```js
const marked = new WeakSet(), stuck = [];
g.__BL_CTORFAULT__ = (site, ctx) => {
  const f = opt.ctorFault;
  if (!f || f.site !== site || g.__BL_CTOR__ !== f.ctor) return;
  if (ctx && f.stuck) { marked.add(ctx); stuck.push(ctx.canvas); }
  fault(`ctor-${site}`, f.kind);
};
g.__BL_REL__ = (ctx) => {
  if (marked.has(ctx)) { events.push({ type: "release-fault" }); throw new Error("PUBLIC_RELEASE_FAULT"); }
};
// after observePage settles, before harness cleanup:
result.stuckLive = stuck.map((cv) => cv.width > 0 && cv.height > 0);
for (const cv of stuck) cv.width = cv.height = 0; // harness-side cleanup only
```

**Test, on A:**
```js
test("T6 RED: unready lease (constructor threw) is stranded, never refunded", async (t) => {
  const p = pool(bA);
  const cells = [
    ["support partial alloc + release fail", { ctor: "support", site: "support-alloc", kind: "error", stuck: true }, false],
    ["support partial alloc + release fail, throw undefined", { ctor: "support", site: "support-alloc", kind: "undefined", stuck: true }, false],
    ["ABO scratch + release fail, support ok", { ctor: "abo", site: "abo-scratch", kind: "error", stuck: true }, true],
    ["ABO pre-allocation failure, support ok", { ctor: "abo", site: "abo-entry", kind: "error" }, true],
  ];
  for (const [name, f, sup] of cells) await t.test(name, async () => {
    const b = await run("baseline", { ctorFault: f }), c = await run("product", { ctorFault: f });
    for (const v of [b, c]) {
      assert.ok(v.events.some((e) => e.type === "fault" && e.key === `ctor-${f.site}`), PREMISE("ctor fault not reached"));
      if (f.stuck) {
        assert.ok(v.events.some((e) => e.type === "release-fault"), PREMISE("cleanup release fault not reached"));
        assert.ok(v.stuckLive.length && v.stuckLive.every(Boolean), PREMISE("faulted canvas not left positive-size"));
      }
      assert.equal(evs(v, "support-create").length, sup ? 2 : 1, PREMISE("constructor outcome"));
    }
    assert.notEqual(b.failure, null, PREMISE("baseline did not fail"));
    assert.equal(
      rows(b).filter((e) => e.i > at(b, "run1-call") && ledger(e) && e.bytes === p.P).length, 0,
      PREMISE("baseline released nominal P on failure path"));
    assert.equal(c.failure, b.failure, RED("failure classification changed"));
    assert.equal(c.issued, false, RED("partial result"));
    assert.deepEqual(disposals(c), disposals(b), RED("dispose attempts/order changed"));
    assert.equal(evs(c, "cand-before").length, evs(b, "cand-before").length, RED("post-fault candidate progression changed (RP-H)"));
    const s = at(c, "run1-call");
    assert.deepEqual(
      rows(c).filter((e) => e.i > s && ledger(e) && e.bytes === p.P).map((e) => [e.type, e.ok]),
      [["reserve", true]], RED("unready lease must be acquired once and never refunded"));
    const closes = evs(c, "close-enter"), k = closes.findIndex((e) => e.held === p.P);
    assert.ok(k >= 0, RED("held lease never closed"));
    assert.deepEqual([closes[k].ready, closes[k].obs, closes[k].sup], [false, false, sup], RED("close readiness/refs"));
    assert.ok(closes.slice(k + 1).every((e) => e.held === 0 && e.ready === false), RED("retry saw held/ready"));
  });
});
```

**Evidence boundary.**
- T6 runs the real helper code paths with injected throws.
- `stuckLive` shows that the real canvas dimensions stayed positive, using harness-held references.
- It is **not** a natural native leak, nor a heap/RSS/GC measurement.
- It proves that the counterexample state is reachable through the real call graph.
- Validation-`reject()` between the two constructors is not forced natively, because doing so would need a forged receipt. It is covered by the VM test plus the single-site pin P8.

### Source-body VM test: `tests/fixtures/record-extract/backdrop-lease-source-body.vm.mjs`

This extracts by brace-match the `const closeBackdrop = () => {…};` text from **both** the baseline fixture `2044…` and the product bridge, plus the product `selectionResident` statement. It requires exactly one occurrence of each, otherwise SETUP. It runs every body in the same VM harness:

- **Harness context:** `P = 80`, `resident = 180`, `release` recorder, `backdropHeld` / `backdropReady` / `backdropWindow` / `backdropPool` declared (unused by the baseline body), and dispose stubs that do one of: return normally, throw sentinel `E_obs` / `E_sup`, or `throw undefined`. Each scenario closes twice.
- **Matrix:** `(held ∈ {80, 0}) × (ready ∈ {true, false}) × (obs ∈ {absent, ok, E, undef}) × (sup ∈ {absent, ok, E, undef})`. Skip `ready = true` with absent refs; that state is unreachable by L1 and is documented, not asserted.
- **Assertions:**
  - Baseline and product produce identical `{threw, thrown identity (E_obs | E_sup | undefined), dispose call order}` on both closes, including obs-E plus sup-E giving `E_sup` (override).
  - Baseline releases are always `[]`.
  - Product releases are `[80]` only for `held = 80 ∧ ready ∧` no throw. Otherwise `[]`.
  - The second close never releases.
  - The root counterexample (unready, absent refs, live) gives `[]`.
- **`selectionResident`:**
  - active (`held = 80`, window) → `resident`
  - inactive (`held = 0`, window) → `resident + 80`
  - post-window → `resident`
  - stranded → `resident + 80` (the documented overcount)

  This is the **only** test of the active-selector branch. The natural native selectors are idle (T4), and no test forces an unreachable native reorder.

## 6. Implementation gate (ordered; no deployment)

1. **Harness commit, separate.** Patches (a)–(c) plus the fixture/probe pins. Product unchanged, bridge SHA `2044…`. Root reruns P0 and the 6 controls on baseline-as-product, and all must PASS.

2. **Static pins answered** in a frozen doc with line excerpts:
   - RP-S1 and RP-S2. Any swallow means NO-GO and round 2.
   - RP-H and RP-P.

3. **Predicates pinned before implementation, commit, Opus final review, and CI.** Record these exact lines in the doc, and have the VM test assert them verbatim post-implementation:
   - P1–P3: the three `let` declarations
   - P4: the four detach lines
   - P5: `if (held && ready) release(held);`
   - P6: the widened guard
   - P7: `backdropReady = false;` / `reserve(backdropPool);` / `backdropHeld = backdropPool;`
   - P8: `backdropReady = true;` as the next statement after the ABO assignment
   - P9: `selectionResident`
   - No other `backdropReady = true` may exist (count = 1).

4. **Pretest run on the unchanged product.** Expected:

   | Test | Expected result |
   |---|---|
   | T3a, T2, T4, P0 | GREEN |
   | T3b | RED: no pre-run1 release |
   | T1 | target RED |
   | T5 refund/ready cells | RED: no acquisition |
   | T6 | RED: no acquisition, failures equal |
   | VM | P9 absent, reported as `PREDICATE_ABSENT_PRE_IMPL` (not a pass); ready-refund scenario RED |

   Any other SETUP_FAIL, MISSING_PREMISE, or MISSING_ANCHOR blocks implementation.

5. **Implement** only §2, with no helper changes. All tests must be GREEN. Fixed-cap T1/T4 tails go only through the separated paths in §4(g)/(h). Caps are never raised or restored. Rerun P0 and the 6 controls as regression only.

6. **Opus round-2 review** of the actual diff, then CI. There is no further round; escalate if anything fails.
