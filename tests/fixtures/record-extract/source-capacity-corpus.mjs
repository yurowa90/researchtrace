// Public source declaration, fixed before PDF generation/native execution.
// Expected fields come from this authored record, never a candidate/parser run.
import { ruledRecordFixture, ruledText } from "./ruled-corpus.mjs";
import { CANARIES } from "./corpus.mjs";

const freeze = (v) => {
  if (v && typeof v === "object") {
    for (const x of Object.values(v)) freeze(x);
    Object.freeze(v);
  }
  return v;
};

// grade, semester, subject group, subject, credits, score, mean, achievement,
// rank, enrollment. The last two are the original simple achievement tables.
export const SOURCE_CAPACITY_GRADES = freeze([
  [1, 1, "수학", "가상 수학", 4, 90, 70, "A", 2, 100],
  [1, 1, "과학", "가상 과학", 3, 82, 74, "B", 3, 80],
  [1, 1, "국어", "가상 언어", 3, 88, 72, "A", 2, 100],
  [1, 1, "사회", "가상 자료", 3, 86, 73, "B", 2, 100],
  [1, 1, "사회", "가상 역사", 3, 84, 71, "B", 3, 100],
  [1, 1, "과학", "가상 생태", 3, 80, 70, "B", 3, 100],
  [1, 1, "기술", "가상 정보", 3, 92, 75, "A", 1, 100],
  [1, 1, "과학", "가상 지구", 3, 78, 69, "C", 3, 100],
  [1, 1, "사회", "가상 논리", 3, 85, 72, "B", 2, 100],
  [1, 1, "과학", "가상 환경", 3, 87, 73, "B", 2, 100],
  [1, 1, "수학", "가상 통계", 3, 89, 74, "A", 2, 100],
  [1, 1, "기술", "가상 기술", 3, 83, 71, "B", 3, 100],
  [1, 1, "체육", "가상 체육", 2, null, null, "B", null, null],
  [1, 1, "교양", "가상 교양", 1, null, null, "P", null, null],
]);
const THEMES = freeze([
  "수량과 변화",
  "온도와 열",
  "문장과 근거",
  "표와 분류",
  "시기와 기록",
  "생물과 서식",
  "절차와 자료",
  "지형과 순환",
  "전제와 결론",
  "자원과 사용",
  "빈도와 분포",
  "장치와 설계",
  "운동과 회복",
  "질문과 성찰",
]);
function paragraph(theme) {
  return [
    `${theme} 탐구에서 관찰 기준과 비교 대상을 먼저 정하고 서로 다른 조건의 결과를 같은 표에 정리함.`,
    "자료의 작성 시점과 측정 단위를 확인하고 빈칸이나 다른 기준이 섞인 항목을 구분하여 표시함.",
    "비교 기준은 결과를 보기 전에 정하였으며 예상과 다른 사례도 제외하지 않고 설명의 범위를 검토함.",
    "같은 질문을 두 가지 표현으로 바꾸어 친구에게 설명하고 서로 이해가 다른 부분을 찾아 수정함.",
    `${theme} 자료의 공통점과 차이점을 나누어 적고 그 차이를 설명할 수 있는 추가 조건을 제안함.`,
    "표의 값을 문장으로 옮길 때 단위와 비교 대상을 함께 적어 수치만으로 의미를 확대하지 않도록 함.",
    "관찰한 사실과 자신의 추론을 다른 문장으로 구분하고 근거가 부족한 부분은 확인할 질문으로 남김.",
    "첫 설명에서 빠진 조건을 발견한 뒤 관련 자료를 다시 읽고 설명 순서를 바꾸어 논지를 보완함.",
    `${theme} 사례를 다른 상황에 적용할 때 유지되는 조건과 달라지는 조건을 비교하여 정리함.`,
    "반복되는 결과가 있어도 모든 경우에 적용된다고 단정하지 않고 다른 사례의 가능성을 함께 검토함.",
    "동료가 제시한 반례를 듣고 원래 주장을 더 좁은 범위로 고쳐 쓰며 수정 이유를 근거와 연결함.",
    "활동 과정에서 사용한 자료와 판단의 순서를 기록하여 다른 사람이 같은 질문을 따라갈 수 있게 함.",
    "최종 정리에서는 확인한 내용과 아직 판단하지 못한 내용을 나누고 다음 탐구에서 필요한 자료를 적음.",
    `${theme} 학습을 돌아보며 처음의 생각이 바뀐 지점을 설명하고 이후에 확인할 구체적인 질문을 제시함.`,
  ];
}
export const SOURCE_CAPACITY_SUBJECTS = freeze(
  SOURCE_CAPACITY_GRADES.map((g, i) => ({
    grade: 1,
    semester: 1,
    subject: g[3],
    subjectGroup: g[2],
    credits: g[4],
    page: 3 + Math.floor(i / 2),
    lines: paragraph(THEMES[i]),
  })),
);
export const SOURCE_CAPACITY_INDIVIDUAL = freeze(
  paragraph("서로 다른 자료의 설명 범위").slice(0, 12),
);
export const SOURCE_CAPACITY_BEHAVIOR = freeze(paragraph("협력과 의견 조정").slice(0, 12));

// Filled from the planned source only, before the first PDF generation. Counts
// are not measured from PDF.js/TRACE; the generator must match this declaration.
export const SOURCE_CAPACITY_TARGET = freeze({
  schemaVersion: 1,
  filename: "synthetic-source-capacity.pdf",
  pageCount: 10,
  pdfWidth: 750,
  pdfHeight: 1050,
  sourceBase: "ruledRecordFixture()",
  subjects: 14,
  mainGrades: 12,
  simpleGrades: 2,
  attendance: 2,
  creative: 3,
  subjectActivities: 14,
  individualActivities: 1,
  behaviorActivities: 1,
  totalActivities: 19,
  subjectLines: 14,
  pairedSubjectPageLines: 28,
  finalPageNarrativeLines: 24,
  maximumSourceCharacters: 50_000,
  // Source statistics are pinned below before generation; no native result is
  // used to adjust the goal or claim that this fixture necessarily fails a cap.
  sourceCharacters: 14163,
  pageStats: [
    {
      page: 1,
      bodyTextItems: 96,
      bodyBaselines: 27,
      bodyCharacters: 477,
      totalCharacters: 549,
      rules: 364,
      narrativeLines: 0,
    },
    {
      page: 2,
      bodyTextItems: 149,
      bodyBaselines: 48,
      bodyCharacters: 795,
      totalCharacters: 867,
      rules: 596,
      narrativeLines: 0,
    },
    {
      page: 3,
      bodyTextItems: 29,
      bodyBaselines: 29,
      bodyCharacters: 1537,
      totalCharacters: 1609,
      rules: 32,
      narrativeLines: 28,
    },
    {
      page: 4,
      bodyTextItems: 29,
      bodyBaselines: 29,
      bodyCharacters: 1537,
      totalCharacters: 1609,
      rules: 32,
      narrativeLines: 28,
    },
    {
      page: 5,
      bodyTextItems: 29,
      bodyBaselines: 29,
      bodyCharacters: 1541,
      totalCharacters: 1613,
      rules: 32,
      narrativeLines: 28,
    },
    {
      page: 6,
      bodyTextItems: 29,
      bodyBaselines: 29,
      bodyCharacters: 1541,
      totalCharacters: 1613,
      rules: 32,
      narrativeLines: 28,
    },
    {
      page: 7,
      bodyTextItems: 29,
      bodyBaselines: 29,
      bodyCharacters: 1541,
      totalCharacters: 1613,
      rules: 32,
      narrativeLines: 28,
    },
    {
      page: 8,
      bodyTextItems: 29,
      bodyBaselines: 29,
      bodyCharacters: 1541,
      totalCharacters: 1613,
      rules: 32,
      narrativeLines: 28,
    },
    {
      page: 9,
      bodyTextItems: 29,
      bodyBaselines: 29,
      bodyCharacters: 1541,
      totalCharacters: 1613,
      rules: 32,
      narrativeLines: 28,
    },
    {
      page: 10,
      bodyTextItems: 32,
      bodyBaselines: 31,
      bodyCharacters: 1391,
      totalCharacters: 1464,
      rules: 44,
      narrativeLines: 24,
    },
  ],
});

function emptyPage(number, base) {
  const template = base.pages[2];
  const p = {
    page: number,
    width: template.width,
    height: template.height,
    hasImages: false,
    items: [],
    structure: { images: [], rules: [], paints: [], hazards: [], textPaints: [] },
  };
  p.items = structuredClone(template.items.filter((i) => i.y >= 0.925));
  p.structure.rules = structuredClone(
    template.structure.rules.filter((r) => r.y0 >= 0.925 && r.y1 >= 0.925),
  );
  for (const i of p.items) if (i.text === "3 / 3") i.text = `${number} / 10`;
  return p;
}
function rect(p, l, t, r, b) {
  p.structure.rules.push(
    { x0: l, y0: t, x1: r, y1: t },
    { x0: r, y0: t, x1: r, y1: b },
    { x0: r, y0: b, x1: l, y1: b },
    { x0: l, y0: b, x1: l, y1: t },
  );
}
function cell(p, text, l, t, r, b, center = false) {
  rect(p, l, t, r, b);
  if (!text) return;
  const lines = text.split("\n");
  for (const [n, line] of lines.entries()) {
    const w = Math.min(r - l - 0.012, Math.max(0.009, [...line].length * 0.006));
    ruledText(
      p,
      line,
      center ? (l + r - w) / 2 : l + 0.006,
      (t + b - lines.length * 0.014) / 2 + n * 0.014,
      w,
    );
  }
}
function row(p, values, xs, t, b, center = false) {
  values.forEach((text, i) => cell(p, text, xs[i], t, xs[i + 1], b, center));
}

export function sourceCapacityFixture() {
  const base = ruledRecordFixture(),
    first = structuredClone(base.pages[0]);
  for (const i of first.items) if (i.text === "1 / 3") i.text = "1 / 10";
  const second = emptyPage(2, base),
    pages = [first, second];
  ruledText(second, "7. 교과학습발달상황", 0.04, 0.04, 0.3);
  ruledText(second, "[1학년]", 0.04, 0.075, 0.12);
  const xs = [0.04, 0.1, 0.19, 0.4, 0.46, 0.59, 0.65, 0.8, 0.85, 0.91, 0.96];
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
    xs,
    0.105,
    0.16,
    true,
  );
  cell(second, "1", xs[0], 0.16, xs[1], 0.64, true);
  for (let i = 0; i < 12; i++) {
    const g = SOURCE_CAPACITY_GRADES[i],
      top = 0.16 + i * 0.04,
      bottom = 0.16 + (i + 1) * 0.04;
    row(
      second,
      [
        g[2],
        g[3],
        String(g[4]),
        `${g[5]}/${g[6].toFixed(1)}`,
        g[7],
        i === 1
          ? "A(10.0) B(20.0)\nC(30.0) D(20.0) E(20.0)"
          : "A(20.0) B(30.0)\nC(30.0) D(15.0) E(5.0)",
        String(g[8]),
        String(g[9]),
        "",
      ],
      xs.slice(1),
      top,
      bottom,
    );
  }
  const simple = [0.04, 0.1, 0.24, 0.52, 0.64, 0.84, 0.96];
  ruledText(second, "<체육ㆍ예술>", 0.04, 0.67, 0.2);
  row(second, ["학기", "교과", "과목", "학점", "성취도", "비고"], simple, 0.695, 0.73, true);
  row(second, ["1", "체육", "가상 체육", "2", "B", ""], simple, 0.73, 0.775);
  ruledText(second, "<교양>", 0.04, 0.8, 0.2);
  row(second, ["학기", "교과", "과목", "학점", "성취도", "비고"], simple, 0.825, 0.86, true);
  row(second, ["1", "교양", "가상 교양", "1", "P", ""], simple, 0.86, 0.9);
  for (let n = 3; n <= 9; n++) {
    const p = emptyPage(n, base);
    cell(p, "과 목 / 세부능력 및 특기사항", 0.04, 0.05, 0.96, 0.085, true);
    rect(p, 0.04, 0.085, 0.96, 0.895);
    for (let block = 0; block < 2; block++) {
      const item = SOURCE_CAPACITY_SUBJECTS[(n - 3) * 2 + block];
      for (const [i, line] of item.lines.entries())
        ruledText(
          p,
          i === 0 ? `(1학기) ${item.subject}: ${line}` : line,
          0.046,
          0.115 + (block * 14 + i) * 0.026,
          0.908,
          0.011,
        );
    }
    pages.push(p);
  }
  const final = emptyPage(10, base);
  ruledText(final, "개인별 세부능력 및 특기사항", 0.04, 0.04, 0.35);
  ruledText(final, "[1학년]", 0.04, 0.075, 0.12);
  rect(final, 0.04, 0.105, 0.96, 0.4);
  for (const [i, line] of SOURCE_CAPACITY_INDIVIDUAL.entries())
    ruledText(final, line, 0.046, 0.12 + i * 0.023, 0.908, 0.011);
  ruledText(final, "8. 독서활동상황", 0.04, 0.435, 0.3);
  ruledText(final, CANARIES.reading, 0.15, 0.46, 0.7);
  ruledText(final, "9. 행동특성 및 종합의견", 0.04, 0.505, 0.3);
  row(final, ["학년", "행동특성 및 종합의견"], [0.04, 0.12, 0.96], 0.53, 0.565, true);
  cell(final, "1", 0.04, 0.565, 0.12, 0.895, true);
  rect(final, 0.12, 0.565, 0.96, 0.895);
  for (const [i, line] of SOURCE_CAPACITY_BEHAVIOR.entries())
    ruledText(final, line, 0.126, 0.582 + i * 0.024, 0.828, 0.011);
  pages.push(final);
  return { pages, context: base.context };
}

export function sourceCapacityStats(pages) {
  return pages.map((p) => {
    const body = p.items.filter((i) => i.y < 0.925);
    return {
      page: p.page,
      bodyTextItems: body.length,
      bodyBaselines: new Set(body.map((i) => i.y)).size,
      bodyCharacters: body.reduce((sum, i) => sum + [...i.text].length, 0),
      totalCharacters: p.items.reduce((sum, i) => sum + [...i.text].length, 0),
      rules: p.structure.rules.length,
      narrativeLines: p.page >= 3 && p.page <= 9 ? 28 : p.page === 10 ? 24 : 0,
    };
  });
}
