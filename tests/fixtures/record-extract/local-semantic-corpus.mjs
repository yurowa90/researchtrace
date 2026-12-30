// Synthetic only. Header sets mirror public neis-parser.ts; never real records.
export const LOCAL_SEMANTIC_MAPPING_VERSION = "semantic-pretest-1";
export const semanticHeaders = {
  main2015: [
    "학기",
    "교과",
    "과목",
    "단위수",
    "원점수/과목평균(표준편차)",
    "성취도(수강자수)",
    "석차등급",
    "비고",
  ],
  main2022: [
    "학기",
    "교과",
    "과목",
    "학점",
    "원점수/과목평균",
    "성취도",
    "성취도별분포비율",
    "석차등급",
    "수강자수",
    "비고",
  ],
  career2015: [
    "학기",
    "교과",
    "과목",
    "단위수",
    "원점수/과목평균",
    "성취도(수강자수)",
    "성취도별분포비율",
    "비고",
  ],
  achievement: ["학기", "교과", "과목", "학점", "성취도", "비고"],
  completion2022: ["학기", "교과", "과목", "학점", "이수여부", "비고"],
};
const cell = (text, rowSpan = 1, colSpan = 1) => ({ text, rowSpan, colSpan });
const table = (headers, rows, pageNumber = 1) => ({
  type: "table",
  pageNumber,
  table: {
    rows: rows.length + 1,
    cols: headers.length,
    hasHeader: true,
    cells: [
      headers.map((v) => cell(v)),
      ...rows.map((row) => row.map((v) => (typeof v === "string" ? cell(v) : v))),
    ],
  },
});
export function semanticRawFixture() {
  return {
    success: true,
    fileType: "pdf",
    pageCount: 1,
    metadata: {},
    outline: [],
    warnings: [],
    pages: [{ pageNumber: 1, markdown: "가상 교과 자료" }],
    blocks: [
      { type: "heading", pageNumber: 1, text: "7. 교과학습발달상황" },
      { type: "heading", pageNumber: 1, text: "[1학년]" },
      table(semanticHeaders.main2022, [
        [
          cell("1", 2),
          cell("수학", 2),
          "가상 수학 A",
          "2",
          "85/70.1",
          "A",
          "A(20)B(20)C(20)D(20)E(20)",
          "3",
          "120",
          "",
        ],
        ["", "", "가상 수학 B", "3", "0/61.2", "B", "A(20)B(20)C(20)D(20)E(20)", "·", "120", ""],
        [
          "",
          "과학",
          "가상 과학 C",
          "2",
          "81/60.2",
          "C",
          "A(20)B(20)C(20)D(20)E(20)",
          "4",
          "120",
          "",
        ],
      ]),
      table(semanticHeaders.completion2022, [["1", "교양", "가상 교양 A", "1", "P", ""]]),
    ],
  };
}
export function semanticAdversarialCases() {
  const clone = () => structuredClone(semanticRawFixture());
  const cases = [];
  let value = clone();
  value.blocks[2].table.cells[1][0].rowSpan = 4;
  cases.push({ id: "SPAN_OUT_OF_GRID", ir: value, expectedCode: "GRID_INVALID" });
  value = clone();
  value.blocks[2].table.cells[2][0].text = "2";
  cases.push({ id: "NONEMPTY_COVERED_CELL", ir: value, expectedCode: "GRID_INVALID" });
  value = clone();
  value.blocks[2].table.cells[1][2].rowSpan = 2;
  value.blocks[2].table.cells[2][2].text = "";
  cases.push({ id: "SUBJECT_SPAN_NOT_INHERITABLE", ir: value, expectedCode: "GRID_INVALID" });
  value = clone();
  value.blocks[2].table.cells[0][2].text = "과\u200B목";
  cases.push({ id: "INVISIBLE_HEADER", ir: value, expectedCode: "TABLE_UNRECOGNIZED" });
  value = clone();
  value.blocks[3].table.cells[1][4].text = "이수";
  cases.push({
    id: "COMPLETION_UNSUPPORTED_NOT_DROPPED",
    ir: value,
    expectedCode: "COMPLETION_VALUE_UNSUPPORTED",
  });
  return cases;
}
