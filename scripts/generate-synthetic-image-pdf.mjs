// Public 64x64 RGB checker image only. No external inputs or record data.
import { deflateSync } from "node:zlib";
import { readFile, writeFile } from "node:fs/promises";
const pixels = Buffer.alloc(64 * 64 * 3);
for (let p = 0; p < 64 * 64; p++) {
  pixels[p * 3] = p % 2 ? 220 : 20;
  pixels[p * 3 + 1] = Math.floor(p / 64) % 2 ? 190 : 40;
  pixels[p * 3 + 2] = 100;
}
const image = deflateSync(pixels);
for (const [name, prefix] of [
  ["synthetic-image-scaled.pdf", ""],
  ["synthetic-image-mixed.pdf", "q 0 g 1 1 m 4 1 l 4 4 l 1 4 l h f Q\n"],
  ["synthetic-image-video-frame.pdf", "q 0 g 1 1 m 4 1 l 4 4 l 1 4 l h f Q\n"],
  ["synthetic-image-video-frame-direct.pdf", "q 0 g 1 1 m 4 1 l 4 4 l 1 4 l h f Q\n"],
]) {
  const jpeg = name.startsWith("synthetic-image-video-frame");
  const payload = jpeg
    ? await readFile(
        new URL("../tests/fixtures/record-extract/pdf/synthetic-image-source.jpg", import.meta.url),
      )
    : image;
  const placement = name.endsWith("-direct.pdf") ? "64 0 0 64 0 0" : "16 0 0 16 2.49 2.51";
  const content = Buffer.from(prefix + `q ${placement} cm /Im0 Do Q\n`);
  const objects = [
    Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
    Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    Buffer.from(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 64 64] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>",
    ),
    Buffer.concat([
      Buffer.from(
        `<< /Type /XObject /Subtype /Image /Width 64 /Height 64 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Interpolate false /Filter /${jpeg ? "DCTDecode" : "FlateDecode"} /Length ${payload.length} >>\nstream\n`,
      ),
      payload,
      Buffer.from("\nendstream"),
    ]),
    Buffer.concat([
      Buffer.from(`<< /Length ${content.length} >>\nstream\n`),
      content,
      Buffer.from("endstream"),
    ]),
  ];
  const parts = [Buffer.from("%PDF-1.7\n")],
    offsets = [0];
  let size = parts[0].length;
  for (let i = 0; i < objects.length; i++) {
    offsets.push(size);
    const object = Buffer.concat([
      Buffer.from(`${i + 1} 0 obj\n`),
      objects[i],
      Buffer.from("\nendobj\n"),
    ]);
    parts.push(object);
    size += object.length;
  }
  parts.push(
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets
        .slice(1)
        .map((n) => String(n).padStart(10, "0") + " 00000 n \n")
        .join(
          "",
        )}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF\n`,
    ),
  );
  await writeFile(
    new URL("../tests/fixtures/record-extract/pdf/" + name, import.meta.url),
    Buffer.concat(parts),
  );
}
