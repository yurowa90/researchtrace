// Public synthetic only. Coordinates assert a caller-declared profile, not PDF truth.
export const MARKER = Object.freeze({ x: 40, y: 700, width: 100, height: 20 });
export const BELOW = Object.freeze({ x: 40, y: 400, width: 500, height: 280 });
export const ABOVE = Object.freeze({ x: 40, y: 730, width: 500, height: 40 });
export const ORDER_BODY = "ORDER_BODY_CANARY 가상 기록. 🧪\r\n독립 본문을 보존함.";
export const PROFILE = "caller-declared-unrotated-bottom-left-1";

const cell = (text) => ({ text, rowSpan: 1, colSpan: 1 });

export function narrativeBlock({
  box = BELOW,
  page = 1,
  body = ORDER_BODY,
  kind = "subject",
} = {}) {
  return {
    type: "table",
    pageNumber: page,
    bbox: { page, ...box },
    table: {
      rows: 2,
      cols: 1,
      cells: [
        [cell(kind === "individual" ? "개인별 세부능력 및 특기사항" : "과목/세부능력및특기사항")],
        [cell(body)],
      ],
    },
  };
}

export function gradeOrderFixture({
  marker = MARKER,
  table = BELOW,
  pages = 1,
  tablePage = 1,
  body = ORDER_BODY,
  kind = "subject",
} = {}) {
  return {
    data: {
      success: true,
      fileType: "pdf",
      pageCount: pages,
      metadata: {},
      outline: [],
      warnings: [],
      pages: Array.from({ length: pages }, (_, i) => ({ pageNumber: i + 1, markdown: "" })),
      blocks: [
        {
          type: "heading",
          pageNumber: 1,
          text: "7. 교과학습발달상황",
          bbox: { page: 1, x: 40, y: 780, width: 300, height: 20 },
        },
        { type: "heading", pageNumber: 1, text: "[2학년]", bbox: { page: 1, ...marker } },
        narrativeBlock({ box: table, page: tablePage, body, kind }),
      ],
    },
    ctx: { blockKinds: { [`p${tablePage}-b2`]: kind }, anchorHints: [] },
  };
}
