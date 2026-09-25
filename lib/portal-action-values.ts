/** Values shared by the D1 and Google action adapters. Authorization stays in each adapter. */
function text(value: unknown, label: string, max: number, required = true) {
  const result = typeof value === "string" ? value.trim() : "";
  if (required && !result) throw new Error(`${label}을(를) 입력하세요.`);
  if (result.length > max) throw new Error(`${label}이(가) 너무 깁니다.`);
  return result;
}

export const defaultClassSubjects = [
  { name: "통합과학", color: "#2457d6", sortOrder: 1 },
  { name: "과학탐구실험", color: "#0d8b72", sortOrder: 2 },
  { name: "생명과학", color: "#8a4fd3", sortOrder: 3 },
] as const;

export function studentRegistrationValues(body: Record<string, unknown>) {
  const email = text(body.email, "이메일", 320, false).toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new Error("이메일 형식을 확인하세요.");
  return {
    studentNumber: text(body.studentNumber, "학번", 30),
    name: text(body.name, "이름", 80),
    email: email || null,
  };
}

export function assertStudentRegistrationAvailable(
  values: ReturnType<typeof studentRegistrationValues>,
  existing: Array<{ classId: number; studentNumber: string; email: string | null }>,
  classId: number,
) {
  if (existing.some((row) => row.classId === classId && row.studentNumber === values.studentNumber))
    throw new Error("선택한 학급에 이미 등록된 학번입니다.");
  if (values.email && existing.some((row) => row.email?.toLowerCase() === values.email))
    throw new Error("이미 학생에게 등록된 이메일입니다.");
}

export function activityValues(body: Record<string, unknown>) {
  return {
    title: text(body.title, "활동 제목", 180),
    activityType: text(body.activityType, "활동 유형", 60),
    activityDate: text(body.activityDate, "활동 날짜", 10),
    rawText: text(body.rawText, "활동 원문", 20_000),
    sourceNote: text(body.sourceNote, "출처", 600, false),
    status: "submitted" as const,
  };
}

export function threadValues(body: Record<string, unknown>) {
  return {
    title: text(body.title, "탐구 흐름 제목", 160),
    focusQuestion: text(body.focusQuestion, "중심 질문", 500),
    status: "developing" as const,
  };
}

export function fingerprintEditValues(body: Record<string, unknown>) {
  const array = (value: unknown) =>
    JSON.stringify(
      Array.isArray(value)
        ? value
            .filter((item): item is string => typeof item === "string" && !!item.trim())
            .map((item) => item.trim())
            .slice(0, 20)
        : [],
    );
  return {
    summary: text(body.summary, "요약", 1000),
    keywordsJson: array(body.keywords),
    methodsJson: array(body.methods),
    evidenceJson: array(body.evidence),
    competenciesJson: array(body.competencies),
    questionsJson: array(body.questions),
    subjectLinksJson: array(body.subjectLinks),
  };
}

export function fingerprintReviewValues(approved: boolean, viewerId: number, now: string) {
  return {
    status: approved ? ("approved" as const) : ("returned" as const),
    approvedBy: approved ? viewerId : null,
    approvedAt: approved ? now : null,
    updatedAt: now,
  };
}
