// Public synthetic preparation only. No continuation API or approved link assertions.
import { localNarrativeFixture } from "./local-narrative-corpus.mjs";

/**
 * page: same-page | next-page
 * boundary: none | different-grade | new-section | unknown-block
 * Returned positions identify raw segments, not validated links or PDF geometry.
 */
export function localNarrativeLinkFixture({ page = "same-page", boundary = "none" } = {}) {
  if (!["same-page", "next-page"].includes(page)) throw new Error("FIXTURE_PAGE_INVALID");
  if (!["none", "different-grade", "new-section", "unknown-block"].includes(boundary))
    throw new Error("FIXTURE_BOUNDARY_INVALID");
  const base = localNarrativeFixture();
  const data = base.data;
  const context = base.proposedContext;
  const targetPage = page === "next-page" ? 2 : 1;
  if (targetPage === 2) {
    data.pageCount = 2;
    data.pages.push({ pageNumber: 2, markdown: "공개 가상 이어짐 입력" });
  }
  const sourceHint = context.anchorHints.at(-1);
  const sourceText = data.blocks[4].table.cells[1][0].text;
  const source = {
    input: { ...sourceHint, start: sourceHint.end, end: sourceText.length },
    text: sourceText.slice(sourceHint.end),
  };
  const boundaryInputs = [];
  const appendBoundary = (block) => {
    const index = data.blocks.length;
    data.blocks.push({ pageNumber: targetPage, ...block });
    boundaryInputs.push({ blockId: `p${targetPage}-b${index}` });
  };
  if (boundary === "different-grade") appendBoundary({ type: "heading", text: "[2학년]" });
  if (boundary === "new-section") {
    appendBoundary({ type: "heading", text: "7. 교과학습발달상황" });
    appendBoundary({ type: "heading", text: "[1학년]" });
  }
  if (boundary === "unknown-block")
    appendBoundary({ type: "unknown", text: "가상 미지원 중간 블록" });
  const fragments = [];
  const header = data.blocks[4].table.cells[0][0].text;
  const cell = (text) => ({ text, rowSpan: 1, colSpan: 1 });
  for (const text of [
    " 가상 후속 관찰을 기록함. 🧪\r\n",
    "가상 후속 결과를 성찰함.".normalize("NFD"),
  ]) {
    const blockId = `p${targetPage}-b${data.blocks.length}`;
    data.blocks.push({
      type: "table",
      pageNumber: targetPage,
      table: { rows: 2, cols: 1, hasHeader: true, cells: [[cell(header)], [cell(text)]] },
    });
    context.blockKinds[blockId] = "subject";
    fragments.push({ input: { blockId, row: 1, col: 0, start: 0, end: text.length }, text });
  }
  return { data, context, source, fragments, boundaryInputs };
}
