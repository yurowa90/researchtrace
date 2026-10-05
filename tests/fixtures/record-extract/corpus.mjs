// TEST ONLY. Hand-authored synthetic coordinates; never derived from parser output.
// Header wording follows docs/PDF_EXTRACTION.md sections 3.3, 3.7 and 3.8.
export const CANARIES = Object.freeze({
  teacher: "TEST_ONLY_TEACHER_CANARY",
  address: "TEST_ONLY_ADDRESS_CANARY",
  identifier: "TEST_ONLY_IDENTIFIER_CANARY",
  violence: "TEST_ONLY_VIOLENCE_CANARY",
  illness: "TEST_ONLY_ILLNESS_CANARY",
  award: "TEST_ONLY_AWARD_CANARY",
  reading: "TEST_ONLY_READING_CANARY",
  personalVolunteer: "TEST_ONLY_PERSONAL_VOLUNTEER_CANARY",
  autonomousClub: "TEST_ONLY_AUTONOMOUS_CLUB_CANARY",
  careerWish: "TEST_ONLY_CAREER_WISH_CANARY",
});

export const PAGE_WIDTH = 1000;
export const PAGE_HEIGHT = 1400;

export function item(text, x, y, width = 150, height = 16) {
  return {
    text,
    x: x / PAGE_WIDTH,
    y: y / PAGE_HEIGHT,
    width: width / PAGE_WIDTH,
    height: height / PAGE_HEIGHT,
    fontId: 0,
    hasEOL: false,
  };
}

function page(number) {
  return {
    page: number,
    width: PAGE_WIDTH,
    height: PAGE_HEIGHT,
    hasImages: false,
    items: [item("TEST ONLY", 30, 15, 110)],
  };
}

function cells(target, y, values, xs, widths) {
  values.forEach((text, index) => {
    if (text !== "") {
      target.items.push(item(text, xs[index], y, widths?.[index] ?? 48));
    }
  });
}

function line(target, y, text, x = 30, width = 920) {
  target.items.push(item(text, x, y, width));
}

function identityAndAttendance(target, curriculum) {
  line(target, 45, "학교생활기록부Ⅱ");
  cells(target, 75, ["학년", "반", "번호", "담임성명"], [30, 110, 190, 300]);
  cells(
    target,
    100,
    [curriculum === 2022 ? "2" : "3", "1", "1", CANARIES.teacher],
    [30, 110, 190, 300],
    [40, 40, 40, 350],
  );
  line(target, 135, "1. 인적ㆍ학적사항");
  cells(target, 160, ["성명", "합성학생가"], [30, 150], [80, 180]);
  cells(target, 185, ["주소", CANARIES.address], [30, 150], [80, 450]);
  cells(target, 210, ["주민등록번호", CANARIES.identifier], [30, 180], [130, 450]);

  line(target, 255, "2. 출결상황");
  const xs = [30, 90, 170, 230, 290, 350, 410, 470, 530, 590, 650, 710, 770, 830, 890];
  cells(
    target,
    290,
    ["학년", "수업일수", "결석일수", "지각", "조퇴", "결과", "특기사항"],
    [30, 90, 170, 350, 530, 710, 890],
    [40, 70, 160, 160, 160, 160, 90],
  );
  cells(target, 315, Array(4).fill(["질병", "미인정", "기타"]).flat(), xs.slice(2, 14));
  cells(
    target,
    350,
    ["1", "190", "2", "1", "0", "1", "2", "0", "0", "1", "1", "0", "0", "1", CANARIES.illness],
    xs,
    [...Array(14).fill(45), 90],
  );
}

function excludedAndCreative(target, curriculum) {
  line(target, 400, "3. 수상경력");
  line(target, 430, CANARIES.award);
  line(
    target,
    465,
    curriculum === 2022
      ? "4. 자격증 취득 및 국가직무능력표준 이수상황"
      : "4. 자격증 및 인증 취득상황",
  );
  line(target, 490, "해당 사항 없음");
  line(target, 530, "5. 학교폭력 조치상황 관리");
  line(target, 560, CANARIES.violence);
  line(target, 610, "6. 창의적 체험활동상황");
  cells(target, 645, ["학년", "영역", "시간", "특기사항"], [30, 110, 300, 380], [50, 170, 60, 550]);
  cells(
    target,
    680,
    [
      "1",
      curriculum === 2022 ? "자율‧자치활동" : "자율활동",
      "24",
      "가상 실험의 역할을 나누고 결과를 비교함.",
    ],
    [30, 110, 300, 380],
    [50, 170, 60, 550],
  );
  cells(
    target,
    730,
    ["1", "동아리활동", "10", "(가상과학반)(10시간) 변인을 기록함."],
    [30, 110, 300, 380],
    [50, 170, 60, 550],
  );
  cells(
    target,
    780,
    ["1", "동아리활동", "", "(가상모임: 자율동아리) " + CANARIES.autonomousClub],
    [30, 110, 300, 380],
    [50, 170, 60, 550],
  );
  cells(
    target,
    830,
    ["1", "진로활동", "12", "가상 직업의 연구 방법을 비교함."],
    [30, 110, 300, 380],
    [50, 170, 60, 550],
  );
  cells(target, 880, ["희망분야", CANARIES.careerWish], [110, 380], [170, 550]);
  line(target, 910, "※ 상급학교 미제공", 380, 400);
  line(target, 970, "봉사활동실적");
  cells(
    target,
    1005,
    ["학년", "일자 또는 기간", "장소 또는 주관기관명", "활동내용", "시간", "누계시간"],
    [30, 100, 300, 600, 850, 920],
    [50, 180, 270, 220, 50, 65],
  );
  cells(
    target,
    1040,
    ["1", "2025.06.01.", "(개인) 가상기관", CANARIES.personalVolunteer, "1", "1"],
    [30, 100, 300, 600, 850, 920],
    [50, 180, 270, 220, 50, 65],
  );
}

const main22X = [30, 90, 165, 325, 390, 530, 585, 735, 800, 875];
const main22W = [40, 60, 150, 55, 130, 50, 140, 60, 65, 90];
const main15X = [30, 90, 165, 325, 390, 590, 735, 875];
const main15W = [40, 60, 150, 55, 190, 135, 65, 90];

function grades2022(target) {
  cells(
    target,
    130,
    [
      "학기",
      "교과",
      "과목",
      "학점",
      "원점수/과목평균",
      "성취도",
      "성취도별 분포비율",
      "석차등급",
      "수강자수",
      "비고",
    ],
    main22X,
    main22W,
  );
  cells(
    target,
    170,
    [
      "1",
      "수학",
      "가상 수학",
      "4",
      "90/70.0",
      "A",
      "A(10.0) B(20.0) C(40.0) D(20.0) E(10.0)",
      "2",
      "100",
      "",
    ],
    main22X,
    main22W,
  );
  cells(
    target,
    230,
    [
      "1",
      "과학",
      "가상 과학",
      "3",
      "84/68",
      "B",
      "A(10.0) B(20.0) C(40.0) D(20.0) E(10.0)",
      "3",
      "100",
      "",
    ],
    main22X,
    main22W,
  );
  line(target, 285, "이수학점 합계 7");
  line(target, 310, "※ 성취도별 분포비율의 E비율 내에는 미이수자가 포함되어 있음");
  line(target, 350, "<체육ㆍ예술/과학탐구실험>");
  cells(
    target,
    380,
    ["학기", "교과", "과목", "학점", "성취도", "비고"],
    [30, 100, 220, 500, 640, 800],
  );
  cells(
    target,
    420,
    ["1", "체육", "가상 체육", "2", "A", ""],
    [30, 100, 220, 500, 640, 800],
    [50, 100, 250, 70, 70, 150],
  );
  line(target, 460, "이수학점 합계 2");
  line(target, 500, "<교양교과>");
  cells(
    target,
    530,
    ["학기", "교과", "과목", "학점", "이수여부", "비고"],
    [30, 100, 220, 500, 640, 800],
  );
  cells(
    target,
    570,
    ["1", "교양", "가상 교양", "1", "P", ""],
    [30, 100, 220, 500, 640, 800],
    [50, 100, 250, 70, 70, 150],
  );
  line(target, 610, "이수학점 합계 1");
}

function grades2015(target) {
  cells(
    target,
    130,
    [
      "학기",
      "교과",
      "과목",
      "학점수",
      "원점수/과목평균(표준편차)",
      "성취도(수강자수)",
      "석차등급",
      "비고",
    ],
    main15X,
    main15W,
  );
  cells(
    target,
    170,
    ["1", "수학", "가상 수학", "4", "90/70.0(10.5)", "A(100)", "2", ""],
    main15X,
    main15W,
  );
  cells(target, 205, ["1", "교양", "가상 교양", "1", "", "P", "P", ""], main15X, main15W);
  cells(target, 240, ["1", "과학", "과학탐구실험", "1", "", "A(100)", "･", ""], main15X, main15W);
  line(target, 285, "이수학점 합계 6");
  line(target, 350, "<진로 선택 과목>");
  cells(
    target,
    380,
    [
      "학기",
      "교과",
      "과목",
      "학점수",
      "원점수/과목평균",
      "성취도(수강자수)",
      "성취도별 분포비율",
      "비고",
    ],
    [30, 90, 165, 325, 390, 550, 710, 875],
    [40, 60, 150, 55, 140, 150, 150, 90],
  );
  cells(
    target,
    420,
    ["1", "과학", "가상 진로과학", "3", "88/75.0", "A(40)", "A(30.0) B(40.0) C(30.0)", ""],
    [30, 90, 165, 325, 390, 550, 710, 875],
    [40, 60, 150, 55, 140, 150, 150, 90],
  );
  line(target, 460, "이수학점 합계 3");
  line(target, 500, "<체육ㆍ예술>");
  cells(
    target,
    530,
    ["학기", "교과", "과목", "학점수", "성취도", "비고"],
    [30, 100, 220, 500, 640, 800],
  );
  cells(
    target,
    570,
    ["1", "체육", "가상 체육", "2", "B", ""],
    [30, 100, 220, 500, 640, 800],
    [50, 100, 250, 70, 70, 150],
  );
  line(target, 610, "이수학점 합계 2");
}

export function recordFixture(curriculum = 2022) {
  const pages = [page(1), page(2), page(3)];
  identityAndAttendance(pages[0], curriculum);
  excludedAndCreative(pages[0], curriculum);
  line(pages[1], 45, "7. 교과학습발달상황");
  line(pages[1], 80, "[1학년]");
  (curriculum === 2022 ? grades2022 : grades2015)(pages[1]);
  line(pages[1], 710, "과 목 / 세부능력 및 특기사항");
  line(pages[1], 750, "(1학기) 가상 수학: 가설을 설정하고 자료를 비교함.");
  line(pages[1], 780, "분석: 결과를 설명하고 새로운 질문을 제안함.");
  line(pages[2], 75, "추가 실험에서 변인을 통제함.");
  line(
    pages[2],
    140,
    curriculum === 2022
      ? "가상 과학: 가상 생태 자료의 변화를 관찰함."
      : "과학탐구실험: 가상 생태 자료의 변화를 관찰함.",
  );
  line(pages[2], 230, "개인별 세부능력 및 특기사항");
  line(pages[2], 260, "[1학년]");
  line(pages[2], 300, "서로 다른 자료의 설명 범위를 비교함.");
  line(pages[2], 380, "8. 독서활동상황");
  line(pages[2], 410, CANARIES.reading);
  line(pages[2], 480, "9. 행동특성 및 종합의견");
  cells(pages[2], 515, ["학년", "행동특성 및 종합의견"], [30, 150], [70, 800]);
  cells(
    pages[2],
    550,
    ["1", "동료의 의견을 듣고 공동 탐구의 절차를 조정함."],
    [30, 150],
    [70, 800],
  );
  return {
    pages,
    context: {
      studentId: "synthetic-student-a",
      attachmentId: "synthetic-attachment-a",
      sha256: "a".repeat(64),
      extractorVersion: "TRACE-extract-1",
      layoutVersion: "TRACE-nais-1",
      curriculum,
      expectedIdentity: {
        name: "합성학생가",
        grade: curriculum === 2022 ? 2 : 3,
        classNumber: 1,
        numberInClass: 1,
      },
    },
  };
}

export function replaceText(fixture, before, after, predicate = () => true) {
  let changed = 0;
  for (const p of fixture.pages) {
    for (const i of p.items) {
      if (i.text === before && predicate(i, p)) {
        i.text = after;
        changed++;
      }
    }
  }
  if (!changed) throw new Error("Synthetic mutation target was not found");
  return fixture;
}

export function removeText(fixture, text, predicate = () => true) {
  let changed = 0;
  for (const p of fixture.pages) {
    p.items = p.items.filter((i) => {
      if (i.text !== text || !predicate(i, p)) return true;
      changed++;
      return false;
    });
  }
  if (!changed) throw new Error("Synthetic removal target was not found");
  return fixture;
}

export function reverseDrawingOrder(fixture) {
  for (const p of fixture.pages) p.items.reverse();
  return fixture;
}

export function splitIntoCodePoints(fixture) {
  for (const p of fixture.pages) {
    p.items = p.items.flatMap((i) => {
      const chars = [...i.text];
      return chars.map((text, n) => ({
        ...i,
        text,
        x: i.x + (i.width * n) / chars.length,
        width: i.width / chars.length,
      }));
    });
  }
  return fixture;
}

export function decomposedHangul(fixture) {
  for (const p of fixture.pages) {
    for (const i of p.items) i.text = i.text.normalize("NFD");
  }
  return fixture;
}
