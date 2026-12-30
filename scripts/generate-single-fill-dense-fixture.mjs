// Public fixed-source dense control only. Python standard library, no rendering.
// Reuses the pinned base/object10 reconstruction in a new separate generator.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  SINGLE_FILL_CASES,
  SINGLE_FILL_SHA256,
  SINGLE_FILL_EDGE_CASES,
  SINGLE_FILL_EDGE_SHA256,
  singleFillFixture,
} from "../tests/fixtures/record-extract/single-fill-preflight-corpus.mjs";
import {
  SINGLE_FILL_NEGATIVE_CASES,
  SINGLE_FILL_NEGATIVE_SHA256,
  singleFillNegativeFixture,
} from "../tests/fixtures/record-extract/single-fill-negative-corpus.mjs";
import {
  SINGLE_FILL_DENSE_OUTLINE,
  singleFillDenseFixture,
} from "../tests/fixtures/record-extract/single-fill-dense-corpus.mjs";

assert.equal(process.argv.length, 2, "NO_ARGUMENTS_ALLOWED");
const root = fileURLToPath(new URL("../", import.meta.url));
const source = String.raw`
import base64,hashlib,json,re,struct,sys,zlib
from decimal import Decimal as D
from pathlib import Path
p=json.load(sys.stdin);f=p['fixture'];directory=Path('tests/fixtures/record-extract/pdf')
path=directory/f['filename'];assert not path.exists(),'REFUSE_EXISTING_PUBLIC_FIXTURE'
base=(directory/f['base']['filename']).read_bytes()
assert hashlib.sha256(base).hexdigest()==f['base']['sha256'],'BASE_DIGEST_MISMATCH'
def frozen():
    for name,digest in p['frozen'].items():
        assert hashlib.sha256((directory/name).read_bytes()).hexdigest()==digest,'FROZEN_FIXTURE_CHANGED'
frozen()
start=int(re.search(rb'startxref\s+(\d+)\s+%%EOF\s*$',base)[1]);xref=base[start:].splitlines()
assert xref[:3]==[b'xref',b'0 11',b'0000000000 65535 f ']
offsets=[int(row[:10]) for row in xref[3:13]];objects={}
for i in range(1,11):
    record=base[offsets[i-1]:offsets[i] if i<10 else start].strip();prefix=f'{i} 0 obj'.encode()
    assert record.startswith(prefix) and record.endswith(b'endobj')
    objects[i]=record[len(prefix):-6].strip()
assert b'/Contents 10 0 R' in objects[2] and b'/MediaBox [ 0 0 750 1050 ]' in objects[2]
assert b'/Count 1 /Kids [ 2 0 R ]' in objects[9] and b'/F1+0 6 0 R' in objects[1]
assert b'/ToUnicode 3 0 R' in objects[6] and b'/FontDescriptor 5 0 R' in objects[6]
assert b'/FontFile2 4 0 R' in objects[5]
def decode(blob):
    header,encoded=blob.split(b'stream\n',1);encoded=encoded.rsplit(b'endstream',1)[0].strip()
    if b'ASCII85Decode' in header:encoded=base64.a85decode(encoded,adobe=True)
    return zlib.decompress(encoded) if b'FlateDecode' in header else encoded
assert b'<48> <0048>' in decode(objects[3])
widths=[float(n) for n in re.search(rb'/Widths\s*\[([^]]+)\]',objects[6],re.S)[1].split()]
assert widths[72]==500 and b'/FirstChar 0' in objects[6]
font=decode(objects[4]);outline=p['outline']
assert hashlib.sha256(font).hexdigest()==outline['fontSha256'],'SOURCE_FONT_DIGEST'
u16=lambda b,at:struct.unpack_from('>H',b,at)[0]
u32=lambda b,at:struct.unpack_from('>I',b,at)[0]
tables={font[12+16*i:16+16*i].decode('ascii'):font[u32(font,20+16*i):u32(font,20+16*i)+u32(font,24+16*i)] for i in range(u16(font,4))}
assert u16(tables['head'],18)==outline['unitsPerEm']==1000 and u16(tables['head'],50)==0
cmap=tables['cmap']
for i in range(u16(cmap,2)):
    sub=cmap[u32(cmap,8+8*i):];assert u16(sub,0)==6
    first,count=u16(sub,6),u16(sub,8);assert first<=72<first+count
    assert u16(sub,10+2*(72-first))==outline['glyphIndex']==41
loca=tables['loca'];index=outline['glyphIndex']
g=tables['glyf'][2*u16(loca,2*index):2*u16(loca,2*(index+1))]
assert list(struct.unpack_from('>hhhhh',g,0))==[1]+outline['bbox']
assert outline['bbox']==[57,-43,442,639]
assert f['columns']==28 and f['baselines']==[900,850,800,750,700,650,600,350,300,250,200]
assert len(f['glyphs'])==308
assert f['state']=={'fontSize':40,'horizontalScale':100,'charSpacing':0,'wordSpacing':0,'rise':0,
    'renderingMode':0,'baseline':900,'firstX':30,'fillRGB':[.07,.07,.07],'alpha':1,'ctm':[1,0,0,1,0,0]}
# All geometry checks use exact decimal source math, never pixel measurements.
original=decode(objects[10]).decode('ascii')
assert len(re.findall(r'BT\b.*?\bET',original,re.S))==3
assert original.count('n 180 540.75 m 390 493.5 l\nS')==1
number=r'(-?\d+(?:\.\d+)?)'
paths=re.findall(r'n '+number+r' '+number+r' m '+number+r' '+number+r' l\s+S',original)
assert len(paths)==8,'SOURCE_AXIS_AND_MARKER_ANCHORS'
envelope=[min(D(a[0]) for a in paths),min(min(D(a[1]),D(a[3])) for a in paths),
    max(max(D(a[0]),D(a[2])) for a in paths),max(max(D(a[1]),D(a[3])) for a in paths)]
assert envelope==list(map(lambda v:D(str(v)),f['sourceGeometryEnvelope']))==[D(180),D('493.5'),D(480),D('540.75')]
assert f['sourceLineWidth']==.525 and original.count('.525 w')==2
half=D('.525')/2;geometry=[envelope[0]-half,envelope[1]-half,envelope[2]+half,envelope[3]+half]
target=list(map(lambda v:D(str(v)),f['target']))
target=[target[0]*750,(1-target[3])*1050,target[2]*750,(1-target[1])*1050]
def overlap(a,b):return a[0]<=b[2] and a[2]>=b[0] and a[1]<=b[3] and a[3]>=b[1]
boxes=[];commands=[]
for i,glyph in enumerate(f['glyphs']):
    row,col=divmod(i,28)
    assert glyph=={'row':row,'col':col,'unicode':'H','code':72,'x':30+25*col,'y':f['baselines'][row]}
    x,y=glyph['x'],glyph['y'];box=[D(x)+D(40)*outline['bbox'][0]/1000,D(y)+D(40)*outline['bbox'][1]/1000,
        D(x)+D(40)*outline['bbox'][2]/1000,D(y)+D(40)*outline['bbox'][3]/1000]
    assert 0<box[0]<box[2]<750 and 0<box[1]<box[3]<1050,'OUTLINE_OUTSIDE_PAGE'
    assert not overlap(box,target) and not overlap(box,geometry),'OUTLINE_TOUCHES_MARKER_OR_TABLE'
    assert all(not overlap(box,prior) for prior in boxes),'SOURCE_OUTLINES_NOT_APART'
    boxes.append(box)
    commands.append(f'BT /F1+0 40 Tf 0 Tr 100 Tz 0 Tc 0 Tw 0 Ts 1 0 0 1 {x} {y} Tm (H) Tj ET')
bounds=[min(b[0] for b in boxes),min(b[1] for b in boxes),max(b[2] for b in boxes),max(b[3] for b in boxes)]
assert bounds==list(map(lambda v:D(str(v)),f['expectedBounds']))
assert D(25)-D(40)*(442-57)/1000==D(str(f['minimumColumnGap']))==D('9.6')
assert D(50)-D(40)*(639+43)/1000==D(str(f['minimumRowGap']))==D('22.72')
counter=[0]
def replace_text(match):
    counter[0]+=1
    return '\n'.join(commands) if counter[0]==1 else ''
changed=re.sub(r'BT\b.*?\bET',replace_text,original,flags=re.S)
assert counter[0]==3 and changed.count('(H) Tj')==308
assert re.sub(r'BT\b.*?\bET','',original,flags=re.S).split()==re.sub(r'BT\b.*?\bET','',changed,flags=re.S).split(),'NONTEXT_SOURCE_CHANGED'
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
frozen()
print(json.dumps({'filename':path.name,'sha256':hashlib.sha256(out).hexdigest(),'glyphs':308,
    'sourceBounds':list(map(str,bounds)),'minimumColumnGap':'9.6','minimumRowGap':'22.72'}))
`;
const frozen = Object.fromEntries(
  [...SINGLE_FILL_CASES, ...SINGLE_FILL_EDGE_CASES]
    .map((kind) => [
      singleFillFixture(kind).filename,
      { ...SINGLE_FILL_SHA256, ...SINGLE_FILL_EDGE_SHA256 }[kind],
    ])
    .concat(
      SINGLE_FILL_NEGATIVE_CASES.map((kind) => [
        singleFillNegativeFixture(kind).filename,
        SINGLE_FILL_NEGATIVE_SHA256[kind],
      ]),
    ),
);
const result = spawnSync("python3", ["-c", source], {
  cwd: root,
  input: JSON.stringify({
    fixture: singleFillDenseFixture(),
    outline: SINGLE_FILL_DENSE_OUTLINE,
    frozen,
  }),
  encoding: "utf8",
  maxBuffer: 65536,
});
if (result.status !== 0) throw Error("PUBLIC_DENSE_GENERATION_FAILED: " + result.stderr);
process.stdout.write(result.stdout);
