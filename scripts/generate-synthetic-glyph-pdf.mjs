// TEST ONLY: reuse the embedded font of the public synthetic fixture, not local records.
// Requires an existing Python with pypdf; does not install packages.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const python = String.raw`
from pathlib import Path
from pypdf import PdfReader, PdfWriter
from pypdf.generic import DecodedStreamObject, NameObject
root=Path('tests/fixtures/record-extract/pdf')
reader=PdfReader(root/'synthetic-native-2022.pdf')
page=reader.pages[0]
fonts=page['/Resources']['/Font']
font=next(k for k,v in fonts.items() if v.get_object()['/Subtype']=='/TrueType')
stream=DecodedStreamObject()
stream.set_data(('0 0 0 rg\nBT '+font+' 10 Tf 1 0 0 1 60 900 Tm (ABC) Tj ET\nBT '+font+' 200 Tf 1 0 0 1 60 500 Tm (ABC) Tj ET\n').encode('ascii'))
page[NameObject('/Contents')]=stream
writer=PdfWriter(); writer.add_page(page)
writer.add_metadata({'/Title':'TEST ONLY glyph clamp from public synthetic embedded font'})
with (root/'synthetic-glyph-clamp.pdf').open('wb') as f: writer.write(f)
# A second fixture adds only public synthetic stroke text; no local source input.
stream2=DecodedStreamObject()
stream2.set_data(('0 0 0 rg 0 0 0 RG 0.33333 w\nBT '+font+' 10 Tf 1 Tr 1 0 0 1 60 850 Tm (ABC) Tj ET\nBT '+font+' 32 Tf 2 Tr 1 0 0 1 60 700 Tm (ABC) Tj ET\nBT '+font+' 200 Tf 2 Tr 1 0 0 1 60 400 Tm (ABC) Tj ET\n').encode('ascii'))
page[NameObject('/Contents')]=stream2
writer2=PdfWriter(); writer2.add_page(page)
writer2.add_metadata({'/Title':'TEST ONLY stroke modes from public synthetic embedded font'})
with (root/'synthetic-glyph-stroke.pdf').open('wb') as f: writer2.write(f)
# Nested rectangle clips plus a restored outer state, only public synthetic ABC.
stream3=DecodedStreamObject()
stream3.set_data(('0 0 0 rg 0 0 0 RG 0.33333 w\nq 40 780 260 160 re W n\nBT '+font+' 32 Tf 0 Tr 1 0 0 1 60 900 Tm (ABC) Tj ET\nq 50 810 220 80 re W* n\nBT '+font+' 32 Tf 2 Tr 1 0 0 1 60 840 Tm (ABC) Tj ET\nQ Q\nBT '+font+' 10 Tf 1 Tr 1 0 0 1 60 650 Tm (ABC) Tj ET\n').encode('ascii'))
page[NameObject('/Contents')]=stream3
writer3=PdfWriter(); writer3.add_page(page)
writer3.add_metadata({'/Title':'TEST ONLY rectangular clips from public synthetic font'})
with (root/'synthetic-glyph-clip.pdf').open('wb') as f: writer3.write(f)
# Dashes affect public synthetic drawing state; only solid/reset text is stroked.
stream4=DecodedStreamObject()
stream4.set_data(('0 0 0 rg 0 0 0 RG 0.33333 w\n[3 2] 1 d 40 950 m 300 950 l S\nBT '+font+' 32 Tf 0 Tr 1 0 0 1 60 900 Tm (ABC) Tj ET\n[] 0 d\nBT '+font+' 32 Tf 2 Tr 1 0 0 1 60 800 Tm (ABC) Tj ET\nq [2 1] 0 d 40 740 m 300 740 l S Q\nBT '+font+' 10 Tf 1 Tr 1 0 0 1 60 650 Tm (ABC) Tj ET\n').encode('ascii'))
page[NameObject('/Contents')]=stream4
writer4=PdfWriter(); writer4.add_page(page)
writer4.add_metadata({'/Title':'TEST ONLY dashed drawings and solid glyph strokes'})
with (root/'synthetic-glyph-dash-state.pdf').open('wb') as f: writer4.write(f)

`;
const result = spawnSync(process.env.TRACE_SYNTHETIC_PYTHON || "python3", ["-c", python], {
  cwd: root,
  encoding: "utf8",
});
if (result.status !== 0) throw new Error("SYNTHETIC_GLYPH_PDF_GENERATION_FAILED: " + result.stderr);
