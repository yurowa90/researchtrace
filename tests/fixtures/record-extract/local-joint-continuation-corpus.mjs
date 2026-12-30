// Public synthetic only. Positions are source offsets, not validated associations.
import { localJointNarrativeFixture } from "./local-joint-narrative-corpus.mjs";
const cell = (text) => ({ text, rowSpan: 1, colSpan: 1 });
const box = (page, y, height = 20) => ({ page, x: 10, y, width: 100, height });
export function localJointContinuationFixture({
  page = "same-page",
  root = "joint",
  frames = page === "next-page",
} = {}) {
  const title = root === "single" ? "가상 수학 A:" : "가상 수학 A·가상 수학 B:";
  const f = localJointNarrativeFixture({ title });
  f.data.blocks[4].bbox = box(1, 50, 100);
  const source = {
    input: { ...f.context.anchorHints[0], start: title.length, end: (title + f.body).length },
    text: f.body,
  };
  const frameIds = [];
  if (frames) {
    const id = "p1-b" + f.data.blocks.length;
    frameIds.push(id);
    f.data.blocks.push({
      type: "table",
      pageNumber: 1,
      bbox: box(1, 15),
      table: { rows: 1, cols: 3, cells: [[cell("가상 틀"), cell("/"), cell("1")]] },
    });
  }
  const targetPage = page === "next-page" ? 2 : 1;
  if (targetPage === 2) {
    f.data.pageCount = 2;
    f.data.pages.push({ pageNumber: 2, markdown: "공개 가상 후속" });
  }
  const fragments = [];
  for (const text of [" 가상 후속 관찰. 🧪\r\n", "가상 후속 성찰.".normalize("NFD")]) {
    const id = "p" + targetPage + "-b" + f.data.blocks.length;
    f.data.blocks.push({
      type: "table",
      pageNumber: targetPage,
      bbox: box(targetPage, 50, 100),
      table: { rows: 2, cols: 1, cells: [[cell("과목/세부능력및특기사항")], [cell(text)]] },
    });
    f.context.blockKinds[id] = "subject";
    fragments.push({ input: { blockId: id, row: 1, col: 0, start: 0, end: text.length }, text });
  }
  return {
    ...f,
    source,
    fragments,
    frameIds,
    excludedCatalogueTables: frameIds.map((blockId) => ({
      blockId,
      reason: "caller-non-catalogue-unverified",
    })),
  };
}
