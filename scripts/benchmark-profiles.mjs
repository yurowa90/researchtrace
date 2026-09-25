import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { hydrateProfileDetails } from "../lib/profile-evidence.ts";
import { profileWorkload } from "../tests/fixtures/profile-workload.mjs";

const students = Number(process.argv[2] ?? 300);
if (!Number.isSafeInteger(students) || students < 1 || students > 1000)
  throw new Error("Use a synthetic student count from 1 to 1000.");
const { data, raws } = profileWorkload(students);
function measure(hydrate) {
  const started = performance.now(),
    value = hydrate(data, raws),
    ms = performance.now() - started;
  assert.equal(value.academicCourses.length, students * 120);
  assert.ok(
    value.academicCourses.every(
      (row) => row.credits === row.sortOrder % 5 && row.gradingSystem === "five",
    ),
  );
  return { ms, value };
}
let baseline;
if (process.argv[3])
  baseline = measure(
    (await import(pathToFileURL(resolve(process.argv[3])).href)).hydrateProfileDetails,
  );
const samples = Array.from({ length: 3 }, () => measure(hydrateProfileDetails));
if (baseline) assert.deepEqual(samples[0].value, baseline.value);
const timings = samples.map((s) => s.ms).sort((a, b) => a - b);
console.log(
  JSON.stringify(
    {
      scope:
        "Synthetic in-process profile hydration; excludes network, Sheets and concurrent requests",
      students,
      courses: data.academicCourses.length,
      medianMs: Number(timings[1].toFixed(1)),
      samplesMs: timings.map((n) => Number(n.toFixed(1))),
      ...(baseline ? { baselineMs: Number(baseline.ms.toFixed(1)), equalToBaseline: true } : {}),
    },
    null,
    2,
  ),
);
