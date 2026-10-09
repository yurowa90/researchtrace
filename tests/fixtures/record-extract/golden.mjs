// TEST ONLY. Independent, manually calculated expected values.
// No imports from production modules or the coordinate fixture builder.
const grade = (
  subject,
  credits,
  scale,
  rank,
  achievement,
  rawScore,
  subjectMean,
  stdDev,
  enrollmentCount,
) => ({
  grade: 1,
  semester: 1,
  subject,
  credits,
  scale,
  rank,
  achievement,
  rawScore,
  subjectMean,
  stdDev,
  enrollmentCount,
});

export const GOLDEN = {
  2022: {
    grades: [
      grade("가상 수학", 4, "rank5", 2, "A", 90, 70, null, 100),
      grade("가상 과학", 3, "rank5", 3, "B", 84, 68, null, 100),
      grade("가상 체육", 2, "achievement", null, "A", null, null, null, null),
      grade("가상 교양", 1, "achievement", null, "P", null, null, null, null),
    ],
    creative: [
      {
        grade: 1,
        area: "자율‧자치활동",
        hours: 24,
        text: "가상 실험의 역할을 나누고 결과를 비교함.",
      },
      { grade: 1, area: "동아리활동", hours: 10, text: "(가상과학반)(10시간) 변인을 기록함." },
      { grade: 1, area: "진로활동", hours: 12, text: "가상 직업의 연구 방법을 비교함." },
    ],
    secondSubject: "가상 과학",
  },
  2015: {
    grades: [
      grade("가상 수학", 4, "rank9", 2, "A", 90, 70, 10.5, 100),
      grade("가상 교양", 1, "achievement", null, "P", null, null, null, null),
      grade("과학탐구실험", 1, "achievement", null, "A", null, null, null, 100),
      grade("가상 진로과학", 3, "achievement", null, "A", 88, 75, null, 40),
      grade("가상 체육", 2, "achievement", null, "B", null, null, null, null),
    ],
    creative: [
      { grade: 1, area: "자율활동", hours: 24, text: "가상 실험의 역할을 나누고 결과를 비교함." },
      { grade: 1, area: "동아리활동", hours: 10, text: "(가상과학반)(10시간) 변인을 기록함." },
      { grade: 1, area: "진로활동", hours: 12, text: "가상 직업의 연구 방법을 비교함." },
    ],
    secondSubject: "과학탐구실험",
  },
};

export const ATTENDANCE = {
  grade: 1,
  schoolDays: 190,
  illness: 2,
  unexcused: 1,
  other: 0,
  late: 3,
  early: 2,
  missed: 1,
  byReason: {
    absence: { illness: 2, unexcused: 1, other: 0 },
    late: { illness: 1, unexcused: 2, other: 0 },
    early: { illness: 0, unexcused: 1, other: 1 },
    missed: { illness: 0, unexcused: 0, other: 1 },
  },
};

export const MATH_TEXT =
  "가설을 설정하고 자료를 비교함.\n분석: 결과를 설명하고 새로운 질문을 제안함.\n추가 실험에서 변인을 통제함.";
export const SCIENCE_TEXT = "가상 생태 자료의 변화를 관찰함.";
export const INDIVIDUAL_TEXT = "서로 다른 자료의 설명 범위를 비교함.";
export const BEHAVIOR_TEXT = "동료의 의견을 듣고 공동 탐구의 절차를 조정함.";
