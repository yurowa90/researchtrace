// TEST ONLY. Explicit existing Python/reportlab/font required; no installs.
// Generate control and non-core cases first. Chief runs the browser control test
// and reads PUBLIC_NOOP_CORE_PIXEL=X,Y,G from real glyph contribution, native
// opaque-page RGBA and real text support. Glyph alpha need not be opaque.
// Then: node scripts/generate-noop-background-fixtures.mjs late-samecolor before-samecolor --core-pixel=X,Y,G
// This generator never guesses a glyph core and refuses every existing output.
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import {
  NOOP_BACKGROUND_CASES,
  noopBackgroundFilename,
  noopBackgroundFixture,
} from "../tests/fixtures/record-extract/noop-background-corpus.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const python = process.env.TRACE_SYNTHETIC_PYTHON;
const font = process.env.TRACE_SYNTHETIC_FONT;
if (!python || !font) throw Error("EXPLICIT_EXISTING_PYTHON_AND_FONT_REQUIRED");
await readFile(font);
const args = process.argv.slice(2);
const coreArgs = args.filter((arg) => arg.startsWith("--core-pixel="));
if (coreArgs.length > 1) throw Error("DUPLICATE_PUBLIC_CORE_PIXEL");
const core = coreArgs[0]?.slice("--core-pixel=".length).split(",").map(Number);
const selected = args.filter((arg) => !arg.startsWith("--core-pixel="));
const cases = selected.length
  ? selected
  : NOOP_BACKGROUND_CASES.filter((kind) => !kind.includes("samecolor"));
if (new Set(cases).size !== cases.length) throw Error("DUPLICATE_PUBLIC_NOOP_CASE");
const payload = {
  font,
  variants: cases.map((kind) => ({
    kind,
    destination: resolve(root, "tests/fixtures/record-extract/pdf", noopBackgroundFilename(kind)),
    pages: noopBackgroundFixture(kind, core).pages,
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
font=TTFont('NoopPublic',p['font'])
if any(ord(ch) not in font.face.charToGlyph for v in p['variants'] for page in v['pages'] for item in page['items'] for ch in item['text']):
 raise RuntimeError('SYNTHETIC_FONT_MISSING_GLYPH')
pdfmetrics.registerFont(font)
outputs=[]
for v in p['variants']:
 stream=io.BytesIO()
 c=canvas.Canvas(stream,pagesize=(750,1050),pageCompression=1,invariant=1,initialFontName='NoopPublic',initialFontSize=10.5)
 c.setTitle('TEST ONLY no-op background '+v['kind'])
 for page in v['pages']:
  if 'coverPixel' in page.get('publicNoop',{}):
   x,y,g=page['publicNoop']['coverPixel']
   c.setSubject('Measured public native pixel X=%d Y=%d gray=%d alpha=255'%(x,y,g))
 def text(item):
  c.setFillColorRGB(.07,.07,.07)
  width=pdfmetrics.stringWidth(item['text'],'NoopPublic',10.5)
  t=c.beginText(item['x']*750,(1-item['y'])*1050-10.5)
  t.setFont('NoopPublic',10.5)
  if width>item['width']*750: t.setHorizScale(item['width']*750/width*100)
  t.textOut(item['text']); c.drawText(t)
 def fill(box,color):
  x,y,w,h=box
  c.saveState(); c.setFillColorRGB(color,color,color)
  c.rect(x*750,(1-y-h)*1050,w*750,h*1050,stroke=0,fill=1); c.restoreState()
 def core(spec):
  x,y,g=spec['coverPixel']
  fill([x/750,y/1050,1/750,1/1050],g/255)
 for page in v['pages']:
  spec=page.get('publicNoop'); kind=spec['kind'] if spec else 'control'
  # All ordering changes are real PDF operators. Earlier header is spatially
  # disjoint; later target text is inside the background rectangle.
  if kind=='prior-disjoint': text(page['items'][0])
  if kind in ('before-all','prior-disjoint'): fill(spec['textBox'],1)
  if kind=='before-samecolor': core(spec)
  if kind=='clipped-noop':
   x,y,w,h=spec['textBox']; c.saveState()
   path=c.beginPath(); path.rect(x*750,(1-y-h)*1050,w*750/2,h*1050)
   c.clipPath(path,stroke=0,fill=0); fill(spec['textBox'],1); c.restoreState()
  if kind=='visible-fill': fill(spec['blankBox'],0)
  c.setStrokeColorRGB(.07,.07,.07); c.setLineWidth(.525)
  for r in page['structure']['rules']:
   c.line(r['x0']*750,(1-r['y0'])*1050,r['x1']*750,(1-r['y1'])*1050)
  for i,item in enumerate(page['items']):
   if kind!='prior-disjoint' or i!=0: text(item)
  # This noop is AFTER all text but spatially disjoint from all glyph support.
  if kind=='blank-body': fill(spec['blankBox'],1)
  if kind=='late-white': fill(spec['textBox'],1)
  if kind=='late-samecolor': core(spec)
  c.showPage()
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
if (result.status !== 0) throw Error("PUBLIC_NOOP_GENERATION_FAILED: " + result.stderr);
process.stdout.write(result.stdout);
