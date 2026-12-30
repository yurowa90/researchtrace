// Public synthetic dense source only. Python standard library; no rendering.
// Add one full-page white opaque fill BEFORE all original dense operators so
// neither the original table axes nor the diagonal are erased by the new fill.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { SINGLE_FILL_DENSE_OUTLINE } from "../tests/fixtures/record-extract/single-fill-dense-corpus.mjs";
import { singleFillLargeFillFixture } from "../tests/fixtures/record-extract/single-fill-large-fill-corpus.mjs";

assert.equal(process.argv.length, 2, "NO_ARGUMENTS_ALLOWED");
const root = fileURLToPath(new URL("../", import.meta.url));
const source = String.raw`
import hashlib,json,re,sys,zlib
from pathlib import Path
p=json.load(sys.stdin);f=p['fixture'];directory=Path('tests/fixtures/record-extract/pdf')
path=directory/f['filename'];assert not path.exists(),'REFUSE_EXISTING_PUBLIC_FIXTURE'
basepath=directory/f['sourceBase']['filename'];base=basepath.read_bytes()
assert hashlib.sha256(base).hexdigest()==f['sourceBase']['sha256'],'DENSE_SOURCE_DIGEST_MISMATCH'
assert f['sourceBase']['filename']=='synthetic-single-fill-dense-apart.pdf'
start=int(re.search(rb'startxref\s+(\d+)\s+%%EOF\s*$',base)[1]);xref=base[start:].splitlines()
assert xref[:3]==[b'xref',b'0 11',b'0000000000 65535 f ']
offsets=[int(row[:10]) for row in xref[3:13]];objects={}
for i in range(1,11):
    record=base[offsets[i-1]:offsets[i] if i<10 else start].strip();prefix=f'{i} 0 obj'.encode()
    assert record.startswith(prefix) and record.endswith(b'endobj')
    objects[i]=record[len(prefix):-6].strip()
assert b'/Contents 10 0 R' in objects[2] and b'/MediaBox [ 0 0 750 1050 ]' in objects[2]
assert b'/Count 1 /Kids [ 2 0 R ]' in objects[9] and b'/F1+0 6 0 R' in objects[1]
assert b'/FontDescriptor 5 0 R' in objects[6] and b'/FontFile2 4 0 R' in objects[5]
def decode(blob):
    header,encoded=blob.split(b'stream\n',1)
    size=int(re.search(rb'/Length\s+(\d+)\b',header)[1]);encoded=encoded[:size]
    assert b'FlateDecode' in header
    return zlib.decompress(encoded)
assert hashlib.sha256(decode(objects[4])).hexdigest()==p['fontSha256'],'FONT_SOURCE_UNCHANGED'
assert b'<48> <0048>' in decode(objects[3])
widths=[float(n) for n in re.search(rb'/Widths\s*\[([^]]+)\]',objects[6],re.S)[1].split()]
assert widths[72]==500 and b'/FirstChar 0' in objects[6]
original=decode(objects[10]).decode('ascii')
texts=re.findall(r'BT\b.*?\bET',original,re.S)
assert len(texts)==len(f['glyphs'])==308 and not re.search(r'\bre\b',original)
for text,glyph in zip(texts,f['glyphs']):
    assert glyph['unicode']=='H' and glyph['code']==72
    expected=f"BT /F1+0 40 Tf 0 Tr 100 Tz 0 Tc 0 Tw 0 Ts 1 0 0 1 {glyph['x']} {glyph['y']} Tm (H) Tj ET"
    assert text==expected,'DENSE_GLYPH_SOURCE_CHANGED'
assert original.count('n 180 540.75 m 390 493.5 l\nS')==1,'DENSE_MARKER_CHANGED'
assert f['backgroundRect']==[0,0,750,1050] and f['backgroundRGB']==[1,1,1] and f['backgroundAlpha']==1
addition='q 1 1 1 rg 0 0 750 1050 re f Q\n'
assert f['backgroundCommand']==addition
changed=addition+original
# All font, glyph, marker and axis commands remain byte-identical, in order.
assert changed[len(addition):]==original and changed.count(addition)==1
assert changed.index(addition)<changed.index('BT ') and changed.index(addition)<changed.index('n 180 ')
assert re.findall(r'BT\b.*?\bET',changed,re.S)==texts
packed=zlib.compress(changed.encode('ascii'))
content=b'<< /Filter /FlateDecode /Length '+str(len(packed)).encode()+b' >>\nstream\n'+packed+b'\nendstream'
out=bytearray(base[:offsets[0]]);positions=[]
for i in range(1,11):
    positions.append(len(out));body=content if i==10 else objects[i]
    out+=f'{i} 0 obj\n'.encode()+body+b'\nendobj\n'
xref_at=len(out);out+=b'xref\n0 11\n0000000000 65535 f \n'
for pos in positions:out+=f'{pos:010} 00000 n \n'.encode()
out+=b'trailer\n<< /Size 11 /Root 7 0 R /Info 8 0 R >>\nstartxref\n'+str(xref_at).encode()+b'\n%%EOF\n'
assert 0<len(out)<1000000
for i in range(1,10):
    record=out[positions[i-1]:positions[i]].strip();prefix=f'{i} 0 obj'.encode()
    assert record.startswith(prefix) and record.endswith(b'endobj')
    assert record[len(prefix):-6].strip()==objects[i],'NONCONTENT_OBJECT_CHANGED'
with path.open('xb') as output:output.write(out)
assert basepath.read_bytes()==base,'DENSE_INPUT_CHANGED'
print(json.dumps({'filename':path.name,'sha256':hashlib.sha256(out).hexdigest(),
    'glyphs':308,'backgroundRect':f['backgroundRect'],'sourceBytesPreserved':len(original)}))
`;
const result = spawnSync("python3", ["-c", source], {
  cwd: root,
  input: JSON.stringify({
    fixture: singleFillLargeFillFixture(),
    fontSha256: SINGLE_FILL_DENSE_OUTLINE.fontSha256,
  }),
  encoding: "utf8",
  maxBuffer: 65536,
});
if (result.status !== 0) throw Error("PUBLIC_LARGE_FILL_GENERATION_FAILED: " + result.stderr);
process.stdout.write(result.stdout);
