// TEST ONLY. Explicit existing absolute Python/reportlab/font; no discovery/install.
// Chief-only generation: TRACE_SYNTHETIC_PYTHON=/absolute/python
// TRACE_SYNTHETIC_FONT=/absolute/font.ttf node this-file.mjs [--out-dir=/existing/absolute/dir]
// Render path minimally copied from generate-marker-observation-fixtures.mjs:
// original rules -> unique marker borders -> text -> one M/L marker/remote stroke.
// The old generator lacks publicTestPathOverlays, so it cannot render F2 directly.
// No frozen corpus/generator/PDF is imported for execution or overwritten.
import { spawnSync } from "node:child_process";
import { readFile, stat, lstat } from "node:fs/promises";
import { resolve, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PRETEST_CASES,
  pretestFilename,
  markerHazardPretestFixture,
} from "../tests/fixtures/record-extract/marker-hazard-pretest-corpus.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));

// Pure plan export permits Node structure tests without Python, fonts or PDF I/O.
export function markerHazardGenerationPlan({ python, font, directory, kinds = PRETEST_CASES }) {
  if (![python, font].every((path) => typeof path === "string" && isAbsolute(path)))
    throw new Error("EXPLICIT_EXISTING_ABSOLUTE_PYTHON_AND_FONT_REQUIRED");
  if (typeof directory !== "string" || !isAbsolute(directory))
    throw new Error("ABSOLUTE_EXISTING_OUTPUT_DIRECTORY_REQUIRED");
  if (!Array.isArray(kinds) || !kinds.length || new Set(kinds).size !== kinds.length)
    throw new Error("INVALID_OR_DUPLICATE_MARKER_HAZARD_PRETEST_CASE");
  return {
    python,
    payload: {
      font,
      variants: kinds.map((kind) => ({
        kind,
        pages: markerHazardPretestFixture(kind).pages,
        destination: resolve(directory, pretestFilename(kind)),
      })),
    },
  };
}

export const MARKER_HAZARD_RENDERER = String.raw`
import io,json,sys
from pathlib import Path
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
p=json.load(sys.stdin)
for v in p['variants']:
 if Path(v['destination']).exists(): raise RuntimeError('REFUSE_EXISTING_PUBLIC_FIXTURE')
font=TTFont('MarkerHazardPublic',p['font'])
if any(ord(ch) not in font.face.charToGlyph for v in p['variants'] for page in v['pages'] for item in page['items'] for ch in item['text']):
 raise RuntimeError('SYNTHETIC_FONT_MISSING_GLYPH')
pdfmetrics.registerFont(font)
outputs=[]
for v in p['variants']:
 stream=io.BytesIO()
 c=canvas.Canvas(stream,pagesize=(750,1050),pageCompression=1,invariant=1,initialFontName='MarkerHazardPublic',initialFontSize=10.5)
 c.setTitle('TEST ONLY marker hazard pretest '+v['kind'])
 for page in v['pages']:
  spec=page.get('publicMarker')
  c.setStrokeColorRGB(.07,.07,.07); c.setLineWidth(.525); c.setLineCap(0)
  for e in page['structure']['rules']:
   c.line(e['x0']*750,(1-e['y0'])*1050,e['x1']*750,(1-e['y1'])*1050)
  if spec:
   for e in spec['borders']:
    c.line(e['x0']*750,(1-e['y0'])*1050,e['x1']*750,(1-e['y1'])*1050)
  c.setFillColorRGB(.07,.07,.07)
  for item in page['items']:
   width=pdfmetrics.stringWidth(item['text'],'MarkerHazardPublic',10.5)
   tt=c.beginText(item['x']*750,(1-item['y'])*1050-10.5)
   tt.setFont('MarkerHazardPublic',10.5)
   if width>item['width']*750: tt.setHorizScale(item['width']*750/width*100)
   tt.textOut(item['text']); c.drawText(tt)
  paths=list(page.get('publicTestPathOverlays',[]))
  if spec:
   paths.append({'commands':[['M',*spec['p']],['L',*spec['q']]],'width':spec['width'],'cap':spec['cap'],'color':spec['color']})
  for stroke in paths:
   if len(stroke['commands'])!=2 or [cmd[0] for cmd in stroke['commands']]!=['M','L']:
    raise RuntimeError('EXACT_SINGLE_SEGMENT_REQUIRED')
   c.saveState()
   c.setStrokeColorRGB(*([stroke['color']]*3)); c.setLineWidth(stroke['width']); c.setLineCap(stroke['cap'])
   path=c.beginPath()
   path.moveTo(stroke['commands'][0][1]*750,(1-stroke['commands'][0][2])*1050)
   path.lineTo(stroke['commands'][1][1]*750,(1-stroke['commands'][1][2])*1050)
   c.drawPath(path,stroke=1,fill=0); c.restoreState()
  c.showPage()
 c.save(); data=stream.getvalue()
 if len(data)>=1000000: raise RuntimeError('SYNTHETIC_PDF_TOO_LARGE')
 outputs.append((v['destination'],data))
for destination,data in outputs:
 with open(destination,'xb') as f: f.write(data)
 print(Path(destination).name,len(data))
`;

export async function requireNewDestinations(variants, inspect = lstat) {
  for (const variant of variants) {
    try {
      await inspect(variant.destination);
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    throw new Error("REFUSE_EXISTING_PUBLIC_FIXTURE");
  }
}

async function main() {
  const args = process.argv.slice(2),
    outputs = args.filter((arg) => arg.startsWith("--out-dir="));
  if (outputs.length > 1) throw new Error("DUPLICATE_OUTPUT_DIRECTORY");
  const names = args.filter((arg) => !arg.startsWith("--out-dir="));
  const plan = markerHazardGenerationPlan({
    python: process.env.TRACE_SYNTHETIC_PYTHON,
    font: process.env.TRACE_SYNTHETIC_FONT,
    directory: outputs.length
      ? outputs[0].slice("--out-dir=".length)
      : resolve(root, "tests/fixtures/record-extract/pdf"),
    kinds: names.length ? names : PRETEST_CASES,
  });
  if (!(await stat(plan.python)).isFile()) throw new Error("EXISTING_PYTHON_REQUIRED");
  if (!(await stat(plan.payload.font)).isFile()) throw new Error("EXISTING_FONT_REQUIRED");
  await readFile(plan.payload.font);
  if (!(await stat(resolve(plan.payload.variants[0].destination, ".."))).isDirectory())
    throw new Error("EXISTING_OUTPUT_DIRECTORY_REQUIRED");
  // Preflight every destination before Python; Python repeats the check and xb
  // supplies the final no-overwrite guard, including a competing creation.
  await requireNewDestinations(plan.payload.variants);
  const result = spawnSync(plan.python, ["-c", MARKER_HAZARD_RENDERER], {
    cwd: root,
    input: JSON.stringify(plan.payload),
    encoding: "utf8",
    maxBuffer: 65536,
  });
  if (result.error || result.status !== 0)
    throw new Error("MARKER_HAZARD_PRETEST_GENERATION_FAILED");
  process.stdout.write(result.stdout);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
