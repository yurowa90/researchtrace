import type { ParseContext, TextPage } from "./parse";
import { fragments, labelKey, normalized } from "./layout";
import type { TextItem, TextLine } from "./layout";

type ProfileResult =
  | { valid: true; ignoredFooters: Set<TextLine> }
  | { valid: false; path: "document/images" | "document/page-margin" };
const imageFailure = (): ProfileResult => ({ valid: false, path: "document/images" });
const footerFailure = (): ProfileResult => ({ valid: false, path: "document/page-margin" });
const overlaps = (
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
const startsWithFooterClass = (line: TextLine) => {
  let value = "";
  let previous: TextItem | null = null;
  for (const item of line.items) {
    const gap = previous ? item.x - (previous.x + previous.width) : 0;
    if (previous && (gap < -1e-6 || gap > 1e-6 || Math.abs(item.y - previous.y) > 1e-8)) break;
    if (item.text.length > 20) return false;
    value = normalized(value + item.text);
    if (value.length > 20 || !/^\d*(?:반)?$/u.test(value)) return false;
    previous = item;
  }
  return /^\d+반$/u.test(value);
};

/** Closed synthetic profile, not a general permission to remove NEIS furniture. */
export function validateRegisteredProfile(
  pages: readonly TextPage[],
  context: ParseContext,
  pageLines: readonly TextLine[][],
): ProfileResult {
  const registered = context.layoutVersion === "TRACE-nais-2";
  const ignoredFooters = new Set<TextLine>();
  const imagePages = pages.filter((page) => page.hasImages || (page.images?.length ?? 0) > 0);
  if (imagePages.length) {
    if (!registered || imagePages.length !== 1 || imagePages[0] !== pages[0]) return imageFailure();
    const page = pages[0];
    if (!page.hasImages || !Array.isArray(page.images) || page.images.length !== 1)
      return imageFailure();
    const image = page.images[0];
    if (
      !image ||
      image.page !== 1 ||
      image.kind !== "image" ||
      ![image.x, image.y, image.width, image.height].every(Number.isFinite) ||
      image.x < 0 ||
      image.width <= 0 ||
      image.height <= 0 ||
      image.x + image.width > 1 ||
      image.y < 0.03 ||
      image.y + image.height > 0.95 ||
      page.items.some((item) => overlaps(image, item))
    )
      return imageFailure();
    const lines = pageLines[0];
    const identityIndex = lines.findIndex((line) => {
      const first = line.items[0]?.text ?? "";
      if (!first.startsWith("1.") && !(first === "1" && line.items[1]?.text.startsWith(".")))
        return false;
      const pieces = fragments(line.items, 7);
      return (
        pieces.length <= 6 &&
        pieces.every((piece) => piece.text.length <= 120) &&
        labelKey(pieces.map((piece) => piece.text).join("")) === "1.인적학적사항"
      );
    });
    if (identityIndex < 0 || image.y + image.height > lines[identityIndex].y) return imageFailure();
    const beforeIdentity = lines.slice(0, identityIndex);
    const headerIndex = beforeIdentity.findIndex((line) => {
      if (!normalized(line.items[0]?.text ?? "").startsWith("학")) return false;
      const keys = fragments(line.items, 5).map((item) => labelKey(item.text));
      return keys.join("|") === "학년|반|번호|담임성명";
    });
    if (headerIndex < 0) return imageFailure();
    const columns = fragments(beforeIdentity[headerIndex].items).map((item) => item.x);
    let gridBottom: number | null = null;
    for (const line of beforeIdentity.slice(headerIndex + 1)) {
      // Only the three numeric enrollment cells are joined. The teacher cell
      // is used for geometry alone and never assembled or retained.
      const values = columns.slice(0, 3).map((x, index) => {
        const items = line.items.filter(
          (item) => item.x >= x - 1e-6 && item.x < columns[index + 1] - 1e-6,
        );
        if (items.length > 6 || items.some((item) => item.text.length > 6)) return "";
        return items
          .map((item) => item.text)
          .join("")
          .trim();
      });
      if (
        !/^[1-3]$/u.test(values[0]) ||
        !values.slice(1).every((value) => /^(?:[1-9]\d?|100)$/u.test(value))
      )
        return imageFailure();
      gridBottom = Math.max(...line.items.map((item) => item.y + item.height));
    }
    if (
      gridBottom === null ||
      image.y >= gridBottom ||
      image.y + image.height <= beforeIdentity[headerIndex].y
    )
      return imageFailure();
  }
  // Malformed optional metadata cannot establish absence of an image.
  if (pages.some((page) => page.images !== undefined && !Array.isArray(page.images)))
    return imageFailure();
  if (!registered) return { valid: true, ignoredFooters };
  let footerPages = 0;
  for (const [index, lines] of pageLines.entries()) {
    const bottom = lines.filter((line) => line.items.some((item) => item.y > 0.95));
    const footerCells = (line: TextLine): TextItem[] => fragments(line.items, 5);
    // A footer-shaped row within the body remains a blocking identity risk.
    if (
      lines.some((line) => {
        if (bottom.includes(line)) return false;
        if (!startsWithFooterClass(line)) return false;
        const cells = footerCells(line);
        return (
          cells.length >= 3 &&
          /^\d+반$/u.test(normalized(cells[0].text)) &&
          /^\d+번$/u.test(normalized(cells[1].text))
        );
      })
    )
      return footerFailure();
    if (!bottom.length) continue;
    if (bottom.length !== 1 || bottom[0].items.some((item) => item.y <= 0.95))
      return footerFailure();
    const cells = footerCells(bottom[0]);
    const identity = context.expectedIdentity;
    if (
      !identity ||
      typeof identity.name !== "string" ||
      cells.length !== 4 ||
      normalized(cells[0].text) !== `${identity.classNumber}반` ||
      normalized(cells[1].text) !== `${identity.numberInClass}번` ||
      normalized(cells[2].text) !== normalized(identity.name) ||
      normalized(cells[3].text) !== `${index + 1}/${pages.length}`
    )
      return footerFailure();
    footerPages++;
    ignoredFooters.add(bottom[0]);
  }
  if (footerPages !== 0 && footerPages !== pages.length) return footerFailure();
  return { valid: true, ignoredFooters };
}
