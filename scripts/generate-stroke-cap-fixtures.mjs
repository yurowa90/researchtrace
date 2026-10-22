// TEST ONLY: explicit existing Python/reportlab/font. No install or overwrite.
// First generate defaults. Chief runs public butt control, which measures
// CAP_ENDPOINT_PIXEL=X,Y from actual text support + original native RGBA.
// Then generate four endpoint variants using --endpoint-pixel=X,Y.
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  STROKE_CAP_CASES,
  strokeCapFilename,
  strokeCapFixture,
} from "../tests/fixtures/record-extract/stroke-cap-corpus.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
const python = process.env.TRACE_SYNTHETIC_PYTHON,
  font = process.env.TRACE_SYNTHETIC_FONT;
if (!python || !font) throw Error("EXPLICIT_EXISTING_PYTHON_AND_FONT_REQUIRED");
await readFile(font);
const args = process.argv.slice(2),
  pixelArgs = args.filter((x) => x.startsWith("--endpoint-pixel="));
if (pixelArgs.length > 1) throw Error("DUPLICATE_PUBLIC_ENDPOINT_PIXEL");
const pixel = pixelArgs[0]?.slice("--endpoint-pixel=".length).split(",").map(Number);
const names = args.filter((x) => !x.startsWith("--endpoint-pixel="));
const cases = names.length ? names : STROKE_CAP_CASES.filter((x) => !x.startsWith("endpoint-"));
if (new Set(cases).size !== cases.length) throw Error("DUPLICATE_PUBLIC_CAP_CASE");
const payload = {
  font,
  variants: cases.map((kind) => ({
    kind,
    pages: strokeCapFixture(kind, pixel).pages,
    destination: resolve(root, "tests/fixtures/record-extract/pdf", strokeCapFilename(kind)),
  })),
};
const code = String.raw`
import io,json,sys
from pathlib import Path
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
p=json.load(sys.stdin)
for v in p['variants']:
 if Path(v['destination']).exists(): raise RuntimeError('REFUSE_EXISTING_PUBLIC_FIXTURE')
font=TTFont('CapPublic',p['font'])
if any(ord(ch) not in font.face.charToGlyph for v in p['variants'] for page in v['pages'] for item in page['items'] for ch in item['text']):
 raise RuntimeError('SYNTHETIC_FONT_MISSING_GLYPH')
pdfmetrics.registerFont(font)
outputs=[]
for v in p['variants']:
 stream=io.BytesIO()
 c=canvas.Canvas(stream,pagesize=(750,1050),pageCompression=1,invariant=1,initialFontName='CapPublic',initialFontSize=10.5)
 c.setTitle('TEST ONLY stroke cap '+v['kind'])
 for page in v['pages']:
  spec=page.get('publicCap'); kind=spec['kind'] if spec else ''
  c.saveState()
  if spec: c.translate(0,-spec['phase'])
  c.setStrokeColorRGB(.07,.07,.07); c.setLineWidth(.525); c.setLineCap(0)
  endpoint=kind.startswith('endpoint-'); internal=kind.startswith('internal-')
  target=[]
  for r in page['structure']['rules']:
   selected=spec and r['y0']==.485 and r['y1']==.485 and sorted([r['x0'],r['x1']])==[.24,.52]
   if selected and not endpoint and not internal:
    target.append(r); continue
   c.line(r['x0']*750,(1-r['y0'])*1050,r['x1']*750,(1-r['y1'])*1050)
  if spec and not endpoint and not internal and not target: raise RuntimeError('PUBLIC_CAP_BORDER_SOURCE_MISSING')
  def capstroke():
   c.saveState(); c.setLineWidth(spec['width'])
   if spec['cap']==3: c._code.append('3 J')
   else: c.setLineCap(spec['cap'])
   if endpoint:
    x,y=spec['endpointPixel']; end=x-.25; start=end-15
    yy=1050-(y+.5)+spec['phase']
    c.line(start,yy,end,yy)
   elif internal: c.line(.30*750,(1-.50)*1050,.32*750,(1-.50)*1050)
   else:
    if kind.startswith('clip-'):
     path=c.beginPath(); path.rect(.24*750,(1-.49)*1050,.14*750,.01*1050)
     c.clipPath(path,stroke=0,fill=0)
    c.line(.24*750,(1-.485)*1050,.52*750,(1-.485)*1050)
   c.restoreState()
  if spec and not kind.startswith('endpoint-after-'): capstroke()
  c.setFillColorRGB(.07,.07,.07)
  for item in page['items']:
   width=pdfmetrics.stringWidth(item['text'],'CapPublic',10.5)
   t=c.beginText(item['x']*750,(1-item['y'])*1050-10.5); t.setFont('CapPublic',10.5)
   if width>item['width']*750: t.setHorizScale(item['width']*750/width*100)
   t.textOut(item['text']); c.drawText(t)
  if spec and kind.startswith('endpoint-after-'): capstroke()
  c.restoreState(); c.showPage()
 c.save(); data=stream.getvalue()
 if len(data)>=1000000: raise RuntimeError('SYNTHETIC_PDF_TOO_LARGE')
 outputs.append((v['destination'],data))
for destination,data in outputs:
 with open(destination,'xb') as f: f.write(data)
 print(Path(destination).name,len(data))
`;
const result = spawnSync(python, ["-c", code], {
  cwd: root,
  input: JSON.stringify(payload),
  encoding: "utf8",
  maxBuffer: 65536,
});
if (result.status !== 0) throw Error("PUBLIC_CAP_GENERATION_FAILED: " + result.stderr);
process.stdout.write(result.stdout);
