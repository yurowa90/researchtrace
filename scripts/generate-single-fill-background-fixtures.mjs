// Public synthetic edge derivatives only. Python standard library, no rendering.
// Object10 receives a fixed prefix; every original edge content byte survives.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { SINGLE_FILL_DENSE_OUTLINE } from "../tests/fixtures/record-extract/single-fill-dense-corpus.mjs";
import {
  SINGLE_FILL_BACKGROUND_CASES,
  singleFillBackgroundFixture,
} from "../tests/fixtures/record-extract/single-fill-background-corpus.mjs";

assert.equal(process.argv.length, 2, "NO_ARGUMENTS_ALLOWED");
const root = fileURLToPath(new URL("../", import.meta.url));
const source = String.raw`
import hashlib,json,re,sys,zlib
from pathlib import Path
p=json.load(sys.stdin);directory=Path('tests/fixtures/record-extract/pdf');fixtures=p['fixtures']
assert [f['kind'] for f in fixtures]==['white','gray','earlier-text','white-on-white-earlier-text','partial-noop',
    'earlier-text-outside-pair','white-on-white-earlier-text-outside-pair']
sourcebase=fixtures[0]['sourceBase'];basepath=directory/sourcebase['filename'];base=basepath.read_bytes()
assert sourcebase=={'filename':'synthetic-single-fill-preflight-edge.pdf','sha256':'dc31fad255292888b757c34fd24f3c1fa717aec1c568722765c1fd29dc073371'}
assert hashlib.sha256(base).hexdigest()==sourcebase['sha256'],'EDGE_SOURCE_DIGEST_MISMATCH'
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
    header,encoded=blob.split(b'stream\n',1);size=int(re.search(rb'/Length\s+(\d+)\b',header)[1])
    assert b'FlateDecode' in header
    return zlib.decompress(encoded[:size])
assert hashlib.sha256(decode(objects[4])).hexdigest()==p['fontSha256'],'FONT_BYTES_CHANGED'
assert b'<48> <0048>' in decode(objects[3])
widths=[float(n) for n in re.search(rb'/Widths\s*\[([^]]+)\]',objects[6],re.S)[1].split()]
assert widths[72]==500 and b'/FirstChar 0' in objects[6]
original=decode(objects[10]).decode('ascii')
texts=re.findall(r'BT\b.*?\bET',original,re.S)
assert texts==[f'BT /F1+0 40 Tf 0 Tr 100 Tz 0 Tc 0 Tw 0 Ts 1 0 0 1 {x} 900 Tm (H) Tj ET' for x in [30,45]]
assert original.count('n 180 540.75 m 390 493.5 l\nS')==1 and not re.search(r'\bre\b',original)
white='q 1 1 1 rg 25 890 45 45 re f Q\n'
text='BT /F1+0 40 Tf 0 Tr 100 Tz 0 Tc 0 Tw 0 Ts 1 0 0 1 30 900 Tm (H) Tj ET'
tiny='BT /F1+0 2 Tf 0 Tr 100 Tz 0 Tc 0 Tw 0 Ts 1 0 0 1 26 892 Tm (H) Tj ET'
expected={
    'white':white,
    'gray':'q 0.5 g 25 890 45 45 re f Q\n',
    'earlier-text':'q .07 .07 .07 rg\n'+text+'\nQ\n'+white,
    'white-on-white-earlier-text':'q 1 1 1 rg\n'+text+'\nQ\n'+white,
    'partial-noop':'q 0.5 g 26 891 2 2 re f Q\n'+white,
    'earlier-text-outside-pair':'q .07 .07 .07 rg\n'+tiny+'\nQ\n'+white,
    'white-on-white-earlier-text-outside-pair':'q 1 1 1 rg\n'+tiny+'\nQ\n'+white,
}
# Exact integer thousandth-point outline geometry, selected before native tests.
outline=[32280,898280,62680,925560]
assert 25000<outline[0]<outline[2]<70000 and 890000<outline[1]<outline[3]<935000
assert 540750+262.5<890000 and 70000<180000-262.5,'RECT_TOUCHES_SOURCE_TABLE_OR_MARKER'
# Partial-noop's gray patch is strictly inside the background but outside BOTH
# glyph outlines. Actual native D/alpha and no-op claims await independent tests.
assert 25000<26000<28000<70000 and 890000<891000<893000<935000
assert 28000<outline[0] and 893000<outline[1]
# Source H2 outline at x26/baseline892, strictly inside white rect, outside F/R.
assert [26000+2*57,892000-2*43,26000+2*442,892000+2*639]==[26114,891914,26884,893278]
assert 25000<26114<26884<70000 and 890000<891914<893278<935000 and 26884<outline[0]
outputs=[]
for f in fixtures:
    path=directory/f['filename'];assert not path.exists(),'REFUSE_EXISTING_PUBLIC_FIXTURE'
    assert f['filename']=='synthetic-single-fill-background-'+f['kind']+'.pdf'
    assert f['sourceBase']==sourcebase
    assert f['backgroundRect']==[25,890,45,45] and f['backgroundDeviceRect']==[25,115,45,45]
    assert f['backgroundAlpha']==1 and f['backgroundArea']==45*45==2025
    assert f['frontRearOutlineUnion']==[32.28,898.28,62.68,925.56]
    assert f['backgroundRGB']==([.5,.5,.5] if f['kind']=='gray' else [1,1,1])
    addition=f['sourcePrefix'];assert addition==expected[f['kind']]
    assert f['backgroundCommand']==('q 0.5 g 25 890 45 45 re f Q\n' if f['kind']=='gray' else white)
    assert addition.count(f['backgroundCommand'])==1
    earlier='earlier-text' in f['kind'];outside=f['kind'].endswith('outside-pair')
    earlierwhite=f['kind'].startswith('white-on-white-')
    assert len(f['glyphs'])==(3 if earlier else 2)
    assert f['frontGlyphIndex']==(1 if earlier else 0) and f['rearGlyphIndex']==(2 if earlier else 1)
    assert (f['earlierGlyph'] is not None)==earlier
    assert f['historyGlyphIndex']==(0 if earlier else None)
    if earlier:
        assert f['earlierGlyph']=={'unicode':'H','code':72,'fontSize':2 if outside else 40,'x':26 if outside else 30,'y':892 if outside else 900,
            'fillRGB':[1,1,1] if earlierwhite else [.07,.07,.07]}
        assert f['earlierGlyphRelation']==('outside-pair' if outside else 'overlaps-front')
        assert f['earlierGlyphOutline']==([26.114,891.914,26.884,893.278] if outside else [32.28,898.28,47.68,925.56])
    assert [g['fontSize'] for g in f['glyphs']]==([2 if outside else 40] if earlier else [])+[40,40]
    assert f['patch']==({'rect':[26,891,2,2],'fillRGB':[.5,.5,.5]} if f['kind']=='partial-noop' else None)
    changed=addition+original
    assert changed[len(addition):]==original and changed.count(addition)==1,'ORIGINAL_SUFFIX_CHANGED'
    assert re.findall(r'BT\b.*?\bET',changed,re.S)==([tiny if outside else text] if earlier else [])+texts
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
    # Complete compression/reconstruction a second time before writing: no clock,
    # random identifier or metadata mutation contributes to the output bytes.
    assert zlib.compress(changed.encode('ascii'))==packed
    outputs.append((path,bytes(out)))
for path,data in outputs:
    with path.open('xb') as output:output.write(data)
assert basepath.read_bytes()==base,'EDGE_INPUT_CHANGED'
print(json.dumps({path.name:hashlib.sha256(data).hexdigest() for path,data in outputs}))
`;
const result = spawnSync("python3", ["-c", source], {
  cwd: root,
  input: JSON.stringify({
    fixtures: SINGLE_FILL_BACKGROUND_CASES.map(singleFillBackgroundFixture),
    fontSha256: SINGLE_FILL_DENSE_OUTLINE.fontSha256,
  }),
  encoding: "utf8",
  maxBuffer: 65536,
});
if (result.status !== 0) throw Error("PUBLIC_BACKGROUND_GENERATION_FAILED: " + result.stderr);
process.stdout.write(result.stdout);
