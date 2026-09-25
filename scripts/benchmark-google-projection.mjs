import { performance } from "node:perf_hooks";
import assert from "node:assert/strict";
import { googlePortalData } from "../lib/google-school.ts";
import { adminOverview } from "../lib/admin-overview.ts";
import { syntheticSchool } from "../tests/fixtures/synthetic-school.mjs";

const counts = (process.argv[2] ?? "300,1000").split(",").map(Number);
if (counts.some((count) => !Number.isSafeInteger(count) || count < 1 || count > 5000))
  throw new Error("Choose synthetic student counts between 1 and 5000.");
const measure = (work) => {
  work();
  const durations = [];
  for (let run = 0; run < 7; run++) {
    const start = performance.now();
    work();
    durations.push(performance.now() - start);
  }
  durations.sort((a, b) => a - b);
  return { medianMs: Number(durations[3].toFixed(2)), p95Ms: Number(durations[6].toFixed(2)) };
};
for (const count of counts) {
  const fixture = syntheticSchool(count);
  const results = {
    students: count,
    activities: fixture.state.tables.activities.length,
    stateMiB: Number((Buffer.byteLength(JSON.stringify(fixture.state)) / 1024 ** 2).toFixed(2)),
  };
  for (const [role, viewer, expected] of [
    ["admin", fixture.admin, count],
    ["teacher", fixture.teachers[0], Math.min(count, 30)],
    ["student", fixture.students[0], 1],
  ]) {
    const data = googlePortalData(fixture.state, viewer);
    assert.equal(data.students.length, expected);
    results[role] = {
      ...measure(() => googlePortalData(fixture.state, viewer)),
      responseMiB: Number((Buffer.byteLength(JSON.stringify(data)) / 1024 ** 2).toFixed(2)),
    };
    if (role === "admin") results.adminOverview = measure(() => adminOverview(data));
  }
  console.log(JSON.stringify({ node: process.version, ...results }));
}
