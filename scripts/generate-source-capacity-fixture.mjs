// New public fixture only. Uses the same ReportLab/Nanum rendering method as
// generate-synthetic-native-pdf.mjs; no original PDF or product is rewritten.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { access, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  SOURCE_CAPACITY_TARGET as target,
  SOURCE_CAPACITY_GRADES as grades,
  SOURCE_CAPACITY_SUBJECTS as subjects,
  SOURCE_CAPACITY_INDIVIDUAL as individual,
  SOURCE_CAPACITY_BEHAVIOR as behavior,
  sourceCapacityFixture,
  sourceCapacityStats,
} from "../tests/fixtures/record-extract/source-capacity-corpus.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const fixture = sourceCapacityFixture(),
  stats = sourceCapacityStats(fixture.pages);
assert.deepEqual(stats, target.pageStats, "DECLARED_SOURCE_COUNTS_BEFORE_PDF_GENERATION");
assert.equal(
  stats.reduce((sum, p) => sum + p.totalCharacters, 0),
  target.sourceCharacters,
);
assert.ok(target.sourceCharacters < target.maximumSourceCharacters);
assert.equal(fixture.pages.length, 10);
assert.equal(grades.length, 14);
assert.equal(subjects.length, 14);
assert.equal(individual.length, 12);
assert.equal(behavior.length, 12);
for (const [i, p] of fixture.pages.entries()) {
  assert.equal(p.page, i + 1);
  assert.equal(p.hasImages, false);
  assert.equal(p.structure.images.length, 0);
  assert.equal(p.structure.hazards.length, 0);
  for (const item of p.items) {
    assert.ok(item.text.length > 0 && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/u.test(item.text));
    assert.ok(
      item.x >= 0 &&
        item.y >= 0 &&
        item.width > 0 &&
        item.height > 0 &&
        item.x + item.width <= 1 &&
        item.y + item.height <= 1,
    );
  }
  for (const r of p.structure.rules)
    assert.ok(
      (r.x0 === r.x1 || r.y0 === r.y1) && [r.x0, r.x1, r.y0, r.y1].every((v) => v >= 0 && v <= 1),
    );
}
if (process.argv.includes("--source-only")) {
  process.stdout.write(
    JSON.stringify(
      { scope: "source declaration only; PDF/native not run", target, stats },
      null,
      2,
    ) + "\n",
  );
} else {
  const python = process.env.TRACE_SYNTHETIC_PYTHON;
  const font = process.env.TRACE_SYNTHETIC_FONT;
  assert.ok(
    python?.startsWith("/") && font?.startsWith("/"),
    "EXPLICIT_EXISTING_PYTHON_AND_FONT_REQUIRED",
  );
  await access(python);
  await readFile(font);
  const destination = resolve(root, "tests/fixtures/record-extract/pdf", target.filename);
  let exists = false;
  try {
    await access(destination);
    exists = true;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  assert.equal(exists, false, "NEW_DESTINATION_ONLY_NO_OVERWRITE");
  const renderer = String.raw`
import io,json,sys
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
payload=json.load(sys.stdin)
font=TTFont('SyntheticKorean',payload['font'])
missing=sorted({ord(ch) for p in payload['pages'] for item in p['items'] for ch in item['text'] if ord(ch) not in font.face.charToGlyph})
if missing: raise RuntimeError('SOURCE_CAPACITY_FONT_MISSING_GLYPH')
pdfmetrics.registerFont(font)
buffer=io.BytesIO()
c=canvas.Canvas(buffer,pagesize=(750,1050),pageCompression=1,invariant=1,initialFontName='SyntheticKorean',initialFontSize=10.5)
c.setTitle('TEST ONLY public ten-page source capacity record')
for page in payload['pages']:
 c.setStrokeColorRGB(.07,.07,.07);c.setLineWidth(.525)
 for r in page['structure']['rules']:
  c.line(r['x0']*750,(1-r['y0'])*1050,r['x1']*750,(1-r['y1'])*1050)
 c.setFillColorRGB(.07,.07,.07)
 for item in page['items']:
  text=item['text'];size=10.5
  measured=pdfmetrics.stringWidth(text,'SyntheticKorean',size)
  t=c.beginText(item['x']*750,(1-item['y'])*1050-size)
  t.setFont('SyntheticKorean',size)
  if measured>item['width']*750:t.setHorizScale(item['width']*750/measured*100)
  t.textOut(text);c.drawText(t)
 c.showPage()
c.save()
sys.stdout.buffer.write(buffer.getvalue())
`;
  const output = spawnSync(python, ["-c", renderer], {
    input: JSON.stringify({ font, pages: fixture.pages }),
    maxBuffer: 8 * 2 ** 20,
  });
  assert.equal(output.status, 0, "LOCAL_PUBLIC_RENDERER_FAILED: " + output.stderr.toString());
  const pdf = output.stdout;
  assert.ok(pdf.subarray(0, 5).equals(Buffer.from("%PDF-")) && pdf.length < 1_000_000);
  assert.equal(
    (pdf.toString("latin1").match(/\/Type\s*\/Page\b/gu) ?? []).length,
    10,
    "TEN_WRITTEN_PAGE_OBJECTS",
  );
  await writeFile(destination, pdf, { flag: "wx" });
  process.stdout.write(
    JSON.stringify(
      {
        scope: "public PDF generated; no browser/native acceptance run",
        filename: target.filename,
        pages: 10,
        bytes: pdf.length,
        sha256: createHash("sha256").update(pdf).digest("hex"),
        sourceCharacters: target.sourceCharacters,
        semanticFields: { grades: 14, attendance: 2, activities: 19 },
        stats,
      },
      null,
      2,
    ) + "\n",
  );
}
