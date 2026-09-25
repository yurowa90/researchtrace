import type { PortalData, Student } from "@/lib/portal-types";
import { recordCoverage } from "@/lib/record-coverage";

function readinessValues(
  classroom: PortalData["classes"][number] | undefined,
  covered: ReturnType<typeof recordCoverage>,
  profile: PortalData["profileSnapshots"][number] | undefined,
) {
  const requiredGrades = classroom?.grade === 3 ? [1, 2] : [1];
  const missingGrades = requiredGrades.filter(
    (grade) => !covered.some((item) => item.grade === grade),
  );
  const currentGradeIncluded = covered.some((item) => item.grade === classroom?.grade);
  return { classroom, requiredGrades, missingGrades, currentGradeIncluded, covered, profile };
}

export function studentReadiness(data: PortalData, student: Student) {
  return readinessValues(
    data.classes.find((item) => item.id === student.classId),
    data.records.filter((record) => record.studentId === student.id).flatMap(recordCoverage),
    data.profileSnapshots.find((item) => item.studentId === student.id && item.isActive),
  );
}

/** Build once for a report render; no state or authorization is cached across reports. */
export function studentReadinessLookup(data: PortalData) {
  const classes = new Map<number, PortalData["classes"][number]>();
  const profiles = new Map<number, PortalData["profileSnapshots"][number]>();
  const coverage = new Map<number, ReturnType<typeof recordCoverage>>();
  for (const row of data.classes) if (!classes.has(row.id)) classes.set(row.id, row);
  for (const row of data.profileSnapshots)
    if (row.isActive && !profiles.has(row.studentId)) profiles.set(row.studentId, row);
  for (const record of data.records) {
    const covered = coverage.get(record.studentId) ?? [];
    covered.push(...recordCoverage(record));
    coverage.set(record.studentId, covered);
  }
  return (student: Student) =>
    readinessValues(
      classes.get(student.classId),
      coverage.get(student.id) ?? [],
      profiles.get(student.id),
    );
}

export function suggestedRecordYear(schoolYear: number, currentGrade: number, recordGrade: number) {
  return schoolYear - currentGrade + recordGrade;
}
