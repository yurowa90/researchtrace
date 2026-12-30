import assert from "node:assert/strict";
import test from "node:test";
import {
  catalog,
  rankActivities,
  researchOverlap,
  termMatcher,
} from "../lib/trace/inquiry-links.ts";

const se = (id, subject, text, grade = 1, semester = 1) => ({
  id,
  kind: "subject",
  grade,
  semester,
  subject,
  text,
});
const terms = (id, subject, text) =>
  rankActivities(se("src", subject, text)).find((a) => a.activity.id === id)?.terms ?? [];
test("G11 rejects incidental prefixes and generic words without breaking particles", () => {
  assert.deepEqual(terms("05-03", "생명과학", "대사관의 역할을 조사했다."), []);
  assert.deepEqual(terms("03-10", "생명과학", "다시 읽고 정리했다."), []);
  assert.deepEqual(terms("05-03", "생명과학", "대사를 조사했다."), ["대사"]);
  assert.deepEqual(
    researchOverlap(
      se("src", "생명과학", "대사 건강을 조사했다."),
      { body: "대사관을 방문했다." },
      catalog.find((a) => a.id === "05-03"),
    ),
    [],
  );
  assert.deepEqual("대사관에서 대사를 알아봄".match(termMatcher(["대사"])), ["대사"]);
});
test("G11 preserves concept spelling, combined particles and registered compound spacing", () => {
  assert.ok(
    terms("02-03", "통합사회2", "도서관에서 열람실까지 걸리는 시간을 조사했다.").includes("도서관"),
  );
  assert.deepEqual(terms("06-04", "교육의 이해", "형성평가에 대해 썼다."), ["형성평가"]);
  const activity = catalog.find((a) => a.id === "05-02");
  assert.deepEqual(terms("05-02", "통합과학1", "세포호흡을 조사했다."), ["세포호흡"]);
  assert.deepEqual(terms("05-02", "통합과학1", "세포 호흡과 세포호흡을 조사했다."), ["세포 호흡"]);
  assert.deepEqual(
    researchOverlap(
      se("src", "생명과학", "세포 호흡을 조사했다."),
      { body: "세포호흡을 조사할 계획이다." },
      activity,
    ),
    ["세포 호흡"],
  );
});
const rows = [
  se("a", "과학", "탄성을 관찰했다."),
  se("b", "물리학", "탄성과 충격량을 비교했다.", 2, null),
  se("c", "체육", "충격량을 설명했다.", 3, 2),
  se("d", "수학", "공통 관찰 자료를 검토했다."),
  { ...se("e", "창체", "충격량과 탄성"), kind: "creative" },
];
test("G11 groups only directly witnessed concepts across years, never infers transitive growth", async () => {
  const { buildTrail } = await import("../lib/trace/inquiry-trail.ts");
  const trail = buildTrail(rows);
  assert.deepEqual(buildTrail([...rows].reverse()), trail);
  assert.deepEqual(trail.groups.map((g) => g.rows.map((r) => r.id)).sort(), [
    ["a", "b"],
    ["b", "c"],
  ]);
  assert.deepEqual(trail.groups.map((g) => g.term).sort(), ["탄성", "충격량"].sort());
  assert.deepEqual(
    trail.isolated.map((r) => r.id),
    ["d"],
  );
  assert.equal(trail.groups.find((g) => g.term === "탄성").rows[1].semester, null);
  assert.equal(buildTrail(rows.filter((r) => r.id !== "b")).groups.length, 0);
  assert.equal(buildTrail([rows[0], rows[0], rows[1]]).groups.length, 0);
  assert.deepEqual(buildTrail([]), { groups: [], isolated: [] });
});
test("G11 distinct rows only, concept before fragment, no prefix-only matches", async () => {
  const { buildTrail } = await import("../lib/trace/inquiry-trail.ts");
  const list = [
    se("a", "생명과학", "세포호흡과 세포 호흡"),
    se("b", "화학", "세포 호흡의 의미"),
    se("c", "생명과학", "세포호흡기"),
    se("d", "과학", "탄성계수"),
  ];
  const { groups, isolated } = buildTrail(list);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].term, "세포 호흡");
  assert.deepEqual(groups[0].rows.map((r) => r.id).sort(), ["a", "b"]);
  assert.equal(isolated.length, 2);
});

test("G11 generic observations cannot make an activity or a shared concept by themselves", async () => {
  const { buildTrail } = await import("../lib/trace/inquiry-trail.ts");
  const sample = se("a", "과학탐구실험1", "관찰 결과를 비교했다.");
  assert.deepEqual(rankActivities(sample), []);
  assert.deepEqual(buildTrail([sample, { ...sample, id: "b" }]).groups, []);
  assert.ok(terms("02-15", "사회", "관찰 편향을 조사했다.").includes("관찰 편향"));
});

test("G11 source and note highlights reuse the registered spelling and original spans", async () => {
  const { activityParts } = await import("../lib/trace/inquiry-links.ts");
  const { trailParts } = await import("../lib/trace/inquiry-trail.ts");
  const activity = catalog.find((a) => a.id === "05-02");
  const row = se("src", "생명과학", "세포\n호흡을 조사했다.");
  const note = { body: "세포호흡과 세포 호흡에 대해 발표했다." };
  const shared = researchOverlap(row, note, activity);
  const marks = (parts) => parts.filter((p) => p.mark).map((p) => p.text);
  assert.deepEqual(marks(activityParts(row.text, activity, shared)), ["세포\n호흡"]);
  assert.deepEqual(marks(activityParts(note.body, activity, shared)), ["세포호흡", "세포 호흡"]);
  const text = "공기 저항과 저항은 다르다.";
  const parts = trailParts(text, "저항");
  assert.equal(parts.map((p) => p.text).join(""), text);
  assert.deepEqual(marks(parts), ["저항"]);
});

test("G11 catalog activities remain discoverable using their title and concepts", () => {
  for (const activity of catalog) {
    const text = activity.title + " " + activity.concepts;
    assert.ok(terms(activity.id, activity.subject, text).length, activity.id);
  }
});

test("G11 all eligible concept entries survive spacing variants without embedded-prefix matches", async () => {
  const { conceptNames } = await import("../lib/trace/inquiry-links.ts");
  const { buildTrail } = await import("../lib/trace/inquiry-trail.ts");
  let entries = 0;
  for (const a of catalog) {
    for (const name of conceptNames(a)) {
      entries++;
      const compact = name.replaceAll(" ", "");
      for (const text of [
        name,
        compact + "에서의",
        name.replaceAll(" ", "\n") + "을",
        compact + "카드로",
      ]) {
        const expected = !text.endsWith("카드로");
        const row = se("a", a.subject, text);
        const groups = buildTrail([row, { ...row, id: "b" }]).groups;
        assert.equal(
          groups.some((g) => g.term === name),
          expected,
          name,
        );
        assert.equal(
          rankActivities(row).some((m) => m.activity === a),
          expected,
          name,
        );
      }
    }
  }
  assert.equal(entries, 209);
});

test("G12 direct comparison highlights shared, complete catalog concepts without selecting an activity", async () => {
  const { sharedConcepts, conceptParts } = await import("../lib/trace/inquiry-trail.ts");
  const left = "공기 저항과 관찰 결과, 세포 호흡을 확인했다.";
  const right = "저항과 세포호흡 또는 세포 호흡을 조사한다.";
  const terms = sharedConcepts(left, right);
  assert.deepEqual(terms, ["세포 호흡"]);
  for (const value of [left, right]) {
    const parts = conceptParts(value, terms);
    assert.equal(parts.map((p) => p.text).join(""), value);
    assert.deepEqual(
      [...new Set(parts.filter((p) => p.mark).map((p) => p.text.replace(/\s/g, "")))],
      ["세포호흡"],
    );
  }
  assert.deepEqual(sharedConcepts("관찰 결과", "관찰"), []);
  assert.deepEqual(sharedConcepts("세포 호흡", "세포 호흡기"), []);
});
