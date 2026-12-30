// Dedicated minimal C3 fixture; original full-form generator is preserved.
// TEST ONLY: explicit existing Python/reportlab/font, no install or overwrite.
import { spawnSync } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { resolve, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import {
  MARKER_PDF_CASES,
  markerObservationFilename,
  markerObservationFixture,
} from "../tests/fixtures/record-extract/mode2-marker-minimal-corpus.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const python = process.env.TRACE_SYNTHETIC_PYTHON;
const font = process.env.TRACE_SYNTHETIC_FONT;
if (!python || !font || !isAbsolute(python) || !isAbsolute(font))
  throw Error("EXPLICIT_EXISTING_ABSOLUTE_PYTHON_AND_FONT_REQUIRED");
await readFile(font);
if (!(await stat(python)).isFile()) throw Error("EXISTING_PYTHON_REQUIRED");
const args = process.argv.slice(2);
const destinations = args.filter((arg) => arg.startsWith("--out-dir="));
if (destinations.length > 1) throw Error("DUPLICATE_OUTPUT_DIRECTORY");
const output = destinations[0]?.slice("--out-dir=".length);
if (output !== undefined && (!output || !isAbsolute(output)))
  throw Error("ABSOLUTE_EXISTING_OUTPUT_DIRECTORY_REQUIRED");
const directory = output ?? resolve(root, "tests/fixtures/record-extract/pdf");
if (!(await stat(directory)).isDirectory()) throw Error("EXISTING_OUTPUT_DIRECTORY_REQUIRED");
const names = args.filter((arg) => !arg.startsWith("--out-dir="));
const cases = names.length ? names : MARKER_PDF_CASES;
if (new Set(cases).size !== cases.length) throw Error("DUPLICATE_PUBLIC_MARKER_CASE");
const payload = {
  font,
  variants: cases.map((kind) => ({
    kind,
    pages: markerObservationFixture(kind).pages,
    destination: resolve(directory, markerObservationFilename(kind)),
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
font=TTFont('MarkerPublic',p['font'])
texts=[item['text'] for v in p['variants'] for page in v['pages'] for item in page['items']]
texts += [item['text'] for v in p['variants'] for page in v['pages'] for item in page.get('publicMarker',{}).get('extraText',[])]
if any(ord(ch) not in font.face.charToGlyph for text in texts for ch in text):
 raise RuntimeError('SYNTHETIC_FONT_MISSING_GLYPH')
pdfmetrics.registerFont(font)
outputs=[]
for v in p['variants']:
 stream=io.BytesIO()
 c=canvas.Canvas(stream,pagesize=(750,1050),pageCompression=1,invariant=1,initialFontName='MarkerPublic',initialFontSize=10.5)
 c.setTitle('TEST ONLY marker observation '+v['kind'])
 for page in v['pages']:
  spec=page.get('publicMarker'); kind=spec['kind'] if spec else ''
  def line(e):
   c.line(e['x0']*750,(1-e['y0'])*1050,e['x1']*750,(1-e['y1'])*1050)
  def box(l,t,r,b):
   c.rect(l*750,(1-b)*1050,(r-l)*750,(b-t)*1050,stroke=0,fill=1)
  def clip(l,t,r,b):
   path=c.beginPath(); path.rect(l*750,(1-b)*1050,(r-l)*750,(b-t)*1050)
   c.clipPath(path,stroke=0,fill=0)
  def text(item):
   width=pdfmetrics.stringWidth(item['text'],'MarkerPublic',10.5)
   tt=c.beginText(item['x']*750,(1-item['y'])*1050-10.5)
   tt.setFont('MarkerPublic',10.5)
   tt.setTextRenderMode(2)
   if not item.get('publicMode2'): tt.setTextRenderMode(0)
   if width>item['width']*750: tt.setHorizScale(item['width']*750/width*100)
   tt.textOut(item['text']); c.drawText(tt)
  c.setStrokeColorRGB(.07,.07,.07); c.setLineWidth(.525); c.setLineCap(0)
  if spec and 'gridColor' in spec: c.setStrokeColorRGB(*([spec['gridColor']]*3))
  for e in page['structure']['rules']: line(e)
  if spec:
   c.saveState()
   if 'borderColor' in spec: c.setStrokeColorRGB(*([spec['borderColor']]*3))
   if kind=='clip-border': clip(.242,.48,.65,.54)
   for e in spec['borders']: line(e)
   c.restoreState()
  c.setFillColorRGB(.07,.07,.07)
  for item in page['items']: text(item)
  if spec and spec.get('mode2Covered'):
   c.saveState(); c.setFillColorRGB(1,1,1)
   item=next(i for i in page['items'] if i.get('publicCover'))
   c.rect(item['x']*750-4,(1-item['y'])*1050-14.5,item['width']*750+8,18.5,stroke=0,fill=1)
   c.restoreState()
  if spec and spec.get('mode2HalfCovered'):
   # Fixed upper half of the original source rectangle; never selected from ink.
   c.saveState(); c.setFillColorRGB(1,1,1)
   item=next(i for i in page['items'] if i.get('publicCover'))
   c.rect(item['x']*750-4,(1-item['y'])*1050-5.25,item['width']*750+8,9.25,stroke=0,fill=1)
   c.restoreState()
  if spec:
   for item in spec['extraText']:
    if item['phase']=='before': text(item)
   if kind=='global-erased-glyph':
    c.setFillColorRGB(1,1,1); box(.435,.495,.475,.515)
   def marker():
    c.saveState()
    c.setStrokeColorRGB(*([spec['color']]*3)); c.setLineWidth(spec['width']); c.setLineCap(spec['cap'])
    if kind=='clip-marker': clip(.245,.48,.635,.535)
    path=c.beginPath()
    path.moveTo(spec['p'][0]*750,(1-spec['p'][1])*1050)
    path.lineTo(spec['q'][0]*750,(1-spec['q'][1])*1050)
    if kind=='mixed-path':
     path.moveTo(.30*750,(1-.49)*1050); path.lineTo(.30*750,(1-.52)*1050)
    c.drawPath(path,stroke=1,fill=0); c.restoreState()
   marker()
   for neighbor in spec.get('additionalMarkers', []):
    c.saveState()
    c.setStrokeColorRGB(*([spec['color']]*3)); c.setLineWidth(spec['width']); c.setLineCap(spec['cap'])
    path=c.beginPath()
    path.moveTo(neighbor['p'][0]*750,(1-neighbor['p'][1])*1050)
    path.lineTo(neighbor['q'][0]*750,(1-neighbor['q'][1])*1050)
    c.drawPath(path,stroke=1,fill=0); c.restoreState()
   c.setFillColorRGB(.07,.07,.07)
   for item in spec['extraText']:
    if item['phase']=='after': text(item)
   if kind.startswith('marker-erase'):
    c.setFillColorRGB(1,1,1); box(.432,.503,.448,.512)
    if kind=='marker-erase-redraw': marker()
   if kind.startswith('border-erase'):
    c.setFillColorRGB(1,1,1); box(.30,.483,.32,.487)
    if kind=='border-erase-redraw':
     c.setStrokeColorRGB(.07,.07,.07); c.setLineWidth(.525); c.setLineCap(0)
     line({'x0':.24,'y0':.485,'x1':.52,'y1':.485})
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
if (result.status !== 0) throw Error("PUBLIC_MARKER_GENERATION_FAILED: " + result.stderr);
process.stdout.write(result.stdout);
