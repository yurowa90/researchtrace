// TEST ONLY: two source glyphs in a small native PDF, never a student record.
// Existing local ReportLab/Nanum only; no installation or existing-file rewrite.
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
if (process.argv.length !== 2) throw Error("NO_INPUT_OVERRIDE_ALLOWED");
const font = process.env.TRACE_SYNTHETIC_FONT;
if (!font) throw Error("EXPLICIT_EXISTING_NANUM_FONT_REQUIRED");
await readFile(font);
const python = resolve(root, "work/p8-review/synthetic-venv/bin/python");
const code = String.raw`
import io,json,sys,hashlib
from pathlib import Path
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
payload=json.load(sys.stdin)
directory=Path('tests/fixtures/record-extract/pdf')
variants=[('control',140),('overlap',30)]
destinations=[directory/('synthetic-text-overwrite-'+name+'.pdf') for name,x in variants]
if any(path.exists() for path in destinations): raise RuntimeError('REFUSE_EXISTING_PUBLIC_FIXTURE')
font=TTFont('PublicTextOverwrite',payload['font'])
if ord('가') not in font.face.charToGlyph: raise RuntimeError('SYNTHETIC_FONT_MISSING_GLYPH')
pdfmetrics.registerFont(font)
outputs=[]
for (name,second_x),destination in zip(variants,destinations):
 stream=io.BytesIO()
 c=canvas.Canvas(stream,pagesize=(240,120),pageCompression=1,invariant=1,
   initialFontName='PublicTextOverwrite',initialFontSize=40)
 c.setTitle('TEST ONLY native text overwrite '+name)
 c.setFillColorRGB(0,0,0)
 for x in [30,second_x]:
  t=c.beginText(x,40)
  t.setFont('PublicTextOverwrite',40)
  t.setHorizScale(100)
  t.setTextRenderMode(0)
  t.textOut('가')
  c.drawText(t)
 c.showPage()
 c.save()
 outputs.append((destination,stream.getvalue()))
for destination,data in outputs:
 with destination.open('xb') as stream: stream.write(data)
 print(destination.name,len(data),hashlib.sha256(data).hexdigest())
`;
const result = spawnSync(python, ["-c", code], {
  cwd: root,
  input: JSON.stringify({ font }),
  encoding: "utf8",
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
if (result.status !== 0) throw Error("PUBLIC_TEXT_OVERWRITE_GENERATION_FAILED");
