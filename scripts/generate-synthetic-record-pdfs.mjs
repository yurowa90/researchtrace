// TEST ONLY: renders the independent, hand-authored coordinate corpus.
import { chromium } from "playwright";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { recordFixture } from "../tests/fixtures/record-extract/corpus.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const destination = resolve(root, "tests/fixtures/record-extract/pdf");
const font = process.env.TRACE_SYNTHETIC_FONT || "/System/Library/Fonts/AppleSDGothicNeo.ttc";
// An explicitly available Korean font is required; do not silently make tofu PDFs.
const fontBytes = await readFile(font);
const escape = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
const browser = await chromium.launch({ headless: true });
await mkdir(destination, { recursive: true });
try {
  const page = await browser.newPage();
  for (const curriculum of [2015, 2022]) {
    const { pages } = recordFixture(curriculum);
    const html = `<!doctype html><meta charset="utf-8"><style>
      @font-face{font-family:RecordTest;src:url(data:font/collection;base64,${fontBytes.toString("base64")})}
      @page{size:1000px 1400px;margin:0}body{margin:0;font-family:RecordTest}
      svg{display:block;break-after:page}svg:last-child{break-after:auto}
      text{font-family:RecordTest;font-size:14px;fill:#111}
      </style>${pages
        .map(
          (p) =>
            `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1400">${p.items
              .map(
                (i) =>
                  `<text x="${i.x * 1000}" y="${i.y * 1400 + 14}" data-max-width="${i.width * 1000}">${escape(i.text)}</text>`,
              )
              .join("")}</svg>`,
        )
        .join("")}`;
    await page.setContent(html);
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => {
      for (const text of document.querySelectorAll("svg text")) {
        const available = Number(text.getAttribute("data-max-width"));
        if (text.getComputedTextLength() > available) {
          text.setAttribute("textLength", String(available));
          text.setAttribute("lengthAdjust", "spacingAndGlyphs");
        }
      }
    });
    if (!(await page.evaluate(() => document.fonts.check("14px RecordTest", "가상학생")))) {
      throw new Error("SYNTHETIC_KOREAN_FONT_UNAVAILABLE");
    }
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    if (pdf.length >= 1_000_000) throw new Error("SYNTHETIC_PDF_TOO_LARGE");
    await writeFile(resolve(destination, `synthetic-${curriculum}.pdf`), pdf);
    // Preview lives outside the committed fixture tree; no real records are opened.
    await mkdir(resolve(root, "work/synthetic-record-preview"), { recursive: true });
    await page.setViewportSize({ width: 1000, height: 1400 });
    await page.screenshot({
      path: resolve(root, `work/synthetic-record-preview/${curriculum}.png`),
    });
    console.log(`TEST ONLY ${curriculum}: ${pages.length} pages, ${pdf.length} bytes`);
  }
} finally {
  await browser.close();
}
