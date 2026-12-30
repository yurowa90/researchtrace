// Evolved active-A expectations; historical raw2044 fixture and all non-resource assertions remain.
import assert from "node:assert/strict";
import test from "node:test";
import { assertTileSetup } from "../fixtures/record-extract/tile-setup.mjs";
import { createBackdropBrowserHarness } from "../fixtures/record-extract/backdrop-browser-harness.mjs";
const {
  run,
  evs,
  at,
  rows,
  ledger,
  afterReads,
  pool,
  successful,
  sameOutputs,
  strip,
  disposals,
  FIXTURE_SHA,
  CASES,
  LIMIT,
  PREMISE,
  SETUP,
  RED,
  leaseRows,
  activeAmount,
  pageBytesOf,
  classifyTail,
} = await createBackdropBrowserHarness();
const nativeControls = new Map();
test("control GREEN: six current-harness bare and instrumented native controls are paired", async (t) => {
  for (const [key, fixture] of Object.entries(CASES))
    await t.test(fixture.name, async () => {
      const bare = await run("bare", { pdf: key });
      successful(bare, SETUP, false);
      assert.deepEqual(bare.events, [], SETUP("bare source must have no observer events"));
      const observed = await run("baseline", { pdf: key });
      successful(observed, SETUP);
      for (const field of [
        "assessmentJSON",
        "layoutJSON",
        "glyphJSON",
        "frameHashes",
        "stats",
        "dims",
        "finalFrameVerified",
        "passes",
        "paintCount",
        "renders",
        "sourceUnchanged",
      ])
        assert.deepEqual(
          observed[field],
          bare[field],
          PREMISE(`same-harness observer perturbed ${field}`),
        );
      const setup = evs(observed, "run1-call");
      assert.equal(setup.length, 1, PREMISE("current-harness run1 missing"));
      assert.deepEqual(
        setup[0].candidateOrdinals,
        fixture.candidates,
        PREMISE("current-harness candidate schedule"),
      );
      assert.equal(
        setup[0].witnessGroups,
        fixture.witnessGroups,
        PREMISE("current-harness witness schedule"),
      );
      nativeControls.set(key, observed);
    });
});

let bA, cA;
test("T3a GREEN: setup/planner/sparse choices exact; success, native, source, read, cap parity", async () => {
  bA = nativeControls.get("a") ?? (await run("baseline"));
  assert.equal(
    bA.loaded,
    `baseline:${FIXTURE_SHA}`,
    PREMISE("baseline overlay not at real bridge id"),
  );
  successful(bA, SETUP);
  assert.deepEqual(
    evs(bA, "run1-call")[0]?.candidateOrdinals,
    CASES.a.candidates,
    PREMISE("A requires C633,C634"),
  );
  assert.equal(evs(bA, "run1-call")[0]?.witnessGroups, 0, PREMISE("A witness count"));
  const p = pool(bA),
    pageBytes = pageBytesOf(bA),
    s = at(bA, "run1-call");
  assert.equal(
    pageBytes,
    Math.ceil(bA.dims[0]) * Math.ceil(bA.dims[1]) * 4,
    PREMISE("charged pageBytes agrees with ceiled native raster dimensions"),
  );
  assert.equal(
    evs(bA, "cand-before").length,
    p.candidates,
    PREMISE("each candidate observed once"),
  );
  assert.equal(
    evs(bA, "support-create").length,
    1 + p.candidates,
    PREMISE("support = partition+candidates"),
  );
  assert.equal(
    p.reads - evs(bA, "p-charge-before")[0].reads,
    6 * pageBytes * p.candidates,
    PREMISE("6*pageBytes candidate read precharge"),
  );
  assert.equal(
    rows(bA).filter((e) => e.i > s && ledger(e) && e.bytes === p.P).length,
    1,
    PREMISE("baseline: one P-sized op after run1 (nominal release)"),
  );
  cA = await run("product");
  console.log(
    "BACKDROP_LEASE_PRODUCT",
    JSON.stringify({
      loaded: cA.loaded,
      productIsBaseline: cA.loaded === `product:${FIXTURE_SHA}`,
    }),
  );
  successful(cA, RED);
  assert.equal(cA.paintCount, bA.paintCount);
  const setup = (v) => v.events.slice(0, at(v, "run1-call")).map(strip);
  const prior = setup(bA),
    current = setup(cA);
  const isPoolRelease = (e) => e.type === "release" && e.bytes === p.P;
  assert.equal(prior.filter(isPoolRelease).length, 0);
  assert.equal(current.filter(isPoolRelease).length, 1);
  const refund = current.findIndex(isPoolRelease);
  assert.equal(current.findLastIndex(ledger), refund);
  assertTileSetup(prior, current.toSpliced(refund, 1), bA.paintCount);
  for (const type of ["p-nominal", "p-charge-before", "planner-workspace", "sparse-pool"])
    assert.deepEqual(evs(cA, type), evs(bA, type), RED(`${type} changed`));
  sameOutputs(cA, bA);
  for (const v of [bA, cA])
    assert.ok(
      evs(v, "reserve").every((e) => e.maxPeak === 128 * 2 ** 20),
      RED("ordinary cap changed"),
    );
  console.log(
    "BACKDROP_LEASE_PEAK",
    JSON.stringify({ baseline: bA.stats.peakBytes, product: cA.stats.peakBytes }),
  );
});

test("T3b RED: run1 inactive ledger exactly P lower, active gap2B, actual A lease per candidate", async () => {
  assert.ok(bA && cA, SETUP("controls unavailable"));
  const p = pool(bA),
    bs = at(bA, "run1-call"),
    bEnd = rows(bA).find(
      (e) => e.i > at(bA, "run1-end") && e.type === "release" && e.bytes === p.P,
    )?.i,
    cs = at(cA, "run1-call");
  assert.ok(bEnd, PREMISE("baseline post-run1 P release not found"));
  const pre = cA.events.slice(0, cs).filter(ledger).at(-1);
  assert.ok(
    pre?.type === "release" && pre.bytes === p.P,
    RED("inactive P not released immediately before run1"),
  );
  assert.equal(
    cA.events[cs].resident,
    bA.events[bs].resident - p.P,
    RED("run1 entry resident not P lower"),
  );
  const A = activeAmount(bA, p);
  const B = rows(bA).filter((e) => e.i > bs && ledger(e) && e.bytes !== p.P),
    C = rows(cA).filter(
      (e) => e.i > cs && ledger(e) && e.tag !== "backdrop-acquire" && e.tag !== "backdrop-refund",
    );
  assert.equal(C.length, B.length, RED("run1+ ledger sequence diverged"));
  let liveP = 0;
  const liveBefore = new Map();
  for (const e of rows(cA).filter((e) => e.i > cs)) {
    liveBefore.set(e.i, liveP);
    if (e.tag !== "backdrop-acquire" && e.tag !== "backdrop-refund") continue;
    assert.equal(e.bytes, A, RED("actual active acquire/refund must equal A"));
    if (e.type === "reserve") {
      assert.equal(liveP, 0, RED("overlapping P acquisition"));
      assert.equal(e.ok, true, RED("normal P acquisition denied"));
      assert.equal(e.held, 0, RED("P already held before acquisition"));
      liveP = A;
    } else {
      assert.equal(liveP, A, RED("A refund without successful acquisition"));
      assert.equal(e.held, 0, RED("close must detach before refund"));
      liveP = 0;
    }
  }
  assert.equal(liveP, 0, RED("terminal P not refunded"));
  B.forEach((b, k) => {
    const c = C[k];
    assert.deepEqual(
      [c.type, c.bytes, c.tag, c.obs, c.sup, c.reads],
      [b.type, b.bytes, b.tag, b.obs, b.sup, b.reads],
      RED(`ledger op ${k} differs`),
    );
    const expected = b.i < bEnd ? (liveBefore.get(c.i) ? p.P - A : p.P) : 0;
    assert.equal(
      b.resident - c.resident,
      expected,
      RED(`resident delta op ${k} ${b.type}/${b.tag ?? ""} != ${expected}`),
    );
  });
  const ops = leaseRows(cA).filter((e) => e.i > cs);
  const acq = ops.filter((e) => e.type === "reserve"),
    rel = ops.filter((e) => e.type === "release");
  assert.equal(acq.length, p.candidates, RED("one acquisition per candidate"));
  assert.equal(
    rel.length,
    p.candidates,
    RED("one refund per acquisition; no nominal post-run1 release"),
  );
  acq.forEach((a, k) => {
    assert.ok(a.ok && !a.obs && !a.sup, RED("acquire must precede helper creation"));
    assert.ok(a.i < rel[k].i && (acq[k + 1]?.i ?? Infinity) > rel[k].i, RED("leases overlap"));
    const between = cA.events.slice(a.i, rel[k].i);
    assert.ok(
      between.some((e) => e.type === "abo-dispose") &&
        between.some((e) => e.type === "support-dispose" && e.index > 0),
      RED("refund before both disposals"),
    );
    assert.ok(!rel[k].obs && !rel[k].sup, RED("refund while helper referenced"));
  });
  assert.ok(
    ops.every((e) => e.i < at(cA, "run1-end")),
    RED("P op after run1 (double close)"),
  );
});

test("T1 RED: inactive held P blocks a genuine after-read reserve; returned lease lets the page finish", async () => {
  const bC = nativeControls.get("c") ?? (await run("baseline", { pdf: "c" }));
  successful(bC, SETUP);
  const cC = await run("product", { pdf: "c" });
  successful(cC, SETUP);
  sameOutputs(cC, bC);
  assert.deepEqual(
    evs(bC, "run1-call")[0]?.candidateOrdinals,
    CASES.c.candidates,
    PREMISE("C requires C633"),
  );
  const p = pool(bC, 1),
    end = at(bC, "run1-end"),
    R = rows(bC);
  const cand = new Set(evs(bC, "cand-before").map((e) => e.paintId));
  const lastClose = Math.max(
    ...R.filter((e) => e.type === "after-backdrop-done" && cand.has(e.paintId)).map((e) => e.i),
  );
  const t0 = afterReads(bC).find(
    (e) =>
      e.i > lastClose && e.i < end && e.tagCand === false && e.nominalP === p.P && !e.obs && !e.sup,
  );
  assert.ok(t0, PREMISE("no inactive after-read after the last candidate close"));
  assert.equal(t0.paintId, 634, PREMISE("C requires trailing N634 after C633"));
  const needWin =
    Math.max(
      ...R.filter((e) => e.type === "reserve" && e.i >= t0.i && e.i < end).map(
        (e) => e.resident + e.bytes,
      ),
    ) - p.P;
  const cap = t0.resident + t0.bytes - 1;
  const bEnd = rows(bC).find((e) => e.i > end && e.type === "release" && e.bytes === p.P)?.i;
  assert.ok(bEnd !== undefined, PREMISE("C nominal P release boundary missing"));
  const needPost = Math.max(
    0,
    ...R.filter((e) => e.i > bEnd && e.type === "reserve").map((e) => e.resident + e.bytes),
  );
  const tailFits = Math.max(needWin, needPost) <= cap;
  assert.ok(cap < t0.maxPeak, PREMISE("T1 cap must only lower the original cap"));
  const opt = { pdf: "c", afterReadCap: { ordinal: t0.ordinal, cap } };
  const b = await run("baseline", opt);
  assert.equal(b.failure, LIMIT, PREMISE(`baseline did not reject at stage cap: ${b.failure}`));
  const denied = rows(b).filter((e) => e.type === "reserve" && !e.ok);
  assert.equal(denied.length, 1, PREMISE("baseline must deny exactly once"));
  const d = denied[0];
  assert.deepEqual(
    [d.tag, d.tagCand, d.bytes, d.resident, d.maxPeak, d.nominalP, d.obs, d.sup],
    ["after-read", false, t0.bytes, t0.resident, cap, p.P, false, false],
    PREMISE("denial is not oldP-held / no-active-helper after-read"),
  );
  assert.deepEqual(
    b.events.slice(0, d.i),
    bC.events.slice(0, t0.i),
    PREMISE("prefix before denial diverged"),
  );
  assert.equal(
    b.events.slice(d.i).filter((e) => e.type === "read-native").length,
    0,
    PREMISE("native read after denied reserve"),
  );
  console.log(
    "BACKDROP_LEASE_INACTIVE_STAGE",
    JSON.stringify({
      ordinal: t0.ordinal,
      bytes: t0.bytes,
      cap,
      needWin,
      needPost,
      tailFits,
      P: p.P,
    }),
  );
  const c = await run("product", opt);
  const r = afterReads(c)[t0.ordinal];
  assert.ok(r, RED("target after-read reserve not reached"));
  assert.deepEqual(
    [r.ok, r.resident, r.maxPeak],
    [true, t0.resident - p.P, cap],
    RED("stage reserve not from returned P"),
  );
  assert.ok(
    c.events.slice(r.i + 1).some((e) => e.type === "read-native" && e.tag === "after-read"),
    RED("admitted target did not execute native read"),
  );
  if (tailFits) {
    successful(c, RED);
    sameOutputs(c, bC);
  } else {
    console.log("T1_TAIL_UNFINISHABLE_AT_FIXED_CAP", JSON.stringify({ cap, needWin, needPost }));
    assert.equal(c.failure, LIMIT, RED("fixed-cap tail refusal classification"));
    const tailDenials = rows(c).filter((e) => e.type === "reserve" && !e.ok);
    assert.equal(tailDenials.length, 1, RED("one first tail denial expected"));
    const tail = tailDenials[0];
    assert.ok(
      tail.i > r.i && tail.bytes !== p.P && tail.resident + tail.bytes > cap,
      RED("failure is not a later non-P tail admission"),
    );
    assert.equal(c.issued, false, RED("unfinishable tail issued a result"));
  }
});

test("T2 active A: old active cap admitted, own one-short denied; setup P unchanged", async () => {
  assert.ok(bA, SETUP("control unavailable"));
  const p = pool(bA),
    A = activeAmount(bA, p),
    gap = p.P - A;
  const t = afterReads(bA).find((e) => e.tagCand && e.obs && e.sup && e.nominalP === p.P);
  assert.ok(t, PREMISE("active candidate after-read missing"));
  const oldCap = t.resident + t.bytes - 1;
  const b = await run("baseline", { afterReadCap: { ordinal: t.ordinal, cap: oldCap } });
  assert.equal(b.failure, LIMIT, PREMISE("raw2044 parent-cap refusal absent"));
  const d = rows(b).filter((e) => e.type === "reserve" && !e.ok);
  assert.equal(d.length, 1, PREMISE("one original active denial"));
  assert.deepEqual(
    [d[0].tag, d[0].tagCand, d[0].bytes, d[0].resident, d[0].obs, d[0].sup, d[0].nominalP],
    ["after-read", true, t.bytes, t.resident, true, true, p.P],
    PREMISE("original active denial shape"),
  );
  const c = await run("product", { afterReadCap: { ordinal: t.ordinal, cap: oldCap } });
  const admitted = afterReads(c)[t.ordinal];
  assert.ok(admitted, RED("old-cap target not reached"));
  assert.deepEqual(
    [admitted.ok, admitted.resident, admitted.bytes],
    [true, t.resident - gap, t.bytes],
    RED("A active reduction absent"),
  );
  classifyTail(c, admitted, oldCap, cA);
  const ownCap = t.resident - gap + t.bytes - 1;
  const short = await run("product", { afterReadCap: { ordinal: t.ordinal, cap: ownCap } });
  assert.equal(short.failure, LIMIT, RED("own active one-short must refuse"));
  const own = rows(short).filter((e) => e.type === "reserve" && !e.ok);
  assert.equal(own.length, 1, RED("one own active denial"));
  assert.deepEqual(
    [
      own[0].tag,
      own[0].tagCand,
      own[0].bytes,
      own[0].resident,
      own[0].maxPeak,
      own[0].obs,
      own[0].sup,
      own[0].nominalP,
    ],
    ["after-read", true, t.bytes, t.resident - gap, ownCap, true, true, p.P],
    RED("own shifted active denial shape"),
  );
  const bs = await run("baseline", { setupDeny: true }),
    cs = await run("product", { setupDeny: true });
  assert.equal(bs.failure, LIMIT, PREMISE("setup P denial missing"));
  assert.equal(cs.failure, bs.failure, RED("setup error changed"));
  assert.deepEqual(cs.events.map(strip), bs.events.map(strip), RED("setup denial parity"));
});

test("T5 RED: lease contract under acquire/dispose/main/abort faults", async (t) => {
  assert.ok(bA, SETUP("control unavailable"));
  const p = pool(bA),
    first = afterReads(bA).find((e) => e.tagCand),
    cand0 = evs(bA, "cand-before")[0];
  assert.ok(first && cand0, PREMISE("first candidate rows"));
  const A = activeAmount(bA, p),
    gap = p.P - A;
  const mains = {
    ok: {},
    resource: { afterReadCap: { ordinal: first.ordinal, cap: first.resident + first.bytes - 1 } },
    native: { nativeFault: true },
  };
  const cells = [];
  for (const [main, mo] of Object.entries(mains))
    for (const abo of [undefined, "error"])
      for (const sup of [undefined, "error"])
        if (main !== "ok" || abo || sup)
          cells.push({
            name: `${main}/abo:${abo ?? "ok"}/sup:${sup ?? "ok"}`,
            opt: { ...mo, aboDispose: abo, supportDispose: sup },
          });
  cells.push(
    { name: "ok/abo:undefined", opt: { aboDispose: "undefined" } },
    { name: "ok/abo:limit", opt: { aboDispose: "limit" } },
    { name: "resource/sup:limit", opt: { ...mains.resource, supportDispose: "limit" } },
    { name: "native/sup:undefined", opt: { ...mains.native, supportDispose: "undefined" } },
    { name: "abort-at-candidate", opt: { abortAtCand: 0 } },
    {
      name: "acquire-denied",
      opt: { candDeny: { ordinal: 0, cap: cand0.resident - 1 } },
      deny: true,
    },
  );
  const fired = (v, key) => v.events.some((e) => e.type === "fault" && e.key === key);
  for (const cell of cells)
    await t.test(cell.name, async () => {
      // Fault parity uses each version's OWN one-short debt, unlike same-cap capability N2.
      const productOpt = {
        ...cell.opt,
        ...(cell.opt.afterReadCap
          ? { afterReadCap: { ...cell.opt.afterReadCap, cap: cell.opt.afterReadCap.cap - gap } }
          : {}),
        ...(cell.deny ? { candDeny: { ordinal: 0, cap: cand0.resident - p.P + A - 1 } } : {}),
      };
      const b = await run("baseline", cell.opt),
        c = await run("product", productOpt);
      if (cell.opt.afterReadCap) {
        const br = afterReads(b)[first.ordinal],
          cr = afterReads(c)[first.ordinal];
        assert.equal(br?.ok, false, PREMISE("baseline own active one-short target absent"));
        assert.equal(cr?.ok, false, RED("product own active one-short target absent"));
        assert.deepEqual(
          [cr.resident, cr.bytes, cr.maxPeak],
          [br.resident - gap, br.bytes, br.maxPeak - gap],
          RED("relative one-short cap semantics"),
        );
      }
      if (cell.opt.afterReadCap || cell.deny)
        console.log(
          "T5_RELATIVE_FAULT_CAPS",
          JSON.stringify({
            cell: cell.name,
            baseline: cell.opt.afterReadCap?.cap ?? cell.opt.candDeny?.cap,
            product: productOpt.afterReadCap?.cap ?? productOpt.candDeny?.cap,
            semantics: "each-version-own-one-short; not same-fixed-cap capability",
          }),
        );
      assert.notEqual(b.failure, null, PREMISE("baseline fault did not fail the page"));
      if (cell.opt.aboDispose) assert.ok(fired(b, "abo"), PREMISE("abo dispose fault not reached"));
      if (cell.opt.supportDispose)
        assert.ok(fired(b, "support"), PREMISE("support dispose fault not reached"));
      if (cell.opt.nativeFault) assert.ok(fired(b, "native"), PREMISE("native fault not reached"));
      if (cell.opt.afterReadCap || cell.deny)
        assert.ok(
          b.events.some((e) => e.type === "reserve" && !e.ok),
          PREMISE("staged denial not reached"),
        );
      assert.equal(c.failure, b.failure, RED("public first-error precedence changed"));
      assert.equal(c.issued, false, RED("partial result issued"));
      const s = at(c, "run1-call");
      assert.ok(s >= 0, SETUP("run1 not reached"));
      const ops = leaseRows(c).filter((e) => e.i > s);
      for (const op of ops) assert.equal(op.bytes, A, RED("T5 actual A amount including denial"));
      if (cell.deny) {
        assert.deepEqual(
          ops.map((e) => [e.type, e.ok, e.obs, e.sup]),
          [["reserve", false, false, false]],
          RED("acquire must be denied before helper creation, refund 0"),
        );
        assert.equal(evs(c, "support-create").length, 1, RED("helper created without lease"));
        return;
      }
      const ready = evs(b, "constructors-returned").some((e) => e.paintId === cand0.paintId);
      const refund = ready && !cell.opt.aboDispose && !cell.opt.supportDispose;
      const closes = evs(c, "close-enter"),
        closeAt = closes.findIndex((e) => e.held === A);
      assert.ok(closeAt >= 0, RED("acquired lease never reached close"));
      const ce = closes[closeAt];
      assert.equal(ce.ready, ready, RED("ready must match both completed constructors"));
      if (ready) assert.deepEqual([ce.obs, ce.sup], [true, true], RED("ready close missing refs"));
      assert.ok(
        closes.slice(closeAt + 1).every((e) => e.held === 0 && e.ready === false),
        RED("late close retried detached held/ready"),
      );
      const acq = ops.filter((e) => e.type === "reserve"),
        rel = ops.filter((e) => e.type === "release");
      assert.deepEqual(
        acq.map((e) => e.ok),
        [true],
        RED("exactly one successful acquisition"),
      );
      assert.equal(
        rel.length,
        refund ? 1 : 0,
        RED(refund ? "proven close must refund P once" : "unproven disposal must not refund P"),
      );
      assert.deepEqual(disposals(c), disposals(b), RED("dispose attempts/order changed"));
      if (refund) {
        const between = c.events.slice(acq[0].i, rel[0].i);
        assert.ok(
          between.some((e) => e.type === "abo-dispose") &&
            between.some((e) => e.type === "support-dispose" && e.index > 0),
          RED("refund before both disposals"),
        );
      }
    });
});

test("T4 GREEN guard (stage B): both witness selectors and finish retain identical", async () => {
  const b = await run("baseline", { pdf: "b" });
  const wp = evs(b, "witness-pool")[0];
  if (b.failure || !wp?.groups)
    throw new Error(PREMISE(`stage B mode-2 page: failure=${b.failure} groups=${wp?.groups ?? 0}`));
  successful(b, SETUP);
  pool(b, CASES.b.minimumCandidates);
  assert.deepEqual(
    evs(b, "run1-call")[0]?.candidateOrdinals,
    CASES.b.candidates,
    PREMISE("B requires C12"),
  );
  assert.equal(wp.groups, 2, PREMISE("B requires two witness groups"));
  const W = (v) =>
    v.events
      .filter(
        (e) =>
          e.type === "witness-hint" ||
          e.type === "witness-select" ||
          (e.type === "reserve" && e.tag === "witness-retain"),
      )
      .map((e) => ({
        type: e.type,
        hint: e.finishExtraHint,
        limit: e.witnessFinishPeakLimit,
        selected: e.selectedFinishExtra,
        bytes: e.type === "reserve" ? e.bytes : undefined,
        ok: e.ok,
        obs: e.obs,
        sup: e.sup,
      }));
  assert.ok(
    W(b).some((e) => e.type === "witness-select"),
    PREMISE("selectPeakLimit not exercised"),
  );
  assert.ok(
    W(b).every((e) => !e.obs && !e.sup),
    PREMISE("witness callbacks not naturally idle"),
  );
  console.log(
    "BACKDROP_LEASE_WITNESS_STATES",
    JSON.stringify(W(b).map((e) => [e.type, e.obs || e.sup ? "active" : "inactive"])),
  );
  const c = await run("product", { pdf: "b" });
  successful(c, RED);
  sameOutputs(c, b);
  assert.deepEqual(W(c), W(b), RED("witness hint/selection/retain drifted"));
  const s = at(b, "run1-call"),
    e1 = at(b, "run1-end");
  const cap = Math.max(
    ...rows(b)
      .filter((e) => e.type === "reserve" && e.i > s && e.i < e1 && e.tag !== "witness-retain")
      .map((e) => e.resident + e.bytes),
  );
  const bound = Math.min(wp.witnessPeakLimit, 128 * 2 ** 20 - wp.witnessPeakLimit);
  const hint = evs(b, "witness-hint")[0];
  if (!(cap - hint.resident < bound))
    throw new Error(PREMISE(`headroom cannot bind hint (${cap - hint.resident}>=${bound})`));
  const opt = { pdf: "b", run1Cap: cap };
  const bl = await run("baseline", opt);
  assert.ok(
    evs(bl, "witness-hint")[0]?.finishExtraHint < bound,
    PREMISE("hint not headroom-bound"),
  );
  const cl = await run("product", opt);
  assert.deepEqual(
    W(cl).slice(0, W(bl).length),
    W(bl),
    RED("reached witness selection prefix drifted"),
  );
  if (!bl.failure) {
    successful(cl, RED);
    sameOutputs(cl, bl);
    assert.deepEqual(W(cl), W(bl), RED("headroom-bound witness selection drifted (unshadowed P)"));
  } else {
    console.log(
      "T4_FINAL_NOT_COMPARABLE",
      JSON.stringify({ baseline: bl.failure, product: cl.failure, cap }),
    );
    assert.equal(bl.issued, false, PREMISE("failed baseline issued a result"));
  }
});

test("P0 GREEN: existing native2022 no-candidate control keeps source/native/result/read parity", async () => {
  const b = await run("baseline", { pdf: "p0" });
  successful(b, SETUP);
  const setup = evs(b, "run1-call");
  assert.equal(setup.length, 1, PREMISE("P0 run1 not reached"));
  assert.deepEqual(setup[0].candidateOrdinals, [], PREMISE("P0 unexpectedly has candidates"));
  assert.equal(setup[0].nominalP, 0, PREMISE("P0 nominalP must be zero"));
  assert.equal(evs(b, "p-nominal").length, 0, PREMISE("P0 selected a backdrop pool"));
  const c = await run("product", { pdf: "p0" });
  successful(c, RED);
  sameOutputs(c, b);
  assert.deepEqual(c.events.map(strip), b.events.map(strip), RED("P0 ledger changed"));
  assert.ok(
    evs(c, "close-enter").every((e) => !(e.held > 0)),
    RED("P0 must never hold P"),
  );
});

// Real helper constructor paths plus injected cleanup failure; not a natural leak/RSS claim.
test("T6 RED: actual constructor-unready lease is stranded and never refunded", async (t) => {
  const baseline = bA ?? nativeControls.get("a") ?? (await run("baseline"));
  successful(baseline, SETUP);
  const p = pool(baseline),
    A = activeAmount(baseline, p);
  const cells = [
    [
      "support partial alloc + release fail",
      { ctor: "support", site: "support-alloc", kind: "error", stuck: true },
      false,
    ],
    [
      "support partial alloc + release fail, throw undefined",
      { ctor: "support", site: "support-alloc", kind: "undefined", stuck: true },
      false,
    ],
    [
      "ABO scratch + release fail, support ok",
      { ctor: "abo", site: "abo-scratch", kind: "error", stuck: true },
      true,
    ],
    [
      "ABO pre-allocation failure, support ok",
      { ctor: "abo", site: "abo-entry", kind: "error" },
      true,
    ],
  ];
  for (const [name, f, sup] of cells)
    await t.test(name, async () => {
      const b = await run("baseline", { ctorFault: f });
      const c = await run("product", { ctorFault: f });
      for (const v of [b, c]) {
        assert.ok(
          v.events.some((e) => e.type === "fault" && e.key === `ctor-${f.site}`),
          PREMISE("constructor fault not reached"),
        );
        if (f.stuck) {
          assert.ok(
            v.events.some((e) => e.type === "release-fault"),
            PREMISE("cleanup release fault not reached"),
          );
          assert.ok(
            v.stuckLive.length && v.stuckLive.every(Boolean),
            PREMISE("faulted canvas not left positive-size"),
          );
        }
        assert.equal(evs(v, "support-create").length, sup ? 2 : 1, PREMISE("constructor outcome"));
      }
      assert.notEqual(b.failure, null, PREMISE("baseline constructor fault did not fail"));
      assert.equal(
        rows(b).filter((e) => e.i > at(b, "run1-call") && ledger(e) && e.bytes === p.P).length,
        0,
        PREMISE("baseline failure unexpectedly released nominal P"),
      );
      assert.equal(c.failure, b.failure, RED("constructor failure classification changed"));
      assert.equal(c.issued, false, RED("constructor fault issued partial result"));
      assert.deepEqual(
        disposals(c),
        disposals(b),
        RED("constructor dispose attempts/order changed"),
      );
      assert.equal(
        evs(c, "cand-before").length,
        evs(b, "cand-before").length,
        RED("post-fault candidate progression changed RP-H"),
      );
      const start = at(c, "run1-call");
      assert.deepEqual(
        leaseRows(c)
          .filter((e) => e.i > start)
          .map((e) => [e.type, e.ok, e.bytes]),
        [["reserve", true, A]],
        RED("unready lease must acquire once and never refund"),
      );
      const closes = evs(c, "close-enter"),
        k = closes.findIndex((e) => e.held === A);
      assert.ok(k >= 0, RED("held unready lease never closed"));
      assert.deepEqual(
        [closes[k].ready, closes[k].obs, closes[k].sup],
        [false, false, sup],
        RED("unready close refs"),
      );
      assert.ok(
        closes.slice(k + 1).every((e) => e.held === 0 && e.ready === false),
        RED("retry saw held/ready"),
      );
    });
});
