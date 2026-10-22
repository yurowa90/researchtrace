"""Public fixture only; stdlib, no font install, no browser, no existing-file overwrite.
Append one PDF revision changing only the covered page-2 year digit.
The original font, ToUnicode, geometry, advance, cover and remaining streams stay intact.
"""
from pathlib import Path
import base64
import hashlib
import json
import re
import zlib

ROOT = Path(__file__).resolve().parents[1]
DIRECTORY = ROOT / 'tests/fixtures/record-extract/pdf'
source = DIRECTORY / 'synthetic-native-mode2-small-covered-2022.pdf'
a_path = DIRECTORY / 'synthetic-semantic-anchor-covered-year1.pdf'
b_path = DIRECTORY / 'synthetic-semantic-anchor-covered-year2.pdf'
manifest = DIRECTORY / 'synthetic-semantic-anchor-counterfactual.json'
for path in (a_path, b_path, manifest):
    if path.exists():
        raise RuntimeError('REFUSE_EXISTING_FIXTURE: ' + str(path))
original = source.read_bytes()
objects = dict((int(m[1]), m[2]) for m in re.finditer(rb'(\d+) 0 obj\s*(.*?)endobj', original, re.S))
assert b'/Contents 13 0 R' in objects[3] and b'/MediaBox [ 0 0 750 1050 ]' in objects[3]
assert b'/F1+0 8 0 R' in objects[1]
assert b'/ToUnicode 5 0 R' in objects[8]
def decode(obj):
    header, body = obj.split(b'stream\n', 1)
    body = body.rsplit(b'endstream', 1)[0].strip()
    if b'/ASCII85Decode' in header:
        body = base64.a85decode(body, adobe=True)
    if b'/FlateDecode' in header:
        body = zlib.decompress(body)
    return body
cmap = decode(objects[5])
assert b'<31> <0031>' in cmap and b'<32> <0032>' in cmap
stream = decode(objects[13])
needle = b'BT 1 0 0 1 30 960.75 Tm 2 Tr /F1+0 10.5 Tf 12.6 TL ([1\\001\\011]) Tj ET'
assert stream.count(needle) == 1, 'PUBLIC_TITLE_SELECTOR_CHANGED'
replacement = needle.replace(b'([1', b'([2')
changed = stream.replace(needle, replacement)
assert len(changed) == len(stream)
assert sum(a != b for a, b in zip(stream, changed)) == 1
assert stream[stream.index(needle) + len(needle):] == changed[changed.index(replacement) + len(replacement):]
# Latest xref points at a replacement content stream; all other objects are borrowed unchanged.
previous = int(re.search(rb'startxref\s+(\d+)\s+%%EOF\s*$', original)[1])
compressed = zlib.compress(changed)
prefix = original + b'\n'
offset = len(prefix)
obj = b'13 0 obj\n<< /Filter /FlateDecode /Length ' + str(len(compressed)).encode() + b' >>\nstream\n' + compressed + b'\nendstream\nendobj\n'
xref_offset = offset + len(obj)
revision = (b'xref\n13 1\n' + f'{offset:010} 00000 n \n'.encode()
            + b'trailer\n<< /Size 15 /Root 9 0 R /Info 10 0 R /Prev ' + str(previous).encode()
            + b' >>\nstartxref\n' + str(xref_offset).encode() + b'\n%%EOF\n')
counterfactual = prefix + obj + revision
# Exclusive creation also protects against races after preflight.
for path, data in ((a_path, original), (b_path, counterfactual)):
    with path.open('xb') as file:
        file.write(data)
with manifest.open('x') as file:
    json.dump({'publicSyntheticOnly': True, 'base': source.name, 'a': a_path.name, 'b': b_path.name,
               'changedPage': 2, 'changedObject': 13, 'decodedByteChanges': 1,
               'from': '[1학년]', 'to': '[2학년]',
               'sha256': {p.name: hashlib.sha256(d).hexdigest() for p, d in ((source, original), (a_path, original), (b_path, counterfactual))}}, file, ensure_ascii=False, indent=2)
    file.write('\n')
print('Created two public PDFs and counterfactual manifest; native rendering remains unverified.')
