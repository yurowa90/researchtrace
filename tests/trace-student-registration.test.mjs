import assert from "node:assert/strict";
import test from "node:test";
import { mac } from "../lib/trace/crypto.ts";
import { fixture } from "./trace-fixture.mjs";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { traceHarness } from "./trace-script-harness.mjs";

// 3-A3: 이메일·생년월일 없이 학번·이름·학년도로 학생을 묶어 등록한다(관리자 전용 registerStudents).
// 한 요청은 커밋 1회·명부 쓰기 1회이고, 새 학생은 키 미발급(accountId null)이며 계정 행을 만들지 않는다.
// 학급 그룹 class-<학년도>-<학년>-<반>은 자동 학급 그룹과 모양이 같을 때만 합류시킨다.
// 오류는 묶음 전체를 거부하고 code를 붙이며, 메시지·영수증·감사 기록에 이름을 남기지 않는다. 모든 이름은 가상이다.

const register = (f, input, requestId = crypto.randomUUID(), actorId = f.admin.id) =>
  f.service.write(actorId, requestId, "registerStudents", input);
const rows = (...pairs) => pairs.map(([number, name]) => ({ number, name }));
const rejected = (status, code) => (e) => e.status === status && (!code || e.code === code);
const byNumber = async (f, number, year = 2026) =>
  (await f.service.directory()).value.students.find((s) => s.number === number && s.year === year);
// 가상 학생 count명. 이름에는 숫자를 쓸 수 없으므로 음절을 조합하고, 30개 학급(3개 학년 × 10반)에 고르게 나눈다.
const syllables = "가나다라마바사아자차카타파하";
const many = (count) => {
  const perClass = Math.ceil(count / 30),
    list = [];
  for (let g = 1; g <= 3; g++)
    for (let c = 1; c <= 10; c++)
      for (let n = 1; n <= perClass && list.length < count; n++) {
        const i = list.length;
        list.push({
          number: `${g}${String(c).padStart(2, "0")}${String(n).padStart(2, "0")}`,
          name:
            "가상" +
            syllables[i % 14] +
            syllables[Math.floor(i / 14) % 14] +
            syllables[Math.floor(i / 196) % 14],
        });
      }
  return list;
};

test("bulk registration creates unissued active students and year-scoped class groups without account rows", async () => {
  const f = await fixture();
  const accountsBefore = [...f.store.rows.keys()].filter((k) => k.startsWith("account/")).length;
  const membersBefore = (await f.service.directory()).value.members.length;
  const result = await register(f, {
    year: 2026,
    students: rows(["10101", "가상학생가"], ["10102", "가상학생나"], ["20101", "가상학생다"]),
  });
  assert.deepEqual(result, { saved: true, added: 3, skipped: 0, groups: 2 });
  const d = (await f.service.directory()).value;
  const added = d.students.filter((s) => s.year === 2026);
  assert.equal(added.length, 3);
  for (const s of added) {
    assert.equal(s.accountId, null);
    assert.equal(s.status, "active");
    assert.match(s.id, /^[0-9a-f-]{36}$/);
  }
  const third = added.find((s) => s.number === "20101");
  assert.deepEqual(
    { name: third.name, grade: third.grade, className: third.className },
    { name: "가상학생다", grade: 2, className: "1반" },
  );
  const first = d.groups.find((g) => g.id === "class-2026-1-01");
  assert.deepEqual(
    { name: first.name, kind: first.kind, teachers: first.teachers },
    { name: "1학년 1반 (2026)", kind: "class", teachers: [] },
  );
  assert.deepEqual(
    [...first.students].sort(),
    added
      .filter((s) => s.grade === 1)
      .map((s) => s.id)
      .sort(),
  );
  assert.deepEqual(d.groups.find((g) => g.id === "class-2026-2-01").students, [third.id]);
  assert.equal(
    [...f.store.rows.keys()].filter((k) => k.startsWith("account/")).length,
    accountsBefore,
  );
  assert.equal(d.members.length, membersBefore);
  const audits = [...f.store.rows.entries()].filter(([k]) => k.startsWith("audit/registration/"));
  assert.equal(audits.length, 1);
  assert.ok(!JSON.stringify(audits).includes("가상학생"));
});

test("registration retries are idempotent, reuse is refused and the receipt digest is keyed", async () => {
  const f = await fixture();
  const input = { year: 2026, students: rows(["10101", "가상학생가"], ["10102", "가상학생나"]) };
  const id = crypto.randomUUID();
  f.store.lost = true;
  await assert.rejects(() => register(f, input, id));
  const first = await register(f, input, id);
  assert.deepEqual(first, { saved: true, added: 2, skipped: 0, groups: 1 });
  const revision = (await f.service.directory()).revision;
  assert.deepEqual(await register(f, input, id), first);
  assert.equal((await f.service.directory()).revision, revision);

  // 새 요청 번호로 같은 학생을 다시 보내면 건너뛴다.
  assert.deepEqual(await register(f, input), { saved: true, added: 0, skipped: 2, groups: 1 });
  assert.equal((await f.service.directory()).value.students.length, 2);

  await assert.rejects(
    () => register(f, { ...input, students: rows(["10103", "가상학생다"]) }, id),
    rejected(409, "REQUEST_REUSED"),
  );
  const receipt = f.store.rows.get("secure-result/" + f.admin.id + "_" + id).value;
  assert.equal(
    receipt.digest,
    await mac(
      f.secret,
      "account-request/" + f.admin.id,
      JSON.stringify({ action: "registerStudents", input }),
    ),
  );
  assert.ok(!JSON.stringify(receipt).includes("가상학생"));
});

test("invalid batches are rejected whole with codes and never echo names", async () => {
  const f = await fixture();
  await register(f, { year: 2026, students: rows(["10101", "가상학생가"]) });
  const revision = (await f.service.directory()).revision;
  const cases = [
    [rows(["40101", "가상일"]), 400, "INVALID_ROWS"],
    [rows(["10001", "가상이"]), 400, "INVALID_ROWS"],
    [rows(["10102", "가상삼7"]), 400, "INVALID_ROWS"],
    [rows(["10103", "가상사"], ["10103", "가상오"]), 400, "DUPLICATE_NUMBERS"],
    [rows(["10101", "가상다른이름"]), 409, "NAME_CONFLICT"],
  ];
  for (const [students, status, code] of cases)
    await assert.rejects(
      () => register(f, { year: 2026, students }),
      (e) => {
        assert.equal(e.status, status, code);
        assert.equal(e.code, code);
        for (const s of students) assert.ok(!e.message.includes(s.name), code);
        assert.ok(!e.message.includes("가상학생가"));
        return true;
      },
    );
  await assert.rejects(
    () => register(f, { year: 2028, students: rows(["10104", "가상육"]) }),
    rejected(400, "YEAR_OUT_OF_RANGE"),
  );
  const schemaError = (e) => e.name === "ZodError" || e.status === 400;
  for (const input of [
    { year: 2026, students: [] },
    { year: 2026, students: many(501) },
    { year: 2026, students: rows(["10104", "가상칠"]), extra: true },
    { year: 2026, students: [{ number: "10104", name: "가상팔", birthDate: "2010-01-01" }] },
    { year: 1999, students: rows(["10104", "가상구"]) },
  ])
    await assert.rejects(() => register(f, input), schemaError);
  assert.equal((await f.service.directory()).revision, revision);
});

test("a graduated or transferred student's year and number are never registered again", async () => {
  const f = await fixture();
  await register(f, { year: 2026, students: rows(["10105", "가상전출"]) });
  const d = await f.service.directory(),
    student = d.value.students.find((s) => s.number === "10105");
  await f.service.write(f.admin.id, crypto.randomUUID(), "student", {
    id: student.id,
    revision: d.revision,
    name: student.name,
    number: student.number,
    grade: 1,
    year: 2026,
    className: "1반",
    graduate: true,
    reason: "left",
  });
  const archived = (await f.store.get("archive-index")).value.find((s) => s.id === student.id);
  const last = archived.enrollments.at(-1);
  assert.deepEqual(
    { ...last, at: undefined },
    { year: 2026, number: "10105", grade: 1, className: "1반", status: "left", at: undefined },
  );
  for (const name of ["가상전출", "가상전입"])
    await assert.rejects(
      () => register(f, { year: 2026, students: rows(["10105", name]) }),
      rejected(409, "ALIAS_RETIRED"),
    );
});

test("teachers and maintenance mode cannot register students", async () => {
  const f = await fixture();
  const teacher = await f.register("registration-teacher", "teacher");
  const input = { year: 2026, students: rows(["10101", "가상학생가"]) };
  let revision = (await f.service.directory()).revision;
  await assert.rejects(
    () => register(f, input, crypto.randomUUID(), teacher.account.id),
    rejected(403),
  );
  assert.equal((await f.service.directory()).revision, revision);
  await f.service.write(f.admin.id, crypto.randomUUID(), "maintenance", { enabled: true });
  revision = (await f.service.directory()).revision;
  await assert.rejects(() => register(f, input), rejected(409));
  assert.equal((await f.service.directory()).revision, revision);
});

test("class groups merge only into matching automatic class groups and keep assigned teachers", async () => {
  const f = await fixture();
  const teacher = await f.register("class-teacher", "teacher");
  await register(f, { year: 2026, students: rows(["10101", "가상가"]) });
  let d = await f.service.directory();
  const auto = d.value.groups.find((g) => g.id === "class-2026-1-01");
  await f.service.write(f.admin.id, crypto.randomUUID(), "saveGroup", {
    id: auto.id,
    name: auto.name,
    kind: "class",
    teachers: [teacher.account.id],
    students: auto.students,
    revision: d.revision,
  });
  await register(f, { year: 2026, students: rows(["10102", "가상나"]) });
  const merged = (await f.service.directory()).value.groups.find((g) => g.id === auto.id);
  assert.deepEqual(merged.teachers, [teacher.account.id]);
  assert.equal(merged.students.length, 2);
  const second = await byNumber(f, "10102");
  assert.equal((await f.service.view(teacher.account, second.id)).student.id, second.id);

  // 같은 id를 다른 종류의 그룹이 쓰고 있으면 합류시키지 않고 묶음 전체를 거부한다.
  d = await f.service.directory();
  await f.service.write(f.admin.id, crypto.randomUUID(), "saveGroup", {
    id: "class-2026-1-02",
    name: "가상 동아리",
    kind: "club",
    teachers: [],
    students: [],
    revision: d.revision,
  });
  const revision = (await f.service.directory()).revision;
  await assert.rejects(
    () => register(f, { year: 2026, students: rows(["10201", "가상다"]) }),
    rejected(409, "GROUP_CONFLICT"),
  );
  assert.equal((await f.service.directory()).revision, revision);
  assert.deepEqual(
    await register(f, { year: 2026, students: rows(["10201", "가상다"]), classGroups: false }),
    { saved: true, added: 1, skipped: 0, groups: 0 },
  );
  const club = (await f.service.directory()).value.groups.find((g) => g.id === "class-2026-1-02");
  assert.deepEqual(club.students, []);
});

test("registering 300 students is one D1 commit with a single directory write", async (t) => {
  const { store } = d1Fixture(t),
    f = await fixture(store);
  const commits = [],
    commit = store.commit.bind(store);
  store.commit = async (value) => {
    commits.push(value);
    return commit(value);
  };
  assert.deepEqual(await register(f, { year: 2026, students: many(300) }), {
    saved: true,
    added: 300,
    skipped: 0,
    groups: 30,
  });
  assert.equal(commits.length, 1);
  assert.equal(
    commits[0].changes.filter((c) => c.key === "directory" && Object.hasOwn(c, "value")).length,
    1,
  );
  assert.ok(commits[0].changes.length <= 6, String(commits[0].changes.length));
  assert.equal((await f.service.directory()).value.students.length, 300);
});

test("registering 300 students on Google storage leaves exactly one new overflow copy", async () => {
  const h = traceHarness(),
    f = await fixture(h.store);
  const copies = () =>
    [...h.files.values()].filter((file) => /^trace-document-/.test(file.name)).length;
  const before = copies();
  await register(f, { year: 2026, students: many(300) });
  assert.ok(JSON.stringify((await f.service.directory()).value).length > 30000);
  assert.equal(copies(), before + 1);
});
