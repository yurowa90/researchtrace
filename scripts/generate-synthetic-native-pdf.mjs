// TEST ONLY: native positive-axis PDF from the public ruled fixture, never real records.
// Requires a local Python with reportlab; set TRACE_SYNTHETIC_PYTHON if necessary.
import { spawnSync } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ruledRecordFixture, ruledText } from "../tests/fixtures/record-extract/ruled-corpus.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const font =
  process.env.TRACE_SYNTHETIC_FONT ||
  resolve(process.env.HOME, "Library/Fonts/NanumGothicCoding-Regular.ttf");
await readFile(font); // Require an explicitly available Korean font, never tofu fallback.
await mkdir(resolve(root, "tests/fixtures/record-extract/pdf"), { recursive: true });
const python = String.raw`
import json,sys
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
payload=json.load(sys.stdin)
font=TTFont('SyntheticKorean',payload['font'])
if any(ord(ch) not in font.face.charToGlyph for p in payload['pages'] for i in p['items'] for ch in i['text']):
 raise RuntimeError('SYNTHETIC_FONT_MISSING_GLYPH')
pdfmetrics.registerFont(font)
c=canvas.Canvas(payload['destination'],pagesize=(750,1050),pageCompression=1,invariant=1,initialFontName='SyntheticKorean',initialFontSize=10.5)
c.setTitle('TEST ONLY synthetic native record')
def white_backdrops(page):
 c.saveState(); c.setFillColorRGB(1,1,1)
 for item in page['items']:
  # Public fixture cell backdrops, not a product observation ROI or padding rule.
  c.rect(item['x']*750-4,(1-item['y'])*1050-10.5-4,item['width']*750+8,18.5,stroke=0,fill=1)
 c.restoreState()
for page in payload['pages']:
 if payload.get('background')=='prefix':
  white_backdrops(page)
 c.setStrokeColorRGB(.07,.07,.07); c.setLineWidth(.525)
 for r in page['structure']['rules']:
  c.line(r['x0']*750,(1-r['y0'])*1050,r['x1']*750,(1-r['y1'])*1050)
 c.setFillColorRGB(.07,.07,.07)
 for item in page['items']:
  text=item['text']; size=10.5
  width=pdfmetrics.stringWidth(text,'SyntheticKorean',size)
  t=c.beginText(item['x']*750,(1-item['y'])*1050-size)
  t.setFont('SyntheticKorean',size)
  if width>item['width']*750: t.setHorizScale(item['width']*750/width*100)
  t.textOut(text); c.drawText(t)
 if payload.get('background')=='suffix':
  white_backdrops(page)
 c.showPage()
c.save()
`;
const variants = process.argv.includes("--background-only")
  ? ["native-prefix-background", "native-suffix-background"]
  : process.argv.includes("--unresolved-remark-only")
    ? ["native-unresolved-remark"]
    : process.argv.includes("--pending-title-only")
      ? ["native-pending-title"]
      : ["native", "native-empty-liberal"];
for (const variant of variants) {
  const pages = ruledRecordFixture().pages;
  if (variant === "native-unresolved-remark") {
    const page = pages[1];
    ruledText(page, "가상", 0.912, 0.1745, 0.044);
    ruledText(page, "표기", 0.912, 0.1865, 0.044);
    ruledText(page, "확인", 0.912, 0.2295, 0.044);
    ruledText(page, "필요", 0.912, 0.2415, 0.044);
  }
  if (variant === "native-pending-title") {
    const page = pages[1];
    page.items.find((item) => item.text === "(1학기) 가상 수학: 자료를 비교함.").text =
      "(1학기) 가상 수학:";
    page.items.find((item) => item.text === "결론: 결과를 설명함.").text = "자료를 비교함.";
    ruledText(page, "결론: 결과를 설명함.", 0.046, 0.68, 0.72);
  }
  if (variant === "native-empty-liberal") {
    const page = pages[1];
    page.items = page.items.filter((item) => !(item.y >= 0.485 && item.y + item.height <= 0.53));
    const xs = [0.04, 0.52, 0.64, 0.84, 0.96];
    for (let i = 0; i < xs.length - 1; i++) {
      const x0 = xs[i],
        x1 = xs[i + 1],
        y0 = 0.53,
        y1 = 0.55;
      page.structure.rules.push(
        { x0, y0, x1, y1: y0 },
        { x0: x1, y0, x1, y1 },
        { x0: x1, y0: y1, x1: x0, y1 },
        { x0, y0: y1, x1: x0, y1: y0 },
      );
    }
    ruledText(page, "이수학점합계", 0.046, 0.5345, 0.15, 0.011);
  }
  const destination = resolve(
    root,
    `tests/fixtures/record-extract/pdf/synthetic-${variant}-2022.pdf`,
  );
  const result = spawnSync(process.env.TRACE_SYNTHETIC_PYTHON || "python3", ["-c", python], {
    input: JSON.stringify({
      font,
      destination,
      pages,
      background:
        variant === "native-prefix-background"
          ? "prefix"
          : variant === "native-suffix-background"
            ? "suffix"
            : undefined,
    }),
    encoding: "utf8",
  });
  if (result.status !== 0) throw new Error("SYNTHETIC_PDF_GENERATION_FAILED: " + result.stderr);
  const bytes = await readFile(destination);
  if (bytes.length >= 1_000_000) throw new Error("SYNTHETIC_PDF_TOO_LARGE");
  console.log(`TEST ONLY ${variant} 2022: 3 pages, ${bytes.length} bytes`);
}
