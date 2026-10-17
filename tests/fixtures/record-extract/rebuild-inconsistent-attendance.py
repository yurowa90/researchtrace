# TEST ONLY: rebuild a deliberately inconsistent, wholly synthetic PDF.
# Requires pypdf (available in the Codex bundled document runtime).
# The base fixture is pinned; this never opens a student record or accepts input paths.
from pathlib import Path
import copy
import hashlib
from pypdf import PdfReader, PdfWriter
from pypdf._cmap import get_encoding
from pypdf.generic import ContentStream, DecodedStreamObject, FloatObject, NameObject, ByteStringObject

base = Path(__file__).resolve().parent / "pdf"
source = base / "synthetic-2022.pdf"
assert hashlib.sha256(source.read_bytes()).hexdigest() == "eea9ec544b0e0f7805647a1b9f652f7b0eadc3a8ea228b8dfb92100fb56f2663"
reader = PdfReader(source)
page = reader.pages[0]
operations = ContentStream(page.get_contents(), reader).operations
maps = {key: get_encoding(font.get_object()) for key, font in page["/Resources"]["/Font"].items()}

def decode(value, font):
    raw = value if isinstance(value, bytes) else value.get_original_bytes()
    encoding, mapping = maps[font]
    encoded = "".join(encoding.get(code, chr(code)) for code in raw) if isinstance(encoding, dict) else raw.decode(encoding)
    return "".join(mapping.get(char, char) for char in encoded)

groups = []
start = None
for index, (arguments, operator) in enumerate(operations):
    if operator == b"BT":
        start = index
    if operator == b"ET" and start is not None:
        group = operations[start:index + 1]
        font = next(arguments[0] for arguments, operator in group if operator == b"Tf")
        text = "".join(decode(arguments[0], font) for arguments, operator in group if operator == b"Tj")
        groups.append((group, font, text))
        start = None
anchor = [group for group, _, text in groups if text == "190"]
assert len(anchor) == 1
row_y = float(next(arguments for arguments, operator in anchor[0] if operator == b"Tm")[5])
row = [(group, font, text) for group, font, text in groups if abs(float(next(arguments for arguments, operator in group if operator == b"Tm")[5]) - row_y) < .001]
assert len(row) == 15
# The pinned fixture uses this outer page transform. It is not a general PDF parser.
transform = [.74999996875, 0, 0, -.74999996875, 0, 1050]
delta = (-float(page.mediabox.height) * 25 / 1400) / transform[3]
duplicate = []
# Duplicate only the required cells; the private-note canary stays in the original.
for group, font, text in row[:-1]:
    clone = copy.deepcopy(group)
    if text == "190":
        zero = next(key for key, value in maps[font][1].items() if value == "0")
        assert isinstance(zero, str) and len(zero) == 1
        clone = [(arguments, operator) for arguments, operator in clone if operator not in [b"Tj", b"Td"]]
        clone.insert(-1, ([ByteStringObject(zero.encode("latin1"))], b"Tj"))
    for arguments, operator in clone:
        if operator == b"Tm":
            arguments[5] = FloatObject(float(arguments[5]) + delta)
        duplicate.append((arguments, operator))
content = ContentStream(None, reader)
content.operations = [([], b"q"), *operations, ([], b"Q"), ([], b"q"), ([FloatObject(value) for value in transform], b"cm"), *duplicate, ([], b"Q")]
# Preserve original font character codes rather than re-encode as PDF Unicode strings.
for arguments, operator in content.operations:
    if operator == b"Tj" and hasattr(arguments[0], "get_original_bytes"):
        arguments[0] = ByteStringObject(arguments[0].get_original_bytes())
    if operator == b"TJ":
        for index, value in enumerate(arguments[0]):
            if hasattr(value, "get_original_bytes"):
                arguments[0][index] = ByteStringObject(value.get_original_bytes())
writer = PdfWriter()
writer.append(reader)
stream = DecodedStreamObject()
stream.set_data(content.get_data())
writer.pages[0][NameObject("/Contents")] = writer._add_object(stream)
writer.write(base / "synthetic-2022-inconsistent-attendance.pdf")
print("Rebuilt TEST ONLY inconsistent attendance fixture.")
