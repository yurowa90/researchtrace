import { profileImportExample } from "../../lib/profile-import.ts";

export function profileWorkload(students = 300, coursesPerStudent = 120) {
  const data = {
    profileSnapshots: [],
    profileSections: [],
    ontologyEdges: [],
    academicCourses: [],
    creditSummaries: [],
    competencyEvaluations: [],
    evaluationReferences: [],
    records: [],
  };
  const raws = [];
  for (let id = 1; id <= students; id++) {
    const profile = structuredClone(profileImportExample);
    profile.academicAnalysis.courses = Array.from({ length: coursesPerStudent }, (_, index) => ({
      ...profile.academicAnalysis.courses[0],
      subject: `가상과목 ${index}`,
      credits: index % 5,
      gradingSystem: "five",
      evidenceRefs: [],
    }));
    raws.push({ id, rawJson: JSON.stringify(profile) });
    data.profileSnapshots.push({ id, studentId: id });
  }
  // Interleaved rows exercise the snapshot-local source position contract.
  for (let index = 0; index < coursesPerStudent; index++)
    for (let id = 1; id <= students; id++)
      data.academicCourses.push({
        id: index * students + id,
        studentId: id,
        snapshotId: id,
        credits: 0,
        sortOrder: index,
      });
  return { data, raws };
}
