// Hand-built SFNT cmap/maxp evidence only; never loaded as a real browser font.
// No proprietary font data or student material is embedded in this fixture.
export function syntheticInkFontBytes(points = [32, 65, 66], byteLength) {
  const unique = [...new Set(points)].sort((a, b) => a - b);
  const subLength = 16 + unique.length * 12;
  const cmapLength = 12 + subLength;
  const maxpOffset = (44 + cmapLength + 3) & ~3;
  const bytes = new Uint8Array(byteLength ?? maxpOffset + 6);
  if (bytes.length < maxpOffset + 6) throw new Error("SYNTHETIC_FONT_TOO_SMALL");
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x4f54544f);
  view.setUint16(4, 2);
  view.setUint16(6, 32);
  view.setUint16(8, 1);
  view.setUint32(12, 0x636d6170);
  view.setUint32(20, 44);
  view.setUint32(24, cmapLength);
  view.setUint32(28, 0x6d617870);
  view.setUint32(36, maxpOffset);
  view.setUint32(40, 6);
  view.setUint16(46, 1);
  view.setUint16(48, 3);
  view.setUint16(50, 10);
  view.setUint32(52, 12);
  view.setUint16(56, 12);
  view.setUint32(60, subLength);
  view.setUint32(68, unique.length);
  unique.forEach((point, index) => {
    view.setUint32(72 + index * 12, point);
    view.setUint32(76 + index * 12, point);
    view.setUint32(80 + index * 12, index + 1);
  });
  view.setUint32(maxpOffset, 0x00005000);
  view.setUint16(maxpOffset + 4, unique.length + 1);
  return bytes;
}

export function syntheticInkFont(overrides = {}) {
  return {
    fontMatrix: [0.001, 0, 0, 0.001, 0, 0],
    vertical: false,
    isType3Font: false,
    remeasure: false,
    isInvalidPDFjsFont: false,
    missingFile: false,
    disableFontFace: false,
    bold: false,
    black: false,
    italic: false,
    loadedName: "g_test_ink_F",
    fallbackName: "sans-serif",
    data: syntheticInkFontBytes(),
    ...overrides,
  };
}
