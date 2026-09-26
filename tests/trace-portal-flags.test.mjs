import test from "node:test";
import assert from "node:assert/strict";
import { schoolPortalFlags } from "../lib/trace/pilot.ts";

const keys = ["TRACE_PILOT_MODE", "TRACE_FEEDBACK_MODE"];

function environment(t, values = {}) {
  const previous = { ...globalThis.__portalTestEnv },
    saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) {
    delete process.env[key];
    delete globalThis.__portalTestEnv[key];
  }
  Object.assign(globalThis.__portalTestEnv, values);
  t.after(() => {
    for (const key of Object.keys(globalThis.__portalTestEnv))
      delete globalThis.__portalTestEnv[key];
    Object.assign(globalThis.__portalTestEnv, previous);
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });
}

test("portal flags disable pilot and feedback when neither mode is set", (t) => {
  environment(t);
  assert.deepEqual(schoolPortalFlags(), { pilot: false, feedback: false, studentFeedback: false });
});

test("portal flags enable only feedback in feedback mode", (t) => {
  environment(t, { TRACE_FEEDBACK_MODE: "open" });
  assert.deepEqual(schoolPortalFlags(), { pilot: false, feedback: true, studentFeedback: true });
});

test("portal flags enable pilot and feedback in teacher pilot mode", (t) => {
  environment(t, { TRACE_PILOT_MODE: "teacher-review" });
  assert.deepEqual(schoolPortalFlags(), { pilot: true, feedback: true, studentFeedback: false });
});

test("portal flags keep pilot and feedback enabled when both modes are set", (t) => {
  environment(t, { TRACE_PILOT_MODE: "teacher-review", TRACE_FEEDBACK_MODE: "open" });
  assert.deepEqual(schoolPortalFlags(), { pilot: true, feedback: true, studentFeedback: false });
});
