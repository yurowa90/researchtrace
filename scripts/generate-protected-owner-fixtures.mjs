// TEST ONLY. Copies one fixed public synthetic PDF, never a student document.
// Uses only the already approved local Python and its standard library.
// The embedded font and ToUnicode bytes stay identical; only one cloned PDF
// font's advance width and one native text operator differ. Never overwrites.
// v3 sets 400 Tz explicitly: earlier candidates did not clear the table border,
// so they did not establish a clean owner-only functional regression.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const controlOnly = process.argv.length === 3 && process.argv[2] === "--control-inset-only";
if (process.argv.length !== 2 && !controlOnly) throw Error("NO_INPUT_OVERRIDE_ALLOWED");
const python = resolve(root, "work/p8-review/synthetic-venv/bin/python");
const code = String.raw`
from pathlib import Path
import re, zlib, base64, hashlib, sys
root=Path.cwd()
directory=root/'tests/fixtures/record-extract/pdf'
variants=[('control-inset',b'50'),('mismatch',b'74.9')]
if sys.argv[1]=='control-inset-only': variants=variants[:1]
destinations=[directory/('synthetic-protected-owner-v3-'+kind+'.pdf') for kind,x in variants]
if any(path.exists() for path in destinations): raise RuntimeError('REFUSE_EXISTING_PUBLIC_FIXTURE')
source=(directory/'synthetic-protected-pixel-base.pdf').read_bytes()
start=int(re.search(rb'startxref\s+(\d+)\s+%%EOF\s*$',source).group(1))
xref=source[start:]
match=re.match(rb'xref\s+0 (\d+)\s*\n',xref)
assert match, 'FIXED_PUBLIC_XREF_CHANGED'
count=int(match.group(1))
entries=xref[match.end():].splitlines()[:count]
assert count==15 and entries[0].startswith(b'0000000000 65535 f')
offsets=[int(line[:10]) for line in entries[1:]]
objects={}
for number,(a,b) in enumerate(zip(offsets,offsets[1:]+[start]),1):
 raw=source[a:b].strip()
 prefix=str(number).encode()+b' 0 obj\n'
 assert raw.startswith(prefix) and raw.endswith(b'endobj')
 objects[number]=raw[len(prefix):-len(b'endobj')].rstrip()
assert objects[1]==b'<<\n/F1+0 8 0 R\n>>'
assert b'/Contents 12 0 R' in objects[2] and b'/Font 1 0 R' in objects[2]
assert b'/FontFile2 6 0 R' in objects[7] and b'/ToUnicode 5 0 R' in objects[8]
def decode_stream(obj):
 header,body=obj.split(b'stream\n',1)
 data=body.rsplit(b'endstream',1)[0].strip()
 if b'/ASCII85Decode' in header: data=base64.a85decode(data,adobe=True)
 if b'/FlateDecode' in header: data=zlib.decompress(data)
 return data
cmap=decode_stream(objects[5])
assert re.search(rb'<31>\s*<0031>',cmap), 'DIGIT_CMAP_CHANGED'
content=decode_stream(objects[12])
target=b'BT 1 0 0 1 63.75 608.475 Tm /F1+0 10.5 Tf 12.6 TL (1) Tj ET'
assert content.count(target)==1, 'PUBLIC_TARGET_CHANGED'
width_match=re.search(rb'/Widths\s*\[([^]]+)\]',objects[8])
widths=width_match.group(1).split()
assert len(widths)==222 and widths[49]==b'500'
widths[49]=b'1'
font=re.sub(rb'/Widths\s*\[[^]]+\]',b'/Widths [ '+b' '.join(widths)+b' ]',objects[8])
font=font.replace(b'/FontDescriptor 7 0 R',b'/FontDescriptor 16 0 R')
font=font.replace(b'/AAAAAA+NanumGothicCoding',b'/OWNERAA+PublicOwnerProbe').replace(b'/Name /F1+0',b'/Name /OwnerProbe')
descriptor=objects[7].replace(b'/AAAAAA+NanumGothicCoding',b'/OWNERAA+PublicOwnerProbe')
outputs=[]
for destination,(_,x) in zip(destinations,variants):
 data=dict(objects)
 data[1]=b'<<\n/F1+0 8 0 R /OwnerProbe 15 0 R\n>>'
 data[15]=font
 data[16]=descriptor
 replacement=b'BT 1 0 0 1 '+x+b' 608.475 Tm 400 Tz /OwnerProbe 10.5 Tf 12.6 TL (1) Tj ET'
 stream=zlib.compress(content.replace(target,replacement))
 data[12]=b'<< /Filter /FlateDecode /Length '+str(len(stream)).encode()+b' >>\nstream\n'+stream+b'\nendstream'
 assert data[5]==objects[5] and data[6]==objects[6], 'FONT_BYTES_MUST_NOT_CHANGE'
 output=bytearray(source[:offsets[0]])
 positions=[0]
 for number in range(1,17):
  positions.append(len(output))
  output.extend(str(number).encode()+b' 0 obj\n'+data[number]+b'\nendobj\n')
 xref_at=len(output)
 output.extend(b'xref\n0 17\n0000000000 65535 f \n')
 for position in positions[1:]: output.extend(('%010d 00000 n \n'%position).encode())
 output.extend(b'trailer\n<< /Info 10 0 R /Root 9 0 R /Size 17 >>\nstartxref\n'+str(xref_at).encode()+b'\n%%EOF\n')
 outputs.append((destination,bytes(output)))
for destination,output in outputs:
 with destination.open('xb') as stream: stream.write(output)
 print(destination.name,len(output),hashlib.sha256(output).hexdigest())
`;
const result = spawnSync(python, ["-c", code, controlOnly ? "control-inset-only" : "both"], {
  cwd: root,
  encoding: "utf8",
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
if (result.status !== 0) throw Error("PUBLIC_OWNER_FIXTURE_GENERATION_FAILED");
