"""Public embedded-font no-draw fixture. Standard library; no font installation.
Rebuild cmap to omit code32 without changing glyph outlines, widths or ToUnicode.
Never overwrite existing fixtures. Native source flags remain a browser premise.
"""
from pathlib import Path
import re, zlib, struct, base64, sys
ROOT=Path(__file__).resolve().parents[1]
DIR=ROOT/'tests/fixtures/record-extract/pdf'
drawn_space=sys.argv[1:] == ['--drawn-space']
names=['synthetic-mode2-nodraw-drawn-space.pdf'] if drawn_space else ['synthetic-mode2-nodraw-draw-only.pdf'] if sys.argv[1:] == ['--draw-only'] else ['synthetic-mode2-nodraw-mixed.pdf','synthetic-mode2-nodraw-only.pdf','synthetic-mode2-nodraw-control.pdf']
for name in names:
    if (DIR/name).exists(): raise RuntimeError('REFUSE_EXISTING_FIXTURE: '+name)
b=(DIR/'synthetic-native-mode2-small-covered-2022.pdf').read_bytes()
objects={int(m[1]):m[2] for m in re.finditer(rb'(\d+) 0 obj\s*(.*?)endobj',b,re.S)}
def decoded(obj):
    header,data=obj.split(b'stream\n',1);data=data.rsplit(b'endstream',1)[0].strip()
    if b'ASCII85Decode' in header:data=base64.a85decode(data,adobe=True)
    return zlib.decompress(data) if b'FlateDecode' in header else data
def stream(data,extra=b''):
    packed=zlib.compress(data)
    return b'<< /Filter /FlateDecode /Length '+str(len(packed)).encode()+extra+b' >>\nstream\n'+packed+b'\nendstream\n'
def checksum(data):
    data+=b'\0'*((-len(data))%4)
    return sum(struct.unpack('>'+str(len(data)//4)+'I',data))&0xffffffff
font=decoded(objects[6]);count=struct.unpack_from('>H',font,4)[0]
tables={}
for i in range(count):
    tag,_,offset,length=struct.unpack_from('>4sIII',font,12+16*i)
    tables[tag]=bytearray(font[offset:offset+length])
cmap=tables[b'cmap']
assert struct.unpack_from('>HH',cmap,0)==(0,1)
platform,encoding,offset=struct.unpack_from('>HHI',cmap,4)
assert (platform,encoding)==(1,0)
fmt,length,language,first,n=struct.unpack_from('>HHHHH',cmap,offset)
assert fmt==6 and first==0 and n>66
assert struct.unpack_from('>H',cmap,offset+10+32*2)[0]>0
assert b'<20> <0020>' in decoded(objects[5])
# Exclude codes 0..32 from cmap, retain exact mapping for every used digit.
entries=bytes(cmap[offset+10+33*2:offset+10+n*2])
tables[b'cmap']=bytearray(struct.pack('>HHHHI',0,1,1,0,12)+struct.pack('>HHHHH',6,10+len(entries),language,33,n-33)+entries)
if drawn_space:
    # Source U+0020 deliberately owns digit-one's visible outline in this synthetic font.
    # This is a real font mapping, not an operator-list/isInFont override.
    tables[b'cmap']=bytearray(cmap)
    glyph_one=struct.unpack_from('>H',cmap,offset+10+49*2)[0]
    assert glyph_one>0
    struct.pack_into('>H',tables[b'cmap'],offset+10+32*2,glyph_one)
struct.pack_into('>I',tables[b'head'],8,0)
header=bytearray(font[:12]);directory=bytearray();body=bytearray();head_position=None
for tag,data in sorted(tables.items()):
    pos=12+16*count+len(body)
    directory+=struct.pack('>4sIII',tag,checksum(bytes(data)),pos,len(data))
    if tag==b'head':head_position=pos
    body+=data;body+=b'\0'*((-len(data))%4)
newfont=header+directory+body
struct.pack_into('>I',newfont,head_position+8,(0xB1B0AFBA-checksum(bytes(newfont)))&0xffffffff)
assert checksum(bytes(newfont))==0xB1B0AFBA
for name in names:
    rows={k:v for k,v in objects.items() if k in [1,5,6,7,8,10]}
    chosen=font if name.endswith('-control.pdf') else bytes(newfont)
    rows[6]=stream(chosen,b' /Length1 '+str(len(chosen)).encode())
    rows[2]=b'<< /Type /Page /Parent 11 0 R /MediaBox [0 0 96 64] /Resources << /Font 1 0 R >> /Contents 12 0 R >>'
    rows[9]=b'<< /Type /Catalog /Pages 11 0 R >>'
    rows[11]=b'<< /Type /Pages /Count 1 /Kids [2 0 R] >>'
    text=b'( ) Tj' if drawn_space else b'[(1) 120 -80 (2)] TJ' if name.endswith('-draw-only.pdf') else b'( ) Tj' if name.endswith('-only.pdf') else b'[(1) 120 ( ) -80 (2)] TJ'
    rows[12]=stream(b'0.07 g 0.07 G 0.5 w BT /F1+0 12 Tf 2 Tr 0.25 Tc 1 Tw 1 0 0 1 12 35 Tm '+text+b' ET\n')
    out=bytearray(b'%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');positions={}
    for k,v in sorted(rows.items()):positions[k]=len(out);out+=f'{k} 0 obj\n'.encode()+v+b'\nendobj\n'
    xref=len(out);out+=b'xref\n0 13\n0000000000 65535 f \n'
    for k in range(1,13):out+=(f'{positions[k]:010} 00000 n \n' if k in positions else '0000000000 00000 f \n').encode()
    out+=b'trailer\n<< /Size 13 /Root 9 0 R /Info 10 0 R >>\nstartxref\n'+str(xref).encode()+b'\n%%EOF\n'
    with (DIR/name).open('xb') as f:f.write(out)
print('Created public embedded-font PDFs; no native browser claim.')
