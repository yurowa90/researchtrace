/** Teacher-only mock review. No real admissions scoring rule is implied. */
export const reviewCriteria = [
  { id: "achievement", area: "학업역량", label: "학업성취와 변화" },
  { id: "attitude", area: "학업역량", label: "학업태도와 학습 노력" },
  { id: "inquiry", area: "학업역량", label: "탐구 과정과 깊이" },
  { id: "courses", area: "진로역량", label: "관련 과목 이수" },
  { id: "career", area: "진로역량", label: "진로 탐색과 확장" },
  { id: "initiative", area: "진로역량", label: "활동의 주도성과 성찰" },
  { id: "cooperation", area: "공동체역량", label: "협업과 소통" },
  { id: "care", area: "공동체역량", label: "배려와 책임" },
] as const;
export const reviewTemplateVersion = "TRACE-school-review-v1";
export type ReviewCriterion = (typeof reviewCriteria)[number]["id"];
export type GradeScope = "all" | "major" | "recommended" | "core";
export type GradeRow = {
  id: string;
  grade: number;
  semester: number;
  subject: string;
  subjectGroup: string;
  credits: number;
  scale: "rank9" | "rank5" | "achievement";
  rank: number | null;
  achievement: string;
  rawScore: number | null;
  major: boolean;
  recommended: boolean;
  core: boolean;
  sourcePage: string;
};
export type AttendanceRow = {
  grade: number;
  schoolDays: number | null;
  illness: number;
  unexcused: number;
  other: number;
  late: number;
  early: number;
  missed: number;
  note: string;
};
export type ReviewActivity = {
  id: string;
  kind: "creative" | "subject";
  grade: number;
  semester: number | null;
  area: string;
  subject: string;
  subjectGroup: string;
  credits: number | null;
  text: string;
  sourcePage: string;
};
export type ReviewData = {
  format: "TRACE-review-data-v1";
  sourceLabel: string;
  sourceVersion: string;
  courseBasis: string;
  grades: GradeRow[];
  attendance: AttendanceRow[];
  activities: ReviewActivity[];
};
export type BenchmarkRow = {
  id: string;
  population: "school" | "applicants";
  year: number;
  university: string;
  department: string;
  admission: string;
  grade: number;
  semester: number;
  scope: GradeScope;
  scale: "rank9" | "rank5";
  mean: number;
  sampleSize: number;
  source: string;
  definition: string;
  courseBasis: string;
};
export type ReviewRating = {
  criterionId: ReviewCriterion;
  score: number | null;
  reason: string;
  evidenceIds: string[];
};
export type MockEvaluation = {
  id: string;
  authorId: string;
  authorName: string;
  status: "draft" | "shared";
  templateVersion: string;
  dataRevision: number;
  ratings: ReviewRating[];
  summary: string;
  questions: string;
  nextSteps: string;
  createdAt: string;
  updatedAt: string;
};
export type ReviewComment = {
  id: string;
  authorId: string;
  authorName: string;
  evaluationId: string;
  criterionId: ReviewCriterion | null;
  body: string;
  createdAt: string;
};
export type ReviewBoard = { evaluations: MockEvaluation[]; comments: ReviewComment[] };
export type ReviewView = {
  student: {
    id: string;
    name: string;
    number: string;
    grade: number;
    year: number;
    className: string;
    status: "active" | "graduated";
  };
  viewer: { id: string; name: string; role: "admin" | "teacher" };
  maintenance: boolean;
  readOnly: boolean;
  data: ReviewData;
  dataRevision: number;
  boardRevision: number;
  benchmarkRevision: number;
  benchmarks: BenchmarkRow[];
  evaluations: MockEvaluation[];
  comments: ReviewComment[];
};
export const emptyReviewData = (): ReviewData => ({
  format: "TRACE-review-data-v1",
  sourceLabel: "",
  sourceVersion: "",
  courseBasis: "",
  grades: [],
  attendance: [],
  activities: [],
});
