// Hand-authored synthetic ruled layout. No real document coordinates or values.
import { CANARIES, recordFixture } from "./corpus.mjs";

const WIDTH = 1000,
  HEIGHT = 1400;
function page(number) {
  return {
    page: number,
    width: WIDTH,
    height: HEIGHT,
    hasImages: false,
    items: [],
    structure: { images: [], rules: [], paints: [], hazards: [], textPaints: [] },
  };
}
export function ruledText(page, text, x, y, width = 0.2, height = 0.011) {
  const value = { text, x, y, width, height, fontId: 0, hasEOL: false };
  page.items.push(value);
  return value;
}
function rect(page, x0, y0, x1, y1) {
  const rule = (a, b, c, d) => ({ x0: a, y0: b, x1: c, y1: d });
  page.structure.rules.push(
    rule(x0, y0, x1, y0),
    rule(x1, y0, x1, y1),
    rule(x1, y1, x0, y1),
    rule(x0, y1, x0, y0),
  );
}
function cell(page, text, x0, y0, x1, y1, align = "left") {
  rect(page, x0, y0, x1, y1);
  if (!text) return;
  const lines = text.split("\n");
  lines.forEach((line, n) => {
    const width = Math.min(x1 - x0 - 0.012, Math.max(0.009, [...line].length * 0.006));
    const x =
      align === "center"
        ? (x0 + x1 - width) / 2
        : align === "right"
          ? x1 - width - 0.006
          : x0 + 0.006;
    ruledText(page, line, x, (y0 + y1 - lines.length * 0.014) / 2 + n * 0.014, width);
  });
}
function row(page, values, xs, top, bottom, align = "left") {
  values.forEach((text, n) => cell(page, text, xs[n], top, xs[n + 1], bottom, align));
}
function footers(pages, context) {
  for (const page of pages) {
    ruledText(page, "가상학교", 0.04, 0.933, 0.1);
    ruledText(page, "2026년 1월 1일", 0.3, 0.933, 0.15);
    ruledText(page, `${page.page} / ${pages.length}`, 0.5, 0.933, 0.055);
    row(
      page,
      ["반", "1", "번호", "1", "성명", context.expectedIdentity.name],
      [0.58, 0.63, 0.67, 0.74, 0.79, 0.84, 0.96],
      0.925,
      0.953,
      "center",
    );
    ruledText(page, "가상학교/2026.01.01 09:00/10.100.***.10/가상쌤", 0.55, 0.977, 0.41, 0.008);
  }
}

export function ruledRecordFixture() {
  const context = { ...recordFixture(2022).context, layoutVersion: "TRACE-neis-ruled-1" };
  const pages = [page(1), page(2), page(3)],
    [first, second, third] = pages;
  ruledText(first, "학교생활기록부Ⅱ", 0.04, 0.04, 0.22);
  const enrollment = [0.04, 0.16, 0.34, 0.42, 0.5, 0.75];
  row(first, ["학년", "학과", "반", "번호", "담임성명"], enrollment, 0.075, 0.11, "center");
  row(first, ["1", "가상과", "1", "1", CANARIES.teacher], enrollment, 0.11, 0.14);
  row(first, ["2", "가상과", "1", "1", CANARIES.teacher], enrollment, 0.14, 0.17);
  ruledText(first, "1. 인적ㆍ학적사항", 0.04, 0.21, 0.25);
  row(
    first,
    ["성명", context.expectedIdentity.name, "성별", CANARIES.identifier],
    [0.04, 0.15, 0.45, 0.55, 0.96],
    0.235,
    0.275,
  );
  row(first, ["주소", CANARIES.address], [0.04, 0.15, 0.96], 0.275, 0.3);
  ruledText(first, "2. 출결상황", 0.04, 0.32, 0.2);
  const xs = [
    0.04, 0.1, 0.18, 0.225, 0.27, 0.315, 0.36, 0.405, 0.45, 0.495, 0.54, 0.585, 0.63, 0.675, 0.72,
    0.96,
  ];
  cell(first, "학년", xs[0], 0.34, xs[1], 0.4, "center");
  cell(first, "수업일수", xs[1], 0.34, xs[2], 0.4, "center");
  ["결석일수", "지각", "조퇴", "결과"].forEach((text, n) =>
    cell(first, text, xs[2 + n * 3], 0.34, xs[5 + n * 3], 0.37, "center"),
  );
  for (let n = 0; n < 12; n++)
    cell(first, ["질병", "미인정", "기타"][n % 3], xs[n + 2], 0.37, xs[n + 3], 0.4, "center");
  cell(first, "특기사항", xs[14], 0.34, xs[15], 0.4, "center");
  row(
    first,
    ["1", "190", "2", "1", "0", "1", "0", "0", "0", "1", "0", "0", "0", "2", CANARIES.illness],
    xs,
    0.4,
    0.435,
    "right",
  );
  row(first, ["2", "110", ...Array(12).fill("0"), CANARIES.violence], xs, 0.435, 0.47, "right");
  ruledText(first, "3. 수상경력", 0.04, 0.49, 0.2);
  ruledText(first, CANARIES.awards, 0.1, 0.51, 0.7);
  ruledText(first, "4. 자격증 및 인증 취득상황", 0.04, 0.535, 0.3);
  ruledText(first, "5. 학교폭력 조치상황 관리", 0.04, 0.565, 0.3);
  ruledText(first, "6. 창의적 체험활동상황", 0.04, 0.6, 0.3);
  const creative = [0.04, 0.11, 0.29, 0.35, 0.96];
  row(first, ["학년", "영역", "시간", "특기사항"], creative, 0.625, 0.66, "center");
  cell(first, "1", 0.04, 0.66, 0.11, 0.8, "center");
  row(
    first,
    ["자율ㆍ자치활동", "12", "질문을 정리함.\n자료를 비교함."],
    creative.slice(1),
    0.66,
    0.73,
  );
  row(
    first,
    ["동아리활동", "14", "(가상 동아리)(14시간) 탐구를 수행함."],
    creative.slice(1),
    0.73,
    0.8,
  );
  row(first, ["2", "진로활동", "6", "진로의 설명 범위를 비교함."], creative, 0.8, 0.855);
  ruledText(first, "봉사활동실적", 0.04, 0.875, 0.2);
  ruledText(first, CANARIES.reading, 0.2, 0.893, 0.6);

  ruledText(second, "7. 교과학습발달상황", 0.04, 0.04, 0.3);
  ruledText(second, "[1학년]", 0.04, 0.075, 0.12);
  const main = [0.04, 0.1, 0.19, 0.4, 0.46, 0.59, 0.65, 0.8, 0.85, 0.91, 0.96];
  row(
    second,
    [
      "학기",
      "교과",
      "과목",
      "학점",
      "원점수/\n과목평균",
      "성취도",
      "성취도별\n분포비율",
      "석차\n등급",
      "수강\n자수",
      "비고",
    ],
    main,
    0.105,
    0.16,
    "center",
  );
  cell(second, "1", main[0], 0.16, main[1], 0.27, "center");
  row(
    second,
    [
      "수학",
      "가상 수학",
      "4",
      "90/70.0",
      "A",
      "A(20.0) B(30.0)\nC(30.0) D(15.0) E(5.0)",
      "2",
      "100",
      "",
    ],
    main.slice(1),
    0.16,
    0.215,
    "right",
  );
  row(
    second,
    [
      "과학",
      "가상 과학",
      "3",
      "82/74.0",
      "B",
      "A(10.0) B(20.0)\nC(30.0) D(20.0) E(20.0)",
      "3",
      "80",
      "",
    ],
    main.slice(1),
    0.215,
    0.27,
    "right",
  );
  const simple = [0.04, 0.1, 0.24, 0.52, 0.64, 0.84, 0.96];
  ruledText(second, "<체육ㆍ예술>", 0.04, 0.295, 0.2);
  row(second, ["학기", "교과", "과목", "학점", "성취도", "비고"], simple, 0.32, 0.355, "center");
  row(second, ["1", "체육", "가상 체육", "2", "B", ""], simple, 0.355, 0.4);
  ruledText(second, "<교양>", 0.04, 0.425, 0.2);
  row(second, ["학기", "교과", "과목", "학점", "성취도", "비고"], simple, 0.45, 0.485, "center");
  row(second, ["1", "교양", "가상 교양", "1", "P", ""], simple, 0.485, 0.53);
  cell(second, "과 목 / 세부능력 및 특기사항", 0.04, 0.57, 0.96, 0.605, "center");
  rect(second, 0.04, 0.605, 0.96, 0.88);
  ruledText(second, "(1학기) 가상 수학: 자료를 비교함.", 0.046, 0.63, 0.72);
  ruledText(second, "결론: 결과를 설명함.", 0.046, 0.66, 0.72);
  ruledText(second, "가상 과학: 생태 자료를 비교함.", 0.046, 0.71, 0.72);
  ruledText(second, "변인의 범위를 확인함.", 0.046, 0.74, 0.72);
  cell(third, "과 목 / 세부능력 및 특기사항", 0.04, 0.05, 0.96, 0.085, "center");
  rect(third, 0.04, 0.085, 0.96, 0.18);
  ruledText(third, "추가 탐구에서 측정 방법을 수정함.", 0.046, 0.11, 0.72);
  ruledText(third, "개인별 세부능력 및 특기사항", 0.04, 0.21, 0.35);
  ruledText(third, "[1학년]", 0.04, 0.24, 0.12);
  rect(third, 0.04, 0.27, 0.96, 0.36);
  ruledText(third, "자료의 설명 범위를 비교함.", 0.046, 0.29, 0.7);
  ruledText(third, "8. 독서활동상황", 0.04, 0.42, 0.3);
  ruledText(third, CANARIES.reading, 0.15, 0.445, 0.7);
  ruledText(third, "9. 행동특성 및 종합의견", 0.04, 0.5, 0.3);
  row(third, ["학년", "행동특성 및 종합의견"], [0.04, 0.12, 0.96], 0.53, 0.565, "center");
  row(third, ["1", "동료의 의견을 듣고 탐구를 조정함."], [0.04, 0.12, 0.96], 0.565, 0.65);
  footers(pages, context);
  return { pages, context };
}
