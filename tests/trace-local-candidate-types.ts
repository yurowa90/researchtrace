// Compile-only negative contracts: unverified local fields are not operational records.
import type { LocalSemanticEnvelope } from "../lib/trace/record-extract/local-semantic";
import type { analyzeLocalNarratives } from "../lib/trace/record-extract/local-narrative";
import type { LocalAttendanceEnvelope } from "../lib/trace/record-extract/local-attendance";
import type { ReviewDataV2, AttendanceRow } from "../lib/trace/review-model";

export function checkUnverifiedCandidateTypes(
  grade: LocalSemanticEnvelope,
  attendance: LocalAttendanceEnvelope,
  narrative: Awaited<ReturnType<typeof analyzeLocalNarratives>>,
) {
  // @ts-expect-error A local grade envelope lacks operational version and verified rows.
  const gradeRecord: ReviewDataV2 = grade;
  // @ts-expect-error A local attendance envelope is not a ReviewDataV2.
  const attendanceRecord: ReviewDataV2 = attendance;
  // @ts-expect-error Unverified field maps cannot be substituted for operational attendance.
  const attendanceRow: AttendanceRow = attendance.attendanceTables[0].rows[0];
  // @ts-expect-error Identity must never silently become matched.
  const matched: "matched" = attendance.identity;
  // @ts-expect-error Narrative candidates are not operational review records.
  const narrativeRecord: ReviewDataV2 = narrative;
  // @ts-expect-error Unverified identity cannot become matched by assigning a type.
  const narrativeMatched: "matched" = narrative.identity;
  void narrativeRecord;
  void narrativeMatched;
  void gradeRecord;
  void attendanceRecord;
  void attendanceRow;
  void matched;
}
