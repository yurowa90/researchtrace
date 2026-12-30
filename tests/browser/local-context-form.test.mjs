// Public synthetic component contracts only. Chief runs browsers outside the sandbox.
// No copied application, operational server, PDF reader, private files, or form-helper oracle.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, transformWithOxc } from "vite";
import react from "@vitejs/plugin-react";
import { chromium } from "playwright";
import "../register.mjs";
import { semanticRawFixture } from "../fixtures/record-extract/local-semantic-corpus.mjs";
const { localFiveContextFixture } =
  await import("../fixtures/record-extract/local-five-context-corpus.mjs");
const { adaptLocalKordoc } = await import("../../lib/trace/record-extract/local-candidate.ts");
const { analyzeLocalJointDraft } =
  await import("../../lib/trace/record-extract/local-joint-analysis-store.ts");

const root = fileURLToPath(new URL("../../", import.meta.url));
const scope = { viewerId: "synthetic-local-viewer", studentId: "synthetic-local-student" };
const kinds = ["grade", "attendance", "narrative", "narrativeJoint", "narrativeLinks"];
// Handwritten expectations, independent of the future context-form implementation.
const GRADE = '{"curriculum":2022,"tableKinds":{"p1-b2":"main","p1-b3":"liberal"}}';
const GRADE_UNKNOWN = '{"curriculum":null,"tableKinds":{"p1-b2":"main","p1-b3":"liberal"}}';
const ATTENDANCE = '{"tableKinds":{"p1-b5":"attendance"}}';
const GRADE_START = '{"curriculum":null,"tableKinds":{}}';
const ATTENDANCE_START = '{"tableKinds":{}}';
const entry = "/@public-local-context-entry.jsx";
const virtualEntry = "\0public-local-context-entry.jsx";
const entryCode = [
  'import React, { useEffect, useState } from "react";',
  'import { createRoot } from "react-dom/client";',
  'import { LocalCandidateReview } from "/app/school/local-candidate-review.tsx";',
  "function Page() {",
  " const [ready,setReady]=useState(false); useEffect(()=>{",
  "   if (!globalThis.__contextStrictMode) {setReady(true);return;}",
  '   globalThis.__contextStrictLife.push("setup");',
  '   const status=document.querySelector("[data-local-scope-ready]");',
  '   status.dataset.localScopeReady="true";status.textContent="true";',
  '   return ()=>globalThis.__contextStrictLife.push("cleanup");',
  " },[]);",
  ' const [viewerId,setViewerId]=useState("synthetic-local-viewer");',
  ' const [studentId,setStudentId]=useState("synthetic-local-student");',
  " return <main><output data-local-scope-ready={ready}>{String(ready)}</output>",
  ' <button onClick={()=>setStudentId("synthetic-local-student")}>가상 학생 A</button>',
  ' <button onClick={()=>setStudentId("synthetic-local-student-b")}>가상 학생 B</button>',
  ' <button onClick={()=>setViewerId("synthetic-local-viewer")}>가상 검수자 A</button>',
  ' <button onClick={()=>setViewerId("synthetic-local-viewer-b")}>가상 검수자 B</button>',
  " <LocalCandidateReview viewerId={viewerId} studentId={studentId}/></main>;",
  "}",
  'createRoot(document.getElementById("root")).render(globalThis.__contextStrictMode ? <React.StrictMode><Page/></React.StrictMode> : <Page/>);',
].join("\n");
let server, browser, origin, cache;

before(async () => {
  cache = await mkdtemp(resolve(tmpdir(), "trace-public-local-context-"));
  server = await createServer({
    configFile: false,
    envFile: false,
    root,
    cacheDir: cache,
    optimizeDeps: {
      noDiscovery: true,
      include: ["react", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime"],
    },
    resolve: { alias: { "@": root } },
    logLevel: "error",
    server: {
      host: "127.0.0.1",
      port: 0,
      fs: { strict: true, allow: [root, cache, await realpath(resolve(root, "node_modules"))] },
    },
    plugins: [
      react(),
      {
        name: "public-local-context-component-mount",
        resolveId(id) {
          if (id === entry) return virtualEntry;
        },
        async load(id) {
          if (id === virtualEntry)
            return (
              await transformWithOxc(entryCode, "public-entry.jsx", {
                lang: "jsx",
                sourceType: "module",
                jsx: { runtime: "automatic" },
              })
            ).code;
        },
        configureServer(vite) {
          vite.middlewares.use((req, res, next) => {
            if (req.url !== "/") return next();
            const html =
              '<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>가상 로컬 설정</title></head><body><div id="root"></div><script type="module" src="' +
              entry +
              '"></script></body></html>';
            vite
              .transformIndexHtml("/", html)
              .then((value) => {
                res.setHeader("Content-Type", "text/html");
                res.end(value);
              })
              .catch(next);
          });
        },
      },
    ],
  });
  await server.listen();
  origin = server.resolvedUrls.local[0];
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  await browser?.close();
  await server?.close();
  if (cache) await rm(cache, { recursive: true, force: true });
});

function appendAttendance(data) {
  const pageNumber = data.pageCount;
  const cell = (text = "", rowSpan = 1, colSpan = 1) => ({ text, rowSpan, colSpan });
  const top = Array.from({ length: 15 }, () => cell());
  top[0] = cell("학년", 2);
  top[1] = cell("수업일수", 2);
  top[14] = cell("특기사항", 2);
  ["결석일수", "지각", "조퇴", "결과"].forEach((name, i) => {
    top[2 + i * 3] = cell(name, 1, 3);
  });
  const sub = Array.from({ length: 15 }, (_, i) =>
    cell(i >= 2 && i < 14 ? ["질병", "미인정", "기타"][(i - 2) % 3] : ""),
  );
  data.blocks.push({ type: "heading", pageNumber, text: "2. 출결상황" });
  const id = "p" + pageNumber + "-b" + data.blocks.length;
  data.blocks.push({
    type: "table",
    pageNumber,
    table: {
      rows: 3,
      cols: 15,
      hasHeader: true,
      cells: [top, sub, ["1", "190", ...Array(12).fill("0"), "공개 가상 비고"].map((s) => cell(s))],
    },
  });
  return id;
}
function basicFixture() {
  const data = semanticRawFixture();
  assert.equal(appendAttendance(data), "p1-b5", "handwritten attendance ID premise");
  return data;
}
async function expected(data, contexts) {
  const candidate = await adaptLocalKordoc(
    new TextEncoder().encode(JSON.stringify(data)).buffer,
    scope,
  );
  return analyzeLocalJointDraft(candidate, scope, contexts);
}
const literalContexts = () => ({
  grade: GRADE,
  attendance: ATTENDANCE,
  narrative: null,
  narrativeJoint: null,
  narrativeLinks: null,
});

async function mount(t, { strict = false } = {}) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  t.after(() => page.close());
  const errors = [],
    forbidden = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (
      url.origin !== new URL(origin).origin ||
      url.pathname.startsWith("/api/trace/") ||
      /\.pdf$/i.test(url.pathname)
    ) {
      forbidden.push({ path: url.pathname, method: route.request().method() });
      return route.abort();
    }
    return route.continue();
  });
  await page.addInitScript((strictMode) => {
    globalThis.__contextStrictMode = strictMode;
    globalThis.__contextStrictLife = [];
  }, strict);
  await page.addInitScript(() => {
    globalThis.__contextAudit = { active: false, io: 0, events: {}, gate: false, pending: [] };
    const wrap = (owner, key) => {
      const native = owner[key];
      owner[key] = function (...args) {
        if (globalThis.__contextAudit.active) globalThis.__contextAudit.io++;
        return Reflect.apply(native, this, args);
      };
    };
    wrap(globalThis, "fetch");
    wrap(XMLHttpRequest.prototype, "send");
    wrap(Navigator.prototype, "sendBeacon");
    wrap(Storage.prototype, "setItem");
    wrap(IDBFactory.prototype, "open");
    const digest = crypto.subtle.digest;
    crypto.subtle.digest = function (...args) {
      if (!globalThis.__contextAudit.gate) return Reflect.apply(digest, this, args);
      return new Promise((accept, reject) => {
        globalThis.__contextAudit.pending.push(() =>
          Reflect.apply(digest, this, args).then(accept, reject),
        );
      });
    };
  });
  await page.goto(origin);
  await page.locator("[data-local-scope-ready='true']").waitFor();
  await page.evaluate(() => {
    globalThis.__contextAudit.active = true;
  });
  const local = page
    .locator("details")
    .filter({ has: page.locator("summary", { hasText: "로컬 후보 검수" }) });
  const u = {
    page,
    local,
    errors,
    forbidden,
    raw: (kind) => local.locator("[data-local-analysis-context='" + kind + "']"),
    form: (kind) => local.locator("[data-local-context-form='" + kind + "']"),
    results: local.locator("[data-local-analysis-results]"),
    summary: local.locator("[data-local-summary]"),
    analyze: local.getByRole("button", { name: "분석", exact: true }),
    save: local.getByRole("button", { name: "로컬 초안 저장", exact: true }),
    reload: local.getByRole("button", { name: "로컬 초안 다시 불러오기", exact: true }),
  };
  await reveal(local);
  return u;
}
async function reveal(locator) {
  await locator.evaluate((element) => {
    for (let node = element; node; node = node.parentElement)
      if (node.tagName === "DETAILS") node.open = true;
  });
}
async function upload(u, data) {
  await reveal(u.local);
  await u.local.getByLabel("kordoc 결과 JSON", { exact: true }).setInputFiles({
    name: "public-local-context.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(data)),
  });
  await u.summary.waitFor();
  await u.local
    .getByText("로컬 후보를 불러왔습니다. 원문을 대조하세요.", { exact: true })
    .waitFor();
}
async function forms(u) {
  for (const kind of ["grade", "attendance"]) {
    assert.equal(
      await u.form(kind).count(),
      1,
      "UI_RED: missing actual " + kind + " selection form after candidate load",
    );
    await reveal(u.form(kind));
  }
}
async function rawValue(u, kind, value) {
  await reveal(u.raw(kind));
  await u.raw(kind).fill(value);
}
async function allRaw(u) {
  return Object.fromEntries(
    await Promise.all(kinds.map(async (kind) => [kind, await u.raw(kind).inputValue()])),
  );
}
async function rawEquals(u, kind, value) {
  await u.page.waitForFunction(
    ({ kind, value }) =>
      document.querySelector("[data-local-analysis-context='" + kind + "']")?.value === value,
    { kind, value },
  );
  assert.equal(await u.raw(kind).inputValue(), value);
}
async function flush(u) {
  await u.page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
}
async function start(u, kind) {
  await u
    .form(kind)
    .locator("[data-local-context-start='" + kind + "']")
    .click();
  await rawEquals(u, kind, kind === "grade" ? GRADE_START : ATTENDANCE_START);
}
const curriculum = (u) => u.form("grade").locator("[data-local-context-curriculum]");
const table = (u, kind, id) => u.form(kind).locator("[data-local-context-table='" + id + "']");
async function selectLiterals(u, attendanceId = "p1-b5") {
  await start(u, "grade");
  await start(u, "attendance");
  assert.equal(await curriculum(u).inputValue(), "", "curriculum starts unconfirmed");
  assert.ok((await u.form("grade").textContent()).includes("미확인"));
  assert.equal(await table(u, "grade", "p1-b2").inputValue(), "", "table kind is not inferred");
  await curriculum(u).selectOption("2022");
  await table(u, "grade", "p1-b2").selectOption("main");
  await table(u, "grade", "p1-b3").selectOption("liberal");
  await table(u, "attendance", attendanceId).selectOption("attendance");
  await rawEquals(u, "grade", GRADE);
  await rawEquals(
    u,
    "attendance",
    JSON.stringify({ tableKinds: { [attendanceId]: "attendance" } }),
  );
}
async function analyze(u) {
  await u.analyze.click();
  await u.results.waitFor({ state: "attached" });
  return JSON.parse(await u.results.textContent());
}
async function clean(u) {
  assert.deepEqual(u.errors, []);
  assert.deepEqual(u.forbidden, []);
  assert.equal(
    await u.page.evaluate(() => globalThis.__contextAudit.io),
    0,
    "no fetch/XHR/beacon/storage introduced",
  );
}
// Retain the real React handler to exercise guards even when native disabled
// controls or detached DOM would normally suppress dispatch. No product hook is added.
async function capture(u, locator, name, event = "onChange") {
  await locator.evaluate(
    (element, { name, event }) => {
      const key = Object.keys(element).find((key) => key.startsWith("__reactProps$"));
      const handler = key && element[key][event];
      if (typeof handler !== "function") throw Error("SETUP: missing genuine React handler");
      globalThis.__contextAudit.events[name] = (value) => {
        const previous = element.value;
        try {
          if (event === "onChange") element.value = value;
          return handler({ target: element, currentTarget: element, preventDefault() {} });
        } finally {
          // A forced event must not itself leave a DOM-only value that looks like
          // an accepted React state update when the guarded handler rejected it.
          if (event === "onChange") element.value = previous;
        }
      };
    },
    { name, event },
  );
}
async function force(u, actions) {
  await u.page.evaluate((actions) => {
    for (const [name, value] of actions) globalThis.__contextAudit.events[name](value);
  }, actions);
  await flush(u);
}

test(
  "local context forms produce literal grade and nonempty synthetic attendance analysis without JSON authoring",
  { timeout: 90000 },
  async (t) => {
    const data = basicFixture(),
      oracle = await expected(data, literalContexts());
    assert.equal(oracle.grade.gradeTables.length, 2);
    assert.equal(oracle.attendance.attendanceTables.length, 1);
    assert.equal(oracle.attendance.attendanceTables[0].rows[0].fields["absence.illness"].value, 0);
    const u = await mount(t);
    await upload(u, data);
    const before = await u.summary.textContent();
    // Baseline failure is an actual missing UI after successful component/file setup.
    await forms(u);
    assert.equal(await u.raw("grade").inputValue(), "");
    assert.equal(await u.raw("attendance").inputValue(), "");
    assert.equal(await u.form("grade").locator("select:not(:disabled)").count(), 0);
    await selectLiterals(u);
    assert.deepEqual(await analyze(u), oracle);
    assert.equal(
      await u.summary.textContent(),
      before,
      "settings/analysis confer no seen or revision approval",
    );
    assert.ok((await u.local.textContent()).includes("신원·원본 PDF 해시는 미확인입니다."));
    const exact = "\n  " + JSON.stringify(JSON.parse(GRADE), null, 2) + "\n ";
    await rawValue(u, "grade", exact);
    assert.equal(await u.results.count(), 0, "advanced context edit removes stale result");
    await curriculum(u).selectOption("2022");
    await table(u, "grade", "p1-b2").selectOption("main");
    assert.equal(await u.raw("grade").inputValue(), exact, "same selections preserve bytes");
    await analyze(u);
    await table(u, "grade", "p1-b3").selectOption("");
    await rawEquals(u, "grade", '{"curriculum":2022,"tableKinds":{"p1-b2":"main"}}');
    assert.equal(await u.results.count(), 0, "actual simple change removes stale results");
    assert.equal(await u.raw("attendance").inputValue(), ATTENDANCE);
    const variants = [
      [
        "unconfirmed grade",
        (d) => {
          d.blocks[1].type = "paragraph";
          d.blocks[1].text = "학년 미확인";
        },
      ],
      [
        "unknown heading",
        (d) => {
          d.blocks[0].text = "7. 알 수 없는 교과 표제";
        },
      ],
      [
        "unsupported attendance header",
        (d) => {
          d.blocks[5].table.cells[0][0].text = "학년?";
        },
      ],
    ];
    for (const [name, mutate] of variants) {
      const variant = structuredClone(data);
      mutate(variant);
      const refusalOracle = await expected(variant, literalContexts());
      if (name === "unconfirmed grade")
        assert.equal(refusalOracle.grade.gradeTables[0].rows[0].fields.grade.state, "ambiguous");
      if (name === "unknown heading") assert.equal(refusalOracle.grade.gradeTables.length, 0);
      if (name === "unsupported attendance header")
        assert.ok(refusalOracle.attendance.issues.some((i) => i.code === "TABLE_UNRECOGNIZED"));
      await upload(u, variant);
      await selectLiterals(u);
      assert.deepEqual(
        await analyze(u),
        refusalOracle,
        name + ": selecting must not broaden parser support",
      );
    }
    await clean(u);
  },
);

test(
  "local context forms preserve unsupported raw input and require confirmed reset",
  { timeout: 90000 },
  async (t) => {
    const u = await mount(t);
    await upload(u, basicFixture());
    await forms(u);
    await capture(
      u,
      u.form("grade").locator("[data-local-context-start='grade']"),
      "old-empty-start",
      "onClick",
    );
    await start(u, "grade");
    await capture(u, curriculum(u), "grade-ready");
    const unsupported = [
      "{",
      "null",
      '{"curriculum":2019,"tableKinds":{}}',
      '{"curriculum":2022,"tableKinds":{"p1-b2":"future"}}',
      '{"curriculum":2022,"tableKinds":{"p1-b0":"main"}}',
      '{"curriculum":2022,"tableKinds":{"p9-b999":"main"}}',
      '{"curriculum":2022,"tableKinds":{},"future":true}',
      '{"curriculum":2022,"curriculum":2022,"tableKinds":{}}',
      '{"curriculum":2022.0,"tableKinds":{}}',
      '{"curriculum":2022,"tableKinds":{"p1-b\\u0032":"main"}}',
      " ".repeat(65537) + '{"tableKinds":{}}',
    ];
    for (const raw of unsupported) {
      await rawValue(u, "grade", raw);
      assert.equal(await u.form("grade").locator("select:not(:disabled)").count(), 0);
      await force(u, [
        ["grade-ready", "2022"],
        ["old-empty-start", null],
      ]);
      assert.equal(
        await u.raw("grade").inputValue(),
        raw,
        "unsupported bytes survive forced handler",
      );
      await u.form("grade").locator("[data-local-context-reset='grade']").click();
      await u.form("grade").locator("[data-local-context-cancel='grade']").click();
      assert.equal(await u.raw("grade").inputValue(), raw, "reset cancellation is nondestructive");
    }
    await u.form("grade").locator("[data-local-context-reset='grade']").click();
    await capture(
      u,
      u.form("grade").locator("[data-local-context-confirm='grade']"),
      "old-reset-confirm",
      "onClick",
    );
    const changedAfterResetPrompt = '{"tableKinds":{},"future":"retain-new-input"}';
    await rawValue(u, "grade", changedAfterResetPrompt);
    await force(u, [["old-reset-confirm", null]]);
    assert.equal(
      await u.raw("grade").inputValue(),
      changedAfterResetPrompt,
      "old reset confirmation cannot clear input changed after the prompt",
    );
    const cancel = u.form("grade").locator("[data-local-context-cancel='grade']");
    if (await cancel.isVisible()) await cancel.click();
    await u.form("grade").locator("[data-local-context-reset='grade']").click();
    await u.form("grade").locator("[data-local-context-confirm='grade']").click();
    await rawEquals(u, "grade", GRADE_START);
    await table(u, "grade", "p1-b2").selectOption("main");
    const unknown = await analyze(u);
    assert.ok(unknown.grade.issues.some((i) => i.code === "CONTEXT_CURRICULUM_MISSING"));
    const omitted = '\n{"tableKinds":{"p1-b2":"main"}}\n';
    await rawValue(u, "grade", omitted);
    await curriculum(u).selectOption("");
    assert.equal(await u.raw("grade").inputValue(), omitted, "omission is not silently rewritten");
    await table(u, "grade", "p1-b3").selectOption("liberal");
    await rawEquals(
      u,
      "grade",
      '{"curriculum":null,"tableKinds":{"p1-b2":"main","p1-b3":"liberal"}}',
    );
    await rawValue(u, "attendance", '{"tableKinds":{"p1-b5":"attendance"},"curriculum":2022}');
    await u.form("attendance").locator("[data-local-context-reset='attendance']").click();
    await u.form("attendance").locator("[data-local-context-cancel='attendance']").click();
    assert.equal(
      await u.raw("attendance").inputValue(),
      '{"tableKinds":{"p1-b5":"attendance"},"curriculum":2022}',
    );
    await clean(u);
  },
);

test(
  "local context forms preserve five exact contexts through save reload and refused-save rollback",
  { timeout: 90000 },
  async (t) => {
    let attendanceId;
    const f = await localFiveContextFixture({
      mutate: (source) => {
        attendanceId = appendAttendance(source.data);
      },
    });
    const contexts = {
      ...f.contexts,
      grade: GRADE,
      attendance: JSON.stringify({ tableKinds: { [attendanceId]: "attendance" } }),
    };
    for (const kind of ["narrative", "narrativeJoint", "narrativeLinks"])
      contexts[kind] = "\n  " + JSON.stringify(JSON.parse(contexts[kind]), null, 2) + "\n ";
    const oracle = await analyzeLocalJointDraft(f.candidate, f.scope, contexts);
    assert.equal(oracle.attendance.attendanceTables.length, 1);
    assert.ok(oracle.narrative.narratives.length > 0);
    assert.equal(oracle.sourceRecordMarkers.length, 1);
    const u = await mount(t);
    await upload(u, f.f.data);
    await forms(u);
    for (const kind of ["narrative", "narrativeJoint", "narrativeLinks"])
      await rawValue(u, kind, contexts[kind]);
    await selectLiterals(u, attendanceId);
    assert.deepEqual(await allRaw(u), contexts);
    assert.deepEqual(await analyze(u), oracle);
    await u.local.locator("[data-local-narrative-index='0'] [data-local-source]").first().click();
    await u.local.locator("[data-local-highlight]").waitFor();
    await curriculum(u).selectOption("2015");
    assert.equal(await u.results.count(), 0);
    assert.equal(
      await u.local.locator("[data-local-highlight]").count(),
      0,
      "settings clear source highlight",
    );
    await curriculum(u).selectOption("2022");
    assert.deepEqual(await analyze(u), oracle);
    await capture(u, curriculum(u), "before-reload");
    await u.save.click();
    await u.local
      .getByText("로컬 초안을 저장했습니다. 운영 자료는 변경되지 않았습니다.", { exact: true })
      .waitFor();
    const savedSummary = await u.summary.textContent();
    assert.match(savedSummary, /^초안 v1/u);
    await curriculum(u).selectOption("2015");
    await rawValue(u, "narrativeJoint", "{");
    await u.save.click();
    await u.local
      .getByText("로컬 후보를 처리하지 못했습니다. 형식·용량·판본을 확인하세요.", { exact: true })
      .waitFor();
    assert.equal(
      await u.summary.textContent(),
      savedSummary,
      "failed save does not publish a revision",
    );
    await u.reload.click();
    await u.results.waitFor({ state: "attached" });
    assert.deepEqual(await allRaw(u), contexts);
    assert.deepEqual(JSON.parse(await u.results.textContent()), oracle);
    await force(u, [["before-reload", "2015"]]);
    assert.deepEqual(
      await allRaw(u),
      contexts,
      "old generation cannot overwrite restored settings",
    );
    assert.deepEqual(JSON.parse(await u.results.textContent()), oracle);
    const unconfirmedContexts = { ...contexts, grade: GRADE_UNKNOWN };
    const unconfirmedOracle = await analyzeLocalJointDraft(
      f.candidate,
      f.scope,
      unconfirmedContexts,
    );
    assert.ok(unconfirmedOracle.grade.issues.some((i) => i.code === "CONTEXT_CURRICULUM_MISSING"));
    await capture(u, curriculum(u), "same-tick-save-grade");
    await capture(u, u.save, "same-tick-save", "onClick");
    // Both genuine handlers run before React commits the changed context.
    await force(u, [
      ["same-tick-save-grade", ""],
      ["same-tick-save", null],
    ]);
    await u.local
      .getByText("로컬 초안을 저장했습니다. 운영 자료는 변경되지 않았습니다.", { exact: true })
      .waitFor();
    assert.match(await u.summary.textContent(), /^초안 v2/u);
    await u.reload.click();
    await u.results.waitFor({ state: "attached" });
    assert.deepEqual(
      await allRaw(u),
      unconfirmedContexts,
      "same-tick save reads the newest context",
    );
    assert.deepEqual(JSON.parse(await u.results.textContent()), unconfirmedOracle);
    await clean(u);
  },
);

test(
  "local context forms retain consecutive edits and block forced busy and dirty events",
  { timeout: 90000 },
  async (t) => {
    const u = await mount(t);
    await upload(u, basicFixture());
    await forms(u);
    await selectLiterals(u);
    await capture(u, curriculum(u), "grade");
    await capture(u, table(u, "attendance", "p1-b5"), "attendance");
    await force(u, [
      ["grade", "2015"],
      ["attendance", ""],
    ]);
    await rawEquals(
      u,
      "grade",
      '{"curriculum":2015,"tableKinds":{"p1-b2":"main","p1-b3":"liberal"}}',
    );
    await rawEquals(u, "attendance", ATTENDANCE_START);
    await force(u, [
      ["grade", "2022"],
      ["attendance", "attendance"],
    ]);
    await rawEquals(u, "grade", GRADE);
    await rawEquals(u, "attendance", ATTENDANCE);
    const unconfirmedOracle = await expected(basicFixture(), {
      ...literalContexts(),
      grade: GRADE_UNKNOWN,
    });
    assert.ok(unconfirmedOracle.grade.issues.some((i) => i.code === "CONTEXT_CURRICULUM_MISSING"));
    await capture(u, curriculum(u), "same-tick-analyze-grade");
    await capture(u, u.analyze, "same-tick-analyze", "onClick");
    await force(u, [
      ["same-tick-analyze-grade", ""],
      ["same-tick-analyze", null],
    ]);
    await u.results.waitFor({ state: "attached" });
    await rawEquals(u, "grade", GRADE_UNKNOWN);
    assert.deepEqual(
      JSON.parse(await u.results.textContent()),
      unconfirmedOracle,
      "same-tick analysis reads the newest context",
    );
    await curriculum(u).selectOption("2022");
    await rawEquals(u, "grade", GRADE);
    const before = await allRaw(u),
      summary = await u.summary.textContent();
    await u.page.evaluate(() => {
      globalThis.__contextAudit.gate = true;
    });
    await u.analyze.click();
    await u.page.waitForFunction(() => globalThis.__contextAudit.pending.length === 1);
    for (const kind of ["grade", "attendance"]) {
      assert.equal(await u.form(kind).locator("select:not(:disabled)").count(), 0);
      assert.equal(
        await u
          .form(kind)
          .locator("[data-local-context-reset='" + kind + "']")
          .isDisabled(),
        true,
      );
    }
    // Capture the current generation while busy; old-generation refusal alone
    // would not establish the busy guard.
    await capture(u, curriculum(u), "busy-grade");
    await capture(u, table(u, "attendance", "p1-b5"), "busy-attendance");
    await capture(u, u.raw("grade"), "busy-advanced");
    await capture(u, u.analyze, "busy-analyze", "onClick");
    await force(u, [
      ["busy-grade", "2015"],
      ["busy-attendance", ""],
      ["busy-advanced", GRADE_START],
      ["busy-analyze", null],
    ]);
    assert.deepEqual(await allRaw(u), before);
    assert.equal(
      await u.page.evaluate(() => globalThis.__contextAudit.pending.length),
      1,
      "analyze cannot reenter",
    );
    await u.page.evaluate(() => {
      globalThis.__contextAudit.gate = false;
      for (const release of globalThis.__contextAudit.pending.splice(0)) release();
    });
    await u.results.waitFor({ state: "attached" });
    const editor = u.local.getByLabel("추출 내용", { exact: true });
    const original = await editor.inputValue();
    // Fresh post-analysis handlers share the same live generation. Enter dirty
    // state and invoke all context/analyze handlers in the very same browser tick.
    await capture(u, editor, "dirty-editor");
    await capture(u, curriculum(u), "dirty-grade");
    await capture(u, table(u, "attendance", "p1-b5"), "dirty-attendance");
    await capture(u, u.raw("grade"), "dirty-advanced");
    await capture(u, u.analyze, "dirty-analyze", "onClick");
    await force(u, [
      ["dirty-editor", "공개 가상 미저장 수정"],
      ["dirty-grade", "2015"],
      ["dirty-attendance", ""],
      ["dirty-advanced", GRADE_START],
      ["dirty-analyze", null],
    ]);
    assert.equal(await u.results.count(), 0);
    assert.equal(await u.form("grade").locator("select:not(:disabled)").count(), 0);
    assert.deepEqual(await allRaw(u), before);
    assert.equal(await u.results.count(), 0);
    assert.equal(await editor.inputValue(), "공개 가상 미저장 수정");
    assert.equal(await u.summary.textContent(), summary);
    await editor.fill(original);
    await clean(u);
  },
);

test(
  "local context forms reject old file and scope handlers even when block IDs repeat",
  { timeout: 90000 },
  async (t) => {
    const data = basicFixture(),
      u = await mount(t);
    await upload(u, data);
    await forms(u);
    await capture(
      u,
      u.form("grade").locator("[data-local-context-start='grade']"),
      "old-start",
      "onClick",
    );
    await selectLiterals(u);
    await capture(u, curriculum(u), "old-grade");
    await capture(u, table(u, "attendance", "p1-b5"), "old-attendance");
    await capture(u, u.raw("grade"), "old-advanced");
    const replacement = structuredClone(data);
    replacement.blocks[2].table.cells[1][2].text = "공개 가상 다른 과목";
    await upload(u, replacement);
    await u.local.getByLabel("검수 블록", { exact: true }).selectOption("2");
    await u.local.getByLabel("표 항목", { exact: true }).selectOption("12");
    assert.equal(
      await u.local.getByLabel("추출 내용", { exact: true }).inputValue(),
      "공개 가상 다른 과목",
    );
    const blank = Object.fromEntries(kinds.map((kind) => [kind, ""]));
    assert.deepEqual(await allRaw(u), blank);
    await force(u, [
      ["old-start", null],
      ["old-grade", "2015"],
      ["old-attendance", "attendance"],
      ["old-advanced", GRADE],
    ]);
    assert.deepEqual(await allRaw(u), blank, "same IDs do not authorize an old candidate event");
    for (const button of ["가상 학생 B", "가상 학생 A", "가상 검수자 B", "가상 검수자 A"]) {
      await u.page.getByRole("button", { name: button, exact: true }).click();
      await reveal(u.local);
      assert.equal(await u.summary.count(), 0, "scope replacement disposes candidate");
      assert.equal(await u.results.count(), 0);
      assert.equal(await u.reload.isDisabled(), true);
      await upload(u, data);
      await forms(u);
      await force(u, [
        ["old-start", null],
        ["old-grade", "2015"],
        ["old-attendance", "attendance"],
        ["old-advanced", GRADE],
      ]);
      assert.deepEqual(
        await allRaw(u),
        blank,
        "scope return cannot revive settings or stale callbacks",
      );
    }
    await clean(u);
  },
);

// Existing-editor regression: independent of the future selection-form markup.
test(
  "existing raw context editors preserve two same-tick updates before analysis",
  { timeout: 90000 },
  async (t) => {
    const u = await mount(t);
    const data = basicFixture();
    await upload(u, data);
    await capture(u, u.raw("grade"), "raw-grade");
    await capture(u, u.raw("attendance"), "raw-attendance");
    await force(u, [
      ["raw-grade", GRADE],
      ["raw-attendance", ATTENDANCE],
    ]);
    assert.equal(
      await u.raw("grade").inputValue(),
      GRADE,
      "CONTEXT_MERGE_RED: the second context edit must retain the first same-tick edit",
    );
    assert.equal(await u.raw("attendance").inputValue(), ATTENDANCE);
    assert.deepEqual(await analyze(u), await expected(data, literalContexts()));
    await clean(u);
  },
);

// Unlike ordinary readiness, this mount records effects directly in the DOM:
// a parent setState would rerender the child and conceal a stale initial stamp.
test("StrictMode first upload survives effect replay without a masking parent rerender", async (t) => {
  const u = await mount(t, { strict: true });
  u.page.setDefaultTimeout(5000);
  assert.deepEqual(
    await u.page.evaluate(() => globalThis.__contextStrictLife),
    ["setup", "cleanup", "setup"],
    "SETUP: root StrictMode must actually replay effects before upload",
  );
  try {
    await upload(u, basicFixture());
  } catch (error) {
    assert.fail(
      "STRICTMODE_UPLOAD_RED: first upload rejected after effect replay: " + error.message,
    );
  }
  await forms(u);
  await selectLiterals(u);
  await capture(u, curriculum(u), "before-strict-analysis");
  const beforeStale = await analyze(u);
  await force(u, [["before-strict-analysis", "2015"]]);
  await rawEquals(u, "grade", GRADE);
  assert.deepEqual(JSON.parse(await u.results.textContent()), beforeStale);
  await curriculum(u).selectOption("2015");
  await rawEquals(
    u,
    "grade",
    '{"curriculum":2015,"tableKinds":{"p1-b2":"main","p1-b3":"liberal"}}',
  );
  assert.equal(
    await u.results.count(),
    0,
    "fresh handler changes settings and clears stale results",
  );
  await curriculum(u).selectOption("2022");
  await rawEquals(u, "grade", GRADE);
  await u.save.click();
  await u.local
    .getByText("로컬 초안을 저장했습니다. 운영 자료는 변경되지 않았습니다.", { exact: true })
    .waitFor();
  await u.reload.click();
  await u.local.getByText("저장한 로컬 초안을 다시 불러왔습니다.", { exact: true }).waitFor();
  await rawEquals(u, "grade", GRADE);
  await rawEquals(u, "attendance", ATTENDANCE);
  await clean(u);
});

// N2: a rejected new file must retain the current edited draft U, not roll back
// to saved S. All input arrives through genuine file/cell/context UI events.
test(
  "failed replacement JSON preserves current unsaved draft and five contexts rather than saved draft",
  { timeout: 90000 },
  async (t) => {
    let attendanceId;
    const fixture = await localFiveContextFixture({
      mutate: (source) => {
        attendanceId = appendAttendance(source.data);
      },
    });
    const dataS = fixture.f.data;
    assert.equal(dataS.blocks[2].table.cells[2][4].text, "0/61.2", "saved S cell premise");
    const plainContexts = {
      ...fixture.contexts,
      attendance: JSON.stringify({ tableKinds: { [attendanceId]: "attendance" } }),
    };
    const contextsS = Object.fromEntries(
      kinds.map((kind) => [
        kind,
        "\n  " + JSON.stringify(JSON.parse(plainContexts[kind]), null, 2) + "\n ",
      ]),
    );
    const contextsU = Object.fromEntries(
      kinds.map((kind) => [
        kind,
        "\n\t " + JSON.stringify(JSON.parse(plainContexts[kind]), null, 4) + " \n\t",
      ]),
    );
    for (const kind of kinds) assert.notEqual(contextsS[kind], contextsU[kind]);

    const u = await mount(t);
    await upload(u, dataS);
    await forms(u);
    for (const kind of kinds) await rawValue(u, kind, contextsS[kind]);
    const oracleS = await expected(dataS, contextsS);
    assert.deepEqual(await analyze(u), oracleS);
    assert.equal(
      oracleS.grade.gradeTables[0].rows.find((row) => row.row === 2).fields.rawScore.value,
      0,
    );
    await u.save.click();
    await u.local
      .getByText("로컬 초안을 저장했습니다. 운영 자료는 변경되지 않았습니다.", { exact: true })
      .waitFor();
    assert.match(await u.summary.textContent(), /^초안 v1/u);

    const blockSelect = u.local.getByLabel("검수 블록", { exact: true });
    const cellSelect = u.local.getByLabel("표 항목", { exact: true });
    const editor = u.local.getByLabel("추출 내용", { exact: true });
    await blockSelect.selectOption("2");
    await cellSelect.selectOption("24");
    assert.equal(await editor.inputValue(), "0/61.2");
    await editor.fill("1/61.2");
    await u.local.getByRole("button", { name: "수정 적용", exact: true }).click();
    await u.local
      .getByText("내용을 수정했습니다. 직접 확인 표시를 초기화했습니다.", { exact: true })
      .waitFor();
    for (const kind of kinds) await rawValue(u, kind, contextsU[kind]);
    const dataU = structuredClone(dataS);
    dataU.blocks[2].table.cells[2][4].text = "1/61.2";
    const oracleU = await expected(dataU, contextsU);
    assert.equal(
      oracleU.grade.gradeTables[0].rows.find((row) => row.row === 2).fields.rawScore.value,
      1,
    );
    // Existing semantic-stale issue behavior is allowed: the source was edited,
    // and this test must not repair or regenerate the teacher's other contexts.
    assert.deepEqual(await analyze(u), oracleU);
    await u.local
      .locator(
        "[data-local-grade-table='p1-b2'] [data-local-result-row='2'] [data-local-field='rawScore'] [data-local-source]",
      )
      .first()
      .click();
    assert.equal(await blockSelect.inputValue(), "2");
    assert.equal(await cellSelect.inputValue(), "24");
    assert.equal(await editor.inputValue(), "1/61.2");
    assert.deepEqual(await allRaw(u), contextsU);
    const summaryU = await u.summary.textContent();
    assert.match(summaryU, /^초안 v1/u, "U has been applied but not yet saved");

    await u.local.getByLabel("kordoc 결과 JSON", { exact: true }).setInputFiles({
      name: "public-malformed-replacement.json",
      mimeType: "application/json",
      buffer: Buffer.from("{"),
    });
    await u.local
      .getByText("로컬 후보를 처리하지 못했습니다. 형식·용량·판본을 확인하세요.", { exact: true })
      .waitFor();
    assert.equal(
      await blockSelect.inputValue(),
      "2",
      "NEW_FILE_FAILURE_RED: rejected replacement must retain current U block selection",
    );
    assert.equal(await cellSelect.inputValue(), "24", "rejected file must not remount U's editor");
    assert.equal(
      await editor.inputValue(),
      "1/61.2",
      "current U survives; saved S is not restored",
    );
    assert.deepEqual(
      await allRaw(u),
      contextsU,
      "all five current strings retain exact whitespace",
    );
    assert.equal(await u.summary.textContent(), summaryU, "candidate/seen/revision stay unchanged");
    assert.equal(await u.results.count(), 0, "existing perform policy discards the analysis cache");
    assert.equal(
      await u.save.isDisabled(),
      false,
      "the retained applied U is not a phantom dirty edit",
    );

    await u.save.click();
    await u.local
      .getByText("로컬 초안을 저장했습니다. 운영 자료는 변경되지 않았습니다.", { exact: true })
      .waitFor();
    assert.match(await u.summary.textContent(), /^초안 v2/u);
    await u.reload.click();
    await u.local.getByText("저장한 로컬 초안을 다시 불러왔습니다.", { exact: true }).waitFor();
    await u.results.waitFor({ state: "attached" });
    assert.deepEqual(await allRaw(u), contextsU, "saved/reloaded U is not the older S context");
    assert.deepEqual(JSON.parse(await u.results.textContent()), oracleU);
    await blockSelect.selectOption("2");
    await cellSelect.selectOption("24");
    assert.equal(await editor.inputValue(), "1/61.2", "reloaded stored candidate is genuinely U");
    await clean(u);
  },
);

// NB2: success is the complement of N2 refusal. A valid new file must reset
// current U's settings and source navigation, rather than retaining U or saved S.
test(
  "successful replacement JSON resets five current contexts and navigated unsaved draft to new first cell",
  { timeout: 90000 },
  async (t) => {
    let attendanceId;
    const fixture = await localFiveContextFixture({
      mutate: (source) => {
        attendanceId = appendAttendance(source.data);
      },
    });
    const dataS = fixture.f.data;
    assert.equal(dataS.blocks[2].table.cells[2][4].text, "0/61.2", "saved S cell premise");
    const plainContexts = {
      ...fixture.contexts,
      attendance: JSON.stringify({ tableKinds: { [attendanceId]: "attendance" } }),
    };
    const contextsS = Object.fromEntries(
      kinds.map((kind) => [kind, JSON.stringify(JSON.parse(plainContexts[kind]))]),
    );
    const contextsU = Object.fromEntries(
      kinds.map((kind) => [
        kind,
        "\n\t " + JSON.stringify(JSON.parse(plainContexts[kind]), null, 4) + " \n\t",
      ]),
    );
    for (const kind of kinds) {
      assert.equal(typeof contextsU[kind], "string");
      assert.notEqual(contextsU[kind], "");
      assert.notEqual(contextsS[kind], contextsU[kind]);
    }

    const u = await mount(t);
    await upload(u, dataS);
    await forms(u);
    for (const kind of kinds) await rawValue(u, kind, contextsS[kind]);
    assert.deepEqual(await analyze(u), await expected(dataS, contextsS));
    await u.save.click();
    await u.local
      .getByText("로컬 초안을 저장했습니다. 운영 자료는 변경되지 않았습니다.", { exact: true })
      .waitFor();
    assert.match(await u.summary.textContent(), /^초안 v1/u);

    const blockSelect = u.local.getByLabel("검수 블록", { exact: true });
    const cellSelect = u.local.getByLabel("표 항목", { exact: true });
    const editor = u.local.getByLabel("추출 내용", { exact: true });
    await blockSelect.selectOption("2");
    await cellSelect.selectOption("24");
    assert.equal(await editor.inputValue(), "0/61.2");
    await editor.fill("1/61.2");
    await u.local.getByRole("button", { name: "수정 적용", exact: true }).click();
    await u.local
      .getByText("내용을 수정했습니다. 직접 확인 표시를 초기화했습니다.", { exact: true })
      .waitFor();
    for (const kind of kinds) await rawValue(u, kind, contextsU[kind]);
    const dataU = structuredClone(dataS);
    dataU.blocks[2].table.cells[2][4].text = "1/61.2";
    const oracleU = await expected(dataU, contextsU);
    assert.equal(
      oracleU.grade.gradeTables[0].rows.find((row) => row.row === 2).fields.rawScore.value,
      1,
    );
    assert.deepEqual(await analyze(u), oracleU);
    await u.local
      .locator(
        "[data-local-grade-table='p1-b2'] [data-local-result-row='2'] [data-local-field='rawScore'] [data-local-source]",
      )
      .first()
      .click();
    assert.equal(await blockSelect.inputValue(), "2");
    assert.equal(await cellSelect.inputValue(), "24");
    assert.equal(await editor.inputValue(), "1/61.2");
    assert.deepEqual(await allRaw(u), contextsU);
    assert.match(await u.summary.textContent(), /^초안 v1/u, "current U is applied but not saved");
    assert.equal(await u.results.count(), 1, "current U has an analysis result before replacement");
    const scoreInputs = oracleU.grade.gradeTables[0].rows.find((row) => row.row === 2).fields
      .rawScore.inputs;
    assert.deepEqual(
      scoreInputs,
      [{ blockId: "p1-b2", row: 2, col: 4 }],
      "cell-only navigation premise: rawScore has no start/end character range",
    );
    const oldEditor = await editor.elementHandle();
    assert.ok(oldEditor);

    // This new input is a clone, never a mutation of the shared corpus. Its
    // visible first block is deliberately a table, so cell zero is meaningful.
    const replacement = structuredClone(dataS);
    const firstCell = "공개 가상 새 문서 첫 셀";
    replacement.blocks[0] = {
      type: "table",
      pageNumber: 1,
      table: {
        rows: 1,
        cols: 2,
        cells: [
          [
            { text: firstCell, rowSpan: 1, colSpan: 1 },
            { text: "공개 가상 새 문서 둘째 셀", rowSpan: 1, colSpan: 1 },
          ],
        ],
      },
    };
    replacement.blocks[2].table.cells[2][4].text = "2/61.2";
    const admitted = await adaptLocalKordoc(
      new TextEncoder().encode(JSON.stringify(replacement)).buffer,
      scope,
    );
    assert.equal(admitted.blocks[0].type, "table", "valid replacement first-table premise");
    assert.equal(JSON.parse(admitted.blocks[0].json).table.cells[0][0].text, firstCell);
    assert.notEqual(JSON.stringify(replacement), JSON.stringify(dataS));
    assert.notEqual(JSON.stringify(replacement), JSON.stringify(dataU));
    await upload(u, replacement);

    const blank = Object.fromEntries(kinds.map((kind) => [kind, ""]));
    assert.deepEqual(
      await allRaw(u),
      blank,
      "NEW_FILE_SUCCESS_RESET_RED: clear all five U contexts",
    );
    assert.equal(
      await blockSelect.inputValue(),
      "0",
      "NEW_FILE_SUCCESS_RESET_RED: select new block zero",
    );
    assert.equal(await cellSelect.count(), 1, "new first table exposes the real cell selector");
    assert.equal(
      await cellSelect.inputValue(),
      "0",
      "NEW_FILE_SUCCESS_RESET_RED: reset editor cell zero",
    );
    assert.equal(
      await cellSelect.locator("option").count(),
      2,
      "new document table replaces U's grid",
    );
    assert.equal(
      await editor.inputValue(),
      firstCell,
      "NEW_FILE_SUCCESS_RESET_RED: show new document value",
    );
    assert.equal(
      await oldEditor.evaluate((element) => element.isConnected),
      false,
      "old U editor is detached",
    );
    await oldEditor.dispose();
    // The score reference above is cell-only. Zero highlights proves absence of
    // a residual highlight, not removal of a previously displayed character mark.
    assert.equal(
      await u.local.locator("[data-local-highlight]").count(),
      0,
      "no old source highlight survives",
    );
    assert.equal(
      await u.results.count(),
      0,
      "NEW_FILE_SUCCESS_RESET_RED: discard U analysis result",
    );
    assert.equal(
      await u.save.isDisabled(),
      false,
      "newly loaded candidate is not a phantom dirty edit",
    );
    await clean(u);
  },
);

for (const total of ["7", "0"])
  test(
    `numeric-only summary ${total} stays unresolved through local UI save and reread`,
    { timeout: 90000 },
    async (t) => {
      const data = semanticRawFixture();
      const sourceTable = data.blocks[2];
      const summary = Array.from({ length: 10 }, (_, col) => ({
        text: col === 0 ? "이수학점합계" : col === 3 ? total : "",
        rowSpan: 1,
        colSpan: col === 0 ? 3 : 1,
      }));
      sourceTable.table.cells = [sourceTable.table.cells[0], summary];
      sourceTable.table.rows = 2;
      data.blocks = data.blocks.slice(0, 3);
      const u = await mount(t);
      await upload(u, data);
      await forms(u);
      await start(u, "grade");
      await curriculum(u).selectOption("2022");
      await table(u, "grade", "p1-b2").selectOption("main");
      const context = '{"curriculum":2022,"tableKinds":{"p1-b2":"main"}}';
      await rawEquals(u, "grade", context);
      const result = await analyze(u);
      assert.equal(result.grade.gradeTables.length, 1);
      const parsed = result.grade.gradeTables[0];
      assert.equal(parsed.profile, "main2022");
      assert.equal(parsed.rows.length, 0);
      assert.equal(parsed.accounting.summaryRows, 1);
      assert.equal(parsed.summary.credits.state, "value");
      assert.equal(parsed.summary.credits.value, Number(total));
      assert.equal(parsed.summary.credits.raw, total);
      assert.deepEqual(parsed.summary.credits.inputs, [{ blockId: "p1-b2", row: 1, col: 3 }]);
      assert.deepEqual(result.grade.issues, [
        { code: "SUMMARY_WITHOUT_COURSE_ROWS", blockId: "p1-b2" },
      ]);
      assert.equal(result.grade.coverage.state, "partial");
      assert.equal(result.grade.identity, "unknown");
      assert.equal(result.grade.sourceVerification, "unverified");
      await u.save.click();
      await u.local
        .getByText("로컬 초안을 저장했습니다. 운영 자료는 변경되지 않았습니다.", { exact: true })
        .waitFor();
      await rawValue(u, "grade", "");
      assert.equal(await u.results.count(), 0, "current unsaved context clears old analysis");
      await u.reload.click();
      await rawEquals(u, "grade", context);
      await u.results.waitFor({ state: "attached" });
      assert.deepEqual(JSON.parse(await u.results.textContent()), result);
      await clean(u);
    },
  );
