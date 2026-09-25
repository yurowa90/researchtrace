import { emptySchoolState, insertRow } from "../../lib/school-tables.ts";
import { profileImportExample } from "../../lib/profile-import.ts";

/** Deterministic fictional data only. Fixture creation is excluded from measurements. */
export function syntheticSchool(studentCount = 300, activitiesPerStudent = 10) {
  const state = emptySchoolState(),
    nextIds = new Map(),
    now = "2026-09-19T00:00:00.000Z";
  const add = (table, values) => {
    const id = (nextIds.get(table) ?? 0) + 1;
    nextIds.set(table, id);
    return insertRow(state, table, { id, createdAt: now, updatedAt: now, ...values });
  };
  const admin = add("users", {
    authUserId: "fixture-admin",
    email: "admin@example.test",
    displayName: "가상 관리자",
    role: "admin",
    status: "approved",
    createdAt: now,
  });
  const teachers = [],
    students = [],
    classrooms = [];
  for (let index = 0; index < Math.ceil(studentCount / 30); index++) {
    const teacher = add("users", {
      authUserId: `fixture-teacher-${index}`,
      email: `teacher-${index}@example.test`,
      displayName: `가상 교사 ${index}`,
      role: "teacher",
      status: "approved",
      createdAt: now,
    });
    const classroom = add("classes", {
      teacherId: teacher.id,
      grade: index % 2 ? 3 : 2,
      schoolYear: 2026,
      name: `가상 ${index + 1}반`,
      inviteCode: `FIXTURE-${index}`,
      createdAt: now,
    });
    teachers.push(teacher);
    classrooms.push(classroom);
    for (let subject = 0; subject < 8; subject++)
      add("subjects", { classId: classroom.id, name: `가상 과목 ${subject}`, sortOrder: subject });
  }
  for (let index = 0; index < studentCount; index++) {
    const classroom = classrooms[Math.floor(index / 30)];
    const account = add("users", {
      authUserId: `fixture-student-${index}`,
      email: `student-${index}@example.test`,
      displayName: `가상 학생 ${index}`,
      role: "student",
      status: index % 3 === 1 ? "pending" : "approved",
      createdAt: now,
    });
    const student = add("students", {
      classId: classroom.id,
      userId: account.status === "approved" ? account.id : null,
      studentNumber: String(index + 1).padStart(5, "0"),
      name: account.displayName,
      email: account.email,
      createdAt: now,
    });
    students.push(account);
    const records = [1, 2].map((grade) =>
      add("studentRecords", {
        studentId: student.id,
        ownerUserId: classroom.teacherId,
        recordGrade: grade,
        schoolYear: 2024 + grade,
        coverageJson: JSON.stringify([{ grade, schoolYear: 2024 + grade }]),
        originalName: `가상 원본 ${grade}.pdf`,
        objectKey: `fixture/${student.id}/${grade}.pdf`,
        contentType: "application/pdf",
        sizeBytes: 1024,
        createdAt: now,
      }),
    );
    const profile = structuredClone(profileImportExample);
    profile.studentReference = { name: student.name, studentNumber: student.studentNumber };
    profile.sections.forEach((section) => {
      section.recordId = records[0].id;
    });
    const rawJson = JSON.stringify(profile);
    const snapshot = add("profileSnapshots", {
      studentId: student.id,
      createdBy: classroom.teacherId,
      versionLabel: "가상 분석",
      schemaVersion: profile.schemaVersion,
      oneLineProfile: profile.overview.oneLineProfile,
      narrative: profile.overview.narrative,
      rawJson,
      isActive: true,
      createdAt: now,
    });
    profile.sections.forEach((section, sortOrder) =>
      add("profileSections", {
        snapshotId: snapshot.id,
        studentId: student.id,
        title: section.title,
        summary: section.summary,
        sectionType: section.type,
        schoolYear: section.schoolYear,
        subject: section.subject,
        evidenceText: JSON.stringify(section.evidence),
        keywordsJson: JSON.stringify(section.keywords),
        competenciesJson: JSON.stringify(section.competencies),
        sortOrder,
      }),
    );
    profile.academicAnalysis.courses.forEach((course, sortOrder) =>
      add("academicCourseRecords", {
        snapshotId: snapshot.id,
        studentId: student.id,
        schoolYear: course.schoolYear,
        semester: course.semester,
        gradeLevel: course.gradeLevel,
        subject: course.subject,
        subjectGroup: course.subjectGroup,
        credits: course.credits ?? 0,
        sortOrder,
      }),
    );
    for (let number = 0; number < activitiesPerStudent; number++) {
      const activity = add("activities", {
        studentId: student.id,
        subjectId: (classroom.id - 1) * 8 + (number % 8) + 1,
        createdBy: classroom.teacherId,
        title: `가상 활동 ${number}`,
        activityType: "탐구",
        activityDate: "2026-09-19",
        rawText: "가상 측정 결과를 기록하고 원문을 대조했습니다.",
        createdAt: now,
        updatedAt: now,
      });
      add("fingerprints", {
        activityId: activity.id,
        studentId: student.id,
        summary: "가상 요약",
        updatedAt: now,
      });
    }
  }
  return { state, admin, teachers, students, classrooms };
}
