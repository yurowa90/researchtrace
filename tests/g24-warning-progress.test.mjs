import assert from "node:assert/strict";
import test from "node:test";
import { warningProgress } from "../app/school/extraction-warning-progress.ts";
import { warningConfirmationKeys } from "../lib/trace/record-extract/review.ts";

const warning = (code, path, ...pages) => ({
  code,
  path,
  severity: "warning",
  sources: pages.map((page) => ({ page })),
});
const attendance = warning("ATTENDANCE_INCOMPLETE", "attendance/1", 2, 3);
const mask = warning("MISSING_VALUE", "activities/fake/redacted_name", 4);
const remark = warning("REMARK_UNRESOLVED", "grades/a/remark", 5);
const blocking = { ...attendance, severity: "blocking" };

test("G24 counts only required warnings and keeps duplicate paths and original indices distinct", () => {
  const issues = [blocking, attendance, mask, attendance];
  const [one, two, three] = warningConfirmationKeys({ issues });
  const progress = warningProgress(issues, [], [], [one, "old"]);
  assert.equal(progress.remaining, 2);
  assert.equal(progress.groups.size, 2);
  assert.deepEqual(progress.groups.get("attendance"), {
    total: 2,
    remaining: 1,
    next: { key: three, source: attendance.sources[0] },
  });
  assert.deepEqual(progress.first, { key: two, source: mask.sources[0] });
  assert.equal(progress.after.get(one).key, two);
  assert.equal(progress.after.get(two).key, three);
  assert.equal(progress.after.get(three).key, two);
});

test("G24 counts unresolved remarks until the exact current row-bound key is checked", () => {
  const issues = [remark, warning("REMARK_UNRESOLVED", "grades/aa/remark", 8)];
  const stale = ["remark/a/old", "0/REMARK_UNRESOLVED/grades/a/remark"];
  const waiting = warningProgress(issues, [], [], stale);
  assert.equal(waiting.groups.get("remark").remaining, 2);
  assert.equal(waiting.first, undefined);
  const keys = ["remark/aa/second", "remark/a/new"];
  const active = warningProgress(issues, [], keys, [...stale, keys[0]]);
  assert.equal(active.remaining, 1);
  assert.deepEqual(active.first, { key: keys[1], source: remark.sources[0] });
  assert.equal(active.after.get(keys[0]).key, keys[1]);
  assert.equal(active.after.get(keys[1]), undefined);
  const done = warningProgress(issues, [], keys, keys);
  assert.equal(done.groups.get("remark").remaining, 0);
  assert.equal(done.first, undefined);
  assert.equal(done.after.size, 0);
});

test("G24 keeps original activity categories, missing source controls, and fresh edit state", () => {
  const issues = [warning("TEXT_LENGTH_EXCEEDED", "activities/1"), remark, mask];
  const kinds = ["creative", "subject"];
  const ack = "remark/a/first";
  const [length, masked] = warningConfirmationKeys({ issues });
  const done = warningProgress(issues, kinds, [ack], [length, masked, ack]);
  assert.equal(done.remaining, 0);
  const reset = warningProgress(issues, kinds, [], []);
  assert.equal(reset.remaining, 3);
  assert.equal(reset.groups.get("subject").remaining, 1);
  assert.equal(reset.first.key, length);
  assert.equal(reset.first.source, undefined);
  assert.equal(reset.after.get(length).key, masked);
  assert.equal(warningProgress([blocking], [], [], []).groups.size, 0);
});

// Synthetic shape only. No original pages, field values or identifiers.
test("G24 seven warning groups retain every pending step, including separate remarks", () => {
  const kinds = [],
    issues = [];
  for (const [kind, count] of [
    ["subject", 73],
    ["creative", 29],
    ["behavior", 25],
  ]) {
    for (let i = 0; i < count; i++)
      issues.push(warning("TEXT_LENGTH_EXCEEDED", "activities/" + (kinds.push(kind) - 1), 1));
  }
  const repeat = (count, item) => {
    for (let i = 0; i < count; i++) issues.push(item);
  };
  repeat(50, attendance);
  repeat(11, warning("MISSING_VALUE", "sections/6", 4));
  repeat(6, mask);
  issues.push(remark, warning("REMARK_UNRESOLVED", "grades/b/remark", 5));
  const remarks = ["remark/a/version", "remark/b/version"];
  const keys = [...warningConfirmationKeys({ issues }), ...remarks];
  assert.equal(keys.length, 196);
  const full = warningProgress(issues, kinds, remarks, []);
  assert.equal(full.groups.size, 7);
  assert.equal(full.remaining, 196);
  for (const omitted of keys) {
    const current = warningProgress(
      issues,
      kinds,
      remarks,
      keys.filter((k) => k !== omitted),
    );
    assert.equal(current.remaining, 1);
    assert.equal(current.first.key, omitted);
  }
  assert.equal(warningProgress(issues, kinds, remarks, keys).remaining, 0);
});
