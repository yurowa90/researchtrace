/** Geometry helpers contain no PDF metadata and never mutate input items. */
export type TextItem = {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontId?: number | string;
  hasEOL?: boolean;
};
export type TextLine = { page: number; items: TextItem[]; y: number };
export const normalized = (text: string) => text.normalize("NFC").replace(/\s+/gu, " ").trim();
export const labelKey = (text: string) =>
  normalized(text)
    .replace(/[\sㆍᆞ‧･·․∙]/gu, "")
    .replace(/Ⅱ/gu, "II")
    .replace(/Ⅰ/gu, "I");

export function validGeometry(item: TextItem): boolean {
  return (
    typeof item.text === "string" &&
    [item.x, item.y, item.width, item.height].every(Number.isFinite) &&
    item.x >= 0 &&
    item.y >= 0 &&
    item.width > 0 &&
    item.height > 0 &&
    item.x + item.width <= 1.00000001 &&
    item.y + item.height <= 1.00000001
  );
}

export function linesForPage(page: number, items: readonly TextItem[]): TextLine[] {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: TextLine[] = [];
  for (const item of sorted) {
    const line = lines.at(-1);
    // Baseline tolerance is relative to glyph height, not a fixed PDF template.
    if (line && Math.abs(line.y - item.y) <= Math.min(item.height, line.items[0].height) * 0.3)
      line.items.push(item);
    else lines.push({ page, y: item.y, items: [item] });
  }
  for (const line of lines) line.items.sort((a, b) => a.x - b.x);
  return lines;
}

export function fragments(items: readonly TextItem[], limit = Infinity): TextItem[] {
  const merged: TextItem[] = [];
  for (const item of [...items].sort((a, b) => a.x - b.x)) {
    const previous = merged.at(-1);
    const gap = previous ? item.x - (previous.x + previous.width) : Infinity;
    // Contiguous codepoint streams retain original whitespace and Unicode form.
    if (previous && gap >= -1e-6 && gap <= 1e-6 && Math.abs(item.y - previous.y) <= 1e-8) {
      previous.text += item.text;
      previous.width = item.x + item.width - previous.x;
      previous.height = Math.max(previous.height, item.height);
    } else {
      if (merged.length >= limit) break;
      merged.push({ ...item });
    }
  }
  return merged;
}

export function lineText(line: TextLine): string {
  return fragments(line.items)
    .map((item) => item.text)
    .join(" ")
    .trim();
}

export function boundingBox(items: readonly TextItem[]): [number, number, number, number] {
  const x = Math.min(...items.map((item) => item.x));
  const y = Math.min(...items.map((item) => item.y));
  const right = Math.max(...items.map((item) => item.x + item.width));
  const bottom = Math.max(...items.map((item) => item.y + item.height));
  return [x, y, Math.min(1, right) - x, Math.min(1, bottom) - y];
}
