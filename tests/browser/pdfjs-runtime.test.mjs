import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import { chromium } from "playwright";
import { preparePdfjsAssets, PDFJS_VERSION } from "../../scripts/prepare-pdfjs-assets.mjs";
import "../register.mjs";
const { parseRecord } = await import("../../lib/trace/record-extract/parse.ts");
import { recordFixture, CANARIES } from "../fixtures/record-extract/corpus.mjs";
import { GOLDEN, ATTENDANCE, MATH_TEXT } from "../fixtures/record-extract/golden.mjs";

test(
  "pinned browser PDF runtime reads Korean synthetic PDFs without an external request",
  { timeout: 60000 },
  async () => {
    const root = fileURLToPath(new URL("../../", import.meta.url));
    const assets = await preparePdfjsAssets(root);
    const server = createServer(async (request, response) => {
      try {
        const path = new URL(request.url, "http://localhost").pathname;
        if (path === "/") {
          response.setHeader("Content-Type", "text/html");
          response.end("<!doctype html><title>TEST ONLY</title>");
          return;
        }
        const pdf = /^\/synthetic-(2015|2022)\.pdf$/.exec(path);
        const file = pdf
          ? resolve(root, `tests/fixtures/record-extract/pdf/synthetic-${pdf[1]}.pdf`)
          : resolve(assets, "." + path);
        if (!pdf && !file.startsWith(assets + sep)) throw new Error("NOT_FOUND");
        response.setHeader(
          "Content-Type",
          pdf
            ? "application/pdf"
            : path.endsWith(".mjs")
              ? "text/javascript"
              : path.endsWith(".wasm")
                ? "application/wasm"
                : "application/octet-stream",
        );
        response.end(await readFile(file));
      } catch {
        response.writeHead(404).end();
      }
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      const external = [];
      page.on("request", (request) => {
        if (!request.url().startsWith(origin + "/")) external.push(new URL(request.url()).origin);
      });
      await page.goto(origin);
      for (const curriculum of [2015, 2022]) {
        const result = await page.evaluate(async (curriculum) => {
          const pdfjs = await import("/pdf.mjs");
          pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.mjs";
          const bytes = await (await fetch(`/synthetic-${curriculum}.pdf`)).arrayBuffer();
          const task = pdfjs.getDocument({
            data: bytes,
            verbosity: 0,
            isEvalSupported: false,
            cMapUrl: "/cmaps/",
            cMapPacked: true,
            standardFontDataUrl: "/standard_fonts/",
            wasmUrl: "/wasm/",
            iccUrl: "/iccs/",
          });
          try {
            const document = await task.promise;
            const pages = [];
            const coordinates = [];
            for (let number = 1; number <= document.numPages; number++) {
              const page = await document.getPage(number);
              const text = await page.getTextContent();
              const viewport = page.getViewport({ scale: 1 });
              coordinates.push({
                page: number,
                width: viewport.width,
                height: viewport.height,
                hasImages: false,
                items: text.items
                  .filter((item) => "str" in item && item.str.trim())
                  .map((item) => {
                    const transform = pdfjs.Util.transform(viewport.transform, item.transform);
                    const height = Math.hypot(transform[2], transform[3]);
                    return {
                      text: item.str,
                      x: transform[4] / viewport.width,
                      y: (transform[5] - height) / viewport.height,
                      width: item.width / viewport.width,
                      height: height / viewport.height,
                      fontId: 0,
                      hasEOL: item.hasEOL,
                    };
                  }),
              });
              pages.push(
                text.items
                  .filter((item) => "str" in item)
                  .map((item) => item.str)
                  .join(" "),
              );
              if (number === 1) {
                const canvas = window.document.createElement("canvas");
                canvas.width = viewport.width;
                canvas.height = viewport.height;
                await page.render({ canvas, viewport }).promise;
              }
              page.cleanup();
            }
            return { version: pdfjs.version, pages, coordinates };
          } finally {
            await task.destroy();
          }
        }, curriculum);
        assert.equal(result.version, PDFJS_VERSION);
        assert.equal(result.pages.length, 3);
        assert.ok(result.pages[0].includes("학교생활기록부"));
        assert.ok(result.pages[1].includes("가상 수학"));
        assert.ok(result.pages[2].includes("행동특성"));
        const parsed = parseRecord(result.coordinates, recordFixture(curriculum).context);
        assert.equal(parsed.identity, "matched");
        assert.deepEqual(
          parsed.issues.filter((issue) => issue.severity === "blocking"),
          [],
        );
        const keys = Object.keys(GOLDEN[curriculum].grades[0]);
        assert.deepEqual(
          parsed.data.grades.map((row) => Object.fromEntries(keys.map((key) => [key, row[key]]))),
          GOLDEN[curriculum].grades,
        );
        assert.deepEqual(
          Object.fromEntries(
            Object.keys(ATTENDANCE).map((key) => [key, parsed.data.attendance[0]?.[key]]),
          ),
          ATTENDANCE,
        );
        assert.equal(parsed.data.activities.length, 7);
        const normalize = (text) => text.normalize("NFC").replace(/\s+/gu, " ").trim();
        assert.equal(
          normalize(parsed.data.activities.find((row) => row.subject === "가상 수학").text),
          normalize(MATH_TEXT),
        );
        const serialized = JSON.stringify(parsed).replace(/\s/gu, "");
        for (const excluded of [...Object.values(CANARIES), "합성학생가"]) {
          assert.equal(
            serialized.includes(excluded),
            false,
            "Excluded region appeared in parser result",
          );
        }
      }
      assert.deepEqual(external, []);
    } finally {
      await browser.close();
      await new Promise((done) => server.close(done));
    }
  },
);
