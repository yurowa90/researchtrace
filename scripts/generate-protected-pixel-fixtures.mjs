// TEST ONLY. No automatic font discovery, dependency install, or existing PDF rewrite.
// TRACE_SYNTHETIC_PYTHON=/existing/python TRACE_SYNTHETIC_FONT=/existing/font.ttf
// node scripts/generate-protected-pixel-fixtures.mjs --all
// Without --all, generate only the combined three-path base.
// To add only the open-stroke case without touching existing PDFs, pass body-stroke.
// New boundary cases may likewise be passed by name, without --all.
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import {
  PROTECTED_PIXEL_CASES,
  protectedPixelFilename,
  protectedPixelFixture,
} from "../tests/fixtures/record-extract/protected-pixel-corpus.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const python = process.env.TRACE_SYNTHETIC_PYTHON;
const font = process.env.TRACE_SYNTHETIC_FONT;
if (!python || !font) throw Error("EXPLICIT_EXISTING_PYTHON_AND_FONT_REQUIRED");
await readFile(font);
const args = process.argv.slice(2);
const cases =
  args.length === 0
    ? ["base"]
    : args.length === 1 && args[0] === "--all"
      ? PROTECTED_PIXEL_CASES
      : args;
if (
  cases.some((kind) => !PROTECTED_PIXEL_CASES.includes(kind)) ||
  new Set(cases).size !== cases.length
)
  throw Error("UNKNOWN_OR_DUPLICATE_PUBLIC_PIXEL_CASE");
const payload = {
  font,
  variants: cases.map((kind) => ({
    kind,
    destination: resolve(root, "tests/fixtures/record-extract/pdf", protectedPixelFilename(kind)),
    pages: protectedPixelFixture(kind).pages,
  })),
};
const code = String.raw`
import io,json,sys
from pathlib import Path
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
p=json.load(sys.stdin)
for variant in p['variants']:
 if Path(variant['destination']).exists(): raise RuntimeError('REFUSE_EXISTING_PUBLIC_FIXTURE')
font=TTFont('ProtectedPixelPublic',p['font'])
if any(ord(ch) not in font.face.charToGlyph for v in p['variants'] for page in v['pages'] for item in page['items'] for ch in item['text']):
 raise RuntimeError('SYNTHETIC_FONT_MISSING_GLYPH')
pdfmetrics.registerFont(font)
outputs=[]
for v in p['variants']:
 stream=io.BytesIO()
 c=canvas.Canvas(stream,pagesize=(750,1050),pageCompression=1,invariant=1,initialFontName='ProtectedPixelPublic',initialFontSize=10.5)
 c.setTitle('TEST ONLY protected pixel '+v['kind'])
 for page in v['pages']:
  c.setStrokeColorRGB(.07,.07,.07); c.setLineWidth(.525)
  for r in page['structure']['rules']:
   c.line(r['x0']*750,(1-r['y0'])*1050,r['x1']*750,(1-r['y1'])*1050)
  for x0,y0,x1,y1 in page.get('publicTestRectStrokes',[]):
   c.rect(x0*750,(1-y1)*1050,(x1-x0)*750,(y1-y0)*1050,stroke=1,fill=0)
  for commands in page.get('publicTestBoundaryPaths',[]):
   path=c.beginPath()
   for op,x,y in commands:
    if op=='M': path.moveTo(x*750,(1-y)*1050)
    elif op=='L': path.lineTo(x*750,(1-y)*1050)
    elif op=='Z': path.close()
    else: raise RuntimeError('PUBLIC_BOUNDARY_PATH_COMMAND_NOT_ALLOWED')
   c.drawPath(path,stroke=1,fill=0)
  c.setFillColorRGB(.07,.07,.07)
  for item in page['items']:
   text=item['text']; size=10.5
   width=pdfmetrics.stringWidth(text,'ProtectedPixelPublic',size)
   t=c.beginText(item['x']*750,(1-item['y'])*1050-size)
   t.setFont('ProtectedPixelPublic',size)
   if width>item['width']*750: t.setHorizScale(item['width']*750/width*100)
   t.textOut(text); c.drawText(t)
  for overlay in page.get('publicTestOverlays',[]):
   x,y,w,h=overlay['box']; color=overlay['color']
   c.saveState(); c.setFillColorRGB(color,color,color)
   c.rect(x*750,(1-y-h)*1050,w*750,h*1050,stroke=0,fill=1); c.restoreState()
  for overlay in page.get('publicTestStrokeOverlays',[]):
   color=overlay['color']
   c.saveState(); c.setStrokeColorRGB(color,color,color); c.setLineWidth(overlay['width'])
   path=c.beginPath()
   path.moveTo(overlay['x0']*750,(1-overlay['y0'])*1050)
   path.lineTo(overlay['x1']*750,(1-overlay['y1'])*1050)
   c.drawPath(path,stroke=1,fill=0); c.restoreState()
  for overlay in page.get('publicTestPathOverlays',[]):
   color=overlay['color']
   c.saveState(); c.setStrokeColorRGB(color,color,color); c.setLineWidth(overlay['width'])
   path=c.beginPath()
   for op,x,y in overlay['commands']:
    if op=='M': path.moveTo(x*750,(1-y)*1050)
    elif op=='L': path.lineTo(x*750,(1-y)*1050)
    else: raise RuntimeError('PUBLIC_PATH_COMMAND_NOT_ALLOWED')
   c.drawPath(path,stroke=1,fill=0); c.restoreState()
  c.showPage()
 c.save(); data=stream.getvalue()
 if len(data)>=1000000: raise RuntimeError('SYNTHETIC_PDF_TOO_LARGE')
 outputs.append((v['destination'],data))
for destination,data in outputs:
 with open(destination,'xb') as f: f.write(data)
 print(Path(destination).name, len(data))
`;
const result = spawnSync(python, ["-c", code], {
  cwd: root,
  input: JSON.stringify(payload),
  encoding: "utf8",
  maxBuffer: 65536,
});
if (result.status !== 0) throw Error("PUBLIC_PIXEL_FIXTURE_GENERATION_FAILED: " + result.stderr);
process.stdout.write(result.stdout);
