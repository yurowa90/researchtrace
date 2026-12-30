// Public synthetic only. No actual student/source/identity data.
import { localNarrativeFixture } from "./local-narrative-corpus.mjs";
export function localJointNarrativeFixture({
  title = "가상 수학 A·가상 수학 B:",
  body = " 관찰함. 🧪\r\n",
} = {}) {
  const f = localNarrativeFixture();
  f.data.blocks[4].table.cells[1][0].text = title + body;
  f.proposedContext.anchorHints = [
    { blockId: "p1-b4", row: 1, col: 0, start: 0, end: title.length },
  ];
  return { data: f.data, context: f.proposedContext, title, body };
}
export function replaceJointCatalogue(f, names, { group = "수학", semester = "1" } = {}) {
  const t = f.data.blocks[2].table;
  const row = structuredClone(t.cells[1]);
  for (const c of row) {
    c.rowSpan = 1;
    c.colSpan = 1;
  }
  t.cells = [
    t.cells[0],
    ...names.map((name) => {
      const r = structuredClone(row);
      r[0].text = semester;
      r[1].text = group;
      r[2].text = name;
      return r;
    }),
  ];
  t.rows = t.cells.length;
  return f;
}
