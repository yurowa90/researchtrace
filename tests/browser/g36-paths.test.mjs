import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { chromium } from "playwright";

// Exercise the actual RecordMap with a virtual React entry, synthetic data and no live server.
test("G36 wiki opens career evidence, respects filters and refuses to resolve against another revision", async () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const entry = fileURLToPath(new URL("./g36-virtual-entry.js", import.meta.url));
  const output = await build({
    root,
    configFile: false,
    logLevel: "error",
    resolve: { alias: { "@": root } },
    plugins: [
      {
        name: "g36-synthetic",
        resolveId(id) {
          if (id === entry) return entry;
        },
        load(id) {
          if (id === entry)
            return `
          import { createRoot } from "react-dom/client";
          import { createElement } from "react";
          import { RecordMap } from "@/app/school/record-map.tsx";
          createRoot(document.querySelector("main")).render(createElement(RecordMap,{
            view:window.synthetic,
            onEvidence:(version,id)=>document.querySelector("output").textContent=version+"-"+id,
          }));`;
        },
      },
    ],
    build: { write: false, lib: { entry, formats: ["iife"], name: "G36", fileName: "g36" } },
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
  });
  const files = [output].flat().flatMap((o) => o.output);
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const student = { id: "example", status: "active" },
      viewer = { id: "viewer", role: "teacher" };
    const nodes = ["세특 출발점", "탐구 질문 예시", "진로 연계"].map((label, i) => ({
      id: String(i),
      label,
      type: ["activity", "question", "interest"][i],
      grade: i === 2 ? 2 : 1,
      semester: null,
      reviewStatus: i === 2 ? "unreviewed" : "confirmed",
      evidenceIds: [i === 2 ? "r" : "s"],
      note: "교사 의견",
    }));
    const edges = ["1", "2"].map((target, i) => ({
      id: "edge" + i,
      source: String(i),
      target,
      relation: "related",
      rationale: "검토 이유",
      reviewStatus: "confirmed",
      evidenceIds: ["r", "s"],
    }));
    const layers = [1, 2].map((dataRevision) => ({
      id: "map" + dataRevision,
      title: "합성 지도",
      dataRevision,
      nodes,
      edges,
      authorId: viewer.id,
      authorName: "담당 교사",
      status: "draft",
    }));
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "http://127.0.0.1") return route.abort();
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><main></main><output></output>",
        });
      if (url.pathname === "/api/trace/record-map" && route.request().method() === "GET")
        return route.fulfill({
          json: { student, viewer, layers, revision: 3, dataRevision: 2, comments: [] },
        });
      return route.abort();
    });
    await page.goto("http://127.0.0.1/");
    await page.evaluate(
      (view) => {
        window.synthetic = view;
      },
      {
        student,
        viewer,
        dataRevision: 2,
        data: {
          grades: [],
          activities: [
            { id: "s", grade: 1, kind: "subject", subject: "지구과학", text: "가상 세특" },
            { id: "r", grade: 2, kind: "creative", area: "진로활동", text: "가상 진로 기록" },
          ],
        },
      },
    );
    for (const file of files)
      if (file.fileName.endsWith(".css")) await page.addStyleTag({ content: file.source });
    await page.addScriptTag({ content: files.find((f) => f.type === "chunk").code });
    const button = (name) => page.getByRole("button", { name, exact: true });
    await button("근거 위키").click();
    await button("위키 항목 세특 출발점").click();
    const panel = page.getByRole("region", { name: "교과·탐구·진로 경로" });
    for (const width of [1200, 390]) {
      await page.setViewportSize({ width, height: 820 });
      assert.match(await panel.innerText(), /검토 필요/);
      assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    }
    await panel.getByRole("button", { name: "2학년 진로활동 원문" }).click();
    assert.equal(await page.locator("output").innerText(), "2-r");
    await page.getByLabel("지도 학년 필터").selectOption("1");
    assert.doesNotMatch(await panel.innerText(), /진로 연계|2학년 진로활동/);
    await page.getByLabel("지도 학년 필터").selectOption("");
    await panel.getByRole("button", { name: "진로 연계" }).first().focus();
    await page.keyboard.press("Enter");
    assert.equal(await button("위키 항목 진로 연계").getAttribute("aria-pressed"), "true");
    await page.getByLabel("교사별 기록 지도").selectOption("map1");
    await button("위키 항목 세특 출발점").click();
    assert.equal(await panel.count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
