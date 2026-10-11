import type { GradeRow, GradeScope } from "./review-model";
import { TraceError } from "./model";

export function summarizeGrades(_rows: GradeRow[], _scope: GradeScope = "all"): unknown {
  throw new TraceError("P2 계산 미구현", 501);
}
export function formatGradeAverage(_numerator: number, _denominator: number): string {
  throw new TraceError("P2 계산 미구현", 501);
}
