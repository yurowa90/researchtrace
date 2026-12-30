import assert from "node:assert/strict";
import test from "node:test";
import {
  activityParts,
  catalog,
  conceptNames,
  rankActivities,
  researchOverlap,
} from "../lib/trace/inquiry-links.ts";

const source = (text, subject = "과학탐구실험1") => ({ kind: "subject", subject, text });
const pipe = catalog.find((a) => a.id === "05-06");
const air = catalog.find((a) => a.id === "03-03");
const variants = (term) => [term, term.replaceAll(" ", ""), term.replaceAll(" ", "\n")];

test("G18 registered compounds keep the same candidate order across spacing and line breaks", () => {
  const changed = [];
  let checked = 0;
  for (const activity of catalog) {
    for (const term of conceptNames(activity)) {
      if (!term.includes(" ")) continue;
      checked++;
      for (const suffix of [
        "에서의",
        "과도",
        "와도",
        "까지도",
        "뿐만 아니라",
        "으로만",
        "이라는",
        "보다도",
        "에서만",
      ]) {
        const orders = variants(term).map((spelling) => {
          const hits = rankActivities(source(spelling + suffix, activity.subject));
          const ids = hits.map((hit) => hit.activity.id);
          assert.ok(ids.includes(activity.id), activity.id + " " + spelling);
          return ids.join(",");
        });
        if (new Set(orders).size !== 1) changed.push(activity.id + " " + term + suffix);
      }
    }
  }
  assert.equal(checked, 116);
  assert.deepEqual(changed, [], changed.length + " compound/suffix pairs changed");
});

test("G18 one energy conversion phrase cannot supply two clues to unrelated activities", () => {
  for (const spelling of variants("에너지 전환")) {
    const hits = rankActivities(source(spelling + "을 설명했다."));
    assert.deepEqual(hits.find((h) => h.activity.id === "03-02")?.terms, [spelling]);
    for (const id of ["03-14", "05-02"]) {
      assert.ok(!hits.some((h) => h.activity.id === id), id + " " + spelling);
    }
  }
});

test("G18 a same-subject pipe activity cannot borrow resistance from air resistance", () => {
  for (const spelling of variants("공기 저항")) {
    const hits = rankActivities(source(spelling + "을 비교했다."));
    assert.deepEqual(hits.find((h) => h.activity.id === air.id)?.terms, [spelling]);
    assert.ok(!hits.some((h) => h.activity.id === pipe.id), spelling);
  }
});

test("G18 a fragment on either side cannot create a shared note clue", () => {
  const single = "저항을 측정한다.";
  for (const spelling of variants("공기 저항")) {
    const compound = spelling + "을 비교했다.";
    assert.deepEqual(researchOverlap(source(compound), { body: single }, pipe), []);
    assert.deepEqual(researchOverlap(source(single), { body: compound }, pipe), []);
  }
});

test("G18 highlighting preserves original text and marks only the independent occurrence", () => {
  for (const spelling of variants("공기 저항")) {
    const text = spelling + "과 저항을 비교했다.";
    const shared = researchOverlap(source(text), { body: "저항을 측정한다." }, pipe);
    assert.deepEqual(shared, ["저항"]);
    const parts = activityParts(text, pipe, shared);
    assert.equal(parts.map((p) => p.text).join(""), text);
    assert.equal(
      parts.map((p) => (p.mark ? "[" + p.text + "]" : p.text)).join(""),
      spelling + "과 [저항]을 비교했다.",
    );
  }
});

test("G18 standalone resistance and complete air resistance remain discoverable", () => {
  const single = source("저항을 비교했다.");
  assert.deepEqual(rankActivities(single).find((h) => h.activity.id === pipe.id)?.terms, ["저항"]);
  assert.deepEqual(researchOverlap(single, { body: "저항을 측정한다." }, pipe), ["저항"]);
  const row = source("공기\n저항을 비교했다.");
  const shared = researchOverlap(row, { body: "공기저항을 측정한다." }, air);
  assert.deepEqual(shared, ["공기\n저항"]);
  assert.deepEqual(
    activityParts(row.text, air, shared)
      .filter((p) => p.mark)
      .map((p) => p.text),
    shared,
  );
});

test("G18 extra letters after a particle do not create a full concept", () => {
  for (const text of ["공기저항과도구", "공기저항이라는말", "공기저항보다도시"]) {
    assert.ok(!rankActivities(source(text)).some((h) => h.activity.id === air.id));
  }
});
