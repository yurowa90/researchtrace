import assert from "node:assert/strict";
import test from "node:test";
import { hydrateProfileDetails } from "../lib/profile-evidence.ts";
import { profileImportExample } from "../lib/profile-import.ts";

function fixture(id, credits) {
  const profile = structuredClone(profileImportExample);
  profile.sections[0].recordId = 9;
  profile.sections[0].page = id;
  profile.academicAnalysis.courses = credits.map((value, index) => ({
    ...profile.academicAnalysis.courses[0],
    subject: `과목 ${index}`,
    credits: value,
    gradingSystem: id === 1 ? "five" : "nine",
    evidenceRefs: [],
  }));
  return { id, rawJson: JSON.stringify(profile) };
}

test("interleaved course snapshots retain their own source order, zero and unknown values", () => {
  const data = {
    profileSnapshots: [],
    profileSections: [],
    ontologyEdges: [],
    academicCourses: [
      { snapshotId: 1, studentId: 10, credits: 7 },
      { snapshotId: 2, studentId: 20, credits: 7 },
      { snapshotId: 1, studentId: 10, credits: 7 },
      { snapshotId: 2, studentId: 20, credits: 7 },
    ],
    creditSummaries: [],
    competencyEvaluations: [],
    evaluationReferences: [],
    records: [],
  };
  const result = hydrateProfileDetails(data, [fixture(1, [0, null]), fixture(2, [3, 5])]);
  assert.deepEqual(
    result.academicCourses.map((c) => c.credits),
    [0, 3, null, 5],
  );
  assert.deepEqual(
    result.academicCourses.map((c) => c.gradingSystem),
    ["five", "nine", "five", "nine"],
  );
  assert.deepEqual(
    data.academicCourses.map((c) => c.credits),
    [7, 7, 7, 7],
  );
});

test("indexed record provenance cannot connect another student and legacy values remain unknown", () => {
  const data = {
    profileSnapshots: [],
    profileSections: [
      { id: 1, snapshotId: 1, studentId: 10, sortOrder: 0 },
      { id: 2, snapshotId: 2, studentId: 20, sortOrder: 0 },
    ],
    ontologyEdges: [],
    academicCourses: [{ snapshotId: 99, credits: 0 }],
    creditSummaries: [],
    competencyEvaluations: [],
    evaluationReferences: [],
    records: [{ id: 9, studentId: 10 }],
  };
  const result = hydrateProfileDetails(data, [
    fixture(1, [3]),
    fixture(2, [3]),
    { id: 99, rawJson: "{invalid" },
  ]);
  assert.equal(result.profileSections[0].recordId, 9);
  assert.equal(result.profileSections[0].page, 1);
  assert.equal(result.profileSections[1].recordId, null);
  assert.equal(result.profileSections[1].page, null);
  assert.equal(result.academicCourses[0].credits, null);
  assert.equal(result.academicCourses[0].gradingSystem, "unknown");
});
