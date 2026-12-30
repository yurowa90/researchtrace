// Public synthetic only: table text does not attest which identical subject-looking lines are anchors.
import { semanticRawFixture } from "./local-semantic-corpus.mjs";
export function localNarrativeFixture() {
  const data = semanticRawFixture();
  data.blocks[2].table.cells[3][0].text = "2";
  const first = "(1학기) 가상 수학 A:";
  const second = "(1학기) 가상 수학 B:";
  const body = `${first} 변인을 비교함. 🧪\r\n분석: 근거를 대조함.\r\n가상 수학 A:라는 표현은 본문에 남김.\r\n${second} ${"결과를 성찰함.".normalize("NFD")}`;
  const cell = (text) => ({ text, rowSpan: 1, colSpan: 1 });
  data.blocks.push({
    type: "table",
    pageNumber: 1,
    table: {
      rows: 2,
      cols: 1,
      hasHeader: true,
      cells: [[cell("과목/세부능력및특기사항")], [cell(body)]],
    },
  });
  const at = (label) => ({
    blockId: "p1-b4",
    row: 1,
    col: 0,
    start: body.indexOf(label),
    end: body.indexOf(label) + label.length,
  });
  return {
    data,
    proposedContext: {
      blockKinds: { "p1-b4": "subject" },
      courseContext: { curriculum: 2022, tableKinds: { "p1-b2": "main", "p1-b3": "liberal" } },
      anchorHints: [at(first), at(second)],
    },
    expected: { body, first, second, internalBodyLabel: "가상 수학 A:라는 표현은 본문에 남김." },
  };
}
