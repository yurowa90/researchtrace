import assert from "node:assert/strict";
import test from "node:test";
import { catalog, conceptNames, rankActivities } from "../lib/trace/inquiry-links.ts";
import { relatedActivities, sourceEvidence } from "../app/school/inquiry-relations.ts";

const activity = (id) => catalog.find((a) => a.id === id);
const related = (id) => relatedActivities(activity(id));

test("G26 a shared standard does not imply a shared pattern or concept", () => {
  assert.deepEqual(related("03-08")[0], {
    activity: activity("05-06"),
    standard: true,
    concepts: [],
    pattern: false,
  });
  assert.deepEqual(related("03-02"), [
    { activity: activity("02-01"), standard: false, concepts: [], pattern: true },
  ]);
  assert.deepEqual(related("04-15"), []);
});

test("G26 connections are direct, unique and exhaustive across catalog axes", () => {
  for (const a of catalog) {
    const links = relatedActivities(a);
    assert.equal(links.length, new Set(links.map((link) => link.activity.id)).size);
    for (const b of catalog) {
      const link = links.find((item) => item.activity === b);
      const concepts = conceptNames(a).filter((name) => conceptNames(b).includes(name));
      const pattern = a.pattern === b.pattern;
      const standard = a.standard === b.standard;
      if (a === b || (!concepts.length && !pattern && !standard)) {
        assert.equal(link, undefined, a.id + " / " + b.id);
      } else {
        assert.deepEqual(link, { activity: b, standard, concepts, pattern });
      }
    }
  }
});

test("G26 source and catalog concepts stay separate even without a ranked candidate", () => {
  const text = "탄성을 설명했다.";
  const row = { kind: "subject", subject: "국어", text };
  assert.ok(!rankActivities(row).some((m) => m.activity.id === "03-02"));
  assert.deepEqual(sourceEvidence(text, activity("03-02")), {
    observed: ["탄성"],
    absent: ["에너지 전환"],
    terms: ["탄성"],
  });
  assert.deepEqual(sourceEvidence("자료를 살폈다.", activity("03-02")), {
    observed: [],
    absent: ["탄성", "에너지 전환"],
    terms: [],
  });
});

test("G26 preserve source spelling, reject partial compound matches and keep ordinary clues distinct", () => {
  const text = "공기\n저항과 공기저항을 살폈다.";
  assert.deepEqual(sourceEvidence(text, activity("03-03")), {
    observed: ["공기 저항"],
    absent: ["가설"],
    terms: ["공기\n저항"],
  });
  assert.deepEqual(sourceEvidence(text, activity("05-06")).terms, []);
  const row = { kind: "subject", subject: "과학탐구실험1", text: "높이와 바닥을 바꾸었다." };
  const { activity: a, terms } = rankActivities(row).find((m) => m.activity.id === "03-02");
  const evidence = sourceEvidence(row.text, a);
  assert.deepEqual(evidence.observed, []);
  assert.deepEqual(evidence.terms, terms);
  assert.ok(terms.includes("높이"));
});

test("G26 manual selection keeps source-only clues independent of a comparison note", () => {
  const text = "높이를 측정했다.";
  const row = { kind: "subject", subject: "과학탐구실험1", text };
  assert.ok(!rankActivities(row).some((m) => m.activity.id === "03-02"));
  const evidence = sourceEvidence(text, activity("03-02"));
  assert.deepEqual(evidence.terms, ["높이"]);
  assert.deepEqual(evidence.observed, []);
});
