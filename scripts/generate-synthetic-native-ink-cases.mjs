// TEST ONLY: append white gap/occlusion rectangles to a public synthetic PDF.
// Geometry uses that PDF's own public subset widths, not student records.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const python = String.raw`
from pathlib import Path
import re
from pypdf import PdfReader,PdfWriter
from pypdf.generic import DecodedStreamObject,NameObject,ContentStream
root=Path('tests/fixtures/record-extract/pdf')
source=root/'synthetic-native-2022.pdf'
r=PdfReader(source)
resource=None;size=None;scale=1;target=False
for args,op in ContentStream(r.pages[1].get_contents(),r).operations:
 if op==b'Tm':target=abs(float(args[4])-34.5)<1e-8 and abs(float(args[5])-378)<1e-8
 elif op==b'Tf':resource=args[0];size=float(args[1])
 elif op==b'Tz':scale=float(args[0])/100
 elif op==b'Tj' and target:break
assert target and resource is not None and size>0 and scale>0
font=r.pages[1]['/Resources']['/Font'][resource].get_object()
assert font['/Subtype']=='/TrueType' 
cmap=font['/ToUnicode'].get_data().decode('ascii')
codes={}
for block in re.findall(r'beginbfchar(.*?)endbfchar',cmap,re.S):
 for code,value in re.findall(r'<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>',block):
  codes[bytes.fromhex(value).decode('utf-16-be')]=int(code,16)
widths=font['/Widths'];first=int(font['/FirstChar'])
def advance(text):return sum(float(widths[codes[ch]-first]) for ch in text)*size*scale/1000
text='(1학기) 가상 수학: 자료를 비교함.'
assert advance(text)<.72*750
space_start=.046*750+advance('(1학기)')
space=advance(' ');assert space>0
baseline=(1-.63)*1050-10.5
cases={
 'gap':(space_start+space*.35,baseline+2,space*.3,1),
 'cover':(space_start+space,baseline-.5,advance('가'),11.5),
}
for kind,box in cases.items():
 writer=PdfWriter()
 for p in r.pages:writer.add_page(p)
 page=writer.pages[1]
 payload=page.get_contents().get_data()+('\nq 1 1 1 rg %.8f %.8f %.8f %.8f re f Q\n'%box).encode('ascii')
 stream=DecodedStreamObject();stream.set_data(payload)
 page[NameObject('/Contents')]=writer._add_object(stream)
 writer.add_metadata({'/Title':'TEST ONLY native ink '+kind})
 destination=root/('synthetic-native-ink-'+kind+'.pdf')
 with destination.open('wb')as f:writer.write(f)
 assert destination.stat().st_size<1000000
`;
const result = spawnSync(process.env.TRACE_SYNTHETIC_PYTHON || "python3", ["-c", python], {
  cwd: root,
  encoding: "utf8",
});
if (result.status !== 0) throw new Error("SYNTHETIC_INK_CASE_GENERATION_FAILED: " + result.stderr);
