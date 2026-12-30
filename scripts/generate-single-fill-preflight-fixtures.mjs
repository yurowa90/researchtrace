// Public synthetic PDFs only. Reuse the pinned embedded font; no installation.
// Only content object 10 changes. Existing fixture files are never overwritten.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  SINGLE_FILL_BASE,
  SINGLE_FILL_CASES,
  SINGLE_FILL_SHA256,
  SINGLE_FILL_EDGE_CASES,
  singleFillFixture,
} from "../tests/fixtures/record-extract/single-fill-preflight-corpus.mjs";

// --edge-only creates only the three new controls, never regenerating old PDFs.
const args = process.argv.slice(2);
assert.ok(
  args.length === 0 || (args.length === 1 && args[0] === "--edge-only"),
  "EXPECTED_NO_ARGUMENTS_OR_EDGE_ONLY",
);
const edgeOnly = args.length === 1;
const root = fileURLToPath(new URL("../", import.meta.url));
const source = String.raw`
import base64, hashlib, json, re, sys, zlib
from pathlib import Path
p=json.load(sys.stdin)
directory=Path('tests/fixtures/record-extract/pdf')
base=(directory/p['base']['filename']).read_bytes()
assert hashlib.sha256(base).hexdigest()==p['base']['sha256'], 'BASE_DIGEST_MISMATCH'
for name,digest in p['frozen'].items():
    assert hashlib.sha256((directory/name).read_bytes()).hexdigest()==digest, 'FROZEN_FIXTURE_CHANGED'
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
assert b'/Contents 10 0 R' in objects[2]
assert b'/MediaBox [ 0 0 750 1050 ]' in objects[2]
assert b'/Count 1 /Kids [ 2 0 R ]' in objects[9]
assert b'/F1+0 6 0 R' in objects[1]
assert b'/ToUnicode 3 0 R' in objects[6] and b'/Subtype /TrueType' in objects[6]
def decode(blob):
    header,encoded=blob.split(b'stream\n',1)
    encoded=encoded.rsplit(b'endstream',1)[0].strip()
    if b'ASCII85Decode' in header: encoded=base64.a85decode(encoded,adobe=True)
    return zlib.decompress(encoded) if b'FlateDecode' in header else encoded
assert b'<48> <0048>' in decode(objects[3]), 'H_TOUNICODE_MISMATCH'
widths=[float(n) for n in re.search(rb'/Widths\s*\[([^]]+)\]',objects[6],re.S)[1].split()]
assert widths[72]==500 and b'/FirstChar 0' in objects[6], 'H_WIDTH_MISMATCH'
original=decode(objects[10]).decode('ascii')
texts=re.findall(r'BT\b.*?\bET',original,re.S)
assert len(texts)==3 and all(' Tj' in t for t in texts), 'BASE_TEXT_ANCHOR'
assert original.count('n 180 540.75 m 390 493.5 l')==1, 'MARKER_ANCHOR'
outputs=[]
for f in p['fixtures']:
    path=directory/f['filename']
    assert not path.exists(), 'REFUSE_EXISTING_PUBLIC_FIXTURE'
    state=f['state']
    assert state['renderingMode']==0 and state['fontSize']==40
    assert state['horizontalScale']==100 and state['charSpacing']==state['wordSpacing']==state['rise']==0
    assert state['ctm']==[1,0,0,1,0,0] and state['alpha']==1
    assert state['fillRGB']==[.07,.07,.07]
    commands=[]
    added_nontext=[]
    earlier=f.get('earlierNontext')
    if earlier is not None:
        assert f['kind']=='edge-earlier-nontext' and earlier=={'rect':[30,880,4,70],'gray':.5}
        added_nontext.append('q 0.5 g 30 880 4 70 re f Q')
        commands.append(added_nontext[-1])
    for g in f['glyphs']:
        assert g['unicode']=='H' and g['code']==72 and g['y']==900
        commands.append(f"BT /F1+0 40 Tf 0 Tr 100 Tz 0 Tc 0 Tw 0 Ts 1 0 0 1 {g['x']} {g['y']} Tm (H) Tj ET")
    if f['cover'] is not None:
        assert f['cover']==[20,880,30,70]
        added_nontext.append('q 1 1 1 rg 20 880 30 70 re f Q')
        commands.append(added_nontext[-1])
    later=f.get('laterCover')
    if later is not None:
        assert f['kind']=='edge-later-cover' and later==[20,880,14,70]
        added_nontext.append('q 1 1 1 rg 20 880 14 70 re f Q')
        commands.append(added_nontext[-1])
    at=0
    def replace_text(match):
        global at
        at+=1
        return '\n'.join(commands) if at==1 else ''
    changed=re.sub(r'BT\b.*?\bET',replace_text,original,flags=re.S)
    assert at==3 and changed.count('(H) Tj')==2
    # Remove only declared additions; every original nontext token survives.
    untouched=re.sub(r'BT\b.*?\bET','',original,flags=re.S)
    remaining=re.sub(r'BT\b.*?\bET','',changed,flags=re.S)
    for command in added_nontext:
        assert remaining.count(command)==1, 'ADDED_NONTEXT_NOT_UNIQUE'
        remaining=remaining.replace(command,'',1)
    assert untouched.split()==remaining.split(), 'NON_TEXT_CONTENT_CHANGED'
    packed=zlib.compress(changed.encode('ascii'))
    content=b'<< /Filter /FlateDecode /Length '+str(len(packed)).encode()+b' >>\nstream\n'+packed+b'\nendstream'
    out=bytearray(base[:offsets[0]]); positions=[]
    for i in range(1,11):
        positions.append(len(out))
        body=content if i==10 else objects[i]
        out+=f'{i} 0 obj\n'.encode()+body+b'\nendobj\n'
    xref_at=len(out)
    out+=b'xref\n0 11\n0000000000 65535 f \n'
    for pos in positions: out+=f'{pos:010} 00000 n \n'.encode()
    out+=b'trailer\n<< /Size 11 /Root 7 0 R /Info 8 0 R >>\nstartxref\n'+str(xref_at).encode()+b'\n%%EOF\n'
    assert 0<len(out)<1000000
    # Reparse exact output object boundaries independently of content decoding.
    for i in range(1,10):
        record=out[positions[i-1]:positions[i]].strip()
        prefix=f'{i} 0 obj'.encode()
        assert record.startswith(prefix) and record.endswith(b'endobj')
        assert record[len(prefix):-6].strip()==objects[i], 'NON_CONTENT_OBJECT_CHANGED'
    outputs.append((path,bytes(out)))
for path,data in outputs:
    with path.open('xb') as stream: stream.write(data)
for name,digest in p['frozen'].items():
    assert hashlib.sha256((directory/name).read_bytes()).hexdigest()==digest, 'FROZEN_FIXTURE_CHANGED'
print(json.dumps({path.name:hashlib.sha256(data).hexdigest() for path,data in outputs}))
`;
const result = spawnSync("python3", ["-c", source], {
  cwd: root,
  input: JSON.stringify({
    base: SINGLE_FILL_BASE,
    frozen: edgeOnly
      ? Object.fromEntries(
          SINGLE_FILL_CASES.map((kind) => [
            singleFillFixture(kind).filename,
            SINGLE_FILL_SHA256[kind],
          ]),
        )
      : {},
    fixtures: (edgeOnly ? SINGLE_FILL_EDGE_CASES : SINGLE_FILL_CASES).map(singleFillFixture),
  }),
  encoding: "utf8",
  maxBuffer: 65536,
});
if (result.status !== 0) throw Error("PUBLIC_SINGLE_FILL_GENERATION_FAILED: " + result.stderr);
process.stdout.write(result.stdout);
