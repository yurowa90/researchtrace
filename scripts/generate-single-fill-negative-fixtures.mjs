// New public negative PDFs only. Python standard library; no renderer or install.
// Reuses the pinned base/object10 reconstruction of the preflight generator in
// this separate file; the original generator, corpus and six PDFs stay untouched.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  SINGLE_FILL_BASE,
  SINGLE_FILL_CASES,
  SINGLE_FILL_SHA256,
  SINGLE_FILL_EDGE_CASES,
  SINGLE_FILL_EDGE_SHA256,
  singleFillFixture,
} from "../tests/fixtures/record-extract/single-fill-preflight-corpus.mjs";
import {
  SINGLE_FILL_CORE,
  SINGLE_FILL_NEGATIVE_CASES,
  singleFillNegativeFixture,
} from "../tests/fixtures/record-extract/single-fill-negative-corpus.mjs";

assert.equal(process.argv.length, 2, "NO_ARGUMENTS_ALLOWED");
const root = fileURLToPath(new URL("../", import.meta.url));
const source = String.raw`
import base64, hashlib, json, re, struct, sys, zlib
from pathlib import Path
p=json.load(sys.stdin)
directory=Path('tests/fixtures/record-extract/pdf')
base=(directory/p['base']['filename']).read_bytes()
assert hashlib.sha256(base).hexdigest()==p['base']['sha256'], 'BASE_DIGEST_MISMATCH'
def frozen():
    for name,digest in p['frozen'].items():
        assert hashlib.sha256((directory/name).read_bytes()).hexdigest()==digest, 'FROZEN_FIXTURE_CHANGED'
frozen()
start=int(re.search(rb'startxref\s+(\d+)\s+%%EOF\s*$',base)[1])
xref=base[start:].splitlines()
assert xref[:3]==[b'xref',b'0 11',b'0000000000 65535 f '], 'BASE_XREF_MISMATCH'
offsets=[int(row[:10]) for row in xref[3:13]]
objects={}
for i in range(1,11):
    record=base[offsets[i-1]:offsets[i] if i<10 else start].strip()
    prefix=f'{i} 0 obj'.encode()
    assert record.startswith(prefix) and record.endswith(b'endobj')
    objects[i]=record[len(prefix):-6].strip()
assert b'/Contents 10 0 R' in objects[2] and b'/MediaBox [ 0 0 750 1050 ]' in objects[2]
assert b'/Count 1 /Kids [ 2 0 R ]' in objects[9] and b'/F1+0 6 0 R' in objects[1]
assert b'/ToUnicode 3 0 R' in objects[6] and b'/FontDescriptor 5 0 R' in objects[6]
assert b'/FontFile2 4 0 R' in objects[5]
def decode(blob):
    header,encoded=blob.split(b'stream\n',1)
    encoded=encoded.rsplit(b'endstream',1)[0].strip()
    if b'ASCII85Decode' in header: encoded=base64.a85decode(encoded,adobe=True)
    return zlib.decompress(encoded) if b'FlateDecode' in header else encoded
assert b'<48> <0048>' in decode(objects[3])
widths=[float(n) for n in re.search(rb'/Widths\s*\[([^]]+)\]',objects[6],re.S)[1].split()]
assert widths[72]==500 and b'/FirstChar 0' in objects[6]
# Independently read the embedded TrueType outline, not a rendered/native bbox.
font=decode(objects[4]);core=p['core']
assert hashlib.sha256(font).hexdigest()==core['fontSha256'], 'FONT_SOURCE_DIGEST'
u16=lambda data,at:struct.unpack_from('>H',data,at)[0]
i16=lambda data,at:struct.unpack_from('>h',data,at)[0]
u32=lambda data,at:struct.unpack_from('>I',data,at)[0]
tables={font[12+16*i:16+16*i].decode('ascii'):font[u32(font,20+16*i):u32(font,20+16*i)+u32(font,24+16*i)] for i in range(u16(font,4))}
assert u16(tables['head'],18)==core['unitsPerEm']==1000 and i16(tables['head'],50)==0
cmap=tables['cmap'];indices=[]
for i in range(u16(cmap,2)):
    sub=cmap[u32(cmap,8+8*i):]
    assert u16(sub,0)==6, 'FIXED_CMAP_FORMAT'
    first,count=u16(sub,6),u16(sub,8)
    assert first<=72<first+count
    indices.append(u16(sub,10+2*(72-first)))
assert indices and all(index==core['glyphIndex']==41 for index in indices)
loca=tables['loca'];glyph=core['glyphIndex']
g=tables['glyf'][2*u16(loca,2*glyph):2*u16(loca,2*(glyph+1))]
assert struct.unpack_from('>hhhhh',g,0)==(1,57,-43,442,639)
assert u16(g,10)==27
at=12;instruction_count=u16(g,at);at+=2+instruction_count
flags=[]
while len(flags)<28:
    flag=g[at];at+=1;flags.append(flag)
    if flag&8:
        repeat=g[at];at+=1;flags.extend([flag]*repeat)
assert len(flags)==28
coordinates=[]
for short,same in [(2,16),(4,32)]:
    values=[];value=0
    for flag in flags:
        if flag&short:
            delta=g[at];at+=1;delta=delta if flag&same else -delta
        elif flag&same: delta=0
        else: delta=i16(g,at);at+=2
        value+=delta;values.append(value)
    coordinates.append(values)
points=[list(point) for point in zip(*coordinates,[int(bool(flag&1)) for flag in flags])]
assert points==core['outline'], 'H_OUTLINE_SOURCE_CHANGED'
# The entire unit square is strictly inside the straight left stem, away from
# rounded ends: source x33..34/y915..916 -> glyph x75..100/y375..400.
assert [points[i] for i in [13,14,19,20]]==[[57,-29,1],[57,625,1],[130,625,1],[130,342,1]]
assert core['straightStem']==[57,342,130,625]
assert core['sourceRect']==[33,915,1,1] and core['glyphUnitRect']==[75,375,100,400]
x,y,w,h=core['sourceRect'];unit=[(x-30)*25,(y-900)*25,(x+w-30)*25,(y+h-900)*25]
assert unit==core['glyphUnitRect'] and 57<unit[0]<unit[2]<130 and 342<unit[1]<unit[3]<625
assert core['deviceRect']==[x,1050-y-h,w,h]
original=decode(objects[10]).decode('ascii')
assert len(re.findall(r'BT\b.*?\bET',original,re.S))==3
marker='n 180 540.75 m 390 493.5 l\nS'
assert original.count(marker)==1, 'EXACT_DIAGONAL_SOURCE'
outputs=[]
for f in p['fixtures']:
    path=directory/f['filename']
    assert not path.exists(), 'REFUSE_EXISTING_PUBLIC_FIXTURE'
    assert f['state']==p['state'] and f['glyphs'][:2]==[
      {'unicode':'H','code':72,'x':30,'y':900,'fillRGB':[1,1,1] if f['kind']=='invisible-front' else [.07,.07,.07]},
      {'unicode':'H','code':72,'x':45,'y':900,'fillRGB':[.07,.07,.07]}]
    assert len(f['glyphs'])==(3 if f['kind']=='later-third-text' else 2)
    commands=[];added=[]
    for i,glyph in enumerate(f['glyphs']):
        assert glyph['unicode']=='H' and glyph['code']==72 and glyph['y']==900
        if i==2: assert f['kind']=='later-third-text' and glyph['x']==15 and glyph['fillRGB']==[.07,.07,.07]
        text=f"BT /F1+0 40 Tf 0 Tr 100 Tz 0 Tc 0 Tw 0 Ts 1 0 0 1 {glyph['x']} 900 Tm (H) Tj ET"
        if glyph['fillRGB']==[1,1,1]:
            text='q 1 1 1 rg\n'+text+'\nQ';added.append('q 1 1 1 rg\n\nQ')
        else: assert glyph['fillRGB']==[.07,.07,.07]
        commands.append(text)
    if f['laterCore'] is not None:
        assert f['kind']=='later-same-color-inside-core' and f['laterCore']==core['sourceRect']
        command='q .07 .07 .07 rg 33 915 1 1 re f Q';commands.append(command);added.append(command)
    counter=[0]
    def replace_text(match):
        counter[0]+=1
        return '\n'.join(commands) if counter[0]==1 else ''
    changed=re.sub(r'BT\b.*?\bET',replace_text,original,flags=re.S)
    assert counter[0]==3 and changed.count('(H) Tj')==len(f['glyphs'])
    untouched=re.sub(r'BT\b.*?\bET','',original,flags=re.S)
    if not f['markerPresent']:
        assert f['kind']=='no-marker';changed=changed.replace(marker,'',1);untouched=untouched.replace(marker,'',1)
    else: assert changed.count(marker)==1
    remaining=re.sub(r'BT\b.*?\bET','',changed,flags=re.S)
    for command in added:
        assert remaining.count(command)==1;remaining=remaining.replace(command,'',1)
    assert untouched.split()==remaining.split(), 'ORIGINAL_NONTEXT_CHANGED'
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
        assert record[len(prefix):-6].strip()==objects[i], 'NONCONTENT_OBJECT_CHANGED'
    outputs.append((path,bytes(out)))
for path,data in outputs:
    with path.open('xb') as output:output.write(data)
frozen()
print(json.dumps({path.name:hashlib.sha256(data).hexdigest() for path,data in outputs}))
`;
const result = spawnSync("python3", ["-c", source], {
  cwd: root,
  input: JSON.stringify({
    base: SINGLE_FILL_BASE,
    state: singleFillNegativeFixture("invisible-front").state,
    core: SINGLE_FILL_CORE,
    frozen: Object.fromEntries(
      [...SINGLE_FILL_CASES, ...SINGLE_FILL_EDGE_CASES].map((kind) => [
        singleFillFixture(kind).filename,
        { ...SINGLE_FILL_SHA256, ...SINGLE_FILL_EDGE_SHA256 }[kind],
      ]),
    ),
    fixtures: SINGLE_FILL_NEGATIVE_CASES.map(singleFillNegativeFixture),
  }),
  encoding: "utf8",
  maxBuffer: 65536,
});
if (result.status !== 0)
  throw Error("PUBLIC_SINGLE_FILL_NEGATIVE_GENERATION_FAILED: " + result.stderr);
process.stdout.write(result.stdout);
